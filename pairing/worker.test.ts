import { describe, expect, it, vi } from 'vitest';
import worker, { PairRoom, roomCode } from './worker.mjs';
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
});
