import { GameEventType } from '@supcar/shared';
import { AdaptiveMusicEngine } from './music.js';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private skidGain: GainNode | null = null;

  readonly music = new AdaptiveMusicEngine();
  private muted = false;
  private unlocked = false;

  get isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.42, this.ctx.currentTime, 0.02);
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

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();

    // Master limiter / compressor prevents stacked explosions from clipping on phone speakers!
    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -14;
    this.compressor.ratio.value = 6;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.14;

    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.42;

    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = 0.95;

    this.sfxBus.connect(this.compressor);
    this.compressor.connect(this.master);
    this.master.connect(this.ctx.destination);

    // Pre-allocate ONE reusable 2-second white-noise buffer (zero GC stutters on phones!)
    const len = this.ctx.sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    this.music.attach(this.ctx, this.compressor, this.noiseBuffer);

    // Engine oscillator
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
    this.engineGain.connect(this.sfxBus);
    this.engineOsc.start();

    // Continuous drift tire squeal bus (looping filtered noise)
    const skidSrc = this.ctx.createBufferSource();
    skidSrc.buffer = this.noiseBuffer;
    skidSrc.loop = true;
    const skidFilter = this.ctx.createBiquadFilter();
    skidFilter.type = 'bandpass';
    skidFilter.frequency.value = 2150;
    skidFilter.Q.value = 4.5;
    this.skidGain = this.ctx.createGain();
    this.skidGain.gain.value = 0;
    skidSrc.connect(skidFilter);
    skidFilter.connect(this.skidGain);
    this.skidGain.connect(this.sfxBus);
    skidSrc.start();

    this.unlocked = true;
  }

  updateEngine(speed: number, boosting: boolean, drifting: boolean, active: boolean): void {
    if (!this.ctx || !this.engineOsc || !this.engineGain || !this.engineFilter || !this.skidGain) return;
    const now = this.ctx.currentTime;
    if (!active || this.muted) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.skidGain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }
    const norm = Math.min(1.45, speed / 480);
    const freq = 52 + norm * 108 + (boosting ? 46 : 0);
    const cutoff = 160 + norm * 340 + (boosting ? 340 : 0);
    this.engineOsc.frequency.setTargetAtTime(freq, now, 0.05);
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.05);
    this.engineGain.gain.setTargetAtTime(boosting ? 0.14 : 0.075 + norm * 0.04, now, 0.06);
    this.skidGain.gain.setTargetAtTime(drifting ? 0.065 : 0, now, 0.04);
  }

  playCountdown(go: boolean): void {
    this.playTone(go ? 880 : 440, go ? 0.25 : 0.11, 'square', 0.2, go ? 1120 : 440);
  }

  playHorn(style = 'rally', atten = 1, pan = 0): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const now = this.ctx.currentTime;
    if (style === 'truck') {
      this.playToneAt(now, 148, 0.34, 'sawtooth', 0.24 * atten, 144, pan);
      this.playToneAt(now, 186, 0.34, 'sawtooth', 0.2 * atten, 182, pan);
    } else if (style === 'chiptune') {
      this.playToneAt(now, 587, 0.09, 'square', 0.18 * atten, 587, pan);
      this.playToneAt(now + 0.09, 880, 0.14, 'square', 0.18 * atten, 1175, pan);
    } else if (style === 'siren') {
      this.playToneAt(now, 620, 0.15, 'triangle', 0.2 * atten, 1080, pan);
      this.playToneAt(now + 0.14, 1080, 0.14, 'triangle', 0.18 * atten, 620, pan);
    } else {
      this.playToneAt(now, 440, 0.09, 'sawtooth', 0.18 * atten, 440, pan);
      this.playToneAt(now, 554, 0.09, 'sawtooth', 0.14 * atten, 554, pan);
      this.playToneAt(now + 0.115, 440, 0.11, 'sawtooth', 0.18 * atten, 440, pan);
      this.playToneAt(now + 0.115, 554, 0.11, 'sawtooth', 0.14 * atten, 554, pan);
    }
  }

  playEvent(type: GameEventType | string, distanceRatio = 0, label?: string, value?: number, pan = 0): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const atten = Math.max(0.15, 1 - distanceRatio * 0.8);
    const now = this.ctx.currentTime;
    const jitter = 0.92 + Math.random() * 0.16;

    switch (type) {
      case 'mg_fire':
        this.playNoiseAt(now, 0.038, 2200, 0.16 * atten, pan);
        this.playToneAt(now, 240 * jitter, 0.045, 'sawtooth', 0.12 * atten, 95, pan);
        break;
      case 'missile_launch':
        this.playNoiseAt(now, 0.24, 950, 0.22 * atten, pan);
        this.playToneAt(now, 220, 0.22, 'sawtooth', 0.16 * atten, 580, pan);
        break;
      case 'mine_drop':
      case 'caltrops_drop':
        this.playToneAt(now, 340, 0.07, 'triangle', 0.18 * atten, 190, pan);
        this.playToneAt(now + 0.08, 720, 0.05, 'sine', 0.12 * atten, 720, pan);
        break;
      case 'oil_drop':
        this.playNoiseAt(now, 0.16, 480, 0.2 * atten, pan);
        this.playToneAt(now, 190, 0.14, 'sine', 0.15 * atten, 95, pan);
        break;
      case 'ripsaw_fire':
        this.playToneAt(now, 420, 0.14, 'sawtooth', 0.18 * atten, 980, pan);
        break;
      case 'ripsaw_bounce': {
        const pitch = 520 + (value ?? 1) * 180;
        this.playToneAt(now, pitch, 0.09, 'square', 0.18 * atten, pitch * 1.45, pan);
        break;
      }
      case 'emp_pulse':
      case 'water_shock':
        this.playToneAt(now, 880, 0.22, 'sawtooth', 0.24 * atten, 140, pan);
        this.playNoiseAt(now, 0.18, 2200, 0.22 * atten, pan);
        break;
      case 'melee_cleave':
        this.playNoiseAt(now, 0.1, 1600, 0.26 * atten, pan);
        this.playToneAt(now, 360 * jitter, 0.11, 'triangle', 0.26 * atten, 110, pan);
        break;
      case 'scythe_grind':
        this.playNoiseAt(now, 0.15, 2800, 0.26 * atten, pan);
        this.playToneAt(now, 560 * jitter, 0.13, 'sawtooth', 0.2 * atten, 290, pan);
        break;
      case 'flare_dodge':
        this.playToneAt(now, 980, 0.1, 'sine', 0.22 * atten, 1540, pan);
        this.playNoiseAt(now, 0.08, 3000, 0.16 * atten, pan);
        break;
      case 'launch':
        this.playNoiseAt(now, 0.12, 1300, 0.23 * atten, pan);
        this.playToneAt(now, 115, 0.34, 'triangle', 0.28 * atten, 880, pan);
        break;
      case 'recovery':
      case 'slingshot':
        this.playToneAt(now, 280, 0.2, 'triangle', 0.22 * atten, 820, pan);
        break;
      case 'oil_ignite':
        this.playNoiseAt(now, 0.28, 650, 0.28 * atten, pan);
        this.playToneAt(now, 180, 0.22, 'sawtooth', 0.16 * atten, 70, pan);
        break;
      case 'steam_puff':
        this.playNoiseAt(now, 0.26, 2800, 0.18 * atten, pan);
        break;
      case 'barrier_break':
      case 'boss_plate_break':
        this.music.duck(0.28);
        this.playNoiseAt(now, 0.24, 520, 0.34 * atten, pan);
        this.playToneAt(now, 140, 0.22, 'square', 0.24 * atten, 55, pan);
        break;
      case 'train_horn':
        this.playToneAt(now, 165, 0.55, 'sawtooth', 0.26, 162, pan);
        this.playToneAt(now, 207, 0.55, 'sawtooth', 0.22, 204, pan);
        this.playToneAt(now + 0.22, 980, 0.1, 'sine', 0.14, 980, pan);
        break;
      case 'drawbridge_alarm':
        this.playToneAt(now, 460, 0.18, 'square', 0.18, 460, pan);
        this.playToneAt(now + 0.21, 340, 0.22, 'square', 0.18, 340, pan);
        break;
      case 'water_splash':
        this.playNoiseAt(now, 0.32, 1100, 0.28 * atten, pan);
        this.playToneAt(now, 260, 0.18, 'sine', 0.16 * atten, 85, pan);
        break;
      case 'supply_drop':
      case 'crown_bank':
        this.playToneAt(now, 587, 0.11, 'triangle', 0.2, 880, pan);
        this.playToneAt(now + 0.11, 880, 0.18, 'triangle', 0.22, 1318, pan);
        break;
      case 'horn':
        this.playHorn(label ?? 'rally', atten, pan);
        break;
      case 'bomb_pass':
        this.playToneAt(now, 620, 0.08, 'square', 0.2 * atten, 980, pan);
        break;
      case 'overdrive':
      case 'sudden_death':
      case 'announce':
        this.music.duck(0.32);
        this.playToneAt(now, 440, 0.14, 'sawtooth', 0.24, 660, 0);
        this.playToneAt(now + 0.14, 660, 0.24, 'sawtooth', 0.26, 880, 0);
        break;
      case 'boss_defeated':
        this.music.duck(0.6);
        this.playToneAt(now, 523, 0.14, 'triangle', 0.25, 523, 0);
        this.playToneAt(now + 0.13, 659, 0.14, 'triangle', 0.25, 659, 0);
        this.playToneAt(now + 0.26, 784, 0.16, 'triangle', 0.25, 784, 0);
        this.playToneAt(now + 0.4, 1046, 0.36, 'triangle', 0.28, 1046, 0);
        break;
      case 'orbit_activate':
        this.playToneAt(now, 300, 0.22, 'sine', 0.2 * atten, 920, pan);
        break;
      case 'explosion':
      case 'wreck':
        this.music.duck(type === 'wreck' ? 0.4 : 0.22);
        this.playNoiseAt(now, type === 'wreck' ? 0.45 : 0.28, 420, (type === 'wreck' ? 0.45 : 0.32) * atten, pan);
        this.playToneAt(now, 125, 0.32, 'triangle', 0.32 * atten, 32, pan);
        break;
      case 'hit':
        // Layered punchy hit: crisp 4ms transient click + 65Hz body thump + metallic ring!
        this.playNoiseAt(now, 0.025, 3200, 0.16 * atten, pan);
        this.playToneAt(now, 110 * jitter, 0.065, 'triangle', 0.18 * atten, 52, pan);
        break;
      case 'debris_hit':
        this.playNoiseAt(now, 0.11, 780, 0.22 * atten, pan);
        this.playToneAt(now, 140, 0.09, 'sawtooth', 0.15 * atten, 62, pan);
        break;
      case 'intercept':
        this.playToneAt(now, 760, 0.09, 'square', 0.18 * atten, 1280, pan);
        break;
      case 'pickup':
        this.playToneAt(now, 523, 0.08, 'triangle', 0.2 * atten, 659, pan);
        this.playToneAt(now + 0.07, 784, 0.12, 'triangle', 0.2 * atten, 1046, pan);
        break;
      case 'checkpoint':
        this.playToneAt(now, 660, 0.08, 'sine', 0.16 * atten, 880, pan);
        break;
      case 'lap':
        this.playToneAt(now, 523, 0.1, 'triangle', 0.22, 659, 0);
        this.playToneAt(now + 0.09, 784, 0.12, 'triangle', 0.22, 1046, 0);
        this.playToneAt(now + 0.19, 1046, 0.2, 'triangle', 0.24, 1318, 0);
        break;
      case 'jump':
        this.playToneAt(now, 220, 0.16, 'sine', 0.18 * atten, 560, pan);
        break;
      case 'boost_pad':
        this.playToneAt(now, 300, 0.14, 'sawtooth', 0.16 * atten, 760, pan);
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
    if (!this.ctx) return;
    this.playToneAt(this.ctx.currentTime, startFreq, duration, type, volume, endFreq, 0);
  }

  private playToneAt(
    startTime: number,
    startFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    endFreq: number,
    pan: number
  ): void {
    if (!this.ctx || !this.sfxBus) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startFreq), startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);

    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    if (typeof this.ctx.createStereoPanner === 'function' && Math.abs(pan) > 0.05) {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      osc.connect(gain);
      gain.connect(panner);
      panner.connect(this.sfxBus);
    } else {
      osc.connect(gain);
      gain.connect(this.sfxBus);
    }
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private playNoiseAt(
    startTime: number,
    duration: number,
    filterHz: number,
    volume: number,
    pan: number
  ): void {
    if (!this.ctx || !this.sfxBus || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterHz;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    if (typeof this.ctx.createStereoPanner === 'function' && Math.abs(pan) > 0.05) {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      gain.connect(panner);
      panner.connect(this.sfxBus);
    } else {
      gain.connect(this.sfxBus);
    }
    const offset = Math.random() * Math.max(0.1, 1.8 - duration);
    src.start(startTime, offset, duration + 0.02);
  }
}
