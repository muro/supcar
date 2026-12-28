export { RelayMeter } from './usage.mjs';
import { report, meter } from './usage.mjs';
import { dashboard } from './dashboard.mjs';
import { relay } from './relay.mjs';
import { INTERNET_PLAY } from './mode.ts';

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const lifetime = 10 * 60_000;

export function roomCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), b => alphabet[b % alphabet.length]).join('');
}

export default {
  async scheduled(_, env) { await meter(env, '/refresh'); },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/supcar/api/pair/usage' || url.pathname === '/api/pair/usage') {
      if (request.method !== 'GET') return new Response(null, { status: 405 });
      if (request.headers.get('Accept')?.includes('text/html')) return dashboard();
      return report(request, env);
    }
    if (!['/supcar/api/pair', '/api/pair'].includes(url.pathname)) return new Response(null, { status: 404 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket' ||
        request.headers.get('Origin') !== url.origin) return new Response(null, { status: 403 });
    const { success } = await env.ATTEMPTS.limit({ key: request.headers.get('CF-Connecting-IP') || 'local' });
    if (!success) return new Response(null, { status: 429 });

    // The client offers a subprotocol so the code stays out of request URLs.
    const protocol = request.headers.get('Sec-WebSocket-Protocol') || '';
    if (!/^supcar2?(?:-[A-HJ-NP-Z2-9]{6})?$/.test(protocol)) return new Response(null, { status: 400 });
    const joining = protocol.includes('-');
    for (let attempt = 0; attempt < 3; attempt++) {
      const code = joining ? protocol.slice(-6) : roomCode();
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
  constructor(ctx, env) {
    this.env = env;
    this.ctx = ctx;
  }

  active(tag) {
    return this.ctx.getWebSockets(tag).find(socket => socket.readyState === 1);
  }

  async fetch(request) {
    const protocol = request.headers.get('Sec-WebSocket-Protocol');
    const hosting = !protocol.includes('-');
    // Older clients can still join via the original Wi-Fi protocol.
    const online = INTERNET_PLAY && protocol.startsWith('supcar2');
    const host = this.active('host');
    if (hosting && this.ctx.getWebSockets().length) return new Response(null, { status: 409 });
    if (!hosting && !host) return new Response(null, { status: 404 });
    if (this.ctx.getWebSockets().length >= 6) return new Response(null, { status: 429 });

    const [client, socket] = Object.values(new WebSocketPair());
    if (hosting) {
      this.ctx.acceptWebSocket(socket, ['host']);
      const lobbyId = crypto.randomUUID().replaceAll('-', '');
      socket.serializeAttachment({ online, lobbyId, answered: {}, issued: 0 });
      await this.ctx.storage.setAlarm(Date.now() + lifetime);
      send(socket, { type: 'code', code: new URL(request.url).pathname.slice(1), lobbyId: lobbyId.slice(0, 8) });
      if (online) this.ctx.waitUntil(this.warnHost(socket));
    } else {
      const id = crypto.randomUUID();
      const v2 = online && host.deserializeAttachment()?.online;
      const ip = request.headers.get('CF-Connecting-IP') || 'local';
      const limiter = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip));
      this.ctx.acceptWebSocket(socket, [id, v2 ? 'v2' : 'v1', new Uint8Array(limiter).join('.')]);
      send(host, { type: 'join', id, online: !!v2 });
    }
    return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': protocol } });
  }

  async warnHost(host) {
    try {
      const status = await (await meter(this.env, '/check')).json();
      if (status.level || status.unavailable) send(host, { type: 'budget', ...status });
    } catch { /* Direct play works even when analytics are unavailable. */ }
  }

  async retry(host, guest, id, info) {
    const [, protocol, limiter] = this.ctx.getTags(guest);
    if (!INTERNET_PLAY || protocol !== 'v2' || !info?.answered[id] || Date.now() - info.answered[id] < 3000 ||
        info.issued >= 12 || guest.deserializeAttachment() !== 'answered') {
      return guest.close(4004, 'Relay unavailable');
    }
    info.issued++;
    host.serializeAttachment(info);
    guest.serializeAttachment('retry');
    try {
      const result = await relay(this.env, info.lobbyId, limiter);
      if (guest.readyState !== 1 || host.readyState !== 1) return;
      if (result?.status?.level || result?.status?.unavailable) send(host, { type: 'budget', ...result.status });
      if (!result?.host || !result.guest) return guest.close(4004, 'Relay unavailable');
      send(guest, { type: 'relay', server: result.guest });
      send(host, { type: 'relay', id, server: result.host });
    } catch {
      guest.close(4004, 'Relay unavailable');
    }
  }

  webSocketMessage(socket, data) {
    const [id] = this.ctx.getTags(socket);
    let msg;
    if (typeof data === 'string' && data.length <= 4300) {
      try { msg = JSON.parse(data); } catch { /* reject below */ }
    }
    const valid = typeof msg?.signal === 'string' &&
      (/^SC1\.[A-Za-z0-9_-]{1,1024}$/.test(msg.signal) ||
       (INTERNET_PLAY && /^SC2\.[A-Za-z0-9_-]{1,4096}$/.test(msg.signal)));
    if (id === 'host' && typeof msg?.id === 'string' && /^[a-f0-9-]{36}$/.test(msg.id)) {
      const info = socket.deserializeAttachment();
      if (msg.type === 'link') {
        if (!info?.answered[msg.id] || !['direct', 'relayed', 'unknown'].includes(msg.route)) return;
        delete info.answered[msg.id];
        socket.serializeAttachment(info);
        return meter(this.env, '/link', { id: info.lobbyId, route: msg.route }).then(() => {});
      }
      const guest = this.active(msg.id);
      if (!guest) return;
      if (msg.type === 'reject') return guest.close(4003, 'Lobby full or unavailable');
      if (msg.type === 'relay') return this.retry(socket, guest, msg.id, info);
      const state = guest.deserializeAttachment();
      if (msg.type === 'offer' && valid && (!state || state === 'retry')) {
        guest.serializeAttachment(state ? 'retryOffered' : 'offered');
        return send(guest, { type: 'offer', signal: msg.signal });
      }
    } else if (id !== 'host' && msg?.type === 'answer' && valid &&
        ['offered', 'retryOffered'].includes(socket.deserializeAttachment())) {
      const host = this.active('host');
      if (!host) return socket.close(4001, 'Lobby closed');
      const info = host.deserializeAttachment();
      if (info?.online) {
        // Keep enough recent answers for stats that arrive after the guest socket closes.
        info.answered = Object.fromEntries(Object.entries(info.answered).slice(-15));
        info.answered[id] = Date.now();
        host.serializeAttachment(info);
      }
      socket.serializeAttachment(socket.deserializeAttachment() === 'offered' ? 'answered' : 'done');
      return send(host, { type: 'answer', id, signal: msg.signal });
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
