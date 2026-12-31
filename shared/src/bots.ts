import { snowCover, SURFACES } from './surfaces.js';
import { CAR_CLASSES, CarState, GameState, MATCH_DURATION_SEC, PlayerInput, TICK_RATE } from './types.js';
import { evaluateDrawbridge, evaluateTrainCrossing, shortcutPoint, sampleSplineAtDistance, TRACKS } from './tracks.js';
import { clamp, normalizeAngle, rankCars } from './physics.js';

export function computeBotInput(state: GameState, bot: CarState, dt: number): PlayerInput {
  const track = TRACKS[state.config.trackId];

  if (!bot.alive || state.phase !== 'racing' || (state.config.mode === 'leash' && state.arenaRoundTimer > 0)) {
    return { seq: bot.lastInputSeq + 1, steer: 0, throttle: 0, fire: false, boost: false, horn: false };
  }

  const raceElapsed = Math.max(0, MATCH_DURATION_SEC - state.phaseTimer);
  if ((state.config.mode === 'race' || state.config.mode === 'leash') && raceElapsed < bot.launchDelay) {
    return { seq: bot.lastInputSeq + 1, steer: 0, throttle: 0, fire: false, boost: false, horn: false };
  }

  // Stuck detection & reverse recovery
  if (bot.speed < 36 && !bot.repairing) {
    bot.stuckTimer += dt;
    if (bot.stuckTimer > 1.15) {
      bot.unstuckTimer = 0.6;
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
      horn: false,
    };
  }

  const hash = bot.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const pace = hash % 4;
  const paceFactor = 0.62 + pace * 0.035;
  const cruiseSpeed = (235 + pace * 9) * CAR_CLASSES[bot.carClass].speedMult;
  // Stagger decisions between drivers and keep them identical on every phone.
  const decisionTick = state.tick + hash * 73;
  const react = decisionTick % (TICK_RATE / 2) === 0;
  const burst = decisionTick % (7 * TICK_RATE) < 0.7 * TICK_RATE;

  let targetX = bot.x + Math.cos(bot.angle) * 180;
  let targetY = bot.y + Math.sin(bot.angle) * 180;
  let desiredThrottle = paceFactor;
  let boost = false;
  let fire = false;

  const mode = state.config.mode;
  const center = track.arenaCenter ?? { x: track.worldWidth * 0.5, y: track.worldHeight * 0.5 };

  if (mode === 'sumo') {
    // Stay inside shrinking voltage ring & ram nearest rival toward edge!
    const distFromCenter = Math.hypot(bot.x - center.x, bot.y - center.y);
    if (distFromCenter > state.arenaRadius * 0.7) {
      targetX = center.x;
      targetY = center.y;
      boost = distFromCenter > state.arenaRadius * 0.82 && bot.nitro > 25;
    } else {
      let bestTarget: CarState | null = null;
      let bestD = Infinity;
      for (const other of state.cars) {
        if (other.id === bot.id || !other.alive || other.eliminated) continue;
        const d = Math.hypot(other.x - bot.x, other.y - bot.y);
        if (d < bestD) {
          bestD = d;
          bestTarget = other;
        }
      }
      if (bestTarget) {
        targetX = bestTarget.x + bestTarget.vx * 0.15;
        targetY = bestTarget.y + bestTarget.vy * 0.15;
        boost = burst && bestD < 220 && bot.nitro > 40;
      } else {
        targetX = center.x;
        targetY = center.y;
      }
    }
  } else if (mode === 'bomb_tag') {
    if (bot.hasBomb) {
      // Hunt nearest rival & lunge-tag!
      let nearest: CarState | null = null;
      let minD = Infinity;
      for (const other of state.cars) {
        if (other.id === bot.id || !other.alive || other.bombShieldTimer > 0) continue;
        const d = Math.hypot(other.x - bot.x, other.y - bot.y);
        if (d < minD) {
          minD = d;
          nearest = other;
        }
      }
      if (nearest) {
        targetX = nearest.x + nearest.vx * 0.18;
        targetY = nearest.y + nearest.vy * 0.18;
        boost = burst && minD < 320 && bot.nitro > 25;
        fire = minD < 135 && bot.nitro > 20;
      }
    } else {
      // Flee from bomb carrier while staying inside arena/track!
      const carrier = state.cars.find((c) => c.hasBomb && c.alive);
      if (carrier) {
        const awayX = bot.x - carrier.x;
        const awayY = bot.y - carrier.y;
        const d = Math.hypot(awayX, awayY) || 1;
        targetX = bot.x + (awayX / d) * 240;
        targetY = bot.y + (awayY / d) * 240;
        // Pull gently back toward arena center if near edge
        if (track.isArena && Math.hypot(bot.x - center.x, bot.y - center.y) > (track.arenaBaseRadius ?? 640) * 0.72) {
          const ang = Math.atan2(bot.y - center.y, bot.x - center.x) + 1.1;
          targetX = center.x + Math.cos(ang) * 320;
          targetY = center.y + Math.sin(ang) * 320;
        }
        boost = burst && d < 220 && bot.nitro > 35;
      }
    }
  } else if (mode === 'crown' && state.crown) {
    if (bot.hasCrown) {
      if (state.crown.extractActive) {
        targetX = state.crown.extractX;
        targetY = state.crown.extractY;
        boost = burst && bot.nitro > 35;
      } else {
        // Orbit safely away from closest pursuer
        const s = sampleSplineAtDistance(track, bot.splineDist + 220);
        targetX = s.racingX;
        targetY = s.racingY;
      }
    } else {
      targetX = state.crown.x;
      targetY = state.crown.y;
      boost = burst && Math.hypot(targetX - bot.x, targetY - bot.y) > 220 && bot.nitro > 50;
    }
  } else if (mode === 'boss_raid' && state.boss?.alive) {
    // Follow boss at firing range while dodging active mortar circles!
    let dodgeX = 0;
    let dodgeY = 0;
    for (const m of state.boss.mortars) {
      const dx = bot.x - m.x;
      const dy = bot.y - m.y;
      const d = Math.hypot(dx, dy);
      if (d < m.radius + 55 && d > 1) {
        dodgeX += (dx / d) * 220;
        dodgeY += (dy / d) * 220;
      }
    }
    if (Math.hypot(dodgeX, dodgeY) > 10) {
      targetX = bot.x + dodgeX;
      targetY = bot.y + dodgeY;
      boost = bot.nitro > 30;
    } else {
      const behindBoss = sampleSplineAtDistance(track, state.boss.splineDist - 155);
      const laneOff = ((hash % 3) - 1) * 44;
      targetX = behindBoss.x + behindBoss.nx * laneOff;
      targetY = behindBoss.y + behindBoss.ny * laneOff;
      const distBoss = Math.hypot(state.boss.x - bot.x, state.boss.y - bot.y);
      if (distBoss > 320) boost = burst && bot.nitro > 45;
      if (distBoss < 280) {
        targetX = state.boss.x;
        targetY = state.boss.y;
      }
    }
  } else {
    // Classic Race Mode: follow optimal Gauss-Seidel racing line + pit repair + drawbridge bypass!
    const hpRatio = bot.hp / Math.max(1, bot.maxHp);
    const nearestRivalDist = state.cars.reduce((minD, c) => {
      if (c.id === bot.id || !c.alive) return minD;
      return Math.min(minD, Math.hypot(c.x - bot.x, c.y - bot.y));
    }, Infinity);
    const behind = state.cars.some(c => c.alive && c.raceProgress - bot.raceProgress > 320);
    if (mode !== 'leash' && !behind && (hpRatio < 0.25 || (bot.repairing && hpRatio < 0.6)) &&
        nearestRivalDist > 260 && bot.repairBlockTimer <= 0) {
      return {
        seq: bot.lastInputSeq + 1,
        steer: 0,
        throttle: bot.speed > 18 ? -0.9 : 0,
        fire: false,
        boost: false,
        horn: false,
      };
    }

    const baseLaneOffset = ((hash % 5) - 2) * 16;
    const lookAhead = clamp(150 + bot.speed * 0.35, 150, 275);
    const targetSample = sampleSplineAtDistance(track, bot.splineDist + lookAhead);
    const farSample = sampleSplineAtDistance(track, bot.splineDist + lookAhead + 160);

    // Follow optimal racing line blended with subtle passing personality
    targetX = targetSample.racingX + targetSample.nx * baseLaneOffset;
    targetY = targetSample.racingY + targetSample.ny * baseLaneOffset;

    // Opportunistically veer toward nearby active pickups or landed Gold Supply Drop
    let bestPickupDist = 180;
    for (const drop of state.supplyDrops) {
      if (!drop.landed) continue;
      const d = Math.hypot(drop.x - bot.x, drop.y - bot.y);
      const angle = Math.atan2(drop.y - bot.y, drop.x - bot.x);
      if (d < 260 && Math.abs(normalizeAngle(angle - bot.angle)) < 0.85) {
        bestPickupDist = d;
        targetX = drop.x;
        targetY = drop.y;
      }
    }
    for (const p of state.pickups) {
      if (!p.active) continue;
      if (p.kind === 'repair' && bot.hp > bot.maxHp * 0.72) continue;
      if (p.kind === 'nitro' && bot.nitro > 80) continue;
      if (p.kind !== 'repair' && p.kind !== 'nitro' && bot.weapon !== null) continue;
      const dx = p.x - bot.x;
      const dy = p.y - bot.y;
      const d = Math.hypot(dx, dy);
      if (d < bestPickupDist) {
        const angDiff = Math.abs(normalizeAngle(Math.atan2(dy, dx) - bot.angle));
        if (angDiff < 0.72) {
          bestPickupDist = d;
          targetX = p.x;
          targetY = p.y;
        }
      }
    }

    // Use precomputed velocity profile to brake smoothly into heavy hairpins!
    const startRamp = clamp((raceElapsed - bot.launchDelay) / 1.2, 0.35, 1.0);
    desiredThrottle = paceFactor * startRamp;
    const surface = SURFACES[snowCover(targetSample.material, state.weather === 'snow', false)];
    const grip = surface.grip * (state.weather === 'rain' ? 0.82 : 1);
    const safeSpeed = targetSample.targetSpeed * Math.sqrt(grip) * 0.93;
    if (bot.speed > safeSpeed + 20) {
      desiredThrottle = -0.55;
    } else {
      const curveDot = targetSample.tx * farSample.tx + targetSample.ty * farSample.ty;
      if (curveDot < 0.55 && bot.speed > 250) desiredThrottle = 0.62;
      // Short bursts on open straights. Falling behind no longer means
      // spending every bit of nitro as soon as it regenerates.
      boost = raceElapsed > 5 && burst
        && bot.nitro > 60 && curveDot > 0.95 && !farSample.isBrakingZone && safeSpeed > 270;
    }

    if (grip < 0.7 && bot.speed > safeSpeed * 0.8) boost = false;

    // Line up with the far end of a boost pad so trailing cars stay on it through the exit.
    if (behind && bot.z <= 1) {
      for (const pad of track.boostPads) {
        const dx = pad.x - bot.x;
        const dy = pad.y - bot.y;
        const along = dx * Math.cos(pad.angle) + dy * Math.sin(pad.angle);
        if (along < 75 || Math.hypot(dx, dy) > 360) continue;
        if (Math.abs(normalizeAngle(Math.atan2(dy, dx) - bot.angle)) > 0.7) continue;
        targetX = pad.x + Math.cos(pad.angle) * pad.length / 2;
        targetY = pad.y + Math.sin(pad.angle) * pad.length / 2;
        break;
      }
    }

    // Take the stunt lane ahead of a live hazard, even if a pickup is closer.
    for (const sw of state.hazardSwitches) {
      const db = track.drawbridge;
      const tc = track.trainCrossing;
      const ladle = track.slagLadle;
      let ramp;
      if (db && sw.kind === 'drawbridge_trigger' && evaluateDrawbridge(db, state.time, sw).phase !== 'closed') {
        ramp = db.bypassRamp;
      } else if (tc && sw.kind === 'train_trigger' && evaluateTrainCrossing(tc, state.time, sw).phase !== 'clear') {
        ramp = tc.sideJumpRamp;
      }
      if (ramp && bot.z <= 1) {
        const dx = ramp.x - bot.x;
        const dy = ramp.y - bot.y;
        if (Math.hypot(dx, dy) < 415 && dx * Math.cos(ramp.angle) + dy * Math.sin(ramp.angle) > 0) {
          targetX = ramp.x;
          targetY = ramp.y;
          boost = bot.nitro > 20;
        }
      } else if (ladle && sw.kind === 'slag_ladle' &&
          (sw.phase === 'warning' || state.surfaceZones.some(z => z.kind === 'slag'))) {
        const ahead = (ladle.x - bot.x) * Math.cos(ladle.angle) + (ladle.y - bot.y) * Math.sin(ladle.angle);
        if (ahead > -ladle.length / 2 && Math.hypot(ladle.x - bot.x, ladle.y - bot.y) < 430) {
          targetX = targetSample.x - targetSample.nx * 78;
          targetY = targetSample.y - targetSample.ny * 78;
        }
      }
    }
    for (const lane of track.shortcuts) {
      const before = lane.entryDist - bot.splineDist;
      const committed = bot.shortcutId === lane.id;
      if (!committed && (!behind || before > lookAhead || before < -520)) continue;
      const along = committed ? -before * lane.length / (lane.exitDist - lane.entryDist) : -before;
      const aim = along + Math.min(200, lookAhead);
      const goal = aim >= lane.length
        ? sampleSplineAtDistance(track, lane.exitDist + aim - lane.length)
        : shortcutPoint(lane, aim);
      targetX = goal.x;
      targetY = goal.y;
      boost = false;
      desiredThrottle = state.weather === 'snow' && bot.speed > 265 ? 0 : paceFactor;
    }
  }

  const desiredAngle = Math.atan2(targetY - bot.y, targetX - bot.x);
  const angleErr = normalizeAngle(desiredAngle - bot.angle);
  const steer = clamp(angleErr * 1.8, -1, 1);
  if ((mode === 'race' || mode === 'leash') && Math.abs(angleErr) > 0.82) {
    // A boosting Deliverator turns slowly enough to circle a tight corner indefinitely.
    boost = false;
    if (bot.speed > 205) desiredThrottle = -0.45;
  } else if (Math.abs(angleErr) > 1.15 && bot.speed > 195) {
    desiredThrottle = Math.min(desiredThrottle, 0.32);
  }

  // Give opponents time to react to a dodge or special weapon.
  if (react && bot.incomingMissileDist > 0 && bot.incomingMissileDist < 160 && bot.nitro >= 30) {
    boost = true;
  }

  // Special weapon trigger logic across all 8 weapons!
  if (react && mode !== 'bomb_tag' && bot.weapon) {
    if (bot.weapon === 'blue_shell') {
      if (mode === 'boss_raid' && state.boss?.alive) {
        fire = true;
      } else {
        const leader = rankCars(state).find((c) => c.alive && !c.eliminated);
        if (leader && leader.id !== bot.id) fire = true;
      }
    } else if (bot.weapon === 'track_missile' || bot.weapon === 'ripsaw') {
      if (mode === 'boss_raid' && state.boss?.alive && Math.hypot(state.boss.x - bot.x, state.boss.y - bot.y) < 420) {
        fire = true;
      } else {
        for (const other of state.cars) {
          if (other.id === bot.id || !other.alive || other.shieldTimer > 0) continue;
          const d = Math.hypot(other.x - bot.x, other.y - bot.y);
          const ang = Math.abs(normalizeAngle(Math.atan2(other.y - bot.y, other.x - bot.x) - bot.angle));
          if (d < 460 && ang < (bot.weapon === 'ripsaw' ? 0.32 : 0.9)) {
            fire = true;
            break;
          }
        }
      }
    } else if (bot.weapon === 'mine' || bot.weapon === 'caltrops' || bot.weapon === 'oil_slick') {
      for (const other of state.cars) {
        if (other.id === bot.id || !other.alive) continue;
        if (Math.hypot(other.x - bot.x, other.y - bot.y) < 250) {
          fire = true;
          break;
        }
      }
    } else if (bot.weapon === 'orbit_missiles' || bot.weapon === 'emp_pulse') {
      const range = bot.weapon === 'emp_pulse' ? 165 : 260;
      if (mode === 'boss_raid' && state.boss?.alive && Math.hypot(state.boss.x - bot.x, state.boss.y - bot.y) < range + 40) {
        fire = true;
      } else {
        for (const other of state.cars) {
          if (other.id === bot.id || !other.alive) continue;
          if (Math.hypot(other.x - bot.x, other.y - bot.y) < range) {
            fire = true;
            break;
          }
        }
      }
    }
  }

  if (!react || bot.fireHeld) fire = false;

  // Lift off near cruising speed. Brakes, jumps, pads and collision impulses
  // still follow the same physics as a human driver's car.
  if (!boost && desiredThrottle > 0) {
    desiredThrottle = Math.min(desiredThrottle, Math.max(0, (cruiseSpeed - bot.speed) / 45));
  }

  return {
    seq: bot.lastInputSeq + 1,
    steer,
    throttle: clamp(desiredThrottle, -1, 1),
    fire,
    boost,
    horn: false,
  };
}
