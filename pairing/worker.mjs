// Only WebRTC pairing passes through this service. Race traffic stays on Wi-Fi.
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const lifetime = 10 * 60_000;

export function roomCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), b => alphabet[b % alphabet.length]).join('');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!['/supcar/api/pair', '/api/pair'].includes(url.pathname)) return new Response(null, { status: 404 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket' ||
        request.headers.get('Origin') !== url.origin) return new Response(null, { status: 403 });
    const { success } = await env.ATTEMPTS.limit({ key: request.headers.get('CF-Connecting-IP') || 'local' });
    if (!success) return new Response(null, { status: 429 });

    // The client offers a subprotocol so the code stays out of request URLs.
    const protocol = request.headers.get('Sec-WebSocket-Protocol') || '';
    if (!/^supcar(?:-[A-HJ-NP-Z2-9]{6})?$/.test(protocol)) return new Response(null, { status: 400 });
    const joining = protocol !== 'supcar';
    for (let attempt = 0; attempt < 3; attempt++) {
      const code = joining ? protocol.slice(7) : roomCode();
      const room = env.ROOMS.get(env.ROOMS.idFromName(code));
      const result = await room.fetch('https://internal/' + code, { headers: request.headers });
      if (result.status !== 409 || joining) return result;
    }
    return new Response(null, { status: 503 });
  }
};

function send(socket, message) {
  if (socket?.readyState === 1) socket.send(JSON.stringify(message));
}

// One object per lobby. No names, offers, answers or race state are written to storage.
export class PairRoom {
  constructor(ctx) {
    this.ctx = ctx;
  }

  active(tag) {
    return this.ctx.getWebSockets(tag).find(socket => socket.readyState === 1);
  }

  async fetch(request) {
    const protocol = request.headers.get('Sec-WebSocket-Protocol');
    const hosting = protocol === 'supcar';
    const host = this.active('host');
    if (hosting && this.ctx.getWebSockets().length) return new Response(null, { status: 409 });
    if (!hosting && !host) return new Response(null, { status: 404 });
    if (this.ctx.getWebSockets().length >= 6) return new Response(null, { status: 429 });

    const [client, socket] = Object.values(new WebSocketPair());
    if (hosting) {
      this.ctx.acceptWebSocket(socket, ['host']);
      await this.ctx.storage.setAlarm(Date.now() + lifetime);
      send(socket, { type: 'code', code: new URL(request.url).pathname.slice(1) });
    } else {
      const id = crypto.randomUUID();
      this.ctx.acceptWebSocket(socket, [id]);
      send(host, { type: 'join', id });
    }
    return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': protocol } });
  }

  webSocketMessage(socket, data) {
    const [id] = this.ctx.getTags(socket);
    let msg;
    if (typeof data === 'string' && data.length <= 1200) {
      try { msg = JSON.parse(data); } catch { /* reject below */ }
    }
    const valid = typeof msg?.signal === 'string' && /^SC1\.[A-Za-z0-9_-]{1,1024}$/.test(msg.signal);
    if (id === 'host' && typeof msg?.id === 'string' && /^[a-f0-9-]{36}$/.test(msg.id)) {
      const guest = this.active(msg.id);
      if (!guest) return;
      if (msg.type === 'reject') return guest.close(4003, 'Lobby full or unavailable');
      if (msg.type === 'offer' && valid && !guest.deserializeAttachment()) {
        guest.serializeAttachment('offered');
        return send(guest, { type: 'offer', signal: msg.signal });
      }
    } else if (id !== 'host' && msg?.type === 'answer' && valid && socket.deserializeAttachment() === 'offered') {
      socket.serializeAttachment('answered');
      return send(this.active('host'), { type: 'answer', id, signal: msg.signal });
    }
    socket.close(4000, 'Invalid pairing message');
  }

  webSocketClose(socket) {
    const [id] = this.ctx.getTags(socket);
    // A hibernating socket can still be CLOSING until we acknowledge the peer.
    socket.close(1000);
    if (id === 'host') {
      for (const peer of this.ctx.getWebSockets()) {
        if (peer !== socket) peer.close(4001, 'Lobby closed');
      }
    } else {
      send(this.active('host'), { type: 'left', id });
    }
  }

  webSocketError(socket) {
    this.webSocketClose(socket);
  }

  alarm() {
    for (const socket of this.ctx.getWebSockets()) socket.close(4002, 'Code expired');
  }
}
