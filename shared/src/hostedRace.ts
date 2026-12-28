import { initialWeather, isWeather } from './surfaces.js';
import { computeBotInput } from './bots.js';
import { RemoteControls, type InputRoute } from './controls.js';
import {
  clamp, createCarState, createInitialGameState, createSimContext, resetCarsForMatch,
  returnStateToLobby, sanitizeCosmetics, stepSimulation, type SimContext,
} from './physics.js';
import { RaceStream, type RacePeer } from './raceStream.js';
import { getSpawnTransform, trackForMode, TRACKS } from './tracks.js';
import {
  BOT_NAMES, CAR_CLASSES, CAR_PALETTE, DT, GAME_MODES, MAX_PLAYERS, SPAWN_SHIELD_TIME,
  type CarClassId, type ClientMessage, type CosmeticLoadout, type GameEvent, type GameState,
  type PlayerInput, type RoomConfig, type RoomSummary,
} from './types.js';

export interface DriverProfile {
  name: string;
  color: string;
  carClass?: CarClassId;
  cosmetics?: Partial<CosmeticLoadout>;
}

export interface RaceChannel {
  readonly open: boolean;
  readonly bufferedAmount: number;
  send(payload: string | ArrayBuffer): void;
}

interface Driver extends RacePeer {
  channel?: RaceChannel;
  controls: RemoteControls;
}

const BOT_PAINT: Record<CarClassId, number> = { balanced: 1, light: 5, bike: 3, heavy: 4, chariot: 2 };
const BOT_CLASSES: CarClassId[] = ['bike', 'chariot', 'heavy', 'light', 'balanced'];

// Both hosts use the same room rules and physics. The transport supplies a
// channel for each remote driver. A local driver receives every frame directly.
export class HostedRace {
  readonly state: GameState;
  private readonly ctx: SimContext;
  private readonly drivers = new Map<string, Driver>();
  private readonly inputs = new Map<string, PlayerInput>();
  private readonly stream: RaceStream;
  private lastLocalEvent = 0;
  private botCounter = 0;

  constructor(
    readonly code: string, hostId: string, config: RoomConfig,
    private readonly onLocalUpdate?: (state: GameState, events: GameEvent[]) => void
  ) {
    this.ctx = createSimContext((Date.now() ^ code.charCodeAt(0)) >>> 0);
    this.state = createInitialGameState(code, hostId, config, this.ctx);
    this.stream = new RaceStream(this.state, this.inputs, this.ctx);
  }

  get humanCount(): number { return this.drivers.size; }

  getSummary(): RoomSummary {
    const { config, phase, cars, hostId } = this.state;
    return {
      code: this.code, trackId: config.trackId, mode: config.mode, phase,
      humanCount: this.humanCount, totalCars: cars.length, maxPlayers: MAX_PLAYERS,
      hostName: cars.find(c => c.id === hostId)?.name ?? 'Host', isPublic: config.isPublic,
    };
  }

  addDriver(id: string, profile: DriverProfile, channel?: RaceChannel, compact = false): boolean {
    if (this.humanCount >= MAX_PLAYERS || this.drivers.has(id)) return false;
    const { cars, config } = this.state;
    const name = profile.name.trim().slice(0, 14).toUpperCase() || 'RACER ' + (this.humanCount + 1);
    if (cars.length >= MAX_PLAYERS) {
      const bot = cars.find(c => c.isBot);
      if (!bot) return false;
      this.removeCar(bot.id);
    }
    const car = createCarState({
      id, name, color: this.pickColor(profile.color), carClass: profile.carClass,
      cosmetics: profile.cosmetics, isBot: false, slotIndex: cars.length, track: TRACKS[config.trackId],
    });
    if (this.state.phase === 'racing') car.shieldTimer = SPAWN_SHIELD_TIME;
    if (!this.humanCount) this.state.hostId = id;
    this.drivers.set(id, { channel, compact, joining: true, controls: new RemoteControls() });
    cars.push(car);
    this.syncBots();
    return true;
  }

  // A LAN player can briefly lose the socket without giving up the car.
  // Rebuild the simulation baseline whenever the connection status changes.
  protected replaceChannel(id: string, channel?: RaceChannel, compact = false): boolean {
    const car = this.state.cars.find(c => c.id === id && !c.isBot);
    if (!car || !this.drivers.has(id)) return false;
    car.connected = Boolean(channel);
    this.inputs.delete(id);
    this.drivers.set(id, { channel, compact, joining: car.connected, controls: new RemoteControls() });
    this.broadcastState();
    return true;
  }

  removeHuman(id: string): boolean {
    if (!this.drivers.delete(id)) return !this.humanCount;
    this.removeCar(id);
    if (!this.humanCount) return true;
    if (this.state.hostId === id) this.state.hostId = this.drivers.keys().next().value!;
    this.syncBots();
    this.broadcastState();
    return false;
  }

  private removeCar(id: string): void {
    this.inputs.delete(id);
    const index = this.state.cars.findIndex(c => c.id === id);
    if (index >= 0) this.state.cars.splice(index, 1);
  }

  handleCommand(id: string, msg: ClientMessage): boolean {
    const driver = this.drivers.get(id);
    if (!driver) return false;
    switch (msg.type) {
      case 'input':
        return this.setInput(id, msg.input, 'reliable');
      case 'toggle_ready':
      case 'update_player': {
        if (this.state.phase !== 'lobby') return false;
        const car = this.state.cars.find(c => c.id === id)!;
        if (msg.type === 'toggle_ready') {
          car.ready = !car.ready;
          this.broadcastState('ready');
          return true;
        }
        const name = typeof msg.name === 'string' && msg.name.trim().slice(0, 14).toUpperCase();
        if (name) car.name = name;
        if (msg.color && /^#[0-9a-f]{6}$/i.test(msg.color)) car.color = msg.color;
        if (msg.carClass && Object.hasOwn(CAR_CLASSES, msg.carClass)) {
          car.carClass = msg.carClass;
          car.hp = car.maxHp = CAR_CLASSES[car.carClass].maxHp;
        }
        if (msg.cosmetics) car.cosmetics = sanitizeCosmetics({ ...car.cosmetics, ...msg.cosmetics });
        this.broadcastState();
        return true;
      }
      case 'update_config':
        if (id !== this.state.hostId || this.state.phase !== 'lobby') return false;
        this.updateConfig(msg);
        return true;
      case 'start_match':
        return id === this.state.hostId && this.state.phase === 'lobby' && this.startMatch();
      case 'rematch':
        return this.state.phase === 'finished' && this.startMatch();
      case 'return_to_lobby':
        if (this.state.phase === 'lobby' || (id !== this.state.hostId && this.state.phase !== 'finished')) return false;
        this.syncBots();
        returnStateToLobby(this.state, this.ctx);
        this.broadcastState();
        return true;
      case 'resync':
        if (!driver.compact) return false;
        if (this.state.phase === 'finished') {
          if (driver.channel?.open) driver.channel.send(JSON.stringify({ type: 'state', state: this.state }));
        } else driver.needsSync = true;
        return true;
      default:
        return false;
    }
  }

  private updateConfig(change: Partial<RoomConfig>): void {
    const { config } = this.state;
    if (change.mode && Object.hasOwn(GAME_MODES, change.mode)) {
      config.mode = change.mode;
      const preferred = GAME_MODES[change.mode].defaultTrack;
      if (TRACKS[preferred].isArena || TRACKS[config.trackId].isArena) config.trackId = preferred;
    }
    config.trackId = trackForMode(config.mode, change.trackId ?? config.trackId);
    if (isWeather(change.weather)) config.weather = change.weather;
    this.state.weather = initialWeather(TRACKS[config.trackId], config.weather);
    if (typeof change.botCount === 'number' && Number.isFinite(change.botCount)) {
      config.botCount = clamp(Math.round(change.botCount), 0, MAX_PLAYERS - 1);
    }
    if (typeof change.laps === 'number' && Number.isFinite(change.laps)) {
      config.laps = clamp(Math.round(change.laps), 1, 10);
    }
    if (typeof change.isPublic === 'boolean') config.isPublic = change.isPublic;
    this.syncBots();
    this.broadcastState();
  }

  startMatch(): boolean {
    if (this.state.phase !== 'lobby' && this.state.phase !== 'finished') return false;
    this.inputs.clear();
    for (const driver of this.drivers.values()) driver.controls = new RemoteControls();
    this.syncBots();
    const start = { ...this.ctx };
    resetCarsForMatch(this.state, this.ctx);
    this.broadcastState(start);
    return true;
  }

  setInput(id: string, input: PlayerInput, route: InputRoute): boolean {
    const driver = this.drivers.get(id);
    if (!driver || !input || (this.state.phase !== 'racing' && this.state.phase !== 'countdown')) return false;
    driver.controls.receive({
      seq: input.seq >>> 0,
      steer: clamp(Number(input.steer) || 0, -1, 1),
      throttle: clamp(Number(input.throttle) || 0, -1, 1),
      fire: Boolean(input.fire), boost: Boolean(input.boost), horn: Boolean(input.horn),
    }, route);
    return true;
  }

  tick(): void {
    if (this.state.phase === 'lobby' || this.state.phase === 'finished') return;
    for (const [id, driver] of this.drivers) {
      const input = driver.controls.take();
      if (input) this.inputs.set(id, input);
    }
    if (this.onLocalUpdate && this.humanCount === 1) {
      // Solo play skips input quantization, serialization and checksums.
      for (const car of this.state.cars) {
        if (car.isBot) this.inputs.set(car.id, computeBotInput(this.state, car, DT));
      }
      stepSimulation(this.state, this.inputs, this.ctx, DT);
      this.onLocalUpdate(this.state, this.state.events.splice(0));
      return;
    }
    const packet = this.stream.step();
    this.notifyLocal();
    if (!packet) return;
    const deliver = this.stream.delivery(packet);
    for (const driver of this.drivers.values()) {
      const channel = driver.channel;
      if (!channel?.open) continue;
      const payload = deliver(driver, channel.bufferedAmount);
      if (payload) channel.send(payload);
    }
    this.state.events.length = 0;
  }

  broadcastState(change?: 'ready' | SimContext): void {
    this.notifyLocal();
    const announce = this.stream.announcement(change);
    for (const [id, driver] of this.drivers) {
      if (driver.channel?.open) driver.channel.send(announce(driver, id));
    }
    this.state.events.length = 0;
  }

  private notifyLocal(): void {
    if (!this.onLocalUpdate) return;
    // The phone draws each tick. Keep events for guests until the next packet.
    const events = this.state.events.filter(event => event.id > this.lastLocalEvent);
    if (events.length) this.lastLocalEvent = events[events.length - 1].id;
    this.onLocalUpdate(this.state, events);
  }

  private syncBots(): void {
    const { cars, config } = this.state;
    const track = TRACKS[config.trackId];
    const desired = clamp(config.botCount, 0, MAX_PLAYERS - this.humanCount);
    const bots = cars.filter(c => c.isBot);
    while (bots.length > desired) this.removeCar(bots.pop()!.id);
    while (bots.length < desired) {
      const id = 'bot_' + ++this.botCounter;
      const name = BOT_NAMES.find(n => !cars.some(c => c.name === n)) ?? 'BOT ' + this.botCounter;
      const carClass = BOT_CLASSES[(this.botCounter - 1) % BOT_CLASSES.length];
      const bot = createCarState({
        id, name, color: this.pickColor(CAR_PALETTE[BOT_PAINT[carClass]]), carClass,
        isBot: true, slotIndex: cars.length, track,
      });
      cars.push(bot);
      bots.push(bot);
    }
    if (this.state.phase === 'lobby') {
      cars.forEach((car, i) => {
        const { x, y, angle, splineDist } = getSpawnTransform(track, i, cars.length);
        Object.assign(car, { x, y, angle, splineDist });
      });
    }
  }

  private pickColor(preferred?: string): string {
    const used = new Set(this.state.cars.map(c => c.color.toLowerCase()));
    if (preferred && /^#[0-9a-f]{6}$/i.test(preferred) && !used.has(preferred.toLowerCase())) return preferred;
    return CAR_PALETTE.find(c => !used.has(c.toLowerCase())) ?? CAR_PALETTE[0];
  }
}
