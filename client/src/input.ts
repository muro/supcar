import { clamp, normalizeAngle, PlayerInput } from '@supcar/shared';

export type SteerMode = 'direct' | 'buttons' | 'tilt';

export interface TouchVisualState {
  active: boolean;
  dx: number; // -1..1 normalized stick offset
  dy: number;
  tiltNormalized: number; // -1..1 for tilt gauge display
}

export class InputController {
  private seq = 0;
  private keys = new Set<string>();
  private mouseFire = false;

  // Smooth steering ramp for digital inputs (keyboard + L/R touch buttons)
  private digitalSteerSmoothed = 0;

  // Direct Stick (screen-direction joystick) state
  private stickPointerId: number | null = null;
  private stickOriginX = 0;
  private stickOriginY = 0;
  private stickRadius = 46;
  private stickDx = 0;
  private stickDy = 0;

  // Dedicated Left / Right / Brake touch buttons state
  private touchLeft = false;
  private touchRight = false;
  private touchBrake = false;
  private touchFire = false;
  private touchBoost = false;
  private touchHorn = false;
  private readonly releaseButton = new Map<number, () => void>();

  // Tilt / accelerometer state
  private steerMode: SteerMode = 'direct';
  private autoGas = true;
  private tiltListening = false;
  private rawTiltDeg = 0;
  private tiltZeroDeg = 0;
  private filteredTilt = 0;
  private tiltSupported = typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;

  // Gamepad state
  private connectedGamepadName: string | null = null;
  private gamepadBlocked = false;
  private onStatusChange?: (status: { gamepadName: string | null; steerMode: SteerMode }) => void;

  readonly touchVisual: TouchVisualState = {
    active: false,
    dx: 0,
    dy: 0,
    tiltNormalized: 0,
  };

  private touchDetected = false;

  get isTouchDevice(): boolean {
    return this.touchDetected;
  }

  constructor(opts?: {
    initialMode?: SteerMode;
    onMuteToggle?: () => void;
    onAnyUserGesture?: () => void;
    onStatusChange?: (status: { gamepadName: string | null; steerMode: SteerMode }) => void;
  }) {
    if (opts?.initialMode) {
      this.steerMode = opts.initialMode;
    }
    this.onStatusChange = opts?.onStatusChange;

    if (typeof window !== 'undefined') {
      // A browser can first report a mouse and only expose touch after joining.
      // Once we know touch works, keep it available through input and screen changes.
      const coarse = window.matchMedia?.('(any-pointer: coarse)');
      const hasTouch = () => navigator.maxTouchPoints > 0 || !!coarse?.matches;
      this.touchDetected = hasTouch();
      const enableTouch = () => {
        if (this.touchDetected) return;
        this.touchDetected = true;
        this.emitStatus();
      };
      const detectTouch = () => {
        if (hasTouch()) enableTouch();
      };
      window.addEventListener('pointerdown', (event) => {
        if (event.pointerType === 'touch') enableTouch();
      }, true);
      coarse?.addEventListener?.('change', detectTouch);
      window.addEventListener('pageshow', detectTouch);
      window.addEventListener('focus', detectTouch);
      window.addEventListener('resize', detectTouch);

      window.addEventListener('keydown', (e) => {
        if (this.isTypingInInput(e.target)) return;
        opts?.onAnyUserGesture?.();
        if (e.code === 'KeyM') {
          opts?.onMuteToggle?.();
          return;
        }
        if (
          e.code === 'Space' ||
          e.code === 'ArrowUp' ||
          e.code === 'ArrowDown' ||
          e.code === 'ArrowLeft' ||
          e.code === 'ArrowRight'
        ) {
          e.preventDefault();
        }
        this.keys.add(e.code);
      });

      window.addEventListener('keyup', (e) => {
        this.keys.delete(e.code);
      });

      window.addEventListener('blur', () => this.releaseInputs());
      window.addEventListener('pagehide', () => this.releaseInputs());
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) this.releaseInputs();
        else detectTouch();
      });

      window.addEventListener('gamepadconnected', (e) => {
        this.gamepadBlocked = false;
        this.connectedGamepadName = e.gamepad.id;
        this.emitStatus();
      });

      window.addEventListener('gamepaddisconnected', () => {
        this.connectedGamepadName = this.findActiveGamepad()?.id ?? null;
        this.emitStatus();
      });
    }
  }

  get mode(): SteerMode {
    return this.steerMode;
  }

  get autoThrottleEnabled(): boolean {
    return this.autoGas;
  }

  get gamepadName(): string | null {
    return this.connectedGamepadName;
  }

  setAutoThrottle(enabled: boolean): void {
    this.autoGas = enabled;
  }

  releaseInputs(): void {
    this.keys.clear();
    this.mouseFire = false;
    this.digitalSteerSmoothed = 0;
    this.resetStick();
    for (const release of this.releaseButton.values()) release();
    this.releaseButton.clear();
  }

  bindCanvasMouseFire(canvas: HTMLCanvasElement, onGesture?: () => void): void {
    canvas.addEventListener('pointerdown', (e) => {
      onGesture?.();
      if (e.pointerType === 'mouse' && e.button === 0) {
        this.mouseFire = true;
      }
    });
    window.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'mouse' && e.button === 0) {
        this.mouseFire = false;
      }
    });
  }

  bindTouchControls(els: {
    stickBase: HTMLElement;
    directBrakeBtn: HTMLElement;
    steerLeftBtn: HTMLElement;
    steerRightBtn: HTMLElement;
    brakeBtn: HTMLElement;
    tiltBrakeZone: HTMLElement;
    fireBtn: HTMLElement;
    boostBtn: HTMLElement;
    hornBtn?: HTMLElement;
    onGesture?: () => void;
  }): void {
    const {
      stickBase,
      directBrakeBtn,
      steerLeftBtn,
      steerRightBtn,
      brakeBtn,
      tiltBrakeZone,
      fireBtn,
      boostBtn,
      hornBtn,
      onGesture,
    } = els;
    // Anchored Direct Stick (360-deg screen-direction steering!)
    const updateStickFromEvent = (e: PointerEvent) => {
      const dx = e.clientX - this.stickOriginX;
      const dy = e.clientY - this.stickOriginY;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(dist, this.stickRadius);
      const ang = Math.atan2(dy, dx);
      this.stickDx = dist > 2 ? (Math.cos(ang) * clamped) / this.stickRadius : 0;
      this.stickDy = dist > 2 ? (Math.sin(ang) * clamped) / this.stickRadius : 0;
      this.touchVisual.dx = this.stickDx;
      this.touchVisual.dy = this.stickDy;
    };

    stickBase.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      onGesture?.();
      if (this.stickPointerId !== null) return;
      this.stickPointerId = e.pointerId;
      const rect = stickBase.getBoundingClientRect();
      this.stickRadius = Math.max(1, rect.width * 0.35);
      this.stickOriginX = rect.left + rect.width * 0.5;
      this.stickOriginY = rect.top + rect.height * 0.5;
      this.touchVisual.active = true;
      updateStickFromEvent(e);
    });

    // Track fingers across the whole window, even when the browser drops capture
    // or the control moves under a finger during a rotation.
    window.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stickPointerId) return;
      updateStickFromEvent(e);
    }, true);

    const releasePointer = (e: PointerEvent) => {
      if (e.pointerId === this.stickPointerId) this.resetStick();
      this.releaseButton.get(e.pointerId)?.();
      this.releaseButton.delete(e.pointerId);
    };
    window.addEventListener('pointerup', releasePointer, true);
    window.addEventListener('pointercancel', releasePointer, true);
    window.addEventListener('lostpointercapture', releasePointer, true);

    const bindHoldBtn = (btn: HTMLElement, setter: (v: boolean) => void) => {
      const fingers = new Set<number>();
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        onGesture?.();
        const id = e.pointerId;
        fingers.add(id);
        btn.classList.add('is-pressed');
        setter(true);
        this.releaseButton.set(id, () => {
          fingers.delete(id);
          if (fingers.size) return;
          btn.classList.remove('is-pressed');
          setter(false);
        });
      });
    };

    bindHoldBtn(directBrakeBtn, (v) => {
      this.touchBrake = v;
    });
    bindHoldBtn(steerLeftBtn, (v) => {
      this.touchLeft = v;
    });
    bindHoldBtn(steerRightBtn, (v) => {
      this.touchRight = v;
    });
    bindHoldBtn(brakeBtn, (v) => {
      this.touchBrake = v;
    });
    bindHoldBtn(tiltBrakeZone, (v) => {
      this.touchBrake = v;
    });
    bindHoldBtn(fireBtn, (v) => {
      this.touchFire = v;
    });
    bindHoldBtn(boostBtn, (v) => {
      this.touchBoost = v;
    });
    if (hornBtn) {
      bindHoldBtn(hornBtn, (v) => {
        this.touchHorn = v;
      });
    }
  }

  async setSteerMode(mode: SteerMode): Promise<{ ok: boolean; message?: string }> {
    if (mode === 'direct' || mode === 'buttons') {
      this.releaseInputs();
      this.steerMode = mode;
      this.emitStatus();
      return { ok: true };
    }

    if (!this.tiltSupported) {
      return { ok: false, message: 'Tilt sensors are not available on this device.' };
    }

    const DevOrient = DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof DevOrient.requestPermission === 'function') {
      try {
        const res = await DevOrient.requestPermission();
        if (res !== 'granted') {
          return { ok: false, message: 'Motion sensor permission was denied.' };
        }
      } catch {
        return { ok: false, message: 'Could not request tilt sensor permission.' };
      }
    }

    this.attachTiltListener();
    this.releaseInputs();
    this.steerMode = 'tilt';
    this.calibrateTilt();
    this.emitStatus();
    return { ok: true };
  }

  calibrateTilt(): void {
    this.tiltZeroDeg = this.rawTiltDeg;
    this.filteredTilt = 0;
  }

  /**
   * Computes smoothed, controllable car input from Keyboard, Gamepad, Direct Stick,
   * Left/Right Buttons, or Accelerometer Tilt.
   * Passing `carAngle` enables 360-degree Direct Stick steering toward screen directions.
   */
  poll(allowAutoThrottle: boolean, carAngle = 0, dt = 1 / 60): PlayerInput {
    const safeDt = clamp(dt, 0.001, 0.05);
    let steer = 0;
    let throttle = 0;
    let fire = false;
    let boost = false;
    let horn = false;

    // 1. Keyboard + Dedicated Left/Right Touch Buttons (with smooth steering ramp!)
    const keyLeft = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const keyRight = this.keys.has('KeyD') || this.keys.has('ArrowRight');
    const keyGas = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    const keyBrake = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const keyFire = this.keys.has('Space') || this.mouseFire;
    const keyBoost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const keyHorn = this.keys.has('KeyH');

    const usingKeyboard = keyLeft || keyRight || keyGas || keyBrake || keyFire || keyBoost;

    let rawDigitalSteer = 0;
    if (keyLeft || (this.steerMode === 'buttons' && this.touchLeft)) rawDigitalSteer -= 1;
    if (keyRight || (this.steerMode === 'buttons' && this.touchRight)) rawDigitalSteer += 1;

    // Progressive steering ramp: light taps nudge smoothly, holding builds smoothly to full lock
    if (rawDigitalSteer !== 0) {
      const rate = Math.sign(rawDigitalSteer) !== Math.sign(this.digitalSteerSmoothed) ? 14 : 6.5;
      this.digitalSteerSmoothed = clamp(
        this.digitalSteerSmoothed + rawDigitalSteer * rate * safeDt,
        -1,
        1
      );
    } else {
      const decay = 16 * safeDt;
      if (Math.abs(this.digitalSteerSmoothed) <= decay) {
        this.digitalSteerSmoothed = 0;
      } else {
        this.digitalSteerSmoothed -= Math.sign(this.digitalSteerSmoothed) * decay;
      }
    }

    steer = this.digitalSteerSmoothed;
    if (keyGas) throttle += 1;
    if (keyBrake) throttle -= 1;
    if (keyFire) fire = true;
    if (keyBoost) boost = true;
    if (keyHorn) horn = true;

    // 2. Game Controller (Web Gamepad API)
    const gp = this.findActiveGamepad();
    let usingGamepad = false;
    if (gp) {
      if (this.connectedGamepadName !== gp.id) {
        this.connectedGamepadName = gp.id;
        this.emitStatus();
      }
      const ax = gp.axes[0] ?? 0;
      const ay = gp.axes[1] ?? 0;
      const dLeft = gp.buttons[14]?.pressed ? -1 : 0;
      const dRight = gp.buttons[15]?.pressed ? 1 : 0;

      let gpSteer = 0;
      const stickMag = Math.hypot(ax, ay);
      if (this.steerMode === 'direct' && stickMag > 0.22) {
        // Direct screen-direction steering on gamepad left stick
        const targetAng = Math.atan2(ay, ax);
        const err = normalizeAngle(targetAng - carAngle);
        gpSteer = clamp(err / 0.75, -1, 1);
      } else if (Math.abs(ax) > 0.14) {
        // Precision curve on car-relative stick X for steady straight-line aiming
        const norm = (Math.abs(ax) - 0.14) / 0.86;
        gpSteer = Math.sign(ax) * Math.pow(clamp(norm, 0, 1), 1.35);
      } else {
        gpSteer = dLeft + dRight;
      }

      const rt = gp.buttons[7]?.value ?? 0;
      const lt = gp.buttons[6]?.value ?? 0;
      const btnA = gp.buttons[0]?.pressed ?? false;
      const btnB = gp.buttons[1]?.pressed ?? false;
      const btnX = gp.buttons[2]?.pressed ?? false;
      const btnY = gp.buttons[3]?.pressed ?? false;
      const btnLB = gp.buttons[4]?.pressed ?? false;
      const btnRB = gp.buttons[5]?.pressed ?? false;

      const gpThrottle = rt > 0.08 ? rt : lt > 0.08 ? -lt : 0;
      const gpFire = btnA || btnX || btnRB;
      const gpBoost = btnB || btnY || btnLB;
      const gpHorn = (gp.buttons[12]?.pressed ?? false) || (gp.buttons[10]?.pressed ?? false);

      if (Math.abs(gpSteer) > 0.05 || Math.abs(gpThrottle) > 0.05 || gpFire || gpBoost || gpHorn) {
        usingGamepad = true;
      }
      if (Math.abs(gpSteer) > Math.abs(steer)) steer = gpSteer;
      if (Math.abs(gpThrottle) > 0.05) throttle = gpThrottle;
      if (gpFire) fire = true;
      if (gpBoost) boost = true;
      if (gpHorn) horn = true;
    }

    // 3. Phone Steering Modes (Direct Stick / Left-Right Buttons / Tilt)
    if (this.steerMode === 'direct' && this.stickPointerId !== null) {
      const mag = Math.hypot(this.stickDx, this.stickDy);
      if (mag > 0.18) {
        const desiredAngle = Math.atan2(this.stickDy, this.stickDx);
        const err = normalizeAngle(desiredAngle - carAngle);
        steer = clamp(err / 0.72, -1, 1);
        // If turning sharply (>125 deg), ease throttle briefly so the car pivots tightly
        if (Math.abs(err) > 2.2) {
          throttle = 0.45;
        } else if (allowAutoThrottle && !usingKeyboard && !usingGamepad) {
          throttle = clamp(0.45 + mag * 0.55, 0.55, 1);
        }
      }
    } else if (this.steerMode === 'tilt') {
      if (Math.abs(this.filteredTilt) > Math.abs(steer)) {
        steer = this.filteredTilt;
      }
    }

    // Brake & Auto-Throttle on Phone
    if (this.touchBrake) {
      throttle = -1;
    } else if (
      throttle === 0 &&
      allowAutoThrottle &&
      this.autoGas &&
      !usingKeyboard &&
      !usingGamepad &&
      (this.isTouchDevice || this.steerMode === 'tilt' || this.stickPointerId !== null || this.touchLeft || this.touchRight)
    ) {
      throttle = 1;
    }

    if (this.touchFire) fire = true;
    if (this.touchBoost) boost = true;
    if (this.touchHorn) horn = true;

    return {
      seq: ++this.seq,
      steer: clamp(steer, -1, 1),
      throttle: clamp(throttle, -1, 1),
      fire,
      boost,
      horn,
    };
  }

  private resetStick(): void {
    this.stickPointerId = null;
    this.stickDx = 0;
    this.stickDy = 0;
    this.touchVisual.active = false;
    this.touchVisual.dx = 0;
    this.touchVisual.dy = 0;
  }

  private attachTiltListener(): void {
    if (this.tiltListening || typeof window === 'undefined') return;
    this.tiltListening = true;

    window.addEventListener('deviceorientation', (e) => {
      const gamma = e.gamma ?? 0;
      const beta = e.beta ?? 0;
      const screenAngle =
        typeof screen !== 'undefined' && screen.orientation
          ? screen.orientation.angle
          : ((window as unknown as { orientation?: number }).orientation ?? 0);

      let tiltDeg = gamma;
      if (screenAngle === 90) {
        tiltDeg = beta;
      } else if (screenAngle === -90 || screenAngle === 270) {
        tiltDeg = -beta;
      } else if (screenAngle === 180) {
        tiltDeg = -gamma;
      }

      this.rawTiltDeg = tiltDeg;
      const adjusted = tiltDeg - this.tiltZeroDeg;
      const deadzone = 4.5;
      const maxAngle = 32;

      let norm = 0;
      if (Math.abs(adjusted) > deadzone) {
        const sign = Math.sign(adjusted);
        const linear = clamp((Math.abs(adjusted) - deadzone) / (maxAngle - deadzone), 0, 1);
        // Gentle precision curve so small wrist tilts stay calm
        norm = sign * Math.pow(linear, 1.35);
      }

      this.filteredTilt = this.filteredTilt * 0.68 + norm * 0.32;
      this.touchVisual.tiltNormalized = this.filteredTilt;
    });
  }

  private findActiveGamepad(): Gamepad | null {
    if (this.gamepadBlocked || typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return null;
    }
    let pads: (Gamepad | null)[];
    try {
      pads = navigator.getGamepads();
    } catch (error) {
      // Some browsers expose the API but block it under their permissions policy.
      if (error instanceof DOMException && error.name === 'SecurityError') this.gamepadBlocked = true;
      return null;
    }
    for (const pad of pads) {
      if (pad && pad.connected) return pad;
    }
    return null;
  }

  private isTypingInInput(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  private emitStatus(): void {
    this.onStatusChange?.({
      gamepadName: this.connectedGamepadName,
      steerMode: this.steerMode,
    });
  }
}
