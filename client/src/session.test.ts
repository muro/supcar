import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCarState, createInitialGameState, createSimContext, DT, LAN_RECONNECT_MS, RACE_STREAM,
  stepSingleCarMovement, TRACKS, type ClientMessage, type ServerMessage,
} from '@supcar/shared';
import { NetworkClient } from './network.js';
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
    onPhoneCode: vi.fn(), onPairingStatus: vi.fn(), onError: vi.fn(), onState: vi.fn(), onReconnecting: vi.fn(),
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
