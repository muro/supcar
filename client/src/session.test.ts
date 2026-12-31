import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCarState, createInitialGameState, createSimContext, DT, LAN_RECONNECT_MS, RACE_STREAM,
  stepSingleCarMovement, TRACKS, type ClientMessage, type ServerMessage,
} from '@supcar/shared';
import { NetworkClient } from './network.js';
import { packSdpSignal } from './p2p.js';
import { loadGarageProfile, RoomRewards } from './cosmetics.js';

function racing() {
  const state = createInitialGameState('ABCD', 'driver', {
    trackId: 'thunderdome_arena', mode: 'sumo', botCount: 0, weather: 'clear', isPublic: true,
  }, createSimContext(45));
  state.phase = 'racing';
  state.cars.push(createCarState({
    id: 'driver', name: 'AXEL', color: '#ffffff', isBot: false,
    slotIndex: 0, track: TRACKS.thunderdome_arena,
  }));
  return state;
}

function client() {
  const sockets: Socket[] = [];
  class Socket extends EventTarget {
    static OPEN = 1;
    static CONNECTING = 0;
    readyState = 1;
    onmessage?: (event: MessageEvent) => Promise<void>;
    sent: ClientMessage[] = [];
    constructor() { super(); sockets.push(this); }
    send(data: string) { this.sent.push(JSON.parse(data)); }
    receive(data: ServerMessage) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) })); }
    close() { this.readyState = 3; this.dispatchEvent(new Event('close')); }
  }
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', Socket);
  vi.stubGlobal('window', { location: new URL('http://localhost/') });
  const cb = {
    onRoomList: vi.fn(), onRoomJoined: vi.fn(), onServerStatus: vi.fn(), onPeerCountChange: vi.fn(),
    onPhoneCode: vi.fn(), onPairingStatus: vi.fn(), onHostAddress: vi.fn(), onError: vi.fn(), onState: vi.fn(), onReconnecting: vi.fn(),
  };
  const net = new NetworkClient(cb);
  net.connect();
  const state = racing();
  const joined = { type: 'room_joined', playerId: 'driver', roomCode: state.roomCode, state } as const;
  sockets[0].receive({ type: 'welcome', playerId: 'driver', resumeToken: 'original' });
  sockets[0].receive(joined);
  sockets[0].receive({ type: 'state', state });
  return { net, cb, sockets, joined, state };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Guest driving and room recovery', () => {
  function joiningByCode() {
    const { net, cb, sockets, joined } = client();
    vi.stubGlobal('location', window.location);
    const sdp = [
      'a=ice-ufrag:AbCd', 'a=ice-pwd:testPassword',
      'a=fingerprint:sha-256 ' + Array(32).fill('01').join(':'),
      'a=candidate:1 1 udp 100 phone.local 3333 typ host',
    ].join('\r\n');
    const peers: Peer[] = [];
    class Peer extends EventTarget {
      iceGatheringState = 'complete';
      iceConnectionState = 'checking';
      connectionState = 'connecting';
      localDescription = { sdp };
      constructor() { super(); peers.push(this); }
      setLocalDescription() {}
      setRemoteDescription() {}
      createAnswer() { return this.localDescription; }
      close = vi.fn();
      fail() {
        this.iceConnectionState = this.connectionState = 'failed';
        this.dispatchEvent(new Event('connectionstatechange'));
      }
      open() {
        const channel = Object.assign(new EventTarget(), {
          label: 'supcar', readyState: 'open', send: vi.fn(), close: vi.fn(),
        });
        this.dispatchEvent(Object.assign(new Event('datachannel'), { channel }));
        channel.dispatchEvent(new Event('open'));
        return channel;
      }
    }
    vi.stubGlobal('RTCPeerConnection', Peer);
    net.joinPhoneCode('ABCDEF', 'Sky', '#ffffff', 'heavy', {});
    const offer = async (candidate = 'phone.local 3333') => {
      const offerSdp = [
        'a=ice-ufrag:AbCd', 'a=ice-pwd:testPassword',
        'a=fingerprint:sha-256 ' + Array(32).fill('01').join(':'),
        ...(candidate ? [`a=candidate:1 1 udp 100 ${candidate} typ host`] : []),
      ].join('\r\n');
      const data = JSON.stringify({ type: 'offer', signal: packSdpSignal('offer', offerSdp) });
      await sockets.at(-1)!.onmessage!(new MessageEvent('message', { data }));
      return peers.at(-1)!;
    };
    return { net, cb, sockets, offer, joined };
  }

  it('reports the host IP address and port from the offer and updates on retry', async () => {
    const { cb, offer } = joiningByCode();
    const first = await offer('192.168.1.42 51234');
    expect(cb.onHostAddress).toHaveBeenLastCalledWith('192.168.1.42:51234');
    first.fail();
    vi.advanceTimersByTime(1000);
    const second = await offer('192.168.1.42 59876');
    expect(cb.onHostAddress).toHaveBeenLastCalledWith('192.168.1.42:59876');
    Object.assign(second, {
      getStats: async () => new Map<string, object>([
        ['t', { type: 'transport', selectedCandidatePairId: 'pair' }],
        ['pair', { localCandidateId: 'self', remoteCandidateId: 'peer' }],
        ['peer', { address: '192.168.1.42', port: 59876 }],
      ]),
    });
    second.open();
    await Promise.resolve();
    expect(cb.onHostAddress).toHaveBeenLastCalledWith('192.168.1.42:59876');
  });

  it('retries a failed phone join once and sends just one join on an already-open channel', async () => {
    const { net, cb, sockets, offer, joined } = joiningByCode();
    const first = await offer();
    first.fail();
    expect(first.close).toHaveBeenCalledOnce();
    expect(cb.onError).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(3); // LAN, first code attempt, retry.
    const second = await offer();
    first.fail();
    const channel = second.open();
    expect(channel.send).toHaveBeenCalledOnce();
    expect(JSON.parse(channel.send.mock.calls[0][0])).toMatchObject({
      type: 'join_room', name: 'Sky', carClass: 'heavy', steeringChannel: false,
    });
    channel.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(joined) }));
    vi.advanceTimersByTime(40000);
    expect(net.latestState?.roomCode).toBe(joined.roomCode);
    expect(cb.onError).not.toHaveBeenCalled();
    second.fail();
    vi.advanceTimersByTime(2000);
    expect(sockets).toHaveLength(3);
    expect(cb.onError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Lost the host'));
  });

  it('does not restart a cancelled phone join', async () => {
    const { net, cb, sockets, offer } = joiningByCode();
    (await offer()).fail();
    net.leaveSession();
    vi.advanceTimersByTime(40000);
    expect(sockets).toHaveLength(2);
    expect(cb.onError).not.toHaveBeenCalled();
  });

  it('recovers when only the Wi-Fi connection reports failure, ignoring a temporary disconnect', async () => {
    const { sockets, offer } = joiningByCode();
    const peer = await offer();
    peer.iceConnectionState = 'disconnected';
    peer.dispatchEvent(new Event('iceconnectionstatechange'));
    vi.advanceTimersByTime(2000);
    expect(sockets).toHaveLength(2);
    peer.iceConnectionState = 'failed';
    peer.dispatchEvent(new Event('iceconnectionstatechange'));
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(3);
  });

  it('reports an unreachable Wi-Fi peer after the last attempt and stops', async () => {
    const { cb, sockets, offer } = joiningByCode();
    (await offer()).fail();
    vi.advanceTimersByTime(1000);
    (await offer()).fail();
    vi.advanceTimersByTime(40000);
    expect(sockets).toHaveLength(3);
    expect(cb.onError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('over Wi-Fi'));
  });

  it('distinguishes a dropped game channel from a browser setup failure', async () => {
    const { cb, offer } = joiningByCode();
    (await offer()).open().dispatchEvent(new Event('close'));
    vi.advanceTimersByTime(1000);
    const peer = await offer();
    peer.open().dispatchEvent(new Event('close'));
    peer.fail();
    expect(cb.onError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('before the player list'));
  });

  it('explains when the browser cannot finish setting up a connection', async () => {
    const { cb, offer } = joiningByCode();
    (await offer()).fail();
    vi.advanceTimersByTime(1000);
    const peer = await offer();
    peer.connectionState = 'failed';
    peer.dispatchEvent(new Event('connectionstatechange'));
    expect(cb.onError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('browser'));
  });

  it('distinguishes a working Wi-Fi route from a game channel that never opened', async () => {
    const { cb, offer } = joiningByCode();
    (await offer()).fail();
    vi.advanceTimersByTime(1000);
    const peer = await offer();
    peer.iceConnectionState = 'connected';
    peer.dispatchEvent(new Event('iceconnectionstatechange'));
    peer.connectionState = 'failed';
    peer.dispatchEvent(new Event('connectionstatechange'));
    expect(cb.onError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('phones reached each other'));
  });

  it('recognizes a blocked Wi-Fi path when Chrome reports disconnected ICE before peer failure', async () => {
    const { cb, offer } = joiningByCode();
    for (let i = 0; i < 2; i++) {
      const peer = await offer();
      peer.iceConnectionState = 'disconnected';
      peer.dispatchEvent(new Event('iceconnectionstatechange'));
      expect(cb.onError).not.toHaveBeenCalled();
      peer.connectionState = 'failed';
      peer.dispatchEvent(new Event('connectionstatechange'));
      vi.advanceTimersByTime(1000);
    }
    expect(cb.onError).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('over Wi-Fi'));
  });

  it('snaps a returning driver to the host position even when a bike is next to the wreck', () => {
    const { net, state, sockets } = client();
    const car = state.cars[0];
    const bike = createCarState({
      id: 'rival', name: 'SAM', color: '#15865d', carClass: 'bike', isBot: false,
      slotIndex: 1, track: TRACKS.thunderdome_arena,
    });
    Object.assign(bike, { x: car.x, y: car.y });
    state.cars.unshift(bike);
    Object.assign(car, { alive: false, deaths: 1, hp: 0, vx: 45 });
    sockets[0].receive({ type: 'state', state });
    Object.assign(car, { alive: true, hp: car.maxHp, x: car.x + 95, vx: 0, shieldTimer: 2 });
    sockets[0].receive({ type: 'state', state });
    const rendered = net.getInterpolatedState(performance.now())!;
    expect(rendered.cars[0]).toMatchObject({ id: 'rival', carClass: 'bike' });
    expect(rendered.cars[1]).toEqual(car);
    expect(net.predictedCar).toEqual(car);
  });

  it('discards old movement for both drivers if the network skipped the wreck', () => {
    const { net, sockets, state } = client();
    state.cars.push(createCarState({
      id: 'rival', name: 'SAM', color: '#15865d', carClass: 'bike', isBot: false,
      slotIndex: 1, track: TRACKS.thunderdome_arena,
    }));
    sockets[0].receive({ type: 'state', state });
    net.predictLocalStep({ seq: 9, throttle: 1, steer: 0, boost: false, fire: false }, DT);
    for (const car of state.cars) {
      car.deaths++;
      car.x += 70;
    }
    sockets[0].receive({ type: 'state', state });
    expect(net.getInterpolatedState(performance.now())!.cars).toEqual(state.cars);
  });

  it('predicts Sumo movement and boost at full speed between snapshots', () => {
    const { net, sockets, state } = client();
    const car = state.cars[0];
    for (let seq = 1; seq <= 60; seq++) {
      const input = { seq, steer: 0, throttle: 1, boost: true, fire: false };
      net.predictLocalStep(input, DT);
      stepSingleCarMovement(car, input, TRACKS.thunderdome_arena, DT, 'clear', [], 'sumo');
      car.lastInputSeq = seq;
      state.tick++;
      if (seq % 3 === 0) sockets[0].receive({ type: 'state', state });
    }
    expect(car.speed).toBeGreaterThan(400);
    expect(net.predictedCar?.speed).toBeCloseTo(car.speed);
    expect(net.predictedCar?.y).toBeCloseTo(car.y);
    expect(net.predictedCar?.boosting).toBe(true);
  });

  it('drops stale prediction and resumes with the old token and restored driver', () => {
    const { net, cb, sockets, joined } = client();
    sockets[0].close();
    expect(net.latestState).toBeNull();
    expect(net.predictedCar).toBeNull();
    expect(cb.onReconnecting).toHaveBeenCalledWith(true);
    vi.advanceTimersByTime(1000);
    sockets[1].receive({ type: 'welcome', playerId: 'new', resumeToken: 'next' });
    expect(sockets[1].sent).toContainEqual({ type: 'resume_room', token: 'original', stream: RACE_STREAM });
    sockets[1].receive(joined);
    expect(net.playerId).toBe('driver');
    expect(net.latestState?.roomCode).toBe('ABCD');
    expect(cb.onRoomJoined).toHaveBeenLastCalledWith('ABCD', joined.state, 'ws', true);
    vi.advanceTimersByTime(LAN_RECONNECT_MS);
    expect(cb.onError).not.toHaveBeenCalled();
  });

  it('leaves a lost room cleanly when the Wi-Fi host stays offline', () => {
    const { net, cb, sockets } = client();
    sockets[0].close();
    vi.advanceTimersByTime(LAN_RECONNECT_MS);
    expect(cb.onReconnecting).toHaveBeenLastCalledWith(false);
    expect(cb.onError).toHaveBeenCalledWith(expect.stringContaining('Join the lobby again'));
    expect(net.latestState).toBeNull();
  });

  it('keeps a phone session when the background LAN socket closes', () => {
    const { net, cb, sockets, state } = client();
    net.startPhoneHost({ config: state.config, name: 'Host', color: '#ff3b30', startImmediately: true });
    sockets[0].close();
    expect(net.latestState?.phase).toBe('countdown');
    expect(net.mode).toBe('phone_host');
    expect(cb.onReconnecting).not.toHaveBeenCalled();
    net.leaveSession();
  });

  it('awards two separate timed games ending at the same tick and ignores repeated results', () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() });
    const profile = loadGarageProfile();
    const state = racing();
    state.phase = 'finished';
    state.tick = 9181;
    for (let game = 1; game <= 2; game++) {
      const rewards = new RoomRewards(profile);
      expect(rewards.collect(state, 'driver')).toEqual({ xpEarned: 40, scrapEarned: 22 });
      expect(rewards.collect({ ...state }, 'driver')).toBeUndefined();
      expect(profile.races).toBe(game);
      expect(profile.xp).toBe(game * 40);
    }
  });
});
