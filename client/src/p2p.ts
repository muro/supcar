import { iceConfig, type OnlineInvite } from './ice.js';
import {
  BOT_NAMES,
  CAR_CLASSES,
  CAR_PALETTE,
  CarClassId,
  CarState,
  clamp,
  ClientMessage,
  computeBotInput,
  decodeInput,
  encodeInput,
  InputSchedule,
  RemoteControls,
  RACE_STREAM,
  RacePeer,
  RaceReader,
  RaceStream,
  CosmeticLoadout,
  createCarState,
  createInitialGameState,
  createSimContext,
  DT,
  GAME_MODES,
  GameEvent,
  GameState,
  MAX_PLAYERS,
  PlayerInput,
  resetCarsForMatch,
  returnStateToLobby,
  RoomConfig,
  sanitizeCosmetics,
  ServerMessage,
  SimContext,
  SPAWN_SHIELD_TIME,
  stepSimulation,
  TICK_RATE,
  TRACKS,
} from '@supcar/shared';

const P2P_BOT_CLASSES: CarClassId[] = ['bike', 'chariot', 'heavy', 'light', 'balanced'];
const STEERING_CHANNEL = 'supcar-steering';

export interface CompactSignalPayload {
  t: 'o' | 'a';
  u: string; // ice-ufrag
  p: string; // ice-pwd
  f: string; // base64url of 32-byte sha-256 fingerprint
  c: string[]; // SC1 has address:port. SC2 prefixes the ICE type.
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64: string): Uint8Array {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function hexFingerprintToB64(colonHex: string): string {
  const parts = colonHex.trim().split(':');
  const bytes = new Uint8Array(parts.length);
  for (let i = 0; i < parts.length; i++) {
    bytes[i] = parseInt(parts[i], 16) & 0xff;
  }
  return bytesToBase64Url(bytes);
}

function b64ToHexFingerprint(b64: string): string {
  const bytes = base64UrlToBytes(b64);
  return Array.from(bytes)
    .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
    .join(':');
}

/**
 * SC1 keeps offline QR invites compact. SC2 also carries public and relay candidates.
 */
export function packSdpSignal(type: 'offer' | 'answer', sdp: string, online = false): string {
  const uMatch = /a=ice-ufrag:([^\r\n]+)/.exec(sdp);
  const pMatch = /a=ice-pwd:([^\r\n]+)/.exec(sdp);
  const fMatch = /a=fingerprint:sha-256\s+([^\r\n]+)/i.exec(sdp);

  if (!uMatch || !pMatch || !fMatch) {
    throw new Error('SDP is missing ICE or DTLS fingerprint parameters.');
  }

  const candidates: string[] = [];
  const candRegex = /a=candidate:\S+\s+\d+\s+udp\s+\d+\s+(\S+)\s+(\d+)\s+typ\s+(host|srflx|relay)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = candRegex.exec(sdp)) !== null) {
    const host = m[1];
    const port = m[2];
    const kind = m[3].toLowerCase();
    if (!online && (kind !== 'host' || (host.includes(':') && candidates.length >= 2))) continue;
    const entry = (online ? kind + ' ' : '') + `${host}:${port}`;
    if (!candidates.includes(entry)) candidates.push(entry);
    if (candidates.length >= (online ? 16 : 3)) break;
  }

  const payload: CompactSignalPayload = {
    t: type === 'offer' ? 'o' : 'a',
    u: uMatch[1].trim(),
    p: pMatch[1].trim(),
    f: hexFingerprintToB64(fMatch[1]),
    c: candidates,
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  return (online ? 'SC2.' : 'SC1.') + bytesToBase64Url(jsonBytes);
}

export function unpackSdpSignal(code: string): { type: 'offer' | 'answer'; sdp: string } {
  const trimmed = code.trim();
  const online = trimmed.startsWith('SC2.');
  const body = online || trimmed.startsWith('SC1.') ? trimmed.slice(4) : trimmed;
  if (body.length > (online ? 4096 : 1024) || !/^[A-Za-z0-9_-]+$/.test(body)) throw new Error('Invalid pairing data.');
  const jsonText = new TextDecoder().decode(base64UrlToBytes(body));
  const payload = JSON.parse(jsonText) as CompactSignalPayload;

  // Only single fields from the other phone may be interpolated into SDP lines.
  const credential = /^[A-Za-z0-9+/_=-]{1,256}$/;
  if ((payload?.t !== 'o' && payload?.t !== 'a') ||
      typeof payload.u !== 'string' || !credential.test(payload.u) ||
      typeof payload.p !== 'string' || !credential.test(payload.p) ||
      typeof payload.f !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(payload.f) ||
      !Array.isArray(payload.c) || payload.c.length > (online ? 16 : 3)) {
    throw new Error('Invalid pairing data.');
  }

  const fp = b64ToHexFingerprint(payload.f);
  const setup = payload.t === 'o' ? 'actpass' : 'active';
  const candLines = payload.c.map((entry, idx) => {
    if (typeof entry !== 'string') throw new Error('Invalid candidate.');
    const kind = online ? entry.split(' ', 1)[0] : 'host';
    if (online) entry = entry.slice(kind.length + 1);
    if (!['host', 'srflx', 'relay'].includes(kind) || !/^[A-Za-z0-9.:-]+:[0-9]{1,5}$/.test(entry)) {
      throw new Error('Invalid Wi-Fi address.');
    }
    const lastColon = entry.lastIndexOf(':');
    const host = entry.slice(0, lastColon);
    const port = entry.slice(lastColon + 1);
    if (Number(port) < 1 || Number(port) > 65535) throw new Error('Invalid Wi-Fi port.');
    const priority = kind === 'host' ? 2122260223 : kind === 'srflx' ? 1686052607 : 16777215;
    const related = kind === 'host' ? '' : ' raddr 0.0.0.0 rport 0';
    return `a=candidate:${idx + 1} 1 udp ${priority - idx} ${host} ${port} typ ${kind}${related}`;
  });

  const lines = [
    'v=0',
    'o=- 1000 2 IN IP4 127.0.0.1',
    's=-',
    't=0 0',
    'a=group:BUNDLE 0',
    'a=msid-semantic: WMS',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',
    `a=ice-ufrag:${payload.u}`,
    `a=ice-pwd:${payload.p}`,
    'a=ice-options:trickle',
    `a=fingerprint:sha-256 ${fp}`,
    `a=setup:${setup}`,
    'a=mid:0',
    'a=sctp-port:5000',
    'a=max-message-size:262144',
    ...candLines,
    '',
  ];

  return {
    type: payload.t === 'o' ? 'offer' : 'answer',
    sdp: lines.join('\r\n'),
  };
}

async function waitForIceGathering(pc: RTCPeerConnection, timeoutMs = 1800): Promise<void> {
  if (pc.iceGatheringState === 'complete') return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', onState);
      resolve();
    }, timeoutMs);
    const onState = () => {
      if (pc.iceGatheringState === 'complete') {
        clearTimeout(timer);
        pc.removeEventListener('icegatheringstatechange', onState);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', onState);
  });
}

function sendRaceData(dc: RTCDataChannel, payload: string | ArrayBuffer | null): void {
  // The browser exposes separate send overloads for strings and binary packets.
  if (typeof payload === 'string') dc.send(payload);
  else if (payload) dc.send(payload);
}

interface HostPeerSlot extends RacePeer {
  peerId: string;
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  steering?: RTCDataChannel;
  controls?: RemoteControls;
  connected: boolean;
}

/**
 * Authoritative 60Hz game engine that runs directly inside a phone browser!
 * Powers both offline solo play AND phone-to-phone local Wi-Fi multiplayer
 * over WebRTC data channels, directly where possible and via TURN when needed.
 */
export class PhoneHostEngine {
  readonly hostPlayerId = 'phone_host';
  readonly state: GameState;
  private readonly ctx: SimContext;
  private readonly inputs = new Map<string, PlayerInput>();
  private readonly peers = new Map<string, HostPeerSlot>();
  // Each phone needs its own offer, even when several use the same room code.
  private readonly pending = new Map<string, HostPeerSlot>();
  private tickHandle: ReturnType<typeof setInterval> | null = null;
  private botCounter = 0;
  private peerCounter = 0;
  private readonly stream: RaceStream;
  private readonly batchEvents: GameEvent[] = [];
  private onLocalUpdate: (state: GameState, newEvents: GameEvent[]) => void;
  private onPeerCountChange?: (count: number) => void;

  constructor(opts: {
    hostName: string;
    hostColor: string;
    hostClass?: CarClassId;
    hostCosmetics?: Partial<CosmeticLoadout>;
    config: RoomConfig;
    onLocalUpdate: (state: GameState, newEvents: GameEvent[]) => void;
    onPeerCountChange?: (count: number) => void;
  }) {
    this.ctx = createSimContext(Date.now() >>> 0);
    this.state = createInitialGameState('WIFI', this.hostPlayerId, opts.config, this.ctx);
    this.stream = new RaceStream(this.state, this.inputs, this.ctx);
    this.onLocalUpdate = opts.onLocalUpdate;
    this.onPeerCountChange = opts.onPeerCountChange;

    const track = TRACKS[opts.config.trackId];
    this.state.cars.push(
      createCarState({
        id: this.hostPlayerId,
        name: opts.hostName.trim().slice(0, 14).toUpperCase() || 'HOST',
        color: opts.hostColor,
        carClass: opts.hostClass ?? 'balanced',
        cosmetics: opts.hostCosmetics,
        isBot: false,
        slotIndex: 0,
        track,
      })
    );
    this.syncBots();
  }

  get connectedPeerCount(): number {
    let n = 0;
    for (const p of this.peers.values()) {
      if (p.connected) n += 1;
    }
    return n;
  }

  startLoop(): void {
    if (this.tickHandle) return;
    this.tickHandle = setInterval(() => this.tick(), Math.round(1000 / TICK_RATE));
  }

  stop(): void {
    if (this.tickHandle) {
      clearInterval(this.tickHandle);
      this.tickHandle = null;
    }
    for (const key of this.pending.keys()) this.cancelInvite(key);
    for (const slot of this.peers.values()) {
      slot.dc?.close();
      slot.pc.close();
    }
    this.peers.clear();
  }

  setHostInput(input: PlayerInput): void {
    this.inputs.set(this.hostPlayerId, input);
  }

  updateConfig(partial: Partial<RoomConfig>): void {
    if (this.state.phase !== 'lobby' && this.state.phase !== 'finished') return;
    if (partial.mode && GAME_MODES[partial.mode]) {
      this.state.config.mode = partial.mode;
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
    if (typeof partial.botCount === 'number') {
      this.state.config.botCount = clamp(Math.round(partial.botCount), 0, MAX_PLAYERS - 1);
    }
    if (typeof partial.laps === 'number') {
      this.state.config.laps = clamp(Math.round(partial.laps), 1, 10);
    }
    this.syncBots();
    this.broadcastSnapshot();
  }

  startMatch(): void {
    this.syncBots();
    const start = { ...this.ctx };
    resetCarsForMatch(this.state, this.ctx);
    this.startLoop();
    this.broadcastSnapshot(start);
  }

  returnToLobby(): void {
    this.syncBots();
    returnStateToLobby(this.state, this.ctx);
    this.broadcastSnapshot();
  }

  toggleReady(playerId: string): void {
    if (this.state.phase !== 'lobby') return;
    const car = this.state.cars.find((c) => c.id === playerId && !c.isBot);
    if (!car) return;
    car.ready = !car.ready;
    this.broadcastSnapshot('ready');
  }

  updatePlayer(
    playerId: string,
    partial: { name?: string; color?: string; carClass?: CarClassId; cosmetics?: Partial<CosmeticLoadout> }
  ): void {
    if (this.state.phase !== 'lobby') return;
    const car = this.state.cars.find((c) => c.id === playerId && !c.isBot);
    if (!car) return;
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
    this.broadcastSnapshot();
  }

  /**
   * Step 1 (Host Phone): Create a local-Wi-Fi-only WebRTC Offer code to display as QR / share.
   */
  async createInviteCode(key = 'qr', online?: OnlineInvite): Promise<string> {
    this.cancelInvite(key);
    if (this.peers.size + this.pending.size >= MAX_PLAYERS - 1) {
      throw new Error('Lobby full. A maximum of six phones can race.');
    }

    const peerId = `p2p_${++this.peerCounter}`;
    const pc = new RTCPeerConnection(iceConfig(online));
    // Lobby joins, player changes and start commands must arrive reliably.
    const dc = pc.createDataChannel('supcar');
    dc.binaryType = 'arraybuffer';
    const slot: HostPeerSlot = { peerId, pc, dc, connected: false };
    this.pending.set(key, slot);

    dc.addEventListener('open', () => {
      if (this.pending.get(key) !== slot) return;
      this.pending.delete(key);
      slot.connected = true;
      this.peers.set(peerId, slot);
      online?.onOpen?.(pc);
      this.onPeerCountChange?.(this.connectedPeerCount);
      this.sendToPeer(slot, { type: 'welcome', playerId: peerId });
    });

    dc.addEventListener('message', (ev) => {
      if (!slot.connected) return;
      try {
        const msg: ClientMessage = ev.data instanceof ArrayBuffer
          ? { type: 'input', input: decodeInput(new DataView(ev.data)) }
          : JSON.parse(String(ev.data));
        this.handlePeerMessage(slot, msg);
      } catch {
        // ignore malformed packet
      }
    });

    const cleanup = () => {
      if (this.pending.get(key) === slot) this.pending.delete(key);
      if (!this.peers.delete(peerId)) return;
      slot.connected = false;
      this.removePeerCar(peerId);
      this.onPeerCountChange?.(this.connectedPeerCount);
    };
    dc.addEventListener('close', cleanup);
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        cleanup();
      }
    });

    try {
      await pc.setLocalDescription(await pc.createOffer());
      await waitForIceGathering(pc, online?.relay ? 4000 : 1800);
      if (!pc.localDescription?.sdp || this.pending.get(key) !== slot) {
        throw new Error('Could not gather local Wi-Fi connection info.');
      }
      return packSdpSignal('offer', pc.localDescription.sdp, !!online);
    } catch (error) {
      if (this.pending.get(key) === slot) this.cancelInvite(key);
      throw error;
    }
  }

  cancelInvite(key = 'qr'): void {
    const slot = this.pending.get(key);
    this.pending.delete(key);
    slot?.pc.close();
  }

  /**
   * Step 3 (Host Phone): Accept the Guest Phone's Answer code to finish direct Wi-Fi pairing.
   */
  async acceptAnswerCode(answerCode: string, key = 'qr'): Promise<void> {
    const slot = this.pending.get(key);
    if (!slot) {
      throw new Error('Generate an invite code first before scanning a reply.');
    }
    const { type, sdp } = unpackSdpSignal(answerCode);
    if (type !== 'answer') {
      throw new Error('That looks like an invite code, not a guest reply code.');
    }
    await slot.pc.setRemoteDescription({ type: 'answer', sdp });
  }

  private openSteeringChannel(slot: HostPeerSlot): void {
    if (slot.steering) return;
    try {
      const channel = slot.pc.createDataChannel(STEERING_CHANNEL, { ordered: false, maxRetransmits: 0 });
      slot.steering = channel;
      channel.binaryType = 'arraybuffer';
      channel.addEventListener('message', (ev) => {
        if (!slot.connected || !(ev.data instanceof ArrayBuffer)) return;
        try {
          slot.controls?.receive(decodeInput(new DataView(ev.data)), 'steering');
        } catch {
          // Never accept commands or malformed input on this channel.
        }
      });
    } catch {
      // Guests use the reliable channel until a steering channel opens.
    }
  }

  private handlePeerMessage(slot: HostPeerSlot, msg: ClientMessage): void {
    if (msg.type === 'join_room' || msg.type === 'join_quick') {
      slot.compact = msg.stream === RACE_STREAM;
      if (slot.compact && msg.type === 'join_room' && msg.steeringChannel) {
        slot.controls ??= new RemoteControls();
        this.openSteeringChannel(slot);
      }
      this.addPeerCar(slot.peerId, msg.name, msg.color, msg.carClass, msg.cosmetics);
      slot.joining = true;
      this.broadcastSnapshot();
    } else if (msg.type === 'resync' && slot.compact) {
      if (this.state.phase === 'finished') this.sendToPeer(slot, { type: 'state', state: this.state });
      else slot.needsSync = true;
    } else if (msg.type === 'input' && msg.input) {
      const input = {
        seq: msg.input.seq,
        steer: clamp(msg.input.steer, -1, 1),
        throttle: clamp(msg.input.throttle, -1, 1),
        fire: Boolean(msg.input.fire),
        boost: Boolean(msg.input.boost),
        horn: Boolean(msg.input.horn),
      };
      if (slot.controls) slot.controls.receive(input, 'reliable');
      else this.inputs.set(slot.peerId, input);
    } else if (msg.type === 'toggle_ready') {
      this.toggleReady(slot.peerId);
    } else if (msg.type === 'update_player') {
      this.updatePlayer(slot.peerId, {
        name: msg.name,
        color: msg.color,
        carClass: msg.carClass,
        cosmetics: msg.cosmetics,
      });
    } else if (msg.type === 'return_to_lobby') {
      this.returnToLobby();
    } else if (msg.type === 'rematch' && this.state.phase === 'finished') {
      this.startMatch();
    } else if (msg.type === 'ping') {
      this.sendToPeer(slot, { type: 'pong', t: msg.t, serverTime: Date.now() });
    }
  }

  private addPeerCar(
    peerId: string,
    name: string,
    color: string,
    carClass?: CarClassId,
    cosmetics?: Partial<CosmeticLoadout>
  ): void {
    const existing = this.state.cars.find((c) => c.id === peerId);
    if (existing) return;

    if (this.state.cars.length >= MAX_PLAYERS) {
      const botIdx = this.state.cars.findIndex((c) => c.isBot);
      if (botIdx >= 0) {
        const [removed] = this.state.cars.splice(botIdx, 1);
        this.inputs.delete(removed.id);
      }
    }

    const track = TRACKS[this.state.config.trackId];
    const car = createCarState({
      id: peerId,
      name: name.trim().slice(0, 14).toUpperCase() || 'PHONE',
      color: this.pickUniqueColor(color),
      carClass: carClass ?? 'balanced',
      cosmetics,
      isBot: false,
      slotIndex: this.state.cars.length,
      track,
    });
    if (this.state.phase === 'racing') {
      car.shieldTimer = SPAWN_SHIELD_TIME;
    }
    this.state.cars.push(car);
    this.syncBots();
  }

  private removePeerCar(peerId: string): void {
    this.inputs.delete(peerId);
    const idx = this.state.cars.findIndex((c) => c.id === peerId);
    if (idx >= 0) {
      this.state.cars.splice(idx, 1);
      this.syncBots();
      this.broadcastSnapshot();
    }
  }

  private tick(): void {
    if (this.state.phase === 'lobby' || this.state.phase === 'finished') return;
    if (!this.peers.size) {
      // No network work or control quantization for a solo race.
      for (const car of this.state.cars) {
        if (car.isBot) this.inputs.set(car.id, computeBotInput(this.state, car, DT));
      }
      stepSimulation(this.state, this.inputs, this.ctx, DT);
      this.onLocalUpdate(this.state, this.state.events.splice(0));
      return;
    }

    for (const slot of this.peers.values()) {
      const input = slot.controls?.take();
      if (input) this.inputs.set(slot.peerId, input);
    }
    const packet = this.stream.step();
    const events = this.state.events.splice(0);
    this.onLocalUpdate(this.state, events);
    this.batchEvents.push(...events);
    if (!packet) return;
    // Legacy peers and guests needing recovery also see the events between updates.
    this.state.events = this.batchEvents;
    const deliver = this.stream.delivery(packet);
    for (const slot of this.peers.values()) {
      if (slot.dc?.readyState !== 'open' || slot.compact === undefined) continue;
      sendRaceData(slot.dc, deliver(slot, slot.dc.bufferedAmount));
    }
    this.batchEvents.length = 0;
    this.state.events = [];
  }

  private broadcastSnapshot(change?: 'ready' | SimContext): void {
    const events = this.state.events.splice(0);
    this.onLocalUpdate(this.state, events);
    this.state.events = this.batchEvents.concat(events);
    const announce = this.stream.announcement(change);
    for (const slot of this.peers.values()) {
      if (slot.dc?.readyState !== 'open' || slot.compact === undefined) continue;
      sendRaceData(slot.dc, announce(slot, slot.peerId));
    }
    this.batchEvents.length = 0;
    this.state.events = [];
  }

  private sendToPeer(slot: HostPeerSlot, msg: ServerMessage): void {
    if (slot.dc && slot.dc.readyState === 'open') {
      slot.dc.send(JSON.stringify(msg));
    }
  }

  private syncBots(): void {
    const humanCount = this.state.cars.filter((c) => !c.isBot).length;
    const desiredBots = clamp(this.state.config.botCount, 0, MAX_PLAYERS - humanCount);
    const bots = this.state.cars.filter((c) => c.isBot);

    while (bots.length > desiredBots) {
      const rem = bots.pop()!;
      const idx = this.state.cars.findIndex((c) => c.id === rem.id);
      if (idx >= 0) this.state.cars.splice(idx, 1);
      this.inputs.delete(rem.id);
    }

    const track = TRACKS[this.state.config.trackId];
    while (bots.length < desiredBots) {
      const botId = `bot_${++this.botCounter}`;
      const used = new Set(this.state.cars.map((c) => c.name));
      const botName = BOT_NAMES.find((n) => !used.has(n)) ?? `BOT ${this.botCounter}`;
      const botCar: CarState = createCarState({
        id: botId,
        name: botName,
        color: this.pickUniqueColor(),
        carClass: P2P_BOT_CLASSES[(this.botCounter - 1) % P2P_BOT_CLASSES.length],
        isBot: true,
        slotIndex: this.state.cars.length,
        track,
      });
      this.state.cars.push(botCar);
      bots.push(botCar);
    }
  }

  private pickUniqueColor(preferred?: string): string {
    const used = new Set(this.state.cars.map((c) => c.color.toLowerCase()));
    if (preferred && /^#[0-9a-f]{6}$/i.test(preferred) && !used.has(preferred.toLowerCase())) {
      return preferred;
    }
    for (const c of CAR_PALETTE) {
      if (!used.has(c.toLowerCase())) return c;
    }
    return preferred ?? CAR_PALETTE[0];
  }
}

/**
 * Step 2 (Guest Phone): Accepts Host Phone's invite code, returns a short Answer code
 * to show back to the Host Phone, and connects straight over local Wi-Fi WebRTC DataChannel.
 */
export class PhoneGuestPeer {
  private pc?: RTCPeerConnection;
  private readonly reader = new RaceReader(() => this.send({ type: 'resync' }));
  private dc: RTCDataChannel | null = null;
  private steering?: RTCDataChannel;
  private readonly schedule = new InputSchedule();
  private onMessage: (msg: ServerMessage) => void;
  private onOpen: () => void;
  private onClose: () => void;

  constructor(opts: {
    onMessage: (msg: ServerMessage) => void;
    onOpen: () => void;
    onClose: () => void;
  }) {
    this.onMessage = opts.onMessage;
    this.onOpen = opts.onOpen;
    this.onClose = opts.onClose;
  }

  private connect(online?: OnlineInvite) {
    this.close();
    const pc = this.pc = new RTCPeerConnection(iceConfig(online));
    pc.addEventListener('datachannel', (ev) => {
      if (this.pc !== pc) return;
      if (ev.channel.label === STEERING_CHANNEL) {
        this.steering = ev.channel;
        return;
      }
      if (ev.channel.label !== 'supcar') return;
      this.dc = ev.channel;
      this.dc.binaryType = 'arraybuffer';
      this.dc.addEventListener('open', () => {
        if (this.pc === pc) this.onOpen();
      });
      this.dc.addEventListener('close', () => {
        if (this.pc === pc) this.onClose();
      });
      this.dc.addEventListener('message', (msgEv) => {
        if (this.pc !== pc) return;
        try {
          const message = this.reader.receive(msgEv.data);
          if (message?.type === 'state' && (message.state.phase === 'lobby' || message.state.phase === 'finished')) {
            this.schedule.reset();
          }
          if (message) this.onMessage(message);
        } catch {
          // ignore
        }
      });
    });

    pc.addEventListener('connectionstatechange', () => {
      // During the first online attempt the host can still offer a relay.
      if (this.pc !== pc || (online && !online.relay && !this.dc)) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this.onClose();
    });
    return pc;
  }

  async acceptInviteAndCreateAnswer(inviteCode: string, online?: OnlineInvite): Promise<string> {
    const { type, sdp } = unpackSdpSignal(inviteCode);
    if (type !== 'offer') {
      throw new Error('Expected a Host invite code.');
    }
    const pc = this.connect(online);
    await pc.setRemoteDescription({ type: 'offer', sdp });
    await pc.setLocalDescription(await pc.createAnswer());
    await waitForIceGathering(pc, online?.relay ? 4000 : 1800);
    if (!pc.localDescription?.sdp || this.pc !== pc) throw new Error('Could not generate a reply.');
    return packSdpSignal('answer', pc.localDescription.sdp, !!online);
  }

  send(msg: ClientMessage): void {
    if (this.dc && this.dc.readyState === 'open') {
      if (msg.type === 'input') {
        const route = this.schedule.next(msg.input, performance.now());
        if (!route) return;
        if (!this.reader.compact) this.dc.send(JSON.stringify(msg));
        else if (route === 'steering' && this.steering?.readyState === 'open') {
          this.steering.send(encodeInput(msg.input));
        } else this.dc.send(encodeInput(msg.input));
      } else if (msg.type === 'join_room') {
        this.dc.send(JSON.stringify({ ...msg, stream: RACE_STREAM, steeringChannel: true }));
      } else this.dc.send(JSON.stringify(msg));
    }
  }

  close(): void {
    const pc = this.pc;
    this.pc = undefined;
    this.schedule.reset();
    this.steering?.close();
    this.steering = undefined;
    this.dc?.close();
    this.dc = null;
    pc?.close();
  }
}
