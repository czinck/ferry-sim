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
  terminal: string;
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
  private dockedBerth: Berth | null = null;
  private wasInContact = false;

  reset() {
    this.worstImpact = 0;
    this.docked = false;
    this.result = null;
    this.elapsed = 0;
    this.dockedBerth = null;
    this.wasInContact = false;
  }

  // Call once per physics step. Free-roam: docks at whichever terminal you land
  // in, then re-arms automatically once you pull away so you can run the next leg.
  update(s: BoatState, berths: Berth[], closingThisStep: number, dt: number) {
    const speed = Math.hypot(s.u, s.v);

    // "Impact" is the speed you STRIKE a surface at — recorded only on the rising
    // edge of a contact, not while you keep pressing. So bumping a fender hard
    // counts, but easing onto the pier and then leaning on the engines does not.
    const inContact = closingThisStep > 1e-4;
    const struck = inContact && !this.wasInContact;
    this.wasInContact = inContact;

    if (this.docked && this.dockedBerth) {
      // Re-arm once we've clearly left the berth (moving, or well outside it).
      const off = Math.hypot(s.x - this.dockedBerth.x, s.y - this.dockedBerth.y);
      if (off > this.dockedBerth.posTol * 2.5 || speed > 1.0) {
        this.worstImpact = 0;
        this.docked = false;
        this.result = null;
        this.elapsed = 0;
        this.dockedBerth = null;
      }
      return;
    }

    this.elapsed += dt;
    if (struck && closingThisStep > this.worstImpact) this.worstImpact = closingThisStep;

    // Nearest berth we might be settling into.
    let best: Berth | null = null;
    let bestD = Infinity;
    for (const b of berths) {
      const d = Math.hypot(s.x - b.x, s.y - b.y);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (!best) return;

    // Decompose the offset into along-heading (toward the pier) and lateral.
    const dx = s.x - best.x;
    const dy = s.y - best.y;
    const ch = Math.cos(best.heading);
    const sh = Math.sin(best.heading);
    const along = dx * ch + dy * sh; // + = nosed up to the pier
    const across = -dx * sh + dy * ch;

    const posError = bestD;
    const headingError = Math.abs(angleDiff(s.heading, best.heading));
    if (
      along >= -0.3 && // pressed into the notch, not just floating short of it
      along <= 0.8 &&
      Math.abs(across) <= best.posTol &&
      headingError <= best.headingTol &&
      speed <= STOPPED_SPEED &&
      Math.abs(s.r) <= STOPPED_YAW
    ) {
      this.docked = true;
      this.dockedBerth = best;
      this.result = this.grade(best, posError, headingError);
    }
  }

  private grade(berth: Berth, posError: number, headingError: number): DockResult {
    const gentleness = clamp01(
      1 - (this.worstImpact - IMPACT_GENTLE) / (IMPACT_HARD - IMPACT_GENTLE),
    );
    const align = clamp01(1 - headingError / ((15 * Math.PI) / 180));
    const placement = clamp01(1 - posError / 4);
    const timeBonus = clamp01(1 - this.elapsed / 180); // 3 min target
    const score =
      55 * gentleness + 20 * align + 15 * placement + 10 * timeBonus;
    return {
      terminal: berth.name,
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
