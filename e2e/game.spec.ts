/**
 * Browser checks: the real build in Chromium (WebGL through SwiftShader on CI).
 * Screenshots of every screen go to e2e-shots/ (CI saves them on the ci-shots branch).
 */
import { expect, type Page, test } from "@playwright/test";
import * as fs from "node:fs";

const OUT = "e2e-shots";
fs.mkdirSync(OUT, { recursive: true });

interface V3 {
  x: number;
  y: number;
  z: number;
}
interface Ent {
  id: number;
  kind: string;
  pos: V3;
  scale: number;
  dead: boolean;
  deadTimer: number;
  vel: V3;
}
interface Hooks {
  game: {
    state: string;
    score: number;
    shots: number;
    best: number;
    autoplay: boolean;
    wireframe: boolean;
    sinceHit: number;
    sinceBump: number;
    camera: { position: V3; front: V3; up: V3; right: V3; yaw: number; pitch: number; lookAlong(d: V3): void };
    field: { entities: Ent[]; effects: { kind: string }[]; egg(e: Ent): [number, number, number] };
    start(): void;
  };
  view: { camera: { fov: number; aspect: number }; lastAudit: { problems: string[]; drawnRocks: number; drawnStations: number; beams: number; sparks: number }; pixelRatio: number };
  paused: boolean;
  auditing: boolean;
  auditLog: string[];
  sfx: { played: string[]; muted: boolean; ready: Promise<void> | null; bank: { picked: string[]; loaded: number } };
  measureSound(name: string, step?: number, take?: number): Promise<{ peak: number; rms: number; audible: number; length: number; samples: number }>;
  advance(n: number, every?: number): void;
  key(code: string): void;
  hold(code: string, on: boolean): void;
}

const errors: string[] = [];

async function boot(page: Page, query = "seed=1&manual=1") {
  query += "&audit=1"; // every drawn frame checks the numbers it drew
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(`./?${query}`);
  await page.waitForFunction(() => document.body.classList.contains("ready"), null, { timeout: 120_000 });
  await expect(page.locator("#loading")).toBeHidden();
}

const run = <T>(page: Page, fn: (h: Hooks, arg: T) => unknown, arg?: T) =>
  page.evaluate(([src, a]) => new Function("h", "a", `return (${src})(h, a)`)((window as unknown as { __asteroids: Hooks }).__asteroids, a), [fn.toString(), arg] as const);

async function shot(page: Page, name: string) {
  await page.waitForTimeout(50);
  return page.screenshot({ path: `${OUT}/${name}.png` });
}

/** How much of the picture is lit, and how many distinct colours it has (not blank, not one colour). */
async function look(page: Page, png: Buffer) {
  return page.evaluate(async (b64) => {
    const im = new Image();
    im.src = `data:image/png;base64,${b64}`;
    await im.decode();
    const c = document.createElement("canvas");
    c.width = 320;
    c.height = 180;
    const g = c.getContext("2d")!;
    g.drawImage(im, 0, 0, 320, 180);
    const d = g.getImageData(0, 0, 320, 180).data;
    const seen = new Set<number>();
    let lit = 0;
    for (let i = 0; i < d.length; i += 4) {
      seen.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3));
      if (d[i] + d[i + 1] + d[i + 2] > 60) lit++;
    }
    return { colours: seen.size, lit: lit / (d.length / 4) };
  }, png.toString("base64"));
}

/** Put the camera `k` sizes away from the nearest entity of a kind, looking at it. */
const visit = (page: Page, kind: string, k: number) =>
  run(page, (h, a) => {
    const g = h.game;
    const cam = g.camera.position;
    const list = g.field.entities.filter((e) => e.kind === a.kind && !e.dead);
    list.sort((p, q) => Math.hypot(p.pos.x - cam.x, p.pos.y - cam.y, p.pos.z - cam.z) - Math.hypot(q.pos.x - cam.x, q.pos.y - cam.y, q.pos.z - cam.z));
    const e = list[0];
    // freeze it for the picture
    e.vel = { x: 0, y: 0, z: 0 };
    const dir = { x: 0.35, y: 0.25, z: -1 };
    const l = Math.hypot(dir.x, dir.y, dir.z);
    const d = { x: dir.x / l, y: dir.y / l, z: dir.z / l };
    g.camera.lookAlong(d);
    const back = e.scale * a.k;
    cam.x = e.pos.x - d.x * back;
    cam.y = e.pos.y - d.y * back;
    cam.z = e.pos.z - d.z * back;
    return e.id;
  }, { kind, k });

test.beforeEach(() => {
  errors.length = 0;
});
test.afterEach(async ({ page }) => {
  const log = await run(page, (h) => h.auditLog).catch(() => [] as string[]);
  expect(log, "drawing audit").toEqual([]);
  expect(errors, "page errors").toEqual([]);
});

test("title screen: the demo flies, the field is drawn", async ({ page }) => {
  await boot(page);
  await expect(page.locator("#title")).toBeVisible();
  await expect(page.locator("#title h1")).toHaveText("Asteroid Fly-Through");
  await expect(page.locator("#hud")).toBeHidden();
  await run(page, (h) => h.advance(120, 4));
  const a = (await run(page, (h) => h.view.lastAudit)) as Hooks["view"]["lastAudit"];
  expect(a.drawnRocks).toBeGreaterThan(30);
  expect(a.drawnStations).toBeGreaterThan(1);
  const png = await shot(page, "01_title");
  const l = await look(page, png);
  expect(l.colours).toBeGreaterThan(40);
});

test("flying: Enter starts, W goes faster, arrows turn, the score shows", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("Enter");
  await run(page, (h) => h.advance(1));
  expect(await run(page, (h) => h.game.state)).toBe("play");
  await expect(page.locator("#hud")).toBeVisible();
  await expect(page.locator("#title")).toBeHidden();
  await expect(page.locator("#crosshair")).toBeVisible();
  const z0 = (await run(page, (h) => h.game.camera.position.z)) as number;
  await run(page, (h) => h.advance(60, 6));
  const z1 = (await run(page, (h) => h.game.camera.position.z)) as number;
  await page.keyboard.down("KeyW");
  await run(page, (h) => h.advance(60, 6));
  await page.keyboard.up("KeyW");
  const z2 = (await run(page, (h) => h.game.camera.position.z)) as number;
  expect(z1 - z2).toBeGreaterThan((z0 - z1) * 1.8);
  const yaw0 = (await run(page, (h) => h.game.camera.yaw)) as number;
  await page.keyboard.down("ArrowRight");
  await run(page, (h) => h.advance(30, 6));
  await page.keyboard.up("ArrowRight");
  expect(((await run(page, (h) => h.game.camera.yaw)) as number) - yaw0).toBeGreaterThan(20);
  await expect(page.locator("#score")).toHaveText("0");
  await shot(page, "02_play");
});

test("the laser breaks a rock: green beam, sparks, score", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("Enter");
  await visit(page, "asteroid", 18);
  await run(page, (h) => h.advance(1));
  await page.keyboard.press("Space");
  await run(page, (h) => h.advance(2));
  expect(await run(page, (h) => h.game.score)).toBe(1);
  await expect(page.locator("#score")).toHaveText("1");
  await expect(page.locator("#crosshair")).toHaveClass(/hit/);
  // our own beam and sparks (saucers may be zapping rocks somewhere too)
  const mine = (await run(page, (h) => h.game.field.effects.filter((f) => (f as { by?: string }).by === "player").length)) as number;
  expect(mine).toBe(1);
  const a = (await run(page, (h) => h.view.lastAudit)) as Hooks["view"]["lastAudit"];
  expect(a.beams).toBeGreaterThanOrEqual(1);
  expect(a.sparks).toBeGreaterThanOrEqual(1);
  await shot(page, "03_laser");
  await run(page, (h) => h.advance(5));
  await shot(page, "04_sparks");
  await run(page, (h) => h.advance(20));
  expect(await run(page, (h) => h.game.field.effects.filter((f) => (f as { by?: string }).by === "player").length)).toBe(0);
  // a miss into empty space
  await run(page, (h) => h.game.camera.lookAlong({ x: 0, y: 1, z: 0.0001 }));
  await page.keyboard.press("Space");
  await run(page, (h) => h.advance(2));
  expect(await run(page, (h) => h.game.shots)).toBe(2);
  await shot(page, "05_miss");
});

test("close-ups: a space station and a flying saucer", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("Enter");
  await visit(page, "station", 40);
  await run(page, (h) => h.advance(1));
  const st = await look(page, await shot(page, "06_station"));
  expect(st.lit).toBeGreaterThan(0.02);
  await visit(page, "saucer", 520);
  await run(page, (h) => h.advance(1));
  const sa = await look(page, await shot(page, "07_saucer"));
  expect(sa.lit).toBeGreaterThan(0.02);
  await visit(page, "asteroid", 4);
  await run(page, (h) => h.advance(1));
  const ro = await look(page, await shot(page, "08_rock"));
  expect(ro.lit).toBeGreaterThan(0.02);
  // F2: wire frame
  await page.keyboard.press("F2");
  await run(page, (h) => h.advance(1));
  expect(await run(page, (h) => h.game.wireframe)).toBe(true);
  await shot(page, "09_wireframe");
});

test("pause freezes the flight and shows the pause card", async ({ page }) => {
  await boot(page);
  await page.keyboard.press("Enter");
  await run(page, (h) => h.advance(10));
  await page.keyboard.press("KeyP");
  await run(page, (h) => h.advance(1));
  await expect(page.locator("#paused")).toBeVisible();
  const p0 = await run(page, (h) => ({ ...h.game.camera.position }));
  await run(page, (h) => h.advance(60, 10));
  expect(await run(page, (h) => ({ ...h.game.camera.position }))).toEqual(p0);
  await shot(page, "10_paused");
  await page.keyboard.press("Enter");
  await run(page, (h) => h.advance(1));
  await expect(page.locator("#paused")).toBeHidden();
});

test("every frame of a long autopilot flight draws only real things", async ({ page }) => {
  await boot(page);
  await run(page, (h) => {
    h.game.start();
    h.game.autoplay = true;
  });
  for (let i = 0; i < 6; i++) await run(page, (h) => h.advance(150, 1));
  const s = (await run(page, (h) => ({ score: h.game.score, shots: h.game.shots }))) as { score: number; shots: number };
  expect(s.shots).toBeGreaterThan(3);
  expect(s.score).toBe(s.shots);
  await shot(page, "11_autopilot");
});

test("sound: M and the speaker button mute, and the choice is remembered", async ({ page }) => {
  await boot(page);
  const btn = page.locator("#mute");
  await expect(btn).toBeVisible();
  await expect(btn).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("KeyM");
  await expect(btn).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await page.waitForFunction(() => document.body.classList.contains("ready"));
  await expect(page.locator("#mute")).toHaveAttribute("aria-pressed", "true");
  await page.locator("#mute").click();
  await expect(page.locator("#mute")).toHaveAttribute("aria-pressed", "false");
  // a real shot plays the real sound
  await page.keyboard.press("Enter");
  await visit(page, "asteroid", 18);
  await run(page, (h) => h.advance(1));
  await page.keyboard.press("Space");
  await run(page, (h) => h.advance(2));
  const played = (await run(page, (h) => h.sfx.played)) as string[];
  expect(played).toEqual(expect.arrayContaining(["start", "fire", "hit"]));
});

test("every sound is audible, soft and short", async ({ page }) => {
  await boot(page);
  const names = ["fire", "hit", "saucerZap", "saucerPass", "bump", "start", "pause", "unpause", "best"];
  const res: Record<string, { peak: number; audible: number; samples: number }> = {};
  for (const n of names) res[n] = (await run(page, (h, a) => h.measureSound(a), n)) as { peak: number; audible: number; samples: number };
  fs.writeFileSync(`${OUT}/sounds.json`, JSON.stringify(res, null, 1));
  // all 31 recorded takes downloaded and decoded
  for (const n of names) expect(res[n].samples, n).toBe(31);
  for (const n of names) {
    expect(res[n].peak, n).toBeGreaterThan(0.01);
    expect(res[n].peak, n).toBeLessThan(0.6);
    expect(res[n].audible, n).toBeLessThan(1.7);
  }
  const peaks = names.map((n) => res[n].peak);
  expect(Math.max(...peaks) / Math.min(...peaks)).toBeLessThan(8);
});

test("repeated sounds vary: each rock that breaks plays a different recorded take", async ({ page }) => {
  await boot(page);
  // different takes and speeds really sound different (offline renders)
  const looks = new Set<string>();
  for (const take of [0.05, 0.3, 0.55, 0.8, 0.97]) {
    const m = (await run(page, (h, a) => h.measureSound("hit", 1, a), take)) as { rms: number; audible: number };
    looks.add(`${m.rms.toFixed(5)}/${m.audible.toFixed(3)}`);
  }
  expect(looks.size).toBeGreaterThanOrEqual(4);
  // and in real play: start (which unlocks sound), wait for the takes, break rocks one after another
  await page.keyboard.press("Enter");
  await run(page, (h) => h.sfx.ready);
  expect(await run(page, (h) => h.sfx.bank.loaded)).toBe(31);
  for (let i = 0; i < 6; i++) {
    await visit(page, "asteroid", 18);
    await run(page, (h) => h.advance(1));
    await page.keyboard.press("Space");
    await run(page, (h) => h.advance(30, 10));
    await page.waitForTimeout(450); // real time passes too, as in play (the sound board spaces sounds out by the clock)
  }
  const rocks = ((await run(page, (h) => h.sfx.bank.picked)) as string[]).filter((f) => f.startsWith("rocks_"));
  expect(rocks.length).toBeGreaterThanOrEqual(5);
  for (let i = 1; i < rocks.length; i++) expect(rocks[i]).not.toBe(rocks[i - 1]);
  // dealt like a shuffled deck: the first ten rocks all play different takes
  expect(new Set(rocks.slice(0, 10)).size).toBe(Math.min(rocks.length, 10));
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("upright phone: on-screen controls fly and shoot; the view isn't a fish-eye", async ({ page }) => {
    await boot(page, "seed=1&manual=1&touch=1");
    await expect(page.locator("#touch")).toBeVisible();
    // every control fits on the screen
    for (const b of await page.locator("#touch button").all()) {
      const r = (await b.boundingBox())!;
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width).toBeLessThanOrEqual(390);
      expect(r.y + r.height).toBeLessThanOrEqual(844);
    }
    await expect(page.locator("#title .tap")).toBeVisible();
    expect(await run(page, (h) => h.view.camera.fov)).toBeLessThanOrEqual(100);
    await page.locator("#game").tap();
    await run(page, (h) => h.advance(1));
    expect(await run(page, (h) => h.game.state)).toBe("play");
    // hold Fast
    const z0 = (await run(page, (h) => h.game.camera.position.z)) as number;
    const fast = page.locator("#touch .fast");
    const box = (await fast.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await fast.dispatchEvent("pointerdown");
    await run(page, (h) => h.advance(30, 5));
    await fast.dispatchEvent("pointerup");
    const z1 = (await run(page, (h) => h.game.camera.position.z)) as number;
    expect(z0 - z1).toBeGreaterThan(1300); // 0.5 s at double speed
    await visit(page, "asteroid", 18);
    await run(page, (h) => h.advance(1));
    await page.locator("#touch .fire").dispatchEvent("pointerdown");
    await page.locator("#touch .fire").dispatchEvent("pointerup");
    await run(page, (h) => h.advance(2));
    expect(await run(page, (h) => h.game.score)).toBe(1);
    await shot(page, "12_phone");
    await page.locator("#touch .pause").dispatchEvent("pointerdown");
    await run(page, (h) => h.advance(1));
    await expect(page.locator("#paused")).toBeVisible();
    await expect(page.locator("#paused .tap")).toBeVisible();
  });
});

test("side by side with the original: the same moments", async ({ page }) => {
  await boot(page, "seed=7&manual=1");
  await page.keyboard.press("Enter");
  await run(page, (h) => h.advance(1));
  await shot(page, "sbs_port_01_start");
  await run(page, (h) => h.advance(120, 10));
  await shot(page, "sbs_port_02_cruise");
  await visit(page, "asteroid", 30);
  await run(page, (h) => h.advance(1));
  await page.keyboard.press("Space");
  await run(page, (h) => h.advance(2));
  await shot(page, "sbs_port_04_laser");
  await run(page, (h) => h.advance(4));
  await shot(page, "sbs_port_05_spark");
  await visit(page, "station", 40);
  await run(page, (h) => h.advance(1));
  await shot(page, "sbs_port_06_station");
  await visit(page, "saucer", 520);
  await run(page, (h) => h.advance(1));
  await shot(page, "sbs_port_07_saucer");
});

test("pictures for the README and the website (no on-screen text)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await boot(page, "seed=3&manual=1");
  await page.keyboard.press("Enter");
  await page.addStyleTag({ content: "#hud,#crosshair,#mute,#vignette,#title,#paused{display:none!important}" });
  for (const [name, kind, k, turn] of [
    ["hero_station", "station", 62, 0.22],
    ["hero_rock", "asteroid", 4.5, 0.3],
  ] as const) {
    await visit(page, kind, k);
    await run(page, (h, a) => {
      // turn a little, so the subject sits off-centre with open space ahead
      const c = h.game.camera;
      c.lookAlong({ x: c.front.x + a, y: c.front.y + 0.05, z: c.front.z });
      h.advance(1);
    }, turn);
    expect(await run(page, (h) => h.game.sinceBump)).toBeGreaterThan(1); // no bump, no shake
    await page.waitForTimeout(50);
    await page.screenshot({ path: `${OUT}/${name}.png` });
  }
});

test("speed: frames keep coming", async ({ page }) => {
  await boot(page);
  await run(page, (h) => {
    h.game.start();
    h.game.autoplay = true;
  });
  const ms = (await run(page, (h) => {
    const t = performance.now();
    h.advance(120, 1);
    return performance.now() - t;
  })) as number;
  fs.writeFileSync(`${OUT}/speed.txt`, `120 frames in ${ms.toFixed(0)} ms (software WebGL on CI)\n`);
  expect(ms).toBeLessThan(120_000);
});
