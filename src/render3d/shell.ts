import * as THREE from 'three';
import { grim } from './kit';

/** Povrch, ktorý na stenu dokreslí shader; čísla pozná `surface.ts`. */
export const enum Skin {
  Plain,
  Brick,
  Plaster,
  Concrete,
  Felt,
  Gravel,
  Metal,
  Tiles,
  Glass,
  Wood,
  Blood,
}

/** Číslo povrchu v 16-bitovej štvrtej zložke farby. */
export const SKIN_STEP = 4096;

export type Vec = readonly [number, number, number];

/** Strana políčka: stred hrany v rovine zeme a normála von. */
export interface Side {
  x: number;
  z: number;
  i: number;
  j: number;
}

/** Najpriaznivejší uhol, pod akým môže kamera na okraji obrazu plochu ešte zazrieť. */
const hidden = ([x, y, z]: Vec): boolean =>
  0.35 * Math.abs(x) + (y > 0 ? 1 : 0.6) * y + (z > 0 ? 0.75 : 0.22) * z <= 0;

const tones = new Map<number, THREE.Color>();
const tone = (color: number): THREE.Color => {
  let c = tones.get(color);
  if (!c) tones.set(color, (c = grim(color)));
  return c;
};

/**
 * Skladá steny z holých štvoruholníkov. `Kit` robí z každého kvádra vlastnú geometriu,
 * pri tisícoch okien by stavba úrovne trvala sekundy.
 */
export class Shell {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  private readonly skin: number[] = [];
  private readonly index: number[] = [];

  get empty(): boolean {
    return this.index.length === 0;
  }

  private vertex(p: Vec, n: Vec, c: THREE.Color, skin: Skin): void {
    this.position.push(p[0], p[1], p[2]);
    this.normal.push(n[0], n[1], n[2]);
    this.color.push(c.r, c.g, c.b);
    this.skin.push(skin);
  }
  /** Body proti smeru hodín pri pohľade spredu; bez normál je plocha rovná. */
  quad(color: number, skin: Skin, points: readonly [Vec, Vec, Vec, Vec], normals?: readonly Vec[]) {
    const [a, b, c] = points;
    let flat: Vec = [0, 1, 0];
    if (!normals) {
      const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx] as const;
      const l = Math.hypot(...n) || 1;
      flat = [n[0] / l, n[1] / l, n[2] / l];
    }
    // Kamera hľadí stále zhora na sever: plochy otočené od nej by sa počítali zbytočne.
    if ((normals ?? [flat]).every(hidden)) return this;
    const first = this.skin.length;
    const paint = tone(color);
    points.forEach((p, i) => this.vertex(p, normals?.[i] ?? flat, paint, skin));
    this.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    return this;
  }
  /** Vodorovná plocha z obrysu; body idú po smere hodín pri pohľade zhora na [x, z]. */
  lid(color: number, skin: Skin, points: readonly (readonly [number, number])[], y: number) {
    const first = this.skin.length;
    const paint = tone(color);
    for (const [x, z] of points) this.vertex([x, y, z], [0, 1, 0], paint, skin);
    for (let i = 2; i < points.length; i++) this.index.push(first, first + i, first + i - 1);
    return this;
  }
  /** Kváder na zemi alebo streche; spodok nevidno, preto chýba. */
  box(
    color: number,
    skin: Skin,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    turn = 0,
  ) {
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const p = (i: number, k: number, j: number): Vec => {
      const [a, b] = [(i * w) / 2, (j * d) / 2];
      return [x + a * cos + b * sin, y + k * h, z - a * sin + b * cos];
    };
    this.quad(color, skin, [p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1)]);
    this.quad(color, skin, [p(-1, 0, 1), p(1, 0, 1), p(1, 1, 1), p(-1, 1, 1)]);
    this.quad(color, skin, [p(1, 0, 1), p(1, 0, -1), p(1, 1, -1), p(1, 1, 1)]);
    this.quad(color, skin, [p(1, 0, -1), p(-1, 0, -1), p(-1, 1, -1), p(1, 1, -1)]);
    return this.quad(color, skin, [p(-1, 0, -1), p(-1, 0, 1), p(-1, 1, 1), p(-1, 1, -1)]);
  }
  /** Rúra medzi dvoma bodmi. */
  pipe(color: number, skin: Skin, r: number, from: Vec, to: Vec, sides = 7, end = r) {
    const a = new THREE.Vector3(...from);
    const axis = new THREE.Vector3(...to).sub(a);
    const dir = axis.clone().normalize();
    const u = new THREE.Vector3(Math.abs(dir.y) > 0.9 ? 1 : 0, Math.abs(dir.y) > 0.9 ? 0 : 1, 0)
      .cross(dir)
      .normalize();
    const w = dir.clone().cross(u);
    const ring = Array.from({ length: sides }, (_, i) => {
      const t = (i / sides) * Math.PI * 2;
      return u.clone().multiplyScalar(Math.cos(t)).addScaledVector(w, Math.sin(t));
    });
    const at = (n: THREE.Vector3, top: boolean): Vec => [
      a.x + n.x * (top ? end : r) + (top ? axis.x : 0),
      a.y + n.y * (top ? end : r) + (top ? axis.y : 0),
      a.z + n.z * (top ? end : r) + (top ? axis.z : 0),
    ];
    for (let i = 0; i < sides; i++) {
      const [m, n] = [ring[i]!, ring[(i + 1) % sides]!];
      const [mn, nn]: [Vec, Vec] = [
        [m.x, m.y, m.z],
        [n.x, n.y, n.z],
      ];
      this.quad(
        color,
        skin,
        [at(m, false), at(n, false), at(n, true), at(m, true)],
        [mn, nn, nn, mn],
      );
      if (end > 0.02 && i > 1)
        this.quad(color, skin, [
          at(ring[0]!, true),
          at(ring[i - 1]!, true),
          at(m, true),
          at(m, true),
        ]);
    }
    return this;
  }
  /** Zvislý valec, `y` je jeho spodok. */
  tube(
    color: number,
    skin: Skin,
    r: number,
    h: number,
    x: number,
    y: number,
    z: number,
    sides = 9,
    top = r,
  ) {
    return this.pipe(color, skin, r, [x, y, z], [x, y + h, z], sides, top);
  }
  /** Hotový tvar z Three.js; `scale` a `turn` okolo zvislej osi. */
  add(
    geometry: THREE.BufferGeometry,
    color: number,
    skin: Skin,
    at: Vec,
    scale: Vec = [1, 1, 1],
    turn = 0,
  ) {
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(...at),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn),
      new THREE.Vector3(...scale),
    );
    const shape = geometry.clone().applyMatrix4(matrix);
    const [p, n] = [shape.getAttribute('position'), shape.getAttribute('normal')];
    const first = this.skin.length;
    const paint = tone(color);
    for (let i = 0; i < p.count; i++)
      this.vertex(
        [p.getX(i), p.getY(i), p.getZ(i)],
        [n.getX(i), n.getY(i), n.getZ(i)],
        paint,
        skin,
      );
    const count = shape.index?.count ?? p.count;
    for (let i = 0; i < count; i++) this.index.push(first + (shape.index?.getX(i) ?? i));
    return this;
  }

  /** Bod na stene: `u` pozdĺž, `y` výška, `o` ako ďaleko trčí von. */
  static at({ x, z, i, j }: Side, u: number, y: number, o: number): Vec {
    return [x + u * j + o * i, y, z - u * i + o * j];
  }
  /** Rovná plocha rovnobežná so stenou. */
  pane(
    s: Side,
    color: number,
    skin: Skin,
    u0: number,
    u1: number,
    y0: number,
    y1: number,
    o: number,
  ) {
    const p = (u: number, y: number) => Shell.at(s, u, y, o);
    return this.quad(color, skin, [p(u0, y0), p(u1, y0), p(u1, y1), p(u0, y1)]);
  }
  /** Doska pripevnená na stenu od `o0` po `o1`, s ubranou hornou hranou. */
  slab(
    s: Side,
    color: number,
    skin: Skin,
    u0: number,
    u1: number,
    y0: number,
    y1: number,
    o0: number,
    o1: number,
    bevel = 0,
  ) {
    const p = (u: number, y: number, o: number) => Shell.at(s, u, y, o);
    const [y, o] = [y1 - bevel, o1 - bevel];
    this.quad(color, skin, [p(u0, y0, o1), p(u1, y0, o1), p(u1, y, o1), p(u0, y, o1)]);
    if (bevel) this.quad(color, skin, [p(u0, y, o1), p(u1, y, o1), p(u1, y1, o), p(u0, y1, o)]);
    this.quad(color, skin, [p(u0, y1, o), p(u1, y1, o), p(u1, y1, o0), p(u0, y1, o0)]);
    this.quad(color, skin, [p(u1, y0, o1), p(u1, y0, o0), p(u1, y1, o0), p(u1, y, o1)]);
    this.quad(color, skin, [p(u0, y0, o0), p(u0, y0, o1), p(u0, y, o1), p(u0, y1, o0)]);
    return this;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    // Úsporné typy skoro o polovicu zmenšia, čo karta číta; štvrtá zložka farby nesie povrch.
    const normal = new Int8Array(this.skin.length * 4);
    const color = new Uint16Array(this.skin.length * 4);
    this.skin.forEach((skin, i) => {
      for (let k = 0; k < 3; k++) {
        normal[i * 4 + k] = Math.round(this.normal[i * 3 + k]! * 127);
        color[i * 4 + k] = Math.round(Math.min(1, this.color[i * 3 + k]!) * 65535);
      }
      color[i * 4 + 3] = skin * SKIN_STEP;
    });
    g.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
    g.setAttribute('color', new THREE.BufferAttribute(color, 4, true));
    g.setIndex(this.index);
    return g;
  }
  mesh(material: THREE.Material, shadow = true): THREE.Mesh {
    const mesh = new THREE.Mesh(this.build(), material);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    return mesh;
  }
}
