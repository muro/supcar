import { iceConfig, selectedRemoteEndpoint, type OnlineInvite } from './ice.js';
import { MAX_QR_BYTES } from './qr.js';
import { INTERNET_PLAY } from '../../pairing/mode.js';
import {
  decodeInput, encodeInput, HostedRace, InputSchedule, MAX_PLAYERS, RACE_STREAM, RaceReader, TICK_RATE,
  type CarClassId, type ClientMessage, type CosmeticLoadout, type GameEvent, type GameState,
  type RoomConfig, type ServerMessage,
} from '@supcar/shared';

const STEERING_CHANNEL = 'supcar-steering';
const LOCAL_BODY_LIMIT = 1024; // SC1 body accepted by pairing/worker.mjs
const LEGACY_ADDRESSES = 3;
type InviteTransport = 'qr' | 'code';

export class NoLocalAddressError extends Error {
  constructor() {
    super('Neither phone shared a local address. Check Wi-Fi and local network permissions on both phones, then try again.');
  }
}

export interface CompactSignalPayload {
  t: 'o' | 'a';
  u: string; // ice-ufrag
  p: string; // ice-pwd
  f: string; // base64url of 32-byte sha-256 fingerprint
  passive?: true; // Some browsers let the offerer initiate the secure connection.
  c: string[]; // SC1 has address:port. SC2 prefixes the ICE type.
  extra?: string[]; // Earlier SC1 readers reject more than three entries in c.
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

// A WebRTC host candidate can be a public address, particularly on IPv6.
function isLocalHost(host: string): boolean {
  if (/^[a-z0-9.-]+\.local$/i.test(host) || host === '::1') return true;
  if (/^(?:f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):[0-9a-f:]+$/i.test(host)) return true;
  return /^(?:(?:10|127)\.\d+|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+$/.test(host);
}

// Give each address range a chance before filling the QR with more addresses
// from the same interface. Preserve the browser's order within each group.
function localAddressOrder(entries: Set<string>): string[] {
  const first: string[] = [], rest: string[] = [], loopback: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const host = entry.slice(0, entry.lastIndexOf(':')).toLowerCase();
    if (host === '::1' || host.startsWith('127.')) {
      loopback.push(entry);
      continue;
    }
    const range = host.endsWith('.local') ? 'mdns'
      : host.includes(':') ? host.split(':', 4).join(':') : host.split('.', 3).join('.');
    (seen.has(range) ? rest : first).push(entry);
    seen.add(range);
  }
  return [...first, ...rest, ...loopback];
}

export function packSdpSignal(type: 'offer' | 'answer', sdp: string, online = false, via: InviteTransport = 'qr'): string {
  online = INTERNET_PLAY && online;
  const uMatch = /a=ice-ufrag:([^\r\n]+)/.exec(sdp);
  const pMatch = /a=ice-pwd:([^\r\n]+)/.exec(sdp);
  const fMatch = /a=fingerprint:sha-256\s+([^\r\n]+)/i.exec(sdp);

  if (!uMatch || !pMatch || !fMatch) {
    throw new Error('SDP is missing ICE or DTLS fingerprint parameters.');
  }

  const candidates = new Set<string>();
  const candRegex = /a=candidate:\S+\s+\d+\s+udp\s+\d+\s+(\S+)\s+(\d+)\s+typ\s+(host|srflx|relay)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = candRegex.exec(sdp)) !== null) {
    const host = m[1];
    const port = m[2];
    const kind = m[3].toLowerCase();
    if (!online && (kind !== 'host' || !isLocalHost(host))) continue;
    candidates.add((online ? kind + ' ' : '') + `${host}:${port}`);
    if (online && candidates.size >= 16) break;
  }

  const payload: CompactSignalPayload = {
    t: type === 'offer' ? 'o' : 'a',
    u: uMatch[1].trim(),
    p: pMatch[1].trim(),
    f: hexFingerprintToB64(fMatch[1]),
    passive: type === 'answer' && /^a=setup:passive\s*$/m.test(sdp) ? true : undefined,
    c: online ? [...candidates] : [],
  };

  const encoder = new TextEncoder();
  const encode = () => bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  if (online) return 'SC2.' + encode();

  // A lobby code has more space than a QR. A long name that won't fit
  // shouldn't exclude a shorter Wi-Fi address that follows it.
  const limit = via === 'qr' ? MAX_QR_BYTES - 'SC1.'.length : LOCAL_BODY_LIMIT;
  let body = encode();
  if (body.length > limit) throw new Error('Connection details are too long for this invite.');
  for (const entry of localAddressOrder(candidates)) {
    const list = payload.c.length < LEGACY_ADDRESSES ? payload.c : (payload.extra ??= []);
    list.push(entry);
    const next = encode();
    if (next.length <= limit) body = next;
    else list.pop();
  }
  return 'SC1.' + body;
}

export function formatHostEndpoint(host: string, port: string | number): string {
  return host.includes(':') ? `[${host}]:${port}` : `${host}:${port}`;
}

function orderDisplayEndpoints(raw: { host: string; port: string }[]): string[] {
  const ipv4: string[] = [];
  const ipv6: string[] = [];
  const other: string[] = [];
  const loopback: string[] = [];
  const seen = new Set<string>();
  for (const { host, port } of raw) {
    const formatted = formatHostEndpoint(host, port);
    if (seen.has(formatted)) continue;
    seen.add(formatted);
    const lower = host.toLowerCase();
    if (lower === '::1' || lower.startsWith('127.')) {
      loopback.push(formatted);
    } else if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
      ipv4.push(formatted);
    } else if (host.includes(':')) {
      ipv6.push(formatted);
    } else {
      other.push(formatted);
    }
  }
  const preferred = [...ipv4, ...ipv6, ...other];
  return preferred.length ? preferred : loopback;
}

export function unpackSdpSignal(code: string): { type: 'offer' | 'answer'; sdp: string; endpoints: string[] } {
  const trimmed = code.trim();
  const online = trimmed.startsWith('SC2.');
  if (online && !INTERNET_PLAY) throw new Error('Connect to the same Wi-Fi and use a local invite.');
  const body = online || trimmed.startsWith('SC1.') ? trimmed.slice(4) : trimmed;
  if (body.length > (online ? 4096 : LOCAL_BODY_LIMIT) || !/^[A-Za-z0-9_-]+$/.test(body)) throw new Error('Invalid pairing data.');
  const jsonText = new TextDecoder().decode(base64UrlToBytes(body));
  const payload = JSON.parse(jsonText) as CompactSignalPayload;

  // Only single fields from the other phone may be interpolated into SDP lines.
  const credential = /^[A-Za-z0-9+/_=-]{1,256}$/;
  if ((payload?.t !== 'o' && payload?.t !== 'a') ||
      typeof payload.u !== 'string' || !credential.test(payload.u) ||
      typeof payload.p !== 'string' || !credential.test(payload.p) ||
      typeof payload.f !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(payload.f) ||
      (payload.passive !== undefined && (payload.passive !== true || payload.t !== 'a')) ||
      !Array.isArray(payload.c) || payload.c.length > (online ? 16 : LEGACY_ADDRESSES) ||
      (payload.extra !== undefined && (online || !Array.isArray(payload.extra)))) {
    throw new Error('Invalid pairing data.');
  }

  const fp = b64ToHexFingerprint(payload.f);
  const setup = payload.t === 'o' ? 'actpass' : payload.passive ? 'passive' : 'active';
  const rawEndpoints: { host: string; port: string }[] = [];
  const candLines = payload.c.concat(payload.extra ?? []).map((entry, idx) => {
    if (typeof entry !== 'string') throw new Error('Invalid candidate.');
    const kind = online ? entry.split(' ', 1)[0] : 'host';
    if (online) entry = entry.slice(kind.length + 1);
    if (!['host', 'srflx', 'relay'].includes(kind) || !/^[A-Za-z0-9.:-]+:[0-9]{1,5}$/.test(entry)) {
      throw new Error('Invalid Wi-Fi address.');
    }
    const lastColon = entry.lastIndexOf(':');
    const host = entry.slice(0, lastColon);
    if (!online && !isLocalHost(host)) return '';
    const port = entry.slice(lastColon + 1);
    if (Number(port) < 1 || Number(port) > 65535) throw new Error('Invalid Wi-Fi port.');
    rawEndpoints.push({ host, port });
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
    ...candLines.filter(Boolean),
    '',
  ];

  return {
    type: payload.t === 'o' ? 'offer' : 'answer',
    sdp: lines.join('\r\n'),
    endpoints: orderDisplayEndpoints(rawEndpoints),
  };
}

async function waitForIceGathering(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return;
  await new Promise<void>((resolve) => {
    // Allow a slow Wi-Fi interface as much time as the relay path. Most
    // browsers finish earlier and resolve immediately on the complete event.
    const timer = setTimeout(() => {
      pc.removeEventListener('icegatheringstatechange', onState);
      resolve();
    }, 4000);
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

interface HostPeerSlot {
  peerId: string;
  pc: RTCPeerConnection;
  dc: RTCDataChannel;
  steering?: RTCDataChannel;
  connected: boolean;
}

/**
 * Authoritative 60Hz game engine that runs directly inside a phone browser!
 * Powers both offline solo play AND phone-to-phone local Wi-Fi multiplayer
 * over WebRTC data channels, directly where possible and via TURN when needed.
 */
export class PhoneHostEngine extends HostedRace {
  readonly hostPlayerId = 'phone_host';
  private readonly peers = new Map<string, HostPeerSlot>();
  // Each phone needs its own offer, even when several use the same room code.
  private readonly pending = new Map<string, HostPeerSlot>();
  private tickHandle: ReturnType<typeof setInterval> | null = null;
  private peerCounter = 0;
  private onPeerCountChange?: (count: number) => void;
  private onJoiningChange?: (count: number) => void;

  constructor(opts: {
    hostName: string;
    hostColor: string;
    hostClass?: CarClassId;
    hostCosmetics?: Partial<CosmeticLoadout>;
    config: RoomConfig;
    onLocalUpdate: (state: GameState, newEvents: GameEvent[]) => void;
    onPeerCountChange?: (count: number) => void;
    onJoiningChange?: (count: number) => void;
  }) {
    super('WIFI', 'phone_host', opts.config, opts.onLocalUpdate);
    this.onPeerCountChange = opts.onPeerCountChange;
    this.onJoiningChange = opts.onJoiningChange;
    this.addDriver(this.hostPlayerId, {
      name: opts.hostName.trim() || 'HOST', color: opts.hostColor,
      carClass: opts.hostClass, cosmetics: opts.hostCosmetics,
    });
  }

  get connectedPeerCount(): number {
    return this.peers.size;
  }

  private reportJoining() {
    // Displaying an unused offline QR does not mean a phone is joining.
    const offers = this.pending.size - Number(this.pending.has('qr'));
    const guestsOnGrid = this.humanCount - 1;
    this.onJoiningChange?.(offers + this.peers.size - guestsOnGrid);
  }

  override startMatch(): boolean {
    if (!super.startMatch()) return false;
    this.tickHandle ??= setInterval(() => this.tick(), Math.round(1000 / TICK_RATE));
    return true;
  }

  stop(): void {
    if (this.tickHandle) {
      clearInterval(this.tickHandle);
      this.tickHandle = null;
    }
    for (const key of this.pending.keys()) this.cancelInvite(key);
    for (const slot of this.peers.values()) {
      slot.dc.close();
      slot.pc.close();
    }
    this.peers.clear();
  }

  /**
   * Step 1 (Host Phone): Create a local-Wi-Fi-only WebRTC Offer code to display as QR / share.
   */
  async createInviteCode(key = 'qr', online?: OnlineInvite): Promise<string> {
    this.cancelInvite(key);
    if (this.peers.size >= MAX_PLAYERS - 1) {
      throw new Error('Lobby full. A maximum of six phones can race.');
    }
    // Allow five simultaneous code requests plus the host's offline QR.
    // Offers limit work in progress, but only open channels take seats.
    if (this.pending.size >= MAX_PLAYERS) {
      throw new Error('Too many phones connecting. Try again in a moment.');
    }

    const peerId = `p2p_${++this.peerCounter}`;
    const pc = new RTCPeerConnection(iceConfig(online));
    // Lobby joins, player changes and start commands must arrive reliably.
    const dc = pc.createDataChannel('supcar');
    dc.binaryType = 'arraybuffer';
    const slot: HostPeerSlot = { peerId, pc, dc, connected: false };
    this.pending.set(key, slot);
    this.reportJoining();

    dc.addEventListener('open', () => {
      if (this.pending.get(key) !== slot) return;
      // Two guests can answer offers for the last seat at the same time.
      if (this.peers.size >= MAX_PLAYERS - 1) {
        this.cancelInvite(key);
        return;
      }
      this.pending.delete(key);
      slot.connected = true;
      this.peers.set(peerId, slot);
      this.reportJoining();
      online?.onOpen?.(pc);
      this.onPeerCountChange?.(this.connectedPeerCount);
      dc.send(JSON.stringify({ type: 'welcome', playerId: peerId } satisfies ServerMessage));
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
      if (this.pending.get(key) === slot) {
        this.pending.delete(key);
        this.reportJoining();
      }
      if (!this.peers.delete(peerId)) return;
      slot.connected = false;
      this.removeHuman(peerId);
      this.reportJoining();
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
      await waitForIceGathering(pc);
      if (!pc.localDescription?.sdp || this.pending.get(key) !== slot) {
        throw new Error('Could not gather local Wi-Fi connection info.');
      }
      return packSdpSignal('offer', pc.localDescription.sdp, !!online, key === 'qr' ? 'qr' : 'code');
    } catch (error) {
      if (this.pending.get(key) === slot) this.cancelInvite(key);
      throw error;
    }
  }

  cancelInvite(key = 'qr'): void {
    const slot = this.pending.get(key);
    if (!slot) return;
    this.pending.delete(key);
    slot.pc.close();
    this.reportJoining();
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
          this.setInput(slot.peerId, decodeInput(new DataView(ev.data)), 'steering');
        } catch {
          // Never accept commands or malformed input on this channel.
        }
      });
    } catch {
      // Guests use the reliable channel until a steering channel opens.
    }
  }

  private handlePeerMessage(slot: HostPeerSlot, msg: ClientMessage): void {
    const { dc, peerId } = slot;
    if (msg.type === 'join_room' || msg.type === 'join_quick') {
      const compact = msg.stream === RACE_STREAM;
      const joined = this.addDriver(peerId, msg, {
        get open() { return dc.readyState === 'open'; },
        get bufferedAmount() { return dc.bufferedAmount; },
        send: payload => sendRaceData(dc, payload),
      }, compact);
      if (!joined) return;
      this.reportJoining();
      if (compact && msg.type === 'join_room' && msg.steeringChannel) this.openSteeringChannel(slot);
      this.broadcastState();
    } else if (msg.type === 'ping') {
      if (dc.readyState === 'open') dc.send(JSON.stringify({ type: 'pong', t: msg.t, serverTime: Date.now() }));
    } else {
      this.handleCommand(peerId, msg);
    }
  }
}

type PhoneFailure = 'wifi' | 'setup' | 'handshake' | 'channel';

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
  private onClose: (reason: PhoneFailure) => void;
  private onHostAddress?: (address: string) => void;

  get connected(): boolean {
    return this.dc?.readyState === 'open';
  }

  constructor(opts: {
    onMessage: (msg: ServerMessage) => void;
    onOpen: () => void;
    onClose: (reason: PhoneFailure) => void;
    onHostAddress?: (address: string) => void;
  }) {
    this.onMessage = opts.onMessage;
    this.onOpen = opts.onOpen;
    this.onClose = opts.onClose;
    this.onHostAddress = opts.onHostAddress;
  }

  private connect(online?: OnlineInvite) {
    this.close();
    const pc = this.pc = new RTCPeerConnection(iceConfig(online));
    let reachedHost = false;
    const refreshRemoteEndpoint = () => {
      void selectedRemoteEndpoint(pc).then((endpoint) => {
        if (endpoint && this.pc === pc) this.onHostAddress?.(endpoint);
      });
    };
    const connectionLost = () => {
      if (this.pc !== pc) return;
      const transport = pc.sctp?.transport;
      // Chrome can report a failed peer while ICE still says "disconnected".
      // An ICE disconnect alone is temporary and never calls connectionLost.
      if (pc.iceConnectionState === 'failed' || transport?.iceTransport?.state === 'failed' ||
          (!reachedHost && pc.iceConnectionState === 'disconnected')) return this.onClose('wifi');
      if (this.dc) return this.onClose('channel');
      this.onClose(reachedHost || transport?.state === 'failed' ? 'handshake' : 'setup');
    };
    pc.addEventListener('datachannel', (ev) => {
      if (this.pc !== pc) return;
      if (ev.channel.label === STEERING_CHANNEL) {
        this.steering = ev.channel;
        return;
      }
      if (ev.channel.label !== 'supcar') return;
      this.dc = ev.channel;
      this.dc.binaryType = 'arraybuffer';
      let opened = false;
      const open = () => {
        if (this.pc !== pc || opened) return;
        opened = true;
        refreshRemoteEndpoint();
        this.onOpen();
      };
      this.dc.addEventListener('open', open);
      this.dc.addEventListener('close', connectionLost);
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
      // Some browsers deliver a channel that is already open.
      if (this.dc.readyState === 'open') open();
    });

    const checkConnection = () => {
      if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        if (!reachedHost) {
          reachedHost = true;
          refreshRemoteEndpoint();
        }
      }
      // During the first online attempt the host can still offer a relay.
      if (this.pc !== pc || (online && !online.relay && !this.dc)) return;
      // A temporary disconnect can recover without restarting the join.
      if (pc.iceConnectionState === 'failed' || pc.connectionState === 'failed' || pc.connectionState === 'closed') connectionLost();
    };
    pc.addEventListener('iceconnectionstatechange', checkConnection);
    pc.addEventListener('connectionstatechange', checkConnection);
    return pc;
  }

  async acceptInviteAndCreateAnswer(inviteCode: string, online?: OnlineInvite, via: InviteTransport = 'qr'): Promise<string> {
    const { type, sdp, endpoints } = unpackSdpSignal(inviteCode);
    if (type !== 'offer') {
      throw new Error('Expected a Host invite code.');
    }
    this.onHostAddress?.(endpoints.length ? endpoints.join(', ') : 'no local address shared');
    const pc = this.connect(online);
    await pc.setRemoteDescription({ type: 'offer', sdp });
    await pc.setLocalDescription(await pc.createAnswer());
    await waitForIceGathering(pc);
    if (!pc.localDescription?.sdp || this.pc !== pc) throw new Error('Could not generate a reply.');
    const answer = packSdpSignal('answer', pc.localDescription.sdp, !!online, via);
    // A connection can still start if only one side has a usable address.
    if (!online && !sdp.includes('a=candidate:') && !unpackSdpSignal(answer).sdp.includes('a=candidate:')) {
      this.close();
      throw new NoLocalAddressError();
    }
    return answer;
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
        this.dc.send(JSON.stringify({ ...msg, stream: RACE_STREAM, steeringChannel: msg.steeringChannel ?? true }));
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
