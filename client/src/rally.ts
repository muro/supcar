import type { CarState, SplineSample, TrackDefinition } from '@supcar/shared';
import { drawRiver, drawRoadside, drawSections, paving } from './roadArt.js';
import { woodland, roadsidePlots, villaPlots } from './scenery.js';

export const rally = {
  groundFallback: '#314337',
  shoulder: '#b59169',
  roadFallback: '#866e7b',
  roadTint: '#28254428',
  asphaltLine: '#ffedc4d4',
  kerbA: '#c74c2e',
  kerbB: '#f2e8cf',
  barrier: '#c9b79c',
  outline: '#241e18',
  outlineWidth: 2,
  bulletColor: '#ffe066',
  explosionColors: ['#e85d04', '#f48c06', '#faa307', '#fff3b0'],
  shadowOffset: [7, 6],
  shadowAlpha: 0.56,
  filmGrainAlpha: 0.025,
  vignetteColor: 'rgba(20, 17, 49, 0.42)',
};

const sources = {
  branches: './assets/rally/branches.webp',
  understory: './assets/rally/understory.webp',
  woodland: './assets/rally/woodland.webp',
  hillside: './assets/rally/hillside.webp',
  villa: './assets/rally/villa.webp',
  water: './assets/rally/water.webp',
  road: './assets/rally/pavement.webp',
  gravel: './assets/themes/rally70s_ground.jpg',
};
const sizes = { woodland: 896, hillside: 704, road: 768, water: 640, gravel: 480 };
type Art = Partial<Record<keyof typeof sizes | 'villa' | 'meadow' | 'forest', HTMLCanvasElement>> & {
  branches?: HTMLImageElement;
};

export function loadRallyArt(onReady: () => void): Art {
  const art: Art = {};
  // Invalidate the expensive track bake just once, including on a partial load.
  const keys = Object.keys(sources) as (keyof typeof sources)[];
  Promise.all(keys.map(async key => {
    const image = new Image();
    image.src = sources[key];
    try {
      await image.decode();
      if (key === 'branches') {
        art.branches = image;
      } else if (key === 'understory') {
        art.meadow = tile(image, 644, 0, image.width / 2);
        art.forest = tile(image, 732, image.width / 2, image.width / 2);
      } else {
        art[key] = key === 'villa' ? garden(image) : tile(image, sizes[key]);
      }
    } catch {
      // Each layer has a flat color or a procedural model as a fallback.
    }
  })).then(onReady);
  return art;
}

type Bounds = { left: number; top: number; right: number; bottom: number };
type Context = CanvasRenderingContext2D;

// Feather opposite edges together once so the sun and cast shadows don't flip
// direction every time the ground repeats.
function tile(image: HTMLImageElement, size: number, x = 0, width = image.width) {
  const pad = Math.round(size / 10);
  const patch = document.createElement('canvas');
  patch.width = patch.height = size + pad;
  const paint = patch.getContext('2d')!;
  paint.drawImage(image, x, 0, width, image.height, 0, 0, patch.width, patch.height);
  paint.globalCompositeOperation = 'destination-in';
  for (const axis of [0, 1]) {
    const fade = paint.createLinearGradient(0, 0, axis * pad, (1 - axis) * pad);
    fade.addColorStop(0, 'transparent');
    fade.addColorStop(1, 'black');
    paint.fillStyle = fade;
    paint.fillRect(0, 0, patch.width, patch.height);
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  for (const x of [-size, 0]) for (const y of [-size, 0]) c.drawImage(patch, x, y);
  return canvas;
}

// Blot out the straight edges of the villa garden so it merges into the hillside.
function garden(image: HTMLImageElement) {
  const stamp = document.createElement('canvas');
  stamp.width = stamp.height = 768;
  const c = stamp.getContext('2d')!;
  c.drawImage(image, 0, 0, 768, 768);
  c.globalCompositeOperation = 'destination-in';
  for (const axis of [0, 1]) {
    const edge = c.createLinearGradient(0, 0, 768 * axis, 768 * (1 - axis));
    edge.addColorStop(0, 'transparent');
    edge.addColorStop(0.12, 'black');
    edge.addColorStop(0.86, 'black');
    edge.addColorStop(1, 'transparent');
    c.fillStyle = edge;
    c.fillRect(0, 0, 768, 768);
  }
  return stamp;
}

export function drawSurroundings(c: Context, track: TrackDefinition, art: Art, view: Bounds, live: boolean, snow: boolean) {
  const forest = live ? art.forest : art.woodland;
  const hillside = live ? art.meadow : art.hillside;
  const image = woodland(track) ? forest : hillside;
  const width = view.right - view.left, height = view.bottom - view.top;
  c.fillStyle = image && c.createPattern(image, 'repeat') || track.theme.ground;
  c.fillRect(view.left, view.top, width, height);
  if (snow || track.landscape === 'quarry' || track.landscape === 'steelworks') {
    c.fillStyle = snow ? '#e6f2fbdb' : track.landscape === 'quarry' ? '#947356ab' : '#572f2ba3';
    c.fillRect(view.left, view.top, width, height);
  }
  if (track.river) drawRiver(c, track.river, art.water, view.top - 80, view.bottom + 80);
}

export function drawLandscape(c: Context, track: TrackDefinition, art: Art, live: boolean, snow: boolean) {
  const { worldWidth: right, worldHeight: bottom } = track;
  drawSurroundings(c, track, art, { left: 0, top: 0, right, bottom }, live, snow);
  for (const plot of roadsidePlots(track)) {
    if (plot.kind === 'mill' || plot.kind === 'lodge') {
      c.save();
      c.translate(plot.x, plot.y);
      c.rotate(plot.angle);
      c.scale(plot.size, plot.size);
      c.fillStyle = snow ? '#9eb3be' : '#392839';
      c.shadowColor = '#190f2aad';
      c.shadowBlur = 12;
      c.fillRect(-65, -46, 130, 97);
      c.fillStyle = paving(c, snow ? 'snow' : plot.kind === 'mill' ? 'concrete' : 'cobbles');
      c.fillRect(-64, -45, 128, 95);
      c.restore();
    }
    if (!live) drawRoadside(c, plot, snow);
  }

  if (art.villa) {
    for (const [x, y, size] of villaPlots(track)) {
      c.save();
      c.translate(x, y);
      c.scale(size / 540, size / 540);
      if (live) {
        // Retain the pool and paved terrace underneath the live villa.
        c.beginPath();
        c.moveTo(64, 212);
        c.lineTo(109, 180);
        c.lineTo(216, 156);
        c.lineTo(271, 161);
        c.lineTo(278, 289);
        c.lineTo(320, 291);
        c.lineTo(320, 370);
        c.lineTo(458, 370);
        c.lineTo(395, 409);
        c.lineTo(84, 406);
        c.closePath();
        c.clip();
      } else if (snow) {
        // Let the snow show through the feathered edges of the painted garden.
        c.globalAlpha = 0.65;
      }
      c.drawImage(art.villa, 0, 0, 540, 540);
      if (snow) {
        // Keep the masonry relief and the pool's outline under the frost.
        if (live) {
          c.fillStyle = '#e3eef7b8';
          c.fillRect(0, 0, 540, 540);
        }
        c.fillStyle = paving(c, 'ice');
        c.globalAlpha = 0.73;
        c.fillRect(106, 279, 102, 81);
      }
      c.restore();
    }
  }
}

// Warm specks of reflected sky on damp pavement. Keep them fixed on the
// ground so the highlights move with the road as the camera pans.
function reflections(c: Context, samples: SplineSample[]) {
  let seed = 902;
  const random = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
  c.globalCompositeOperation = 'screen';
  for (const [i, p] of samples.entries()) {
    if (i % 6) continue;
    const side = random() < 0.5 ? -1 : 1;
    const offset = side * (side === -1 ? p.halfWidthL : p.halfWidthR) * (0.42 + random() * 0.6);
    const x = p.x + p.nx * offset;
    const y = p.y + p.ny * offset;
    c.save();
    c.translate(x, y);
    c.rotate(Math.atan2(p.ty, p.tx));
    const glow = c.createRadialGradient(0, 0, 0, 0, 0, 62);
    glow.addColorStop(0, '#ff68284b');
    glow.addColorStop(1, '#f7371a00');
    c.fillStyle = glow;
    c.fillRect(-62, -62, 124, 124);
    for (let j = 0; j < 130; j++) {
      const dy = random() * 2 - 1;
      const dx = (random() - random()) * 36;
      c.fillStyle = j % 4 ? '#ff542833' : '#ffb46550';
      c.fillRect(dx - 5, dy * 44, 2 + random() * 16 * (1 - Math.abs(dy)), 0.4 + random() * 1.7);
    }
    c.restore();
  }
}

// Join the two closed edges with opposite winding so overlapping stretches
// merge into a single surface, even where the course crosses itself.
function ribbon(samples: SplineSample[], shoulder: boolean, extra = 0) {
  const path = new Path2D();
  for (const sign of [-1, 1]) {
    for (let i = 0; i < samples.length; i++) {
      const p = samples[sign < 0 ? i : samples.length - 1 - i];
      const width = sign < 0 ? p.halfWidthL : p.halfWidthR;
      const verge = sign < 0 ? p.shoulderL : p.shoulderR;
      const d = sign * (width + (shoulder ? verge : 0) + extra);
      const x = p.x + p.nx * d, y = p.y + p.ny * d;
      if (i === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    }
    path.closePath();
  }
  return path;
}

export function drawVerge(c: CanvasRenderingContext2D, samples: SplineSample[], gravel: CanvasPattern | null, snow: boolean) {
  c.save();
  c.lineJoin = 'round';
  const rail = ribbon(samples, true, 4);
  c.strokeStyle = '#382939';
  c.lineWidth = 14;
  c.shadowColor = '#211935b0';
  c.shadowOffsetX = 4;
  c.shadowOffsetY = 6;
  c.stroke(rail);
  c.shadowColor = 'transparent';
  c.strokeStyle = '#987669';
  c.lineWidth = 11;
  c.stroke(rail);
  c.setLineDash([16, 1.5]);
  c.lineWidth = 9;
  c.strokeStyle = '#dab593';
  c.stroke(rail);
  c.lineWidth = 2;
  c.strokeStyle = '#ffedc3';
  c.translate(-2, -2);
  c.stroke(rail);
  c.restore();

  // A broken edge of grass shows through the outer gravel shoulder.
  c.save();
  c.globalAlpha = 0.42;
  c.fillStyle = gravel ?? rally.shoulder;
  c.fill(ribbon(samples, true));
  c.fill(ribbon(samples, true, -12));
  c.fill(ribbon(samples, true, -24));
  c.globalAlpha = 1;
  c.fillStyle = snow ? paving(c, 'powder') : '#5439585c';
  c.fill(ribbon(samples, true));
  c.restore();
  // Ivory and black roadside bollards with cast shadows.
  for (const [i, s] of samples.entries()) {
    if (i % 7 || Math.abs(s.curvature) > 0.005) continue;
    for (const side of [-1, 1]) {
      const width = side === -1 ? s.halfWidthL + s.shoulderL : s.halfWidthR + s.shoulderR;
      c.save();
      c.translate(s.x + s.nx * width * side, s.y + s.ny * width * side);
      c.strokeStyle = '#21214387';
      c.lineWidth = 9;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(13, 17);
      c.stroke();
      c.rotate(Math.atan2(s.ty,s.tx));
      c.fillStyle = '#433039';
      c.fillRect(-5, -8, 10, 17);
      c.fillStyle = '#fff4d9';
      c.fillRect(-4, -8, 8, 15);
      c.fillStyle = snow ? '#de4416' : '#272531';
      c.fillRect(-4, -4, 8, 5);
      if (samples[(i + 5) % samples.length].material !== 'ice' && samples[(i + 12) % samples.length].material === 'ice') {
        c.rotate(-Math.atan2(s.ty, s.tx));
        c.fillStyle = '#164b6a';
        c.strokeStyle = '#e6f9ff';
        c.lineWidth = 2;
        c.fillRect(-19, -13, 38, 24);
        c.strokeRect(-19, -13, 38, 24);
        c.font = '900 14px system-ui, sans-serif';
        c.textAlign = 'center';
        c.fillStyle = '#ffffff';
        c.fillText('ICE', 0, 4);
      }
      c.restore();
    }
  }
}

export function drawAsphalt(c: Context, track: TrackDefinition, road: CanvasPattern | null, snow: boolean) {
  const { samples } = track;
  const tint = woodland(track) ? '#21204465' : '#ff9f7124';
  // Overpaint the kerbs and markings that would otherwise extend into
  // the road at hairpins or at the intersection of the figure eight.
  c.save();
  const pavement = ribbon(samples, false);
  c.fillStyle = road ?? rally.roadFallback;
  c.fill(pavement);
  c.fillStyle = tint;
  c.fill(pavement);
  c.clip(pavement);
  c.strokeStyle = '#ffefcfdf';
  c.lineWidth = 3;
  c.stroke(ribbon(samples, false, -5));
  c.fillStyle = road ?? rally.roadFallback;
  const inner = ribbon(samples, false, -7);
  c.fill(inner);
  c.fillStyle = tint;
  c.fill(inner);
  c.clip(inner);
  drawSections(c, track, snow);
  if (woodland(track) && !snow) {
    c.save();
    reflections(c, samples);
    c.restore();
  }

  // Pairs of rubber tracks on the racing line.
  c.lineJoin = 'round';
  for (const sign of [-1, 1]) {
    const groove = new Path2D();
    for (const s of samples) {
      groove.lineTo(s.racingX + sign * s.nx * 10, s.racingY + sign * s.ny * 10);
    }
    groove.closePath();
    for (const w of [31, 10, 3]) {
      c.lineWidth = w;
      c.strokeStyle = '#21172d14';
      c.stroke(groove);
    }
  }
  c.restore();
}

// A few of the hillside's umbrella pines stand right beside the wall.
// Cast their shadows over the baked road, under the cars and moving hazards.
export function drawRoadsidePines(c: Context, track: TrackDefinition, art: Art) {
  const hill = art.hillside;
  if (!hill || woodland(track)) return;

  // The canopy at (548, 128) in the hillside tile. Break up the silhouette
  // with short strokes so the edge of its shadow feels like the painted leaves.
  const crown = new Path2D();
  for (let i = 0; i < 260; i++) {
    const angle = i * Math.PI / 130;
    const r = 1 + 0.034 * Math.sin(i * 0.33) + 0.045 * Math.cos(i * 2.17);
    crown.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
  }
  crown.closePath();

  let previous = -Infinity;
  for (const [i, p] of track.samples.entries()) {
    if (p.dist - previous < 385 || i % 5 || p.dist < 250) continue;
    const side = p.nx + p.ny > 0 ? -1 : 1;
    const shoulder = side < 0 ? p.halfWidthL + p.shoulderL : p.halfWidthR + p.shoulderR;
    const radius = 49 + 11 * Math.sin(i);
    const x = p.x + side * p.nx * (shoulder + radius * 0.82);
    const y = p.y + side * p.ny * (shoulder + radius * 0.82);
    if (track.river && Math.abs(x - track.river.x) < track.river.halfWidth + Math.abs(track.river.bend) + radius) continue;
    if (track.samples.some(s => Math.hypot(x - s.x, y - s.y) < Math.max(s.halfWidthL, s.halfWidthR) + radius) ||
        track.repairBays.some(b => Math.hypot(x - b.x, y - b.y) < b.length) ||
        track.shortcuts.some(sc => sc.points.some(q => Math.hypot(x - q.x, y - q.y) < sc.halfWidth + radius))) continue;
    previous = p.dist;

    c.save();
    c.translate(x, y);
    c.scale(radius, radius * 0.74);
    c.save();
    c.translate(1.16, 2.04);
    c.transform(1, 0.38, 0.2, 1.05, 0, 0);
    c.fillStyle = '#151b46a1';
    c.fill(crown);
    c.restore();
    c.fillStyle = '#151b46bb';
    c.rotate(-0.61);
    c.fillRect(-0.08, 0, 0.16, 1.79);
    c.rotate(0.61);
    c.clip(crown);
    c.drawImage(hill, 436, 45, 224, 166, -1.12, -1.12, 2.24, 2.24);
    c.restore();
  }
}

// Build light falloff once. Stamping the same cones in car space keeps their
// direction aligned with the body when the rear steps out.
function lightCone(tail: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 88;
  const c = canvas.getContext('2d')!;
  c.translate(10, 44);
  for (let i = 1; i <= 22; i++) {
    const t = i / 22;
    const fade = c.createLinearGradient(0, 0, 165 * (1.1 - t * 0.3), 0);
    fade.addColorStop(0, tail ? '#ff3e2166' : '#fffac48c');
    fade.addColorStop(0.2, tail ? '#ff122a20' : '#ffe37e21');
    fade.addColorStop(0.66, tail ? '#ff292908' : '#ffad5208');
    fade.addColorStop(1, 'transparent');
    c.fillStyle = fade;
    c.beginPath();
    c.moveTo(-1, -3 * t);
    c.lineTo(180, -44 * t);
    c.lineTo(180, 44 * t);
    c.lineTo(-1, 3 * t);
    c.fill();
  }
  const bulb = c.createRadialGradient(0, 0, 0, 0, 0, 11);
  bulb.addColorStop(0, tail ? '#ff613e' : '#fffde8');
  bulb.addColorStop(1, 'transparent');
  c.fillStyle = bulb;
  c.fillRect(-11, -11, 22, 22);
  return canvas;
}

export function rallyLights() {
  const head = lightCone(false), tail = lightCone(true);
  return (ctx: Context, car: CarState, night: boolean) => {
    if (!car.alive || car.z > 8) return;
    const bike = car.carClass === 'bike';
    const offset = car.carClass === 'light' ? 24 : bike ? 18 : 22;
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);
    for (const side of bike ? [0] : [-1, 1]) {
      const y = side * 6.5;
      if (night) {
        ctx.globalCompositeOperation = 'screen';
        ctx.drawImage(head, offset - 12, y - 64, 260, 128);
      } else ctx.drawImage(head, offset - 3, y - 13, 55, 26);
      ctx.scale(-1, 1);
      ctx.drawImage(tail, offset - 2, y - 6, 37, 12);
      ctx.scale(-1, 1);
    }
    ctx.restore();
  };
}

export function signalLight(c: Context, x: number, y: number, warning: boolean) {
  c.save();
  c.translate(x, y);
  const halo = c.createRadialGradient(0, 0, 0, 0, 0, 42);
  halo.addColorStop(0, warning ? '#ff3022' : '#ffb21f');
  halo.addColorStop(0.35, warning ? '#ff1e2077' : '#ff830b77');
  halo.addColorStop(1, 'transparent');
  c.fillStyle = halo;
  c.fillRect(-42, -42, 84, 84);
  c.fillStyle = warning ? '#ff4324' : '#ffb514';
  c.beginPath();
  c.arc(0, 0, 8, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#fff4cd';
  c.beginPath();
  c.arc(-1, -1, 5, 0, Math.PI * 2);
  c.fill();
  c.restore();
}
