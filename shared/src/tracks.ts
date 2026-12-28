import { roadAlignment, type Station } from './alignment.js';
import type { Material } from './surfaces.js';
import { ActiveWeather, GAME_MODES, GameModeId, HazardSwitchKind, HazardSwitchState, PickupKind, PropKind, TrackId } from './types.js';

// Sumo needs a circular starting grid inside the voltage ring.
export function trackForMode(mode: GameModeId, id?: TrackId): TrackId {
  const track = id && Object.hasOwn(TRACKS, id) ? TRACKS[id] : undefined;
  if (!track || (mode === 'sumo' && !track.isArena)) return GAME_MODES[mode].defaultTrack;
  return track.id;
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface SplineSample {
  material: Material;
  index: number;
  x: number;
  y: number;
  tx: number; // unit forward tangent
  ty: number;
  nx: number; // unit right normal (-ty, tx)
  ny: number;
  dist: number; // cumulative arc length from start
  curvature: number; // signed Menger curvature (positive = right turn, negative = left turn)
  halfWidthL: number;
  halfWidthR: number;
  shoulderL: number;
  shoulderR: number;
  racingOffset: number;
  racingX: number;
  racingY: number;
  targetSpeed: number;
  isBrakingZone: boolean;
  brakeMarker: 0 | 1 | 2 | 3;
  bankSide: -1 | 0 | 1;
  bankWidth: number;
}

export interface CheckpointDef {
  index: number;
  splineDist: number;
  x: number;
  y: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
  halfWidth: number;
}

export interface BoostPadDef {
  id: number;
  x: number;
  y: number;
  angle: number;
  length: number;
  width: number;
}

export interface JumpRampDef {
  label: string;
  material: Material;
  id: number;
  x: number;
  y: number;
  angle: number;
  length: number;
  width: number;
  launchScale: number;
}

export interface PickupPadDef {
  id: number;
  x: number;
  y: number;
  preferredPool: PickupKind[];
}

export interface DebrisSpawnDef {
  id: number;
  x: number;
  y: number;
  angle: number;
}

export interface PropSpawnDef {
  id: number;
  kind: PropKind;
  shortcutId?: number;
  x: number;
  y: number;
  angle: number;
  radius: number;
  hp: number;
}

export interface RepairBayDef {
  id: number;
  x: number;
  y: number;
  angle: number;
  length: number;
  width: number;
}

export interface ShortcutLaneDef {
  id: number;
  points: Vec2[];
  lengths: number[];
  length: number;
  material: Material;
  entryDist: number;
  exitDist: number;
  halfWidth: number;
  label: string;
}

export interface Crossing extends Vec2 {
  label: string;
  angle: number;
  length: number;
  width: number;
  material: Material;
}

export interface River {
  name: string;
  x: number;
  halfWidth: number;
  // A meander between the straight reaches at the two crossings.
  bend: number;
  startY: number;
  endY: number;
}

export function riverCenter(river: River, y: number): number {
  const t = Math.max(0, Math.min(1, (y - river.startY) / (river.endY - river.startY)));
  return river.x + river.bend * Math.sin(t * Math.PI) ** 2;
}

export interface TrainCrossingDef {
  label: string;
  startY: number;
  endY: number;
  overpass: Crossing;
  x: number;
  y: number;
  railAngle: number;
  roadAngle: number;
  roadHalfWidth: number;
  periodSec: number;
  warningSec: number;
  passSec: number;
  trainLength: number;
  trainWidth: number;
  flatcarStartFrac: number;
  flatcarEndFrac: number;
  sideJumpRamp: JumpRampDef;
}

export interface TrainCrossingEval {
  phase: 'clear' | 'warning' | 'passing';
  warningProgress: number;
  gateClosedRatio: number;
  trainCenterOffset: number;
  visible: boolean;
  headX: number;
  headY: number;
  tailX: number;
  tailY: number;
  flatcarX: number;
  flatcarY: number;
  flatcarLength: number;
  active: boolean;
}

export interface DrawbridgeDef {
  label: string;
  x: number;
  y: number;
  angle: number;
  gapLength: number;
  mainWidth: number;
  periodSec: number;
  warningSec: number;
  openSec: number;
  bypassRamp: JumpRampDef;
  bypassOffsetY: number;
  bypassWidth: number;
  material: Material;
}

export interface DrawbridgeEval {
  phase: 'closed' | 'warning' | 'rising' | 'open' | 'lowering';
  openRatio: number;
  warningFlash: boolean;
  gapDeadly: boolean;
  deckRampActive: boolean;
}

export interface HazardSwitchDef extends Vec2 {
  id: number;
  kind: HazardSwitchKind;
  radius: number;
  cooldownSec: number;
  label: string;
}

export interface PendulumHazardDef {
  pivotX: number;
  pivotY: number;
  angle: number;
  armLength: number;
  maxAngle: number;
  periodSec: number;
  radius: number;
}

export interface ConveyorDef extends Vec2 {
  angle: number;
  length: number;
  width: number;
  push: number;
}

export interface SlagLadleDef extends Vec2 {
  pivotX: number;
  pivotY: number;
  angle: number; // Direction of the strip along the road
  length: number;
  width: number;
}

export const HAZARD_WARNING_SEC = {
  train_trigger: 0.85,
  drawbridge_trigger: 0.95,
  slag_ladle: 1.3,
};
export const TRAIN_COOLDOWN_SEC = 12;
export const TRAIN_AMBUSH_SEC = 2.3;
export const SLAG_BURN_SEC = 5;
export const BRIDGE_TRAVEL_SEC = 1.1;

export function evaluatePendulum(def: PendulumHazardDef, time: number) {
  const omega = (2 * Math.PI) / def.periodSec;
  const angle = def.angle + def.maxAngle * Math.sin(omega * time);
  const speed = def.armLength * def.maxAngle * omega * Math.cos(omega * time);
  return {
    angle,
    x: def.pivotX + Math.cos(angle) * def.armLength,
    y: def.pivotY + Math.sin(angle) * def.armLength,
    vx: -Math.sin(angle) * speed,
    vy: Math.cos(angle) * speed,
  };
}

export interface TrackDefinition {
  id: TrackId;
  name: string;
  subtitle: string;
  worldWidth: number;
  worldHeight: number;
  roadHalfWidth: number;
  shoulderWidth: number;
  sampleStep: number;
  totalLength: number;
  isArena: boolean;
  arenaCenter?: Vec2;
  arenaBaseRadius?: number;
  samples: SplineSample[];
  checkpoints: CheckpointDef[];
  boostPads: BoostPadDef[];
  jumpRamps: JumpRampDef[];
  allRamps: JumpRampDef[];
  pickupPads: PickupPadDef[];
  debrisSpawns: DebrisSpawnDef[];
  propSpawns: PropSpawnDef[];
  repairBays: RepairBayDef[];
  shortcuts: ShortcutLaneDef[];
  waterFords: Crossing[];
  hazardSwitches: HazardSwitchDef[];
  pendulum?: PendulumHazardDef;
  conveyor?: ConveyorDef;
  slagLadle?: SlagLadleDef;
  river?: River;
  trainCrossing?: TrainCrossingDef;
  drawbridge?: DrawbridgeDef;
  conditions: readonly [ActiveWeather, ActiveWeather];
  landscape: 'sawmill' | 'gorge' | 'orchard' | 'quarry' | 'steelworks' | 'alpine';
  debris: 'logs' | 'rocks' | 'crates' | 'tyres' | 'scrap';
  shoulderMaterial: Material;
  theme: {
    ground: string;
    groundAccent: string;
    shoulder: string;
    asphalt: string;
    asphaltLine: string;
    kerbA: string;
    kerbB: string;
    barrier: string;
  };
}

export interface TrackQueryResult {
  shortcut?: ShortcutProjection;
  material: Material;
  distFromCenter: number;
  signedLateral: number;
  roadHalfWidth: number;
  barrierDist: number;
  isOnRoad: boolean;
  isOutsideBarrier: boolean;
  nearestSample: SplineSample;
  pushX: number;
  pushY: number;
}

// Pass the match switch for live play. Without it, time previews one repeating cycle.
export function evaluateTrainCrossing(def: TrainCrossingDef, time: number, trigger?: HazardSwitchState): TrainCrossingEval {
  const passStart = trigger ? HAZARD_WARNING_SEC.train_trigger : def.warningSec;
  const passEnd = passStart + (trigger ? TRAIN_AMBUSH_SEC : def.passSec);
  const cycle = trigger
    ? trigger.phase === 'ready' ? TRAIN_COOLDOWN_SEC - trigger.cooldown : switchCycle(trigger, passStart, passEnd)
    : ((time % def.periodSec) + def.periodSec) % def.periodSec;

  const rx = Math.cos(def.railAngle);
  const ry = Math.sin(def.railAngle);
  const travelSpan = def.trainLength + def.roadHalfWidth * 2 + 440;
  const startOffset = -travelSpan * 0.5;

  let phase: TrainCrossingEval['phase'] = 'clear';
  let warningProgress = 0;
  let gateClosedRatio = 0;
  // Keep rolling under the road bridge and off the map after the gates
  // reopen. Only the level-crossing part of the pass can hit a car.
  const trainCenterOffset = startOffset + (cycle - passStart) * travelSpan / (passEnd - passStart);
  let active = false;

  if (cycle < passStart) {
    phase = 'warning';
    warningProgress = cycle / Math.max(0.01, passStart);
    gateClosedRatio = Math.min(1, Math.max(0, (warningProgress - 0.35) / 0.5));
  } else if (cycle < passEnd) {
    phase = 'passing';
    active = true;
    gateClosedRatio = 1;
  } else {
    const after = cycle - passEnd;
    gateClosedRatio = Math.max(0, 1 - after / 0.8);
  }

  const headOffset = trainCenterOffset + def.trainLength * 0.5;
  const tailOffset = trainCenterOffset - def.trainLength * 0.5;
  const flatMidFrac = (def.flatcarStartFrac + def.flatcarEndFrac) * 0.5;
  const flatOffset = headOffset - flatMidFrac * def.trainLength;
  const flatcarLength = (def.flatcarEndFrac - def.flatcarStartFrac) * def.trainLength;

  return {
    phase,
    warningProgress,
    gateClosedRatio,
    trainCenterOffset,
    visible: def.y + headOffset >= def.startY - 900 && def.y + tailOffset <= def.endY + 900,
    headX: def.x + rx * headOffset,
    headY: def.y + ry * headOffset,
    tailX: def.x + rx * tailOffset,
    tailY: def.y + ry * tailOffset,
    flatcarX: def.x + rx * flatOffset,
    flatcarY: def.y + ry * flatOffset,
    flatcarLength,
    active,
  };
}

function switchCycle(trigger: HazardSwitchState, warningEnd: number, activeEnd: number): number {
  if (trigger.phase === 'ready') return activeEnd + 1;
  return (trigger.phase === 'warning' ? warningEnd : activeEnd) - trigger.activeTimer;
}

export function evaluateDrawbridge(def: DrawbridgeDef, time: number, trigger?: HazardSwitchState): DrawbridgeEval {
  const riseSec = BRIDGE_TRAVEL_SEC;
  const lowerSec = BRIDGE_TRAVEL_SEC;

  const warnEnd = trigger ? HAZARD_WARNING_SEC.drawbridge_trigger : def.warningSec;
  const riseEnd = warnEnd + riseSec;
  const openEnd = riseEnd + def.openSec;
  const lowerEnd = openEnd + lowerSec;
  const cycle = trigger
    ? switchCycle(trigger, warnEnd, lowerEnd)
    : ((time % def.periodSec) + def.periodSec) % def.periodSec;

  let phase: DrawbridgeEval['phase'] = 'closed';
  let openRatio = 0;
  let warningFlash = false;

  if (cycle < warnEnd) {
    phase = 'warning';
    openRatio = 0;
    warningFlash = Math.floor(cycle * 6) % 2 === 0;
  } else if (cycle < riseEnd) {
    phase = 'rising';
    openRatio = (cycle - warnEnd) / riseSec;
    warningFlash = true;
  } else if (cycle < openEnd) {
    phase = 'open';
    openRatio = 1;
    warningFlash = Math.floor(cycle * 4) % 2 === 0;
  } else if (cycle < lowerEnd) {
    phase = 'lowering';
    openRatio = 1 - (cycle - openEnd) / lowerSec;
    warningFlash = true;
  }

  return {
    phase,
    openRatio,
    warningFlash,
    gapDeadly: openRatio > 0.52,
    deckRampActive: openRatio >= 0.14 && openRatio <= 0.52,
  };
}

interface RoadSection {
  start: number;
  end: number;
  material: Material;
}

function buildRoad(
  stations: Station[], defaultHalfWidth: number, shoulder: number,
  material: Material, sections: RoadSection[],
  banks: { startFrac: number; endFrac: number; side: -1 | 1; width: number }[]
) {
  const { resampled, count, sampleStep, totalLength } = roadAlignment(stations, defaultHalfWidth, 20);
  const samples: SplineSample[] = [];
  for (let i = 0; i < count; i++) {
    const prev = resampled[(i - 1 + count) % count];
    const curr = resampled[i];
    const next = resampled[(i + 1) % count];

    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len;
    const ty = dy / len;
    const nx = -ty;
    const ny = tx;

    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const v3x = next.x - prev.x;
    const v3y = next.y - prev.y;
    const cross = v1x * v2y - v1y * v2x;
    const denom = Math.max(1e-5, Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) * Math.hypot(v3x, v3y));
    const curvature = (2 * cross) / denom;

    const frac = i / count;
    let bankSide: -1 | 0 | 1 = 0;
    let bankWidth = 0;
    for (const kz of banks) {
      const inRange =
        kz.startFrac <= kz.endFrac
          ? frac >= kz.startFrac && frac <= kz.endFrac
          : frac >= kz.startFrac || frac <= kz.endFrac;
      if (inRange) {
        bankSide = kz.side;
        bankWidth = kz.width;
        break;
      }
    }

    samples.push({
      index: i,
      x: curr.x,
      y: curr.y,
      tx,
      ty,
      nx,
      ny,
      dist: i * sampleStep,
      material: sections.find(zone => frac >= zone.start && frac < zone.end)?.material ?? material,
      curvature,
      halfWidthL: curr.width,
      halfWidthR: curr.width,
      shoulderL: shoulder,
      shoulderR: shoulder,
      racingOffset: 0,
      racingX: curr.x,
      racingY: curr.y,
      targetSpeed: 325,
      isBrakingZone: false,
      brakeMarker: 0,
      bankSide,
      bankWidth,
    });
  }

  // Gauss-Seidel Minimum-Curvature Optimal Racing Line Solver
  const margin = 28;
  const lambda = 0.16;
  const relax = 0.62;
  for (let iter = 0; iter < 90; iter++) {
    for (let i = 0; i < count; i++) {
      const s = samples[i];
      const sm2 = samples[(i - 2 + count) % count];
      const sm1 = samples[(i - 1 + count) % count];
      const sp1 = samples[(i + 1) % count];
      const sp2 = samples[(i + 2) % count];

      const qx = ((4 + lambda) * (sm1.racingX + sp1.racingX) - (sm2.racingX + sp2.racingX)) / (6 + 2 * lambda);
      const qy = ((4 + lambda) * (sm1.racingY + sp1.racingY) - (sm2.racingY + sp2.racingY)) / (6 + 2 * lambda);

      const targetOffset = (qx - s.x) * s.nx + (qy - s.y) * s.ny;
      const minOff = -(s.halfWidthL - margin);
      const maxOff = s.halfWidthR - margin;
      const clamped = Math.max(minOff, Math.min(maxOff, targetOffset));
      s.racingOffset += (clamped - s.racingOffset) * relax;
      s.racingX = s.x + s.nx * s.racingOffset;
      s.racingY = s.y + s.ny * s.racingOffset;
    }
  }

  const vMaxCruise = 350;
  // Keep the broad sweepers flat out, but budget a lift for radii below
  // about 440 world units. The tightest dry turns take roughly 260 units/s.
  const aLatMax = 275;
  const aBrake = 460;

  for (let i = 0; i < count; i++) {
    const prev = samples[(i - 1 + count) % count];
    const curr = samples[i];
    const next = samples[(i + 1) % count];
    const v1x = curr.racingX - prev.racingX;
    const v1y = curr.racingY - prev.racingY;
    const v2x = next.racingX - curr.racingX;
    const v2y = next.racingY - curr.racingY;
    const v3x = next.racingX - prev.racingX;
    const v3y = next.racingY - prev.racingY;
    const cross = Math.abs(v1x * v2y - v1y * v2x);
    const denom = Math.max(1e-5, Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) * Math.hypot(v3x, v3y));
    const lineKappa = (2 * cross) / denom;
    const vCorner = lineKappa > 1e-4 ? Math.sqrt(aLatMax / lineKappa) : vMaxCruise;
    curr.targetSpeed = Math.min(vMaxCruise, Math.max(150, vCorner));
  }

  for (let pass = 0; pass < 2; pass++) {
    for (let i = count - 1; i >= 0; i--) {
      const curr = samples[i];
      const next = samples[(i + 1) % count];
      const maxBeforeBrake = Math.sqrt(next.targetSpeed * next.targetSpeed + 2 * aBrake * sampleStep);
      if (curr.targetSpeed > maxBeforeBrake) curr.targetSpeed = maxBeforeBrake;
    }
  }

  for (let i = 0; i < count; i++) {
    const curr = samples[i];
    const ahead = samples[(i + 4) % count];
    if (curr.targetSpeed - ahead.targetSpeed > 42) curr.isBrakingZone = true;
  }
  for (let i = 0; i < count; i++) {
    const curr = samples[i];
    const prev = samples[(i - 1 + count) % count];
    if (curr.isBrakingZone && !prev.isBrakingZone) {
      const s1 = samples[(i + 2) % count];
      const s2 = samples[(i - 1 + count) % count];
      const s3 = samples[(i - 4 + count) % count];
      if (s1.brakeMarker === 0) s1.brakeMarker = 1;
      if (s2.brakeMarker === 0) s2.brakeMarker = 2;
      if (s3.brakeMarker === 0) s3.brakeMarker = 3;
    }
  }

  return { samples, totalLength, sampleStep };
}

export function sampleSplineAtDistance(track: TrackDefinition, rawDist: number): SplineSample {
  const total = track.totalLength;
  const d = ((rawDist % total) + total) % total;
  const samples = track.samples;
  const count = samples.length;

  const exactIdx = d / track.sampleStep;
  const lo = Math.floor(exactIdx) % count;
  const nextIdx = (lo + 1) % count;
  const s0 = samples[lo];
  const s1 = samples[nextIdx];
  const t = Math.max(0, Math.min(1, exactIdx - Math.floor(exactIdx)));

  const x = s0.x + (s1.x - s0.x) * t;
  const y = s0.y + (s1.y - s0.y) * t;
  const txRaw = s0.tx + (s1.tx - s0.tx) * t;
  const tyRaw = s0.ty + (s1.ty - s0.ty) * t;
  const tLen = Math.hypot(txRaw, tyRaw) || 1;
  const tx = txRaw / tLen;
  const ty = tyRaw / tLen;

  return {
    index: lo,
    material: t < 0.5 ? s0.material : s1.material,
    x,
    y,
    tx,
    ty,
    nx: -ty,
    ny: tx,
    dist: d,
    curvature: s0.curvature + (s1.curvature - s0.curvature) * t,
    halfWidthL: s0.halfWidthL + (s1.halfWidthL - s0.halfWidthL) * t,
    halfWidthR: s0.halfWidthR + (s1.halfWidthR - s0.halfWidthR) * t,
    shoulderL: s0.shoulderL + (s1.shoulderL - s0.shoulderL) * t,
    shoulderR: s0.shoulderR + (s1.shoulderR - s0.shoulderR) * t,
    racingOffset: s0.racingOffset + (s1.racingOffset - s0.racingOffset) * t,
    racingX: s0.racingX + (s1.racingX - s0.racingX) * t,
    racingY: s0.racingY + (s1.racingY - s0.racingY) * t,
    targetSpeed: s0.targetSpeed + (s1.targetSpeed - s0.targetSpeed) * t,
    isBrakingZone: s0.isBrakingZone,
    brakeMarker: s0.brakeMarker,
    bankSide: s0.bankSide,
    bankWidth: s0.bankWidth,
  };
}

interface ShortcutProjection {
  lane: ShortcutLaneDef;
  fraction: number;
  tx: number;
  ty: number;
  dist: number;
  pushX: number;
  pushY: number;
}

export function shortcutPoint(lane: ShortcutLaneDef, distance: number): Vec2 {
  if (distance <= 0) return lane.points[0];
  if (distance >= lane.length) return lane.points[lane.points.length - 1];
  const i = lane.lengths.findIndex(d => d >= distance);
  const a = lane.points[i - 1], b = lane.points[i];
  const u = (distance - lane.lengths[i - 1]) / (lane.lengths[i] - lane.lengths[i - 1]);
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
}

export function queryShortcutLane(
  shortcuts: ShortcutLaneDef[],
  x: number,
  y: number,
  margin = 24
): ShortcutProjection | null {
  let best: ShortcutProjection | null = null;
  for (const lane of shortcuts) {
    for (let i = 0; i < lane.points.length - 1; i++) {
      const a = lane.points[i];
      const b = lane.points[i + 1];
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const lenSq = abx * abx + aby * aby;
      if (lenSq < 1e-4) continue;
      const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (y - a.y) * aby) / lenSq));
      const px = a.x + abx * t;
      const py = a.y + aby * t;
      const dx = px - x;
      const dy = py - y;
      const dist = Math.hypot(dx, dy);
      if (dist <= lane.halfWidth + margin && (!best || dist < best.dist)) {
        const inv = dist > 1e-4 ? 1 / dist : 1;
        const len = Math.sqrt(lenSq);
        best = {
          lane, fraction: (lane.lengths[i] + len * t) / lane.length, dist,
          tx: abx / len, ty: aby / len, pushX: dx * inv, pushY: dy * inv,
        };
      }
    }
  }
  return best;
}

export function queryTrackPoint(track: TrackDefinition, x: number, y: number, extraArenaRadius = 0): TrackQueryResult {
  const ramp = track.allRamps.find(r => onDeck(r, x, y));
  if (track.isArena && track.arenaCenter && track.arenaBaseRadius) {
    const dx = x - track.arenaCenter.x;
    const dy = y - track.arenaCenter.y;
    const distFromCenter = Math.hypot(dx, dy);
    const inv = distFromCenter > 1e-4 ? 1 / distFromCenter : 1;
    const pushX = distFromCenter > 1e-4 ? -dx * inv : 0;
    const pushY = distFromCenter > 1e-4 ? -dy * inv : -1;
    const barrierDist = track.arenaBaseRadius + extraArenaRadius;
    const roadRadius = barrierDist - 42;
    return {
      material: ramp?.material ?? (distFromCenter <= roadRadius ? track.samples[0].material : track.shoulderMaterial),
      distFromCenter,
      signedLateral: 0,
      roadHalfWidth: roadRadius,
      barrierDist,
      isOnRoad: distFromCenter <= roadRadius,
      isOutsideBarrier: distFromCenter > barrierDist,
      nearestSample: track.samples[0],
      pushX,
      pushY,
    };
  }

  let best = track.samples[0];
  let bestDistSq = Infinity;

  for (let i = 0; i < track.samples.length; i++) {
    const s = track.samples[i];
    const dx = x - s.x;
    const dy = y - s.y;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = s;
    }
  }

  const n = track.samples.length;
  const prev = track.samples[(best.index - 1 + n) % n];
  const next = track.samples[(best.index + 1) % n];
  const candidates: [SplineSample, SplineSample][] = [
    [prev, best],
    [best, next],
  ];

  let projX = best.x;
  let projY = best.y;
  let minDistSq = bestDistSq;
  let bestSample = best;

  for (const [a, b] of candidates) {
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const abLenSq = abx * abx + aby * aby;
    if (abLenSq < 1e-6) continue;
    const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (y - a.y) * aby) / abLenSq));
    const px = a.x + abx * t;
    const py = a.y + aby * t;
    const dSq = (x - px) * (x - px) + (y - py) * (y - py);
    if (dSq < minDistSq) {
      minDistSq = dSq;
      projX = px;
      projY = py;
      bestSample = t < 0.5 ? a : b;
    }
  }

  const distFromCenter = Math.sqrt(minDistSq);
  const signedLateral = (x - projX) * bestSample.nx + (y - projY) * bestSample.ny;
  const roadHalfWidth = signedLateral >= 0 ? bestSample.halfWidthR : bestSample.halfWidthL;
  const shoulder = signedLateral >= 0 ? bestSample.shoulderR : bestSample.shoulderL;
  const barrierDist = roadHalfWidth + shoulder;

  // Use the lane with more room to the wall at a fork or merge.
  if (distFromCenter > roadHalfWidth && track.shortcuts.length > 0) {
    const sc = queryShortcutLane(track.shortcuts, x, y);
    if (sc && sc.lane.halfWidth + 14 - sc.dist > barrierDist - distFromCenter) {
      return {
        shortcut: sc,
        material: sc.dist <= sc.lane.halfWidth ? sc.lane.material : track.shoulderMaterial,
        distFromCenter: sc.dist,
        signedLateral: 0,
        roadHalfWidth: sc.lane.halfWidth,
        barrierDist: sc.lane.halfWidth + 14,
        isOnRoad: sc.dist <= sc.lane.halfWidth,
        isOutsideBarrier: sc.dist > sc.lane.halfWidth + 14,
        nearestSample: bestSample,
        pushX: sc.pushX,
        pushY: sc.pushY,
      };
    }
  }

  const toCenterX = projX - x;
  const toCenterY = projY - y;
  const toLen = Math.hypot(toCenterX, toCenterY) || 1;

  return {
    material: ramp?.material ?? roadMaterial(track, x, y, bestSample, signedLateral, distFromCenter > roadHalfWidth),
    distFromCenter,
    signedLateral,
    roadHalfWidth,
    barrierDist,
    isOnRoad: distFromCenter <= roadHalfWidth,
    isOutsideBarrier: distFromCenter > barrierDist,
    nearestSample: bestSample,
    pushX: toCenterX / toLen,
    pushY: toCenterY / toLen,
  };
}

export function advanceTrackDistance(
  track: TrackDefinition,
  x: number,
  y: number,
  hintDist: number,
  searchWindow = 520
): number {
  const total = track.totalLength;
  let bestDist = hintDist;
  let bestDistSq = Infinity;

  for (let i = 0; i < track.samples.length; i++) {
    const s = track.samples[i];
    let delta = s.dist - hintDist;
    if (delta > total * 0.5) delta -= total;
    if (delta < -total * 0.5) delta += total;
    if (Math.abs(delta) > searchWindow) continue;
    const dx = x - s.x;
    const dy = y - s.y;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      // Include the distance between samples so the leash doesn't jump in 20 px steps.
      const along = Math.max(-track.sampleStep / 2, Math.min(track.sampleStep / 2, dx * s.tx + dy * s.ty));
      bestDist = (s.dist + along + total) % total;
    }
  }
  return bestDist;
}

const DEFAULT_WEAPON_POOL: PickupKind[] = [
  'track_missile',
  'mine',
  'orbit_missiles',
  'caltrops',
  'oil_slick',
  'ripsaw',
  'emp_pulse',
  'repair',
  'nitro',
];

function onDeck(rect: Vec2 & { angle: number; length: number; width: number }, x: number, y: number): boolean {
  const dx = x - rect.x, dy = y - rect.y;
  const cos = Math.cos(rect.angle), sin = Math.sin(rect.angle);
  return Math.abs(dx * cos + dy * sin) <= rect.length / 2 && Math.abs(dy * cos - dx * sin) <= rect.width / 2;
}

function roadMaterial(track: TrackDefinition, x: number, y: number, s: SplineSample, lateral: number, shoulder: boolean): Material {
  for (const ford of track.waterFords) if (onDeck(ford, x, y)) return ford.material;
  const rail = track.trainCrossing;
  if (rail) {
    if (onDeck(rail.overpass, x, y)) return rail.overpass.material;
    if (Math.abs(x - rail.x) <= 29 && Math.abs(y - rail.y) <= rail.roadHalfWidth + track.shoulderWidth) return 'timber';
  }
  const bridge = track.drawbridge;
  if (bridge && Math.abs(x - bridge.x) <= bridge.gapLength / 2 && Math.abs(y - bridge.y) <= bridge.mainWidth / 2) return bridge.material;
  if (track.conveyor && onDeck(track.conveyor, x, y)) return 'steel';
  for (const bay of track.repairBays) if (onDeck(bay, x, y)) return 'concrete';
  if (shoulder) return track.shoulderMaterial;
  if (s.bankSide && s.bankSide * lateral > s.halfWidthR - s.bankWidth) return 'concrete';
  return s.material;
}

// All crossings are on horizontal tangents. Derive their stations from the
// actual intersections, so moving a bend cannot leave an isolated ford.
function crossingsAt(track: TrackDefinition, x: number) {
  const hits: SplineSample[] = [];
  for (const a of track.samples) {
    const b = track.samples[(a.index + 1) % track.samples.length];
    if ((a.x < x) === (b.x < x)) continue;
    const s = sampleSplineAtDistance(track, a.dist + track.sampleStep * (x - a.x) / (b.x - a.x));
    if (Math.abs(s.ty) > 0.001) throw new Error(`Crossing on curve at ${track.name}, ${x}, ${s.y}`);
    hits.push(s);
  }
  if (hits.length !== 2) throw new Error(`Expected two crossings at ${track.name}, ${x}`);
  return hits.sort((a, b) => a.y - b.y);
}

function buildTrack(opts: {
  id: TrackId;
  name: string;
  subtitle: string;
  worldWidth: number;
  worldHeight: number;
  roadHalfWidth: number;
  shoulderWidth: number;
  isArena?: boolean;
  arenaCenter?: Vec2;
  arenaBaseRadius?: number;
  river?: River;
  stations: Station[];
  checkpoints: number | number[];
  landscape: TrackDefinition['landscape'];
  debris: TrackDefinition['debris'];
  conditions: TrackDefinition['conditions'];
  road: Material;
  shoulder: Material;
  sections?: RoadSection[];
  boostFractions: number[];
  rampFractions: number[];
  pickupDefs: { frac: number; laneOffset: number; pool?: PickupKind[] }[];
  debrisDefs: { frac: number; laneOffset: number }[];
  propDefs?: { frac: number; laneOffset: number; kind: PropKind }[];
  repairBayDefs?: { frac: number; side: -1 | 1 }[];
  karussellZones?: { startFrac: number; endFrac: number; side: -1 | 1; width: number }[];
  shortcutDefs?: { entryFrac: number; exitFrac: number; handles: [Vec2, Vec2]; halfWidth: number; label: string; material: Material }[];
  railX?: number;
  foundry?: { slagDist: number; pendulumFrac: number; conveyorFrac: number };
  theme: TrackDefinition['theme'];
}): TrackDefinition {
  const { samples, totalLength, sampleStep } = buildRoad(
    opts.stations, opts.roadHalfWidth, opts.shoulderWidth, opts.road, opts.sections ?? [], opts.karussellZones ?? []
  );

  const tempTrack: TrackDefinition = {
    id: opts.id,
    name: opts.name,
    subtitle: opts.subtitle,
    worldWidth: opts.worldWidth,
    worldHeight: opts.worldHeight,
    roadHalfWidth: opts.roadHalfWidth,
    shoulderWidth: opts.shoulderWidth,
    sampleStep,
    totalLength,
    isArena: Boolean(opts.isArena),
    arenaCenter: opts.arenaCenter,
    arenaBaseRadius: opts.arenaBaseRadius,
    river: opts.river,
    conditions: opts.conditions,
    landscape: opts.landscape,
    debris: opts.debris,
    shoulderMaterial: opts.shoulder,
    samples,
    checkpoints: [],
    boostPads: [],
    jumpRamps: [],
    allRamps: [],
    pickupPads: [],
    debrisSpawns: [],
    propSpawns: [],
    repairBays: [],
    shortcuts: [],
    waterFords: [],
    hazardSwitches: [],
    theme: opts.theme,
  };

  const gates = opts.checkpoints;
  const fractions = typeof gates === 'number' ? Array.from({ length: gates }, (_, i) => i / gates) : gates;
  for (const [i, fraction] of fractions.entries()) {
    const dist = fraction * totalLength;
    const s = sampleSplineAtDistance(tempTrack, dist);
    tempTrack.checkpoints.push({
      index: i,
      splineDist: dist,
      x: s.x,
      y: s.y,
      tx: s.tx,
      ty: s.ty,
      nx: s.nx,
      ny: s.ny,
      halfWidth: Math.max(s.halfWidthL, s.halfWidthR) + opts.shoulderWidth * 0.5,
    });
  }

  tempTrack.boostPads = opts.boostFractions.map((frac, idx) => {
    const s = sampleSplineAtDistance(tempTrack, frac * totalLength);
    // In the open bowl, aim across the concrete, clear of the rim and the next ramp.
    const angle = Math.atan2(s.ty, s.tx) + (opts.isArena ? Math.PI / 3 : 0);
    return {
      id: idx + 1,
      x: s.x,
      y: s.y,
      angle,
      length: 110,
      width: 64,
    };
  });

  tempTrack.jumpRamps = opts.rampFractions.map((frac, idx) => {
    const s = sampleSplineAtDistance(tempTrack, frac * totalLength);
    return {
      id: idx + 1,
      x: s.x,
      y: s.y,
      angle: Math.atan2(s.ty, s.tx),
      length: 96,
      width: 100,
      launchScale: 0.6, label: 'Quarry loading ramp', material: 'timber',
    };
  });

  // Mario-Kart / Blur style opening weapon row right after the start line (instant action!)
  const allPickups: PickupPadDef[] = [];
  if (!opts.isArena) {
    const rowS = sampleSplineAtDistance(tempTrack, 0.032 * totalLength);
    const openingRow: { off: number; pool: PickupKind[] }[] = [
      { off: -68, pool: ['ripsaw', 'track_missile', 'emp_pulse'] },
      { off: 0, pool: ['oil_slick', 'caltrops', 'orbit_missiles'] },
      { off: 68, pool: ['emp_pulse', 'ripsaw', 'nitro'] },
    ];
    for (const item of openingRow) {
      allPickups.push({
        id: allPickups.length + 1,
        x: rowS.x + rowS.nx * item.off,
        y: rowS.y + rowS.ny * item.off,
        preferredPool: item.pool,
      });
    }
  }
  for (const p of opts.pickupDefs) {
    const s = sampleSplineAtDistance(tempTrack, p.frac * totalLength);
    allPickups.push({
      id: allPickups.length + 1,
      x: s.x + s.nx * p.laneOffset,
      y: s.y + s.ny * p.laneOffset,
      preferredPool: p.pool ?? DEFAULT_WEAPON_POOL,
    });
  }
  tempTrack.pickupPads = allPickups;

  tempTrack.debrisSpawns = opts.debrisDefs.map((d, idx) => {
    const s = sampleSplineAtDistance(tempTrack, d.frac * totalLength);
    return {
      id: idx + 1,
      x: s.x + s.nx * d.laneOffset,
      y: s.y + s.ny * d.laneOffset,
      angle: Math.atan2(s.ty, s.tx) + idx * 0.9,
    };
  });

  // Use arc length for checkpoint progress as the spacing along a cubic varies.
  const propSpawns: PropSpawnDef[] = [];
  if (opts.shortcutDefs) {
    opts.shortcutDefs.forEach((sc, idx) => {
      const sIn = sampleSplineAtDistance(tempTrack, sc.entryFrac * totalLength);
      const sOut = sampleSplineAtDistance(tempTrack, sc.exitFrac * totalLength);
      const [a, b] = sc.handles;
      const points: Vec2[] = [];
      const lengths = [0];
      for (let i = 0; i <= 32; i++) {
        const t = i / 32, u = 1 - t;
        const coord = (axis: 'x' | 'y') => u ** 3 * sIn[axis] + 3 * t * u * u * a[axis] +
          3 * t * t * u * b[axis] + t ** 3 * sOut[axis];
        const p = { x: coord('x'), y: coord('y') };
        points.push(p);
        if (i) lengths.push(lengths[i - 1] + Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y));
      }
      tempTrack.shortcuts.push({
        id: idx + 1, entryDist: sIn.dist, exitDist: sOut.dist,
        points, lengths, length: lengths[lengths.length - 1],
        halfWidth: sc.halfWidth, label: sc.label, material: sc.material,
      });
      const mid = points[16];
      const ang = Math.atan2(points[17].y - points[15].y, points[17].x - points[15].x);
      const nx = -Math.sin(ang);
      const ny = Math.cos(ang);
      for (const side of [-22, 22]) {
        propSpawns.push({
          id: propSpawns.length + 1,
          kind: 'shortcut_barrier',
          shortcutId: idx + 1,
          x: mid.x + nx * side,
          y: mid.y + ny * side,
          angle: ang,
          radius: 22,
          hp: 45,
        });
      }
    });
  }

  for (const p of opts.propDefs ?? []) {
    const s = sampleSplineAtDistance(tempTrack, p.frac * totalLength);
    propSpawns.push({
      id: propSpawns.length + 1,
      kind: p.kind,
      x: s.x + s.nx * p.laneOffset,
      y: s.y + s.ny * p.laneOffset,
      angle: Math.atan2(s.ty, s.tx),
      radius: p.kind === 'shortcut_barrier' ? 24 : 18,
      hp: p.kind === 'shortcut_barrier' ? 45 : 12,
    });
  }

  tempTrack.propSpawns = propSpawns;

  tempTrack.repairBays = (opts.repairBayDefs ?? []).map((rb, idx) => {
    const s = sampleSplineAtDistance(tempTrack, rb.frac * totalLength);
    const edge = rb.side > 0 ? s.halfWidthR + 22 : -(s.halfWidthL + 22);
    return {
      id: idx + 1,
      x: s.x + s.nx * edge,
      y: s.y + s.ny * edge,
      angle: Math.atan2(s.ty, s.tx),
      length: 132,
      width: 50,
    };
  });

  function addSwitch(kind: HazardSwitchKind, distance: number, cooldownSec: number, label: string) {
    const s = sampleSplineAtDistance(tempTrack, distance);
    tempTrack.hazardSwitches.push({
      id: tempTrack.hazardSwitches.length + 1,
      kind, x: s.x, y: s.y, radius: 30, cooldownSec, label,
    });
  }

  if (opts.railX !== undefined) {
    const [s, back] = crossingsAt(tempTrack, opts.railX);
    addSwitch('train_trigger', s.dist - 360, TRAIN_COOLDOWN_SEC, 'FREIGHT TRAIN');
    const roadAngle = Math.atan2(s.ty, s.tx);
    const railAngle = roadAngle + Math.PI * 0.5;
    const preS = sampleSplineAtDistance(tempTrack, s.dist - 98);
    const sideOffset = preS.halfWidthR - 22;
    tempTrack.trainCrossing = {
      label: 'Pine Mill level crossing',
      startY: 0, endY: opts.worldHeight,
      overpass: {
        label: 'Kiln Road stone arch', x: back.x, y: back.y, angle: Math.atan2(back.ty, back.tx),
        length: 172, width: back.halfWidthL + back.halfWidthR + 2 * opts.shoulderWidth, material: 'cobbles',
      },
      x: s.x,
      y: s.y,
      railAngle,
      roadAngle,
      roadHalfWidth: Math.max(s.halfWidthL, s.halfWidthR),
      periodSec: 17,
      warningSec: 3.2,
      passSec: 4.5,
      trainLength: 620,
      trainWidth: 54,
      flatcarStartFrac: 0.42,
      flatcarEndFrac: 0.62,
      sideJumpRamp: {
        id: 901,
        x: preS.x + preS.nx * sideOffset,
        y: preS.y + preS.ny * sideOffset,
        angle: Math.atan2(preS.ty, preS.tx),
        length: 80,
        width: 58,
        launchScale: 0.74, label: 'Sawmill loading ramp', material: 'timber',
      },
    };
  }

  if (opts.river) {
    const [s, ford] = crossingsAt(tempTrack, opts.river.x);
    tempTrack.waterFords.push({
      label: 'Shepherd’s Ford', x: ford.x, y: ford.y, angle: Math.atan2(ford.ty, ford.tx),
      length: opts.river.halfWidth * 2, width: ford.halfWidthL + ford.halfWidthR + 2 * opts.shoulderWidth, material: 'ford',
    });
    addSwitch('drawbridge_trigger', s.dist - 340, 13, 'DRAWBRIDGE');
    const angle = Math.atan2(s.ty, s.tx);
    const preS = sampleSplineAtDistance(tempTrack, s.dist - 96);
    const bypassOffsetY = s.halfWidthR - 26;
    tempTrack.drawbridge = {
      label: 'Porto double-leaf bridge', material: 'steel',
      x: s.x,
      y: s.y,
      angle,
      gapLength: opts.river.halfWidth * 2,
      mainWidth: s.halfWidthL + s.halfWidthR + 2 * opts.shoulderWidth,
      periodSec: 16,
      warningSec: 2.5,
      openSec: 3.4,
      bypassOffsetY,
      bypassWidth: 66,
      bypassRamp: {
        id: 902,
        x: preS.x + preS.nx * bypassOffsetY,
        y: preS.y + preS.ny * bypassOffsetY,
        angle: Math.atan2(preS.ty, preS.tx),
        length: 86,
        width: 66,
        launchScale: 0.78, label: 'Old ferry slip', material: 'timber',
      },
    };
  }

  if (opts.foundry) {
    const pour = sampleSplineAtDistance(tempTrack, opts.foundry.slagDist);
    addSwitch('slag_ladle', pour.dist - 230, 15, 'SLAG LADLE');
    tempTrack.slagLadle = {
      x: pour.x, y: pour.y, angle: Math.atan2(pour.ty, pour.tx),
      pivotX: pour.x - pour.nx * 185, pivotY: pour.y - pour.ny * 185,
      length: 280, width: 88,
    };
    // A roadside hydrant is within splash range of the hot strip.
    propSpawns.push({
      id: propSpawns.length + 1, kind: 'hydrant', radius: 18, hp: 12,
      x: pour.x + pour.nx * 86, y: pour.y + pour.ny * 86, angle: tempTrack.slagLadle.angle,
    });
    const swing = sampleSplineAtDistance(tempTrack, opts.foundry.pendulumFrac * totalLength);
    const armLength = 172;
    tempTrack.pendulum = {
      pivotX: swing.x - swing.tx * armLength, pivotY: swing.y - swing.ty * armLength,
      angle: Math.atan2(swing.ty, swing.tx), armLength, maxAngle: 0.91, periodSec: 3.6, radius: 33,
    };
    const belt = sampleSplineAtDistance(tempTrack, opts.foundry.conveyorFrac * totalLength);
    tempTrack.conveyor = {
      x: belt.x, y: belt.y, angle: Math.atan2(belt.ty, belt.tx),
      length: 620, width: 196, push: 165,
    };
  }

  tempTrack.allRamps = [...tempTrack.jumpRamps];
  if (tempTrack.drawbridge) tempTrack.allRamps.push(tempTrack.drawbridge.bypassRamp);
  if (tempTrack.trainCrossing) tempTrack.allRamps.push(tempTrack.trainCrossing.sideJumpRamp);
  return tempTrack;
}

export const TRACKS: Record<TrackId, TrackDefinition> = {
  amiga_circuit: buildTrack({
    id: 'amiga_circuit',
    name: 'Iron Crossing GP',
    subtitle: 'Sawmill railway · Banked bend, gravel mill road and a cobbled arch over the tracks',
    landscape: 'sawmill', debris: 'logs', conditions: ['clear', 'rain'],
    worldWidth: 3800, worldHeight: 2740,
    roadHalfWidth: 114, shoulderWidth: 44, road: 'asphalt', shoulder: 'gravel',
    stations: [
      [960, 400, 0, 136], [3440, 400, 530], [3440, 2390, 420],
      [2660, 2390, 320, 103], [2220, 1660, 390, 103],
      [1380, 1660, 430], [810, 2370, 290], [340, 1990, 320],
      [340, 400, 350, 136],
    ],
    checkpoints: [0, 0.12, 0.24, 0.4, 0.64, 0.73, 0.81, 0.91],
    boostFractions: [0.109, 0.306, 0.832], // Beyond the rails, past the mill fork and up the west straight.
    rampFractions: [],
    railX: 1840,
    karussellZones: [{ startFrac: 0.19, endFrac: 0.263, side: 1, width: 46 }],
    shortcutDefs: [{
      entryFrac: 0.28, exitFrac: 0.585, handles: [{ x: 3200, y: 1590 }, { x: 2870, y: 1540 }],
      halfWidth: 53, label: 'Mill haul road', material: 'gravel',
    }],
    repairBayDefs: [{ frac: 0.87, side: -1 }],
    pickupDefs: [
      { frac: 0.16, laneOffset: 38, pool: ['track_missile', 'ripsaw', 'emp_pulse', 'nitro'] },
      { frac: 0.28, laneOffset: -30, pool: ['oil_slick', 'caltrops', 'mine'] },
      { frac: 0.43, laneOffset: 0, pool: ['emp_pulse', 'ripsaw', 'orbit_missiles'] },
      { frac: 0.55, laneOffset: -36, pool: ['nitro', 'repair', 'track_missile'] },
      { frac: 0.69, laneOffset: 34, pool: ['emp_pulse', 'oil_slick', 'caltrops'] },
      { frac: 0.81, laneOffset: -32, pool: ['repair', 'ripsaw', 'mine'] },
      { frac: 0.93, laneOffset: 24, pool: ['nitro', 'orbit_missiles', 'track_missile'] },
    ],
    debrisDefs: [{ frac: 0.27, laneOffset: 99 }, { frac: 0.65, laneOffset: -96 }, { frac: 0.79, laneOffset: 93 }],
    propDefs: [
      { frac: 0.18, laneOffset: -88, kind: 'fuel_barrel' },
      { frac: 0.31, laneOffset: -86, kind: 'hydrant' },
      { frac: 0.46, laneOffset: -81, kind: 'fuel_barrel' },
      { frac: 0.72, laneOffset: 86, kind: 'fuel_barrel' },
      { frac: 0.91, laneOffset: -88, kind: 'hydrant' },
    ],
    theme: {
      ground: '#182b1e',
      groundAccent: '#213a29',
      shoulder: '#6b5742',
      asphalt: '#2a303b',
      asphaltLine: '#707d91',
      kerbA: '#cb4e2e',
      kerbB: '#f8fafc',
      barrier: '#9aa8bc',
    },
  }),

  drawbridge_gorge: buildTrack({
    id: 'drawbridge_gorge',
    name: 'Drawbridge Gorge',
    subtitle: 'Porto river valley · Steel drawbridge, shallow stone ford and cobbled quarry road',
    landscape: 'gorge', debris: 'rocks', conditions: ['clear', 'rain'],
    worldWidth: 3900, worldHeight: 2780,
    roadHalfWidth: 108, shoulderWidth: 40, road: 'asphalt', shoulder: 'gravel',
    sections: [{ start: 0.47, end: 0.67, material: 'gravel' }],
    river: { name: 'Porto', x: 2310, halfWidth: 76, bend: -310, startY: 710, endY: 2060 },
    stations: [
      [1550, 410, 0, 132], [2860, 410, 480, 128], [3570, 1210, 450],
      [3030, 2370, 450], [340, 2370, 440, 101], [340, 1590, 310, 101],
      [1010, 1210, 330], [1010, 410, 270],
    ],
    checkpoints: [0, 0.13, 0.25, 0.37, 0.47, 0.536, 0.74, 0.937],
    boostFractions: [0.582], // Reward staying on the gravel straight past the quarry fork.
    rampFractions: [],
    shortcutDefs: [{
      entryFrac: 0.566, exitFrac: 0.897, handles: [{ x: 1040, y: 2180 }, { x: 1170, y: 1590 }],
      halfWidth: 52, label: 'Quarry road', material: 'cobbles',
    }],
    repairBayDefs: [{ frac: 0.33, side: 1 }],
    pickupDefs: [
      { frac: 0.06, laneOffset: 38, pool: ['nitro', 'emp_pulse', 'ripsaw'] },
      { frac: 0.21, laneOffset: -36 },
      { frac: 0.33, laneOffset: 40, pool: ['oil_slick', 'caltrops', 'mine'] },
      { frac: 0.44, laneOffset: 0, pool: ['emp_pulse', 'track_missile', 'orbit_missiles'] },
      { frac: 0.60, laneOffset: -34, pool: ['emp_pulse', 'nitro', 'repair'] },
      { frac: 0.75, laneOffset: 36 },
      { frac: 0.89, laneOffset: -28, pool: ['nitro', 'ripsaw', 'track_missile'] },
    ],
    debrisDefs: [{ frac: 0.19, laneOffset: -95 }, { frac: 0.39, laneOffset: 88 }, { frac: 0.72, laneOffset: -90 }],
    propDefs: [
      { frac: 0.22, laneOffset: 82, kind: 'hydrant' },
      { frac: 0.36, laneOffset: -85, kind: 'fuel_barrel' },
      { frac: 0.77, laneOffset: 80, kind: 'fuel_barrel' },
      { frac: 0.935, laneOffset: -82, kind: 'hydrant' },
    ],
    theme: {
      ground: '#1a2a33',
      groundAccent: '#223845',
      shoulder: '#6e5a47',
      asphalt: '#2c333f',
      asphaltLine: '#7a8ca3',
      kerbA: '#b24529',
      kerbB: '#f8fafc',
      barrier: '#9fb4c7',
    },
  }),

  crossroads_brawl: buildTrack({
    id: 'crossroads_brawl',
    name: 'Orchard Crossroads',
    subtitle: 'Olive groves · Two unequal loops meet at a cobbled farm junction',
    landscape: 'orchard', debris: 'crates', conditions: ['clear', 'rain'],
    worldWidth: 3780, worldHeight: 2520,
    roadHalfWidth: 115, shoulderWidth: 38, road: 'asphalt', shoulder: 'gravel',
    sections: [{ start: 0.028, end: 0.08, material: 'cobbles' }, { start: 0.536, end: 0.588, material: 'cobbles' }],
    stations: [
      [1400, 1660], [2680, 380, 410], [3410, 380, 395], [3410, 2160, 530],
      [2700, 2160, 360], [900, 360, 320], [340, 360, 275], [340, 2160, 415],
      [900, 2160, 295],
    ],
    checkpoints: 8,
    boostFractions: [0.09, 0.28, 0.598, 0.772], // Both junction exits and the two outer straights.
    rampFractions: [],
    repairBayDefs: [{ frac: 0.29, side: 1 }],
    pickupDefs: [
      { frac: 0.0, laneOffset: 0, pool: ['emp_pulse', 'ripsaw', 'orbit_missiles', 'oil_slick'] },
      { frac: 0.12, laneOffset: -36 },
      { frac: 0.24, laneOffset: 36, pool: ['caltrops', 'oil_slick', 'mine', 'nitro'] },
      { frac: 0.38, laneOffset: -32 },
      { frac: 0.643, laneOffset: -36 },
      { frac: 0.74, laneOffset: 36, pool: ['ripsaw', 'track_missile', 'emp_pulse', 'nitro'] },
      { frac: 0.88, laneOffset: -32, pool: ['repair', 'orbit_missiles', 'caltrops'] },
    ],
    debrisDefs: [{ frac: 0.203, laneOffset: -96 }, { frac: 0.391, laneOffset: 97 }, { frac: 0.768, laneOffset: -95 }],
    propDefs: [
      { frac: 0.28, laneOffset: -84, kind: 'hydrant' },
      { frac: 0.43, laneOffset: 90, kind: 'fuel_barrel' },
      { frac: 0.695, laneOffset: -89, kind: 'fuel_barrel' },
      { frac: 0.83, laneOffset: 91, kind: 'hydrant' },
    ],
    theme: {
      ground: '#2d1f18',
      groundAccent: '#3d2a20',
      shoulder: '#6e5038',
      asphalt: '#2c2728',
      asphaltLine: '#7d7069',
      kerbA: '#ffb703',
      kerbB: '#18181b',
      barrier: '#a89686',
    },
  }),

  thunderdome_arena: buildTrack({
    id: 'thunderdome_arena',
    name: 'Quarry Bowl',
    subtitle: 'Limestone quarry · Concrete turning pad, loose gravel rim and discarded tyres',
    landscape: 'quarry', debris: 'tyres', conditions: ['clear', 'rain'],
    worldWidth: 2200, worldHeight: 2200,
    roadHalfWidth: 160, shoulderWidth: 40, road: 'concrete', shoulder: 'gravel',
    isArena: true, arenaCenter: { x: 1100, y: 1100 }, arenaBaseRadius: 640,
    stations: [[1100, 660], [1540, 660, 440], [1540, 1540, 440], [660, 1540, 440], [660, 660, 440]],
    checkpoints: 4,
    boostFractions: [0.125, 0.375, 0.625, 0.875],
    rampFractions: [0.0, 0.25, 0.5, 0.75],
    pickupDefs: [
      { frac: 0.06, laneOffset: -90 },
      { frac: 0.19, laneOffset: 50, pool: ['emp_pulse', 'ripsaw', 'oil_slick', 'nitro'] },
      { frac: 0.31, laneOffset: -90 },
      { frac: 0.44, laneOffset: 50, pool: ['orbit_missiles', 'caltrops', 'mine', 'repair'] },
      { frac: 0.56, laneOffset: -90 },
      { frac: 0.69, laneOffset: 50, pool: ['track_missile', 'emp_pulse', 'nitro', 'ripsaw'] },
      { frac: 0.81, laneOffset: -90 },
      { frac: 0.94, laneOffset: 50, pool: ['repair', 'oil_slick', 'caltrops', 'orbit_missiles'] },
    ],
    debrisDefs: [{ frac: 0.125, laneOffset: 340 }, { frac: 0.625, laneOffset: 340 }],
    propDefs: [
      { frac: 0.125, laneOffset: -140, kind: 'fuel_barrel' },
      { frac: 0.375, laneOffset: -140, kind: 'hydrant' },
      { frac: 0.625, laneOffset: -140, kind: 'fuel_barrel' },
      { frac: 0.875, laneOffset: -140, kind: 'hydrant' },
    ],
    theme: {
      ground: '#121624',
      groundAccent: '#1c2338',
      shoulder: '#3a4259',
      asphalt: '#252b3d',
      asphaltLine: '#5c6c8a',
      kerbA: '#cb4e2e',
      kerbB: '#ffd60a',
      barrier: '#8898b3',
    },
  }),

  slag_foundry: buildTrack({
    id: 'slag_foundry',
    name: 'Slag Foundry',
    subtitle: 'Night shift · Concrete loading yard, steel conveyor and molten slag',
    landscape: 'steelworks', debris: 'scrap', conditions: ['night', 'rain'],
    worldWidth: 3680, worldHeight: 2630,
    roadHalfWidth: 102, shoulderWidth: 34, road: 'concrete', shoulder: 'gravel',
    sections: [{ start: 0.19, end: 0.48, material: 'asphalt' }, { start: 0.7, end: 0.94, material: 'cobbles' }],
    stations: [
      [900, 360, 0, 112], [3320, 360, 370], [3320, 1200, 302],
      [2440, 1200, 300, 96], [2440, 2280, 340], [360, 2280, 370],
      [360, 1560, 270, 96], [1380, 1560, 280, 96], [1380, 950, 280, 96],
      [360, 950, 250, 96], [360, 360, 250, 112],
    ],
    checkpoints: 8,
    foundry: { slagDist: 940, pendulumFrac: 0.275, conveyorFrac: 0.55 },
    boostFractions: [0.115], // Beyond the slag pour. The other long straight carries the conveyor.
    rampFractions: [],
    repairBayDefs: [{ frac: 0.64, side: -1 }],
    pickupDefs: [
      { frac: 0.135, laneOffset: -28, pool: ['nitro', 'ripsaw', 'emp_pulse'] },
      { frac: 0.24, laneOffset: 26 },
      { frac: 0.33, laneOffset: -35 },
      { frac: 0.48, laneOffset: 30, pool: ['repair', 'nitro'] },
      { frac: 0.611, laneOffset: -28 },
      { frac: 0.72, laneOffset: 32 },
      { frac: 0.84, laneOffset: -34 },
      { frac: 0.95, laneOffset: 30, pool: ['mine', 'track_missile', 'repair'] },
    ],
    debrisDefs: [{ frac: 0.195, laneOffset: 85 }, { frac: 0.422, laneOffset: -81 }, { frac: 0.86, laneOffset: 85 }],
    propDefs: [
      { frac: 0.205, laneOffset: -58, kind: 'fuel_barrel' },
      { frac: 0.315, laneOffset: 54, kind: 'hydrant' },
      { frac: 0.46, laneOffset: -57, kind: 'fuel_barrel' },
      { frac: 0.675, laneOffset: 56, kind: 'fuel_barrel' },
      { frac: 0.81, laneOffset: -55, kind: 'hydrant' },
      { frac: 0.922, laneOffset: 60, kind: 'fuel_barrel' },
    ],
    theme: {
      ground: '#241e20', groundAccent: '#432b23', shoulder: '#694331',
      asphalt: '#34353a', asphaltLine: '#99897a', kerbA: '#ffad24',
      kerbB: '#211e21', barrier: '#a16a46',
    },
  }),

  spruce_pass: buildTrack({
    id: 'spruce_pass',
    name: 'Spruce Pass',
    subtitle: 'Alpine logging road · Packed snow, two icy hollows and deep drifts beyond the plough line',
    landscape: 'alpine', debris: 'logs', conditions: ['snow', 'clear'],
    worldWidth: 3920, worldHeight: 2820,
    roadHalfWidth: 105, shoulderWidth: 58, road: 'snow', shoulder: 'powder',
    sections: [{ start: 0.23, end: 0.304, material: 'ice' }, { start: 0.59, end: 0.662, material: 'ice' }],
    stations: [
      [980, 400, 0, 122], [1770, 400, 570], [2420, 1040, 425],
      [3470, 510, 320], [3570, 2330, 520], [2620, 2480, 450],
      [1860, 1700, 400], [950, 2470, 425], [350, 2010, 430],
      [350, 400, 355],
    ],
    checkpoints: 9,
    boostFractions: [0.314, 0.839], // Packed snow on the two long valley straights.
    rampFractions: [],
    repairBayDefs: [{ frac: 0.812, side: 1 }],
    pickupDefs: [
      { frac: 0.112, laneOffset: 32 }, { frac: 0.204, laneOffset: -20 },
      { frac: 0.352, laneOffset: -32 }, { frac: 0.42, laneOffset: 30 },
      { frac: 0.56, laneOffset: 24 }, { frac: 0.71, laneOffset: -20 },
      { frac: 0.825, laneOffset: -26 }, { frac: 0.935, laneOffset: 18 },
    ],
    debrisDefs: [{ frac: 0.145, laneOffset: -94 }, { frac: 0.474, laneOffset: 92 }, { frac: 0.793, laneOffset: -97 }],
    theme: {
      ground: '#91a9b5', groundAccent: '#cedfeb', shoulder: '#f5faf8', asphalt: '#b3c6d0',
      asphaltLine: '#effaff', kerbA: '#cc472a', kerbB: '#f8fafc', barrier: '#65798c',
    },
  }),
};

export const TRACK_LIST: TrackDefinition[] = Object.values(TRACKS);

export function getSpawnTransform(
  track: TrackDefinition,
  slotIndex: number,
  totalSlots = 6
): { x: number; y: number; angle: number; splineDist: number } {
  if (track.isArena && track.arenaCenter && track.arenaBaseRadius) {
    const count = Math.max(2, totalSlots);
    const theta = (slotIndex / count) * Math.PI * 2 - Math.PI * 0.5;
    const spawnR = track.arenaBaseRadius * 0.62;
    const x = track.arenaCenter.x + Math.cos(theta) * spawnR;
    const y = track.arenaCenter.y + Math.sin(theta) * spawnR;
    return {
      x,
      y,
      angle: theta + Math.PI,
      splineDist: ((slotIndex / count) * track.totalLength) % track.totalLength,
    };
  }

  const row = Math.floor(slotIndex / 2);
  const col = slotIndex % 2 === 0 ? -1 : 1;
  const backDist = 64 + row * 56;
  const dist = (track.totalLength - backDist) % track.totalLength;
  const s = sampleSplineAtDistance(track, dist);
  const lateral = col * 34;
  return {
    x: s.x + s.nx * lateral,
    y: s.y + s.ny * lateral,
    angle: Math.atan2(s.ty, s.tx),
    splineDist: dist,
  };
}
