import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchPhoneLobbies, guestPairing, hostPairing, watchLocalNetworkAccess } from './pairing.js';
import { iceConfig } from './ice.js';
import { packSdpSignal, unpackSdpSignal, PhoneGuestPeer, type PhoneHostEngine } from './p2p.js';

vi.mock('../../pairing/mode.js', () => ({ INTERNET_PLAY: false }));

describe('Wi-Fi-only phone pairing', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('warns only about a denied local permission and removes the warning after a change', async () => {
    const access = Object.assign(new EventTarget(), { state: 'denied' });
    const query = vi.fn().mockRejectedValueOnce(new TypeError('unsupported')).mockResolvedValue(access);
    vi.stubGlobal('navigator', { permissions: { query } });
    const update = vi.fn();
    await watchLocalNetworkAccess(update);
    expect(query).toHaveBeenLastCalledWith({ name: 'local-network-access' });
    expect(update).toHaveBeenCalledExactlyOnceWith(true);
    access.state = 'granted';
    access.dispatchEvent(new Event('change'));
    expect(update).toHaveBeenLastCalledWith(false);
  });

  it('keeps pairing available when the browser cannot report permissions', async () => {
    vi.stubGlobal('navigator', { permissions: { query: vi.fn().mockRejectedValue(new TypeError('unsupported')) } });
    const update = vi.fn();
    await watchLocalNetworkAccess(update);
    expect(update).not.toHaveBeenCalled();
  });

  function startGuest(connected: boolean) {
    vi.useFakeTimers();
    const location = new URL('https://aidistillery.dev/supcar/');
    vi.stubGlobal('location', location);
    vi.stubGlobal('window', { location });
    const socket = {
      onclose: null as null | ((event: { code: number }) => void),
      onmessage: null as null | ((event: { data: string }) => Promise<void>),
      close: vi.fn(), send: vi.fn(), readyState: 1,
    };
    vi.stubGlobal('WebSocket', class { static OPEN = 1; constructor() { return socket; } });
    const onError = vi.fn();
    const status = vi.fn();
    const answer = vi.fn().mockResolvedValue('SC1.answer');
    const guest = { connected, acceptInviteAndCreateAnswer: answer } as unknown as PhoneGuestPeer;
    const stop = guestPairing('ABCDEF', guest, onError, status);
    return { socket, onError, stop, status, answer, guest };
  }

  it('lets the local connection finish if the lobby code closes after the reply', async () => {
    const { socket, guest, onError, stop } = startGuest(false);
    await socket.onmessage!({ data: JSON.stringify({ type: 'offer', signal: 'SC1.offer' }) });
    expect(socket.send).toHaveBeenCalledOnce();
    socket.onclose!({ code: 4001 });
    vi.advanceTimersByTime(2500);
    expect(onError).not.toHaveBeenCalled();
    Object.assign(guest, { connected: true });
    vi.advanceTimersByTime(10000);
    stop();
    expect(onError).not.toHaveBeenCalled();
  });

  it('stops waiting for an answered invite after the code disconnects', async () => {
    const { socket, onError } = startGuest(false);
    await socket.onmessage!({ data: JSON.stringify({ type: 'offer', signal: 'SC1.offer' }) });
    socket.onclose!({ code: 4001 });
    vi.advanceTimersByTime(8000);
    expect(onError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('lobby code disconnected'));
    vi.advanceTimersByTime(35000);
    expect(onError).toHaveBeenCalledOnce();
  });

  it('preserves only answered invites briefly when the host loses its code connection', async () => {
    const { socket, stop: stopGuest } = startGuest(false);
    stopGuest();
    const host = { createInviteCode: vi.fn().mockResolvedValue('SC1.offer'), acceptAnswerCode: vi.fn(), cancelInvite: vi.fn() };
    const stop = hostPairing(host as unknown as PhoneHostEngine, vi.fn(), vi.fn());
    const receive = (msg: object) => socket.onmessage!({ data: JSON.stringify(msg) });
    await receive({ type: 'join', id: 'first' });
    await receive({ type: 'join', id: 'second' });
    await receive({ type: 'answer', id: 'second', signal: 'SC1.answer' });
    socket.onclose!({ code: 1006 });
    expect(host.cancelInvite).toHaveBeenCalledExactlyOnceWith('first');
    vi.advanceTimersByTime(8000);
    expect(host.cancelInvite).toHaveBeenLastCalledWith('second');
    stop();
  });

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
    expect(onError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('player list'));
  });

  it.each([
    [4000, 'invalid'], [4001, 'host’s lobby code'], [4002, 'expired'],
    [4003, 'full'], [4004, 'relay'], [1006, 'internet access'],
  ] as const)('explains pairing failure %i once', (code, text) => {
    const { socket, onError } = startGuest(false);
    socket.onclose!({ code });
    expect(onError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(text));
    vi.advanceTimersByTime(35000);
    expect(onError).toHaveBeenCalledOnce();
  });

  it('distinguishes no reply from the host from a failed direct Wi-Fi connection', async () => {
    const waiting = startGuest(false);
    vi.advanceTimersByTime(35000);
    expect(waiting.onError).toHaveBeenCalledWith(expect.stringContaining('host did not respond'));
    const connecting = startGuest(false);
    await connecting.socket.onmessage!({ data: JSON.stringify({ type: 'offer', signal: 'SC1.offer' }) });
    expect(connecting.status).toHaveBeenLastCalledWith(expect.stringContaining('Code accepted'));
    vi.advanceTimersByTime(35000);
    expect(connecting.onError).toHaveBeenCalledWith(expect.stringContaining('same Wi-Fi'));
  });

  it('explains a denied network permission without displaying browser internals', async () => {
    const { socket, onError, answer } = startGuest(false);
    answer.mockRejectedValue(new DOMException('details', 'NotAllowedError'));
    await socket.onmessage!({ data: JSON.stringify({ type: 'offer', signal: 'SC1.offer' }) });
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('permissions'));
    expect(onError.mock.calls[0][0]).not.toContain('details');
  });

  it('only reports missing addresses if neither side has one to try', async () => {
    const description = [
      'a=ice-ufrag:AbCd', 'a=ice-pwd:superSecretIcePassword1234',
      'a=fingerprint:sha-256 ' + Array(32).fill('01').join(':'),
      'a=candidate:1 1 udp 100 203.0.113.1 5555 typ host',
    ].join('\r\n');
    const local = description + '\r\na=candidate:2 1 udp 100 phone.local 5555 typ host';
    let reply = description;
    class Peer extends EventTarget {
      iceGatheringState = 'complete';
      localDescription = { sdp: reply };
      setRemoteDescription() {}
      createAnswer() { return this.localDescription; }
      setLocalDescription() {}
      close() {}
    }
    vi.stubGlobal('RTCPeerConnection', Peer);
    const guest = new PhoneGuestPeer({ onOpen: vi.fn(), onMessage: vi.fn(), onClose: vi.fn() });
    const noAddress = packSdpSignal('offer', description);
    await expect(guest.acceptInviteAndCreateAnswer(noAddress)).rejects.toThrow(/Neither phone/);
    await expect(guest.acceptInviteAndCreateAnswer(packSdpSignal('offer', local))).resolves.toMatch(/^SC1\./);
    reply = local;
    await expect(guest.acceptInviteAndCreateAnswer(noAddress)).resolves.toMatch(/^SC1\./);
    guest.close();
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
    expect(guest.acceptInviteAndCreateAnswer).toHaveBeenCalledWith('SC1.offer', undefined, 'code');
    await hostSocket.receive({ type: 'answer', id: '1', signal: 'SC1.answer' });
    vi.advanceTimersByTime(5000);
    expect(hostSocket.send).toHaveBeenCalledExactlyOnceWith(JSON.stringify({ type: 'offer', id: '1', signal: 'SC1.offer' }));
    await hostSocket.receive({ type: 'relay', id: '1' });
    await guestSocket.receive({ type: 'relay' });
    await guestSocket.receive({ type: 'offer', signal: 'SC2.offer' });
    expect(host.createInviteCode).toHaveBeenCalledTimes(1);
    expect(guest.acceptInviteAndCreateAnswer).toHaveBeenCalledTimes(1);
    expect(status.mock.calls.map(([message]) => message)).toEqual([
      'Checking the lobby code…', 'Code accepted. Connecting directly over Wi-Fi…',
    ]);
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
    const reply = { t: 'a', u: 'AbCd', p: 'abc123', f: 'a'.repeat(43), c: ['203.0.113.1:1234', '192.168.1.2:4567'],
      extra: ['203.0.113.2:1234', '10.1.1.5:5432'] };
    const encoded = Buffer.from(JSON.stringify(reply)).toString('base64url');
    const answer = unpackSdpSignal('SC1.' + encoded).sdp;
    expect(answer).not.toContain('203.0.113.');
    expect(answer).toContain('192.168.1.2');
    expect(answer).toContain('10.1.1.5');
    expect(() => unpackSdpSignal('SC2.' + encoded)).toThrow(/same Wi-Fi/);
  });

  it('publishes host lobby details once assigned a code and deduplicates updates', async () => {
    const location = new URL('https://aidistillery.dev/supcar/');
    vi.stubGlobal('location', location);
    vi.stubGlobal('window', { location });
    const socket = {
      onclose: null as null | ((event: { code: number }) => void),
      onmessage: null as null | ((event: { data: string }) => Promise<void>),
      close: vi.fn(), send: vi.fn(), readyState: 1,
    };
    vi.stubGlobal('WebSocket', class { static OPEN = 1; constructor() { return socket; } });
    const host = { createInviteCode: vi.fn(), acceptAnswerCode: vi.fn(), cancelInvite: vi.fn() };
    const handle = hostPairing(host as unknown as PhoneHostEngine, vi.fn(), vi.fn(), {
      hostName: 'PALO', mode: 'race', trackId: 'amiga_circuit', humanCount: 1, totalCars: 1,
    });
    expect(socket.send).not.toHaveBeenCalled();
    await socket.onmessage!({ data: JSON.stringify({ type: 'code', code: 'AB23CD' }) });
    expect(socket.send).toHaveBeenCalledExactlyOnceWith(JSON.stringify({
      type: 'lobby', hostName: 'PALO', mode: 'race', trackId: 'amiga_circuit', humanCount: 1, totalCars: 1,
    }));
    handle.updateLobby({ hostName: 'PALO', mode: 'race', trackId: 'amiga_circuit', humanCount: 1, totalCars: 1 });
    expect(socket.send).toHaveBeenCalledTimes(1);
    handle.updateLobby({ hostName: 'PALO', mode: 'sumo', trackId: 'thunderdome_arena', humanCount: 2, totalCars: 2 });
    expect(socket.send).toHaveBeenCalledTimes(2);
    expect(socket.send).toHaveBeenLastCalledWith(JSON.stringify({
      type: 'lobby', hostName: 'PALO', mode: 'sumo', trackId: 'thunderdome_arena', humanCount: 2, totalCars: 2,
    }));
    handle();
  });

  it('fetches valid Wi-Fi lobbies and returns null when offline', async () => {
    vi.stubGlobal('window', { location: new URL('https://aidistillery.dev/supcar/') });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        lobbies: [
          { code: 'AB23CD', hostName: 'PALO', mode: 'race', trackId: 'amiga_circuit', phase: 'lobby', humanCount: 1, totalCars: 1, maxPlayers: 6, isPublic: true },
          { code: 'BAD', hostName: 'NOPE' },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const list = await fetchPhoneLobbies();
    expect(fetchMock).toHaveBeenCalledWith(new URL('https://aidistillery.dev/supcar/api/pair/lobbies'), { cache: 'no-store' });
    expect(list).toHaveLength(1);
    expect(list?.[0].code).toBe('AB23CD');
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    expect(await fetchPhoneLobbies()).toBeNull();
  });
});
