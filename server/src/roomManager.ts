import {
  DEFAULT_LAPS,
  GAME_MODES,
  GameModeId,
  MATCH_DURATION_SEC,
  MAX_PLAYERS,
  RoomConfig,
  RoomSummary,
  TICK_RATE,
  TrackId,
  WeatherSetting,
} from '@supcar/shared';
import { GameRoom, PlayerConn } from './room.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export class RoomManager {
  private readonly rooms = new Map<string, GameRoom>();
  private readonly playerRoom = new Map<string, string>();
  private tickHandle: ReturnType<typeof setInterval> | null = null;

  start(): void {
    if (this.tickHandle) return;
    this.tickHandle = setInterval(() => {
      for (const room of this.rooms.values()) {
        room.tick();
      }
    }, Math.round(1000 / TICK_RATE));
  }

  stop(): void {
    if (this.tickHandle) {
      clearInterval(this.tickHandle);
      this.tickHandle = null;
    }
    this.rooms.clear();
    this.playerRoom.clear();
  }

  listRooms(): RoomSummary[] {
    return Array.from(this.rooms.values())
      .map((r) => r.getSummary())
      .sort((a, b) => b.humanCount - a.humanCount);
  }

  getRoomByPlayer(playerId: string): GameRoom | undefined {
    const code = this.playerRoom.get(playerId);
    return code ? this.rooms.get(code) : undefined;
  }

  getRoomByCode(code: string): GameRoom | undefined {
    return this.rooms.get(code.trim().toUpperCase());
  }

  joinQuick(conn: PlayerConn): GameRoom {
    this.leaveCurrentRoom(conn.id);

    // Only group compatible Quick Play starts. A host-created lobby may be
    // waiting for friends, even if its mode and track happen to match.
    let targetRoom: GameRoom | undefined;
    for (const room of this.rooms.values()) {
      const fresh =
        room.state.phase === 'countdown' ||
        (room.state.phase === 'racing' && room.state.phaseTimer > MATCH_DURATION_SEC - 8);
      const { config } = room.state;
      if (room.quickPlay && config.isPublic && config.mode === 'race' && config.trackId === 'amiga_circuit' &&
          room.humanCount < MAX_PLAYERS && fresh) {
        targetRoom = room;
        break;
      }
    }

    let createdFresh = false;
    if (!targetRoom) {
      const code = this.generateCode();
      const config: RoomConfig = {
        trackId: 'amiga_circuit',
        mode: 'race',
        weather: 'dynamic',
        botCount: MAX_PLAYERS - 1,
        laps: DEFAULT_LAPS,
        isPublic: true,
      };
      targetRoom = new GameRoom(code, conn.id, config, true);
      this.rooms.set(code, targetRoom);
      createdFresh = true;
    }

    targetRoom.addHuman(conn);
    this.playerRoom.set(conn.id, targetRoom.code);

    if (createdFresh) {
      // Quick play launches right into the 3-2-1 countdown!
      targetRoom.startMatch();
    } else {
      targetRoom.broadcastState();
    }

    return targetRoom;
  }

  createRoom(
    conn: PlayerConn,
    opts: {
      trackId?: TrackId;
      mode?: GameModeId;
      weather?: WeatherSetting;
      botCount?: number;
      laps?: number;
      isPublic?: boolean;
    }
  ): GameRoom {
    this.leaveCurrentRoom(conn.id);

    const code = this.generateCode();
    const mode = opts.mode && Object.hasOwn(GAME_MODES, opts.mode) ? opts.mode : 'race';
    const config: RoomConfig = {
      trackId: opts.trackId ?? GAME_MODES[mode].defaultTrack,
      mode,
      weather: opts.weather ?? 'dynamic',
      botCount: typeof opts.botCount === 'number' ? opts.botCount : 4,
      laps: typeof opts.laps === 'number' ? opts.laps : DEFAULT_LAPS,
      isPublic: opts.isPublic ?? true,
    };
    const room = new GameRoom(code, conn.id, config);
    this.rooms.set(code, room);
    room.addHuman(conn);
    this.playerRoom.set(conn.id, code);

    room.broadcastState();
    return room;
  }

  joinRoom(conn: PlayerConn, code: string): GameRoom | string {
    const normalized = code.trim().toUpperCase();
    const room = this.rooms.get(normalized);
    if (!room) {
      return `Room ${normalized} was not found on this Wi-Fi host.`;
    }
    if (room.humanCount >= MAX_PLAYERS) {
      return `Room ${normalized} is full (${MAX_PLAYERS}/${MAX_PLAYERS} players).`;
    }

    this.leaveCurrentRoom(conn.id);
    room.addHuman(conn);
    this.playerRoom.set(conn.id, room.code);
    room.broadcastState();
    return room;
  }

  leaveCurrentRoom(playerId: string): void {
    const code = this.playerRoom.get(playerId);
    if (!code) return;
    this.playerRoom.delete(playerId);
    const room = this.rooms.get(code);
    if (!room) return;
    const isEmpty = room.removeHuman(playerId);
    if (isEmpty) {
      this.rooms.delete(code);
    }
  }

  private generateCode(): string {
    for (let attempt = 0; attempt < 50; attempt++) {
      let code = '';
      for (let i = 0; i < 4; i++) {
        code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    return `R${Date.now().toString(36).slice(-3).toUpperCase()}`;
  }
}
