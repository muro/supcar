import { describe, expect, it } from 'vitest';
import {
  CAR_CLASSES,
  CAR_MAX_HP,
  CAR_MAX_NITRO,
  computeBotInput,
  createCarState,
  createInitialGameState,
  createSimContext,
  DT,
  MATCH_DURATION_SEC,
  MG_LOCK_DELAY,
  ORBIT_COUNT,
  PlayerInput,
  POINTS_CHECKPOINT,
  POINTS_CHECKPOINT_FIRST,
  POINTS_KILL,
  queryTrackPoint,
  REPAIR_AMOUNT,
  resetCarsForMatch,
  stepSimulation,
  TRACKS,
} from './index.js';

function makeRaceState(trackId: 'amiga_circuit' | 'crossroads_brawl' = 'amiga_circuit') {
  const ctx = createSimContext(42);
  const state = createInitialGameState(
    'TEST',
    'p1',
    { trackId, botCount: 0, isPublic: true },
    ctx
  );
  state.phase = 'racing';
  state.phaseTimer = 120;
  const track = TRACKS[trackId];
  const p1 = createCarState({
    id: 'p1',
    name: 'DUKE',
    color: '#ff3b30',
    isBot: false,
    slotIndex: 0,
    track,
  });
  const p2 = createCarState({
    id: 'p2',
    name: 'VIPER',
    color: '#00d4ff',
    isBot: false,
    slotIndex: 1,
    track,
  });
  p1.shieldTimer = 0;
  p2.shieldTimer = 0;
  state.cars.push(p1, p2);
  return { state, ctx, p1, p2, track };
}

describe('SUPCAR shared simulation', () => {
  it('places spawn slots cleanly on the road for both tracks', () => {
    for (const trackId of ['amiga_circuit', 'crossroads_brawl'] as const) {
      const { p1, p2, track } = makeRaceState(trackId);
      expect(queryTrackPoint(track, p1.x, p1.y).isOnRoad).toBe(true);
      expect(queryTrackPoint(track, p2.x, p2.y).isOnRoad).toBe(true);
      expect(track.checkpoints.length).toBeGreaterThanOrEqual(8);
    }
  });

  it('auto-fires machine gun only after aim lock delay when rival is straight ahead', () => {
    const { state, ctx, p1, p2 } = makeRaceState();
    // Place p2 straight ahead of p1 inside MG range
    p1.x = 1200;
    p1.y = 420;
    p1.angle = 0;
    p2.x = 1420;
    p2.y = 420;
    p2.angle = 0;

    const idleInputs = new Map<string, PlayerInput>([
      ['p1', { seq: 1, steer: 0, throttle: 0, fire: false, boost: false }],
      ['p2', { seq: 1, steer: 0, throttle: 0, fire: false, boost: false }],
    ]);

    // Step for half the lock delay — MG must NOT fire yet (player has to hold aim!)
    const halfTicks = Math.floor((MG_LOCK_DELAY * 0.5) / DT);
    for (let i = 0; i < halfTicks; i++) {
      stepSimulation(state, idleInputs, ctx, DT);
    }
    expect(p1.mgTargetId).toBe('p2');
    expect(state.bullets.length).toBe(0);

    // Hold aim past MG_LOCK_DELAY — MG opens fire automatically without pressing Fire!
    for (let i = 0; i < halfTicks + 6; i++) {
      stepSimulation(state, idleInputs, ctx, DT);
    }
    expect(state.bullets.some((b) => b.ownerId === 'p1')).toBe(true);
  });

  it('drops armed mines, blasts rivals, and lets airborne ramp-jumping cars clear mines', () => {
    const { state, ctx, p1, p2 } = makeRaceState();
    p1.x = 1300;
    p1.y = 420;
    p1.angle = 0;
    p1.weapon = 'mine';
    p1.weaponAmmo = 3;

    // Single Fire button drops mine behind p1
    const inputs = new Map<string, PlayerInput>([
      ['p1', { seq: 1, steer: 0, throttle: 0, fire: true, boost: false }],
      ['p2', { seq: 1, steer: 0, throttle: 0, fire: false, boost: false }],
    ]);
    stepSimulation(state, inputs, ctx, DT);
    expect(state.mines.length).toBe(1);
    expect(p1.weaponAmmo).toBe(2);

    // Wait for mine to arm
    inputs.get('p1')!.fire = false;
    for (let i = 0; i < 40; i++) {
      stepSimulation(state, inputs, ctx, DT);
    }
    const mine = state.mines[0];
    expect(mine.armTimer).toBe(0);

    // Airborne p2 passing over the mine does NOT trigger it!
    p2.x = mine.x;
    p2.y = mine.y;
    p2.z = 30;
    stepSimulation(state, inputs, ctx, DT);
    expect(state.mines.length).toBe(1);
    expect(p2.hp).toBe(CAR_MAX_HP);

    // Grounded p2 hits the mine and takes heavy damage
    p2.z = 0;
    stepSimulation(state, inputs, ctx, DT);
    expect(state.mines.length).toBe(0);
    expect(p2.hp).toBeLessThan(CAR_MAX_HP);
  });

  it('launches track-following missiles that home onto rivals ahead', () => {
    const { state, ctx, p1, p2 } = makeRaceState();
    p1.x = 1100;
    p1.y = 410;
    p1.angle = 0;
    p1.weapon = 'track_missile';
    p1.weaponAmmo = 2;

    p2.x = 1360;
    p2.y = 430;
    p2.angle = 0;

    const inputs = new Map<string, PlayerInput>([
      ['p1', { seq: 1, steer: 0, throttle: 0, fire: true, boost: false }],
      ['p2', { seq: 1, steer: 0, throttle: 0, fire: false, boost: false }],
    ]);
    stepSimulation(state, inputs, ctx, DT);
    expect(state.missiles.length).toBe(1);
    expect(p1.weaponAmmo).toBe(1);

    inputs.get('p1')!.fire = false;
    for (let i = 0; i < 45; i++) {
      stepSimulation(state, inputs, ctx, DT);
    }
    expect(p2.hp).toBeLessThan(CAR_MAX_HP);
  });

  it('activates orbiting missiles that intercept incoming enemy track missiles', () => {
    const { state, ctx, p1, p2 } = makeRaceState();
    p1.x = 1300;
    p1.y = 420;
    p1.weapon = 'orbit_missiles';
    p1.weaponAmmo = 1;
    p2.x = 2000;
    p2.y = 1200;

    const inputs = new Map<string, PlayerInput>([
      ['p1', { seq: 1, steer: 0, throttle: 0, fire: true, boost: false }],
      ['p2', { seq: 1, steer: 0, throttle: 0, fire: false, boost: false }],
    ]);
    stepSimulation(state, inputs, ctx, DT);
    expect(p1.orbitMissiles.length).toBe(ORBIT_COUNT);

    // Place an incoming enemy missile right onto one of p1's orbiting missiles
    const om = p1.orbitMissiles[0];
    state.missiles.push({
      id: 999,
      ownerId: 'p2',
      x: p1.x + Math.cos(om.angleOffset) * 50,
      y: p1.y + Math.sin(om.angleOffset) * 50,
      vx: -600,
      vy: 0,
      angle: Math.PI,
      splineDist: p1.splineDist,
      targetId: 'p1',
      ttl: 4,
    });

    inputs.get('p1')!.fire = false;
    stepSimulation(state, inputs, ctx, DT);

    // Incoming enemy missile was intercepted, p1 took 0 damage, and 2 orbiters remain!
    expect(state.missiles.length).toBe(0);
    expect(p1.hp).toBe(CAR_MAX_HP);
    expect(p1.orbitMissiles.length).toBe(ORBIT_COUNT - 1);
  });

  it('supports repair & nitro pickups, wreck drops, and checkpoint brawl scoring', () => {
    const { state, ctx, p1, p2, track } = makeRaceState();
    p1.hp = 40;
    p1.nitro = 10;

    // Place repair + nitro pickups right under p1
    state.pickups = [
      { id: 101, x: p1.x, y: p1.y, kind: 'repair', active: true, respawnTimer: 0, temporary: true, ttl: 10 },
      { id: 102, x: p1.x + 2, y: p1.y, kind: 'nitro', active: true, respawnTimer: 0, temporary: true, ttl: 10 },
    ];

    const inputs = new Map<string, PlayerInput>();
    stepSimulation(state, inputs, ctx, DT);
    expect(p1.hp).toBe(40 + REPAIR_AMOUNT);
    expect(p1.nitro).toBeGreaterThan(75);
    expect(p1.nitro).toBeLessThanOrEqual(CAR_MAX_NITRO);

    // Crossing checkpoint 0 awards base + leader bonus
    const cp0 = track.checkpoints[0];
    p1.x = cp0.x;
    p1.y = cp0.y;
    stepSimulation(state, inputs, ctx, DT);
    expect(p1.score).toBe(POINTS_CHECKPOINT + POINTS_CHECKPOINT_FIRST);

    // Wrecking p2 via mine awards POINTS_KILL and drops a temporary repair/nitro loot crate!
    const scoreBefore = p1.score;
    p2.hp = 20;
    p2.x = 1600;
    p2.y = 400;
    state.mines.push({ id: 201, ownerId: 'p1', x: 1600, y: 400, armTimer: 0, ttl: 10 });
    stepSimulation(state, inputs, ctx, DT);

    expect(p2.alive).toBe(false);
    expect(p1.kills).toBe(1);
    expect(p1.score).toBe(scoreBefore + POINTS_KILL);
    expect(
      state.pickups.some((p) => p.temporary && (p.kind === 'repair' || p.kind === 'nitro'))
    ).toBe(true);
  });

  it('caps cruise speed to controllable arcade pace and slides smoothly along walls without pinball bounce', () => {
    const { state, ctx, p1 } = makeRaceState();
    const inputs = new Map<string, PlayerInput>([
      ['p1', { seq: 1, steer: 0, throttle: 1, fire: false, boost: false }],
    ]);
    // Accelerate straight for 2 seconds
    for (let i = 0; i < 120; i++) {
      stepSimulation(state, inputs, ctx, DT);
    }
    expect(p1.speed).toBeGreaterThan(240);
    expect(p1.speed).toBeLessThanOrEqual(340);

    // Push car diagonally into outer wall and verify it slides instead of bouncing violently back
    p1.x = 1500;
    p1.y = 200; // outside top straight barrier
    p1.vx = 260;
    p1.vy = -180;
    p1.angle = -0.5;
    stepSimulation(state, inputs, ctx, DT);
    // Outward velocity removed cleanly without huge inward rebound
    expect(p1.vy).toBeGreaterThanOrEqual(-5);
    expect(p1.vy).toBeLessThan(35);
    expect(p1.vx).toBeGreaterThan(180);
  });

  it('destroys a standard car in ~5s of sustained gunfire, slows damaged cars, and repairs in ~5s when stopped', () => {
    const { state, ctx, p1, p2 } = makeRaceState();
    p1.x = 1200;
    p1.y = 420;
    p1.angle = 0;
    p2.x = 1380;
    p2.y = 420;
    p2.angle = 0;

    // Sustained manual MG fire from p1 into p2: still alive at 3s, destroyed by ~5.8s
    const fireInputs = new Map<string, PlayerInput>([
      ['p1', { seq: 1, steer: 0, throttle: 0, fire: true, boost: false }],
      ['p2', { seq: 1, steer: 0, throttle: 0, fire: false, boost: false }],
    ]);
    for (let i = 0; i < 180; i++) {
      stepSimulation(state, fireInputs, ctx, DT); // 3.0s
    }
    expect(p2.alive).toBe(true);
    expect(p2.hp).toBeGreaterThan(15);
    expect(p2.hp).toBeLessThan(65);

    // Damaged car is noticeably slower than healthy car
    const healthy = makeRaceState();
    const damaged = makeRaceState();
    damaged.p1.hp = 20;
    const gas = new Map<string, PlayerInput>([
      ['p1', { seq: 1, steer: 0, throttle: 1, fire: false, boost: false }],
    ]);
    for (let i = 0; i < 120; i++) {
      stepSimulation(healthy.state, gas, healthy.ctx, DT);
      stepSimulation(damaged.state, gas, damaged.ctx, DT);
    }
    expect(damaged.p1.speed).toBeLessThan(healthy.p1.speed * 0.78);

    // Continue gunfire another ~2.8s -> p2 is destroyed right around 5s total
    for (let i = 0; i < 170; i++) {
      stepSimulation(state, fireInputs, ctx, DT);
    }
    expect(p2.alive).toBe(false);
    // Wreck scatters temporary debris chunks
    expect(state.debris.some((d) => d.temporary)).toBe(true);

    // Stop-in-place field repair: 0 -> 100% takes ~5s (from 20 HP -> 100 HP in ~4.4s including 0.35s engage)
    const rep = makeRaceState();
    rep.p1.hp = 20;
    rep.p1.vx = 0;
    rep.p1.vy = 0;
    const stop = new Map<string, PlayerInput>([
      ['p1', { seq: 1, steer: 0, throttle: 0, fire: false, boost: false }],
    ]);
    for (let i = 0; i < 150; i++) {
      stepSimulation(rep.state, stop, rep.ctx, DT); // 2.5s
    }
    expect(rep.p1.repairing).toBe(true);
    expect(rep.p1.hp).toBeGreaterThan(55);
    expect(rep.p1.hp).toBeLessThan(75);
    for (let i = 0; i < 160; i++) {
      stepSimulation(rep.state, stop, rep.ctx, DT); // total ~5.1s
    }
    expect(rep.p1.hp).toBe(rep.p1.maxHp);
  });

  it('supports heavy armored car class, debris light damage, gentler off-road speed, and fair bot start stagger', () => {
    const { state, ctx, p1, track } = makeRaceState();
    const heavy = createCarState({
      id: 'heavy1',
      name: 'TANK',
      color: '#ff9f0a',
      carClass: 'heavy',
      isBot: true,
      slotIndex: 2,
      track,
    });
    expect(heavy.maxHp).toBe(CAR_CLASSES.heavy.maxHp);
    expect(heavy.maxHp).toBeGreaterThan(p1.maxHp);
    state.cars.push(heavy);

    // Hitting debris deals small damage and clears temporary debris
    heavy.shieldTimer = 0;
    const hpBefore = heavy.hp;
    state.debris.push({
      id: 777,
      x: heavy.x,
      y: heavy.y,
      angle: 0,
      radius: 13,
      active: true,
      respawnTimer: 0,
      temporary: true,
      ttl: 15,
    });
    stepSimulation(state, new Map(), ctx, DT);
    expect(heavy.hp).toBeLessThan(hpBefore);
    expect(hpBefore - heavy.hp).toBeLessThanOrEqual(6);
    expect(state.debris.some((d) => d.id === 777)).toBe(false);

    // On match reset, humans are placed in front slots and bots pause briefly at race start so pack launches together
    resetCarsForMatch(state, ctx);
    expect(state.cars[0].isBot).toBe(false);
    state.phase = 'racing';
    state.phaseTimer = MATCH_DURATION_SEC - 0.1; // 0.1s after GO
    const botInput = computeBotInput(state, heavy, DT);
    expect(botInput.throttle).toBe(0);
    expect(botInput.boost).toBe(false);
  });

  it('continues past 500 points and finishes when a car completes all target laps', () => {
    const { state, ctx, p1 } = makeRaceState();
    state.config.laps = 5;
    p1.score = 650;
    p1.lap = 3;
    stepSimulation(state, new Map(), ctx, DT);
    // Does NOT cut off early at 500 pts!
    expect(state.phase).toBe('racing');

    // Completing 5 laps finishes the race and awards checkered flag bonus
    p1.lap = 6;
    const scoreBefore = p1.score;
    stepSimulation(state, new Map(), ctx, DT);
    expect(state.phase).toBe('finished');
    expect(p1.score).toBeGreaterThan(scoreBefore);
  });
});
