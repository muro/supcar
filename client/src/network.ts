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
  LAN_RECONNECT_MS,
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
import { fetchPhoneLobbies, guestPairing, hostPairing, type HostPairingHandle, type PhoneLobbyInfo } from './pairing.js';

export type TransportMode = 'ws' | 'phone_host' | 'phone_guest';

// A delayed snapshot can skip the entire wreck. Never carry motion across a
// death, a driver change or a vehicle selection in the next lobby.
function sameLife(a: CarState, b: CarState): boolean {
  return a.alive && b.alive && a.id === b.id && a.deaths === b.deaths && a.carClass === b.carClass;
}

export interface NetworkCallbacks {
  onServerStatus: (online: boolean) => void;
  onRoomList: (rooms: RoomSummary[]) => void;
  onRoomJoined: (roomCode: string, state: GameState, mode: TransportMode, resumed?: boolean) => void;
  onReconnecting?: (active: boolean) => void;
  onState: (state: GameState, newEvents: GameEvent[]) => void;
  onError: (message: string) => void;
  onPeerCountChange: (count: number) => void;
  onJoiningChange?: (count: number) => void;
  onPairingStatus: (message: string, alert?: string) => void;
  onHostAddress?: (address: string) => void;
  onPhoneCode: (code: string | null, problem?: string) => void;
}

export class NetworkClient {
  private ws: WebSocket | null = null;
  private lanReader?: RaceReader;
  private readonly lanSchedule = new InputSchedule();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private resumeToken?: string;
  private recovery?: { token: string; timer: ReturnType<typeof setTimeout> };
  private readonly callbacks: NetworkCallbacks;
  private seenEventId = 0;

  // Serverless Phone-to-Phone P2P engines (zero desktop / zero online server)
  private phoneHost: PhoneHostEngine | null = null;
  private phoneGuest: PhoneGuestPeer | null = null;
  private stopPairing?: () => void;
  private hostPairHandle?: HostPairingHandle;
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
        if (ws !== this.ws) return;
        this.serverAvailable = true;
        this.callbacks.onServerStatus(true);
        ws.send(JSON.stringify({ type: 'list_rooms' } satisfies ClientMessage));
        ws.send(JSON.stringify({ type: 'ping', t: performance.now() } satisfies ClientMessage));
      });

      ws.addEventListener('message', (ev) => {
        if (ws !== this.ws || ws.readyState !== WebSocket.OPEN) return;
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
        if (ws !== this.ws) return;
        this.serverAvailable = false;
        this.callbacks.onServerStatus(false);
        if (this.mode === 'ws' && this.latestState) {
          this.clearRace();
          if (this.resumeToken) {
            this.recovery = {
              token: this.resumeToken,
              timer: setTimeout(() => {
                this.leaveSession();
                this.callbacks.onError('Lost the Wi-Fi host. Join the lobby again.');
              }, LAN_RECONNECT_MS),
            };
            this.callbacks.onReconnecting?.(true);
          } else this.callbacks.onError('Lost the Wi-Fi host. Join the lobby again.');
        }
        this.resumeToken = undefined;
        if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
        this.reconnectTimer = setTimeout(() => this.connect(), this.recovery ? 1000 : 3500);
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
        } else if (this.inPhoneLobby) {
          this.hostPairHandle?.updateLobby(this.phoneLobbyInfo(state));
        }
        this.prevState = this.latestState ?? state;
        this.latestState = state;
        this.lastSnapshotTime = performance.now();
        this.predictedCar = null; // Host phone IS authoritative at 60Hz!
        this.callbacks.onState(state, newEvents);
      },
      onPeerCountChange: (count) => this.callbacks.onPeerCountChange(count),
      onJoiningChange: this.callbacks.onJoiningChange,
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

  private phoneLobbyInfo(state: GameState): PhoneLobbyInfo {
    const hostCar = state.cars.find(c => c.id === state.hostId);
    return {
      hostName: hostCar?.name || 'HOST',
      mode: state.config.mode,
      trackId: state.config.trackId,
      humanCount: state.cars.filter(c => !c.isBot).length,
      totalCars: state.cars.length,
    };
  }

  private closePairing(): void {
    this.stopPairing?.();
    this.stopPairing = undefined;
    this.hostPairHandle = undefined;
  }

  requestPhoneCode(): void {
    if (!this.phoneHost || !this.inPhoneLobby) return;
    this.closePairing();
    this.callbacks.onPhoneCode('');
    this.callbacks.onPairingStatus('');
    try {
      const handle = hostPairing(
        this.phoneHost,
        this.callbacks.onPhoneCode,
        this.callbacks.onPairingStatus,
        this.phoneLobbyInfo(this.phoneHost.state),
      );
      this.hostPairHandle = handle;
      this.stopPairing = handle;
    } catch {
      this.callbacks.onPhoneCode(null);
    }
  }

  fetchPhoneLobbies(): Promise<RoomSummary[] | null> {
    return fetchPhoneLobbies();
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
    if (typeof RTCPeerConnection === 'undefined') {
      this.callbacks.onError('This browser cannot connect phones directly. Open SUPCAR in a current version of Chrome or Safari.');
      return;
    }
    const connect = (retry: boolean) => {
      try {
        // A fresh code exchange gets new addresses and ports. On the second
        // attempt, keep steering on the same reliable channel as the race.
        const guest = this.createGuest(name, color, carClass, cosmetics,
          retry ? { steeringChannel: false } : { retry: () => connect(true) });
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
    };
    connect(false);
  }

  private createGuest(
    name: string, color: string, carClass?: CarClassId, cosmetics?: Partial<CosmeticLoadout>,
    options: { retry?: () => void; steeringChannel?: boolean } = {},
  ) {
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
        this.callbacks.onPairingStatus('Connected to the host. Waiting for the player list…');
        guest.send({ type: 'join_room', code: 'WIFI', name, color, carClass, cosmetics, steeringChannel: options.steeringChannel });
      },
      onHostAddress: (address) => {
        if (this.phoneGuest !== guest) return;
        this.callbacks.onHostAddress?.(address);
      },
      onClose: reason => {
        if (this.phoneGuest !== guest) return;
        const joined = Boolean(this.latestState);
        if (!joined && options.retry) {
          this.closePairing();
          guest.close();
          // Give the host time to release the old connection. Dismissing the
          // join dialog or switching sessions also cancels this pending retry.
          const timer = setTimeout(options.retry, 1000);
          this.stopPairing = () => clearTimeout(timer);
          this.callbacks.onPairingStatus('Connection interrupted. Retrying once…');
          return;
        }
        this.leaveSession();
        if (joined) return this.callbacks.onError('Lost the host connection. Keep both phones on the same Wi-Fi and rejoin from the lobby.');
        const problems = {
          wifi: 'The phones could not reach each other over Wi-Fi. Check Local network access on both phones. Try connecting both to a third phone’s hotspot.',
          setup: 'The browser could not confirm a direct Wi-Fi connection. Check local network access on both phones and try with mobile data off.',
          handshake: 'The phones reached each other, but the game channel could not open. Try a different browser on one phone or use a local Wi-Fi server.',
          channel: 'The game connection closed before the player list arrived. Ask the host to keep the lobby open and check for a free seat.',
        };
        this.callbacks.onError(problems[reason]);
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
      if (this.recovery) this.ws.close(); // Ignore a resume response already in flight.
    }
    this.endRecovery();
    if (this.phoneHost) {
      this.phoneHost.stop();
      this.phoneHost = null;
    }
    if (this.phoneGuest) {
      const guest = this.phoneGuest;
      this.phoneGuest = null;
      guest.close();
    }
    this.clearRace();
    this.mode = 'ws';
    this.callbacks.onPeerCountChange(0);
    this.callbacks.onJoiningChange?.(0);
  }

  private endRecovery(): void {
    if (!this.recovery) return;
    clearTimeout(this.recovery.timer);
    this.recovery = undefined;
    this.callbacks.onReconnecting?.(false);
  }

  private clearRace(): void {
    this.playerId = null;
    this.latestState = null;
    this.prevState = null;
    this.predictedCar = null;
    this.pendingInputs = [];
    this.lanSchedule.reset();
    this.lastSnapshotTime = 0;
    this.snapshotIntervalMs = 50;
  }

  send(msg: ClientMessage): void {
    if (this.mode === 'phone_host' && this.phoneHost) {
      this.phoneHost.handleCommand(this.phoneHost.hostPlayerId, msg);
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

    if (!this.predictedCar || !sameLife(this.predictedCar, serverCar)) {
      this.predictedCar = { ...serverCar, orbitMissiles: [...serverCar.orbitMissiles] };
      return;
    }

    const track = TRACKS[this.latestState.config.trackId];
    stepSingleCarMovement(
      this.predictedCar, input, track, dt, this.latestState.weather,
      this.latestState.surfaceZones, this.latestState.config.mode
    );
    this.pendingInputs.push({ input: { ...input }, dt });
    if (this.pendingInputs.length > 30) {
      this.pendingInputs.shift();
    }
    this.predictedCar.hp = serverCar.hp;
    this.predictedCar.maxHp = serverCar.maxHp;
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
      if (c.id === this.playerId && this.predictedCar && curr.phase === 'racing' && sameLife(this.predictedCar, c)) {
        return this.predictedCar;
      }
      const p = prevCarMap.get(c.id);
      if (!p || !sameLife(p, c) || prev.arenaRound !== curr.arenaRound || Math.hypot(c.x - p.x, c.y - p.y) > 220) {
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
    // Keep the LAN socket's token even while the user plays a separate phone game.
    if (source === 'ws' && msg.type === 'welcome') this.resumeToken = msg.resumeToken;
    if (source === 'ws' && this.mode !== 'ws') {
      if (msg.type === 'room_list') this.callbacks.onRoomList(msg.rooms);
      return;
    }

    switch (msg.type) {
      case 'welcome':
        this.playerId = msg.playerId;
        if (source === 'ws' && this.recovery) {
          if (msg.resumeToken) {
            this.send({ type: 'resume_room', token: this.recovery.token, stream: RACE_STREAM });
          } else {
            this.endRecovery();
            this.callbacks.onError('This Wi-Fi host cannot resume the race. Join the lobby again.');
          }
        }
        break;
      case 'room_list':
        this.callbacks.onRoomList(msg.rooms);
        break;
      case 'room_joined': {
        const resumed = Boolean(this.recovery);
        this.endRecovery();
        this.lanSchedule.reset();
        this.pendingInputs = [];
        this.mode = source;
        this.playerId = msg.playerId;
        this.seenEventId = 0;
        this.prevState = msg.state;
        this.latestState = msg.state;
        this.lastSnapshotTime = performance.now();
        this.predictedCar = null;
        this.callbacks.onRoomJoined(msg.roomCode, msg.state, source, resumed);
        break;
      }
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
        this.endRecovery();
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
      } else if (!this.predictedCar || !sameLife(this.predictedCar, serverCar) ||
          state.phase !== 'racing' || this.prevState.arenaRound !== state.arenaRound) {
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
        for (const pending of this.pendingInputs) {
          stepSingleCarMovement(replayed, pending.input, track, pending.dt, state.weather, state.surfaceZones, state.config.mode);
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
