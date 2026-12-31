import { describe, expect, it, vi } from 'vitest';
import {
  CAR_PALETTE, computeBotInput, createCarState, createInitialGameState, createSimContext, decodeInput,
  DT, encodeInput, GAME_MODES, MAX_PLAYERS, RaceReader, RaceStream, resetCarsForMatch, TRACKS,
  type GameModeId, type PlayerInput, type RacePeer,
} from './index.js';

function setup(mode: GameModeId = 'race', bots = 0) {
  const ctx = createSimContext(4519);
  const trackId = ['bomb_tag', 'crown', 'sumo'].includes(mode) ? 'thunderdome_arena' : 'amiga_circuit';
  const state = createInitialGameState('WIFI', 'p0', {
    mode, trackId, weather: 'dynamic', botCount: bots, isPublic: false,
  }, ctx);
  const classes = ['bike', 'heavy', 'light', 'chariot', 'balanced', 'bike'] as const;
  for (let i = 0; i < MAX_PLAYERS; i++) {
    state.cars.push(createCarState({
      id: 'p' + i, name: 'Racer ' + i, color: '#ff3b30', carClass: classes[i], isBot: i >= MAX_PLAYERS - bots,
      slotIndex: i, track: TRACKS[trackId],
    }));
  }
  const inputs = new Map<string, PlayerInput>();
  const stream = new RaceStream(state, inputs, ctx);
  const resync = vi.fn();
  const reader = new RaceReader(resync);
  const peer: RacePeer = { compact: true };
  const start = () => {
    const before = { ...ctx };
    resetCarsForMatch(state, ctx);
    return stream.announcement(before)(peer, 'p1');
  };
  const batch = () => {
    let packet;
    do { packet = stream.step(); } while (!packet);
    return packet;
  };
  return { state, inputs, stream, reader, peer, resync, start, batch };
}

describe('Compact race updates', () => {
  it('keeps each of six drivers in the same vehicle through wrecks, respawns and a resync', () => {
    const { state, stream, reader, resync, batch } = setup();
    state.phase = 'racing';
    state.phaseTimer = 120;
    const roster = state.cars.map((car, i) => {
      car.color = CAR_PALETTE[i];
      car.hp = 1;
      state.mines.push({ id: 101 + i, ownerId: 'boss', x: car.x, y: car.y, armTimer: 0, ttl: 10 });
      return { id: car.id, carClass: car.carClass, name: car.name, color: car.color, maxHp: car.maxHp };
    });
    reader.receive(stream.snapshot());
    const check = (alive: boolean) => {
      const packet = reader.receive(batch());
      if (packet?.type !== 'state') throw new Error('Lost guest state');
      const expected = roster.map(driver => ({ ...driver, alive, deaths: 1 }));
      expect(state.cars).toMatchObject(expected);
      expect(packet.state.cars).toMatchObject(expected);
      state.events.length = 0;
    };
    check(false);
    reader.receive(stream.snapshot());
    for (let i = 0; i < 50 && !state.cars[0].alive; i++) {
      if (!reader.receive(batch())) throw new Error('Lost guest during respawn');
      state.events.length = 0;
    }
    check(true);
    expect(resync).not.toHaveBeenCalled();
  });

  it('sends all buttons, signed axes and a full input number in seven bytes', () => {
    const input = { seq: 70001, steer: -0.73, throttle: 0.413, fire: true, boost: false, horn: true };
    const data = encodeInput(input);
    expect(data.byteLength).toBe(7);
    const decoded = decodeInput(new DataView(data));
    expect(decoded).toMatchObject({ seq: input.seq, fire: true, boost: false, horn: true });
    expect(Math.abs(decoded.steer - input.steer)).toBeLessThan(0.004);
    expect(Math.abs(decoded.throttle - input.throttle)).toBeLessThan(0.004);
    expect(() => decodeInput(new DataView(data, 0, 6))).toThrow();
    new DataView(data).setUint8(6, 8);
    expect(() => decodeInput(new DataView(data))).toThrow();
  });

  it('sends the roster once on join and all six ready flags in one byte', () => {
    const { reader, peer, stream, state } = setup();
    peer.joining = true;
    const roster = stream.announcement()(peer, 'p1');
    expect(typeof roster).toBe('string');
    expect((roster as string).length).toBeLessThan(2000);
    expect(reader.receive(roster)).toMatchObject({ type: 'room_joined', playerId: 'p1', roomCode: 'WIFI' });
    state.cars[5].ready = true;
    const ready = stream.announcement('ready')(peer, 'p1');
    expect(ready).toHaveProperty('byteLength', 1);
    const updated = reader.receive(ready);
    if (updated?.type !== 'state') throw new Error('Missing roster');
    expect(updated.state.cars.map(c => c.ready)).toEqual([false, false, false, false, false, true]);
    const legacy = stream.announcement('ready')({}, 'p2');
    expect(JSON.parse(legacy as string)).toMatchObject({ type: 'state', state: { phase: 'lobby' } });
  });

  it.each(Object.keys(GAME_MODES) as GameModeId[])('replays %s including bots, weapons and rematches', mode => {
    const { reader, state, start, inputs, stream, resync } = setup(mode, 1);
    const grid = start();
    expect(reader.receive(grid)).toEqual({ type: 'state', state });
    let bytes = 0;
    let frames = 0;
    let events = 0;
    while (frames < 60 * 65 && state.phase !== 'finished') {
      for (const [i, car] of state.cars.entries()) {
        if (car.isBot || (i > 0 && frames % 2)) continue;
        const input = computeBotInput(state, { ...car }, DT);
        inputs.set(car.id, { ...input, seq: frames + 70000, horn: frames % 200 === 0 });
      }
      frames++;
      const packet = stream.step();
      if (!packet) continue;
      bytes += packet.byteLength;
      const message = reader.receive(packet);
      if (message?.type !== 'state') throw new Error('Lost sync at frame ' + frames);
      events += message.state.events.length;
      if (frames % 600 === 0 || message.state.phase === 'finished') {
        expect(message.state).toEqual(state);
      }
      state.events.length = 0;
    }
    expect(events).toBeGreaterThan(0);
    expect(bytes / frames).toBeLessThan(15);
    expect(resync).not.toHaveBeenCalled();
    expect(reader.receive(start())).toEqual({ type: 'state', state });
  });

  it('requests one fresh state after a gap or a failed check and resumes', () => {
    const { reader, state, stream, resync, batch } = setup();
    state.phase = 'racing';
    state.phaseTimer = 20;
    reader.receive(stream.snapshot());
    batch();
    expect(reader.receive(batch())).toBeNull();
    expect(reader.receive(batch())).toBeNull();
    expect(resync).toHaveBeenCalledTimes(1);
    reader.receive(stream.snapshot());
    while (state.tick < 27) expect(reader.receive(batch())).toBeTruthy();
    const bad = new Uint8Array(batch());
    bad[bad.length - 1] ^= 1;
    expect(reader.receive(bad.buffer)).toBeNull();
    expect(resync).toHaveBeenCalledTimes(2);
    reader.receive(stream.snapshot());
    expect(reader.receive(batch())).toMatchObject({ type: 'state', state: { tick: 33 } });
  });

  it.each(['x', 'y', 'angle', 'vx', 'vy', 'speed'] as const)('detects and repairs drift in %s at frame 30', key => {
    const { reader, peer, state, start, stream, resync, batch } = setup();
    reader.receive(start());
    // Introduce a mismatch while the countdown keeps the cars still.
    state.cars[3][key] += 0.125;
    while (state.tick < 27) expect(reader.receive(batch())).toBeTruthy();
    expect(resync).not.toHaveBeenCalled();
    expect(reader.receive(batch())).toBeNull();
    expect(state.tick).toBe(30);
    expect(resync).toHaveBeenCalledTimes(1);
    peer.needsSync = true;
    const correction = stream.delivery(batch())(peer, 0)!;
    expect(reader.receive(correction)).toEqual({ type: 'state', state });
    expect(reader.receive(batch())).toEqual({ type: 'state', state });
  });

  it('only sends a recovery snapshot to the guest who fell behind', () => {
    const { reader, stream, peer, state, inputs, start, batch } = setup();
    const other = new RaceReader(() => { throw new Error('Unnecessary resync'); });
    const grid = start();
    reader.receive(grid);
    other.receive(grid);
    inputs.set('p1', { seq: 42, throttle: 1, steer: 0.5, fire: true, boost: false });
    const congested = stream.delivery(batch());
    expect(congested(peer, 40000)).toBeNull();
    other.receive(congested({ compact: true }, 0)!);
    const deliver = stream.delivery(batch());
    const baseline = deliver(peer, 0)!;
    expect(typeof baseline).toBe('string');
    reader.receive(baseline);
    other.receive(deliver({ compact: true }, 0)!);
    const packet = batch();
    expect(reader.receive(packet)).toEqual({ type: 'state', state });
    expect(other.receive(packet)).toEqual({ type: 'state', state });
  });

  it('restarts incomplete batches on a late join and bounds the largest six-player packet', () => {
    const { reader, state, stream, inputs, peer } = setup();
    state.phase = 'racing';
    state.phaseTimer = 120;
    state.tick = 26;
    expect(stream.step()).toBeNull();
    peer.joining = true;
    const join = stream.announcement()(peer, 'p1');
    expect(reader.receive(join)).toEqual({ type: 'room_joined', playerId: 'p1', roomCode: 'WIFI', state });
    state.events.length = 0; // The host consumes events after broadcasting the join.
    for (let i = 1; i <= 3; i++) {
      const axis = i % 2 ? 1 : -1;
      for (const car of state.cars) {
        inputs.set(car.id, { seq: i * 100, steer: axis, throttle: axis, fire: true, boost: true });
      }
      const packet = stream.step();
      if (i < 3) expect(packet).toBeNull();
      else {
        expect(packet?.byteLength).toBe(138);
        expect(reader.receive(packet!)).toEqual({ type: 'state', state });
      }
    }
  });

  it('flushes and verifies the final frame, even between batches', () => {
    const { state, reader, stream, peer } = setup();
    state.phase = 'racing';
    state.phaseTimer = DT / 2;
    state.cars[0].score = 500;
    state.cars[0].lap = 2;
    reader.receive(stream.snapshot());
    const final = stream.step();
    expect(state.phase).toBe('finished');
    expect(final).toBeTruthy();
    expect(reader.receive(stream.delivery(final!)(peer, 50000)!)).toEqual({ type: 'state', state });
  });
});
