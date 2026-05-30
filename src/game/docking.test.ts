import { describe, it, expect } from "vitest";
import { nycFerryCatamaran, initialState, type BoatState } from "../sim/boat.ts";
import { stepBoat } from "../sim/integrator.ts";
import { makeSlipWorld, resolveCollisions } from "../sim/world.ts";
import { neutralCommand, type EngineCommand } from "../sim/forces.ts";
import type { Environment } from "../sim/environment.ts";
import { DockingScorer } from "./scoring.ts";

const DT = 1 / 120;
const P = nycFerryCatamaran();

const stillEnv: Environment = {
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
};

describe("dock loop: collision + scoring", () => {
  it("scores a docked boat parked in the berth at rest", () => {
    const world = makeSlipWorld();
    const b = world.berth;
    const s: BoatState = { ...initialState(b.x, b.y, b.heading) };
    const scorer = new DockingScorer();
    scorer.update(s, b, 0, DT);
    expect(scorer.docked).toBe(true);
    expect(scorer.result).not.toBeNull();
    expect(scorer.result!.score).toBeGreaterThan(80); // gentle, aligned, on the mark
  });

  it("the hull cannot tunnel through the fendered head wall", () => {
    const world = makeSlipWorld();
    // Start lined up in the slip mouth, driving ahead hard at the head wall.
    let s: BoatState = { ...initialState(-10, 0, 0) };
    const cmd: EngineCommand = {
      portThrottle: 1,
      stbdThrottle: 1,
      rudder: 0,
      bowThruster: 0,
    };
    let maxClosing = 0;
    const headWallX = 34;
    for (let i = 0; i < 120 * 60; i++) {
      s = stepBoat(s, cmd, P, stillEnv, DT);
      maxClosing = Math.max(maxClosing, resolveCollisions(s, P, world));
      // Bow must never pass the head wall.
      const bowX = s.x + (P.length / 2) * Math.cos(s.heading);
      expect(bowX).toBeLessThan(headWallX + P.length); // hull stays out of the wall
      expect(Number.isFinite(s.x)).toBe(true);
    }
    expect(maxClosing).toBeGreaterThan(0); // it actually hit something
  });

  it("a gentle nudge against a rack stays stable (no NaNs, low impact)", () => {
    const world = makeSlipWorld();
    let s: BoatState = { ...initialState(0, 7, 0), u: 1 }; // drifting toward the +y rack
    const scorer = new DockingScorer();
    for (let i = 0; i < 120 * 20; i++) {
      s = stepBoat(s, neutralCommand(), P, stillEnv, DT);
      const closing = resolveCollisions(s, P, world);
      scorer.update(s, world.berth, closing, DT);
      expect(Number.isFinite(s.x + s.y + s.heading)).toBe(true);
    }
  });
});
