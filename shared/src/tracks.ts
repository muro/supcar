import { PickupKind, PropKind, TrackId } from './types.js';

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
  racingOffset: number; // optimal racing line lateral offset along normal
  racingX: number;
  racingY: number;
  targetSpeed: number;
  isBrakingZone: boolean;
  brakeMarker: 0 | 1 | 2 | 3; // 3..2..1 asphalt braking distance bars
  bankSide: -1 | 0 | 1; // Karussell banked concrete groove side (-1 left, +1 right)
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

export interface TrainCrossingDef {
  x: number;
  y: number;
  railAngle: number; // direction train travels
  roadAngle: number; // road direction across rails
  roadHalfWidth: number;
  periodSec: number;
  warningSec: number;
  passSec: number;
  trainLength: number;
  trainWidth: number;
  flatcarStartFrac: number; // fraction along train (0=nose, 1=tail) of drive-over flatcar ramp
  flatcarEndFrac: number;
  sideJumpRamp: JumpRampDef;
}

export interface TrainCrossingEval {
  phase: 'clear' | 'warning' | 'passing';
  warningProgress: number; // 0..1 during warning
  gateClosedRatio: number; // 0..1
  trainCenterOffset: number; // distance along railAngle from crossing center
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
  angle: number; // road forward angle
  gapLength: number; // length of chasm along road
  mainWidth: number; // width of drawbridge deck
  periodSec: number;
  warningSec: number;
  openSec: number;
  bypassRamp: JumpRampDef;
  bypassOffsetY: number; // lateral offset of the side stunt lane (+right or -left)
  bypassWidth: number;
  waterSpanWidth: number;
}

export interface DrawbridgeEval {
  phase: 'closed' | 'warning' | 'rising' | 'open' | 'lowering';
  openRatio: number; // 0 = flat closed, 1 = fully raised open gap
  warningFlash: boolean;
  gapDeadly: boolean; // true when openRatio > 0.55 on main lane
  deckRampActive: boolean; // true when rising (0.15..0.55), acts as a launch ramp!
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
  signedLateral: number; // negative = left of centerline, positive = right of centerline
  roadHalfWidth: number;
  barrierDist: number;
  isOnRoad: boolean;
  isOutsideBarrier: boolean;
  nearestSample: SplineSample;
  pushX: number; // unit vector pointing back toward track centerline
  pushY: number;
}

/**
 * Deterministic Freight Train evaluation from match time (0 bytes/tick network overhead).
 */
export function evaluateTrainCrossing(def: TrainCrossingDef, time: number): TrainCrossingEval {
  const cycle = ((time % def.periodSec) + def.periodSec) % def.periodSec;
  const passStart = def.warningSec;
  const passEnd = def.warningSec + def.passSec;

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
    warningProgress = cycle / Math.max(0.01, def.warningSec);
    gateClosedRatio = Math.min(1, Math.max(0, (warningProgress - 0.35) / 0.5));
  } else if (cycle < passEnd) {
    phase = 'passing';
    active = true;
    gateClosedRatio = 1;
    const u = (cycle - passStart) / Math.max(0.01, def.passSec);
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

/**
 * Deterministic Opening Drawbridge evaluation from match time (0 bytes/tick network overhead).
 */
export function evaluateDrawbridge(def: DrawbridgeDef, time: number): DrawbridgeEval {
  const cycle = ((time % def.periodSec) + def.periodSec) % def.periodSec;
  const riseSec = 1.1;
  const lowerSec = 1.1;

  const warnEnd = def.warningSec;
  const riseEnd = warnEnd + riseSec;
  const openEnd = riseEnd + def.openSec;
  const lowerEnd = openEnd + lowerSec;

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

/**
 * Centripetal Catmull-Rom (alpha = 0.5) via Barry-Goldman algorithm.
 * Mathematically guaranteed free of cusps and self-intersections within each segment.
 */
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
  karussellZones: { startFrac: number; endFrac: number; side: -1 | 1; width: number }[] = []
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

  // Resample at exact uniform arc-length intervals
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

  // Build samples with tangents, normals, and signed Menger curvature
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

    // Signed Menger curvature
    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const v3x = next.x - prev.x;
    const v3y = next.y - prev.y;
    const cross = v1x * v2y - v1y * v2x;
    const denom = Math.max(1e-5, Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) * Math.hypot(v3x, v3y));
    const curvature = (2 * cross) / denom;

    // Clamp halfWidths against offset-curve self-intersection on tight bends
    let wL = curr.halfWidthL;
    let wR = curr.halfWidthR;
    if (curvature > 0.002) {
      wR = Math.min(wR, Math.max(76, 0.86 / curvature - 8));
    } else if (curvature < -0.002) {
      wL = Math.min(wL, Math.max(76, 0.86 / -curvature - 8));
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

  // Gauss-Seidel Minimum-Curvature Optimal Racing Line Solver (<2ms)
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

  // Friction-circle velocity profile & braking zone markers
  const vMaxCruise = 350;
  const aLatMax = 520; // tuned to SUPCAR arcade cornering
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

  // Backward braking pass (2 loops around closed circuit)
  for (let pass = 0; pass < 2; pass++) {
    for (let i = count - 1; i >= 0; i--) {
      const curr = samples[i];
      const next = samples[(i + 1) % count];
      const maxBeforeBrake = Math.sqrt(next.targetSpeed * next.targetSpeed + 2 * aBrake * sampleStep);
      if (curr.targetSpeed > maxBeforeBrake) {
        curr.targetSpeed = maxBeforeBrake;
      }
    }
  }

  // Identify heavy braking zones & stamp 3-2-1 distance markers
  for (let i = 0; i < count; i++) {
    const curr = samples[i];
    const ahead = samples[(i + 4) % count];
    if (curr.targetSpeed - ahead.targetSpeed > 42) {
      curr.isBrakingZone = true;
    }
  }
  for (let i = 0; i < count; i++) {
    const curr = samples[i];
    const prev = samples[(i - 1 + count) % count];
    if (curr.isBrakingZone && !prev.isBrakingZone) {
      // Entry of a heavy braking zone! Stamp 1, 2, 3 bars leading into it.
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

  // O(1) lookup thanks to uniform arc-length resampling!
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

export function queryTrackPoint(track: TrackDefinition, x: number, y: number): TrackQueryResult {
  // Arena mode uses circular arena containment!
  if (track.isArena && track.arenaCenter && track.arenaBaseRadius) {
    const dx = x - track.arenaCenter.x;
    const dy = y - track.arenaCenter.y;
    const distFromCenter = Math.hypot(dx, dy);
    const inv = distFromCenter > 1e-4 ? 1 / distFromCenter : 1;
    const pushX = distFromCenter > 1e-4 ? -dx * inv : 0;
    const pushY = distFromCenter > 1e-4 ? -dy * inv : -1;
    const roadRadius = track.arenaBaseRadius - 42;
    const barrierDist = track.arenaBaseRadius;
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
  searchWindow = 420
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
      bestDist = s.dist;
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
  controlPoints: TrackControlPoint[];
  checkpointCount: number;
  boostFractions: number[];
  rampFractions: number[];
  pickupDefs: { frac: number; laneOffset: number; pool?: PickupKind[] }[];
  debrisDefs: { frac: number; laneOffset: number }[];
  propDefs?: { frac: number; laneOffset: number; kind: PropKind }[];
  repairBayDefs?: { frac: number; side: -1 | 1 }[];
  karussellZones?: { startFrac: number; endFrac: number; side: -1 | 1; width: number }[];
  trainFrac?: number;
  drawbridgeFrac?: number;
  theme: TrackDefinition['theme'];
}): TrackDefinition {
  const { samples, totalLength, sampleStep } = buildCentripetalUniformSpline(
    opts.controlPoints,
    opts.roadHalfWidth,
    opts.shoulderWidth,
    20,
    opts.karussellZones ?? []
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
    samples,
    checkpoints: [],
    boostPads: [],
    jumpRamps: [],
    pickupPads: [],
    debrisSpawns: [],
    propSpawns: [],
    repairBays: [],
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
      length: 105,
      width: 58,
    };
  });

  tempTrack.jumpRamps = opts.rampFractions.map((frac, idx) => {
    const s = sampleSplineAtDistance(tempTrack, frac * totalLength);
    return {
      id: idx + 1,
      x: s.x,
      y: s.y,
      angle: Math.atan2(s.ty, s.tx),
      length: 92,
      width: 96,
      launchScale: 0.58,
    };
  });

  tempTrack.pickupPads = opts.pickupDefs.map((p, idx) => {
    const s = sampleSplineAtDistance(tempTrack, p.frac * totalLength);
    return {
      id: idx + 1,
      x: s.x + s.nx * p.laneOffset,
      y: s.y + s.ny * p.laneOffset,
      preferredPool: p.pool ?? DEFAULT_WEAPON_POOL,
    };
  });

  tempTrack.debrisSpawns = opts.debrisDefs.map((d, idx) => {
    const s = sampleSplineAtDistance(tempTrack, d.frac * totalLength);
    return {
      id: idx + 1,
      x: s.x + s.nx * d.laneOffset,
      y: s.y + s.ny * d.laneOffset,
      angle: Math.atan2(s.ty, s.tx) + idx * 0.9,
    };
  });

  tempTrack.propSpawns = (opts.propDefs ?? []).map((p, idx) => {
    const s = sampleSplineAtDistance(tempTrack, p.frac * totalLength);
    const radius = p.kind === 'shortcut_barrier' ? 24 : 15;
    const hp = p.kind === 'shortcut_barrier' ? 55 : 14;
    return {
      id: idx + 1,
      kind: p.kind,
      x: s.x + s.nx * p.laneOffset,
      y: s.y + s.ny * p.laneOffset,
      angle: Math.atan2(s.ty, s.tx),
      radius,
      hp,
    };
  });

  tempTrack.repairBays = (opts.repairBayDefs ?? []).map((rb, idx) => {
    const s = sampleSplineAtDistance(tempTrack, rb.frac * totalLength);
    const edge = rb.side > 0 ? s.halfWidthR + 18 : -(s.halfWidthL + 18);
    return {
      id: idx + 1,
      x: s.x + s.nx * edge,
      y: s.y + s.ny * edge,
      angle: Math.atan2(s.ty, s.tx),
      length: 120,
      width: 44,
    };
  });

  if (typeof opts.trainFrac === 'number') {
    const s = sampleSplineAtDistance(tempTrack, opts.trainFrac * totalLength);
    const roadAngle = Math.atan2(s.ty, s.tx);
    const railAngle = roadAngle + Math.PI * 0.5;
    // Place a risky narrow side-jump ramp just before the crossing on the outer lane!
    const preS = sampleSplineAtDistance(tempTrack, opts.trainFrac * totalLength - 95);
    const sideOffset = preS.halfWidthR - 22;
    tempTrack.trainCrossing = {
      x: s.x,
      y: s.y,
      railAngle,
      roadAngle,
      roadHalfWidth: Math.max(s.halfWidthL, s.halfWidthR),
      periodSec: 20,
      warningSec: 3.5,
      passSec: 4.8,
      trainLength: 620,
      trainWidth: 52,
      flatcarStartFrac: 0.44,
      flatcarEndFrac: 0.62,
      sideJumpRamp: {
        id: 901,
        x: preS.x + preS.nx * sideOffset,
        y: preS.y + preS.ny * sideOffset,
        angle: Math.atan2(preS.ty, preS.tx),
        length: 76,
        width: 56,
        launchScale: 0.72,
      },
    };
  }

  if (typeof opts.drawbridgeFrac === 'number') {
    const s = sampleSplineAtDistance(tempTrack, opts.drawbridgeFrac * totalLength);
    const angle = Math.atan2(s.ty, s.tx);
    const preS = sampleSplineAtDistance(tempTrack, opts.drawbridgeFrac * totalLength - 96);
    const bypassOffsetY = s.halfWidthR - 24;
    tempTrack.drawbridge = {
      x: s.x,
      y: s.y,
      angle,
      gapLength: 148,
      mainWidth: s.halfWidthL + s.halfWidthR - 64,
      periodSec: 18,
      warningSec: 2.6,
      openSec: 3.6,
      bypassOffsetY,
      bypassWidth: 64, // Generous >= 1.8x car width for phone/iPad touch!
      waterSpanWidth: s.halfWidthL + s.halfWidthR + 180,
      bypassRamp: {
        id: 902,
        x: preS.x + preS.nx * bypassOffsetY,
        y: preS.y + preS.ny * bypassOffsetY,
        angle: Math.atan2(preS.ty, preS.tx),
        length: 84,
        width: 64,
        launchScale: 0.78,
      },
    };
  }

  return tempTrack;
}

export const TRACKS: Record<TrackId, TrackDefinition> = {
  amiga_circuit: buildTrack({
    id: 'amiga_circuit',
    name: 'Iron Crossing',
    subtitle: 'Freight train crossing, Karussell banked bowl, Esses & pit bay',
    worldWidth: 3200,
    worldHeight: 2200,
    roadHalfWidth: 124,
    shoulderWidth: 46,
    controlPoints: [
      { x: 960, y: 400, halfWidthL: 145, halfWidthR: 145 }, // Wide main straight
      { x: 1620, y: 380, halfWidthL: 148, halfWidthR: 148 }, // Freight train crossing straight
      { x: 2360, y: 420, halfWidthL: 136, halfWidthR: 152 }, // Wide braking entry
      { x: 2740, y: 780, halfWidthL: 112, halfWidthR: 112 }, // Karussell outer sweeper
      { x: 2560, y: 1220, halfWidthL: 112, halfWidthR: 128 },
      { x: 2040, y: 1160, halfWidthL: 92, halfWidthR: 92 }, // Accordion canyon pinch!
      { x: 1860, y: 1580, halfWidthL: 108, halfWidthR: 120 }, // Suzuka S-curve
      { x: 2300, y: 1840, halfWidthL: 124, halfWidthR: 136 }, // Hairpin
      { x: 1460, y: 1880, halfWidthL: 142, halfWidthR: 134 }, // Fast back straight
      { x: 660, y: 1760, halfWidthL: 126, halfWidthR: 140 },
      { x: 420, y: 1320, halfWidthL: 106, halfWidthR: 106 }, // Tight canyon bend
      { x: 860, y: 1020, halfWidthL: 96, halfWidthR: 116 }, // Destructible chicane apex
      { x: 460, y: 640, halfWidthL: 132, halfWidthR: 132 },
    ],
    checkpointCount: 8,
    boostFractions: [0.04, 0.34, 0.64, 0.92],
    rampFractions: [0.22, 0.72],
    trainFrac: 0.11,
    karussellZones: [{ startFrac: 0.25, endFrac: 0.35, side: 1, width: 46 }],
    repairBayDefs: [{ frac: 0.56, side: 1 }],
    pickupDefs: [
      { frac: 0.05, laneOffset: -42 },
      { frac: 0.16, laneOffset: 42, pool: ['track_missile', 'ripsaw', 'nitro', 'emp_pulse'] },
      { frac: 0.26, laneOffset: 0 },
      { frac: 0.37, laneOffset: -42, pool: ['mine', 'caltrops', 'oil_slick', 'repair'] },
      { frac: 0.48, laneOffset: 38 },
      { frac: 0.59, laneOffset: -36, pool: ['orbit_missiles', 'emp_pulse', 'nitro', 'ripsaw'] },
      { frac: 0.69, laneOffset: 42 },
      { frac: 0.80, laneOffset: -32, pool: ['repair', 'track_missile', 'caltrops', 'oil_slick'] },
      { frac: 0.89, laneOffset: 36 },
      { frac: 0.96, laneOffset: 0, pool: ['nitro', 'orbit_missiles', 'emp_pulse', 'repair'] },
    ],
    debrisDefs: [
      { frac: 0.20, laneOffset: -90 },
      { frac: 0.44, laneOffset: -84 },
      { frac: 0.67, laneOffset: -94 },
      { frac: 0.90, laneOffset: -90 },
    ],
    propDefs: [
      { frac: 0.28, laneOffset: -72, kind: 'fuel_barrel' },
      { frac: 0.295, laneOffset: -64, kind: 'fuel_barrel' },
      { frac: 0.41, laneOffset: 58, kind: 'hydrant' },
      { frac: 0.52, laneOffset: 66, kind: 'fuel_barrel' },
      { frac: 0.62, laneOffset: -74, kind: 'hydrant' },
      { frac: 0.77, laneOffset: 68, kind: 'fuel_barrel' },
      { frac: 0.85, laneOffset: -58, kind: 'shortcut_barrier' },
      { frac: 0.862, laneOffset: -58, kind: 'shortcut_barrier' },
    ],
    theme: {
      ground: '#16221b',
      groundAccent: '#1d2d23',
      shoulder: '#4b4036',
      asphalt: '#272c35',
      asphaltLine: '#5c6472',
      kerbA: '#e63946',
      kerbB: '#f1faee',
      barrier: '#8b95a5',
    },
  }),

  drawbridge_gorge: buildTrack({
    id: 'drawbridge_gorge',
    name: 'Drawbridge Gorge',
    subtitle: 'Opening drawbridge with stunt jump bypass, canyon pinches & coastal hairpins',
    worldWidth: 3200,
    worldHeight: 2200,
    roadHalfWidth: 126,
    shoulderWidth: 44,
    controlPoints: [
      { x: 760, y: 420, halfWidthL: 146, halfWidthR: 146 },
      { x: 1620, y: 420, halfWidthL: 150, halfWidthR: 150 }, // Drawbridge span!
      { x: 2480, y: 460, halfWidthL: 138, halfWidthR: 148 },
      { x: 2780, y: 920, halfWidthL: 110, halfWidthR: 126 }, // Coastal Karussell
      { x: 2540, y: 1560, halfWidthL: 118, halfWidthR: 132 },
      { x: 1940, y: 1840, halfWidthL: 134, halfWidthR: 134 },
      { x: 1480, y: 1420, halfWidthL: 92, halfWidthR: 92 }, // Gorge canyon pinch
      { x: 1040, y: 1820, halfWidthL: 126, halfWidthR: 138 },
      { x: 460, y: 1560, halfWidthL: 118, halfWidthR: 118 },
      { x: 420, y: 880, halfWidthL: 128, halfWidthR: 128 },
    ],
    checkpointCount: 8,
    boostFractions: [0.06, 0.38, 0.70, 0.93],
    rampFractions: [0.46, 0.82],
    drawbridgeFrac: 0.13,
    karussellZones: [{ startFrac: 0.28, endFrac: 0.40, side: 1, width: 46 }],
    repairBayDefs: [{ frac: 0.63, side: -1 }],
    pickupDefs: [
      { frac: 0.04, laneOffset: 38, pool: ['nitro', 'track_missile', 'emp_pulse', 'ripsaw'] },
      { frac: 0.20, laneOffset: -40 },
      { frac: 0.33, laneOffset: 44, pool: ['mine', 'caltrops', 'oil_slick', 'repair'] },
      { frac: 0.45, laneOffset: 0 },
      { frac: 0.56, laneOffset: -36, pool: ['ripsaw', 'orbit_missiles', 'emp_pulse', 'nitro'] },
      { frac: 0.68, laneOffset: 40 },
      { frac: 0.79, laneOffset: -38, pool: ['repair', 'oil_slick', 'caltrops', 'track_missile'] },
      { frac: 0.90, laneOffset: 36, pool: ['nitro', 'orbit_missiles', 'track_missile'] },
    ],
    debrisDefs: [
      { frac: 0.26, laneOffset: -94 },
      { frac: 0.52, laneOffset: 88 },
      { frac: 0.75, laneOffset: -90 },
    ],
    propDefs: [
      { frac: 0.24, laneOffset: 68, kind: 'hydrant' },
      { frac: 0.35, laneOffset: -64, kind: 'fuel_barrel' },
      { frac: 0.365, laneOffset: -58, kind: 'fuel_barrel' },
      { frac: 0.58, laneOffset: 54, kind: 'shortcut_barrier' },
      { frac: 0.592, laneOffset: 54, kind: 'shortcut_barrier' },
      { frac: 0.73, laneOffset: 64, kind: 'hydrant' },
      { frac: 0.86, laneOffset: -68, kind: 'fuel_barrel' },
    ],
    theme: {
      ground: '#13232c',
      groundAccent: '#18303d',
      shoulder: '#4b4742',
      asphalt: '#282d36',
      asphaltLine: '#637185',
      kerbA: '#00b4d8',
      kerbB: '#f1faee',
      barrier: '#90a4b8',
    },
  }),

  crossroads_brawl: buildTrack({
    id: 'crossroads_brawl',
    name: 'Death Crossroads',
    subtitle: 'Death Rally figure-8 arena with explosive center intersection',
    worldWidth: 3200,
    worldHeight: 2200,
    roadHalfWidth: 132,
    shoulderWidth: 46,
    controlPoints: [
      { x: 1600, y: 1100, halfWidthL: 152, halfWidthR: 152 }, // Wide brawl center NE
      { x: 2120, y: 620, halfWidthL: 122, halfWidthR: 130 },
      { x: 2740, y: 660, halfWidthL: 118, halfWidthR: 132 },
      { x: 2780, y: 1500, halfWidthL: 118, halfWidthR: 132 },
      { x: 2160, y: 1660, halfWidthL: 124, halfWidthR: 124 },
      { x: 1600, y: 1100, halfWidthL: 152, halfWidthR: 152 }, // Wide brawl center NW
      { x: 1060, y: 620, halfWidthL: 122, halfWidthR: 130 },
      { x: 460, y: 680, halfWidthL: 118, halfWidthR: 132 },
      { x: 420, y: 1500, halfWidthL: 118, halfWidthR: 132 },
      { x: 1040, y: 1660, halfWidthL: 124, halfWidthR: 124 },
    ],
    checkpointCount: 8,
    boostFractions: [0.06, 0.31, 0.56, 0.81],
    rampFractions: [0.19, 0.69],
    karussellZones: [
      { startFrac: 0.22, endFrac: 0.32, side: 1, width: 44 },
      { startFrac: 0.72, endFrac: 0.82, side: -1, width: 44 },
    ],
    repairBayDefs: [{ frac: 0.42, side: 1 }],
    pickupDefs: [
      { frac: 0.0, laneOffset: 0, pool: ['orbit_missiles', 'emp_pulse', 'ripsaw', 'repair'] },
      { frac: 0.11, laneOffset: -42 },
      { frac: 0.23, laneOffset: 40, pool: ['mine', 'caltrops', 'oil_slick', 'nitro'] },
      { frac: 0.36, laneOffset: -36 },
      { frac: 0.45, laneOffset: 38, pool: ['repair', 'orbit_missiles', 'emp_pulse', 'mine'] },
      { frac: 0.61, laneOffset: -40 },
      { frac: 0.73, laneOffset: 42, pool: ['track_missile', 'ripsaw', 'nitro', 'caltrops'] },
      { frac: 0.86, laneOffset: -34 },
      { frac: 0.94, laneOffset: 36, pool: ['repair', 'oil_slick', 'orbit_missiles', 'nitro'] },
    ],
    debrisDefs: [
      { frac: 0.18, laneOffset: -94 },
      { frac: 0.41, laneOffset: -90 },
      { frac: 0.68, laneOffset: -94 },
      { frac: 0.91, laneOffset: -90 },
    ],
    propDefs: [
      { frac: 0.04, laneOffset: 76, kind: 'fuel_barrel' },
      { frac: 0.29, laneOffset: 70, kind: 'hydrant' },
      { frac: 0.47, laneOffset: -74, kind: 'fuel_barrel' },
      { frac: 0.54, laneOffset: -76, kind: 'fuel_barrel' },
      { frac: 0.79, laneOffset: -70, kind: 'hydrant' },
    ],
    theme: {
      ground: '#261e19',
      groundAccent: '#332720',
      shoulder: '#594534',
      asphalt: '#2b2829',
      asphaltLine: '#6b635f',
      kerbA: '#ffb703',
      kerbB: '#1d1d1f',
      barrier: '#9c8c7e',
    },
  }),

  thunderdome_arena: buildTrack({
    id: 'thunderdome_arena',
    name: 'Thunderdome Arena',
    subtitle: 'Open rooftop combat arena built for Sumo, Bomb Tag, Crown & Boss Raids',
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
    theme: {
      ground: '#12151f',
      groundAccent: '#1b2030',
      shoulder: '#333a4f',
      asphalt: '#242938',
      asphaltLine: '#52607a',
      kerbA: '#ff3b30',
      kerbB: '#ffd60a',
      barrier: '#7c8ba3',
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
    // Ring of cars facing inward toward center of Thunderdome!
    const count = Math.max(2, totalSlots);
    const theta = (slotIndex / count) * Math.PI * 2 - Math.PI * 0.5;
    const spawnR = track.arenaBaseRadius * 0.62;
    const x = track.arenaCenter.x + Math.cos(theta) * spawnR;
    const y = track.arenaCenter.y + Math.sin(theta) * spawnR;
    return {
      x,
      y,
      angle: theta + Math.PI, // face inward!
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
