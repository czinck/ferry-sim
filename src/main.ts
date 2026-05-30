import "./style.css";
import { GameLoop } from "./game/loop.ts";
import { calmScenario, roughScenario } from "./game/scenario.ts";

const app = document.querySelector<HTMLDivElement>("#app")!;
app.innerHTML = `
  <canvas id="sea" tabindex="0"></canvas>
  <div id="topbar">
    <strong>Ferry</strong>
    <button data-scn="calm" class="active">Calm</button>
    <button data-scn="rough">Rough</button>
    <span class="hint">Q/A &amp; E/D throttles · ←/→ rudder · R reset · or drag the sliders</span>
  </div>
`;

const canvas = document.querySelector<HTMLCanvasElement>("#sea")!;
const loop = new GameLoop(canvas, calmScenario);
loop.start();

document.querySelectorAll<HTMLButtonElement>("#topbar button").forEach((btn) => {
  btn.addEventListener("click", () => {
    document
      .querySelectorAll("#topbar button")
      .forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    loop.setScenario(btn.dataset.scn === "rough" ? roughScenario : calmScenario);
    canvas.focus();
  });
});
