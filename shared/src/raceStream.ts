import { computeBotInput } from './bots.js';
import {
  clamp, createCarState, createInitialGameState, createSimContext, resetCarsForMatch,
  stepSimulation, type SimContext,
} from './physics.js';
import { TRACKS } from './tracks.js';
import { DT, MAX_PLAYERS, type CarState, type GameState, type PlayerInput, type ServerMessage } from './types.js';

// Both transports are reliable and ordered. Change this version when replay rules change.
export const RACE_STREAM = 1;
const BATCH = 3;
const HEADER = 5; // batch length + host tick
const COUNT_MASK = 3;
const CHECK = 8;
const MAGIC = 0xa0;
const READY = 0xc0; // Low six bits are the ready flags in roster order.
const BUTTONS = 7;
const STEER = 8;
const THROTTLE = 16;
const ABSOLUTE = 7;
const MAX_BYTES = HEADER + BATCH * (1 + MAX_PLAYERS * 7) + 4;

function axis(value: number): number {
  return Math.round(clamp(Number(value) || 0, -1, 1) * 127);
}

function buttons(input: PlayerInput): number {
  return (input.fire ? 1 : 0) | (input.boost ? 2 : 0) | (input.horn ? 4 : 0);
}

function controls(seq: number, steer: number, throttle: number, flags: number): PlayerInput {
  return { seq, steer, throttle, fire: !!(flags & 1), boost: !!(flags & 2), horn: !!(flags & 4) };
}

// Guest to host. Preserve the input number for client-side steering prediction.
export function encodeInput(input: PlayerInput): ArrayBuffer {
  const data = new DataView(new ArrayBuffer(7));
  data.setUint32(0, input.seq, true);
  data.setInt8(4, axis(input.steer));
  data.setInt8(5, axis(input.throttle));
  data.setUint8(6, buttons(input));
  return data.buffer;
}

export function decodeInput(data: DataView): PlayerInput {
  if (data.byteLength !== 7 || data.getUint8(6) > BUTTONS || data.getInt8(4) === -128 ||
      data.getInt8(5) === -128) throw new Error('Invalid driving input');
  return controls(data.getUint32(0, true), data.getInt8(4) / 127, data.getInt8(5) / 127, data.getUint8(6));
}

function simulate(state: GameState, inputs: Map<string, PlayerInput>, ctx: SimContext): void {
  for (const car of state.cars) {
    if (car.isBot) inputs.set(car.id, computeBotInput(state, car, DT));
  }
  stepSimulation(state, inputs, ctx, DT);
  // Keep tiny differences in browser math functions from accumulating in trajectories.
  for (const car of state.cars) {
    car.x = Math.fround(car.x);
    car.y = Math.fround(car.y);
    car.vx = Math.fround(car.vx);
    car.vy = Math.fround(car.vy);
    car.angle = Math.fround(car.angle);
    car.angularVel = Math.fround(car.angularVel);
  }
}

// Compare the world twice a second and before showing results. Events are consumed
// by the renderer and don't belong to the simulation baseline.
function checksum(state: GameState, ctx: SimContext): number {
  const text = JSON.stringify([ctx, state], (key, value) => {
    if (key === 'events') return undefined;
    return typeof value === 'number' ? Math.round(value * 100) : value;
  });
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (Math.imul(hash, 31) + text.charCodeAt(i)) >>> 0;
  return hash;
}

export interface RacePeer {
  compact?: boolean;
  needsSync?: boolean;
  joining?: boolean;
}

// The lobby only needs the roster. At the start, replay the same grid reset
// with the host's pre-reset random seed and counters to generate all objects.
type Grid = Pick<GameState, 'roomCode' | 'hostId' | 'config' | 'tick' | 'time'> & {
  type: 'grid';
  playerId?: string;
  start?: SimContext;
  cars: Pick<CarState, 'id' | 'name' | 'color' | 'carClass' | 'cosmetics' |
    'isBot' | 'ready' | 'connected' | 'lastInputSeq'>[];
};

function buildGrid(grid: Grid): GameState {
  const state = createInitialGameState(grid.roomCode, grid.hostId, grid.config, createSimContext());
  state.tick = grid.tick;
  state.time = grid.time;
  const track = TRACKS[grid.config.trackId];
  state.cars = grid.cars.map((car, slotIndex) =>
    Object.assign(createCarState({ ...car, track, slotIndex }), car));
  if (grid.start) resetCarsForMatch(state, grid.start);
  return state;
}

export class RaceStream {
  private readonly data = new DataView(new ArrayBuffer(MAX_BYTES));
  private offset = HEADER;
  private count = 0;
  private readonly previous = new Map<string, PlayerInput>();

  constructor(
    private readonly state: GameState,
    private readonly inputs: Map<string, PlayerInput>,
    private readonly ctx: SimContext
  ) {}

  private resetBatch(): void {
    this.previous.clear();
    this.offset = HEADER;
    this.count = 0;
  }

  // A full snapshot is only necessary for a mid-race change or recovery.
  snapshot(): string {
    this.resetBatch();
    return JSON.stringify({ type: 'state', state: this.state, sync: this.ctx });
  }

  announcement(change?: 'ready' | SimContext) {
    this.resetBatch();
    const { state } = this;
    return (peer: RacePeer, id: string): string | ArrayBuffer => {
      const playerId = peer.joining ? id : undefined;
      peer.joining = false;
      peer.needsSync = false;
      if (peer.compact && change === 'ready' && !playerId) {
        const flags = state.cars.reduce((bits, car, i) => bits | (Number(car.ready) << i), READY);
        return Uint8Array.of(flags).buffer;
      }
      if (peer.compact && (state.phase === 'lobby' || typeof change === 'object')) {
        const { roomCode, hostId, config, tick, time } = state;
        const cars = state.cars.map(({ id, name, color, carClass, cosmetics, isBot, ready, connected, lastInputSeq }) =>
          ({ id, name, color, carClass, cosmetics, isBot, ready, connected, lastInputSeq }));
        return JSON.stringify({
          type: 'grid', playerId, roomCode, hostId, config, tick, time, cars,
          start: typeof change === 'object' ? change : undefined,
        } satisfies Grid);
      }
      return JSON.stringify({
        type: playerId ? 'room_joined' : 'state', playerId, roomCode: state.roomCode, state,
        sync: peer.compact ? this.ctx : undefined,
      });
    };
  }

  step(): ArrayBuffer | null {
    const { data, state, inputs, previous } = this;
    const maskIndex = this.offset++;
    let mask = 0;
    for (let i = 0; i < state.cars.length; i++) {
      const car = state.cars[i];
      if (car.isBot) continue;
      const input = inputs.get(car.id);
      if (!input) continue;
      const prev = previous.get(car.id);
      const steer = axis(input.steer);
      const throttle = axis(input.throttle);
      const seq = input.seq >>> 0;
      const flags = buttons(input);
      const delta = prev ? seq - prev.seq : ABSOLUTE;
      const seqCode = delta >= 0 && delta < ABSOLUTE ? delta : ABSOLUTE;
      const axes = (prev?.steer === steer / 127 ? 0 : STEER) | (prev?.throttle === throttle / 127 ? 0 : THROTTLE);
      if (!delta && !axes && prev && buttons(prev) === flags) {
        inputs.set(car.id, prev);
        continue;
      }
      // One mask per tick. Each changed driver's byte holds three buttons,
      // two optional axis flags and a sequence increment (7 escapes to a full u32).
      mask |= 1 << i;
      data.setUint8(this.offset++, (seqCode << 5) | axes | flags);
      if (seqCode === ABSOLUTE) {
        data.setUint32(this.offset, seq, true);
        this.offset += 4;
      }
      if (axes & STEER) data.setInt8(this.offset++, steer);
      if (axes & THROTTLE) data.setInt8(this.offset++, throttle);
      const applied = controls(seq, steer / 127, throttle / 127, flags);
      previous.set(car.id, applied);
      inputs.set(car.id, applied);
    }
    data.setUint8(maskIndex, mask);
    simulate(state, inputs, this.ctx);
    const finished = state.phase === 'finished';
    if (++this.count < BATCH && !finished) return null;
    const check = finished || state.tick % 30 < this.count;
    data.setUint8(0, MAGIC | this.count | (check ? CHECK : 0));
    data.setUint32(1, state.tick, true);
    if (check) {
      data.setUint32(this.offset, checksum(state, this.ctx), true);
      this.offset += 4;
    }
    const packet = data.buffer.slice(0, this.offset);
    this.offset = HEADER;
    this.count = 0;
    return packet;
  }

  // A congested guest must never apply an input delta after skipping its predecessor.
  // Generate a single fresh baseline only when the affected channel can drain.
  delivery(packet: ArrayBuffer) {
    let baseline: string | undefined;
    let legacy: string | undefined;
    return (peer: RacePeer, buffered: number): string | ArrayBuffer | null => {
      if (buffered >= 32 * 1024 && this.state.phase !== 'finished') {
        peer.needsSync = true;
        return null;
      }
      if (!peer.compact) return legacy ??= JSON.stringify({ type: 'state', state: this.state });
      if (!peer.needsSync) return packet;
      peer.needsSync = false;
      return baseline ??= this.snapshot();
    };
  }
}

// Older phone browsers can still play without structuredClone.
function copyState(state: GameState): GameState {
  return typeof structuredClone === 'function' ? structuredClone(state) : JSON.parse(JSON.stringify(state));
}

export class RaceReader {
  private state?: GameState;
  private ctx?: SimContext;
  private readonly inputs = new Map<string, PlayerInput>();
  private waiting = false;

  constructor(private readonly requestSync: () => void) {}

  get compact(): boolean { return !!this.ctx; }

  receive(raw: string | ArrayBuffer): ServerMessage | null {
    if (typeof raw === 'string') {
      const message = JSON.parse(raw) as Grid | (ServerMessage & { sync?: SimContext });
      if (message.type === 'grid' || message.type === 'state' || message.type === 'room_joined') {
        const state = message.type === 'grid' ? buildGrid(message) : message.state;
        this.inputs.clear();
        this.waiting = false;
        this.ctx = message.type === 'grid' ? message.start : message.sync;
        this.state = this.ctx || message.type === 'grid' ? copyState(state) : undefined;
        if (this.state) this.state.events = [];
        const playerId = message.type === 'state' ? undefined : message.playerId;
        return playerId
          ? { type: 'room_joined', playerId, roomCode: state.roomCode, state }
          : { type: 'state', state };
      }
      return message;
    }
    if (this.waiting) return null;
    try {
      return this.apply(raw);
    } catch {
      // Discard partial progress. Only the host may establish a new baseline.
      this.state = undefined;
      this.waiting = true;
      this.requestSync();
      return null;
    }
  }

  private apply(raw: ArrayBuffer): ServerMessage {
    const { state, ctx, inputs } = this;
    const data = new DataView(raw);
    const header = data.getUint8(0);
    if (state?.phase === 'lobby' && raw.byteLength === 1 && (header & READY) === READY) {
      state.cars.forEach((car, i) => { car.ready = !!(header & (1 << i)); });
      return { type: 'state', state: copyState(state) };
    }
    const count = header & COUNT_MASK;
    if (!state || !ctx || !count || (header & ~(COUNT_MASK | CHECK)) !== MAGIC || raw.byteLength > MAX_BYTES ||
        data.getUint32(1, true) !== ((state.tick + count) >>> 0)) throw new Error('Missing race frame');
    let offset = HEADER;
    for (let tick = 0; tick < count; tick++) {
      const mask = data.getUint8(offset++);
      if (mask >> state.cars.length) throw new Error('Invalid driver mask');
      for (let i = 0; i < state.cars.length; i++) {
        if (!(mask & (1 << i))) continue;
        const id = state.cars[i].id;
        const prev = inputs.get(id);
        const flags = data.getUint8(offset++);
        const delta = flags >> 5;
        const seq = delta === ABSOLUTE ? data.getUint32(offset, true) : (prev?.seq ?? 0) + delta;
        if (delta === ABSOLUTE) offset += 4;
        const steer = flags & STEER ? data.getInt8(offset++) / 127 : prev?.steer ?? 0;
        const throttle = flags & THROTTLE ? data.getInt8(offset++) / 127 : prev?.throttle ?? 0;
        inputs.set(id, controls(seq, steer, throttle, flags));
      }
      simulate(state, inputs, ctx);
    }
    if (header & CHECK) {
      if (data.getUint32(offset, true) !== checksum(state, ctx)) throw new Error('Race diverged');
      offset += 4;
    } else if (state.phase === 'finished') {
      throw new Error('Unconfirmed result');
    }
    if (offset !== data.byteLength) throw new Error('Invalid race frame length');
    // Keep prediction, rendering and interpolation independent of the next physics step.
    const snapshot = copyState(state);
    state.events = [];
    return { type: 'state', state: snapshot };
  }
}
