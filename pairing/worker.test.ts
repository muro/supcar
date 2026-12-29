import { describe, expect, it, vi } from 'vitest';
import worker, { networkKey, PairRoom, roomCode } from './worker.mjs';
import { PHONE_CODE } from '../client/src/pairing.js';

vi.mock('./mode.ts', () => ({ INTERNET_PLAY: false }));

function socket(tag: string) {
  let attachment: string | null = null;
  return {
    tag, readyState: 1, send: vi.fn(), close: vi.fn(),
    serializeAttachment: (value: string) => { attachment = value; },
    deserializeAttachment: () => attachment,
  };
}

function lobby() {
  const host = socket('host');
  const guests = Array.from({ length: 4 }, () => socket(crypto.randomUUID()));
  const peers = [host, ...guests];
  const room = new PairRoom({
    getWebSockets: (tag?: string) => peers.filter(s => !tag || s.tag === tag),
    getTags: (s: ReturnType<typeof socket>) => [s.tag],
  });
  return { host, guests, room };
}

describe('short phone codes', () => {
  it('uses six unambiguous characters and keeps four-character LAN codes separate', () => {
    for (let i = 0; i < 100; i++) expect(roomCode()).toMatch(PHONE_CODE);
    for (const invalid of ['WIFI', 'ABCDEF7', '10000O', 'SC1.data']) expect(invalid).not.toMatch(PHONE_CODE);
  });

  it('rejects foreign origins, invalid codes and excessive requests before opening a room', async () => {
    const request = (protocol: string, origin = 'https://aidistillery.dev') =>
      new Request('https://aidistillery.dev/supcar/api/pair', {
        headers: { upgrade: 'websocket', origin, 'Sec-WebSocket-Protocol': protocol },
      });
    const env = { ATTEMPTS: { limit: vi.fn().mockResolvedValue({ success: true }) } };
    expect((await worker.fetch(request('supcar', 'https://example.org'), env)).status).toBe(403);
    expect((await worker.fetch(request('supcar-ABCDEFG'), env)).status).toBe(400);
    env.ATTEMPTS.limit.mockResolvedValue({ success: false });
    expect((await worker.fetch(request('supcar-ABCDEF'), env)).status).toBe(429);
  });

  it('pairs four guests independently and sends each answer only to the host', () => {
    const { host, guests, room } = lobby();
    for (const [i, guest] of guests.entries()) {
      room.webSocketMessage(host, JSON.stringify({ type: 'offer', id: guest.tag, signal: 'SC1.offer' + i }));
    }
    for (const [i, guest] of Array.from(guests.entries()).reverse()) {
      expect(guest.send).toHaveBeenCalledExactlyOnceWith(JSON.stringify({ type: 'offer', signal: 'SC1.offer' + i }));
      room.webSocketMessage(guest, JSON.stringify({ type: 'answer', id: 'wrong', signal: 'SC1.answer' + i }));
      expect(host.send).toHaveBeenLastCalledWith(JSON.stringify({ type: 'answer', id: guest.tag, signal: 'SC1.answer' + i }));
    }
    expect(host.send).toHaveBeenCalledTimes(4);
    expect(host.close).not.toHaveBeenCalled();
  });

  it('blocks internet offers and answers even for older clients in Wi-Fi mode', () => {
    const { host, guests, room } = lobby();
    const [guest] = guests;
    room.webSocketMessage(host, JSON.stringify({ type: 'offer', id: guest.tag, signal: 'SC2.offer' }));
    expect(guest.send).not.toHaveBeenCalled();
    guest.serializeAttachment('offered');
    room.webSocketMessage(guest, JSON.stringify({ type: 'answer', signal: 'SC2.answer' }));
    expect(host.send).not.toHaveBeenCalled();
    expect(guest.close).toHaveBeenCalled();
  });

  it('refuses relay retries from an existing online lobby before requesting credentials', async () => {
    const host = socket('host');
    const guest = socket(crypto.randomUUID());
    const limit = vi.fn().mockResolvedValue({ success: false });
    const room = new PairRoom({
      getWebSockets: () => [guest],
      getTags: (s: typeof host) => [s.tag, 'v2', 'key'],
    }, { TURN_ID: 'id', TURN_SECRET: 'secret', RELAY_LIMIT: { limit } });
    const info = { online: true, lobbyId: 'active', answered: { [guest.tag]: Date.now() - 5000 }, issued: 0 };
    host.deserializeAttachment = vi.fn().mockReturnValue(info);
    guest.serializeAttachment('answered');
    await room.webSocketMessage(host, JSON.stringify({ type: 'relay', id: guest.tag }));
    expect(guest.close).toHaveBeenCalledWith(4004, 'Relay unavailable');
    expect(limit).not.toHaveBeenCalled();
  });

  it('acknowledges a closing connection so the race can continue without pairing sockets', () => {
    const { host, guests, room } = lobby();
    const guest = guests[0];
    guest.readyState = 2;
    room.webSocketClose(guest);
    expect(guest.close).toHaveBeenCalledWith(1000);
    expect(host.send).toHaveBeenCalledWith(JSON.stringify({ type: 'left', id: guest.tag }));
    expect(host.close).not.toHaveBeenCalled();
    host.readyState = 2;
    room.webSocketClose(host);
    expect(host.close).toHaveBeenCalledWith(1000);
    expect(guests[1].close).toHaveBeenCalledWith(4001, 'Lobby closed');
  });

  it('rejects unexpected traffic and closes the pairing connections on expiry', () => {
    const { host, guests, room } = lobby();
    room.webSocketMessage(guests[0], JSON.stringify({ type: 'answer', signal: 'SC1.beforeOffer' }));
    room.webSocketMessage(guests[1], JSON.stringify({ type: 'input' }));
    expect(host.send).not.toHaveBeenCalled();
    expect(guests[0].close).toHaveBeenCalled();
    expect(guests[1].close).toHaveBeenCalled();
    room.alarm();
    for (const peer of [host, ...guests]) expect(peer.close).toHaveBeenCalledWith(4002, 'Code expired');
  });

  it('normalizes IPv4, mapped IPv6 and IPv6 /64 prefixes to the same Wi-Fi key', () => {
    expect(networkKey('203.0.113.5')).toBe('203.0.113.5');
    expect(networkKey('::ffff:203.0.113.5')).toBe('203.0.113.5');
    expect(networkKey('::ffff:cb00:7105')).toBe('203.0.113.5');
    expect(networkKey('2a02:1234:5678:9abc::1')).toBe('2a02:1234:5678:9abc/64');
    expect(networkKey('2a02:1234:5678:9abc:dead:beef:1:2')).toBe('2a02:1234:5678:9abc/64');
    expect(networkKey('2001:db8::42')).toBe('2001:0db8:0000:0000/64');
    expect(networkKey('2a02:1234:5678:9abd::1')).not.toBe(networkKey('2a02:1234:5678:9abc::1'));
    expect(networkKey('')).toBe('local');
  });

  it('lists active lobbies on the same network and removes them on close or expiry', async () => {
    const stores = new Map<string, Map<string, unknown>>();
    const makeDirectory = (id: string) => {
      const store = stores.get(id) ?? new Map<string, unknown>();
      stores.set(id, store);
      return new PairRoom({
        storage: {
          get: async (k: string) => store.get(k),
          put: async (k: string, v: unknown) => { store.set(k, v); },
          delete: async (k: string | string[]) => {
            for (const key of Array.isArray(k) ? k : [k]) store.delete(key);
          },
          list: async ({ prefix = '' } = {}) =>
            new Map([...store.entries()].filter(([k]) => k.startsWith(prefix))),
        },
      });
    };
    const env = {
      ATTEMPTS: { limit: vi.fn().mockResolvedValue({ success: true }) },
      ROOMS: {
        idFromName: (name: string) => name,
        get: (id: string) => makeDirectory(id),
      },
    };

    const getLobbies = (ip: string, headers: Record<string, string> = {}) =>
      worker.fetch(new Request('https://aidistillery.dev/supcar/api/pair/lobbies', {
        headers: { 'CF-Connecting-IP': ip, ...headers },
      }), env);

    // Rejects cross-site and non-GET requests.
    expect((await worker.fetch(new Request('https://aidistillery.dev/supcar/api/pair/lobbies', { method: 'POST' }), env)).status).toBe(405);
    expect((await getLobbies('203.0.113.5', { 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403);

    // Register a lobby from a host socket on one Wi-Fi network.
    const host = socket('host');
    const netHash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(networkKey('2a02:1234:5678:9abc::1')))),
      b => b.toString(16).padStart(2, '0')).join('');
    host.serializeAttachment({ code: 'AB23CD', netKey: netHash, expiresAt: Date.now() + 60_000 } as unknown as string);
    const pending: Promise<unknown>[] = [];
    const room = new PairRoom({
      getWebSockets: () => [host],
      getTags: () => ['host'],
      waitUntil: (p: Promise<unknown>) => pending.push(p),
    }, env);

    room.webSocketMessage(host, JSON.stringify({
      type: 'lobby', hostName: '  PALO \n ', mode: 'sumo', trackId: 'thunderdome_arena', humanCount: 2, totalCars: 4,
    }));
    await Promise.all(pending.splice(0));

    // Another phone on the same IPv6 /64 sees the lobby.
    const sameNet = await getLobbies('2a02:1234:5678:9abc:9999::7', { 'Sec-Fetch-Site': 'same-origin' });
    expect(sameNet.status).toBe(200);
    expect(await sameNet.json()).toEqual({
      lobbies: [{
        code: 'AB23CD', hostName: 'PALO', mode: 'sumo', trackId: 'thunderdome_arena',
        phase: 'lobby', humanCount: 2, totalCars: 4, maxPlayers: 6, isPublic: true,
      }],
    });

    // A different Wi-Fi network does not see it.
    const otherNet = await getLobbies('198.51.100.9');
    expect(await otherNet.json()).toEqual({ lobbies: [] });

    // Closing the host removes the lobby immediately.
    room.webSocketClose(host);
    await Promise.all(pending.splice(0));
    const afterClose = await getLobbies('2a02:1234:5678:9abc::2');
    expect(await afterClose.json()).toEqual({ lobbies: [] });

    // Expiry via alarm also removes the lobby.
    room.webSocketMessage(host, JSON.stringify({ type: 'lobby', hostName: 'PALO', mode: 'invalid', trackId: 'bad', humanCount: 9, totalCars: 9 }));
    await Promise.all(pending.splice(0));
    const sanitized = await (await getLobbies('2a02:1234:5678:9abc::2')).json();
    expect(sanitized.lobbies[0]).toMatchObject({ mode: 'race', trackId: 'amiga_circuit', humanCount: 6, totalCars: 6 });
    room.alarm();
    await Promise.all(pending.splice(0));
    expect(await (await getLobbies('2a02:1234:5678:9abc::2')).json()).toEqual({ lobbies: [] });
  });
});
