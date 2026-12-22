/** Entry point: builds the scene, runs the frame loop, wires keyboard and touch input (src/app.py). */
import { localMuteStore } from "./audio/board";
import { measureSound, Sfx } from "./audio/sfx";
import { CONFIRM, Game, type Storage } from "./core/game";
import { View } from "./render/view";
import "./style.css";

const BEST_KEY = "asteroid-flythrough-best";
const browserStorage: Storage = {
  loadBest: () => {
    try {
      return Number(localStorage.getItem(BEST_KEY) ?? 0) || 0;
    } catch {
      return 0;
    }
  },
  saveBest: (v) => {
    try {
      localStorage.setItem(BEST_KEY, String(v));
    } catch {
      /* private mode: no saved best */
    }
  },
};

const GAME_KEYS = new Set([
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "KeyW", "KeyA", "KeyS", "KeyD",
  "KeyP", "Enter", "NumpadEnter", "Escape", "F2",
]);

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

async function main() {
  const params = new URLSearchParams(location.search);
  const bar = $("bar");
  const status = $("status");
  const setProgress = (k: number, msg: string) => {
    bar.style.width = `${Math.round(k * 100)}%`;
    status.textContent = msg;
  };
  setProgress(0.2, "Building the rocks...");
  await new Promise((r) => setTimeout(r, 0)); // let the loading bar show

  const seed = params.has("seed") ? Number(params.get("seed")) : undefined;
  const game = new Game(seed, browserStorage);
  setProgress(0.5, "Lighting the sun...");
  const view = new View($("game"), { lowQuality: params.get("quality") === "low" });
  const touch = matchMedia("(pointer: coarse)").matches || params.has("touch");
  document.body.classList.toggle("touch", touch);

  // optional start-up for tests and demos: ?state=play&autoplay=1
  if (params.get("state") === "play") game.start();
  if (params.has("autoplay")) game.autoplay = true;

  // compile every shader now, so the first shot doesn't stutter
  setProgress(0.8, "Warming up the lasers...");
  view.renderer.compile(view.scene, view.camera);

  // --- sound ---------------------------------------------------------
  const sfx = new Sfx(localMuteStore());
  const muteBtn = $<HTMLButtonElement>("mute");
  const showMute = () => {
    muteBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/>' +
      (sfx.muted
        ? '<path d="M16 9l6 6M22 9l-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
        : '<path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>') +
      "</svg>";
    muteBtn.setAttribute("aria-pressed", String(sfx.muted));
    muteBtn.setAttribute("aria-label", sfx.muted ? "Sound off (M)" : "Sound on (M)");
    muteBtn.title = muteBtn.getAttribute("aria-label")!;
  };
  const toggleMute = () => {
    sfx.unlock();
    sfx.toggleMute();
    showMute();
  };
  muteBtn.hidden = false;
  showMute();
  muteBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
  muteBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleMute();
    muteBtn.blur();
  });
  for (const ev of ["keydown", "pointerdown"]) window.addEventListener(ev, () => sfx.unlock(), { capture: true });

  // --- input ---------------------------------------------------------
  const held = new Set<string>();
  window.addEventListener("keydown", (e) => {
    if (e.code === "KeyM") {
      if (!e.repeat) toggleMute();
      return;
    }
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    held.add(e.code);
    if (!e.repeat) game.handleKey(e.code);
  });
  window.addEventListener("keyup", (e) => held.delete(e.code));
  window.addEventListener("blur", () => held.clear());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && game.state === "play") game.handleKey("KeyP");
  });
  setupTouch(game, held, touch);
  $("game").addEventListener("pointerdown", () => {
    if (game.state !== "play") game.handleKey(CONFIRM[0]);
  });
  $("game").addEventListener("dblclick", () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  });
  window.addEventListener("resize", () => view.resize());

  // --- screens -------------------------------------------------------
  const hud = $("hud");
  const title = $("title");
  const paused = $("paused");
  const scoreEl = $("score");
  const bestEl = $("best");
  const titleBest = $("title-best");
  const cross = $("crosshair");
  const vignette = $("vignette");
  let shown = "";
  const showScreens = () => {
    const key = `${game.state}|${game.score}|${game.best}`;
    if (key !== shown) {
      shown = key;
      title.hidden = game.state !== "title";
      paused.hidden = game.state !== "paused";
      hud.hidden = game.state === "title";
      document.body.classList.toggle("playing", game.state === "play");
      scoreEl.textContent = String(game.score);
      bestEl.textContent = String(game.best);
      titleBest.hidden = game.best <= 0;
      titleBest.textContent = `Your best: ${game.best} rocks`;
    }
    cross.classList.toggle("hit", game.sinceHit < 0.18);
    vignette.style.opacity = String(Math.max(0, 1 - game.sinceBump / 0.5));
  };

  // --- loop ----------------------------------------------------------
  let updMs = 0;
  let drawMs = 0;
  let fps = 60;
  const frame = (dt: number) => {
    const t0 = performance.now();
    game.update(dt, held);
    sfx.drain(game.sounds);
    const t1 = performance.now();
    view.draw(game, hooks.auditing);
    if (hooks.auditing) for (const p of view.lastAudit.problems) if (hooks.auditLog.length < 50) hooks.auditLog.push(`t=${game.t.toFixed(2)} ${game.state}: ${p}`);
    showScreens();
    const t2 = performance.now();
    updMs += (t1 - t0 - updMs) * 0.05;
    drawMs += (t2 - t1 - drawMs) * 0.05;
    fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
    game.perf = [updMs, drawMs, fps];
  };

  // test hooks (used by the Playwright checks; harmless otherwise)
  const hooks = {
    game,
    view,
    sfx,
    measureSound,
    paused: params.has("manual"),
    /** when true, every drawn frame checks the numbers it drew */
    auditing: params.has("audit"),
    auditLog: [] as string[],
    /** run n frames at exactly 1/60 s each; draw every `every`-th frame and always the last */
    advance(n: number, every = 1) {
      for (let i = 0; i < n; i++) {
        if (every > 1 && i % every !== 0 && i !== n - 1) {
          game.update(1 / 60, held);
          sfx.drain(game.sounds);
        } else frame(1 / 60);
      }
    },
    key(code: string) {
      game.handleKey(code);
    },
    hold(code: string, on: boolean) {
      if (on) held.add(code);
      else held.delete(code);
    },
  };
  (window as unknown as { __asteroids: typeof hooks }).__asteroids = hooks;

  let last = performance.now();
  const tick = (now: number) => {
    requestAnimationFrame(tick); // schedule first, so one bad frame can't stop the loop
    const dt = Math.min(Math.max((now - last) / 1000, 0), 0.1);
    last = Math.max(last, now);
    if (!hooks.paused && dt > 0) {
      frame(dt);
      if (!params.has("manual")) view.adapt(dt);
    }
  };
  frame(1 / 60);
  setProgress(1, "Ready");
  document.body.classList.add("ready");
  setTimeout(() => ($("loading").hidden = true), 450); // after the fade
  requestAnimationFrame(tick);
}

/** On-screen controls for phones and tablets: hold to turn or change speed, tap Laser to shoot. */
function setupTouch(game: Game, held: Set<string>, show: boolean) {
  const pad = $("touch");
  if (!show) {
    pad.remove();
    return;
  }
  pad.hidden = false;
  const bind = (el: HTMLElement, code: string, hold: boolean) => {
    const down = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      if (hold) held.add(code);
      if (game.state === "play" || code === "KeyP") game.handleKey(code);
      else game.handleKey(CONFIRM[0]);
      el.classList.add("on");
    };
    const up = (e: Event) => {
      e.preventDefault();
      held.delete(code);
      el.classList.remove("on");
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("pointerleave", up);
  };
  for (const el of pad.querySelectorAll<HTMLElement>("[data-key]")) bind(el, el.dataset.key!, el.dataset.hold === "1");
}

main().catch((err) => {
  const s = document.getElementById("status");
  if (s) s.textContent = `Sorry, the game could not start: ${err instanceof Error ? err.message : String(err)}`;
  console.error(err);
});
