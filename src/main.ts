import "./style.css";
import { GameLoop, FIRST_VIEW_LABEL } from "./game/loop.ts";
import { calmScenario, roughScenario } from "./game/scenario.ts";

const app = document.querySelector<HTMLDivElement>("#app")!;
app.innerHTML = `
  <canvas id="sea" tabindex="0"></canvas>
  <div id="topbar">
    <strong>Ferry</strong>
    <button data-scn="calm" class="active">Calm</button>
    <button data-scn="rough">Rough</button>
    <button id="viewmode">${FIRST_VIEW_LABEL}</button>
    <span class="hint">Q/A &amp; E/D throttles · ←/→ rudder · scroll/pinch/＋－ zoom · V view · R reset</span>
  </div>
`;

const canvas = document.querySelector<HTMLCanvasElement>("#sea")!;
const loop = new GameLoop(canvas, calmScenario);
loop.start();

document.querySelectorAll<HTMLButtonElement>("#topbar button[data-scn]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document
      .querySelectorAll("#topbar button[data-scn]")
      .forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    loop.setScenario(btn.dataset.scn === "rough" ? roughScenario : calmScenario);
    canvas.focus();
  });
});

const viewBtn = document.querySelector<HTMLButtonElement>("#viewmode")!;
viewBtn.addEventListener("click", () => {
  viewBtn.textContent = loop.toggleView();
  canvas.focus();
});
window.addEventListener("keydown", (e) => {
  if (e.key.toLowerCase() === "v") viewBtn.textContent = loop.toggleView();
});
