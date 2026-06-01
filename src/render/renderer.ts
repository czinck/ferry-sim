// Top-down world renderer. Camera follows the boat; north is up; zoom is set by
// "metres across the short axis". Everything is drawn in CSS pixels (the loop
// applies devicePixelRatio to the context).

import type { BoatState, BoatParams } from "../sim/boat.ts";
import type { World } from "../sim/world.ts";
import type { Environment } from "../sim/environment.ts";

export interface View {
  w: number;
  h: number;
  scale: number; // pixels per metre
  rot: number; // world-rotation applied around the boat (0 = north up)
}

export function computeView(
  w: number,
  h: number,
  metersAcross: number,
  rot = 0,
): View {
  return { w, h, scale: Math.min(w, h) / metersAcross, rot };
}

function project(
  view: View,
  camX: number,
  camY: number,
  wx: number,
  wy: number,
): [number, number] {
  const dx = wx - camX;
  const dy = wy - camY;
  const c = Math.cos(view.rot);
  const s = Math.sin(view.rot);
  const rx = dx * c - dy * s;
  const ry = dx * s + dy * c;
  return [
    view.w / 2 + rx * view.scale,
    view.h / 2 - ry * view.scale, // flip Y (north up before rotation)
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

  ctx.fillStyle = "#0b3a4a"; // water
  ctx.fillRect(0, 0, view.w, view.h);

  // Current arrows first so the land fill below hides the ones over land.
  drawCurrentField(ctx, view, camX, camY, env);
  drawLand(ctx, view, camX, camY, world);
  drawTerminals(ctx, view, camX, camY, world);
  drawWake(ctx, view, camX, camY, s, p);
  drawBoat(ctx, view, camX, camY, s, p);
  drawWindArrow(ctx, view, env);
  if (Math.abs(view.rot) > 1e-3) drawNorthArrow(ctx, view);
}

// Small compass needle so north is clear when the view is rotated (boat-up).
function drawNorthArrow(ctx: CanvasRenderingContext2D, view: View) {
  const cx = view.w / 2 - 78;
  const cy = 86;
  const ang = Math.PI / 2 + view.rot; // world north, rotated into the view
  const dx = Math.cos(ang) * 15;
  const dy = -Math.sin(ang) * 15;
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.7)";
  ctx.fillStyle = "rgba(255,120,120,0.9)";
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
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = "bold 11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("N", cx + dx * 1.5, cy + dy * 1.5 + 4);
  ctx.restore();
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
  const metersAcross = Math.min(view.w, view.h) / view.scale;
  const spacing = metersAcross / 9; // ~constant arrow count regardless of zoom
  const reach = metersAcross; // cover the view
  ctx.strokeStyle = "rgba(120,180,200,0.28)";
  ctx.lineWidth = 1.5;
  const len = Math.min(22, 8 + speed * 5);
  const startX = Math.floor((camX - reach) / spacing) * spacing;
  const startY = Math.floor((camY - reach) / spacing) * spacing;
  for (let wx = startX; wx < camX + reach; wx += spacing) {
    for (let wy = startY; wy < camY + reach; wy += spacing) {
      const [sx, sy] = project(view, camX, camY, wx, wy);
      const dx = Math.cos(ang) * len;
      const dy = -Math.sin(ang) * len;
      ctx.beginPath();
      ctx.moveTo(sx - dx / 2, sy - dy / 2);
      ctx.lineTo(sx + dx / 2, sy + dy / 2);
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

function drawLand(
  ctx: CanvasRenderingContext2D,
  view: View,
  camX: number,
  camY: number,
  world: World,
) {
  for (const land of world.land) {
    ctx.beginPath();
    land.points.forEach(([wx, wy], i) => {
      const [sx, sy] = project(view, camX, camY, wx, wy);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    });
    ctx.closePath();
    ctx.fillStyle = "#2b3b33"; // land
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#7fae8a"; // shoreline
    ctx.stroke();
  }
}

function drawTerminals(
  ctx: CanvasRenderingContext2D,
  view: View,
  camX: number,
  camY: number,
  world: World,
) {
  for (const term of world.terminals) {
    // Piles
    ctx.fillStyle = "#5a4631";
    ctx.strokeStyle = "#2e2415";
    ctx.lineWidth = 1;
    for (const pile of term.piles) {
      const [sx, sy] = project(view, camX, camY, pile.x, pile.y);
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(2, pile.radius * view.scale), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Berth target ring + desired-heading tick
    const b = term.berth;
    const [bx, by] = project(view, camX, camY, b.x, b.y);
    const r = b.posTol * view.scale;
    ctx.save();
    ctx.strokeStyle = "rgba(120,230,150,0.85)";
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.cos(b.heading) * r, by - Math.sin(b.heading) * r);
    ctx.stroke();
    ctx.restore();

    // Label
    ctx.fillStyle = "rgba(220,240,245,0.92)";
    ctx.font = "bold 12px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(term.name, bx, by - r - 8);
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
  const fx = Math.cos(s.heading);
  const fy = Math.sin(s.heading);
  const px = -Math.sin(s.heading);
  const py = Math.cos(s.heading);
  const sternX = s.x - fx * (p.length / 2);
  const sternY = s.y - fy * (p.length / 2);
  const [sx, sy] = project(view, camX, camY, sternX, sternY);
  const mvx = s.u * fx + s.v * px;
  const mvy = s.u * fy + s.v * py;
  let smx = -mvx;
  let smy = mvy;
  const slen = Math.hypot(smx, smy) || 1;
  smx /= slen;
  smy /= slen;
  const trail = Math.min(70, speed * 8) * Math.min(1, view.scale / 4);
  const grad = ctx.createLinearGradient(sx, sy, sx + smx * trail, sy + smy * trail);
  grad.addColorStop(0, "rgba(220,240,245,0.5)");
  grad.addColorStop(1, "rgba(220,240,245,0)");
  ctx.strokeStyle = grad;
  ctx.lineWidth = Math.max(2, p.beam * view.scale * 0.5);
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

  const outline: [number, number][] = [
    [hl, 0],
    [hl * 0.7, hb],
    [-hl, hb],
    [-hl, -hb],
    [hl * 0.7, -hb],
  ];
  tracePoly(ctx, view, camX, camY, s, fx, fy, px, py, outline);
  ctx.fillStyle = "#e8ecef";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#1b3a4b";
  ctx.stroke();

  const cabin: [number, number][] = [
    [hl * 0.45, hb * 0.6],
    [-hl * 0.1, hb * 0.6],
    [-hl * 0.1, -hb * 0.6],
    [hl * 0.45, -hb * 0.6],
  ];
  tracePoly(ctx, view, camX, camY, s, fx, fy, px, py, cabin);
  ctx.fillStyle = "#16586e";
  ctx.fill();

  const [bx, by] = project(view, camX, camY, s.x + hl * 0.85 * fx, s.y + hl * 0.85 * fy);
  ctx.fillStyle = "#ffcf33";
  ctx.beginPath();
  ctx.arc(bx, by, 3, 0, Math.PI * 2);
  ctx.fill();
}

function tracePoly(
  ctx: CanvasRenderingContext2D,
  view: View,
  camX: number,
  camY: number,
  s: BoatState,
  fx: number,
  fy: number,
  px: number,
  py: number,
  pts: [number, number][],
) {
  ctx.beginPath();
  pts.forEach(([a, b], i) => {
    const [sx, sy] = project(view, camX, camY, s.x + a * fx + b * px, s.y + a * fy + b * py);
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  });
  ctx.closePath();
}

function drawWindArrow(ctx: CanvasRenderingContext2D, view: View, env: Environment) {
  const speed = Math.hypot(env.windX, env.windY);
  if (speed < 0.3) return;
  const cx = view.w / 2;
  const cy = 86;
  const ang = Math.atan2(env.windY, env.windX) + view.rot; // rotate with the view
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
