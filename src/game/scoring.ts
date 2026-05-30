// Docking assessment: track the worst impact during the approach and, once the
// boat is parked in the berth within tolerance and nearly stopped, grade the
// landing on gentleness, alignment and time.

import type { BoatState } from "../sim/boat.ts";
import type { Berth } from "../sim/world.ts";

const IMPACT_GENTLE = 0.3; // m/s — below this is a perfect kiss
const IMPACT_HARD = 2.5; // m/s — at/above this scores zero gentleness
const STOPPED_SPEED = 0.25; // m/s, body
const STOPPED_YAW = 0.05; // rad/s

export interface DockResult {
  score: number; // 0..100
  worstImpact: number; // m/s
  posError: number; // m
  headingError: number; // rad
  timeSec: number;
}

export class DockingScorer {
  worstImpact = 0;
  docked = false;
  result: DockResult | null = null;
  private elapsed = 0;

  reset() {
    this.worstImpact = 0;
    this.docked = false;
    this.result = null;
    this.elapsed = 0;
  }

  // Call once per physics step.
  update(s: BoatState, berth: Berth, closingThisStep: number, dt: number) {
    if (this.docked) return;
    this.elapsed += dt;
    if (closingThisStep > this.worstImpact) this.worstImpact = closingThisStep;

    const posError = Math.hypot(s.x - berth.x, s.y - berth.y);
    const headingError = Math.abs(angleDiff(s.heading, berth.heading));
    const speed = Math.hypot(s.u, s.v);

    if (
      posError <= berth.posTol &&
      headingError <= berth.headingTol &&
      speed <= STOPPED_SPEED &&
      Math.abs(s.r) <= STOPPED_YAW
    ) {
      this.docked = true;
      this.result = this.grade(posError, headingError);
    }
  }

  private grade(posError: number, headingError: number): DockResult {
    const gentleness = clamp01(
      1 - (this.worstImpact - IMPACT_GENTLE) / (IMPACT_HARD - IMPACT_GENTLE),
    );
    const align = clamp01(1 - headingError / ((15 * Math.PI) / 180));
    const placement = clamp01(1 - posError / 4);
    const timeBonus = clamp01(1 - this.elapsed / 180); // 3 min target
    const score =
      55 * gentleness + 20 * align + 15 * placement + 10 * timeBonus;
    return {
      score: Math.round(score),
      worstImpact: this.worstImpact,
      posError,
      headingError,
      timeSec: this.elapsed,
    };
  }
}

// A feel-based description of a landing, keyed off closing speed in knots —
// far more meaningful than a raw "m/s" number.
export function landingRating(impactMs: number): string {
  const kn = impactMs * 1.943844;
  if (kn < 0.4) return "Feather landing";
  if (kn < 1.0) return "Smooth — barely a nudge";
  if (kn < 2.0) return "Solid — passengers fine";
  if (kn < 3.5) return "Firm — they felt that";
  return "Hard — hold the rails!";
}

function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}
function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
