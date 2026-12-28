import { CarState, clamp, GameState, sampleSplineAtDistance, TRACKS } from '@supcar/shared';

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
  shake: number;
  actionHeat: number;
  shakeX: number;
  shakeY: number;
  tiltRad: number;
  lastLife?: number;
}

// Conservative world bounds including camera roll and shake. Keep these in world
// units so the same bounds work at any display resolution.
export function cameraBounds(cam: CameraState, width: number, height: number) {
  const cos = Math.abs(Math.cos(cam.tiltRad));
  const sin = Math.abs(Math.sin(cam.tiltRad));
  const w = width / 2 + Math.abs(cam.shakeX);
  const h = height / 2 + Math.abs(cam.shakeY);
  const x = (w * cos + h * sin + 1) / cam.zoom;
  const y = (h * cos + w * sin + 1) / cam.zoom;
  return { left: cam.x - x, right: cam.x + x, top: cam.y - y, bottom: cam.y + y };
}

export function createCamera(x = 1600, y = 1100): CameraState {
  return {
    x,
    y,
    zoom: 1.0,
    shake: 0,
    actionHeat: 0,
    shakeX: 0,
    shakeY: 0,
    tiltRad: 0,
    lastLife: undefined,
  };
}

export function addCameraImpulse(cam: CameraState, shakeAmount: number, heatAmount = 0): void {
  cam.shake = Math.min(26, cam.shake + shakeAmount);
  cam.actionHeat = Math.min(1.0, cam.actionHeat + heatAmount);
}

/**
 * Dynamic overhead camera with Curvature-Peek Look-Ahead:
 * - Zooms out smoothly at high speed, during jumps, and when combat heats up.
 * - Blends upcoming optimal racing-line apex into look-ahead so portrait phones never hit blind turns!
 * - In Sumo Arena mode, smoothly keeps the shrinking voltage ring centered and readable.
 */
export function updateDynamicCamera(
  cam: CameraState,
  state: GameState,
  focusCar: CarState | undefined,
  viewWidth: number,
  viewHeight: number,
  dt: number,
  punchZoom = 0,
  tiltRad = 0
): void {
  const safeDt = clamp(dt, 0.001, 0.05);
  const track = TRACKS[state.config.trackId];
  cam.tiltRad = tiltRad;

  const minDim = Math.min(viewWidth, viewHeight);
  const diag = Math.hypot(viewWidth, viewHeight);
  // Diagonal-normalized scale keeps phones & desktop laptops showing fair world area!
  const baseScale = clamp(diag / 1220, 0.57, 1.95);

  if (!focusCar) {
    cam.lastLife = undefined;
    const cx = track.isArena && track.arenaCenter ? track.arenaCenter.x : track.worldWidth * 0.5;
    const cy = track.isArena && track.arenaCenter ? track.arenaCenter.y : track.worldHeight * 0.5;
    const targetZoom = baseScale * (track.isArena ? 0.7 : 0.48);
    cam.zoom += (targetZoom - cam.zoom) * Math.min(1, safeDt * 3);
    cam.x += (cx - cam.x) * Math.min(1, safeDt * 3);
    cam.y += (cy - cam.y) * Math.min(1, safeDt * 3);
    cam.shakeX = 0;
    cam.shakeY = 0;
    return;
  }

  // The pack can be several screens away from the crash site.
  if (focusCar.alive && cam.lastLife !== undefined && cam.lastLife !== focusCar.deaths && state.config.mode !== 'sumo') {
    cam.x = focusCar.x;
    cam.y = focusCar.y;
  }
  cam.lastLife = focusCar.alive ? focusCar.deaths : -1;

  // Dedicated arena framing for Voltage Ring Sumo so the whole electric ring stays readable on phones!
  if (state.config.mode === 'sumo' && track.isArena && track.arenaCenter) {
    const ringDiameter = state.arenaRadius * 2 + 190;
    const fitZoom = clamp(minDim / ringDiameter, 0.34, 1.05);
    const targetX = focusCar.alive ? track.arenaCenter.x * 0.7 + focusCar.x * 0.3 : track.arenaCenter.x;
    const targetY = focusCar.alive ? track.arenaCenter.y * 0.7 + focusCar.y * 0.3 : track.arenaCenter.y;
    const alpha = 1 - Math.exp(-5 * safeDt);
    cam.zoom += (fitZoom - cam.zoom) * alpha;
    cam.x += (targetX - cam.x) * alpha;
    cam.y += (targetY - cam.y) * alpha;
    applyCameraShake(cam, safeDt);
    return;
  }

  // 1. Speed-driven zoom factor
  const speedNorm = clamp(focusCar.speed / 440, 0, 1.15);
  let zoomFactor = 1.2 - speedNorm * 0.44;

  if (focusCar.boosting || focusCar.slingshotTimer > 0) zoomFactor -= 0.06;
  if (focusCar.z > 2) zoomFactor -= clamp(focusCar.z / 70, 0, 1) * 0.14;

  // 2. Nearby combat & Boss framing
  let nearbyRivals = 0;
  let combatOffsetX = 0;
  let combatOffsetY = 0;

  for (const other of state.cars) {
    if (other.id === focusCar.id || !other.alive) continue;
    const dx = other.x - focusCar.x;
    const dy = other.y - focusCar.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 560) {
      nearbyRivals += 1;
      const weight = clamp(1 - dist / 560, 0.15, 1);
      combatOffsetX += dx * weight * 0.14;
      combatOffsetY += dy * weight * 0.14;
    }
  }

  if (state.boss?.alive) {
    const dx = state.boss.x - focusCar.x;
    const dy = state.boss.y - focusCar.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 620) {
      const w = clamp(1 - dist / 620, 0.2, 1);
      combatOffsetX += dx * w * 0.24;
      combatOffsetY += dy * w * 0.24;
      zoomFactor -= 0.08 * w;
    }
  }

  let missileThreat = 0;
  for (const m of state.missiles) {
    const dist = Math.hypot(m.x - focusCar.x, m.y - focusCar.y);
    if (dist < 420) missileThreat += clamp(1 - dist / 420, 0.2, 1);
  }

  const combatPullOut =
    Math.min(0.09, nearbyRivals * 0.032) +
    Math.min(0.04, missileThreat * 0.025) +
    cam.actionHeat * 0.045;

  zoomFactor -= combatPullOut;

  if (state.phase === 'countdown') zoomFactor = 1.08;
  else if (!focusCar.alive) zoomFactor = 1.0;

  zoomFactor = clamp(zoomFactor, 0.64, 1.24);
  // The closer grid view shows the cars, then opens up when the pack launches.
  const scale = state.phase === 'countdown' ? 1.29 : 1.32;
  const targetZoom = baseScale * zoomFactor * scale * (1 + punchZoom);

  const zoomRate = targetZoom < cam.zoom ? 5.0 : 2.4;
  cam.zoom += (targetZoom - cam.zoom) * (1 - Math.exp(-zoomRate * safeDt));

  // 3. Velocity + Curvature-Peek look-ahead so upcoming hairpins stay clear on portrait phones!
  const lookAheadScale = focusCar.alive ? 0.4 : 0.06;
  let lookX = clamp(focusCar.vx * lookAheadScale, -210, 210);
  let lookY = clamp(focusCar.vy * lookAheadScale, -210, 210);

  if (focusCar.alive && !track.isArena && focusCar.speed > 95) {
    const here = sampleSplineAtDistance(track, focusCar.splineDist);
    if (Math.hypot(here.x - focusCar.x, here.y - focusCar.y) < 260) {
      const peekDist = clamp(160 + focusCar.speed * 0.45, 160, 320);
      const ahead = sampleSplineAtDistance(track, focusCar.splineDist + peekDist);
      const peekDx = ahead.racingX - focusCar.x;
      const peekDy = ahead.racingY - focusCar.y;
      lookX = lookX * 0.72 + clamp(peekDx, -240, 240) * 0.34;
      lookY = lookY * 0.72 + clamp(peekDy, -240, 240) * 0.34;
    }
  }

  const clampedCombatX = clamp(combatOffsetX, -95, 95);
  const clampedCombatY = clamp(combatOffsetY, -95, 95);

  const maxX = viewWidth * 0.25 / targetZoom;
  const maxY = viewHeight * 0.25 / targetZoom;
  const targetX = focusCar.x + clamp(lookX + clampedCombatX, -maxX, maxX);
  const targetY = focusCar.y + clamp(lookY + clampedCombatY, -maxY, maxY);

  const followAlpha = 1 - Math.exp(-7.5 * safeDt);
  cam.x += (targetX - cam.x) * followAlpha;
  cam.y += (targetY - cam.y) * followAlpha;

  applyCameraShake(cam, safeDt);
}

function applyCameraShake(cam: CameraState, safeDt: number): void {
  cam.actionHeat = Math.max(0, cam.actionHeat - safeDt * 0.7);
  if (cam.shake > 0.1) {
    cam.shake = Math.max(0, cam.shake - safeDt * 28);
    const mag = cam.shake * 0.75; // Scale movement without shortening the shake.
    cam.shakeX = (Math.random() * 2 - 1) * mag;
    cam.shakeY = (Math.random() * 2 - 1) * mag;
  } else {
    cam.shake = 0;
    cam.shakeX = 0;
    cam.shakeY = 0;
  }
}
