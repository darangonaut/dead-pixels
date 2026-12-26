import * as THREE from 'three';
import { cellNoise, ROAD_LINE_H, ROAD_LINE_V, Tile } from '@/game/map';
import { CELL, splat } from './kit';
import { Shell, Skin, type Side } from './shell';
import type { Site } from './site';

/** Druhy povrchu tak, ako ich pozná shader zeme. */
const KINDS: Partial<Record<Tile, number>> = {
  [Tile.Road]: 0,
  [Tile.Sidewalk]: 1,
  [Tile.Grass]: 2,
  [Tile.Floor]: 3,
  [Tile.WhiteFloor]: 4,
  [Tile.Track]: 5,
  [Tile.Door]: 6,
};
const MANHOLE = 4;

export const SIDES = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
export const AROUND = [...SIDES, [1, 1], [-1, 1], [1, -1], [-1, -1]] as const;

/** Vo vstupnej hale nemocnice sú stromy v kvetináčoch, v jej parku rastú z trávy. */
export const potted = ({ map }: Site, x: number, y: number): boolean =>
  map.rooms[map.roomOf[y * map.width + x]!]?.type === 'lobby';

/** Pod čím akým povrchom vec stojí. */
export function floorOf(site: Site, x: number, y: number): Tile {
  const {
    at,
    v,
    map: { district },
  } = site;
  const t = at(x, y);
  switch (t) {
    case Tile.Barrel:
      return v(x, y) as Tile;
    case Tile.Car:
    case Tile.Helipad:
      return Tile.Road;
    case Tile.Tree:
      return potted(site, x, y) ? Tile.WhiteFloor : Tile.Grass;
    case Tile.Pillar:
      return Tile.Floor;
    case Tile.Bed:
    case Tile.Desk:
      return district === 'hospital' ? Tile.WhiteFloor : Tile.Floor;
    case Tile.Gate:
      return Tile.Door;
    case Tile.Lamp:
    case Tile.Crate:
    case Tile.Building: {
      // Povrch podľa suseda, nech lampa v nemocnici nestojí na kúsku chodníka.
      for (const [i, j] of t === Tile.Building ? AROUND : SIDES) {
        const n = at(x + i, y + j);
        if (n in KINDS && n !== Tile.Door) return n;
      }
      return Tile.Sidewalk;
    }
    default:
      return t;
  }
}

/** Mapa povrchov pre shader zeme, jeden bod na políčko. */
export function groundTiles(site: Site): THREE.DataTexture {
  const {
    at,
    map: { width, height },
  } = site;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const raw = at(x, y);
      const kind = KINDS[floorOf(site, x, y)] ?? 1;
      const grass = AROUND.some(([i, j]) => floorOf(site, x + i, y + j) === Tile.Grass);
      /** Susedia v poradí západ, východ, sever, juh, každý jeden bit. */
      const beside = (tile: Tile) =>
        [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)].reduce(
          (bits, t, i) => bits | (t === tile ? 1 << i : 0),
          0,
        );
      let mark = raw === Tile.Road ? site.v(x, y) : 0;
      if (raw === Tile.Road && !mark && cellNoise(x, y, 41) < 0.018) mark = MANHOLE;
      data.set(
        [kind + (grass || kind === 2 ? 16 : 0), beside(Tile.Building), mark, beside(Tile.Track)],
        (y * width + x) * 4,
      );
    }
  const texture = new THREE.DataTexture(data, width, height);
  texture.needsUpdate = true;
  return texture;
}

/** Jedno políčko zeme: rovinu dokreslí shader, obrubníky, koľaje a trsy sú skutočné. */
export function addGround(site: Site, x: number, y: number, ground: Shell, shell: Shell): void {
  const { at, v } = site;
  const t = floorOf(site, x, y);
  const X = x * CELL;
  const Z = y * CELL;
  ground.lid(
    0,
    Skin.Plain,
    [
      [X, Z],
      [X + CELL, Z],
      [X + CELL, Z + CELL],
      [X, Z + CELL],
    ],
    0,
  );
  const raw = at(x, y);
  if (raw === Tile.Building) return;
  const n = (k: number) => cellNoise(x, y, k);
  if (raw === Tile.Track) track(v(x, y), X, Z, n, shell);
  if (t === Tile.Sidewalk)
    for (const [i, j] of SIDES) {
      if (at(x + i, y + j) === Tile.Building || floorOf(site, x + i, y + j) !== Tile.Road) continue;
      const side: Side = { x: X + 1 + i, z: Z + 1 + j, i, j };
      // Kamenný obrubník z dvoch kusov, sem-tam jeden vypadol.
      for (const half of [-1, 0])
        if (cellNoise(x * 2 + half, y * 4 + i + 2 * j, 42) > 0.05)
          shell.slab(
            side,
            0x9a9da6,
            Skin.Concrete,
            half + 0.012,
            half + 0.988,
            0,
            0.14,
            -0.24,
            0,
            0.06,
          );
    }
  if (t === Tile.Grass) tufts(X, Z, n, shell);
}

function track(mark: number, X: number, Z: number, n: (k: number) => number, shell: Shell): void {
  const along = mark !== ROAD_LINE_V;
  const railed = mark === ROAD_LINE_H || mark === ROAD_LINE_V;
  for (const i of [-0.66, 0, 0.66]) {
    // V starom tuneli bez koľajníc ostali len rozhádzané podvaly.
    if (!railed && n(43 + i * 3) < 0.6) continue;
    const turn = (railed ? 0.05 : 0.9) * (n(46 + i * 3) - 0.5);
    shell.box(
      0x5e4738,
      Skin.Wood,
      along ? 0.3 : 1.75,
      0.09,
      along ? 1.75 : 0.3,
      X + 1 + (along ? i : 0),
      0,
      Z + 1 + (along ? 0 : i),
      turn,
    );
  }
  if (!railed) return;
  for (const i of [-0.5, 0.5]) {
    const [rx, rz] = [X + 1 + (along ? 0 : i), Z + 1 + (along ? i : 0)];
    const rail = (w: number, h: number, y: number, color: number) =>
      shell.box(color, Skin.Metal, along ? 2 : w, h, along ? w : 2, rx, y, rz);
    rail(0.2, 0.04, 0.09, 0x6a5448);
    rail(0.05, 0.08, 0.13, 0x6a5448);
    rail(0.1, 0.05, 0.2, 0xc4c8d0);
  }
}

/** Trs je pár stebiel otočených ku kamere, tá sa nikdy neotáča. */
function tufts(X: number, Z: number, n: (k: number) => number, shell: Shell): void {
  for (let k = 0; k < 7; k++) {
    if (n(70 + k) < 0.3) continue;
    const [tx, tz] = [X + n(80 + k) * CELL, Z + n(90 + k) * CELL];
    const size = 0.16 + n(100 + k) * 0.22;
    const color = n(110 + k) < 0.4 ? 0x7d7448 : 0x5c7040;
    for (const [i, lean] of [
      [-0.5, -0.55],
      [-0.15, 0.1],
      [0.2, -0.1],
      [0.5, 0.6],
    ] as const) {
      const bx = tx + i * size * 0.5;
      const tip = [bx + lean * size, size * (1.1 - Math.abs(lean) * 0.4), tz + 0.05] as const;
      shell.quad(
        color,
        Skin.Plain,
        [[bx - 0.03, 0, tz], [bx + 0.03, 0, tz], tip, tip],
        // Normála hore, nech trs svieti rovnako ako tráva pod ním.
        [
          [0, 1, 0],
          [0, 1, 0],
          [0, 1, 0],
          [0, 1, 0],
        ],
      );
    }
  }
}

const pools = Array.from({ length: 6 }, (_, i) => splat(i));
/** Úlomok: guľa s posunutými vrcholmi, žiadne dva smery nie sú rovnaké. */
const chunks = [0, 1, 2].map((seed) => {
  const g = new THREE.IcosahedronGeometry(1, 0);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map((c) => Math.round(c * 50));
    const k = 0.65 + cellNoise(key[0]! + seed * 7, key[1]! * 3 + key[2]!, 44) * 0.5;
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
});

export function addRubble(shell: Shell, x: number, y: number, z: number, r: number, n: number) {
  const chunk = chunks[Math.floor(n * 3)]!;
  shell.add(
    chunk,
    n < 0.3 ? 0x7a5a4c : 0x75726c,
    Skin.Plain,
    [x, y, z],
    [r, r * 0.55, r * 0.8],
    n * 40,
  );
}

/** Čo ostalo po ľuďoch: zaschnutá krv, šmuhy, papiere a sutina. */
export function addLitter(x: number, y: number, shell: Shell): void {
  const n = (k: number) => cellNoise(x, y, k);
  const X = x * CELL + 0.4 + n(51) * 1.2;
  const Z = y * CELL + 0.4 + n(52) * 1.2;
  const blood = 0x3a080c;
  if (n(53) < 0.018) {
    const size = 0.7 + n(55) * 0.8;
    const turn = n(56) * 6;
    const pool = pools[Math.floor(n(54) * pools.length)]!;
    shell.add(pool, blood, Skin.Blood, [X, 0.036, Z], [size, 1, size], turn);
    // Niekoho odtiahli: šmuha sa kľukatí a postupne zužuje.
    if (n(54) < 0.5) {
      const long = 2 + n(57) * 1.6;
      const edge = (s: number) =>
        Array.from({ length: 11 }, (_, i) => {
          const k = i / 10;
          const wave = Math.sin(k * 5 + n(58) * 6) * 0.16 * k;
          const wide = (0.3 - 0.24 * k) * (0.8 + 0.4 * cellNoise(i, x + s * 5, 45));
          return new THREE.Vector2(k * long, wave + s * wide);
        });
      const trail = new THREE.ShapeGeometry(
        new THREE.Shape([...edge(-1), ...edge(1).reverse()]),
      ).rotateX(-Math.PI / 2);
      shell.add(trail, blood, Skin.Blood, [X, 0.034, Z], [1, 1, 1], turn);
    }
  } else if (n(53) < 0.07)
    for (const i of [0, 1])
      shell.box(
        i ? 0x9a9380 : 0xb0aa98,
        Skin.Plain,
        0.3,
        0.012,
        0.22,
        X + i * (n(59) - 0.3),
        0.02,
        Z + i * 0.35,
        n(56 + i) * 6,
      );
  else if (n(53) < 0.16)
    for (const i of [0, 1, 2, 3])
      addRubble(
        shell,
        X + (n(61 + i) - 0.5) * 0.9,
        0.02,
        Z + (n(64 + i) - 0.5) * 0.9,
        0.05 + n(58 + i) ** 2 * 0.15,
        n(67 + i),
      );
}
