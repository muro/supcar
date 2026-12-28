import type { RoadsidePlot } from './scenery.js';
import { riverCenter, snowCover, type Material, type TrackDefinition } from '@supcar/shared';

type Context = CanvasRenderingContext2D;

function generator(seed: number) {
  return () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
}

const colors: Record<Material, string> = {
  gravel: '#bc956e', cobbles: '#74645b', timber: '#866140', concrete: '#999389',
  snow: '#b8cfda', ice: '#77b3ca', powder: '#eef6fa', asphalt: '#706673', steel: '#726d70', ford: '#8a9b8e',
};

const tiles = new Map<Material, HTMLCanvasElement>();

// These small seamless patterns are made once, then baked into the course.
// The painted pavement underneath supplies large-scale variation.
export function paving(c: Context, material: Material) {
  const cached = tiles.get(material);
  if (cached) return c.createPattern(cached, 'repeat')!;
  const tile = document.createElement('canvas');
  tile.width = tile.height = 320;
  const p = tile.getContext('2d')!;
  const rand = generator(314);
  p.fillStyle = colors[material];
  p.fillRect(0, 0, 320, 320);
  if (material === 'cobbles' || material === 'ford') {
    for (let row = 0; row < 32; row++) {
      for (let i = -1; i < 20; i++) {
        const x = i * 16 + 8 * (row % 2), y = row * 10;
        p.fillStyle = ['#beaa8d', '#897966', '#a6937f', '#9c8d7f', '#b1a493'][Math.floor(rand() * 5)];
        p.beginPath();
        p.roundRect(x, y, 15, 9, 2 + rand() * 2);
        p.fill();
        p.fillStyle = '#faecd560';
        p.fillRect(x + 2, y, 10, 1.5);
      }
    }
  } else if (material === 'concrete' || material === 'timber') {
    for (let x = 0; x < 320; x += material === 'timber' ? 16 : 160) {
      p.fillStyle = '#31283770';
      p.fillRect(x, 0, 2, 320);
      p.fillStyle = '#ffffff54';
      p.fillRect(x + 2, 0, 2, 320);
      if (material === 'concrete') {
        p.fillStyle = '#31283759';
        p.fillRect(0, x, 320, 2);
      }
    }
  } else if (material === 'ice') {
    for (let i = 0; i < 80; i++) {
      const x = rand() * 320, y = rand() * 320;
      p.strokeStyle = i % 3 ? '#eaffff77' : '#ffffff34';
      p.lineWidth = i % 3 ? 1.2 : rand() * 9;
      p.beginPath();
      p.moveTo(x, y);
      p.lineTo(x + 4, y - 12);
      p.lineTo(x + 24 + rand() * 24, y - 25);
      p.stroke();
    }
  }
  for (let i = 0; i < 4400; i++) {
    const size = material === 'gravel' ? 1 + rand() * 4 : 0.5 + rand() * 2;
    p.fillStyle = i % 3 ? '#fff9e83a' : '#161b382f';
    p.fillRect(rand() * 320, rand() * 320, size, size * 0.65);
  }
  tiles.set(material, tile);
  return c.createPattern(tile, 'repeat')!;
}

export function drawSections(c: Context, track: TrackDefinition, snow: boolean) {
  const { samples } = track;
  const patches = new Map<Material, Path2D>();
  for (const [i, a] of samples.entries()) {
    const material = snowCover(a.material, snow, false);
    if (material === 'asphalt') continue;
    const b = samples[(i + 1) % samples.length];
    const path = patches.get(material) ?? new Path2D();
    patches.set(material, path);
    path.moveTo(a.x - a.nx * a.halfWidthL, a.y - a.ny * a.halfWidthL);
    path.lineTo(a.x + a.nx * a.halfWidthR, a.y + a.ny * a.halfWidthR);
    path.lineTo(b.x + b.nx * b.halfWidthR, b.y + b.ny * b.halfWidthR);
    path.lineTo(b.x - b.nx * b.halfWidthL, b.y - b.ny * b.halfWidthL);
    path.closePath();
  }
  c.save();
  for (const [material, path] of patches) {
    c.fillStyle = paving(c, material);
    c.globalAlpha = material === 'concrete' ? 0.63 : 0.88;
    c.fill(path);
  }
  c.restore();
}

export function drawRiver(c: Context, river: NonNullable<TrackDefinition['river']>, water: HTMLCanvasElement | undefined, top: number, bottom: number) {
  const bank = new Path2D();
  for (const side of [-1, 1]) {
    for (let y = side < 0 ? top : bottom; side < 0 ? y <= bottom : y >= top; y -= side * 5) {
      const ripple = Math.sin(y * 0.014 + side) * 6 + Math.sin(y * 0.14) * 3;
      bank.lineTo(riverCenter(river, y) + side * (river.halfWidth + ripple), y);
    }
  }
  bank.closePath();
  c.save();
  c.lineJoin = 'round';
  c.strokeStyle = '#83684ccb';
  c.lineWidth = 46;
  c.stroke(bank);
  c.strokeStyle = paving(c, 'gravel');
  c.lineWidth = 34;
  c.stroke(bank);
  c.fillStyle = water && c.createPattern(water, 'repeat') || '#247c93';
  c.fill(bank);
  c.strokeStyle = '#b4e9da9c';
  c.lineWidth = 8;
  c.stroke(bank);
  c.restore();
}

export function drawCrossings(c: Context, track: TrackDefinition, water?: HTMLCanvasElement) {
  const stone = track.trainCrossing?.overpass;
  if (stone) {
    const { x, y, width, length } = stone;
    c.save();
    c.translate(x, y);
    c.fillStyle = paving(c, stone.material);
    c.fillRect(-length / 2, -width / 2, length, width);
    for (const side of [-1, 1]) {
      c.save();
      c.translate(0, side * width / 2);
      c.scale(1, side);
      c.fillStyle = '#20192694';
      c.fillRect(-length / 2, -7, length, 32);
      for (let i = 0; i < 9; i++) {
        const x = i * (length / 9) - length / 2;
        c.fillStyle = i % 2 ? '#b69c7b' : '#cbb293';
        c.fillRect(x, -6, length / 9 - 1, 16);
        c.fillStyle = '#ffe3b6';
        c.fillRect(x, -6, length / 9 - 1, 3);
      }
      for (const x of [-length / 2, length / 2]) {
        c.fillStyle = '#625145';
        c.fillRect(x - 14, -8, 28, 40);
        c.fillStyle = '#d6b996';
        c.fillRect(x - 12, -6, 24, 26);
      }
      c.restore();
    }
    c.restore();
  }
  for (const ford of track.waterFords) {
    c.save();
    // Carry the actual river texture across the opening in both walls.
    // The shallow middle is paved with visible stones below the current.
    const half = ford.length / 2, edge = ford.width / 2;
    c.fillStyle = water && c.createPattern(water, 'repeat') || '#267e8b';
    c.fillRect(ford.x - half, ford.y - edge - 14, ford.length, ford.width + 28);
    c.translate(ford.x, ford.y);
    c.fillStyle = paving(c, ford.material);
    c.globalAlpha = 0.56;
    c.fillRect(-half, -edge + 8, ford.length, ford.width - 16);
    c.globalAlpha = 1;
    const rand = generator(119);
    for (const side of [-1, 1]) {
      const wash = c.createLinearGradient(0, side * (edge - 26), 0, side * (edge + 30));
      wash.addColorStop(0, '#8ec6ab00');
      wash.addColorStop(0.5, '#8ed6c1ba');
      wash.addColorStop(1, '#47929300');
      c.fillStyle = wash;
      c.fillRect(-half, side * edge - 30, ford.length, 60);
      for (let i = 0; i < 54; i++) {
        const x = (rand() - 0.5) * ford.length;
        const y = side * (edge + 7 + rand() * 20);
        c.fillStyle = i % 4 === 0 ? '#356068bb' : '#dcfff2a1';
        c.beginPath();
        c.ellipse(x, y, 1 + rand() * 5, 1 + rand() * 2, rand(), 0, Math.PI * 2);
        c.fill();
      }
    }
    // Depth poles mark the usable width on both approaches.
    for (const dx of [-1, 1]) for (const dy of [-1, 1]) {
      const x = dx * (ford.length / 2 + 7), y = dy * (ford.width / 2 - 19);
      c.fillStyle = '#16283380';
      c.fillRect(x - 3, y - 3, 12, 14);
      for (let i = 0; i < 5; i++) {
        c.fillStyle = i % 2 ? '#df4726' : '#fff5d9';
        c.fillRect(x - 4, y - 20 + 5 * i, 8, 5);
      }
    }
    c.restore();
  }
}

export function drawDebris(c: Context, kind: TrackDefinition['debris']) {
  c.save();
  c.lineWidth = 2;
  c.strokeStyle = '#382e30';
  if (kind === 'logs') {
    for (const y of [-9, 1]) {
      c.fillStyle = '#815336';
      c.fillRect(-15, y, 30, 9);
      c.strokeRect(-15, y, 30, 9);
      c.fillStyle = '#eebe72';
      c.fillRect(-14, y + 1, 26, 2);
      c.fillRect(10, y + 1, 4, 7);
    }
  } else if (kind === 'tyres') {
    c.lineWidth = 8;
    c.beginPath();
    c.arc(0, 0, 10, 0, Math.PI * 2);
    c.stroke();
    c.lineWidth = 2;
    c.strokeStyle = '#b1ada4';
    c.stroke();
  } else if (kind === 'crates') {
    c.fillStyle = '#bc7340';
    c.fillRect(-12, -12, 24, 24);
    c.strokeRect(-12, -12, 24, 24);
    c.fillStyle = '#ffce82';
    for (const y of [-11, 8]) c.fillRect(-11, y, 22, 3);
    c.rotate(Math.PI / 4);
    c.fillRect(-13, -2, 26, 4);
  } else {
    c.fillStyle = kind === 'rocks' ? '#ab937b' : '#8a4b36';
    c.beginPath();
    c.moveTo(-16, 1);
    c.lineTo(-6, -12);
    c.lineTo(9, -10);
    c.lineTo(15, 6);
    c.lineTo(1, 13);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = kind === 'rocks' ? '#edd7ad' : '#d89460';
    c.beginPath();
    c.moveTo(-13, 1);
    c.lineTo(-6, -11);
    c.lineTo(8, -9);
    c.lineTo(1, -2);
    c.fill();
    if (kind === 'scrap') {
      c.fillStyle = '#29343b';
      c.fillRect(-3, -4, 9, 9);
    }
  }
  c.restore();
}

// Static silhouettes for devices without WebGL or while the texture sheets load.
export function drawRoadside(c: Context, plot: RoadsidePlot, snow: boolean) {
  const { kind, x, y, angle, size } = plot;
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  const rand = generator(Math.round(x * 1345 + y));
  c.scale(size, size);
  c.shadowColor = '#22163377';
  c.shadowOffsetX = 7;
  c.shadowOffsetY = 9;
  if (kind === 'logs') {
    const height = 3 + Math.floor(rand() * 4);
    for (let i = 0; i < height; i++) {
      const x = -49 + rand() * 13, y = i * 10 - 30;
      c.fillStyle = '#532b1f';
      c.fillRect(x, y, 98, 11);
      c.fillStyle = '#ab6840';
      c.fillRect(x, y, 98, 8);
      c.fillStyle = snow ? '#dceafa' : '#edc383';
      c.fillRect(x, y, 98, 3);
      c.fillRect(x, y, 6, 9);
    }
    c.fillStyle = '#352921';
    for (const x of [-29, 29]) c.fillRect(x, -31, 4, 10 * height + 2);
  } else if (kind === 'coils') {
    // Coils of sheet steel waiting to be loaded.
    for (const x of [-30, 30]) {
      for (let radius = 28; radius > 4; radius -= 3) {
        c.beginPath();
        c.arc(x, 0, radius, 0, Math.PI * 2);
        c.fillStyle = radius === 28 ? '#403333' : '#a77f68';
        c.fill();
        c.shadowColor = 'transparent';
        c.strokeStyle = '#503431';
        c.stroke();
      }
      c.fillStyle = '#392327';
      c.fillRect(x - 5, -5, 10, 10);
    }
  } else if (kind === 'mill' || kind === 'lodge') {
    if (kind === 'lodge') c.scale(0.88, 0.8);
    c.fillStyle = '#332b31';
    c.fillRect(-62, -42, 126, 90);
    for (let i = 0; i < 2; i++) {
      const y = i * 42 - 40;
      c.fillStyle = snow ? '#edf6ff' : '#a75d3e';
      c.fillRect(-62, y, 124, 22);
      c.fillStyle = snow ? '#aebace' : '#643d37';
      c.fillRect(-62, y + 22, 124, 19);
      c.fillStyle = '#e7a37a';
      for (let x = -60; x < 61; x += 8) c.fillRect(x, y, 1, 39);
      c.fillRect(-62, y + 20, 124, 2);
    }
    for (const x of [-35, 22]) {
      c.fillStyle = '#332f38';
      c.fillRect(x - 10, -44, 20, 40);
      c.fillStyle = '#c2aa8b';
      c.fillRect(x - 13, -48, 26, 23);
      c.fillStyle = '#2e2525';
      c.fillRect(x - 9, -44, 18, 15);
    }
  } else if (kind === 'orchard') {
    for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) {
      c.fillStyle = '#314527';
      c.beginPath();
      c.arc(i * 36, j * 36, 15, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#91a14c';
      c.beginPath();
      c.arc(i * 36 - 3, j * 36 - 4, 12, 0, Math.PI * 2);
      c.fill();
    }
  } else {
    c.scale(2.4, 2.4);
    for (const x of [-13, 10]) {
      c.translate(x, 0);
      drawDebris(c, 'rocks');
      c.translate(-x, 0);
      c.rotate(0.45);
    }
  }
  c.restore();
}
