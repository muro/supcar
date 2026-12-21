import { GAME_MODES, GameModeId, HazardSwitchKind, HazardSwitchState, PickupKind, PropKind, TrackId } from './types.js';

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

export interface TrackControlPoint {
  x: number;
  y: number;
  halfWidthL?: number;
  halfWidthR?: number;
  shoulderL?: number;
  shoulderR?: number;
}

export interface SplineSample {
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

/**
 * Real visual & drivable dirt shortcut lane cutting cleanly inside a hairpin!
 * Blocked by destructible shortcut_barrier props until blasted or rammed open.
 */
export interface ShortcutLaneDef {
  id: number;
  points: Vec2[];
  entryDist: number;
  exitDist: number;
  halfWidth: number;
  label: string;
}

/**
 * Shallow river ford crossing on the track (always wet -> douses fire & conducts EMP!).
 */
export interface WaterFordDef {
  id: number;
  x: number;
  y: number;
  angle: number;
  length: number;
  width: number;
}

export interface SceneryPropDef {
  kind: 'tree' | 'grandstand' | 'building' | 'rock' | 'water_pond';
  x: number;
  y: number;
  angle: number;
  w: number;
  h: number;
  color?: string;
}

export interface TrainCrossingDef {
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
  waterSpanWidth: number;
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
  pickupPads: PickupPadDef[];
  debrisSpawns: DebrisSpawnDef[];
  propSpawns: PropSpawnDef[];
  repairBays: RepairBayDef[];
  shortcuts: ShortcutLaneDef[];
  waterFords: WaterFordDef[];
  hazardSwitches: HazardSwitchDef[];
  pendulum?: PendulumHazardDef;
  conveyor?: ConveyorDef;
  slagLadle?: SlagLadleDef;
  scenery: SceneryPropDef[];
  riverX?: number; // vertical gorge river drawn across Drawbridge Gorge!
  trainCrossing?: TrainCrossingDef;
  drawbridge?: DrawbridgeDef;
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
    ? switchCycle(trigger, passStart, passEnd)
    : ((time % def.periodSec) + def.periodSec) % def.periodSec;

  const rx = Math.cos(def.railAngle);
  const ry = Math.sin(def.railAngle);
  const travelSpan = def.trainLength + def.roadHalfWidth * 2 + 440;
  const startOffset = -travelSpan * 0.5;

  let phase: TrainCrossingEval['phase'] = 'clear';
  let warningProgress = 0;
  let gateClosedRatio = 0;
  let trainCenterOffset = startOffset - def.trainLength;
  let active = false;

  if (cycle < passStart) {
    phase = 'warning';
    warningProgress = cycle / Math.max(0.01, passStart);
    gateClosedRatio = Math.min(1, Math.max(0, (warningProgress - 0.35) / 0.5));
  } else if (cycle < passEnd) {
    phase = 'passing';
    active = true;
    gateClosedRatio = 1;
    const u = (cycle - passStart) / Math.max(0.01, passEnd - passStart);
    trainCenterOffset = startOffset + u * travelSpan;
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

function centripetalCatmullRom(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, u: number): Vec2 {
  const alpha = 0.5;
  const distPow = (a: Vec2, b: Vec2) => Math.pow(Math.max(1e-3, Math.hypot(b.x - a.x, b.y - a.y)), alpha);
  const t0 = 0;
  const t1 = t0 + distPow(p0, p1);
  const t2 = t1 + distPow(p1, p2);
  const t3 = t2 + distPow(p2, p3);
  const t = t1 + (t2 - t1) * u;

  const lerpPt = (a: Vec2, b: Vec2, ta: number, tb: number): Vec2 => {
    const denom = Math.max(1e-6, tb - ta);
    const w = (t - ta) / denom;
    return { x: a.x + (b.x - a.x) * w, y: a.y + (b.y - a.y) * w };
  };

  const a1 = lerpPt(p0, p1, t0, t1);
  const a2 = lerpPt(p1, p2, t1, t2);
  const a3 = lerpPt(p2, p3, t2, t3);
  const b1 = lerpPt(a1, a2, t0, t2);
  const b2 = lerpPt(a2, a3, t1, t3);
  return lerpPt(b1, b2, t1, t2);
}

function smoothstep(u: number): number {
  const t = Math.max(0, Math.min(1, u));
  return t * t * (3 - 2 * t);
}

interface RawTrackPoint {
  x: number;
  y: number;
  halfWidthL: number;
  halfWidthR: number;
  shoulderL: number;
  shoulderR: number;
  cumDist: number;
}

function buildCentripetalUniformSpline(
  controlPoints: TrackControlPoint[],
  defaultHalfWidth: number,
  defaultShoulder: number,
  targetStep = 20,
  karussellZones: { startFrac: number; endFrac: number; side: -1 | 1; width: number }[] = [],
  minHalfWidth = 78
): {
  samples: SplineSample[];
  totalLength: number;
  sampleStep: number;
} {
  const n = controlPoints.length;
  const oversamplePerSeg = 36;
  const raw: RawTrackPoint[] = [];
  let cumDist = 0;

  for (let i = 0; i < n; i++) {
    const p0 = controlPoints[(i - 1 + n) % n];
    const p1 = controlPoints[i];
    const p2 = controlPoints[(i + 1) % n];
    const p3 = controlPoints[(i + 2) % n];

    const wL1 = p1.halfWidthL ?? defaultHalfWidth;
    const wR1 = p1.halfWidthR ?? defaultHalfWidth;
    const sL1 = p1.shoulderL ?? defaultShoulder;
    const sR1 = p1.shoulderR ?? defaultShoulder;

    const wL2 = p2.halfWidthL ?? defaultHalfWidth;
    const wR2 = p2.halfWidthR ?? defaultHalfWidth;
    const sL2 = p2.shoulderL ?? defaultShoulder;
    const sR2 = p2.shoulderR ?? defaultShoulder;

    for (let s = 0; s < oversamplePerSeg; s++) {
      const u = s / oversamplePerSeg;
      const pt = centripetalCatmullRom(p0, p1, p2, p3, u);
      const blend = smoothstep(u);
      if (raw.length > 0) {
        const prev = raw[raw.length - 1];
        cumDist += Math.hypot(pt.x - prev.x, pt.y - prev.y);
      }
      raw.push({
        x: pt.x,
        y: pt.y,
        halfWidthL: wL1 + (wL2 - wL1) * blend,
        halfWidthR: wR1 + (wR2 - wR1) * blend,
        shoulderL: sL1 + (sL2 - sL1) * blend,
        shoulderR: sR1 + (sR2 - sR1) * blend,
        cumDist,
      });
    }
  }

  const closingLen = Math.hypot(raw[0].x - raw[raw.length - 1].x, raw[0].y - raw[raw.length - 1].y);
  const totalLength = cumDist + closingLen;
  const count = Math.max(48, Math.round(totalLength / targetStep));
  const sampleStep = totalLength / count;

  const resampled: RawTrackPoint[] = [];
  let rawIdx = 0;
  for (let i = 0; i < count; i++) {
    const d = i * sampleStep;
    while (rawIdx + 1 < raw.length && raw[rawIdx + 1].cumDist <= d) {
      rawIdx++;
    }
    const a = raw[rawIdx];
    const nextIdx = (rawIdx + 1) % raw.length;
    const b = raw[nextIdx];
    const segLen = nextIdx === 0 ? Math.max(1e-4, closingLen) : Math.max(1e-4, b.cumDist - a.cumDist);
    const t = Math.max(0, Math.min(1, (d - a.cumDist) / segLen));
    resampled.push({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      halfWidthL: a.halfWidthL + (b.halfWidthL - a.halfWidthL) * t,
      halfWidthR: a.halfWidthR + (b.halfWidthR - a.halfWidthR) * t,
      shoulderL: a.shoulderL + (b.shoulderL - a.shoulderL) * t,
      shoulderR: a.shoulderR + (b.shoulderR - a.shoulderR) * t,
      cumDist: d,
    });
  }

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

    let wL = curr.halfWidthL;
    let wR = curr.halfWidthR;
    if (curvature > 0.002) {
      wR = Math.min(wR, Math.max(minHalfWidth, 0.86 / curvature - 8));
    } else if (curvature < -0.002) {
      wL = Math.min(wL, Math.max(minHalfWidth, 0.86 / -curvature - 8));
    }

    const frac = curr.cumDist / totalLength;
    let bankSide: -1 | 0 | 1 = 0;
    let bankWidth = 0;
    for (const kz of karussellZones) {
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
      dist: curr.cumDist,
      curvature,
      halfWidthL: wL,
      halfWidthR: wR,
      shoulderL: curr.shoulderL,
      shoulderR: curr.shoulderR,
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
  const aLatMax = 520;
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

export function queryShortcutLane(
  shortcuts: ShortcutLaneDef[],
  x: number,
  y: number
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
      if (dist <= lane.halfWidth + 24 && (!best || dist < best.dist)) {
        const inv = dist > 1e-4 ? 1 / dist : 1;
        const len = Math.sqrt(lenSq);
        best = {
          lane, fraction: (i + t) / (lane.points.length - 1), dist,
          tx: abx / len, ty: aby / len, pushX: dx * inv, pushY: dy * inv,
        };
      }
    }
  }
  return best;
}

export function queryTrackPoint(track: TrackDefinition, x: number, y: number, extraArenaRadius = 0): TrackQueryResult {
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

  // Check if car is driving through a real branching Shortcut Lane!
  if (distFromCenter > roadHalfWidth && track.shortcuts.length > 0) {
    const sc = queryShortcutLane(track.shortcuts, x, y);
    if (sc && sc.dist <= sc.lane.halfWidth + 14) {
      return {
        distFromCenter: sc.dist,
        signedLateral: 0,
        roadHalfWidth: sc.lane.halfWidth,
        barrierDist: sc.lane.halfWidth + 14,
        isOnRoad: sc.dist <= sc.lane.halfWidth,
        isOutsideBarrier: false,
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

function generateTrackScenery(track: TrackDefinition, seed: number): SceneryPropDef[] {
  const scenery: SceneryPropDef[] = [];
  let s = seed >>> 0 || 1;
  const rand = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  if (track.isArena) return scenery;

  // Grandstands flanking the Start/Finish straight!
  const start = track.checkpoints[0];
  const stAng = Math.atan2(start.ty, start.tx);
  const standOff = start.halfWidth + 72;
  scenery.push({
    kind: 'grandstand',
    x: start.x - start.nx * standOff,
    y: start.y - start.ny * standOff,
    angle: stAng,
    w: 240,
    h: 54,
  });
  scenery.push({
    kind: 'building',
    x: start.x + start.nx * standOff,
    y: start.y + start.ny * standOff,
    angle: stAng,
    w: 170,
    h: 46,
  });

  // Scatter trees & rocks safely outside track barriers!
  const attempts = 160;
  for (let i = 0; i < attempts; i++) {
    const px = 90 + rand() * (track.worldWidth - 180);
    const py = 90 + rand() * (track.worldHeight - 180);
    if (track.riverX && Math.abs(px - track.riverX) < 165) continue;
    const q = queryTrackPoint(track, px, py);
    if (q.distFromCenter < q.barrierDist + 62) continue;
    // Avoid overlapping existing scenery
    if (scenery.some((sc) => Math.hypot(sc.x - px, sc.y - py) < 68)) continue;
    scenery.push({
      kind: rand() < 0.72 ? (track.id === 'slag_foundry' ? 'building' : 'tree') : 'rock',
      x: px,
      y: py,
      angle: rand() * Math.PI * 2,
      w: 22 + rand() * 18,
      h: 22 + rand() * 18,
    });
  }
  return scenery;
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
  riverX?: number;
  controlPoints: TrackControlPoint[];
  checkpointCount: number;
  boostFractions: number[];
  rampFractions: number[];
  pickupDefs: { frac: number; laneOffset: number; pool?: PickupKind[] }[];
  debrisDefs: { frac: number; laneOffset: number }[];
  propDefs?: { frac: number; laneOffset: number; kind: PropKind }[];
  explicitProps?: { x: number; y: number; angle: number; kind: PropKind; radius?: number; hp?: number }[];
  repairBayDefs?: { frac: number; side: -1 | 1 }[];
  karussellZones?: { startFrac: number; endFrac: number; side: -1 | 1; width: number }[];
  shortcutDefs?: { entryFrac: number; exitFrac: number; midX: number; midY: number; halfWidth: number; label: string }[];
  waterFordFracs?: number[];
  trainFrac?: number;
  drawbridgeFrac?: number;
  foundry?: { slagDist: number; pendulumFrac: number; conveyorFrac: number };
  scenerySeed?: number;
  theme: TrackDefinition['theme'];
}): TrackDefinition {
  const { samples, totalLength, sampleStep } = buildCentripetalUniformSpline(
    opts.controlPoints,
    opts.roadHalfWidth,
    opts.shoulderWidth,
    20,
    opts.karussellZones ?? [],
    opts.foundry ? 92 : 78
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
    riverX: opts.riverX,
    samples,
    checkpoints: [],
    boostPads: [],
    jumpRamps: [],
    pickupPads: [],
    debrisSpawns: [],
    propSpawns: [],
    repairBays: [],
    shortcuts: [],
    waterFords: [],
    hazardSwitches: [],
    scenery: [],
    theme: opts.theme,
  };

  for (let i = 0; i < opts.checkpointCount; i++) {
    const dist = (i / opts.checkpointCount) * totalLength;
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
      halfWidth: Math.max(s.halfWidthL, s.halfWidthR) + opts.shoulderWidth * 0.65,
    });
  }

  tempTrack.boostPads = opts.boostFractions.map((frac, idx) => {
    const s = sampleSplineAtDistance(tempTrack, frac * totalLength);
    return {
      id: idx + 1,
      x: s.x,
      y: s.y,
      angle: Math.atan2(s.ty, s.tx),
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
      launchScale: 0.6,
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

  // Real branching Shortcut Lanes + destructible barricades blocking their entrance!
  const propSpawns: PropSpawnDef[] = [];
  if (opts.shortcutDefs) {
    opts.shortcutDefs.forEach((sc, idx) => {
      const sIn = sampleSplineAtDistance(tempTrack, sc.entryFrac * totalLength);
      const sOut = sampleSplineAtDistance(tempTrack, sc.exitFrac * totalLength);
      tempTrack.shortcuts.push({
        id: idx + 1,
        entryDist: sIn.dist,
        exitDist: sOut.dist,
        points: [
          { x: sIn.x, y: sIn.y },
          { x: sc.midX, y: sc.midY },
          { x: sOut.x, y: sOut.y },
        ],
        halfWidth: sc.halfWidth,
        label: sc.label,
      });
      // Place 2 destructible barriers across the shortcut midpoint so smashing them opens the lane!
      const ang = Math.atan2(sOut.y - sIn.y, sOut.x - sIn.x);
      const nx = -Math.sin(ang);
      const ny = Math.cos(ang);
      for (const side of [-22, 22]) {
        propSpawns.push({
          id: propSpawns.length + 1,
          kind: 'shortcut_barrier',
          shortcutId: idx + 1,
          x: sc.midX + nx * side,
          y: sc.midY + ny * side,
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

  for (const ep of opts.explicitProps ?? []) {
    propSpawns.push({
      id: propSpawns.length + 1,
      kind: ep.kind,
      x: ep.x,
      y: ep.y,
      angle: ep.angle,
      radius: ep.radius ?? 18,
      hp: ep.hp ?? 12,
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

  tempTrack.waterFords = (opts.waterFordFracs ?? []).map((frac, idx) => {
    const s = sampleSplineAtDistance(tempTrack, frac * totalLength);
    return {
      id: idx + 1,
      x: s.x,
      y: s.y,
      angle: Math.atan2(s.ty, s.tx),
      length: 155,
      width: s.halfWidthL + s.halfWidthR + 20,
    };
  });

  function addSwitch(kind: HazardSwitchKind, distance: number, cooldownSec: number, label: string) {
    const s = sampleSplineAtDistance(tempTrack, distance);
    tempTrack.hazardSwitches.push({
      id: tempTrack.hazardSwitches.length + 1,
      kind, x: s.x, y: s.y, radius: 30, cooldownSec, label,
    });
  }

  if (typeof opts.trainFrac === 'number') {
    const s = sampleSplineAtDistance(tempTrack, opts.trainFrac * totalLength);
    addSwitch('train_trigger', s.dist - 360, 12, 'FREIGHT TRAIN');
    const roadAngle = Math.atan2(s.ty, s.tx);
    const railAngle = roadAngle + Math.PI * 0.5;
    const preS = sampleSplineAtDistance(tempTrack, opts.trainFrac * totalLength - 98);
    const sideOffset = preS.halfWidthR - 22;
    tempTrack.trainCrossing = {
      x: s.x,
      y: s.y,
      railAngle,
      roadAngle,
      roadHalfWidth: Math.max(s.halfWidthL, s.halfWidthR),
      periodSec: 17, // Frequent dramatic train action!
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
        launchScale: 0.74,
      },
    };
  }

  if (typeof opts.drawbridgeFrac === 'number') {
    const s = sampleSplineAtDistance(tempTrack, opts.drawbridgeFrac * totalLength);
    addSwitch('drawbridge_trigger', s.dist - 340, 13, 'DRAWBRIDGE');
    const angle = Math.atan2(s.ty, s.tx);
    const preS = sampleSplineAtDistance(tempTrack, opts.drawbridgeFrac * totalLength - 96);
    const bypassOffsetY = s.halfWidthR - 26;
    tempTrack.drawbridge = {
      x: s.x,
      y: s.y,
      angle,
      gapLength: 152,
      mainWidth: s.halfWidthL + s.halfWidthR - 64,
      periodSec: 16,
      warningSec: 2.5,
      openSec: 3.4,
      bypassOffsetY,
      bypassWidth: 66,
      waterSpanWidth: s.halfWidthL + s.halfWidthR + 220,
      bypassRamp: {
        id: 902,
        x: preS.x + preS.nx * bypassOffsetY,
        y: preS.y + preS.ny * bypassOffsetY,
        angle: Math.atan2(preS.ty, preS.tx),
        length: 86,
        width: 66,
        launchScale: 0.78,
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

  tempTrack.scenery = generateTrackScenery(tempTrack, opts.scenerySeed ?? 77);
  return tempTrack;
}

export const TRACKS: Record<TrackId, TrackDefinition> = {
  // BRAND NEW ICONIC GRAND PRIX + IRON CROSSING SHAPE!
  // Features: Wide Kemmel Launch Straight -> Live Freight Train Crossing -> Fast Eau Rouge S-Climb ->
  // Bright Painted Banked Karussell Bowl -> Destructible Hairpin Dirt Shortcut -> Explosive Barrel Yard -> River Ford!
  amiga_circuit: buildTrack({
    id: 'amiga_circuit',
    name: 'Iron Crossing GP',
    subtitle: 'All-new GP flow: Train Crossing, Banked Karussell, Smashable Shortcut & River Ford',
    worldWidth: 3400,
    worldHeight: 2400,
    roadHalfWidth: 112,
    shoulderWidth: 40,
    controlPoints: [
      { x: 960, y: 400, halfWidthL: 144, halfWidthR: 144 }, // Dead-straight wide GP Start Grid!
      { x: 1580, y: 400, halfWidthL: 140, halfWidthR: 140 }, // Train Crossing straight!
      { x: 2260, y: 400, halfWidthL: 124, halfWidthR: 147 }, // Wide braking entry
      { x: 2920, y: 580, halfWidthL: 100, halfWidthR: 114 }, // Sweeping Karussell Bowl top
      { x: 3040, y: 1120, halfWidthL: 100, halfWidthR: 118 }, // Karussell apex
      { x: 2560, y: 1440, halfWidthL: 92, halfWidthR: 92 }, // Narrow Canyon Pinch!
      { x: 2820, y: 1960, halfWidthL: 116, halfWidthR: 130 }, // Deep SE Hairpin (Shortcut cuts inside!)
      { x: 2040, y: 2060, halfWidthL: 128, halfWidthR: 128 }, // Fast Southern Straight
      { x: 1620, y: 1540, halfWidthL: 94, halfWidthR: 94 }, // Suzuka S-bend 1 (River Ford!)
      { x: 1140, y: 1980, halfWidthL: 120, halfWidthR: 128 }, // Suzuka S-bend 2
      { x: 460, y: 1840, halfWidthL: 110, halfWidthR: 124 }, // SW Sweeper
      { x: 380, y: 1140, halfWidthL: 92, halfWidthR: 106 }, // Tight Chicane
      { x: 860, y: 920, halfWidthL: 106, halfWidthR: 106 }, // Infield Kink
      { x: 420, y: 540, halfWidthL: 136, halfWidthR: 136 }, // Sweeping Final Corner onto Straight
      { x: 680, y: 400, halfWidthL: 144, halfWidthR: 144 }, // Straight lead-in behind Start Grid!
    ],
    checkpointCount: 8,
    boostFractions: [0.09, 0.36, 0.57, 0.88],
    rampFractions: [0.22, 0.62],
    trainFrac: 0.11,
    karussellZones: [{ startFrac: 0.24, endFrac: 0.36, side: 1, width: 54 }],
    shortcutDefs: [
      {
        entryFrac: 0.39,
        exitFrac: 0.52,
        midX: 2350,
        midY: 1730,
        halfWidth: 56,
        label: 'SMASH SHORTCUT!',
      },
    ],
    waterFordFracs: [0.65],
    repairBayDefs: [{ frac: 0.77, side: -1 }],
    pickupDefs: [
      { frac: 0.16, laneOffset: 38, pool: ['track_missile', 'ripsaw', 'emp_pulse', 'nitro'] },
      { frac: 0.28, laneOffset: -30, pool: ['oil_slick', 'caltrops', 'mine'] },
      { frac: 0.43, laneOffset: 0, pool: ['emp_pulse', 'ripsaw', 'orbit_missiles'] },
      { frac: 0.55, laneOffset: -36, pool: ['nitro', 'repair', 'track_missile'] },
      { frac: 0.69, laneOffset: 34, pool: ['emp_pulse', 'oil_slick', 'caltrops'] },
      { frac: 0.81, laneOffset: -32, pool: ['repair', 'ripsaw', 'mine'] },
      { frac: 0.93, laneOffset: 24, pool: ['nitro', 'orbit_missiles', 'track_missile'] },
    ],
    debrisDefs: [],
    // Prominent Fuel Barrels & Hydrants in Turn 1+ (keeping launch straight clean for crisp starts!)
    propDefs: [
      { frac: 0.155, laneOffset: -58, kind: 'fuel_barrel' },
      { frac: 0.165, laneOffset: -48, kind: 'fuel_barrel' },
      { frac: 0.19, laneOffset: 62, kind: 'hydrant' },
      { frac: 0.29, laneOffset: 44, kind: 'fuel_barrel' },
      { frac: 0.30, laneOffset: 56, kind: 'fuel_barrel' },
      { frac: 0.46, laneOffset: -42, kind: 'fuel_barrel' },
      { frac: 0.61, laneOffset: 48, kind: 'hydrant' },
      { frac: 0.73, laneOffset: -38, kind: 'fuel_barrel' },
      { frac: 0.74, laneOffset: -24, kind: 'fuel_barrel' },
      { frac: 0.91, laneOffset: -52, kind: 'hydrant' },
    ],
    scenerySeed: 404,
    theme: {
      ground: '#182b1e',
      groundAccent: '#213a29',
      shoulder: '#6b5742',
      asphalt: '#2a303b',
      asphaltLine: '#707d91',
      kerbA: '#ff3b30',
      kerbB: '#f8fafc',
      barrier: '#9aa8bc',
    },
  }),

  // COASTAL CANYON WITH FULL TURQUOISE GORGE RIVER, OPENING DRAWBRIDGE + SIDE STUNT RAMP + RIVER FORD + SWITCHBACKS!
  drawbridge_gorge: buildTrack({
    id: 'drawbridge_gorge',
    name: 'Drawbridge Gorge',
    subtitle: 'Canyon river, Opening Drawbridge + Nitro Stunt Bypass, River Ford & Switchbacks',
    worldWidth: 3400,
    worldHeight: 2400,
    roadHalfWidth: 114,
    shoulderWidth: 38,
    riverX: 1720,
    controlPoints: [
      { x: 740, y: 440, halfWidthL: 140, halfWidthR: 140 },
      { x: 1720, y: 440, halfWidthL: 144, halfWidthR: 144 }, // Drawbridge crossing over the gorge river!
      { x: 2680, y: 460, halfWidthL: 124, halfWidthR: 138 },
      { x: 2980, y: 980, halfWidthL: 104, halfWidthR: 120 }, // Coastal Karussell
      { x: 2640, y: 1440, halfWidthL: 92, halfWidthR: 92 }, // Canyon Switchback 1
      { x: 2940, y: 1920, halfWidthL: 114, halfWidthR: 126 }, // Switchback Hairpin
      { x: 2180, y: 1960, halfWidthL: 126, halfWidthR: 126 },
      { x: 1720, y: 1860, halfWidthL: 136, halfWidthR: 136 }, // Shallow Turquoise River Ford!
      { x: 1120, y: 1940, halfWidthL: 116, halfWidthR: 126 },
      { x: 520, y: 1700, halfWidthL: 104, halfWidthR: 114 },
      { x: 860, y: 1180, halfWidthL: 92, halfWidthR: 100 }, // Inner canyon pinch
      { x: 440, y: 820, halfWidthL: 122, halfWidthR: 122 },
    ],
    checkpointCount: 8,
    boostFractions: [0.07, 0.34, 0.62, 0.92],
    rampFractions: [0.48, 0.80],
    drawbridgeFrac: 0.125,
    karussellZones: [{ startFrac: 0.25, endFrac: 0.35, side: 1, width: 52 }],
    shortcutDefs: [
      {
        entryFrac: 0.69,
        exitFrac: 0.83,
        midX: 880,
        midY: 1450,
        halfWidth: 54,
        label: 'CANYON CUT!',
      },
    ],
    waterFordFracs: [0.57],
    repairBayDefs: [{ frac: 0.43, side: 1 }],
    pickupDefs: [
      { frac: 0.06, laneOffset: 38, pool: ['nitro', 'emp_pulse', 'ripsaw'] },
      { frac: 0.21, laneOffset: -36 },
      { frac: 0.33, laneOffset: 40, pool: ['oil_slick', 'caltrops', 'mine'] },
      { frac: 0.49, laneOffset: 0, pool: ['emp_pulse', 'track_missile', 'orbit_missiles'] },
      { frac: 0.60, laneOffset: -34, pool: ['emp_pulse', 'nitro', 'repair'] },
      { frac: 0.75, laneOffset: 36 },
      { frac: 0.89, laneOffset: -28, pool: ['nitro', 'ripsaw', 'track_missile'] },
    ],
    debrisDefs: [],
    propDefs: [
      { frac: 0.055, laneOffset: -38, kind: 'fuel_barrel' },
      { frac: 0.22, laneOffset: 44, kind: 'hydrant' },
      { frac: 0.36, laneOffset: -34, kind: 'fuel_barrel' },
      { frac: 0.37, laneOffset: -20, kind: 'fuel_barrel' },
      { frac: 0.64, laneOffset: 38, kind: 'fuel_barrel' },
      { frac: 0.86, laneOffset: -38, kind: 'hydrant' },
    ],
    scenerySeed: 808,
    theme: {
      ground: '#1a2a33',
      groundAccent: '#223845',
      shoulder: '#6e5a47',
      asphalt: '#2c333f',
      asphaltLine: '#7a8ca3',
      kerbA: '#00d4ff',
      kerbB: '#f8fafc',
      barrier: '#9fb4c7',
    },
  }),

  // INFERNO FIGURE-8 WITH EXPLOSIVE CENTRAL PLAZA & 4 INTERSECTION JUMP RAMPS!
  crossroads_brawl: buildTrack({
    id: 'crossroads_brawl',
    name: 'Inferno Crossroads',
    subtitle: 'High-speed Figure-8 with explosive Fuel Plaza, 4 jumps & dual banked bowls',
    worldWidth: 3200,
    worldHeight: 2200,
    roadHalfWidth: 124,
    shoulderWidth: 40,
    controlPoints: [
      { x: 1600, y: 1100, halfWidthL: 154, halfWidthR: 154 },
      { x: 2140, y: 580, halfWidthL: 112, halfWidthR: 124 },
      { x: 2780, y: 640, halfWidthL: 108, halfWidthR: 124 },
      { x: 2800, y: 1540, halfWidthL: 108, halfWidthR: 124 },
      { x: 2160, y: 1680, halfWidthL: 116, halfWidthR: 116 },
      { x: 1600, y: 1100, halfWidthL: 154, halfWidthR: 154 },
      { x: 1060, y: 580, halfWidthL: 112, halfWidthR: 124 },
      { x: 420, y: 640, halfWidthL: 108, halfWidthR: 124 },
      { x: 400, y: 1540, halfWidthL: 108, halfWidthR: 124 },
      { x: 1040, y: 1680, halfWidthL: 116, halfWidthR: 116 },
    ],
    checkpointCount: 8,
    boostFractions: [0.07, 0.31, 0.57, 0.81],
    rampFractions: [0.19, 0.45, 0.69, 0.95],
    karussellZones: [
      { startFrac: 0.21, endFrac: 0.33, side: 1, width: 50 },
      { startFrac: 0.71, endFrac: 0.83, side: -1, width: 50 },
    ],
    repairBayDefs: [{ frac: 0.39, side: 1 }],
    pickupDefs: [
      { frac: 0.0, laneOffset: 0, pool: ['emp_pulse', 'ripsaw', 'orbit_missiles', 'oil_slick'] },
      { frac: 0.12, laneOffset: -36 },
      { frac: 0.24, laneOffset: 36, pool: ['caltrops', 'oil_slick', 'mine', 'nitro'] },
      { frac: 0.38, laneOffset: -32 },
      { frac: 0.62, laneOffset: -36 },
      { frac: 0.74, laneOffset: 36, pool: ['ripsaw', 'track_missile', 'emp_pulse', 'nitro'] },
      { frac: 0.88, laneOffset: -32, pool: ['repair', 'orbit_missiles', 'caltrops'] },
    ],
    debrisDefs: [],
    propDefs: [
      { frac: 0.04, laneOffset: 54, kind: 'fuel_barrel' },
      { frac: 0.048, laneOffset: 66, kind: 'fuel_barrel' },
      { frac: 0.28, laneOffset: 44, kind: 'hydrant' },
      { frac: 0.48, laneOffset: -54, kind: 'fuel_barrel' },
      { frac: 0.54, laneOffset: -54, kind: 'fuel_barrel' },
      { frac: 0.78, laneOffset: -44, kind: 'hydrant' },
    ],
    scenerySeed: 666,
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
    name: 'Thunderdome Arena',
    subtitle: 'Rooftop battle stadium built for Sumo, Bomb Tag, Crown Heist & Boss Raids',
    worldWidth: 2200,
    worldHeight: 2200,
    roadHalfWidth: 160,
    shoulderWidth: 40,
    isArena: true,
    arenaCenter: { x: 1100, y: 1100 },
    arenaBaseRadius: 640,
    controlPoints: [
      { x: 1100, y: 660 },
      { x: 1410, y: 790 },
      { x: 1540, y: 1100 },
      { x: 1410, y: 1410 },
      { x: 1100, y: 1540 },
      { x: 790, y: 1410 },
      { x: 660, y: 1100 },
      { x: 790, y: 790 },
    ],
    checkpointCount: 4,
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
    debrisDefs: [],
    propDefs: [
      { frac: 0.125, laneOffset: -140, kind: 'fuel_barrel' },
      { frac: 0.375, laneOffset: -140, kind: 'hydrant' },
      { frac: 0.625, laneOffset: -140, kind: 'fuel_barrel' },
      { frac: 0.875, laneOffset: -140, kind: 'hydrant' },
    ],
    scenerySeed: 999,
    theme: {
      ground: '#121624',
      groundAccent: '#1c2338',
      shoulder: '#3a4259',
      asphalt: '#252b3d',
      asphaltLine: '#5c6c8a',
      kerbA: '#ff3b30',
      kerbB: '#ffd60a',
      barrier: '#8898b3',
    },
  }),

  slag_foundry: buildTrack({
    id: 'slag_foundry',
    name: 'Slag Foundry',
    subtitle: 'Steel mill hairpins, a swinging wrecking ball, conveyor belts and molten slag',
    worldWidth: 3200,
    worldHeight: 2200,
    roadHalfWidth: 102,
    shoulderWidth: 32,
    controlPoints: [
      { x: 840, y: 360, halfWidthL: 112, halfWidthR: 112 },
      { x: 1750, y: 360 },
      { x: 2500, y: 360 },
      { x: 2820, y: 640, halfWidthL: 94, halfWidthR: 94 },
      { x: 2770, y: 1080 },
      { x: 2220, y: 1170, halfWidthL: 92, halfWidthR: 92 },
      { x: 2400, y: 1540 },
      { x: 2570, y: 1810, halfWidthL: 94, halfWidthR: 94 },
      { x: 2070, y: 1880 },
      { x: 1050, y: 1880 },
      { x: 430, y: 1770 },
      { x: 440, y: 1330, halfWidthL: 96, halfWidthR: 96 },
      { x: 1060, y: 1230 },
      { x: 1120, y: 890, halfWidthL: 92, halfWidthR: 92 },
      { x: 460, y: 750 },
      { x: 400, y: 440 },
      { x: 570, y: 360, halfWidthL: 108, halfWidthR: 108 },
    ],
    checkpointCount: 8,
    foundry: { slagDist: 940, pendulumFrac: 0.275, conveyorFrac: 0.55 },
    boostFractions: [0.048, 0.35, 0.61, 0.88],
    rampFractions: [0.41, 0.765],
    repairBayDefs: [{ frac: 0.64, side: -1 }],
    pickupDefs: [
      { frac: 0.16, laneOffset: -28, pool: ['nitro', 'ripsaw', 'emp_pulse'] },
      { frac: 0.24, laneOffset: 26 },
      { frac: 0.33, laneOffset: -35 },
      { frac: 0.48, laneOffset: 30, pool: ['repair', 'nitro'] },
      { frac: 0.59, laneOffset: -28 },
      { frac: 0.72, laneOffset: 32 },
      { frac: 0.84, laneOffset: -34 },
      { frac: 0.95, laneOffset: 30, pool: ['mine', 'track_missile', 'repair'] },
    ],
    debrisDefs: [],
    propDefs: [
      { frac: 0.205, laneOffset: -58, kind: 'fuel_barrel' },
      { frac: 0.315, laneOffset: 54, kind: 'hydrant' },
      { frac: 0.46, laneOffset: -57, kind: 'fuel_barrel' },
      { frac: 0.675, laneOffset: 56, kind: 'fuel_barrel' },
      { frac: 0.81, laneOffset: -55, kind: 'hydrant' },
      { frac: 0.922, laneOffset: 60, kind: 'fuel_barrel' },
    ],
    scenerySeed: 913,
    theme: {
      ground: '#241e20', groundAccent: '#432b23', shoulder: '#694331',
      asphalt: '#34353a', asphaltLine: '#99897a', kerbA: '#ffad24',
      kerbB: '#211e21', barrier: '#a16a46',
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
