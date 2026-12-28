import { riverCenter, queryShortcutLane, queryTrackPoint, type ActiveWeather, type TrackDefinition } from '@supcar/shared';

export function woodland(track: TrackDefinition) {
  return track.landscape === 'sawmill' || track.landscape === 'steelworks' || track.landscape === 'alpine';
}

// Use the same footprint for the painted courtyard, model and non-WebGL fallback.
export function villaPlots(track: TrackDefinition) {
  if (track.id === 'drawbridge_gorge') return [[1280, 840, 500], [2480, 1040, 540]];
  if (track.id === 'crossroads_brawl') return [[578, 973, 482], [2560, 950, 545]];
  return [];
}

// The simulation decides when the weather changes. Only the visuals ease in and out.
export function rainAmount(previous: number | undefined, weather: ActiveWeather, dt: number) {
  const target = weather === 'rain' ? 1 : 0;
  if (previous === undefined) return target;
  return previous + Math.max(-dt * 0.55, Math.min(dt * 0.8, target - previous));
}

export function roadsidePlots(track: TrackDefinition) {
  const plots: { x: number; y: number; angle: number }[] = [];
  const villas = villaPlots(track);
  const interval = track.isArena ? 7 : track.landscape === 'orchard' ? 19 : 34;
  for (let i = 0; i < track.samples.length; i += interval + (i * 7 % 13)) {
    const p = track.samples[i];
    const side = track.isArena || i % 3 === 0 ? -1 : 1;
    const d = side * (track.isArena ? 328 : p.halfWidthL + p.shoulderL + 108 + 60 * Math.sin(i) ** 2);
    const x = p.x + d * p.nx, y = p.y + d * p.ny;
    const q = queryTrackPoint(track, x, y);
    if (q.distFromCenter < q.barrierDist + 90 || queryShortcutLane(track.shortcuts, x, y, 100)) continue;
    if (track.river && Math.abs(x - riverCenter(track.river, y)) < 200) continue;
    if (track.trainCrossing && Math.abs(track.trainCrossing.x - x) < 135) continue;
    if (villas.some(([vx, vy, size]) => Math.hypot(vx + size / 2 - x, vy + size / 2 - y) < size * 0.76)) continue;
    if (plots.some(o => Math.hypot(o.x - x, o.y - y) < 220)) continue;
    plots.push({ x, y, angle: track.landscape === 'orchard' ? -0.2 : Math.atan2(p.ty, p.tx) });
  }
  return plots;
}

export interface Planting {
  kind: 'villa' | 'pine' | 'cypress' | 'fir' | 'grass' | 'fern' | 'flowers';
  x: number;
  y: number;
  size: number;
  angle: number;
}

// One deterministic layout per course. No placement queries on the racing loop.
export function sceneryFor(track: TrackDefinition): Planting[] {
  const layout: Planting[] = [];
  let seed = 717;
  const rand = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
  const plots = villaPlots(track);
  for (const [left, top, width] of plots) {
    const scale = width / 540;
    layout.push({ kind: 'villa', x: left, y: top, size: scale, angle: 0 });
    for (const [px, py, radius] of [[101, 180, 70], [342, 136, 66], [430, 479, 69],
      [188, 167, 14], [221, 144, 16], [247, 133, 12], [453, 145, 14], [481, 154, 16],
      [59, 408, 14], [84, 428, 15]]) {
      layout.push({ kind: radius > 20 ? 'pine' : 'cypress', x: left + px * scale,
        y: top + py * scale, size: radius * scale, angle: (rand() - 0.5) * 1.6 });
    }
  }

  const features = roadsidePlots(track);
  const dark = woodland(track);
  const tree = dark ? 'fir' : 'pine';
  const grass = dark ? 'fern' : 'grass';
  const clear = (x: number, y: number, radius: number) => {
    if (track.river && Math.abs(riverCenter(track.river, y) - x) < track.river.halfWidth + 25 + radius) return false;
    if (features.some(o => Math.hypot(o.x - x, o.y - y) < 76 + radius)) return false;
    const rail = track.trainCrossing;
    if (rail && Math.abs((x - rail.x) * Math.sin(rail.railAngle) - (y - rail.y) * Math.cos(rail.railAngle)) < 35 + radius) return false;
    if (plots.some(([px, py, size]) => x > px + size * 0.08 - radius && x < px + size * 0.9 + radius &&
        y > py + size * 0.18 - radius && y < py + size * 0.81 + radius)) return false;
    if (track.repairBays.some(b => Math.hypot(b.x - x, b.y - y) < b.length * 0.6 + radius)) return false;
    const shortcut = queryShortcutLane(track.shortcuts, x, y, radius + 12);
    if (shortcut && shortcut.dist < shortcut.lane.halfWidth + 12 + radius) return false;
    const q = queryTrackPoint(track, x, y);
    if (q.distFromCenter < q.barrierDist + radius) return false;
    return true;
  };

  const addTree = (x: number, y: number, size: number) => {
    // Allow extra room north of the crown in the slightly oblique view.
    if (!clear(x, y, size) || !clear(x, y - size, size * 0.9)) return;
    if (layout.some(o => o.kind === tree && Math.hypot(o.x - x, o.y - y) < (o.size + size) * (dark ? 0.66 : 0.81))) return;
    layout.push({ kind: tree, x, y, size, angle: (rand() - 0.5) * 1.6 });
  };

  // Trees and clumps at different distances from the wall, including the arena rim.
  const perimeter = track.isArena ? 2 * Math.PI * track.arenaBaseRadius! : track.totalLength;
  for (let d = 0; d < perimeter; d += 15 + rand() * 19) {
    const angle = d / perimeter * Math.PI * 2;
    const p = track.samples[Math.floor(d / perimeter * track.samples.length)];
    const side = track.isArena || rand() > 0.5 ? 1 : -1;
    const nx = track.isArena ? Math.cos(angle) : p.nx * side;
    const ny = track.isArena ? Math.sin(angle) : p.ny * side;
    const verge = track.isArena ? track.arenaBaseRadius! + 12 : side < 0
      ? p.halfWidthL + p.shoulderL : p.halfWidthR + p.shoulderR;
    const base = track.isArena ? track.arenaCenter! : p;
    const x = base.x + nx * verge, y = base.y + ny * verge;
    if (rand() < (dark ? 0.82 : 0.52)) {
      const size = 37 + rand() * 38;
      const dist = 15 + size + rand() * (dark ? 155 : 78);
      addTree(x + nx * dist, y + ny * dist, size);
    }
    for (let j = 0; j < 3; j++) {
      const dist = 35 + rand() * (j === 0 ? 18 : 116);
      const gx = x + nx * dist, gy = y + ny * dist;
      if (clear(gx, gy, 34)) {
        layout.push({ kind: !dark && j === 1 && rand() < 0.57 ? 'flowers' : grass, x: gx, y: gy, size: 0.62 + rand() * 0.55, angle: (rand() - 0.5) * 1.4 });
      }
    }
  }
  // Fill the slopes beyond the roadside in loose, irregular stands.
  const spacing = dark ? 119 : 221;
  for (let x = -310; x < track.worldWidth + 310; x += spacing) {
    for (let y = -310; y < track.worldHeight + 310; y += spacing) {
      addTree(x + rand()*spacing, y + rand()*spacing, 48 + rand()*49);
    }
  }
  return layout;
}
