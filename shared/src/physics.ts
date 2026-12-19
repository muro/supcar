import {
  CAR_CLASSES,
  CAR_MAX_NITRO,
  CAR_RADIUS,
  CarClassId,
  CarState,
  COUNTDOWN_SEC,
  DEBRIS_DAMAGE,
  DEBRIS_RADIUS,
  DEBRIS_RESPAWN_TIME,
  DebrisState,
  DEFAULT_LAPS,
  DT,
  FIELD_REPAIR_DAMAGE_PAUSE,
  FIELD_REPAIR_FULL_TIME,
  FIELD_REPAIR_STOP_DELAY,
  GameEvent,
  GameEventType,
  GameState,
  MATCH_DURATION_SEC,
  MG_BULLET_SPEED,
  MG_BULLET_TTL,
  MG_CONE_RAD,
  MG_COOLDOWN,
  MG_DAMAGE,
  MG_LOCK_DELAY,
  MG_RANGE,
  MINE_AMMO,
  MINE_ARM_TIME,
  MINE_BLAST_RADIUS,
  MINE_DAMAGE,
  MINE_KNOCKBACK,
  MINE_TRIGGER_RADIUS,
  MINE_TTL,
  MISSILE_AMMO,
  MISSILE_BLAST_RADIUS,
  MISSILE_DAMAGE,
  MISSILE_HIT_RADIUS,
  MISSILE_KNOCKBACK,
  MISSILE_SPEED,
  MISSILE_TTL,
  MISSILE_TURN_RATE,
  NITRO_PICKUP_AMOUNT,
  ORBIT_ANGULAR_SPEED,
  ORBIT_COUNT,
  ORBIT_DAMAGE,
  ORBIT_HIT_RADIUS,
  ORBIT_KNOCKBACK,
  ORBIT_RADIUS,
  ORBIT_TTL,
  PICKUP_RESPAWN_TIME,
  PickupKind,
  PickupState,
  PlayerInput,
  POINTS_ASSIST,
  POINTS_CHECKPOINT,
  POINTS_CHECKPOINT_FIRST,
  POINTS_FINISH_FIRST,
  POINTS_KILL,
  POINTS_LAP,
  POST_MATCH_SEC,
  REPAIR_AMOUNT,
  RESPAWN_TIME,
  RoomConfig,
  SPAWN_SHIELD_TIME,
  SpecialWeaponType,
  WRECK_DEBRIS_TTL,
  WRECK_DROP_TTL,
} from './types.js';
import {
  advanceTrackDistance,
  getSpawnTransform,
  queryTrackPoint,
  sampleSplineAtDistance,
  TRACKS,
  TrackDefinition,
} from './tracks.js';

export interface SimContext {
  nextEntityId: number;
  nextEventId: number;
  rngState: number;
}

export function createSimContext(seed = 1337): SimContext {
  return {
    nextEntityId: 1,
    nextEventId: 1,
    rngState: seed >>> 0 || 1,
  };
}

function nextRand(ctx: SimContext): number {
  // Mulberry32-like fast deterministic PRNG
  let t = (ctx.rngState += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function pickWeightedKind(ctx: SimContext, pool: PickupKind[]): PickupKind {
  if (pool.length === 0) return 'track_missile';
  const weights: Record<PickupKind, number> = {
    track_missile: 28,
    mine: 24,
    orbit_missiles: 22,
    repair: 14,
    nitro: 14,
  };
  let total = 0;
  for (const k of pool) total += weights[k] ?? 10;
  let roll = nextRand(ctx) * total;
  for (const k of pool) {
    roll -= weights[k] ?? 10;
    if (roll <= 0) return k;
  }
  return pool[0];
}

export function createInitialPickups(ctx: SimContext, track: TrackDefinition): PickupState[] {
  return track.pickupPads.map((pad) => ({
    id: ctx.nextEntityId++,
    x: pad.x,
    y: pad.y,
    kind: pickWeightedKind(ctx, pad.preferredPool),
    active: true,
    respawnTimer: 0,
    temporary: false,
    ttl: 0,
  }));
}

export function createInitialDebris(ctx: SimContext, track: TrackDefinition): DebrisState[] {
  return track.debrisSpawns.map((d) => ({
    id: ctx.nextEntityId++,
    x: d.x,
    y: d.y,
    angle: d.angle,
    radius: DEBRIS_RADIUS,
    active: true,
    respawnTimer: 0,
    temporary: false,
    ttl: 0,
  }));
}

export function createCarState(opts: {
  id: string;
  name: string;
  color: string;
  carClass?: CarClassId;
  isBot: boolean;
  slotIndex: number;
  track: TrackDefinition;
}): CarState {
  const spawn = getSpawnTransform(opts.track, opts.slotIndex);
  const carClass: CarClassId = opts.carClass && CAR_CLASSES[opts.carClass] ? opts.carClass : 'balanced';
  const spec = CAR_CLASSES[carClass];
  return {
    id: opts.id,
    name: opts.name,
    color: opts.color,
    carClass,
    isBot: opts.isBot,
    connected: true,
    ready: opts.isBot,

    x: spawn.x,
    y: spawn.y,
    vx: 0,
    vy: 0,
    angle: spawn.angle,
    angularVel: 0,
    speed: 0,
    z: 0,
    vz: 0,

    hp: spec.maxHp,
    maxHp: spec.maxHp,
    nitro: 50,
    drifting: false,
    boosting: false,
    offRoad: false,
    repairing: false,
    stillTimer: 0,
    repairBlockTimer: 0,
    launchDelay: opts.isBot ? 0.35 + (opts.slotIndex % 5) * 0.12 : 0,

    alive: true,
    respawnTimer: 0,
    shieldTimer: 0,

    score: 0,
    kills: 0,
    deaths: 0,
    lap: 1,
    nextCheckpoint: 0,
    totalCheckpoints: 0,
    splineDist: spawn.splineDist,

    weapon: null,
    weaponAmmo: 0,
    orbitMissiles: [],

    mgCooldown: 0,
    mgLockTime: 0,
    mgTargetId: null,
    mgBarrelSide: 1,
    fireHeld: false,
    lastInputSeq: 0,

    lastDamagedBy: null,
    lastDamageTime: -99,
    recentAttackers: {},
    stuckTimer: 0,
    unstuckTimer: 0,
  };
}

export function createInitialGameState(
  roomCode: string,
  hostId: string,
  config: RoomConfig,
  ctx: SimContext
): GameState {
  const track = TRACKS[config.trackId];
  return {
    roomCode,
    hostId,
    config: { ...config },
    tick: 0,
    time: 0,
    phase: 'lobby',
    phaseTimer: 0,
    cars: [],
    bullets: [],
    missiles: [],
    mines: [],
    pickups: createInitialPickups(ctx, track),
    debris: createInitialDebris(ctx, track),
    events: [],
    killFeed: [],
    winnerId: null,
    checkpointFirstLapClaimed: {},
  };
}

export function resetCarsForMatch(state: GameState, ctx: SimContext): void {
  const track = TRACKS[state.config.trackId];
  state.bullets = [];
  state.missiles = [];
  state.mines = [];
  state.events = [];
  state.killFeed = [];
  state.winnerId = null;
  state.checkpointFirstLapClaimed = {};
  state.pickups = createInitialPickups(ctx, track);
  state.debris = createInitialDebris(ctx, track);
  state.phase = 'countdown';
  state.phaseTimer = COUNTDOWN_SEC;

  // Put human drivers in the front grid slots so everyone launches together in one visible pack
  state.cars.sort((a, b) => Number(a.isBot) - Number(b.isBot));

  state.cars.forEach((car, idx) => {
    const spawn = getSpawnTransform(track, idx);
    const spec = CAR_CLASSES[car.carClass];
    car.x = spawn.x;
    car.y = spawn.y;
    car.vx = 0;
    car.vy = 0;
    car.angle = spawn.angle;
    car.angularVel = 0;
    car.speed = 0;
    car.z = 0;
    car.vz = 0;
    car.hp = spec.maxHp;
    car.maxHp = spec.maxHp;
    car.nitro = 55;
    car.drifting = false;
    car.boosting = false;
    car.offRoad = false;
    car.repairing = false;
    car.stillTimer = 0;
    car.repairBlockTimer = 0;
    car.launchDelay = car.isBot ? 0.4 + (idx % 5) * 0.14 : 0;
    car.alive = true;
    car.respawnTimer = 0;
    car.shieldTimer = 1.0;
    car.score = 0;
    car.kills = 0;
    car.deaths = 0;
    car.lap = 1;
    car.nextCheckpoint = 0;
    car.totalCheckpoints = 0;
    car.splineDist = spawn.splineDist;
    car.weapon = null;
    car.weaponAmmo = 0;
    car.orbitMissiles = [];
    car.mgCooldown = 0;
    car.mgLockTime = 0;
    car.mgTargetId = null;
    car.fireHeld = false;
    car.lastDamagedBy = null;
    car.lastDamageTime = -99;
    car.recentAttackers = {};
    car.stuckTimer = 0;
    car.unstuckTimer = 0;
  });
}

export function returnStateToLobby(state: GameState, ctx: SimContext): void {
  const track = TRACKS[state.config.trackId];
  state.bullets = [];
  state.missiles = [];
  state.mines = [];
  state.events = [];
  state.killFeed = [];
  state.winnerId = null;
  state.checkpointFirstLapClaimed = {};
  state.pickups = createInitialPickups(ctx, track);
  state.debris = createInitialDebris(ctx, track);
  state.phase = 'lobby';
  state.phaseTimer = 0;

  state.cars.sort((a, b) => Number(a.isBot) - Number(b.isBot));
  state.cars.forEach((car, idx) => {
    const spawn = getSpawnTransform(track, idx);
    const spec = CAR_CLASSES[car.carClass];
    car.x = spawn.x;
    car.y = spawn.y;
    car.vx = 0;
    car.vy = 0;
    car.angle = spawn.angle;
    car.angularVel = 0;
    car.speed = 0;
    car.z = 0;
    car.vz = 0;
    car.hp = spec.maxHp;
    car.maxHp = spec.maxHp;
    car.nitro = 50;
    car.alive = true;
    car.repairing = false;
    car.stillTimer = 0;
    car.repairBlockTimer = 0;
    car.weapon = null;
    car.weaponAmmo = 0;
    car.orbitMissiles = [];
    car.ready = car.isBot;
    car.splineDist = spawn.splineDist;
  });
}

function pushEvent(
  state: GameState,
  ctx: SimContext,
  type: GameEventType,
  x: number,
  y: number,
  extra?: Partial<GameEvent>
): void {
  state.events.push({
    id: ctx.nextEventId++,
    type,
    x,
    y,
    ...extra,
  });
  if (state.events.length > 48) {
    state.events.shift();
  }
}

function pushFeed(state: GameState, ctx: SimContext, text: string, color: string): void {
  state.killFeed.unshift({
    id: ctx.nextEventId++,
    text,
    color,
    time: state.time,
  });
  if (state.killFeed.length > 5) {
    state.killFeed.pop();
  }
}

function findCar(state: GameState, id: string | null): CarState | undefined {
  if (!id) return undefined;
  return state.cars.find((c) => c.id === id);
}

function applyDamage(
  state: GameState,
  ctx: SimContext,
  victim: CarState,
  damage: number,
  attackerId: string | null,
  knockVx = 0,
  knockVy = 0
): void {
  if (!victim.alive || victim.shieldTimer > 0) return;

  const spec = CAR_CLASSES[victim.carClass];
  const scaledDamage = damage * spec.armorDamageMult;
  victim.hp = Math.max(0, victim.hp - scaledDamage);
  victim.vx += knockVx / spec.mass;
  victim.vy += knockVy / spec.mass;
  victim.repairBlockTimer = FIELD_REPAIR_DAMAGE_PAUSE;
  victim.repairing = false;
  victim.stillTimer = 0;

  if (attackerId && attackerId !== victim.id) {
    victim.lastDamagedBy = attackerId;
    victim.lastDamageTime = state.time;
    victim.recentAttackers[attackerId] = state.time;
  }

  pushEvent(state, ctx, 'hit', victim.x, victim.y, {
    actorId: attackerId ?? undefined,
    targetId: victim.id,
    value: Math.max(1, Math.round(scaledDamage)),
  });

  if (victim.hp <= 0) {
    wreckCar(state, ctx, victim, attackerId);
  }
}

function wreckCar(
  state: GameState,
  ctx: SimContext,
  victim: CarState,
  directKillerId: string | null
): void {
  victim.alive = false;
  victim.respawnTimer = RESPAWN_TIME;
  victim.deaths += 1;
  victim.vx *= 0.25;
  victim.vy *= 0.25;
  victim.orbitMissiles = [];
  victim.mgLockTime = 0;
  victim.mgTargetId = null;

  const killerId =
    directKillerId && directKillerId !== victim.id
      ? directKillerId
      : state.time - victim.lastDamageTime <= 4.0
        ? victim.lastDamagedBy
        : null;

  const killer = findCar(state, killerId);
  if (killer) {
    killer.kills += 1;
    killer.score += POINTS_KILL;
    pushFeed(state, ctx, `${killer.name} wrecked ${victim.name} (+${POINTS_KILL})`, killer.color);
  } else {
    pushFeed(state, ctx, `${victim.name} wrecked!`, victim.color);
  }

  // Credit assists to other recent attackers within 3.5 seconds
  for (const [attId, t] of Object.entries(victim.recentAttackers)) {
    if (attId !== killerId && attId !== victim.id && state.time - t <= 3.5) {
      const assister = findCar(state, attId);
      if (assister) {
        assister.score += POINTS_ASSIST;
      }
    }
  }
  victim.recentAttackers = {};

  pushEvent(state, ctx, 'wreck', victim.x, victim.y, {
    actorId: killerId ?? undefined,
    targetId: victim.id,
    label: killer ? `${killer.name} +${POINTS_KILL}` : 'WRECKED',
  });
  pushEvent(state, ctx, 'explosion', victim.x, victim.y, { value: 110 });

  // Drop a bonus Repair or Nitro crate at the wreck location!
  const dropKind: PickupKind = nextRand(ctx) < 0.55 ? 'repair' : 'nitro';
  state.pickups.push({
    id: ctx.nextEntityId++,
    x: victim.x + (nextRand(ctx) - 0.5) * 28,
    y: victim.y + (nextRand(ctx) - 0.5) * 28,
    kind: dropKind,
    active: true,
    respawnTimer: 0,
    temporary: true,
    ttl: WRECK_DROP_TTL,
  });

  // Scatter 3 wreck debris chunks around the crash site that deal light damage if hit!
  for (let i = 0; i < 3; i++) {
    const ang = nextRand(ctx) * Math.PI * 2;
    const dist = 28 + nextRand(ctx) * 44;
    state.debris.push({
      id: ctx.nextEntityId++,
      x: victim.x + Math.cos(ang) * dist,
      y: victim.y + Math.sin(ang) * dist,
      angle: nextRand(ctx) * Math.PI * 2,
      radius: DEBRIS_RADIUS,
      active: true,
      respawnTimer: 0,
      temporary: true,
      ttl: WRECK_DEBRIS_TTL,
    });
  }
}

function respawnCar(state: GameState, car: CarState, track: TrackDefinition): void {
  const prevCpIdx =
    (car.nextCheckpoint - 1 + track.checkpoints.length) % track.checkpoints.length;
  const cp = track.checkpoints[prevCpIdx];
  const spec = CAR_CLASSES[car.carClass];
  car.x = cp.x;
  car.y = cp.y;
  car.vx = 0;
  car.vy = 0;
  car.z = 0;
  car.vz = 0;
  car.angle = Math.atan2(cp.ty, cp.tx);
  car.angularVel = 0;
  car.speed = 0;
  car.hp = spec.maxHp;
  car.maxHp = spec.maxHp;
  car.nitro = Math.max(car.nitro, 45);
  car.repairing = false;
  car.stillTimer = 0;
  car.repairBlockTimer = 0;
  car.alive = true;
  car.respawnTimer = 0;
  car.shieldTimer = SPAWN_SHIELD_TIME;
  car.splineDist = cp.splineDist;
  car.mgLockTime = 0;
  car.mgTargetId = null;
  car.lastDamagedBy = null;
  car.recentAttackers = {};
}

function fireMachineGun(state: GameState, ctx: SimContext, car: CarState): void {
  car.mgCooldown = MG_COOLDOWN;
  car.mgBarrelSide = -car.mgBarrelSide;

  const spread = (nextRand(ctx) - 0.5) * 0.036;
  const fireAngle = car.angle + spread;
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  const rx = -fy;
  const ry = fx;

  const startX = car.x + fx * 24 + rx * (car.mgBarrelSide * 6);
  const startY = car.y + fy * 24 + ry * (car.mgBarrelSide * 6);

  state.bullets.push({
    id: ctx.nextEntityId++,
    ownerId: car.id,
    x: startX,
    y: startY,
    vx: Math.cos(fireAngle) * MG_BULLET_SPEED + car.vx * 0.25,
    vy: Math.sin(fireAngle) * MG_BULLET_SPEED + car.vy * 0.25,
    ttl: MG_BULLET_TTL,
  });

  pushEvent(state, ctx, 'mg_fire', startX, startY, { actorId: car.id });
}

function fireSpecialWeapon(state: GameState, ctx: SimContext, car: CarState): void {
  if (!car.weapon || car.weaponAmmo <= 0) return;

  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);

  if (car.weapon === 'mine') {
    const mx = car.x - fx * 30;
    const my = car.y - fy * 30;
    state.mines.push({
      id: ctx.nextEntityId++,
      ownerId: car.id,
      x: mx,
      y: my,
      armTimer: MINE_ARM_TIME,
      ttl: MINE_TTL,
    });
    pushEvent(state, ctx, 'mine_drop', mx, my, { actorId: car.id });
    car.weaponAmmo -= 1;
  } else if (car.weapon === 'track_missile') {
    const mx = car.x + fx * 28;
    const my = car.y + fy * 28;
    state.missiles.push({
      id: ctx.nextEntityId++,
      ownerId: car.id,
      x: mx,
      y: my,
      vx: fx * MISSILE_SPEED,
      vy: fy * MISSILE_SPEED,
      angle: car.angle,
      splineDist: car.splineDist,
      targetId: null,
      ttl: MISSILE_TTL,
    });
    pushEvent(state, ctx, 'missile_launch', mx, my, { actorId: car.id });
    car.weaponAmmo -= 1;
  } else if (car.weapon === 'orbit_missiles') {
    car.orbitMissiles = [];
    for (let i = 0; i < ORBIT_COUNT; i++) {
      car.orbitMissiles.push({
        id: ctx.nextEntityId++,
        angleOffset: (i * Math.PI * 2) / ORBIT_COUNT,
        ttl: ORBIT_TTL,
      });
    }
    pushEvent(state, ctx, 'orbit_activate', car.x, car.y, { actorId: car.id });
    car.weaponAmmo -= 1;
  }

  if (car.weaponAmmo <= 0) {
    car.weapon = null;
    car.weaponAmmo = 0;
  }
}

function detonateArea(
  state: GameState,
  ctx: SimContext,
  x: number,
  y: number,
  radius: number,
  maxDamage: number,
  knockback: number,
  ownerId: string,
  directTargetId?: string
): void {
  pushEvent(state, ctx, 'explosion', x, y, { value: radius, actorId: ownerId });

  for (const car of state.cars) {
    if (!car.alive || car.shieldTimer > 0) continue;
    const dx = car.x - x;
    const dy = car.y - y;
    const dist = Math.hypot(dx, dy);
    if (dist > radius) continue;
    if (car.id === ownerId && dist > 18) continue;

    const falloff = car.id === directTargetId ? 1 : clamp(1 - dist / (radius * 1.15), 0.35, 1);
    const nx = dist > 1 ? dx / dist : Math.cos(car.angle);
    const ny = dist > 1 ? dy / dist : Math.sin(car.angle);
    applyDamage(
      state,
      ctx,
      car,
      maxDamage * falloff,
      ownerId,
      nx * knockback * falloff,
      ny * knockback * falloff
    );
  }
}

export function stepSingleCarMovement(
  car: CarState,
  input: PlayerInput,
  track: TrackDefinition,
  dt: number
): { hitWallSpeed: number; hitBoostPad: boolean; hitRamp: boolean } {
  const steer = clamp(input.steer, -1, 1);
  const throttle = clamp(input.throttle, -1, 1);

  const qBefore = queryTrackPoint(track, car.x, car.y);
  car.offRoad = !qBefore.isOnRoad && car.z <= 1;

  // Nitro boost logic
  const wantsBoost = input.boost && car.nitro > 4 && throttle >= -0.1;
  car.boosting = wantsBoost;
  if (wantsBoost) {
    car.nitro = Math.max(0, car.nitro - 34 * dt);
  } else {
    car.nitro = Math.min(CAR_MAX_NITRO, car.nitro + 7.5 * dt);
  }

  const spec = CAR_CLASSES[car.carClass];
  const hpRatio = clamp(car.hp / Math.max(1, car.maxHp), 0, 1);
  // Damage slows the car down noticeably as hull drops (100% -> 58% top speed when nearly wrecked)
  const damageSpeedFactor = 0.58 + 0.42 * hpRatio;
  const damageAccelFactor = 0.65 + 0.35 * hpRatio;
  // Road shoulders slow down mildly (~85% of road speed) instead of feeling like glue
  const offRoadFactor = car.offRoad ? 0.85 : 1.0;

  // Tuned arcade top speeds scaled by car class, damage, and surface
  const baseMax = wantsBoost ? 455 : 325;
  const maxSpeed = baseMax * spec.speedMult * damageSpeedFactor * offRoadFactor;
  const accel = (wantsBoost ? 540 : 370) * spec.accelMult * damageAccelFactor;
  const brakeForce = 580;
  const reverseMax = -140;

  // Current forward speed along nose before steering
  const oldFx = Math.cos(car.angle);
  const oldFy = Math.sin(car.angle);
  const preForwardSpeed = car.vx * oldFx + car.vy * oldFy;

  // Speed-sensitive steering: nimble in tight corners, steady at top speed / nitro
  const absFwd = Math.abs(preForwardSpeed);
  const lowSpeedScale = clamp(absFwd / 75, 0.28, 1);
  const highSpeedTaper = 1 - clamp((absFwd - 200) / 360, 0, 1) * 0.24;
  const reverseSign = preForwardSpeed < -18 ? -1 : 1;
  const airControl = car.z > 2 ? 0.35 : 1.0;

  const targetTurnRate =
    steer * 2.55 * spec.turnMult * lowSpeedScale * highSpeedTaper * airControl * reverseSign;
  // Smooth angular velocity so turning feels planted and never twitchy
  const angSmooth = 1 - Math.exp(-16 * dt);
  car.angularVel += (targetTurnRate - car.angularVel) * angSmooth;
  car.angle = normalizeAngle(car.angle + car.angularVel * dt);

  // Project existing world velocity into the NEW rotated car frame so genuine arcade slip develops!
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  const rx = -fy;
  const ry = fx;

  let forwardSpeed = car.vx * fx + car.vy * fy;
  let lateralSpeed = car.vx * rx + car.vy * ry;

  if (throttle > 0.02) {
    if (forwardSpeed < 0) {
      forwardSpeed += brakeForce * throttle * dt;
    } else if (forwardSpeed < maxSpeed) {
      forwardSpeed = Math.min(maxSpeed, forwardSpeed + accel * throttle * dt);
    }
  } else if (throttle < -0.02) {
    if (forwardSpeed > 20) {
      forwardSpeed = Math.max(0, forwardSpeed + brakeForce * throttle * dt);
    } else if (car.hp < car.maxHp && Math.abs(forwardSpeed) <= 20 && car.stillTimer > 0) {
      // Holding brake while stopped & damaged holds the car still for field repair!
      forwardSpeed *= Math.max(0, 1 - 10 * dt);
    } else {
      forwardSpeed = Math.max(reverseMax, forwardSpeed + 280 * throttle * dt);
    }
  } else {
    const drag = car.offRoad ? 2.0 : 1.6;
    forwardSpeed *= Math.max(0, 1 - drag * dt);
  }

  // Gentle cornering speed scrub when turning hard at speed — helps hug apexes cleanly!
  if (Math.abs(steer) > 0.45 && forwardSpeed > 190 && !wantsBoost && car.z <= 1) {
    forwardSpeed *= Math.max(0, 1 - 0.32 * Math.abs(steer) * dt);
  }

  // Softly settle back toward maxSpeed after boost pads or entering off-road
  if (forwardSpeed > maxSpeed) {
    forwardSpeed += (maxSpeed - forwardSpeed) * Math.min(1, (car.offRoad ? 2.6 : 2.5) * dt);
  }

  // High arcade grip with controlled drift tail-kick on hard corners
  const sharpCorner = Math.abs(steer) > 0.72 && forwardSpeed > 220 && car.z <= 1;
  const lateralGrip = car.z > 2 ? 0.8 : sharpCorner ? 5.6 : car.offRoad ? 6.8 : 10.5;
  lateralSpeed *= Math.exp(-lateralGrip * dt);
  car.drifting = sharpCorner && Math.abs(lateralSpeed) > 32;

  car.vx = fx * forwardSpeed + rx * lateralSpeed;
  car.vy = fy * forwardSpeed + ry * lateralSpeed;

  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.speed = Math.hypot(car.vx, car.vy);

  // Jump physics (z / vz)
  if (car.z > 0 || car.vz > 0) {
    car.vz -= 540 * dt;
    car.z += car.vz * dt;
    if (car.z <= 0) {
      car.z = 0;
      car.vz = 0;
    }
  }

  // Boost pads & jump ramps (only when on the ground)
  let hitBoostPad = false;
  let hitRamp = false;

  if (car.z <= 1) {
    for (const pad of track.boostPads) {
      const dx = car.x - pad.x;
      const dy = car.y - pad.y;
      const cos = Math.cos(-pad.angle);
      const sin = Math.sin(-pad.angle);
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      if (Math.abs(lx) <= pad.length * 0.55 && Math.abs(ly) <= pad.width * 0.6) {
        const pfx = Math.cos(pad.angle);
        const pfy = Math.sin(pad.angle);
        car.vx += pfx * 320 * dt * 6;
        car.vy += pfy * 320 * dt * 6;
        const spd = Math.hypot(car.vx, car.vy);
        if (spd > 505) {
          car.vx = (car.vx / spd) * 505;
          car.vy = (car.vy / spd) * 505;
        }
        car.nitro = Math.min(CAR_MAX_NITRO, car.nitro + 30 * dt);
        hitBoostPad = true;
      }
    }

    for (const ramp of track.jumpRamps) {
      const dx = car.x - ramp.x;
      const dy = car.y - ramp.y;
      const cos = Math.cos(-ramp.angle);
      const sin = Math.sin(-ramp.angle);
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      if (Math.abs(lx) <= ramp.length * 0.5 && Math.abs(ly) <= ramp.width * 0.55) {
        const align = Math.cos(car.angle - ramp.angle);
        if (align > 0.35 && car.speed > 140) {
          car.vz = clamp(car.speed * 0.68, 150, 260);
          car.z = 2;
          hitRamp = true;
        }
      }
    }
  }

  // Smooth wall-sliding barrier collision (zero pinball rebound!)
  let hitWallSpeed = 0;
  const qAfter = queryTrackPoint(track, car.x, car.y);
  const maxDist = qAfter.barrierDist - CAR_RADIUS;
  if (qAfter.distFromCenter > maxDist) {
    const excess = qAfter.distFromCenter - maxDist;
    car.x += qAfter.pushX * excess;
    car.y += qAfter.pushY * excess;

    const outwardDot = -(car.vx * qAfter.pushX + car.vy * qAfter.pushY);
    if (outwardDot > 0) {
      hitWallSpeed = outwardDot;
      // Remove outward component cleanly with tiny 5% separation (slide along wall, never bounce across track)
      car.vx += qAfter.pushX * outwardDot * 1.05;
      car.vy += qAfter.pushY * outwardDot * 1.05;
      car.vx *= 0.92;
      car.vy *= 0.92;
    }

    // Gently straighten nose along the barrier tangent so scraping a rail never wedges you
    const wallTx = -qAfter.pushY;
    const wallTy = qAfter.pushX;
    const noseDot = Math.cos(car.angle) * wallTx + Math.sin(car.angle) * wallTy;
    const dirSign = noseDot >= 0 ? 1 : -1;
    const slideAngle = Math.atan2(wallTy * dirSign, wallTx * dirSign);
    const angleDiff = normalizeAngle(slideAngle - car.angle);
    if (Math.abs(angleDiff) < 1.35) {
      car.angle = normalizeAngle(car.angle + angleDiff * Math.min(1, 7.5 * dt));
    }
  }

  car.x = clamp(car.x, 40, track.worldWidth - 40);
  car.y = clamp(car.y, 40, track.worldHeight - 40);
  car.splineDist = advanceTrackDistance(track, car.x, car.y, car.splineDist);

  return { hitWallSpeed, hitBoostPad, hitRamp };
}

export function stepSimulation(
  state: GameState,
  inputs: Map<string, PlayerInput>,
  ctx: SimContext,
  dt = DT
): void {
  const track = TRACKS[state.config.trackId];
  state.tick += 1;
  state.time += dt;

  if (state.phase === 'lobby') {
    return;
  }

  if (state.phase === 'countdown') {
    state.phaseTimer -= dt;
    if (state.phaseTimer <= 0) {
      state.phase = 'racing';
      state.phaseTimer = MATCH_DURATION_SEC;
    }
    return;
  }

  if (state.phase === 'finished') {
    state.phaseTimer = Math.max(0, state.phaseTimer - dt);
    return;
  }

  // Active racing phase
  state.phaseTimer -= dt;

  // 1. Update cars
  for (const car of state.cars) {
    if (car.shieldTimer > 0) car.shieldTimer = Math.max(0, car.shieldTimer - dt);
    if (car.mgCooldown > 0) car.mgCooldown = Math.max(0, car.mgCooldown - dt);
    if (car.repairBlockTimer > 0) car.repairBlockTimer = Math.max(0, car.repairBlockTimer - dt);

    if (!car.alive) {
      car.repairing = false;
      car.stillTimer = 0;
      car.respawnTimer -= dt;
      if (car.respawnTimer <= 0) {
        respawnCar(state, car, track);
      }
      continue;
    }

    const input: PlayerInput = inputs.get(car.id) ?? {
      seq: car.lastInputSeq,
      steer: 0,
      throttle: 0,
      fire: false,
      boost: false,
    };
    car.lastInputSeq = input.seq;

    const { hitWallSpeed, hitBoostPad, hitRamp } = stepSingleCarMovement(car, input, track, dt);
    if (hitRamp) {
      pushEvent(state, ctx, 'jump', car.x, car.y, { actorId: car.id });
    }
    if (hitBoostPad && state.tick % 10 === 0) {
      pushEvent(state, ctx, 'boost_pad', car.x, car.y, { actorId: car.id });
    }
    if (hitWallSpeed > 230) {
      pushEvent(state, ctx, 'hit', car.x, car.y, { targetId: car.id, value: 4 });
    }

    // Stop-in-place Field Repair (full hull repair in 5s when stationary!)
    const canRepair =
      car.hp < car.maxHp &&
      car.speed < 22 &&
      input.throttle <= 0.05 &&
      !input.boost &&
      car.z <= 1 &&
      car.repairBlockTimer <= 0;

    if (canRepair) {
      car.stillTimer += dt;
      if (car.stillTimer >= FIELD_REPAIR_STOP_DELAY) {
        car.repairing = true;
        car.vx *= 0.8;
        car.vy *= 0.8;
        car.hp = Math.min(car.maxHp, car.hp + (car.maxHp / FIELD_REPAIR_FULL_TIME) * dt);
      }
    } else {
      car.stillTimer = 0;
      car.repairing = false;
    }

    // Checkpoints & Lap Scoring
    const cp = track.checkpoints[car.nextCheckpoint];
    const cpDist = Math.hypot(car.x - cp.x, car.y - cp.y);
    if (cpDist <= cp.halfWidth) {
      const claimKey = `${car.lap}:${cp.index}`;
      const isFirst = !state.checkpointFirstLapClaimed[claimKey];
      state.checkpointFirstLapClaimed[claimKey] = true;

      const pts = POINTS_CHECKPOINT + (isFirst ? POINTS_CHECKPOINT_FIRST : 0);
      car.score += pts;
      car.nitro = Math.min(CAR_MAX_NITRO, car.nitro + 12);
      car.totalCheckpoints += 1;

      const completedLap = car.nextCheckpoint === 0 && car.totalCheckpoints > 1;
      car.nextCheckpoint = (car.nextCheckpoint + 1) % track.checkpoints.length;

      pushEvent(state, ctx, 'checkpoint', car.x, car.y, {
        actorId: car.id,
        value: pts,
        label: isFirst ? `+${pts} FIRST!` : `+${pts}`,
      });

      if (completedLap) {
        car.lap += 1;
        car.score += POINTS_LAP;
        pushEvent(state, ctx, 'lap', car.x, car.y, {
          actorId: car.id,
          value: POINTS_LAP,
          label: `LAP ${car.lap} +${POINTS_LAP}`,
        });
        pushFeed(state, ctx, `${car.name} finished Lap ${car.lap - 1} (+${POINTS_LAP})`, car.color);
      }
    }

    // Machine Gun Auto-Aim & Lock Delay
    let bestTarget: CarState | null = null;
    let bestTargetDist = MG_RANGE;
    for (const other of state.cars) {
      if (other.id === car.id || !other.alive || other.shieldTimer > 0) continue;
      if (Math.abs(other.z - car.z) > 28) continue;
      const dx = other.x - car.x;
      const dy = other.y - car.y;
      const dist = Math.hypot(dx, dy);
      if (dist > bestTargetDist || dist < 10) continue;
      const angleToTarget = Math.atan2(dy, dx);
      const diff = Math.abs(normalizeAngle(angleToTarget - car.angle));
      if (diff <= MG_CONE_RAD) {
        bestTarget = other;
        bestTargetDist = dist;
      }
    }

    if (bestTarget) {
      car.mgTargetId = bestTarget.id;
      car.mgLockTime = Math.min(MG_LOCK_DELAY + 0.15, car.mgLockTime + dt);
    } else {
      car.mgTargetId = null;
      car.mgLockTime = Math.max(0, car.mgLockTime - dt * 2.6);
    }

    // Single Fire Button:
    // - If a special weapon is loaded, pressing fire launches/activates it.
    // - If no special weapon is loaded, holding fire fires the MG manually.
    // - Machine gun ALSO auto-fires whenever target lock exceeds MG_LOCK_DELAY!
    const firePressed = input.fire && !car.fireHeld;
    car.fireHeld = input.fire;

    if (firePressed && car.weapon !== null) {
      fireSpecialWeapon(state, ctx, car);
    }

    const autoMgReady = car.mgLockTime >= MG_LOCK_DELAY && car.mgTargetId !== null;
    const manualMgReady = input.fire && car.weapon === null;
    if ((autoMgReady || manualMgReady) && car.mgCooldown <= 0) {
      fireMachineGun(state, ctx, car);
    }

    // Update Orbiting Missiles around car
    for (let i = car.orbitMissiles.length - 1; i >= 0; i--) {
      const om = car.orbitMissiles[i];
      om.angleOffset = normalizeAngle(om.angleOffset + ORBIT_ANGULAR_SPEED * dt);
      om.ttl -= dt;
      if (om.ttl <= 0) {
        car.orbitMissiles.splice(i, 1);
        continue;
      }

      const ox = car.x + Math.cos(om.angleOffset) * ORBIT_RADIUS;
      const oy = car.y + Math.sin(om.angleOffset) * ORBIT_RADIUS;
      let consumed = false;

      // Hit rival cars
      for (const other of state.cars) {
        if (other.id === car.id || !other.alive || other.shieldTimer > 0) continue;
        const d = Math.hypot(other.x - ox, other.y - oy);
        if (d <= ORBIT_HIT_RADIUS + CAR_RADIUS * 0.7) {
          const nx = (other.x - ox) / (d || 1);
          const ny = (other.y - oy) / (d || 1);
          pushEvent(state, ctx, 'explosion', ox, oy, { value: 52, actorId: car.id });
          applyDamage(
            state,
            ctx,
            other,
            ORBIT_DAMAGE,
            car.id,
            nx * ORBIT_KNOCKBACK,
            ny * ORBIT_KNOCKBACK
          );
          consumed = true;
          break;
        }
      }

      // Intercept incoming enemy track-following missiles!
      if (!consumed) {
        for (let m = state.missiles.length - 1; m >= 0; m--) {
          const mis = state.missiles[m];
          if (mis.ownerId === car.id) continue;
          if (Math.hypot(mis.x - ox, mis.y - oy) <= ORBIT_HIT_RADIUS + 10) {
            pushEvent(state, ctx, 'intercept', ox, oy, { actorId: car.id });
            pushEvent(state, ctx, 'explosion', ox, oy, { value: 44, actorId: car.id });
            state.missiles.splice(m, 1);
            consumed = true;
            break;
          }
        }
      }

      // Clear armed enemy mines safely ahead of the car!
      if (!consumed) {
        for (let mi = state.mines.length - 1; mi >= 0; mi--) {
          const mine = state.mines[mi];
          if (mine.ownerId === car.id || mine.armTimer > 0) continue;
          if (Math.hypot(mine.x - ox, mine.y - oy) <= ORBIT_HIT_RADIUS + 8) {
            pushEvent(state, ctx, 'intercept', ox, oy, { actorId: car.id });
            pushEvent(state, ctx, 'explosion', mine.x, mine.y, { value: 46, actorId: car.id });
            state.mines.splice(mi, 1);
            consumed = true;
            break;
          }
        }
      }

      if (consumed) {
        car.orbitMissiles.splice(i, 1);
      }
    }
  }

  // 2. Mass-weighted car-to-car collisions (heavy armored cars shove & ram harder!)
  for (let i = 0; i < state.cars.length; i++) {
    const a = state.cars[i];
    if (!a.alive) continue;
    for (let j = i + 1; j < state.cars.length; j++) {
      const b = state.cars[j];
      if (!b.alive) continue;
      if (Math.abs(a.z - b.z) > 22) continue;

      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const minDist = CAR_RADIUS * 2;
      if (dist < minDist && dist > 0.001) {
        const specA = CAR_CLASSES[a.carClass];
        const specB = CAR_CLASSES[b.carClass];
        const invA = 1 / specA.mass;
        const invB = 1 / specB.mass;
        const invSum = invA + invB;

        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = minDist - dist;
        a.x -= nx * overlap * (invA / invSum);
        a.y -= ny * overlap * (invA / invSum);
        b.x += nx * overlap * (invB / invSum);
        b.y += ny * overlap * (invB / invSum);

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const velAlongNormal = rvx * nx + rvy * ny;
        if (velAlongNormal < 0) {
          const impulse = (-(1 + 0.5) * velAlongNormal) / invSum;
          a.vx -= impulse * invA * nx;
          a.vy -= impulse * invA * ny;
          b.vx += impulse * invB * nx;
          b.vy += impulse * invB * ny;

          const impact = -velAlongNormal;
          if (impact > 135) {
            const baseRam = clamp((impact - 120) * 0.05, 4, 16);
            if (a.speed * specA.mass > b.speed * specB.mass + 35) {
              applyDamage(state, ctx, b, baseRam * specA.ramDamageMult, a.id);
            } else if (b.speed * specB.mass > a.speed * specA.mass + 35) {
              applyDamage(state, ctx, a, baseRam * specB.ramDamageMult, b.id);
            } else {
              applyDamage(state, ctx, a, baseRam * 0.55 * specB.ramDamageMult, b.id);
              applyDamage(state, ctx, b, baseRam * 0.55 * specA.ramDamageMult, a.id);
            }
          }
        }
      }
    }
  }

  // 2b. Track & Wreck Debris collisions (small damage + speed bump; jumping clears debris!)
  for (let i = state.debris.length - 1; i >= 0; i--) {
    const d = state.debris[i];
    if (d.temporary) {
      d.ttl -= dt;
      if (d.ttl <= 0) {
        state.debris.splice(i, 1);
        continue;
      }
    } else if (!d.active) {
      d.respawnTimer -= dt;
      if (d.respawnTimer <= 0) {
        d.active = true;
      }
      continue;
    }

    if (!d.active) continue;

    for (const car of state.cars) {
      if (!car.alive || car.z > 16) continue;
      if (Math.hypot(car.x - d.x, car.y - d.y) <= CAR_RADIUS + d.radius) {
        car.vx *= 0.85;
        car.vy *= 0.85;
        applyDamage(state, ctx, car, DEBRIS_DAMAGE, null);
        pushEvent(state, ctx, 'debris_hit', d.x, d.y, { targetId: car.id, value: DEBRIS_DAMAGE });
        if (d.temporary) {
          state.debris.splice(i, 1);
        } else {
          d.active = false;
          d.respawnTimer = DEBRIS_RESPAWN_TIME;
        }
        break;
      }
    }
  }

  // 3. Machine Gun Bullets
  for (let i = state.bullets.length - 1; i >= 0; i--) {
    const b = state.bullets[i];
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.ttl -= dt;

    if (b.ttl <= 0) {
      state.bullets.splice(i, 1);
      continue;
    }

    const q = queryTrackPoint(track, b.x, b.y);
    if (q.isOutsideBarrier) {
      state.bullets.splice(i, 1);
      continue;
    }

    let hit = false;
    for (const car of state.cars) {
      if (car.id === b.ownerId || !car.alive || car.z > 24) continue;
      if (Math.hypot(car.x - b.x, car.y - b.y) <= CAR_RADIUS + 4) {
        applyDamage(state, ctx, car, MG_DAMAGE, b.ownerId, b.vx * 0.015, b.vy * 0.015);
        hit = true;
        break;
      }
    }
    if (hit) {
      state.bullets.splice(i, 1);
    }
  }

  // 4. Track-Following Missiles
  for (let i = state.missiles.length - 1; i >= 0; i--) {
    const m = state.missiles[i];
    m.ttl -= dt;
    if (m.ttl <= 0) {
      pushEvent(state, ctx, 'explosion', m.x, m.y, { value: 45, actorId: m.ownerId });
      state.missiles.splice(i, 1);
      continue;
    }

    // Advance along track spline continuously
    m.splineDist = (m.splineDist + MISSILE_SPEED * dt) % track.totalLength;
    const lookSample = sampleSplineAtDistance(track, m.splineDist + 125);
    let targetX = lookSample.x;
    let targetY = lookSample.y;
    m.targetId = null;

    // Lock onto nearest rival car ahead on track or within close homing range
    let bestScore = Infinity;
    for (const car of state.cars) {
      if (car.id === m.ownerId || !car.alive || car.shieldTimer > 0) continue;
      const dx = car.x - m.x;
      const dy = car.y - m.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 340) continue;
      const angleDiff = Math.abs(normalizeAngle(Math.atan2(dy, dx) - m.angle));
      if (angleDiff < 1.35 || dist < 130) {
        const score = dist + angleDiff * 70;
        if (score < bestScore) {
          bestScore = score;
          targetX = car.x + car.vx * 0.12;
          targetY = car.y + car.vy * 0.12;
          m.targetId = car.id;
        }
      }
    }

    const desiredAngle = Math.atan2(targetY - m.y, targetX - m.x);
    const deltaAngle = normalizeAngle(desiredAngle - m.angle);
    const maxTurn = MISSILE_TURN_RATE * dt;
    m.angle = normalizeAngle(m.angle + clamp(deltaAngle, -maxTurn, maxTurn));

    m.vx = Math.cos(m.angle) * MISSILE_SPEED;
    m.vy = Math.sin(m.angle) * MISSILE_SPEED;
    m.x += m.vx * dt;
    m.y += m.vy * dt;

    // Keep missile synchronized with spline if it deviated while chasing
    m.splineDist = advanceTrackDistance(track, m.x, m.y, m.splineDist, 320);

    // Check car hit
    let exploded = false;
    for (const car of state.cars) {
      if (car.id === m.ownerId || !car.alive) continue;
      if (Math.hypot(car.x - m.x, car.y - m.y) <= MISSILE_HIT_RADIUS + CAR_RADIUS * 0.5) {
        detonateArea(
          state,
          ctx,
          m.x,
          m.y,
          MISSILE_BLAST_RADIUS,
          MISSILE_DAMAGE,
          MISSILE_KNOCKBACK,
          m.ownerId,
          car.id
        );
        exploded = true;
        break;
      }
    }
    if (exploded) {
      state.missiles.splice(i, 1);
    }
  }

  // 5. Mines
  for (let i = state.mines.length - 1; i >= 0; i--) {
    const mine = state.mines[i];
    if (mine.armTimer > 0) mine.armTimer = Math.max(0, mine.armTimer - dt);
    mine.ttl -= dt;
    if (mine.ttl <= 0) {
      state.mines.splice(i, 1);
      continue;
    }

    if (mine.armTimer > 0) continue;

    let triggered = false;
    for (const car of state.cars) {
      if (!car.alive || car.z > 18) continue; // Jump ramps let cars vault over mines!
      if (car.id === mine.ownerId && mine.ttl > MINE_TTL - 1.5) continue;
      if (Math.hypot(car.x - mine.x, car.y - mine.y) <= MINE_TRIGGER_RADIUS + CAR_RADIUS * 0.5) {
        detonateArea(
          state,
          ctx,
          mine.x,
          mine.y,
          MINE_BLAST_RADIUS,
          MINE_DAMAGE,
          MINE_KNOCKBACK,
          mine.ownerId,
          car.id
        );
        triggered = true;
        break;
      }
    }
    if (triggered) {
      state.mines.splice(i, 1);
    }
  }

  // 6. Pickups (fixed pads + wreck drops)
  for (let i = state.pickups.length - 1; i >= 0; i--) {
    const p = state.pickups[i];
    if (p.temporary) {
      p.ttl -= dt;
      if (p.ttl <= 0) {
        state.pickups.splice(i, 1);
        continue;
      }
    } else if (!p.active) {
      p.respawnTimer -= dt;
      if (p.respawnTimer <= 0) {
        p.active = true;
        const padDef = track.pickupPads[i];
        p.kind = pickWeightedKind(
          ctx,
          padDef ? padDef.preferredPool : ['track_missile', 'mine', 'orbit_missiles', 'repair', 'nitro']
        );
      }
      continue;
    }

    if (!p.active) continue;

    for (const car of state.cars) {
      if (!car.alive || car.z > 24) continue;
      if (Math.hypot(car.x - p.x, car.y - p.y) > CAR_RADIUS + 18) continue;

      let picked = false;
      let label = '';

      if (p.kind === 'repair') {
        if (car.hp < car.maxHp) {
          car.hp = Math.min(car.maxHp, car.hp + REPAIR_AMOUNT);
          picked = true;
          label = `+${REPAIR_AMOUNT} HP`;
        }
      } else if (p.kind === 'nitro') {
        if (car.nitro < CAR_MAX_NITRO - 5) {
          car.nitro = Math.min(CAR_MAX_NITRO, car.nitro + NITRO_PICKUP_AMOUNT);
          picked = true;
          label = 'NITRO!';
        }
      } else {
        // Weapon pickup: equip if empty, refill if matching, or swap if carrying a different weapon
        const ammoMap: Record<SpecialWeaponType, number> = {
          mine: MINE_AMMO,
          track_missile: MISSILE_AMMO,
          orbit_missiles: 1,
        };
        const labelMap: Record<SpecialWeaponType, string> = {
          mine: 'MINES x3',
          track_missile: 'TRACK MISSILES x2',
          orbit_missiles: 'ORBIT MISSILES',
        };
        const targetAmmo = ammoMap[p.kind];
        if (car.weapon !== p.kind || car.weaponAmmo < targetAmmo) {
          car.weapon = p.kind;
          car.weaponAmmo = targetAmmo;
          picked = true;
          label = labelMap[p.kind];
        }
      }

      if (picked) {
        pushEvent(state, ctx, 'pickup', p.x, p.y, {
          actorId: car.id,
          label,
        });
        if (p.temporary) {
          state.pickups.splice(i, 1);
        } else {
          p.active = false;
          p.respawnTimer = PICKUP_RESPAWN_TIME;
        }
        break;
      }
    }
  }

  // 7. Match end check (complete target laps or safety timer)
  const targetLaps = state.config.laps ?? DEFAULT_LAPS;
  const lapFinisher = state.cars.find((c) => c.lap > targetLaps);
  if (lapFinisher) {
    lapFinisher.score += POINTS_FINISH_FIRST;
    pushFeed(
      state,
      ctx,
      `${lapFinisher.name} finished ${targetLaps} laps! (+${POINTS_FINISH_FIRST})`,
      lapFinisher.color
    );
  }

  let topCar: CarState | null = null;
  for (const c of state.cars) {
    if (!topCar || c.score > topCar.score || (c.score === topCar.score && c.kills > topCar.kills)) {
      topCar = c;
    }
  }

  if (lapFinisher || state.phaseTimer <= 0) {
    state.phase = 'finished';
    state.phaseTimer = POST_MATCH_SEC;
    state.winnerId = topCar ? topCar.id : null;
  }
}
