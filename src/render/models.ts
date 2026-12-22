/**
 * The space station and the flying saucer, built from simple shapes in code. They follow the
 * size and look of the original models (an ISS-like station with blue solar wings, a blue saucer
 * with a pink ring and a glass dome), so the repo needs no model files of unknown origin.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { DIFFUSE_STRENGTH } from "../core/config";

type RGB = [number, number, number];

/** Colours are given as they should look in full sun; the sun is DIFFUSE_STRENGTH strong. */
const sun = (c: RGB): RGB => [c[0] / DIFFUSE_STRENGTH, c[1] / DIFFUSE_STRENGTH, c[2] / DIFFUSE_STRENGTH];

function paint(g: THREE.BufferGeometry, c: RGB): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.deleteAttribute("uv");
  const n = geo.attributes.position.count;
  const col = new Float32Array(n * 3);
  const s = sun(c);
  for (let i = 0; i < n; i++) col.set(s, i * 3);
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return geo;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, c: RGB): THREE.BufferGeometry {
  return paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
}

function cylX(r: number, len: number, x: number, y: number, z: number, c: RGB, seg = 12): THREE.BufferGeometry {
  return paint(new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2).translate(x, y, z), c);
}

const GOLD: RGB = [0.85, 0.7, 0.45];
const PANEL: RGB = [0.62, 0.74, 1.0];
const PANEL_EDGE: RGB = [0.42, 0.5, 0.72];
const WHITE: RGB = [0.95, 0.95, 0.92];
const GREY: RGB = [0.55, 0.56, 0.6];
const RADIATOR: RGB = [0.9, 0.92, 0.97];

/** Station, about 28 x 9 x 56 units like the original model, centred on its middle. */
export function stationGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // the long truss
  parts.push(box(1.3, 1.3, 50, 0, 0, 0, GOLD));
  // four solar arrays at each end, wings on both sides of the truss
  for (const z of [-25, -19.5, 19.5, 25])
    for (const side of [-1, 1]) {
      parts.push(box(0.5, 0.5, 0.5, side * 1.2, 0, z, GREY)); // joint
      parts.push(box(11.8, 0.18, 0.25, side * 7.3, 0, z, PANEL_EDGE)); // mast
      for (const dz of [-1.25, 1.25])
        for (let s = 0; s < 4; s++) {
          const x0 = 1.6 + s * 2.95;
          parts.push(box(2.75, 0.12, 2.1, side * (x0 + 1.375), 0, z + dz, PANEL));
        }
    }
  // living modules across the middle
  parts.push(cylX(1.7, 22, 0, -1.9, 0, WHITE, 14));
  parts.push(cylX(1.3, 6, 0, -1.9, -3.2, WHITE, 12));
  parts.push(cylX(1.3, 6, 0, -1.9, 3.2, WHITE, 12));
  parts.push(paint(new THREE.SphereGeometry(1.9, 12, 8).translate(0, -1.9, 0), WHITE));
  // end caps and docking ports
  for (const x of [-11, 11]) parts.push(paint(new THREE.SphereGeometry(1.7, 10, 6).translate(x, -1.9, 0), GREY));
  // radiators hanging below
  for (const z of [-8, 8]) parts.push(box(0.15, 3.8, 3.2, 0, -2.6, z, RADIATOR));
  parts.push(box(2.4, 0.12, 4.2, 0, 2.6, -11, RADIATOR));
  parts.push(box(2.4, 0.12, 4.2, 0, 2.6, 11, RADIATOR));
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

const HULL: RGB = [0.34, 0.5, 0.95];
const HULL_DARK: RGB = [0.16, 0.24, 0.5];
const RING: RGB = [1.0, 0.78, 0.9];
const DOME: RGB = [0.62, 0.9, 1.0];

/** Saucer, about 424 units across, like the original model; centred on the rim's height. */
export function saucerGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const top = [
    new THREE.Vector2(212, 0),
    new THREE.Vector2(190, 9),
    new THREE.Vector2(140, 20),
    new THREE.Vector2(80, 27),
    new THREE.Vector2(0, 29),
  ];
  const bottom = [
    new THREE.Vector2(0, -25),
    new THREE.Vector2(70, -24),
    new THREE.Vector2(150, -14),
    new THREE.Vector2(212, 0),
  ];
  parts.push(paint(new THREE.LatheGeometry(top, 40), HULL));
  parts.push(paint(new THREE.LatheGeometry(bottom, 40), HULL_DARK));
  // a pink ring on the upper hull
  parts.push(paint(new THREE.TorusGeometry(150, 6, 6, 48).rotateX(Math.PI / 2).translate(0, 21, 0), RING));
  // glass dome
  parts.push(paint(new THREE.SphereGeometry(72, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.75, 1).translate(0, 28, 0), DOME));
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** Little round lights around the saucer's rim (drawn unlit, they blink). */
export const SAUCER_LIGHTS = 12;
export function saucerLightPositions(): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < SAUCER_LIGHTS; i++) {
    const a = (i / SAUCER_LIGHTS) * Math.PI * 2;
    out.push(new THREE.Vector3(Math.cos(a) * 205, 0, Math.sin(a) * 205));
  }
  return out;
}
