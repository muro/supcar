import type { ToyStudio } from './toybox/studio.js';
import {
  BossState,
  CAR_LENGTH,
  CAR_WIDTH,
  CarState,
  evaluateDrawbridge,
  evaluatePendulum,
  evaluateTrainCrossing,
  FLARE_DODGE_WINDOW_DIST,
  FlameColorId,
  GameEvent,
  GameState,
  HazardSwitchDef,
  HazardSwitchState,
  JumpRampDef,
  MG_LOCK_DELAY,
  ORBIT_RADIUS,
  PickupState,
  PropState,
  RIPSAW_RADIUS,
  SurfaceZoneState,
  TRACKS,
  TrackDefinition,
  TrackId,
} from '@supcar/shared';
import { cameraBounds, CameraState } from './camera.js';
import { GameFeelEngine } from './feel.js';
import { RaceResolution } from './resolution.js';
import {
  StyleTextureBank,
  VISUAL_STYLES,
  VisualStyleId,
  VisualStyleSpec,
} from './themes.js';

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

const FLAME_PALETTE: Record<FlameColorId, [string, string]> = {
  classic: ['#ff9f0a', '#fff275'],
  cyan: ['#00d4ff', '#a5f3fc'],
  lime: ['#32d74b', '#d9f99d'],
  violet: ['#bf5af2', '#f5d0fe'],
  gold: ['#ffd60a', '#ffffff'],
};

export class GameRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly resolution = new RaceResolution();
  private sizeChanged = true;
  private trackCache?: { id: TrackId; canvas: HTMLCanvasElement };
  private scorchCanvas: HTMLCanvasElement | null = null;
  private scorchCtx: CanvasRenderingContext2D | null = null;
  private scorchTrackId: TrackId | null = null;
  private grainCanvas: HTMLCanvasElement | null = null;
  private styleId: VisualStyleId = 'toybox';
  private readonly textureBank: StyleTextureBank;
  private particles: Particle[] = [];
  private popups: FloatingText[] = [];
  private skids: SkidMark[] = [];
  private prevWheelPos = new Map<string, { lx: number; ly: number; rx: number; ry: number }>();

  width = 1;
  height = 1;

  constructor(canvas: HTMLCanvasElement, initialStyle: VisualStyleId = 'toybox', private readonly studio?: ToyStudio) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D Canvas context unavailable');
    this.ctx = ctx;
    new ResizeObserver(() => { this.sizeChanged = true; }).observe(canvas);
    this.styleId = initialStyle;
    this.textureBank = new StyleTextureBank((loadedStyle) => {
      if (loadedStyle === this.styleId) this.trackCache = undefined;
    });
    this.textureBank.getTextures(initialStyle);
  }

  setStyle(styleId: VisualStyleId): void {
    if (this.styleId === styleId) return;
    this.styleId = styleId;
    this.trackCache = undefined;
    this.textureBank.getTextures(styleId);
  }

  getStyle(): VisualStyleId {
    return this.styleId;
  }

  private get styleSpec(): VisualStyleSpec {
    return VISUAL_STYLES[this.styleId];
  }

  private ensureScorchCanvas(track: TrackDefinition): void {
    if (this.scorchCanvas && this.scorchTrackId === track.id) return;
    const off = document.createElement('canvas');
    off.width = track.worldWidth;
    off.height = track.worldHeight;
    this.scorchCanvas = off;
    this.scorchCtx = off.getContext('2d');
    this.scorchTrackId = track.id;
  }

  private stampScorch(x: number, y: number, radius: number, dark = 0.34): void {
    if (!this.scorchCtx) return;
    const g = this.scorchCtx.createRadialGradient(x, y, radius * 0.12, x, y, radius);
    g.addColorStop(0, `rgba(10, 12, 16, ${dark})`);
    g.addColorStop(0.55, `rgba(22, 18, 16, ${dark * 0.65})`);
    g.addColorStop(1, 'rgba(10, 12, 16, 0)');
    this.scorchCtx.fillStyle = g;
    this.scorchCtx.beginPath();
    this.scorchCtx.arc(x, y, radius, 0, Math.PI * 2);
    this.scorchCtx.fill();
  }

  private getGrainCanvas(): HTMLCanvasElement {
    if (this.grainCanvas) return this.grainCanvas;
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d')!;
    const img = g.createImageData(128, 128);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() > 0.5 ? 255 : 0;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 28;
    }
    g.putImageData(img, 0, 0);
    this.grainCanvas = c;
    return c;
  }

  resize(dt: number): void {
    if (this.sizeChanged) {
      const rect = this.canvas.getBoundingClientRect();
      this.width = Math.max(1, rect.width);
      this.height = Math.max(1, rect.height);
      this.sizeChanged = false;
      this.resolution.reset();
    }
    const dpr = this.resolution.sample(window.devicePixelRatio || 1, dt);
    const targetW = Math.round(this.width * dpr);
    const targetH = Math.round(this.height * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
    this.ctx.setTransform(targetW / this.width, 0, 0, targetH / this.height, 0, 0);
  }

  clearEffects(): void {
    this.resolution.reset();
    this.particles = [];
    this.popups = [];
    this.skids = [];
    this.prevWheelPos.clear();
    if (this.scorchCtx && this.scorchCanvas) {
      this.scorchCtx.clearRect(0, 0, this.scorchCanvas.width, this.scorchCanvas.height);
    }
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
      case 'barrier_break':
        for (let i = 0; i < 12; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 65 + Math.random() * 175;
          const col = i % 2 === 0 ? '#94a3b8' : '#ffd60a';
          this.addParticle(ev.x, ev.y, Math.cos(ang) * spd, Math.sin(ang) * spd, 3.5, col, 0.32);
        }
        if (ev.label) this.addPopup(ev.x, ev.y - 16, ev.label, '#ffd60a');
        else if (ev.value) this.addPopup(ev.x, ev.y - 14, `-${ev.value}`, '#ff9f0a');
        break;
      case 'emp_pulse':
      case 'water_shock':
        this.particles.push({
          x: ev.x,
          y: ev.y,
          vx: 0,
          vy: 0,
          size: (ev.value ?? 160) * 0.3,
          color: '#00f5d4',
          alpha: 0.95,
          life: 0.38,
          maxLife: 0.38,
          ring: true,
        });
        for (let i = 0; i < 14; i++) {
          const ang = (i / 14) * Math.PI * 2;
          this.addParticle(ev.x, ev.y, Math.cos(ang) * 210, Math.sin(ang) * 210, 3.5, '#38bdf8', 0.3);
        }
        if (ev.label) this.addPopup(ev.x, ev.y - 20, ev.label, '#00f5d4');
        break;
      case 'horn':
        this.particles.push({
          x: ev.x,
          y: ev.y,
          vx: 0,
          vy: 0,
          size: 16,
          color: '#ffd60a',
          alpha: 0.85,
          life: 0.32,
          maxLife: 0.32,
          ring: true,
        });
        break;
      case 'melee_cleave':
      case 'scythe_grind':
        for (let i = 0; i < 10; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 90 + Math.random() * 170;
          this.addParticle(ev.x, ev.y, Math.cos(ang) * spd, Math.sin(ang) * spd, 3.2, '#ffffff', 0.24);
        }
        if (ev.label) this.addPopup(ev.x, ev.y - 18, ev.label, '#ffd60a');
        break;
      case 'launch':
        for (let i = 0; i < 18; i++) {
          const a = i * Math.PI / 9;
          const speed = i % 2 ? 360 : 220;
          this.addParticle(ev.x, ev.y, Math.cos(a) * speed, Math.sin(a) * speed,
            6, i % 2 ? '#ff5b24' : '#ffdf1b', 0.38);
        }
        this.addPopup(ev.x, ev.y - 28, 'LAUNCH!', '#ffda22');
        break;
      case 'recovery':
      case 'flare_dodge':
      case 'slingshot':
        for (let i = 0; i < 10; i++) {
          const ang = Math.random() * Math.PI * 2;
          this.addParticle(ev.x, ev.y, Math.cos(ang) * 140, Math.sin(ang) * 140, 4, '#fff275', 0.34);
        }
        if (ev.label) this.addPopup(ev.x, ev.y - 22, ev.label, '#00f5d4');
        break;
      case 'oil_ignite':
        for (let i = 0; i < 14; i++) {
          const ang = Math.random() * Math.PI * 2;
          this.addParticle(ev.x, ev.y, Math.cos(ang) * 120, Math.sin(ang) * 120, 5, '#ff9f0a', 0.42);
        }
        if (ev.label) this.addPopup(ev.x, ev.y - 18, ev.label, '#ff9f0a');
        break;
      case 'water_splash':
      case 'steam_puff':
        for (let i = 0; i < 14; i++) {
          const ang = Math.random() * Math.PI * 2;
          const col = ev.type === 'steam_puff' ? '#e2e8f0' : '#38bdf8';
          this.addParticle(ev.x, ev.y, Math.cos(ang) * 130, Math.sin(ang) * 130, 5, col, 0.45);
        }
        if (ev.label) this.addPopup(ev.x, ev.y - 18, ev.label, '#38bdf8');
        break;
      case 'explosion':
      case 'wreck':
      case 'supersonic_demo':
      case 'boss_plate_break':
      case 'boss_defeated': {
        const radius = ev.value ?? 85;
        this.stampScorch(ev.x, ev.y, ev.type === 'wreck' || ev.type === 'supersonic_demo' ? 42 : 28, 0.42);
        const pal = this.styleSpec.palette.explosionColors;
        this.particles.push({
          x: ev.x,
          y: ev.y,
          vx: 0,
          vy: 0,
          size: radius * 0.28,
          color: ev.type === 'supersonic_demo' ? '#00f5d4' : pal[0] ?? '#ff595e',
          alpha: 0.95,
          life: 0.38,
          maxLife: 0.38,
          ring: true,
        });
        const count = ev.type === 'wreck' || ev.type === 'boss_defeated' || ev.type === 'supersonic_demo' ? 32 : 18;
        for (let i = 0; i < count; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 70 + Math.random() * (ev.type === 'wreck' || ev.type === 'supersonic_demo' ? 280 : 190);
          this.addParticle(
            ev.x,
            ev.y,
            Math.cos(ang) * spd,
            Math.sin(ang) * spd,
            3.5 + Math.random() * 5.5,
            pal[i % pal.length],
            0.35 + Math.random() * 0.4
          );
        }
        if (ev.label) this.addPopup(ev.x, ev.y - 18, ev.label, ev.type === 'supersonic_demo' ? '#00f5d4' : '#ff595e');
        break;
      }
      case 'announce':
        if (ev.label) this.addPopup(ev.x, ev.y - 24, ev.label, '#ffd60a');
        break;
      case 'intercept':
        this.addPopup(ev.x, ev.y - 12, 'INTERCEPT!', '#00f5d4');
        break;
      case 'pickup':
      case 'crown_bank':
        for (let i = 0; i < 10; i++) {
          const ang = (i / 10) * Math.PI * 2;
          this.addParticle(ev.x, ev.y, Math.cos(ang) * 110, Math.sin(ang) * 110, 3.5, '#38ef7d', 0.3);
        }
        if (ev.label) this.addPopup(ev.x, ev.y - 20, ev.label, '#70e000');
        break;
      case 'checkpoint':
        if (ev.label) this.addPopup(ev.x, ev.y - 20, ev.label, '#00d4ff');
        break;
      case 'lap':
      case 'bomb_pass':
      case 'supply_drop':
        if (ev.label) this.addPopup(ev.x, ev.y - 26, ev.label, '#ffd60a');
        break;
      case 'jump':
        for (let i = 0; i < 8; i++) {
          const ang = Math.random() * Math.PI * 2;
          this.addParticle(ev.x, ev.y, Math.cos(ang) * 80, Math.sin(ang) * 80, 4, '#d9e2ec', 0.25);
        }
        if (ev.label) this.addPopup(ev.x, ev.y - 20, ev.label, '#ffd60a');
        break;
    }
  }

  render(
    state: GameState | null,
    localPlayerId: string | null,
    cam: CameraState,
    dt: number,
    nowSec: number,
    previewTrackId?: TrackId,
    feel?: GameFeelEngine
  ): void {
    const ctx = this.ctx;
    const trackId: TrackId = state?.config.trackId ?? previewTrackId ?? 'amiga_circuit';
    const track = TRACKS[trackId];
    const spec = this.styleSpec;
    const pal = spec.palette;
    const fxDt = dt * (feel?.fxTimeScale ?? 1);

    this.ensureScorchCanvas(track);

    const view = cameraBounds(cam, this.width, this.height);
    const inView = (x: number, y: number, margin: number) =>
      x >= view.left - margin && x <= view.right + margin &&
      y >= view.top - margin && y <= view.bottom + margin;
    const atEdge = view.left < 0 || view.top < 0 ||
      view.right > track.worldWidth || view.bottom > track.worldHeight;
    if (atEdge) {
      ctx.fillStyle = pal.groundFallback;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    ctx.save();
    ctx.translate(this.width * 0.5 + cam.shakeX, this.height * 0.5 + cam.shakeY);
    if (cam.tiltRad) ctx.rotate(cam.tiltRad);
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-cam.x, -cam.y);

    // 1. Pre-rendered style-skinned track canvas (with Nano Banana textures, scenery, river, shortcuts, Karussell!)
    const trackCanvas = this.getTrackCanvas(track);
    if (atEdge && this.styleId === 'toybox') {
      // A large repeating pattern can force the whole race canvas into software
      // rendering. Draw only visible tiles that extend beyond the opaque track.
      const ground = this.textureBank.getTextures('toybox').ground;
      if (ground) {
        const w = ground.naturalWidth, h = ground.naturalHeight;
        for (let y = Math.floor(view.top / h) * h; y < view.bottom; y += h) {
          for (let x = Math.floor(view.left / w) * w; x < view.right; x += w) {
            if (x < 0 || y < 0 || x + w > track.worldWidth || y + h > track.worldHeight) {
              ctx.drawImage(ground, x, y);
            }
          }
        }
      }
    }
    ctx.drawImage(trackCanvas, 0, 0);

    // 1a-0. Permanent per-match scorch craters & skid layer!
    if (this.scorchCanvas) {
      ctx.drawImage(this.scorchCanvas, 0, 0);
    }

    // 1a-1. Slag Foundry industrial conveyor belt!
    if (track.conveyor) {
      this.drawConveyorBelt(ctx, track.conveyor, nowSec);
    }

    // 1a. Animated Shallow Water Fords across the track!
    for (const ford of track.waterFords) {
      ctx.save();
      ctx.translate(ford.x, ford.y);
      ctx.rotate(ford.angle);
      ctx.fillStyle = 'rgba(14, 165, 233, 0.42)';
      ctx.fillRect(-ford.length * 0.5, -ford.width * 0.5, ford.length, ford.width);
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
      ctx.lineWidth = 3;
      const shift = (nowSec * 42) % 36;
      for (let fy = -ford.width * 0.44; fy < ford.width * 0.44; fy += 34) {
        ctx.beginPath();
        ctx.moveTo(-ford.length * 0.4, fy + shift * 0.35);
        ctx.lineTo(ford.length * 0.4, fy + shift * 0.35 - 12);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(224, 242, 254, 0.78)';
      ctx.font = '900 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('WATER FORD', 0, 4);
      ctx.restore();
    }

    const trainSwitch = state?.hazardSwitches?.find((s) => s.kind === 'train_trigger');
    const bridgeSwitch = state?.hazardSwitches?.find((s) => s.kind === 'drawbridge_trigger');
    const slagSwitch = state?.hazardSwitches?.find((s) => s.kind === 'slag_ladle');

    // 1b. Voltage Ring Sumo live shrinking electric perimeter
    if (state && state.config.mode === 'sumo' && track.isArena && track.arenaCenter) {
      this.drawSumoRing(ctx, track.arenaCenter.x, track.arenaCenter.y, state.arenaRadius, nowSec);
    }

    // 1c. Live Opening Drawbridge (renders gorge water, animated rising decks, bypass ramp)
    if (track.drawbridge) {
      this.drawDrawbridge(ctx, track, state?.time ?? nowSec, nowSec, bridgeSwitch);
    }

    // 2. Animated boost pads, jump ramps, & player-triggered hazard switches!
    this.drawBoostPads(ctx, track, nowSec);
    this.drawJumpRamps(ctx, track.jumpRamps);
    if (track.hazardSwitches.length > 0) {
      this.drawHazardSwitches(ctx, track.hazardSwitches, state?.hazardSwitches ?? [], nowSec);
    }

    // 2b. Live Freight Train Crossing rails & side ramp (train body draws above cars/ground below)
    if (track.trainCrossing) {
      this.drawTrainRailsAndGates(ctx, track, state?.time ?? nowSec, nowSec, trainSwitch);
      this.drawJumpRamps(ctx, [track.trainCrossing.sideJumpRamp]);
    }

    // 3. Checkpoints (in Race & Pack Leash modes)
    const localCar = state?.cars.find((c) => c.id === localPlayerId);
    if (!state || state.config.mode === 'race' || state.config.mode === 'leash') {
      this.drawCheckpoints(ctx, track, localCar?.nextCheckpoint ?? 0, nowSec);
    }

    // 3b. Crown Extraction Zone
    if (state?.crown?.extractActive) {
      const c = state.crown;
      const pulse = 0.6 + 0.4 * Math.sin(nowSec * 8);
      ctx.save();
      ctx.fillStyle = `rgba(255, 214, 10, ${0.14 + pulse * 0.1})`;
      ctx.strokeStyle = '#ffd60a';
      ctx.lineWidth = 4;
      ctx.setLineDash([12, 8]);
      ctx.beginPath();
      ctx.arc(c.extractX, c.extractY, c.extractRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '800 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd60a';
      ctx.fillText('BANK CROWN +75', c.extractX, c.extractY + 4);
      ctx.restore();
    }

    // 4. Skid marks & Elemental SurfaceZones (Oil, Fire, Water, Electrified, Steam, Caltrops)
    this.drawSkidMarks(ctx);
    if (state) {
      for (const z of state.surfaceZones ?? []) {
        this.drawSurfaceZone(ctx, z, nowSec);
      }

      // 4b. Destructible Track Props (Fuel Barrels, Hydrants, Shortcut Barriers)
      for (const prop of state.props ?? []) {
        if (prop.active && inView(prop.x, prop.y, 120)) this.drawProp(ctx, prop, nowSec);
      }

      // 5. Track & Wreck Debris
      for (const d of state.debris ?? []) {
        if (!d.active || !inView(d.x, d.y, d.radius + 16)) continue;
        ctx.save();
        ctx.translate(d.x, d.y);
        ctx.rotate(d.angle);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
        ctx.beginPath();
        ctx.ellipse(2, 3, d.radius, d.radius * 0.78, 0, 0, Math.PI * 2);
        ctx.fill();
        if (d.temporary) {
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

      // 5b. Pickups & Loose Crown
      for (const p of state.pickups) {
        if (p.active && inView(p.x, p.y, 52)) this.drawPickup(ctx, p, nowSec);
      }
      if (state.crown && !state.crown.carrierId) {
        this.drawLooseCrown(ctx, state.crown.x, state.crown.y, nowSec);
      }

      // 5c. Parachuting Gold Supply Drops
      for (const drop of state.supplyDrops ?? []) {
        this.drawSupplyDrop(ctx, drop, nowSec);
      }

      // 6. Mines
      for (const mine of state.mines) {
        if (!inView(mine.x, mine.y, 24)) continue;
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

      // 6b. Boss telegraphed mortar rings (drawn underneath cars)
      if (state.boss?.alive) {
        for (const m of state.boss.mortars) {
          const prog = 1 - Math.max(0, m.timer / m.maxTimer);
          ctx.save();
          ctx.fillStyle = `rgba(255, 59, 48, ${0.12 + prog * 0.25})`;
          ctx.strokeStyle = '#ff9f0a';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(m.x, m.y, m.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.strokeStyle = '#ffd60a';
          ctx.beginPath();
          ctx.arc(m.x, m.y, m.radius * prog, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 7. Continuous car trails
      this.updateCarTrails(state, dt);

      // 7b. Freight Train Body (ground cars hit it, airborne jumping cars fly over it!)
      if (track.trainCrossing) {
        this.drawTrainBody(ctx, track, state.time, trainSwitch);
      }

      // 7c. War Rig Boss
      if (state.boss?.alive) {
        this.drawBoss(ctx, state.boss, nowSec);
      }

      // 8. Cars (sorted by jump height z!)
      const visible = (car: CarState) => inView(car.x, car.y, 128 + car.z);
      if (this.styleId === 'toybox') this.studio?.prepareRace(state.cars, visible);
      const sortedCars = state.cars.filter(visible).sort((a, b) => a.z - b.z);
      for (const car of sortedCars) {
        const isLocal = car.id === localPlayerId;
        const isBounty = state.bountyCarId === car.id;
        const isNemesis = Boolean(localCar && localCar.nemesisId === car.id);
        const flashAlpha = Math.max(
          feel?.getHitFlashAlpha(car.id) ?? 0,
          car.hitFlashTimer > 0 ? Math.min(1, car.hitFlashTimer / 0.08) : 0
        );
        this.drawCar(ctx, car, isLocal, isBounty, isNemesis, state, nowSec, flashAlpha);
      }

      // 8b. Overhead Set-Pieces: Swinging Wrecking Ball Pendulum & Molten Slag Ladle Crane!
      if (track.pendulum) {
        this.drawPendulumWreckingBall(ctx, track.pendulum, state.time, nowSec);
      }
      if (track.slagLadle) {
        this.drawSlagLadleCrane(ctx, track.slagLadle, slagSwitch, nowSec);
      }

      // 9. Auto-MG target lock sightline
      if (localCar && localCar.alive && localCar.mgTargetId) {
        if (localCar.mgTargetId === 'boss' && state.boss?.alive) {
          this.drawAimLockPoint(ctx, localCar, state.boss.x, state.boss.y);
        } else {
          const target = state.cars.find((c) => c.id === localCar.mgTargetId);
          if (target && target.alive) {
            this.drawAimLockPoint(ctx, localCar, target.x, target.y);
          }
        }
      }

      // 10. Bullets (glowing tracers + heavy flak pellets)
      ctx.save();
      if (this.styleId === 'cyberpunk') ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (const b of state.bullets) {
        ctx.strokeStyle = b.ownerId === 'boss' ? '#ff595e' : b.flak ? '#ff9f0a' : pal.bulletColor;
        ctx.lineWidth = b.ownerId === 'boss' ? 4.5 : b.flak ? 4.2 : 3.2;
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - b.vx * (b.flak ? 0.016 : 0.025), b.y - b.vy * (b.flak ? 0.016 : 0.025));
        ctx.stroke();
      }
      ctx.restore();

      // 10b. Ricochet Rip-Saw Blades!
      for (const sb of state.sawblades ?? []) {
        ctx.save();
        ctx.translate(sb.x, sb.y);
        ctx.rotate(sb.angle);
        ctx.fillStyle = '#e2e8f0';
        ctx.strokeStyle = '#ff3b30';
        ctx.lineWidth = 2;
        ctx.beginPath();
        const teeth = 8;
        for (let t = 0; t < teeth * 2; t++) {
          const r = t % 2 === 0 ? RIPSAW_RADIUS : RIPSAW_RADIUS * 0.64;
          const a = (t * Math.PI) / teeth;
          if (t === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
          else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(0, 0, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 11. Track-Following Missiles
      for (const m of state.missiles) {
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
        ctx.fillStyle = '#ffbe0b';
        ctx.beginPath();
        ctx.moveTo(-10, -3.5);
        ctx.lineTo(-22 - Math.random() * 6, 0);
        ctx.lineTo(-10, 3.5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(-10, -4, 18, 8);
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

    // 12. Particles (with minimum mobile size & style glow/cartoon bursts!)
    this.updateAndDrawParticles(ctx, fxDt, cam.zoom);

    ctx.restore();

    // 12b. Style-specific atmospheric overlay (Cyberpunk night tint, film grain, vignette)
    this.drawStylePostProcess(ctx, nowSec);

    // 12c. Crisp Screen-Space Combat Popups (always readable >= 18px on 390px phones!)
    this.updateAndDrawPopupsScreenSpace(ctx, fxDt, cam);

    // 12d. Unreal Tournament Kinetic Center Slam Announcer!
    if (feel?.activeSlam) {
      this.drawAnnounceSlam(ctx, feel.activeSlam);
    }

    // 13. Screen-space Speed Lines during Boost / Slingshot / Supersonic + Weather Rain + Overdrive vignette
    if (localCar && localCar.alive && (localCar.boosting || localCar.slingshotTimer > 0 || localCar.supersonic)) {
      this.drawSpeedLines(
        ctx,
        nowSec,
        localCar.supersonic ? '#ffffff' : localCar.slingshotTimer > 0 ? '#ffd60a' : '#00f5d4'
      );
    }
    if (state?.weather === 'rain') {
      this.drawRainOverlay(ctx, nowSec);
    }
    if (state?.overdriveActive || state?.suddenDeath) {
      const grad = ctx.createRadialGradient(
        this.width * 0.5,
        this.height * 0.5,
        Math.min(this.width, this.height) * 0.34,
        this.width * 0.5,
        this.height * 0.5,
        Math.max(this.width, this.height) * 0.65
      );
      grad.addColorStop(0, 'rgba(255, 59, 48, 0)');
      grad.addColorStop(1, state.suddenDeath ? 'rgba(255, 59, 48, 0.22)' : 'rgba(255, 59, 48, 0.12)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    // 14. Screen-space edge pointers (next checkpoint, Supply Drop, Boss, Crown) + Minimap
    if (state && state.phase !== 'lobby') {
      if (localCar && localCar.alive) {
        if (state.config.mode === 'race' || state.config.mode === 'leash') {
          const cp = track.checkpoints[localCar.nextCheckpoint];
          this.drawOffscreenPointer(ctx, cp.x, cp.y, cam, '#00f5d4');
        } else if (state.config.mode === 'boss_raid' && state.boss?.alive) {
          this.drawOffscreenPointer(ctx, state.boss.x, state.boss.y, cam, '#ff3b30');
        } else if (state.config.mode === 'crown' && state.crown) {
          const tx = localCar.hasCrown && state.crown.extractActive ? state.crown.extractX : state.crown.x;
          const ty = localCar.hasCrown && state.crown.extractActive ? state.crown.extractY : state.crown.y;
          this.drawOffscreenPointer(ctx, tx, ty, cam, '#ffd60a');
        }
        for (const drop of state.supplyDrops ?? []) {
          this.drawOffscreenPointer(ctx, drop.x, drop.y, cam, '#ffd60a');
        }
      }
      this.drawMinimap(ctx, track, state, localPlayerId);
    }
  }

  private getTrackCanvas(track: TrackDefinition): HTMLCanvasElement {
    // A single 3400 × 2400 track uses 31 MiB. Release it when switching tracks.
    if (this.trackCache?.id === track.id) return this.trackCache.canvas;

    const spec = this.styleSpec;
    const pal = spec.palette;
    const textures = this.textureBank.getTextures(this.styleId);

    const off = document.createElement('canvas');
    off.width = track.worldWidth;
    off.height = track.worldHeight;
    const c = off.getContext('2d')!;

    // Ground base: seamless Nano Banana style texture tiled across the whole world!
    c.fillStyle = pal.groundFallback;
    c.fillRect(0, 0, track.worldWidth, track.worldHeight);
    if (textures.ground) {
      const pat = c.createPattern(textures.ground, 'repeat');
      if (pat) {
        c.fillStyle = pat;
        c.fillRect(0, 0, track.worldWidth, track.worldHeight);
      }
    }
    if (pal.groundTint) {
      c.fillStyle = pal.groundTint;
      c.fillRect(0, 0, track.worldWidth, track.worldHeight);
    }

    // Full Canyon Gorge River running across Drawbridge Gorge (style-tinted!)
    if (typeof track.riverX === 'number') {
      const rx = track.riverX;
      c.fillStyle = pal.riverDeep;
      c.fillRect(rx - 102, 0, 204, track.worldHeight);
      c.fillStyle = pal.riverMid;
      c.fillRect(rx - 74, 0, 148, track.worldHeight);
      c.strokeStyle = 'rgba(224, 242, 254, 0.38)';
      c.lineWidth = 4;
      for (let ry = 20; ry < track.worldHeight; ry += 70) {
        c.beginPath();
        c.moveTo(rx - 44, ry);
        c.quadraticCurveTo(rx, ry + 18, rx + 44, ry);
        c.stroke();
      }
      // Steep rocky riverbanks
      c.fillStyle = pal.rockBase;
      c.fillRect(rx - 114, 0, 14, track.worldHeight);
      c.fillRect(rx + 100, 0, 14, track.worldHeight);
    }

    // Baked World Scenery styled per active VisualStyle!
    const [shx, shy] = pal.shadowOffset;
    const isToy = this.styleId === 'toybox';
    const isCartoon = this.styleId === 'cartoon';
    const isGhibli = this.styleId === 'ghibli';
    const isCyber = this.styleId === 'cyberpunk';
    for (const sc of track.scenery) {
      if (isToy && this.studio) {
        // The original point scatter only checks distance between centers, even for wide buildings.
        if (sc.w < 60 && track.scenery.some(stand => stand.w > 100 &&
            Math.abs(sc.x - stand.x) < stand.w / 2 + sc.w && Math.abs(sc.y - stand.y) < stand.h + sc.h)) continue;
        if (this.studio.drawScenery(c, sc)) continue;
      }
      c.save();
      c.translate(sc.x, sc.y);
      c.rotate(sc.angle);
      if (sc.kind === 'grandstand') {
        c.fillStyle = `rgba(0,0,0,${pal.shadowAlpha})`;
        c.fillRect(-sc.w * 0.5 + shx, -sc.h * 0.5 + shy, sc.w, sc.h);
        c.fillStyle = isCyber ? '#14192d' : isGhibli ? '#e7d8c9' : '#263040';
        c.strokeStyle = isCartoon ? pal.outline : isCyber ? '#00f5d4' : '#94a3b8';
        c.lineWidth = isCartoon ? 3.5 : 2.6;
        c.fillRect(-sc.w * 0.5, -sc.h * 0.5, sc.w, sc.h);
        c.strokeRect(-sc.w * 0.5, -sc.h * 0.5, sc.w, sc.h);
        // Tiered rows + colorful crowd dots!
        const crowdColors = isCyber
          ? ['#ff2a85', '#00f5d4', '#ffd60a', '#a855f7', '#ffffff']
          : ['#ff3b30', '#ffd60a', '#00d4ff', '#32d74b', '#f8fafc', '#ff9f0a'];
        for (let row = 0; row < 3; row++) {
          const ry = -sc.h * 0.34 + row * 16;
          c.fillStyle = isCyber ? '#1e293b' : '#334155';
          c.fillRect(-sc.w * 0.46, ry - 4, sc.w * 0.92, 10);
          for (let px = -sc.w * 0.42; px < sc.w * 0.44; px += 12) {
            c.fillStyle = crowdColors[Math.abs(Math.round(px + row * 7)) % crowdColors.length];
            c.beginPath();
            c.arc(px, ry + 1, 3.2, 0, Math.PI * 2);
            c.fill();
          }
        }
      } else if (sc.kind === 'building') {
        c.fillStyle = `rgba(0,0,0,${pal.shadowAlpha})`;
        c.fillRect(-sc.w * 0.5 + shx, -sc.h * 0.5 + shy, sc.w, sc.h);
        c.fillStyle = isGhibli ? '#c85a32' : isCyber ? '#161b33' : isCartoon ? '#d4a373' : '#334155';
        c.strokeStyle = isCartoon ? pal.outline : isCyber ? '#ff2a85' : '#cbd5e1';
        c.lineWidth = isCartoon ? 3.5 : 2.4;
        c.fillRect(-sc.w * 0.5, -sc.h * 0.5, sc.w, sc.h);
        c.strokeRect(-sc.w * 0.5, -sc.h * 0.5, sc.w, sc.h);
        c.fillStyle = isGhibli ? '#fef3c7' : isCyber ? '#00f5d4' : '#ff3b30';
        c.fillRect(-sc.w * 0.48, -sc.h * 0.48, sc.w * 0.96, 8);
      } else if (sc.kind === 'tree') {
        c.fillStyle = pal.treeShadow;
        c.beginPath();
        c.arc(shx, shy, sc.w * 0.85, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = pal.treeOuter;
        c.beginPath();
        c.arc(0, 0, sc.w * 0.85, 0, Math.PI * 2);
        c.fill();
        if (isCartoon || isCyber) {
          c.strokeStyle = pal.outline;
          c.lineWidth = isCartoon ? 3 : 1.6;
          c.stroke();
        }
        c.fillStyle = pal.treeMid;
        c.beginPath();
        c.arc(-3, -3, sc.w * 0.55, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = pal.treeHighlight;
        c.beginPath();
        c.arc(-5, -5, sc.w * 0.26, 0, Math.PI * 2);
        c.fill();
      } else if (sc.kind === 'rock') {
        c.fillStyle = `rgba(0,0,0,${pal.shadowAlpha})`;
        c.beginPath();
        c.arc(shx * 0.8, shy * 0.8, sc.w * 0.72, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = pal.rockBase;
        c.beginPath();
        c.arc(0, 0, sc.w * 0.72, 0, Math.PI * 2);
        c.fill();
        if (isCartoon) {
          c.strokeStyle = pal.outline;
          c.lineWidth = 3;
          c.stroke();
        }
        c.fillStyle = pal.rockHighlight;
        c.beginPath();
        c.arc(-4, -4, sc.w * 0.35, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();
    }

    const roadPattern = textures.road ? c.createPattern(textures.road, 'repeat') : null;

    if (track.isArena && track.arenaCenter && track.arenaBaseRadius) {
      const cx = track.arenaCenter.x;
      const cy = track.arenaCenter.y;
      const r = track.arenaBaseRadius;

      // Outer structural barrier rim
      c.fillStyle = pal.barrier;
      c.beginPath();
      c.arc(cx, cy, r + 14, 0, Math.PI * 2);
      c.fill();

      // Hazard apron
      c.fillStyle = pal.shoulder;
      c.beginPath();
      c.arc(cx, cy, r, 0, Math.PI * 2);
      c.fill();

      // Main combat deck using Nano Banana road texture!
      c.fillStyle = roadPattern ?? pal.roadFallback;
      c.beginPath();
      c.arc(cx, cy, r - 40, 0, Math.PI * 2);
      c.fill();
      if (pal.roadTint) {
        c.fillStyle = pal.roadTint;
        c.fill();
      }
      if (pal.roadEdgeGlow || isCartoon) {
        c.strokeStyle = pal.roadEdgeGlow ?? pal.outline;
        c.lineWidth = isCartoon ? 4 : 3.5;
        c.stroke();
      }

      // Concentric arena rings & crosshair markings
      c.strokeStyle = isCyber ? 'rgba(0, 245, 212, 0.25)' : 'rgba(255, 255, 255, 0.14)';
      c.lineWidth = 3;
      for (const frac of [0.3, 0.58, 0.84]) {
        c.beginPath();
        c.arc(cx, cy, r * frac, 0, Math.PI * 2);
        c.stroke();
      }
      c.beginPath();
      c.moveTo(cx - r + 50, cy);
      c.lineTo(cx + r - 50, cy);
      c.moveTo(cx, cy - r + 50);
      c.lineTo(cx, cy + r - 50);
      c.stroke();

      // Center crown/brawl emblem
      c.fillStyle = 'rgba(255, 214, 10, 0.12)';
      c.strokeStyle = '#ffd60a';
      c.lineWidth = 3;
      c.beginPath();
      c.arc(cx, cy, 46, 0, Math.PI * 2);
      c.fill();
      c.stroke();

      this.trackCache = { id: track.id, canvas: off };
      return off;
    }

    const samples = track.samples;
    const n = samples.length;

    // Helper: draw variable-width closed ribbon polygon from per-sample left/right offsets!
    const fillRibbon = (
      getLeft: (i: number) => number,
      getRight: (i: number) => number,
      fillStyle: string | CanvasPattern
    ) => {
      // One nonzero fill keeps antialiasing off the shared edges between road segments.
      c.fillStyle = fillStyle;
      c.beginPath();
      for (let i = 0; i < n; i++) {
        const s0 = samples[i];
        const s1 = samples[(i + 1) % n];
        const l0 = getLeft(i);
        const r0 = getRight(i);
        const l1 = getLeft((i + 1) % n);
        const r1 = getRight((i + 1) % n);
        c.moveTo(s0.x - s0.nx * l0, s0.y - s0.ny * l0);
        c.lineTo(s0.x + s0.nx * r0, s0.y + s0.ny * r0);
        c.lineTo(s1.x + s1.nx * r1, s1.y + s1.ny * r1);
        c.lineTo(s1.x - s1.nx * l1, s1.y - s1.ny * l1);
        c.closePath();
      }
      c.fill();
    };

    if (isToy) {
      c.save();
      c.shadowColor = 'rgba(61, 29, 6, .5)';
      c.shadowOffsetX = 6;
      c.shadowOffsetY = 10;
      c.shadowBlur = 10;
      fillRibbon(i => samples[i].halfWidthL + samples[i].shoulderL + 14,
                 i => samples[i].halfWidthR + samples[i].shoulderR + 14, '#192135');
      c.restore();
    }
    // 1. Barrier rim
    fillRibbon(
      (i) => samples[i].halfWidthL + samples[i].shoulderL + 10,
      (i) => samples[i].halfWidthR + samples[i].shoulderR + 10,
      pal.barrier
    );

    // 2. Gravel / dirt shoulders
    fillRibbon(
      (i) => samples[i].halfWidthL + samples[i].shoulderL,
      (i) => samples[i].halfWidthR + samples[i].shoulderR,
      pal.shoulder
    );

    if (isToy) {
      for (const sign of [-1, 1]) {
        c.beginPath();
        for (const sample of samples) {
          const distance = sign < 0
            ? sample.halfWidthL + sample.shoulderL : sample.halfWidthR + sample.shoulderR;
          c.lineTo(sample.x + sign * sample.nx * (distance + 4), sample.y + sign * sample.ny * (distance + 4));
        }
        c.closePath();
        c.save();
        c.lineJoin = 'round';
        c.lineWidth = 12;
        c.strokeStyle = '#f8f0dc';
        c.stroke();
        c.setLineDash([40, 40]);
        c.strokeStyle = '#fa3826';
        c.stroke();
        c.setLineDash([]);
        c.translate(0, -4);
        c.lineWidth = 2.5;
        c.strokeStyle = '#ffffff88';
        c.stroke();
        c.restore();
      }
      fillRibbon(i => samples[i].halfWidthL + 3, i => samples[i].halfWidthR + 3, '#f2ecdc');
    }

    // 2b. Real Branching Dirt Shortcut Lanes cutting inside hairpins!
    for (const sc of track.shortcuts) {
      c.save();
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(sc.points[0].x, sc.points[0].y);
      for (let i = 1; i < sc.points.length; i++) c.lineTo(sc.points[i].x, sc.points[i].y);
      c.strokeStyle = isCyber ? '#ff2a85' : '#f59e0b';
      c.lineWidth = sc.halfWidth * 2 + 10;
      c.stroke();
      c.strokeStyle = isCyber ? '#1d1b30' : '#785a3a';
      c.lineWidth = sc.halfWidth * 2;
      c.stroke();
      c.strokeStyle = isCyber ? '#00f5d4' : '#ffd60a';
      c.lineWidth = 4;
      c.setLineDash([18, 18]);
      c.stroke();
      c.setLineDash([]);
      const mid = sc.points[1] ?? sc.points[0];
      c.fillStyle = isCyber ? '#00f5d4' : '#ffd60a';
      c.font = '900 15px system-ui, sans-serif';
      c.textAlign = 'center';
      c.fillText(sc.label, mid.x, mid.y - 36);
      c.restore();
    }

    // 3. Recessed Pit-Bay Field-Repair Alcoves!
    for (const bay of track.repairBays) {
      c.save();
      c.translate(bay.x, bay.y);
      c.rotate(bay.angle);
      c.fillStyle = '#1e293b';
      c.strokeStyle = '#32d74b';
      c.lineWidth = 3;
      c.beginPath();
      c.roundRect(-bay.length * 0.5, -bay.width * 0.5, bay.length, bay.width, 8);
      c.fill();
      c.stroke();
      c.fillStyle = 'rgba(50, 215, 75, 0.55)';
      c.fillRect(-14, -4, 28, 8);
      c.fillRect(-4, -14, 8, 28);
      c.restore();
    }

    // 4. Main variable-width road surface using Nano Banana seamless road texture!
    fillRibbon(
      (i) => samples[i].halfWidthL,
      (i) => samples[i].halfWidthR,
      roadPattern ?? pal.roadFallback
    );
    if (pal.roadTint) {
      fillRibbon(
        (i) => samples[i].halfWidthL,
        (i) => samples[i].halfWidthR,
        pal.roadTint
      );
    }

    // 4b. Style-specific crisp road edge strokes (Cyberpunk neon magenta/cyan glow or 1930s bold ink!)
    if (pal.roadEdgeGlow || isCartoon) {
      const strokeEdge = (side: -1 | 1, color: string, width: number) => {
        c.beginPath();
        for (let i = 0; i < n; i++) {
          const s = samples[i];
          const w = side > 0 ? s.halfWidthR : s.halfWidthL;
          const px = s.x + s.nx * side * w;
          const py = s.y + s.ny * side * w;
          if (i === 0) c.moveTo(px, py);
          else c.lineTo(px, py);
        }
        c.closePath();
        c.strokeStyle = color;
        c.lineWidth = width;
        c.stroke();
      };
      if (pal.roadEdgeGlow) {
        strokeEdge(-1, 'rgba(255, 42, 133, 0.35)', 10);
        strokeEdge(1, 'rgba(0, 245, 212, 0.35)', 10);
        strokeEdge(-1, pal.roadEdgeGlow, 3.2);
        strokeEdge(1, '#00f5d4', 3.2);
      } else if (isCartoon) {
        strokeEdge(-1, pal.outline, 4.5);
        strokeEdge(1, pal.outline, 4.5);
      }
    }

    // 5. Curvature-triggered apex kerbs & outer corner chevron boards!
    for (let i = 0; i < n; i++) {
      const s0 = samples[i];
      const s1 = samples[(i + 1) % n];
      const absK = Math.abs(s0.curvature);
      if (absK > 0.0024) {
        const innerRight = s0.curvature > 0;
        const kerbColor = i % 2 === 0 ? pal.kerbA : pal.kerbB;
        c.strokeStyle = kerbColor;
        c.lineWidth = 10;
        c.beginPath();
        if (innerRight) {
          c.moveTo(s0.x + s0.nx * (s0.halfWidthR + 4), s0.y + s0.ny * (s0.halfWidthR + 4));
          c.lineTo(s1.x + s1.nx * (s1.halfWidthR + 4), s1.y + s1.ny * (s1.halfWidthR + 4));
        } else {
          c.moveTo(s0.x - s0.nx * (s0.halfWidthL + 4), s0.y - s0.ny * (s0.halfWidthL + 4));
          c.lineTo(s1.x - s1.nx * (s1.halfWidthL + 4), s1.y - s1.ny * (s1.halfWidthL + 4));
        }
        c.stroke();

        // Outer barrier directional chevron boards on tight corners!
        if (absK > 0.0045 && i % 4 === 0) {
          const outerSign = innerRight ? -1 : 1;
          const dist = (outerSign > 0 ? s0.halfWidthR + s0.shoulderR : s0.halfWidthL + s0.shoulderL) + 16;
          c.save();
          c.translate(s0.x + s0.nx * outerSign * dist, s0.y + s0.ny * outerSign * dist);
          c.rotate(Math.atan2(s0.ty, s0.tx));
          c.fillStyle = absK > 0.007 ? '#ff3b30' : '#ffd60a';
          c.beginPath();
          c.moveTo(10, 0);
          c.lineTo(-6, -8);
          c.lineTo(-2, 0);
          c.lineTo(-6, 8);
          c.closePath();
          c.fill();
          c.restore();
        }
      }

      // High-contrast Banked Karussell Concrete Inner Bowl!
      if (s0.bankSide !== 0) {
        const sign = s0.bankSide;
        const outerEdge = sign > 0 ? s0.halfWidthR : s0.halfWidthL;
        const innerEdge = outerEdge - s0.bankWidth;
        const outerEdge1 = sign > 0 ? s1.halfWidthR : s1.halfWidthL;
        const innerEdge1 = outerEdge1 - s1.bankWidth;
        c.fillStyle = i % 2 === 0 ? '#64748b' : '#475569';
        c.beginPath();
        c.moveTo(s0.x + s0.nx * sign * innerEdge, s0.y + s0.ny * sign * innerEdge);
        c.lineTo(s0.x + s0.nx * sign * outerEdge, s0.y + s0.ny * sign * outerEdge);
        c.lineTo(s1.x + s1.nx * sign * outerEdge1, s1.y + s1.ny * sign * outerEdge1);
        c.lineTo(s1.x + s1.nx * sign * innerEdge1, s1.y + s1.ny * sign * innerEdge1);
        c.closePath();
        c.fill();
        c.strokeStyle = '#00f5d4';
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(s0.x + s0.nx * sign * innerEdge, s0.y + s0.ny * sign * innerEdge);
        c.lineTo(s1.x + s1.nx * sign * innerEdge1, s1.y + s1.ny * sign * innerEdge1);
        c.stroke();
      }
    }

    // 6. Authentic rubber Optimal Racing Line groove (computed by Gauss-Seidel solver!)
    c.beginPath();
    c.moveTo(samples[0].racingX, samples[0].racingY);
    for (let i = 1; i < n; i++) c.lineTo(samples[i].racingX, samples[i].racingY);
    c.closePath();
    c.strokeStyle = isCyber ? 'rgba(0, 245, 212, 0.14)' : isToy ? 'rgba(10, 18, 40, 0.12)' : 'rgba(0, 0, 0, 0.22)';
    c.lineWidth = 42;
    c.lineJoin = 'round';
    c.stroke();

    // 7. Center dashed line
    c.beginPath();
    c.moveTo(samples[0].x, samples[0].y);
    for (let i = 1; i < n; i++) c.lineTo(samples[i].x, samples[i].y);
    c.closePath();
    c.strokeStyle = pal.asphaltLine;
    c.lineWidth = 3.5;
    c.setLineDash([22, 30]);
    c.stroke();
    c.setLineDash([]);

    // 8. 3-2-1 Asphalt Braking Chevrons before heavy braking zones!
    for (const s of samples) {
      if (s.brakeMarker === 0) continue;
      c.save();
      c.translate(s.x, s.y);
      c.rotate(Math.atan2(s.ty, s.tx));
      c.strokeStyle = s.brakeMarker === 1 ? 'rgba(255, 59, 48, 0.65)' : 'rgba(255, 214, 10, 0.5)';
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(0, -s.halfWidthL * 0.65);
      c.lineTo(14, 0);
      c.lineTo(0, s.halfWidthR * 0.65);
      c.stroke();
      c.restore();
    }

    // 9. Start / Finish checkered strip at Checkpoint 0
    const start = track.checkpoints[0];
    const s0 = samples[0];
    c.save();
    c.translate(start.x, start.y);
    c.rotate(Math.atan2(start.ty, start.tx));
    const totalW = s0.halfWidthL + s0.halfWidthR;
    if (isToy) {
      c.lineWidth = 2.5;
      c.strokeStyle = '#fffbe988';
      for (const side of [-1, 1]) {
        for (let slot = 0; slot < 3; slot++) {
          const x = -38 - 55 * slot;
          const y = side * 35;
          c.beginPath();
          c.moveTo(x - 12, y - 18);
          c.lineTo(x, y - 18);
          c.lineTo(x, y + 18);
          c.lineTo(x - 12, y + 18);
          c.stroke();
        }
      }
    }
    const rows = 2;
    const cols = 12;
    const cellW = 14;
    const cellH = totalW / cols;
    for (let r = 0; r < rows; r++) {
      for (let col = 0; col < cols; col++) {
        c.fillStyle = (r + col) % 2 === 0 ? '#f8fafc' : '#111827';
        c.fillRect(-cellW + r * cellW, -s0.halfWidthL + col * cellH, cellW, cellH);
      }
    }
    c.restore();

    this.trackCache = { id: track.id, canvas: off };
    return off;
  }

  private drawSumoRing(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    nowSec: number
  ): void {
    const pulse = 0.65 + 0.35 * Math.sin(nowSec * 12);
    ctx.save();
    // Dark danger outside ring
    ctx.strokeStyle = `rgba(255, 59, 48, ${0.45 + pulse * 0.35})`;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    // Electric cyan crackling arcs around ring
    ctx.strokeStyle = '#00f5d4';
    ctx.lineWidth = 3;
    ctx.beginPath();
    const segs = 36;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const jitter = Math.sin(nowSec * 24 + i * 3.7) * 5;
      const px = cx + Math.cos(a) * (radius + jitter);
      const py = cy + Math.sin(a) * (radius + jitter);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawTrainRailsAndGates(
    ctx: CanvasRenderingContext2D,
    track: TrackDefinition,
    time: number,
    nowSec: number,
    trigger?: HazardSwitchState
  ): void {
    const tc = track.trainCrossing;
    if (!tc) return;
    const ev = evaluateTrainCrossing(tc, time, trigger);

    ctx.save();
    ctx.translate(tc.x, tc.y);
    ctx.rotate(tc.railAngle);

    // Gravel rail bed & wooden ties
    const span = 1200;
    ctx.fillStyle = '#2d2621';
    ctx.fillRect(-span * 0.5, -26, span, 52);
    ctx.fillStyle = '#4e3c2f';
    for (let x = -span * 0.5; x < span * 0.5; x += 22) {
      ctx.fillRect(x, -22, 8, 44);
    }
    // Twin steel rails
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(-span * 0.5, -14, span, 4);
    ctx.fillRect(-span * 0.5, 10, span, 4);

    // Warning beacons & striped crossing gates on both sides of the road
    const flashing = ev.phase !== 'clear';
    const blinkA = Math.floor(nowSec * 9) % 2 === 0;
    for (const side of [-1, 1]) {
      const gx = -tc.roadHalfWidth - 18;
      const gy = side * 38;
      // Flashing red crossing light
      ctx.fillStyle = flashing && (side > 0 ? blinkA : !blinkA) ? '#ff3b30' : '#450a0a';
      ctx.beginPath();
      ctx.arc(gx, gy, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Animated red/white barrier gate arm
      if (ev.gateClosedRatio > 0.05) {
        const armLen = (tc.roadHalfWidth * 1.45) * ev.gateClosedRatio;
        ctx.strokeStyle = '#ff3b30';
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.moveTo(gx, gy);
        ctx.lineTo(gx + armLen, gy);
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.setLineDash([14, 14]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    ctx.restore();
  }

  private drawTrainBody(
    ctx: CanvasRenderingContext2D,
    track: TrackDefinition,
    time: number,
    trigger?: HazardSwitchState
  ): void {
    const tc = track.trainCrossing;
    if (!tc) return;
    const ev = evaluateTrainCrossing(tc, time, trigger);
    if (!ev.active) return;

    ctx.save();
    ctx.translate(tc.x, tc.y);
    ctx.rotate(tc.railAngle);

    const headX = ev.trainCenterOffset + tc.trainLength * 0.5;
    const tailX = ev.trainCenterOffset - tc.trainLength * 0.5;
    const flatStartX = headX - tc.flatcarStartFrac * tc.trainLength;
    const flatEndX = headX - tc.flatcarEndFrac * tc.trainLength;

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(tailX + 6, -tc.trainWidth * 0.5 + 8, tc.trainLength, tc.trainWidth);

    // Front Locomotive + Lead Boxcars (headX down to flatStartX)
    const frontLen = headX - flatStartX;
    ctx.fillStyle = '#dc2626';
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 3;
    ctx.fillRect(flatStartX, -tc.trainWidth * 0.5, frontLen, tc.trainWidth);
    ctx.strokeRect(flatStartX, -tc.trainWidth * 0.5, frontLen, tc.trainWidth);
    // Locomotive headlight glow
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(headX - 8, -12, 8, 24);

    // Yellow Drive-Over Flatcar Ramp Section! (flatEndX to flatStartX)
    const flatLen = flatStartX - flatEndX;
    ctx.fillStyle = '#ffd60a';
    ctx.fillRect(flatEndX, -tc.trainWidth * 0.5, flatLen, tc.trainWidth);
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 3;
    ctx.strokeRect(flatEndX, -tc.trainWidth * 0.5, flatLen, tc.trainWidth);
    ctx.fillStyle = '#111827';
    ctx.font = '800 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('JUMP!', flatEndX + flatLen * 0.5, 4);

    // Rear Freight Boxcars (tailX to flatEndX)
    const rearLen = flatEndX - tailX;
    ctx.fillStyle = '#334155';
    ctx.fillRect(tailX, -tc.trainWidth * 0.5, rearLen, tc.trainWidth);
    ctx.strokeStyle = '#0f172a';
    ctx.strokeRect(tailX, -tc.trainWidth * 0.5, rearLen, tc.trainWidth);
    // Roof rib lines
    ctx.strokeStyle = 'rgba(255,255,255,0.2)';
    ctx.lineWidth = 2;
    for (let rx = tailX + 20; rx < flatEndX - 10; rx += 32) {
      ctx.beginPath();
      ctx.moveTo(rx, -tc.trainWidth * 0.45);
      ctx.lineTo(rx, tc.trainWidth * 0.45);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawDrawbridge(
    ctx: CanvasRenderingContext2D,
    track: TrackDefinition,
    time: number,
    nowSec: number,
    trigger?: HazardSwitchState
  ): void {
    const db = track.drawbridge;
    if (!db) return;
    const ev = evaluateDrawbridge(db, time, trigger);

    ctx.save();
    ctx.translate(db.x, db.y);
    ctx.rotate(db.angle);

    // Deep canyon water chasm running across the road
    ctx.fillStyle = '#0c4a6e';
    ctx.fillRect(-db.gapLength * 0.5, -db.waterSpanWidth * 0.5, db.gapLength, db.waterSpanWidth);
    // Animated water shimmer ripples
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 3;
    const shift = (nowSec * 36) % 40;
    for (let y = -db.waterSpanWidth * 0.45; y < db.waterSpanWidth * 0.45; y += 36) {
      ctx.beginPath();
      ctx.moveTo(-db.gapLength * 0.38, y + shift * 0.4);
      ctx.lineTo(db.gapLength * 0.38, y + shift * 0.4 - 10);
      ctx.stroke();
    }

    // Two rising steel bridge leaves on the main lane
    const leafSpan = (db.gapLength * 0.5) * (1 - ev.openRatio * 0.78);
    const mainTop = -db.mainWidth * 0.5 - 24;
    const mainH = db.mainWidth;

    ctx.fillStyle = ev.deckRampActive ? '#f59e0b' : '#475569';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3;
    // Left (entry) leaf
    ctx.fillRect(-db.gapLength * 0.5, mainTop, leafSpan, mainH);
    ctx.strokeRect(-db.gapLength * 0.5, mainTop, leafSpan, mainH);
    // Right (exit) leaf
    ctx.fillRect(db.gapLength * 0.5 - leafSpan, mainTop, leafSpan, mainH);
    ctx.strokeRect(db.gapLength * 0.5 - leafSpan, mainTop, leafSpan, mainH);

    // Warning stripe & klaxon lamps at bridge entry
    ctx.fillStyle = ev.warningFlash ? '#ff3b30' : '#fbbf24';
    ctx.fillRect(-db.gapLength * 0.5 - 10, mainTop, 10, mainH);
    ctx.fillRect(db.gapLength * 0.5, mainTop, 10, mainH);

    // Side stunt bypass lane guide rails!
    ctx.strokeStyle = '#ffd60a';
    ctx.lineWidth = 3;
    ctx.setLineDash([12, 10]);
    ctx.strokeRect(-db.gapLength * 0.55, db.bypassOffsetY - db.bypassWidth * 0.5, db.gapLength * 1.1, db.bypassWidth);
    ctx.setLineDash([]);

    ctx.restore();

    // Draw the generous Side Bypass Jump Ramp!
    this.drawJumpRamps(ctx, [db.bypassRamp]);
  }

  private drawSurfaceZone(ctx: CanvasRenderingContext2D, z: SurfaceZoneState, nowSec: number): void {
    const fade = Math.min(1, z.ttl / Math.min(1.5, z.maxTtl));
    ctx.save();
    ctx.translate(z.x, z.y);
    ctx.globalAlpha = fade;

    if (z.kind === 'oil') {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.beginPath();
      ctx.arc(0, 0, z.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(191, 90, 242, 0.6)';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0, 212, 255, 0.4)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, z.radius * 0.65, 0, Math.PI * 2);
      ctx.stroke();
    } else if (z.kind === 'fire') {
      const pulse = 0.88 + 0.14 * Math.sin(nowSec * 18 + z.id);
      ctx.fillStyle = 'rgba(255, 59, 48, 0.55)';
      ctx.beginPath();
      ctx.arc(0, 0, z.radius * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 214, 10, 0.65)';
      ctx.beginPath();
      ctx.arc(0, 0, z.radius * 0.58 * pulse, 0, Math.PI * 2);
      ctx.fill();
    } else if (z.kind === 'water' || z.kind === 'electrified_water') {
      ctx.fillStyle = z.kind === 'electrified_water' ? 'rgba(56, 189, 248, 0.58)' : 'rgba(14, 165, 233, 0.36)';
      ctx.beginPath();
      ctx.arc(0, 0, z.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = z.kind === 'electrified_water' ? '#e0f2fe' : 'rgba(125, 211, 252, 0.65)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      if (z.kind === 'electrified_water') {
        // Crisp jagged electric arcs (no expensive shadowBlur!)
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        for (let k = 0; k < 3; k++) {
          const a = nowSec * 14 + k * 2.1 + z.id;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * -z.radius * 0.6, Math.sin(a) * -z.radius * 0.6);
          ctx.lineTo(Math.cos(a + 0.8) * 14, Math.sin(a + 0.8) * 14);
          ctx.lineTo(Math.cos(a) * z.radius * 0.65, Math.sin(a) * z.radius * 0.65);
          ctx.stroke();
        }
      }
    } else if (z.kind === 'steam') {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.42)';
      ctx.beginPath();
      ctx.arc(0, 0, z.radius * 1.1, 0, Math.PI * 2);
      ctx.fill();
    } else if (z.kind === 'slag') {
      const len = z.length ?? z.radius * 2;
      const wid = z.width ?? z.radius * 1.4;
      const pulse = 0.88 + 0.12 * Math.sin(nowSec * 12 + z.id);
      ctx.rotate(z.angle ?? 0);
      ctx.fillStyle = 'rgba(234, 88, 12, 0.85)';
      ctx.beginPath();
      ctx.roundRect(-len * 0.5, -wid * 0.5, len, wid, 18);
      ctx.fill();
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 3.5;
      ctx.stroke();
      // Molten bright core pockets
      ctx.fillStyle = `rgba(255, 214, 10, ${0.65 * pulse})`;
      ctx.beginPath();
      ctx.roundRect(-len * 0.42, -wid * 0.34, len * 0.84, wid * 0.68, 12);
      ctx.fill();
      ctx.fillStyle = '#450a0a';
      ctx.font = '900 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('MOLTEN SLAG!', 0, 4);
    } else if (z.kind === 'slag_crust') {
      const len = z.length ?? z.radius * 2;
      const wid = z.width ?? z.radius * 1.4;
      ctx.rotate(z.angle ?? 0);
      ctx.fillStyle = 'rgba(51, 65, 85, 0.92)';
      ctx.beginPath();
      ctx.roundRect(-len * 0.5, -wid * 0.5, len, wid, 14);
      ctx.fill();
      ctx.strokeStyle = '#00f5d4';
      ctx.lineWidth = 3;
      ctx.stroke();
      // Glowing hardened crust speed chevrons!
      ctx.strokeStyle = 'rgba(0, 245, 212, 0.72)';
      ctx.lineWidth = 3;
      for (let cx = -len * 0.3; cx <= len * 0.3; cx += 48) {
        ctx.beginPath();
        ctx.moveTo(cx - 8, -wid * 0.24);
        ctx.lineTo(cx + 8, 0);
        ctx.lineTo(cx - 8, wid * 0.24);
        ctx.stroke();
      }
      ctx.fillStyle = '#e0f2fe';
      ctx.font = '800 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SPEED CRUST (SHOOT TO CRACK)', 0, 4);
    } else if (z.kind === 'caltrops') {
      // Gleaming tire-shredding caltrop spikes!
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 2.5;
      for (const [sx, sy] of [
        [-8, -6],
        [8, -4],
        [0, 8],
      ]) {
        ctx.beginPath();
        ctx.moveTo(sx - 6, sy);
        ctx.lineTo(sx + 6, sy);
        ctx.moveTo(sx, sy - 6);
        ctx.lineTo(sx, sy + 6);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawProp(ctx: CanvasRenderingContext2D, prop: PropState, nowSec: number): void {
    ctx.save();
    ctx.translate(prop.x, prop.y);
    ctx.rotate(prop.angle);

    if (prop.kind === 'fuel_barrel') {
      ctx.fillStyle = '#dc2626';
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, prop.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Flame hazard mark
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.lineTo(6, 4);
      ctx.lineTo(-6, 4);
      ctx.closePath();
      ctx.fill();
    } else if (prop.kind === 'hydrant') {
      ctx.fillStyle = '#0284c7';
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, prop.radius - 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(-7, -3, 14, 6);
    } else if (prop.kind === 'shortcut_barrier') {
      const damaged = prop.hp < prop.maxHp * 0.6;
      ctx.fillStyle = damaged ? '#b45309' : '#f59e0b';
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 2.5;
      ctx.fillRect(-10, -prop.radius, 20, prop.radius * 2);
      ctx.strokeRect(-10, -prop.radius, 20, prop.radius * 2);
      // Black hazard stripes
      ctx.fillStyle = '#111827';
      ctx.fillRect(-10, -prop.radius + 6, 20, 6);
      ctx.fillRect(-10, prop.radius - 12, 20, 6);
      if (damaged && Math.floor(nowSec * 8) % 2 === 0) {
        ctx.strokeStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(-6, -12);
        ctx.lineTo(4, 0);
        ctx.lineTo(-4, 12);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawSupplyDrop(
    ctx: CanvasRenderingContext2D,
    drop: { x: number; y: number; timer: number; maxTimer: number; landed: boolean },
    nowSec: number
  ): void {
    ctx.save();
    ctx.translate(drop.x, drop.y);
    if (!drop.landed) {
      const prog = 1 - Math.max(0, drop.timer / drop.maxTimer);
      // Target ground ring
      ctx.strokeStyle = '#ffd60a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 38 * (1 - prog * 0.45), 0, Math.PI * 2);
      ctx.stroke();
      // Falling parachute crate above shadow
      const alt = (1 - prog) * 140;
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath();
      ctx.arc(0, 0, 14 + prog * 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(0, -alt - 16, 24, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = '#ffd60a';
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 2;
      ctx.fillRect(-12, -alt - 12, 24, 24);
      ctx.strokeRect(-12, -alt - 12, 24, 24);
    } else {
      const pulse = 0.7 + 0.3 * Math.sin(nowSec * 9);
      ctx.fillStyle = `rgba(255, 214, 10, ${0.28 + pulse * 0.2})`;
      ctx.beginPath();
      ctx.arc(0, 0, 32, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffd60a';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(-16, -16, 32, 32, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#111827';
      ctx.font = '900 15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('★', 0, 6);
    }
    ctx.restore();
  }

  private drawLooseCrown(ctx: CanvasRenderingContext2D, x: number, y: number, nowSec: number): void {
    const bob = Math.sin(nowSec * 6) * 3;
    ctx.save();
    ctx.translate(x, y + bob);
    ctx.fillStyle = 'rgba(255, 214, 10, 0.35)';
    ctx.beginPath();
    ctx.arc(0, 0, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd60a';
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-14, 10);
    ctx.lineTo(-14, -8);
    ctx.lineTo(-5, 0);
    ctx.lineTo(0, -12);
    ctx.lineTo(5, 0);
    ctx.lineTo(14, -8);
    ctx.lineTo(14, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawBoss(ctx: CanvasRenderingContext2D, boss: BossState, nowSec: number): void {
    ctx.save();
    ctx.translate(boss.x, boss.y);
    ctx.rotate(boss.angle);

    // Massive shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.beginPath();
    ctx.roundRect(-52, -32, 108, 68, 10);
    ctx.fill();

    // Armored War Rig hull
    ctx.fillStyle = boss.phase === 3 ? '#7f1d1d' : '#1e293b';
    ctx.strokeStyle = boss.phase === 3 ? '#ff3b30' : '#f59e0b';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.roundRect(-54, -34, 108, 68, 10);
    ctx.fill();
    ctx.stroke();

    // Front spiked ram bumper
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(52, -32, 8, 64);

    // 4 Destructible Side Armor Plates (FL, FR, RL, RR)
    const plateCoords: [number, number][] = [
      [8, -38],
      [8, 30],
      [-40, -38],
      [-40, 30],
    ];
    for (let p = 0; p < 4; p++) {
      const [px, py] = plateCoords[p];
      if (boss.armorPlates[p]) {
        ctx.fillStyle = '#f59e0b';
        ctx.strokeStyle = '#111827';
        ctx.lineWidth = 2;
        ctx.fillRect(px, py, 32, 8);
        ctx.strokeRect(px, py, 32, 8);
      }
    }

    // Exposed glowing reactor core when plates break!
    const corePulse = 0.6 + 0.4 * Math.sin(nowSec * 12);
    ctx.fillStyle = boss.phase === 3 ? `rgba(255, 59, 48, ${corePulse})` : '#00f5d4';
    ctx.beginPath();
    ctx.arc(-20, 0, 12, 0, Math.PI * 2);
    ctx.fill();

    // Rotating heavy turret
    ctx.rotate(boss.turretAngle - boss.angle);
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.arc(0, 0, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(10, -7, 26, 5);
    ctx.fillRect(10, 2, 26, 5);

    ctx.restore();

    // Boss overhead HP bar
    const hpRatio = Math.max(0, boss.hp / Math.max(1, boss.maxHp));
    const barW = 92;
    ctx.fillStyle = 'rgba(0,0,0,0.8)';
    ctx.fillRect(boss.x - barW * 0.5, boss.y - 54, barW, 8);
    ctx.fillStyle = boss.phase === 3 ? '#ff3b30' : '#f59e0b';
    ctx.fillRect(boss.x - barW * 0.5 + 1, boss.y - 53, (barW - 2) * hpRatio, 6);
    ctx.font = '800 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd60a';
    ctx.fillText(`WAR RIG · PH ${boss.phase}`, boss.x, boss.y - 58);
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

  private drawJumpRamps(ctx: CanvasRenderingContext2D, ramps: JumpRampDef[]): void {
    for (const ramp of ramps) {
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

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.lineWidth = 3;
      for (const offset of [-18, 12]) {
        ctx.beginPath();
        ctx.moveTo(offset - 8, -ramp.width * 0.25);
        ctx.lineTo(offset + 10, 0);
        ctx.lineTo(offset - 8, ramp.width * 0.25);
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
    const colors: Record<PickupState['kind'], { bg: string; glow: string }> = {
      track_missile: { bg: '#ff3b30', glow: 'rgba(255, 59, 48, 0.35)' },
      mine: { bg: '#ff9f0a', glow: 'rgba(255, 159, 10, 0.35)' },
      orbit_missiles: { bg: '#00d4ff', glow: 'rgba(0, 212, 255, 0.35)' },
      caltrops: { bg: '#cbd5e1', glow: 'rgba(203, 213, 225, 0.35)' },
      oil_slick: { bg: '#bf5af2', glow: 'rgba(191, 90, 242, 0.35)' },
      ripsaw: { bg: '#f43f5e', glow: 'rgba(244, 63, 94, 0.35)' },
      emp_pulse: { bg: '#38bdf8', glow: 'rgba(56, 189, 248, 0.38)' },
      repair: { bg: '#32d74b', glow: 'rgba(50, 215, 75, 0.38)' },
      nitro: { bg: '#ffd60a', glow: 'rgba(255, 214, 10, 0.38)' },
    };
    const style = colors[p.kind];

    ctx.save();
    const toy = this.styleId === 'toybox' && this.studio;
    if (toy) {
      ctx.fillStyle = '#0c0e1c80';
      ctx.beginPath();
      ctx.ellipse(p.x + 2, p.y + 9, 18, 11, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.translate(p.x, p.y + bob - (toy ? 6 : 0));
    ctx.fillStyle = style.glow;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.fill();

    if (!toy || !toy.drawPickup(ctx, style.bg)) {
      ctx.rotate(nowSec * 1.1 + p.id);
      ctx.fillStyle = '#111827';
      ctx.strokeStyle = style.bg;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(-13, -13, 26, 26, 6);
      ctx.fill();
      ctx.stroke();
      ctx.rotate(-(nowSec * 1.1 + p.id));
    }
    ctx.fillStyle = style.bg;
    ctx.strokeStyle = style.bg;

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
    } else if (p.kind === 'caltrops') {
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-7, 6);
      ctx.lineTo(0, -7);
      ctx.lineTo(7, 6);
      ctx.moveTo(0, -7);
      ctx.lineTo(0, 7);
      ctx.stroke();
    } else if (p.kind === 'oil_slick') {
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.quadraticCurveTo(8, 2, 0, 8);
      ctx.quadraticCurveTo(-8, 2, 0, -8);
      ctx.fill();
    } else if (p.kind === 'ripsaw') {
      ctx.beginPath();
      for (let k = 0; k < 12; k++) {
        const r = k % 2 === 0 ? 8.5 : 5;
        const a = (k * Math.PI) / 6;
        if (k === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
    } else if (p.kind === 'emp_pulse') {
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
      ctx.fill();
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

  private drawLivery(
    ctx: CanvasRenderingContext2D, car: CarState, carLen: number, carWid: number, stock: boolean
  ) {
    // Equipped Cosmetics: Livery!
    const livery = car.cosmetics?.livery ?? 'none';
    if (livery === 'stripes') {
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.fillRect(-carLen / 2 + 2, -4.5, carLen - 5, 3);
      ctx.fillRect(-carLen / 2 + 2, 1.5, carLen - 5, 3);
    } else if (livery === 'flames') {
      ctx.fillStyle = '#ffd60a';
      ctx.beginPath();
      ctx.moveTo(carLen / 2 - 2, -carWid * 0.35);
      ctx.lineTo(0, -carWid * 0.2);
      ctx.lineTo(6, 0);
      ctx.lineTo(-4, carWid * 0.2);
      ctx.lineTo(carLen / 2 - 2, carWid * 0.35);
      ctx.closePath();
      ctx.fill();
    } else if (livery === 'hazard') {
      ctx.fillStyle = 'rgba(17, 24, 39, 0.55)';
      for (let hx = -carLen / 2 + 4; hx < carLen / 2 - 6; hx += 10) {
        ctx.fillRect(hx, -carWid / 2 + 2, 4, carWid - 4);
      }
    } else if (stock) {
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(-carLen / 2 + 2, -3.5, carLen - 6, 7);
    }
  }

  private drawRoofMod(
    ctx: CanvasRenderingContext2D, car: CarState, carLen: number, carWid: number, isLight: boolean, nowSec: number
  ) {
    // Equipped Cosmetics: Roof Mods (Spoiler / Bullbar / Siren / Aero Wings)!
    const mod = car.cosmetics?.roofMod ?? 'none';
    if (mod === 'spoiler' || (mod === 'none' && isLight)) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-carLen / 2 - 2, -carWid / 2 + 1, 4.5, carWid - 2);
    } else if (mod === 'bullbar') {
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(carLen / 2 + 3, -carWid / 2);
      ctx.lineTo(carLen / 2 + 3, carWid / 2);
      ctx.stroke();
    } else if (mod === 'siren') {
      const flash = Math.floor(nowSec * 12) % 2 === 0;
      ctx.fillStyle = flash ? '#ff3b30' : '#0284c7';
      ctx.fillRect(-3, -7, 5, 7);
      ctx.fillStyle = flash ? '#0284c7' : '#ff3b30';
      ctx.fillRect(-3, 0, 5, 7);
    } else if (mod === 'wings') {
      ctx.fillStyle = '#ffd60a';
      ctx.beginPath();
      ctx.moveTo(-4, -carWid / 2);
      ctx.lineTo(-14, -carWid / 2 - 6);
      ctx.lineTo(-14, -carWid / 2);
      ctx.moveTo(-4, carWid / 2);
      ctx.lineTo(-14, carWid / 2 + 6);
      ctx.lineTo(-14, carWid / 2);
      ctx.fill();
    }
  }

  private drawCar(
    ctx: CanvasRenderingContext2D,
    car: CarState,
    isLocal: boolean,
    isBounty: boolean,
    isNemesis: boolean,
    state: GameState,
    nowSec: number,
    hitFlashAlpha = 0
  ): void {
    const pal = this.styleSpec.palette;
    if (!car.alive) {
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
    const [shx, shy] = pal.shadowOffset;
    const shadowX = shx + car.z * 0.65;
    const lift = this.styleId === 'toybox' && this.studio?.hasModel(car.id) ? car.z * 0.5 : 0;
    const shadowY = shy + car.z * 0.65 - lift;
    const isHeavy = car.carClass === 'heavy';
    const isLight = car.carClass === 'light';
    const isBike = car.carClass === 'bike';
    const isChariot = car.carClass === 'chariot';
    const carLen = isHeavy ? CAR_LENGTH + 5 : isBike ? 36 : isLight ? CAR_LENGTH - 2 : CAR_LENGTH;
    const carWid = isHeavy ? CAR_WIDTH + 6 : isBike ? 13 : isLight ? CAR_WIDTH - 2 : CAR_WIDTH;

    // Ground drop shadow (longer in Toybox Diorama!)
    ctx.save();
    ctx.translate(car.x + shadowX, car.y + shadowY);
    ctx.rotate(car.angle);
    ctx.fillStyle = `rgba(0, 0, 0, ${Math.max(0.18, pal.shadowAlpha - car.z * 0.004)})`;
    ctx.beginPath();
    ctx.roundRect(-carLen / 2, -carWid / 2, carLen, carWid, 6);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(car.x, car.y - lift);
    ctx.scale(jumpScale, jumpScale);
    ctx.rotate(car.angle);

    // Cyberpunk Night Headlight Cones cutting through the rain!
    if (pal.headlightCones) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const cone = ctx.createLinearGradient(carLen * 0.4, 0, carLen * 0.4 + 145, 0);
      cone.addColorStop(0, 'rgba(254, 240, 138, 0.36)');
      cone.addColorStop(1, 'rgba(254, 240, 138, 0)');
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.moveTo(carLen * 0.4, -carWid * 0.35);
      ctx.lineTo(carLen * 0.4 + 145, -carWid * 2.2);
      ctx.lineTo(carLen * 0.4 + 145, carWid * 2.2);
      ctx.lineTo(carLen * 0.4, carWid * 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Supersonic Demolition Mach Cone & Contrails!
    if (car.supersonic) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(carLen * 0.65, 0);
      ctx.lineTo(-carLen * 0.55, -carWid * 1.15);
      ctx.moveTo(carLen * 0.65, 0);
      ctx.lineTo(-carLen * 0.55, carWid * 1.15);
      ctx.stroke();
      ctx.strokeStyle = '#00f5d4';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(carLen * 0.48, 0, carWid * 0.72, -Math.PI * 0.45, Math.PI * 0.45);
      ctx.stroke();
      ctx.restore();
    }

    // Slipstream / Slingshot wake ribbons!
    if (car.drafting || car.slingshotTimer > 0) {
      ctx.strokeStyle = car.slingshotTimer > 0 ? '#ffd60a' : 'rgba(0, 245, 212, 0.7)';
      ctx.lineWidth = 2.5;
      for (const sy of [-carWid * 0.55, carWid * 0.55]) {
        ctx.beginPath();
        ctx.moveTo(carLen * 0.4, sy);
        ctx.lineTo(-carLen * 0.85, sy * 1.15);
        ctx.stroke();
      }
    }

    // Custom-colored Nitro / Slingshot Exhaust Flames!
    if (car.boosting || car.slingshotTimer > 0) {
      const [outerCol, innerCol] = FLAME_PALETTE[car.cosmetics?.flameColor ?? 'classic'];
      const fl = 14 + Math.random() * 14;
      ctx.fillStyle = outerCol;
      ctx.beginPath();
      ctx.moveTo(-carLen / 2, -carWid * 0.28);
      ctx.lineTo(-carLen / 2 - fl, 0);
      ctx.lineTo(-carLen / 2, carWid * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = innerCol;
      ctx.beginPath();
      ctx.moveTo(-carLen / 2, -carWid * 0.14);
      ctx.lineTo(-carLen / 2 - fl * 0.6, 0);
      ctx.lineTo(-carLen / 2, carWid * 0.14);
      ctx.closePath();
      ctx.fill();
    }

    // Ben-Hur Gladiator BIG Gleaming Spinning Wheel-Hub Scythes!
    if (isChariot && !(this.styleId === 'toybox' && this.studio?.hasModel(car.id))) {
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(-2, side * (carWid * 0.5 + 11));
        ctx.rotate(car.scytheSpin * side);
        ctx.strokeStyle = '#f8fafc';
        ctx.fillStyle = '#ffd60a';
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let b = 0; b < 4; b++) {
          const a = (b * Math.PI) / 2;
          ctx.moveTo(0, 0);
          ctx.lineTo(Math.cos(a) * 16, Math.sin(a) * 16);
        }
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    const modeled = this.styleId === 'toybox' && this.studio?.drawCar(ctx, car);
    if (modeled) {
      ctx.save();
      ctx.rotate(-car.angle);
      ctx.translate(0, -8);
      ctx.rotate(car.angle);
      this.drawLivery(ctx, car, carLen * 0.76, carWid * 0.73, false);
      this.drawRoofMod(ctx, car, carLen, carWid, false, nowSec);
      ctx.restore();
    } else if (isBike) {
      // Front & rear inline tires
      ctx.fillStyle = '#0c0f14';
      ctx.fillRect(-carLen / 2 - 3, -4, 12, 8);
      ctx.fillRect(carLen / 2 - 9, -4, 12, 8);
      // Sleek bike fairing
      ctx.fillStyle = car.color;
      ctx.strokeStyle = isLocal ? '#ffffff' : '#111827';
      ctx.lineWidth = isLocal ? 2.4 : 1.8;
      ctx.beginPath();
      ctx.roundRect(-carLen / 2 + 2, -carWid / 2, carLen - 4, carWid, 6);
      ctx.fill();
      ctx.stroke();
      // Wide chopper handlebars
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(8, -12);
      ctx.lineTo(8, 12);
      ctx.stroke();
      // Gleaming side machete / spiked bat held ready!
      ctx.strokeStyle = '#ffd60a';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(0, 6);
      ctx.lineTo(-10, 18);
      ctx.stroke();
      // Rider helmet
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(-2, 0, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, -3.5, 4.5, 7);

    } else {
      // 4 Tires
      ctx.fillStyle = '#0c0f14';
      ctx.fillRect(-16, -carWid / 2 - 2.5, 11, 4);
      ctx.fillRect(6, -carWid / 2 - 2.5, 11, 4);
      ctx.fillRect(-16, carWid / 2 - 1.5, 11, 4);
      ctx.fillRect(6, carWid / 2 - 1.5, 11, 4);

      // Main chassis
      ctx.fillStyle = car.color;
      ctx.beginPath();
      ctx.roundRect(-carLen / 2, -carWid / 2, carLen, carWid, isHeavy ? 4 : 7);
      ctx.fill();
      ctx.strokeStyle = isLocal ? '#ffffff' : pal.outline;
      ctx.lineWidth = isLocal ? Math.max(2.4, pal.outlineWidth) : pal.outlineWidth;
      ctx.stroke();

      this.drawLivery(ctx, car, carLen, carWid, true);

      // Cabin / windshield
      ctx.fillStyle = '#111827';
      ctx.beginPath();
      ctx.roundRect(-9, -carWid / 2 + 4, 19, carWid - 8, 4);
      ctx.fill();
      ctx.fillStyle = 'rgba(180, 230, 255, 0.35)';
      ctx.fillRect(4, -carWid / 2 + 5.5, 4, carWid - 11);

      // Deliverator Plow (glows amber when boost-locked!)
      if (isHeavy) {
        ctx.fillStyle = car.boosting ? '#ffd60a' : '#cbd5e1';
        ctx.beginPath();
        ctx.moveTo(carLen / 2 - 1, -carWid / 2 - 2);
        ctx.lineTo(carLen / 2 + 7, -carWid / 2 + 3);
        ctx.lineTo(carLen / 2 + 7, carWid / 2 - 3);
        ctx.lineTo(carLen / 2 - 1, carWid / 2 + 2);
        ctx.closePath();
        ctx.fill();
      }

      this.drawRoofMod(ctx, car, carLen, carWid, isLight, nowSec);

      // Twin hood machine guns
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(carLen / 2 - 4, -7.5, 9, 2.5);
      ctx.fillRect(carLen / 2 - 4, 5, 9, 2.5);

      // Headlights
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(carLen / 2 - 2, -carWid / 2 + 2, 3, 4);
      ctx.fillRect(carLen / 2 - 2, carWid / 2 - 6, 3, 4);

      // Battle scorch scars when damaged (<50% HP)
      if (car.hp < car.maxHp * 0.5) {
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.7)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-6, -4);
        ctx.lineTo(5, 4);
        ctx.moveTo(4, -5);
        ctx.lineTo(-4, 5);
        ctx.stroke();
      }
      // Glossy die-cast specular sheen (Toybox Diorama & wet Cyberpunk!)
      if (pal.glossySheen) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.26)';
        ctx.beginPath();
        ctx.roundRect(-carLen / 2 + 4, -carWid / 2 + 2.5, carLen - 9, carWid * 0.28, 3);
        ctx.fill();
      }
    }

    if (isBike) {
      // HUGE animated side bat/machete cleave slash arc!
      if (car.meleeSwingTimer > 0) {
        const side = car.meleeSwingSide;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 7;
        ctx.beginPath();
        ctx.arc(0, side * 6, 38, side > 0 ? 0.1 : -Math.PI + 0.1, side > 0 ? Math.PI - 0.1 : -0.1);
        ctx.stroke();
        ctx.strokeStyle = '#ffd60a';
        ctx.lineWidth = 3.5;
        ctx.stroke();
      }
    }
    // Visceral 70ms White Hit-Flash overlay so every MG bullet & ram punch registers!
    if (hitFlashAlpha > 0.02) {
      ctx.fillStyle = `rgba(255, 255, 255, ${hitFlashAlpha * 0.85})`;
      ctx.beginPath();
      ctx.roundRect(-carLen / 2 - 1, -carWid / 2 - 1, carLen + 2, carWid + 2, 7);
      ctx.fill();
    }

    // Status overlays: Burn glow / EMP static / Puncture sparks
    if (car.burnTimer > 0) {
      ctx.strokeStyle = '#ff9f0a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, carLen * 0.55, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (car.empSlowTimer > 0) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, carLen * 0.6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Stop-in-place Field Repair green ring
    if (car.repairing) {
      const ratio = Math.max(0, Math.min(1, car.hp / Math.max(1, car.maxHp)));
      ctx.strokeStyle = 'rgba(50, 215, 75, 0.28)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, carLen * 0.72, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#32d74b';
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

    // Danger-Close Incoming Missile Flare-Dodge Closing Ring!
    if (isLocal && car.incomingMissileDist > 0) {
      const norm = Math.max(0.2, car.incomingMissileDist / FLARE_DODGE_WINDOW_DIST);
      ctx.save();
      ctx.strokeStyle = '#ff3b30';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(car.x, car.y, 26 + norm * 32, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = '900 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd60a';
      ctx.fillText('BOOST -> FLARE!', car.x, car.y + 42);
      ctx.restore();
    }

    // Orbiting Missiles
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
        ctx.save();
        ctx.translate(ox, oy);
        ctx.rotate(om.angleOffset + Math.PI * 0.5);
        ctx.fillStyle = '#00f5d4';
        ctx.beginPath();
        ctx.moveTo(10, 0);
        ctx.lineTo(-7, -5);
        ctx.lineTo(-4, 0);
        ctx.lineTo(-7, 5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    }

    // Mode badges: Hot-Fuse Bomb, Vault Crown, Most-Wanted Bounty, Nemesis, Sumo Knockback %!
    const topY = car.y - lift - (modeled ? 35 : 32) - car.z * 0.35;
    if (isLocal && modeled) {
      ctx.fillStyle = '#ffd921';
      ctx.strokeStyle = '#171821';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(car.x - 6, topY + 6);
      ctx.lineTo(car.x + 6, topY + 6);
      ctx.lineTo(car.x, topY + 12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    const badgeY = state.config.mode === 'sumo' ? topY - 22 : topY - 17;

    if (car.hasBomb) {
      const pulse = 0.6 + 0.4 * Math.sin(nowSec * 16);
      ctx.save();
      ctx.strokeStyle = `rgba(255, 59, 48, ${pulse})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(car.x, car.y, 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = '900 18px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff3b30';
      ctx.fillText(`💣 ${Math.ceil(state.bombTimer)}`, car.x, badgeY - 2);
      ctx.restore();
    } else if (car.hasCrown || isBounty) {
      ctx.save();
      ctx.font = '900 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd60a';
      ctx.fillText(car.hasCrown ? '👑 CROWN' : '★ BOUNTY', car.x, badgeY);
      ctx.restore();
    } else if (isNemesis) {
      ctx.save();
      ctx.font = '900 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff3b30';
      ctx.fillText('⚔ NEMESIS', car.x, badgeY);
      ctx.restore();
    }

    // Comic roof taunt bubble (HONK!, mid-jump sunglasses, dizzy stars!)
    if (car.tauntTimer > 0 && car.tauntText) {
      ctx.save();
      ctx.font = '800 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      const txt =
        car.tauntText === 'COOL' ? '🕶️ AIR!' : car.tauntText === 'DIZZY' ? '💫' : car.tauntText;
      ctx.fillStyle = '#0f172a';
      ctx.fillText(txt, car.x + 1, badgeY - 13);
      ctx.fillStyle = '#ffd60a';
      ctx.fillText(txt, car.x, badgeY - 14);
      ctx.restore();
    }

    // Floating Name + Health Bar (or Knockback % in Sumo!)
    if (state.config.mode === 'sumo') {
      ctx.font = '900 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = car.knockbackPct > 120 ? '#ff3b30' : car.knockbackPct > 60 ? '#ffd60a' : '#32d74b';
      ctx.fillText(`${Math.round(car.knockbackPct)}%`, car.x, topY + 3);
      ctx.font = '700 10px system-ui, sans-serif';
      ctx.fillStyle = isLocal ? '#ffffff' : 'rgba(241, 245, 249, 0.85)';
      ctx.fillText(car.name, car.x, topY - 9);
    } else {
      const barW = 36;
      const hpRatio = Math.max(0, car.hp / car.maxHp);
      ctx.fillStyle = 'rgba(10, 14, 20, 0.72)';
      ctx.fillRect(car.x - barW / 2, topY, barW, 5);
      ctx.fillStyle = hpRatio > 0.5 ? '#32d74b' : hpRatio > 0.25 ? '#ffd60a' : '#ff3b30';
      ctx.fillRect(car.x - barW / 2 + 1, topY + 1, (barW - 2) * hpRatio, 3);

      ctx.font = '700 10px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = isLocal ? '#ffffff' : 'rgba(241, 245, 249, 0.85)';
      if (modeled) {
        ctx.font = '800 12px "Barlow Condensed", sans-serif';
        ctx.lineWidth = 3;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = '#171821';
        ctx.strokeText(isLocal ? 'YOU' : car.name, car.x, topY - 3);
        if (isLocal) ctx.fillStyle = '#ffd921';
      }
      ctx.fillText(isLocal && modeled ? 'YOU' : car.name, car.x, topY - 3);
    }
  }

  private drawAimLockPoint(ctx: CanvasRenderingContext2D, car: CarState, tx: number, ty: number): void {
    const progress = Math.min(1, car.mgLockTime / MG_LOCK_DELAY);
    const locked = progress >= 1;
    ctx.save();
    ctx.strokeStyle = locked ? 'rgba(255, 59, 48, 0.85)' : 'rgba(255, 214, 10, 0.55)';
    ctx.lineWidth = locked ? 2 : 1.4;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(car.x + Math.cos(car.angle) * 24, car.y + Math.sin(car.angle) * 24);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    ctx.setLineDash([]);
    const rad = 28 - progress * 8;
    ctx.translate(tx, ty);
    ctx.rotate(Math.PI / 4);
    ctx.strokeRect(-rad * 0.7, -rad * 0.7, rad * 1.4, rad * 1.4);
    ctx.restore();
  }

  private drawSpeedLines(ctx: CanvasRenderingContext2D, nowSec: number, color: string): void {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.24;
    ctx.lineWidth = 2;
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const outer = Math.hypot(cx, cy);
    const inner = outer * 0.62;
    ctx.beginPath();
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + Math.sin(nowSec * 14 + i) * 0.05;
      ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
      ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawRainOverlay(ctx: CanvasRenderingContext2D, nowSec: number): void {
    ctx.save();
    ctx.fillStyle = 'rgba(12, 24, 38, 0.14)';
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.36)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    const count = 34;
    for (let i = 0; i < count; i++) {
      const rx = ((i * 197.3 + nowSec * 210) % (this.width + 60)) - 30;
      const ry = ((i * 113.7 + nowSec * 680) % (this.height + 60)) - 30;
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 9, ry + 26);
    }
    ctx.stroke();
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
      const halfAxle = car.carClass === 'bike' ? 2 : 9;
      const lx = car.x - fx * 14 - rx * halfAxle;
      const ly = car.y - fy * 14 - ry * halfAxle;
      const wx = car.x - fx * 14 + rx * halfAxle;
      const wy = car.y - fy * 14 + ry * halfAxle;

      const prev = this.prevWheelPos.get(car.id);
      if (car.drifting && prev && Math.hypot(lx - prev.lx, ly - prev.ly) < 40) {
        if (this.scorchCtx) {
          this.scorchCtx.strokeStyle =
            this.styleId === 'cyberpunk' ? 'rgba(0, 245, 212, 0.22)' : 'rgba(12, 14, 18, 0.34)';
          this.scorchCtx.lineWidth = 3.2;
          this.scorchCtx.beginPath();
          this.scorchCtx.moveTo(prev.lx, prev.ly);
          this.scorchCtx.lineTo(lx, ly);
          if (car.carClass !== 'bike') {
            this.scorchCtx.moveTo(prev.rx, prev.ry);
            this.scorchCtx.lineTo(wx, wy);
          }
          this.scorchCtx.stroke();
        } else {
          this.skids.push({ x1: prev.lx, y1: prev.ly, x2: lx, y2: ly, alpha: 0.42 });
          if (car.carClass !== 'bike') {
            this.skids.push({ x1: prev.rx, y1: prev.ry, x2: wx, y2: wy, alpha: 0.42 });
          }
          if (this.skids.length > 360) this.skids.splice(0, 20);
        }
      }
      this.prevWheelPos.set(car.id, { lx, ly, rx: wx, ry: wy });

      if (car.hp < car.maxHp * 0.45 && Math.random() < (car.hp < car.maxHp * 0.22 ? 0.5 : 0.22)) {
        this.addParticle(
          car.x + fx * 10 + (Math.random() - 0.5) * 6,
          car.y + fy * 10 + (Math.random() - 0.5) * 6,
          (Math.random() - 0.5) * 30,
          (Math.random() - 0.5) * 30,
          4 + Math.random() * 4,
          car.hp < car.maxHp * 0.22 && Math.random() < 0.4 ? '#ff595e' : '#64748b',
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
    if (this.styleId === 'toybox') y -= 40;
    this.popups.push({ x, y, text, color, life: 1.05, maxLife: 1.05 });
    if (this.popups.length > 24) this.popups.shift();
  }

  private updateAndDrawParticles(ctx: CanvasRenderingContext2D, dt: number, camZoom: number): void {
    const pal = this.styleSpec.palette;
    const minRadius = 2.4 / Math.max(0.35, camZoom);
    const drag = Math.pow(0.94, dt * 60);
    const useLighter = this.styleId === 'cyberpunk';

    ctx.save();
    if (useLighter) ctx.globalCompositeOperation = 'lighter';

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
        if (pal.cartoonBurstStars) {
          // 1930s Cartoon spiky starburst!
          ctx.strokeStyle = pal.outline;
          ctx.fillStyle = p.color;
          ctx.globalAlpha = ratio * 0.85;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          const spikes = 10;
          for (let k = 0; k < spikes * 2; k++) {
            const r = k % 2 === 0 ? radius : radius * 0.56;
            const a = (k * Math.PI) / spikes;
            const px = p.x + Math.cos(a) * r;
            const py = p.y + Math.sin(a) * r;
            if (k === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.stroke();
        } else {
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = ratio * 0.85;
          ctx.lineWidth = Math.max(2, 4.5 * ratio);
          ctx.beginPath();
          ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= drag;
        p.vy *= drag;
        const r = Math.max(minRadius, p.size * (0.45 + ratio * 0.55));
        ctx.fillStyle = p.color;
        ctx.globalAlpha = ratio;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
        if (pal.cartoonBurstStars && r > 4) {
          ctx.strokeStyle = pal.outline;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
  }

  private updateAndDrawPopupsScreenSpace(
    ctx: CanvasRenderingContext2D,
    dt: number,
    cam: CameraState
  ): void {
    const fontSize = this.width < 520 ? 18 : 20;
    ctx.save();
    ctx.font = this.styleId === 'toybox'
      ? `italic 900 ${fontSize + 3}px "Barlow Condensed", sans-serif`
      : `900 ${fontSize}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.life -= dt;
      pop.y -= 42 * dt;
      if (pop.life <= 0) {
        this.popups.splice(i, 1);
        continue;
      }
      const sx = (pop.x - cam.x) * cam.zoom + this.width * 0.5 + cam.shakeX;
      const sy = (pop.y - cam.y) * cam.zoom + this.height * 0.5 + cam.shakeY;
      ctx.globalAlpha = Math.min(1, pop.life * 1.6);
      ctx.strokeStyle = '#0b0f14';
      ctx.lineWidth = 4.5;
      ctx.strokeText(pop.text, sx, sy);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, sx, sy);
    }
    ctx.restore();
  }

  private drawAnnounceSlam(
    ctx: CanvasRenderingContext2D,
    slam: { text: string; color: string; life: number; maxLife: number }
  ): void {
    const elapsed = slam.maxLife - slam.life;
    const popScale = elapsed < 0.14 ? 1.55 - (elapsed / 0.14) * 0.55 : 1.0;
    const alpha = slam.life < 0.28 ? slam.life / 0.28 : 1;
    const fontSize = this.width < 520 ? 28 : 40;

    ctx.save();
    ctx.translate(this.width * 0.5, this.height * 0.24);
    ctx.scale(popScale, popScale);
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.font = `950 ${fontSize}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#090d14';
    ctx.lineWidth = 8;
    ctx.strokeText(slam.text, 0, 0);
    ctx.fillStyle = slam.color;
    ctx.fillText(slam.text, 0, 0);
    ctx.restore();
  }

  private drawStylePostProcess(ctx: CanvasRenderingContext2D, nowSec: number): void {
    const pal = this.styleSpec.palette;

    if (pal.nightOverlayAlpha > 0) {
      ctx.fillStyle = `rgba(6, 10, 24, ${pal.nightOverlayAlpha})`;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    if (pal.filmGrainAlpha > 0) {
      const grain = this.getGrainCanvas();
      ctx.save();
      ctx.globalAlpha = pal.filmGrainAlpha;
      const ox = Math.floor((nowSec * 37) % 64);
      const oy = Math.floor((nowSec * 53) % 64);
      const pat = ctx.createPattern(grain, 'repeat');
      if (pat) {
        ctx.translate(-ox, -oy);
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, this.width + 64, this.height + 64);
      }
      ctx.restore();
    }

    // Subtle atmospheric vignette framing
    const grad = ctx.createRadialGradient(
      this.width * 0.5,
      this.height * 0.5,
      Math.min(this.width, this.height) * 0.36,
      this.width * 0.5,
      this.height * 0.5,
      Math.max(this.width, this.height) * 0.72
    );
    grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    grad.addColorStop(1, pal.vignetteColor);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.width, this.height);
  }

  private drawConveyorBelt(
    ctx: CanvasRenderingContext2D,
    conv: NonNullable<TrackDefinition['conveyor']>,
    nowSec: number
  ): void {
    ctx.save();
    ctx.translate(conv.x, conv.y);
    ctx.rotate(conv.angle);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.78)';
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 3;
    ctx.fillRect(-conv.length * 0.5, -conv.width * 0.5, conv.length, conv.width);
    ctx.strokeRect(-conv.length * 0.5, -conv.width * 0.5, conv.length, conv.width);

    const dir = conv.push >= 0 ? 1 : -1;
    const shift = ((nowSec * 65 * dir) % 32 + 32) % 32;
    ctx.strokeStyle = 'rgba(255, 214, 10, 0.58)';
    ctx.lineWidth = 3;
    for (let x = -conv.length * 0.45; x <= conv.length * 0.45; x += 52) {
      for (let y = -conv.width * 0.35 + shift - 16; y <= conv.width * 0.35; y += 32) {
        ctx.beginPath();
        ctx.moveTo(x - 10, y - 5 * dir);
        ctx.lineTo(x, y + 6 * dir);
        ctx.lineTo(x + 10, y - 5 * dir);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawHazardSwitches(
    ctx: CanvasRenderingContext2D,
    defs: HazardSwitchDef[],
    states: HazardSwitchState[],
    nowSec: number
  ): void {
    for (const def of defs) {
      const st = states.find((s) => s.id === def.id);
      const phase = st?.phase ?? 'ready';
      const cd = st?.cooldown ?? 0;
      const ready = phase === 'ready' && cd <= 0;
      const pulse = 0.65 + 0.35 * Math.sin(nowSec * 9 + def.id);

      ctx.save();
      // Dashed cable connecting switch to target hazard
      if (st) {
        ctx.strokeStyle =
          phase !== 'ready'
            ? 'rgba(255, 59, 48, 0.7)'
            : ready
              ? 'rgba(255, 214, 10, 0.38)'
              : 'rgba(148, 163, 184, 0.25)';
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 10]);
        ctx.beginPath();
        ctx.moveTo(def.x, def.y);
        ctx.lineTo(st.targetX, st.targetY);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.translate(def.x, def.y);
      // Outer glowing trigger ring
      ctx.fillStyle =
        phase === 'active'
          ? 'rgba(255, 59, 48, 0.35)'
          : phase === 'warning'
            ? 'rgba(255, 159, 10, 0.38)'
            : ready
              ? `rgba(255, 214, 10, ${0.2 + pulse * 0.18})`
              : 'rgba(71, 85, 105, 0.35)';
      ctx.beginPath();
      ctx.arc(0, 0, def.radius + (ready ? pulse * 5 : 0), 0, Math.PI * 2);
      ctx.fill();

      // Switch steel base
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = phase !== 'ready' ? '#ff3b30' : ready ? '#ffd60a' : '#64748b';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, def.radius * 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Cooldown recharge arc
      if (!ready && cd > 0) {
        const frac = Math.max(0, Math.min(1, 1 - cd / Math.max(1, def.cooldownSec)));
        ctx.strokeStyle = '#00f5d4';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, def.radius * 0.92, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
        ctx.stroke();
      }

      // Red trigger button center
      ctx.fillStyle = phase !== 'ready' ? '#ff3b30' : ready ? '#ff3b30' : '#475569';
      ctx.beginPath();
      ctx.arc(0, 0, def.radius * 0.42, 0, Math.PI * 2);
      ctx.fill();

      // Readable world label
      ctx.font = '900 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0b0f14';
      ctx.fillText(ready ? def.label : phase !== 'ready' ? 'TRIGGERED!' : `${Math.ceil(cd)}s`, 1, -def.radius - 7);
      ctx.fillStyle = ready ? '#ffd60a' : phase !== 'ready' ? '#ff595e' : '#cbd5e1';
      ctx.fillText(ready ? def.label : phase !== 'ready' ? 'TRIGGERED!' : `${Math.ceil(cd)}s`, 0, -def.radius - 8);
      ctx.restore();
    }
  }

  private drawPendulumWreckingBall(
    ctx: CanvasRenderingContext2D,
    def: NonNullable<TrackDefinition['pendulum']>,
    time: number,
    nowSec: number
  ): void {
    const p = evaluatePendulum(def, time);
    ctx.save();
    // Subtle danger sweep arc on floor
    ctx.strokeStyle = 'rgba(255, 159, 10, 0.25)';
    ctx.lineWidth = def.radius * 1.1;
    ctx.beginPath();
    ctx.arc(def.pivotX, def.pivotY, def.armLength, def.angle - def.maxAngle, def.angle + def.maxAngle);
    ctx.stroke();

    // Floor drop shadow of chain & ball
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(def.pivotX + 8, def.pivotY + 10);
    ctx.lineTo(p.x + 12, p.y + 14);
    ctx.stroke();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    ctx.arc(p.x + 12, p.y + 14, def.radius, 0, Math.PI * 2);
    ctx.fill();

    // Steel chain & pivot hub
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(def.pivotX, def.pivotY);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(def.pivotX, def.pivotY, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Heavy iron wrecking ball with glowing hazard band!
    const grad = ctx.createRadialGradient(p.x - 8, p.y - 8, 4, p.x, p.y, def.radius);
    grad.addColorStop(0, '#94a3b8');
    grad.addColorStop(0.55, '#334155');
    grad.addColorStop(1, '#0f172a');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(p.x, p.y, def.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = Math.floor(nowSec * 6) % 2 === 0 ? '#ffd60a' : '#ff3b30';
    ctx.lineWidth = 3.5;
    ctx.stroke();
    ctx.restore();
  }

  private drawSlagLadleCrane(
    ctx: CanvasRenderingContext2D,
    def: NonNullable<TrackDefinition['slagLadle']>,
    sw: HazardSwitchState | undefined,
    nowSec: number
  ): void {
    const phase = sw?.phase ?? 'ready';
    const swing = phase === 'ready' ? 0.15 : phase === 'warning' ? 0.65 + 0.35 * Math.sin(nowSec * 14) : 1.0;
    const tipX = def.pivotX + (def.x - def.pivotX) * swing;
    const tipY = def.pivotY + (def.y - def.pivotY) * swing;

    ctx.save();
    // Warning pour target zone on asphalt while crane swings in!
    if (phase === 'warning') {
      const pulse = 0.5 + 0.5 * Math.sin(nowSec * 18);
      ctx.save();
      ctx.translate(def.x, def.y);
      ctx.rotate(def.angle);
      ctx.fillStyle = `rgba(255, 59, 48, ${0.18 + pulse * 0.2})`;
      ctx.strokeStyle = '#ff9f0a';
      ctx.lineWidth = 4;
      ctx.setLineDash([12, 8]);
      ctx.strokeRect(-def.length * 0.5, -def.width * 0.5, def.length, def.width);
      ctx.fillRect(-def.length * 0.5, -def.width * 0.5, def.length, def.width);
      ctx.setLineDash([]);
      ctx.fillStyle = '#fef08a';
      ctx.font = '900 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('MOLTEN SLAG INCOMING!', 0, 5);
      ctx.restore();
    }

    // Steel crane arm
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(def.pivotX, def.pivotY);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Crane tower pivot
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(def.pivotX, def.pivotY, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Molten cauldron ladle bucket
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(tipX, tipY, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = phase !== 'ready' ? '#ff9f0a' : '#ea580c';
    ctx.beginPath();
    ctx.arc(tipX, tipY, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(tipX, tipY, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawOffscreenPointer(
    ctx: CanvasRenderingContext2D,
    wx: number,
    wy: number,
    cam: CameraState,
    color: string
  ): void {
    const sx = (wx - cam.x) * cam.zoom + this.width * 0.5;
    const sy = (wy - cam.y) * cam.zoom + this.height * 0.5;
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
    ctx.fillStyle = color;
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
    const mapW = this.width < 520 ? 84 : 138;
    const mapH = Math.round(mapW * (track.worldHeight / track.worldWidth));
    const padX = 12;
    const padY = this.width < 520 ? 54 : 66;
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

    if (track.isArena && track.arenaCenter && track.arenaBaseRadius) {
      ctx.beginPath();
      ctx.arc(
        x0 + 7 + track.arenaCenter.x * scaleX,
        y0 + 7 + track.arenaCenter.y * scaleY,
        (state.config.mode === 'sumo' ? state.arenaRadius : track.arenaBaseRadius) * scaleX,
        0,
        Math.PI * 2
      );
      ctx.strokeStyle = state.config.mode === 'sumo' ? '#ff3b30' : 'rgba(203, 213, 225, 0.5)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    } else {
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
    }

    const localCar = state.cars.find((c) => c.id === localPlayerId);
    if (localCar && state.config.mode === 'race') {
      const cp = track.checkpoints[localCar.nextCheckpoint];
      ctx.fillStyle = '#00f5d4';
      ctx.beginPath();
      ctx.arc(x0 + 7 + cp.x * scaleX, y0 + 7 + cp.y * scaleY, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    if (state.boss?.alive) {
      ctx.fillStyle = '#ff3b30';
      ctx.beginPath();
      ctx.arc(x0 + 7 + state.boss.x * scaleX, y0 + 7 + state.boss.y * scaleY, 5, 0, Math.PI * 2);
      ctx.fill();
    }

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
