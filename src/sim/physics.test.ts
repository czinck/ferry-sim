import { describe, it, expect } from "vitest";
import { nycFerryCatamaran, initialState, type BoatState } from "./boat.ts";
import { stepBoat } from "./integrator.ts";
import { neutralCommand, type EngineCommand } from "./forces.ts";
import type { Environment } from "./environment.ts";

const DT = 1 / 120;
const P = nycFerryCatamaran();

function env(over: Partial<Environment> = {}): Environment {
  return {
    currentX: 0,
    currentY: 0,
    windX: 0,
    windY: 0,
    roughness: 0,
    gustPhase: 0,
    baseWindX: 0,
    baseWindY: 0,
    chopForceX: 0,
    chopForceY: 0,
    chopTorque: 0,
    ...over,
  };
}

function run(
  s0: BoatState,
  cmd: EngineCommand,
  seconds: number,
  e: Environment = env(),
): BoatState {
  let s = s0;
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) s = stepBoat(s, cmd, P, e, DT);
  return s;
}

function worldVel(s: BoatState) {
  return {
    vx: s.u * Math.cos(s.heading) - s.v * Math.sin(s.heading),
    vy: s.u * Math.sin(s.heading) + s.v * Math.cos(s.heading),
  };
}

describe("3-DOF boat physics invariants", () => {
  it("1. at rest with no input, stays at rest", () => {
    const s = run(initialState(), neutralCommand(), 5);
    expect(Math.hypot(s.x, s.y)).toBeLessThan(1e-6);
    expect(Math.abs(s.u)).toBeLessThan(1e-6);
    expect(Math.abs(s.v)).toBeLessThan(1e-6);
    expect(Math.abs(s.r)).toBeLessThan(1e-6);
  });

  it("2. both engines full ahead reach a sane top speed, tracking straight", () => {
    const s = run(
      initialState(),
      { portThrottle: 1, stbdThrottle: 1, rudder: 0, bowThruster: 0 },
      120,
    );
    // ~21 kn ≈ 10.9 m/s for these constants; assert a plausible band.
    expect(s.u).toBeGreaterThan(6);
    expect(s.u).toBeLessThan(15);
    expect(Math.abs(s.v)).toBeLessThan(0.2); // no net sway
    expect(Math.abs(s.r)).toBeLessThan(0.02); // tracks straight (walk cancels)
  });

  it("3. port-ahead + stbd-astern pivots to starboard with little translation", () => {
    const s = run(
      initialState(),
      { portThrottle: 1, stbdThrottle: -1, rudder: 0, bowThruster: 0 },
      10,
    );
    expect(Math.abs(s.heading)).toBeGreaterThan(0.3); // real rotation
    expect(s.heading).toBeLessThan(0); // starboard turn (CW): more port = turn right
    expect(Math.hypot(s.x, s.y)).toBeLessThan(35); // stays roughly put
  });

  it("4. engines off in a current, the boat drifts with the water", () => {
    // A dead boat takes a while to accelerate up to drift speed (gentle
    // low-speed drag vs large mass) — give it time to asymptote to the current.
    const e = env({ currentX: 1.0, currentY: 0 });
    const s = run(initialState(), neutralCommand(), 300, e);
    const { vx, vy } = worldVel(s);
    expect(vx).toBeGreaterThan(0.85);
    expect(vx).toBeLessThan(1.05);
    expect(Math.abs(vy)).toBeLessThan(0.1);
  });

  it("5. sway drag >> surge drag: sideways speed decays faster than forward", () => {
    const s0: BoatState = { ...initialState(), u: 2, v: 2 }; // equal start
    const s = run(s0, neutralCommand(), 3);
    // Sway is heavily damped; surge barely bleeds off in the same time.
    expect(Math.abs(s.v)).toBeLessThan(1.0); // sway more than halved
    expect(Math.abs(s.u)).toBeGreaterThan(1.4); // surge largely retained
    expect(Math.abs(s.v)).toBeLessThan(Math.abs(s.u));
  });

  it("6. prop-wash gives low-speed steering ahead, but not astern", () => {
    const ahead = run(
      initialState(),
      { portThrottle: 0.5, stbdThrottle: 0.5, rudder: 1, bowThruster: 0 },
      0.3,
    );
    const astern = run(
      initialState(),
      { portThrottle: -0.5, stbdThrottle: -0.5, rudder: 1, bowThruster: 0 },
      0.3,
    );
    expect(Math.abs(ahead.r)).toBeGreaterThan(Math.abs(astern.r) * 4 + 1e-4);
  });

  it("7. prop walk cancels with symmetric throttle but appears single-engine", () => {
    const symmetric = run(
      initialState(),
      { portThrottle: 0.5, stbdThrottle: 0.5, rudder: 0, bowThruster: 0 },
      8,
    );
    const single = run(
      initialState(),
      { portThrottle: 0.5, stbdThrottle: 0, rudder: 0, bowThruster: 0 },
      8,
    );
    expect(Math.abs(symmetric.heading)).toBeLessThan(0.01);
    expect(Math.abs(single.heading)).toBeGreaterThan(0.1);
  });
});
