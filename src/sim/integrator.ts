// Fixed-step rigid-body integrator for the 3-DOF maneuvering model.
//
// Body-fixed equations of motion with anisotropic added mass and the
// centripetal coupling terms that give a boat its characteristic turn:
//   m_x u̇ = Fx + m_y v r
//   m_y v̇ = Fy - m_x u r
//   Iz  ṙ = Nz
// Semi-implicit Euler (update velocities, then integrate position) — stable at
// the small fixed timestep we use.

import type { BoatState, BoatParams } from "./boat.ts";
import type { Environment } from "./environment.ts";
import { computeForces, type EngineCommand } from "./forces.ts";

export function stepBoat(
  s: BoatState,
  cmd: EngineCommand,
  p: BoatParams,
  env: Environment,
  dt: number,
): BoatState {
  const mx = p.mass * (1 + p.addedMassSurge);
  const my = p.mass * (1 + p.addedMassSway);
  const iz = p.yawInertia;

  const { fx, fy, nz } = computeForces(s, cmd, p, env);

  const du = (fx + my * s.v * s.r) / mx;
  const dv = (fy - mx * s.u * s.r) / my;
  const dr = nz / iz;

  const u = s.u + du * dt;
  const v = s.v + dv * dt;
  const r = s.r + dr * dt;
  const heading = s.heading + r * dt;

  const cosH = Math.cos(heading);
  const sinH = Math.sin(heading);
  const vx = u * cosH - v * sinH;
  const vy = u * sinH + v * cosH;

  return {
    x: s.x + vx * dt,
    y: s.y + vy * dt,
    heading,
    u,
    v,
    r,
  };
}
