import { PickupKind, TrackId } from './types.js';

export interface Vec2 {
  x: number;
  y: number;
}

export interface SplineSample {
  index: number;
  x: number;
  y: number;
  tx: number; // unit forward tangent
  ty: number;
  nx: number; // unit right normal
  ny: number;
  dist: number; // cumulative arc length from start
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

export interface TrackDefinition {
  id: TrackId;
  name: string;
  subtitle: string;
  worldWidth: number;
  worldHeight: number;
  roadHalfWidth: number;
  shoulderWidth: number; // gravel run-off before wall barrier
  totalLength: number;
  samples: SplineSample[];
  checkpoints: CheckpointDef[];
  boostPads: BoostPadDef[];
  jumpRamps: JumpRampDef[];
  pickupPads: PickupPadDef[];
  debrisSpawns: DebrisSpawnDef[];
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
  roadHalfWidth: number;
  barrierDist: number;
  isOnRoad: boolean;
  isOutsideBarrier: boolean;
  nearestSample: SplineSample;
  pushX: number; // unit vector pointing back toward track centerline
  pushY: number;
}

function catmullRom(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x:
      0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y:
      0.5 *
      (2 * p1.y +
        (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

function buildClosedSpline(controlPoints: Vec2[], subdivisionsPerSeg = 18): {
  samples: SplineSample[];
  totalLength: number;
} {
  const raw: Vec2[] = [];
  const n = controlPoints.length;
  for (let i = 0; i < n; i++) {
    const p0 = controlPoints[(i - 1 + n) % n];
    const p1 = controlPoints[i];
    const p2 = controlPoints[(i + 1) % n];
    const p3 = controlPoints[(i + 2) % n];
    for (let s = 0; s < subdivisionsPerSeg; s++) {
      raw.push(catmullRom(p0, p1, p2, p3, s / subdivisionsPerSeg));
    }
  }

  const count = raw.length;
  const samples: SplineSample[] = [];
  let totalLength = 0;

  for (let i = 0; i < count; i++) {
    const curr = raw[i];
    const prev = raw[(i - 1 + count) % count];
    const next = raw[(i + 1) % count];
    if (i > 0) {
      totalLength += Math.hypot(curr.x - prev.x, curr.y - prev.y);
    }
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len;
    const ty = dy / len;
    samples.push({
      index: i,
      x: curr.x,
      y: curr.y,
      tx,
      ty,
      nx: -ty,
      ny: tx,
      dist: totalLength,
    });
  }

  // Add closing segment distance
  const last = raw[count - 1];
  const first = raw[0];
  totalLength += Math.hypot(first.x - last.x, first.y - last.y);

  return { samples, totalLength };
}

export function sampleSplineAtDistance(track: TrackDefinition, rawDist: number): SplineSample {
  const total = track.totalLength;
  const d = ((rawDist % total) + total) % total;
  const samples = track.samples;
  // Binary search by cumulative dist
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (samples[mid].dist <= d) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  const s0 = samples[lo];
  const nextIdx = (lo + 1) % samples.length;
  const s1 = samples[nextIdx];
  const segLen =
    nextIdx === 0 ? Math.max(1, total - s0.dist) : Math.max(1, s1.dist - s0.dist);
  const t = Math.max(0, Math.min(1, (d - s0.dist) / segLen));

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
  };
}

export function queryTrackPoint(track: TrackDefinition, x: number, y: number): TrackQueryResult {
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

  // Refine along adjacent segments for smooth wall normals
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
  const barrierDist = track.roadHalfWidth + track.shoulderWidth;
  const toCenterX = projX - x;
  const toCenterY = projY - y;
  const toLen = Math.hypot(toCenterX, toCenterY) || 1;

  return {
    distFromCenter,
    roadHalfWidth: track.roadHalfWidth,
    barrierDist,
    isOnRoad: distFromCenter <= track.roadHalfWidth,
    isOutsideBarrier: distFromCenter > barrierDist,
    nearestSample: bestSample,
    pushX: toCenterX / toLen,
    pushY: toCenterY / toLen,
  };
}

/**
 * Find the nearest spline distance near a hint distance (keeps track continuity at figure-8 crossroads).
 */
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

function buildTrack(opts: {
  id: TrackId;
  name: string;
  subtitle: string;
  worldWidth: number;
  worldHeight: number;
  roadHalfWidth: number;
  shoulderWidth: number;
  controlPoints: Vec2[];
  checkpointCount: number;
  boostFractions: number[];
  rampFractions: number[];
  pickupDefs: { frac: number; laneOffset: number; pool?: PickupKind[] }[];
  debrisDefs: { frac: number; laneOffset: number }[];
  theme: TrackDefinition['theme'];
}): TrackDefinition {
  const { samples, totalLength } = buildClosedSpline(opts.controlPoints, 20);
  const tempTrack: TrackDefinition = {
    id: opts.id,
    name: opts.name,
    subtitle: opts.subtitle,
    worldWidth: opts.worldWidth,
    worldHeight: opts.worldHeight,
    roadHalfWidth: opts.roadHalfWidth,
    shoulderWidth: opts.shoulderWidth,
    totalLength,
    samples,
    checkpoints: [],
    boostPads: [],
    jumpRamps: [],
    pickupPads: [],
    debrisSpawns: [],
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
      halfWidth: opts.roadHalfWidth + opts.shoulderWidth * 0.65,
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
      launchScale: 0.56,
    };
  });

  const defaultPool: PickupKind[] = [
    'track_missile',
    'mine',
    'orbit_missiles',
    'repair',
    'nitro',
  ];

  tempTrack.pickupPads = opts.pickupDefs.map((p, idx) => {
    const s = sampleSplineAtDistance(tempTrack, p.frac * totalLength);
    return {
      id: idx + 1,
      x: s.x + s.nx * p.laneOffset,
      y: s.y + s.ny * p.laneOffset,
      preferredPool: p.pool ?? defaultPool,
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

  return tempTrack;
}

export const TRACKS: Record<TrackId, TrackDefinition> = {
  amiga_circuit: buildTrack({
    id: 'amiga_circuit',
    name: 'Turbo Circuit',
    subtitle: 'Super Cars sweeping corners, jump ramp & drifting hairpins',
    worldWidth: 3200,
    worldHeight: 2200,
    roadHalfWidth: 128,
    shoulderWidth: 48,
    controlPoints: [
      { x: 960, y: 420 },
      { x: 1620, y: 380 },
      { x: 2360, y: 420 },
      { x: 2740, y: 760 },
      { x: 2560, y: 1220 },
      { x: 2040, y: 1140 },
      { x: 1860, y: 1580 },
      { x: 2320, y: 1840 },
      { x: 1460, y: 1880 },
      { x: 640, y: 1760 },
      { x: 420, y: 1320 },
      { x: 860, y: 1020 },
      { x: 460, y: 640 },
    ],
    checkpointCount: 8,
    boostFractions: [0.08, 0.34, 0.64, 0.91],
    rampFractions: [0.16, 0.72],
    pickupDefs: [
      { frac: 0.05, laneOffset: -40 },
      { frac: 0.13, laneOffset: 42, pool: ['track_missile', 'orbit_missiles', 'nitro'] },
      { frac: 0.25, laneOffset: 0 },
      { frac: 0.36, laneOffset: -45, pool: ['mine', 'repair', 'track_missile'] },
      { frac: 0.48, laneOffset: 38 },
      { frac: 0.59, laneOffset: -36, pool: ['orbit_missiles', 'mine', 'nitro'] },
      { frac: 0.69, laneOffset: 42 },
      { frac: 0.80, laneOffset: -32, pool: ['repair', 'track_missile', 'mine'] },
      { frac: 0.88, laneOffset: 36 },
      { frac: 0.96, laneOffset: 0, pool: ['nitro', 'orbit_missiles', 'repair'] },
    ],
    debrisDefs: [
      { frac: 0.11, laneOffset: 98 },
      { frac: 0.22, laneOffset: -94 },
      { frac: 0.31, laneOffset: 102 },
      { frac: 0.44, laneOffset: -96 },
      { frac: 0.56, laneOffset: 92 },
      { frac: 0.67, laneOffset: -102 },
      { frac: 0.78, laneOffset: 96 },
      { frac: 0.90, laneOffset: -98 },
    ],
    theme: {
      ground: '#17231b',
      groundAccent: '#1e2e23',
      shoulder: '#4b4036',
      asphalt: '#282c34',
      asphaltLine: '#5c6370',
      kerbA: '#e63946',
      kerbB: '#f1faee',
      barrier: '#8b95a5',
    },
  }),

  crossroads_brawl: buildTrack({
    id: 'crossroads_brawl',
    name: 'Death Crossroads',
    subtitle: 'Death Rally figure-8 arena with a chaotic center intersection',
    worldWidth: 3200,
    worldHeight: 2200,
    roadHalfWidth: 130,
    shoulderWidth: 48,
    controlPoints: [
      { x: 1600, y: 1100 }, // Center crossroads going NE
      { x: 2120, y: 640 },
      { x: 2720, y: 660 },
      { x: 2780, y: 1480 },
      { x: 2160, y: 1640 },
      { x: 1600, y: 1100 }, // Center crossroads going NW
      { x: 1060, y: 640 },
      { x: 460, y: 680 },
      { x: 420, y: 1500 },
      { x: 1040, y: 1640 },
    ],
    checkpointCount: 8,
    boostFractions: [0.06, 0.31, 0.56, 0.81],
    rampFractions: [0.19, 0.69],
    pickupDefs: [
      { frac: 0.0, laneOffset: 0, pool: ['orbit_missiles', 'track_missile', 'repair'] },
      { frac: 0.11, laneOffset: -42 },
      { frac: 0.23, laneOffset: 40, pool: ['mine', 'nitro', 'track_missile'] },
      { frac: 0.36, laneOffset: -36 },
      { frac: 0.45, laneOffset: 38, pool: ['repair', 'orbit_missiles', 'mine'] },
      { frac: 0.61, laneOffset: -40 },
      { frac: 0.73, laneOffset: 42, pool: ['track_missile', 'nitro', 'mine'] },
      { frac: 0.86, laneOffset: -34 },
      { frac: 0.94, laneOffset: 36, pool: ['repair', 'orbit_missiles', 'nitro'] },
    ],
    debrisDefs: [
      { frac: 0.08, laneOffset: 96 },
      { frac: 0.18, laneOffset: -98 },
      { frac: 0.29, laneOffset: 94 },
      { frac: 0.41, laneOffset: -92 },
      { frac: 0.58, laneOffset: 98 },
      { frac: 0.68, laneOffset: -96 },
      { frac: 0.79, laneOffset: 94 },
      { frac: 0.91, laneOffset: -94 },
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
};

export const TRACK_LIST: TrackDefinition[] = Object.values(TRACKS);

export function getSpawnTransform(
  track: TrackDefinition,
  slotIndex: number
): { x: number; y: number; angle: number; splineDist: number } {
  const row = Math.floor(slotIndex / 2);
  const col = slotIndex % 2 === 0 ? -1 : 1;
  // Tight 2x3 starting pack right behind start/finish so every car launches together!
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
