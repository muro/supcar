/**
 * Client-side Game Feel Engine:
 * - Hit-stop & brief particle slow-mo on big wrecks/demos (never pauses authoritative netcode!)
 * - White hit-flash overlay per car (70ms) so every gun hit and ram registers viscerally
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
  actionHeat = 0;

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
    this.actionHeat = 0;
  }

  addActionHeat(amount: number): void {
    this.actionHeat = Math.min(1, this.actionHeat + amount);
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
    } else if (kind === 'wreck') {
      this.freezeTimer = Math.max(this.freezeTimer, 0.075);
      this.slowMoTimer = Math.max(this.slowMoTimer, 0.34);
    } else {
      this.freezeTimer = Math.max(this.freezeTimer, 0.035);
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
    this.actionHeat = Math.max(0, this.actionHeat - dt * 0.7);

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
