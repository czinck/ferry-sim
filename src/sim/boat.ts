// Boat state and parameters for the 3-DOF maneuvering model.
//
// Conventions (all SI units: metres, seconds, newtons, kilograms, radians):
//   World frame:  +x = east, +y = north. heading is measured CCW from +x.
//   Body frame:   surge axis points along the bow (forward +),
//                 sway axis points to PORT (left) +,
//                 yaw rate r is +CCW (turning to port).
// Body-frame velocities (u, v) are the boat's velocity over GROUND, expressed
// in body axes. Through-water velocity (used by hydrodynamic forces) subtracts
// the current; see forces.ts.

export interface BoatState {
  x: number; // world position east (m)
  y: number; // world position north (m)
  heading: number; // radians, CCW from +x
  u: number; // surge velocity, body frame, forward+ (m/s)
  v: number; // sway velocity, body frame, port+ (m/s)
  r: number; // yaw rate, port+ (rad/s)
}

export interface BoatParams {
  // Geometry
  length: number; // overall length (m)
  beam: number; // overall beam (m)

  // Mass / inertia (with hydrodynamic added mass folded in)
  mass: number; // displacement (kg)
  addedMassSurge: number; // fraction of mass added for surge (small)
  addedMassSway: number; // fraction added for sway (large — hull resists sideways)
  yawInertia: number; // Iz including added inertia (kg·m^2)

  // Twin propulsion
  engineOffsetX: number; // longitudinal position of props, aft is negative (m)
  engineOffsetY: number; // half-distance between the two shafts (m)
  maxThrustAhead: number; // peak ahead thrust per engine (N)
  maxThrustAstern: number; // peak astern thrust per engine (N), magnitude
  propWalkCoef: number; // lateral stern force per unit thrust
  propWalkReverseBoost: number; // walk is stronger backing down

  // Twin rudders (with prop-wash augmentation)
  rudderOffsetX: number; // longitudinal position of rudders, aft negative (m)
  rudderCoef: number; // lift scale (N per (m/s)^2)
  maxRudderAngle: number; // radians
  washSpeedMax: number; // extra flow over rudder at full ahead (m/s)

  // Hydrodynamic drag (relative to water). Linear + quadratic per axis.
  dragSurgeLin: number;
  dragSurgeQuad: number;
  dragSwayLin: number;
  dragSwayQuad: number;
  dragYawLin: number;
  dragYawQuad: number;

  // Windage
  windageAreaFront: number; // projected frontal area (m^2)
  windageAreaSide: number; // projected side area (m^2) — large on a cat
  windageCd: number;
  windageCenterX: number; // longitudinal centre of windage (m)

  // Bow thruster (optional assist; disabled by default in scenarios)
  bowThrusterOffsetX: number; // forward, positive (m)
  bowThrusterMaxForce: number; // N
  bowThrusterSpeedFade: number; // loses authority as speed rises (1/(m/s))
}

// A 29 m, ~150 t NYC-Ferry-style twin-screw catamaran (Rockaway class-ish).
// Numbers are realistic-order-of-magnitude and tuned for feel, not a tow-tank.
export function nycFerryCatamaran(): BoatParams {
  return {
    length: 29,
    beam: 9,

    mass: 150_000,
    addedMassSurge: 0.08,
    addedMassSway: 0.85,
    yawInertia: 22_000_000,

    engineOffsetX: -11,
    engineOffsetY: 3.2,
    maxThrustAhead: 130_000,
    maxThrustAstern: 90_000,
    propWalkCoef: 0.06,
    propWalkReverseBoost: 1.8,

    rudderOffsetX: -13,
    rudderCoef: 1050, // eased so a small wheel gives a gentle, controllable turn
    maxRudderAngle: (35 * Math.PI) / 180,
    washSpeedMax: 5.5,

    dragSurgeLin: 1_500,
    dragSurgeQuad: 2_050,
    dragSwayLin: 30_000,
    dragSwayQuad: 60_000,
    dragYawLin: 4_000_000,
    dragYawQuad: 9_000_000,

    windageAreaFront: 35,
    windageAreaSide: 150,
    windageCd: 1.0,
    windageCenterX: 1.5,

    bowThrusterOffsetX: 11,
    bowThrusterMaxForce: 45_000,
    bowThrusterSpeedFade: 0.5,
  };
}

export function initialState(x = 0, y = 0, heading = 0): BoatState {
  return { x, y, heading, u: 0, v: 0, r: 0 };
}

export const MS_TO_KNOTS = 1.943_844;
