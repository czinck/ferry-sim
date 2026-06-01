// First-person "helm" view: a pinhole projection of the world ground plane,
// looking forward over the bow. Reuses the same sim state as the top-down view
// (this is purely a camera change — no new physics).
//
// Camera frame (right-handed): the optical axis points along the boat heading,
// pitched slightly DOWN so we see the water ahead. Screen +x is starboard.
//   right R  = (sin h, -cos h, 0)                 (starboard)
//   up    U  = (cos h sin p, sin h sin p, cos p)   (tilts back as we look down)
//   fwd   D  = (cos h cos p, sin h cos p, -sin p)  (optical axis, into screen)
// A world point P (relative to the eye) maps to (a,b,c) = (P·R, P·U, P·D); we
// keep c (depth) and project X = w/2 + a/c·f, Y = h/2 - b/c·f.

import { MS_TO_KNOTS, type BoatState, type BoatParams } from "../sim/boat.ts";
import type { World } from "../sim/world.ts";
import type { Environment } from "../sim/environment.ts";

const EYE_HEIGHT = 5.5; // m above the water (wheelhouse eye)
const FWD_OFFSET = 6.0; // m: eye forward of centre, so the foredeck is a strip,
                        // not a wall of deck filling the lower half
const PITCH = 0.22; // rad, look down at the water ahead
const FOV_X = (74 * Math.PI) / 180; // horizontal field of view
const NEAR = 0.4; // m: near clip plane (camera depth)
const PILE_H = 2.6; // m: how tall fender piles stand out of the water
const LAND_H = 9; // m: shoreline "bank" height

interface Cam {
  a: number; // right
  b: number; // up
  c: number; // depth (into screen)
}

interface Eye {
  x: number;
  y: number;
  h: number; // heading
  w: number;
  hgt: number;
  focal: number;
  horizonY: number;
  // cached basis
  rx: number; ry: number;
  ux: number; uy: number; uz: number;
  dx: number; dy: number; dz: number;
}

function makeEye(w: number, h: number, s: BoatState): Eye {
  const cosh = Math.cos(s.heading);
  const sinh = Math.sin(s.heading);
  const cp = Math.cos(PITCH);
  const sp = Math.sin(PITCH);
  const focal = w / 2 / Math.tan(FOV_X / 2);
  // Horizon: far points at eye level project to b/c -> tan(PITCH).
  const horizonY = h / 2 - focal * (sp / cp);
  return {
    x: s.x + cosh * FWD_OFFSET,
    y: s.y + sinh * FWD_OFFSET,
    h: s.heading,
    w,
    hgt: h,
    focal,
    horizonY,
    rx: sinh, ry: -cosh,
    ux: cosh * sp, uy: sinh * sp, uz: cp,
    dx: cosh * cp, dy: sinh * cp, dz: -sp,
  };
}

function toCam(e: Eye, wx: number, wy: number, wz: number): Cam {
  const px = wx - e.x;
  const py = wy - e.y;
  const dz = wz - EYE_HEIGHT; // wz is height above water; eye sits at EYE_HEIGHT
  return {
    a: px * e.rx + py * e.ry,
    b: px * e.ux + py * e.uy + dz * e.uz,
    c: px * e.dx + py * e.dy + dz * e.dz,
  };
}

function projX(e: Eye, c: Cam): number {
  return e.w / 2 + (c.a / c.c) * e.focal;
}
function projY(e: Eye, c: Cam): number {
  return e.hgt / 2 - (c.b / c.c) * e.focal;
}

// Sutherland–Hodgman clip of a polygon (in camera space) against c >= NEAR.
function clipNear(pts: Cam[]): Cam[] {
  const out: Cam[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const cur = pts[i];
    const prev = pts[(i + n - 1) % n];
    const curIn = cur.c >= NEAR;
    const prevIn = prev.c >= NEAR;
    if (curIn !== prevIn) out.push(lerpToNear(prev, cur));
    if (curIn) out.push(cur);
  }
  return out;
}

function lerpToNear(p0: Cam, p1: Cam): Cam {
  const t = (NEAR - p0.c) / (p1.c - p0.c);
  return {
    a: p0.a + (p1.a - p0.a) * t,
    b: p0.b + (p1.b - p0.b) * t,
    c: NEAR,
  };
}

function fillCamPoly(ctx: CanvasRenderingContext2D, e: Eye, cam: Cam[], style: string) {
  const clipped = clipNear(cam);
  if (clipped.length < 3) return;
  ctx.beginPath();
  clipped.forEach((c, i) => {
    const X = projX(e, c);
    const Y = projY(e, c);
    if (i === 0) ctx.moveTo(X, Y);
    else ctx.lineTo(X, Y);
  });
  ctx.closePath();
  ctx.fillStyle = style;
  ctx.fill();
}

// Stroke an open polyline (in camera space), clipping each segment to the near
// plane. Used for the berth ring and the water grid.
function strokeCamLine(ctx: CanvasRenderingContext2D, e: Eye, cam: Cam[]) {
  ctx.beginPath();
  for (let i = 1; i < cam.length; i++) {
    let p0 = cam[i - 1];
    let p1 = cam[i];
    if (p0.c < NEAR && p1.c < NEAR) continue;
    if (p0.c < NEAR) p0 = lerpToNear(p0, p1);
    else if (p1.c < NEAR) p1 = lerpToNear(p1, p0);
    ctx.moveTo(projX(e, p0), projY(e, p0));
    ctx.lineTo(projX(e, p1), projY(e, p1));
  }
  ctx.stroke();
}

export function renderCockpit(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  s: BoatState,
  world: World,
  env: Environment,
  p: BoatParams,
) {
  const e = makeEye(w, h, s);
  drawSkyAndWater(ctx, e);
  drawWaterGrid(ctx, e);
  drawLand(ctx, e, world);
  drawTerminals(ctx, e, world);
  drawBow(ctx, e, s, p);
  drawCompassRibbon(ctx, e);
  drawEnvBadge(ctx, e, s, env);
}

function drawSkyAndWater(ctx: CanvasRenderingContext2D, e: Eye) {
  const hy = Math.max(0, Math.min(e.hgt, e.horizonY));
  // Sky
  const sky = ctx.createLinearGradient(0, 0, 0, hy);
  sky.addColorStop(0, "#0d2a3e");
  sky.addColorStop(1, "#9fc0cf");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, e.w, hy);
  // Water
  const sea = ctx.createLinearGradient(0, hy, 0, e.hgt);
  sea.addColorStop(0, "#1d5163"); // hazy at the horizon
  sea.addColorStop(1, "#072d3a"); // dark underfoot
  ctx.fillStyle = sea;
  ctx.fillRect(0, hy, e.w, e.hgt - hy);
}

// Faint world-aligned grid on the water — a strong motion/turn cue for handling.
function drawWaterGrid(ctx: CanvasRenderingContext2D, e: Eye) {
  const SP = 25; // m
  const REACH = 320; // m around the boat
  const cx = Math.round(e.x / SP) * SP;
  const cy = Math.round(e.y / SP) * SP;
  ctx.strokeStyle = "rgba(150,195,210,0.14)";
  ctx.lineWidth = 1;
  for (let gx = cx - REACH; gx <= cx + REACH; gx += SP) {
    const line: Cam[] = [];
    for (let gy = cy - REACH; gy <= cy + REACH; gy += SP)
      line.push(toCam(e, gx, gy, 0));
    strokeCamLine(ctx, e, line);
  }
  for (let gy = cy - REACH; gy <= cy + REACH; gy += SP) {
    const line: Cam[] = [];
    for (let gx = cx - REACH; gx <= cx + REACH; gx += SP)
      line.push(toCam(e, gx, gy, 0));
    strokeCamLine(ctx, e, line);
  }
}

// Shorelines as low banks: each shoreline edge becomes a vertical wall, drawn
// far-to-near (painter's order) so nearer banks occlude farther ones.
function drawLand(ctx: CanvasRenderingContext2D, e: Eye, world: World) {
  interface Wall { cam: Cam[]; depth: number; top: Cam[] }
  const walls: Wall[] = [];
  for (const land of world.land) {
    const pts = land.points;
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[(i + 1) % pts.length];
      const base0 = toCam(e, ax, ay, 0);
      const base1 = toCam(e, bx, by, 0);
      if (base0.c < NEAR && base1.c < NEAR) continue;
      const top0 = toCam(e, ax, ay, LAND_H);
      const top1 = toCam(e, bx, by, LAND_H);
      walls.push({
        cam: [base0, base1, top1, top0],
        top: [top0, top1],
        depth: (base0.c + base1.c) / 2,
      });
    }
  }
  walls.sort((p, q) => q.depth - p.depth);
  for (const wll of walls) {
    fillCamPoly(ctx, e, wll.cam, "#243a30");
    // Lit top edge so the bank reads as a ridge against the sky.
    ctx.strokeStyle = "rgba(140,180,150,0.85)";
    ctx.lineWidth = 1.5;
    strokeCamLine(ctx, e, wll.top);
  }
}

function drawTerminals(ctx: CanvasRenderingContext2D, e: Eye, world: World) {
  // Berth rings + heading ticks + labels.
  for (const term of world.terminals) {
    const b = term.berth;
    const ring: Cam[] = [];
    const N = 40;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      ring.push(toCam(e, b.x + Math.cos(a) * b.posTol, b.y + Math.sin(a) * b.posTol, 0));
    }
    ctx.strokeStyle = "rgba(120,230,150,0.9)";
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 5]);
    strokeCamLine(ctx, e, ring);
    ctx.setLineDash([]);
    // Heading tick: which way to be pointing when berthed.
    const tick = [
      toCam(e, b.x, b.y, 0),
      toCam(e, b.x + Math.cos(b.heading) * b.posTol * 1.6, b.y + Math.sin(b.heading) * b.posTol * 1.6, 0),
    ];
    strokeCamLine(ctx, e, tick);

    // Floating label above the berth.
    const lc = toCam(e, b.x, b.y, 6);
    if (lc.c >= NEAR) {
      const X = projX(e, lc);
      const Y = projY(e, lc);
      ctx.fillStyle = "rgba(220,245,225,0.95)";
      ctx.font = "bold 12px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(term.name, X, Y);
    }
  }

  // Fender piles as vertical posts, far-to-near.
  const piles = [...world.piles].map((pl) => ({ pl, c: toCam(e, pl.x, pl.y, 0) }));
  piles.sort((p, q) => q.c.c - p.c.c);
  for (const { pl, c } of piles) {
    if (c.c < NEAR) continue;
    const top = toCam(e, pl.x, pl.y, PILE_H);
    const Xb = projX(e, c);
    const Yb = projY(e, c);
    const Xt = projX(e, top);
    const Yt = projY(e, top);
    const halfW = Math.max(1.5, (pl.radius * e.focal) / c.c);
    const g = ctx.createLinearGradient(0, Yt, 0, Yb);
    g.addColorStop(0, "#7a6244");
    g.addColorStop(1, "#3d301d");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(Xb - halfW, Yb);
    ctx.lineTo(Xt - halfW, Yt);
    ctx.lineTo(Xt + halfW, Yt);
    ctx.lineTo(Xb + halfW, Yb);
    ctx.closePath();
    ctx.fill();
    // Cap + waterline foam.
    ctx.fillStyle = "#8a7150";
    ctx.beginPath();
    ctx.ellipse(Xt, Yt, halfW, halfW * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(220,240,245,0.5)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(Xb, Yb, halfW * 1.3, halfW * 0.5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}

// The boat's own bow, projected from the REAL hull so the deck and spray sit
// where the bow actually is — not a screen-fixed decal. We draw the flared
// forward hull (waterline up to the deck rail), the foredeck on top, a rail +
// jackstaff, and spray off the cutwater when making way.
function drawBow(
  ctx: CanvasRenderingContext2D,
  e: Eye,
  s: BoatState,
  p: BoatParams,
) {
  const cosh = Math.cos(s.heading);
  const sinh = Math.sin(s.heading);
  const hb = p.beam / 2;
  const nose = p.length / 2; // bow tip, forward of centre
  const sh = 0.7 * nose; // where the hull reaches full beam
  const deckZ = 1.6; // low foredeck height above the waterline

  // body frame (forward x, port y, up z) -> camera space
  const bc = (fx: number, py: number, z: number): Cam =>
    toCam(e, s.x + fx * cosh - py * sinh, s.y + fx * sinh + py * cosh, z);

  // Flared hull sides: the waterline edge up to the deck rail, both sides.
  for (const sgn of [1, -1]) {
    fillCamPoly(ctx, e, [
      bc(nose, 0, 0),
      bc(sh, sgn * hb, 0),
      bc(sh, sgn * hb, deckZ),
      bc(nose, 0, deckZ),
    ], "#9aa6ad");
  }

  // Foredeck top, tapering from the after frames to the nose. The after points
  // sit behind the eye and get clipped to the near plane, filling the bottom.
  fillCamPoly(ctx, e, [
    bc(nose, 0, deckZ),
    bc(sh, hb, deckZ),
    bc(0, hb, deckZ),
    bc(0, -hb, deckZ),
    bc(sh, -hb, deckZ),
  ], "#d3dade");

  // Rail outline + centre jackstaff (a clear bow-direction cue).
  ctx.strokeStyle = "rgba(70,82,88,0.7)";
  ctx.lineWidth = 2;
  strokeCamLine(ctx, e, [
    bc(0, hb, deckZ), bc(sh, hb, deckZ), bc(nose, 0, deckZ),
    bc(sh, -hb, deckZ), bc(0, -hb, deckZ),
  ]);
  const jb = bc(nose - 1.2, 0, deckZ);
  const jt = bc(nose - 1.2, 0, deckZ + 1.6);
  if (jb.c >= NEAR && jt.c >= NEAR) {
    ctx.strokeStyle = "rgba(40,50,55,0.75)";
    ctx.beginPath();
    ctx.moveTo(projX(e, jb), projY(e, jb));
    ctx.lineTo(projX(e, jt), projY(e, jt));
    ctx.stroke();
    ctx.fillStyle = "#ffcf33";
    ctx.beginPath();
    ctx.arc(projX(e, jt), projY(e, jt), 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Spray off the cutwater (waterline nose), sized in metres so it stays glued
  // to the bow as the boat speeds up.
  const speed = Math.hypot(s.u, s.v);
  if (speed > 0.5) {
    const tip = bc(nose, 0, 0);
    if (tip.c >= NEAR) {
      const Xt = projX(e, tip);
      const Yt = projY(e, tip);
      const sc = e.focal / tip.c; // px per metre at the bow
      const fan = (1.0 + speed * 0.12) * sc;
      const up = (0.5 + speed * 0.05) * sc;
      ctx.fillStyle = `rgba(232,246,250,${Math.min(0.55, 0.15 + speed * 0.05)})`;
      for (const dir of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(Xt, Yt);
        ctx.quadraticCurveTo(Xt + dir * fan * 0.5, Yt - up, Xt + dir * fan, Yt - up * 0.25);
        ctx.quadraticCurveTo(Xt + dir * fan * 0.55, Yt + up * 0.3, Xt, Yt);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
}

// A heading tape along the horizon: ticks land exactly where each bearing sits
// in the world, so it reads like a real bridge compass card.
function drawCompassRibbon(ctx: CanvasRenderingContext2D, e: Eye) {
  const y = Math.max(14, Math.min(e.hgt - 40, e.horizonY));
  ctx.save();
  ctx.textAlign = "center";
  for (let deg = 0; deg < 360; deg += 10) {
    // Compass deg -> world angle (CCW from +x). north(0)= +y => angle PI/2.
    const phi = (Math.PI / 2) - (deg * Math.PI) / 180;
    const far = toCam(e, e.x + Math.cos(phi) * 6000, e.y + Math.sin(phi) * 6000, 0);
    if (far.c < NEAR) continue;
    const X = projX(e, far);
    if (X < 8 || X > e.w - 8) continue;
    const major = deg % 30 === 0;
    ctx.strokeStyle = "rgba(255,255,255,0.65)";
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(X, y - (major ? 10 : 6));
    ctx.lineTo(X, y);
    ctx.stroke();
    if (major) {
      const card = { 0: "N", 90: "E", 180: "S", 270: "W" } as Record<number, string>;
      ctx.fillStyle = card[deg] ? "#ffd98a" : "rgba(230,245,250,0.85)";
      ctx.font = card[deg] ? "bold 13px system-ui" : "11px system-ui";
      ctx.fillText(card[deg] ?? String(deg / 10).padStart(2, "0"), X, y - 14);
    }
  }
  // Centre lubber line (where the bow points).
  ctx.strokeStyle = "rgba(255,210,80,0.9)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(e.w / 2, y - 16);
  ctx.lineTo(e.w / 2, y + 8);
  ctx.stroke();
  ctx.restore();
}

// Small relative wind + current dial, top-right, oriented to the bow (up = ahead).
function drawEnvBadge(
  ctx: CanvasRenderingContext2D,
  e: Eye,
  s: BoatState,
  env: Environment,
) {
  // Tuck below-left of the corner minimap; the edge throttles own both sides and
  // the instrument panel owns the top-left, so this strip is the clear space.
  const r = 28;
  const cx = e.w - 230;
  const cy = 150;
  ctx.save();
  ctx.fillStyle = "rgba(8,22,28,0.7)";
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.25)";
  ctx.lineWidth = 1;
  ctx.stroke();
  // Bow marker (up).
  ctx.fillStyle = "rgba(255,255,255,0.5)";
  ctx.font = "9px system-ui";
  ctx.textAlign = "center";
  ctx.fillText("BOW", cx, cy - r + 9);

  // Draw a vector relative to the bow. world angle -> relative-to-heading,
  // up = ahead, right = starboard.
  const drawVec = (vx: number, vy: number, color: string, label: string) => {
    const sp = Math.hypot(vx, vy);
    if (sp < 0.2) return;
    const ang = Math.atan2(vy, vx); // world, CCW from +x
    const rel = ang - s.heading; // 0 = dead ahead
    // ahead -> up(screen -y); starboard(right) -> +x
    const ex = Math.sin(rel);
    const ey = -Math.cos(rel);
    const len = Math.min(r - 6, 6 + sp * 2.2);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + ex * len, cy + ey * len);
    ctx.stroke();
    const ha = Math.atan2(ey, ex);
    const hx = cx + ex * len;
    const hy = cy + ey * len;
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.lineTo(hx - 6 * Math.cos(ha - 0.5), hy - 6 * Math.sin(ha - 0.5));
    ctx.lineTo(hx - 6 * Math.cos(ha + 0.5), hy - 6 * Math.sin(ha + 0.5));
    ctx.closePath();
    ctx.fill();
    void label;
  };
  drawVec(env.windX, env.windY, "rgba(255,255,255,0.85)", "W");
  drawVec(env.currentX, env.currentY, "rgba(120,200,230,0.9)", "C");

  ctx.fillStyle = "rgba(230,245,250,0.85)";
  ctx.font = "9px ui-monospace, monospace";
  ctx.textAlign = "center";
  const windKn = Math.hypot(env.windX, env.windY) * MS_TO_KNOTS;
  const curKn = Math.hypot(env.currentX, env.currentY) * MS_TO_KNOTS;
  ctx.fillText(`W${windKn.toFixed(0)} C${curKn.toFixed(1)}`, cx, cy + r + 12);
  ctx.restore();
}
