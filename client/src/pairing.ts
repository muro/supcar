import type { PhoneHostEngine, PhoneGuestPeer } from './p2p.js';

export const PHONE_CODE = /^[A-HJ-NP-Z2-9]{6}$/;
const phoneTimeout = 20_000;

function connect(code?: string): WebSocket {
  const url = new URL('./api/pair', window.location.href);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return new WebSocket(url, code ? 'supcar-' + code : 'supcar');
}

// The lobby has one code, but WebRTC requires a separate offer for each guest.
export function hostPairing(host: PhoneHostEngine, showCode: (code: string | null) => void) {
  const socket = connect();
  const pending = new Map<string, ReturnType<typeof setTimeout>>();
  const opening = setTimeout(() => socket.close(), 8000);

  function cancel(id: string) {
    clearTimeout(pending.get(id));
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
      return;
    }
    const id: string = msg.id;
    try {
      if (msg.type === 'join') {
        pending.set(id, setTimeout(() => cancel(id), phoneTimeout));
        const signal = await host.createInviteCode(id);
        if (pending.has(id)) socket.send(JSON.stringify({ type: 'offer', id, signal }));
      } else if (msg.type === 'answer' && pending.has(id)) {
        await host.acceptAnswerCode(msg.signal, id);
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

export function guestPairing(code: string, guest: PhoneGuestPeer, onError: (message: string) => void) {
  const socket = connect(code);
  const timer = setTimeout(() => fail('Could not reach the host. Check that all phones are on the same Wi-Fi.'), phoneTimeout);
  function close() {
    clearTimeout(timer);
    socket.onmessage = socket.onclose = null;
    socket.close();
  }
  function fail(message: string) {
    close();
    onError(message);
  }
  socket.onclose = event => fail(event.code === 4003
    ? 'The lobby is full or the host is unavailable.'
    : 'Code unavailable. Check the code, internet connection and host lobby.');
  socket.onmessage = async event => {
    try {
      const msg = JSON.parse(event.data);
      if (msg.type !== 'offer') return;
      const signal = await guest.acceptInviteAndCreateAnswer(msg.signal);
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'answer', signal }));
    } catch {
      fail('Pairing failed. Check your Wi-Fi and try again.');
    }
  };
  return close;
}
