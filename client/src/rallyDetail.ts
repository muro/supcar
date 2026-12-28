import { queryTrackPoint, type CarState, type TrackDefinition } from '@supcar/shared';
import type { SceneryWeather } from './scenery.js';

type Context = CanvasRenderingContext2D;
type View = { left: number; right: number; top: number; bottom: number };

function brush(seed: number) {
  return () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
}

// Baked under the road and shortcuts. Small clusters break up the repeated
// meadow tiles and put a mix of fine and broad strokes close to the driver.
export function paintHedgerows(c: Context, track: TrackDefinition, snow: boolean) {
  const random = brush(870);
  const sunny = track.landscape === 'orchard' || track.landscape === 'gorge';
  const foliage = snow ? ['#8595b3', '#b5c7d2', '#fffefa'] :
    sunny ? ['#482437', '#817023', '#dfaa31'] : ['#11253b', '#244634', '#909237'];
  const flowers = snow ? ['#e5f5ff', '#fcfcff'] :
    sunny ? ['#ff4325', '#ffd959', '#ffeebb', '#f5759c'] : ['#ffac60', '#e27281', '#fff6c6'];
  c.save();
  c.lineCap = 'round';
  for (const s of track.samples) for (const side of [-1, 1]) {
    if (random() > 0.44) continue;
    const offset = (side < 0 ? s.halfWidthL + s.shoulderL : s.halfWidthR + s.shoulderR) + 17 + 47 * random();
    const x = s.x + s.nx * side * offset, y = s.y + s.ny * side * offset;
    if (track.river && Math.abs(x - track.river.x) < track.river.halfWidth + Math.abs(track.river.bend) + 52) continue;
    if (track.trainCrossing && Math.abs(x - track.trainCrossing.x) < 85) continue;
    const color = flowers[Math.floor(random() * flowers.length)];
    const bloom = random() < 0.58;
    const count = 8 + random() * 35;
    for (let i = 0; i < count; i++) {
      const d = (random() - random()) * 57;
      const u = x + d * s.tx + (random() - 0.5) * 24, v = y + d * s.ty + (random() - 0.5) * 24;
      const h = 3 + random() * 11;
      c.lineWidth = 1 + h * 0.24;
      c.strokeStyle = foliage[i % 3];
      c.beginPath();
      c.moveTo(u - 4, v + 3);
      c.lineTo(u + h * 0.55, v - h * 0.63);
      c.stroke();
      if (bloom && i % 2) {
        c.fillStyle = color;
        c.beginPath();
        c.ellipse(u + h * 0.55, v - h * 0.63, 1.3 + random() * 3, 1 + random() * 1.5, -0.62, 0, Math.PI * 2);
        c.fill();
      }
    }
  }
  c.restore();
}

// Red and ivory paint follows the inside edge of each bend. Small stones
// collect in the gravel along both shoulders.
export function paintBends(c: Context, track: TrackDefinition, snow: boolean) {
  const random = brush(17);
  const { samples } = track;
  c.save();
  for (const [i, a] of samples.entries()) {
    const b = samples[(i + 1) % samples.length];
    const inner = Math.sign(a.curvature);
    if (Math.abs(a.curvature) > 0.0014) {
      const d = inner < 0 ? a.halfWidthL : a.halfWidthR;
      const e = inner < 0 ? b.halfWidthL : b.halfWidthR;
      const strip = (edge: number, width: number, color: string) => {
        c.fillStyle = color;
        c.beginPath();
        for (const [s, r] of [[a, d+edge], [b, e+edge], [b, e+edge+width], [a, d+edge+width]] as const) {
          c.lineTo(s.x + s.nx * inner * r, s.y + s.ny * inner * r);
        }
        c.fill();
      };
      strip(0, 14, snow ? '#708097' : '#482336');
      strip(1, 10, (i >> 1) % 2 ? snow ? '#df593d' : '#c53220' : '#ffefcb');
      strip(1, 2, '#fff4dda8');
    }
    for (const sign of [-1, 1]) {
      const d = sign < 0 ? a.halfWidthL : a.halfWidthR;
      for (let j = 0; j < 7; j++) {
        const off = sign * (d + 2 + 23 * random());
        const forward = random() * track.sampleStep;
        c.fillStyle = j % 2 ? '#41294465' : '#fff1d591';
        c.fillRect(a.x + off * a.nx + forward * a.tx, a.y + off * a.ny + forward * a.ty, 1 + 4 * random(), 1 + random());
      }
    }
  }
  c.restore();
}

// Broad pools of sunshine in world space, so their edges travel across the
// car as the road turns. On wet roads the skylight is cooler and more diffuse.
export function drawDaylight(c: Context, view: View, weather: SceneryWeather) {
  if (weather.night) return;
  const { rain, snowfall, snow, dusk } = weather;
  const { left, top, right, bottom } = view;
  const dx = right - left, dy = bottom - top;
  const span = 970;
  const origin = Math.floor((left - bottom * 0.61) / span) * span;
  const count = Math.ceil((right - top * 0.61 - origin) / span);
  const length = count * span / (1 + 0.61 ** 2);
  const wash = c.createLinearGradient(origin, 0, origin + length, -length * 0.61);
  const sun = dusk ? '#ff8c333a' : snow ? '#fff7da45' : '#ffcb503f';
  const shade = dusk ? '#20133c3b' : '#162a5936';
  for (let i = 0; i < count; i++) {
    const stop = (t: number, color: string) => wash.addColorStop((t + i) / count, color);
    stop(0, shade);
    stop(0.17, '#3325520a');
    stop(0.31, sun);
    stop(0.38, '#ffb45115');
    stop(0.46, '#ffefaa2e');
    stop(0.63, '#ffedc30b');
    stop(0.76, shade);
    stop(0.84, '#a6abc20e');
    stop(1, shade);
  }
  c.save();
  c.globalAlpha = 1 - 0.77 * Math.max(rain, snowfall);
  c.fillStyle = wash;
  c.fillRect(left, top, dx, dy);
  c.restore();
}

// Soft mist at the tyre contact patch, breaking into individual droplets
// or snow crystals farther behind. Follow the velocity during a slide.
export function drawTyreSpray(c: Context, car: CarState, weather: SceneryWeather, seconds: number) {
  if (!car.alive || car.z > 2 || car.speed < 100) return;
  const { rain, snow } = weather;
  const amount = Math.min(1, (car.speed - 100) / 240) * (snow ? 1 : rain);
  if (amount < 0.02) return;
  const width = car.carClass === 'bike' ? 2 : car.carClass === 'heavy' ? 12 : 9;
  c.save();
  c.translate(car.x, car.y);
  c.rotate(car.angle);
  const turn = Math.atan2(car.vy, car.vx) - car.angle;
  for (const side of [-1, 1]) {
    c.save();
    c.translate(-15, side * width);
    c.rotate(turn - side * 0.085);
    const reach = amount * 68 + 22;
    const foam = c.createLinearGradient(0, 0, -reach, 0);
    foam.addColorStop(0, snow ? '#ffffffdf' : '#ecfaff8b');
    foam.addColorStop(0.25, snow ? '#edf7ff80' : '#b2d9fa38');
    foam.addColorStop(1, '#daedff00');
    c.globalAlpha = amount;
    c.fillStyle = foam;
    c.beginPath();
    c.moveTo(0, -2);
    c.lineTo(-reach, -12);
    c.lineTo(-reach, 12);
    c.lineTo(0, 2);
    c.fill();
    c.fillStyle = '#f7fbff';
    for (let j = 0; j < 22; j++) {
      const t = (seconds * (2.1 + j % 4 * 0.46) + j * 0.618 + side * 0.12 + 1) % 1;
      c.globalAlpha = (1 - t) * amount * 0.85;
      c.fillRect(-reach * t, Math.sin(j * 23 + side) * (3 + 17 * t), snow ? 2.6 : 4, snow ? 2 : 1);
    }
    c.restore();
  }
  c.restore();
}

interface Lamp { x: number; y: number; angle: number; side: number }
const lampSites = new WeakMap<TrackDefinition, Lamp[]>();

function streetlights(track: TrackDefinition) {
  const cached = lampSites.get(track);
  if (cached) return cached;
  const lamps: Lamp[] = [];
  for (let i = 0; i < track.samples.length; i += 14) {
    const p = track.samples[i];
    const side = i % 28 ? 1 : -1;
    const offset = side < 0 ? p.halfWidthL + p.shoulderL : p.halfWidthR + p.shoulderR;
    const x = p.x + offset * side * p.nx, y = p.y + offset * side * p.ny;
    // A wall on one stretch can be an open lane at a junction or a merge.
    if (queryTrackPoint(track, x, y).isOnRoad ||
        track.repairBays.some(b => Math.hypot(b.x - x, b.y - y) < b.length * 0.6) ||
        (track.trainCrossing && Math.abs(track.trainCrossing.x - x) < 72) ||
        (track.drawbridge && Math.abs(track.drawbridge.x - x) < track.drawbridge.gapLength * 0.6)) continue;
    lamps.push({ x, y, angle: Math.atan2(p.ty, p.tx), side });
  }
  lampSites.set(track, lamps);
  return lamps;
}

// A lamp on a short steel arm throws a warm fan onto the pavement.
export function drawStreetlights(c: Context, track: TrackDefinition, view: View) {
  for (const { x, y, angle, side } of streetlights(track)) {
    if (x < view.left - 225 || x > view.right + 225 || y < view.top - 225 || y > view.bottom + 225) continue;
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.scale(1, -side);
    const glow = c.createRadialGradient(0, 30, 0, 0, 64, 160);
    glow.addColorStop(0, '#ffc76d9c');
    glow.addColorStop(0.39, '#ffa53e50');
    glow.addColorStop(1, '#ff924000');
    c.fillStyle = glow;
    c.fillRect(-160, -98, 320, 324);
    c.fillStyle = '#1d1f2e';
    c.fillRect(-5, -4, 10, 10);
    c.fillRect(-2, 0, 4, 32);
    c.fillRect(-10, 25, 20, 10);
    c.fillStyle = '#fca64a';
    c.fillRect(-1, 3, 1, 24);
    const lens = c.createRadialGradient(0, 31, 0, 0, 31, 36);
    lens.addColorStop(0, '#fffad4');
    lens.addColorStop(0.24, '#ffbf4bba');
    lens.addColorStop(1, '#ff7a0800');
    c.fillStyle = lens;
    c.fillRect(-36, -5, 72, 72);
    c.fillStyle = '#ffffdf';
    c.fillRect(-8, 28, 16, 5);
    c.restore();
  }
}

function disk(c: Context, x: number, y: number, r: number, fill: string | CanvasGradient) {
  c.fillStyle = fill;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}

// Pressed metal rings and a lacquered cap for the fuel drums, hydrants
// and remote switches. Each casts a short shadow on the pavement.
export function drawFitting(c: Context, kind: 'fuel_barrel' | 'hydrant' | 'switch', muted = false) {
  const button = kind === 'switch';
  const blue = kind === 'hydrant';
  const r = button ? 25 : 17;
  disk(c, 4, 6, r + 1, '#140b2680');
  if (blue) {
    c.fillStyle = '#1d3447';
    c.fillRect(-22, -5, 44, 12);
    c.fillStyle = '#a9ddfa';
    c.fillRect(-22, -5, 44, 3);
  }
  disk(c, 0, 0, r + 1, '#19152a');
  const metal = c.createLinearGradient(-r, -r, r, r);
  metal.addColorStop(0, '#fffbeb');
  metal.addColorStop(0.36, '#b59771');
  metal.addColorStop(0.58, '#fbe9be');
  metal.addColorStop(0.8, '#5b4341');
  metal.addColorStop(1, '#d2bcc5');
  disk(c, 0, 0, r, metal);
  disk(c, 0, 0, r - 2, '#202135');
  const cap = c.createRadialGradient(-4, -7, 1, 0, 1, 16);
  cap.addColorStop(0, muted ? '#9ba4ac' : blue ? '#80ebff' : '#ffb43b');
  cap.addColorStop(0.45, muted ? '#606575' : blue ? '#168cde' : '#f13719');
  cap.addColorStop(1, muted ? '#363642' : blue ? '#053264' : '#82142c');
  disk(c, 0, 0, button ? 16 : 14, cap);
  if (button) {
    c.lineWidth = 3.4;
    c.strokeStyle = muted ? '#9f9b94' : '#ffbc36';
    for (let i = 0; i < 16; i++) {
      c.beginPath();
      c.arc(0, 0, 20, i * Math.PI / 8, (i + 0.56) * Math.PI / 8);
      c.stroke();
    }
    c.lineWidth = 1.5;
    c.strokeStyle = '#fff3ccbc';
    c.beginPath();
    c.arc(0, 0, 13, -2.9, -1.46);
    c.stroke();
  } else if (blue) {
    disk(c, 0, 0, 8, metal);
    disk(c, 0, 0, 6, '#1160a3');
    c.fillStyle = '#dff8ff';
    c.fillRect(-4, -1, 8, 2);
  } else {
    disk(c, 8, -7, 2.5, '#54182a');
    c.fillStyle = '#fff1bd';
    c.beginPath();
    c.moveTo(1, -10);
    c.bezierCurveTo(1, -3, -11, 0, -5, 7);
    c.bezierCurveTo(-1, 11, 11, 8, 6, -3);
    c.lineTo(4, 1);
    c.quadraticCurveTo(5, -6, 1, -10);
    c.fill();
  }
}
