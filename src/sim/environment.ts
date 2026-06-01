// Wind, current and chop. All velocities are in the WORLD frame (m/s):
//   - current is the velocity of the WATER over ground.
//   - wind is the velocity of the AIR over ground.
// Gusts modulate the wind over time; chop injects small random disturbances
// scaled by `roughness` (0 = glassy, 1 = nasty).

export interface Environment {
  currentX: number;
  currentY: number;

  windX: number;
  windY: number;

  // Internal gust/chop state
  roughness: number;
  gustPhase: number;
  baseWindX: number;
  baseWindY: number;
  // Latest chop disturbance (recomputed each step), applied as a body force.
  chopForceX: number;
  chopForceY: number;
  chopTorque: number;
}

export interface EnvConfig {
  currentSpeed: number; // m/s
  currentDir: number; // radians, direction the current flows TOWARD (CCW from +x)
  windSpeed: number; // m/s
  windDir: number; // radians, direction the wind blows TOWARD
  roughness: number; // 0..1
}

export function makeEnvironment(cfg: EnvConfig): Environment {
  const wx = Math.cos(cfg.windDir) * cfg.windSpeed;
  const wy = Math.sin(cfg.windDir) * cfg.windSpeed;
  return {
    currentX: Math.cos(cfg.currentDir) * cfg.currentSpeed,
    currentY: Math.sin(cfg.currentDir) * cfg.currentSpeed,
    windX: wx,
    windY: wy,
    baseWindX: wx,
    baseWindY: wy,
    roughness: cfg.roughness,
    gustPhase: 0,
    chopForceX: 0,
    chopForceY: 0,
    chopTorque: 0,
  };
}

// Advance gusts and chop. `t` is total elapsed seconds (for deterministic gusts).
export function updateEnvironment(env: Environment, dt: number, t: number): void {
  env.gustPhase += dt;

  // Gusts: smooth multi-sine modulation up to ~40% over the base wind.
  const gust =
    1 +
    env.roughness *
      (0.25 * Math.sin(t * 0.27) +
        0.12 * Math.sin(t * 0.91 + 1.3) +
        0.08 * Math.sin(t * 1.7 + 0.5));
  env.windX = env.baseWindX * gust;
  env.windY = env.baseWindY * gust;

  // Chop: low-magnitude random body-force/torque jitter, scaled by roughness.
  const c = env.roughness;
  env.chopForceX = (Math.random() - 0.5) * 12_000 * c;
  env.chopForceY = (Math.random() - 0.5) * 20_000 * c;
  env.chopTorque = (Math.random() - 0.5) * 1_500_000 * c;
}

// The Hudson runs roughly N-S; current flows along the river axis. Direction is
// where the water flows TOWARD (-y ≈ ebb south toward the harbour).
export const CALM: EnvConfig = {
  currentSpeed: 0.4,
  currentDir: -Math.PI / 2 + 0.15, // gentle ebb, slightly toward Manhattan
  windSpeed: 2,
  windDir: 0.4,
  roughness: 0.1,
};

// Strong Hudson ebb + a fresh cross breeze off the Jersey side.
export const ROUGH: EnvConfig = {
  currentSpeed: 2.0, // ~4 knots
  currentDir: -Math.PI / 2 - 0.1, // ebb south, slightly toward NJ
  windSpeed: 9, // ~17 knots
  windDir: 0.6, // out of the WSW, blowing across the crossing
  roughness: 0.8,
};
