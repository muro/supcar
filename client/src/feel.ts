/**
 * Client-side Game Feel Engine:
 * - Hit-stop & brief particle slow-mo on big wrecks/demos (never pauses authoritative netcode!)
 * - White hit-flash overlay per car (70ms) so every gun hit and ram registers viscerally
 * - Camera zoom punch-in & 2-frame rotational micro-kick
 * - Unreal Tournament centered screen-space slam announcer queue!
 */

export interface AnnounceSlam {
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export class GameFeelEngine {
  private freezeTimer = 0;
  private slowMoTimer = 0;
  private hitFlashes = new Map<string, number>();
  private slamQueue: AnnounceSlam[] = [];
  activeSlam: AnnounceSlam | null = null;
  cameraPunch = 0; // multiplies camera zoom by 1 + cameraPunch (up to +0.14)
  cameraTiltRad = 0; // brief 2-frame rotational kick

  get fxTimeScale(): number {
    if (this.freezeTimer > 0) return 0.06;
    if (this.slowMoTimer > 0) return 0.42;
    return 1.0;
  }

  reset(): void {
    this.freezeTimer = 0;
    this.slowMoTimer = 0;
    this.hitFlashes.clear();
    this.slamQueue = [];
    this.activeSlam = null;
    this.cameraPunch = 0;
    this.cameraTiltRad = 0;
  }

  triggerHitFlash(carId: string, duration = 0.08): void {
    this.hitFlashes.set(carId, Math.max(duration, this.hitFlashes.get(carId) ?? 0));
  }

  getHitFlashAlpha(carId: string): number {
    const t = this.hitFlashes.get(carId) ?? 0;
    return t > 0 ? Math.min(1, t / 0.08) : 0;
  }

  triggerImpact(kind: 'heavy_hit' | 'wreck' | 'supersonic_demo'): void {
    if (kind === 'supersonic_demo') {
      this.freezeTimer = Math.max(this.freezeTimer, 0.1);
      this.slowMoTimer = Math.max(this.slowMoTimer, 0.42);
      this.cameraPunch = Math.min(0.15, this.cameraPunch + 0.14);
      this.cameraTiltRad = (Math.random() < 0.5 ? -1 : 1) * 0.018;
    } else if (kind === 'wreck') {
      this.freezeTimer = Math.max(this.freezeTimer, 0.075);
      this.slowMoTimer = Math.max(this.slowMoTimer, 0.34);
      this.cameraPunch = Math.min(0.14, this.cameraPunch + 0.11);
      this.cameraTiltRad = (Math.random() < 0.5 ? -1 : 1) * 0.014;
    } else {
      this.freezeTimer = Math.max(this.freezeTimer, 0.035);
      this.cameraPunch = Math.min(0.08, this.cameraPunch + 0.055);
      this.cameraTiltRad = (Math.random() < 0.5 ? -1 : 1) * 0.008;
    }
  }

  pushAnnounce(text: string, color = '#ffd60a'): void {
    const clean = text.trim();
    if (!clean) return;
    if (this.slamQueue.length > 3) this.slamQueue.shift();
    this.slamQueue.push({ text: clean, color, life: 1.55, maxLife: 1.55 });
  }

  step(dt: number): void {
    if (this.freezeTimer > 0) this.freezeTimer = Math.max(0, this.freezeTimer - dt);
    if (this.slowMoTimer > 0) this.slowMoTimer = Math.max(0, this.slowMoTimer - dt);
    this.cameraPunch = Math.max(0, this.cameraPunch - dt * 0.65);
    this.cameraTiltRad *= Math.pow(0.2, dt * 18);
    if (Math.abs(this.cameraTiltRad) < 0.0005) this.cameraTiltRad = 0;

    for (const [id, t] of this.hitFlashes) {
      const next = t - dt;
      if (next <= 0) this.hitFlashes.delete(id);
      else this.hitFlashes.set(id, next);
    }

    if (!this.activeSlam && this.slamQueue.length > 0) {
      this.activeSlam = this.slamQueue.shift()!;
    }
    if (this.activeSlam) {
      this.activeSlam.life -= dt;
      if (this.activeSlam.life <= 0) {
        this.activeSlam = this.slamQueue.shift() ?? null;
      }
    }
  }
}
