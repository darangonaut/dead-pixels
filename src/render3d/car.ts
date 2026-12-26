import * as THREE from 'three';
import { cellNoise } from '@/game/map';
import { noise, type V3 } from './body';
import { type Kit, shade } from './kit';
import { dented, limb, loft, sack, Spot } from './shapes';

export interface CarLook {
  color: number;
  burnt?: boolean;
  ambulance?: boolean;
}

/** Prierezy karosérie odzadu dopredu: x, polovičná šírka, spodok, bok, výška kapoty či strechy. */
type Station = readonly [number, number, number, number, number];
const SEDAN: readonly Station[] = [
  [-1.84, 0.6, 0.42, 0.62, 0.76],
  [-1.78, 0.69, 0.34, 0.72, 0.87],
  [-1.6, 0.74, 0.29, 0.78, 0.93],
  [-1.4, 0.755, 0.275, 0.795, 0.945],
  [-1.15, 0.763, 0.265, 0.805, 0.945],
  [-0.9, 0.765, 0.26, 0.81, 0.93],
  [-0.45, 0.77, 0.26, 0.81, 0.92],
  [0, 0.77, 0.26, 0.8, 0.91],
  [0.45, 0.77, 0.26, 0.79, 0.91],
  [0.75, 0.768, 0.26, 0.78, 0.915],
  [1, 0.763, 0.265, 0.76, 0.91],
  [1.2, 0.76, 0.27, 0.74, 0.88],
  [1.5, 0.74, 0.29, 0.7, 0.82],
  [1.72, 0.69, 0.33, 0.62, 0.74],
  [1.83, 0.58, 0.42, 0.55, 0.63],
];
const VAN: readonly Station[] = [
  [-1.82, 0.7, 0.36, 1.78, 1.9],
  [-1.76, 0.76, 0.32, 1.84, 1.98],
  [-1.5, 0.775, 0.31, 1.855, 2],
  [-1.15, 0.78, 0.3, 1.86, 2.01],
  [-0.75, 0.78, 0.3, 1.86, 2.01],
  [-0.35, 0.78, 0.3, 1.86, 2.01],
  [0, 0.78, 0.3, 1.86, 2],
  [0.5, 0.78, 0.3, 1.82, 1.96],
  [0.62, 0.77, 0.3, 1.7, 1.86],
  [1.02, 0.76, 0.3, 1.02, 1.14],
  [1.4, 0.75, 0.3, 0.92, 1.03],
  [1.7, 0.7, 0.33, 0.76, 0.86],
  [1.83, 0.6, 0.42, 0.6, 0.7],
];

/** Sklo medzi štyrmi rohmi (proti smeru hodín pri pohľade zvonka); rozbité nechá len črepy v ráme. */
function pane(spot: Spot, corners: readonly [V3, V3, V3, V3], broken: boolean, tint: number) {
  const [a, b, c, d] = corners;
  const mid = a.map((_, i) => (a[i]! + b[i]! + c[i]! + d[i]!) / 4) as unknown as V3;
  const between = (p: V3, q: V3, t: number): V3 => [
    p[0] + (q[0] - p[0]) * t,
    p[1] + (q[1] - p[1]) * t,
    p[2] + (q[2] - p[2]) * t,
  ];
  const points: V3[] = [];
  corners.forEach((p, i) => {
    const q = corners[(i + 1) % 4]!;
    if (!broken) points.push(p, q, mid);
    else
      for (let j = 0; j < 3; j++) {
        // V gume ostalo len zopár nízkych črepov, zvyšok je na zemi.
        const n = noise(p, 3, i * 3 + j + 1);
        if (n < 0.42) continue;
        const from = (j + 0.1) / 3;
        points.push(
          between(p, q, from),
          between(p, q, from + 0.26),
          between(between(p, q, from + n * 0.24), mid, 0.06 + (n - 0.42) * 0.3),
        );
      }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
  if (!points.length) return;
  g.computeVertexNormals();
  spot.put(g, tint);
}

/** Vrak auta, stred v [x, z], predok mieri v smere +x otočenom o `turn`. `lit` svieti aj v tme. */
export function addCar(kit: Kit, lit: Kit, look: CarLook, x: number, z: number, turn = 0): void {
  const { color, burnt = false, ambulance = false } = look;
  const spot = new Spot(kit, x, z, turn);
  const roll = (k: number) => cellNoise(Math.round(x * 8), Math.round(z * 8), 700 + k);
  const seed = roll(0) * 50;
  const black = 0x08080a;

  // Preliačiny: miesta, kde do plechu niečo narazilo.
  const dents = [1, 2, 3].map((k) => ({
    x: roll(k) * 3.4 - 1.7,
    z: roll(k + 3) < 0.5 ? -0.75 : 0.75,
    deep: (0.08 + roll(k + 6) * 0.14) * (ambulance ? 0.5 : 1),
  }));
  const press = (px: number, py: number, pz: number): V3 => {
    let [dy, dz] = [0, 0];
    for (const dent of dents) {
      const near = THREE.MathUtils.smoothstep(
        1 - Math.hypot(px - dent.x, (pz - dent.z) * 1.2) / 0.7,
        0,
        1,
      );
      dz -= Math.sign(dent.z) * near * dent.deep;
      if (py > 0.6 && !ambulance) dy -= near * dent.deep * 0.5;
    }
    return [px, py + dy, pz + dz];
  };
  const body = (ambulance ? VAN : SEDAN).map(([sx, w, low, side, top]) => {
    const belt = ambulance ? 0.95 : 0.55;
    const half: [number, number][] = [
      [low, w * 0.86],
      [low + 0.1, w * 0.98],
      [Math.min(belt, side - 0.04), w],
      [side, w * 0.96],
      [top - 0.02, w * 0.8],
      [top, w * 0.4],
    ];
    return [
      ...half.map(([y, dz]) => press(sx, y, -dz)).reverse(),
      ...half.map(([y, dz]) => press(sx, y, dz)),
    ].reverse();
  });
  const { smoothstep } = THREE.MathUtils;
  const [rust, dirt] = [new THREE.Color(0x3a2012), new THREE.Color(0x14110d)];
  /** Hrdza ide zdola od prahov, okolo kolies a z koncov, hore sú len matné mapy. */
  const weather = (c: THREE.Color, px: number, py: number, pz: number): void => {
    const patch = noise([px, py, pz], 2.2, seed) * 0.65 + noise([px, py, pz], 5, seed + 3) * 0.35;
    const sill = 1 - smoothstep(py, 0.28, 0.62);
    const arch = 1 - smoothstep(Math.hypot(Math.abs(px) - 1.12, py - 0.36), 0.36, 0.62);
    const edge = smoothstep(Math.abs(px), 1.6, 1.85) * 0.5;
    const eaten = Math.max(sill, arch, edge) * smoothstep(patch, 0.2, 0.52);
    const spots = smoothstep(patch, 0.58, 0.8) * (burnt ? 0.8 : ambulance ? 0.25 : 0.4);
    c.multiplyScalar(0.86 + patch * 0.28)
      .lerp(rust, Math.max(eaten * 0.85, spots))
      .lerp(dirt, sill * 0.45);
  };
  spot.stain(loft(body, 1.25), color, weather);

  if (ambulance) {
    const tint = burnt ? 0x050506 : 0x18222c;
    for (const s of [-1, 1]) {
      const flank: [V3, V3, V3, V3] = [
        [0.12, 1.12, s * 0.785],
        [0.9, 1.12, s * 0.785],
        [0.58, 1.68, s * 0.77],
        [0.12, 1.68, s * 0.77],
      ];
      pane(spot, s > 0 ? flank : (flank.reverse() as typeof flank), false, tint);
    }
    pane(
      spot,
      [
        [1.06, 1.12, 0.64],
        [1.06, 1.12, -0.64],
        [0.68, 1.76, -0.6],
        [0.68, 1.76, 0.6],
      ],
      false,
      tint,
    );
    if (!burnt) for (const s of [-1, 1]) spot.box(0xa3242a, 1.6, 0.2, 0.03, -0.82, 1, s * 0.785);
    spot.put(dented(0.32, 0.09, 1.24, 0.04, 1, 0), 0x1a1c20, 0.3, 1.98);
    for (const s of [-0.42, 0.42])
      new Spot(lit, x, z, turn).put(
        new THREE.SphereGeometry(0.16, 8, 5).scale(0.8, 0.9, 1.3),
        0x2f7fe0,
        0.3,
        2.1,
        s,
      );
  } else {
    // Kabína: podlaha, sedadlá, stĺpiky a strecha. Cez vybité okná vidno dnu.
    spot.box(black, 1.9, 0.02, 1.16, -0.2, 0.935, 0);
    if (!burnt)
      for (const [sx, sz] of [
        [0.02, 0.3],
        [0.02, -0.3],
        [-0.72, 0],
      ] as const)
        spot.put(
          sack(0.16, 0.34, sz ? 0.42 : 1, sx, { cols: 6, rows: 4 }),
          0x2a2622,
          sx,
          0.92,
          sz,
          [0, 0, 0.2],
        );
    const [base, rail] = [0.9, 1.37];
    const posts = (s: number): [V3, V3][] => [
      [
        [0.9, base, s * 0.67],
        [0.34, rail, s * 0.56],
      ],
      [
        [-0.2, base, s * 0.7],
        [-0.22, rail, s * 0.57],
      ],
      [
        [-1.3, base + 0.02, s * 0.66],
        [-0.8, rail, s * 0.55],
      ],
    ];
    for (const s of [-1, 1])
      for (const post of posts(s)) spot.put(limb(post, [0.05, 0.04], 4), shade(color, 0.85));
    const roof = dented(1.28, 0.11, 1.2, 0.05, seed, burnt ? 0.12 : 0.05);
    spot.stain(roof.translate(-0.23, 1.34, 0), color, weather);
    const [r, l] = [posts(1), posts(-1)];
    const tint = 0x1b2630;
    const window = (k: number, a: V3, b: V3, c: V3, d: V3) => {
      const state = burnt ? 1 : roll(20 + k);
      pane(spot, [a, b, c, d], state > 0.6, state > 0.6 ? 0x3c484e : tint);
    };
    window(0, r[0]![0], l[0]![0], l[0]![1], r[0]![1]);
    window(1, l[2]![0], r[2]![0], r[2]![1], l[2]![1]);
    for (const i of [0, 1]) {
      window(2 + i, r[i + 1]![0], r[i]![0], r[i]![1], r[i + 1]![1]);
      window(4 + i, l[i]![0], l[i + 1]![0], l[i + 1]![1], l[i]![1]);
    }
    // Otvorené dvere alebo kufor: niekto odtiaľto utekal.
    const open = roll(30);
    if (open < 0.45) {
      const s = roll(31) < 0.5 ? 1 : -1;
      spot.box(black, 0.9, 0.46, 0.03, 0.27, 0.38, s * 0.765);
      const door = dented(0.88, 0.5, 0.06, 0.028, seed, 0.03).translate(-0.44, 0, 0);
      door.rotateY(s * 0.4).translate(0.72, 0.36, s * 0.79);
      spot.stain(door, color, weather);
    } else if (open < 0.75) {
      spot.box(black, 0.44, 0.02, 1.1, -1.53, 0.94, 0);
      const lid = dented(0.5, 0.05, 1.2, 0.024, seed, 0.03).translate(-0.25, 0, 0);
      spot.put(lid, color, -1.3, 0.96, 0, [0, 0, -1 - roll(32) * 0.3]);
    }
  }
  // Spára medzi dverami a kľučky.
  if (!burnt)
    for (const s of [-1, 1]) {
      for (const sx of ambulance ? [0.05, 0.92] : [-0.2, 0.78])
        spot.box(shade(color, 0.3), 0.02, 0.4, 0.012, sx, 0.4, s * 0.772);
      spot.box(
        0x3a3d42,
        0.14,
        0.035,
        0.03,
        ambulance ? 0.2 : -0.04,
        ambulance ? 0.9 : 0.68,
        s * 0.78,
      );
    }

  for (const [i, wx] of [-1.12, 1.12].entries())
    for (const s of [-1, 1]) {
      const k = i * 2 + (s > 0 ? 1 : 0);
      const round = (r: number, w: number, sides: number) =>
        new THREE.CylinderGeometry(r, r, w, sides).rotateX(Math.PI / 2);
      spot.put(round(0.38, 0.1, 16), black, wx, 0.37, s * 0.735);
      if (burnt) {
        // Guma zhorela, ostal holý disk.
        spot.put(round(0.22, 0.16, 12), 0x3c2a20, wx, 0.22, s * 0.74);
        continue;
      }
      const flat = roll(40 + k) < 0.4;
      const tyre = new THREE.LatheGeometry(
        [
          [0.17, -0.09],
          [0.29, -0.1],
          [0.32, -0.05],
          [0.32, 0.05],
          [0.29, 0.1],
          [0.17, 0.09],
        ].map(([r, y]) => new THREE.Vector2(r, y)),
        14,
      ).rotateX(Math.PI / 2);
      if (flat) tyre.scale(1.08, 0.78, 1.25);
      const y = flat ? 0.25 : 0.32;
      spot.put(tyre, 0x17181a, wx, y, s * 0.75);
      if (roll(50 + k) < 0.85) spot.put(round(0.175, 0.17, 10), 0x63666b, wx, y, s * 0.75);
      spot.put(round(0.05, 0.2, 6), 0x202225, wx, y, s * 0.75);
    }

  // Nárazníky, svetlá, maska, značky a zrkadlá.
  for (const e of [-1, 1]) {
    const loose = roll(60 + e) < 0.3 ? 0.1 : 0;
    spot.put(
      dented(0.13, 0.15, 1.42, 0.06, seed + e, 0.05),
      0x1d1f22,
      e * 1.83,
      0.34 - loose / 2,
      0,
      [loose, 0, 0],
    );
    spot.box(burnt ? black : 0x9a9a8c, 0.02, 0.09, 0.36, e * 1.905, 0.37, 0);
    for (const s of [-1, 1]) {
      const front = e > 0;
      const dead = burnt || roll(65 + e * 2 + s) < 0.35;
      const lamp = new THREE.SphereGeometry(1, 8, 5).scale(0.06, 0.075, front ? 0.15 : 0.13);
      const glass = front ? 0xc4c6b8 : 0x9c1614;
      spot.put(
        lamp,
        dead ? 0x0b0b0c : glass,
        e * (front ? 1.79 : 1.82),
        front ? 0.6 : 0.67,
        s * 0.5,
      );
    }
  }
  spot.box(black, 0.03, 0.1, 0.6, 1.835, 0.53, 0);
  for (const s of [-1, 1])
    if (!burnt && roll(70 + s) < 0.7)
      spot.put(
        sack(0.1, 0.12, 0.17, s, { cols: 6, rows: 4 }),
        shade(color, 0.7),
        ambulance ? 0.9 : 0.66,
        ambulance ? 1.1 : 0.92,
        s * 0.83,
      );
}
