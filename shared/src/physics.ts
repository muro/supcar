import { PICKUP_INTERVAL, pickupCount, pickupSpot } from './pickups.js';
import { initialWeather, isWeather, snowCover, SURFACES } from './surfaces.js';
import {
  ActiveWeather,
  BLUE_SHELL_AMMO,
  BLUE_SHELL_BLAST_RADIUS,
  BLUE_SHELL_DAMAGE,
  BLUE_SHELL_HIT_RADIUS,
  BLUE_SHELL_KNOCKBACK,
  BLUE_SHELL_SPEED,
  BLUE_SHELL_TTL,
  BLUE_SHELL_TURN_RATE,
  BOOST_PAD_MAX_SPEED,
  BossState,
  CALTROPS_AMMO,
  CALTROPS_DAMAGE,
  CALTROPS_SLOW_TIME,
  CALTROPS_TTL,
  CAR_CLASSES,
  CAR_MAX_NITRO,
  CAR_RADIUS,
  CarClassId,
  CarMatchStats,
  CarState,
  CosmeticLoadout,
  COUNTDOWN_SEC,
  DEBRIS_DAMAGE,
  DEBRIS_RADIUS,
  DEBRIS_RESPAWN_TIME,
  DebrisState,
  DEFAULT_COSMETICS,
  DEFAULT_LAPS,
  DT,
  ELECTRIFIED_DPS,
  ELECTRIFIED_TTL,
  EMP_AMMO,
  EMP_DAMAGE,
  EMP_KNOCKBACK,
  EMP_RADIUS,
  EMP_SLOW_TIME,
  FIELD_REPAIR_BAY_MULT,
  FIELD_REPAIR_DAMAGE_PAUSE,
  FIELD_REPAIR_FULL_TIME,
  FIELD_REPAIR_STOP_DELAY,
  FIRE_DPS,
  FIRE_TTL,
  FLAK_COOLDOWN,
  FLAK_DAMAGE,
  FLAK_RANGE,
  FLARE_DODGE_WINDOW_DIST,
  FLARE_NITRO_COST,
  RECOVERY_NITRO_COST,
  GameEvent,
  GameEventType,
  GAME_MODES,
  GameState,
  HazardSwitchState,
  LEASH_DISTANCE,
  LEASH_ROUNDS_TO_WIN,
  MATCH_DURATION_SEC,
  MatchAward,
  MAX_SURFACE_ZONES,
  MG_BULLET_SPEED,
  MG_BULLET_TTL,
  MG_CONE_RAD,
  MG_COOLDOWN,
  MG_DAMAGE,
  MG_DRIFT_CONE_RAD,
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
  OIL_AMMO,
  OIL_RADIUS,
  OIL_TTL,
  ORBIT_ANGULAR_SPEED,
  ORBIT_COUNT,
  ORBIT_DAMAGE,
  ORBIT_HIT_RADIUS,
  ORBIT_KNOCKBACK,
  ORBIT_RADIUS,
  ORBIT_TTL,
  OVERDRIVE_SEC,
  PICKUP_RESPAWN_TIME,
  PickupKind,
  PickupState,
  PlayerInput,
  POINTS_ASSIST,
  POINTS_BOUNTY_BONUS,
  POINTS_CHECKPOINT,
  POINTS_CHECKPOINT_FIRST,
  POINTS_FINISH_FIRST,
  POINTS_KILL,
  POINTS_LAP,
  POINTS_NEMESIS_BONUS,
  POST_MATCH_SEC,
  PropState,
  REPAIR_AMOUNT,
  RESPAWN_TIME,
  RIPSAW_AMMO,
  RIPSAW_DAMAGE,
  RIPSAW_MAX_BOUNCES,
  RIPSAW_RADIUS,
  RIPSAW_SPEED,
  RIPSAW_TTL,
  RoomConfig,
  SPAWN_SHIELD_TIME,
  SpecialWeaponType,
  SPLASH_RESPAWN_TIME,
  STEAM_TTL,
  SUDDEN_DEATH_SEC,
  SurfaceZoneKind,
  SurfaceZoneState,
  WATER_RADIUS,
  WATER_TTL,
  WRECK_DEBRIS_TTL,
  WRECK_DROP_TTL,
} from './types.js';
import {
  advanceTrackDistance,
  BRIDGE_TRAVEL_SEC,
  evaluateDrawbridge,
  evaluatePendulum,
  evaluateTrainCrossing,
  getSpawnTransform,
  HAZARD_WARNING_SEC,
  queryShortcutLane,
  queryTrackPoint,
  sampleSplineAtDistance,
  SLAG_BURN_SEC,
  TRAIN_AMBUSH_SEC,
  TRACKS,
  trackForMode,
  TrackDefinition,
} from './tracks.js';

export interface SimContext {
  nextEntityId: number;
  nextEventId: number;
  rngState: number;
  supplyDropCooldown: number;
  rainPuddleTimer: number;
}

export function createSimContext(seed = 1337): SimContext {
  return {
    nextEntityId: 1,
    nextEventId: 1,
    rngState: seed >>> 0 || 1,
    supplyDropCooldown: 26,
    rainPuddleTimer: 7,
  };
}

function nextRand(ctx: SimContext): number {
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

function createEmptyStats(): CarMatchStats {
  return {
    ramDamage: 0,
    wallHits: 0,
    airTime: 0,
    oilIgnites: 0,
    draftBursts: 0,
    bossDamage: 0,
    bountyKills: 0,
    flareDodges: 0,
    meleeHits: 0,
  };
}

export function sanitizeCosmetics(partial?: Partial<CosmeticLoadout>): CosmeticLoadout {
  return {
    livery:
      partial?.livery === 'stripes' || partial?.livery === 'flames' || partial?.livery === 'hazard'
        ? partial.livery
        : 'none',
    roofMod:
      partial?.roofMod === 'spoiler' ||
      partial?.roofMod === 'bullbar' ||
      partial?.roofMod === 'siren' ||
      partial?.roofMod === 'wings'
        ? partial.roofMod
        : 'none',
    flameColor:
      partial?.flameColor === 'cyan' ||
      partial?.flameColor === 'lime' ||
      partial?.flameColor === 'violet' ||
      partial?.flameColor === 'gold'
        ? partial.flameColor
        : 'classic',
    horn:
      partial?.horn === 'truck' || partial?.horn === 'chiptune' || partial?.horn === 'siren'
        ? partial.horn
        : 'rally',
  };
}

export function pickWeightedKind(ctx: SimContext, pool: PickupKind[]): PickupKind {
  if (pool.length === 0) return 'track_missile';
  const weights: Record<PickupKind, number> = {
    track_missile: 28,
    ripsaw: 22,
    blue_shell: 16,
    orbit_missiles: 14,
    emp_pulse: 12,
    mine: 7,
    caltrops: 5,
    oil_slick: 5,
    repair: 12,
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

const pickupPool: PickupKind[] = [
  'track_missile', 'blue_shell', 'mine', 'orbit_missiles', 'caltrops', 'oil_slick', 'ripsaw', 'emp_pulse', 'repair', 'nitro',
];
const supplies: PickupKind[] = ['repair', 'nitro'];

export function createInitialPickups(
  ctx: SimContext, track: TrackDefinition, mode: GameState['config']['mode'] = 'race',
): PickupState[] {
  const pickups: PickupState[] = [];
  const count = pickupCount(track);
  for (let i = 0; i < count; i++) {
    const spot = pickupSpot(track, () => nextRand(ctx), pickups);
    if (!spot) continue;
    pickups.push({
      id: ctx.nextEntityId++, ...spot, kind: pickWeightedKind(ctx, mode === 'bomb_tag' ? supplies : pickupPool),
      active: true, temporary: false, respawnTimer: 0, ttl: (count - i) * PICKUP_INTERVAL,
    });
  }
  return pickups;
}

// Untouched items rotate one at a time. If a driver is approaching, let
// them reach the item before moving it. Collected items return elsewhere.
function refreshPickup(state: GameState, ctx: SimContext, track: TrackDefinition, p: PickupState, elapsed: number) {
  const center = track.arenaCenter;
  if (center && Math.hypot(p.x - center.x, p.y - center.y) > state.arenaRadius - 24 && p.active) {
    p.active = false;
    p.respawnTimer = 0;
  }
  if (p.active) {
    p.ttl -= elapsed;
    if (p.ttl > 0) return;
    if (state.cars.some(c => c.alive && Math.hypot(c.x - p.x, c.y - p.y) < (center ? 105 : 420))) {
      p.ttl = 1;
      return;
    }
  } else {
    p.respawnTimer -= elapsed;
    if (p.respawnTimer > 0) return;
  }

  const spot = pickupSpot(track, () => nextRand(ctx), state.pickups, state, p);
  if (!spot) {
    if (p.active) p.ttl = 1;
    else p.respawnTimer = 0.5;
    return;
  }
  p.x = spot.x;
  p.y = spot.y;
  p.kind = pickWeightedKind(ctx, state.config.mode === 'bomb_tag' ? supplies : pickupPool);
  p.active = true;
  p.respawnTimer = 0;
  p.ttl = pickupCount(track) * PICKUP_INTERVAL;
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

export function createInitialProps(ctx: SimContext, track: TrackDefinition): PropState[] {
  return track.propSpawns.map((p) => ({
    id: ctx.nextEntityId++,
    kind: p.kind,
    x: p.x,
    y: p.y,
    angle: p.angle,
    radius: p.radius,
    hp: p.hp,
    maxHp: p.hp,
    active: true,
    respawnTimer: 0,
  }));
}

function createInitialBoss(track: TrackDefinition, playerCount: number): BossState {
  const startDist = track.totalLength * 0.16;
  const s = sampleSplineAtDistance(track, startDist);
  const scaledHp = 950 + Math.max(0, playerCount - 1) * 280;
  return {
    x: s.x,
    y: s.y,
    vx: 0,
    vy: 0,
    angle: Math.atan2(s.ty, s.tx),
    splineDist: startDist,
    hp: scaledHp,
    maxHp: scaledHp,
    phase: 1,
    armorPlates: [true, true, true, true],
    turretAngle: Math.atan2(s.ty, s.tx),
    fireTimer: 1.5,
    mortarTimer: 3.5,
    mineTimer: 4.5,
    mortars: [],
    alive: true,
    lapsDone: 0,
    maxLaps: 4,
  };
}

export function createCarState(opts: {
  id: string;
  name: string;
  color: string;
  carClass?: CarClassId;
  cosmetics?: Partial<CosmeticLoadout>;
  isBot: boolean;
  slotIndex: number;
  totalSlots?: number;
  track: TrackDefinition;
}): CarState {
  const spawn = getSpawnTransform(opts.track, opts.slotIndex, opts.totalSlots ?? 6);
  const carClass: CarClassId =
    opts.carClass && CAR_CLASSES[opts.carClass] ? opts.carClass : 'balanced';
  const spec = CAR_CLASSES[carClass];
  return {
    id: opts.id,
    name: opts.name,
    color: opts.color,
    carClass,
    cosmetics: opts.cosmetics ? sanitizeCosmetics(opts.cosmetics) : { ...DEFAULT_COSMETICS },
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
    launchVz: 0,

    hp: spec.maxHp,
    maxHp: spec.maxHp,
    nitro: 50,
    drifting: false,
    boosting: false,
    offRoad: false,
    inRepairBay: false,
    inKarussell: false,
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
    raceProgress: spawn.splineDist - opts.track.totalLength,
    shortcutId: null,

    weapon: null,
    weaponAmmo: 0,
    orbitMissiles: [],

    mgCooldown: 0,
    mgLockTime: 0,
    mgTargetId: null,
    mgBarrelSide: 1,
    fireHeld: false,
    boostHeld: false,
    lastInputSeq: 0,

    draftCharge: 0,
    drafting: false,
    slingshotTimer: 0,
    punctureTimer: 0,
    empSlowTimer: 0,
    burnTimer: 0,
    wallPinImmunity: 0,
    lungeCooldown: 0,
    supersonicTimer: 0,
    supersonic: false,
    demoCooldown: 0,
    hitFlashTimer: 0,
    pendulumHitCooldown: 0,
    meleeCooldown: 0,
    meleeSwingTimer: 0,
    meleeSwingSide: 1,
    scytheSpin: 0,
    incomingMissileDist: 0,

    knockbackPct: 0,
    eliminated: false,
    roundWins: 0,
    hasBomb: false,
    bombShieldTimer: 0,
    hasCrown: false,

    bountyStreak: 0,
    combo: 0,
    comboTimer: 0,
    streak: 0,
    nemesisId: null,
    killedByCounts: {},
    tauntText: '',
    tauntTimer: 0,
    hornCooldown: 0,

    lastDamagedBy: null,
    lastDamageTime: -99,
    lastRamTime: -99,
    lastRammedBy: null,
    recentAttackers: {},
    stuckTimer: 0,
    unstuckTimer: 0,

    stats: createEmptyStats(),
  };
}

function createHazardSwitches(track: TrackDefinition): HazardSwitchState[] {
  return track.hazardSwitches.map(({ id, kind }) => {
    const target = kind === 'train_trigger' ? track.trainCrossing!
      : kind === 'drawbridge_trigger' ? track.drawbridge! : track.slagLadle!;
    const angle = 'railAngle' in target ? target.railAngle : target.angle;
    return {
      id, kind, phase: 'ready', cooldown: 0, activeTimer: 0,
      targetX: target.x, targetY: target.y, angle, triggeredBy: null,
    };
  });
}

export function createInitialGameState(
  roomCode: string,
  hostId: string,
  config: RoomConfig,
  ctx: SimContext
): GameState {
  const mode = Object.hasOwn(GAME_MODES, config.mode) ? config.mode : 'race';
  const safeConfig: RoomConfig = {
    trackId: trackForMode(mode, config.trackId),
    mode,
    weather: isWeather(config.weather) ? config.weather : 'dynamic',
    botCount: config.botCount ?? 3,
    laps: config.laps ?? DEFAULT_LAPS,
    isPublic: Boolean(config.isPublic),
  };
  const track = TRACKS[safeConfig.trackId];
  return {
    roomCode,
    hostId,
    config: safeConfig,
    tick: 0,
    time: 0,
    phase: 'lobby',
    phaseTimer: 0,
    weather: initialWeather(track, safeConfig.weather),
    weatherTimer: 32,
    overdriveActive: false,
    suddenDeath: false,
    bountyCarId: null,
    cars: [],
    bullets: [],
    missiles: [],
    mines: [],
    sawblades: [],
    surfaceZones: [],
    hazardSwitches: createHazardSwitches(track),
    props: createInitialProps(ctx, track),
    supplyDrops: [],
    pickups: createInitialPickups(ctx, track, safeConfig.mode),
    debris: createInitialDebris(ctx, track),
    boss: null,
    crown: null,
    arenaRadius: track.arenaBaseRadius ?? 640,
    arenaRound: 1,
    arenaRoundTimer: 0,
    bombTimer: 14,
    events: [],
    killFeed: [],
    awards: [],
    winnerId: null,
    coopVictory: false,
    checkpointFirstLapClaimed: {},
  };
}

function resetModeState(state: GameState, ctx: SimContext, track: TrackDefinition): void {
  const mode = state.config.mode;
  state.boss = mode === 'boss_raid' ? createInitialBoss(track, state.cars.length) : null;
  state.arenaRadius = track.arenaBaseRadius ?? 640;
  state.arenaRound = 1;
  state.arenaRoundTimer = 0;
  state.bombTimer = 14;
  state.coopVictory = false;

  if (mode === 'crown') {
    const cx = track.isArena && track.arenaCenter ? track.arenaCenter.x : track.samples[0].x;
    const cy = track.isArena && track.arenaCenter ? track.arenaCenter.y : track.samples[0].y;
    state.crown = {
      x: cx,
      y: cy,
      carrierId: null,
      dropLockTimer: 0,
      extractX: cx + 220,
      extractY: cy,
      extractRadius: 82,
      extractTimer: 12,
      extractActive: false,
    };
  } else {
    state.crown = null;
  }

  if (mode === 'bomb_tag' && state.cars.length > 0) {
    const idx = Math.floor(nextRand(ctx) * state.cars.length);
    state.cars[idx].hasBomb = true;
    state.bombTimer = 14;
  }
}

function resetGrid(
  state: GameState, ctx: SimContext, track: TrackDefinition, reason: 'match' | 'lobby' | 'round'
): void {
  state.bullets = [];
  state.missiles = [];
  state.mines = [];
  state.sawblades = [];
  state.surfaceZones = [];
  state.hazardSwitches = createHazardSwitches(track);
  state.supplyDrops = [];
  state.pickups = createInitialPickups(ctx, track, state.config.mode);
  state.debris = createInitialDebris(ctx, track);
  state.props = createInitialProps(ctx, track);
  state.checkpointFirstLapClaimed = {};
  if (reason !== 'round') {
    state.events = [];
    state.killFeed = [];
    state.awards = [];
    state.winnerId = null;
    state.overdriveActive = false;
    state.suddenDeath = false;
    state.bountyCarId = null;
    state.cars.sort((a, b) => Number(a.isBot) - Number(b.isBot));
  }

  state.cars.forEach((car, slotIndex) => {
    const fresh = createCarState({ ...car, track, slotIndex, totalSlots: state.cars.length });
    const { score, kills, deaths, roundWins, stats, killedByCounts, nemesisId } = car;
    // Keep the same car objects and input sequence numbers across resets.
    Object.assign(car, fresh, {
      connected: car.connected,
      ready: reason === 'lobby' ? car.isBot : car.ready,
      lastInputSeq: car.lastInputSeq,
      shieldTimer: reason === 'lobby' ? 0 : 1,
      nitro: reason === 'lobby' ? 50 : 55,
    });
    if (reason === 'round') {
      Object.assign(car, { score, kills, deaths, roundWins, stats, killedByCounts, nemesisId });
    }
  });
}

export function resetCarsForMatch(state: GameState, ctx: SimContext): void {
  state.config.trackId = trackForMode(state.config.mode, state.config.trackId);
  const track = TRACKS[state.config.trackId];
  state.weather = initialWeather(track, state.config.weather);
  state.weatherTimer = 32 + nextRand(ctx) * 16;
  resetGrid(state, ctx, track, 'match');
  state.phase = 'countdown';
  state.phaseTimer = COUNTDOWN_SEC;
  ctx.supplyDropCooldown = 24;
  ctx.rainPuddleTimer = 6;
  resetModeState(state, ctx, track);
}

export function returnStateToLobby(state: GameState, ctx: SimContext): void {
  state.weather = initialWeather(TRACKS[state.config.trackId], state.config.weather);
  resetGrid(state, ctx, TRACKS[state.config.trackId], 'lobby');
  state.boss = null;
  state.crown = null;
  state.arenaRound = 1;
  state.arenaRoundTimer = 0;
  state.phase = 'lobby';
  state.phaseTimer = 0;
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
  if (state.events.length > 56) {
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

function setTaunt(car: CarState, text: string, duration = 1.5): void {
  car.tauntText = text;
  car.tauntTimer = duration;
}

function announce(state: GameState, ctx: SimContext, label: string, actor: CarState, target?: CarState): void {
  const at = target ?? actor;
  pushEvent(state, ctx, 'announce', at.x, at.y, { label, actorId: actor.id, targetId: target?.id });
}

function touchesZone(z: SurfaceZoneState, x: number, y: number, radius = 0): boolean {
  const dx = x - z.x;
  const dy = y - z.y;
  if (!z.length || !z.width) return Math.hypot(dx, dy) <= z.radius + radius;
  const cos = Math.cos(z.angle ?? 0);
  const sin = Math.sin(z.angle ?? 0);
  const along = Math.abs(dx * cos + dy * sin) - z.length / 2;
  const across = Math.abs(dy * cos - dx * sin) - z.width / 2;
  return Math.hypot(Math.max(0, along), Math.max(0, across)) <= radius;
}

function triggerSwitch(
  state: GameState, ctx: SimContext, track: TrackDefinition, x: number, y: number, actorId: string, radius: number
): boolean {
  if (actorId === 'boss') return false;
  for (const def of track.hazardSwitches) {
    if (Math.hypot(x - def.x, y - def.y) > def.radius + radius) continue;
    const sw = state.hazardSwitches.find(s => s.id === def.id);
    if (!sw || sw.phase !== 'ready' || sw.cooldown > 0) continue;
    sw.triggeredBy = actorId;
    sw.cooldown = def.cooldownSec;
    sw.phase = 'warning';
    sw.activeTimer = HAZARD_WARNING_SEC[sw.kind];
    const type = sw.kind === 'train_trigger' ? 'train_horn'
      : sw.kind === 'drawbridge_trigger' ? 'drawbridge_alarm' : 'announce';
    pushEvent(state, ctx, type, sw.targetX, sw.targetY, { actorId, label: def.label + '!' });
    return true;
  }
  return false;
}

function stepHazardSwitches(state: GameState, ctx: SimContext, track: TrackDefinition, dt: number): void {
  for (const sw of state.hazardSwitches) {
    sw.cooldown = Math.max(0, sw.cooldown - dt);
    if (sw.phase === 'ready') continue;
    sw.activeTimer = Math.max(0, sw.activeTimer - dt);
    if (sw.kind === 'slag_ladle' && track.slagLadle) {
      const aim = track.slagLadle.angle + Math.PI / 2;
      const swing = sw.phase === 'warning'
        ? 1 - sw.activeTimer / HAZARD_WARNING_SEC.slag_ladle
        : Math.min(1, sw.activeTimer);
      sw.angle = aim - Math.cos(swing * Math.PI / 2) * Math.PI / 2;
    }
    if (sw.activeTimer > 1e-8) continue;
    if (sw.phase === 'active') {
      sw.phase = 'ready';
      sw.activeTimer = 0;
      sw.triggeredBy = null;
      continue;
    }
    sw.phase = 'active';
    if (sw.kind === 'train_trigger') {
      sw.activeTimer = TRAIN_AMBUSH_SEC;
    } else if (sw.kind === 'drawbridge_trigger') {
      sw.activeTimer = track.drawbridge!.openSec + BRIDGE_TRAVEL_SEC * 2;
    } else {
      sw.activeTimer = SLAG_BURN_SEC;
      const ladle = track.slagLadle!;
      // Pour again into the same bed, even if someone recently cracked the crust.
      state.surfaceZones = state.surfaceZones.filter(z => z.kind !== 'slag' && z.kind !== 'slag_crust');
      spawnSurfaceZone(state, ctx, 'slag', ladle.x, ladle.y, ladle.width / 2, SLAG_BURN_SEC, sw.triggeredBy, ladle);
      pushEvent(state, ctx, 'announce', ladle.x, ladle.y, { actorId: sw.triggeredBy ?? undefined, label: 'SLAG TRAP' });
    }
  }
}

function hitSwitchOrCrust(
  state: GameState, ctx: SimContext, track: TrackDefinition, shot: { x: number; y: number; ownerId: string }, radius: number
): boolean {
  if (shot.ownerId === 'boss') return false;
  if (triggerSwitch(state, ctx, track, shot.x, shot.y, shot.ownerId, radius)) return true;
  for (const z of state.surfaceZones) {
    if (z.kind !== 'slag_crust' || !touchesZone(z, shot.x, shot.y, radius)) continue;
    z.kind = 'slag';
    z.ttl = z.maxTtl = SLAG_BURN_SEC;
    z.ownerId = shot.ownerId;
    pushEvent(state, ctx, 'announce', z.x, z.y, { actorId: shot.ownerId, label: 'SLAG TRAP' });
    return true;
  }
  return false;
}

function steamBlast(state: GameState, ctx: SimContext, slag: SurfaceZoneState, waterOwner: string | null): void {
  const actorId = waterOwner ?? slag.ownerId;
  slag.kind = 'steam';
  slag.ttl = slag.maxTtl = STEAM_TTL;
  pushEvent(state, ctx, 'steam_puff', slag.x, slag.y, { actorId: actorId ?? undefined, label: 'STEAM BLAST!' });
  for (const car of state.cars) {
    if (!car.alive || car.z > 18 || !touchesZone(slag, car.x, car.y, 46)) continue;
    const angle = Math.atan2(car.y - slag.y, car.x - slag.x);
    car.burnTimer = 0;
    applyDamage(state, ctx, car, 22, actorId, Math.cos(angle) * 330, Math.sin(angle) * 330);
  }
}

/**
 * Unified SurfaceZone spawner strictly capped at MAX_SURFACE_ZONES (16) for tiny 20Hz JSON snapshots.
 */
function spawnSurfaceZone(
  state: GameState,
  ctx: SimContext,
  kind: SurfaceZoneKind,
  x: number,
  y: number,
  radius: number,
  ttl: number,
  ownerId: string | null,
  strip?: { length: number; width: number; angle: number }
): void {
  // Check immediate elemental reactions on overlap!
  for (const z of state.surfaceZones) {
    if (kind === 'water' && z.kind === 'slag' && touchesZone(z, x, y, radius)) {
      steamBlast(state, ctx, z, ownerId);
      return;
    }
    const dist = Math.hypot(z.x - x, z.y - y);
    if (dist < z.radius + radius * 0.75) {
      if (kind === 'fire' && z.kind === 'oil') {
        z.kind = 'fire';
        z.ttl = FIRE_TTL;
        z.maxTtl = FIRE_TTL;
        pushEvent(state, ctx, 'oil_ignite', z.x, z.y, { actorId: ownerId ?? undefined, label: 'IGNITED!' });
      } else if (kind === 'water' && z.kind === 'fire') {
        z.kind = 'steam';
        z.ttl = STEAM_TTL;
        z.maxTtl = STEAM_TTL;
        pushEvent(state, ctx, 'steam_puff', z.x, z.y);
      } else if (kind === 'fire' && z.kind === 'water') {
        // Water douses incoming fire into steam!
        z.kind = 'steam';
        z.ttl = STEAM_TTL;
        z.maxTtl = STEAM_TTL;
        pushEvent(state, ctx, 'steam_puff', x, y);
        return;
      }
    }
  }

  if (state.surfaceZones.length >= MAX_SURFACE_ZONES) {
    state.surfaceZones.shift();
  }
  state.surfaceZones.push({
    id: ctx.nextEntityId++,
    kind,
    x,
    y,
    radius,
    ttl,
    maxTtl: ttl,
    ownerId,
    ...(strip && { length: strip.length, width: strip.width, angle: strip.angle }),
  });
}

function igniteOilNear(
  state: GameState,
  ctx: SimContext,
  x: number,
  y: number,
  radius: number,
  actorId: string | null
): boolean {
  let ignited = false;
  for (const z of state.surfaceZones) {
    if (z.kind !== 'oil') continue;
    if (Math.hypot(z.x - x, z.y - y) <= z.radius + radius) {
      z.kind = 'fire';
      z.ttl = FIRE_TTL;
      z.maxTtl = FIRE_TTL;
      z.ownerId = actorId ?? z.ownerId;
      ignited = true;
      pushEvent(state, ctx, 'oil_ignite', z.x, z.y, {
        actorId: actorId ?? undefined,
        label: 'FIRE SLICK!',
      });
      const actor = findCar(state, actorId);
      if (actor) actor.stats.oilIgnites += 1;
      // Chain ignite touching oil zones!
      for (const other of state.surfaceZones) {
        if (other.id !== z.id && other.kind === 'oil' && Math.hypot(other.x - z.x, other.y - z.y) <= other.radius + z.radius + 18) {
          other.kind = 'fire';
          other.ttl = FIRE_TTL;
          other.maxTtl = FIRE_TTL;
          other.ownerId = actorId ?? other.ownerId;
        }
      }
    }
  }
  return ignited;
}

type DamageCause = 'SLAMMED' | 'TRAIN TAKEDOWN' | 'SLAG TRAP' | 'SUPERSONIC DEMO';

function applyDamage(
  state: GameState,
  ctx: SimContext,
  victim: CarState,
  damage: number,
  attackerId: string | null,
  knockVx = 0,
  knockVy = 0,
  isRam = false,
  cause?: DamageCause
): void {
  if (!victim.alive || victim.shieldTimer > 0) return;
  // Friendly fire disabled in Co-op Boss Raid!
  if (state.config.mode === 'boss_raid' && attackerId && attackerId !== 'boss' && attackerId !== victim.id) {
    return;
  }

  const spec = CAR_CLASSES[victim.carClass];
  // Demos, wall slams and molten slag have fixed damage, including against armor.
  const scaledDamage = cause && cause !== 'TRAIN TAKEDOWN' ? damage : damage * spec.armorDamageMult;
  victim.hitFlashTimer = 0.13;

  if (state.config.mode === 'sumo') {
    // Voltage Ring Sumo: damage builds Knockback % (0..250%) and launches car!
    victim.knockbackPct = clamp(victim.knockbackPct + scaledDamage * 1.45, 0, 250);
    const kbMult = 1 + victim.knockbackPct / 65;
    victim.vx += (knockVx * kbMult) / spec.mass;
    victim.vy += (knockVy * kbMult) / spec.mass;
    if (attackerId && attackerId !== victim.id) {
      victim.lastDamagedBy = attackerId;
      victim.lastDamageTime = state.time;
      victim.recentAttackers[attackerId] = state.time;
    }
    pushEvent(state, ctx, 'hit', victim.x, victim.y, {
      actorId: attackerId ?? undefined,
      targetId: victim.id,
      value: Math.round(victim.knockbackPct),
    });
    return;
  }

  victim.hp = Math.max(0, victim.hp - scaledDamage);
  // Hard hits on weakened racers send them airborne. Keep ordinary gunfire,
  // self-damage and ramp jumps out of this, and never chain launches mid-flight.
  let impulse = 1 / spec.mass;
  if (state.config.mode === 'race' && victim.hp > 0 && victim.hp <= victim.maxHp * 0.6 &&
      victim.z === 0 && attackerId && attackerId !== victim.id &&
      Math.hypot(knockVx, knockVy) >= (isRam ? 115 : 180) && findCar(state, attackerId)) {
    const damageRatio = 1 - victim.hp / victim.maxHp;
    impulse *= 1 + damageRatio * 0.58;
    victim.launchVz = clamp((115 + 72 * damageRatio) / Math.sqrt(spec.mass), 130, 190);
    victim.vz = victim.launchVz;
    victim.z = 2;
    pushEvent(state, ctx, 'launch', victim.x, victim.y, { actorId: attackerId, targetId: victim.id });
  }
  victim.vx += knockVx * impulse;
  victim.vy += knockVy * impulse;
  victim.repairBlockTimer = FIELD_REPAIR_DAMAGE_PAUSE;
  victim.repairing = false;
  victim.stillTimer = 0;

  if (attackerId && attackerId !== victim.id && attackerId !== 'boss') {
    victim.lastDamagedBy = attackerId;
    victim.lastDamageTime = state.time;
    victim.recentAttackers[attackerId] = state.time;
    if (isRam || cause === 'SLAMMED') {
      if (isRam) {
        victim.lastRammedBy = attackerId;
        victim.lastRamTime = state.time;
      }
      const attacker = findCar(state, attackerId);
      if (attacker) attacker.stats.ramDamage += scaledDamage;
    }
  }

  pushEvent(state, ctx, 'hit', victim.x, victim.y, {
    actorId: attackerId ?? undefined,
    targetId: victim.id,
    value: Math.max(1, Math.round(scaledDamage)),
    label: cause,
  });

  if (victim.hp <= 0) {
    wreckCar(state, ctx, victim, attackerId, undefined, cause);
  }
}

function dropCrownFromCar(state: GameState, car: CarState): void {
  if (!car.hasCrown || !state.crown) return;
  car.hasCrown = false;
  state.crown.carrierId = null;
  state.crown.x = car.x + Math.cos(car.angle + Math.PI) * 32;
  state.crown.y = car.y + Math.sin(car.angle + Math.PI) * 32;
  state.crown.dropLockTimer = 0.9;
}

function wreckCar(
  state: GameState,
  ctx: SimContext,
  victim: CarState,
  directKillerId: string | null,
  customRespawnSec?: number,
  cause?: DamageCause
): void {
  if (!victim.alive) return;
  const leash = state.config.mode === 'leash';
  const shutdown = victim.streak >= 3;
  victim.alive = false;
  victim.hasBomb = false;
  victim.launchVz = 0;
  victim.eliminated = leash;
  victim.respawnTimer = leash ? 0 : customRespawnSec ?? RESPAWN_TIME;
  victim.deaths += 1;
  victim.bountyStreak = 0;
  victim.streak = victim.combo = victim.comboTimer = 0;
  victim.supersonic = victim.boosting = false;
  victim.supersonicTimer = 0;
  victim.vx *= 0.25;
  victim.vy *= 0.25;
  victim.orbitMissiles = [];
  victim.mgLockTime = 0;
  victim.mgTargetId = null;
  victim.draftCharge = 0;
  victim.slingshotTimer = 0;
  setTaunt(victim, 'DIZZY', 2.0);
  dropCrownFromCar(state, victim);

  const killerId =
    directKillerId && directKillerId !== victim.id && directKillerId !== 'boss'
      ? directKillerId
      : cause !== 'TRAIN TAKEDOWN' && state.time - victim.lastDamageTime <= 4.0
        ? victim.lastDamagedBy
        : null;

  const killer = findCar(state, killerId);
  if (killer) {
    if (state.cars.every(c => c.kills === 0)) announce(state, ctx, 'FIRST BLOOD', killer, victim);
    killer.combo = killer.comboTimer > 0 ? killer.combo + 1 : 1;
    killer.comboTimer = 4;
    killer.streak++;
    if (killer.combo === 2) announce(state, ctx, 'DOUBLE WRECK', killer, victim);
    if (killer.combo === 3) announce(state, ctx, 'TRIPLE WRECK', killer, victim);
    if (killer.streak === 4) announce(state, ctx, 'RAMPAGE', killer, victim);
    if (shutdown) announce(state, ctx, 'SHUTDOWN', killer, victim);
    if (cause === 'TRAIN TAKEDOWN' || cause === 'SLAG TRAP') announce(state, ctx, cause, killer, victim);
    killer.kills += 1;
    killer.bountyStreak += 1;
    let pts = POINTS_KILL;
    const isBounty = state.bountyCarId === victim.id;
    const isNemesis = killer.nemesisId === victim.id;

    if (isBounty) {
      const bountyPts = state.overdriveActive ? POINTS_BOUNTY_BONUS * 2 : POINTS_BOUNTY_BONUS;
      pts += bountyPts;
      killer.stats.bountyKills += 1;
      killer.nitro = CAR_MAX_NITRO;
    }
    if (isNemesis) {
      pts += POINTS_NEMESIS_BONUS;
      killer.nemesisId = null;
    }

    // Tuned Takedown Surge (+30% nitro, +15 HP — rewards aggression without unstoppable snowball)
    killer.nitro = Math.min(CAR_MAX_NITRO, killer.nitro + 30);
    if (!state.suddenDeath) {
      killer.hp = Math.min(killer.maxHp, killer.hp + 15);
    }

    if (!leash) killer.score += pts;

    // Track Nemesis rivalry (2+ kills by same rival -> becomes victim's Nemesis)
    victim.killedByCounts[killer.id] = (victim.killedByCounts[killer.id] ?? 0) + 1;
    if (victim.killedByCounts[killer.id] >= 2) {
      victim.nemesisId = killer.id;
    }

    const tag = isBounty ? ' BOUNTY!' : isNemesis ? ' REVENGE!' : '';
    const reward = leash ? '' : ` (+${pts})`;
    pushFeed(state, ctx, `${killer.name} wrecked ${victim.name}${tag}${reward}`, killer.color);
    if (isBounty) setTaunt(killer, 'BOUNTY!', 1.8);
  } else {
    pushFeed(state, ctx, `${victim.name} wrecked!`, victim.color);
  }

  for (const [attId, t] of Object.entries(victim.recentAttackers)) {
    if (attId !== killerId && attId !== victim.id && state.time - t <= 3.5) {
      const assister = findCar(state, attId);
      if (assister && !leash) assister.score += POINTS_ASSIST;
    }
  }
  victim.recentAttackers = {};

  pushEvent(state, ctx, 'wreck', victim.x, victim.y, {
    actorId: killerId ?? undefined,
    targetId: victim.id,
    label: cause ?? (killer && !leash ? `${killer.name} +${POINTS_KILL}` : 'WRECKED'),
  });
  pushEvent(state, ctx, 'explosion', victim.x, victim.y, { value: 110 });
  igniteOilNear(state, ctx, victim.x, victim.y, 110, killerId);

  // Drop Repair or Nitro crate at wreck location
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

  // Scatter 2 wreck debris chunks
  for (let i = 0; i < 2; i++) {
    const ang = nextRand(ctx) * Math.PI * 2;
    const dist = 28 + nextRand(ctx) * 38;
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

export function rankCars(state: GameState): CarState[] {
  const cars = [...state.cars];
  if (state.config.mode === 'race') {
    return cars.sort((a, b) =>
      b.lap - a.lap ||
      b.totalCheckpoints - a.totalCheckpoints ||
      b.raceProgress - a.raceProgress ||
      b.score - a.score ||
      b.kills - a.kills
    );
  }
  return cars.sort((a, b) =>
    b.score - a.score ||
    b.kills - a.kills ||
    b.roundWins - a.roundWins ||
    b.raceProgress - a.raceProgress
  );
}

function respawnCar(state: GameState, car: CarState, track: TrackDefinition): void {
  const spec = CAR_CLASSES[car.carClass];
  if (track.isArena && track.arenaCenter && track.arenaBaseRadius) {
    const dx = car.x - track.arenaCenter.x;
    const dy = car.y - track.arenaCenter.y;
    const dist = Math.hypot(dx, dy);
    const maxDist = Math.max(40, state.arenaRadius - spec.radius - 16);
    if (dist > maxDist && dist > 0.001) {
      car.x = track.arenaCenter.x + (dx / dist) * maxDist;
      car.y = track.arenaCenter.y + (dy / dist) * maxDist;
      car.angle = Math.atan2(-dy, -dx);
    }
  } else {
    // Reset right where the car was destroyed. Only step back off an open drawbridge gap
    // or nudge inside the track barrier so the driver is never stuck out of bounds.
    let steppedOffBridge = false;
    if (track.drawbridge) {
      const db = track.drawbridge;
      const dx = car.x - db.x;
      const dy = car.y - db.y;
      const cos = Math.cos(-db.angle);
      const sin = Math.sin(-db.angle);
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      const onBypassLane = Math.abs(ly - db.bypassOffsetY) <= db.bypassWidth * 0.55;
      if (!onBypassLane && Math.abs(lx) <= db.gapLength * 0.55) {
        const approach = sampleSplineAtDistance(track, car.splineDist - (db.gapLength * 0.55 + 32));
        car.x = approach.x;
        car.y = approach.y;
        car.angle = Math.atan2(approach.ty, approach.tx);
        car.splineDist = approach.dist;
        steppedOffBridge = true;
      }
    }
    if (!steppedOffBridge) {
      const cut = queryShortcutLane(track.shortcuts, car.x, car.y);
      if (cut && cut.dist <= cut.lane.halfWidth + 14) {
        car.shortcutId = cut.lane.id;
        car.angle = Math.atan2(cut.ty, cut.tx);
        car.splineDist = cut.lane.entryDist + cut.fraction * (cut.lane.exitDist - cut.lane.entryDist);
      } else {
        car.shortcutId = null;
        const q = queryTrackPoint(track, car.x, car.y);
        const maxDist = q.barrierDist - spec.radius;
        if (q.distFromCenter > maxDist) {
          const excess = q.distFromCenter - maxDist;
          car.x += q.pushX * excess;
          car.y += q.pushY * excess;
        }
        car.angle = Math.atan2(q.nearestSample.ty, q.nearestSample.tx);
        car.splineDist = advanceTrackDistance(track, car.x, car.y, car.splineDist);
      }
    } else {
      car.shortcutId = null;
    }
    car.raceProgress = unwrapProgress(car, track);
  }
  car.vx = 0;
  car.vy = 0;
  car.z = 0;
  car.vz = 0;
  car.launchVz = 0;
  car.angularVel = 0;
  car.speed = 0;
  car.hp = state.suddenDeath ? 1 : spec.maxHp;
  car.maxHp = spec.maxHp;
  car.nitro = state.config.mode === 'race' ? 65 : Math.max(car.nitro, 45);
  car.repairing = false;
  car.stillTimer = 0;
  car.repairBlockTimer = 0;
  car.punctureTimer = 0;
  car.empSlowTimer = 0;
  car.burnTimer = 0;
  car.alive = true;
  car.respawnTimer = 0;
  car.shieldTimer = state.config.mode === 'race' ? 2 : SPAWN_SHIELD_TIME;
  car.drifting = false;
  car.incomingMissileDist = 0;
  car.drafting = false;
  car.lastRamTime = car.lastDamageTime = -99;
  car.lastRammedBy = null;
  car.hitFlashTimer = 0;
  car.mgLockTime = 0;
  car.mgTargetId = null;
  car.lastDamagedBy = null;
  car.recentAttackers = {};
}

function firePrimary(state: GameState, ctx: SimContext, car: CarState): void {
  const flak = car.carClass === 'heavy';
  car.mgCooldown = flak ? FLAK_COOLDOWN : MG_COOLDOWN * (state.overdriveActive ? 0.85 : 1);
  car.mgBarrelSide = -car.mgBarrelSide;
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  const barrel = flak ? 0 : car.mgBarrelSide * 6;
  const startX = car.x + fx * 24 - fy * barrel;
  const startY = car.y + fy * 24 + fx * barrel;

  let aim = car.angle;
  const target = car.mgTargetId === 'boss' ? state.boss : findCar(state, car.mgTargetId);
  if (target?.alive) {
    const dx = target.x - startX;
    const dy = target.y - startY;
    const lead = Math.min(0.28, Math.hypot(dx, dy) / MG_BULLET_SPEED);
    const predicted = Math.atan2(dy + (target.vy - car.vy * 0.25) * lead, dx + (target.vx - car.vx * 0.25) * lead);
    const assist = CAR_CLASSES[car.carClass].driftMgWide && car.drifting ? 1 : 0.93;
    aim += normalizeAngle(predicted - aim) * assist;
  }

  const pellets = flak ? 5 : 1;
  for (let i = 0; i < pellets; i++) {
    const angle = aim + (flak ? (i - 2) * 0.115 : 0) + (nextRand(ctx) - 0.5) * 0.036;
    state.bullets.push({
      id: ctx.nextEntityId++, ownerId: car.id, x: startX, y: startY,
      vx: Math.cos(angle) * MG_BULLET_SPEED + car.vx * 0.25,
      vy: Math.sin(angle) * MG_BULLET_SPEED + car.vy * 0.25,
      ttl: flak ? FLAK_RANGE / MG_BULLET_SPEED : MG_BULLET_TTL,
      flak: flak || undefined,
    });
  }
  pushEvent(state, ctx, 'mg_fire', startX, startY, { actorId: car.id, label: flak ? 'FLAK' : undefined });
}

function fireSpecialWeapon(state: GameState, ctx: SimContext, car: CarState): void {
  if (!car.weapon || car.weaponAmmo <= 0) return;

  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  const rx = -fy;
  const ry = fx;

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
  } else if (car.weapon === 'blue_shell') {
    const mx = car.x + fx * 28;
    const my = car.y + fy * 28;
    const leader = state.config.mode === 'boss_raid' && state.boss?.alive
      ? 'boss'
      : rankCars(state).find((c) => c.id !== car.id && c.alive && !c.eliminated)?.id ?? null;
    state.missiles.push({
      id: ctx.nextEntityId++,
      ownerId: car.id,
      x: mx,
      y: my,
      vx: fx * BLUE_SHELL_SPEED,
      vy: fy * BLUE_SHELL_SPEED,
      angle: car.angle,
      splineDist: car.splineDist,
      targetId: leader,
      ttl: BLUE_SHELL_TTL,
      kind: 'blue_shell',
    });
    pushEvent(state, ctx, 'missile_launch', mx, my, { actorId: car.id, label: 'BLUE SHELL!' });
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
  } else if (car.weapon === 'caltrops') {
    // Drop a 3-wide spread of tire-shredding spikes behind the car!
    for (const lat of [-26, 0, 26]) {
      spawnSurfaceZone(
        state,
        ctx,
        'caltrops',
        car.x - fx * 34 + rx * lat,
        car.y - fy * 34 + ry * lat,
        22,
        CALTROPS_TTL,
        car.id
      );
    }
    pushEvent(state, ctx, 'caltrops_drop', car.x - fx * 34, car.y - fy * 34, { actorId: car.id });
    car.weaponAmmo -= 1;
  } else if (car.weapon === 'oil_slick') {
    const ox = car.x - fx * 42;
    const oy = car.y - fy * 42;
    spawnSurfaceZone(state, ctx, 'oil', ox, oy, OIL_RADIUS, OIL_TTL, car.id);
    pushEvent(state, ctx, 'oil_drop', ox, oy, { actorId: car.id });
    car.weaponAmmo -= 1;
  } else if (car.weapon === 'ripsaw') {
    const sx = car.x + fx * 28;
    const sy = car.y + fy * 28;
    state.sawblades.push({
      id: ctx.nextEntityId++,
      ownerId: car.id,
      x: sx,
      y: sy,
      vx: fx * RIPSAW_SPEED,
      vy: fy * RIPSAW_SPEED,
      angle: car.angle,
      bouncesLeft: RIPSAW_MAX_BOUNCES,
      ttl: RIPSAW_TTL,
    });
    pushEvent(state, ctx, 'ripsaw_fire', sx, sy, { actorId: car.id });
    car.weaponAmmo -= 1;
  } else if (car.weapon === 'emp_pulse') {
    triggerEmpPulse(state, ctx, car);
    car.weaponAmmo -= 1;
  }

  if (car.weaponAmmo <= 0) {
    car.weapon = null;
    car.weaponAmmo = 0;
  }
}

function triggerEmpPulse(state: GameState, ctx: SimContext, car: CarState): void {
  pushEvent(state, ctx, 'emp_pulse', car.x, car.y, { actorId: car.id, value: EMP_RADIUS });

  // Knock back & mildly slow nearby rivals, pop crown loose!
  for (const other of state.cars) {
    if (other.id === car.id || !other.alive || other.shieldTimer > 0) continue;
    const dx = other.x - car.x;
    const dy = other.y - car.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= EMP_RADIUS) {
      const nx = dist > 1 ? dx / dist : Math.cos(car.angle);
      const ny = dist > 1 ? dy / dist : Math.sin(car.angle);
      const falloff = clamp(1 - dist / (EMP_RADIUS * 1.25), 0.4, 1);
      other.empSlowTimer = Math.max(other.empSlowTimer, EMP_SLOW_TIME);
      other.orbitMissiles = [];
      if (other.hasCrown) dropCrownFromCar(state, other);
      applyDamage(
        state,
        ctx,
        other,
        EMP_DAMAGE * falloff,
        car.id,
        nx * EMP_KNOCKBACK * falloff,
        ny * EMP_KNOCKBACK * falloff
      );
    }
  }

  // Damage War Rig Boss if in range
  if (state.boss?.alive && Math.hypot(state.boss.x - car.x, state.boss.y - car.y) <= EMP_RADIUS + 46) {
    damageBoss(state, ctx, 48, car.id, car.x, car.y);
  }

  // Clear nearby enemy mines & missiles!
  for (let i = state.mines.length - 1; i >= 0; i--) {
    const m = state.mines[i];
    if (m.ownerId !== car.id && Math.hypot(m.x - car.x, m.y - car.y) <= EMP_RADIUS) {
      pushEvent(state, ctx, 'intercept', m.x, m.y, { actorId: car.id });
      state.mines.splice(i, 1);
    }
  }
  for (let i = state.missiles.length - 1; i >= 0; i--) {
    const m = state.missiles[i];
    if (m.ownerId !== car.id && Math.hypot(m.x - car.x, m.y - car.y) <= EMP_RADIUS) {
      pushEvent(state, ctx, 'intercept', m.x, m.y, { actorId: car.id });
      state.missiles.splice(i, 1);
    }
  }

  // ELEMENTAL COMBO: Electrify any Water puddles within EMP radius!
  for (const z of state.surfaceZones) {
    if (z.kind === 'water' && Math.hypot(z.x - car.x, z.y - car.y) <= EMP_RADIUS + z.radius) {
      z.kind = 'electrified_water';
      z.ttl = ELECTRIFIED_TTL;
      z.maxTtl = ELECTRIFIED_TTL;
      z.ownerId = car.id;
      pushEvent(state, ctx, 'water_shock', z.x, z.y, { actorId: car.id, label: 'ELECTRIFIED!' });
    }
  }
  const empTrack = TRACKS[state.config.trackId];
  for (const ford of empTrack.waterFords) {
    const dx = Math.max(0, Math.abs(car.x - ford.x) - ford.length / 2);
    const dy = Math.max(0, Math.abs(car.y - ford.y) - ford.width / 2);
    if (Math.hypot(dx, dy) <= EMP_RADIUS) {
      spawnSurfaceZone(state, ctx, 'electrified_water', ford.x, ford.y, ford.length / 2, ELECTRIFIED_TTL, car.id, ford);
      pushEvent(state, ctx, 'water_shock', ford.x, ford.y, { actorId: car.id, label: 'RIVER ELECTRIFIED!' });
    }
  }
}

function damageProp(
  state: GameState,
  ctx: SimContext,
  prop: PropState,
  dmg: number,
  attackerId: string | null
): void {
  if (!prop.active) return;
  prop.hp -= dmg;
  if (prop.hp > 0) return;

  prop.active = false;
  prop.respawnTimer = 18;

  if (prop.kind === 'fuel_barrel') {
    detonateArea(state, ctx, prop.x, prop.y, 108, 34, 290, attackerId ?? 'hazard');
    spawnSurfaceZone(state, ctx, 'fire', prop.x, prop.y, OIL_RADIUS + 8, FIRE_TTL, attackerId);
    // Chain-detonate nearby fuel barrels!
    for (const other of state.props) {
      if (other.active && other.id !== prop.id && other.kind === 'fuel_barrel') {
        if (Math.hypot(other.x - prop.x, other.y - prop.y) <= 135) {
          damageProp(state, ctx, other, 999, attackerId);
        }
      }
    }
  } else if (prop.kind === 'hydrant') {
    pushEvent(state, ctx, 'water_splash', prop.x, prop.y, { label: 'FLOODED!' });
    spawnSurfaceZone(state, ctx, 'water', prop.x, prop.y, WATER_RADIUS, WATER_TTL, attackerId);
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
  igniteOilNear(state, ctx, x, y, radius, ownerId === 'boss' || ownerId === 'hazard' ? null : ownerId);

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

  // Damage props in blast radius
  for (const prop of state.props) {
    if (!prop.active) continue;
    if (Math.hypot(prop.x - x, prop.y - y) <= radius + prop.radius) {
      damageProp(state, ctx, prop, maxDamage, ownerId === 'boss' || ownerId === 'hazard' ? null : ownerId);
    }
  }

  // Damage boss if in blast radius
  if (state.boss?.alive && ownerId !== 'boss') {
    if (Math.hypot(state.boss.x - x, state.boss.y - y) <= radius + 48) {
      damageBoss(state, ctx, maxDamage * 1.35, ownerId, x, y);
    }
  }
}

function damageBoss(
  state: GameState,
  ctx: SimContext,
  rawDamage: number,
  attackerId: string | null,
  hitX: number,
  hitY: number
): void {
  const boss = state.boss;
  if (!boss || !boss.alive) return;

  // Determine which side/corner plate was hit (FL=0, FR=1, RL=2, RR=3)
  const dx = hitX - boss.x;
  const dy = hitY - boss.y;
  const cos = Math.cos(-boss.angle);
  const sin = Math.sin(-boss.angle);
  const lx = dx * cos - dy * sin;
  const ly = dx * sin + dy * cos;
  const plateIdx = (lx >= 0 ? 0 : 2) + (ly >= 0 ? 1 : 0);

  const platesRemaining = boss.armorPlates.filter(Boolean).length;
  let effectiveDmg = rawDamage;
  if (boss.armorPlates[plateIdx]) {
    effectiveDmg *= 0.72; // armor plate absorbs part of blow
  } else if (platesRemaining === 0) {
    effectiveDmg *= 1.45; // CORE EXPOSED!
  }

  boss.hp = Math.max(0, boss.hp - effectiveDmg);

  const attacker = findCar(state, attackerId);
  if (attacker) {
    attacker.stats.bossDamage += effectiveDmg;
    attacker.score += Math.round(effectiveDmg * 0.8);
  }

  // Crack plates at HP thresholds (80%, 60%, 40%, 25%)
  const hpFrac = boss.hp / Math.max(1, boss.maxHp);
  const thresholds = [0.8, 0.6, 0.4, 0.25];
  for (let p = 0; p < 4; p++) {
    if (boss.armorPlates[p] && hpFrac <= thresholds[p]) {
      boss.armorPlates[p] = false;
      pushEvent(state, ctx, 'boss_plate_break', boss.x, boss.y, { label: 'ARMOR BROKEN!' });
      pushEvent(state, ctx, 'explosion', boss.x, boss.y, { value: 95 });
      pushFeed(state, ctx, `WAR RIG armor plate shattered!`, '#ff9f0a');
      // Drop bonus Nitro & Repair behind boss!
      for (const kind of ['nitro', 'repair'] as PickupKind[]) {
        state.pickups.push({
          id: ctx.nextEntityId++,
          x: boss.x + (nextRand(ctx) - 0.5) * 90,
          y: boss.y + (nextRand(ctx) - 0.5) * 90,
          kind,
          active: true,
          respawnTimer: 0,
          temporary: true,
          ttl: WRECK_DROP_TTL,
        });
      }
      break;
    }
  }

  boss.phase = hpFrac <= 0.3 ? 3 : hpFrac <= 0.65 ? 2 : 1;

  if (boss.hp <= 0) {
    boss.alive = false;
    state.coopVictory = true;
    pushEvent(state, ctx, 'boss_defeated', boss.x, boss.y, { label: 'WAR RIG DESTROYED!' });
    pushEvent(state, ctx, 'explosion', boss.x, boss.y, { value: 180 });
    pushFeed(state, ctx, 'VICTORY! The War Rig has been destroyed!', '#32d74b');
    for (const c of state.cars) {
      c.score += 200;
    }
    finishMatch(state);
  }
}

function unwrapProgress(car: CarState, track: TrackDefinition): number {
  const turn = Math.round((car.raceProgress - car.splineDist) / track.totalLength);
  return car.splineDist + turn * track.totalLength;
}

export function stepSingleCarMovement(
  car: CarState,
  input: PlayerInput,
  track: TrackDefinition,
  dt: number,
  weather: ActiveWeather = 'clear',
  surfaceZones: SurfaceZoneState[] = [],
  mode: RoomConfig['mode'] = 'race'
): { hitWallSpeed: number; hitBoostPad: boolean; hitRamp: boolean } {
  const steer = clamp(input.steer, -1, 1);
  const throttle = clamp(input.throttle, -1, 1);
  const spec = CAR_CLASSES[car.carClass];

  // Let Sumo drivers fly past the ring without changing the track shared by other rooms.
  const extraRadius = mode === 'sumo' ? 240 : 0;
  const qBefore = queryTrackPoint(track, car.x, car.y, extraRadius);
  car.offRoad = !qBefore.isOnRoad && car.z <= 1;

  // Check Karussell banked concrete groove!
  car.inKarussell = false;
  if (!track.isArena && car.z <= 1 && qBefore.nearestSample.bankSide !== 0) {
    const s = qBefore.nearestSample;
    if (s.bankSide > 0 && qBefore.signedLateral > s.halfWidthR - s.bankWidth && qBefore.signedLateral <= s.halfWidthR + 8) {
      car.inKarussell = true;
    } else if (s.bankSide < 0 && qBefore.signedLateral < -(s.halfWidthL - s.bankWidth) && qBefore.signedLateral >= -(s.halfWidthL + 8)) {
      car.inKarussell = true;
    }
  }

  // Check Recessed Pit-Bay Field Repair alcove!
  car.inRepairBay = false;
  for (const bay of track.repairBays) {
    const dx = car.x - bay.x;
    const dy = car.y - bay.y;
    const cos = Math.cos(-bay.angle);
    const sin = Math.sin(-bay.angle);
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;
    if (Math.abs(lx) <= bay.length * 0.55 && Math.abs(ly) <= bay.width * 0.65) {
      car.inRepairBay = true;
      break;
    }
  }

  // Check active ground surface zones (oil, water, electrified water) + shallow river fords!
  let onOil = false;
  let onWater = false;
  let onCrust = false;
  if (car.z <= 12) {
    for (const z of surfaceZones) {
      if (touchesZone(z, car.x, car.y, spec.radius * 0.5)) {
        if (z.kind === 'oil') onOil = true;
        if (z.kind === 'slag_crust') onCrust = true;
        if (z.kind === 'water' || z.kind === 'electrified_water') onWater = true;
      }
    }
    if (qBefore.material === 'ford') {
      onWater = true;
      car.burnTimer = 0;
    }
  }

  const grounded = car.z <= 1;
  const material = grounded ? snowCover(qBefore.material, weather === 'snow', car.offRoad) : 'asphalt';
  const surface = SURFACES[material];
  const wet = grounded && weather === 'rain';
  const traction = wet ? (material === 'steel' || material === 'cobbles' || material === 'timber' ? 0.68 : 0.82) : 1;

  // Nitro boost logic
  const wantsBoost = input.boost && car.nitro > 4 && throttle >= -0.1;
  car.boosting = wantsBoost;
  if (wantsBoost) {
    car.nitro = Math.max(0, car.nitro - 34 * dt);
  } else {
    const passiveRegen = car.hasBomb ? 14 : 7.5;
    car.nitro = Math.min(CAR_MAX_NITRO, car.nitro + passiveRegen * dt);
  }

  const hpRatio = clamp(car.hp / Math.max(1, car.maxHp), 0, 1);
  const damageSpeedFactor = 0.88 + 0.12 * hpRatio;
  const damageAccelFactor = 0.90 + 0.10 * hpRatio;
  const offRoadFactor = car.offRoad ? 0.85 : 1.0;

  // Modifiers from slipstream, slingshot, punctures, EMP, water, Bomb Tag, Crown, Karussell
  let speedMod = 1.0;
  if (car.drafting) speedMod *= 1.12;
  if (car.slingshotTimer > 0) speedMod *= 1.24;
  if (car.inKarussell) speedMod *= 1.14;
  if (car.hasBomb) speedMod *= 1.18;
  if (car.hasCrown) speedMod *= 0.9;
  if (car.punctureTimer > 0) speedMod *= 0.75;
  if (car.empSlowTimer > 0) speedMod *= 0.78;
  if (onWater) speedMod *= 0.9;
  if (onCrust) speedMod *= 1.12;

  const baseMax = wantsBoost ? 455 : 325;
  const maxSpeed = baseMax * spec.speedMult * damageSpeedFactor * offRoadFactor * speedMod;
  const accel = (wantsBoost ? 545 : 375) * surface.drive * traction * spec.accelMult * damageAccelFactor * (car.slingshotTimer > 0 ? 1.35 : 1.0);
  const brakeForce = 580 * surface.brake * traction;
  const reverseMax = -140;

  const oldFx = Math.cos(car.angle);
  const oldFy = Math.sin(car.angle);
  const preForwardSpeed = car.vx * oldFx + car.vy * oldFy;

  const absFwd = Math.abs(preForwardSpeed);
  const lowSpeedScale = clamp(absFwd / 75, 0.28, 1);
  const highSpeedTaper = 1 - clamp((absFwd - 200) / 360, 0, 1) * 0.24;
  const reverseSign = preForwardSpeed < -18 ? -1 : 1;
  const airControl = car.z > 2 ? 0.35 : 1.0;
  // Bulldozer plow lock reduces turn rate slightly while bull-charging
  const plowTurnScale = spec.boostPlow && wantsBoost ? 0.72 : 1.0;

  const targetTurnRate =
    steer * 2.55 * surface.steer * (wet ? 0.92 : 1) * spec.turnMult * lowSpeedScale * highSpeedTaper * airControl * plowTurnScale * reverseSign;
  const angSmooth = 1 - Math.exp(-16 * dt);
  car.angularVel += (targetTurnRate - car.angularVel) * angSmooth;
  car.angle = normalizeAngle(car.angle + car.angularVel * dt);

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
    if (forwardSpeed > 0) {
      forwardSpeed = Math.max(0, forwardSpeed + brakeForce * throttle * dt);
    } else if (car.hp < car.maxHp && Math.abs(forwardSpeed) <= 20 && car.stillTimer > 0) {
      forwardSpeed *= Math.max(0, 1 - 10 * dt);
    } else {
      forwardSpeed = Math.max(reverseMax, forwardSpeed + 280 * surface.drive * throttle * dt);
    }
  } else {
    const drag = car.offRoad ? 2.0 : 1.6;
    forwardSpeed *= Math.max(0, 1 - drag * dt);
  }

  forwardSpeed *= Math.exp(-surface.drag * dt);

  // Gentle cornering speed scrub (reduced in Karussell banked bowl!)
  if (Math.abs(steer) > 0.45 && forwardSpeed > 190 && !wantsBoost && car.z <= 1 && !car.inKarussell) {
    forwardSpeed *= Math.max(0, 1 - 0.3 * Math.abs(steer) * dt);
  }

  if (forwardSpeed > maxSpeed) {
    forwardSpeed += (maxSpeed - forwardSpeed) * Math.min(1, (car.offRoad ? 2.6 : 2.5) * dt);
  }

  // Resolve tyre slip separately from steering and longitudinal braking.
  const sharpCorner = Math.abs(steer) > 0.7 && forwardSpeed > 215 && car.z <= 1;
  let lateralGrip = car.z > 2 ? 0.8 : sharpCorner ? 5.6 : car.offRoad ? 6.8 : 10.5;
  if (car.inKarussell) lateralGrip *= 1.25;
  if (onCrust) lateralGrip *= 1.2;
  lateralGrip *= surface.grip * traction;
  if (onOil && car.z <= 1) lateralGrip *= 0.65;

  lateralSpeed *= Math.exp(-lateralGrip * dt);
  car.drifting = grounded && (sharpCorner || onOil || surface.grip * traction < 0.87) && Math.abs(lateralSpeed) > 30;

  // Drift Coupe (Interceptor) & others recharge Nitro while drifting!
  if (car.drifting && !wantsBoost) {
    car.nitro = Math.min(CAR_MAX_NITRO, car.nitro + spec.driftNitroRate * dt);
  }

  car.vx = fx * forwardSpeed + rx * lateralSpeed;
  car.vy = fy * forwardSpeed + ry * lateralSpeed;

  const belt = track.conveyor;
  if (belt && car.z <= 1) {
    const dx = car.x - belt.x;
    const dy = car.y - belt.y;
    const cos = Math.cos(belt.angle);
    const sin = Math.sin(belt.angle);
    if (Math.abs(dx * cos + dy * sin) <= belt.length / 2 && Math.abs(dy * cos - dx * sin) <= belt.width / 2) {
      car.vx -= sin * belt.push * dt;
      car.vy += cos * belt.push * dt;
    }
  }

  // Karussell banked inner bowl centripetal pull toward apex!
  if (car.inKarussell) {
    const s = qBefore.nearestSample;
    const pullSign = s.bankSide > 0 ? 1 : -1;
    car.vx += s.nx * pullSign * 75 * dt;
    car.vy += s.ny * pullSign * 75 * dt;
  }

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
      car.launchVz = 0;
    }
  }

  // Boost pads & jump ramps (including train side-ramp & drawbridge bypass ramp!)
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
        if (spd > BOOST_PAD_MAX_SPEED) {
          car.vx = (car.vx / spd) * BOOST_PAD_MAX_SPEED;
          car.vy = (car.vy / spd) * BOOST_PAD_MAX_SPEED;
        }
        car.nitro = Math.min(CAR_MAX_NITRO, car.nitro + 30 * dt);
        hitBoostPad = true;
      }
    }

    for (const ramp of track.allRamps) {
      const dx = car.x - ramp.x;
      const dy = car.y - ramp.y;
      const cos = Math.cos(-ramp.angle);
      const sin = Math.sin(-ramp.angle);
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      if (Math.abs(lx) <= ramp.length * 0.52 && Math.abs(ly) <= ramp.width * 0.58) {
        const align = Math.cos(car.angle - ramp.angle);
        if (align > 0.35 && car.speed > 135) {
          const boostScale = ramp.launchScale > 0.65 ? 0.8 : 0.68;
          car.launchVz = 0;
          car.vz = clamp(car.speed * boostScale, 165, 290);
          car.z = 2;
          hitRamp = true;
        }
      }
    }
  }

  // Smooth wall-sliding barrier collision (skip outer wall clamp in Sumo arena so cars can be knocked out!)
  let hitWallSpeed = 0;
  const qAfter = queryTrackPoint(track, car.x, car.y, extraRadius);
  const maxDist = qAfter.barrierDist - spec.radius;
  // Allow extra clearance when inside a recessed repair bay!
  const wallLimit = car.inRepairBay ? maxDist + 38 : maxDist;
  if (qAfter.distFromCenter > wallLimit) {
    const excess = qAfter.distFromCenter - wallLimit;
    car.x += qAfter.pushX * excess;
    car.y += qAfter.pushY * excess;

    const outwardDot = -(car.vx * qAfter.pushX + car.vy * qAfter.pushY);
    if (outwardDot > 0) {
      hitWallSpeed = outwardDot;
      car.vx += qAfter.pushX * outwardDot * 1.05;
      car.vy += qAfter.pushY * outwardDot * 1.05;
      car.vx *= 0.92;
      car.vy *= 0.92;
    }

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
  // Project onto the cut itself while driving through it. The nearest main-road
  // sample can jump to the opposite side of a hairpin halfway along the lane.
  const cut = car.shortcutId === null ? qAfter.shortcut : queryShortcutLane(track.shortcuts, car.x, car.y);
  const entering = cut && qAfter.shortcut && cut.fraction < 0.32 &&
    Math.abs(car.splineDist - cut.lane.entryDist) < 560 &&
    car.vx * cut.tx + car.vy * cut.ty > car.speed * 0.55;
  if (cut && cut.dist <= cut.lane.halfWidth + 14 && cut.fraction < 0.99 &&
      (car.shortcutId === cut.lane.id || entering)) {
    car.shortcutId = cut.lane.id;
    car.splineDist = cut.lane.entryDist + cut.fraction * (cut.lane.exitDist - cut.lane.entryDist);
  } else {
    car.shortcutId = null;
    car.splineDist = advanceTrackDistance(track, car.x, car.y, car.splineDist);
  }
  car.raceProgress = unwrapProgress(car, track);

  return { hitWallSpeed, hitBoostPad, hitRamp };
}

function buildRoastAwards(state: GameState): MatchAward[] {
  const awards: MatchAward[] = [];
  if (state.cars.length === 0) return awards;

  const pickBest = (fn: (c: CarState) => number, minVal: number): CarState | null => {
    let best: CarState | null = null;
    let bestVal = minVal;
    for (const c of state.cars) {
      const v = fn(c);
      if (v > bestVal) {
        bestVal = v;
        best = c;
      }
    }
    return best;
  };

  if (state.config.mode === 'boss_raid') {
    const slayer = pickBest((c) => c.stats.bossDamage, 1);
    if (slayer) {
      awards.push({
        title: 'BOSS SLAYER',
        winnerName: slayer.name,
        winnerColor: slayer.color,
        detail: `${Math.round(slayer.stats.bossDamage)} dmg to War Rig`,
        icon: '⚔️',
      });
    }
  }

  const anvil = pickBest((c) => c.stats.ramDamage + c.stats.meleeHits * 25, 10);
  if (anvil) {
    awards.push({
      title: 'THE ANVIL',
      winnerName: anvil.name,
      winnerColor: anvil.color,
      detail: `${Math.round(anvil.stats.ramDamage)} ram & melee dmg`,
      icon: '🔨',
    });
  }

  const air = pickBest((c) => c.stats.airTime, 0.5);
  if (air) {
    awards.push({
      title: 'AIR MILES',
      winnerName: air.name,
      winnerColor: air.color,
      detail: `${air.stats.airTime.toFixed(1)}s airborne`,
      icon: '🛫',
    });
  }

  const pyro = pickBest((c) => c.stats.oilIgnites + c.stats.draftBursts + c.stats.flareDodges, 1);
  if (pyro) {
    const label =
      pyro.stats.oilIgnites >= pyro.stats.draftBursts && pyro.stats.oilIgnites > 0
        ? 'PYROMANIAC'
        : pyro.stats.flareDodges > 0
          ? 'TOP GUN'
          : 'DRAFT KING';
    const detail =
      label === 'PYROMANIAC'
        ? `${pyro.stats.oilIgnites} oil fires lit`
        : label === 'TOP GUN'
          ? `${pyro.stats.flareDodges} missile flare dodges`
          : `${pyro.stats.draftBursts} slingshot bursts`;
    awards.push({
      title: label,
      winnerName: pyro.name,
      winnerColor: pyro.color,
      detail,
      icon: label === 'PYROMANIAC' ? '🔥' : label === 'TOP GUN' ? '✨' : '💨',
    });
  }

  const wall = pickBest((c) => c.stats.wallHits, 2);
  if (wall) {
    awards.push({
      title: 'WALL INSPECTOR',
      winnerName: wall.name,
      winnerColor: wall.color,
      detail: `${wall.stats.wallHits} barrier scrapes`,
      icon: '🧱',
    });
  }

  // Fallback fun award if fewer than 3
  if (awards.length < 3) {
    const hunter = pickBest((c) => c.kills, 0);
    if (hunter && !awards.some((a) => a.title === 'WRECKER')) {
      awards.push({
        title: 'WRECKER',
        winnerName: hunter.name,
        winnerColor: hunter.color,
        detail: `${hunter.kills} takedowns`,
        icon: '💥',
      });
    }
  }
  if (awards.length === 0) {
    const mvp = [...state.cars].sort((a, b) => b.score - a.score)[0];
    if (mvp) {
      awards.push({
        title: 'CLEAN DRIVER',
        winnerName: mvp.name,
        winnerColor: mvp.color,
        detail: `${mvp.score} pts`,
        icon: '🏁',
      });
    }
  }

  return awards.slice(0, 4);
}

function finishMatch(state: GameState): void {
  const topCar = rankCars(state)[0] ?? null;
  state.phase = 'finished';
  state.phaseTimer = POST_MATCH_SEC;
  state.winnerId = topCar ? topCar.id : null;
  state.awards = buildRoastAwards(state);
}

function stepBossRaid(state: GameState, ctx: SimContext, track: TrackDefinition, dt: number): boolean {
  const boss = state.boss;
  if (!boss || !boss.alive) return false;

  // Move War Rig steadily along the track/arena loop!
  const bossSpeed = boss.phase === 3 ? 215 : boss.phase === 2 ? 190 : 165;
  const prevDist = boss.splineDist;
  boss.splineDist = (boss.splineDist + bossSpeed * dt) % track.totalLength;
  if (boss.splineDist < prevDist) {
    boss.lapsDone += 1;
    pushFeed(state, ctx, `WAR RIG completed Lap ${boss.lapsDone}/${boss.maxLaps}!`, '#ff3b30');
    if (boss.lapsDone >= boss.maxLaps) {
      state.coopVictory = false;
      pushFeed(state, ctx, 'DEFEAT! The War Rig escaped!', '#ff3b30');
      finishMatch(state);
      return true;
    }
  }

  const s = sampleSplineAtDistance(track, boss.splineDist);
  const desiredAng = Math.atan2(s.y - boss.y, s.x - boss.x);
  boss.angle = normalizeAngle(boss.angle + clamp(normalizeAngle(desiredAng - boss.angle), -3 * dt, 3 * dt));
  boss.vx = (s.x - boss.x) / Math.max(0.01, dt);
  boss.vy = (s.y - boss.y) / Math.max(0.01, dt);
  boss.x = s.x;
  boss.y = s.y;

  // Aim turret at nearest living player
  let nearest: CarState | null = null;
  let nearestD = Infinity;
  for (const c of state.cars) {
    if (!c.alive) continue;
    const d = Math.hypot(c.x - boss.x, c.y - boss.y);
    if (d < nearestD) {
      nearestD = d;
      nearest = c;
    }
  }
  if (nearest) {
    const tgtAng = Math.atan2(nearest.y - boss.y, nearest.x - boss.x);
    boss.turretAngle = normalizeAngle(
      boss.turretAngle + clamp(normalizeAngle(tgtAng - boss.turretAngle), -2.4 * dt, 2.4 * dt)
    );
  }

  // Boss turret bursts
  boss.fireTimer -= dt;
  if (boss.fireTimer <= 0 && nearest && nearestD < 520) {
    boss.fireTimer = boss.phase === 3 ? 0.55 : boss.phase === 2 ? 0.72 : 0.9;
    const spreadCount = boss.phase >= 2 ? 3 : 2;
    for (let k = 0; k < spreadCount; k++) {
      const off = (k - (spreadCount - 1) * 0.5) * 0.16;
      const a = boss.turretAngle + off;
      state.bullets.push({
        id: ctx.nextEntityId++,
        ownerId: 'boss',
        x: boss.x + Math.cos(a) * 44,
        y: boss.y + Math.sin(a) * 44,
        vx: Math.cos(a) * 620,
        vy: Math.sin(a) * 620,
        ttl: 0.72,
      });
    }
    pushEvent(state, ctx, 'mg_fire', boss.x, boss.y);
  }

  // Boss telegraphed Napalm Mortar volleys!
  boss.mortarTimer -= dt;
  if (boss.mortarTimer <= 0 && nearest) {
    boss.mortarTimer = boss.phase === 3 ? 2.4 : boss.phase === 2 ? 3.2 : 4.2;
    const count = boss.phase === 3 ? 3 : 2;
    for (let k = 0; k < count; k++) {
      const targetCar = state.cars[Math.floor(nextRand(ctx) * state.cars.length)];
      if (!targetCar || !targetCar.alive) continue;
      boss.mortars.push({
        id: ctx.nextEntityId++,
        x: targetCar.x + targetCar.vx * 0.45 + (nextRand(ctx) - 0.5) * 65,
        y: targetCar.y + targetCar.vy * 0.45 + (nextRand(ctx) - 0.5) * 65,
        radius: 74,
        timer: 1.05,
        maxTimer: 1.05,
      });
    }
  }

  // Update falling boss mortars
  for (let i = boss.mortars.length - 1; i >= 0; i--) {
    const m = boss.mortars[i];
    m.timer -= dt;
    if (m.timer <= 0) {
      detonateArea(state, ctx, m.x, m.y, m.radius, 28, 250, 'boss');
      spawnSurfaceZone(state, ctx, 'fire', m.x, m.y, 46, 3.6, 'boss');
      boss.mortars.splice(i, 1);
    }
  }

  // Boss rear mine drop
  boss.mineTimer -= dt;
  if (boss.mineTimer <= 0) {
    boss.mineTimer = boss.phase === 3 ? 3.2 : 4.6;
    state.mines.push({
      id: ctx.nextEntityId++,
      ownerId: 'boss',
      x: boss.x - Math.cos(boss.angle) * 56,
      y: boss.y - Math.sin(boss.angle) * 56,
      armTimer: 0.65,
      ttl: 14,
    });
    pushEvent(state, ctx, 'mine_drop', boss.x, boss.y);
  }

  // Car-vs-Boss collision (players can ram the boss, boss shoves back!)
  for (const car of state.cars) {
    if (!car.alive || car.z > 24) continue;
    const dx = car.x - boss.x;
    const dy = car.y - boss.y;
    const dist = Math.hypot(dx, dy);
    const minDist = 48 + CAR_CLASSES[car.carClass].radius;
    if (dist < minDist && dist > 0.01) {
      const nx = dx / dist;
      const ny = dy / dist;
      car.x = boss.x + nx * (minDist + 2);
      car.y = boss.y + ny * (minDist + 2);
      car.vx = nx * 240;
      car.vy = ny * 240;
      const spec = CAR_CLASSES[car.carClass];
      const ramDmg = (car.boosting ? 26 : 14) * spec.ramDamageMult;
      damageBoss(state, ctx, ramDmg, car.id, car.x, car.y);
      applyDamage(state, ctx, car, 12, 'boss', nx * 160, ny * 160);
    }
  }
  return !boss.alive;
}

function stepLeashMode(state: GameState, ctx: SimContext): void {
  const racers = state.cars.filter(c => c.alive && !c.eliminated);
  const leader = Math.max(...racers.map(c => c.raceProgress));
  for (const car of racers) {
    if (leader - car.raceProgress <= LEASH_DISTANCE) continue;
    car.eliminated = true;
    car.alive = false;
    car.deaths++;
    car.supersonic = car.boosting = false;
    car.orbitMissiles = [];
    pushEvent(state, ctx, 'explosion', car.x, car.y, { targetId: car.id, value: 100, label: 'OUT OF RANGE!' });
    pushFeed(state, ctx, `${car.name} fell behind!`, car.color);
  }
  const survivors = racers.filter(c => c.alive);
  if (state.cars.length < 2 || survivors.length > 1) return;
  const winner = survivors[0];
  if (winner) {
    winner.score += 100;
    winner.roundWins++;
    announce(state, ctx, 'ROUND WIN', winner);
    pushFeed(state, ctx, `${winner.name} won Round ${state.arenaRound}! (+100)`, winner.color);
    if (winner.roundWins >= LEASH_ROUNDS_TO_WIN) {
      finishMatch(state);
      state.winnerId = winner.id;
      return;
    }
  }
  state.arenaRoundTimer = 2;
}

function stepSumoMode(state: GameState, ctx: SimContext, track: TrackDefinition, dt: number): boolean {
  const center = track.arenaCenter ?? { x: track.worldWidth * 0.5, y: track.worldHeight * 0.5 };
  const baseR = track.arenaBaseRadius ?? 640;

  if (state.arenaRoundTimer > 0) {
    state.arenaRoundTimer -= dt;
    if (state.arenaRoundTimer <= 0) {
      // Start next Sumo round!
      state.arenaRound += 1;
      state.arenaRadius = baseR;
      state.cars.forEach((car, idx) => {
        const spawn = getSpawnTransform(track, idx, state.cars.length);
        car.x = spawn.x;
        car.y = spawn.y;
        car.vx = 0;
        car.vy = 0;
        car.angle = spawn.angle;
        car.z = 0;
        car.vz = 0;
        car.alive = true;
        car.eliminated = false;
        car.knockbackPct = 0;
        car.shieldTimer = 1.1;
        car.nitro = 60;
      });
    }
    return false;
  }

  // Shrink voltage ring steadily down to minimum 180px!
  state.arenaRadius = Math.max(180, state.arenaRadius - 14.5 * dt);

  let aliveCount = 0;
  let lastSurvivor: CarState | null = null;
  for (const car of state.cars) {
    if (car.eliminated) continue;
    const dist = Math.hypot(car.x - center.x, car.y - center.y);
    if (dist > state.arenaRadius + 10) {
      car.eliminated = true;
      car.alive = false;
      car.deaths += 1;
      const killer = findCar(state, state.time - car.lastDamageTime <= 4.5 ? car.lastDamagedBy : null);
      if (killer && killer.id !== car.id) {
        killer.kills += 1;
        killer.score += POINTS_KILL;
        pushFeed(state, ctx, `${killer.name} ringed out ${car.name}! (+${POINTS_KILL})`, killer.color);
      } else {
        pushFeed(state, ctx, `${car.name} zapped out of the ring!`, car.color);
      }
      pushEvent(state, ctx, 'explosion', car.x, car.y, { value: 110, label: 'RING OUT!' });
    } else {
      aliveCount += 1;
      lastSurvivor = car;
    }
  }

  if (aliveCount <= 1 && state.cars.length >= 2) {
    if (lastSurvivor) {
      lastSurvivor.score += 100;
      setTaunt(lastSurvivor, 'ROUND WIN!', 2.2);
      pushFeed(state, ctx, `${lastSurvivor.name} won Round ${state.arenaRound}! (+100)`, lastSurvivor.color);
    }
    if (state.arenaRound >= 4) {
      finishMatch(state);
      return true;
    } else {
      state.arenaRoundTimer = 2.6;
    }
  }
  return false;
}

function stepBombTagMode(state: GameState, ctx: SimContext, dt: number): void {
  let carrier = state.cars.find((c) => c.hasBomb && c.alive);
  if (!carrier) {
    // Pick highest-score living car so leaders feel the heat!
    const living = state.cars.filter((c) => c.alive);
    if (living.length > 0) {
      living.sort((a, b) => b.score - a.score);
      carrier = living[0];
      carrier.hasBomb = true;
      state.bombTimer = 14;
    }
    return;
  }

  state.bombTimer -= dt;
  if (state.bombTimer <= 0) {
    carrier.hasBomb = false;
    pushEvent(state, ctx, 'explosion', carrier.x, carrier.y, { value: 150, label: 'BOOM!' });
    wreckCar(state, ctx, carrier, null);
    for (const c of state.cars) {
      if (c.id !== carrier.id && c.alive) {
        c.score += 60;
      }
    }
    pushFeed(state, ctx, `${carrier.name} BLEW UP! Survivors +60`, '#ff3b30');
    state.bombTimer = 14;
  }
}

function stepCrownMode(state: GameState, ctx: SimContext, track: TrackDefinition, dt: number): void {
  const crown = state.crown;
  if (!crown) return;

  if (crown.dropLockTimer > 0) {
    crown.dropLockTimer = Math.max(0, crown.dropLockTimer - dt);
  }

  // Periodic Extraction Zone for +75 cash-in!
  crown.extractTimer -= dt;
  if (crown.extractTimer <= 0) {
    crown.extractActive = !crown.extractActive;
    crown.extractTimer = crown.extractActive ? 10 : 8;
    if (crown.extractActive) {
      const s = sampleSplineAtDistance(track, nextRand(ctx) * track.totalLength);
      crown.extractX = s.x;
      crown.extractY = s.y;
      pushFeed(state, ctx, 'EXTRACTION ZONE OPEN! Bank the Crown for +75!', '#ffd60a');
    }
  }

  const carrier = findCar(state, crown.carrierId);
  if (carrier && carrier.alive) {
    crown.x = carrier.x;
    crown.y = carrier.y;
    carrier.hasCrown = true;
    // Award +8 points/sec smoothly
    if (state.tick % 15 === 0) {
      carrier.score += 2;
    }
    // Check Extraction Zone cash-in!
    if (
      crown.extractActive &&
      Math.hypot(carrier.x - crown.extractX, carrier.y - crown.extractY) <= crown.extractRadius
    ) {
      carrier.score += 75;
      carrier.hasCrown = false;
      crown.carrierId = null;
      crown.extractActive = false;
      crown.extractTimer = 10;
      const cx = track.isArena && track.arenaCenter ? track.arenaCenter.x : track.samples[0].x;
      const cy = track.isArena && track.arenaCenter ? track.arenaCenter.y : track.samples[0].y;
      crown.x = cx;
      crown.y = cy;
      crown.dropLockTimer = 1.0;
      pushEvent(state, ctx, 'crown_bank', carrier.x, carrier.y, { actorId: carrier.id, label: '+75 BANKED!' });
      pushFeed(state, ctx, `${carrier.name} BANKED the Crown (+75)!`, '#ffd60a');
      setTaunt(carrier, 'CASHED!', 1.8);
    }
  } else {
    crown.carrierId = null;
    if (crown.dropLockTimer <= 0) {
      for (const car of state.cars) {
        if (!car.alive || car.z > 20) continue;
        if (Math.hypot(car.x - crown.x, car.y - crown.y) <= CAR_CLASSES[car.carClass].radius + 22) {
          crown.carrierId = car.id;
          car.hasCrown = true;
          pushEvent(state, ctx, 'pickup', crown.x, crown.y, { actorId: car.id, label: 'CROWN!' });
          pushFeed(state, ctx, `${car.name} grabbed the Vault Crown!`, '#ffd60a');
          break;
        }
      }
    }
  }
}

function stepCheckpoints(state: GameState, ctx: SimContext, car: CarState, track: TrackDefinition, before: number): void {
  // Progress already follows each service road through to its merge. Award
  // distance in order regardless of the lane, including the shoulders.
  if (car.raceProgress <= before) return;
  for (let steps = 0; steps < track.checkpoints.length; steps++) {
    const cp = track.checkpoints[car.nextCheckpoint];
    const lapStart = Math.floor(car.totalCheckpoints / track.checkpoints.length) * track.totalLength;
    const target = lapStart + cp.splineDist;
    if (car.raceProgress < target || before > target) return;

    const completedLap = cp.index === 0 && car.totalCheckpoints > 0;
    car.totalCheckpoints++;
    car.nextCheckpoint = (cp.index + 1) % track.checkpoints.length;
    if (state.config.mode === 'race') {
      const claimKey = `${car.lap}:${cp.index}`;
      const isFirst = !state.checkpointFirstLapClaimed[claimKey];
      state.checkpointFirstLapClaimed[claimKey] = true;
      const pts = POINTS_CHECKPOINT + (isFirst ? POINTS_CHECKPOINT_FIRST : 0);
      car.score += pts;
      car.nitro = Math.min(CAR_MAX_NITRO, car.nitro + 12);
      pushEvent(state, ctx, 'checkpoint', car.x, car.y, {
        actorId: car.id, value: pts, label: isFirst ? `+${pts} FIRST!` : `+${pts}`,
      });
      if (completedLap) {
        car.score += POINTS_LAP;
        pushEvent(state, ctx, 'lap', car.x, car.y, {
          actorId: car.id, value: POINTS_LAP, label: `LAP ${car.lap + 1} +${POINTS_LAP}`,
        });
        pushFeed(state, ctx, `${car.name} finished Lap ${car.lap} (+${POINTS_LAP})`, car.color);
      }
    }
    if (completedLap) car.lap++;
  }
}

function tryDemo(state: GameState, ctx: SimContext, attacker: CarState, victim: CarState, nx: number, ny: number): boolean {
  if (!attacker.supersonic || victim.supersonic || victim.shieldTimer > 0 || attacker.demoCooldown > 0 ||
      attacker.vx * nx + attacker.vy * ny <= 0 || state.config.mode === 'boss_raid' || state.config.mode === 'sumo') {
    return false;
  }
  attacker.demoCooldown = 3.5;
  attacker.supersonicTimer = 0;
  attacker.supersonic = false;
  applyDamage(state, ctx, victim, victim.carClass === 'heavy' ? 60 : victim.hp,
    attacker.id, nx * 420, ny * 420, true, 'SUPERSONIC DEMO');
  pushEvent(state, ctx, 'supersonic_demo', victim.x, victim.y, {
    actorId: attacker.id, targetId: victim.id, label: 'SUPERSONIC DEMO',
  });
  announce(state, ctx, 'SUPERSONIC DEMO', attacker, victim);
  return true;
}

function tryScythes(state: GameState, ctx: SimContext, attacker: CarState, victim: CarState, nx: number, ny: number): boolean {
  if (!CAR_CLASSES[attacker.carClass].wheelScythes || victim.shieldTimer > 0 || !attacker.alive ||
      state.config.mode === 'boss_raid' || Math.abs(-nx * Math.sin(attacker.angle) + ny * Math.cos(attacker.angle)) <= 0.55 ||
      (victim.lastRammedBy === attacker.id && state.time - victim.lastRamTime < 0.4)) return false;
  victim.orbitMissiles.pop();
  attacker.stats.meleeHits++;
  applyDamage(state, ctx, victim, 24, attacker.id, nx * 230, ny * 230, true);
  pushEvent(state, ctx, 'scythe_grind', (attacker.x + victim.x) / 2, (attacker.y + victim.y) / 2, {
    actorId: attacker.id, targetId: victim.id, value: 24, label: 'SHRED!',
  });
  return true;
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
      const dur =
        state.config.mode === 'sumo' || state.config.mode === 'bomb_tag'
          ? 150
          : state.config.mode === 'crown'
            ? 165
            : MATCH_DURATION_SEC;
      state.phaseTimer = dur;
    }
    return;
  }

  if (state.phase === 'finished') {
    state.phaseTimer = Math.max(0, state.phaseTimer - dt);
    return;
  }

  // Active racing / battle phase
  state.phaseTimer -= dt;
  if (state.config.mode === 'leash' && state.arenaRoundTimer > 0) {
    if (state.phaseTimer <= 0) return finishMatch(state);
    state.arenaRoundTimer = Math.max(0, state.arenaRoundTimer - dt);
    if (state.arenaRoundTimer <= 1e-8) {
      state.arenaRoundTimer = 0;
      state.arenaRound++;
      resetGrid(state, ctx, track, 'round');
    }
    return;
  }

  // Dynamic weather transitions
  if (state.config.weather === 'dynamic') {
    state.weatherTimer -= dt;
    if (state.weatherTimer <= 0) {
      const [first, second] = track.conditions;
      state.weather = state.weather === first ? second : first;
      state.weatherTimer = state.weather === 'rain' ? 28 : 34;
      pushFeed(
        state,
        ctx,
        state.weather === 'rain' ? 'Rain starting. Brake earlier.' :
          state.weather === 'snow' ? 'Snow falling. Watch the drifts.' :
          state.weather === 'night' ? 'The rain has stopped. Night shift resumes.' : 'Skies clearing up!',
        '#00d4ff'
      );
    }
  } else {
    state.weather = initialWeather(track, state.config.weather);
  }

  // Periodic rainstorm puddles
  if (state.weather === 'rain') {
    ctx.rainPuddleTimer -= dt;
    if (ctx.rainPuddleTimer <= 0) {
      ctx.rainPuddleTimer = 8.5;
      const s = sampleSplineAtDistance(track, nextRand(ctx) * track.totalLength);
      spawnSurfaceZone(state, ctx, 'water', s.x + s.nx * (nextRand(ctx) - 0.5) * 90, s.y + s.ny * (nextRand(ctx) - 0.5) * 90, 58, 12, null);
    }
  }

  // Final-45s Overdrive ("Blood Moon" escalation!)
  const targetLaps = state.config.laps ?? DEFAULT_LAPS;
  const onFinalLap = state.config.mode === 'race' && state.cars.some((c) => c.lap >= targetLaps);
  if (!state.overdriveActive && !state.suddenDeath && (state.phaseTimer <= OVERDRIVE_SEC || onFinalLap)) {
    state.overdriveActive = true;
    pushEvent(state, ctx, 'overdrive', track.worldWidth * 0.5, track.worldHeight * 0.5, {
      label: 'OVERDRIVE! 2X BOUNTY & PICKUPS!',
    });
    pushFeed(state, ctx, 'OVERDRIVE! 2x Pickups, Faster MG & 2x Leader Bounty!', '#ff3b30');
  }

  // Update Most-Wanted Bounty leader (in non-coop modes)
  if (state.config.mode !== 'boss_raid' && state.config.mode !== 'leash') {
    const leader = rankCars(state)[0] ?? null;
    const qualified = leader && (state.config.mode === 'race'
      ? leader.totalCheckpoints >= 2 || leader.score >= 80
      : leader.score >= 80);
    state.bountyCarId = qualified ? leader.id : null;
  } else {
    state.bountyCarId = null;
  }

  // Periodic Parachuting Supply Drops!
  ctx.supplyDropCooldown -= dt;
  if (ctx.supplyDropCooldown <= 0 && state.supplyDrops.length < 1 && state.config.mode !== 'sumo' && state.config.mode !== 'leash') {
    ctx.supplyDropCooldown = state.overdriveActive ? 22 : 34;
    const s = sampleSplineAtDistance(track, nextRand(ctx) * track.totalLength);
    state.supplyDrops.push({
      id: ctx.nextEntityId++,
      x: s.x,
      y: s.y,
      timer: 3.0,
      maxTimer: 3.0,
      landed: false,
      ttl: 18,
    });
    pushEvent(state, ctx, 'supply_drop', s.x, s.y, { label: 'SUPPLY DROP INCOMING!' });
    pushFeed(state, ctx, 'GOLD SUPPLY DROP incoming! Smash it for loot!', '#ffd60a');
  }

  stepHazardSwitches(state, ctx, track, dt);
  const trainSwitch = state.hazardSwitches.find(s => s.kind === 'train_trigger');
  const bridgeSwitch = state.hazardSwitches.find(s => s.kind === 'drawbridge_trigger');
  const trainEval = track.trainCrossing && evaluateTrainCrossing(track.trainCrossing, state.time, trainSwitch);
  const bridgeEval = track.drawbridge && evaluateDrawbridge(track.drawbridge, state.time, bridgeSwitch);
  const ball = track.pendulum && evaluatePendulum(track.pendulum, state.time);
  const raceMode = state.config.mode === 'race' || state.config.mode === 'leash';
  let leadProgress = -Infinity;
  if (raceMode && !track.isArena) {
    for (const car of state.cars) {
      if (!car.alive || car.eliminated) continue;
      car.raceProgress = unwrapProgress(car, track);
      leadProgress = Math.max(leadProgress, car.raceProgress);
    }
  }

  // 1. Update cars
  for (const car of state.cars) {
    car.comboTimer = Math.max(0, car.comboTimer - dt);
    if (car.comboTimer === 0) car.combo = 0;
    car.hitFlashTimer = Math.max(0, car.hitFlashTimer - dt);
    car.lungeCooldown = Math.max(0, car.lungeCooldown - dt);
    car.demoCooldown = Math.max(0, car.demoCooldown - dt);
    car.pendulumHitCooldown = Math.max(0, car.pendulumHitCooldown - dt);
    if (car.shieldTimer > 0) car.shieldTimer = Math.max(0, car.shieldTimer - dt);
    if (car.mgCooldown > 0) car.mgCooldown = Math.max(0, car.mgCooldown - dt);
    if (car.repairBlockTimer > 0) car.repairBlockTimer = Math.max(0, car.repairBlockTimer - dt);
    if (car.slingshotTimer > 0) car.slingshotTimer = Math.max(0, car.slingshotTimer - dt);
    if (car.punctureTimer > 0) car.punctureTimer = Math.max(0, car.punctureTimer - dt);
    if (car.empSlowTimer > 0) car.empSlowTimer = Math.max(0, car.empSlowTimer - dt);
    if (car.burnTimer > 0) car.burnTimer = Math.max(0, car.burnTimer - dt);
    if (car.wallPinImmunity > 0) car.wallPinImmunity = Math.max(0, car.wallPinImmunity - dt);
    if (car.meleeCooldown > 0) car.meleeCooldown = Math.max(0, car.meleeCooldown - dt);
    if (car.meleeSwingTimer > 0) car.meleeSwingTimer = Math.max(0, car.meleeSwingTimer - dt);
    if (car.bombShieldTimer > 0) car.bombShieldTimer = Math.max(0, car.bombShieldTimer - dt);
    if (car.tauntTimer > 0) car.tauntTimer = Math.max(0, car.tauntTimer - dt);
    if (car.hornCooldown > 0) car.hornCooldown = Math.max(0, car.hornCooldown - dt);

    if (!car.alive) {
      car.repairing = false;
      car.stillTimer = 0;
      if (state.config.mode !== 'sumo' && state.config.mode !== 'leash') {
        car.respawnTimer -= dt;
        if (car.respawnTimer <= 0) {
          respawnCar(state, car, track);
        }
      }
      continue;
    }

    const input: PlayerInput = inputs.get(car.id) ?? {
      seq: car.lastInputSeq,
      steer: 0,
      throttle: 0,
      fire: false,
      boost: false,
      horn: false,
    };
    car.lastInputSeq = input.seq;
    const spec = CAR_CLASSES[car.carClass];

    // Spin Ben-Hur chariot wheel scythes proportional to speed
    if (spec.wheelScythes) {
      car.scytheSpin = normalizeAngle(car.scytheSpin + (4 + car.speed * 0.03) * dt);
    }

    // Horn & Comic Taunt Bubble!
    if (input.horn && car.hornCooldown <= 0) {
      car.hornCooldown = 0.7;
      const words = ['HONK!', 'BEEP!', 'MOVE!', 'BYE!'];
      setTaunt(car, words[state.tick % words.length], 1.2);
      pushEvent(state, ctx, 'horn', car.x, car.y, {
        actorId: car.id,
        label: car.cosmetics.horn,
      });
    }

    // Track incoming rival missile for Flare Dodge!
    let closestThreat: { id: number; dist: number; idx: number } | null = null;
    for (let mi = 0; mi < state.missiles.length; mi++) {
      const m = state.missiles[mi];
      if (m.ownerId === car.id || m.flared) continue;
      const d = Math.hypot(m.x - car.x, m.y - car.y);
      if (d <= FLARE_DODGE_WINDOW_DIST && (m.targetId === car.id || d < 170)) {
        if (!closestThreat || d < closestThreat.dist) {
          closestThreat = { id: m.id, dist: d, idx: mi };
        }
      }
    }
    car.incomingMissileDist = closestThreat ? closestThreat.dist : 0;

    // Danger-Close Flare Dodge on Boost tap!
    const boostPressed = input.boost && !car.boostHeld;
    car.boostHeld = input.boost;
    // One fresh press buys one maneuver. Recover along the nose without also
    // consuming a flare or triggering the bike's ground lunge on the same tick.
    const recovering = boostPressed && car.launchVz > 0 && car.nitro >= RECOVERY_NITRO_COST;
    if (recovering) {
      car.nitro -= RECOVERY_NITRO_COST;
      car.launchVz = 0;
      car.vz = Math.min(car.vz, -85);
      const speed = clamp(car.vx * Math.cos(car.angle) + car.vy * Math.sin(car.angle), 215, 410);
      car.vx = speed * Math.cos(car.angle);
      car.vy = speed * Math.sin(car.angle);
      pushEvent(state, ctx, 'recovery', car.x, car.y, { actorId: car.id, label: 'SAVED!' });
    } else if (boostPressed && closestThreat && car.nitro >= FLARE_NITRO_COST) {
      const m = state.missiles[closestThreat.idx];
      if (m) {
        car.nitro -= FLARE_NITRO_COST;
        m.flared = true;
        m.targetId = null;
        m.angle = normalizeAngle(m.angle + (nextRand(ctx) < 0.5 ? 1.45 : -1.45));
        m.ttl = Math.min(m.ttl, 0.8);
        car.stats.flareDodges += 1;
        setTaunt(car, 'FLARE!', 1.2);
        pushEvent(state, ctx, 'flare_dodge', car.x, car.y, { actorId: car.id, label: 'FLARE DODGE!' });
      }
    }

    // Slasher Bike Boost Lunge!
    const lunging = boostPressed && !recovering && spec.sideMelee && car.nitro >= 14 && car.z <= 2 && car.lungeCooldown <= 0;
    if (lunging) {
      car.nitro -= 14;
      car.lungeCooldown = 0.9;
      car.vx += Math.cos(car.angle) * 145;
      car.vy += Math.sin(car.angle) * 145;
      const scale = Math.min(1, 500 / Math.hypot(car.vx, car.vy));
      car.vx *= scale;
      car.vy *= scale;
    }

    // Trailblazer Slipstream only replenishes nitro. The driver chooses when to spend it.
    if (leadProgress - car.raceProgress > 320) {
      car.nitro = Math.min(CAR_MAX_NITRO, car.nitro + 16 * dt);
    }

    // Slipstream & Slingshot Draft check!
    let inWake = false;
    if (car.speed > 170 && car.z <= 2) {
      for (const other of state.cars) {
        if (other.id === car.id || !other.alive) continue;
        const dx = other.x - car.x;
        const dy = other.y - car.y;
        const d = Math.hypot(dx, dy);
        if (d > 48 && d < 265) {
          const angToOther = Math.atan2(dy, dx);
          const noseErr = Math.abs(normalizeAngle(angToOther - car.angle));
          const align = Math.abs(normalizeAngle(other.angle - car.angle));
          if (noseErr < 0.24 && align < 0.5) {
            inWake = true;
            break;
          }
        }
      }
    }
    if (inWake) {
      car.drafting = true;
      car.draftCharge = Math.min(1, car.draftCharge + dt * 0.62);
      car.nitro = Math.min(CAR_MAX_NITRO, car.nitro + 8 * dt);
    } else {
      if (car.drafting && car.draftCharge >= 0.72) {
        // Pulled out of slipstream with full charge -> SLINGSHOT BURST!
        car.slingshotTimer = 1.3;
        car.stats.draftBursts += 1;
        setTaunt(car, 'SLINGSHOT!', 1.1);
        pushEvent(state, ctx, 'slingshot', car.x, car.y, { actorId: car.id, label: 'SLINGSHOT!' });
      }
      car.drafting = false;
      car.draftCharge = Math.max(0, car.draftCharge - dt * 0.9);
    }

    // In Sumo mode, pass arena without outer wall clamp so cars can get knocked out of the ring!
    const progressBeforeMove = car.raceProgress;
    const prevZ = car.z;
    const { hitWallSpeed, hitBoostPad, hitRamp } = stepSingleCarMovement(
      car, input, track, dt, state.weather, state.surfaceZones, state.config.mode
    );

    if (lunging && Math.hypot(car.vx, car.vy) > 500) {
      const scale = 500 / Math.hypot(car.vx, car.vy);
      car.vx *= scale;
      car.vy *= scale;
      car.speed = 500;
    }
    car.supersonicTimer = car.boosting && Math.hypot(car.vx, car.vy) > 425 && car.demoCooldown <= 0
      ? Math.min(0.38, car.supersonicTimer + dt) : 0;
    car.supersonic = car.supersonicTimer >= 0.38;
    if (car.z <= 12) triggerSwitch(state, ctx, track, car.x, car.y, car.id, spec.radius);
    if (car.z > 2) car.stats.airTime += dt;
    if (hitRamp) {
      pushEvent(state, ctx, 'jump', car.x, car.y, { actorId: car.id });
      if (prevZ <= 1) setTaunt(car, 'COOL', 1.1);
    }
    if (hitBoostPad && state.tick % 10 === 0) {
      pushEvent(state, ctx, 'boost_pad', car.x, car.y, { actorId: car.id });
    }
    if (hitWallSpeed > 140 && car.lastRammedBy && state.time - car.lastRamTime <= 0.6) {
      car.stats.wallHits++;
      applyDamage(state, ctx, car, 28, car.lastRammedBy, 0, 0, false, 'SLAMMED');
      if (!car.alive) continue;
    } else if (hitWallSpeed > 220) {
      car.stats.wallHits += 1;
      pushEvent(state, ctx, 'hit', car.x, car.y, { targetId: car.id, value: 4 });
    }

    // Nitro flame ignites Oil Slicks behind your car!
    if (car.boosting && car.z <= 12) {
      igniteOilNear(state, ctx, car.x - Math.cos(car.angle) * 26, car.y - Math.sin(car.angle) * 26, 26, car.id);
    }

    if (ball && track.pendulum && car.z < 32 && car.pendulumHitCooldown <= 0 && car.shieldTimer <= 0) {
      const dx = car.x - ball.x;
      const dy = car.y - ball.y;
      const d = Math.hypot(dx, dy);
      if (d <= track.pendulum.radius + spec.radius) {
        car.pendulumHitCooldown = 0.65;
        applyDamage(state, ctx, car, 38, null,
          ball.vx * 1.4 + dx / (d || 1) * 180, ball.vy * 1.4 + dy / (d || 1) * 180);
        if (!car.alive) continue;
      }
    }

    // Freight Train Crossing collision!
    if (track.trainCrossing && trainEval && trainEval.active && car.z < 20) {
      const tc = track.trainCrossing;
      const dx = car.x - tc.x;
      const dy = car.y - tc.y;
      const cos = Math.cos(-tc.railAngle);
      const sin = Math.sin(-tc.railAngle);
      const alongRail = dx * cos - dy * sin;
      const acrossRail = dx * sin + dy * cos;
      const halfTrain = tc.trainLength * 0.5;
      const relTrain = alongRail - trainEval.trainCenterOffset;

      if (Math.abs(relTrain) <= halfTrain && Math.abs(acrossRail) <= tc.trainWidth * 0.5 + spec.radius) {
        // Check if car is driving cleanly over the yellow Flatcar Jump Ramp section!
        const fracFromHead = (halfTrain - relTrain) / tc.trainLength;
        if (fracFromHead >= tc.flatcarStartFrac && fracFromHead <= tc.flatcarEndFrac) {
          if (car.z <= 2) {
            car.vz = 155;
            car.z = 3;
            pushEvent(state, ctx, 'jump', car.x, car.y, { actorId: car.id, label: 'FLATCAR JUMP!' });
          }
        } else {
          // Hit by freight train! Huge shove along rails + wreck!
          const rvx = Math.cos(tc.railAngle) * 480;
          const rvy = Math.sin(tc.railAngle) * 480;
          const rammer = state.time - car.lastRamTime <= 3 ? car.lastRammedBy : null;
          const owner = rammer ?? trainSwitch?.triggeredBy ?? null;
          applyDamage(state, ctx, car, 120, owner, rvx, rvy, false, 'TRAIN TAKEDOWN');
          if (!car.alive) continue;
        }
      }
    }

    // Opening Drawbridge physics!
    if (track.drawbridge && bridgeEval) {
      const db = track.drawbridge;
      const dx = car.x - db.x;
      const dy = car.y - db.y;
      const cos = Math.cos(-db.angle);
      const sin = Math.sin(-db.angle);
      const lx = dx * cos - dy * sin; // along road
      const ly = dx * sin + dy * cos; // lateral (+right)

      const onBypassLane = Math.abs(ly - db.bypassOffsetY) <= db.bypassWidth * 0.55;
      if (Math.abs(lx) <= db.gapLength * 0.48 && car.z <= 10) {
        if (!onBypassLane && bridgeEval.deckRampActive && lx < -10 && car.speed > 130) {
          // Rising bridge deck launches cars cleanly like a stunt ramp!
          car.vz = clamp(car.speed * 0.72, 170, 265);
          car.z = 2;
          pushEvent(state, ctx, 'jump', car.x, car.y, { actorId: car.id, label: 'BRIDGE LAUNCH!' });
        } else if (bridgeEval.gapDeadly && car.shieldTimer <= 0) {
          // Splash into gorge water! Fast recovery respawn (0.95s) so it's dramatic, never cruel
          pushEvent(state, ctx, 'water_splash', car.x, car.y, { targetId: car.id, label: 'SPLASH!' });
          wreckCar(state, ctx, car, bridgeSwitch?.triggeredBy ?? null, SPLASH_RESPAWN_TIME);
          continue;
        }
      }
    }

    // Stop-in-place Field Repair (2.1x faster inside Recessed Pit Bays!)
    const canRepair =
      car.hp < car.maxHp &&
      !state.suddenDeath &&
      state.config.mode !== 'sumo' &&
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
        const rateMult = car.inRepairBay ? FIELD_REPAIR_BAY_MULT : 1.0;
        car.hp = Math.min(car.maxHp, car.hp + ((car.maxHp / FIELD_REPAIR_FULL_TIME) * rateMult) * dt);
      }
    } else {
      car.stillTimer = 0;
      car.repairing = false;
    }

    if (raceMode) stepCheckpoints(state, ctx, car, track, progressBeforeMove);

    // Slasher Bike automatic side bat/machete cleave!
    if (spec.sideMelee && !car.supersonic && car.meleeCooldown <= 0 && car.z <= 20) {
      const rx = -Math.sin(car.angle);
      const ry = Math.cos(car.angle);
      for (const other of state.cars) {
        if (other.id === car.id || !other.alive || other.shieldTimer > 0) continue;
        if (state.config.mode === 'boss_raid') continue;
        const dx = other.x - car.x;
        const dy = other.y - car.y;
        const d = Math.hypot(dx, dy);
        if (d <= 56 && Math.abs(other.z - car.z) <= 20) {
          const sideDot = dx * rx + dy * ry;
          const sideSign = sideDot >= 0 ? 1 : -1;
          car.meleeCooldown = 0.72;
          car.meleeSwingTimer = 0.24;
          car.meleeSwingSide = sideSign;
          car.stats.meleeHits += 1;
          car.nitro = Math.min(CAR_MAX_NITRO, car.nitro + 12);
          applyDamage(state, ctx, other, 28, car.id, rx * sideSign * 390, ry * sideSign * 390);
          if (other.hasCrown) dropCrownFromCar(state, other);
          pushEvent(state, ctx, 'melee_cleave', other.x, other.y, {
            actorId: car.id,
            targetId: other.id,
            label: 'WHACK!',
          });
          break;
        }
      }
    }

    // Auto-MG Target Lock (checks if inside Steam cloud which breaks lock!)
    const inSteam = state.surfaceZones.some(
      (z) => z.kind === 'steam' && touchesZone(z, car.x, car.y)
    );
    const activeCone = spec.driftMgWide && car.drifting ? MG_DRIFT_CONE_RAD : MG_CONE_RAD;
    let bestTarget: CarState | null = null;
    let bestTargetDist = car.carClass === 'heavy' ? FLAK_RANGE : MG_RANGE;

    if (!inSteam && !spec.sideMelee && !spec.wheelScythes && state.config.mode !== 'boss_raid' && state.config.mode !== 'bomb_tag') {
      for (const other of state.cars) {
        if (other.id === car.id || !other.alive || other.shieldTimer > 0) continue;
        if (Math.abs(other.z - car.z) > 28) continue;
        const dx = other.x - car.x;
        const dy = other.y - car.y;
        const dist = Math.hypot(dx, dy);
        if (dist > bestTargetDist || dist < 10) continue;
        const angleToTarget = Math.atan2(dy, dx);
        const diff = Math.abs(normalizeAngle(angleToTarget - car.angle));
        if (diff <= activeCone) {
          bestTarget = other;
          bestTargetDist = dist;
        }
      }
    }

    // In Boss Raid, auto-lock onto the War Rig Boss!
    let bossLocked = false;
    if (state.config.mode === 'boss_raid' && state.boss?.alive) {
      const dx = state.boss.x - car.x;
      const dy = state.boss.y - car.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= MG_RANGE + 75) {
        const diff = Math.abs(normalizeAngle(Math.atan2(dy, dx) - car.angle));
        if (diff <= activeCone + 0.14) bossLocked = true;
      }
    }

    if (bestTarget || bossLocked) {
      car.mgTargetId = bestTarget ? bestTarget.id : 'boss';
      car.mgLockTime = Math.min(MG_LOCK_DELAY + 0.15, car.mgLockTime + dt);
    } else {
      car.mgTargetId = null;
      car.mgLockTime = Math.max(0, car.mgLockTime - dt * 2.6);
    }

    // Single Fire Button
    const firePressed = input.fire && !car.fireHeld;
    car.fireHeld = input.fire;

    if (state.config.mode === 'bomb_tag') {
      // In Bomb Tag, pressing Fire while carrying the bomb triggers a forward lunge!
      if (firePressed && car.hasBomb && car.nitro >= 16) {
        car.nitro -= 16;
        car.vx += Math.cos(car.angle) * 210;
        car.vy += Math.sin(car.angle) * 210;
        pushEvent(state, ctx, 'slingshot', car.x, car.y, { actorId: car.id });
      }
    } else {
      if (firePressed && car.weapon !== null) {
        fireSpecialWeapon(state, ctx, car);
      }

      const autoMgReady = car.mgLockTime >= MG_LOCK_DELAY && car.mgTargetId !== null;
      const manualMgReady = input.fire && car.weapon === null;
      if ((autoMgReady || manualMgReady) && car.mgCooldown <= 0) {
        firePrimary(state, ctx, car);
      }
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

      for (const other of state.cars) {
        if (other.id === car.id || !other.alive || other.shieldTimer > 0) continue;
        if (state.config.mode === 'boss_raid') continue;
        const d = Math.hypot(other.x - ox, other.y - oy);
        if (d <= ORBIT_HIT_RADIUS + CAR_CLASSES[other.carClass].radius * 0.7) {
          const nx = (other.x - ox) / (d || 1);
          const ny = (other.y - oy) / (d || 1);
          pushEvent(state, ctx, 'explosion', ox, oy, { value: 52, actorId: car.id });
          applyDamage(state, ctx, other, ORBIT_DAMAGE, car.id, nx * ORBIT_KNOCKBACK, ny * ORBIT_KNOCKBACK);
          consumed = true;
          break;
        }
      }

      // Hit Boss
      if (!consumed && state.boss?.alive && Math.hypot(state.boss.x - ox, state.boss.y - oy) <= 58) {
        pushEvent(state, ctx, 'explosion', ox, oy, { value: 52, actorId: car.id });
        damageBoss(state, ctx, ORBIT_DAMAGE * 1.4, car.id, ox, oy);
        consumed = true;
      }

      // Intercept enemy missiles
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

      // Clear enemy mines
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

  // 2. Mass-weighted car-to-car collisions (plus Ben-Hur wheel scythes, Plow crunch, Bomb Tag transfer, Crown steal!)
  for (let i = 0; i < state.cars.length; i++) {
    const a = state.cars[i];
    if (!a.alive) continue;
    for (let j = i + 1; j < state.cars.length; j++) {
      if (!a.alive) break;
      const b = state.cars[j];
      if (!b.alive) continue;
      if (Math.abs(a.z - b.z) > 22) continue;

      const specA = CAR_CLASSES[a.carClass];
      const specB = CAR_CLASSES[b.carClass];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const minDist = specA.radius + specB.radius;
      if (dist < minDist && dist > 0.001) {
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

        // Bomb Tag pass-on-contact!
        if (state.config.mode === 'bomb_tag') {
          if (a.hasBomb && b.bombShieldTimer <= 0) {
            a.hasBomb = false;
            b.hasBomb = true;
            a.bombShieldTimer = 0.9;
            state.bombTimer = Math.max(4, Math.min(14, state.bombTimer + 2.2));
            pushEvent(state, ctx, 'bomb_pass', b.x, b.y, { actorId: a.id, targetId: b.id, label: 'TAGGED!' });
            setTaunt(a, 'TAG!', 1.0);
          } else if (b.hasBomb && a.bombShieldTimer <= 0) {
            b.hasBomb = false;
            a.hasBomb = true;
            b.bombShieldTimer = 0.9;
            state.bombTimer = Math.max(4, Math.min(14, state.bombTimer + 2.2));
            pushEvent(state, ctx, 'bomb_pass', a.x, a.y, { actorId: b.id, targetId: a.id, label: 'TAGGED!' });
            setTaunt(b, 'TAG!', 1.0);
          }
        }

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const velAlongNormal = rvx * nx + rvy * ny;
        if (velAlongNormal < 0 && (tryDemo(state, ctx, a, b, nx, ny) || tryDemo(state, ctx, b, a, -nx, -ny))) continue;
        const cutA = tryScythes(state, ctx, a, b, nx, ny);
        const cutB = tryScythes(state, ctx, b, a, -nx, -ny);
        if (cutA || cutB) continue;
        if (velAlongNormal < 0) {
          const bounce = state.config.mode === 'sumo' ? 0.85 : 0.55;
          const impulse = (-(1 + bounce) * velAlongNormal) / invSum;
          a.vx -= impulse * invA * nx;
          a.vy -= impulse * invA * ny;
          b.vx += impulse * invB * nx;
          b.vy += impulse * invB * ny;

          const impact = -velAlongNormal;

          // Crown steal on hard slam!
          if (state.config.mode === 'crown' && impact > 110) {
            if (a.hasCrown && b.speed > 170) dropCrownFromCar(state, a);
            if (b.hasCrown && a.speed > 170) dropCrownFromCar(state, b);
          }

          // Standard & Deliverator Plow Ramming (with 0.6s pin immunity so zero wall stunlock!)
          if (impact > 125) {
            const baseRam = clamp((impact - 110) * 0.055, 5, 18);
            const plowA = specA.boostPlow && a.boosting ? 1.5 : 1.0;
            const plowB = specB.boostPlow && b.boosting ? 1.5 : 1.0;

            if (a.speed * specA.mass * plowA > b.speed * specB.mass * plowB + 30) {
              const knock = specA.boostPlow && a.boosting && b.wallPinImmunity <= 0 ? 280 : 120;
              if (specA.boostPlow && a.boosting) b.wallPinImmunity = 0.6;
              applyDamage(state, ctx, b, baseRam * specA.ramDamageMult * plowA, a.id, nx * knock, ny * knock, true);
            } else if (b.speed * specB.mass * plowB > a.speed * specA.mass * plowA + 30) {
              const knock = specB.boostPlow && b.boosting && a.wallPinImmunity <= 0 ? 280 : 120;
              if (specB.boostPlow && b.boosting) a.wallPinImmunity = 0.6;
              applyDamage(state, ctx, a, baseRam * specB.ramDamageMult * plowB, b.id, -nx * knock, -ny * knock, true);
            } else {
              applyDamage(state, ctx, a, baseRam * 0.55 * specB.ramDamageMult, b.id, -nx * 90, -ny * 90, true);
              applyDamage(state, ctx, b, baseRam * 0.55 * specA.ramDamageMult, a.id, nx * 90, ny * 90, true);
            }
          }
        }
      }
    }
  }

  // 2b. Unified Elemental SurfaceZones (Oil, Fire, Water, Electrified Water, Steam, Caltrops!)
  for (let i = state.surfaceZones.length - 1; i >= 0; i--) {
    const z = state.surfaceZones[i];
    if (z.kind === 'slag') {
      const water = state.surfaceZones.find(w => w.kind === 'water' && touchesZone(z, w.x, w.y, w.radius));
      if (water) {
        steamBlast(state, ctx, z, water.ownerId);
        water.ttl = 0;
      }
    }
    const decayMult = z.kind === 'fire' && state.weather === 'rain' ? 2.0 : 1.0;
    z.ttl -= dt * decayMult;
    if (z.ttl <= 1e-8 && z.kind !== 'slag') {
      state.surfaceZones.splice(i, 1);
      continue;
    }

    for (const car of state.cars) {
      if (!car.alive || car.z > 14) continue; // Jump ramps vault cleanly over ALL surface hazards!
      if (!touchesZone(z, car.x, car.y, CAR_CLASSES[car.carClass].radius * 0.55)) continue;

      if (z.kind === 'slag') {
        car.burnTimer = 0.35;
        if (state.tick % 12 === 0) {
          applyDamage(state, ctx, car, 16 * 0.2, z.ownerId, 0, 0, false, 'SLAG TRAP');
        }
      } else if (z.kind === 'fire') {
        car.burnTimer = 0.35;
        if (state.tick % 12 === 0) {
          applyDamage(state, ctx, car, FIRE_DPS * 0.2, z.ownerId);
        }
      } else if (z.kind === 'electrified_water') {
        car.empSlowTimer = Math.max(car.empSlowTimer, 0.45);
        if (state.tick % 12 === 0) {
          applyDamage(state, ctx, car, ELECTRIFIED_DPS * 0.2, z.ownerId);
        }
      } else if (z.kind === 'water') {
        car.burnTimer = 0; // Water instantly douses burn!
      } else if (z.kind === 'caltrops') {
        if (car.id === z.ownerId && z.ttl > CALTROPS_TTL - 1.1) continue;
        car.punctureTimer = CALTROPS_SLOW_TIME;
        applyDamage(state, ctx, car, CALTROPS_DAMAGE, z.ownerId);
        pushEvent(state, ctx, 'debris_hit', z.x, z.y, { targetId: car.id, value: CALTROPS_DAMAGE, label: 'PUNCTURED!' });
        state.surfaceZones.splice(i, 1);
        break;
      }
    }
    if (z.kind === 'slag' && z.ttl <= 1e-8) {
      z.kind = 'slag_crust';
      z.ttl = z.maxTtl = MATCH_DURATION_SEC + SUDDEN_DEATH_SEC;
    }
  }

  // 2c. Fuel barrels and hydrants
  for (const prop of state.props) {
    if (!prop.active) {
      prop.respawnTimer -= dt;
      if (prop.respawnTimer <= 0) {
        prop.active = true;
        prop.hp = prop.maxHp;
      }
      continue;
    }

    for (const car of state.cars) {
      if (!car.alive || car.z > 18) continue;
      const spec = CAR_CLASSES[car.carClass];
      const dx = car.x - prop.x;
      const dy = car.y - prop.y;
      const dist = Math.hypot(dx, dy);
      const minD = prop.radius + spec.radius;
      if (dist < minD) {
        damageProp(state, ctx, prop, 999, car.id);
        break;
      }
    }
  }

  // 2d. Track & Wreck Debris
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
      if (d.respawnTimer <= 0) d.active = true;
      continue;
    }
    if (!d.active) continue;

    for (const car of state.cars) {
      if (!car.alive || car.z > 16) continue;
      if (Math.hypot(car.x - d.x, car.y - d.y) <= CAR_CLASSES[car.carClass].radius + d.radius) {
        car.vx *= 0.86;
        car.vy *= 0.86;
        applyDamage(state, ctx, car, DEBRIS_DAMAGE, null);
        pushEvent(state, ctx, 'debris_hit', d.x, d.y, { targetId: car.id, value: DEBRIS_DAMAGE });
        if (d.temporary) state.debris.splice(i, 1);
        else {
          d.active = false;
          d.respawnTimer = DEBRIS_RESPAWN_TIME;
        }
        break;
      }
    }
  }

  // 2e. Parachuting Supply Drops!
  for (let i = state.supplyDrops.length - 1; i >= 0; i--) {
    const drop = state.supplyDrops[i];
    if (!drop.landed) {
      drop.timer -= dt;
      if (drop.timer <= 0) {
        drop.landed = true;
        pushEvent(state, ctx, 'explosion', drop.x, drop.y, { value: 65, label: 'CRATE LANDED!' });
      }
      continue;
    }
    drop.ttl -= dt;
    if (drop.ttl <= 0) {
      state.supplyDrops.splice(i, 1);
      continue;
    }
    for (const car of state.cars) {
      if (!car.alive || car.z > 24) continue;
      if (Math.hypot(car.x - drop.x, car.y - drop.y) <= CAR_CLASSES[car.carClass].radius + 26) {
        // Smash crate -> burst of 3 high-value drops + instant +40 bonus score!
        car.score += 40;
        car.nitro = CAR_MAX_NITRO;
        car.hp = Math.min(car.maxHp, car.hp + 35);
        pushEvent(state, ctx, 'pickup', drop.x, drop.y, { actorId: car.id, label: 'GOLD LOOT +40!' });
        pushFeed(state, ctx, `${car.name} smashed the Gold Supply Drop!`, '#ffd60a');
        const lootKinds: PickupKind[] = ['track_missile', 'blue_shell', 'ripsaw', 'emp_pulse', 'orbit_missiles'];
        for (let k = 0; k < 2; k++) {
          const ang = nextRand(ctx) * Math.PI * 2;
          state.pickups.push({
            id: ctx.nextEntityId++,
            x: drop.x + Math.cos(ang) * 46,
            y: drop.y + Math.sin(ang) * 46,
            kind: lootKinds[Math.floor(nextRand(ctx) * lootKinds.length)],
            active: true,
            respawnTimer: 0,
            temporary: true,
            ttl: 14,
          });
        }
        state.supplyDrops.splice(i, 1);
        break;
      }
    }
  }

  // 3. Machine Gun Bullets (also ignite Oil Slicks, damage Props, and damage Boss!)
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

    if (hitSwitchOrCrust(state, ctx, track, b, 4)) {
      state.bullets.splice(i, 1);
      continue;
    }
    const damage = b.flak ? FLAK_DAMAGE : MG_DAMAGE;
    // Bullets ignite Oil Slicks!
    if (state.tick % 3 === 0) {
      igniteOilNear(state, ctx, b.x, b.y, 12, b.ownerId === 'boss' ? null : b.ownerId);
    }

    // Hit destructible props
    let hit = false;
    for (const prop of state.props) {
      if (!prop.active) continue;
      if (Math.hypot(prop.x - b.x, prop.y - b.y) <= prop.radius + 5) {
        damageProp(state, ctx, prop, damage * 2.4, b.ownerId === 'boss' ? null : b.ownerId);
        hit = true;
        break;
      }
    }
    if (hit) {
      state.bullets.splice(i, 1);
      continue;
    }

    // Hit Boss
    if (state.boss?.alive && b.ownerId !== 'boss') {
      if (Math.hypot(state.boss.x - b.x, state.boss.y - b.y) <= 50) {
        damageBoss(state, ctx, damage * 1.4, b.ownerId, b.x, b.y);
        state.bullets.splice(i, 1);
        continue;
      }
    }

    // Hit Cars
    for (const car of state.cars) {
      if (car.id === b.ownerId || !car.alive || car.z > 24) continue;
      if (Math.hypot(car.x - b.x, car.y - b.y) <= CAR_CLASSES[car.carClass].radius + 4) {
        const shove = b.flak ? 0.085 : b.ownerId === 'boss' ? 0.015 : 0.045;
        applyDamage(state, ctx, car, b.ownerId === 'boss' ? 7.5 : damage, b.ownerId, b.vx * shove, b.vy * shove);
        hit = true;
        break;
      }
    }
    if (hit) {
      state.bullets.splice(i, 1);
    }
  }

  // 3b. Ricochet Rip-Saw Blades!
  for (let i = state.sawblades.length - 1; i >= 0; i--) {
    const sb = state.sawblades[i];
    sb.x += sb.vx * dt;
    sb.y += sb.vy * dt;
    sb.angle = normalizeAngle(sb.angle + 22 * dt);
    sb.ttl -= dt;

    if (sb.ttl <= 0) {
      state.sawblades.splice(i, 1);
      continue;
    }

    if (hitSwitchOrCrust(state, ctx, track, sb, RIPSAW_RADIUS)) {
      state.sawblades.splice(i, 1);
      continue;
    }

    // Ricochet off track barriers!
    const q = queryTrackPoint(track, sb.x, sb.y);
    if (q.distFromCenter > q.barrierDist - RIPSAW_RADIUS) {
      if (sb.bouncesLeft <= 0) {
        state.sawblades.splice(i, 1);
        continue;
      }
      sb.bouncesLeft -= 1;
      const dot = sb.vx * q.pushX + sb.vy * q.pushY;
      if (dot < 0) {
        sb.vx = (sb.vx - 2 * dot * q.pushX) * 1.08;
        sb.vy = (sb.vy - 2 * dot * q.pushY) * 1.08;
      }
      const excess = q.distFromCenter - (q.barrierDist - RIPSAW_RADIUS);
      sb.x += q.pushX * (excess + 3);
      sb.y += q.pushY * (excess + 3);
      pushEvent(state, ctx, 'ripsaw_bounce', sb.x, sb.y, { value: RIPSAW_MAX_BOUNCES - sb.bouncesLeft });
    }

    // Slice Boss
    if (state.boss?.alive && Math.hypot(state.boss.x - sb.x, state.boss.y - sb.y) <= 56) {
      damageBoss(state, ctx, RIPSAW_DAMAGE * 1.5, sb.ownerId, sb.x, sb.y);
      pushEvent(state, ctx, 'hit', sb.x, sb.y, { actorId: sb.ownerId, value: RIPSAW_DAMAGE });
      state.sawblades.splice(i, 1);
      continue;
    }

    // Slice Cars (vaultable via jump ramps z > 14!)
    for (const car of state.cars) {
      if (!car.alive || car.z > 14) continue;
      // Owner has 0.55s self-hit grace & reduced self-damage so ricochets feel fun, never cheap
      if (car.id === sb.ownerId && sb.ttl > RIPSAW_TTL - 0.55) continue;
      if (Math.hypot(car.x - sb.x, car.y - sb.y) <= CAR_CLASSES[car.carClass].radius + RIPSAW_RADIUS) {
        const dmg = car.id === sb.ownerId ? RIPSAW_DAMAGE * 0.4 : RIPSAW_DAMAGE;
        applyDamage(state, ctx, car, dmg, sb.ownerId, sb.vx * 0.3, sb.vy * 0.3);
        state.sawblades.splice(i, 1);
        break;
      }
    }
  }

  // 4. Track-Following Missiles & Leader-Hunting Blue Shells
  for (let i = state.missiles.length - 1; i >= 0; i--) {
    const m = state.missiles[i];
    const isBlue = m.kind === 'blue_shell';
    const speed = isBlue ? BLUE_SHELL_SPEED : MISSILE_SPEED;
    const turnRate = isBlue ? BLUE_SHELL_TURN_RATE : MISSILE_TURN_RATE;
    const hitRadius = isBlue ? BLUE_SHELL_HIT_RADIUS : MISSILE_HIT_RADIUS;
    const blastRadius = isBlue ? BLUE_SHELL_BLAST_RADIUS : MISSILE_BLAST_RADIUS;
    const damage = isBlue ? BLUE_SHELL_DAMAGE : MISSILE_DAMAGE;
    const knockback = isBlue ? BLUE_SHELL_KNOCKBACK : MISSILE_KNOCKBACK;

    m.ttl -= dt;
    if (m.ttl <= 0) {
      pushEvent(state, ctx, 'explosion', m.x, m.y, { value: isBlue ? 70 : 45, actorId: m.ownerId });
      state.missiles.splice(i, 1);
      continue;
    }

    let blueTarget: CarState | undefined;
    if (!m.flared) {
      m.splineDist = (m.splineDist + speed * dt) % track.totalLength;
      const lookSample = sampleSplineAtDistance(track, m.splineDist + (isBlue ? 145 : 125));
      let targetX = lookSample.x;
      let targetY = lookSample.y;
      m.targetId = null;

      if (state.config.mode === 'boss_raid' && state.boss?.alive) {
        const d = Math.hypot(state.boss.x - m.x, state.boss.y - m.y);
        if (isBlue || d < 520) {
          targetX = state.boss.x;
          targetY = state.boss.y;
          m.targetId = 'boss';
        }
      } else if (isBlue) {
        // Blue shells always hunt the current 1st-place rival and ignore everyone else along the way.
        blueTarget = rankCars(state).find((c) => c.id !== m.ownerId && c.alive && !c.eliminated);
        if (blueTarget) {
          m.targetId = blueTarget.id;
          const dist = Math.hypot(blueTarget.x - m.x, blueTarget.y - m.y);
          if (track.isArena || dist < 420) {
            targetX = blueTarget.x + blueTarget.vx * 0.1;
            targetY = blueTarget.y + blueTarget.vy * 0.1;
          }
        }
      } else {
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
      }

      const desiredAngle = Math.atan2(targetY - m.y, targetX - m.x);
      const deltaAngle = normalizeAngle(desiredAngle - m.angle);
      const maxTurn = turnRate * dt;
      m.angle = normalizeAngle(m.angle + clamp(deltaAngle, -maxTurn, maxTurn));
    }

    m.vx = Math.cos(m.angle) * speed;
    m.vy = Math.sin(m.angle) * speed;
    m.x += m.vx * dt;
    m.y += m.vy * dt;
    m.splineDist = advanceTrackDistance(track, m.x, m.y, m.splineDist, 320);

    let exploded = false;
    if ((!isBlue && hitSwitchOrCrust(state, ctx, track, m, 10)) ||
        (state.boss?.alive && Math.hypot(state.boss.x - m.x, state.boss.y - m.y) <= 58)) {
      detonateArea(state, ctx, m.x, m.y, blastRadius, damage, knockback, m.ownerId);
      exploded = true;
    }
    if (!exploded) {
      const candidates = isBlue ? (blueTarget ? [blueTarget] : []) : state.cars;
      for (const car of candidates) {
        if (car.id === m.ownerId || !car.alive) continue;
        if (Math.hypot(car.x - m.x, car.y - m.y) <= hitRadius + CAR_CLASSES[car.carClass].radius * 0.5) {
          detonateArea(state, ctx, m.x, m.y, blastRadius, damage, knockback, m.ownerId, car.id);
          if (isBlue) {
            pushEvent(state, ctx, 'announce', car.x, car.y, { actorId: m.ownerId, targetId: car.id, label: 'BLUE SHELL!' });
          }
          exploded = true;
          break;
        }
      }
    }
    if (exploded) state.missiles.splice(i, 1);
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
    if (state.boss?.alive && mine.ownerId !== 'boss' && Math.hypot(state.boss.x - mine.x, state.boss.y - mine.y) <= 56) {
      detonateArea(state, ctx, mine.x, mine.y, MINE_BLAST_RADIUS, MINE_DAMAGE, MINE_KNOCKBACK, mine.ownerId);
      triggered = true;
    }
    if (!triggered) {
      for (const car of state.cars) {
        if (!car.alive || car.z > 18) continue;
        if (car.id === mine.ownerId && mine.ttl > MINE_TTL - 1.5) continue;
        if (Math.hypot(car.x - mine.x, car.y - mine.y) <= MINE_TRIGGER_RADIUS + CAR_CLASSES[car.carClass].radius * 0.5) {
          detonateArea(state, ctx, mine.x, mine.y, MINE_BLAST_RADIUS, MINE_DAMAGE, MINE_KNOCKBACK, mine.ownerId, car.id);
          triggered = true;
          break;
        }
      }
    }
    if (triggered) state.mines.splice(i, 1);
  }

  // 6. Rotating pickups and short-lived loot from wrecks and supply drops.
  const respawnRate = state.overdriveActive ? 2.0 : 1.0;
  for (let i = state.pickups.length - 1; i >= 0; i--) {
    const p = state.pickups[i];
    if (p.temporary) {
      p.ttl -= dt;
      if (p.ttl <= 0) {
        state.pickups.splice(i, 1);
        continue;
      }
    } else {
      refreshPickup(state, ctx, track, p, dt * respawnRate);
    }
    if (!p.active) continue;

    for (const car of state.cars) {
      if (!car.alive || car.z > 24) continue;
      if (Math.hypot(car.x - p.x, car.y - p.y) > CAR_CLASSES[car.carClass].radius + 18) continue;

      let picked = false;
      let label = '';

      if (p.kind === 'repair') {
        if (car.hp < car.maxHp && !state.suddenDeath) {
          car.hp = Math.min(car.maxHp, car.hp + REPAIR_AMOUNT);
          car.punctureTimer = 0;
          picked = true;
          label = `+${REPAIR_AMOUNT} HP`;
        }
      } else if (p.kind === 'nitro') {
        if (car.nitro < CAR_MAX_NITRO - 5) {
          car.nitro = Math.min(CAR_MAX_NITRO, car.nitro + NITRO_PICKUP_AMOUNT);
          picked = true;
          label = 'NITRO!';
        }
      } else if (state.config.mode !== 'bomb_tag') {
        const ammoMap: Record<SpecialWeaponType, number> = {
          mine: MINE_AMMO,
          track_missile: MISSILE_AMMO,
          blue_shell: BLUE_SHELL_AMMO,
          orbit_missiles: 1,
          caltrops: CALTROPS_AMMO,
          oil_slick: OIL_AMMO,
          ripsaw: RIPSAW_AMMO,
          emp_pulse: EMP_AMMO,
        };
        const labelMap: Record<SpecialWeaponType, string> = {
          mine: 'MINES x3',
          track_missile: 'MISSILES x2',
          blue_shell: 'BLUE SHELL',
          orbit_missiles: 'ORBIT x3',
          caltrops: 'SPIKES x2',
          oil_slick: 'OIL SLICK x2',
          ripsaw: 'RIP-SAW x2',
          emp_pulse: 'EMP NOVA',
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
        pushEvent(state, ctx, 'pickup', p.x, p.y, { actorId: car.id, label });
        if (p.temporary) state.pickups.splice(i, 1);
        else {
          p.active = false;
          p.respawnTimer = PICKUP_RESPAWN_TIME;
        }
        break;
      }
    }
  }

  // 7. Mode-specific step logic
  if (state.config.mode === 'boss_raid') {
    if (stepBossRaid(state, ctx, track, dt)) return;
  } else if (state.config.mode === 'sumo') {
    if (stepSumoMode(state, ctx, track, dt)) return;
  } else if (state.config.mode === 'leash') {
    stepLeashMode(state, ctx);
    if (state.phaseTimer <= 0) finishMatch(state);
    return;
  } else if (state.config.mode === 'bomb_tag') {
    stepBombTagMode(state, ctx, dt);
  } else if (state.config.mode === 'crown') {
    stepCrownMode(state, ctx, track, dt);
  }

  // 8. Match end & 1-HP Sudden-Death Overtime check!
  const lapFinisher = state.config.mode === 'race'
    ? rankCars(state).find((c) => c.lap > targetLaps)
    : undefined;
  if (lapFinisher) {
    lapFinisher.score += POINTS_FINISH_FIRST;
    pushFeed(
      state,
      ctx,
      `${lapFinisher.name} finished ${targetLaps} laps! (+${POINTS_FINISH_FIRST})`,
      lapFinisher.color
    );
  }

  if (lapFinisher || state.phaseTimer <= 0) {
    // Check if close finish -> trigger 1-HP Sudden-Death Overtime!
    if (
      !state.suddenDeath &&
      !lapFinisher &&
      (state.config.mode === 'race' || state.config.mode === 'crown') &&
      state.cars.length >= 2
    ) {
      const sorted = rankCars(state);
      const closeFinish = state.config.mode === 'race'
        ? sorted[0].lap === sorted[1].lap && Math.abs(sorted[0].raceProgress - sorted[1].raceProgress) <= 220
        : sorted[0].score - sorted[1].score <= 25;
      if (closeFinish) {
        state.suddenDeath = true;
        state.phaseTimer = SUDDEN_DEATH_SEC;
        for (const c of state.cars) {
          if (c.alive) {
            c.hp = 1;
            c.shieldTimer = Math.max(c.shieldTimer, 1.2); // 1.2s grace shield
            c.nitro = CAR_MAX_NITRO;
          }
        }
        pushEvent(state, ctx, 'sudden_death', track.worldWidth * 0.5, track.worldHeight * 0.5, {
          label: '1-HP SUDDEN DEATH!',
        });
        pushFeed(state, ctx, 'TIEBREAKER! 1-HP SUDDEN DEATH OVERTIME!', '#ff3b30');
        return;
      }
    }

    finishMatch(state);
  }
}
