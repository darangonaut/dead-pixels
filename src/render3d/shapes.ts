import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { noise, type V3 } from './body';
import type { Kit } from './kit';

type Turn = [number, number, number];

/** Posunie každý vrchol a dopočíta hladké normály. */
function warp(source: THREE.BufferGeometry, move: (p: THREE.Vector3) => void) {
  source.deleteAttribute('uv');
  source.deleteAttribute('normal');
  const g = mergeVertices(source, 1e-4);
  const at = g.getAttribute('position');
  const p = new THREE.Vector3();
  for (let i = 0; i < at.count; i++) {
    move(p.fromBufferAttribute(at, i));
    at.setXYZ(i, p.x, p.y, p.z);
  }
  g.computeVertexNormals();
  return g;
}

/** Mäkké vrece ležiace na zemi. `square` pod 1 ho robí hranatejším, `rough` pokrčeným. */
export function sack(
  w: number,
  h: number,
  d: number,
  seed: number,
  { square = 0.55, rough = 0.12, cols = 9, rows = 5 } = {},
): THREE.BufferGeometry {
  const push = (v: number) => (Math.sign(v) * Math.abs(v) ** square) / 2;
  return warp(new THREE.SphereGeometry(1, cols, rows), (p) => {
    const k = 1 + (noise([p.x, p.y, p.z], 2.2, seed) - 0.5) * rough * 2;
    // Konce sú tenšie a ovisnuté, plné vrece sa prehne cez to, na čom leží.
    const end = Math.abs(p.x) ** 3;
    p.set(push(p.x) * w * k, push(p.y) * h * k * (1 - end * 0.3), push(p.z) * d * k);
    p.y += h / 2 - end * h * 0.12;
  });
}

/** Vrece na odpad: dole rozliate, hore stiahnuté do uzla. */
export const binBag = (r: number, h: number, seed: number): THREE.BufferGeometry =>
  warp(new THREE.SphereGeometry(1, 10, 7), (p) => {
    const crease = 1 + (noise([p.x, p.y, p.z], 3.4, seed) - 0.5) * 0.45;
    const neck = p.y > 0.6 ? 1 - (p.y - 0.6) * 1.5 : 1;
    const wide = r * crease * neck * (p.y < 0 ? 1.08 : 1);
    p.set(p.x * wide, p.y > 0.95 ? h * 1.12 : ((p.y + 0.8) / 1.8) * h, p.z * wide);
    p.y = Math.max(0, p.y);
  });

/** Krabica s oblými hranami, pokrčená a prehnutá podľa `rough`. */
export const dented = (w: number, h: number, d: number, r: number, seed: number, rough: number) =>
  warp(new RoundedBoxGeometry(w, h, d, 1, r), (p) => {
    const push = (axis: number) => (noise([p.x, p.y, p.z], 2.1, seed + axis) - 0.5) * rough;
    p.set(p.x + push(1), p.y + push(2), p.z + push(3));
  }).translate(0, h / 2, 0);

/** Doska: kváder, ktorého rohy nie sú celkom rovno. */
export function plank(w: number, h: number, d: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const at = g.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const p: V3 = [at.getX(i), at.getY(i), at.getZ(i)];
    const off = (k: number) => (noise(p, 5, seed + k) - 0.5) * 0.05;
    at.setXYZ(i, p[0] + off(1), p[1] + off(2) * 0.5, p[2] + off(3) * 0.5);
  }
  g.computeVertexNormals();
  return g;
}

/** Povrch natiahnutý cez uzavreté prierezy; hrany ostrejšie než `crease` ostanú ostré. */
export function loft(rings: readonly (readonly V3[])[], crease = 0.7): THREE.BufferGeometry {
  const n = rings[0]!.length;
  const index: number[] = [];
  for (let i = 0; i < rings.length - 1; i++)
    for (let j = 0; j < n; j++) {
      const [a, b] = [i * n + j, i * n + ((j + 1) % n)];
      index.push(a, b, a + n, b, b + n, a + n);
    }
  for (let j = 1; j < n - 1; j++) {
    const last = (rings.length - 1) * n;
    index.push(0, j + 1, j, last, last + j, last + j + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(rings.flat(2), 3));
  g.setIndex(index);
  if (crease < 3) return toCreasedNormals(g, crease);
  g.computeVertexNormals();
  return g;
}

/** Ohnutá rúrka či konár cez body, s hrúbkou v každom z nich. */
export function limb(points: readonly V3[], radii: readonly number[], sides = 5) {
  const at = points.map((p) => new THREE.Vector3(...p));
  const all = at.at(-1)!.clone().sub(at[0]!);
  const ref = Math.abs(all.y) > all.length() * 0.7 ? [1, 0, 0] : [0, 1, 0];
  const rings = at.map((p, i) => {
    const along = (at[i + 1] ?? p).clone().sub(at[i - 1] ?? p);
    const u = new THREE.Vector3(...ref).cross(along).normalize();
    const v = along.normalize().cross(u);
    return Array.from({ length: sides }, (_, j): V3 => {
      const a = (j / sides) * Math.PI * 2;
      const [c, s] = [Math.cos(a) * radii[i]!, Math.sin(a) * radii[i]!];
      return [p.x + u.x * c + v.x * s, p.y + u.y * c + v.y * s, p.z + u.z * c + v.z * s];
    });
  });
  return loft(rings, 4);
}

/** Látka alebo plachta: sieť, ktorej výšku určí `y`. */
export const cloth = (
  w: number,
  d: number,
  cols: number,
  rows: number,
  y: (x: number, z: number) => number,
): THREE.BufferGeometry =>
  warp(new THREE.PlaneGeometry(w, d, cols, rows).rotateX(-Math.PI / 2), (p) => {
    p.y = y(p.x, p.z);
  });

/** Miesto v scéne: tvary pridáva v súradniciach veci, ktorá na ňom stojí natočená o `turn`. */
export class Spot {
  constructor(
    private readonly kit: Kit,
    private readonly X: number,
    private readonly Z: number,
    private readonly turn = 0,
  ) {}

  put(g: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, turn?: Turn): this {
    if (turn) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)));
    this.kit.add(g.translate(x, y, z), color, this.X, 0, this.Z, [0, this.turn, 0]);
    return this;
  }
  /** Plynulé škvrny: `tint` upraví farbu vrcholu podľa jeho miesta na veci. */
  stain(
    source: THREE.BufferGeometry,
    color: number,
    tint: (c: THREE.Color, x: number, y: number, z: number) => void,
  ): this {
    const g = source.index ? source.toNonIndexed() : source;
    const local = g.getAttribute('position').clone();
    this.put(g, color);
    // Kit medzitým farbu stlmil, miešať sa musí až s výsledkom.
    const colors = g.getAttribute('color');
    const c = new THREE.Color();
    for (let i = 0; i < local.count; i++) {
      tint(c.fromBufferAttribute(colors, i), local.getX(i), local.getY(i), local.getZ(i));
      colors.setXYZ(i, c.r, c.g, c.b);
    }
    return this;
  }
  /** Farbu dostane každý trojuholník podľa svojho stredu: hrdza, špina, pruhy. */
  paint(source: THREE.BufferGeometry, pick: (x: number, y: number, z: number) => number): this {
    const g = source.index ? source.toNonIndexed() : source;
    const [at, normal] = [g.getAttribute('position').array, g.getAttribute('normal').array];
    const groups = new Map<number, { at: number[]; normal: number[] }>();
    for (let i = 0; i < at.length; i += 9) {
      const mid = (k: number) => (at[i + k]! + at[i + k + 3]! + at[i + k + 6]!) / 3;
      const color = pick(mid(0), mid(1), mid(2));
      let group = groups.get(color);
      if (!group) groups.set(color, (group = { at: [], normal: [] }));
      group.at.push(...at.slice(i, i + 9));
      group.normal.push(...normal.slice(i, i + 9));
    }
    for (const [color, group] of groups) {
      const part = new THREE.BufferGeometry();
      part.setAttribute('position', new THREE.Float32BufferAttribute(group.at, 3));
      part.setAttribute('normal', new THREE.Float32BufferAttribute(group.normal, 3));
      this.put(part, color);
    }
    return this;
  }
  /** Kváder, `y` je jeho spodok. */
  box(color: number, w: number, h: number, d: number, x = 0, y = 0, z = 0, turn?: Turn): this {
    return this.put(new THREE.BoxGeometry(w, h, d), color, x, y + h / 2, z, turn);
  }
  tube(color: number, r: number, h: number, x = 0, y = 0, z = 0, sides = 8, top = r): this {
    return this.put(new THREE.CylinderGeometry(top, r, h, sides), color, x, y + h / 2, z);
  }
}
