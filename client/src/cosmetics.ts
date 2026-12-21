import {
  CarState,
  CosmeticLoadout,
  DEFAULT_COSMETICS,
  FlameColorId,
  GameState,
  HornId,
  LiveryId,
  RoofModId,
} from '@supcar/shared';

export interface GarageProfile {
  xp: number;
  scrap: number;
  races: number;
  wins: number;
  kills: number;
  bossKills: number;
  unlockedLiveries: LiveryId[];
  unlockedRoofMods: RoofModId[];
  unlockedFlames: FlameColorId[];
  unlockedHorns: HornId[];
  equipped: CosmeticLoadout;
}

export interface CosmeticItemDef<T extends string> {
  id: T;
  label: string;
  cost: number; // 0 = free starter
}

export const LIVERY_ITEMS: CosmeticItemDef<LiveryId>[] = [
  { id: 'none', label: 'Clean Paint', cost: 0 },
  { id: 'stripes', label: 'Rally Stripes', cost: 0 },
  { id: 'flames', label: 'Hot-Rod Flames', cost: 90 },
  { id: 'hazard', label: 'Hazard Chevrons', cost: 140 },
];

export const ROOF_MOD_ITEMS: CosmeticItemDef<RoofModId>[] = [
  { id: 'none', label: 'Stock Roof', cost: 0 },
  { id: 'spoiler', label: 'GT Wing', cost: 0 },
  { id: 'bullbar', label: 'Scrap Bullbar', cost: 80 },
  { id: 'siren', label: 'Pursuit Lightbar', cost: 130 },
  { id: 'wings', label: 'Aero Fins', cost: 180 },
];

export const FLAME_ITEMS: CosmeticItemDef<FlameColorId>[] = [
  { id: 'classic', label: 'Turbo Orange', cost: 0 },
  { id: 'cyan', label: 'Plasma Cyan', cost: 0 },
  { id: 'lime', label: 'Acid Lime', cost: 75 },
  { id: 'violet', label: 'Void Violet', cost: 120 },
  { id: 'gold', label: 'Champion Gold', cost: 160 },
];

export const HORN_ITEMS: CosmeticItemDef<HornId>[] = [
  { id: 'rally', label: 'Rally Dual-Beep', cost: 0 },
  { id: 'truck', label: 'Big Rig Airhorn', cost: 0 },
  { id: 'chiptune', label: '8-Bit Chiptune', cost: 70 },
  { id: 'siren', label: 'Pursuit Chirp', cost: 110 },
];

const STORAGE_KEY = 'supcar_garage_v1';

export function loadGarageProfile(): GarageProfile {
  const base: GarageProfile = {
    xp: 0,
    scrap: 120, // Enough starter scrap to unlock a favorite item right away!
    races: 0,
    wins: 0,
    kills: 0,
    bossKills: 0,
    unlockedLiveries: ['none', 'stripes'],
    unlockedRoofMods: ['none', 'spoiler'],
    unlockedFlames: ['classic', 'cyan'],
    unlockedHorns: ['rally', 'truck'],
    equipped: { ...DEFAULT_COSMETICS },
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<GarageProfile>;
    return {
      ...base,
      ...parsed,
      unlockedLiveries: Array.from(new Set([...base.unlockedLiveries, ...(parsed.unlockedLiveries ?? [])])),
      unlockedRoofMods: Array.from(new Set([...base.unlockedRoofMods, ...(parsed.unlockedRoofMods ?? [])])),
      unlockedFlames: Array.from(new Set([...base.unlockedFlames, ...(parsed.unlockedFlames ?? [])])),
      unlockedHorns: Array.from(new Set([...base.unlockedHorns, ...(parsed.unlockedHorns ?? [])])),
      equipped: { ...base.equipped, ...(parsed.equipped ?? {}) },
    };
  } catch {
    return base;
  }
}

export function saveGarageProfile(profile: GarageProfile): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage quota errors
  }
}

export function getGarageLevel(xp: number): number {
  return Math.floor(Math.sqrt(Math.max(0, xp) / 80)) + 1;
}

// Ticks increase across rematches but start over in a new room. Keep this
// instance through a reconnect so a repeated results screen cannot pay twice.
export class RoomRewards {
  private lastTick = -1;

  constructor(private readonly profile: GarageProfile) {}

  collect(state: GameState, playerId: string | null) {
    if (state.phase !== 'finished' || this.lastTick === state.tick) return;
    const car = state.cars.find(c => c.id === playerId);
    if (!car) return;
    this.lastTick = state.tick;
    return recordMatchReward(this.profile, state, car);
  }
}

function recordMatchReward(
  profile: GarageProfile,
  state: GameState,
  localCar: CarState
): { xpEarned: number; scrapEarned: number } {
  const won =
    state.config.mode === 'boss_raid'
      ? Boolean(state.coopVictory)
      : state.winnerId === localCar.id;
  const xpEarned =
    40 +
    localCar.kills * 18 +
    Math.round(localCar.score * 0.15) +
    (won ? 75 : 0) +
    Math.round(localCar.stats.bossDamage * 0.1);
  const scrapEarned = Math.round(xpEarned * 0.55);

  profile.races += 1;
  if (won) profile.wins += 1;
  profile.kills += localCar.kills;
  if (state.config.mode === 'boss_raid' && state.coopVictory) {
    profile.bossKills += 1;
  }
  profile.xp += xpEarned;
  profile.scrap += scrapEarned;
  saveGarageProfile(profile);
  return { xpEarned, scrapEarned };
}
