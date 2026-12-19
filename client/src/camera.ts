import { CarState, clamp, GameState } from '@supcar/shared';

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
  shake: number;
  actionHeat: number;
  shakeX: number;
  shakeY: number;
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
  };
}

export function addCameraImpulse(cam: CameraState, shakeAmount: number, heatAmount = 0): void {
  cam.shake = Math.min(26, cam.shake + shakeAmount);
  cam.actionHeat = Math.min(1.0, cam.actionHeat + heatAmount);
}

/**
 * Dynamic overhead camera:
 * - Zooms out smoothly as your car accelerates, boosts, or launches off ramps.
 * - Zooms in closer during slow technical corners or respawns.
 * - Pulls out slightly and shifts gently toward nearby combat rivals and explosions.
 * - Shifts focus ahead of your car along its velocity vector so upcoming turns stay clear.
 */
export function updateDynamicCamera(
  cam: CameraState,
  state: GameState,
  focusCar: CarState | undefined,
  viewWidth: number,
  viewHeight: number,
  dt: number
): void {
  const safeDt = clamp(dt, 0.001, 0.05);

  // Generous overhead view across portrait phones, landscape phones, and desktop monitors
  const minDim = Math.min(viewWidth, viewHeight);
  const maxDim = Math.max(viewWidth, viewHeight);
  const referenceSpan = minDim * 0.74 + maxDim * 0.26;
  const baseScale = clamp(referenceSpan / 1060, 0.44, 1.15);

  if (!focusCar) {
    // Overview framing when spectating / in lobby preview
    const targetZoom = baseScale * 0.48;
    cam.zoom += (targetZoom - cam.zoom) * Math.min(1, safeDt * 3);
    cam.x += (1600 - cam.x) * Math.min(1, safeDt * 3);
    cam.y += (1100 - cam.y) * Math.min(1, safeDt * 3);
    cam.shakeX = 0;
    cam.shakeY = 0;
    return;
  }

  // 1. Speed-driven zoom factor calibrated to tuned arcade speed (325 cruise, 455 nitro)
  const speedNorm = clamp(focusCar.speed / 440, 0, 1.15);
  let zoomFactor = 1.22 - speedNorm * 0.46; // ~1.22 stopped -> ~0.88 cruise -> ~0.70 nitro

  if (focusCar.boosting) {
    zoomFactor -= 0.06;
  }
  if (focusCar.z > 2) {
    zoomFactor -= clamp(focusCar.z / 70, 0, 1) * 0.12;
  }

  // 2. Nearby combat & hazard framing ("what's going on")
  let nearbyRivals = 0;
  let combatOffsetX = 0;
  let combatOffsetY = 0;
  let closestRivalDist = Infinity;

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
      if (dist < closestRivalDist) closestRivalDist = dist;
    }
  }

  // Pull out gently when engaged in close-quarters combat or missiles are flying nearby
  let missileThreat = 0;
  for (const m of state.missiles) {
    const dist = Math.hypot(m.x - focusCar.x, m.y - focusCar.y);
    if (dist < 420) {
      missileThreat += clamp(1 - dist / 420, 0.2, 1);
    }
  }

  const combatPullOut =
    Math.min(0.18, nearbyRivals * 0.065) +
    Math.min(0.08, missileThreat * 0.05) +
    cam.actionHeat * 0.09;

  zoomFactor -= combatPullOut;

  // Tighter dramatic framing during countdown or right after getting wrecked
  if (state.phase === 'countdown') {
    zoomFactor = 1.1;
  } else if (!focusCar.alive) {
    zoomFactor = 1.02;
  }

  zoomFactor = clamp(zoomFactor, 0.6, 1.24);
  const targetZoom = baseScale * zoomFactor;

  // Asymmetric spring: pull out quickly when action/speed rises, settle back in gently
  const zoomRate = targetZoom < cam.zoom ? 5.0 : 2.4;
  cam.zoom += (targetZoom - cam.zoom) * (1 - Math.exp(-zoomRate * safeDt));

  // 3. Generous velocity look-ahead so upcoming corners stay clearly visible
  const lookAheadScale = focusCar.alive ? 0.42 : 0.06;
  const lookX = clamp(focusCar.vx * lookAheadScale, -220, 220);
  const lookY = clamp(focusCar.vy * lookAheadScale, -220, 220);

  const clampedCombatX = clamp(combatOffsetX, -85, 85);
  const clampedCombatY = clamp(combatOffsetY, -85, 85);

  const targetX = focusCar.x + lookX + clampedCombatX;
  const targetY = focusCar.y + lookY + clampedCombatY;

  const followRate = 7.5;
  const followAlpha = 1 - Math.exp(-followRate * safeDt);
  cam.x += (targetX - cam.x) * followAlpha;
  cam.y += (targetY - cam.y) * followAlpha;

  // 4. Decay action heat & trauma screen shake
  cam.actionHeat = Math.max(0, cam.actionHeat - safeDt * 0.7);
  if (cam.shake > 0.1) {
    cam.shake = Math.max(0, cam.shake - safeDt * 28);
    const mag = cam.shake;
    cam.shakeX = (Math.random() * 2 - 1) * mag;
    cam.shakeY = (Math.random() * 2 - 1) * mag;
  } else {
    cam.shake = 0;
    cam.shakeX = 0;
    cam.shakeY = 0;
  }
}
