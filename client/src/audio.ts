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

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.36;
    this.master.connect(this.ctx.destination);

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

  playHorn(style = 'rally', atten = 1): void {
    if (!this.ctx || !this.master || this.muted) return;
    if (style === 'truck') {
      this.playTone(148, 0.34, 'sawtooth', 0.24 * atten, 144);
      this.playTone(186, 0.34, 'sawtooth', 0.2 * atten, 182);
    } else if (style === 'chiptune') {
      this.playTone(587, 0.09, 'square', 0.18 * atten, 587);
      setTimeout(() => this.playTone(880, 0.14, 'square', 0.18 * atten, 1175), 90);
    } else if (style === 'siren') {
      this.playTone(620, 0.15, 'triangle', 0.2 * atten, 1080);
      setTimeout(() => this.playTone(1080, 0.14, 'triangle', 0.18 * atten, 620), 140);
    } else {
      // Classic Rally Dual-Beep
      this.playTone(440, 0.09, 'sawtooth', 0.18 * atten, 440);
      this.playTone(554, 0.09, 'sawtooth', 0.14 * atten, 554);
      setTimeout(() => {
        this.playTone(440, 0.11, 'sawtooth', 0.18 * atten, 440);
        this.playTone(554, 0.11, 'sawtooth', 0.14 * atten, 554);
      }, 115);
    }
  }

  playEvent(type: GameEventType, distanceRatio = 0, label?: string, value?: number): void {
    if (!this.ctx || !this.master || this.muted) return;
    const atten = Math.max(0.15, 1 - distanceRatio * 0.8);

    switch (type) {
      case 'mg_fire':
        this.playNoise(0.035, 1900, 0.13 * atten);
        this.playTone(230, 0.04, 'sawtooth', 0.09 * atten, 110);
        break;
      case 'missile_launch':
        this.playNoise(0.24, 900, 0.2 * atten);
        this.playTone(220, 0.22, 'sawtooth', 0.16 * atten, 560);
        break;
      case 'mine_drop':
      case 'caltrops_drop':
        this.playTone(340, 0.07, 'triangle', 0.18 * atten, 190);
        setTimeout(() => this.playTone(720, 0.05, 'sine', 0.12 * atten, 720), 80);
        break;
      case 'oil_drop':
        this.playNoise(0.16, 480, 0.2 * atten);
        this.playTone(190, 0.14, 'sine', 0.15 * atten, 95);
        break;
      case 'ripsaw_fire':
        this.playTone(420, 0.14, 'sawtooth', 0.18 * atten, 980);
        break;
      case 'ripsaw_bounce': {
        const pitch = 520 + (value ?? 1) * 180;
        this.playTone(pitch, 0.09, 'square', 0.18 * atten, pitch * 1.45);
        break;
      }
      case 'emp_pulse':
      case 'water_shock':
        this.playTone(880, 0.22, 'sawtooth', 0.24 * atten, 140);
        this.playNoise(0.18, 2200, 0.22 * atten);
        break;
      case 'melee_cleave':
        this.playNoise(0.09, 1400, 0.24 * atten);
        this.playTone(320, 0.1, 'triangle', 0.22 * atten, 120);
        break;
      case 'scythe_grind':
        this.playNoise(0.14, 2600, 0.24 * atten);
        this.playTone(540, 0.12, 'sawtooth', 0.18 * atten, 310);
        break;
      case 'flare_dodge':
        this.playTone(980, 0.1, 'sine', 0.22 * atten, 1540);
        this.playNoise(0.08, 3000, 0.16 * atten);
        break;
      case 'slingshot':
        this.playTone(280, 0.2, 'triangle', 0.2 * atten, 780);
        break;
      case 'oil_ignite':
        this.playNoise(0.28, 650, 0.28 * atten);
        this.playTone(180, 0.22, 'sawtooth', 0.16 * atten, 70);
        break;
      case 'steam_puff':
        this.playNoise(0.26, 2800, 0.18 * atten);
        break;
      case 'barrier_break':
      case 'boss_plate_break':
        this.playNoise(0.24, 520, 0.34 * atten);
        this.playTone(140, 0.22, 'square', 0.24 * atten, 55);
        break;
      case 'train_horn':
        this.playTone(165, 0.55, 'sawtooth', 0.24, 162);
        this.playTone(207, 0.55, 'sawtooth', 0.2, 204);
        setTimeout(() => this.playTone(980, 0.1, 'sine', 0.14, 980), 220);
        break;
      case 'drawbridge_alarm':
        this.playTone(460, 0.18, 'square', 0.18, 460);
        setTimeout(() => this.playTone(340, 0.22, 'square', 0.18, 340), 210);
        break;
      case 'water_splash':
        this.playNoise(0.32, 1100, 0.28 * atten);
        this.playTone(260, 0.18, 'sine', 0.16 * atten, 85);
        break;
      case 'supply_drop':
      case 'crown_bank':
        this.playTone(587, 0.11, 'triangle', 0.2, 880);
        setTimeout(() => this.playTone(880, 0.18, 'triangle', 0.22, 1318), 110);
        break;
      case 'horn':
        this.playHorn(label ?? 'rally', atten);
        break;
      case 'bomb_pass':
        this.playTone(620, 0.08, 'square', 0.2 * atten, 980);
        break;
      case 'overdrive':
      case 'sudden_death':
        this.playTone(330, 0.22, 'sawtooth', 0.22, 660);
        setTimeout(() => this.playTone(660, 0.3, 'sawtooth', 0.24, 880), 200);
        break;
      case 'boss_defeated':
        this.playTone(523, 0.14, 'triangle', 0.25, 523);
        setTimeout(() => this.playTone(659, 0.14, 'triangle', 0.25, 659), 130);
        setTimeout(() => this.playTone(784, 0.16, 'triangle', 0.25, 784), 260);
        setTimeout(() => this.playTone(1046, 0.36, 'triangle', 0.28, 1046), 400);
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
        this.playTone(523, 0.1, 'triangle', 0.22, 659);
        setTimeout(() => this.playTone(784, 0.12, 'triangle', 0.22, 1046), 90);
        setTimeout(() => this.playTone(1046, 0.2, 'triangle', 0.24, 1318), 190);
        break;
      case 'jump':
        this.playTone(220, 0.16, 'sine', 0.18 * atten, 560);
        break;
      case 'boost_pad':
        this.playTone(300, 0.14, 'sawtooth', 0.15 * atten, 740);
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
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);

    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private playNoise(duration: number, filterHz: number, volume: number): void {
    if (!this.ctx || !this.master) return;
    const sampleRate = this.ctx.sampleRate;
    const length = Math.max(1, Math.floor(sampleRate * duration));
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterHz;

    const now = this.ctx.currentTime;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(now);
    src.stop(now + duration + 0.02);
  }
}
