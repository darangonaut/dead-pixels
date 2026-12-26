import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { carBurnt, cellNoise, type CityMap } from '@/game/map';
import { noise, type V3 } from './body';
import { addCar } from './car';
import { pile } from './crates';
import { CELL, GLOW, Kit, LIT, shade, splat, U } from './kit';
import { cloth, dented, limb, sack, Spot } from './shapes';
import type { Site } from './site';

const CARS = [0xc23a34, 0x2f66b0, 0xd4d2c6, 0xd8a52e, 0x3f8a52, 0xf2f2ee];

export function car({ v }: Site, x: number, y: number, kit: Kit, lit: Kit): void {
  const along = (v(x, y) & 0x10) !== 0;
  const kind = v(x, y) & 0x0f;
  const burnt = carBurnt(x, y);
  const body = burnt ? 0x33333a : CARS[kind]!;
  const X = x * CELL + (along ? 2 : 1);
  const Z = y * CELL + (along ? 1 : 2);
  addCar(
    kit,
    lit,
    { color: body, burnt, ambulance: kind === 5 && !burnt },
    X,
    Z,
    along ? Math.PI : Math.PI / 2,
  );
}

/** Polosuchý strom: pokrútené konáre, korene a zopár listov, ktoré ešte neopadali. */
export function tree(kit: Kit, X: number, Z: number, n: number, potted = false): void {
  const spot = new Spot(kit, X, Z, n * 6.28);
  const roll = (k: number) => cellNoise(Math.floor(X), Math.floor(Z), 500 + k);
  const bark = [0x4e3d30, 0x453a32, 0x584638][Math.floor(n * 3)]!;
  const lean = (roll(1) - 0.5) * 0.3;
  const top: V3 = [lean, 1.5, 0.06];
  spot.put(
    limb(
      [
        [0, 0, 0],
        [0.03, 0.16, -0.02],
        [lean * 0.2 - 0.05, 0.7, 0.05],
        [lean * 0.7, 1.15, -0.03],
        top,
      ],
      [0.25, 0.15, 0.115, 0.1, 0.08],
      8,
    ),
    bark,
  );
  if (potted) {
    const profile = [
      [0, 0],
      [0.56, 0],
      [0.72, 0.5],
      [0.8, 0.52],
      [0.8, 0.64],
      [0.68, 0.64],
      [0.66, 0.54],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    spot.put(toCreasedNormals(new THREE.LatheGeometry(profile, 18), 0.6), 0x8f918e);
    spot.put(sack(1.36, 0.16, 1.36, n * 9, { square: 1 }), 0x2e241b, 0, 0.46, 0);
  }
  for (let i = 0; i < (potted ? 0 : 5); i++) {
    const a = i * 1.26 + roll(5 + i);
    const long = 0.45 + roll(10 + i) * 0.35;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    spot.put(
      limb(
        [
          [c * 0.1, 0.2, s * 0.1],
          [c * long * 0.55, 0.05, s * long * 0.55],
          [c * long, -0.03, s * long],
        ],
        [0.09, 0.06, 0.02],
        4,
      ),
      bark,
    );
  }
  const leaves: number[] = [];
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05 + roll(20 + i) * 0.9;
    const reach = 0.65 + roll(30 + i) * 0.4;
    const y = 0.95 + (i % 3) * 0.24;
    const rise = 0.75 + roll(40 + i) * 0.75;
    const along = (t: number, swing: number): V3 => [
      lean * 0.7 + Math.cos(a + swing) * reach * t,
      y + rise * t ** 1.3,
      Math.sin(a + swing) * reach * t,
    ];
    const kink = roll(50 + i) - 0.5;
    const path = [along(0, 0), along(0.35, kink), along(0.68, -kink * 0.6), along(1, kink * 0.5)];
    spot.put(limb(path, [0.065, 0.045, 0.03, 0.01], 5), bark);
    for (let j = 0; j < 3; j++) {
      const from = path[1 + (j % 2)]!;
      const b = a + (j - 1) * 1.1 + roll(60 + i * 3 + j) - 0.5;
      const far = 0.26 + roll(80 + i * 3 + j) * 0.2;
      const out = Math.min(1, 1.05 / (Math.hypot(from[0], from[2]) + far));
      const tip: V3 = [
        (from[0] + Math.cos(b) * far) * out,
        from[1] + 0.22 + roll(100 + i * 3 + j) * 0.3,
        (from[2] + Math.sin(b) * far) * out,
      ];
      const knee: V3 = [
        (from[0] + tip[0]) / 2 + 0.05,
        (from[1] + tip[1]) / 2 - 0.05,
        (from[2] + tip[2]) / 2,
      ];
      spot.put(limb([from, knee, tip], [0.03, 0.02, 0.006], 3), bark);
      for (let l = 0; l < Math.floor(n * 9); l++) {
        const r = (k: number) => roll(200 + (i * 27 + j * 9 + l) * 4 + k);
        const c: V3 = [
          tip[0] + (r(0) - 0.5) * 0.24,
          tip[1] + (r(1) - 0.7) * 0.26,
          tip[2] + (r(2) - 0.5) * 0.24,
        ];
        const t = r(3) * 6.28;
        const [u, v] = [Math.cos(t) * 0.07, Math.sin(t) * 0.07];
        leaves.push(c[0] + u, c[1], c[2] + v, c[0] + v, c[1] + 0.03, c[2] - u);
        leaves.push(c[0] - u * 0.6, c[1] - 0.04, c[2] - v * 0.6);
      }
    }
  }
  if (!leaves.length) return;
  const crown = new THREE.BufferGeometry();
  crown.setAttribute('position', new THREE.Float32BufferAttribute(leaves, 3));
  crown.computeVertexNormals();
  const tint = [0x6a5a30, 0x5a6a38, 0x74502c][Math.floor(roll(2) * 3)]!;
  spot.paint(crown, (x, y, z) => shade(tint, 0.8 + Math.floor(noise([x, y, z], 6) * 4) * 0.15));
}

export function crate(site: Site, kit: Kit, X: number, Z: number, n: number): void {
  pile(site, kit, X, Z, n);
}

export function bed({ map: { district } }: Site, kit: Kit, X: number, Z: number, n: number): void {
  const spot = new Spot(kit, X, Z);
  const roll = (k: number) => cellNoise(Math.floor(X), Math.floor(Z), 600 + k);
  const steel = 0x8b949c;
  const rail = (points: V3[], r = 0.03) =>
    spot.put(
      limb(
        points,
        points.map(() => r),
        5,
      ),
      steel,
    );
  spot.box(0x4e565e, 1.16, 0.07, 1.8, 0, 0.36, 0);
  for (const x of [-0.5, 0.5])
    for (const z of [-0.78, 0.78]) {
      rail([
        [x, 0.16, z],
        [x, 0.4, z],
      ]);
      spot.put(
        new THREE.CylinderGeometry(0.09, 0.09, 0.06, 8).rotateZ(Math.PI / 2),
        0x141518,
        x,
        0.09,
        z,
      );
    }
  // Čelá a sklopné zábradlie.
  for (const [z, h] of [
    [-0.93, 1.08],
    [0.93, 0.82],
  ] as const) {
    rail([
      [-0.6, 0.35, z],
      [-0.6, h - 0.08, z],
      [-0.5, h, z],
      [0.5, h, z],
      [0.6, h - 0.08, z],
      [0.6, 0.35, z],
    ]);
    spot.box(0xa9b0b0, 1.08, h - 0.62, 0.03, 0, 0.52, z);
  }
  for (const s of [-1, 1]) {
    if (roll(s + 1) < 0.35) continue;
    rail(
      [
        [s * 0.66, 0.5, -0.55],
        [s * 0.66, 0.86, -0.5],
        [s * 0.66, 0.86, 0.2],
        [s * 0.66, 0.5, 0.25],
      ],
      0.022,
    );
  }
  spot.put(dented(1.2, 0.22, 1.78, 0.09, n * 9, 0.04), 0xb9b8aa, 0, 0.43, 0);
  spot.put(
    sack(0.82, 0.2, 0.42, n * 5, { square: 0.65, rough: 0.2 }),
    0xd4d2c4,
    (n - 0.5) * 0.2,
    0.62,
    -0.62,
    [0, n - 0.5, 0],
  );
  // Deka je zhrnutá nabok, akoby niekto práve vstal.
  const slip = (roll(5) - 0.5) * 0.4;
  const cover = cloth(1.5, 1.15, 10, 8, (x, z) => {
    const edge = Math.max(0, Math.abs(x + slip * 0.6) - 0.6);
    const folds = (noise([x, 0, z], 4, n * 9) - 0.5) * 0.16 + (z < -0.35 ? 0.1 : 0);
    return Math.max(0.3, 0.72 + folds - edge * 2.2);
  });
  const sheet = district === 'hospital' ? 0x5f94ac : 0x7d7c62;
  spot.put(cover, sheet, slip * 0.6, 0, 0.34, [0, slip * 0.4, 0]);
  if (n < 0.35)
    spot.put(splat(n * 9).scale(0.34, 1, 0.4), 0x5a0e12, 0.1, 0.672, -0.32, [0, n * 9, 0]);
  if (roll(6) < 0.6) {
    // Infúzny stojan.
    rail(
      [
        [-0.84, 0.05, -0.72],
        [-0.84, 1.75, -0.72],
        [-0.72, 1.82, -0.72],
      ],
      0.02,
    );
    for (const a of [0, 1.05, 2.1])
      spot.box(steel, 0.42, 0.03, 0.03, -0.84, 0.04, -0.72, [0, a, 0]);
    spot.put(
      sack(0.14, 0.27, 0.07, 3, { cols: 6, rows: 4 }),
      roll(7) < 0.4 ? 0x7a1518 : 0xc6d0cc,
      -0.7,
      1.52,
      -0.72,
    );
    rail(
      [
        [-0.7, 1.54, -0.72],
        [-0.74, 1, -0.6],
        [-0.5, 0.72, -0.4],
      ],
      0.008,
    );
  }
}

export function desk({ map, at }: Site, kit: Kit, lit: Kit, X: number, Z: number): void {
  const [x, y] = [Math.floor(X / CELL), Math.floor(Z / CELL)];
  const spot = new Spot(kit, X, Z);
  const roll = (k: number) => cellNoise(x, y, 650 + k);
  const room = map.rooms[map.roomOf[y * map.width + x]!];
  if (room?.type === 'platform') return bench(spot, 0x6e5030);
  if (map.district === 'metro') {
    // Turniket: skrinka s oblým čelom, trojramenná závora a kontrolka.
    spot.put(dented(0.6, 1.08, 1.7, 0.12, 1, 0.01), 0x7f8790);
    spot.box(0x24282e, 0.44, 0.03, 1.3, 0, 1.08, 0);
    spot.box(0x3a4048, 0.62, 0.1, 1.5, 0, 0.12, 0);
    spot.put(
      new THREE.CylinderGeometry(0.13, 0.16, 0.16, 10).rotateZ(Math.PI / 2),
      0x4a5058,
      0.36,
      0.84,
      0,
    );
    for (let i = 0; i < 3; i++) {
      const a = i * 2.09 + roll(1);
      spot.put(
        limb(
          [
            [0.4, 0.84, 0],
            [0.86, 0.84 + Math.sin(a) * 0.32, Math.cos(a) * 0.32],
          ],
          [0.035, 0.035],
          6,
        ),
        0xb9bec4,
      );
    }
    lit.box(roll(2) < 0.5 ? 0x3ae05a : 0xe04030, 0.2, 0.04, 0.2, X, 1.1, Z + 0.45);
    return;
  }
  // V hale sú rady stoličiek, recepcia je rad pultov nad nimi.
  const centre = room ? room.y0 + Math.floor((room.y1 - room.y0 + 1) / 2) : y;
  if (room?.type === 'lobby' && y > centre) return bench(spot, 0x44606e);
  const joined = [-1, 1].map((i) => at(x + i, y) === at(x, y));
  const top = joined.some(Boolean) ? 2 : 1.8;
  spot.put(dented(top, 0.09, 1.16, 0.04, 2, 0), 0x7c5636, 0, 0.84, 0);
  spot.box(0x54402e, top - 0.08, 0.72, 0.05, 0, 0.12, 0.44);
  for (const s of [-1, 1]) spot.box(0x453322, 0.06, 0.84, 0.92, s * (top / 2 - 0.1), 0, 0);
  for (let i = 0; i < 4; i++)
    spot.box(
      i % 2 ? 0xc9c4b2 : 0xb4ae9a,
      0.26,
      0.008,
      0.36,
      roll(10 + i) * 1.3 - 0.5,
      0.932 + i * 0.006,
      roll(20 + i) * 0.5 - 0.15,
      [0, roll(30 + i) * 6, 0],
    );
  if (roll(3) < 0.55) {
    // Starý monitor, niekedy prevrátený.
    const over: [number, number, number] = [0, (roll(4) - 0.5) * 0.9, roll(5) < 0.3 ? 1.5 : 0];
    const put = (g: THREE.BufferGeometry, color: number) =>
      spot.put(g, color, -0.45, over[2] ? 1.13 : 1, -0.12, over);
    put(dented(0.56, 0.44, 0.34, 0.05, 3, 0.01), 0x8d8a7c);
    put(new THREE.BoxGeometry(0.44, 0.32, 0.03).translate(0, 0.22, -0.17), 0x0a0e10);
    put(new THREE.CylinderGeometry(0.1, 0.16, 0.08, 10).translate(0, -0.03, 0), 0x6d6a5e);
    spot.box(0x74725f, 0.5, 0.03, 0.18, -0.4, 0.93, -0.42, [0, 0.2, 0]);
  }
  // Odsunutá stolička.
  const seat = new Spot(kit, X + 0.3, Z - 0.62, (roll(6) - 0.5) * 1.6);
  seat.put(dented(0.46, 0.09, 0.44, 0.04, 1, 0.02), 0x2c3238, 0, 0.5, 0);
  seat.put(
    limb(
      [
        [0, 0.55, -0.2],
        [0, 0.8, -0.26],
      ],
      [0.03, 0.03],
      4,
    ),
    0x3a3e44,
  );
  seat.box(0x2c3238, 0.42, 0.34, 0.05, 0, 0.76, -0.26, [-0.12, 0, 0]);
  seat.tube(0x3a3e44, 0.035, 0.46, 0, 0.06, 0, 6);
  for (const a of [0, 1.05, 2.1]) seat.box(0x202327, 0.5, 0.05, 0.05, 0, 0.03, 0, [0, a, 0]);
}

/** Lavica s operadlom; sedadlá sú prehnuté doskové pásy na kovových nohách. */
function bench(spot: Spot, color: number): void {
  for (const z of [-0.2, 0, 0.2])
    spot.put(dented(1.84, 0.05, 0.17, 0.02, z * 9, 0.02), color, 0, 0.48, z);
  for (const y of [0.68, 0.9])
    spot.put(
      dented(1.84, 0.17, 0.05, 0.02, y * 9, 0.02),
      shade(color, 0.9),
      0,
      y,
      -0.34 - y * 0.06,
    );
  for (const x of [-0.7, 0.7]) {
    spot.put(
      limb(
        [
          [x, 0, 0.26],
          [x, 0.44, 0.24],
          [x, 0.45, -0.26],
          [x, 1.08, -0.43],
        ],
        [0.04, 0.035, 0.035, 0.03],
      ),
      0x2c3036,
    );
    spot.put(
      limb(
        [
          [x, 0, -0.34],
          [x, 0.45, -0.24],
        ],
        [0.04, 0.035],
      ),
      0x2c3036,
    );
  }
}

/** Svetlo visí presne nad stredom políčka, stĺp sa k nemu ohýba zboku. */
export function lampPost(kit: Kit, X: number, Z: number): void {
  const spot = new Spot(kit, X, Z);
  const iron = 0x3a4054;
  spot.tube(0x2c3040, 0.24, 0.12, -0.3, 0, 0, 10, 0.2);
  spot.tube(0x2c3040, 0.15, 0.5, -0.3, 0.1, 0, 10, 0.11);
  spot.put(
    limb(
      [
        [-0.3, 0.5, 0],
        [-0.31, 1.8, 0.02],
        [-0.3, 3.4, 0],
        [-0.26, 3.72, 0],
        [-0.13, 3.87, 0],
        [0, 3.8, 0],
      ],
      [0.085, 0.07, 0.055, 0.045, 0.04, 0.04],
      7,
    ),
    iron,
  );
  spot.tube(iron, 0.27, 0.15, 0, 3.64, 0, 12, 0.08);
  spot.box(0x5a5e68, 0.02, 0.26, 0.14, -0.22, 0.75, 0);
}

/** Betónový stĺp s obitou farbou a výstražným pruhom. */
export function pillar(kit: Kit, X: number, Z: number): void {
  const spot = new Spot(kit, X, Z);
  const seed = X * 3.1 + Z * 1.7;
  spot.paint(
    new THREE.CylinderGeometry(0.55, 0.55, 2.3, 20, 9, true).translate(0, 1.25, 0),
    (x, y, z) => {
      const worn = noise([x, y, z], 4, seed);
      if (y > 0.36 && y < 0.86) return worn > 0.62 ? 0xa08a50 : 0xd8a52e;
      if (worn > 0.7) return 0x7c7e80;
      return y < 0.36 ? 0x62646a : 0x9298a2;
    },
  );
  spot.tube(0x6c7078, 0.62, 0.14, 0, 0, 0, 20, 0.58);
  spot.tube(0x8a909a, 0.55, 0.18, 0, 2.32, 0, 20, 0.64);
}

/** Žiarovka lampy; vlastný materiál, lebo každá bliká sama. */
export function bulb(X: number, Z: number): THREE.Mesh {
  return new Kit(true)
    .add(new THREE.SphereGeometry(0.28, 12, 8).scale(1, 0.85, 1), 0xffffff, X, 3.5, Z)
    .mesh(new THREE.MeshBasicMaterial({ color: 0xffe2a0 }), false);
}

/** Mreža brány, stred v nule, pozdĺž osi x. */
export function gateKit(length: number): Kit {
  const kit = new Kit();
  const spot = new Spot(kit, 0, 0);
  const half = length / 2;
  const steel = 0x7f868e;
  for (let i = 0.2; i < length; i += 0.3) {
    // Niektoré tyče niekto skúšal ohnúť.
    const bend = noise([i, length, 0], 3) > 0.7 ? 0.12 : 0;
    const x = i - half;
    spot.put(
      limb(
        [
          [x, 0.05, 0],
          [x + bend, 1.1, bend],
          [x, 2.2, 0],
          [x, 2.55, 0],
        ],
        [0.04, 0.04, 0.04, 0.008],
      ),
      steel,
    );
  }
  for (const y of [0.24, 2.2])
    spot.put(
      limb(
        [
          [-half, y, 0],
          [half, y, 0],
        ],
        [0.07, 0.07],
        8,
      ),
      0x4c535c,
    );
  for (const x of [-half + 0.07, half - 0.07])
    spot.put(
      limb(
        [
          [x, 0, 0],
          [x, 2.4, 0],
        ],
        [0.1, 0.1],
        8,
      ),
      0x4c535c,
    );
  // Reťaz so zámkom drží krídla pokope.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    spot.put(
      new THREE.TorusGeometry(0.065, 0.02, 5, 8)
        .scale(1.4, 1, 1)
        .rotateX(i % 2 ? 1.5 : 0)
        .rotateZ(Math.sin(a) * 0.5),
      0xa8adb2,
      Math.cos(a) * 0.32,
      1.02 + Math.sin(a) * 0.12,
      0.12 * Math.sin(a) + 0.03,
    );
  }
  spot.put(dented(0.2, 0.2, 0.1, 0.04, 1, 0), 0xb08a3c, 0, 0.68, 0.14);
  spot.put(new THREE.TorusGeometry(0.07, 0.018, 5, 10, Math.PI), 0xc0c4c8, 0, 0.87, 0.14);
  // Tabuľa, obojstranná.
  spot.put(dented(1.1, 0.5, 0.05, 0.024, 2, 0.03), 0xe0b72e, 0, 1.5, 0.07, [0, 0, 0.05]);
  for (const x of [-0.36, -0.12, 0.12, 0.36])
    spot.box(0x17181b, 0.1, 0.44, 0.075, x, 1.53, 0.07, [0, 0, -0.5]);
  return kit;
}

export const barrelKit = () => {
  // Sýte farby: výbušný sud musí hráč zbadať skôr než čokoľvek okolo.
  const kit = new Kit(true);
  const spot = new Spot(kit, 0, 0);
  const profile = [
    [0, 0.02],
    [0.57, 0.02],
    [0.63, 0],
    [0.63, 0.06],
    [0.6, 0.1],
    [0.6, 0.42],
    [0.645, 0.46],
    [0.6, 0.5],
    [0.6, 0.9],
    [0.645, 0.94],
    [0.6, 0.98],
    [0.6, 1.3],
    [0.63, 1.34],
    [0.63, 1.4],
    [0.57, 1.4],
    [0.56, 1.35],
    [0, 1.35],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const shell = new THREE.LatheGeometry(profile, 20);
  const at = shell.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    const hit = Math.max(0, 1 - Math.hypot(x - 0.5, (y - 1) * 0.8, z - 0.45) / 0.5) * 0.16;
    at.setXYZ(i, x - hit * 0.8, y, z - hit * 0.7);
  }
  shell.computeVertexNormals();
  spot.paint(shell, (x, y, z) => {
    if (y > 1.33 && Math.hypot(x, z) < 0.55) return 0x7a1512;
    if (y < 0.055 || y > 1.35) return 0x4a1610;
    const band = Math.abs(y - 0.46) < 0.04 || Math.abs(y - 0.94) < 0.04;
    return noise([x, y, z], 4, 3) > 0.74 ? 0x7c1c12 : band ? 0x8a1814 : 0xb01e19;
  });
  const wrap = (color: number, y: number, h: number, from: number, wide: number, r = 0.612) =>
    spot.put(new THREE.CylinderGeometry(r, r, h, 6, 1, true, from, wide), color, 0, y, 0);
  for (const from of [-0.55, 1.55, 3.6]) {
    wrap(0xe0a818, 0.7, 0.36, from, 1.1);
    wrap(0x0c0c0c, 0.74, 0.18, from + 0.47, 0.16, 0.617);
    wrap(0x0c0c0c, 0.585, 0.06, from + 0.47, 0.16, 0.617);
  }
  // Trojuholník s plameňom na veku vidno aj zhora.
  spot.tube(0xe0a818, 0.4, 0.02, 0, 1.355, 0, 3);
  spot.tube(0x0c0c0c, 0.15, 0.02, 0, 1.365, 0.03, 8, 0.1);
  spot.put(
    new THREE.ConeGeometry(0.1, 0.24, 6).scale(1, 1, 0.1).rotateX(-Math.PI / 2),
    0x0c0c0c,
    0,
    1.38,
    0.14,
    [0, Math.PI, 0],
  );
  spot.tube(0x2a2c30, 0.07, 0.05, -0.38, 1.35, -0.2, 8);
  return kit;
};

export function helipad(map: CityMap, group: THREE.Group): void {
  const X = map.exit.x * U;
  const Z = map.exit.y * U;
  const kit = new Kit();
  const spot = new Spot(kit, X, Z);
  const paint = 0xd8d0b0;
  spot.tube(0x3a3d44, 3.95, 0.06, 0, 0, 0, 48, 3.88);
  /** Náter ošúchaný kolesami: časť plôšok chýba. */
  const worn = (g: THREE.BufferGeometry) =>
    spot.paint(g.translate(0, 0.07, 0), (x, y, z) =>
      noise([x, y, z], 2.4, 7) > 0.66 ? 0x8a8674 : paint,
    );
  worn(new THREE.RingGeometry(3.25, 3.6, 72, 3).rotateX(-Math.PI / 2));
  const slab = (w: number, d: number, x: number) =>
    worn(
      new THREE.PlaneGeometry(w, d, Math.ceil(w * 5), Math.ceil(d * 5))
        .rotateX(-Math.PI / 2)
        .translate(x, 0, 0),
    );
  for (const x of [-1.1, 1.1]) slab(0.56, 3.4, x);
  slab(1.64, 0.56, 0);
  spot.put(splat(3).scale(1.3, 1, 1.1), 0x25262a, 1.7, 0.075, 1.5);
  // Praskliny v betóne.
  for (let i = 0; i < 5; i++) {
    let [x, z] = [Math.cos(i * 1.3) * 3.6, Math.sin(i * 1.3) * 3.6];
    for (let j = 0; j < 4; j++) {
      const a = i * 1.3 + Math.PI + (noise([i, j, 0], 1.7) - 0.5) * 2.4;
      const [nx, nz] = [x + Math.cos(a) * 0.5, z + Math.sin(a) * 0.5];
      spot.box(0x141518, 0.54, 0.004, 0.035 - j * 0.006, (x + nx) / 2, 0.078, (z + nz) / 2, [
        0,
        -a,
        0,
      ]);
      [x, z] = [nx, nz];
    }
  }
  group.add(kit.mesh(LIT, false));
  const lights = new Kit(true);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const dome = new THREE.SphereGeometry(0.14, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2);
    lights.add(dome, 0xff4a40, X + Math.cos(a) * 3.8, 0.06, Z + Math.sin(a) * 3.8);
  }
  group.add(lights.mesh(GLOW, false));
}

/** Čerstvo rozhrabaná zem: nízka kopa hliny a hrudy okolo, nech si ju všímavý hráč všimne. */
export function mound(X: number, Z: number): THREE.Mesh {
  const n = (k: number) => cellNoise(Math.round(X * 4), Math.round(Z * 4), k);
  const kit = new Kit();
  const heap = new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  const p = heap.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i));
    const k = 0.86 + 0.14 * Math.sin(a * 3 + n(1) * 6) + 0.08 * Math.sin(a * 7 + n(2) * 6);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * 0.15, p.getZ(i) * k * 0.76);
  }
  heap.computeVertexNormals();
  kit.add(heap, 0x4a3424, 0, 0, 0, [0, n(3) * 6, 0]);
  for (let i = 0; i < 9; i++) {
    const a = n(10 + i) * Math.PI * 2;
    const r = 0.45 + n(20 + i) * 0.55;
    const size = 0.05 + n(30 + i) * 0.08;
    kit.rock(0x3c2a1d, size, Math.cos(a) * r, size * 0.5, Math.sin(a) * r, 1);
  }
  const mesh = kit.mesh();
  mesh.position.set(X, 0, Z);
  return mesh;
}
