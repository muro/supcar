import type { PhoneHostEngine, PhoneGuestPeer } from './p2p.js';
import { selectedRoute } from './ice.js';
import { INTERNET_PLAY } from '../../pairing/mode.js';

export const PHONE_CODE = /^[A-HJ-NP-Z2-9]{6}$/;
const phoneTimeout = 35_000;
const directWindow = 4500;
type Timer = ReturnType<typeof setTimeout>;

function connect(code?: string): WebSocket {
  const url = new URL('./api/pair', window.location.href);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const protocol = INTERNET_PLAY ? 'supcar2' : 'supcar';
  return new WebSocket(url, code ? protocol + '-' + code : protocol);
}

// Each guest gets an independent direct attempt and at most one relay retry.
export function hostPairing(host: PhoneHostEngine, showCode: (code: string | null) => void, showStatus: (message: string, alert?: string) => void) {
  const socket = connect();
  const pending = new Map<string, { timeout: Timer; online: boolean; retry?: Timer; relayed?: boolean }>();
  const opening = setTimeout(() => socket.close(), 8000);
  let reference = '';
  let alert = '';
  const joins = { direct: 0, relayed: 0, unknown: 0 };
  function status() {
    const counted = ['Direct joins ' + joins.direct, 'Relay joins ' + joins.relayed];
    if (joins.unknown) counted.push('Unknown ' + joins.unknown);
    showStatus([reference, ...counted].filter(Boolean).join(' · '), alert);
  }

  function cancel(id: string) {
    const link = pending.get(id);
    clearTimeout(link?.timeout);
    clearTimeout(link?.retry);
    pending.delete(id);
    host.cancelInvite(id);
  }

  function close() {
    clearTimeout(opening);
    socket.onmessage = socket.onclose = null;
    socket.close();
    for (const id of pending.keys()) cancel(id);
  }

  socket.onclose = () => {
    close();
    showCode(null);
  };
  socket.onmessage = async event => {
    const msg = JSON.parse(event.data);
    if (msg.type === 'code' && PHONE_CODE.test(msg.code)) {
      clearTimeout(opening);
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
  return close;
}

export function guestPairing(code: string, guest: PhoneGuestPeer, onError: (message: string) => void, showStatus: (message: string) => void) {
  const socket = connect(code);
  let relay: RTCIceServer | undefined;
  const timer = setTimeout(() => fail(INTERNET_PLAY
    ? 'Could not reach the host. Check the connection and try again.'
    : 'Could not reach the host. Connect to the same Wi-Fi and try again.'), phoneTimeout);
  function close() {
    clearTimeout(timer);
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
    fail(event.code === 4004 ? 'Direct connection failed and the relay is unavailable. Try the same Wi-Fi.'
      : event.code === 4003 ? 'The lobby is full or the host is unavailable.'
      : 'Code unavailable. Check the code, internet connection and host lobby.');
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
      const online = msg.signal.startsWith('SC2.');
      if (online && !INTERNET_PLAY) return fail('Ask the host to start a new lobby on the same Wi-Fi.');
      const signal = await guest.acceptInviteAndCreateAnswer(msg.signal, online ? { relay } : undefined);
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'answer', signal }));
    } catch {
      fail('Pairing failed. Check your connection and try again.');
    }
  };
  return close;
}
