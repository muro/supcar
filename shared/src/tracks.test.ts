import { describe, expect, it } from 'vitest';
import {
  BOOST_PAD_MAX_SPEED, CAR_RADIUS, computeBotInput, createCarState, createInitialGameState, createSimContext,
  DEBRIS_RADIUS, DT, evaluateTrainCrossing,
  HostedRace, queryShortcutLane, queryTrackPoint, riverCenter, sampleSplineAtDistance, shortcutPoint,
  stepSimulation, stepSingleCarMovement, TRACK_LIST, TRACKS, type ActiveWeather, type TrackDefinition,
} from './index.js';

const drive = { seq: 1, steer: 0, throttle: 1, boost: false, fire: false };

function movingCar(track: TrackDefinition, dist: number, speed = 210, offset = 0) {
  const s = sampleSplineAtDistance(track, dist);
  const car = createCarState({ id: 'car', name: 'CAR', color: '#fff', track, isBot: false, slotIndex: 0 });
  return Object.assign(car, {
    x: s.x + offset * s.nx, y: s.y + offset * s.ny, angle: Math.atan2(s.ty, s.tx),
    vx: s.tx * speed, vy: s.ty * speed, speed, splineDist: dist, raceProgress: dist,
  });
}

describe('Course geometry', () => {
  for (const track of TRACK_LIST) {
    it(`${track.name} leaves one second of clear straight road after each boost pad`, () => {
      for (const pad of track.boostPads) {
        const tx = Math.cos(pad.angle), ty = Math.sin(pad.angle);
        // Follow the launch direction from first contact through one second at the speed cap.
        const reach = pad.length * 0.55, halfWidth = pad.width * 0.6;
        const length = 2 * reach + BOOST_PAD_MAX_SPEED;
        const steps = Math.ceil(length / 10);
        for (let i = 0; i <= steps; i++) {
          const d = -reach + i * length / steps;
          const where = `pad ${pad.id}, ${Math.round(d)} units from center`;
          const x = pad.x + d * tx, y = pad.y + d * ty;
          for (const offset of [-halfWidth, 0, halfWidth]) {
            const lane = queryTrackPoint(track, x - offset * ty, y + offset * tx);
            expect(lane.isOnRoad, where).toBe(true);
            expect(['asphalt', 'concrete', 'gravel', 'snow'], where).toContain(lane.material);
            if (track.isArena || offset !== 0) continue;
            const s = lane.nearestSample;
            expect(lane.distFromCenter, where).toBeLessThan(1);
            expect(s.tx * tx + s.ty * ty, where).toBeGreaterThan(0.999);
            expect(Math.abs(s.curvature), where).toBeLessThan(0.00001);
            expect(s.isBrakingZone, where).toBe(false);
          }
          for (const debris of track.debrisSpawns) {
            expect(Math.hypot(x - debris.x, y - debris.y), where).toBeGreaterThan(halfWidth + CAR_RADIUS + DEBRIS_RADIUS);
          }
        }
      }
    });

    it(`${track.name} leaves room for the inside wall, grid and roadside`, () => {
      expect(track.debrisSpawns.length).toBeGreaterThan(0);
      expect(track.samples.every((p, i) => {
        const edge = Math.max(p.halfWidthL + p.shoulderL, p.halfWidthR + p.shoulderR);
        const next = track.samples[(i + 1) % track.samples.length];
        return p.x > edge && p.y > edge && p.x + edge < track.worldWidth && p.y + edge < track.worldHeight &&
          Math.abs(p.curvature) * edge < 0.7 && Math.abs(next.curvature - p.curvature) < 0.0007;
      })).toBe(true);
      if (!track.isArena) {
        expect(track.samples.some(p => p.isBrakingZone)).toBe(true);
        for (const d of [-180, -120, -60, 0, 60, 120]) {
          expect(Math.abs(sampleSplineAtDistance(track, d).curvature)).toBeLessThan(0.0001);
        }
      }
    });
  }

  it('carries freight from the north edge, under the return road and out the south edge', () => {
    const track = TRACKS.amiga_circuit;
    const rail = track.trainCrossing!;
    expect(rail.startY).toBeLessThanOrEqual(0);
    expect(rail.endY).toBeGreaterThanOrEqual(track.worldHeight);
    expect(rail.overpass.x).toBeCloseTo(rail.x);
    expect(queryTrackPoint(track, rail.x, rail.y).material).toBe('timber');
    expect(queryTrackPoint(track, rail.x, rail.overpass.y).material).toBe('cobbles');
    const frames = Array.from({ length: 170 }, (_, i) => evaluateTrainCrossing(rail, i / 10));
    expect(frames[0].headY).toBeLessThan(rail.startY);
    const under = frames.find(e => e.headY > rail.overpass.y)!;
    expect(under.visible).toBe(true);
    expect(under.active).toBe(false);
    expect(frames.some(e => e.visible && e.tailY > rail.endY)).toBe(true);
  });

  it('keeps the same river within the valley, with only a steel bridge and a stone ford crossing it', () => {
    const track = TRACKS.drawbridge_gorge;
    const river = track.river!, bridge = track.drawbridge!, ford = track.waterFords[0];
    for (let y = 0; y <= track.worldHeight; y += 10) {
      const x = riverCenter(river, y);
      expect(x).toBeGreaterThan(river.halfWidth);
      expect(x).toBeLessThan(track.worldWidth - river.halfWidth);
      const q = queryTrackPoint(track, x, y);
      if (q.isOnRoad) expect(q.material).toBe(y < river.startY ? 'steel' : 'ford');
      if (y >= river.startY && y <= river.endY) expect(q.isOutsideBarrier).toBe(true);
    }
    expect(bridge.x).toBeCloseTo(riverCenter(river, bridge.y));
    expect(bridge.gapLength).toBe(2 * river.halfWidth);
    expect(ford.x).toBeCloseTo(riverCenter(river, ford.y));
    expect(ford.length).toBe(2 * river.halfWidth);
    for (const crossing of [bridge, ford]) {
      const s = queryTrackPoint(track, crossing.x, crossing.y).nearestSample;
      const car = movingCar(track, s.dist, 280);
      car.burnTimer = 3;
      for (let i = 0; i < 10; i++) stepSingleCarMovement(car, drive, track, DT);
      if (crossing === ford) {
        expect(car.burnTimer).toBe(0);
        expect(car.speed).toBeLessThan(280);
      } else {
        expect(car.burnTimer).toBe(3);
        expect(car.speed).toBeGreaterThan(280);
      }
    }
  });

  for (const track of TRACK_LIST.filter(t => t.shortcuts.length)) {
    it(`${track.name} has an open shortcut accessible to ordinary cars`, () => {
      const lane = track.shortcuts[0];
      expect(lane.length).toBeLessThan(0.8 * (lane.exitDist - lane.entryDist));
      for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
        const point = shortcutPoint(lane, lane.length * fraction);
        expect(queryTrackPoint(track, point.x, point.y).isOnRoad).toBe(true);
        const q = queryShortcutLane(track.shortcuts, point.x, point.y)!;
        expect(q.fraction).toBeCloseTo(fraction);
        if (fraction === 0 || fraction === 1) {
          const s = sampleSplineAtDistance(track, fraction ? lane.exitDist : lane.entryDist);
          expect(s.tx * q.tx + s.ty * q.ty).toBeGreaterThan(0.85);
        } else {
          expect(queryTrackPoint(track, point.x, point.y).material).toBe(lane.material);
        }
      }
      const ctx = createSimContext(22);
      const state = createInitialGameState('TEST', 'car', {
        trackId: track.id, mode: 'race', weather: 'rain', botCount: 0, isPublic: false,
      }, ctx);
      state.phase = 'racing';
      state.phaseTimer = 160;
      const next = track.checkpoints.find(c => c.splineDist > lane.entryDist)!.index;
      const bot = movingCar(track, lane.entryDist - 310, 280);
      Object.assign(bot, { isBot: true, carClass: 'balanced', nextCheckpoint: next, totalCheckpoints: next });
      const leader = movingCar(track, lane.exitDist + 350, 0);
      leader.id = 'leader';
      state.cars = [bot, leader];
      let tookShortcut = false;
      for (let i = 0; i < 9 / DT && bot.splineDist < lane.exitDist + 45; i++) {
        stepSimulation(state, new Map([[bot.id, computeBotInput(state, bot, DT)]]), ctx);
        if (bot.shortcutId === lane.id) tookShortcut = true;
      }
      expect(tookShortcut).toBe(true);
      expect(bot.splineDist).toBeGreaterThan(lane.exitDist);
      expect(bot.nextCheckpoint).toBe(next + 1);
      expect(bot.stats.wallHits).toBe(0);
      expect(bot.shortcutId).toBeNull();
    });
  }
});

describe('Weather and tyre contact', () => {
  const pass = TRACKS.spruce_pass;
  const ice = pass.samples.find(s => s.material === 'ice')!.dist + 90;

  function brakingDistance(track: TrackDefinition, dist: number, weather: ActiveWeather) {
    const car = movingCar(track, dist);
    const start = { x: car.x, y: car.y };
    for (let i = 0; i < 180 && car.speed > 1; i++) {
      stepSingleCarMovement(car, { ...drive, throttle: -1 }, track, DT, weather);
    }
    expect(car.speed).toBeLessThanOrEqual(1);
    return Math.hypot(car.x - start.x, car.y - start.y);
  }

  it('increases braking distance on wet asphalt, packed snow and ice in that order', () => {
    const dry = brakingDistance(TRACKS.amiga_circuit, 0, 'clear');
    const wet = brakingDistance(TRACKS.amiga_circuit, 0, 'rain');
    const snow = brakingDistance(pass, 0, 'snow');
    expect(wet).toBeGreaterThan(dry);
    expect(snow).toBeGreaterThan(wet);
    expect(brakingDistance(pass, ice, 'clear')).toBeGreaterThan(snow * 1.7);
    expect(brakingDistance(TRACKS.amiga_circuit, 0, 'night')).toBeCloseTo(dry);
  });

  it('retains sideways slip on ice and resists forward motion in deep snow', () => {
    const packed = movingCar(pass, 0), powder = movingCar(pass, 0, 210, 138), sliding = movingCar(pass, ice);
    expect(queryTrackPoint(pass, powder.x, powder.y).material).toBe('powder');
    for (const car of [packed, powder, sliding]) {
      car.vx -= 65 * Math.sin(car.angle);
      car.vy += 65 * Math.cos(car.angle);
      stepSingleCarMovement(car, { ...drive, steer: 0.4 }, pass, DT, 'snow');
    }
    const sideways = (car: typeof packed) => car.vy * Math.cos(car.angle) - car.vx * Math.sin(car.angle);
    expect(sideways(sliding)).toBeGreaterThan(sideways(packed));
    expect(sliding.angularVel).toBeLessThan(packed.angularVel);
    expect(sliding.drifting).toBe(true);
    expect(powder.speed).toBeLessThan(packed.speed);
  });

  it('applies the track forecast on lobby changes, and keeps a fixed choice on restart', () => {
    const room = new HostedRace('TEST', 'host', {
      mode: 'race', trackId: 'amiga_circuit', weather: 'dynamic', botCount: 0, isPublic: false,
    });
    room.addDriver('host', { name: 'Host', color: '#abcdef' });
    room.handleCommand('host', { type: 'update_config', trackId: 'spruce_pass' });
    expect(room.state.weather).toBe('snow');
    room.handleCommand('host', { type: 'update_config', trackId: 'slag_foundry' });
    expect(room.state.weather).toBe('night');
    room.handleCommand('host', { type: 'update_config', weather: 'snow' });
    room.startMatch();
    expect(room.state.weather).toBe('snow');
    room.state.phase = 'finished';
    room.startMatch();
    expect(room.state.weather).toBe('snow');
  });
});
