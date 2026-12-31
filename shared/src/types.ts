export const TICK_RATE = 60;
export const LAN_RECONNECT_MS = 15_000;
export const DT = 1 / TICK_RATE;
export const SNAPSHOT_RATE = 20;
export const MAX_PLAYERS = 6;

export const MATCH_DURATION_SEC = 210;
export const DEFAULT_LAPS = 5;
export const SCORE_TO_WIN = 500;
export const COUNTDOWN_SEC = 3;
export const POST_MATCH_SEC = 18;
export const OVERDRIVE_SEC = 45;
export const SUDDEN_DEATH_SEC = 20;

export const CAR_RADIUS = 19;
export const CAR_LENGTH = 44;
export const CAR_WIDTH = 24;
export const CAR_MAX_HP = 100;
export const CAR_MAX_NITRO = 100;
export const BOOST_PAD_MAX_SPEED = 520;
export const RESPAWN_TIME = 2.2;
export const SPLASH_RESPAWN_TIME = 0.95;
export const SPAWN_SHIELD_TIME = 1.6;

export const POINTS_CHECKPOINT = 25;
export const POINTS_CHECKPOINT_FIRST = 10;
export const POINTS_LAP = 75;
export const POINTS_FINISH_FIRST = 150;
export const POINTS_KILL = 60;
export const POINTS_BOUNTY_BONUS = 60; // total +120 for leader takedown
export const POINTS_NEMESIS_BONUS = 50;
export const POINTS_ASSIST = 20;

export const MG_RANGE = 450;
export const MG_CONE_RAD = 0.34;
export const MG_DRIFT_CONE_RAD = 0.62; // widened auto-turret cone for Interceptor while drifting
export const MG_LOCK_DELAY = 0.2; // 200ms steady aim delay before auto-fire
export const MG_COOLDOWN = 0.095;
export const MG_DAMAGE = 6.2;
export const FLAK_DAMAGE = 7.5;
export const FLAK_COOLDOWN = 0.42;
export const FLAK_RANGE = 220;
export const LEASH_DISTANCE = 950;
export const LEASH_ROUNDS_TO_WIN = 4;
export const MG_BULLET_SPEED = 960;
export const MG_BULLET_TTL = 0.48;

export const MINE_AMMO = 3;
export const MINE_ARM_TIME = 0.5;
export const MINE_TTL = 22;
export const MINE_TRIGGER_RADIUS = 28;
export const MINE_BLAST_RADIUS = 92;
export const MINE_DAMAGE = 34;
export const MINE_KNOCKBACK = 280;

export const MISSILE_AMMO = 2;
export const MISSILE_SPEED = 520;
export const MISSILE_TURN_RATE = 6.0;
export const MISSILE_TTL = 7.2;
export const MISSILE_HIT_RADIUS = 26;
export const MISSILE_BLAST_RADIUS = 80;
export const MISSILE_DAMAGE = 36;
export const MISSILE_KNOCKBACK = 300;
export const BLUE_SHELL_AMMO = 1;
export const BLUE_SHELL_SPEED = 660;
export const BLUE_SHELL_TURN_RATE = 8.5;
export const BLUE_SHELL_TTL = 14;
export const BLUE_SHELL_HIT_RADIUS = 30;
export const BLUE_SHELL_BLAST_RADIUS = 115;
export const BLUE_SHELL_DAMAGE = 55;
export const BLUE_SHELL_KNOCKBACK = 380;
export const FLARE_DODGE_WINDOW_DIST = 260; // ~0.55-0.6s warning distance for 20Hz fairness
export const FLARE_NITRO_COST = 16;
export const RECOVERY_NITRO_COST = 14;

export const ORBIT_COUNT = 3;
export const ORBIT_RADIUS = 50;
export const ORBIT_ANGULAR_SPEED = 4.9;
export const ORBIT_TTL = 11;
export const ORBIT_HIT_RADIUS = 30;
export const ORBIT_DAMAGE = 28;
export const ORBIT_KNOCKBACK = 340;

export const CALTROPS_AMMO = 2;
export const CALTROPS_TTL = 16;
export const CALTROPS_DAMAGE = 10;
export const CALTROPS_SLOW_TIME = 2.2;

export const OIL_AMMO = 2;
export const OIL_TTL = 14;
export const OIL_RADIUS = 62;
export const FIRE_TTL = 6.0;
export const FIRE_DPS = 11;
export const WATER_TTL = 14;
export const WATER_RADIUS = 72;
export const ELECTRIFIED_TTL = 3.2;
export const ELECTRIFIED_DPS = 14;
export const STEAM_TTL = 2.2;

export const RIPSAW_AMMO = 2;
export const RIPSAW_SPEED = 660;
export const RIPSAW_TTL = 4.2;
export const RIPSAW_MAX_BOUNCES = 3;
export const RIPSAW_DAMAGE = 28;
export const RIPSAW_RADIUS = 16;

export const EMP_AMMO = 1;
export const EMP_RADIUS = 175;
export const EMP_DAMAGE = 18;
export const EMP_KNOCKBACK = 360;
export const EMP_SLOW_TIME = 1.4;

export const MAX_SURFACE_ZONES = 16;

export const REPAIR_AMOUNT = 45;
export const NITRO_PICKUP_AMOUNT = 70;
export const PICKUP_RESPAWN_TIME = 4;
export const WRECK_DROP_TTL = 16;

export const FIELD_REPAIR_FULL_TIME = 5.0; // 5s from 0% to 100% hull when stopped in place
export const FIELD_REPAIR_BAY_MULT = 2.1; // ~2.4s full repair inside sheltered pit bays
export const FIELD_REPAIR_STOP_DELAY = 0.35;
export const FIELD_REPAIR_DAMAGE_PAUSE = 0.65;

export const DEBRIS_DAMAGE = 6;
export const DEBRIS_RADIUS = 13;
export const DEBRIS_RESPAWN_TIME = 18;
export const WRECK_DEBRIS_TTL = 22;

export type TrackId =
  | 'amiga_circuit'
  | 'drawbridge_gorge'
  | 'crossroads_brawl'
  | 'thunderdome_arena'
  | 'slag_foundry'
  | 'spruce_pass';

export type GameModeId = 'race' | 'boss_raid' | 'sumo' | 'bomb_tag' | 'crown' | 'leash';
export type ActiveWeather = 'clear' | 'rain' | 'snow' | 'night';
export type WeatherSetting = ActiveWeather | 'dynamic';

export type SpecialWeaponType =
  | 'mine'
  | 'track_missile'
  | 'blue_shell'
  | 'orbit_missiles'
  | 'caltrops'
  | 'oil_slick'
  | 'ripsaw'
  | 'emp_pulse';

export type PickupKind = SpecialWeaponType | 'repair' | 'nitro';
export type MatchPhase = 'lobby' | 'countdown' | 'racing' | 'finished';
export type CarClassId = 'light' | 'balanced' | 'heavy' | 'bike' | 'chariot';

export type LiveryId = 'none' | 'stripes' | 'flames' | 'hazard';
export type RoofModId = 'none' | 'spoiler' | 'bullbar' | 'siren' | 'wings';
export type FlameColorId = 'classic' | 'cyan' | 'lime' | 'violet' | 'gold';
export type HornId = 'rally' | 'truck' | 'chiptune' | 'siren';

export interface CosmeticLoadout {
  livery: LiveryId;
  roofMod: RoofModId;
  flameColor: FlameColorId;
  horn: HornId;
}

export const DEFAULT_COSMETICS: CosmeticLoadout = {
  livery: 'none',
  roofMod: 'none',
  flameColor: 'classic',
  horn: 'rally',
};

export interface CarClassSpec {
  id: CarClassId;
  label: string;
  tagline: string;
  maxHp: number;
  speedMult: number;
  accelMult: number;
  turnMult: number;
  mass: number;
  radius: number;
  armorDamageMult: number;
  ramDamageMult: number;
  driftNitroRate: number;
  driftMgWide: boolean;
  boostPlow: boolean;
  sideMelee: boolean;
  wheelScythes: boolean;
}

export const CAR_CLASSES: Record<CarClassId, CarClassSpec> = {
  light: {
    id: 'light',
    label: 'Interceptor',
    tagline: 'Drift turbo + wide drift MG · 85 HP',
    maxHp: 85,
    speedMult: 1.07,
    accelMult: 1.08,
    turnMult: 1.1,
    mass: 0.85,
    radius: 18,
    armorDamageMult: 1.04,
    ramDamageMult: 0.82,
    driftNitroRate: 18,
    driftMgWide: true,
    boostPlow: false,
    sideMelee: false,
    wheelScythes: false,
  },
  balanced: {
    id: 'balanced',
    label: 'Vagabond',
    tagline: 'Balanced combat rally · 100 HP',
    maxHp: 100,
    speedMult: 1.0,
    accelMult: 1.0,
    turnMult: 1.0,
    mass: 1.0,
    radius: 19,
    armorDamageMult: 1.0,
    ramDamageMult: 1.0,
    driftNitroRate: 6,
    driftMgWide: false,
    boostPlow: false,
    sideMelee: false,
    wheelScythes: false,
  },
  heavy: {
    id: 'heavy',
    label: 'Deliverator',
    tagline: 'Flak shotgun & heavy plow · 145 HP',
    maxHp: 145,
    speedMult: 0.93,
    accelMult: 0.92,
    turnMult: 0.9,
    mass: 1.5,
    radius: 21,
    armorDamageMult: 0.84,
    ramDamageMult: 1.55,
    driftNitroRate: 4,
    driftMgWide: false,
    boostPlow: true,
    sideMelee: false,
    wheelScythes: false,
  },
  bike: {
    id: 'bike',
    label: 'Road Ripper',
    tagline: 'Agile bike · side bat/machete cleave · 78 HP',
    maxHp: 78,
    speedMult: 1.09,
    accelMult: 1.18,
    turnMult: 1.24,
    mass: 0.72,
    radius: 14,
    armorDamageMult: 1.08,
    ramDamageMult: 0.72,
    driftNitroRate: 10,
    driftMgWide: false,
    boostPlow: false,
    sideMelee: true,
    wheelScythes: false,
  },
  chariot: {
    id: 'chariot',
    label: 'Gladiator',
    tagline: 'Ben-Hur wheel scythes · shreds sides · 118 HP',
    maxHp: 118,
    speedMult: 0.98,
    accelMult: 0.96,
    turnMult: 0.94,
    mass: 1.22,
    radius: 20,
    armorDamageMult: 0.92,
    ramDamageMult: 1.15,
    driftNitroRate: 7,
    driftMgWide: false,
    boostPlow: false,
    sideMelee: false,
    wheelScythes: true,
  },
};

export interface GameModeMeta {
  id: GameModeId;
  label: string;
  shortLabel: string;
  tagline: string;
  defaultTrack: TrackId;
}

export const GAME_MODES: Record<GameModeId, GameModeMeta> = {
  race: {
    id: 'race',
    label: 'Rally Brawl',
    shortLabel: 'RACE',
    tagline: 'Hit damaged rivals to launch them. Tap nitro in midair to recover.',
    defaultTrack: 'amiga_circuit',
  },
  boss_raid: {
    id: 'boss_raid',
    label: 'War Rig Raid (Co-op)',
    shortLabel: 'CO-OP BOSS',
    tagline: 'Team up to destroy the armored multi-turret War Rig!',
    defaultTrack: 'amiga_circuit',
  },
  sumo: {
    id: 'sumo',
    label: 'Voltage Ring Sumo',
    shortLabel: 'SUMO',
    tagline: 'Shrinking electric ring · hits raise knockback %',
    defaultTrack: 'thunderdome_arena',
  },
  bomb_tag: {
    id: 'bomb_tag',
    label: 'Hot-Fuse Bomb Tag',
    shortLabel: 'BOMB TAG',
    tagline: 'Pass the 14s ticking roof bomb before it blows!',
    defaultTrack: 'thunderdome_arena',
  },
  crown: {
    id: 'crown',
    label: 'Vault Crown Heist',
    shortLabel: 'CROWN',
    tagline: 'Hold the crown, bank Extraction bonuses, slam to steal!',
    defaultTrack: 'thunderdome_arena',
  },
  leash: {
    id: 'leash',
    label: 'Pack Leash',
    shortLabel: 'LEASH',
    tagline: 'Stay within 950 px of the leader. Last car standing wins the round. First to four wins!',
    defaultTrack: 'amiga_circuit',
  },
};

export const CAR_PALETTE = [
  '#ef251b', // Vermilion
  '#1262c7', // Cobalt
  '#ffd60a', // Turbo Yellow
  '#15865d', // Racing green
  '#ff9f0a', // Nitro Orange
  '#9246d8', // Violet
] as const;

export const BOT_NAMES = [
  'DUKE',
  'VIPER',
  'SAM',
  'NOVA',
  'AXEL',
  'KIRA',
  'BLITZ',
  'ROOK',
] as const;

export interface PlayerInput {
  seq: number;
  steer: number; // -1 (left) to +1 (right)
  throttle: number; // -1 (brake/reverse) to +1 (full gas)
  fire: boolean;
  boost: boolean;
  horn?: boolean;
}

export interface OrbitMissileState {
  id: number;
  angleOffset: number;
  ttl: number;
}

export interface CarMatchStats {
  ramDamage: number;
  wallHits: number;
  airTime: number;
  oilIgnites: number;
  draftBursts: number;
  bossDamage: number;
  bountyKills: number;
  flareDodges: number;
  meleeHits: number;
}

export interface CarState {
  id: string;
  name: string;
  color: string;
  carClass: CarClassId;
  cosmetics: CosmeticLoadout;
  isBot: boolean;
  connected: boolean;
  ready: boolean;

  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  angularVel: number;
  speed: number;
  z: number; // jump height above asphalt
  vz: number; // vertical velocity
  launchVz: number; // initial velocity of a combat launch, zero for ordinary ramp jumps

  hp: number;
  maxHp: number;
  nitro: number;
  drifting: boolean;
  boosting: boolean;
  offRoad: boolean;
  inRepairBay: boolean;
  inKarussell: boolean;
  repairing: boolean;
  stillTimer: number;
  repairBlockTimer: number;
  launchDelay: number;

  alive: boolean;
  respawnTimer: number;
  shieldTimer: number;

  score: number;
  kills: number;
  deaths: number;
  lap: number;
  nextCheckpoint: number;
  totalCheckpoints: number;
  splineDist: number;
  raceProgress: number; // Unwrapped distance, negative on the starting grid
  shortcutId: number | null;

  weapon: SpecialWeaponType | null;
  weaponAmmo: number;
  orbitMissiles: OrbitMissileState[];

  mgCooldown: number;
  mgLockTime: number;
  mgTargetId: string | null;
  mgBarrelSide: number;
  fireHeld: boolean;
  boostHeld: boolean;
  lastInputSeq: number;

  // Vehicle specials & statuses
  draftCharge: number; // 0..1 slipstream charge
  drafting: boolean;
  slingshotTimer: number;
  punctureTimer: number;
  empSlowTimer: number;
  burnTimer: number;
  wallPinImmunity: number;
  lungeCooldown: number;
  supersonicTimer: number;
  supersonic: boolean;
  demoCooldown: number;
  hitFlashTimer: number;
  pendulumHitCooldown: number;
  meleeCooldown: number;
  meleeSwingTimer: number;
  meleeSwingSide: number; // -1 left, +1 right
  scytheSpin: number;
  incomingMissileDist: number; // > 0 when a rival missile is closing in

  // Mode-specific fields
  knockbackPct: number; // Sumo knockback %
  eliminated: boolean; // Sumo or Leash round elimination
  roundWins: number;
  hasBomb: boolean; // Bomb Tag
  bombShieldTimer: number;
  hasCrown: boolean; // Crown Heist

  // Social & rivalry
  bountyStreak: number;
  combo: number;
  comboTimer: number;
  streak: number;
  nemesisId: string | null;
  killedByCounts: Record<string, number>;
  tauntText: string;
  tauntTimer: number;
  hornCooldown: number;

  lastDamagedBy: string | null;
  lastDamageTime: number;
  lastRamTime: number;
  lastRammedBy: string | null;
  recentAttackers: Record<string, number>;
  stuckTimer: number;
  unstuckTimer: number;

  stats: CarMatchStats;
}

export interface BulletState {
  id: number;
  ownerId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ttl: number;
  flak?: boolean;
}

export interface MissileState {
  id: number;
  ownerId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  splineDist: number;
  targetId: string | null;
  ttl: number;
  flared?: boolean;
  kind?: 'standard' | 'blue_shell';
}

export interface MineState {
  id: number;
  ownerId: string;
  x: number;
  y: number;
  armTimer: number;
  ttl: number;
}

export interface SawbladeState {
  id: number;
  ownerId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  bouncesLeft: number;
  ttl: number;
}

export type SurfaceZoneKind =
  | 'oil'
  | 'fire'
  | 'water'
  | 'electrified_water'
  | 'steam'
  | 'slag'
  | 'slag_crust'
  | 'caltrops';

export interface SurfaceZoneState {
  id: number;
  kind: SurfaceZoneKind;
  x: number;
  y: number;
  radius: number;
  length?: number;
  width?: number;
  angle?: number;
  ttl: number;
  maxTtl: number;
  ownerId: string | null;
}

export type HazardSwitchKind = 'train_trigger' | 'drawbridge_trigger' | 'slag_ladle';

export interface HazardSwitchState {
  id: number;
  kind: HazardSwitchKind;
  cooldown: number;
  activeTimer: number;
  phase: 'ready' | 'warning' | 'active';
  targetX: number;
  targetY: number;
  angle: number;
  triggeredBy: string | null;
}

export type PropKind = 'fuel_barrel' | 'hydrant';

export interface PropState {
  id: number;
  kind: PropKind;
  x: number;
  y: number;
  angle: number;
  radius: number;
  hp: number;
  maxHp: number;
  active: boolean;
  respawnTimer: number;
}

export interface SupplyDropState {
  id: number;
  x: number;
  y: number;
  timer: number; // counts down to 0, then crate lands!
  maxTimer: number;
  landed: boolean;
  ttl: number;
}

export interface BossMortarState {
  id: number;
  x: number;
  y: number;
  radius: number;
  timer: number;
  maxTimer: number;
}

export interface BossState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  splineDist: number;
  hp: number;
  maxHp: number;
  phase: 1 | 2 | 3;
  armorPlates: [boolean, boolean, boolean, boolean]; // FL, FR, RL, RR
  turretAngle: number;
  fireTimer: number;
  mortarTimer: number;
  mineTimer: number;
  mortars: BossMortarState[];
  alive: boolean;
  lapsDone: number;
  maxLaps: number;
}

export interface CrownState {
  x: number;
  y: number;
  carrierId: string | null;
  dropLockTimer: number;
  extractX: number;
  extractY: number;
  extractRadius: number;
  extractTimer: number;
  extractActive: boolean;
}

export interface PickupState {
  id: number;
  x: number;
  y: number;
  kind: PickupKind;
  active: boolean;
  respawnTimer: number;
  temporary: boolean;
  ttl: number;
}

export interface DebrisState {
  id: number;
  x: number;
  y: number;
  angle: number;
  radius: number;
  active: boolean;
  respawnTimer: number;
  temporary: boolean;
  ttl: number;
}

export type GameEventType =
  | 'announce'
  | 'supersonic_demo'
  | 'mg_fire'
  | 'missile_launch'
  | 'mine_drop'
  | 'orbit_activate'
  | 'caltrops_drop'
  | 'oil_drop'
  | 'ripsaw_fire'
  | 'ripsaw_bounce'
  | 'emp_pulse'
  | 'melee_cleave'
  | 'scythe_grind'
  | 'launch'
  | 'recovery'
  | 'flare_dodge'
  | 'slingshot'
  | 'oil_ignite'
  | 'water_shock'
  | 'steam_puff'
  | 'train_horn'
  | 'drawbridge_alarm'
  | 'water_splash'
  | 'supply_drop'
  | 'horn'
  | 'bomb_pass'
  | 'crown_bank'
  | 'boss_plate_break'
  | 'boss_defeated'
  | 'overdrive'
  | 'sudden_death'
  | 'explosion'
  | 'hit'
  | 'debris_hit'
  | 'wreck'
  | 'pickup'
  | 'checkpoint'
  | 'lap'
  | 'jump'
  | 'boost_pad'
  | 'intercept';

export interface GameEvent {
  id: number;
  type: GameEventType;
  x: number;
  y: number;
  actorId?: string;
  targetId?: string;
  value?: number;
  label?: string;
}

export interface FeedItem {
  id: number;
  text: string;
  color: string;
  time: number;
}

export interface MatchAward {
  title: string;
  winnerName: string;
  winnerColor: string;
  detail: string;
  icon: string;
}

export interface RoomConfig {
  trackId: TrackId;
  mode: GameModeId;
  weather: WeatherSetting;
  botCount: number;
  laps?: number;
  isPublic: boolean;
}

export interface RoomSummary {
  code: string;
  trackId: TrackId;
  mode: GameModeId;
  phase: MatchPhase;
  humanCount: number;
  totalCars: number;
  maxPlayers: number;
  hostName: string;
  isPublic: boolean;
}

export interface GameState {
  roomCode: string;
  hostId: string;
  config: RoomConfig;
  tick: number;
  time: number;
  phase: MatchPhase;
  phaseTimer: number;
  weather: ActiveWeather;
  weatherTimer: number;
  overdriveActive: boolean;
  suddenDeath: boolean;
  bountyCarId: string | null;
  cars: CarState[];
  bullets: BulletState[];
  missiles: MissileState[];
  mines: MineState[];
  sawblades: SawbladeState[];
  surfaceZones: SurfaceZoneState[];
  hazardSwitches: HazardSwitchState[];
  props: PropState[];
  supplyDrops: SupplyDropState[];
  pickups: PickupState[];
  debris: DebrisState[];
  boss: BossState | null;
  crown: CrownState | null;
  arenaRadius: number;
  arenaRound: number;
  arenaRoundTimer: number;
  bombTimer: number;
  events: GameEvent[];
  killFeed: FeedItem[];
  awards: MatchAward[];
  winnerId: string | null;
  coopVictory?: boolean;
  checkpointFirstLapClaimed: Record<string, boolean>;
}

export interface LanInfo {
  port: number;
  urls: string[];
  primaryUrl: string;
  hostname: string;
}

export type ClientMessage =
  | { type: 'list_rooms' }
  | { type: 'resume_room'; token: string; stream: number }
  | {
      type: 'join_quick';
      stream?: number;
      name: string;
      color: string;
      carClass?: CarClassId;
      cosmetics?: Partial<CosmeticLoadout>;
    }
  | {
      type: 'create_room';
      stream?: number;
      name: string;
      color: string;
      carClass?: CarClassId;
      cosmetics?: Partial<CosmeticLoadout>;
      trackId?: TrackId;
      mode?: GameModeId;
      weather?: WeatherSetting;
      botCount?: number;
      laps?: number;
      isPublic?: boolean;
    }
  | {
      type: 'join_room';
      stream?: number;
      steeringChannel?: boolean;
      code: string;
      name: string;
      color: string;
      carClass?: CarClassId;
      cosmetics?: Partial<CosmeticLoadout>;
    }
  | { type: 'leave_room' }
  | {
      type: 'update_config';
      trackId?: TrackId;
      mode?: GameModeId;
      weather?: WeatherSetting;
      botCount?: number;
      laps?: number;
      isPublic?: boolean;
    }
  | {
      type: 'update_player';
      name?: string;
      color?: string;
      carClass?: CarClassId;
      cosmetics?: Partial<CosmeticLoadout>;
    }
  | { type: 'toggle_ready' }
  | { type: 'return_to_lobby' }
  | { type: 'start_match' }
  | {
      type: 'rematch';
      stream?: number;
      name?: string;
      color?: string;
      carClass?: CarClassId;
      cosmetics?: Partial<CosmeticLoadout>;
    }
  | { type: 'resync' }
  | { type: 'input'; input: PlayerInput }
  | { type: 'ping'; t: number };

export type ServerMessage =
  | { type: 'welcome'; playerId: string; resumeToken?: string }
  | { type: 'room_list'; rooms: RoomSummary[] }
  | { type: 'room_joined'; roomCode: string; playerId: string; state: GameState }
  | { type: 'state'; state: GameState }
  | { type: 'pong'; t: number; serverTime: number }
  | { type: 'error'; message: string };
