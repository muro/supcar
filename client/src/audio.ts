import { GameEventType } from '@supcar/shared';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private muted = false;
  private unlocked = false;

  get isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.36, this.ctx.currentTime, 0.02);
    }
    return this.muted;
  }

  unlock(): void {
    if (this.unlocked) {
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.36;
    this.master.connect(this.ctx.destination);

    // Continuous subtle engine drone pitched to speed
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 55;

    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 180;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;

    this.engineOsc.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.engineOsc.start();

    this.unlocked = true;
  }

  updateEngine(speed: number, boosting: boolean, active: boolean): void {
    if (!this.ctx || !this.engineOsc || !this.engineGain || !this.engineFilter) return;
    const now = this.ctx.currentTime;
    if (!active || this.muted) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }
    const norm = Math.min(1.4, speed / 480);
    const freq = 52 + norm * 105 + (boosting ? 42 : 0);
    const cutoff = 160 + norm * 320 + (boosting ? 300 : 0);
    this.engineOsc.frequency.setTargetAtTime(freq, now, 0.05);
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.05);
    this.engineGain.gain.setTargetAtTime(boosting ? 0.14 : 0.08 + norm * 0.04, now, 0.06);
  }

  playCountdown(go: boolean): void {
    this.playTone(go ? 880 : 440, go ? 0.25 : 0.11, 'square', 0.18, go ? 1120 : 440);
  }

  playEvent(type: GameEventType, distanceRatio = 0): void {
    if (!this.ctx || !this.master || this.muted) return;
    const atten = Math.max(0.15, 1 - distanceRatio * 0.8);

    switch (type) {
      case 'mg_fire':
        this.playNoise(0.035, 1900, 0.14 * atten);
        this.playTone(230, 0.04, 'sawtooth', 0.1 * atten, 110);
        break;
      case 'missile_launch':
        this.playNoise(0.24, 900, 0.2 * atten);
        this.playTone(220, 0.22, 'sawtooth', 0.16 * atten, 560);
        break;
      case 'mine_drop':
        this.playTone(320, 0.07, 'triangle', 0.18 * atten, 180);
        setTimeout(() => this.playTone(680, 0.05, 'sine', 0.12 * atten, 680), 90);
        break;
      case 'orbit_activate':
        this.playTone(300, 0.22, 'sine', 0.2 * atten, 920);
        break;
      case 'explosion':
      case 'wreck':
        this.playNoise(type === 'wreck' ? 0.45 : 0.28, 380, (type === 'wreck' ? 0.42 : 0.3) * atten);
        this.playTone(115, 0.3, 'triangle', 0.28 * atten, 34);
        break;
      case 'hit':
        this.playTone(170, 0.05, 'square', 0.1 * atten, 95);
        break;
      case 'debris_hit':
        this.playNoise(0.11, 780, 0.22 * atten);
        this.playTone(140, 0.09, 'sawtooth', 0.15 * atten, 62);
        break;
      case 'intercept':
        this.playTone(760, 0.09, 'square', 0.18 * atten, 1280);
        break;
      case 'pickup':
        this.playTone(523, 0.08, 'triangle', 0.2 * atten, 659);
        setTimeout(() => this.playTone(784, 0.12, 'triangle', 0.2 * atten, 1046), 70);
        break;
      case 'checkpoint':
        this.playTone(660, 0.08, 'sine', 0.16 * atten, 880);
        break;
      case 'lap':
        this.playTone(587, 0.1, 'triangle', 0.22 * atten, 587);
        setTimeout(() => this.playTone(880, 0.12, 'triangle', 0.22 * atten, 1175), 90);
        break;
      case 'jump':
        this.playTone(210, 0.18, 'sine', 0.18 * atten, 520);
        break;
      case 'boost_pad':
        this.playTone(340, 0.16, 'sawtooth', 0.15 * atten, 760);
        break;
    }
  }

  private playTone(
    startFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    endFreq: number
  ): void {
    if (!this.ctx || !this.master || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, now);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  private playNoise(duration: number, filterFreq: number, volume: number): void {
    if (!this.ctx || !this.master || this.muted) return;
    const sampleCount = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(now);
  }
}
