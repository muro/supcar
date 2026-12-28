import { describe, expect, it } from 'vitest';
import { createInitialGameState, createSimContext, DT, queryTrackPoint, riverCenter, stepSimulation, TRACKS } from '@supcar/shared';
import { rainAmount, roadsidePlots, sceneryFor, villaPlots } from './scenery.js';
import { gardenModel } from './toybox/garden.js';

describe('Rally scenery', () => {
  for (const track of Object.values(TRACKS)) {
    it(`keeps plants rooted outside the driving surface on ${track.name}`, () => {
      const layout = sceneryFor(track);
      expect(layout.filter(o => o.kind === 'villa')).toHaveLength(villaPlots(track).length);
      expect(layout.some(o => o.kind === 'fir' || o.kind === 'pine')).toBe(true);
      expect(layout.some(o => o.kind === 'grass' || o.kind === 'fern')).toBe(true);
      const onRoad = layout.filter(o => o.kind !== 'villa' && !queryTrackPoint(track, o.x, o.y).isOutsideBarrier);
      expect(onRoad).toEqual([]);
      const scenery = [...layout, ...roadsidePlots(track)];
      const river = track.river, train = track.trainCrossing;
      if (river) expect(scenery.some(o => Math.abs(o.x - riverCenter(river, o.y)) < river.halfWidth)).toBe(false);
      if (train) expect(scenery.some(o => Math.abs(o.x - train.x) < train.trainWidth / 2)).toBe(false);
    });
  }

  it('builds rooted three-dimensional meshes with valid texture coordinates', () => {
    for (const id of ['villa', 'pine', 'fir', 'grass', 'fern', 'flowers', 'cypress'] as const) {
      const geometry = gardenModel(id);
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox!;
      expect(min.y).toBeCloseTo(0);
      expect(max.y).toBeGreaterThan(1);
      expect(max.z).toBeGreaterThan(min.z);
      const uv = geometry.getAttribute('uv');
      expect(uv.count).toBe(geometry.getAttribute('position').count);
      expect(uv.array.some(value => value > 0)).toBe(true);
      expect(uv.array.every(value => value === -1 || (value >= 0 && value <= 540))).toBe(true);
      geometry.dispose();
    }
  });

  it('starts at the configured weather and follows both dynamic changes without a jump', () => {
    expect(rainAmount(undefined, 'rain', DT)).toBe(1);
    expect(rainAmount(undefined, 'clear', DT)).toBe(0);
    const ctx = createSimContext(2);
    const state = createInitialGameState('WIND', 'p1', {
      trackId: 'drawbridge_gorge', mode: 'race', weather: 'dynamic', botCount: 0, isPublic: false,
    }, ctx);
    state.phase = 'racing';
    state.phaseTimer = 60;
    let wetness = 0;
    for (const phase of ['rain', 'clear']) {
      state.weatherTimer = 0;
      stepSimulation(state, new Map(), ctx, DT);
      expect(state.weather).toBe(phase);
      wetness = rainAmount(wetness, state.weather, DT);
      expect(wetness).toBeGreaterThan(0);
      expect(wetness).toBeLessThan(1);
      for (let i = 0; i < 120; i++) wetness = rainAmount(wetness, state.weather, 1/60);
      expect(wetness).toBe(phase === 'rain' ? 1 : 0);
    }
  });
});
