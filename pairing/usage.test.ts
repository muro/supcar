import { afterEach, describe, expect, it, vi } from 'vitest';
import { RelayMeter, breakdown, budget, notify, totals } from './usage.mjs';
import { relay } from './relay.mjs';
import worker from './worker.mjs';

const GB = 1e9;
const now = Date.parse('2026-12-20T11:00:00Z');
const row = (gb: number, keyId = 'game') => ({
  sum: { egressBytes: gb * GB, ingressBytes: 2 * gb * GB },
  dimensions: { date: '2026-12-20', keyId, customIdentifier: 'anonymous' },
});
function graphql(result: object) {
  return Response.json({ data: { viewer: { accounts: [result] } } });
}

function storage() {
  const values = new Map();
  return { get: (key: string) => values.get(key), put: (key: string, value: unknown) => values.set(key, value),
    sql: { exec: vi.fn() } };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('relay accounting', () => {
  it.each([[0,0,true], [499.999,0,true], [500,500,true], [799.99,500,true], [800,800,true],
    [899.999,800,true], [900,900,false], [1000,900,false], [1050,900,false]])(
    'applies the warning or pause at %d GB', (gb, level, allowed) => {
      expect(budget(Number(gb) * GB)).toEqual({
        level, allowed, remainingGB: Math.max(0,1000 - Number(gb)),
        estimatedCostUSD: gb === 1050 ? 2.5 : 0,
      });
    });

  it('counts outbound traffic for the whole account, holds the cutoff, and resets in the new month', async () => {
    const api = vi.fn().mockResolvedValueOnce(graphql({ turn: [row(899)], sfu: [row(1)] }))
      .mockResolvedValueOnce(graphql({ turn: [row(898)], sfu: [] }))
      .mockResolvedValueOnce(graphql({ turn: [], sfu: [] }));
    vi.stubGlobal('fetch', api);
    const denied = await totals({}, now);
    expect(denied.allowed).toBe(false);
    expect((await totals({}, now + 60000, denied)).allowed).toBe(false);
    expect((await totals({}, Date.parse('2027-01-01T00:00:00Z'), denied)).usedBytes).toBe(0);
  });

  it('isolates the game, daily and lobby breakdowns from other TURN keys', async () => {
    const rows = [row(12), row(50, 'other')];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(graphql({ game: rows, daily: rows, rooms: rows })));
    const traffic = await breakdown({ TURN_ID: 'game' }, '2026-12-20');
    expect(traffic.game).toEqual({ out: 12*GB, in: 24*GB });
    expect(traffic.rooms).toEqual([{id:'anonymous', ...traffic.game}]);
    expect(traffic.daily).toEqual([{day:'2026-12-20', ...traffic.game}]);
  });

  it('allows only fresh successful analytics checks and shares concurrent checks', async () => {
    const api = vi.fn().mockResolvedValueOnce(graphql({ turn: [], sfu: [] }))
      .mockResolvedValueOnce(Response.json({ errors:[{ message: 'unavailable' }] }));
    vi.stubGlobal('fetch', api);
    vi.spyOn(console,'warn').mockImplementation(() => {});
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
    const meter = new RelayMeter({ storage: storage() }, {});
    const checks = await Promise.all([meter.usage(), meter.usage()]);
    expect(checks.every(x => x.allowed)).toBe(true);
    clock.mockReturnValue(now + 29000);
    expect((await meter.usage()).allowed).toBe(true);
    expect(api).toHaveBeenCalledTimes(1);
    clock.mockReturnValue(now + 31000);
    expect(await meter.usage()).toMatchObject({ allowed:false, unavailable:true });
    expect(api).toHaveBeenCalledTimes(2);
  });

  it('sends one email per reached level to the configured owner and retries failed delivery', async () => {
    const send = vi.fn().mockRejectedValueOnce(new Error('temporarily unavailable')).mockResolvedValue(null);
    vi.spyOn(console,'warn').mockImplementation(() => {});
    const env = { EMAIL:{ send }, ALERT_TO:'owner@example.org' };
    const db = storage();
    const check = (level: number, minutes: number) =>
      notify(env, { level, month:'2026-12', usedBytes:level*GB, allowed:level<900 }, db, now+minutes*60_000);
    await check(0,0);
    await check(500,1);
    await check(500,2);
    expect(send).toHaveBeenCalledTimes(1);
    await check(500,62);
    await check(500,63);
    await check(800,65);
    await check(900,66);
    await check(900,70);
    expect(send).toHaveBeenCalledTimes(4);
    expect(send.mock.calls.every(([message]) => message.to === env.ALERT_TO)).toBe(true);
    expect(db.get('email-2026-12').sent).toBe(900);
  });

  it('refuses anonymous usage reads and keeps usage out of the public login page', async () => {
    const url = 'https://aidistillery.dev/supcar/api/pair/usage';
    const env = { REPORT_KEY:'private-owner-key' };
    expect((await worker.fetch(new Request(url),env)).status).toBe(401);
    const page = await worker.fetch(new Request(url,{headers:{Accept:'text/html'}}),env);
    expect(page.headers.get('Cache-Control')).toContain('no-store');
    expect(await page.text()).not.toContain(env.REPORT_KEY);
  });

  it('never requests credentials when usage is too high, unknown or rate limited', async () => {
    const api = vi.fn();
    vi.stubGlobal('fetch', api);
    const limit = vi.fn().mockResolvedValue({success:true});
    const check = vi.fn().mockResolvedValueOnce(Response.json(budget(900*GB))).mockResolvedValueOnce(Response.json({}));
    const env = { TURN_ID:'game', TURN_SECRET:'private', RELAY_LIMIT:{ limit },
      METER:{ idFromName:vi.fn(),get:()=>({ fetch:check }) } };
    await relay(env,'lobby','ip');
    await relay(env,'lobby','ip');
    limit.mockResolvedValueOnce({success:false});
    await relay(env,'lobby','ip');
    expect(api).not.toHaveBeenCalled();
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('issues separate, expiring credentials for one anonymous lobby', async () => {
    const api = vi.fn().mockImplementation(async (_url, init) => {
      expect(JSON.parse(init.body)).toEqual({ttl:3600,customIdentifier:'lobby'});
      return Response.json({iceServers:[{username:crypto.randomUUID(),credential:'temporary'}]});
    });
    vi.stubGlobal('fetch', api);
    const env = { TURN_ID:'game', TURN_SECRET:'private', RELAY_LIMIT:{limit:async()=>({success:true})},
      METER:{idFromName:vi.fn(),get:()=>({ fetch:async()=>Response.json(budget(0)) })} };
    const result = await relay(env,'lobby','ip');
    expect(api).toHaveBeenCalledTimes(2);
    expect(result.host.username).not.toEqual(result.guest.username);
    expect(JSON.stringify(result)).not.toContain('private');
  });
});
