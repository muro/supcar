import { afterEach, describe, expect, it, vi } from 'vitest';
import { guestPairing, hostPairing } from './pairing.js';
import { iceConfig } from './ice.js';
import { packSdpSignal, unpackSdpSignal, type PhoneGuestPeer, type PhoneHostEngine } from './p2p.js';

vi.mock('../../pairing/mode.js', () => ({ INTERNET_PLAY: false }));

describe('Wi-Fi-only phone pairing', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function startGuest(connected: boolean) {
    vi.useFakeTimers();
    const location = new URL('https://aidistillery.dev/supcar/');
    vi.stubGlobal('location', location);
    vi.stubGlobal('window', { location });
    const socket = { onclose: null as null | ((event: { code: number }) => void), close: vi.fn() };
    vi.stubGlobal('WebSocket', class { constructor() { return socket; } });
    const onError = vi.fn();
    const guest = { connected } as PhoneGuestPeer;
    const stop = guestPairing('ABCDEF', guest, onError, vi.fn());
    return { socket, onError, stop };
  }

  it('keeps an open game channel while the first roster is in flight and the host starts', () => {
    const { socket, onError, stop } = startGuest(true);
    socket.onclose!({ code: 4001 });
    vi.advanceTimersByTime(1500);
    expect(onError).not.toHaveBeenCalled();
    stop(); // The guest received the roster.
    vi.advanceTimersByTime(35000);
    expect(onError).not.toHaveBeenCalled();
  });

  it('still times out if a connected guest never gets a roster', () => {
    const { socket, onError } = startGuest(true);
    socket.onclose!({ code: 4001 });
    vi.advanceTimersByTime(35000);
    expect(onError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Could not reach the host'));
  });

  it('reports a closed code immediately when the game channel never opened', () => {
    const { socket, onError } = startGuest(false);
    socket.onclose!({ code: 4001 });
    expect(onError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Code unavailable'));
    vi.advanceTimersByTime(35000);
    expect(onError).toHaveBeenCalledOnce();
  });

  it('keeps lobby codes but never upgrades a local join to internet play', async () => {
    vi.useFakeTimers();
    const location = new URL('https://aidistillery.dev/supcar/');
    vi.stubGlobal('location', location);
    vi.stubGlobal('window', { location });
    const sockets: Socket[] = [];
    class Socket {
      static OPEN = 1;
      readyState = 1;
      send = vi.fn();
      close = vi.fn();
      onmessage!: (event: { data: string }) => Promise<void>;
      receive(message: object) { return this.onmessage({ data: JSON.stringify(message) }); }
      constructor(_url: URL, readonly protocol: string) { sockets.push(this); }
    }
    vi.stubGlobal('WebSocket', Socket);
    const host = { createInviteCode: vi.fn().mockResolvedValue('SC1.offer'), acceptAnswerCode: vi.fn(), cancelInvite: vi.fn() };
    const guest = { acceptInviteAndCreateAnswer: vi.fn().mockResolvedValue('SC1.answer') };
    const showCode = vi.fn();
    const status = vi.fn();
    const stopHost = hostPairing(host as unknown as PhoneHostEngine, showCode, status);
    const stopGuest = guestPairing('ABCDEF', guest as unknown as PhoneGuestPeer, vi.fn(), status);
    const [hostSocket, guestSocket] = sockets;
    expect(sockets.map(socket => socket.protocol)).toEqual(['supcar', 'supcar-ABCDEF']);
    await hostSocket.receive({ type: 'code', code: 'ABCDEF' });
    expect(showCode).toHaveBeenCalledWith('ABCDEF');
    await hostSocket.receive({ type: 'join', id: '1', online: true });
    expect(host.createInviteCode).toHaveBeenCalledWith('1', undefined);
    await guestSocket.receive({ type: 'offer', signal: 'SC1.offer' });
    expect(guest.acceptInviteAndCreateAnswer).toHaveBeenCalledWith('SC1.offer', undefined);
    await hostSocket.receive({ type: 'answer', id: '1', signal: 'SC1.answer' });
    vi.advanceTimersByTime(5000);
    expect(hostSocket.send).toHaveBeenCalledExactlyOnceWith(JSON.stringify({ type: 'offer', id: '1', signal: 'SC1.offer' }));
    await hostSocket.receive({ type: 'relay', id: '1' });
    await guestSocket.receive({ type: 'relay' });
    await guestSocket.receive({ type: 'offer', signal: 'SC2.offer' });
    expect(host.createInviteCode).toHaveBeenCalledTimes(1);
    expect(guest.acceptInviteAndCreateAnswer).toHaveBeenCalledTimes(1);
    expect(status).not.toHaveBeenCalled();
    stopGuest();
    stopHost();
  });

  it('keeps public host addresses out of local offers and replies', () => {
    expect(iceConfig({})).toEqual({ iceServers: [] });
    expect(iceConfig({ relay: { urls: 'turn:relay.example' } })).toEqual({ iceServers: [] });
    const sdp = [
      'a=ice-ufrag:AbCd', 'a=ice-pwd:superSecretIcePassword1234',
      'a=fingerprint:sha-256 ' + Array(32).fill('01').join(':'),
      'a=candidate:1 1 udp 100 203.0.113.1 1111 typ host',
      'a=candidate:2 1 udp 100 2001:db8::12 2222 typ host',
      'a=candidate:3 1 udp 100 phone.local 3333 typ host',
    ].join('\r\n');
    const offer = packSdpSignal('offer', sdp, true);
    expect(offer).toMatch(/^SC1\./);
    const local = unpackSdpSignal(offer).sdp;
    expect(local).toContain('phone.local');
    expect(local).not.toMatch(/203\.0\.113|2001:db8/);
    const reply = { t: 'a', u: 'AbCd', p: 'abc123', f: 'a'.repeat(43), c: ['203.0.113.1:1234', '192.168.1.2:4567'] };
    const encoded = Buffer.from(JSON.stringify(reply)).toString('base64url');
    const answer = unpackSdpSignal('SC1.' + encoded).sdp;
    expect(answer).not.toContain('203.0.113.1');
    expect(answer).toContain('192.168.1.2');
    expect(() => unpackSdpSignal('SC2.' + encoded)).toThrow(/same Wi-Fi/);
  });
});
