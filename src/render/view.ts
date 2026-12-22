/**
 * Draws the game with three.js (src/renderer.py). It reads the game state and never changes it.
 * Everything is drawn relative to the camera, so the picture stays sharp however far you fly.
 */
import * as THREE from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import * as C from "../core/config";
import { Field, type Entity, type Laser, type Spark } from "../core/field";
import type { Game } from "../core/game";
import { LOD_DETAILS, lodFor, screenRadius, verticalFov } from "../core/lod";
import { Rng } from "../core/rng";
import { rockMesh, shapeParams } from "../core/shapes";
import { saucerGeometry, saucerLightPositions, stationGeometry } from "./models";

THREE.ColorManagement.enabled = false; // colours are used as given, like the original's shaders

const SPARK_VARIANTS = 8;
const SPARK_POOL = 12;
const BEAM_POOL = 24;

export interface Audit {
  problems: string[];
  drawnRocks: number;
  drawnStations: number;
  beams: number;
  sparks: number;
}

export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  /** rock meshes per [shape][level of detail] */
  private rocks: THREE.InstancedMesh[][] = [];
  private rockIds: number[][][] = [];
  private stations: THREE.InstancedMesh;
  private stationIds: number[] = [];
  private saucers: THREE.Group[] = [];
  private saucerLights: THREE.InstancedMesh[] = [];
  private beams: LineSegments2;
  private beamGlow: LineSegments2;
  private sparks: THREE.Points[] = [];
  private sparkGeos: THREE.BufferGeometry[] = [];
  private flashes: THREE.Sprite[] = [];
  private stars: THREE.Points;
  private materials: THREE.Material[] = [];
  private frustum = new THREE.Frustum();
  private projView = new THREE.Matrix4();
  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpS = new THREE.Vector3();
  private tmpP = new THREE.Vector3();
  private tmpAxis = new THREE.Vector3();
  private sphere = new THREE.Sphere();
  private rockRadius: number[];
  private stationRadius: number;
  private saucerRadius: number;
  /** pixel ratio in use; lowered when frames come too slowly */
  pixelRatio: number;
  maxPixelRatio: number;
  private slowFor = 0;
  private fastFor = 0;
  lastAudit: Audit = { problems: [], drawnRocks: 0, drawnStations: 0, beams: 0, sparks: 0 };

  constructor(holder: HTMLElement, opts: { lowQuality?: boolean } = {}) {
    this.renderer = new THREE.WebGLRenderer({ antialias: !opts.lowQuality, powerPreference: "high-performance" });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.maxPixelRatio = opts.lowQuality ? 0.75 : Math.min(window.devicePixelRatio || 1, 2);
    this.pixelRatio = this.maxPixelRatio;
    this.renderer.setPixelRatio(this.pixelRatio);
    holder.appendChild(this.renderer.domElement);
    const bg = new THREE.Color(C.BACKGROUND, C.BACKGROUND, C.BACKGROUND);
    this.scene.background = bg;
    // far rocks fade into the dark instead of popping in at the edge of sight
    this.scene.fog = new THREE.Fog(bg, C.CAMERA_FAR * 0.62, C.CAMERA_FAR * 0.97);
    this.camera = new THREE.PerspectiveCamera(C.CAMERA_FOV, C.REF_ASPECT, C.CAMERA_NEAR, C.CAMERA_FAR);

    // the sun, as in the original's shader, and a faint fill so the night side of a rock keeps its outline
    const [lx, ly, lz] = C.LIGHT_DIR;
    const sunLight = new THREE.DirectionalLight(0xffffff, C.DIFFUSE_STRENGTH * Math.PI);
    sunLight.position.set(lx, ly, lz);
    this.scene.add(sunLight, sunLight.target);
    const fill = new THREE.DirectionalLight(0x8090b0, 0.22 * Math.PI);
    fill.position.set(-lx, -ly, -lz);
    this.scene.add(fill, fill.target);
    this.scene.add(new THREE.AmbientLight(0xffffff, C.AMBIENT_STRENGTH * Math.PI));

    this.stars = makeStars();
    this.scene.add(this.stars);

    // rocks: five shapes, four levels of detail each, drawn as instances
    const rockMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(...C.ROCK_COLOR) });
    this.materials.push(rockMat);
    const params = shapeParams();
    this.rockRadius = [];
    for (let s = 0; s < C.SHAPE_COUNT; s++) {
      const row: THREE.InstancedMesh[] = [];
      const ids: number[][] = [];
      for (const detail of LOD_DETAILS) {
        const m = rockMesh(params[s], detail);
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(m.positions, 3));
        g.setAttribute("normal", new THREE.BufferAttribute(m.normals, 3));
        g.setIndex(new THREE.BufferAttribute(m.indices, 1));
        g.computeBoundingSphere();
        if (detail === LOD_DETAILS[0]) this.rockRadius[s] = g.boundingSphere!.radius;
        const mesh = new THREE.InstancedMesh(g, rockMat, C.ASTEROID_COUNT);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.frustumCulled = false; // we cull each rock ourselves
        mesh.count = 0;
        this.scene.add(mesh);
        row.push(mesh);
        ids.push([]);
      }
      this.rocks.push(row);
      this.rockIds.push(ids);
    }

    const flatMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    // painted, man-made things keep a quarter of their colour on the shady side, so a station seen
    // from its dark side is still a station (the original's shader lit them from the viewer's side)
    flatMat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace(
        "vec3 totalEmissiveRadiance = emissive;",
        "vec3 totalEmissiveRadiance = emissive + vColor.rgb * 0.75;",
      );
    };
    this.materials.push(flatMat);
    const sg = stationGeometry();
    this.stationRadius = sg.boundingSphere!.radius;
    this.stations = new THREE.InstancedMesh(sg, flatMat, C.SPACE_STATION_COUNT);
    this.stations.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.stations.frustumCulled = false;
    this.stations.count = 0;
    this.scene.add(this.stations);

    const ug = saucerGeometry();
    this.saucerRadius = ug.boundingSphere!.radius;
    const lightGeo = new THREE.SphereGeometry(9, 8, 6);
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: true });
    const lightPos = saucerLightPositions();
    for (let i = 0; i < C.FLYING_SAUCER_COUNT; i++) {
      const grp = new THREE.Group();
      grp.add(new THREE.Mesh(ug, flatMat));
      const lights = new THREE.InstancedMesh(lightGeo, lightMat, lightPos.length);
      lightPos.forEach((p, k) => {
        lights.setMatrixAt(k, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z));
        lights.setColorAt(k, new THREE.Color(1, 1, 1));
      });
      grp.add(lights);
      grp.visible = false;
      this.scene.add(grp);
      this.saucers.push(grp);
      this.saucerLights.push(lights);
    }

    // lasers: a soft green glow with a bright core, a few pixels wide at any distance
    const mkBeams = (width: number, opacity: number) => {
      const mat = new LineMaterial({
        linewidth: width,
        vertexColors: true,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        worldUnits: false,
      });
      this.materials.push(mat);
      const l = new LineSegments2(new LineSegmentsGeometry(), mat);
      l.frustumCulled = false;
      l.visible = false;
      this.scene.add(l);
      return l;
    };
    this.beamGlow = mkBeams(6, 0.45);
    this.beams = mkBeams(2, 1);

    // sparks: 250 bright points flying out from a broken rock (src/renderer.py)
    const rng = new Rng(99);
    for (let v = 0; v < SPARK_VARIANTS; v++) {
      const dirs = new Float32Array(C.SPARK_COUNT * 3);
      const tint = new Float32Array(C.SPARK_COUNT);
      for (let i = 0; i < C.SPARK_COUNT; i++) {
        let x = 0, y = 0, z = 0, l = 0;
        do {
          x = rng.uniform(-1, 1);
          y = rng.uniform(-1, 1);
          z = rng.uniform(-1, 1);
          l = Math.hypot(x, y, z);
        } while (l < 1e-3);
        // the original took points in a cube and pushed them onto the sphere; same here
        const sp = rng.uniform(C.SPARK_SPEED_MIN, C.SPARK_SPEED_MAX);
        dirs.set([(x / l) * sp, (y / l) * sp, (z / l) * sp], i * 3);
        tint[i] = rng.random();
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(C.SPARK_COUNT * 3), 3));
      g.setAttribute("velocity", new THREE.BufferAttribute(dirs, 3));
      g.setAttribute("tint", new THREE.BufferAttribute(tint, 1));
      this.sparkGeos.push(g);
    }
    for (let i = 0; i < SPARK_POOL; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: { uOrigin: { value: new THREE.Vector3() }, uT: { value: 0 }, uFade: { value: 1 }, uSize: { value: 4 } },
        vertexShader: SPARK_VERT,
        fragmentShader: SPARK_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const p = new THREE.Points(this.sparkGeos[i % SPARK_VARIANTS], mat);
      p.frustumCulled = false;
      p.visible = false;
      this.scene.add(p);
      this.sparks.push(p);
      const fl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffe2b0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      fl.visible = false;
      this.scene.add(fl);
      this.flashes.push(fl);
    }
    this.resize();
  }

  /** Match the window: full size, with the field of view chosen for its shape. */
  resize(): void {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.renderer.setSize(w, h, true);
    this.camera.aspect = w / h;
    this.camera.fov = verticalFov(w / h);
    this.camera.updateProjectionMatrix();
    const res = new THREE.Vector2(w, h);
    (this.beams.material as LineMaterial).resolution.copy(res);
    (this.beamGlow.material as LineMaterial).resolution.copy(res);
  }

  setWireframe(on: boolean): void {
    for (const m of this.materials) if ("wireframe" in m && !(m instanceof LineMaterial)) (m as THREE.MeshLambertMaterial).wireframe = on;
  }

  /** Lower the drawing resolution while frames come too slowly, and raise it again when they don't. */
  adapt(dt: number): void {
    if (dt > 1 / 40) {
      this.slowFor += dt;
      this.fastFor = 0;
    } else if (dt < 1 / 55) {
      this.fastFor += dt;
      this.slowFor = 0;
    }
    if (this.slowFor > 2 && this.pixelRatio > 0.5) {
      this.pixelRatio = Math.max(0.5, this.pixelRatio * 0.8);
      this.renderer.setPixelRatio(this.pixelRatio);
      this.resize();
      this.slowFor = 0;
    } else if (this.fastFor > 8 && this.pixelRatio < this.maxPixelRatio) {
      this.pixelRatio = Math.min(this.maxPixelRatio, this.pixelRatio * 1.15);
      this.renderer.setPixelRatio(this.pixelRatio);
      this.resize();
      this.fastFor = 0;
    }
  }

  private place(e: Entity, cam: THREE.Vector3, m: THREE.Matrix4): THREE.Vector3 {
    this.tmpP.set(e.pos.x - cam.x, e.pos.y - cam.y, e.pos.z - cam.z);
    this.tmpAxis.set(e.axis.x, e.axis.y, e.axis.z);
    this.tmpQ.setFromAxisAngle(this.tmpAxis, e.angle);
    this.tmpS.setScalar(e.scale);
    m.compose(this.tmpP, this.tmpQ, this.tmpS);
    return this.tmpP;
  }

  private visible(center: THREE.Vector3, r: number): boolean {
    this.sphere.center.copy(center);
    this.sphere.radius = r;
    return center.lengthSq() < (C.CAMERA_FAR + r) ** 2 && this.frustum.intersectsSphere(this.sphere);
  }

  draw(game: Game, audit = false): void {
    const cam = game.camera;
    const camPos = new THREE.Vector3(cam.position.x, cam.position.y, cam.position.z);
    this.setWireframe(game.wireframe);

    // the camera sits at the origin; a small shake when it bumps into something
    const shake = game.sinceBump < 0.35 ? (0.35 - game.sinceBump) * 18 : 0;
    const t = game.t;
    this.camera.position.set(Math.sin(t * 91) * shake, Math.cos(t * 77) * shake, 0);
    this.camera.up.set(cam.up.x, cam.up.y, cam.up.z);
    this.camera.lookAt(this.camera.position.x + cam.front.x, this.camera.position.y + cam.front.y, this.camera.position.z + cam.front.z);
    this.camera.updateMatrixWorld();
    this.projView.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projView);
    const heightPx = this.renderer.domElement.height;

    const problems: string[] = [];
    // rocks
    for (const ids of this.rockIds) for (const l of ids) l.length = 0;
    let drawnRocks = 0;
    let drawnStations = 0;
    const saucerList: Entity[] = [];
    this.stationIds.length = 0;
    for (const e of game.field.entities) {
      if (e.dead) continue;
      if (e.kind === "asteroid") {
        const r = this.rockRadius[e.shape] * e.scale;
        const p = this.place(e, camPos, this.tmpM);
        if (!this.visible(p, r)) continue;
        const lod = lodFor(screenRadius(r, p.length(), this.camera.fov, heightPx));
        const ids = this.rockIds[e.shape][lod];
        this.rocks[e.shape][lod].setMatrixAt(ids.length, this.tmpM);
        ids.push(e.id);
        drawnRocks++;
      } else if (e.kind === "station") {
        const p = this.place(e, camPos, this.tmpM);
        if (!this.visible(p, this.stationRadius * e.scale)) continue;
        this.stations.setMatrixAt(this.stationIds.length, this.tmpM);
        this.stationIds.push(e.id);
        drawnStations++;
      } else saucerList.push(e);
    }
    for (let s = 0; s < this.rocks.length; s++)
      for (let l = 0; l < this.rocks[s].length; l++) {
        const mesh = this.rocks[s][l];
        mesh.count = this.rockIds[s][l].length;
        mesh.visible = mesh.count > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
    this.stations.count = this.stationIds.length;
    this.stations.visible = this.stations.count > 0;
    this.stations.instanceMatrix.needsUpdate = true;

    // saucers, with blinking rim lights
    saucerList.forEach((e, i) => {
      const g = this.saucers[i];
      if (!g) return;
      const p = this.place(e, camPos, this.tmpM);
      g.visible = this.visible(p, this.saucerRadius * e.scale);
      if (!g.visible) return;
      g.matrixAutoUpdate = false;
      g.matrix.copy(this.tmpM);
      g.matrixWorldNeedsUpdate = true; // without this three.js keeps the old place
      const lights = this.saucerLights[i];
      const col = new THREE.Color();
      for (let k = 0; k < lights.count; k++) {
        const on = Math.floor(t * 6 + k) % 3 === 0;
        col.setRGB(on ? 1 : 0.35, on ? 0.95 : 0.3, on ? 0.55 : 0.45);
        lights.setColorAt(k, col);
      }
      lights.instanceColor!.needsUpdate = true;
    });
    for (let i = saucerList.length; i < this.saucers.length; i++) this.saucers[i].visible = false;

    // lasers
    const lasers = game.field.effects.filter((f): f is Laser => f.kind === "laser").slice(-BEAM_POOL);
    if (lasers.length) {
      const pos: number[] = [];
      const core: number[] = [];
      const glow: number[] = [];
      for (const b of lasers) {
        const from = b.fromGun ? Field.gun(cam) : b.from;
        const f = Math.max(0, b.timer / b.max);
        pos.push(from.x - camPos.x, from.y - camPos.y, from.z - camPos.z, b.to.x - camPos.x, b.to.y - camPos.y, b.to.z - camPos.z);
        // full green, like the original, easing out at the very end
        const k = Math.min(1, f * 2.5);
        core.push(0.55 * k, 1 * k, 0.55 * k, 0.55 * k, 1 * k, 0.55 * k);
        glow.push(0, 0.9 * k, 0.15 * k, 0, 0.9 * k, 0.15 * k);
      }
      for (const v of pos) if (!Number.isFinite(v)) problems.push("laser end is not a number");
      setSegments(this.beams, pos, core);
      setSegments(this.beamGlow, pos, glow);
    }
    this.beams.visible = this.beamGlow.visible = lasers.length > 0;

    // sparks and flashes
    const sparks = game.field.effects.filter((f): f is Spark => f.kind === "spark").slice(-SPARK_POOL);
    const dpr = this.renderer.getPixelRatio();
    this.sparks.forEach((p, i) => {
      const s = sparks[i];
      const fl = this.flashes[i];
      p.visible = fl.visible = !!s;
      if (!s) return;
      p.geometry = this.sparkGeos[s.seed % SPARK_VARIANTS];
      const u = (p.material as THREE.ShaderMaterial).uniforms;
      const age = s.max - s.timer;
      u.uOrigin.value.set(s.pos.x - camPos.x, s.pos.y - camPos.y, s.pos.z - camPos.z);
      u.uT.value = age;
      u.uFade.value = Math.max(0, s.timer / s.max);
      u.uSize.value = 4 * dpr;
      fl.position.copy(u.uOrigin.value);
      const k = age / s.max;
      fl.scale.setScalar(s.size * (2.5 + 5 * k));
      (fl.material as THREE.SpriteMaterial).opacity = (1 - k) * 0.9;
    });

    this.renderer.render(this.scene, this.camera);

    if (audit) {
      if (!game.field.healthy()) problems.push("a rock, station or saucer has a position that is not a number");
      const seen = new Set<number>();
      const byId = new Map(game.field.entities.map((e) => [e.id, e]));
      const check = (mesh: THREE.InstancedMesh, ids: number[]) => {
        for (let i = 0; i < mesh.count; i++) {
          mesh.getMatrixAt(i, this.tmpM);
          if (!this.tmpM.elements.every(Number.isFinite)) problems.push(`instance matrix ${i} is not a number`);
          const e = byId.get(ids[i]);
          if (!e || e.dead) problems.push(`drew a missing or broken thing (${ids[i]})`);
          if (seen.has(ids[i])) problems.push(`drew ${ids[i]} twice`);
          seen.add(ids[i]);
        }
      };
      this.rocks.forEach((row, s) => row.forEach((m, l) => check(m, this.rockIds[s][l])));
      check(this.stations, this.stationIds);
      if (!this.camera.matrixWorldInverse.elements.every(Number.isFinite)) problems.push("camera is not a number");
      this.lastAudit = { problems, drawnRocks, drawnStations, beams: lasers.length, sparks: sparks.length };
    }
  }
}

function setSegments(l: LineSegments2, pos: number[], col: number[]): void {
  const g = l.geometry as LineSegmentsGeometry;
  g.setPositions(pos);
  g.setColors(col);
}

function makeStars(): THREE.Points {
  const rng = new Rng(4242);
  const n = 2600;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    // even spread over the sky
    const z = rng.uniform(-1, 1);
    const a = rng.uniform(0, Math.PI * 2);
    const r = Math.sqrt(1 - z * z);
    const R = C.CAMERA_FAR * 0.98;
    pos.set([Math.cos(a) * r * R, z * R, Math.sin(a) * r * R], i * 3);
    const b = 0.08 + Math.pow(rng.random(), 3) * 0.55;
    const warm = rng.random();
    col.set([b * (0.9 + 0.1 * warm), b * 0.95, b * (1.05 - 0.15 * warm)], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const m = new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, fog: false, depthWrite: false });
  const p = new THREE.Points(g, m);
  p.renderOrder = -1;
  p.frustumCulled = false;
  return p;
}

let glowTex: THREE.Texture | null = null;
function glowTexture(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.25, "rgba(255,220,170,0.55)");
  grad.addColorStop(1, "rgba(255,160,80,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

const SPARK_VERT = /* glsl */ `
uniform vec3 uOrigin;
uniform float uT;
uniform float uSize;
attribute vec3 velocity;
attribute float tint;
varying float vTint;
void main() {
  vTint = tint;
  vec4 mv = modelViewMatrix * vec4(uOrigin + velocity * uT, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize;
}`;

const SPARK_FRAG = /* glsl */ `
uniform float uFade;
varying float vTint;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.2, length(d));
  // white sparks fading to black, like the original, with a touch of warmth on some
  vec3 c = mix(vec3(1.0), vec3(1.0, 0.8, 0.55), vTint * 0.6);
  gl_FragColor = vec4(c * uFade * a, 1.0);
}`;
