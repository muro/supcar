import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { decodeInput, RACE_STREAM, type ClientMessage, type ServerMessage } from '@supcar/shared';
import { getLanInfo } from './networkInfo.js';
import { RoomManager } from './roomManager.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_STATIC_DIR = path.resolve(__dirname, '../../client/dist');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

export interface SupcarServerHandle {
  server: http.Server;
  wss: WebSocketServer;
  rooms: RoomManager;
  port: number;
  close: () => Promise<void>;
}

function sendJson(res: http.ServerResponse, status: number, data: unknown): void {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendWs(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function serveStaticFile(staticDir: string, reqPath: string, res: http.ServerResponse): boolean {
  if (!fs.existsSync(staticDir)) return false;

  const cleanPath = reqPath.split('?')[0];
  const rel = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '');
  let target = path.resolve(staticDir, rel);

  // Prevent directory traversal outside staticDir
  if (!target.startsWith(staticDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return true;
  }

  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    target = path.join(staticDir, 'index.html');
    if (!fs.existsSync(target)) return false;
  }

  const ext = path.extname(target).toLowerCase();
  const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
  });
  fs.createReadStream(target).pipe(res);
  return true;
}

export async function createSupcarServer(opts?: {
  port?: number;
  host?: string;
  staticDir?: string;
}): Promise<SupcarServerHandle> {
  const listenPort = opts?.port ?? Number(process.env.PORT ?? 3000);
  const host = opts?.host ?? process.env.HOST ?? '0.0.0.0';
  const staticDir = opts?.staticDir ?? DEFAULT_STATIC_DIR;

  const rooms = new RoomManager();
  rooms.start();

  const server = http.createServer((req, res) => {
    const urlPath = (req.url ?? '/').split('?')[0];

    if (urlPath === '/api/health') {
      sendJson(res, 200, { ok: true, rooms: rooms.listRooms().length });
      return;
    }

    if (urlPath === '/api/rooms') {
      sendJson(res, 200, { rooms: rooms.listRooms() });
      return;
    }

    if (urlPath === '/api/lan-info') {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : listenPort;
      // If proxied through Vite dev server on :5173, reflect the Host port so phones scan the right URL
      const hostHeader = req.headers.host ?? '';
      const hostPortMatch = /:(\d+)$/.exec(hostHeader);
      const displayPort = hostPortMatch ? Number(hostPortMatch[1]) : actualPort;
      sendJson(res, 200, getLanInfo(displayPort));
      return;
    }

    if (serveStaticFile(staticDir, req.url ?? '/', res)) {
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('SUPCAR local Wi-Fi server is running. Start the client dev server or run npm run build.');
  });

  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const playerId = `p_${crypto.randomBytes(4).toString('hex')}`;
    sendWs(ws, { type: 'welcome', playerId });
    sendWs(ws, { type: 'room_list', rooms: rooms.listRooms() });

    ws.on('message', (raw, binary) => {
      let msg: ClientMessage;
      try {
        if (binary) {
          if (!Buffer.isBuffer(raw) || raw.length !== 7) return;
          msg = { type: 'input', input: decodeInput(new DataView(raw.buffer, raw.byteOffset, raw.length)) };
        } else msg = JSON.parse(raw.toString()) as ClientMessage;
      } catch {
        sendWs(ws, { type: 'error', message: 'Invalid message format.' });
        return;
      }

      if (!msg || typeof msg.type !== 'string') return;

      switch (msg.type) {
        case 'list_rooms':
          sendWs(ws, { type: 'room_list', rooms: rooms.listRooms() });
          break;

        case 'join_quick':
          rooms.joinQuick({
            id: playerId,
            compact: msg.stream === RACE_STREAM,
            name: msg.name || 'RACER',
            color: msg.color || '#ff3b30',
            carClass: msg.carClass,
            cosmetics: msg.cosmetics,
            ws,
          });
          broadcastRoomList(wss, rooms);
          break;

        case 'create_room':
          rooms.createRoom(
            {
              id: playerId,
              compact: msg.stream === RACE_STREAM,
              name: msg.name || 'HOST',
              color: msg.color || '#ff3b30',
              carClass: msg.carClass,
              cosmetics: msg.cosmetics,
              ws,
            },
            {
              trackId: msg.trackId,
              mode: msg.mode,
              weather: msg.weather,
              botCount: msg.botCount,
              laps: msg.laps,
              isPublic: msg.isPublic,
            }
          );
          broadcastRoomList(wss, rooms);
          break;

        case 'join_room': {
          const result = rooms.joinRoom(
            {
              id: playerId,
              compact: msg.stream === RACE_STREAM,
              name: msg.name || 'RACER',
              color: msg.color || '#00d4ff',
              carClass: msg.carClass,
              cosmetics: msg.cosmetics,
              ws,
            },
            msg.code || ''
          );
          if (typeof result === 'string') {
            sendWs(ws, { type: 'error', message: result });
          } else {
            broadcastRoomList(wss, rooms);
          }
          break;
        }

        case 'leave_room':
          rooms.leaveCurrentRoom(playerId);
          sendWs(ws, { type: 'room_list', rooms: rooms.listRooms() });
          broadcastRoomList(wss, rooms);
          break;

        case 'update_config': {
          const room = rooms.getRoomByPlayer(playerId);
          if (room) {
            room.updateConfig(playerId, {
              trackId: msg.trackId,
              mode: msg.mode,
              weather: msg.weather,
              botCount: msg.botCount,
              laps: msg.laps,
              isPublic: msg.isPublic,
            });
            broadcastRoomList(wss, rooms);
          }
          break;
        }

        case 'update_player': {
          const room = rooms.getRoomByPlayer(playerId);
          if (room) {
            room.updatePlayer(playerId, {
              name: msg.name,
              color: msg.color,
              carClass: msg.carClass,
              cosmetics: msg.cosmetics,
            });
            broadcastRoomList(wss, rooms);
          }
          break;
        }

        case 'toggle_ready': {
          const room = rooms.getRoomByPlayer(playerId);
          if (room) {
            room.toggleReady(playerId);
          }
          break;
        }

        case 'return_to_lobby': {
          const room = rooms.getRoomByPlayer(playerId);
          if (room) {
            room.returnToLobby(playerId);
            broadcastRoomList(wss, rooms);
          }
          break;
        }

        case 'start_match': {
          const room = rooms.getRoomByPlayer(playerId);
          if (room) {
            room.startMatch(playerId, false);
            broadcastRoomList(wss, rooms);
          }
          break;
        }

        case 'rematch': {
          const room = rooms.getRoomByPlayer(playerId);
          if (room) {
            // Allow any player in a finished match to trigger Race Again reliably
            room.startMatch(playerId, true);
            broadcastRoomList(wss, rooms);
          } else {
            // If socket reconnected after a brief drop or server restart, start a fresh Quick Play race!
            rooms.joinQuick({
              id: playerId,
              compact: msg.stream === RACE_STREAM,
              name: msg.name || 'RACER',
              color: msg.color || '#ff3b30',
              carClass: msg.carClass,
              cosmetics: msg.cosmetics,
              ws,
            });
            broadcastRoomList(wss, rooms);
          }
          break;
        }

        case 'resync':
          rooms.getRoomByPlayer(playerId)?.resync(playerId);
          break;

        case 'input': {
          const room = rooms.getRoomByPlayer(playerId);
          if (room && msg.input) {
            room.setInput(playerId, msg.input);
          }
          break;
        }

        case 'ping':
          sendWs(ws, { type: 'pong', t: msg.t, serverTime: Date.now() });
          break;
      }
    });

    ws.on('close', () => {
      rooms.leaveCurrentRoom(playerId);
      broadcastRoomList(wss, rooms);
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(listenPort, host, () => resolve());
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : listenPort;

  const close = async (): Promise<void> => {
    rooms.stop();
    for (const client of wss.clients) {
      client.terminate();
    }
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };

  return { server, wss, rooms, port: actualPort, close };
}

function broadcastRoomList(wss: WebSocketServer, rooms: RoomManager): void {
  const payload = JSON.stringify({
    type: 'room_list',
    rooms: rooms.listRooms(),
  } satisfies ServerMessage);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

// Start server directly when executed as main module
const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  createSupcarServer()
    .then(({ port }) => {
      const lan = getLanInfo(port);
      console.log('');
      console.log('===============================================');
      console.log('  SUPCAR - Local Wi-Fi Combat Racing Server');
      console.log('===============================================');
      console.log(`  Local:    http://localhost:${port}`);
      for (const u of lan.urls) {
        console.log(`  Wi-Fi:    ${u}`);
      }
      console.log('  Phones on the same Wi-Fi can open any Wi-Fi URL');
      console.log('  or scan the QR code inside the game lobby.');
      console.log('===============================================');
      console.log('');
    })
    .catch((err) => {
      console.error('Failed to start SUPCAR server:', err);
      process.exit(1);
    });
}
