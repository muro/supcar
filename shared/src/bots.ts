import { CarState, GameState, MATCH_DURATION_SEC, PlayerInput } from './types.js';
import { sampleSplineAtDistance, TRACKS } from './tracks.js';
import { clamp, normalizeAngle } from './physics.js';

export function computeBotInput(state: GameState, bot: CarState, dt: number): PlayerInput {
  const track = TRACKS[state.config.trackId];

  if (!bot.alive || state.phase !== 'racing') {
    return { seq: bot.lastInputSeq + 1, steer: 0, throttle: 0, fire: false, boost: false };
  }

  // Fair race start: staggered human-like launch reaction so all cars start together as a pack
  const raceElapsed = Math.max(0, MATCH_DURATION_SEC - state.phaseTimer);
  if (raceElapsed < bot.launchDelay) {
    return { seq: bot.lastInputSeq + 1, steer: 0, throttle: 0, fire: false, boost: false };
  }

  // Field pit-stop repair: if critically damaged and safe from immediate traffic, stop briefly to repair
  const hpRatio = bot.hp / Math.max(1, bot.maxHp);
  const nearestRivalDist = state.cars.reduce((minD, c) => {
    if (c.id === bot.id || !c.alive) return minD;
    return Math.min(minD, Math.hypot(c.x - bot.x, c.y - bot.y));
  }, Infinity);
  if ((hpRatio < 0.25 || (bot.repairing && hpRatio < 0.6)) && nearestRivalDist > 260 && bot.repairBlockTimer <= 0) {
    return {
      seq: bot.lastInputSeq + 1,
      steer: 0,
      throttle: bot.speed > 18 ? -0.9 : 0,
      fire: false,
      boost: false,
    };
  }

  // Detect stuck against wall and reverse-turn briefly
  if (bot.speed < 40 && !bot.repairing) {
    bot.stuckTimer += dt;
    if (bot.stuckTimer > 1.2) {
      bot.unstuckTimer = 0.65;
      bot.stuckTimer = 0;
    }
  } else {
    bot.stuckTimer = Math.max(0, bot.stuckTimer - dt * 2);
  }

  if (bot.unstuckTimer > 0) {
    bot.unstuckTimer = Math.max(0, bot.unstuckTimer - dt);
    return {
      seq: bot.lastInputSeq + 1,
      steer: bot.id.charCodeAt(bot.id.length - 1) % 2 === 0 ? -0.9 : 0.9,
      throttle: -0.9,
      fire: false,
      boost: false,
    };
  }

  // Deterministic lane preference & slight pace personality so bots race in a lively pack
  const hash = bot.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const baseLaneOffset = ((hash % 5) - 2) * 22;
  const paceFactor = 0.85 + (hash % 4) * 0.03; // 0.85..0.94

  const lookAhead = clamp(150 + bot.speed * 0.35, 150, 280);
  const targetSample = sampleSplineAtDistance(track, bot.splineDist + lookAhead);
  const farSample = sampleSplineAtDistance(track, bot.splineDist + lookAhead + 180);

  let targetX = targetSample.x + targetSample.nx * baseLaneOffset;
  let targetY = targetSample.y + targetSample.ny * baseLaneOffset;

  // Opportunistically veer slightly toward nearby active pickups
  let bestPickupDist = 175;
  for (const p of state.pickups) {
    if (!p.active) continue;
    if (p.kind === 'repair' && bot.hp > bot.maxHp * 0.72) continue;
    if (p.kind === 'nitro' && bot.nitro > 80) continue;
    if (
      (p.kind === 'mine' || p.kind === 'track_missile' || p.kind === 'orbit_missiles') &&
      bot.weapon !== null
    ) {
      continue;
    }
    const dx = p.x - bot.x;
    const dy = p.y - bot.y;
    const d = Math.hypot(dx, dy);
    if (d < bestPickupDist) {
      const angDiff = Math.abs(normalizeAngle(Math.atan2(dy, dx) - bot.angle));
      if (angDiff < 0.75) {
        bestPickupDist = d;
        targetX = p.x;
        targetY = p.y;
      }
    }
  }

  const desiredAngle = Math.atan2(targetY - bot.y, targetX - bot.x);
  const angleErr = normalizeAngle(desiredAngle - bot.angle);
  const steer = clamp(angleErr * 1.75, -1, 1);

  // Check corner sharpness ahead to moderate throttle smoothly on hairpins
  const curveDot = targetSample.tx * farSample.tx + targetSample.ty * farSample.ty;
  // Ease throttle gently over the first 1.2s after launch so grid stays tightly bunched
  const startRamp = clamp((raceElapsed - bot.launchDelay) / 1.2, 0.35, 1.0);
  let throttle = paceFactor * startRamp;
  if (Math.abs(angleErr) > 1.0 && bot.speed > 190) {
    throttle = 0.3;
  } else if (curveDot < 0.55 && bot.speed > 250) {
    throttle = 0.62;
  }

  // Hold off on Nitro boost during the opening 4.5s so bots don't run away on launch
  const boost = raceElapsed > 4.5 && curveDot > 0.9 && Math.abs(angleErr) < 0.22 && bot.nitro > 62;

  // Decide whether to trigger special weapon
  let fire = false;
  if (bot.weapon === 'track_missile') {
    // Fire when a rival is ahead within reasonable distance
    for (const other of state.cars) {
      if (other.id === bot.id || !other.alive || other.shieldTimer > 0) continue;
      let aheadDist = other.splineDist - bot.splineDist;
      if (aheadDist < 0) aheadDist += track.totalLength;
      if (aheadDist > 90 && aheadDist < 760) {
        fire = true;
        break;
      }
    }
  } else if (bot.weapon === 'mine') {
    // Drop mine when someone is close behind or in traffic
    for (const other of state.cars) {
      if (other.id === bot.id || !other.alive) continue;
      const dist = Math.hypot(other.x - bot.x, other.y - bot.y);
      if (dist < 240) {
        fire = true;
        break;
      }
    }
  } else if (bot.weapon === 'orbit_missiles') {
    // Activate orbiting missiles when rivals or enemy rockets are close
    for (const other of state.cars) {
      if (other.id === bot.id || !other.alive) continue;
      if (Math.hypot(other.x - bot.x, other.y - bot.y) < 260) {
        fire = true;
        break;
      }
    }
    if (!fire) {
      for (const m of state.missiles) {
        if (m.ownerId !== bot.id && Math.hypot(m.x - bot.x, m.y - bot.y) < 220) {
          fire = true;
          break;
        }
      }
    }
  }

  // Avoid holding fire continuously if already pressed last tick so edge-triggers re-arm cleanly
  if (fire && bot.fireHeld) {
    fire = false;
  }

  return {
    seq: bot.lastInputSeq + 1,
    steer,
    throttle,
    fire,
    boost,
  };
}
