import { describe, expect, it } from 'vitest';
import { createInitialGameState, createSimContext, DT, queryTrackPoint, riverCenter, stepSimulation, TRACKS } from '@supcar/shared';
import { sceneryWeather, roadsidePlots, sceneryFor, villaPlots } from './scenery.js';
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

  it('keeps the villa roofs and terraces clear of the road and in view from a bend', () => {
    for (const track of [TRACKS.crossroads_brawl, TRACKS.drawbridge_gorge]) {
      const plots = villaPlots(track);
      expect(plots).toHaveLength(2);
      for (const [left, top, width] of plots) {
        const point = (x: number, y: number) => queryTrackPoint(track, left + x * width / 540, top + y * width / 540);
        const roof = [point(275, 128), point(480, 128), point(275, 377), point(480, 377)];
        const terrace = [point(64, 212), point(84, 406), point(395, 409)];
        expect([...roof, ...terrace].every(q => q.isOutsideBarrier)).toBe(true);
        expect(Math.min(...roof.map(q => q.distFromCenter))).toBeLessThan(400);
      }
    }
  });

  it('builds rooted three-dimensional meshes with valid texture coordinates', () => {
    for (const id of ['villa', 'pine', 'fir', 'grass', 'fern', 'flowers', 'cypress', 'olive'] as const) {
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

  it('gives every orchard tree its own wind anchor and keeps the placement stable', () => {
    const track = TRACKS.crossroads_brawl;
    const olives = sceneryFor(track).filter(o => o.kind === 'olive');
    expect(olives.length).toBe(roadsidePlots(track).length * 9);
    expect(new Set(olives.map(o => [o.x, o.y].join(','))).size).toBe(olives.length);
    expect(olives).toEqual(sceneryFor(track).filter(o => o.kind === 'olive'));
  });

  it('builds solid roadside objects with separate window panes for night lighting', () => {
    for (const kind of ['logs', 'lodge', 'mill', 'coils', 'rocks', 'villa'] as const) {
      const mesh = gardenModel(kind);
      const pigment = mesh.getAttribute('pigment');
      const positions = mesh.getAttribute('position');
      expect(positions.array.every(Number.isFinite)).toBe(true);
      expect(pigment.count).toBe(positions.count);
      expect(pigment.itemSize).toBe(4);
      const lit = pigment.array.some((v, i) => i % 4 === 3 && v === 1);
      expect(lit).toBe(['lodge', 'mill', 'villa'].includes(kind));
      mesh.dispose();
    }
  });

  it('keeps the mill dark during showers and the pass covered when the sun returns', () => {
    const night = sceneryWeather(TRACKS.slag_foundry, 'rain', true, undefined, DT, false);
    expect(night).toMatchObject({ night: true, rain: 1, wind: 1 });
    const sun = sceneryWeather(TRACKS.slag_foundry, 'clear', false, undefined, DT, false);
    expect(sun.night).toBe(false);
    const pass = TRACKS.spruce_pass;
    const storm = sceneryWeather(pass, 'snow', true, undefined, DT, false);
    const clearing = sceneryWeather(pass, 'clear', true, storm, DT, false);
    expect(clearing.snow).toBe(true);
    expect(clearing.snowfall).toBeLessThan(1);
    expect(clearing.wind).toBeLessThan(storm.wind);
    expect(clearing.wind).toBeGreaterThan(sun.wind);
    expect(sceneryWeather(pass, 'snow', true, storm, DT, true).wind).toBe(0);
  });

  it('starts at the configured weather and follows both dynamic changes without a jump', () => {
    const ctx = createSimContext(2);
    const track = TRACKS.drawbridge_gorge;
    const state = createInitialGameState('WIND', 'p1', {
      trackId: track.id, mode: 'race', weather: 'dynamic', botCount: 0, isPublic: false,
    }, ctx);
    state.phase = 'racing';
    state.phaseTimer = 60;
    let conditions = sceneryWeather(track, state.weather, true, undefined, DT, false);
    expect(conditions.rain).toBe(0);
    for (const phase of ['rain', 'clear']) {
      state.weatherTimer = 0;
      stepSimulation(state, new Map(), ctx, DT);
      expect(state.weather).toBe(phase);
      conditions = sceneryWeather(track, state.weather, true, conditions, DT, false);
      expect(conditions.rain).toBeGreaterThan(0);
      expect(conditions.rain).toBeLessThan(1);
      for (let i = 0; i < 120; i++) {
        conditions = sceneryWeather(track, state.weather, true, conditions, 1/60, false);
      }
      expect(conditions.rain).toBe(phase === 'rain' ? 1 : 0);
    }
  });
});
