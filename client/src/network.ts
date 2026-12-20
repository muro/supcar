import {
  CarClassId,
  CarState,
  ClientMessage,
  DT,
  encodeInput,
  InputSchedule,
  RACE_STREAM,
  RaceReader,
  CosmeticLoadout,
  GameEvent,
  GameState,
  LanInfo,
  normalizeAngle,
  PlayerInput,
  RoomConfig,
  RoomSummary,
  ServerMessage,
  stepSingleCarMovement,
  TRACKS,
} from '@supcar/shared';
import { PhoneGuestPeer, PhoneHostEngine } from './p2p.js';
import { guestPairing, hostPairing } from './pairing.js';

export type TransportMode = 'ws' | 'phone_host' | 'phone_guest';

export interface NetworkCallbacks {
  onServerStatus: (online: boolean) => void;
  onRoomList: (rooms: RoomSummary[]) => void;
  onRoomJoined: (roomCode: string, state: GameState, mode: TransportMode) => void;
  onState: (state: GameState, newEvents: GameEvent[]) => void;
  onError: (message: string) => void;
  onPeerCountChange: (count: number) => void;
  onPairingStatus: (message: string, alert?: string) => void;
  onPhoneCode: (code: string | null) => void;
}

export class NetworkClient {
  private ws: WebSocket | null = null;
  private lanReader?: RaceReader;
  private readonly lanSchedule = new InputSchedule();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly callbacks: NetworkCallbacks;
  private seenEventId = 0;

  // Serverless Phone-to-Phone P2P engines (zero desktop / zero online server)
  private phoneHost: PhoneHostEngine | null = null;
  private phoneGuest: PhoneGuestPeer | null = null;
  private stopPairing?: () => void;
  private inPhoneLobby = false;

  mode: TransportMode = 'ws';
  serverAvailable = false;
  playerId: string | null = null;
  latestState: GameState | null = null;
  prevState: GameState | null = null;
  lastSnapshotTime = 0;
  snapshotIntervalMs = 50;
  pingMs = 0;

  predictedCar: CarState | null = null;
  private pendingInputs: { input: PlayerInput; dt: number }[] = [];

  constructor(callbacks: NetworkCallbacks) {
    this.callbacks = callbacks;
  }

  connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    try {
      const wsUrl = new URL('ws', window.location.href);
      wsUrl.protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(wsUrl.href);
      this.ws = ws;
      ws.binaryType = 'arraybuffer';
      const reader = new RaceReader(() => ws.send(JSON.stringify({ type: 'resync' })));
      this.lanReader = reader;

      ws.addEventListener('open', () => {
        this.serverAvailable = true;
        this.callbacks.onServerStatus(true);
        ws.send(JSON.stringify({ type: 'list_rooms' } satisfies ClientMessage));
        ws.send(JSON.stringify({ type: 'ping', t: performance.now() } satisfies ClientMessage));
      });

      ws.addEventListener('message', (ev) => {
        let msg: ServerMessage;
        try {
          const decoded = reader.receive(ev.data);
          if (!decoded) return;
          msg = decoded;
        } catch {
          return;
        }
        this.handleServerMessage(msg, 'ws');
      });

      ws.addEventListener('error', () => {
        // Silent fallback: phones without a desktop server can use Phone Host / Phone P2P
      });

      ws.addEventListener('close', () => {
        this.serverAvailable = false;
        this.callbacks.onServerStatus(false);
        if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
        this.reconnectTimer = setTimeout(() => this.connect(), 3500);
      });
    } catch {
      this.serverAvailable = false;
      this.callbacks.onServerStatus(false);
    }
  }

  /**
   * Starts an authoritative game directly inside this phone browser!
   * Works with zero desktop, zero server, and lets other phones join over direct Wi-Fi P2P.
   */
  startPhoneHost(opts: {
    name: string;
    color: string;
    carClass?: CarClassId;
    cosmetics?: Partial<CosmeticLoadout>;
    config: RoomConfig;
    startImmediately?: boolean;
  }): void {
    this.leaveSession();
    this.mode = 'phone_host';
    this.seenEventId = 0;

    this.phoneHost = new PhoneHostEngine({
      hostName: opts.name,
      hostColor: opts.color,
      hostClass: opts.carClass,
      hostCosmetics: opts.cosmetics,
      config: opts.config,
      onLocalUpdate: (state, newEvents) => {
        if (this.inPhoneLobby !== (state.phase === 'lobby')) {
          this.inPhoneLobby = state.phase === 'lobby';
          if (this.inPhoneLobby) this.requestPhoneCode();
          else this.closePairing();
        }
        this.prevState = this.latestState ?? state;
        this.latestState = state;
        this.lastSnapshotTime = performance.now();
        this.predictedCar = null; // Host phone IS authoritative at 60Hz!
        this.callbacks.onState(state, newEvents);
      },
      onPeerCountChange: (count) => this.callbacks.onPeerCountChange(count),
    });

    this.playerId = this.phoneHost.hostPlayerId;
    this.latestState = this.phoneHost.state;
    this.prevState = this.phoneHost.state;
    this.callbacks.onRoomJoined('WIFI', this.phoneHost.state, 'phone_host');

    if (opts.startImmediately) {
      this.phoneHost.startMatch();
    } else {
      this.inPhoneLobby = true;
      this.requestPhoneCode();
    }
  }

  private closePairing(): void {
    this.stopPairing?.();
    this.stopPairing = undefined;
  }

  requestPhoneCode(): void {
    if (!this.phoneHost || !this.inPhoneLobby) return;
    this.closePairing();
    this.callbacks.onPhoneCode('');
    this.callbacks.onPairingStatus('');
    try {
      this.stopPairing = hostPairing(this.phoneHost, this.callbacks.onPhoneCode, this.callbacks.onPairingStatus);
    } catch {
      this.callbacks.onPhoneCode(null);
    }
  }

  cancelOfflineInvite(): void {
    this.phoneHost?.cancelInvite();
  }

  async createPhoneInviteCode(): Promise<string> {
    if (!this.phoneHost) {
      throw new Error('Start a Phone Host room first.');
    }
    return this.phoneHost.createInviteCode();
  }

  async acceptPhoneAnswerCode(answerCode: string): Promise<void> {
    if (!this.phoneHost) {
      throw new Error('No active Phone Host room.');
    }
    await this.phoneHost.acceptAnswerCode(answerCode);
  }

  /**
   * Guest Phone joins a Host Phone over local Wi-Fi without any desktop or online server.
   */
  async joinPhoneHost(
    inviteCode: string,
    name: string,
    color: string,
    carClass?: CarClassId,
    cosmetics?: Partial<CosmeticLoadout>
  ): Promise<string> {
    return this.createGuest(name, color, carClass, cosmetics).acceptInviteAndCreateAnswer(inviteCode);
  }

  joinPhoneCode(code: string, name: string, color: string, carClass: CarClassId, cosmetics: Partial<CosmeticLoadout>): void {
    try {
      const guest = this.createGuest(name, color, carClass, cosmetics);
      this.stopPairing = guestPairing(code, guest, message => {
        if (guest === this.phoneGuest) {
          this.leaveSession();
          this.callbacks.onError(message);
        }
      }, this.callbacks.onPairingStatus);
    } catch {
      this.leaveSession();
      this.callbacks.onError('Phone pairing is unavailable in this browser.');
    }
  }

  private createGuest(name: string, color: string, carClass?: CarClassId, cosmetics?: Partial<CosmeticLoadout>) {
    this.leaveSession();
    this.mode = 'phone_guest';
    this.seenEventId = 0;

    const guest = new PhoneGuestPeer({
      onMessage: (msg) => {
        if (this.phoneGuest !== guest) return;
        if (msg.type === 'room_joined') this.closePairing();
        this.handleServerMessage(msg, 'phone_guest');
      },
      onOpen: () => {
        guest.send({ type: 'join_room', code: 'WIFI', name, color, carClass, cosmetics });
      },
      onClose: () => {
        if (this.phoneGuest === guest) {
          this.leaveSession();
          this.callbacks.onError('Disconnected from host phone.');
        }
      },
    });

    this.phoneGuest = guest;
    return guest;
  }

  leaveSession(): void {
    this.closePairing();
    this.inPhoneLobby = false;
    if (this.mode === 'ws' && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'leave_room' } satisfies ClientMessage));
    }
    if (this.phoneHost) {
      this.phoneHost.stop();
      this.phoneHost = null;
    }
    if (this.phoneGuest) {
      const guest = this.phoneGuest;
      this.phoneGuest = null;
      guest.close();
    }
    this.latestState = null;
    this.prevState = null;
    this.predictedCar = null;
    this.pendingInputs = [];
    this.lanSchedule.reset();
    this.mode = 'ws';
    this.callbacks.onPeerCountChange(0);
  }

  send(msg: ClientMessage): void {
    if (this.mode === 'phone_host' && this.phoneHost) {
      if (msg.type === 'input') {
        this.phoneHost.setHostInput(msg.input);
      } else if (msg.type === 'start_match' || msg.type === 'rematch') {
        this.phoneHost.startMatch();
      } else if (msg.type === 'return_to_lobby') {
        this.phoneHost.returnToLobby();
      } else if (msg.type === 'toggle_ready') {
        this.phoneHost.toggleReady(this.phoneHost.hostPlayerId);
      } else if (msg.type === 'update_player') {
        this.phoneHost.updatePlayer(this.phoneHost.hostPlayerId, {
          name: msg.name,
          color: msg.color,
          carClass: msg.carClass,
          cosmetics: msg.cosmetics,
        });
      } else if (msg.type === 'update_config') {
        this.phoneHost.updateConfig({
          trackId: msg.trackId,
          mode: msg.mode,
          weather: msg.weather,
          botCount: msg.botCount,
          laps: msg.laps,
          isPublic: msg.isPublic,
        });
      }
      return;
    }

    if (this.mode === 'phone_guest' && this.phoneGuest) {
      this.phoneGuest.send(msg);
      return;
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      if (msg.type === 'input') {
        if (!this.lanSchedule.next(msg.input, performance.now())) return;
        if (this.lanReader?.compact) this.ws.send(encodeInput(msg.input));
        else this.ws.send(JSON.stringify(msg));
      } else if (msg.type === 'join_room' || msg.type === 'join_quick' || msg.type === 'create_room' || msg.type === 'rematch') {
        this.ws.send(JSON.stringify({ ...msg, stream: RACE_STREAM }));
      } else this.ws.send(JSON.stringify(msg));
    }
  }

  async fetchLanInfo(): Promise<LanInfo | null> {
    if (!this.serverAvailable) return null;
    try {
      const res = await fetch('./api/lan-info', { cache: 'no-store' });
      if (!res.ok) return null;
      return (await res.json()) as LanInfo;
    } catch {
      return null;
    }
  }

  predictLocalStep(input: PlayerInput, dt: number): void {
    // Host phone runs simulation directly at 60Hz — no prediction error possible!
    if (this.mode === 'phone_host') return;
    if (!this.latestState || !this.playerId) return;
    if (this.latestState.phase !== 'racing') {
      const serverCar = this.latestState.cars.find((c) => c.id === this.playerId);
      this.predictedCar = serverCar ? { ...serverCar, orbitMissiles: [...serverCar.orbitMissiles] } : null;
      return;
    }

    const serverCar = this.latestState.cars.find((c) => c.id === this.playerId);
    if (!serverCar) {
      this.predictedCar = null;
      return;
    }

    if (!this.predictedCar || !serverCar.alive) {
      this.predictedCar = { ...serverCar, orbitMissiles: [...serverCar.orbitMissiles] };
      return;
    }

    const track = TRACKS[this.latestState.config.trackId];
    if (this.latestState.config.mode !== 'sumo') {
      stepSingleCarMovement(
        this.predictedCar,
        input,
        track,
        dt,
        this.latestState.weather,
        this.latestState.surfaceZones
      );
    }
    this.pendingInputs.push({ input: { ...input }, dt });
    if (this.pendingInputs.length > 30) {
      this.pendingInputs.shift();
    }
    this.predictedCar.hp = serverCar.hp;
    this.predictedCar.maxHp = serverCar.maxHp;
    this.predictedCar.carClass = serverCar.carClass;
    this.predictedCar.cosmetics = serverCar.cosmetics;
    this.predictedCar.repairing = serverCar.repairing;
    this.predictedCar.inRepairBay = serverCar.inRepairBay;
    this.predictedCar.inKarussell = serverCar.inKarussell;
    this.predictedCar.stillTimer = serverCar.stillTimer;
    this.predictedCar.alive = serverCar.alive;
    this.predictedCar.eliminated = serverCar.eliminated;
    this.predictedCar.shieldTimer = serverCar.shieldTimer;
    this.predictedCar.score = serverCar.score;
    this.predictedCar.kills = serverCar.kills;
    this.predictedCar.lap = serverCar.lap;
    this.predictedCar.nextCheckpoint = serverCar.nextCheckpoint;
    this.predictedCar.weapon = serverCar.weapon;
    this.predictedCar.weaponAmmo = serverCar.weaponAmmo;
    this.predictedCar.orbitMissiles = serverCar.orbitMissiles;
    this.predictedCar.mgLockTime = serverCar.mgLockTime;
    this.predictedCar.mgTargetId = serverCar.mgTargetId;
    this.predictedCar.draftCharge = serverCar.draftCharge;
    this.predictedCar.drafting = serverCar.drafting;
    this.predictedCar.slingshotTimer = serverCar.slingshotTimer;
    this.predictedCar.incomingMissileDist = serverCar.incomingMissileDist;
    this.predictedCar.meleeSwingTimer = serverCar.meleeSwingTimer;
    this.predictedCar.meleeSwingSide = serverCar.meleeSwingSide;
    this.predictedCar.scytheSpin = serverCar.scytheSpin;
    this.predictedCar.knockbackPct = serverCar.knockbackPct;
    this.predictedCar.hasBomb = serverCar.hasBomb;
    this.predictedCar.hasCrown = serverCar.hasCrown;
    this.predictedCar.tauntText = serverCar.tauntText;
    this.predictedCar.tauntTimer = serverCar.tauntTimer;
    this.predictedCar.supersonic = serverCar.supersonic;
    this.predictedCar.supersonicTimer = serverCar.supersonicTimer;
    this.predictedCar.hitFlashTimer = serverCar.hitFlashTimer;
    this.predictedCar.roundWins = serverCar.roundWins;
    this.predictedCar.combo = serverCar.combo;
    this.predictedCar.comboTimer = serverCar.comboTimer;
    this.predictedCar.streak = serverCar.streak;
    this.predictedCar.lungeCooldown = serverCar.lungeCooldown;
    this.predictedCar.demoCooldown = serverCar.demoCooldown;
  }

  getInterpolatedState(nowMs: number): GameState | null {
    if (!this.latestState) return null;
    if (this.mode === 'phone_host') return this.latestState;

    const curr = this.latestState;
    const prev = this.prevState ?? curr;
    const elapsed = nowMs - this.lastSnapshotTime;
    const alpha = Math.max(0, Math.min(1.15, elapsed / Math.max(25, this.snapshotIntervalMs)));

    const prevCarMap = new Map(prev.cars.map((c) => [c.id, c]));
    const cars: CarState[] = curr.cars.map((c) => {
      if (c.id === this.playerId && this.predictedCar && curr.phase === 'racing') {
        return this.predictedCar;
      }
      const p = prevCarMap.get(c.id);
      if (!p || !c.alive || !p.alive || Math.hypot(c.x - p.x, c.y - p.y) > 220) {
        return c;
      }
      const da = normalizeAngle(c.angle - p.angle);
      return {
        ...c,
        x: p.x + (c.x - p.x) * alpha,
        y: p.y + (c.y - p.y) * alpha,
        z: p.z + (c.z - p.z) * alpha,
        angle: normalizeAngle(p.angle + da * alpha),
      };
    });

    const prevMisMap = new Map(prev.missiles.map((m) => [m.id, m]));
    const missiles = curr.missiles.map((m) => {
      const p = prevMisMap.get(m.id);
      if (!p || Math.hypot(m.x - p.x, m.y - p.y) > 240) return m;
      const da = normalizeAngle(m.angle - p.angle);
      return {
        ...m,
        x: p.x + (m.x - p.x) * alpha,
        y: p.y + (m.y - p.y) * alpha,
        angle: normalizeAngle(p.angle + da * alpha),
      };
    });

    const prevBulMap = new Map(prev.bullets.map((b) => [b.id, b]));
    const bullets = curr.bullets.map((b) => {
      const p = prevBulMap.get(b.id);
      if (!p) return b;
      return {
        ...b,
        x: p.x + (b.x - p.x) * alpha,
        y: p.y + (b.y - p.y) * alpha,
      };
    });

    return { ...curr, cars, missiles, bullets };
  }

  private handleServerMessage(msg: ServerMessage, source: TransportMode): void {
    if (source === 'ws' && this.mode !== 'ws') {
      if (msg.type === 'room_list') this.callbacks.onRoomList(msg.rooms);
      return;
    }

    switch (msg.type) {
      case 'welcome':
        this.playerId = msg.playerId;
        break;
      case 'room_list':
        this.callbacks.onRoomList(msg.rooms);
        break;
      case 'room_joined':
        this.lanSchedule.reset();
        this.pendingInputs = [];
        this.mode = source;
        this.playerId = msg.playerId;
        this.seenEventId = 0;
        this.prevState = msg.state;
        this.latestState = msg.state;
        this.lastSnapshotTime = performance.now();
        this.predictedCar = null;
        this.callbacks.onRoomJoined(msg.roomCode, msg.state, source);
        break;
      case 'state':
        // A snapshot can still be in flight after leaving. Only room_joined opens a session.
        if (source === this.mode && msg.state.roomCode === this.latestState?.roomCode) {
          this.handleStateSnapshot(msg.state);
        }
        break;
      case 'pong':
        this.pingMs = Math.round(performance.now() - msg.t);
        break;
      case 'error':
        this.callbacks.onError(msg.message);
        break;
    }
  }

  private handleStateSnapshot(state: GameState): void {
    const now = performance.now();
    if (this.lastSnapshotTime > 0) {
      const delta = now - this.lastSnapshotTime;
      if (delta > 15 && delta < 250) {
        this.snapshotIntervalMs = this.snapshotIntervalMs * 0.8 + delta * 0.2;
      }
    }
    this.prevState = this.latestState ?? state;
    this.latestState = state;
    this.lastSnapshotTime = now;

    if (this.playerId) {
      const serverCar = state.cars.find((c) => c.id === this.playerId);
      if (!serverCar) {
        this.predictedCar = null;
        this.pendingInputs = [];
      } else if (!this.predictedCar || !serverCar.alive || state.phase !== 'racing') {
        this.predictedCar = { ...serverCar, orbitMissiles: [...serverCar.orbitMissiles] };
        this.pendingInputs = [];
      } else {
        // When a control is held, one input number covers many physics frames.
        // Retire their elapsed time too, or we predict the same acceleration twice.
        const previous = this.prevState.cars.find(c => c.id === this.playerId);
        if (previous?.lastInputSeq === serverCar.lastInputSeq && this.prevState.phase === 'racing') {
          let elapsed = (state.tick - this.prevState.tick) * DT;
          while (elapsed > 1e-8 && this.pendingInputs.length) {
            const oldest = this.pendingInputs[0];
            if (oldest.dt > elapsed + 1e-8) {
              oldest.dt -= elapsed;
              break;
            }
            elapsed -= oldest.dt;
            this.pendingInputs.shift();
          }
        }
        this.pendingInputs = this.pendingInputs.filter((p) => p.input.seq > serverCar.lastInputSeq);
        const replayed: CarState = { ...serverCar, orbitMissiles: [...serverCar.orbitMissiles] };
        const track = TRACKS[state.config.trackId];
        if (state.config.mode !== 'sumo') {
          for (const pending of this.pendingInputs) {
            stepSingleCarMovement(replayed, pending.input, track, pending.dt, state.weather, state.surfaceZones);
          }
        }

        const err = Math.hypot(replayed.x - this.predictedCar.x, replayed.y - this.predictedCar.y);
        if (err > 120 || replayed.launchVz !== this.predictedCar.launchVz) {
          this.predictedCar = replayed;
        } else {
          // Gently close any tiny residual difference without fighting active steering
          const posBlend = err > 28 ? 0.35 : 0.14;
          this.predictedCar.x += (replayed.x - this.predictedCar.x) * posBlend;
          this.predictedCar.y += (replayed.y - this.predictedCar.y) * posBlend;
          this.predictedCar.vx += (replayed.vx - this.predictedCar.vx) * 0.25;
          this.predictedCar.vy += (replayed.vy - this.predictedCar.vy) * 0.25;
          this.predictedCar.z += (replayed.z - this.predictedCar.z) * 0.45;
          this.predictedCar.vz = replayed.vz;
          const angErr = normalizeAngle(replayed.angle - this.predictedCar.angle);
          this.predictedCar.angle = normalizeAngle(this.predictedCar.angle + angErr * 0.18);
          this.predictedCar.angularVel = replayed.angularVel;
          this.predictedCar.nitro = serverCar.nitro;
        }
      }
    }

    const newEvents: GameEvent[] = [];
    for (const ev of state.events) {
      if (ev.id > this.seenEventId) {
        this.seenEventId = ev.id;
        newEvents.push(ev);
      }
    }
    this.callbacks.onState(state, newEvents);
  }
}
