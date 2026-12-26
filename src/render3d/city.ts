import * as THREE from 'three';
import { cellNoise, PARKING_LINE, ROAD_LINE_H, ROAD_LINE_V, Tile, type CityMap } from '@/game/map';
import { addBuilding } from './buildings';
import { CELL, Kit, LIT, shade, U, splat } from './kit';
import {
  barrelKit,
  bed,
  bulb,
  car,
  crate,
  desk,
  gateKit,
  helipad,
  lampPost,
  pillar,
  tree,
} from './props';
import type { Site } from './site';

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
  const site: Site = { map, at, v };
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
            addBuilding(site, x, y, solid, lit, blocker);
            continue;
          }
          floor(x, y, ground);
          litter(x, y, ground);
          if (t === Tile.Car && !(v(x, y) & 0x20)) car(site, x, y, solid, lit);
          else if (t === Tile.Tree) tree(solid, mx, mz, cellNoise(x, y, 5));
          else if (t === Tile.Lamp) lampPost(solid, mx, mz);
          else if (t === Tile.Crate) crate(site, solid, mx, mz, cellNoise(x, y, 8));
          else if (t === Tile.Pillar) pillar(solid, mx, mz);
          else if (t === Tile.Bed) bed(site, solid, mx, mz, cellNoise(x, y, 9));
          else if (t === Tile.Desk) desk(site, solid, lit, mx, mz);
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
    const mesh = bulb(l.x * U, l.y * U);
    group.add(mesh);
    return mesh;
  });
  const gates = map.gates.map((gate) => {
    const mesh = gateKit(gate.tiles.length * CELL).mesh();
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
}
