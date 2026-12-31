import { describe, expect, it } from 'vitest';
import {
  BLUE_SHELL_DAMAGE,
  CAR_CLASSES,
  SURFACES,
  CAR_MAX_HP,
  CAR_MAX_NITRO,
  computeBotInput,
  createCarState,
  createInitialGameState,
  createSimContext,
  DT,
  evaluateDrawbridge,
  evaluatePendulum,
  evaluateTrainCrossing,
  GAME_MODES,
  GameModeId,
  MATCH_DURATION_SEC,
  MG_LOCK_DELAY,
  ORBIT_COUNT,
  pickWeightedKind,
  PickupKind,
  PlayerInput,
  POINTS_CHECKPOINT,
  POINTS_CHECKPOINT_FIRST,
  POINTS_KILL,
  queryTrackPoint,
  rankCars,
  REPAIR_AMOUNT,
  resetCarsForMatch,
  sampleSplineAtDistance,
  stepSingleCarMovement,
  stepSimulation,
  TrackId,
  TRACKS,
} from './index.js';

function makeRaceState(
  trackId: TrackId = 'amiga_circuit',
  mode: GameModeId = 'race'
) {
  const ctx = createSimContext(42);
  const state = createInitialGameState(
    'TEST',
    'p1',
    { trackId, mode, weather: 'clear', botCount: 0, isPublic: true },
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

type Fixture = ReturnType<typeof makeRaceState>;

function drive(input: Partial<PlayerInput> = {}): PlayerInput {
  return { seq: 1, steer: 0, throttle: 0, fire: false, boost: false, ...input };
}

function runTicks({ state, ctx }: Fixture, ticks: number, input = drive()) {
  const inputs = new Map([['p1', input]]);
  for (let i = 0; i < ticks; i++) stepSimulation(state, inputs, ctx);
}

function place(f: Fixture, car: Fixture['p1'], progress: number, speed = 0) {
  const s = sampleSplineAtDistance(f.track, progress);
  Object.assign(car, {
    x: s.x, y: s.y, angle: Math.atan2(s.ty, s.tx), speed, vx: s.tx * speed, vy: s.ty * speed,
    splineDist: s.dist, raceProgress: progress,
  });
}

describe('SUPCAR shared simulation', () => {
  it('places spawn slots cleanly on the road for every circuit', () => {
    for (const trackId of ['amiga_circuit', 'crossroads_brawl', 'slag_foundry', 'drawbridge_gorge'] as const) {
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
    state.cars = [p1]; // Isolate engine speed from bullet knockback.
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

  it('wrecks a 100 HP car in 1.8–2.1s, keeps damaged cars competitive and repairs in ~5s', () => {
    const { state, ctx, p1, p2 } = makeRaceState();
    state.pickups = [];
    p1.x = 1200;
    p1.y = 420;
    p1.angle = 0;
    p2.x = 1380;
    p2.y = 420;
    p2.angle = 0;

    // Measure from the trigger press, including the travel time to a recoiling target.
    const fireInputs = new Map<string, PlayerInput>([
      ['p1', { seq: 1, steer: 0, throttle: 0, fire: true, boost: false }],
      ['p2', { seq: 1, steer: 0, throttle: 0, fire: false, boost: false }],
    ]);
    while (p2.alive && state.time < 2.2) stepSimulation(state, fireInputs, ctx);
    expect(state.time).toBeGreaterThanOrEqual(1.8);
    expect(state.time).toBeLessThanOrEqual(2.1);
    expect(p2.alive).toBe(false);
    expect(p2.x).toBeGreaterThan(1500);
    expect(state.debris.some((d) => d.temporary)).toBe(true);
    expect(state.events.some(e => e.type === 'announce' && e.label === 'FIRST BLOOD')).toBe(true);

    // Damaged car is noticeably slower than healthy car
    const healthy = makeRaceState();
    const damaged = makeRaceState();
    healthy.state.cars = [healthy.p1];
    damaged.state.cars = [damaged.p1];
    damaged.p1.hp = 20;
    const gas = new Map<string, PlayerInput>([
      ['p1', { seq: 1, steer: 0, throttle: 1, fire: false, boost: false }],
    ]);
    for (let i = 0; i < 120; i++) {
      stepSimulation(healthy.state, gas, healthy.ctx, DT);
      stepSimulation(damaged.state, gas, damaged.ctx, DT);
      if (i === 0) expect(damaged.p1.speed / healthy.p1.speed).toBeCloseTo(0.90 + 0.10 * 0.2);
    }
    expect(damaged.p1.speed / healthy.p1.speed).toBeCloseTo(0.88 + 0.12 * 0.2);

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

    // Completing 5 laps finishes the race and awards checkered flag bonus + Roast Podium awards
    p1.lap = 6;
    const scoreBefore = p1.score;
    stepSimulation(state, new Map(), ctx, DT);
    expect(state.phase).toBe('finished');
    expect(p1.score).toBeGreaterThan(scoreBefore);
    expect(state.awards.length).toBeGreaterThan(0);
  });

  it('builds valid splines, racing lines and deterministic hazard previews across all tracks', () => {
    for (const trackId of [
      'amiga_circuit',
      'drawbridge_gorge',
      'crossroads_brawl',
      'thunderdome_arena',
      'slag_foundry',
      'spruce_pass',
    ] as const) {
      const track = TRACKS[trackId];
      expect(track.samples.length).toBeGreaterThan(40);
      for (const s of track.samples) {
        expect(Number.isFinite(s.racingX)).toBe(true);
        expect(Number.isFinite(s.curvature)).toBe(true);
        expect(s.targetSpeed).toBeGreaterThanOrEqual(140);
      }
    }

    const tc = TRACKS.amiga_circuit.trainCrossing!;
    expect(evaluateTrainCrossing(tc, 1.0).phase).toBe('warning');
    expect(evaluateTrainCrossing(tc, tc.warningSec + 1.0).active).toBe(true);

    const db = TRACKS.drawbridge_gorge.drawbridge!;
    expect(evaluateDrawbridge(db, 1.0).phase).toBe('warning');
    expect(evaluateDrawbridge(db, db.warningSec + 0.5).deckRampActive).toBe(true);
    expect(evaluateDrawbridge(db, db.warningSec + 2.0).gapDeadly).toBe(true);
  });

  function sideStrike(hp: number, mode: GameModeId = 'race') {
    const f = makeRaceState('amiga_circuit', mode);
    Object.assign(f.p1, { carClass: 'bike', x: 1200, y: 400, angle: 0 });
    Object.assign(f.p2, { x: 1200, y: 442, angle: 0, hp, nitro: 60 });
    runTicks(f, 1);
    return f;
  }

  it('launches weakened racers farther on hard hits, then lands them wheels down', () => {
    const fresh = sideStrike(100);
    const damaged = sideStrike(88);
    const critical = sideStrike(42);
    expect(fresh.p2.launchVz).toBe(0);
    expect(damaged.p2.hp).toBe(60);
    expect(damaged.p2.launchVz).toBeGreaterThan(0);
    expect(critical.p2.launchVz).toBeGreaterThan(damaged.p2.launchVz);
    expect(critical.p2.vy).toBeGreaterThan(damaged.p2.vy);
    expect(critical.state.events.filter(e => e.type === 'launch')).toHaveLength(1);
    critical.state.cars = [critical.p2];
    runTicks(critical, 45);
    expect(critical.p2.z).toBe(0);
    expect(critical.p2.launchVz).toBe(0);
  });

  it('allows a fresh nitro tap during a launch to cancel sideways motion and lower the nose', () => {
    const f = sideStrike(78);
    const { p2, state, ctx } = f;
    runTicks(f, 4);
    const nitro = p2.nitro;
    const tap = new Map([[p2.id, drive({ boost: true })]]);
    stepSimulation(state, tap, ctx);
    expect(p2.launchVz).toBe(0);
    expect(p2.vx).toBeGreaterThan(200);
    expect(p2.vy).toBeCloseTo(0);
    expect(p2.vz).toBeLessThan(0);
    expect(nitro - p2.nitro).toBeCloseTo(14 + 34 * DT);
    stepSimulation(state, tap, ctx);
    expect(state.events.filter(e => e.type === 'recovery')).toHaveLength(1);
  });

  it('keeps held boost, insufficient nitro, normal jumps and other modes out of recovery', () => {
    for (const conditions of [{ boostHeld: true }, { nitro: 13 }, { launchVz: 0, z: 10, vz: 180 }]) {
      const { state, ctx, p2 } = sideStrike(70);
      Object.assign(p2, conditions);
      stepSimulation(state, new Map([[p2.id, drive({ boost: true })]]), ctx);
      expect(state.events.some(e => e.type === 'recovery')).toBe(false);
      expect(p2.vz).toBeGreaterThan(0);
    }
    expect(sideStrike(70, 'leash').p2.launchVz).toBe(0);
    expect(sideStrike(70, 'sumo').p2.launchVz).toBe(0);
    expect(sideStrike(25).p2.launchVz).toBe(0);
  });

  it('supports Slasher Bike melee cleave, Ben-Hur Chariot wheel scythes, elemental combos, caltrops, ripsaw & flare dodge', () => {
    const { state, ctx, p1, p2 } = makeRaceState();

    // Bike automatic side cleave
    p1.carClass = 'bike';
    p1.x = 1200;
    p1.y = 400;
    p1.angle = 0;
    p2.x = 1200;
    p2.y = 442; // right beside bike
    p2.angle = 0;
    const hpBeforeCleave = p2.hp;
    stepSimulation(state, new Map(), ctx, DT);
    expect(p2.hp).toBe(hpBeforeCleave - 28);
    expect(p2.vy).toBeGreaterThan(300);
    expect(p1.meleeSwingTimer).toBeGreaterThan(0);

    // Chariot Ben-Hur wheel scythes strip enemy orbit missiles on side contact
    p1.carClass = 'chariot';
    p2.orbitMissiles = [{ id: 1, angleOffset: 0, ttl: 5 }];
    p1.x = 1200;
    p1.y = 400;
    p1.vx = 0;
    p1.vy = 180;
    p2.x = 1200;
    p2.y = 432;
    p2.vx = 0;
    p2.vy = 0;
    stepSimulation(state, new Map(), ctx, DT);
    expect(p2.orbitMissiles.length).toBe(0);
    expect(p2.hp).toBe(hpBeforeCleave - 28 - 24);
    expect(state.events.some(e => e.type === 'scythe_grind')).toBe(true);

    // Elemental combos: Oil Slick + Fire/Explosion -> Fire, Water + EMP -> Electrified Water
    p1.x = 1400;
    p1.y = 400;
    p1.angle = 0;
    p1.weapon = 'oil_slick';
    p1.weaponAmmo = 1;
    const fireMap = new Map<string, PlayerInput>([
      ['p1', { seq: 1, steer: 0, throttle: 0, fire: true, boost: false }],
    ]);
    stepSimulation(state, fireMap, ctx, DT);
    expect(state.surfaceZones.some((z) => z.kind === 'oil')).toBe(true);

    // Fire bullet over the oil slick -> ignites into Fire!
    const oilZone = state.surfaceZones.find((z) => z.kind === 'oil')!;
    state.bullets.push({
      id: 888,
      ownerId: 'p1',
      x: oilZone.x,
      y: oilZone.y,
      vx: 100,
      vy: 0,
      ttl: 0.4,
    });
    state.tick = 2; // next tick % 3 === 0 triggers bullet ignition check
    fireMap.get('p1')!.fire = false;
    stepSimulation(state, fireMap, ctx, DT);
    expect(state.surfaceZones.some((z) => z.kind === 'fire')).toBe(true);

    // Water + EMP Nova -> Electrified Water!
    state.surfaceZones.push({
      id: 700,
      kind: 'water',
      x: p1.x + 60,
      y: p1.y,
      radius: 60,
      ttl: 10,
      maxTtl: 10,
      ownerId: null,
    });
    p1.weapon = 'emp_pulse';
    p1.weaponAmmo = 1;
    p1.fireHeld = false;
    fireMap.get('p1')!.fire = true;
    stepSimulation(state, fireMap, ctx, DT);
    expect(state.surfaceZones.some((z) => z.kind === 'electrified_water')).toBe(true);

    // Flare Dodge on Boost snaps incoming missile off course!
    p1.nitro = 80;
    p1.boostHeld = false;
    state.missiles.push({
      id: 909,
      ownerId: 'p2',
      x: p1.x + 120,
      y: p1.y,
      vx: -500,
      vy: 0,
      angle: Math.PI,
      splineDist: p1.splineDist,
      targetId: 'p1',
      ttl: 4,
    });
    fireMap.set('p1', { seq: 2, steer: 0, throttle: 0, fire: false, boost: true });
    stepSimulation(state, fireMap, ctx, DT);
    expect(p1.stats.flareDodges).toBe(1);
    expect(state.missiles[0].flared).toBe(true);
  });

  it('keeps one bomb when the carrier is wrecked before detonation and respawns', () => {
    const f = makeRaceState('thunderdome_arena', 'bomb_tag');
    const { p1, p2, state } = f;
    p1.hasBomb = true;
    p1.hp = 1;
    state.mines.push({ id: 42, ownerId: p2.id, x: p1.x, y: p1.y, armTimer: 0, ttl: 10 });
    runTicks(f, 1);
    expect(p1.alive).toBe(false);
    expect(p1.hasBomb).toBe(false);
    expect(p2.hasBomb).toBe(true);
    runTicks(f, 240);
    expect(p1.alive).toBe(true);
    expect(state.cars.filter(c => c.hasBomb).map(c => c.id)).toEqual([p2.id]);
  });

  it('runs Co-op War Rig Boss Raid, Voltage Ring Sumo, Hot-Fuse Bomb Tag, and Vault Crown Heist cleanly', () => {
    // 1. Co-op Boss Raid: friendly fire disabled & destroying boss triggers coopVictory
    const raid = makeRaceState('amiga_circuit', 'boss_raid');
    resetCarsForMatch(raid.state, raid.ctx);
    raid.state.phase = 'racing';
    raid.state.phaseTimer = 120;
    expect(raid.state.boss?.alive).toBe(true);
    raid.p1.shieldTimer = 0;
    raid.p2.shieldTimer = 0;
    // Friendly bullet should NOT hurt teammate
    raid.state.bullets.push({
      id: 500,
      ownerId: 'p1',
      x: raid.p2.x,
      y: raid.p2.y,
      vx: 100,
      vy: 0,
      ttl: 0.4,
    });
    const hpTeammate = raid.p2.hp;
    stepSimulation(raid.state, new Map(), raid.ctx, DT);
    expect(raid.p2.hp).toBe(hpTeammate);

    // Destroying boss ends match with coopVictory = true
    raid.state.boss!.hp = 2;
    raid.state.bullets.push({
      id: 501,
      ownerId: 'p1',
      x: raid.state.boss!.x,
      y: raid.state.boss!.y,
      vx: 100,
      vy: 0,
      ttl: 0.4,
    });
    stepSimulation(raid.state, new Map(), raid.ctx, DT);
    expect(raid.state.phase).toBe('finished');
    expect(raid.state.coopVictory).toBe(true);

    // 2. Voltage Ring Sumo: ring shrinks and knocking a rival outside eliminates them
    const sumo = makeRaceState('thunderdome_arena', 'sumo');
    resetCarsForMatch(sumo.state, sumo.ctx);
    sumo.state.phase = 'racing';
    sumo.state.phaseTimer = 120;
    const r0 = sumo.state.arenaRadius;
    sumo.p2.x = 100; // far outside arena ring
    sumo.p2.y = 100;
    stepSimulation(sumo.state, new Map(), sumo.ctx, DT);
    expect(sumo.state.arenaRadius).toBeLessThan(r0);
    expect(sumo.p2.eliminated).toBe(true);

    // 3. Hot-Fuse Bomb Tag: bumping transfers bomb to rival
    const bomb = makeRaceState('thunderdome_arena', 'bomb_tag');
    resetCarsForMatch(bomb.state, bomb.ctx);
    bomb.state.phase = 'racing';
    bomb.state.phaseTimer = 120;
    bomb.p1.hasBomb = true;
    bomb.p2.hasBomb = false;
    bomb.p1.x = 1100;
    bomb.p1.y = 1100;
    bomb.p2.x = 1110;
    bomb.p2.y = 1100;
    stepSimulation(bomb.state, new Map(), bomb.ctx, DT);
    expect(bomb.p2.hasBomb).toBe(true);
    expect(bomb.p1.hasBomb).toBe(false);

    // 4. Vault Crown Heist: driving over crown picks it up
    const crown = makeRaceState('thunderdome_arena', 'crown');
    resetCarsForMatch(crown.state, crown.ctx);
    crown.state.phase = 'racing';
    crown.state.phaseTimer = 120;
    crown.p1.x = crown.state.crown!.x;
    crown.p1.y = crown.state.crown!.y;
    stepSimulation(crown.state, new Map(), crown.ctx, DT);
    expect(crown.p1.hasCrown).toBe(true);
    expect(crown.state.crown!.carrierId).toBe('p1');
  });

  it('keeps trailing bots below full throttle and limits nitro to short bursts', () => {
    const f = makeRaceState();
    const { state, p1, p2 } = f;
    p2.isBot = true;
    place(f, p1, 900);
    place(f, p2, 100, 150);
    let boosting = 0;
    for (state.tick = 0; state.tick < 7 * 60; state.tick++) {
      const input = computeBotInput(state, p2, DT);
      expect(input.throttle).toBeLessThan(0.8);
      if (input.boost) boosting++;
    }
    expect(boosting).toBeLessThanOrEqual(42);
    place(f, p2, 100, 315);
    expect(computeBotInput(state, p2, DT).throttle).toBeLessThanOrEqual(0);
  });

  it('gives players time between bot weapon decisions', () => {
    const f = makeRaceState();
    const { state, p1, p2 } = f;
    p2.isBot = true;
    p2.weapon = 'mine';
    place(f, p1, 50);
    place(f, p2, 100, 120);
    const fireTicks: number[] = [];
    for (state.tick = 0; state.tick < 60; state.tick++) {
      if (computeBotInput(state, p2, DT).fire) fireTicks.push(state.tick);
    }
    expect(fireTicks).toHaveLength(2);
    expect(fireTicks[1] - fireTicks[0]).toBe(30);
  });

  it('stress-tests 60Hz bot matches across all six modes and six tracks', () => {
    const scenarios: { trackId: TrackId; mode: GameModeId }[] = [
      { trackId: 'amiga_circuit', mode: 'race' },
      { trackId: 'drawbridge_gorge', mode: 'race' },
      { trackId: 'slag_foundry', mode: 'race' },
      { trackId: 'spruce_pass', mode: 'race' },
      { trackId: 'amiga_circuit', mode: 'leash' },
      { trackId: 'crossroads_brawl', mode: 'boss_raid' },
      { trackId: 'thunderdome_arena', mode: 'sumo' },
      { trackId: 'thunderdome_arena', mode: 'bomb_tag' },
      { trackId: 'thunderdome_arena', mode: 'crown' },
    ];
    const classes = ['light', 'balanced', 'heavy', 'bike', 'chariot'] as const;

    for (const sc of scenarios) {
      const ctx = createSimContext(99);
      const state = createInitialGameState(
        'STRS',
        'b0',
        { trackId: sc.trackId, mode: sc.mode, weather: 'dynamic', botCount: 5, isPublic: true },
        ctx
      );
      const track = TRACKS[sc.trackId];
      for (let i = 0; i < 5; i++) {
        state.cars.push(
          createCarState({
            id: `b${i}`,
            name: `BOT${i}`,
            color: '#ff3b30',
            carClass: classes[i],
            isBot: true,
            slotIndex: i,
            totalSlots: 5,
            track,
          })
        );
      }
      resetCarsForMatch(state, ctx);
      state.phase = 'racing';
      state.phaseTimer = 120;
      const inputs = new Map<string, PlayerInput>();
      // Run 15 seconds (900 ticks at 60Hz)
      for (let t = 0; t < 900; t++) {
        if (state.phase !== 'racing') break;
        for (const car of state.cars) {
          inputs.set(car.id, computeBotInput(state, car, DT));
        }
        stepSimulation(state, inputs, ctx, DT);
      }
      for (const car of state.cars) {
        expect(Number.isFinite(car.x)).toBe(true);
        expect(Number.isFinite(car.y)).toBe(true);
        expect(Number.isFinite(car.vx)).toBe(true);
        expect(Number.isFinite(car.hp)).toBe(true);
      }
      expect(state.surfaceZones.length).toBeLessThanOrEqual(16);
    }
  });
});

describe('Pack racing', () => {
  it.each([
    ['amiga_circuit', 0.35],
    ['drawbridge_gorge', 0.25],
  ] as const)('respawns in place where destroyed on %s without teleporting to the pack', (id, fraction) => {
    const f = makeRaceState(id);
    const { p1, p2, state, track } = f;
    const wreckDist = fraction * track.totalLength;
    place(f, p1, wreckDist);
    place(f, p2, wreckDist + 1800);
    const wreckX = p1.x;
    const wreckY = p1.y;
    const wreckProgress = p1.raceProgress;
    const wreckCp = p1.nextCheckpoint;
    const wreckTotalCp = p1.totalCheckpoints;
    const wreckLap = p1.lap;
    Object.assign(p1, { alive: false, respawnTimer: DT, deaths: 1, nitro: 2 });
    runTicks(f, 1);
    expect(p1.alive).toBe(true);
    expect(Math.hypot(p1.x - wreckX, p1.y - wreckY)).toBeLessThan(2);
    expect(p1.raceProgress).toBeCloseTo(wreckProgress, 0);
    expect(p1.nextCheckpoint).toBe(wreckCp);
    expect(p1.totalCheckpoints).toBe(wreckTotalCp);
    expect(p1.lap).toBe(wreckLap);
    expect(p1.shieldTimer).toBe(2);
    expect(p1.nitro).toBe(65);
    expect(p1.score).toBe(0);
    expect(state.events.some(e => e.type === 'checkpoint' && e.actorId === p1.id)).toBe(false);
  });

  it('steps back just clear of the drawbridge gap if destroyed over open water', () => {
    const f = makeRaceState('drawbridge_gorge');
    const { p1, track } = f;
    const db = track.drawbridge!;
    p1.x = db.x;
    p1.y = db.y;
    p1.splineDist = queryTrackPoint(track, db.x, db.y).nearestSample.dist;
    p1.raceProgress = p1.splineDist;
    Object.assign(p1, { alive: false, respawnTimer: DT, deaths: 1 });
    runTicks(f, 1);
    expect(p1.alive).toBe(true);
    const dx = p1.x - db.x;
    const dy = p1.y - db.y;
    const along = dx * Math.cos(-db.angle) - dy * Math.sin(-db.angle);
    expect(Math.abs(along)).toBeGreaterThan(db.gapLength * 0.5);
    expect(Math.hypot(p1.x - db.x, p1.y - db.y)).toBeLessThan(db.gapLength + 120);
    expect(queryTrackPoint(track, p1.x, p1.y).isOnRoad).toBe(true);
  });

  it('nudges a car wrecked past the barrier back inside right beside the wreck spot', () => {
    const f = makeRaceState('amiga_circuit');
    const { p1, track } = f;
    place(f, p1, 900);
    const q = queryTrackPoint(track, p1.x, p1.y);
    const spec = CAR_CLASSES[p1.carClass];
    const roadX = p1.x;
    const roadY = p1.y;
    p1.x += q.nearestSample.nx * (q.barrierDist + 25);
    p1.y += q.nearestSample.ny * (q.barrierDist + 25);
    Object.assign(p1, { alive: false, respawnTimer: DT, deaths: 1 });
    runTicks(f, 1);
    const after = queryTrackPoint(track, p1.x, p1.y);
    expect(after.distFromCenter).toBeLessThanOrEqual(after.barrierDist - spec.radius + 1);
    expect(Math.hypot(p1.x - roadX, p1.y - roadY)).toBeLessThan(after.barrierDist + 5);
  });

  it('ranks race positions and winner by lap and track progress rather than score', () => {
    const f = makeRaceState('amiga_circuit', 'race');
    const { p1, p2, state, track } = f;
    state.config.laps = 2;
    place(f, p1, track.totalLength * 2 - 40, 260);
    p1.lap = 2;
    p1.totalCheckpoints = track.checkpoints.length * 2;
    p1.nextCheckpoint = 0;
    p1.score = 100;

    place(f, p2, track.totalLength * 1.4, 200);
    p2.lap = 2;
    p2.totalCheckpoints = track.checkpoints.length + 2;
    p2.nextCheckpoint = 2;
    p2.score = 950;

    expect(rankCars(state).map(c => c.id)).toEqual([p1.id, p2.id]);
    runTicks(f, 20, drive({ throttle: 1 }));
    expect(state.phase).toBe('finished');
    expect(state.winnerId).toBe(p1.id);
    expect(rankCars(state)[0].id).toBe(p1.id);
  });

  it('sends blue shells past intermediate cars directly into 1st place', () => {
    const f = makeRaceState('amiga_circuit', 'race');
    const { p1, p2, state, track } = f;
    const p3 = createCarState({
      id: 'p3', name: 'LEADER', color: '#ffd60a', isBot: false, slotIndex: 2, track,
    });
    state.cars.push(p3);
    place(f, p1, 200);
    place(f, p2, 720);
    place(f, p3, 1240);
    p1.weapon = 'blue_shell';
    p1.weaponAmmo = 1;

    runTicks(f, 1, drive({ fire: true }));
    expect(state.missiles).toHaveLength(1);
    expect(state.missiles[0].kind).toBe('blue_shell');
    expect(state.missiles[0].targetId).toBe(p3.id);

    const p2HpBefore = p2.hp;
    const p3HpBefore = p3.hp;
    runTicks(f, 130);
    expect(p2.hp).toBe(p2HpBefore);
    expect(p3.hp).toBeLessThanOrEqual(p3HpBefore - BLUE_SHELL_DAMAGE);
    expect(state.events.some(e => e.type === 'announce' && e.label === 'BLUE SHELL!')).toBe(true);
  });

  it('drops substantially more forward weapons than rear traps', () => {
    const ctx = createSimContext(7);
    const pool: PickupKind[] = [
      'track_missile', 'blue_shell', 'mine', 'orbit_missiles', 'caltrops',
      'oil_slick', 'ripsaw', 'emp_pulse', 'repair', 'nitro',
    ];
    let forward = 0;
    let rear = 0;
    let blueShells = 0;
    for (let i = 0; i < 2000; i++) {
      const k = pickWeightedKind(ctx, pool);
      if (k === 'track_missile' || k === 'ripsaw' || k === 'blue_shell') forward++;
      if (k === 'blue_shell') blueShells++;
      if (k === 'mine' || k === 'caltrops' || k === 'oil_slick') rear++;
    }
    expect(blueShells).toBeGreaterThan(150);
    expect(forward).toBeGreaterThan(rear * 3);
  });

  it('adds 16 nitro/s beyond 320 px across the finish line without changing speed', () => {
    const f = makeRaceState();
    const { p1, p2, track } = f;
    place(f, p1, track.totalLength - 210);
    place(f, p2, track.totalLength + 140);
    p1.angle += Math.PI;
    p1.nextCheckpoint = p2.nextCheckpoint = 1;
    runTicks(f, 60);
    expect(p1.nitro).toBeCloseTo(50 + 7.5 + 16);
    expect(p2.nitro).toBeCloseTo(50 + 7.5);
    expect(p1.speed).toBe(0);
    place(f, p1, track.totalLength - 160);
    p1.angle += Math.PI;
    runTicks(f, 60);
    expect(p1.nitro).toBeCloseTo(81);
  });

  it('rejects a backward checkpoint pass and accepts the next forward pass', () => {
    const f = makeRaceState();
    const { p1, track } = f;
    const cp = track.checkpoints[2];
    p1.nextCheckpoint = 2;
    place(f, p1, cp.splineDist, -220);
    runTicks(f, 1);
    expect(p1.nextCheckpoint).toBe(2);
    expect(p1.score).toBe(0);
    place(f, p1, cp.splineDist, 220);
    runTicks(f, 1);
    expect(p1.nextCheckpoint).toBe(3);
    expect(p1.score).toBe(POINTS_CHECKPOINT + POINTS_CHECKPOINT_FIRST);
  });

  it('awards distance even on the far shoulder beside the shortcut', () => {
    const f = makeRaceState();
    const { p1, track } = f;
    const cp = track.checkpoints[3];
    p1.nextCheckpoint = cp.index;
    place(f, p1, cp.splineDist, 320);
    p1.x += cp.nx * (cp.halfWidth + 5);
    p1.y += cp.ny * (cp.halfWidth + 5);
    runTicks(f, 1);
    expect(Math.hypot(p1.x - cp.x, p1.y - cp.y)).toBeGreaterThan(cp.halfWidth);
    expect(p1.nextCheckpoint).toBe(4);
  });

  it.each(['amiga_circuit', 'drawbridge_gorge'] as const)('awards progress once on the %s service road', trackId => {
    const f = makeRaceState(trackId);
    const { track, p1, state } = f;
    const lane = track.shortcuts[0];
    const cp = track.checkpoints.find(c => c.splineDist > lane.entryDist && c.splineDist < lane.exitDist)!;
    p1.nextCheckpoint = cp.index;
    p1.totalCheckpoints = cp.index;
    place(f, p1, lane.entryDist);
    for (let i = 0; i < lane.points.length - 1; i++) {
      const a = lane.points[i];
      const b = lane.points[i + 1];
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      for (let j = 0; j < 60; j++) {
        Object.assign(p1, {
          x: a.x + (b.x - a.x) * j / 60, y: a.y + (b.y - a.y) * j / 60,
          angle, vx: Math.cos(angle) * 220, vy: Math.sin(angle) * 220,
        });
        runTicks(f, 1);
      }
    }
    expect(p1.nextCheckpoint).toBe(cp.index + 1);
    expect(p1.splineDist).toBeCloseTo(lane.exitDist, -2);
    expect(state.events.filter(e => e.type === 'checkpoint' && e.actorId === p1.id)).toHaveLength(1);
  });

  it('eliminates only beyond 950 px, resets a tight grid and ends on the fourth win', () => {
    const f = makeRaceState('amiga_circuit', 'leash');
    const { p1, p2, state } = f;
    expect(GAME_MODES.leash).toMatchObject({ label: 'Pack Leash', shortLabel: 'LEASH' });
    place(f, p1, 790);
    place(f, p2, -159);
    runTicks(f, 1);
    expect(p2.alive).toBe(true);
    for (let round = 1; round <= 4; round++) {
      place(f, p1, 795);
      place(f, p2, -160);
      runTicks(f, 1);
      expect(p2.eliminated).toBe(true);
      expect(p2.alive).toBe(false);
      expect(p1.score).toBe(100 * round);
      expect(p1.roundWins).toBe(round);
      if (round < 4) {
        expect(state.arenaRoundTimer).toBeGreaterThan(0);
        runTicks(f, 120);
        expect(state.arenaRound).toBe(round + 1);
        expect(state.cars.every(c => c.alive && !c.eliminated && c.hp === c.maxHp)).toBe(true);
        expect(Math.hypot(p1.x - p2.x, p1.y - p2.y)).toBeLessThan(100);
        expect(state.bullets).toHaveLength(0);
      }
    }
    expect(state.phase).toBe('finished');
    expect(state.winnerId).toBe(p1.id);
  });

  it('keeps wrecked racers out for the round and awards the highest score at timeout', () => {
    const f = makeRaceState('slag_foundry', 'leash');
    const { state, track, p1, p2 } = f;
    const third = createCarState({ id: 'p3', name: 'AXEL', color: '#fff', isBot: false, slotIndex: 2, track });
    state.cars.push(third);
    p1.hp = 1;
    state.mines.push({ id: 42, ownerId: p2.id, x: p1.x, y: p1.y, armTimer: 0, ttl: 10 });
    runTicks(f, 150);
    expect(p1.eliminated).toBe(true);
    expect(p1.alive).toBe(false);
    expect(state.arenaRound).toBe(1);
    third.score = 200;
    state.phaseTimer = DT;
    runTicks(f, 1);
    expect(state.phase).toBe('finished');
    expect(state.winnerId).toBe(third.id);
  });
});

describe('Class weapons and combat events', () => {
  it('locks across the wider MG cone and leads a target moving sideways', () => {
    function shot(vy: number) {
      const f = makeRaceState();
      Object.assign(f.p1, { x: 1200, y: 400, angle: 0 });
      Object.assign(f.p2, { x: 1420, y: 470, angle: 0, vy });
      runTicks(f, 1, drive({ fire: true }));
      expect(f.p1.mgTargetId).toBe(f.p2.id);
      return f.state.bullets[0].vy;
    }
    expect(shot(90)).toBeGreaterThan(shot(0) + 40);
  });

  it('uses a short five-pellet flak spread with heavy knockback and a 0.42s cooldown', () => {
    const f = makeRaceState();
    const { p1, p2, state } = f;
    p1.carClass = 'heavy';
    place(f, p1, 360);
    place(f, p2, 448);
    runTicks(f, 1, drive({ fire: true }));
    expect(state.bullets).toHaveLength(5);
    expect(state.bullets.every(b => b.flak && b.ttl < 0.25)).toBe(true);
    expect(p1.mgCooldown).toBe(0.42);
    runTicks(f, 5, drive({ fire: true }));
    expect(p2.hp).toBe(100 - 5 * 7.5);
    expect(p2.vx).toBeGreaterThan(300);
    expect(p2.hitFlashTimer).toBeGreaterThan(0);
    expect(state.events.filter(e => e.type === 'mg_fire')).toHaveLength(1);
  });

  it('charges 14 nitro for a bike dash, caps speed and blocks repeated taps for 0.9s', () => {
    const f = makeRaceState();
    const { p1, state } = f;
    state.cars = [p1];
    state.pickups = [];
    p1.carClass = 'bike';
    place(f, p1, 380, 475);
    const boost = drive({ throttle: 1, boost: true });
    runTicks(f, 1, boost);
    expect(p1.nitro).toBeCloseTo(50 - 14 - 34 * DT);
    expect(p1.lungeCooldown).toBe(0.9);
    expect(Math.hypot(p1.vx, p1.vy)).toBeLessThanOrEqual(500);
    runTicks(f, 1);
    p1.vx = p1.vy = 0;
    const before = p1.nitro;
    runTicks(f, 1, boost);
    expect(p1.nitro).toBeCloseTo(before - 34 * DT);
    expect(p1.speed).toBeLessThan(20);
    runTicks(f, 53);
    p1.nitro = 13;
    runTicks(f, 1, boost);
    expect(p1.lungeCooldown).toBe(0);
    runTicks(f, 1);
    p1.nitro = 30;
    runTicks(f, 1, boost);
    expect(p1.lungeCooldown).toBe(0.9);
  });

  it.each(['balanced', 'heavy'] as const)('charges a supersonic ram against a %s car and enforces cooldown', victimClass => {
    const f = makeRaceState();
    const { p1, p2, state } = f;
    state.pickups = [];
    place(f, p1, 240, 450);
    place(f, p2, 1400);
    const boost = drive({ throttle: 1, boost: true });
    runTicks(f, 22, boost);
    expect(p1.supersonic).toBe(false);
    runTicks(f, 1, boost);
    expect(p1.supersonic).toBe(true);
    place(f, p2, p1.raceProgress + 41);
    p2.carClass = victimClass;
    p2.hp = p2.maxHp = CAR_CLASSES[victimClass].maxHp;
    runTicks(f, 1, boost);
    expect(p2.hp).toBe(victimClass === 'heavy' ? 85 : 0);
    expect(p2.alive).toBe(victimClass === 'heavy');
    expect(p1.demoCooldown).toBe(3.5);
    expect(p1.supersonic).toBe(false);
    expect(state.events.some(e => e.type === 'supersonic_demo' && e.targetId === p2.id)).toBe(true);
    expect(state.events.some(e => e.type === 'announce' && e.label === 'SUPERSONIC DEMO')).toBe(true);
    runTicks(f, 25, boost);
    expect(p1.supersonic).toBe(false);
  });

  it('credits a hard wall slam to the original rammer even after another hit', () => {
    const f = makeRaceState();
    const { p1, p2, state, track } = f;
    const s = sampleSplineAtDistance(track, 420);
    const edge = s.y - s.halfWidthL - s.shoulderL + CAR_CLASSES.balanced.radius;
    Object.assign(p1, { x: s.x, y: edge + 43, angle: -Math.PI / 2, vy: -320 });
    Object.assign(p2, { x: s.x, y: edge + 3, angle: 0 });
    runTicks(f, 1);
    expect(p2.lastRamTime).toBe(state.time);
    expect(p2.lastRammedBy).toBe(p1.id);
    p2.lastDamagedBy = 'other';
    p2.hp = 27;
    runTicks(f, 1);
    expect(state.events.some(e => e.label === 'SLAMMED' && e.value === 28 && e.actorId === p1.id)).toBe(true);
    expect(p2.alive).toBe(false);
    expect(p1.kills).toBe(1);
  });

  it('does not award a wall slam after the 0.6s window', () => {
    const f = makeRaceState();
    const { p1, p2 } = f;
    Object.assign(p2, {
      x: 1300, y: 220, angle: -Math.PI / 2, vy: -330, lastRamTime: -0.6, lastRammedBy: p1.id,
    });
    runTicks(f, 1);
    expect(p2.stats.wallHits).toBe(1);
    expect(p2.hp).toBe(100);
  });

  it('keeps a head-on collision between two supersonic cars from becoming a demo', () => {
    const f = makeRaceState();
    const { p1, p2, state, ctx } = f;
    Object.assign(p1, { x: 1300, y: 400, vx: 450, angle: 0, supersonicTimer: 0.38 });
    Object.assign(p2, { x: 1348, y: 400, vx: -450, angle: Math.PI, supersonicTimer: 0.38 });
    const boost = drive({ throttle: 1, boost: true });
    stepSimulation(state, new Map([[p1.id, boost], [p2.id, boost]]), ctx);
    expect(p1.alive && p2.alive).toBe(true);
    expect(state.events.some(e => e.type === 'supersonic_demo')).toBe(false);
  });

  it('announces chained wrecks, expires the combo, then shuts down a surviving streak', () => {
    const f = makeRaceState();
    const { p1, p2, state } = f;
    for (let i = 0; i < 4; i++) {
      place(f, p2, 1200 + i * 200);
      p2.alive = true;
      p2.hp = 1;
      state.mines.push({ id: 900 + i, ownerId: p1.id, x: p2.x, y: p2.y, armTimer: 0, ttl: 5 });
      runTicks(f, 1);
    }
    expect(state.events.filter(e => e.type === 'announce').map(e => e.label)).toEqual([
      'FIRST BLOOD', 'DOUBLE WRECK', 'TRIPLE WRECK', 'RAMPAGE',
    ]);
    expect(p1.combo).toBe(4);
    runTicks(f, 242);
    expect(p1.combo).toBe(0);
    expect(p1.streak).toBe(4);
    p1.hp = 1;
    state.mines.push({ id: 1000, ownerId: p2.id, x: p1.x, y: p1.y, armTimer: 0, ttl: 5 });
    runTicks(f, 1);
    expect(p1.streak).toBe(0);
    expect(state.events.some(e => e.type === 'announce' && e.label === 'SHUTDOWN')).toBe(true);
  });
});

describe('Player-triggered hazards', () => {
  it('starts a freight ambush by driving over the switch and credits the train takedown', () => {
    const f = makeRaceState();
    const { p1, p2, track, state } = f;
    const tc = track.trainCrossing!;
    const def = track.hazardSwitches[0];
    const sw = state.hazardSwitches[0];
    expect(Math.hypot(tc.x - def.x, tc.y - def.y)).toBeCloseTo(360, -1);
    expect(evaluateTrainCrossing(tc, 4, sw).phase).toBe('clear');
    Object.assign(p1, { x: def.x, y: def.y, angle: Math.PI });
    Object.assign(p2, { x: tc.x, y: tc.y, angle: 0 });
    runTicks(f, 1);
    expect(sw).toMatchObject({ phase: 'warning', triggeredBy: 'p1', cooldown: def.cooldownSec });
    expect(state.events.some(e => e.type === 'train_horn' && e.actorId === p1.id)).toBe(true);
    runTicks(f, 60);
    expect(evaluateTrainCrossing(tc, state.time, sw).active).toBe(true);
    runTicks(f, 40);
    expect(p2.alive).toBe(false);
    expect(p1.kills).toBe(1);
    expect(state.events.some(e => e.type === 'announce' && e.label === 'TRAIN TAKEDOWN' && e.actorId === p1.id)).toBe(true);
    runTicks(f, 100);
    expect(sw.phase).toBe('ready');
    expect(sw.cooldown).toBeGreaterThan(0);
    expect(state.events.filter(e => e.type === 'train_horn')).toHaveLength(1);
    resetCarsForMatch(state, f.ctx);
    expect(state.hazardSwitches[0]).toMatchObject({ phase: 'ready', cooldown: 0, triggeredBy: null });
  });

  it.each([1.5, 3.5])('checks train ram credit for a hit %s seconds before impact', age => {
    const f = makeRaceState();
    const { state, track, p1, p2 } = f;
    const tc = track.trainCrossing!;
    const def = track.hazardSwitches[0];
    const rammer = createCarState({ id: 'p3', name: 'AXEL', color: '#fff', isBot: false, slotIndex: 2, track });
    state.cars.push(rammer);
    Object.assign(p1, { x: def.x, y: def.y, angle: Math.PI / 2 });
    runTicks(f, 95);
    Object.assign(p2, {
      x: tc.x, y: tc.y, angle: 0, lastRammedBy: rammer.id, lastRamTime: state.time - age,
    });
    runTicks(f, 1);
    expect(p2.alive).toBe(false);
    expect(rammer.kills).toBe(age < 3 ? 1 : 0);
    expect(p1.kills).toBe(age < 3 ? 0 : 1);
  });

  it('fires a real MG shot at the drawbridge switch and opens a deadly gap', () => {
    const f = makeRaceState('drawbridge_gorge');
    const { p1, p2, track, state } = f;
    const db = track.drawbridge!;
    const def = track.hazardSwitches[0];
    const sw = state.hazardSwitches[0];
    expect(Math.hypot(db.x - def.x, db.y - def.y)).toBeCloseTo(340, -1);
    expect(evaluateDrawbridge(db, 5, sw).phase).toBe('closed');
    Object.assign(p1, { x: def.x - 114, y: def.y, angle: 0 });
    runTicks(f, 1, drive({ fire: true }));
    runTicks(f, 5);
    expect(sw).toMatchObject({ phase: 'warning', triggeredBy: p1.id });
    expect(state.events.some(e => e.type === 'drawbridge_alarm')).toBe(true);
    expect(state.bullets).toHaveLength(0);
    runTicks(f, 96);
    expect(evaluateDrawbridge(db, state.time, sw).gapDeadly).toBe(true);
    Object.assign(p2, { x: db.x, y: db.y, angle: 0 });
    runTicks(f, 1);
    expect(p2.alive).toBe(false);
    expect(state.events.some(e => e.type === 'water_splash' && e.targetId === p2.id)).toBe(true);
  });

  it('lets a pursuer clear the open bridge using the bypass ramp', () => {
    const f = makeRaceState('drawbridge_gorge');
    const { state, track, p1, p2 } = f;
    const db = track.drawbridge!;
    const def = track.hazardSwitches[0];
    const ramp = db.bypassRamp;
    Object.assign(p2, { x: def.x, y: def.y, angle: Math.PI / 2 });
    runTicks(f, 130);
    expect(evaluateDrawbridge(db, state.time, state.hazardSwitches[0]).gapDeadly).toBe(true);
    Object.assign(p1, {
      x: ramp.x, y: ramp.y, angle: ramp.angle,
      vx: Math.cos(ramp.angle) * 325, vy: Math.sin(ramp.angle) * 325,
    });
    runTicks(f, 38, drive({ throttle: 1 }));
    expect(p1.x).toBeGreaterThan(db.x + db.gapLength / 2);
    expect(p1.alive).toBe(true);
    expect(p1.stats.airTime).toBeGreaterThan(0.5);
    expect(state.events.some(e => e.type === 'jump' && e.actorId === p1.id)).toBe(true);
  });

  it('swings the ladle for 1.3s, burns a 280 by 88 strip for 5s and lets shots reopen the crust', () => {
    const f = makeRaceState('slag_foundry');
    const { p1, p2, track, state } = f;
    const def = track.hazardSwitches[0];
    const sw = state.hazardSwitches[0];
    const ladle = track.slagLadle!;
    Object.assign(p1, { x: def.x, y: def.y, angle: Math.PI });
    Object.assign(p2, { x: ladle.x + 120, y: ladle.y, angle: 0 });
    runTicks(f, 1);
    expect(sw.phase).toBe('warning');
    expect(sw.activeTimer).toBeCloseTo(1.3);
    const startAngle = sw.angle;
    runTicks(f, 77);
    expect(sw.angle).not.toBeCloseTo(startAngle);
    expect(state.surfaceZones).toHaveLength(0);
    runTicks(f, 1);
    const z = state.surfaceZones[0];
    expect(z).toMatchObject({ kind: 'slag', length: 280, width: 88, ownerId: p1.id, maxTtl: 5 });
    expect(sw.phase).toBe('active');
    runTicks(f, 60);
    expect(p2.hp).toBeCloseTo(84);
    expect(p2.burnTimer).toBeGreaterThan(0);
    runTicks(f, 240);
    expect(p2.hp).toBeCloseTo(20);
    expect(z.kind).toBe('slag_crust');
    state.bullets.push({ id: 1234, ownerId: p2.id, x: z.x - 110, y: z.y, vx: 100, vy: 0, ttl: 0.4 });
    runTicks(f, 1);
    expect(z).toMatchObject({ kind: 'slag', ownerId: p2.id, ttl: 5 });
    expect(state.bullets).toHaveLength(0);
    const hydrant = state.props.find(p => p.kind === 'hydrant' && Math.hypot(p.x - z.x, p.y - z.y) < 100)!;
    Object.assign(p1, { x: hydrant.x + 4, y: hydrant.y });
    runTicks(f, 1);
    expect(hydrant.active).toBe(false);
    expect(z.kind).toBe('steam');
    expect(state.events.some(e => e.type === 'steam_puff' && e.label === 'STEAM BLAST!')).toBe(true);
    expect(Math.hypot(p1.vx, p1.vy)).toBeGreaterThan(250);
  });

  it('grants 12% speed and 20% grip only inside the strip and respects its rotation', () => {
    const f = makeRaceState('slag_foundry');
    const { p1, p2, track } = f;
    const ladle = track.slagLadle!;
    const crust = {
      id: 87, kind: 'slag_crust' as const, x: ladle.x, y: ladle.y, radius: 44,
      length: 280, width: 88, angle: Math.PI / 2, ttl: 10, maxTtl: 10, ownerId: null,
    };
    for (const [car, dx, dy] of [[p1, 0, 75], [p2, 75, 0]] as const) {
      Object.assign(car, { x: crust.x + dx, y: crust.y + dy, vx: 363, vy: 24, angle: 0 });
      stepSingleCarMovement(car, drive({ throttle: 1 }), track, DT, 'clear', [crust]);
    }
    expect(p1.vx).toBeCloseTo(325 * 1.12);
    expect(p1.vy).toBeCloseTo(24 * Math.exp(-10.5 * SURFACES.concrete.grip * 1.2 * DT));
    expect(p2.vx).toBeLessThan(363);
    expect(p2.vy).toBeCloseTo(24 * Math.exp(-10.5 * SURFACES.concrete.grip * DT));
  });

  it('keeps Foundry corners narrow, drifts on the conveyor and hits once per pendulum swing', () => {
    const f = makeRaceState('slag_foundry');
    const { track, p1, p2 } = f;
    const widths = track.samples.flatMap(s => [s.halfWidthL, s.halfWidthR]);
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(92);
    expect(Math.max(...widths)).toBeLessThanOrEqual(112);
    const belt = track.conveyor!;
    Object.assign(p1, { x: belt.x, y: belt.y, angle: belt.angle });
    const pendulum = track.pendulum!;
    const ball = evaluatePendulum(pendulum, DT);
    const repeat = evaluatePendulum(pendulum, DT + pendulum.periodSec);
    expect(repeat.x).toBeCloseTo(ball.x);
    expect(repeat.y).toBeCloseTo(ball.y);
    Object.assign(p2, { x: ball.x, y: ball.y });
    runTicks(f, 1);
    expect(p1.vy * Math.cos(belt.angle) - p1.vx * Math.sin(belt.angle)).toBeCloseTo(belt.push * DT);
    expect(p2.hp).toBe(62);
    expect(Math.hypot(p2.vx, p2.vy)).toBeGreaterThan(200);
    runTicks(f, 1);
    expect(p2.hp).toBe(62);
  });
});
