// The Hudson map: hand-drawn (but to-scale, GPS-anchored) shorelines, the three
// ferry terminals, and collision against both fender piles and the shore.
//
// NYC ferry slips are rows of timber piles ("racks") that funnel the boat to a
// fendered head. We model piles as circles and the shore as filled land polygons
// (you can't drive through land). Hull is the tapered silhouette polygon, and we
// resolve contact with proper impulses so nudging a rack or the bank makes the
// boat yaw off it like a real hull would.

import type { BoatState, BoatParams } from "./boat.ts";
import { project, TERMINALS, type TerminalSpec } from "./geo.ts";

export interface Pile {
  x: number;
  y: number;
  radius: number;
}

export interface Berth {
  name: string;
  x: number;
  y: number;
  heading: number;
  posTol: number; // metres
  headingTol: number; // radians
}

export interface LandPoly {
  // Closed ring; interior is land.
  points: [number, number][];
}

export interface Terminal {
  name: string;
  berth: Berth;
  piles: Pile[];
}

export interface World {
  terminals: Terminal[];
  piles: Pile[]; // flattened, for collision
  land: LandPoly[];
  route: [number, number][]; // terminal centres in order, for the minimap
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

const FENDER_R = 1.9; // wide fender piles you can shove the hull against
// Low restitution: fenders and the dock grip rather than bounce, so you can hold
// the bow on the dock with the engines and lean the hull against a fender to pivot.
// Below REST_VELOCITY a contact is treated as resting (no bounce at all).
const RESTITUTION = 0.15;
const REST_VELOCITY = 0.5; // m/s

// Half the boat's length, for placing the dock + fenders relative to the hull.
const HULL_HALF_LEN = 14.5;

// Build one terminal the way the real local docks are laid out: a pier the bow
// noses up against (held on the engines), with a shallow V-depression so the
// pointed bow nestles in instead of teetering on a flat wall, plus four wide,
// widely-spaced fenders — at ~1/4 and ~3/4 down the hull — that cradle the boat
// and let a captain shove against one to pivot. No enclosing slip.
function makeFenderDock(spec: TerminalSpec): {
  name: string;
  berth: Berth;
  fenders: Pile[];
  dock: LandPoly;
} {
  const c = project(spec.at); // docked boat centre (bow nestled in the notch)
  // Bow points toward the dock when docked.
  const inAng = spec.openAngle + Math.PI;
  const ux = Math.cos(inAng);
  const uy = Math.sin(inAng);
  const sx = -uy; // side axis
  const sy = ux;
  const len = HULL_HALF_LEN * 2;

  const along = (a: number, across: number): [number, number] => [
    c.x + ux * a + sx * across,
    c.y + uy * a + sy * across,
  ];

  // Pier with a V-notch. The notch apex sits just past the docked bow tip; the
  // flat face is set back so the pointed bow seats into the depression.
  const apex = HULL_HALF_LEN + 0.15;
  const mouth = HULL_HALF_LEN - 3.0;
  const inland = HULL_HALF_LEN + 28;
  const W = 16; // pier half-width
  const notchHalf = 5.5; // notch mouth half-width
  const dock: LandPoly = {
    points: [
      along(mouth, -W),
      along(mouth, -notchHalf),
      along(apex, 0),
      along(mouth, notchHalf),
      along(mouth, W),
      along(inland, W),
      along(inland, -W),
    ],
  };

  // Four wide fenders at ~1/4 and ~3/4 down the hull, spread well outboard
  // (~0.55 of the boat length apart) so you can swing the hull against one.
  const side = len * 0.28; // ~8 m off centreline -> ~16 m apart
  const quarterAlong = HULL_HALF_LEN - 0.25 * len; // 1/4 down from the bow
  const threeQAlong = HULL_HALF_LEN - 0.75 * len; // 3/4 down from the bow
  const fenders: Pile[] = [
    fender(along(quarterAlong, side)),
    fender(along(quarterAlong, -side)),
    fender(along(threeQAlong, side)),
    fender(along(threeQAlong, -side)),
  ];

  return {
    name: spec.name,
    berth: {
      name: spec.name,
      x: c.x,
      y: c.y,
      heading: inAng,
      posTol: 2.8, // lateral tolerance into the notch
      headingTol: (12 * Math.PI) / 180,
    },
    fenders,
    dock,
  };
}

function fender([x, y]: [number, number]): Pile {
  return { x, y, radius: FENDER_R };
}

// Hand-drawn water's-edge polylines (metres), south -> north. The boat stays on
// the river side of each. Anchored so the terminals sit just off the bank.
const NJ_SHORE: [number, number][] = [
  [-1080, -950],
  [-1050, -650],
  [-1030, -430],
  [-1010, -250],
  [-955, -40],
  [-820, 180],
  [-650, 380],
  [-470, 505],
  [-360, 565],
  [-250, 720],
  [-120, 960],
];

// The Midtown bulkhead (around y≈190) really sits well east of the rest of the
// hand-drawn bank — Pier 79's slip juts out into the river. Earlier points had
// the shore west of the W39 berth (~x=801), burying the dock + boat in land, so
// the bulkhead here is drawn east of the dock's inland edge (~x=844).
const MANHATTAN_SHORE: [number, number][] = [
  [705, -950],
  [712, -500],
  [722, -150],
  [758, 40],
  [836, 150],
  [846, 235],
  [812, 320],
  [762, 520],
  [802, 760],
  [865, 960],
];

export function makeHudsonWorld(): World {
  const docks = TERMINALS.map(makeFenderDock);
  const terminals: Terminal[] = docks.map((d) => ({
    name: d.name,
    berth: d.berth,
    piles: d.fenders,
  }));
  const piles = terminals.flatMap((t) => t.piles);

  // Close each shoreline into a land polygon by running far inland.
  const njLand: LandPoly = {
    points: [...NJ_SHORE, [-2400, 960], [-2400, -950]],
  };
  const manLand: LandPoly = {
    points: [...MANHATTAN_SHORE, [2400, 960], [2400, -950]],
  };
  const dockLand = docks.map((d) => d.dock);

  // Bounds from the shorelines + terminals (ignore the far inland closers).
  const pts = [
    ...NJ_SHORE,
    ...MANHATTAN_SHORE,
    ...terminals.map((t) => [t.berth.x, t.berth.y] as [number, number]),
  ];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const bounds = {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };

  return {
    terminals,
    piles,
    land: [njLand, manLand, ...dockLand],
    route: terminals.map((t) => [t.berth.x, t.berth.y]),
    bounds,
  };
}

// ---- Hull geometry ----------------------------------------------------------

function hullBasis(s: BoatState, p: BoatParams) {
  return {
    fx: Math.cos(s.heading),
    fy: Math.sin(s.heading),
    px: -Math.sin(s.heading),
    py: Math.cos(s.heading),
    hl: p.length / 2,
    hb: p.beam / 2,
  };
}

// Hull outline in the body frame (forward = +x, port = +y): a pointed bow that
// tapers to full beam aft. Matches the drawn silhouette. CCW winding.
function hullPolygonBody(g: ReturnType<typeof hullBasis>): [number, number][] {
  return [
    [g.hl, 0],
    [0.7 * g.hl, g.hb],
    [-g.hl, g.hb],
    [-g.hl, -g.hb],
    [0.7 * g.hl, -g.hb],
  ];
}

function bodyToWorld(s: BoatState, g: ReturnType<typeof hullBasis>, a: number, b: number): [number, number] {
  return [s.x + a * g.fx + b * g.px, s.y + a * g.fy + b * g.py];
}

// World-space points around the hull perimeter (used for land contact). We add
// points along each edge, not just the corners, so a long edge can't slip across
// the shoreline between corners undetected.
export function hullVerticesWorld(s: BoatState, p: BoatParams): [number, number][] {
  const g = hullBasis(s, p);
  const poly = hullPolygonBody(g);
  const pts: [number, number][] = [];
  const SUB = 3; // samples per edge
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[(i + 1) % poly.length];
    for (let k = 0; k < SUB; k++) {
      const t = k / SUB;
      pts.push(bodyToWorld(s, g, ax + (bx - ax) * t, ay + (by - ay) * t));
    }
  }
  return pts;
}

// Closest point on the hull polygon to a world point, plus whether the point is
// inside the hull. Returns the closest point in world coords.
function closestOnHull(s: BoatState, g: ReturnType<typeof hullBasis>, wx: number, wy: number) {
  const dx = wx - s.x;
  const dy = wy - s.y;
  const a = dx * g.fx + dy * g.fy;
  const b = dx * g.px + dy * g.py;

  const poly = hullPolygonBody(g);
  let inside = true;
  let bestD2 = Infinity;
  let ca = poly[0][0];
  let cb = poly[0][1];
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    const ex = x2 - x1;
    const ey = y2 - y1;
    if (ex * (b - y1) - ey * (a - x1) < 0) inside = false;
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
  const [cx, cy] = bodyToWorld(s, g, ca, cb);
  return { cx, cy, inside };
}

// ---- Polygon helpers (for land) --------------------------------------------

function pointInPolygon(poly: [number, number][], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function closestOnPolyBoundary(poly: [number, number][], x: number, y: number) {
  let bestD2 = Infinity;
  let qx = poly[0][0];
  let qy = poly[0][1];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [x1, y1] = poly[j];
    const [x2, y2] = poly[i];
    const ex = x2 - x1;
    const ey = y2 - y1;
    const t = clamp01(((x - x1) * ex + (y - y1) * ey) / (ex * ex + ey * ey || 1));
    const px = x1 + t * ex;
    const py = y1 + t * ey;
    const d2 = (x - px) ** 2 + (y - py) ** 2;
    if (d2 < bestD2) {
      bestD2 = d2;
      qx = px;
      qy = py;
    }
  }
  return { qx, qy, dist: Math.sqrt(bestD2) };
}

// ---- Collision --------------------------------------------------------------

// Resolve hull contacts (piles + shore) in place. Mutates position + velocity
// and returns the largest closing speed seen this step (for impact scoring).
export function resolveCollisions(s: BoatState, p: BoatParams, world: World): number {
  let maxClosing = 0;

  for (const pile of world.piles) {
    const g = hullBasis(s, p);
    const { cx, cy, inside } = closestOnHull(s, g, pile.x, pile.y);
    let nx = cx - pile.x;
    let ny = cy - pile.y;
    let dist = Math.hypot(nx, ny);
    let penetration: number;
    if (inside) {
      penetration = pile.radius + dist;
    } else {
      if (dist >= pile.radius) continue;
      penetration = pile.radius - dist;
    }
    if (dist < 1e-6) {
      nx = 1;
      ny = 0;
      dist = 1;
    }
    nx /= dist;
    ny /= dist;
    maxClosing = Math.max(maxClosing, applyContact(s, p, cx, cy, nx, ny, penetration));
  }

  // Shore: push any hull vertex that has crossed onto land back to the water.
  const verts = hullVerticesWorld(s, p);
  for (const land of world.land) {
    for (const [vx, vy] of verts) {
      if (!pointInPolygon(land.points, vx, vy)) continue;
      const { qx, qy, dist } = closestOnPolyBoundary(land.points, vx, vy);
      let nx = qx - vx; // from the grounded vertex out to the waterline
      let ny = qy - vy;
      const len = Math.hypot(nx, ny) || 1;
      nx /= len;
      ny /= len;
      maxClosing = Math.max(maxClosing, applyContact(s, p, vx, vy, nx, ny, dist + 0.05));
    }
  }

  return maxClosing;
}

// Positional push-out + a contact impulse at a world point. `n` points in the
// separating direction. Returns the closing speed along the normal (0 if none).
function applyContact(
  s: BoatState,
  p: BoatParams,
  cx: number,
  cy: number,
  nx: number,
  ny: number,
  penetration: number,
): number {
  const m = p.mass;
  const iz = p.yawInertia;

  const cosH = Math.cos(s.heading);
  const sinH = Math.sin(s.heading);
  const vx = s.u * cosH - s.v * sinH;
  const vy = s.u * sinH + s.v * cosH;
  const rx = cx - s.x;
  const ry = cy - s.y;
  const vpx = vx - s.r * ry;
  const vpy = vy + s.r * rx;
  const vrn = vpx * nx + vpy * ny;

  s.x += nx * penetration;
  s.y += ny * penetration;

  if (vrn >= 0) return 0; // separating already

  // Restitution only for genuine hits. A boat resting/pressing on a fender or the
  // pier (low closing speed) shouldn't bounce — otherwise holding on the engines
  // sets up a bounce/re-accelerate cycle that reads as a string of fake impacts.
  const e = -vrn > REST_VELOCITY ? RESTITUTION : 0;
  const rCrossN = rx * ny - ry * nx;
  const invEff = 1 / m + (rCrossN * rCrossN) / iz;
  const j = (-(1 + e) * vrn) / invEff;
  const nvx = vx + (j * nx) / m;
  const nvy = vy + (j * ny) / m;
  s.r += (rCrossN * j) / iz;
  s.u = nvx * cosH + nvy * sinH;
  s.v = -nvx * sinH + nvy * cosH;
  return -vrn;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
