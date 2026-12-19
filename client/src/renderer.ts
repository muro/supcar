import {
  CAR_LENGTH,
  CAR_WIDTH,
  CarState,
  GameEvent,
  GameState,
  MG_LOCK_DELAY,
  ORBIT_RADIUS,
  PickupState,
  TRACKS,
  TrackDefinition,
  TrackId,
} from '@supcar/shared';
import { CameraState } from './camera.js';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  ring?: boolean;
}

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface SkidMark {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  alpha: number;
}

export class GameRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private trackCache = new Map<TrackId, HTMLCanvasElement>();
  private particles: Particle[] = [];
  private popups: FloatingText[] = [];
  private skids: SkidMark[] = [];
  private prevWheelPos = new Map<string, { lx: number; ly: number; rx: number; ry: number }>();

  width = 1;
  height = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D Canvas context unavailable');
    this.ctx = ctx;
  }

  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    const targetW = Math.round(this.width * dpr);
    const targetH = Math.round(this.height * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  clearEffects(): void {
    this.particles = [];
    this.popups = [];
    this.skids = [];
    this.prevWheelPos.clear();
  }

  spawnEventEffects(ev: GameEvent): void {
    switch (ev.type) {
      case 'mg_fire':
        this.addParticle(ev.x, ev.y, (Math.random() - 0.5) * 90, (Math.random() - 0.5) * 90, 4, '#fff275', 0.08);
        break;
      case 'hit':
        for (let i = 0; i < 6; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 70 + Math.random() * 140;
          this.addParticle(ev.x, ev.y, Math.cos(ang) * spd, Math.sin(ang) * spd, 2.5, '#ffbe0b', 0.22);
        }
        break;
      case 'debris_hit':
        for (let i = 0; i < 10; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 65 + Math.random() * 165;
          const col = i % 2 === 0 ? '#94a3b8' : '#ff9f0a';
          this.addParticle(ev.x, ev.y, Math.cos(ang) * spd, Math.sin(ang) * spd, 3.2, col, 0.3);
        }
        if (ev.value) {
          this.addPopup(ev.x, ev.y - 14, `-${ev.value}`, '#ff9f0a');
        }
        break;
      case 'explosion':
      case 'wreck': {
        const radius = ev.value ?? 85;
        this.particles.push({
          x: ev.x,
          y: ev.y,
          vx: 0,
          vy: 0,
          size: radius * 0.25,
          color: ev.type === 'wreck' ? '#ff595e' : '#ff9f1c',
          alpha: 0.9,
          life: 0.34,
          maxLife: 0.34,
          ring: true,
        });
        const count = ev.type === 'wreck' ? 28 : 16;
        for (let i = 0; i < count; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 60 + Math.random() * (ev.type === 'wreck' ? 260 : 180);
          const palette = ['#ff3b30', '#ff9f0a', '#ffd60a', '#484f58', '#ffffff'];
          this.addParticle(
            ev.x,
            ev.y,
            Math.cos(ang) * spd,
            Math.sin(ang) * spd,
            3 + Math.random() * 5,
            palette[i % palette.length],
            0.35 + Math.random() * 0.38
          );
        }
        if (ev.label) {
          this.addPopup(ev.x, ev.y - 18, ev.label, '#ff595e');
        }
        break;
      }
      case 'intercept':
        this.addPopup(ev.x, ev.y - 12, 'INTERCEPT!', '#00f5d4');
        break;
      case 'pickup':
        for (let i = 0; i < 10; i++) {
          const ang = (i / 10) * Math.PI * 2;
          this.addParticle(ev.x, ev.y, Math.cos(ang) * 110, Math.sin(ang) * 110, 3.5, '#38ef7d', 0.3);
        }
        if (ev.label) {
          this.addPopup(ev.x, ev.y - 20, ev.label, '#70e000');
        }
        break;
      case 'checkpoint':
        if (ev.label) this.addPopup(ev.x, ev.y - 20, ev.label, '#00d4ff');
        break;
      case 'lap':
        if (ev.label) this.addPopup(ev.x, ev.y - 28, ev.label, '#ffd60a');
        break;
      case 'jump':
        for (let i = 0; i < 8; i++) {
          const ang = Math.random() * Math.PI * 2;
          this.addParticle(ev.x, ev.y, Math.cos(ang) * 80, Math.sin(ang) * 80, 4, '#d9e2ec', 0.25);
        }
        break;
    }
  }

  render(
    state: GameState | null,
    localPlayerId: string | null,
    cam: CameraState,
    dt: number,
    nowSec: number
  ): void {
    const ctx = this.ctx;
    const trackId: TrackId = state?.config.trackId ?? 'amiga_circuit';
    const track = TRACKS[trackId];

    // Fill backdrop
    ctx.fillStyle = track.theme.ground;
    ctx.fillRect(0, 0, this.width, this.height);

    ctx.save();
    ctx.translate(this.width * 0.5 + cam.shakeX, this.height * 0.5 + cam.shakeY);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    // 1. Pre-rendered crisp track bitmap
    const trackCanvas = this.getTrackCanvas(track);
    ctx.drawImage(trackCanvas, 0, 0);

    // 2. Animated boost pads & jump ramps
    this.drawBoostPads(ctx, track, nowSec);
    this.drawJumpRamps(ctx, track);

    // 3. Target checkpoint highlight for local player
    const localCar = state?.cars.find((c) => c.id === localPlayerId);
    if (state && localCar) {
      this.drawCheckpoints(ctx, track, localCar.nextCheckpoint, nowSec);
    } else {
      this.drawCheckpoints(ctx, track, 0, nowSec);
    }

    // 4. Skid marks
    this.drawSkidMarks(ctx);

    if (state) {
      // 5. Track & Wreck Debris
      for (const d of state.debris ?? []) {
        if (!d.active) continue;
        ctx.save();
        ctx.translate(d.x, d.y);
        ctx.rotate(d.angle);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
        ctx.beginPath();
        ctx.ellipse(2, 3, d.radius, d.radius * 0.78, 0, 0, Math.PI * 2);
        ctx.fill();
        if (d.temporary) {
          // Charred jagged car wreckage chunk
          ctx.fillStyle = '#334155';
          ctx.strokeStyle = '#ff9f0a';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(-11, -5);
          ctx.lineTo(4, -10);
          ctx.lineTo(12, 2);
          ctx.lineTo(-2, 10);
          ctx.lineTo(-10, 6);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          // Roadside hazard barrel / tire scrap
          ctx.fillStyle = '#475569';
          ctx.strokeStyle = '#fb923c';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, d.radius - 2, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#fb923c';
          ctx.fillRect(-5, -2, 10, 4);
        }
        ctx.restore();
      }

      // 5b. Pickups (weapons, repair, nitro)
      for (const p of state.pickups) {
        if (p.active) this.drawPickup(ctx, p, nowSec);
      }

      // 6. Mines
      for (const mine of state.mines) {
        const armed = mine.armTimer <= 0;
        const pulse = armed ? 0.55 + 0.45 * Math.sin(nowSec * 14) : 0.25;
        ctx.save();
        ctx.translate(mine.x, mine.y);
        if (armed) {
          ctx.beginPath();
          ctx.arc(0, 0, 16 + pulse * 5, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(255, 59, 48, ${0.28 + pulse * 0.4})`;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        ctx.fillStyle = '#1f242c';
        ctx.beginPath();
        ctx.arc(0, 0, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#9aa5b1';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = armed ? '#ff3b30' : '#ff9f0a';
        ctx.beginPath();
        ctx.arc(0, 0, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 7. Update & spawn continuous car trails (skids, smoke, boost flames)
      this.updateCarTrails(state, dt);

      // 8. Cars (sorted by jump height z so jumping cars visibly pass OVER lower cars!)
      const sortedCars = [...state.cars].sort((a, b) => a.z - b.z);
      for (const car of sortedCars) {
        this.drawCar(ctx, car, car.id === localPlayerId, nowSec);
      }

      // 9. Auto-MG target lock sightline for local car
      if (localCar && localCar.alive && localCar.mgTargetId) {
        const target = state.cars.find((c) => c.id === localCar.mgTargetId);
        if (target && target.alive) {
          this.drawAimLock(ctx, localCar, target);
        }
      }

      // 10. Bullets (Death Rally bright hot tracers)
      ctx.lineCap = 'round';
      for (const b of state.bullets) {
        ctx.strokeStyle = '#fff3b0';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - b.vx * 0.022, b.y - b.vy * 0.022);
        ctx.stroke();
      }

      // 11. Track-Following Missiles
      for (const m of state.missiles) {
        // Smoke trail
        if (Math.random() < 0.65) {
          this.addParticle(
            m.x - Math.cos(m.angle) * 14,
            m.y - Math.sin(m.angle) * 14,
            (Math.random() - 0.5) * 28,
            (Math.random() - 0.5) * 28,
            4.5,
            '#cbd5e1',
            0.28
          );
        }
        ctx.save();
        ctx.translate(m.x, m.y);
        ctx.rotate(m.angle);
        // Flame
        ctx.fillStyle = '#ffbe0b';
        ctx.beginPath();
        ctx.moveTo(-10, -3.5);
        ctx.lineTo(-22 - Math.random() * 6, 0);
        ctx.lineTo(-10, 3.5);
        ctx.closePath();
        ctx.fill();
        // Body
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(-10, -4, 18, 8);
        // Red nose cone
        ctx.fillStyle = '#ff3b30';
        ctx.beginPath();
        ctx.moveTo(8, -4.5);
        ctx.lineTo(16, 0);
        ctx.lineTo(8, 4.5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // 12. Particles & floating combat popups
    this.updateAndDrawParticles(ctx, dt);
    this.updateAndDrawPopups(ctx, dt);

    ctx.restore();

    // 13. Screen-space overlays: next checkpoint edge arrow + compact minimap
    if (state && state.phase !== 'lobby') {
      if (localCar && localCar.alive) {
        this.drawOffscreenCheckpointPointer(ctx, track, localCar, cam);
      }
      this.drawMinimap(ctx, track, state, localPlayerId);
    }
  }

  private getTrackCanvas(track: TrackDefinition): HTMLCanvasElement {
    const cached = this.trackCache.get(track.id);
    if (cached) return cached;

    const off = document.createElement('canvas');
    off.width = track.worldWidth;
    off.height = track.worldHeight;
    const c = off.getContext('2d')!;

    // Ground base + subtle retro Amiga/Death Rally grid texture
    c.fillStyle = track.theme.ground;
    c.fillRect(0, 0, track.worldWidth, track.worldHeight);
    c.strokeStyle = track.theme.groundAccent;
    c.lineWidth = 2;
    for (let x = 0; x < track.worldWidth; x += 96) {
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x, track.worldHeight);
      c.stroke();
    }
    for (let y = 0; y < track.worldHeight; y += 96) {
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(track.worldWidth, y);
      c.stroke();
    }

    const traceLoop = () => {
      c.beginPath();
      const first = track.samples[0];
      c.moveTo(first.x, first.y);
      for (let i = 1; i < track.samples.length; i++) {
        c.lineTo(track.samples[i].x, track.samples[i].y);
      }
      c.closePath();
    };

    c.lineJoin = 'round';
    c.lineCap = 'round';

    // Outer barrier rim
    traceLoop();
    c.strokeStyle = track.theme.barrier;
    c.lineWidth = (track.roadHalfWidth + track.shoulderWidth + 10) * 2;
    c.stroke();

    // Gravel / dirt shoulder
    traceLoop();
    c.strokeStyle = track.theme.shoulder;
    c.lineWidth = (track.roadHalfWidth + track.shoulderWidth) * 2;
    c.stroke();

    // Racing kerbs (alternating red/white or yellow/black blocks along road edge)
    traceLoop();
    c.strokeStyle = track.theme.kerbA;
    c.lineWidth = (track.roadHalfWidth + 10) * 2;
    c.stroke();

    c.save();
    c.lineCap = 'butt';
    traceLoop();
    c.strokeStyle = track.theme.kerbB;
    c.lineWidth = (track.roadHalfWidth + 10) * 2;
    c.setLineDash([34, 34]);
    c.stroke();
    c.restore();

    // Main asphalt road surface
    traceLoop();
    c.strokeStyle = track.theme.asphalt;
    c.lineWidth = track.roadHalfWidth * 2;
    c.stroke();

    // Subtle darker rubber racing groove
    traceLoop();
    c.strokeStyle = 'rgba(0,0,0,0.16)';
    c.lineWidth = track.roadHalfWidth * 0.9;
    c.stroke();

    // Center dashed lane marker
    traceLoop();
    c.strokeStyle = track.theme.asphaltLine;
    c.lineWidth = 4;
    c.setLineDash([24, 30]);
    c.stroke();
    c.setLineDash([]);

    // Start / Finish checkered strip at Checkpoint 0
    const start = track.checkpoints[0];
    c.save();
    c.translate(start.x, start.y);
    c.rotate(Math.atan2(start.ty, start.tx));
    const rows = 2;
    const cols = 12;
    const cellW = 14;
    const cellH = (track.roadHalfWidth * 2) / cols;
    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        c.fillStyle = (r + col) % 2 === 0 ? '#f8fafc' : '#111827';
        c.fillRect(-cellW + r * cellW, -track.roadHalfWidth + col * cellH, cellW, cellH);
      }
    }
    c.restore();

    this.trackCache.set(track.id, off);
    return off;
  }

  private drawBoostPads(ctx: CanvasRenderingContext2D, track: TrackDefinition, nowSec: number): void {
    const phase = (nowSec * 3.5) % 1;
    for (const pad of track.boostPads) {
      ctx.save();
      ctx.translate(pad.x, pad.y);
      ctx.rotate(pad.angle);
      ctx.fillStyle = 'rgba(0, 212, 255, 0.16)';
      ctx.strokeStyle = '#00d4ff';
      ctx.lineWidth = 2;
      ctx.fillRect(-pad.length / 2, -pad.width / 2, pad.length, pad.width);
      ctx.strokeRect(-pad.length / 2, -pad.width / 2, pad.length, pad.width);

      // Scrolling glowing chevrons
      for (let i = -1; i <= 1; i++) {
        const cx = i * 28 + (phase - 0.5) * 28;
        ctx.strokeStyle = i === 1 ? '#ffd60a' : '#00f5d4';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(cx - 10, -pad.width * 0.32);
        ctx.lineTo(cx + 8, 0);
        ctx.lineTo(cx - 10, pad.width * 0.32);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawJumpRamps(ctx: CanvasRenderingContext2D, track: TrackDefinition): void {
    for (const ramp of track.jumpRamps) {
      ctx.save();
      ctx.translate(ramp.x, ramp.y);
      ctx.rotate(ramp.angle);
      const grad = ctx.createLinearGradient(-ramp.length / 2, 0, ramp.length / 2, 0);
      grad.addColorStop(0, '#3b4252');
      grad.addColorStop(0.75, '#7f8c9b');
      grad.addColorStop(1, '#ffd60a');
      ctx.fillStyle = grad;
      ctx.fillRect(-ramp.length / 2, -ramp.width / 2, ramp.length, ramp.width);

      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 2;
      ctx.strokeRect(-ramp.length / 2, -ramp.width / 2, ramp.length, ramp.width);

      // Ramp direction arrows
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.lineWidth = 3;
      for (const offset of [-18, 12]) {
        ctx.beginPath();
        ctx.moveTo(offset - 8, -22);
        ctx.lineTo(offset + 10, 0);
        ctx.lineTo(offset - 8, 22);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawCheckpoints(
    ctx: CanvasRenderingContext2D,
    track: TrackDefinition,
    activeIndex: number,
    nowSec: number
  ): void {
    const pulse = 0.65 + 0.35 * Math.sin(nowSec * 7);
    for (const cp of track.checkpoints) {
      const isNext = cp.index === activeIndex;
      if (!isNext && cp.index !== 0) continue;

      ctx.save();
      ctx.translate(cp.x, cp.y);
      ctx.rotate(Math.atan2(cp.ty, cp.tx));
      if (isNext) {
        ctx.strokeStyle = `rgba(0, 245, 212, ${0.45 + pulse * 0.45})`;
        ctx.lineWidth = 8;
        ctx.beginPath();
        ctx.moveTo(0, -track.roadHalfWidth);
        ctx.lineTo(0, track.roadHalfWidth);
        ctx.stroke();

        // Pylons
        ctx.fillStyle = '#00f5d4';
        ctx.beginPath();
        ctx.arc(0, -track.roadHalfWidth - 6, 8, 0, Math.PI * 2);
        ctx.arc(0, track.roadHalfWidth + 6, 8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawPickup(ctx: CanvasRenderingContext2D, p: PickupState, nowSec: number): void {
    const bob = Math.sin(nowSec * 5 + p.id) * 2.5;
    const colors: Record<PickupState['kind'], { bg: string; glow: string; label: string }> = {
      track_missile: { bg: '#ff3b30', glow: 'rgba(255, 59, 48, 0.35)', label: 'M' },
      mine: { bg: '#ff9f0a', glow: 'rgba(255, 159, 10, 0.35)', label: 'X' },
      orbit_missiles: { bg: '#00d4ff', glow: 'rgba(0, 212, 255, 0.35)', label: 'O' },
      repair: { bg: '#32d74b', glow: 'rgba(50, 215, 75, 0.38)', label: '+' },
      nitro: { bg: '#ffd60a', glow: 'rgba(255, 214, 10, 0.38)', label: 'N' },
    };
    const style = colors[p.kind];

    ctx.save();
    ctx.translate(p.x, p.y + bob);

    // Glow halo
    ctx.fillStyle = style.glow;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.fill();

    // Crate body
    ctx.rotate(nowSec * 1.1 + p.id);
    ctx.fillStyle = '#111827';
    ctx.strokeStyle = style.bg;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-13, -13, 26, 26, 6);
    ctx.fill();
    ctx.stroke();

    // Unrotate for crisp icon
    ctx.rotate(-(nowSec * 1.1 + p.id));
    ctx.fillStyle = style.bg;
    if (p.kind === 'repair') {
      ctx.fillRect(-3, -8, 6, 16);
      ctx.fillRect(-8, -3, 16, 6);
    } else if (p.kind === 'nitro') {
      ctx.beginPath();
      ctx.moveTo(2, -9);
      ctx.lineTo(-6, 1);
      ctx.lineTo(0, 1);
      ctx.lineTo(-2, 9);
      ctx.lineTo(6, -1);
      ctx.lineTo(0, -1);
      ctx.closePath();
      ctx.fill();
    } else if (p.kind === 'track_missile') {
      ctx.beginPath();
      ctx.moveTo(9, 0);
      ctx.lineTo(-7, -6);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-7, 6);
      ctx.closePath();
      ctx.fill();
    } else if (p.kind === 'orbit_missiles') {
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI * 2) / 3 + nowSec * 2;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 6.5, Math.sin(a) * 6.5, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Mine spiky dot
      ctx.beginPath();
      ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = style.bg;
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * -9, Math.sin(a) * -9);
        ctx.lineTo(Math.cos(a) * 9, Math.sin(a) * 9);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawCar(
    ctx: CanvasRenderingContext2D,
    car: CarState,
    isLocal: boolean,
    nowSec: number
  ): void {
    if (!car.alive) {
      // Charred wreck hull while waiting to respawn
      ctx.save();
      ctx.translate(car.x, car.y);
      ctx.rotate(car.angle);
      ctx.fillStyle = '#1f2329';
      ctx.beginPath();
      ctx.roundRect(-CAR_LENGTH / 2, -CAR_WIDTH / 2, CAR_LENGTH, CAR_WIDTH, 5);
      ctx.fill();
      ctx.strokeStyle = '#ff595e';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
      return;
    }

    const jumpScale = 1 + car.z * 0.0085;
    const shadowOffset = 4 + car.z * 0.65;
    const isHeavy = car.carClass === 'heavy';
    const isLight = car.carClass === 'light';
    const carLen = isHeavy ? CAR_LENGTH + 4 : isLight ? CAR_LENGTH - 2 : CAR_LENGTH;
    const carWid = isHeavy ? CAR_WIDTH + 5 : isLight ? CAR_WIDTH - 2 : CAR_WIDTH;

    // Ground drop shadow (shifts when airborne off a jump ramp!)
    ctx.save();
    ctx.translate(car.x + shadowOffset, car.y + shadowOffset);
    ctx.rotate(car.angle);
    ctx.fillStyle = `rgba(0, 0, 0, ${Math.max(0.18, 0.42 - car.z * 0.004)})`;
    ctx.beginPath();
    ctx.roundRect(-carLen / 2, -carWid / 2, carLen, carWid, 6);
    ctx.fill();
    ctx.restore();

    // Car body
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.scale(jumpScale, jumpScale);
    ctx.rotate(car.angle);

    // Nitro exhaust flames
    if (car.boosting) {
      const fl = 14 + Math.random() * 14;
      ctx.fillStyle = '#00f5d4';
      ctx.beginPath();
      ctx.moveTo(-carLen / 2, -7);
      ctx.lineTo(-carLen / 2 - fl, -4);
      ctx.lineTo(-carLen / 2, -1);
      ctx.moveTo(-carLen / 2, 1);
      ctx.lineTo(-carLen / 2 - fl, 4);
      ctx.lineTo(-carLen / 2, 7);
      ctx.fill();
    }

    // Tires
    ctx.fillStyle = '#0c0f14';
    ctx.fillRect(-16, -carWid / 2 - 2.5, 11, 4);
    ctx.fillRect(6, -carWid / 2 - 2.5, 11, 4);
    ctx.fillRect(-16, carWid / 2 - 1.5, 11, 4);
    ctx.fillRect(6, carWid / 2 - 1.5, 11, 4);

    // Armored rally chassis
    ctx.fillStyle = car.color;
    ctx.beginPath();
    ctx.roundRect(-carLen / 2, -carWid / 2, carLen, carWid, isHeavy ? 4 : 7);
    ctx.fill();

    // Dark outline + local player subtle highlight
    ctx.strokeStyle = isLocal ? '#ffffff' : isHeavy ? '#94a3b8' : '#111827';
    ctx.lineWidth = isLocal ? 2.2 : isHeavy ? 2.2 : 1.6;
    ctx.stroke();

    // Racing stripe
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fillRect(-carLen / 2 + 2, -3.5, carLen - 6, 7);

    // Tinted cabin / windshield
    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.roundRect(-9, -carWid / 2 + 4, 19, carWid - 8, 4);
    ctx.fill();

    // Windshield glare
    ctx.fillStyle = 'rgba(180, 230, 255, 0.35)';
    ctx.fillRect(4, -carWid / 2 + 5.5, 4, carWid - 11);

    // Class-distinctive hardware: Heavy armored bull-bar & roof plating, or Light rear spoiler
    if (isHeavy) {
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(carLen / 2 - 1, -carWid / 2 - 1, 4.5, carWid + 2);
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.65)';
      ctx.lineWidth = 2;
      ctx.strokeRect(-carLen / 2 + 5, -carWid / 2 + 2, 8, carWid - 4);
    } else if (isLight) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-carLen / 2 - 2, -carWid / 2 + 1, 4, carWid - 2);
    }

    // Hood-mounted Twin Machine Gun Barrels
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(carLen / 2 - 4, -7.5, 9, 2.5);
    ctx.fillRect(carLen / 2 - 4, 5, 9, 2.5);

    // Headlight cones
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(carLen / 2 - 2, -carWid / 2 + 2, 3, 4);
    ctx.fillRect(carLen / 2 - 2, carWid / 2 - 6, 3, 4);

    // Stop-in-place Field Repair glowing green ring!
    if (car.repairing) {
      const ratio = Math.max(0, Math.min(1, car.hp / Math.max(1, car.maxHp)));
      ctx.strokeStyle = 'rgba(50, 215, 75, 0.28)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, carLen * 0.72, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#32d74b';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, carLen * 0.72, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
      ctx.stroke();
    }

    // Spawn protection bubble
    if (car.shieldTimer > 0) {
      ctx.strokeStyle = `rgba(0, 245, 212, ${0.5 + 0.4 * Math.sin(nowSec * 16)})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, carLen * 0.68, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();

    // Orbiting Missiles flying around the car!
    if (car.orbitMissiles.length > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(0, 212, 255, 0.25)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(car.x, car.y, ORBIT_RADIUS, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      for (const om of car.orbitMissiles) {
        const ox = car.x + Math.cos(om.angleOffset) * ORBIT_RADIUS;
        const oy = car.y + Math.sin(om.angleOffset) * ORBIT_RADIUS;
        const tang = om.angleOffset + Math.PI * 0.5;
        ctx.save();
        ctx.translate(ox, oy);
        ctx.rotate(tang);
        ctx.fillStyle = '#00f5d4';
        ctx.beginPath();
        ctx.moveTo(10, 0);
        ctx.lineTo(-7, -5);
        ctx.lineTo(-4, 0);
        ctx.lineTo(-7, 5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffd60a';
        ctx.beginPath();
        ctx.arc(-7, 0, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    // Floating Name + Compact Health Bar
    const barY = car.y - 30 - car.z * 0.35;
    const barW = 36;
    const hpRatio = Math.max(0, car.hp / car.maxHp);
    ctx.fillStyle = 'rgba(10, 14, 20, 0.72)';
    ctx.fillRect(car.x - barW / 2, barY, barW, 5);
    ctx.fillStyle = hpRatio > 0.5 ? '#32d74b' : hpRatio > 0.25 ? '#ffd60a' : '#ff3b30';
    ctx.fillRect(car.x - barW / 2 + 1, barY + 1, (barW - 2) * hpRatio, 3);

    ctx.font = '700 10px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = isLocal ? '#ffffff' : 'rgba(241, 245, 249, 0.85)';
    ctx.fillText(car.name, car.x, barY - 3);
  }

  private drawAimLock(ctx: CanvasRenderingContext2D, car: CarState, target: CarState): void {
    const progress = Math.min(1, car.mgLockTime / MG_LOCK_DELAY);
    const locked = progress >= 1;

    ctx.save();
    ctx.strokeStyle = locked ? 'rgba(255, 59, 48, 0.85)' : 'rgba(255, 214, 10, 0.55)';
    ctx.lineWidth = locked ? 2 : 1.4;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(car.x + Math.cos(car.angle) * 24, car.y + Math.sin(car.angle) * 24);
    ctx.lineTo(target.x, target.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Contracting lock diamond on target
    const rad = 28 - progress * 8;
    ctx.translate(target.x, target.y);
    ctx.rotate(Math.PI / 4);
    ctx.strokeRect(-rad * 0.7, -rad * 0.7, rad * 1.4, rad * 1.4);
    ctx.restore();
  }

  private updateCarTrails(state: GameState, _dt: number): void {
    for (const car of state.cars) {
      if (!car.alive || car.z > 2) {
        this.prevWheelPos.delete(car.id);
        continue;
      }

      const fx = Math.cos(car.angle);
      const fy = Math.sin(car.angle);
      const rx = -fy;
      const ry = fx;
      const lx = car.x - fx * 14 - rx * 9;
      const ly = car.y - fy * 14 - ry * 9;
      const wx = car.x - fx * 14 + rx * 9;
      const wy = car.y - fy * 14 + ry * 9;

      const prev = this.prevWheelPos.get(car.id);
      if (car.drifting && prev && Math.hypot(lx - prev.lx, ly - prev.ly) < 40) {
        this.skids.push({ x1: prev.lx, y1: prev.ly, x2: lx, y2: ly, alpha: 0.42 });
        this.skids.push({ x1: prev.rx, y1: prev.ry, x2: wx, y2: wy, alpha: 0.42 });
        if (this.skids.length > 360) this.skids.splice(0, 20);
      }
      this.prevWheelPos.set(car.id, { lx, ly, rx: wx, ry: wy });

      // Damage smoke & embers when HP < 45% (classic Death Rally visual feedback!)
      if (car.hp < 45 && Math.random() < (car.hp < 22 ? 0.55 : 0.25)) {
        this.addParticle(
          car.x + fx * 10 + (Math.random() - 0.5) * 6,
          car.y + fy * 10 + (Math.random() - 0.5) * 6,
          (Math.random() - 0.5) * 30,
          (Math.random() - 0.5) * 30,
          4 + Math.random() * 4,
          car.hp < 22 && Math.random() < 0.4 ? '#ff595e' : '#64748b',
          0.42
        );
      }
    }
  }

  private drawSkidMarks(ctx: CanvasRenderingContext2D): void {
    if (this.skids.length === 0) return;
    ctx.lineWidth = 3;
    for (const s of this.skids) {
      ctx.strokeStyle = `rgba(12, 14, 18, ${s.alpha})`;
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      ctx.stroke();
    }
  }

  private addParticle(
    x: number,
    y: number,
    vx: number,
    vy: number,
    size: number,
    color: string,
    life: number
  ): void {
    if (this.particles.length > 260) this.particles.shift();
    this.particles.push({ x, y, vx, vy, size, color, alpha: 1, life, maxLife: life });
  }

  private addPopup(x: number, y: number, text: string, color: string): void {
    this.popups.push({ x, y, text, color, life: 1.05, maxLife: 1.05 });
    if (this.popups.length > 24) this.popups.shift();
  }

  private updateAndDrawParticles(ctx: CanvasRenderingContext2D, dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      const ratio = p.life / p.maxLife;
      if (p.ring) {
        const radius = p.size + (1 - ratio) * p.size * 3.2;
        ctx.strokeStyle = p.color;
        ctx.globalAlpha = ratio * 0.8;
        ctx.lineWidth = 4 * ratio;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.94;
        p.vy *= 0.94;
        ctx.fillStyle = p.color;
        ctx.globalAlpha = ratio;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.4 + ratio * 0.6), 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
  }

  private updateAndDrawPopups(ctx: CanvasRenderingContext2D, dt: number): void {
    ctx.font = '800 14px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.life -= dt;
      pop.y -= 36 * dt;
      if (pop.life <= 0) {
        this.popups.splice(i, 1);
        continue;
      }
      ctx.globalAlpha = Math.min(1, pop.life * 1.5);
      ctx.fillStyle = '#0b0f14';
      ctx.fillText(pop.text, pop.x + 1.5, pop.y + 1.5);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
      ctx.globalAlpha = 1;
    }
  }

  private drawOffscreenCheckpointPointer(
    ctx: CanvasRenderingContext2D,
    track: TrackDefinition,
    car: CarState,
    cam: CameraState
  ): void {
    const cp = track.checkpoints[car.nextCheckpoint];
    const sx = (cp.x - cam.x) * cam.zoom + this.width * 0.5;
    const sy = (cp.y - cam.y) * cam.zoom + this.height * 0.5;
    const margin = 46;
    if (sx > margin && sx < this.width - margin && sy > margin && sy < this.height - margin) {
      return;
    }

    const ang = Math.atan2(sy - this.height * 0.5, sx - this.width * 0.5);
    const radiusX = this.width * 0.5 - margin;
    const radiusY = this.height * 0.5 - margin;
    const px = this.width * 0.5 + Math.cos(ang) * Math.min(radiusX, radiusY * 1.25);
    const py = this.height * 0.5 + Math.sin(ang) * Math.min(radiusY, radiusX * 1.25);

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ang);
    ctx.fillStyle = '#00f5d4';
    ctx.beginPath();
    ctx.moveTo(12, 0);
    ctx.lineTo(-8, -8);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-8, 8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawMinimap(
    ctx: CanvasRenderingContext2D,
    track: TrackDefinition,
    state: GameState,
    localPlayerId: string | null
  ): void {
    const mapW = this.width < 520 ? 96 : 138;
    const mapH = Math.round(mapW * (track.worldHeight / track.worldWidth));
    const padX = 14;
    const padY = this.width < 520 ? 58 : 66;
    const x0 = this.width - mapW - padX;
    const y0 = padY;

    ctx.save();
    ctx.fillStyle = 'rgba(13, 17, 23, 0.72)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x0, y0, mapW, mapH, 10);
    ctx.fill();
    ctx.stroke();

    const scaleX = (mapW - 14) / track.worldWidth;
    const scaleY = (mapH - 14) / track.worldHeight;

    ctx.beginPath();
    for (let i = 0; i < track.samples.length; i += 2) {
      const s = track.samples[i];
      const mx = x0 + 7 + s.x * scaleX;
      const my = y0 + 7 + s.y * scaleY;
      if (i === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    }
    ctx.closePath();
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.45)';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Active next checkpoint dot
    const localCar = state.cars.find((c) => c.id === localPlayerId);
    if (localCar) {
      const cp = track.checkpoints[localCar.nextCheckpoint];
      ctx.fillStyle = '#00f5d4';
      ctx.beginPath();
      ctx.arc(x0 + 7 + cp.x * scaleX, y0 + 7 + cp.y * scaleY, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Cars
    for (const car of state.cars) {
      if (!car.alive) continue;
      const cx = x0 + 7 + car.x * scaleX;
      const cy = y0 + 7 + car.y * scaleY;
      const isMe = car.id === localPlayerId;
      ctx.fillStyle = isMe ? '#ffffff' : car.color;
      ctx.beginPath();
      ctx.arc(cx, cy, isMe ? 4 : 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }
}
