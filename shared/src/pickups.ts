import { queryTrackPoint, sampleSplineAtDistance, type TrackDefinition } from './tracks.js';
import type { GameState, PickupState } from './types.js';

type Point = { x: number; y: number };

export const pickupCount = (track: TrackDefinition) => track.isArena ? 8 : Math.round(track.totalLength / 760);
export const PICKUP_INTERVAL = 1.8;

// Sample the actual driving surface. Keep the start grid clear and give
// the pack one early opportunity, at a different distance and lane each race.
function candidate(track: TrackDefinition, random: () => number, first: boolean, state?: GameState) {
  if (track.arenaCenter && track.arenaBaseRadius) {
    const theta = random() * Math.PI * 2;
    const r = Math.sqrt(random()) * ((state?.arenaRadius ?? track.arenaBaseRadius) - 52);
    if (!state && Math.abs(r - track.arenaBaseRadius * 0.62) < 70) return;
    return { x: track.arenaCenter.x + r * Math.cos(theta), y: track.arenaCenter.y + r * Math.sin(theta) };
  }
  const dist = first ? 145 + random() * 330 : random() * track.totalLength;
  if (dist < 85 || dist > track.totalLength - (state ? 85 : 280)) return;
  const s = sampleSplineAtDistance(track, dist);
  const lane = random() * 2 - 1;
  const offset = lane * ((lane < 0 ? s.halfWidthL : s.halfWidthR) - 33);
  return { x: s.x + offset * s.nx, y: s.y + offset * s.ny };
}

function usable(track: TrackDefinition, { x, y }: Point, state?: GameState) {
  const distance = (p: Point) => Math.hypot(x - p.x, y - p.y);
  const overlaps = (p: Point & { length: number; width: number }) => distance(p) < Math.hypot(p.length, p.width) / 2 + 32;
  if (track.allRamps.some(overlaps) || track.boostPads.some(overlaps) || track.repairBays.some(overlaps) ||
      track.hazardSwitches.some(p => distance(p) < p.radius + 48) ||
      track.propSpawns.some(p => distance(p) < p.radius + 47) ||
      track.debrisSpawns.some(p => distance(p) < 52)) return false;
  const { trainCrossing, drawbridge, slagLadle, pendulum } = track;
  if (trainCrossing && distance(trainCrossing) < trainCrossing.roadHalfWidth + 50) return false;
  if (drawbridge && distance(drawbridge) < Math.hypot(drawbridge.gapLength, drawbridge.mainWidth) / 2 + 50) return false;
  if (slagLadle && overlaps(slagLadle)) return false;
  if (pendulum && Math.abs(Math.hypot(x - pendulum.pivotX, y - pendulum.pivotY) - pendulum.armLength) < pendulum.radius + 36) return false;
  if (state && (state.cars.some(c => c.alive && distance(c) < (track.isArena ? 68 : 155)) ||
      state.mines.some(m => distance(m) < 60) || state.supplyDrops.some(d => distance(d) < 85) ||
      state.surfaceZones.some(z => distance(z) < z.radius + 24) ||
      (state.boss?.alive && distance(state.boss) < 140))) return false;
  return queryTrackPoint(track, x, y).isOnRoad;
}

// Pick the least crowded of a few randomly sampled spots. Only run on
// placement, with bounded work even in the last seconds of a shrinking bowl.
export function pickupSpot(
  track: TrackDefinition, random: () => number, pickups: PickupState[],
  state?: GameState, old?: PickupState,
): Point | undefined {
  let best: Point | undefined;
  let clearance = track.isArena ? Math.min(140, (state?.arenaRadius ?? 640) * 0.32) : 235;
  let options = 0;
  for (let attempt = 0; attempt < 40; attempt++) {
    const point = candidate(track, random, pickups.length === 0, state);
    if (!point || !usable(track, point, state)) continue;
    let nearest = Infinity;
    for (const p of pickups) {
      if (p.active || p === old) nearest = Math.min(nearest, Math.hypot(point.x - p.x, point.y - p.y));
    }
    if (nearest >= clearance) {
      best = point;
      clearance = nearest;
    }
    if (best && ++options >= 5) break;
  }
  return best;
}
