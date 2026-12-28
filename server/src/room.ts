import type WebSocket from 'ws';
import { DT, HostedRace, type DriverProfile, type RaceChannel, type RoomConfig } from '@supcar/shared';

export interface PlayerConn extends DriverProfile {
  id: string;
  compact: boolean;
  ws: WebSocket;
}

function webSocketChannel(ws: WebSocket): RaceChannel {
  return {
    get open() { return ws.readyState === 1; },
    get bufferedAmount() { return ws.bufferedAmount; },
    send: payload => ws.send(payload),
  };
}

const rotation = ['amiga_circuit', 'drawbridge_gorge', 'slag_foundry', 'crossroads_brawl', 'spruce_pass'] as const;

export class GameRoom extends HostedRace {
  constructor(code: string, hostId: string, config: RoomConfig, readonly quickPlay = false) {
    super(code, hostId, config);
  }

  addHuman(conn: PlayerConn): boolean {
    return this.addDriver(conn.id, conn, webSocketChannel(conn.ws), conn.compact);
  }

  disconnect(id: string): void {
    this.replaceChannel(id);
  }

  reconnect(id: string, ws: WebSocket, compact: boolean): boolean {
    return this.replaceChannel(id, webSocketChannel(ws), compact);
  }

  override tick(): void {
    // Public LAN rooms rotate tracks automatically. Phone hosts choose when to rematch.
    if (this.state.phase !== 'finished') return super.tick();
    if (!this.state.config.isPublic) return;
    this.state.phaseTimer -= DT;
    if (this.state.phaseTimer > 0) return;
    const idx = rotation.findIndex(id => id === this.state.config.trackId);
    if (idx >= 0) this.state.config.trackId = rotation[(idx + 1) % rotation.length];
    this.startMatch();
  }
}
