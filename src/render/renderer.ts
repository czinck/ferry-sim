// Top-down world renderer. Camera follows the boat; north is up. Everything is
// drawn in CSS pixels (the loop applies devicePixelRatio to the context).

import type { BoatState, BoatParams } from "../sim/boat.ts";
import type { World } from "../sim/world.ts";
import type { Environment } from "../sim/environment.ts";

export interface View {
  w: number; // logical (CSS) width
  h: number; // logical height
  scale: number; // pixels per metre
}

export function computeView(w: number, h: number): View {
  const scale = Math.min(w, h) / 150; // ~150 m across the short axis
  return { w, h, scale };
}

function project(
  view: View,
  camX: number,
  camY: number,
  wx: number,
  wy: number,
): [number, number] {
  return [
    view.w / 2 + (wx - camX) * view.scale,
    view.h / 2 - (wy - camY) * view.scale, // flip Y: north up
  ];
}

export function renderWorld(
  ctx: CanvasRenderingContext2D,
  view: View,
  s: BoatState,
  world: World,
  env: Environment,
  p: BoatParams,
) {
  const camX = s.x;
  const camY = s.y;

  // Water
  ctx.fillStyle = "#0b3a4a";
  ctx.fillRect(0, 0, view.w, view.h);

  drawCurrentField(ctx, view, camX, camY, env);
  drawBerth(ctx, view, camX, camY, world);
  drawPiles(ctx, view, camX, camY, world);
  drawWake(ctx, view, camX, camY, s, p);
  drawBoat(ctx, view, camX, camY, s, p);
  drawWindArrow(ctx, view, env);
}

function drawCurrentField(
  ctx: CanvasRenderingContext2D,
  view: View,
  camX: number,
  camY: number,
  env: Environment,
) {
  const speed = Math.hypot(env.currentX, env.currentY);
  if (speed < 0.05) return;
  const ang = Math.atan2(env.currentY, env.currentX);
  const spacing = 26; // metres between arrows
  ctx.strokeStyle = "rgba(120,180,200,0.28)";
  ctx.lineWidth = 1.5;
  const len = Math.min(18, 6 + speed * 5);
  const startX = Math.floor((camX - 150) / spacing) * spacing;
  const startY = Math.floor((camY - 150) / spacing) * spacing;
  for (let wx = startX; wx < camX + 150; wx += spacing) {
    for (let wy = startY; wy < camY + 150; wy += spacing) {
      const [sx, sy] = project(view, camX, camY, wx, wy);
      const dx = Math.cos(ang) * len;
      const dy = -Math.sin(ang) * len;
      ctx.beginPath();
      ctx.moveTo(sx - dx / 2, sy - dy / 2);
      ctx.lineTo(sx + dx / 2, sy + dy / 2);
      // arrowhead
      const hx = sx + dx / 2;
      const hy = sy + dy / 2;
      const a = Math.atan2(dy, dx);
      ctx.lineTo(hx - 5 * Math.cos(a - 0.4), hy - 5 * Math.sin(a - 0.4));
      ctx.moveTo(hx, hy);
      ctx.lineTo(hx - 5 * Math.cos(a + 0.4), hy - 5 * Math.sin(a + 0.4));
      ctx.stroke();
    }
  }
}

function drawBerth(
  ctx: CanvasRenderingContext2D,
  view: View,
  camX: number,
  camY: number,
  world: World,
) {
  const b = world.berth;
  const [sx, sy] = project(view, camX, camY, b.x, b.y);
  const r = b.posTol * view.scale;
  ctx.save();
  ctx.strokeStyle = "rgba(120,230,150,0.85)";
  ctx.setLineDash([6, 5]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(sx, sy, r, 0, Math.PI * 2);
  ctx.stroke();
  // heading tick toward desired heading
  ctx.setLineDash([]);
  const hx = Math.cos(b.heading);
  const hy = -Math.sin(b.heading);
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx + hx * r, sy + hy * r);
  ctx.stroke();
  ctx.restore();
}

function drawPiles(
  ctx: CanvasRenderingContext2D,
  view: View,
  camX: number,
  camY: number,
  world: World,
) {
  ctx.fillStyle = "#5a4631";
  ctx.strokeStyle = "#2e2415";
  ctx.lineWidth = 1;
  for (const pile of world.piles) {
    const [sx, sy] = project(view, camX, camY, pile.x, pile.y);
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(2.5, pile.radius * view.scale), 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

function drawWake(
  ctx: CanvasRenderingContext2D,
  view: View,
  camX: number,
  camY: number,
  s: BoatState,
  p: BoatParams,
) {
  const speed = Math.hypot(s.u, s.v);
  if (speed < 0.4) return;
  // Stern point
  const fx = Math.cos(s.heading);
  const fy = Math.sin(s.heading);
  const px = -Math.sin(s.heading);
  const py = Math.cos(s.heading);
  const sternX = s.x - fx * (p.length / 2);
  const sternY = s.y - fy * (p.length / 2);
  const [sx, sy] = project(view, camX, camY, sternX, sternY);
  // World velocity = u*forward + v*port.
  const mvx = s.u * fx + s.v * px;
  const mvy = s.u * fy + s.v * py;
  // Convert to screen direction (Y is flipped); the wake trails opposite motion.
  let smx = -mvx;
  let smy = mvy;
  const slen = Math.hypot(smx, smy) || 1;
  smx /= slen;
  smy /= slen;
  const trail = Math.min(60, speed * 8);
  const grad = ctx.createLinearGradient(
    sx,
    sy,
    sx + smx * trail,
    sy + smy * trail,
  );
  grad.addColorStop(0, "rgba(220,240,245,0.5)");
  grad.addColorStop(1, "rgba(220,240,245,0)");
  ctx.strokeStyle = grad;
  ctx.lineWidth = Math.max(3, p.beam * view.scale * 0.5);
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx + smx * trail, sy + smy * trail);
  ctx.stroke();
}

function drawBoat(
  ctx: CanvasRenderingContext2D,
  view: View,
  camX: number,
  camY: number,
  s: BoatState,
  p: BoatParams,
) {
  const fx = Math.cos(s.heading);
  const fy = Math.sin(s.heading);
  const px = -Math.sin(s.heading);
  const py = Math.cos(s.heading);
  const hl = p.length / 2;
  const hb = p.beam / 2;

  // Hull outline: pointed bow + square stern (a simple ferry silhouette).
  const pts: [number, number][] = [
    [hl, 0], // bow tip
    [hl * 0.7, hb],
    [-hl, hb],
    [-hl, -hb],
    [hl * 0.7, -hb],
  ];
  ctx.beginPath();
  pts.forEach(([a, b], i) => {
    const wx = s.x + a * fx + b * px;
    const wy = s.y + a * fy + b * py;
    const [sx, sy] = project(view, camX, camY, wx, wy);
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  });
  ctx.closePath();
  ctx.fillStyle = "#e8ecef";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#1b3a4b";
  ctx.stroke();

  // Cabin (dark) toward the bow third.
  ctx.beginPath();
  const cab: [number, number][] = [
    [hl * 0.45, hb * 0.6],
    [-hl * 0.1, hb * 0.6],
    [-hl * 0.1, -hb * 0.6],
    [hl * 0.45, -hb * 0.6],
  ];
  cab.forEach(([a, b], i) => {
    const wx = s.x + a * fx + b * px;
    const wy = s.y + a * fy + b * py;
    const [sx, sy] = project(view, camX, camY, wx, wy);
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  });
  ctx.closePath();
  ctx.fillStyle = "#16586e";
  ctx.fill();

  // Bow marker
  const [bx, by] = project(
    view,
    camX,
    camY,
    s.x + hl * 0.85 * fx,
    s.y + hl * 0.85 * fy,
  );
  ctx.fillStyle = "#ffcf33";
  ctx.beginPath();
  ctx.arc(bx, by, 3, 0, Math.PI * 2);
  ctx.fill();
}

function drawWindArrow(
  ctx: CanvasRenderingContext2D,
  view: View,
  env: Environment,
) {
  const speed = Math.hypot(env.windX, env.windY);
  if (speed < 0.3) return;
  // Fixed compass widget top-centre showing where the wind blows TO.
  const cx = view.w / 2;
  const cy = 34;
  const ang = Math.atan2(env.windY, env.windX);
  const dx = Math.cos(ang) * 18;
  const dy = -Math.sin(ang) * 18;
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.8)";
  ctx.fillStyle = "rgba(255,255,255,0.8)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - dx, cy - dy);
  ctx.lineTo(cx + dx, cy + dy);
  ctx.stroke();
  const a = Math.atan2(dy, dx);
  ctx.beginPath();
  ctx.moveTo(cx + dx, cy + dy);
  ctx.lineTo(cx + dx - 7 * Math.cos(a - 0.4), cy + dy - 7 * Math.sin(a - 0.4));
  ctx.lineTo(cx + dx - 7 * Math.cos(a + 0.4), cy + dy - 7 * Math.sin(a + 0.4));
  ctx.closePath();
  ctx.fill();
  ctx.font = "11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("WIND", cx, cy + 26);
  ctx.restore();
}
