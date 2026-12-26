import * as THREE from 'three';

export type V3 = readonly [number, number, number];

/** Kúsok tela: zúžená kapsula z `a` do `b`. Susedné sa do seba hladko zlejú. */
export interface Blob {
  a: V3;
  b: V3;
  ra: number;
  rb: number;
  /** Kosť, s ktorou sa hýbe. */
  bone: number;
  paint: string;
  /** Ako ďaleko sa zlieva so susedmi. */
  soft?: number;
  /** Diera namiesto hmoty: očná jama, ústa, rana. */
  cut?: boolean;
}

/**
 * Dve vrstvy farby. Kde je `by` kladné, vidno spodnú (koža pod handrou). Hranicu kreslí až
 * shader, preto je ostrá aj na riedkej sieti.
 */
export interface Coat {
  top: THREE.Color;
  under: THREE.Color;
  by: number;
}
/** Farba miesta: `h` je poloha pozdĺž kapsuly (0 až 1), `n` šum. */
export type Painter = (paint: string, p: V3, h: number, n: typeof noise) => Coat;

/** Celočíselné miešanie je oveľa rýchlejšie než sínus, a šum sa počíta milióny ráz. */
const hash = (x: number, y: number, z: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Hladký šum 0 až 1, vždy rovnaký pre to isté miesto. */
export function noise(p: V3, scale: number, seed = 0): number {
  const [x, y, z] = [p[0] * scale + seed * 17.3, p[1] * scale, p[2] * scale];
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const ease = (t: number) => t * t * (3 - 2 * t);
  const [u, v, w] = [ease(x - i), ease(y - j), ease(z - k)];
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const row = (dy: number, dz: number) =>
    mix(hash(i, j + dy, k + dz), hash(i + 1, j + dy, k + dz), u);
  return mix(mix(row(0, 0), row(1, 0), v), mix(row(0, 1), row(1, 1), v), w);
}

/** Strana kocky, na ktoré sa mriežka delí. */
const BLOCK = 4;

/** Vzdialenosť bodu od kapsuly a poloha pozdĺž nej. */
function reach(blob: Blob, x: number, y: number, z: number): [number, number] {
  const { a, b } = blob;
  const [bx, by, bz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [px, py, pz] = [x - a[0], y - a[1], z - a[2]];
  const long = bx * bx + by * by + bz * bz;
  const h = long ? Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / long)) : 0;
  const d = Math.hypot(px - bx * h, py - by * h, pz - bz * h);
  return [d - (blob.ra + (blob.rb - blob.ra) * h), h];
}

/**
 * Vymodeluje súvislý povrch z kapsúl (surface nets) aj s farbami, zatienením záhybov
 * a váhami kostí. `rough` je nerovnosť povrchu. Ďalšie farbenia toho istého tvaru uloží
 * ako `color1`, `tear1`…, lebo modelovanie je drahé a farby lacné.
 */
export function sculpt(
  blobs: readonly Blob[],
  cell: number,
  painters: readonly Painter[],
  rough = 0,
  /** Šírka prechodu medzi látkami v bunkách; čisté oblečenie ho má ostrý. */
  seam = 1.6,
): THREE.BufferGeometry {
  const field = (x: number, y: number, z: number, near: readonly Blob[]): number => {
    let d = 1e3;
    for (const blob of near) {
      const [r] = reach(blob, x, y, z);
      const k = blob.soft ?? 0.04;
      if (blob.cut) {
        const h = Math.max(0, k - Math.abs(d + r)) / k;
        d = Math.max(d, -r) + (h * h * k) / 4;
      } else {
        const h = Math.max(0, k - Math.abs(d - r)) / k;
        d = Math.min(d, r) - (h * h * k) / 4;
      }
    }
    return rough && d < cell * 3 ? d + (noise([x, y, z], 13) - 0.5) * rough : d;
  };
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const { a, b, ra, rb, cut } of blobs)
    if (!cut)
      for (let i = 0; i < 3; i++) {
        low[i] = Math.min(low[i]!, a[i]! - ra, b[i]! - rb);
        high[i] = Math.max(high[i]!, a[i]! + ra, b[i]! + rb);
      }
  const pad = cell * 2 + 0.03;
  const size = low.map((v, i) => Math.ceil((high[i]! - v + pad * 2) / cell) + 1);
  const [nx, ny, nz] = size as [number, number, number];
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const spot = (i: number, axis: number) => low[axis]! - pad + i * cell;
  const values = new Float32Array(nx * ny * nz);
  // Mriežka po kockách: každá počíta len s kapsulami, ktoré do nej dosiahnu.
  const [bx, by] = [Math.ceil(nx / BLOCK), Math.ceil(ny / BLOCK)];
  const local: Blob[][] = [];
  const blockOf = (i: number, j: number, k: number) =>
    Math.floor(i / BLOCK) + bx * (Math.floor(j / BLOCK) + by * Math.floor(k / BLOCK));
  // Rezerva pokryje aj body, ktorými sa meria zatienenie záhybov.
  const margin = (BLOCK / 2) * cell * Math.sqrt(3) + 0.1;
  for (let k = 0; k < nz; k += BLOCK)
    for (let j = 0; j < ny; j += BLOCK)
      for (let i = 0; i < nx; i += BLOCK) {
        const half = (BLOCK - 1) / 2;
        const c = [spot(i + half, 0), spot(j + half, 1), spot(k + half, 2)] as const;
        const near = blobs.filter((blob) => reach(blob, ...c)[0] < margin + (blob.soft ?? 0.04));
        local[blockOf(i, j, k)] = near;
        for (let dk = k; dk < Math.min(nz, k + BLOCK); dk++)
          for (let dj = j; dj < Math.min(ny, j + BLOCK); dj++)
            for (let di = i; di < Math.min(nx, i + BLOCK); di++)
              values[at(di, dj, dk)] = near.length
                ? field(spot(di, 0), spot(dj, 1), spot(dk, 2), near)
                : 1;
      }

  // Jeden vrchol v každej bunke, cez ktorú povrch prechádza.
  const vertex = new Int32Array(values.length).fill(-1);
  const positions: number[] = [];
  const homes: Blob[][] = [];
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const sum = [0, 0, 0];
        let n = 0;
        for (let c = 0; c < 8; c++)
          for (let axis = 0; axis < 3; axis++) {
            if (c & (1 << axis)) continue;
            const from = [c & 1, (c >> 1) & 1, (c >> 2) & 1];
            const to = [...from];
            to[axis] = 1;
            const va = values[at(i + from[0]!, j + from[1]!, k + from[2]!)]!;
            const vb = values[at(i + to[0]!, j + to[1]!, k + to[2]!)]!;
            if (va < 0 === vb < 0) continue;
            from[axis] = va / (va - vb);
            for (let e = 0; e < 3; e++) sum[e]! += from[e]!;
            n++;
          }
        if (!n) continue;
        vertex[at(i, j, k)] = positions.length / 3;
        homes.push(local[blockOf(i, j, k)]!);
        positions.push(
          spot(i + sum[0]! / n, 0),
          spot(j + sum[1]! / n, 1),
          spot(k + sum[2]! / n, 2),
        );
      }

  const count = positions.length / 3;
  const normals = new Float32Array(count * 3);
  const tops = painters.map(() => new Float32Array(count * 3));
  const tears = painters.map(() => new Float32Array(count * 4));
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  for (let v = 0; v < count; v++) {
    const p = [positions[v * 3]!, positions[v * 3 + 1]!, positions[v * 3 + 2]!] as const;
    const near = homes[v]!;
    const e = cell * 0.7;
    const n = new THREE.Vector3(
      field(p[0] + e, p[1], p[2], near) - field(p[0] - e, p[1], p[2], near),
      field(p[0], p[1] + e, p[2], near) - field(p[0], p[1] - e, p[2], near),
      field(p[0], p[1], p[2] + e, near) - field(p[0], p[1], p[2] - e, near),
    ).normalize();
    n.toArray(normals, v * 3);

    let best = Infinity;
    let paint = '';
    let along = 0;
    // Druhá najbližšia farba zjemní hranu medzi látkami, inak by bola zubatá.
    let second = Infinity;
    let other = '';
    let otherAlong = 0;
    const bones = new Map<number, number>();
    for (const blob of near) {
      const [r, h] = reach(blob, ...p);
      const gap = blob.cut ? Math.abs(r) - cell * 0.4 : r;
      if (gap < best) {
        if (blob.paint !== paint) [second, other, otherAlong] = [best, paint, along];
        [best, paint, along] = [gap, blob.paint, h];
      } else if (gap < second && blob.paint !== paint)
        [second, other, otherAlong] = [gap, blob.paint, h];
      if (!blob.cut) bones.set(blob.bone, Math.min(bones.get(blob.bone) ?? Infinity, r));
    }
    // Záhyby a miesta, kam svetlo nedôjde, stmavnú.
    const far = 0.09;
    const open = field(p[0] + n.x * far, p[1] + n.y * far, p[2] + n.z * far, near) / far;
    const light = 0.35 + 0.65 * Math.min(1, Math.max(0, open));
    const blend = other ? Math.max(0, 0.5 - (second - best) / (cell * seam)) : 0;
    painters.forEach((painter, i) => {
      const c = painter(paint, p, along, noise);
      if (blend) {
        const next = painter(other, p, otherAlong, noise);
        c.top.lerp(next.top, blend);
        c.under.lerp(next.under, blend);
        c.by += (next.by - c.by) * blend;
      }
      c.top.multiplyScalar(light).toArray(tops[i]!, v * 3);
      c.under.multiplyScalar(light).toArray(tears[i]!, v * 4);
      tears[i]![v * 4 + 3] = c.by;
    });

    const top = [...bones].sort((a, b) => a[1] - b[1]).slice(0, 4);
    const weights = top.map(([, r]) => Math.exp((top[0]![1] - r) / 0.028));
    const total = weights.reduce((a, b) => a + b, 0);
    top.forEach(([bone], i) => {
      skinIndex[v * 4 + i] = bone;
      skinWeight[v * 4 + i] = weights[i]! / total;
    });
  }

  const index: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) =>
    flip ? index.push(a, c, b, a, d, c) : index.push(a, b, c, a, c, d);
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const inside = values[at(i, j, k)]! < 0;
        const cellAt = (di: number, dj: number, dk: number) => vertex[at(i - di, j - dj, k - dk)]!;
        if (inside !== values[at(i + 1, j, k)]! < 0)
          quad(cellAt(0, 1, 1), cellAt(0, 0, 1), cellAt(0, 0, 0), cellAt(0, 1, 0), !inside);
        if (inside !== values[at(i, j + 1, k)]! < 0)
          quad(cellAt(1, 0, 1), cellAt(1, 0, 0), cellAt(0, 0, 0), cellAt(0, 0, 1), !inside);
        if (inside !== values[at(i, j, k + 1)]! < 0)
          quad(cellAt(1, 1, 0), cellAt(0, 1, 0), cellAt(0, 0, 0), cellAt(1, 0, 0), !inside);
      }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  painters.forEach((_, i) => {
    const n = i || '';
    g.setAttribute(`color${n}`, new THREE.BufferAttribute(tops[i]!, 3));
    g.setAttribute(`tear${n}`, new THREE.BufferAttribute(tears[i]!, 4));
  });
  g.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  g.setIndex(index);
  return g;
}
