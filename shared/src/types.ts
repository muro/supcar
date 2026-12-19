export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
export const SNAPSHOT_RATE = 20;
export const MAX_PLAYERS = 6;

export const MATCH_DURATION_SEC = 240;
export const DEFAULT_LAPS = 5;
export const SCORE_TO_WIN = 500;
export const COUNTDOWN_SEC = 3;
export const POST_MATCH_SEC = 18;

export const CAR_RADIUS = 19;
export const CAR_LENGTH = 44;
export const CAR_WIDTH = 24;
export const CAR_MAX_HP = 100;
export const CAR_MAX_NITRO = 100;
export const RESPAWN_TIME = 2.4;
export const SPAWN_SHIELD_TIME = 1.6;

export const POINTS_CHECKPOINT = 25;
export const POINTS_CHECKPOINT_FIRST = 10;
export const POINTS_LAP = 75;
export const POINTS_FINISH_FIRST = 150;
export const POINTS_KILL = 60;
export const POINTS_ASSIST = 20;

export const MG_RANGE = 450;
export const MG_CONE_RAD = 0.26; // ~15 deg half-angle straight ahead
export const MG_LOCK_DELAY = 0.2; // 200ms steady aim delay before auto-fire
export const MG_COOLDOWN = 0.13; // ~7.5 shots/sec at 60Hz
export const MG_DAMAGE = 2.75; // ~20.6 DPS => destroys 100 HP car in ~5s of sustained gunfire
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

export const ORBIT_COUNT = 3;
export const ORBIT_RADIUS = 50;
export const ORBIT_ANGULAR_SPEED = 4.9;
export const ORBIT_TTL = 11;
export const ORBIT_HIT_RADIUS = 30;
export const ORBIT_DAMAGE = 28;
export const ORBIT_KNOCKBACK = 340;

export const REPAIR_AMOUNT = 45;
export const NITRO_PICKUP_AMOUNT = 70;
export const PICKUP_RESPAWN_TIME = 8.5;
export const WRECK_DROP_TTL = 16;

export const FIELD_REPAIR_FULL_TIME = 5.0; // 5s from 0% to 100% hull when stopped in place
export const FIELD_REPAIR_STOP_DELAY = 0.35;
export const FIELD_REPAIR_DAMAGE_PAUSE = 0.65;

export const DEBRIS_DAMAGE = 6;
export const DEBRIS_RADIUS = 13;
export const DEBRIS_RESPAWN_TIME = 18;
export const WRECK_DEBRIS_TTL = 22;

export type TrackId = 'amiga_circuit' | 'crossroads_brawl';
export type SpecialWeaponType = 'mine' | 'track_missile' | 'orbit_missiles';
export type PickupKind = SpecialWeaponType | 'repair' | 'nitro';
export type MatchPhase = 'lobby' | 'countdown' | 'racing' | 'finished';
export type CarClassId = 'light' | 'balanced' | 'heavy';

export interface CarClassSpec {
  id: CarClassId;
  label: string;
  tagline: string;
  maxHp: number;
  speedMult: number;
  accelMult: number;
  turnMult: number;
  mass: number;
  armorDamageMult: number; // incoming damage multiplier
  ramDamageMult: number; // outgoing ramming damage multiplier
}

export const CAR_CLASSES: Record<CarClassId, CarClassSpec> = {
  light: {
    id: 'light',
    label: 'Interceptor',
    tagline: 'Fast & agile · 85 HP',
    maxHp: 85,
    speedMult: 1.07,
    accelMult: 1.08,
    turnMult: 1.1,
    mass: 0.85,
    armorDamageMult: 1.05,
    ramDamageMult: 0.82,
  },
  balanced: {
    id: 'balanced',
    label: 'Vagabond',
    tagline: 'Balanced rally · 100 HP',
    maxHp: 100,
    speedMult: 1.0,
    accelMult: 1.0,
    turnMult: 1.0,
    mass: 1.0,
    armorDamageMult: 1.0,
    ramDamageMult: 1.0,
  },
  heavy: {
    id: 'heavy',
    label: 'Deliverator',
    tagline: 'Heavy armor · 145 HP',
    maxHp: 145,
    speedMult: 0.93,
    accelMult: 0.92,
    turnMult: 0.9,
    mass: 1.48,
    armorDamageMult: 0.84,
    ramDamageMult: 1.4,
  },
};

export const CAR_PALETTE = [
  '#ff3b30', // Crimson Rally
  '#00d4ff', // Amiga Cyan
  '#ffd60a', // Turbo Yellow
  '#32d74b', // Acid Lime
  '#ff9f0a', // Nitro Orange
  '#bf5af2', // Neon Violet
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
  fire: boolean; // single fire button (special weapon if equipped, else manual MG)
  boost: boolean;
}

export interface OrbitMissileState {
  id: number;
  angleOffset: number;
  ttl: number;
}

export interface CarState {
  id: string;
  name: string;
  color: string;
  carClass: CarClassId;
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

  hp: number;
  maxHp: number;
  nitro: number;
  drifting: boolean;
  boosting: boolean;
  offRoad: boolean;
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

  weapon: SpecialWeaponType | null;
  weaponAmmo: number;
  orbitMissiles: OrbitMissileState[];

  mgCooldown: number;
  mgLockTime: number;
  mgTargetId: string | null;
  mgBarrelSide: number;
  fireHeld: boolean;
  lastInputSeq: number;

  lastDamagedBy: string | null;
  lastDamageTime: number;
  recentAttackers: Record<string, number>;
  stuckTimer: number;
  unstuckTimer: number;
}

export interface BulletState {
  id: number;
  ownerId: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ttl: number;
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
}

export interface MineState {
  id: number;
  ownerId: string;
  x: number;
  y: number;
  armTimer: number;
  ttl: number;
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
  | 'mg_fire'
  | 'missile_launch'
  | 'mine_drop'
  | 'orbit_activate'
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

export interface RoomConfig {
  trackId: TrackId;
  botCount: number;
  laps?: number;
  isPublic: boolean;
}

export interface RoomSummary {
  code: string;
  trackId: TrackId;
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
  cars: CarState[];
  bullets: BulletState[];
  missiles: MissileState[];
  mines: MineState[];
  pickups: PickupState[];
  debris: DebrisState[];
  events: GameEvent[];
  killFeed: FeedItem[];
  winnerId: string | null;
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
  | { type: 'join_quick'; name: string; color: string; carClass?: CarClassId }
  | {
      type: 'create_room';
      name: string;
      color: string;
      carClass?: CarClassId;
      trackId?: TrackId;
      botCount?: number;
      laps?: number;
      isPublic?: boolean;
    }
  | { type: 'join_room'; code: string; name: string; color: string; carClass?: CarClassId }
  | { type: 'leave_room' }
  | { type: 'update_config'; trackId?: TrackId; botCount?: number; laps?: number; isPublic?: boolean }
  | { type: 'update_player'; name?: string; color?: string; carClass?: CarClassId }
  | { type: 'toggle_ready' }
  | { type: 'return_to_lobby' }
  | { type: 'start_match' }
  | { type: 'rematch'; name?: string; color?: string; carClass?: CarClassId }
  | { type: 'input'; input: PlayerInput }
  | { type: 'ping'; t: number };

export type ServerMessage =
  | { type: 'welcome'; playerId: string }
  | { type: 'room_list'; rooms: RoomSummary[] }
  | { type: 'room_joined'; roomCode: string; playerId: string; state: GameState }
  | { type: 'state'; state: GameState }
  | { type: 'pong'; t: number; serverTime: number }
  | { type: 'error'; message: string };
