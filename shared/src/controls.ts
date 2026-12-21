import { clamp } from './physics.js';
import { TICK_RATE, type PlayerInput } from './types.js';

const BUTTONS = 7;
const INPUT_TIMEOUT_TICKS = Math.round(TICK_RATE * 0.75);

export function quantizeAxis(value: number): number {
  return Math.round(clamp(Number(value) || 0, -1, 1) * 127);
}

export function buttonFlags(input: PlayerInput): number {
  return (input.fire ? 1 : 0) | (input.boost ? 2 : 0) | (input.horn ? 4 : 0);
}

export function makeControls(seq: number, steer: number, throttle: number, flags: number): PlayerInput {
  return { seq, steer, throttle, fire: !!(flags & 1), boost: !!(flags & 2), horn: !!(flags & 4) };
}

// Guest to host. Preserve the input number for client-side steering prediction.
export function encodeInput(input: PlayerInput): ArrayBuffer {
  const data = new DataView(new ArrayBuffer(7));
  data.setUint32(0, input.seq, true);
  data.setInt8(4, quantizeAxis(input.steer));
  data.setInt8(5, quantizeAxis(input.throttle));
  data.setUint8(6, buttonFlags(input));
  return data.buffer;
}

export function decodeInput(data: DataView): PlayerInput {
  if (data.byteLength !== 7 || data.getUint8(6) > BUTTONS || data.getInt8(4) === -128 ||
      data.getInt8(5) === -128) throw new Error('Invalid driving input');
  return makeControls(data.getUint32(0, true), data.getInt8(4) / 127, data.getInt8(5) / 127, data.getUint8(6));
}

export type InputRoute = 'reliable' | 'steering';

// Compare the values the host actually receives, so small stick jitter doesn't
// send more messages. Button transitions bypass the steering rate limit.
export class InputSchedule {
  private sentAt = -Infinity;
  private reliableAt = -Infinity;
  private flags = 0;
  private steer = 0;
  private throttle = 0;

  reset(): void {
    this.sentAt = this.reliableAt = -Infinity;
  }

  next(input: PlayerInput, nowMs: number): InputRoute | null {
    const flags = buttonFlags(input);
    const steer = quantizeAxis(input.steer);
    const throttle = quantizeAxis(input.throttle);
    const changedButtons = flags !== this.flags;
    const elapsed = nowMs - this.sentAt;
    if (!changedButtons && elapsed < 200) {
      if (elapsed < 32 || (steer === this.steer && throttle === this.throttle)) return null;
    }
    this.flags = flags;
    this.steer = steer;
    this.throttle = throttle;
    this.sentAt = nowMs;
    if (changedButtons || nowMs - this.reliableAt >= 200) {
      this.reliableAt = nowMs;
      return 'reliable';
    }
    return 'steering';
  }
}

// Only the ordered channel controls buttons. A late button press must still
// apply even when a newer steering sample has already overtaken it.
export class RemoteControls {
  private latest?: PlayerInput;
  private silentTicks = 0;
  private changed = false;
  private flags = 0;
  private readonly transitions: number[] = [];

  receive(input: PlayerInput, route: InputRoute): void {
    if (!this.latest || input.seq > this.latest.seq) {
      this.latest = input;
      this.changed = true;
      this.silentTicks = 0;
    }
    if (route === 'reliable' && this.silentTicks < INPUT_TIMEOUT_TICKS) {
      const flags = buttonFlags(input);
      const queued = this.transitions.at(-1) ?? this.flags;
      if (flags !== queued) {
        // Preserve a tap even when its press and release arrive together.
        if (this.transitions.length >= 8) this.transitions.length = 0;
        this.transitions.push(flags);
      }
    }
  }

  take(): PlayerInput | undefined {
    if (!this.latest || this.silentTicks >= INPUT_TIMEOUT_TICKS) return;
    // The sender refreshes held controls every 200 ms. After several missed
    // refreshes, send one explicit release through the normal replay stream.
    if (!this.changed && ++this.silentTicks === INPUT_TIMEOUT_TICKS) {
      this.flags = 0;
      this.transitions.length = 0;
      return makeControls(this.latest.seq, 0, 0, 0);
    }
    if (!this.changed && !this.transitions.length) return;
    this.changed = false;
    this.flags = this.transitions.shift() ?? this.flags;
    const { seq, steer, throttle } = this.latest;
    return makeControls(seq, steer, throttle, this.flags);
  }
}
