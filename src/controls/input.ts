// Helm input: on-screen touch/mouse sliders (mobile-first) and keyboard, both
// producing a single EngineCommand. The slider layout is exported so the HUD can
// draw the very widgets the pointer drives.

import type { EngineCommand } from "../sim/forces.ts";

export interface VTrack {
  cx: number;
  top: number;
  bottom: number;
}
export interface HTrack {
  cy: number;
  left: number;
  right: number;
}
export interface ControlLayout {
  port: VTrack; // left edge throttle
  stbd: VTrack; // right edge throttle
  rudder: HTrack; // bottom wheel
  trackHalfWidth: number; // hit/draw half-width of a track
  knobR: number;
}

export function computeLayout(w: number, h: number): ControlLayout {
  const tw = Math.max(26, Math.min(w * 0.05, 44)); // track half-width
  const top = h * 0.1;
  const bottom = h * 0.9;
  const margin = tw + 18;
  return {
    port: { cx: margin, top, bottom },
    stbd: { cx: w - margin, top, bottom },
    rudder: { cy: h - tw - 22, left: w * 0.32, right: w * 0.68 },
    trackHalfWidth: tw,
    knobR: tw * 0.9,
  };
}

const THROTTLE_STEP = 0.1; // keyboard notches the throttle in even 10% steps
const RUDDER_STEP = 0.05; // finer wheel notches for gentle, sustained turns
const DETENT = 0.06; // snap-to-neutral band

// Camera zoom, expressed as metres visible across the short screen axis.
const ZOOM_DEFAULT = 320;
const ZOOM_MIN = 55; // tight, for docking
const ZOOM_MAX = 2600; // the whole route at once

function snapDetent(v: number): number {
  return Math.abs(v) < DETENT ? 0 : v;
}

type DragTarget = "port" | "stbd" | "rudder" | null;

export class InputManager {
  readonly command: EngineCommand = {
    portThrottle: 0,
    stbdThrottle: 0,
    rudder: 0,
    bowThruster: 0,
  };

  private keys = new Set<string>();
  private dragging: DragTarget = null;
  private bowThrusterEnabled: boolean;
  private canvas: HTMLCanvasElement;

  // Zoom: metres across the short axis, plus pinch bookkeeping.
  private viewMeters = ZOOM_DEFAULT;
  private pinch = new Map<number, { x: number; y: number }>();
  private pinchBaseDist = 0;
  private pinchBaseMeters = ZOOM_DEFAULT;

  constructor(canvas: HTMLCanvasElement, opts: { bowThruster?: boolean } = {}) {
    this.canvas = canvas;
    this.bowThrusterEnabled = opts.bowThruster ?? false;
    this.attach();
  }

  setBowThruster(enabled: boolean) {
    this.bowThrusterEnabled = enabled;
  }

  // Return all controls to neutral (used on game reset).
  reset() {
    this.command.portThrottle = 0;
    this.command.stbdThrottle = 0;
    this.command.rudder = 0;
    this.command.bowThruster = 0;
    this.dragging = null;
    this.keys.clear();
    this.pinch.clear();
    this.pinchBaseDist = 0;
  }

  private attach() {
    window.addEventListener("keydown", (e) => {
      const key = e.key.toLowerCase();
      if (key === " ") e.preventDefault();
      // Throttles step in discrete 10% notches on each press (ignore the OS key
      // auto-repeat) so they stay even and snap cleanly to neutral.
      if (!e.repeat) {
        switch (key) {
          case "q": this.stepThrottle("port", +1); break;
          case "a": this.stepThrottle("port", -1); break;
          case "e": this.stepThrottle("stbd", +1); break;
          case "d": this.stepThrottle("stbd", -1); break;
          case "arrowup": this.stepThrottle("both", +1); break;
          case "arrowdown": this.stepThrottle("both", -1); break;
          case "arrowleft": this.stepRudder(+1); break; // wheel to port
          case "arrowright": this.stepRudder(-1); break; // wheel to starboard
          case " ":
            this.command.portThrottle = 0;
            this.command.stbdThrottle = 0;
            break;
        }
      }
      // Zoom keys repeat while held.
      if (key === "+" || key === "=") this.zoomBy(0.9);
      if (key === "-" || key === "_") this.zoomBy(1 / 0.9);
      this.keys.add(key);
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.key.toLowerCase()));

    const c = this.canvas;
    c.addEventListener("pointerdown", (e) => this.onPointerDown(e));
    c.addEventListener("pointermove", (e) => this.onPointerMove(e));
    const end = (e: PointerEvent) => this.onPointerUp(e);
    c.addEventListener("pointerup", end);
    c.addEventListener("pointercancel", end);
    c.addEventListener("pointerleave", end);
    c.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.zoomBy(Math.exp(e.deltaY * 0.0012));
      },
      { passive: false },
    );
  }

  getViewMeters(): number {
    return this.viewMeters;
  }

  private zoomBy(factor: number) {
    this.viewMeters = Math.max(
      ZOOM_MIN,
      Math.min(ZOOM_MAX, this.viewMeters * factor),
    );
  }

  private localPos(e: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private layout() {
    const rect = this.canvas.getBoundingClientRect();
    return computeLayout(rect.width, rect.height);
  }

  private vTrackValue(t: VTrack, y: number): number {
    const half = (t.bottom - t.top) / 2;
    const center = (t.bottom + t.top) / 2;
    return snapDetent(Math.max(-1, Math.min(1, (center - y) / half)));
  }
  private hTrackValue(t: HTrack, x: number): number {
    const half = (t.right - t.left) / 2;
    const center = (t.right + t.left) / 2;
    // Wheel to PORT (left) is +1.
    return snapDetent(Math.max(-1, Math.min(1, (center - x) / half)));
  }

  private hitVTrack(t: VTrack, x: number, y: number, hw: number): boolean {
    return (
      x >= t.cx - hw - 12 &&
      x <= t.cx + hw + 12 &&
      y >= t.top - 30 &&
      y <= t.bottom + 30
    );
  }
  private hitHTrack(t: HTrack, x: number, y: number, hw: number): boolean {
    return (
      y >= t.cy - hw - 12 &&
      y <= t.cy + hw + 12 &&
      x >= t.left - 30 &&
      x <= t.right + 30
    );
  }

  private onPointerDown(e: PointerEvent) {
    const { x, y } = this.localPos(e);
    const L = this.layout();
    if (this.hitVTrack(L.port, x, y, L.trackHalfWidth)) {
      this.dragging = "port";
    } else if (this.hitVTrack(L.stbd, x, y, L.trackHalfWidth)) {
      this.dragging = "stbd";
    } else if (this.hitHTrack(L.rudder, x, y, L.trackHalfWidth)) {
      this.dragging = "rudder";
    } else {
      // Not on a control: a candidate finger for pinch-zoom.
      this.pinch.set(e.pointerId, { x, y });
      this.refreshPinchBase();
      return;
    }
    this.canvas.setPointerCapture(e.pointerId);
    this.applyDrag(x, y, L);
  }

  private onPointerMove(e: PointerEvent) {
    const { x, y } = this.localPos(e);
    if (this.dragging) {
      this.applyDrag(x, y, this.layout());
      return;
    }
    if (this.pinch.has(e.pointerId)) {
      this.pinch.set(e.pointerId, { x, y });
      if (this.pinch.size === 2 && this.pinchBaseDist > 0) {
        const d = this.pinchDist();
        this.viewMeters = Math.max(
          ZOOM_MIN,
          Math.min(ZOOM_MAX, (this.pinchBaseMeters * this.pinchBaseDist) / d),
        );
      }
    }
  }

  private onPointerUp(e: PointerEvent) {
    if (this.pinch.delete(e.pointerId)) this.refreshPinchBase();
    if (!this.dragging) return;
    try {
      this.canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    this.dragging = null;
  }

  private pinchDist(): number {
    const [a, b] = [...this.pinch.values()];
    return Math.hypot(a.x - b.x, a.y - b.y) || 1;
  }
  private refreshPinchBase() {
    if (this.pinch.size === 2) {
      this.pinchBaseDist = this.pinchDist();
      this.pinchBaseMeters = this.viewMeters;
    } else {
      this.pinchBaseDist = 0;
    }
  }

  private applyDrag(x: number, y: number, L: ControlLayout) {
    if (this.dragging === "port") {
      this.command.portThrottle = this.vTrackValue(L.port, y);
    } else if (this.dragging === "stbd") {
      this.command.stbdThrottle = this.vTrackValue(L.stbd, y);
    } else if (this.dragging === "rudder") {
      this.command.rudder = this.hTrackValue(L.rudder, x);
    }
  }

  // Throttles and the wheel are notched on keydown (see attach) and hold their
  // position. Here we only need the (held) bow thruster.
  update(_dt: number) {
    const cmd = this.command;
    if (this.bowThrusterEnabled) {
      cmd.bowThruster = clamp(
        (this.keys.has("z") ? 1 : 0) - (this.keys.has("c") ? 1 : 0),
      );
    } else {
      cmd.bowThruster = 0;
    }
  }

  // Step a throttle by one notch, snapped to the 10% grid so values stay even
  // and pressing toward neutral lands exactly on 0.
  private stepThrottle(which: "port" | "stbd" | "both", dir: number) {
    if (which === "port" || which === "both") {
      this.command.portThrottle = snapStep(this.command.portThrottle, dir, THROTTLE_STEP);
    }
    if (which === "stbd" || which === "both") {
      this.command.stbdThrottle = snapStep(this.command.stbdThrottle, dir, THROTTLE_STEP);
    }
  }

  // Step the wheel one notch and hold it there (sticky, like the throttles).
  private stepRudder(dir: number) {
    this.command.rudder = snapStep(this.command.rudder, dir, RUDDER_STEP);
  }
}

function snapStep(v: number, dir: number, step: number): number {
  return clamp(Math.round((v + dir * step) / step) * step);
}

function clamp(v: number): number {
  return Math.max(-1, Math.min(1, v));
}
