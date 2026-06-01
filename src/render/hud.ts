// HUD: the throttle/rudder widgets (the same ones the pointer drives) plus
// instrument readouts and the docking result.

import { MS_TO_KNOTS, type BoatState, type BoatParams } from "../sim/boat.ts";
import type { Environment } from "../sim/environment.ts";
import type { EngineCommand } from "../sim/forces.ts";
import type { ControlLayout, VTrack, HTrack } from "../controls/input.ts";
import { landingRating, type DockResult } from "../game/scoring.ts";
import type { World } from "../sim/world.ts";

export interface HudInfo {
  scenarioName: string;
  dock: DockResult | null;
  docked: boolean;
}

export function drawHud(
  ctx: CanvasRenderingContext2D,
  layout: ControlLayout,
  cmd: EngineCommand,
  s: BoatState,
  env: Environment,
  _p: BoatParams,
  info: HudInfo,
) {
  drawVThrottle(ctx, layout.port, layout, cmd.portThrottle, "P");
  drawVThrottle(ctx, layout.stbd, layout, cmd.stbdThrottle, "S");
  drawRudder(ctx, layout.rudder, layout, cmd.rudder);
  drawInstruments(ctx, s, env, info);
  if (info.docked && info.dock) drawResult(ctx, info.dock);
}

function drawVThrottle(
  ctx: CanvasRenderingContext2D,
  t: VTrack,
  layout: ControlLayout,
  value: number,
  label: string,
) {
  const hw = layout.trackHalfWidth;
  const center = (t.top + t.bottom) / 2;
  const half = (t.bottom - t.top) / 2;

  // Track
  roundRect(ctx, t.cx - hw, t.top, hw * 2, t.bottom - t.top, hw);
  ctx.fillStyle = "rgba(10,25,32,0.7)";
  ctx.fill();
  // Ahead/astern zones
  ctx.fillStyle = "rgba(60,170,90,0.18)";
  ctx.fillRect(t.cx - hw, t.top, hw * 2, half);
  ctx.fillStyle = "rgba(200,70,60,0.18)";
  ctx.fillRect(t.cx - hw, center, hw * 2, half);
  // Neutral detent line
  ctx.strokeStyle = "rgba(255,255,255,0.5)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(t.cx - hw, center);
  ctx.lineTo(t.cx + hw, center);
  ctx.stroke();

  // Knob
  const ky = center - value * half;
  ctx.beginPath();
  ctx.arc(t.cx, ky, layout.knobR * 0.6, 0, Math.PI * 2);
  ctx.fillStyle = value >= 0 ? "#3fbf6a" : "#d6493c";
  ctx.fill();
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 2;
  ctx.stroke();

  // Labels
  ctx.fillStyle = "#fff";
  ctx.font = "bold 13px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(label, t.cx, t.top - 8);
  ctx.font = "11px system-ui, sans-serif";
  ctx.fillText(`${Math.round(value * 100)}%`, t.cx, t.bottom + 16);
}

function drawRudder(
  ctx: CanvasRenderingContext2D,
  t: HTrack,
  layout: ControlLayout,
  value: number,
) {
  const hw = layout.trackHalfWidth * 0.8;
  const center = (t.left + t.right) / 2;
  const half = (t.right - t.left) / 2;

  roundRect(ctx, t.left, t.cy - hw, t.right - t.left, hw * 2, hw);
  ctx.fillStyle = "rgba(10,25,32,0.7)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.5)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(center, t.cy - hw);
  ctx.lineTo(center, t.cy + hw);
  ctx.stroke();

  const kx = center - value * half; // wheel to port (+) moves knob left
  ctx.beginPath();
  ctx.arc(kx, t.cy, hw * 0.85, 0, Math.PI * 2);
  ctx.fillStyle = "#d9a441";
  ctx.fill();
  ctx.strokeStyle = "#fff";
  ctx.stroke();

  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = "11px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("PORT", t.left, t.cy - hw - 6);
  ctx.textAlign = "right";
  ctx.fillText("STBD", t.right, t.cy - hw - 6);
  ctx.textAlign = "center";
  ctx.fillText("RUDDER", center, t.cy + hw + 14);
}

function drawInstruments(
  ctx: CanvasRenderingContext2D,
  s: BoatState,
  env: Environment,
  info: HudInfo,
) {
  const speedKn = Math.hypot(s.u, s.v) * MS_TO_KNOTS;
  const sogRaw = (s.u >= 0 ? 1 : -1) * speedKn; // sign by ahead/astern surge
  const sog = Math.abs(sogRaw) < 0.05 ? 0 : sogRaw; // avoid "-0.0"
  const heading = toCompass(s.heading);
  const windKn = Math.hypot(env.windX, env.windY) * MS_TO_KNOTS;
  const windDir = toCompass(Math.atan2(env.windY, env.windX));
  const curKn = Math.hypot(env.currentX, env.currentY) * MS_TO_KNOTS;
  const curDir = toCompass(Math.atan2(env.currentY, env.currentX));

  const lines = [
    info.scenarioName,
    "",
    `SOG   ${sog.toFixed(1)} kn`,
    `HDG   ${Math.round(heading).toString().padStart(3, "0")}°`,
    `WIND  ${windKn.toFixed(0)} kn → ${Math.round(windDir).toString().padStart(3, "0")}°`,
    `CUR   ${curKn.toFixed(1)} kn → ${Math.round(curDir).toString().padStart(3, "0")}°`,
  ];

  ctx.save();
  ctx.font = "13px ui-monospace, monospace";
  ctx.textAlign = "left";
  let maxW = 0;
  for (const l of lines) maxW = Math.max(maxW, ctx.measureText(l).width);
  const pad = 10;
  const x = 14;
  const y = 14;
  roundRect(ctx, x, y, maxW + pad * 2, lines.length * 18 + pad, 8);
  ctx.fillStyle = "rgba(8,22,28,0.9)";
  ctx.fill();
  ctx.fillStyle = "#cfe8f0";
  lines.forEach((l, i) => {
    ctx.fillStyle = i === 0 ? "#9fe0b0" : "#cfe8f0";
    ctx.fillText(l, x + pad, y + pad + 14 + i * 18);
  });
  ctx.restore();
}

function drawResult(ctx: CanvasRenderingContext2D, d: DockResult) {
  const w = ctx.canvas.clientWidth || ctx.canvas.width;
  const h = ctx.canvas.clientHeight || ctx.canvas.height;
  const bw = 340;
  const bh = 184;
  const x = (w - bw) / 2;
  const y = (h - bh) / 2;
  roundRect(ctx, x, y, bw, bh, 12);
  ctx.fillStyle = "rgba(8,22,28,0.92)";
  ctx.fill();
  ctx.strokeStyle = "#9fe0b0";
  ctx.lineWidth = 2;
  ctx.stroke();

  const impactKn = d.worstImpact * MS_TO_KNOTS;
  const offFt = d.posError * 3.280_84;

  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.font = "bold 18px system-ui, sans-serif";
  ctx.fillText(`DOCKED — ${d.terminal}`, w / 2, y + 30);

  ctx.font = "bold 42px system-ui, sans-serif";
  ctx.fillStyle = d.score >= 80 ? "#5fe08a" : d.score >= 50 ? "#e0d15f" : "#e08a5f";
  ctx.fillText(`${d.score}`, w / 2, y + 78);

  // The landing in plain language + knots — the line that actually means something.
  ctx.font = "bold 16px system-ui, sans-serif";
  ctx.fillStyle = "#cfe8f0";
  ctx.fillText(landingRating(d.worstImpact), w / 2, y + 108);

  ctx.font = "13px ui-monospace, monospace";
  ctx.fillStyle = "#9fb8c0";
  ctx.fillText(
    `touch ${impactKn.toFixed(1)} kn · ${offFt.toFixed(0)} ft off · ${d.timeSec.toFixed(0)} s`,
    w / 2,
    y + 134,
  );
  ctx.fillStyle = "#9fb8c0";
  ctx.fillText("press R to reset", w / 2, y + 162);
}

// Corner overview of the whole route, the shoreline, terminals and the boat.
export function drawMinimap(
  ctx: CanvasRenderingContext2D,
  w: number,
  _h: number,
  world: World,
  s: BoatState,
  viewMeters: number,
) {
  const pad = 60; // world-metre padding around the bounds
  const b = world.bounds;
  const minX = b.minX - pad;
  const maxX = b.maxX + pad;
  const minY = b.minY - pad;
  const maxY = b.maxY + pad;
  const worldW = maxX - minX;
  const worldH = maxY - minY;

  const mmW = Math.min(180, w * 0.34);
  const mmH = (mmW * worldH) / worldW;
  const boxX = w - mmW - 12;
  const boxY = 12;
  const sc = mmW / worldW;

  const px = (wx: number) => boxX + (wx - minX) * sc;
  const py = (wy: number) => boxY + (maxY - wy) * sc; // flip Y

  ctx.save();
  roundRect(ctx, boxX, boxY, mmW, mmH, 8);
  ctx.fillStyle = "rgba(11,58,74,0.92)"; // water
  ctx.fill();
  ctx.clip(); // keep land + markers inside the box

  for (const land of world.land) {
    ctx.beginPath();
    land.points.forEach(([wx, wy], i) => {
      const X = px(wx);
      const Y = py(wy);
      if (i === 0) ctx.moveTo(X, Y);
      else ctx.lineTo(X, Y);
    });
    ctx.closePath();
    ctx.fillStyle = "#2b3b33";
    ctx.fill();
    ctx.strokeStyle = "rgba(127,174,138,0.8)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Route line + terminals
  ctx.strokeStyle = "rgba(160,210,230,0.7)";
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  world.route.forEach(([wx, wy], i) => {
    const X = px(wx);
    const Y = py(wy);
    if (i === 0) ctx.moveTo(X, Y);
    else ctx.lineTo(X, Y);
  });
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = "#7fe0a0";
  for (const [wx, wy] of world.route) {
    ctx.beginPath();
    ctx.arc(px(wx), py(wy), 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Roughly-visible area
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(px(s.x), py(s.y), (viewMeters / 2) * sc, 0, Math.PI * 2);
  ctx.stroke();

  // Boat
  const hx = Math.cos(s.heading);
  const hy = Math.sin(s.heading);
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px(s.x), py(s.y));
  ctx.lineTo(px(s.x + hx * 90), py(s.y + hy * 90));
  ctx.stroke();
  ctx.fillStyle = "#ffcf33";
  ctx.beginPath();
  ctx.arc(px(s.x), py(s.y), 3.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function toCompass(angleFromEastCCW: number): number {
  let deg = 90 - (angleFromEastCCW * 180) / Math.PI;
  deg = ((deg % 360) + 360) % 360;
  return deg;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
