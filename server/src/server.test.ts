import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { RACE_STREAM, type ClientMessage, type ServerMessage } from '@supcar/shared';
import { createSupcarServer, SupcarServerHandle } from './index.js';

function waitForMessage<T extends ServerMessage['type']>(
  ws: WebSocket,
  expectedType: T,
  predicate?: (msg: Extract<ServerMessage, { type: T }>) => boolean,
  timeoutMs = 3000
): Promise<Extract<ServerMessage, { type: T }>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error(`Timed out waiting for message type "${expectedType}"`));
    }, timeoutMs);

    const onMsg = (raw: WebSocket.RawData, binary: boolean) => {
      if (binary) return;
      const msg = JSON.parse(raw.toString()) as ServerMessage;
      if (msg.type === expectedType) {
        const typed = msg as Extract<ServerMessage, { type: T }>;
        if (!predicate || predicate(typed)) {
          clearTimeout(timer);
          ws.off('message', onMsg);
          resolve(typed);
        }
      }
    };
    ws.on('message', onMsg);
  });
}

function sendMsg(ws: WebSocket, msg: ClientMessage): void {
  ws.send(JSON.stringify(msg));
}

describe('SUPCAR local Wi-Fi server', () => {
  let handle: SupcarServerHandle | null = null;

  afterEach(async () => {
    if (handle) {
      await handle.close();
      handle = null;
    }
  });

  it('serves health and LAN info endpoints and syncs two players in a local room', async () => {
    handle = await createSupcarServer({ port: 0, host: '127.0.0.1' });
    const base = `http://127.0.0.1:${handle.port}`;

    const healthRes = await fetch(`${base}/api/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { ok: boolean };
    expect(health.ok).toBe(true);

    const lanRes = await fetch(`${base}/api/lan-info`);
    expect(lanRes.status).toBe(200);
    const lan = (await lanRes.json()) as { port: number; primaryUrl: string; urls: string[] };
    expect(lan.port).toBe(handle.port);
    expect(lan.urls.length).toBeGreaterThan(0);

    // Connect two WebSocket clients
    const ws1 = new WebSocket(`ws://127.0.0.1:${handle.port}/ws`);
    const ws2 = new WebSocket(`ws://127.0.0.1:${handle.port}/ws`);
    await Promise.all([waitForMessage(ws1, 'welcome'), waitForMessage(ws2, 'welcome')]);

    // Player 1 creates a room with 2 bots
    const joined1Promise = waitForMessage(ws1, 'room_joined');
    sendMsg(ws1, {
      type: 'create_room',
      name: 'DUKE',
      color: '#ff3b30',
      trackId: 'crossroads_brawl',
      botCount: 2,
      isPublic: true,
    });
    const joined1 = await joined1Promise;
    expect(joined1.state.cars.length).toBe(3); // 1 human + 2 bots
    expect(joined1.state.config.trackId).toBe('crossroads_brawl');

    // Player 2 joins by room code
    const joined2Promise = waitForMessage(ws2, 'room_joined');
    sendMsg(ws2, {
      type: 'join_room',
      code: joined1.roomCode,
      name: 'VIPER',
      color: '#00d4ff',
    });
    const joined2 = await joined2Promise;
    expect(joined2.roomCode).toBe(joined1.roomCode);
    expect(joined2.state.cars.length).toBe(4); // 2 humans + 2 bots

    // Player 2 toggles Ready and switches to Armored class right inside the lobby
    const readyPromise = waitForMessage(
      ws1,
      'state',
      (m) => m.state.cars.some((c) => c.name === 'VIPER' && c.ready)
    );
    sendMsg(ws2, { type: 'toggle_ready' });
    await readyPromise;

    const classPromise = waitForMessage(
      ws1,
      'state',
      (m) => m.state.cars.some((c) => c.name === 'VIPER' && c.carClass === 'heavy')
    );
    sendMsg(ws2, { type: 'update_player', carClass: 'heavy' });
    await classPromise;

    // Host starts the match -> both players receive countdown state
    const state1Promise = waitForMessage(ws1, 'state', (m) => m.state.phase === 'countdown');
    const state2Promise = waitForMessage(ws2, 'state', (m) => m.state.phase === 'countdown');
    sendMsg(ws1, { type: 'start_match' });
    const [s1, s2] = await Promise.all([state1Promise, state2Promise]);
    expect(s1.state.phase).toBe('countdown');
    expect(s2.state.phase).toBe('countdown');

    // The pong confirms the server has already processed the guest's command.
    sendMsg(ws2, { type: 'return_to_lobby' });
    sendMsg(ws2, { type: 'ping', t: 1 });
    await waitForMessage(ws2, 'pong');
    expect(handle.rooms.getRoomByCode(joined1.roomCode)?.state.phase).toBe('countdown');

    // Host returns everyone to the shared lobby cleanly mid-match
    const lobby1Promise = waitForMessage(ws1, 'state', (m) => m.state.phase === 'lobby');
    const lobby2Promise = waitForMessage(ws2, 'state', (m) => m.state.phase === 'lobby');
    sendMsg(ws1, { type: 'return_to_lobby' });
    const [l1, l2] = await Promise.all([lobby1Promise, lobby2Promise]);
    expect(l1.state.phase).toBe('lobby');
    expect(l2.state.phase).toBe('lobby');

    ws1.close();
    ws2.close();
  });

  it('resumes the same Wi-Fi driver, score and host role after the socket drops', async () => {
    handle = await createSupcarServer({ port: 0, host: '127.0.0.1' });
    const url = `ws://127.0.0.1:${handle.port}/ws`;
    const first = new WebSocket(url);
    const welcome = await waitForMessage(first, 'welcome');
    expect(welcome.resumeToken).toBeTruthy();
    sendMsg(first, { type: 'create_room', name: 'DUKE', color: '#ff3b30', botCount: 0 });
    const start = await waitForMessage(first, 'room_joined');
    const room = handle.rooms.getRoomByCode(start.roomCode)!;
    room.startMatch();
    room.state.phase = 'racing';
    room.state.phaseTimer = 120;
    room.tick(); // Award the starting checkpoint before setting the score to preserve.
    room.state.cars[0].score = 777;
    const disconnected = new Promise(resolve => [...handle!.wss.clients][0].once('close', resolve));
    first.terminate();
    await disconnected;
    expect(room.state.cars[0].connected).toBe(false);
    room.tick(); // The race continues while the driver reconnects.
    const second = new WebSocket(url);
    const replacement = await waitForMessage(second, 'welcome');
    expect(replacement.resumeToken).not.toBe(welcome.resumeToken);
    sendMsg(second, { type: 'resume_room', token: welcome.resumeToken!, stream: RACE_STREAM });
    const resumed = await waitForMessage(second, 'room_joined');
    expect(resumed).toMatchObject({
      roomCode: start.roomCode, playerId: start.playerId,
      state: { hostId: start.playerId, phase: 'racing', cars: [{ id: start.playerId, score: 777, connected: true }] },
    });
    expect(room.humanCount).toBe(1);
    sendMsg(second, { type: 'leave_room' });
    await waitForMessage(second, 'room_list');
    expect(handle.rooms.getRoomByCode(start.roomCode)).toBeUndefined();
    second.close();
  });

  it('keeps Quick Play out of host-created rooms and other modes', async () => {
    handle = await createSupcarServer({ port: 0, host: '127.0.0.1' });
    const url = `ws://127.0.0.1:${handle.port}/ws`;
    const host = new WebSocket(url);
    const quick = new WebSocket(url);
    await Promise.all([waitForMessage(host, 'welcome'), waitForMessage(quick, 'welcome')]);
    sendMsg(host, { type: 'create_room', name: 'A', color: '#ff3b30', isPublic: true, mode: 'sumo', trackId: 'amiga_circuit' });
    const sumo = await waitForMessage(host, 'room_joined');
    expect(sumo.state.config.trackId).toBe('thunderdome_arena');
    sendMsg(quick, { type: 'join_quick', name: 'B', color: '#00d4ff' });
    const joined = await waitForMessage(quick, 'room_joined');
    expect(joined.roomCode).not.toBe(sumo.roomCode);
    expect(joined.state.phase).toBe('countdown');
    expect(joined.state.config).toMatchObject({ mode: 'race', trackId: 'amiga_circuit' });
    host.close();
    quick.close();
  });

  it('matches Quick Play players into the same public room and replaces a bot when full', async () => {
    handle = await createSupcarServer({ port: 0, host: '127.0.0.1' });
    const ws1 = new WebSocket(`ws://127.0.0.1:${handle.port}/ws`);
    const ws2 = new WebSocket(`ws://127.0.0.1:${handle.port}/ws`);
    await Promise.all([waitForMessage(ws1, 'welcome'), waitForMessage(ws2, 'welcome')]);

    const j1p = waitForMessage(ws1, 'room_joined');
    sendMsg(ws1, { type: 'join_quick', name: 'P1', color: '#ff3b30' });
    const j1 = await j1p;
    expect(j1.state.cars.length).toBe(6); // 1 human + 5 bots
    expect(j1.state.phase).toBe('countdown');

    const j2p = waitForMessage(ws2, 'room_joined');
    sendMsg(ws2, { type: 'join_quick', name: 'P2', color: '#32d74b' });
    const j2 = await j2p;
    expect(j2.roomCode).toBe(j1.roomCode);
    expect(j2.state.cars.length).toBe(6); // 2 humans + 4 bots (1 bot stepped aside)
    expect(j2.state.cars.filter((c) => !c.isBot).length).toBe(2);

    // Force finish and verify ANY player clicking Race Again (rematch) immediately starts a new countdown!
    const room = handle.rooms.getRoomByCode(j1.roomCode)!;
    room.state.phase = 'finished';
    room.state.phaseTimer = 15;

    const rematchState1 = waitForMessage(ws1, 'state', (m) => m.state.phase === 'countdown');
    const rematchState2 = waitForMessage(ws2, 'state', (m) => m.state.phase === 'countdown');
    // Even non-host player 2 can trigger Race Again cleanly
    sendMsg(ws2, { type: 'rematch', name: 'P2', color: '#32d74b' });
    const [r1, r2] = await Promise.all([rematchState1, rematchState2]);
    expect(r1.state.phase).toBe('countdown');
    expect(r2.state.phase).toBe('countdown');

    ws1.close();
    ws2.close();
  });
});
