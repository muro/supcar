import type WebSocket from 'ws';
import {
  BOT_NAMES,
  CAR_CLASSES,
  CAR_PALETTE,
  CarClassId,
  CarState,
  clamp,
  DT,
  RacePeer,
  RaceStream,
  RemoteControls,
  CosmeticLoadout,
  createCarState,
  createInitialGameState,
  createSimContext,
  GAME_MODES,
  GameState,
  MAX_PLAYERS,
  PlayerInput,
  resetCarsForMatch,
  returnStateToLobby,
  RoomConfig,
  RoomSummary,
  sanitizeCosmetics,
  ServerMessage,
  SimContext,
  SPAWN_SHIELD_TIME,
  TRACKS,
} from '@supcar/shared';

export interface PlayerConn extends RacePeer {
  controls?: RemoteControls;
  id: string;
  name: string;
  color: string;
  carClass?: CarClassId;
  cosmetics?: Partial<CosmeticLoadout>;
  ws: WebSocket;
}

const BOT_CLASSES: CarClassId[] = ['bike', 'chariot', 'heavy', 'light', 'balanced'];

export class GameRoom {
  readonly code: string;
  readonly state: GameState;
  private readonly ctx: SimContext;
  private readonly clients = new Map<string, PlayerConn>();
  private readonly inputs = new Map<string, PlayerInput>();
  private botCounter = 0;
  private readonly stream: RaceStream;

  constructor(code: string, hostId: string, config: RoomConfig) {
    this.code = code;
    this.ctx = createSimContext((Date.now() ^ code.charCodeAt(0)) >>> 0);
    this.state = createInitialGameState(code, hostId, config, this.ctx);
    this.stream = new RaceStream(this.state, this.inputs, this.ctx);
  }

  get humanCount(): number {
    return this.clients.size;
  }

  get isEmpty(): boolean {
    return this.clients.size === 0;
  }

  getSummary(): RoomSummary {
    const hostCar = this.state.cars.find((c) => c.id === this.state.hostId);
    return {
      code: this.code,
      trackId: this.state.config.trackId,
      mode: this.state.config.mode,
      phase: this.state.phase,
      humanCount: this.clients.size,
      totalCars: this.state.cars.length,
      maxPlayers: MAX_PLAYERS,
      hostName: hostCar?.name ?? 'Host',
      isPublic: this.state.config.isPublic,
    };
  }

  addHuman(conn: PlayerConn): boolean {
    if (this.clients.size >= MAX_PLAYERS) return false;

    const cleanName = conn.name.trim().slice(0, 14).toUpperCase() || `RACER ${this.clients.size + 1}`;
    const color = this.pickUniqueColor(conn.color);
    conn.name = cleanName;
    conn.color = color;

    conn.joining = true;
    if (conn.compact) conn.controls = new RemoteControls();
    this.clients.set(conn.id, conn);

    // If full with bots, evict one bot to make space for this human
    if (this.state.cars.length >= MAX_PLAYERS) {
      const botIdx = this.state.cars.findIndex((c) => c.isBot);
      if (botIdx >= 0) {
        const [removed] = this.state.cars.splice(botIdx, 1);
        this.inputs.delete(removed.id);
      }
    }

    const track = TRACKS[this.state.config.trackId];
    const car = createCarState({
      id: conn.id,
      name: cleanName,
      color,
      carClass: conn.carClass ?? 'balanced',
      cosmetics: conn.cosmetics,
      isBot: false,
      slotIndex: this.state.cars.length,
      track,
    });

    // If joining mid-race, spawn cleanly with temporary shield
    if (this.state.phase === 'racing') {
      car.shieldTimer = SPAWN_SHIELD_TIME;
    }

    this.state.cars.push(car);

    if (!this.state.hostId || !this.clients.has(this.state.hostId)) {
      this.state.hostId = conn.id;
    }

    this.syncBots();
    return true;
  }

  removeHuman(playerId: string): boolean {
    this.clients.delete(playerId);
    this.inputs.delete(playerId);
    const idx = this.state.cars.findIndex((c) => c.id === playerId);
    if (idx >= 0) {
      this.state.cars.splice(idx, 1);
    }

    if (this.clients.size === 0) {
      return true; // room is empty
    }

    if (this.state.hostId === playerId) {
      const nextHost = this.clients.keys().next().value;
      if (nextHost) this.state.hostId = nextHost;
    }

    this.syncBots();
    this.broadcastState();
    return false;
  }

  updateConfig(requesterId: string, partial: Partial<RoomConfig>): boolean {
    if (requesterId !== this.state.hostId) return false;
    if (this.state.phase !== 'lobby' && this.state.phase !== 'finished') return false;

    if (partial.mode && GAME_MODES[partial.mode]) {
      this.state.config.mode = partial.mode;
      // Switch to default track for arena-only modes if host didn't explicitly pass a track
      if (!partial.trackId && (partial.mode === 'sumo' || partial.mode === 'bomb_tag' || partial.mode === 'crown')) {
        this.state.config.trackId = 'thunderdome_arena';
      } else if (
        !partial.trackId &&
        (partial.mode === 'race' || partial.mode === 'leash') &&
        this.state.config.trackId === 'thunderdome_arena'
      ) {
        this.state.config.trackId = 'amiga_circuit';
      }
    }
    if (partial.trackId && TRACKS[partial.trackId]) {
      this.state.config.trackId = partial.trackId;
    }
    if (partial.weather === 'clear' || partial.weather === 'rain' || partial.weather === 'dynamic') {
      this.state.config.weather = partial.weather;
      this.state.weather = partial.weather === 'rain' ? 'rain' : 'clear';
    }
    if (typeof partial.botCount === 'number' && Number.isFinite(partial.botCount)) {
      this.state.config.botCount = clamp(Math.round(partial.botCount), 0, MAX_PLAYERS - 1);
    }
    if (typeof partial.laps === 'number' && Number.isFinite(partial.laps)) {
      this.state.config.laps = clamp(Math.round(partial.laps), 1, 10);
    }
    if (typeof partial.isPublic === 'boolean') {
      this.state.config.isPublic = partial.isPublic;
    }

    this.syncBots();
    this.repositionLobbyGrid();
    this.broadcastState();
    return true;
  }

  startMatch(requesterId?: string, allowAnyPlayer = false): boolean {
    if (requesterId && !allowAnyPlayer && requesterId !== this.state.hostId) return false;
    if (this.state.phase !== 'lobby' && this.state.phase !== 'finished') return false;

    this.syncBots();
    const start = { ...this.ctx };
    resetCarsForMatch(this.state, this.ctx);
    this.broadcastState(start);
    return true;
  }

  toggleReady(playerId: string): boolean {
    if (this.state.phase !== 'lobby') return false;
    const car = this.state.cars.find((c) => c.id === playerId && !c.isBot);
    if (!car) return false;
    car.ready = !car.ready;
    this.broadcastState('ready');
    return true;
  }

  updatePlayer(
    playerId: string,
    partial: { name?: string; color?: string; carClass?: CarClassId; cosmetics?: Partial<CosmeticLoadout> }
  ): boolean {
    if (this.state.phase !== 'lobby') return false;
    const car = this.state.cars.find((c) => c.id === playerId && !c.isBot);
    if (!car) return false;

    if (partial.name) {
      const clean = partial.name.trim().slice(0, 14).toUpperCase();
      if (clean) car.name = clean;
    }
    if (partial.color && /^#[0-9a-f]{6}$/i.test(partial.color)) {
      car.color = partial.color;
    }
    if (partial.carClass && CAR_CLASSES[partial.carClass]) {
      car.carClass = partial.carClass;
      car.maxHp = CAR_CLASSES[partial.carClass].maxHp;
      car.hp = car.maxHp;
    }
    if (partial.cosmetics) {
      car.cosmetics = sanitizeCosmetics({ ...car.cosmetics, ...partial.cosmetics });
    }
    this.broadcastState();
    return true;
  }

  returnToLobby(requesterId: string): boolean {
    if (!this.clients.has(requesterId)) return false;
    if (
      requesterId !== this.state.hostId &&
      !this.state.config.isPublic &&
      this.state.phase !== 'finished'
    ) {
      return false;
    }
    this.syncBots();
    returnStateToLobby(this.state, this.ctx);
    this.broadcastState();
    return true;
  }

  setInput(playerId: string, input: PlayerInput): void {
    const conn = this.clients.get(playerId);
    if (!conn) return;
    const sample = {
      seq: Number.isFinite(input.seq) ? input.seq : 0,
      steer: clamp(Number(input.steer) || 0, -1, 1),
      throttle: clamp(Number(input.throttle) || 0, -1, 1),
      fire: Boolean(input.fire),
      boost: Boolean(input.boost),
      horn: Boolean(input.horn),
    };
    if (conn.controls) conn.controls.receive(sample, 'reliable');
    else this.inputs.set(playerId, sample);
  }

  resync(playerId: string): void {
    const conn = this.clients.get(playerId);
    if (!conn?.compact) return;
    if (this.state.phase === 'finished') this.sendTo(playerId, { type: 'state', state: this.state });
    else conn.needsSync = true;
  }

  tick(): void {
    if (this.state.phase === 'lobby') return;
    if (this.state.phase === 'finished') {
      // Public rooms retain their automatic rematch without streaming the results screen.
      if (!this.state.config.isPublic) return;
      this.state.phaseTimer -= DT;
      if (this.state.phaseTimer <= 0) {
        const raceTracks = ['amiga_circuit', 'drawbridge_gorge', 'slag_foundry', 'crossroads_brawl'] as const;
        const idx = raceTracks.indexOf(this.state.config.trackId as (typeof raceTracks)[number]);
        if (idx >= 0) this.state.config.trackId = raceTracks[(idx + 1) % raceTracks.length];
        this.startMatch();
      }
      return;
    }
    for (const conn of this.clients.values()) {
      const input = conn.controls?.take();
      if (input) this.inputs.set(conn.id, input);
    }
    const packet = this.stream.step();
    if (!packet) return;
    const deliver = this.stream.delivery(packet);
    for (const conn of this.clients.values()) {
      if (conn.ws.readyState !== 1) continue;
      const payload = deliver(conn, conn.ws.bufferedAmount);
      if (payload) conn.ws.send(payload);
    }
    this.state.events.length = 0;
  }

  broadcastState(change?: 'ready' | SimContext): void {
    const announce = this.stream.announcement(change);
    for (const conn of this.clients.values()) {
      if (conn.ws.readyState === 1) conn.ws.send(announce(conn, conn.id));
    }
    this.state.events.length = 0;
  }

  sendTo(playerId: string, msg: ServerMessage): void {
    const conn = this.clients.get(playerId);
    if (conn && conn.ws.readyState === 1) {
      conn.ws.send(JSON.stringify(msg));
    }
  }

  private syncBots(): void {
    const humanCount = this.clients.size;
    const desiredBots = clamp(this.state.config.botCount, 0, MAX_PLAYERS - humanCount);
    let currentBots = this.state.cars.filter((c) => c.isBot);

    while (currentBots.length > desiredBots) {
      const botToRemove = currentBots.pop()!;
      const idx = this.state.cars.findIndex((c) => c.id === botToRemove.id);
      if (idx >= 0) this.state.cars.splice(idx, 1);
      this.inputs.delete(botToRemove.id);
    }

    const track = TRACKS[this.state.config.trackId];
    while (currentBots.length < desiredBots) {
      const botId = `bot_${++this.botCounter}`;
      const usedNames = new Set(this.state.cars.map((c) => c.name));
      const botName =
        BOT_NAMES.find((n) => !usedNames.has(n)) ?? `BOT ${this.botCounter}`;
      const botColor = this.pickUniqueColor();
      const botCar: CarState = createCarState({
        id: botId,
        name: botName,
        color: botColor,
        carClass: BOT_CLASSES[(this.botCounter - 1) % BOT_CLASSES.length],
        isBot: true,
        slotIndex: this.state.cars.length,
        track,
      });
      this.state.cars.push(botCar);
      currentBots.push(botCar);
    }
  }

  private repositionLobbyGrid(): void {
    const track = TRACKS[this.state.config.trackId];
    this.state.cars.forEach((car, idx) => {
      const fresh = createCarState({
        id: car.id,
        name: car.name,
        color: car.color,
        isBot: car.isBot,
        slotIndex: idx,
        track,
      });
      car.x = fresh.x;
      car.y = fresh.y;
      car.angle = fresh.angle;
      car.splineDist = fresh.splineDist;
    });
  }

  private pickUniqueColor(preferred?: string): string {
    const used = new Set(this.state.cars.map((c) => c.color.toLowerCase()));
    if (preferred && /^#[0-9a-f]{6}$/i.test(preferred) && !used.has(preferred.toLowerCase())) {
      return preferred;
    }
    for (const c of CAR_PALETTE) {
      if (!used.has(c.toLowerCase())) return c;
    }
    return preferred && /^#[0-9a-f]{6}$/i.test(preferred) ? preferred : CAR_PALETTE[0];
  }
}
