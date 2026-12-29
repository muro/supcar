import { NoLocalAddressError, type PhoneHostEngine, type PhoneGuestPeer } from './p2p.js';
import { selectedRoute } from './ice.js';
import { INTERNET_PLAY } from '../../pairing/mode.js';
import type { GameModeId, RoomSummary, TrackId } from '@supcar/shared';

export const PHONE_CODE = /^[A-HJ-NP-Z2-9]{6}$/;
export interface PhoneLobbyInfo {
  hostName: string;
  mode: GameModeId;
  trackId: TrackId;
  humanCount: number;
  totalCars: number;
}
export type HostPairingHandle = ((interrupted?: boolean) => void) & {
  updateLobby: (info: PhoneLobbyInfo) => void;
};
const phoneTimeout = 35_000;
const directWindow = 4500;
const finishWindow = 8000;
const codeLost = 'The host’s lobby code disconnected. Ask the host to check the code or use Offline QR. Keep both phones in the game.';
type Timer = ReturnType<typeof setTimeout>;

// Query only. Browsers that don't report this permission can still pair.
export async function watchLocalNetworkAccess(update: (blocked: boolean) => void) {
  if (!navigator.permissions?.query) return;
  for (const name of ['local-network', 'local-network-access']) {
    try {
      const access = await navigator.permissions.query({ name: name as PermissionName });
      const refresh = () => update(access.state === 'denied');
      access.addEventListener('change', refresh);
      refresh();
      return;
    } catch {
      // Older Chrome releases used one permission for local and loopback.
    }
  }
}

function connect(code?: string): WebSocket {
  const url = new URL('./api/pair', window.location.href);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const protocol = INTERNET_PLAY ? 'supcar2' : 'supcar';
  return new WebSocket(url, code ? protocol + '-' + code : protocol);
}

export async function fetchPhoneLobbies(): Promise<RoomSummary[] | null> {
  try {
    const url = new URL('./api/pair/lobbies', window.location.href);
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { lobbies?: unknown };
    if (!Array.isArray(data?.lobbies)) return null;
    return data.lobbies.filter(
      (item): item is RoomSummary =>
        Boolean(item) && typeof item === 'object' &&
        typeof (item as RoomSummary).code === 'string' &&
        PHONE_CODE.test((item as RoomSummary).code),
    );
  } catch {
    return null;
  }
}

// Each guest gets an independent direct attempt and at most one relay retry.
export function hostPairing(
  host: PhoneHostEngine,
  showCode: (code: string | null, problem?: string) => void,
  showStatus: (message: string, alert?: string) => void,
  initialLobby?: PhoneLobbyInfo,
): HostPairingHandle {
  const socket = connect();
  const pending = new Map<string, { timeout: Timer; online: boolean; retry?: Timer; relayed?: boolean; answered?: boolean }>();
  const opening = setTimeout(() => socket.close(), 8000);
  let reference = '';
  let alert = '';
  let announced = false;
  let lobbyPayload = initialLobby ? JSON.stringify({ type: 'lobby', ...initialLobby }) : '';
  let lastLobbyPayload = '';
  const joins = { direct: 0, relayed: 0, unknown: 0 };
  function status() {
    const counted = ['Direct joins ' + joins.direct, 'Relay joins ' + joins.relayed];
    if (joins.unknown) counted.push('Unknown ' + joins.unknown);
    showStatus([reference, ...counted].filter(Boolean).join(' · '), alert);
  }

  function updateLobby(info?: PhoneLobbyInfo) {
    if (info) lobbyPayload = JSON.stringify({ type: 'lobby', ...info });
    if (!announced || !lobbyPayload || lobbyPayload === lastLobbyPayload || socket.readyState !== WebSocket.OPEN) return;
    lastLobbyPayload = lobbyPayload;
    socket.send(lobbyPayload);
  }

  function cancel(id: string) {
    const link = pending.get(id);
    clearTimeout(link?.timeout);
    clearTimeout(link?.retry);
    pending.delete(id);
    host.cancelInvite(id);
  }

  function close(interrupted = false) {
    clearTimeout(opening);
    socket.onmessage = socket.onclose = null;
    socket.close();
    for (const [id, link] of pending) {
      // The code service has already delivered the answer. Let Wi-Fi finish
      // independently, but always release the invite if it never opens.
      if (interrupted && link.answered && !link.online) {
        clearTimeout(link.timeout);
        link.timeout = setTimeout(() => cancel(id), finishWindow);
      } else cancel(id);
    }
  }

  socket.onclose = event => {
    close(true);
    showCode(null, event.code === 4002
      ? 'This code expired after 10 minutes. Tap New code to invite more players.'
      : 'Lost the lobby code service. Check your internet connection or use Offline QR.');
  };
  socket.onmessage = async event => {
    const msg = JSON.parse(event.data);
    if (msg.type === 'code' && PHONE_CODE.test(msg.code)) {
      clearTimeout(opening);
      announced = true;
      updateLobby();
      showCode(msg.code);
      if (!INTERNET_PLAY) return;
      reference = msg.lobbyId ? 'Usage ID ' + msg.lobbyId : '';
      status();
      return;
    }
    if (INTERNET_PLAY && msg.type === 'budget') {
      alert = msg.unavailable ? 'Relay check unavailable. Direct connections only.'
        : msg.level === 900 ? '900 GB reached. New relay connections paused.'
        : msg.level === 800 ? 'High relay usage. 800 GB reached.'
        : 'Relay usage warning. 500 GB reached.';
      status();
      return;
    }
    const id: string = msg.id;
    try {
      if (msg.type === 'join' || (INTERNET_PLAY && msg.type === 'relay')) {
        if (msg.type === 'join') {
          pending.set(id, { online: INTERNET_PLAY && msg.online, timeout: setTimeout(() => cancel(id), phoneTimeout) });
        }
        const link = pending.get(id);
        if (!link) return;
        link.relayed = msg.type === 'relay';
        const signal = await host.createInviteCode(id, link.online ? {
          relay: msg.server,
          onOpen: async pc => {
            cancel(id);
            const route = await selectedRoute(pc);
            if (socket.readyState === WebSocket.OPEN) {
              joins[route]++;
              status();
              socket.send(JSON.stringify({ type: 'link', id, route }));
            }
          },
        } : undefined);
        if (pending.has(id)) socket.send(JSON.stringify({ type: 'offer', id, signal }));
      } else if (msg.type === 'answer' && pending.has(id)) {
        const link = pending.get(id)!;
        link.answered = true;
        await host.acceptAnswerCode(msg.signal, id);
        if (link.online && !link.relayed && pending.has(id)) {
          link.retry = setTimeout(() => {
            if (pending.has(id) && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'relay', id }));
          }, directWindow);
        }
      } else if (msg.type === 'left') {
        cancel(id);
      }
    } catch {
      if (pending.has(id) && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'reject', id }));
      }
      cancel(id);
    }
  };
  return Object.assign(close, { updateLobby });
}

export function guestPairing(code: string, guest: PhoneGuestPeer, onError: (message: string) => void, showStatus: (message: string) => void) {
  const socket = connect(code);
  let relay: RTCIceServer | undefined;
  let receivedOffer = false;
  let sentLocalReply = false;
  let finishing: Timer | undefined;
  showStatus('Checking the lobby code…');
  const timer = setTimeout(() => {
    if (guest.connected) return fail('Connected, but the player list never arrived. Keep the game open on both phones and rejoin.');
    if (!receivedOffer) return fail('The host did not respond. Ask them to keep the lobby open and share the current code.');
    fail(INTERNET_PLAY
      ? 'Could not reach the host. Check the connection and try again.'
      : 'Code accepted, but the phones could not connect. Use the same Wi-Fi and avoid guest networks.');
  }, phoneTimeout);
  function close() {
    clearTimeout(timer);
    clearTimeout(finishing);
    socket.onmessage = socket.onclose = null;
    socket.close();
  }
  function fail(message: string) {
    close();
    onError(message);
  }
  socket.onclose = event => {
    // Starting the race closes the lobby code before a slow guest may receive
    // the roster. Keep the game channel and its join timeout until room_joined.
    if (guest.connected) return;
    if (sentLocalReply && [4001, 4002, 1006, 1000].includes(event.code)) {
      showStatus('The lobby code disconnected. Finishing the Wi-Fi connection…');
      finishing = setTimeout(() => {
        if (!guest.connected) fail(event.code === 4002 ? 'This code expired. Ask the host to tap New code.' : codeLost);
      }, finishWindow);
      return;
    }
    switch (event.code) {
      case 4000: return fail('The pairing details were invalid. Reload the game on both phones and try a fresh code.');
      case 4001: return fail(codeLost);
      case 4002: return fail('This code expired after 10 minutes. Ask the host to tap New code.');
      case 4003: return fail('The host could not accept you. The lobby may be full (6 players including the host).');
      case 4004: return fail('Direct connection failed and the relay is unavailable. Try the same Wi-Fi.');
      default: return fail(receivedOffer
        ? 'Lost contact during pairing. Keep both phones online and try again.'
        : 'Code unavailable. Check the current code and internet access on both phones, or use Offline QR.');
    }
  };
  socket.onmessage = async event => {
    try {
      const msg = JSON.parse(event.data);
      if (INTERNET_PLAY && msg.type === 'relay') {
        relay = msg.server;
        showStatus('Trying the internet relay…');
        return;
      }
      if (msg.type !== 'offer') return;
      receivedOffer = true;
      const online = msg.signal.startsWith('SC2.');
      if (online && !INTERNET_PLAY) return fail('Ask the host to start a new lobby on the same Wi-Fi.');
      if (!relay) showStatus(online ? 'Host found. Connecting…' : 'Code accepted. Connecting directly over Wi-Fi…');
      const signal = await guest.acceptInviteAndCreateAnswer(msg.signal, online ? { relay } : undefined, 'code');
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'answer', signal }));
        sentLocalReply = !online;
      }
    } catch (error) {
      if (socket.onmessage === null) return; // The player cancelled while gathering addresses.
      if (error instanceof NoLocalAddressError) return fail(error.message);
      if (error instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(error.name)) {
        return fail('The browser blocked the connection. Check local network permissions for this site and try again.');
      }
      fail('Could not use the host’s invite. Reload the game on both phones and try a fresh code.');
    }
  };
  return close;
}
