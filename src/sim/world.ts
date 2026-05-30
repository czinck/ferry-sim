// Dock geometry and collision.
//
// NYC ferry slips are rows of timber piles ("racks") that funnel the boat to a
// fendered head where it lands. We model every obstacle as a circle (a pile or
// fender) and resolve hull contact with proper impulses, so nudging a rack makes
// the boat yaw off it the way a real hull would. The hull is an oriented box
// (length x beam).

import type { BoatState, BoatParams } from "./boat.ts";

export interface Pile {
  x: number;
  y: number;
  radius: number;
}

export interface Berth {
  // Target pose to land in: position of the slip head and the desired heading.
  x: number;
  y: number;
  heading: number;
  // Acceptable tolerances for "docked".
  posTol: number; // metres
  headingTol: number; // radians
}

export interface World {
  piles: Pile[];
  berth: Berth;
}

const PILE_R = 0.6;
const RESTITUTION = 0.25;

// One slip with two pile racks and a fendered head wall, opening toward +x.
// The boat lands nosed in, centred, heading = 0 (pointing +x into the head).
export function makeSlipWorld(): World {
  const piles: Pile[] = [];
  const halfWidth = 8; // slip is 16 m wide (beam is 9 m — comfortable)
  const slipLen = 34; // head wall at x = slipLen
  const racksFrom = 0;

  // Side racks
  for (let x = racksFrom; x <= slipLen; x += 5) {
    piles.push({ x, y: halfWidth, radius: PILE_R });
    piles.push({ x, y: -halfWidth, radius: PILE_R });
  }
  // Fendered head wall (a dense row of fenders) just past the berth.
  for (let y = -halfWidth; y <= halfWidth; y += 2) {
    piles.push({ x: slipLen, y, radius: PILE_R });
  }

  return {
    piles,
    berth: {
      x: slipLen - 16, // boat centre sits ~16 m off the head when nosed in
      y: 0,
      heading: 0,
      posTol: 3.0,
      headingTol: (8 * Math.PI) / 180,
    },
  };
}

function hullCorners(s: BoatState, p: BoatParams) {
  const hl = p.length / 2;
  const hb = p.beam / 2;
  const fx = Math.cos(s.heading);
  const fy = Math.sin(s.heading);
  const px = -Math.sin(s.heading);
  const py = Math.cos(s.heading);
  return {
    fx,
    fy,
    px,
    py,
    hl,
    hb,
  };
}

// Hull outline in the body frame (forward = +x, port = +y): a pointed bow that
// tapers to full beam aft. Matches the drawn silhouette so collision feels right
// — no phantom square bow corners. CCW winding.
function hullPolygon(g: ReturnType<typeof hullCorners>): [number, number][] {
  return [
    [g.hl, 0], // bow tip
    [0.7 * g.hl, g.hb], // port shoulder
    [-g.hl, g.hb], // port stern
    [-g.hl, -g.hb], // stbd stern
    [0.7 * g.hl, -g.hb], // stbd shoulder
  ];
}

// Closest point on the hull polygon to a world point, plus whether the point is
// inside the hull. Returns the closest point in world coords.
function closestOnHull(
  s: BoatState,
  g: ReturnType<typeof hullCorners>,
  wx: number,
  wy: number,
) {
  // Point in the body frame.
  const dx = wx - s.x;
  const dy = wy - s.y;
  const a = dx * g.fx + dy * g.fy; // along forward
  const b = dx * g.px + dy * g.py; // along port

  const poly = hullPolygon(g);
  let inside = true;
  let bestD2 = Infinity;
  let ca = poly[0][0];
  let cb = poly[0][1];
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    const ex = x2 - x1;
    const ey = y2 - y1;
    // CCW polygon: interior is to the left of every edge (cross >= 0).
    if (ex * (b - y1) - ey * (a - x1) < 0) inside = false;
    // Closest point on this edge segment to (a, b).
    const t = clamp01(((a - x1) * ex + (b - y1) * ey) / (ex * ex + ey * ey || 1));
    const qx = x1 + t * ex;
    const qy = y1 + t * ey;
    const d2 = (a - qx) ** 2 + (b - qy) ** 2;
    if (d2 < bestD2) {
      bestD2 = d2;
      ca = qx;
      cb = qy;
    }
  }

  const cx = s.x + ca * g.fx + cb * g.px;
  const cy = s.y + ca * g.fy + cb * g.py;
  return { cx, cy, inside };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

// Resolve hull-vs-pile contacts in place. Mutates state (position + velocity)
// and returns the largest closing speed seen this step (0 if no contact) for
// docking-impact scoring.
export function resolveCollisions(
  s: BoatState,
  p: BoatParams,
  world: World,
): number {
  const m = p.mass;
  const iz = p.yawInertia;
  let maxClosing = 0;

  for (const pile of world.piles) {
    const g = hullCorners(s, p);
    const { cx, cy, inside } = closestOnHull(s, g, pile.x, pile.y);

    // Normal points from the pile toward the hull surface.
    let nx = cx - pile.x;
    let ny = cy - pile.y;
    let dist = Math.hypot(nx, ny);
    let penetration: number;

    if (inside) {
      // Pile centre is under the hull (rare, low speed): eject it out the
      // nearest edge plus its radius. `dist` is pile-centre to hull boundary.
      penetration = pile.radius + dist;
      if (dist < 1e-6) {
        nx = 1;
        ny = 0;
        dist = 1;
      }
    } else {
      if (dist >= pile.radius) continue; // no contact
      penetration = pile.radius - dist;
      if (dist < 1e-6) {
        nx = 1;
        ny = 0;
        dist = 1;
      }
    }
    nx /= dist;
    ny /= dist;

    // Velocity of the contact point: v_cm + omega x r.
    const cosH = Math.cos(s.heading);
    const sinH = Math.sin(s.heading);
    const vx = s.u * cosH - s.v * sinH;
    const vy = s.u * sinH + s.v * cosH;
    const rx = cx - s.x;
    const ry = cy - s.y;
    const vpx = vx - s.r * ry;
    const vpy = vy + s.r * rx;

    const vrn = vpx * nx + vpy * ny; // separating speed along normal

    // Positional correction (push the hull out of the pile).
    s.x += nx * penetration;
    s.y += ny * penetration;

    if (vrn < 0) {
      maxClosing = Math.max(maxClosing, -vrn);
      const rCrossN = rx * ny - ry * nx;
      const invEff = 1 / m + (rCrossN * rCrossN) / iz;
      const j = (-(1 + RESTITUTION) * vrn) / invEff;
      let nvx = vx + (j * nx) / m;
      let nvy = vy + (j * ny) / m;
      s.r += (rCrossN * j) / iz;
      // Back to body-frame velocities.
      s.u = nvx * cosH + nvy * sinH;
      s.v = -nvx * sinH + nvy * cosH;
    }
  }

  return maxClosing;
}
