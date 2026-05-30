// Fixed-timestep game loop: physics at a constant rate, rendering on each frame.

import { stepBoat } from "../sim/integrator.ts";
import { updateEnvironment } from "../sim/environment.ts";
import { resolveCollisions } from "../sim/world.ts";
import { InputManager, computeLayout } from "../controls/input.ts";
import { computeView, renderWorld } from "../render/renderer.ts";
import { drawHud } from "../render/hud.ts";
import { DockingScorer } from "./scoring.ts";
import type { Scenario } from "./scenario.ts";

const FIXED_DT = 1 / 120;
const MAX_FRAME = 0.1; // clamp huge gaps (tab switch) to avoid spiral-of-death

export class GameLoop {
  private ctx: CanvasRenderingContext2D;
  private input: InputManager;
  private scorer = new DockingScorer();
  private scn: Scenario;
  private acc = 0;
  private last = 0;
  private t = 0;
  private dpr = 1;
  private logicalW = 0;
  private logicalH = 0;
  private canvas: HTMLCanvasElement;
  private makeScenario: () => Scenario;

  constructor(canvas: HTMLCanvasElement, makeScenario: () => Scenario) {
    this.canvas = canvas;
    this.makeScenario = makeScenario;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas context unavailable");
    this.ctx = ctx;
    this.scn = makeScenario();
    this.input = new InputManager(canvas, { bowThruster: this.scn.bowThruster });

    window.addEventListener("resize", () => this.resize());
    window.addEventListener("keydown", (e) => {
      if (e.key.toLowerCase() === "r") this.reset();
    });
    this.resize();
  }

  private reset() {
    this.scn = this.makeScenario();
    this.input.reset();
    this.input.setBowThruster(this.scn.bowThruster);
    this.scorer.reset();
    this.t = 0;
    this.acc = 0;
  }

  setScenario(makeScenario: () => Scenario) {
    this.makeScenario = makeScenario;
    this.reset();
  }

  private resize() {
    this.dpr = window.devicePixelRatio || 1;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    this.logicalW = w;
    this.logicalH = h;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  start() {
    this.last = performance.now();
    const frame = (now: number) => {
      let dt = (now - this.last) / 1000;
      this.last = now;
      if (dt > MAX_FRAME) dt = MAX_FRAME;
      this.acc += dt;
      while (this.acc >= FIXED_DT) {
        this.stepOnce(FIXED_DT);
        this.acc -= FIXED_DT;
      }
      this.render();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  private stepOnce(dt: number) {
    this.t += dt;
    this.input.update(dt);
    updateEnvironment(this.scn.env, dt, this.t);
    this.scn.state = stepBoat(
      this.scn.state,
      this.input.command,
      this.scn.params,
      this.scn.env,
      dt,
    );
    const closing = resolveCollisions(this.scn.state, this.scn.params, this.scn.world);
    this.scorer.update(this.scn.state, this.scn.world.berth, closing, dt);
  }

  private render() {
    const view = computeView(this.logicalW, this.logicalH);
    renderWorld(
      this.ctx,
      view,
      this.scn.state,
      this.scn.world,
      this.scn.env,
      this.scn.params,
    );
    const layout = computeLayout(this.logicalW, this.logicalH);
    drawHud(this.ctx, layout, this.input.command, this.scn.state, this.scn.env, this.scn.params, {
      scenarioName: this.scn.name,
      dock: this.scorer.result,
      docked: this.scorer.docked,
    });
  }
}
