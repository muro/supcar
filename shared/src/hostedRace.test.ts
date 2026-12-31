import { describe, expect, it, vi } from 'vitest';
import {
  DT, HostedRace, RaceReader, TICK_RATE, TRACKS, type RoomConfig, type TrackId,
} from './index.js';

const config: RoomConfig = {
  mode: 'race', trackId: 'amiga_circuit', weather: 'clear', botCount: 0, isPublic: true,
};
const host = { name: 'Duke', color: '#ff3b30' };
const guest = { name: 'Viper', color: '#00d4ff' };

function setup(options: Partial<RoomConfig> = {}) {
  const local = vi.fn();
  const race = new HostedRace('WIFI', 'host', { ...config, ...options }, local);
  race.addDriver('host', host);
  const resync = vi.fn();
  const reader = new RaceReader(resync);
  const receive = vi.fn((payload: string | ArrayBuffer) => reader.receive(payload));
  race.addDriver('guest', guest, { open: true, bufferedAmount: 0, send: receive }, true);
  race.broadcastState();
  return { race, local, receive, resync };
}

function completeCountdown(race: HostedRace) {
  for (let i = 0; i < 4 * TICK_RATE && race.state.phase === 'countdown'; i++) race.tick();
  expect(race.state.phase).toBe('racing');
}

describe('Room rules shared by WebRTC and Wi-Fi hosts', () => {
  it.each(Object.keys(TRACKS) as TrackId[])('keeps all Sumo spawns inside the ring when selecting %s', trackId => {
    const { race } = setup({ mode: 'sumo', trackId, botCount: 4 });
    expect(race.state.config.trackId).toBe('thunderdome_arena');
    race.handleCommand('host', { type: 'update_config', trackId });
    race.startMatch();
    completeCountdown(race);
    race.tick();
    expect(race.state.cars).toHaveLength(6);
    expect(race.state.cars.every(c => c.alive && !c.eliminated)).toBe(true);
    expect(race.state.arenaRoundTimer).toBe(0);
  });

  it('reserves active match controls for the host, including in public rooms', () => {
    const { race } = setup();
    expect(race.handleCommand('guest', { type: 'start_match' })).toBe(false);
    expect(race.handleCommand('guest', { type: 'rematch' })).toBe(false);
    expect(race.handleCommand('guest', { type: 'update_config', mode: 'sumo' })).toBe(false);
    expect(race.handleCommand('host', { type: 'start_match' })).toBe(true);
    expect(race.handleCommand('guest', { type: 'return_to_lobby' })).toBe(false);
    completeCountdown(race);
    race.state.cars[0].score = 777;
    expect(race.handleCommand('guest', { type: 'return_to_lobby' })).toBe(false);
    expect(race.state.phase).toBe('racing');
    expect(race.state.cars[0].score).toBe(777);
    expect(race.handleCommand('host', { type: 'return_to_lobby' })).toBe(true);
    expect(race.state.phase).toBe('lobby');
    race.startMatch();
    race.state.phase = 'finished';
    expect(race.handleCommand('guest', { type: 'rematch' })).toBe(true);
    expect(race.state.phase).toBe('countdown');
  });

  it('lets drivers replace bots and returns bots when the drivers leave', () => {
    const { race } = setup({ botCount: 5 });
    expect(race.state.cars).toHaveLength(6);
    expect(race.state.cars.filter(c => c.isBot)).toHaveLength(4);
    expect(race.addDriver('guest', guest)).toBe(false);
    race.handleCommand('guest', { type: 'update_player', carClass: 'bike' });
    race.handleCommand('guest', { type: 'toggle_ready' });
    expect(race.state.cars.find(c => c.id === 'guest')).toMatchObject({ ready: true, carClass: 'bike' });
    race.removeHuman('guest');
    expect(race.state.cars.filter(c => c.isBot)).toHaveLength(5);
    race.handleCommand('host', { type: 'update_config', mode: 'sumo' });
    race.handleCommand('host', { type: 'update_config', mode: 'race', trackId: 'slag_foundry' });
    expect(race.state.config.trackId).toBe('slag_foundry');
  });

  it('releases stale controls on both simulations without repeating local events', () => {
    const { race, local, receive, resync } = setup();
    race.startMatch();
    completeCountdown(race);
    const input = { seq: 14, throttle: 1, steer: 0.5, boost: true, fire: true, horn: true };
    race.handleCommand('guest', { type: 'input', input });
    race.tick();
    const car = race.state.cars.find(c => c.id === 'guest')!;
    expect(car.fireHeld).toBe(true);
    for (let i = 0; i < TICK_RATE; i++) race.tick();
    expect(car).toMatchObject({ fireHeld: false, boostHeld: false, lastInputSeq: 14 });
    expect(local.mock.calls.flatMap(([, events]) => events).filter(e => e.type === 'horn')).toHaveLength(2);
    for (let i = 0; i < 3 && race.state.tick % 3 !== 0; i++) race.tick();
    expect(resync).not.toHaveBeenCalled();
    expect(receive.mock.results.at(-1)?.value).toMatchObject({ type: 'state', state: { tick: race.state.tick } });
    race.handleCommand('guest', { type: 'input', input: { ...input, seq: 99 } });
    race.tick();
    expect(car.fireHeld).toBe(true);
    race.state.phaseTimer = DT;
    race.state.cars[0].score = 900;
    race.state.cars[0].lap = 2;
    race.broadcastState();
    race.tick();
    race.handleCommand('guest', { type: 'rematch' });
    completeCountdown(race);
    race.tick();
    expect(car.fireHeld).toBe(false);
    expect(resync).not.toHaveBeenCalled();
  });
});
