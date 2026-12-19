/**
 * Procedural Adaptive Arcade Synth Music (WebAudio lookahead scheduler):
 * - Zero audio file downloads, 100% offline PWA friendly.
 * - Scales dynamically with race intensity (0..1) and Overdrive (+8 BPM, +1 semitone, double-time hats).
 * - Ducks smoothly on big wrecks/explosions so combat impacts punch through!
 */

const BASE_ARP_NOTES = [
  57, 60, 64, 69, 64, 60, 67, 64, // Am
  53, 57, 60, 65, 60, 57, 64, 60, // F
  48, 52, 55, 60, 55, 52, 59, 55, // C
  55, 59, 62, 67, 62, 59, 64, 62, // G
];

const LEAD_NOTES = [
  69, 0, 72, 0, 76, 74, 72, 0,
  65, 0, 69, 0, 72, 71, 69, 0,
  67, 0, 72, 0, 74, 72, 67, 0,
  71, 0, 74, 76, 79, 0, 76, 74,
];

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class AdaptiveMusicEngine {
  private ctx: AudioContext | null = null;
  private bus: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextNoteTime = 0;
  private stepIdx = 0;
  private playing = false;
  private enabled = true;
  private intensity = 0.25;
  private overdrive = false;
  private duckUntil = 0;

  attach(ctx: AudioContext, destination: AudioNode, noiseBuffer: AudioBuffer): void {
    this.ctx = ctx;
    this.noiseBuf = noiseBuffer;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0.22;
    this.bus.connect(destination);
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) this.stop();
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  setIntensity(intensity: number, overdrive: boolean): void {
    this.intensity = Math.max(0, Math.min(1, intensity));
    this.overdrive = overdrive;
  }

  duck(durationSec = 0.35): void {
    if (!this.ctx || !this.bus) return;
    const now = this.ctx.currentTime;
    this.duckUntil = Math.max(this.duckUntil, now + durationSec);
    this.bus.gain.cancelScheduledValues(now);
    this.bus.gain.setTargetAtTime(0.08, now, 0.02);
    this.bus.gain.setTargetAtTime(0.22, this.duckUntil, 0.14);
  }

  start(): void {
    if (!this.enabled || this.playing || !this.ctx || !this.bus) return;
    this.playing = true;
    this.stepIdx = 0;
    this.nextNoteTime = this.ctx.currentTime + 0.05;
    this.timer = setInterval(() => this.schedule(), 30);
  }

  stop(): void {
    this.playing = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private schedule(): void {
    if (!this.ctx || !this.bus || !this.playing) return;
    const bpm = this.overdrive ? 142 : 132;
    const sixteenth = 60 / bpm / 4;
    const horizon = this.ctx.currentTime + 0.12;

    while (this.nextNoteTime < horizon) {
      this.playStep(this.stepIdx, this.nextNoteTime, sixteenth);
      this.nextNoteTime += sixteenth;
      this.stepIdx = (this.stepIdx + 1) % 32;
    }
  }

  private playStep(step: number, t: number, stepLen: number): void {
    if (!this.ctx || !this.bus) return;
    const transpose = this.overdrive ? 1 : 0;

    // L0: Punchy 4/4 Kick + offbeat hi-hat
    if (step % 4 === 0) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(132, t);
      osc.frequency.exponentialRampToValueAtTime(38, t + 0.11);
      gain.gain.setValueAtTime(0.38, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
      osc.connect(gain);
      gain.connect(this.bus);
      osc.start(t);
      osc.stop(t + 0.14);
    }

    if (this.noiseBuf && (step % 4 === 2 || (this.overdrive && step % 2 === 1))) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.value = 7200;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(step % 4 === 2 ? 0.12 : 0.06, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.bus);
      src.start(t, (step * 0.07) % 1.4, 0.05);
    }

    // Snare on beats 2 & 4 when intensity > 0.35
    if (this.noiseBuf && this.intensity > 0.35 && step % 8 === 4) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1800;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.22, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.bus);
      src.start(t, (step * 0.11) % 1.2, 0.12);
    }

    // L1: Driving 16th Sawtooth Bass Arp
    if (this.intensity > 0.12) {
      const note = BASE_ARP_NOTES[step % BASE_ARP_NOTES.length] + transpose - 12;
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(midiToHz(note), t);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(340 + this.intensity * 900, t);
      gain.gain.setValueAtTime(0.14, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + stepLen * 0.88);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.bus);
      osc.start(t);
      osc.stop(t + stepLen);
    }

    // L2: Arcade Square Lead when action heats up (>0.45 or Overdrive)
    if (this.intensity > 0.45 || this.overdrive) {
      const lead = LEAD_NOTES[step % LEAD_NOTES.length];
      if (lead > 0) {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(midiToHz(lead + transpose), t);
        gain.gain.setValueAtTime(0.085, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + stepLen * 1.6);
        osc.connect(gain);
        gain.connect(this.bus);
        osc.start(t);
        osc.stop(t + stepLen * 1.7);
      }
    }
  }
}
