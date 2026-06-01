import { describe, it, expect } from "vitest";
import { nycFerryCatamaran, initialState, type BoatState } from "../sim/boat.ts";
import { stepBoat } from "../sim/integrator.ts";
import { makeHudsonWorld, resolveCollisions } from "../sim/world.ts";
import { neutralCommand, type EngineCommand } from "../sim/forces.ts";
import type { Environment } from "../sim/environment.ts";
import { DockingScorer } from "./scoring.ts";

const DT = 1 / 120;
const P = nycFerryCatamaran();
const WORLD = makeHudsonWorld();
const BERTHS = WORLD.terminals.map((t) => t.berth);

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
  it("scores a boat parked at a real terminal berth, naming it", () => {
    const b = WORLD.terminals[0].berth; // Hoboken
    const s: BoatState = { ...initialState(b.x, b.y, b.heading) };
    const scorer = new DockingScorer();
    scorer.update(s, BERTHS, 0, DT);
    expect(scorer.docked).toBe(true);
    expect(scorer.result?.terminal).toBe(b.name);
    expect(scorer.result!.score).toBeGreaterThan(80);
  });

  it("re-arms after pulling away so the next leg can be scored", () => {
    const b = WORLD.terminals[0].berth;
    const scorer = new DockingScorer();
    // Park and score.
    scorer.update({ ...initialState(b.x, b.y, b.heading) }, BERTHS, 0, DT);
    expect(scorer.docked).toBe(true);
    // Drive off (well outside the berth, moving): scorer should re-arm.
    const away: BoatState = { ...initialState(b.x + 40, b.y + 40, b.heading), u: 3 };
    scorer.update(away, BERTHS, 0, DT);
    expect(scorer.docked).toBe(false);
    expect(scorer.result).toBeNull();
  });

  it("the bow cannot push through the dock face", () => {
    const b = WORLD.terminals[0].berth;
    const ux = Math.cos(b.heading); // toward the dock
    const uy = Math.sin(b.heading);
    // Start backed off, aimed at the dock, full ahead — holding against it.
    let s: BoatState = { ...initialState(b.x - ux * 10, b.y - uy * 10, b.heading) };
    const cmd: EngineCommand = { portThrottle: 1, stbdThrottle: 1, rudder: 0, bowThruster: 0 };
    let maxClosing = 0;
    for (let i = 0; i < 120 * 60; i++) {
      s = stepBoat(s, cmd, P, stillEnv, DT);
      maxClosing = Math.max(maxClosing, resolveCollisions(s, P, WORLD));
      expect(Number.isFinite(s.x + s.y + s.heading)).toBe(true);
    }
    // The dock face stops the bow; the hull centre barely passes the berth.
    const past = (s.x - b.x) * ux + (s.y - b.y) * uy;
    expect(past).toBeLessThan(3);
    expect(maxClosing).toBeGreaterThan(0);
  });

  it("cannot drive through the Jersey shoreline", () => {
    // Mid-river off Hoboken, driving hard due west at the bank.
    let s: BoatState = { ...initialState(-700, -330, Math.PI) };
    const cmd: EngineCommand = { portThrottle: 1, stbdThrottle: 1, rudder: 0, bowThruster: 0 };
    for (let i = 0; i < 120 * 90; i++) {
      s = stepBoat(s, cmd, P, stillEnv, DT);
      resolveCollisions(s, P, WORLD);
      expect(Number.isFinite(s.x)).toBe(true);
    }
    // Held at the bank (which reaches ~x=-1080 at its westmost), not driven
    // through it into deep New Jersey.
    expect(s.x).toBeGreaterThan(-1090);
  });

  it("a drift into a fender stays stable (no NaNs)", () => {
    const b = WORLD.terminals[0].berth;
    let s: BoatState = { ...initialState(b.x, b.y, b.heading), v: 1 };
    for (let i = 0; i < 120 * 20; i++) {
      s = stepBoat(s, neutralCommand(), P, stillEnv, DT);
      resolveCollisions(s, P, WORLD);
      expect(Number.isFinite(s.x + s.y + s.heading)).toBe(true);
    }
  });

  it("jamming the throttle while pressed on the pier is NOT a hard impact", () => {
    const b = WORLD.terminals[0].berth;
    const ux = Math.cos(b.heading);
    const uy = Math.sin(b.heading);
    // Already nosed firmly into the notch (gentle arrival), at rest.
    let s: BoatState = { ...initialState(b.x + ux * 0.25, b.y + uy * 0.25, b.heading) };
    const full: EngineCommand = { portThrottle: 1, stbdThrottle: 1, rudder: 0, bowThruster: 0 };
    const scorer = new DockingScorer();
    for (let i = 0; i < 120 * 6; i++) {
      s = stepBoat(s, full, P, stillEnv, DT);
      const closing = resolveCollisions(s, P, WORLD);
      scorer.update(s, BERTHS, closing, DT);
    }
    // Pushing hard against the pier is not a strike -> scored impact stays a kiss.
    expect(scorer.worstImpact).toBeLessThan(0.3);
  });

  it("arriving fast registers as a hard impact in the score", () => {
    const b = WORLD.terminals[0].berth;
    const ux = Math.cos(b.heading);
    const uy = Math.sin(b.heading);
    // Come at the pier from 12 m out at ~2 m/s and coast in (no braking).
    let s: BoatState = { ...initialState(b.x - ux * 12, b.y - uy * 12, b.heading), u: 2.0 };
    const scorer = new DockingScorer();
    for (let i = 0; i < 120 * 12; i++) {
      s = stepBoat(s, neutralCommand(), P, stillEnv, DT);
      const closing = resolveCollisions(s, P, WORLD);
      scorer.update(s, BERTHS, closing, DT);
    }
    expect(scorer.worstImpact).toBeGreaterThan(1.0); // a real bang, dings the score
  });
});
