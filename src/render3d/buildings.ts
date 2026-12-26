import { cellNoise, Tile, type District } from '@/game/map';
import { CELL, type Kit, shade } from './kit';
import type { Site } from './site';

const WALLS: Record<District, readonly number[]> = {
  city: [0xa8503e, 0x3f7f8c, 0xc79a4e, 0x6d7488, 0x8a5a72],
  hospital: [0xd4dde4, 0x9cc4cc, 0xc2ccd6],
  metro: [0x5f7a6c, 0x7d8a72, 0x54697a],
  base: [0x71774c, 0x8a8258, 0x5c6448],
};

/** Koľko políčok na sever je najbližšie voľné miesto (kamera sa pozerá z juhu). */
const northGap = ({ at }: Site, x: number, y: number) => {
  for (let d = 1; d <= 4; d++) if (y - d >= 0 && at(x, y - d) !== Tile.Building) return d;
  return 9;
};
/** Budova na juh od ulice nesmie zakryť, čo sa na nej deje. */
const tall = (site: Site, x: number, y: number) => {
  const block = cellNoise(Math.floor(x / 4), Math.floor(y / 4), 17);
  const wish = 3.2 + Math.round(block * 3) * 0.9;
  const d = northGap(site, x, y);
  return d === 1 ? 0.9 : Math.min(wish, (d - 1) * CELL + 0.4);
};

/** Jedno políčko budovy. */
export function addBuilding(
  site: Site,
  x: number,
  y: number,
  solid: Kit,
  lit: Kit,
  blocker: Kit,
): void {
  const { at, map } = site;
  const { width, height, district } = map;
  const open = (i: number, j: number) =>
    x + i >= 0 &&
    y + j >= 0 &&
    x + i < width &&
    y + j < height &&
    at(x + i, y + j) !== Tile.Building;
  const palette = WALLS[district];
  const block = Math.floor(cellNoise(Math.floor(x / 4), Math.floor(y / 4), 31) * palette.length);
  const wall = palette[block]!;
  const h = tall(site, x, y);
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
