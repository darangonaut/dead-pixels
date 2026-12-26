import * as THREE from 'three';
import {
  carBurnt,
  cellNoise,
  PARKING_LINE,
  ROAD_LINE_H,
  ROAD_LINE_V,
  Tile,
  type CityMap,
  type District,
} from '@/game/map';
import { CELL, GLOW, Kit, LIT, shade, U, splat } from './kit';

const WALLS: Record<District, readonly number[]> = {
  city: [0xa8503e, 0x3f7f8c, 0xc79a4e, 0x6d7488, 0x8a5a72],
  hospital: [0xd4dde4, 0x9cc4cc, 0xc2ccd6],
  metro: [0x5f7a6c, 0x7d8a72, 0x54697a],
  base: [0x71774c, 0x8a8258, 0x5c6448],
};
const CARS = [0xc23a34, 0x2f66b0, 0xd4d2c6, 0xd8a52e, 0x3f8a52, 0xf2f2ee];
const FLOORS: Partial<Record<Tile, number>> = {
  [Tile.Road]: 0x5a6074,
  [Tile.Sidewalk]: 0x99a0b4,
  [Tile.Grass]: 0x4f7a45,
  [Tile.Floor]: 0x7d7f88,
  [Tile.WhiteFloor]: 0xc6d2da,
  [Tile.Track]: 0x5d5650,
  [Tile.Door]: 0x5a5e6a,
};

export interface City {
  group: THREE.Group;
  barrels: Map<number, THREE.Mesh>;
  gates: THREE.Mesh[];
  /** Rozsvietené okná; pri výpadku prúdu zhasnú. */
  windows: THREE.MeshBasicMaterial;
  /** Žiarovka každej lampy. */
  bulbs: THREE.Mesh[];
}

/** Postaví celú úroveň. Kreslí sa po kúskoch, aby karta mohla vynechať, čo nie je vidieť. */
export function buildCity(map: CityMap): City {
  const { width, height, district } = map;
  const group = new THREE.Group();
  const at = (x: number, y: number): Tile =>
    x < 0 || y < 0 || x >= width || y >= height
      ? Tile.Building
      : (map.tiles[y * width + x] as Tile);
  const v = (x: number, y: number) => map.variant[y * width + x]!;
  const barrels = new Map<number, THREE.Mesh>();
  const windows = new THREE.MeshBasicMaterial({ vertexColors: true });
  const barrel = barrelKit().build();

  /** Pod čím akým povrchom vec stojí. */
  const floorOf = (x: number, y: number): Tile => {
    const t = at(x, y);
    switch (t) {
      case Tile.Barrel:
        return v(x, y) as Tile;
      case Tile.Car:
      case Tile.Helipad:
        return Tile.Road;
      case Tile.Tree:
        return district === 'hospital' ? Tile.WhiteFloor : Tile.Grass;
      case Tile.Pillar:
        return Tile.Floor;
      case Tile.Bed:
      case Tile.Desk:
        return district === 'hospital' ? Tile.WhiteFloor : Tile.Floor;
      case Tile.Gate:
        return Tile.Door;
      case Tile.Lamp:
      case Tile.Crate: {
        // Povrch podľa suseda, nech lampa v nemocnici nestojí na kúsku chodníka.
        for (const [i, j] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const n = at(x + i, y + j);
          if (FLOORS[n] && n !== Tile.Door) return n;
        }
        return Tile.Sidewalk;
      }
      default:
        return t;
    }
  };

  /** Koľko políčok na sever je najbližšie voľné miesto (kamera sa pozerá z juhu). */
  const northGap = (x: number, y: number) => {
    for (let d = 1; d <= 4; d++) if (y - d >= 0 && at(x, y - d) !== Tile.Building) return d;
    return 9;
  };
  /** Budova na juh od ulice nesmie zakryť, čo sa na nej deje. */
  const tall = (x: number, y: number) => {
    const block = cellNoise(Math.floor(x / 4), Math.floor(y / 4), 17);
    const wish = 3.2 + Math.round(block * 3) * 0.9;
    const d = northGap(x, y);
    return d === 1 ? 0.9 : Math.min(wish, (d - 1) * CELL + 0.4);
  };

  const CHUNK = 12;
  for (let cy = 0; cy < height; cy += CHUNK)
    for (let cx = 0; cx < width; cx += CHUNK) {
      const ground = new Kit();
      const solid = new Kit();
      const lit = new Kit(true);
      const blocker = new Kit();
      for (let y = cy; y < Math.min(height, cy + CHUNK); y++)
        for (let x = cx; x < Math.min(width, cx + CHUNK); x++) {
          const t = at(x, y);
          const X = x * CELL;
          const Z = y * CELL;
          const mx = X + 1;
          const mz = Z + 1;
          if (t === Tile.Building) {
            building(x, y, solid, lit, blocker);
            continue;
          }
          floor(x, y, ground);
          litter(x, y, ground);
          if (t === Tile.Car && !(v(x, y) & 0x20)) car(x, y, solid, lit);
          else if (t === Tile.Tree) tree(solid, mx, mz, cellNoise(x, y, 5));
          else if (t === Tile.Lamp) {
            solid.tube(0x2c3040, 0.24, 0.3, mx, 0, mz, 6);
            solid.tube(0x3a4054, 0.09, 3.6, mx, 0, mz, 5);
            solid.box(0x3a4054, 0.7, 0.14, 0.36, mx, 3.6, mz);
          } else if (t === Tile.Crate) crate(solid, mx, mz, cellNoise(x, y, 8));
          else if (t === Tile.Pillar) {
            solid.box(0x9aa0ae, 1.1, 2.5, 1.1, mx, 0, mz);
            solid.box(0xd8a52e, 1.16, 0.4, 1.16, mx, 0.5, mz);
          } else if (t === Tile.Bed) bed(solid, mx, mz, cellNoise(x, y, 9));
          else if (t === Tile.Desk) desk(solid, lit, mx, mz);
          else if (t === Tile.Barrel) {
            const mesh = new THREE.Mesh(barrel, LIT);
            mesh.position.set(mx, 0, mz);
            mesh.castShadow = mesh.receiveShadow = true;
            barrels.set(y * width + x, mesh);
            group.add(mesh);
          }
        }
      if (!ground.empty) group.add(ground.mesh(LIT, false));
      if (!solid.empty) group.add(solid.mesh());
      if (!lit.empty) group.add(lit.mesh(windows, false));
      if (!blocker.empty) {
        // Neviditeľná prekážka: nízky múrik na juhu má svetlo zastaviť rovnako ako vysoká stena.
        const mesh = blocker.mesh(
          new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
        );
        mesh.receiveShadow = false;
        group.add(mesh);
      }
    }
  helipad(map, group);

  const bulbs = map.lamps.map((l) => {
    const mesh = new Kit(true)
      .box(0xffffff, 0.5, 0.1, 0.26, l.x * U, 3.5, l.y * U)
      .mesh(new THREE.MeshBasicMaterial({ color: 0xffe2a0 }), false);
    group.add(mesh);
    return mesh;
  });
  const gates = map.gates.map((gate) => {
    const kit = new Kit();
    const length = gate.tiles.length * CELL;
    for (let i = 0.2; i < length; i += 0.45) kit.tube(0x8b93a6, 0.07, 2.5, i - length / 2, 0, 0, 5);
    for (const y of [0.3, 1.3, 2.3]) kit.box(0x5a6274, length, 0.14, 0.18, 0, y, 0);
    kit.box(0xe0b72e, 1.1, 0.5, 0.24, 0, 1.55, 0);
    const mesh = kit.mesh();
    mesh.position.set(gate.x * U, gate.open ? -2.8 : 0, gate.y * U);
    if (gate.vertical) mesh.rotation.y = Math.PI / 2;
    group.add(mesh);
    return mesh;
  });
  return { group, barrels, gates, windows, bulbs };

  function floor(x: number, y: number, kit: Kit): void {
    const t = floorOf(x, y);
    const base = FLOORS[t] ?? FLOORS[Tile.Sidewalk]!;
    const X = x * CELL;
    const Z = y * CELL;
    // Každé políčko sú štyri trojuholníky okolo posunutého stredu, preto zem pôsobí brúsene.
    const m = [
      X + 1 + (cellNoise(x, y, 21) - 0.5) * 0.9,
      Z + 1 + (cellNoise(x, y, 22) - 0.5) * 0.9,
    ];
    const tone = (i: number) => shade(base, 0.86 + cellNoise(x * 4 + i, y, 23) * 0.26);
    const [a, b, c, d] = [
      [X, Z],
      [X + CELL, Z],
      [X + CELL, Z + CELL],
      [X, Z + CELL],
    ] as const;
    kit.tri(tone(0), [...b], [...a], m).tri(tone(1), [...c], [...b], m);
    kit.tri(tone(2), [...d], [...c], m).tri(tone(3), [...a], [...d], m);
    const flat = (color: number, w: number, l: number, dx: number, dz: number) =>
      kit.box(color, w, 0.03, l, X + 1 + dx, 0, Z + 1 + dz);
    const mark = v(x, y);
    const raw = at(x, y);
    if (raw === Tile.Road && mark === ROAD_LINE_H) flat(0xd8c98a, 1.1, 0.16, 0, 0);
    if (raw === Tile.Road && mark === ROAD_LINE_V) flat(0xd8c98a, 0.16, 1.1, 0, 0);
    if (raw === Tile.Road && mark === PARKING_LINE) flat(0xc4c8d2, 0.12, 2, 0.94, 0);
    if (t === Tile.Door)
      for (const i of [-0.75, -0.25, 0.25, 0.75]) flat(0xd8a52e, 0.22, 1.9, i, 0);
    if (raw === Tile.Track) {
      const along = mark !== ROAD_LINE_V;
      for (const i of [-0.6, 0.1, 0.8])
        kit.box(
          0x6b4634,
          along ? 0.34 : 1.7,
          0.1,
          along ? 1.7 : 0.34,
          X + 1 + (along ? i : 0),
          0,
          Z + 1 + (along ? 0 : i),
        );
      if (mark === ROAD_LINE_H || mark === ROAD_LINE_V)
        for (const i of [-0.5, 0.45])
          kit.box(
            0xb9c0cc,
            along ? 2 : 0.12,
            0.2,
            along ? 0.12 : 2,
            X + 1 + (along ? 0 : i),
            0,
            Z + 1 + (along ? i : 0),
          );
    }
    // Obrubník medzi chodníkom a cestou.
    if (t === Tile.Sidewalk)
      for (const [i, j] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const)
        if (floorOf(x + i, y + j) === Tile.Road)
          kit.box(
            0xb4b9c6,
            i ? 0.22 : 2,
            0.14,
            i ? 2 : 0.22,
            X + 1 + i * 0.89,
            0,
            Z + 1 + j * 0.89,
          );
    if (t === Tile.Floor)
      for (const [i, j] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const)
        if (at(x + i, y + j) === Tile.Track)
          flat(0xe0b72e, i ? 0.3 : 2, i ? 2 : 0.3, i * 0.85, j * 0.85);
  }

  /** Čo ostalo po ľuďoch: zaschnutá krv, šmuhy, papiere a sutina. */
  function litter(x: number, y: number, kit: Kit): void {
    const n = (k: number) => cellNoise(x, y, k);
    const X = x * CELL + 0.4 + n(51) * 1.2;
    const Z = y * CELL + 0.4 + n(52) * 1.2;
    if (n(53) < 0.016) {
      const [size, turn] = [0.7 + n(55) * 0.8, n(56) * 6];
      kit.add(splat(n(54)).scale(size, 1, size), 0x2c0609, X, 0.036, Z, [0, turn, 0]);
      // Niekoho odtiahli: šmuha sa postupne zužuje.
      if (n(54) < 0.5) {
        const long = 2 + n(57) * 1.6;
        const trail = new THREE.Shape([
          new THREE.Vector2(0, -0.34),
          new THREE.Vector2(long * 0.5, -0.2),
          new THREE.Vector2(long, 0.12),
          new THREE.Vector2(long * 0.6, 0.16),
          new THREE.Vector2(0, 0.3),
        ]);
        const smear = new THREE.ShapeGeometry(trail).rotateX(-Math.PI / 2);
        kit.add(smear, 0x2c0609, X, 0.034, Z, [0, turn, 0]);
      }
    } else if (n(53) < 0.06) kit.box(0xa09a88, 0.34, 0.02, 0.24, X, 0.02, Z, [0, n(56) * 6, 0]);
    else if (n(53) < 0.13)
      for (const i of [0, 1, 2])
        kit.box(
          0x55524e,
          0.12 + n(58 + i) * 0.16,
          0.1,
          0.16,
          X + n(61 + i) * 0.7,
          0,
          Z + n(64 + i) * 0.7,
          [0, n(67 + i) * 6, 0],
        );
  }

  function building(x: number, y: number, solid: Kit, lit: Kit, blocker: Kit): void {
    const open = (i: number, j: number) =>
      x + i >= 0 &&
      y + j >= 0 &&
      x + i < width &&
      y + j < height &&
      at(x + i, y + j) !== Tile.Building;
    const palette = WALLS[district];
    const block = Math.floor(cellNoise(Math.floor(x / 4), Math.floor(y / 4), 31) * palette.length);
    const wall = palette[block]!;
    const h = tall(x, y);
    const X = x * CELL + 1;
    const Z = y * CELL + 1;
    solid.box(wall, CELL, h, CELL, X, 0, Z);
    solid.box(shade(wall, 0.62 + cellNoise(x, y, 33) * 0.1), CELL, 0.12, CELL, X, h, Z);
    // Rímsa tam, kde budova hraničí s ulicou.
    for (const [i, j] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const)
      if (open(i, j))
        solid.box(
          shade(wall, 1.25),
          i ? 0.24 : CELL + 0.1,
          0.34,
          i ? CELL + 0.1 : 0.24,
          X + i * 0.95,
          h,
          Z + j * 0.95,
        );
    const near = [-2, -1, 0, 1, 2].some((i) => [-2, -1, 0, 1, 2].some((j) => open(i, j)));
    if (near) {
      const [w, e, n, s] = [open(-1, 0), open(1, 0), open(0, -1), open(0, 1)].map((o) =>
        o ? 0.15 : 0,
      );
      blocker.box(0, CELL - w! - e!, 9, CELL - n! - s!, X + (w! - e!) / 2, 0, Z + (n! - s!) / 2);
    }
    // Okná len na strane, ktorú kamera vidí.
    if (h > 2.8 && open(0, 1))
      for (let k = 0; k < Math.floor((h - 1) / 1.4); k++) {
        const on = cellNoise(x, y * 7 + k, 35) < (district === 'metro' ? 0.02 : 0.05);
        solid.box(shade(wall, 1.3), 1.06, 1, 0.1, X, 1.1 + k * 1.4, Z + 1);
        (on ? lit : solid).box(on ? 0xa8702c : 0x141a26, 0.84, 0.78, 0.14, X, 1.2 + k * 1.4, Z + 1);
      }
    const r = cellNoise(x, y, 37);
    if (h > 2 && r < 0.09) {
      solid.box(0x9aa3b4, 1.1, 0.7, 1.1, X, h + 0.1, Z);
      solid.tube(0x3a4054, 0.36, 0.1, X, h + 0.8, Z, 8);
    } else if (h > 2 && r < 0.14) solid.tube(0x7c8496, 0.22, 1, X, h, Z, 6);
    else if (h > 3 && r < 0.155 && district === 'city') {
      // Vodojem na streche.
      for (const i of [-0.5, 0.5])
        for (const j of [-0.5, 0.5]) solid.box(0x4a3a30, 0.12, 0.9, 0.12, X + i, h, Z + j);
      solid.tube(0x8a5a3c, 0.8, 1.3, X, h + 0.9, Z, 8);
      solid.tube(0x5e3d2a, 0.92, 0.6, X, h + 2.2, Z, 8, 0.05);
    }
  }

  function car(x: number, y: number, kit: Kit, lit: Kit): void {
    const along = (v(x, y) & 0x10) !== 0;
    const kind = v(x, y) & 0x0f;
    const burnt = carBurnt(x, y);
    const body = burnt ? 0x33333a : CARS[kind]!;
    const X = x * CELL + (along ? 2 : 1);
    const Z = y * CELL + (along ? 1 : 2);
    /** Rozmery pozdĺž auta (l) a naprieč (w). */
    const b = (
      target: Kit,
      color: number,
      l: number,
      h: number,
      w: number,
      dl: number,
      y0: number,
      dw = 0,
    ) =>
      along
        ? target.box(color, l, h, w, X + dl, y0, Z + dw)
        : target.box(color, w, h, l, X + dw, y0, Z + dl);
    const ambulance = kind === 5 && !burnt;
    b(kit, body, 3.5, 0.62, 1.6, 0, 0.3);
    b(kit, 0x1b2434, ambulance ? 2.6 : 1.9, 0.5, 1.4, ambulance ? 0.35 : 0.2, 0.92);
    b(
      kit,
      shade(body, 1.12),
      ambulance ? 2.5 : 1.6,
      ambulance ? 0.4 : 0.12,
      1.36,
      ambulance ? 0.4 : 0.2,
      1.42,
    );
    b(kit, 0x20242e, 3.62, 0.18, 1.5, 0, 0.32);
    for (const l of [-1.1, 1.1])
      for (const w of [-0.75, 0.75]) b(kit, 0x15171d, 0.66, 0.6, 0.26, l, 0, w);
    if (ambulance) {
      b(kit, 0xd03038, 2.2, 0.2, 1.64, 0.4, 0.62);
      b(lit, 0x4c9bff, 0.26, 0.16, 0.9, -0.7, 1.82);
    }
    if (!burnt)
      for (const w of [-0.55, 0.55]) {
        b(kit, 0xf6ecc4, 0.1, 0.18, 0.3, -1.76, 0.6, w);
        b(kit, 0xa02028, 0.1, 0.18, 0.3, 1.76, 0.6, w);
      }
  }

  function tree(kit: Kit, X: number, Z: number, n: number): void {
    kit.tube(0x5e4030, 0.18, 1.2, X, 0, Z, 5);
    const green = [0x3f7a48, 0x4c8a42, 0x2f6b50][Math.floor(n * 3)]!;
    kit.tube(green, 0.95, 1.2, X, 0.8, Z, 7, 0.4);
    kit.tube(shade(green, 1.15), 0.75, 1.3, X, 1.7, Z, 7, 0);
  }

  function crate(kit: Kit, X: number, Z: number, n: number): void {
    if (district === 'base') {
      for (const [i, j, k] of [
        [-0.45, 0.35, 0],
        [0.45, 0.35, 0],
        [0, -0.35, 0],
        [0, 0.1, 0.42],
      ] as const)
        kit.box(k ? 0xb09c6c : 0x988658, 0.95, 0.42, 0.62, X + i, k, Z + j);
      return;
    }
    kit.box(0x9a6a3e, 1.6, 1.5, 1.6, X, 0, Z);
    for (const y of [0, 1.34]) kit.box(0x6e4828, 1.7, 0.18, 1.7, X, y, Z);
    for (const i of [-0.78, 0.78]) kit.box(0x6e4828, 0.18, 1.4, 1.7, X + i, 0, Z);
    if (n < 0.35) kit.box(0xb07c4a, 0.9, 0.8, 0.9, X + n - 0.15, 1.52, Z - 0.1, [0, n * 3, 0]);
  }

  function bed(kit: Kit, X: number, Z: number, n: number): void {
    const sheet = district === 'hospital' ? 0x6fb0d8 : 0x9a9a80;
    for (const i of [-0.6, 0.6])
      for (const j of [-0.8, 0.8]) kit.box(0x6a7284, 0.12, 0.5, 0.12, X + i, 0, Z + j);
    kit.box(0xe6ecf2, 1.4, 0.3, 1.8, X, 0.45, Z);
    kit.box(sheet, 1.46, 0.12, 1.1, X, 0.72, Z + 0.35);
    kit.box(0xffffff, 0.9, 0.16, 0.4, X, 0.75, Z - 0.6);
    if (n < 0.3) kit.box(0x8a1a22, 0.6, 0.02, 0.5, X, 0.84, Z + 0.3, [0, n * 9, 0]);
  }

  function desk(kit: Kit, lit: Kit, X: number, Z: number): void {
    if (district === 'metro') {
      kit.box(0x8b93a6, 0.6, 1.1, 1.6, X, 0, Z);
      kit.box(0xc8ccd6, 1.5, 0.1, 0.12, X, 0.8, Z);
      lit.box(0x3ae05a, 0.3, 0.06, 0.3, X, 1.1, Z);
      return;
    }
    kit.box(0x8e5f38, 1.8, 0.14, 1.1, X, 0.8, Z);
    for (const i of [-0.75, 0.75]) kit.box(0x5e3d24, 0.16, 0.8, 0.9, X + i, 0, Z);
    kit.box(0xe4e0d2, 0.5, 0.03, 0.4, X - 0.3, 0.94, Z, [0, 0.3, 0]);
  }
}

const barrelKit = () => {
  const kit = new Kit().tube(0xc8302c, 0.62, 1.4, 0, 0, 0, 9);
  for (const y of [0, 0.62, 1.3]) kit.tube(0x8e1f22, 0.67, 0.12, 0, y, 0, 9);
  kit.box(0xf0c030, 0.5, 0.42, 0.08, 0, 0.78, 0.6);
  kit.tube(0xf0c030, 0.34, 0.06, 0, 1.4, 0, 3);
  return kit;
};

function helipad(map: CityMap, group: THREE.Group): void {
  const X = map.exit.x * U;
  const Z = map.exit.y * U;
  const kit = new Kit();
  kit.tube(0x3d4250, 3.9, 0.06, X, 0, Z, 24);
  kit.add(new THREE.RingGeometry(3.2, 3.7, 24).rotateX(-Math.PI / 2), 0xe8e0c0, X, 0.08, Z);
  for (const i of [-1.1, 1.1]) kit.box(0xe8e0c0, 0.6, 0.03, 3.4, X + i, 0.06, Z);
  kit.box(0xe8e0c0, 1.8, 0.03, 0.6, X, 0.06, Z);
  group.add(kit.mesh(LIT, false));
  const lights = new Kit(true);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    lights.box(0xff4a40, 0.22, 0.16, 0.22, X + Math.cos(a) * 3.8, 0.04, Z + Math.sin(a) * 3.8);
  }
  group.add(lights.mesh(GLOW, false));
}
