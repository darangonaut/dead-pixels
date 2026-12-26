import * as THREE from 'three';
import { cellNoise, Tile, type District, type RoomType } from '@/game/map';
import type { V3 } from './body';
import { CELL, type Kit, shade } from './kit';
import { binBag, dented, limb, loft, plank, sack, Spot } from './shapes';
import type { Site } from './site';

/** Čísla 0 až 1 pre jedno políčko, vždy rovnaké. */
type Roll = (k: number) => number;
type Pile = (spot: Spot, roll: Roll) => void;

const pickOf = <T>(list: readonly T[], roll: number): T => list[Math.floor(roll * list.length)]!;

/** Debna z dosák, cez medzery vidno tmu vnútri. */
function woodBox(spot: Spot, roll: Roll, s: number, h: number, y = 0, x = 0, z = 0, turn = 0) {
  const wood = [0x9a6a3e, 0x8a5c36, 0xa87a4c, 0x7a5234];
  const put = (g: THREE.BufferGeometry, color: number, dx: number, dy: number, dz: number) =>
    spot.put(g.translate(dx, dy, dz), color, x, y, z, [0, turn, 0]);
  put(new THREE.BoxGeometry(s - 0.16, h - 0.1, s - 0.16), 0x140d08, 0, h / 2 - 0.02, 0);
  const rows = h > 1 ? 4 : 3;
  const step = h / rows;
  for (let face = 0; face < 4; face++) {
    const a = (face * Math.PI) / 2;
    const out = s / 2 - 0.03;
    const side = (g: THREE.BufferGeometry, color: number, along: number, dy: number, more = 0) =>
      put(g.translate(along, 0, out + more).rotateY(a), color, 0, dy, 0);
    for (let i = 0; i < rows; i++) {
      const k = face * 5 + i;
      // Občas doska chýba alebo je odlomená.
      const broken = roll(200 + k) < 0.12;
      const w = broken ? s * 0.45 : s - 0.02;
      const tilt = (roll(220 + k) - 0.5) * 0.06;
      side(
        plank(w, step - 0.05, 0.06, k).rotateZ(tilt),
        pickOf(wood, roll(240 + k)),
        broken ? -s * 0.26 : 0,
        step * (i + 0.5),
      );
    }
    for (const e of [-1, 1]) {
      const at = e * (s / 2 - 0.1);
      side(plank(0.16, h + 0.04, 0.05, face + e), 0x6e4828, at, h / 2, 0.05);
      side(new THREE.BoxGeometry(0.035, 0.035, 0.02), 0x9b9184, at, h - step / 2, 0.085);
    }
    if (face % 2 === 0)
      side(
        plank(Math.hypot(s - 0.3, h) - 0.12, 0.14, 0.04, face + 9).rotateZ(Math.atan2(h, s)),
        0x6e4828,
        0,
        h / 2,
        0.045,
      );
  }
  const lids = Math.round(s / 0.3);
  for (let i = 0; i < lids; i++) {
    if (roll(260 + i) < 0.1) continue;
    const at = (i + 0.5) * (s / lids) - s / 2;
    put(
      plank(s / lids - 0.04, 0.05, s + 0.06, i + 30).rotateY((roll(270 + i) - 0.5) * 0.07),
      pickOf(wood, roll(280 + i)),
      at,
      h + 0.01,
      0,
    );
  }
}

/** Kartón s páskou, vlhkom prehnutý. */
function carton(
  spot: Spot,
  seed: number,
  [w, h, d]: readonly [number, number, number],
  [x, y, z]: readonly [number, number, number],
  turn = 0,
) {
  const color = [0xa8834f, 0x96713f, 0xb48e5c][Math.floor(seed * 3) % 3]!;
  spot.put(dented(w, h, d, 0.035, seed * 9, 0.1), color, x, y, z, [0, turn, 0]);
  spot.put(new THREE.BoxGeometry(0.09, 0.012, d * 0.94), 0xc9b98c, x, y + h + 0.012, z, [
    0,
    turn,
    0,
  ]);
}

function pallet(spot: Spot, y: number, turn: number, seed: number) {
  const put = (g: THREE.BufferGeometry, color: number, x: number, dy: number, z: number) =>
    spot.put(g.translate(x, dy, z), color, 0, y, 0, [0, turn, 0]);
  for (const z of [-0.72, 0, 0.72]) put(plank(1.6, 0.11, 0.13, seed + z), 0x5c4028, 0, 0.06, z);
  for (let i = 0; i < 6; i++)
    put(plank(0.2, 0.04, 1.6, seed + i), i % 2 ? 0x94704a : 0x7d5c3a, i * 0.28 - 0.7, 0.14, 0);
}

function bag(spot: Spot, seed: number, r: number, h: number, x: number, y: number, z: number) {
  const color = [0x383b44, 0x424856, 0x333c36][Math.floor(seed * 3) % 3]!;
  spot.put(binBag(r, h, seed * 7), color, x, y, z, [0, seed * 6, 0]);
}

/** Plastová prepravka so zapusteným vekom. */
function tote(spot: Spot, color: number, x: number, y: number, z: number, turn: number, w = 1.3) {
  const at = (g: THREE.BufferGeometry, tint: number, dy: number) =>
    spot.put(g, tint, x, y + dy, z, [0, turn, 0]);
  at(dented(w, 0.42, 0.86, 0.06, 1, 0.02), color, 0);
  at(new THREE.BoxGeometry(w + 0.08, 0.06, 0.94), shade(color, 0.7), 0.42);
  at(new THREE.BoxGeometry(w - 0.12, 0.02, 0.74), shade(color, 1.15), 0.455);
  at(new THREE.BoxGeometry(0.34, 0.07, 0.9), 0x17181b, 0.31);
}

const wooden: Pile = (spot, roll) => {
  woodBox(spot, roll, 1.52, 1.38, 0, 0, 0, (roll(1) - 0.5) * 0.12);
  if (roll(2) < 0.4) carton(spot, roll(3), [0.8, 0.45, 0.6], [0.2, 1.42, -0.1], roll(4) * 3);
};
const cartons: Pile = (spot, roll) => {
  carton(spot, roll(1), [0.92, 0.72, 1.3], [-0.44, 0, 0.02], (roll(2) - 0.5) * 0.2);
  carton(spot, roll(3), [0.8, 0.86, 1.1], [0.48, 0, -0.12], (roll(4) - 0.5) * 0.24);
  carton(spot, roll(5), [1.1, 0.6, 0.8], [-0.2, 0.74, -0.2], (roll(6) - 0.5) * 0.7);
  carton(spot, roll(7), [0.6, 0.36, 0.5], [0.45, 0, 0.7], roll(8));
};
const pallets: Pile = (spot, roll) => {
  const count = 5 + Math.floor(roll(1) * 3);
  for (let i = 0; i < count; i++) pallet(spot, i * 0.175, (roll(10 + i) - 0.5) * 0.2, i * 3);
  if (roll(2) < 0.6) bag(spot, roll(3), 0.42, 0.6, 0.1, count * 0.175, -0.1);
};
const bags: Pile = (spot, roll) => {
  bag(spot, roll(1), 0.56, 0.95, -0.42, 0, -0.3);
  bag(spot, roll(2), 0.52, 0.85, 0.46, 0, -0.34);
  bag(spot, roll(3), 0.5, 0.72, -0.05, 0, 0.42);
  bag(spot, roll(4), 0.48, 0.74, 0.02, 0.62, -0.2);
};
const totes: Pile = (spot, roll) => {
  const colors = [0x3b5a72, 0x4a5a48, 0x7a3a2c];
  for (let i = 0; i < 3; i++)
    tote(
      spot,
      pickOf(colors, roll(1 + i)),
      0,
      i * 0.47,
      0.42 - i * 0.04,
      (roll(5 + i) - 0.5) * 0.2,
    );
  tote(spot, pickOf(colors, roll(9)), 0.05, 0, -0.5, (roll(8) - 0.5) * 0.12);
};

/** Obdĺžnikový prierez pre `loft` zdola nahor. */
const slab = (y: number, w: number, d: number, z = 0): V3[] => [
  [-w, y, z - d],
  [-w, y, z + d],
  [w, y, z + d],
  [w, y, z - d],
];

/** Kontajner s napoly otvoreným vekom, vrecia sa z neho sypú. */
const dumpster: Pile = (spot, roll) => {
  const tint = pickOf([0x3f6a48, 0x47596a, 0x6e5a34], roll(1));
  spot.paint(dented(1.84, 1.06, 1.5, 0.07, roll(2) * 9, 0.09).translate(0, 0.14, 0), (x, y) =>
    y < 0.4 && roll(Math.round(x * 5) + 50) < 0.6 ? 0x5a3a24 : tint,
  );
  for (const x of [-0.62, 0, 0.62]) spot.box(shade(tint, 0.72), 0.09, 0.86, 1.6, x, 0.24, 0);
  spot.put(loft([slab(1.14, 0.95, 0.8), slab(1.24, 0.95, 0.8)]), shade(tint, 0.6));
  spot.box(0x08090a, 1.7, 0.02, 1.36, 0, 1.24, 0);
  spot.box(0x202428, 0.88, 0.05, 1.56, -0.46, 1.27, 0, [0.03, 0, 0]);
  bag(spot, roll(3), 0.42, 0.55, 0.45, 1.05, 0.2);
  bag(spot, roll(4), 0.34, 0.45, 0.5, 1.05, -0.4);
  for (const x of [-0.75, 0.75])
    for (const z of [-0.55, 0.55])
      spot.put(
        new THREE.CylinderGeometry(0.1, 0.1, 0.07, 8).rotateX(Math.PI / 2),
        0x101113,
        x,
        0.1,
        z,
      );
};

/** Skladový regál. Police idú od kraja po kraj políčka, takže susedné tvoria jeden rad. */
const rack: Pile = (spot, roll) => {
  const steel = 0x4c6078;
  for (const x of [-0.95, 0.95])
    for (const z of [-0.62, 0.62]) spot.box(steel, 0.07, 1.62, 0.07, x, 0, z);
  for (const y of [0.1, 0.78, 1.46]) {
    spot.box(0x6e5238, 2, 0.04, 1.26, 0, y, 0);
    for (const z of [-0.64, 0.64]) spot.box(0x9a5426, 2, 0.09, 0.05, 0, y - 0.03, z);
  }
  [0.14, 0.82, 1.5].forEach((y, i) => {
    const tall = i === 2 ? 0.32 : 0.54;
    const split = (roll(20 + i) - 0.5) * 0.4;
    [split - 0.96, split + 0.02].forEach((from, j) => {
      const kind = roll(30 + i * 2 + j);
      const w = j ? 0.94 - split : 0.92 + split;
      const x = (j ? split : split - 0.94) + (j ? w / 2 : 0.94 - w / 2);
      const h = tall * (0.7 + roll(40 + i * 2 + j) * 0.3);
      if (i === 2 && kind < 0.45) return;
      // Na spodnú policu zhora nevidno, stačí jej obyčajný kváder.
      if (i === 0)
        spot.put(plank(w - 0.08, h, 1.04, from), kind < 0.7 ? 0x96713f : 0x5c4a30, x, y + h / 2);
      else if (kind < 0.7)
        carton(spot, roll(50 + i * 2 + j), [w - 0.06, h, 1.05], [x, y, 0], (kind - 0.4) * 0.15);
      else if (kind < 0.88)
        spot.put(dented(w - 0.08, h, 1, 0.05, from, 0.02), kind < 0.8 ? 0x3b5a72 : 0x5c4a30, x, y);
      else
        for (const z of [-0.32, 0.3])
          spot.put(sack(w - 0.04, h * 0.7, 0.6, from + z), 0x8d8468, x, y, z);
    });
  });
};

/** Zdravotnícke debny s krížom. */
const medical: Pile = (spot, roll) => {
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, turn: number) => {
    const at = (g: THREE.BufferGeometry, color: number) =>
      spot.put(g, color, x, y, z, [0, turn, 0]);
    at(dented(w, h, d, 0.07, y + 1, 0.015), 0xc9d0d0);
    at(new THREE.BoxGeometry(w + 0.03, 0.05, d + 0.03).translate(0, h * 0.72, 0), 0x6d7a80);
    for (const e of [-0.3, 0.3])
      at(new THREE.BoxGeometry(0.1, 0.16, d + 0.06).translate(e * w, h * 0.72, 0), 0x3a4045);
    const k = Math.min(w, d) * 0.5;
    for (const [a, b] of [
      [k, k * 0.32],
      [k * 0.32, k],
    ] as const)
      at(new THREE.BoxGeometry(a, 0.012, b).translate(0, h + 0.006, 0), 0xa81820);
    const front = h * 0.42;
    at(new THREE.BoxGeometry(front, front * 0.32, d + 0.02).translate(0, h * 0.36, 0), 0xa81820);
    at(new THREE.BoxGeometry(front * 0.32, front, d + 0.02).translate(0, h * 0.36, 0), 0xa81820);
  };
  box(1.56, 0.7, 0.86, 0, 0, -0.32, (roll(1) - 0.5) * 0.1);
  box(1.1, 0.55, 0.76, -0.14, 0.71, -0.26, (roll(2) - 0.5) * 0.5);
  box(0.8, 0.5, 0.6, roll(3) * 0.6 - 0.3, 0, 0.52, (roll(4) - 0.5) * 0.6);
};
/** Koše na infekčný odpad. */
const clinicBins: Pile = (spot, roll) => {
  [-0.5, 0.5].forEach((x, i) => {
    const color = i ? 0xc09a28 : 0x5d7078;
    const bin = [slab(0.12, 0.3, 0.34, -0.2), slab(1.1, 0.42, 0.46, -0.2)];
    spot.put(loft(bin), color, x);
    if (roll(1 + i) < 0.5) bag(spot, roll(3 + i), 0.4, 0.55, x, 0.95, -0.2);
    else spot.put(dented(0.92, 0.1, 1, 0.045, i, 0.02), shade(color, 0.75), x, 1.1, -0.2);
    spot.put(
      new THREE.CylinderGeometry(0.12, 0.12, 0.7, 10).rotateZ(Math.PI / 2),
      0x121315,
      x,
      0.12,
      -0.5,
    );
  });
  spot.put(binBag(0.42, 0.62, roll(6) * 9), 0x8a2420, -0.36, 0, 0.55);
  spot.put(binBag(0.36, 0.5, roll(7) * 9), 0xa88a30, 0.42, 0, 0.56);
};

function suitcase(spot: Spot, color: number, [w, h, d]: V3, [x, y, z]: V3, turn: number) {
  const at = (g: THREE.BufferGeometry, tint: number) => spot.put(g, tint, x, y, z, [0, turn, 0]);
  at(dented(w, h, d, Math.min(w, h, d) * 0.3, w * 5 + x, 0.04), color);
  const strap = shade(color, 0.45);
  for (const e of [-0.28, 0.28])
    at(new THREE.BoxGeometry(0.06, h + 0.02, d + 0.02).translate(e * w, h / 2, 0), strap);
  at(
    limb(
      [
        [-0.14, h, 0],
        [-0.11, h + 0.09, 0],
        [0.11, h + 0.09, 0],
        [0.14, h, 0],
      ],
      [0.02, 0.02, 0.02, 0.02],
      4,
    ),
    0x15161a,
  );
}
/** Batožina, ktorú tu ľudia nechali. */
const luggage: Pile = (spot, roll) => {
  const colors = [0x5a2a26, 0x2c3e50, 0x5b4630, 0x3a4438, 0x6a6258];
  const of = (k: number) => pickOf(colors, roll(k));
  suitcase(spot, of(1), [1.1, 0.95, 0.44], [-0.32, 0, -0.42], (roll(2) - 0.5) * 0.3);
  suitcase(spot, of(3), [0.76, 1.12, 0.42], [0.55, 0, -0.18], 1.2 + roll(4) * 0.5);
  suitcase(spot, of(5), [1.1, 0.36, 0.72], [-0.3, 0, 0.42], (roll(6) - 0.5) * 0.5);
  spot.put(sack(0.95, 0.42, 0.5, roll(7) * 9), of(8), -0.3, 0.36, 0.4, [0, roll(9), 0]);
};
/** Vyrabovaný automat; čelo má na juh, ku kamere. */
const vending: Pile = (spot, roll) => {
  const color = roll(1) < 0.5 ? 0x7c2420 : 0x2c4a66;
  spot.put(dented(1.7, 1.85, 1.3, 0.09, roll(2) * 5, 0.05), color, 0, 0, -0.12);
  spot.box(0x090b0e, 1.06, 1.2, 0.05, -0.2, 0.46, 0.53);
  for (const y of [0.66, 0.96, 1.26]) spot.box(0x5a6068, 1.02, 0.03, 0.09, -0.2, y, 0.55);
  for (let i = 0; i < 7; i++)
    if (roll(10 + i) < 0.6)
      spot.box(
        pickOf([0xa84030, 0xb09040, 0x4a7a8a], roll(20 + i)),
        0.1,
        0.17,
        0.08,
        (i % 4) * 0.25 - 0.58,
        i < 4 ? 0.69 : 0.99,
        0.56,
      );
  spot.box(0x14161a, 0.26, 0.5, 0.05, 0.6, 0.86, 0.54);
  spot.box(0x0a0a0c, 0.9, 0.2, 0.05, -0.2, 0.14, 0.53);
  // Sklo je vysypané pred ním.
  for (let i = 0; i < 6; i++)
    spot.box(
      0x9fb4bc,
      0.07 + roll(30 + i) * 0.08,
      0.015,
      0.06,
      roll(40 + i) * 1.3 - 0.75,
      0.02,
      0.62 + roll(50 + i) * 0.4,
      [0, i, 0],
    );
};

/** Tri rady vriec s pieskom uložených na väzbu. */
const sandbags: Pile = (spot, roll) => {
  const canvas = [0x9c8a5c, 0x8a7a50, 0xa89668];
  for (let layer = 0; layer < 3; layer++)
    for (let i = 0; i < (layer === 2 ? 1 : 2); i++)
      for (const z of layer === 2 ? [0] : [-0.36, 0.36]) {
        const k = layer * 4 + i * 2 + (z > 0 ? 1 : 0);
        const x = i - 0.5 + (layer === 1 ? 0.28 : layer === 2 ? 0.45 : 0);
        spot.put(
          sack(1.12, 0.37, 0.76, k + roll(k) * 9, { cols: 8, rows: 4 }),
          pickOf(canvas, roll(20 + k)),
          layer === 1 && i ? x - 0.06 : x,
          layer * 0.3,
          z * (layer ? 0.86 : 1),
          [0, (roll(40 + k) - 0.5) * 0.16, (roll(60 + k) - 0.5) * 0.08],
        );
      }
};
const ammoBoxes: Pile = (spot, roll) => {
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, turn: number) => {
    const at = (g: THREE.BufferGeometry, color: number) =>
      spot.put(g, color, x, y, z, [0, turn, 0]);
    at(dented(w, h, d, 0.03, y, 0.015), 0x5a6344);
    at(new THREE.BoxGeometry(w + 0.05, 0.07, d + 0.05).translate(0, h * 0.74, 0), 0x454d33);
    for (const e of [-0.32, 0.32])
      at(new THREE.BoxGeometry(0.08, h * 0.96, d + 0.09).translate(e * w, h / 2, 0), 0x33381f);
    at(new THREE.BoxGeometry(w * 0.36, h * 0.2, d + 0.02).translate(0, h * 0.36, 0), 0xb8a85a);
  };
  box(1.7, 0.5, 0.8, 0, 0, -0.42, 0);
  box(1.6, 0.5, 0.78, 0.04, 0, 0.45, (roll(1) - 0.5) * 0.12);
  box(1.4, 0.44, 0.74, -0.06, 0.51, -0.2, (roll(2) - 0.5) * 0.4);
};

/** Čo na políčku leží, podľa štvrte a miestnosti; `n` rozhodne medzi možnosťami. */
function pileOf(district: District, room: RoomType | undefined, n: number): Pile {
  if (district === 'base') return n < 0.8 ? sandbags : ammoBoxes;
  if (room === 'warehouse') return n < 0.78 ? rack : n < 0.88 ? wooden : pallets;
  if (district === 'hospital') return n < 0.5 ? medical : n < 0.85 ? clinicBins : cartons;
  if (room === 'concourse') return vending;
  if (district === 'metro') return pickOf([luggage, luggage, bags, wooden], n);
  if (room === 'alley') return pickOf([dumpster, bags, cartons, dumpster, pallets, wooden], n);
  return pickOf([wooden, cartons, wooden, pallets, bags, totes], n);
}

export function pile({ map, at }: Site, kit: Kit, X: number, Z: number, n: number): void {
  const x = Math.floor(X / CELL);
  const y = Math.floor(Z / CELL);
  const same = (i: number, j: number) => at(x + i, y + j) === Tile.Crate;
  const roll: Roll = (k) => cellNoise(x, y, 400 + k);
  const room = map.rooms[map.roomOf[y * map.width + x]!]?.type;
  const make = pileOf(map.district, room, n);
  // Rad sa otočí pozdĺž susedov, automat ostane čelom ku kamere.
  const across = !same(1, 0) && !same(-1, 0) && (same(0, 1) || same(0, -1) || roll(0) < 0.3);
  make(new Spot(kit, X, Z, across && make !== vending ? Math.PI / 2 : 0), roll);
  if (make === rack || make === vending) return;
  // Medzery medzi susedmi vyplní, čo bolo po ruke, aby z nich bola zástena.
  for (const [i, j] of [
    [1, 0],
    [0, 1],
  ] as const) {
    if (!same(i, j)) continue;
    const gap = new Spot(kit, X + i, Z + j, i ? 0 : Math.PI / 2);
    const k = roll(90 + j);
    if (map.district === 'base')
      gap.put(sack(1.1, 0.36, 0.74, k * 9), 0x94835a, 0, 0.62, 0, [0, k * 0.3, 0]);
    else if (k < 0.5)
      gap.put(plank(1.7, 0.07, 0.24, k * 9), 0x7a5a3a, 0, 0.72, 0.86, [-0.2, 0, 0.7 + k]);
    else bag(gap, k, 0.42, 0.7, 0, 0, k - 0.6);
  }
}
