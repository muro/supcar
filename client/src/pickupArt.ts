import type { PickupKind, PickupState, SpecialWeaponType } from '@supcar/shared';
import type { ToyStudio } from './toybox/studio.js';

// The enamel on each case matches its symbol on the dashboard.
export const weaponIcons: Record<SpecialWeaponType, string> = {
  track_missile: 'M18 37L35 20Q42 14 50 14Q50 22 44 29L27 46L26 52L22 48L22 42L16 42L12 38ZM14 44L20 50L11 53Z',
  blue_shell: 'M32 9L37 19L49 16L44 27L56 32L44 37L49 48L37 45L32 55L27 45L15 48L20 37L8 32L20 27L15 16L27 19ZM32 21a11 11 0 1 0 0 22a11 11 0 1 0 0 -22',
  mine: 'M14 32a18 18 0 1 0 36 0a18 18 0 1 0 -36 0 M20 32a12 12 0 1 1 24 0a12 12 0 1 1 -24 0 M26 32a6 6 0 1 0 12 0a6 6 0 1 0 -12 0',
  caltrops: 'M32 10L36 31L53 45L35 39L32 53L29 39L11 45L28 31Z',
  oil_slick: 'M32 11Q47 30 47 38a15 15 0 1 1 -30 0Q17 30 32 11',
  ripsaw: 'M32 10L37 18L48 16L46 27L54 32L46 37L48 48L37 46L32 54L27 46L16 48L18 37L10 32L18 27L16 16L27 18ZM26 32a6 6 0 1 0 12 0a6 6 0 1 0 -12 0',
  emp_pulse: 'M36 10L16 35H29L26 54L48 26H35Z',
  orbit_missiles: 'M25 19a7 7 0 1 0 14 0a7 7 0 1 0 -14 0M14 40a7 7 0 1 0 14 0a7 7 0 1 0 -14 0M36 40a7 7 0 1 0 14 0a7 7 0 1 0 -14 0',
};

const symbols: Record<PickupKind, string> = {
  ...weaponIcons,
  repair: 'M25 11H39V25H53V39H39V53H25V39H11V25H25Z',
  nitro: 'M19 18L32 6L45 18V29L32 17L19 29ZM19 36L32 24L45 36V47L32 35L19 47ZM19 54L32 42L45 54V61L32 51L19 61Z',
};
const colors: Record<PickupKind, string> = {
  track_missile: '#ff4830', blue_shell: '#1d8cff', mine: '#ff8c29', orbit_missiles: '#19d4df',
  caltrops: '#b9d3e5', oil_slick: '#af64ea', ripsaw: '#ff405b',
  emp_pulse: '#2fafff', repair: '#26db88', nitro: '#ffca2c',
};

export function pickupColor(kind: PickupKind): string {
  return colors[kind];
}

const icons = new Map<PickupKind, Path2D>();
const pools = new Map<string, HTMLCanvasElement>();
function glow(color: string) {
  let canvas = pools.get(color);
  if (canvas) return canvas;
  canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!;
  const halo = c.createRadialGradient(64, 64, 7, 64, 64, 64);
  halo.addColorStop(0, color + 'de');
  halo.addColorStop(0.36, color + '80');
  halo.addColorStop(1, color + '00');
  c.fillStyle = halo;
  c.fillRect(0, 0, 128, 128);
  pools.set(color, canvas);
  return canvas;
}

export function drawPickup(
  c: CanvasRenderingContext2D, p: PickupState, seconds: number, zoom: number, studio?: ToyStudio,
) {
  const color = colors[p.kind];
  let icon = icons.get(p.kind);
  if (!icon) {
    icon = new Path2D(symbols[p.kind]);
    icons.set(p.kind, icon);
  }
  const phase = seconds * 3.2 + p.id;
  const bob = Math.sin(phase);
  const scale = Math.min(1.25, Math.max(0.9, 0.82 / zoom));
  c.save();
  c.translate(p.x, p.y);
  c.scale(scale, scale);
  c.drawImage(glow(color), -45, -39, 90, 82);
  c.fillStyle = '#180f20a8';
  c.beginPath();
  c.ellipse(4, 9, 18 - bob, 9, -0.08, 0, Math.PI * 2);
  c.fill();
  c.translate(0, -5 + bob * 2.2);
  c.rotate(-0.09 + Math.cos(phase) * 0.045);
  if (!studio?.drawPickup(c, color)) {
    c.fillStyle = '#192630';
    c.strokeStyle = color;
    c.lineWidth = 3;
    c.beginPath();
    c.roundRect(-16, -14, 32, 28, 4);
    c.fill();
    c.stroke();
  }
  const glint = Math.max(0, Math.sin(phase * 0.54)) ** 10;
  if (glint > 0.02) {
    c.save();
    c.translate(-13, -13);
    c.globalAlpha = glint;
    c.fillStyle = '#fff9d6';
    c.beginPath();
    c.moveTo(-10, 0);
    for (const [x, y] of [[-1,-1],[0,-7],[1,-1],[10,0],[1,1],[0,7],[-1,1]]) c.lineTo(x,y);
    c.fill();
    c.restore();
  }
  c.scale(0.46, 0.43);
  c.translate(-32, -32);
  c.strokeStyle = '#161725';
  c.lineJoin = 'round';
  c.lineWidth = 4;
  c.stroke(icon);
  c.fillStyle = '#fffbea';
  c.fill(icon, 'evenodd');
  c.restore();
}
