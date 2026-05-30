// The marine force model — the heart of the game.
//
// Given the boat state, the helm command, and the environment, produce the
// total force in the BODY frame (surge Fx forward+, sway Fy port+) and the yaw
// torque Nz (port+). The integrator turns these into motion.
//
// Torque convention: a body-frame force (fx, fy) applied at body position
// (px, py) contributes Nz = px*fy - py*fx.

import type { BoatState, BoatParams } from "./boat.ts";
import type { Environment } from "./environment.ts";

export interface EngineCommand {
  // Per-engine throttle, -1 (full astern) .. +1 (full ahead).
  portThrottle: number;
  stbdThrottle: number;
  // Wheel / rudder, -1 (hard starboard) .. +1 (hard port).
  rudder: number;
  // Bow thruster, -1 (push bow to starboard) .. +1 (push bow to port).
  bowThruster: number;
}

export function neutralCommand(): EngineCommand {
  return { portThrottle: 0, stbdThrottle: 0, rudder: 0, bowThruster: 0 };
}

export interface ForceResult {
  fx: number; // body surge force (N), forward+
  fy: number; // body sway force (N), port+
  nz: number; // yaw torque (N·m), port+
}

// Convert a throttle command (-1..1) into thrust in newtons, where ahead and
// astern have different peak magnitudes (props bite harder going forward).
function throttleToThrust(throttle: number, p: BoatParams): number {
  return throttle >= 0
    ? throttle * p.maxThrustAhead
    : throttle * p.maxThrustAstern;
}

export function computeForces(
  s: BoatState,
  cmd: EngineCommand,
  p: BoatParams,
  env: Environment,
): ForceResult {
  let fx = 0;
  let fy = 0;
  let nz = 0;

  const cosH = Math.cos(s.heading);
  const sinH = Math.sin(s.heading);

  // --- Through-water velocity in the body frame (drag & rudder feel current).
  // Ground velocity is (u, v) in body frame; subtract current rotated into body.
  const curU = env.currentX * cosH + env.currentY * sinH;
  const curV = -env.currentX * sinH + env.currentY * cosH;
  const uw = s.u - curU; // surge through water
  const vw = s.v - curV; // sway through water

  // --- Engines: thrust + differential-thrust yaw + prop walk -------------
  const tPort = throttleToThrust(cmd.portThrottle, p);
  const tStbd = throttleToThrust(cmd.stbdThrottle, p);

  // Net surge thrust.
  fx += tPort + tStbd;
  // Differential thrust yaw. Engines sit at body y = +engineOffsetY (port) and
  // -engineOffsetY (starboard); a surge force fx at offset py gives torque
  // nz = -py*fx. So MORE port thrust -> negative nz -> bow swings to STARBOARD
  // (row harder on the left, turn right). Port-ahead/stbd-astern pivots to stbd.
  nz += -p.engineOffsetY * tPort + p.engineOffsetY * tStbd;

  // Prop walk: counter-rotating (outboard-turning) twins. Port prop (LH) walks
  // the stern to port going ahead; starboard (RH) walks it to starboard; so the
  // walk CANCELS with symmetric throttle and REINFORCES a split. Stronger astern.
  const walkPort =
    p.propWalkCoef *
    tPort *
    (+1) *
    (tPort < 0 ? p.propWalkReverseBoost : 1);
  const walkStbd =
    p.propWalkCoef *
    tStbd *
    (-1) *
    (tStbd < 0 ? p.propWalkReverseBoost : 1);
  const walkSway = walkPort + walkStbd;
  fy += walkSway;
  nz += p.engineOffsetX * walkSway; // applied at the stern

  // --- Rudders with prop-wash augmentation -------------------------------
  // A propeller blows water across the rudder behind it, so AHEAD thrust gives
  // steering even at zero boat speed. Astern, the race blows clear of the
  // rudders, so they go dead.
  const aheadThrust = Math.max(0, tPort) + Math.max(0, tStbd);
  const washSpeed =
    p.washSpeedMax * (aheadThrust / (2 * p.maxThrustAhead));
  const flow = uw + washSpeed; // effective water speed over the rudder
  const delta = cmd.rudder * p.maxRudderAngle;
  // Lift ~ flow^2 * sin(delta); pushes the stern opposite the wheel so the bow
  // swings toward the wheel. Wheel to port (delta>0) -> stern to starboard (fy<0).
  const rudderFy = -p.rudderCoef * flow * Math.abs(flow) * Math.sin(delta);
  fy += rudderFy;
  nz += p.rudderOffsetX * rudderFy;

  // --- Hydrodynamic drag (relative to water) -----------------------------
  fx -= p.dragSurgeLin * uw + p.dragSurgeQuad * Math.abs(uw) * uw;
  fy -= p.dragSwayLin * vw + p.dragSwayQuad * Math.abs(vw) * vw;
  nz -= p.dragYawLin * s.r + p.dragYawQuad * Math.abs(s.r) * s.r;

  // --- Wind --------------------------------------------------------------
  // Relative air velocity over the boat = wind (air over ground) - boat ground
  // velocity, expressed in the body frame.
  const boatWX = s.u * cosH - s.v * sinH;
  const boatWY = s.u * sinH + s.v * cosH;
  const relAirX = env.windX - boatWX;
  const relAirY = env.windY - boatWY;
  const awU = relAirX * cosH + relAirY * sinH;
  const awV = -relAirX * sinH + relAirY * cosH;
  const airSpeed = Math.hypot(awU, awV);
  const q = 0.5 * 1.225 * p.windageCd * airSpeed; // dynamic-pressure-ish factor
  const windFx = q * p.windageAreaFront * awU;
  const windFy = q * p.windageAreaSide * awV;
  fx += windFx;
  fy += windFy;
  nz += p.windageCenterX * windFy;

  // --- Bow thruster ------------------------------------------------------
  if (cmd.bowThruster !== 0) {
    const fade = 1 / (1 + p.bowThrusterSpeedFade * Math.abs(s.u));
    const btFy = cmd.bowThruster * p.bowThrusterMaxForce * fade;
    fy += btFy;
    nz += p.bowThrusterOffsetX * btFy;
  }

  // --- Chop disturbance --------------------------------------------------
  fx += env.chopForceX;
  fy += env.chopForceY;
  nz += env.chopTorque;

  return { fx, fy, nz };
}
