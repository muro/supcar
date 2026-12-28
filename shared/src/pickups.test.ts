import { describe, expect, it } from 'vitest';
import {
  createCarState, createInitialGameState, createInitialPickups, createSimContext, DT, PICKUP_RESPAWN_TIME,
  queryTrackPoint, stepSimulation, TRACKS, type TrackDefinition,
} from './index.js';
import { pickupCount, PICKUP_INTERVAL } from './pickups.js';

const positions = (ps: {x: number; y: number}[]) => ps.map(p => [p.x, p.y]);

function fixture(track: TrackDefinition = TRACKS.amiga_circuit) {
  const ctx = createSimContext(378);
  const state = createInitialGameState('ROLL', 'driver', {
    trackId: track.id, mode: track.isArena ? 'sumo' : 'race', weather: 'clear', botCount: 0, isPublic: false,
  }, ctx);
  state.phase = 'racing';
  state.phaseTimer = 150;
  function advance(seconds: number) {
    for (let i = 0; i < Math.round(seconds / DT); i++) stepSimulation(state, new Map(), ctx, DT);
  }
  return { state, track, advance };
}

describe('Changing pickup locations', () => {
  for (const track of Object.values(TRACKS)) {
    it(`shares random, reachable and separated placements on ${track.name}`, () => {
      const roll = (seed: number) => createInitialPickups(createSimContext(seed), track);
      expect(roll(27)).toEqual(roll(27));
      expect(positions(roll(27))).not.toEqual(positions(roll(28)));
      for (let seed = 1; seed <= 12; seed++) {
        const ps = roll(seed);
        expect(ps).toHaveLength(pickupCount(track));
        for (const p of ps) {
          const dist = (q: { x: number; y: number }) => Math.hypot(q.x - p.x, q.y - p.y);
          expect(queryTrackPoint(track, p.x, p.y).isOnRoad).toBe(true);
          expect(ps.some(q => p !== q && dist(q) < (track.isArena ? 140 : 235))).toBe(false);
          expect([...track.boostPads, ...track.allRamps, ...track.propSpawns, ...track.hazardSwitches]
            .some(q => dist(q) < 60)).toBe(false);
        }
      }
    });
  }

  it('moves untouched cases one by one even with nobody collecting them', () => {
    const { state, advance } = fixture();
    const original = positions(state.pickups);
    const moved = () => state.pickups.filter((p,i) => p.x !== original[i][0] || p.y !== original[i][1]);
    advance(PICKUP_INTERVAL - DT);
    expect(moved()).toHaveLength(0);
    advance(2 * DT);
    expect(moved()).toHaveLength(1);
    advance(PICKUP_INTERVAL * 2);
    expect(moved()).toHaveLength(3);
    expect(state.pickups).toHaveLength(original.length);
  });

  it('respawns collected loot away from the car and clears temporary drops', () => {
    const { state, track, advance } = fixture();
    const p = state.pickups[0];
    const car = createCarState({ id: 'driver', name: 'Red', track, color: '#c42', slotIndex: 0, isBot: false });
    state.cars.push(car);
    Object.assign(p, { x: car.x, y: car.y, kind: 'mine' });
    state.pickups.push({ ...p, id: 989, x: 0, ttl: 0.1, temporary: true });
    advance(DT);
    expect(car.weapon).toBe('mine');
    expect(p.active).toBe(false);
    advance(PICKUP_RESPAWN_TIME - DT);
    expect(p.active).toBe(false);
    advance(2 * DT);
    expect(p.active).toBe(true);
    expect(Math.hypot(p.x - car.x, p.y - car.y)).toBeGreaterThan(200);
    expect(state.pickups.some(q => q.id === 989)).toBe(false);
  });

  it('holds an expiring pickup in sight until the driver passes', () => {
    const { state, track, advance } = fixture();
    const p = state.pickups[0];
    const car = createCarState({ id: 'driver', name: 'Red', track, color: '#c42', slotIndex: 0, isBot: false });
    state.cars.push(car);
    Object.assign(p, { x: car.x + 220, y: car.y, ttl: 0.01 });
    const before = positions([p]);
    advance(0.5);
    expect(positions([p])).toEqual(before);
    state.cars = [];
    advance(1);
    expect(positions([p])).not.toEqual(before);
  });

  it('keeps active items within the shrinking bowl and limits Bomb Tag to usable supplies', () => {
    const { state, track, advance } = fixture(TRACKS.thunderdome_arena);
    state.arenaRadius = 195;
    advance(DT);
    const center = track.arenaCenter!;
    const active = state.pickups.filter(p => p.active);
    expect(active.length).toBeGreaterThan(0);
    for (const p of active) expect(Math.hypot(p.x - center.x, p.y - center.y)).toBeLessThan(195);
    const ps = createInitialPickups(createSimContext(300), TRACKS.spruce_pass, 'bomb_tag');
    expect(ps.every(p => p.kind === 'nitro' || p.kind === 'repair')).toBe(true);
  });
});
