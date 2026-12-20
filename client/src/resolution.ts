/** Only the race canvas changes resolution. Keep CSS pixels, steering and camera framing stable. */
export class RaceResolution {
  private limit = 2;
  private seconds = 0;
  private frames = 0;

  reset() {
    this.limit = 2;
    this.seconds = this.frames = 0;
  }

  sample(deviceRatio: number, dt: number) {
    const current = Math.min(deviceRatio, this.limit);
    if (current <= 1 || dt <= 0) return current;

    // Ignore isolated stalls (e.g. loading a map or resuming the tab). Only
    // reduce detail for sustained frame rates below 48 fps. Hold that level
    // until the next race or resize so the canvas doesn't keep reallocating.
    this.seconds += Math.min(dt, 0.05);
    this.frames++;
    if (this.seconds >= 0.8) {
      const fps = this.frames / this.seconds;
      if (fps < 48) this.limit = Math.max(1, current - (fps < 38 ? 0.5 : 0.25));
      this.seconds = this.frames = 0;
    }
    return Math.min(deviceRatio, this.limit);
  }
}
