import * as THREE from 'three';
import { cellNoise, Tile, type District } from '@/game/map';
import { addRubble, SIDES } from './ground';
import { CELL, type Kit, shade } from './kit';
import { Shell, Skin, type Side, type Vec } from './shell';
import type { Site } from './site';

interface House {
  color: number;
  skin: Skin;
}
const HOUSES: Record<District, readonly House[]> = {
  city: [
    { color: 0xa0584a, skin: Skin.Brick },
    { color: 0xb09c78, skin: Skin.Plaster },
    { color: 0x7e8a90, skin: Skin.Plaster },
    { color: 0x84564c, skin: Skin.Brick },
    { color: 0x9c8078, skin: Skin.Plaster },
    { color: 0x8c8c90, skin: Skin.Concrete },
  ],
  hospital: [
    { color: 0xc4cecc, skin: Skin.Tiles },
    { color: 0xb8c6c4, skin: Skin.Plaster },
    { color: 0xa8b4ba, skin: Skin.Concrete },
  ],
  metro: [
    { color: 0x8fa398, skin: Skin.Tiles },
    { color: 0xa39c84, skin: Skin.Tiles },
    { color: 0x7e8488, skin: Skin.Concrete },
  ],
  base: [
    { color: 0x7a7c62, skin: Skin.Concrete },
    { color: 0x6c7254, skin: Skin.Metal },
    { color: 0x858070, skin: Skin.Concrete },
  ],
};
/** Oblúk rohu; menej dielov už vyzerá ako skosenie. */
const ARC = 5;
const FLOOR = 1.45;
const GROUND_FLOOR = 2.05;
const RIM = 0.32;
/** O koľko políčok mesto pokračuje za okrajom mapy, nech sa strechy nekončia v prázdne. */
export const MARGIN = 6;
const SACK = new THREE.IcosahedronGeometry(1, 1);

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

interface Cell {
  site: Site;
  x: number;
  y: number;
  /** Stred políčka. */
  X: number;
  Z: number;
  h: number;
  house: House;
  district: District;
  shell: Shell;
  lit: Kit;
  n: (seed: number) => number;
}

/** Jedno políčko budovy. */
export function addBuilding(
  site: Site,
  x: number,
  y: number,
  shell: Shell,
  lit: Kit,
  blocker: Kit,
): void {
  const { at, map } = site;
  const { width, height, district } = map;
  const inside = (i: number, j: number) =>
    i >= -MARGIN && j >= -MARGIN && i < width + MARGIN && j < height + MARGIN;
  const open = (i: number, j: number) => inside(x + i, y + j) && at(x + i, y + j) !== Tile.Building;
  /** Výška suseda; ulica má nulu, za okrajom mapy dom pokračuje. */
  const level = (i: number, j: number) =>
    open(i, j) ? 0 : inside(x + i, y + j) ? tall(site, x + i, y + j) : h;
  const h = tall(site, x, y);
  const X = x * CELL + 1;
  const Z = y * CELL + 1;
  const [bx, by] = [Math.floor(x / 4), Math.floor(y / 4)];
  const house = HOUSES[district][Math.floor(cellNoise(bx, by, 31) * HOUSES[district].length)]!;
  const cell: Cell = {
    site,
    x,
    y,
    X,
    Z,
    h,
    house,
    district,
    shell,
    lit,
    n: (seed) => cellNoise(x, y, seed),
  };

  const near = [-2, -1, 0, 1, 2].some((i) => [-2, -1, 0, 1, 2].some((j) => open(i, j)));
  if (near) {
    const [w, e, n, s] = [open(-1, 0), open(1, 0), open(0, -1), open(0, 1)].map((o) =>
      o ? 0.22 : 0,
    );
    blocker.box(0, CELL - w! - e!, 9, CELL - n! - s!, X + (w! - e!) / 2, 0, Z + (n! - s!) / 2);
  }

  // Roh sa zaobľuje len nad ulicou, inde by pod ním ostala diera.
  const round = (i: number, j: number) =>
    open(i, 0) && open(0, j) && open(i, j) ? 0.42 + cellNoise(bx, by, 34) * 0.4 : 0;
  const outline: [number, number][] = [];
  const roofColor = shade(
    district === 'hospital' ? 0x7c8286 : 0x605c5a,
    0.85 + cellNoise(bx, by, 32) * 0.4,
  );
  // Po obvode v smere hodín od severozápadu; oblúk dá obrys strechy aj plášť rohu.
  for (const [i, j, start] of [
    [-1, -1, Math.PI],
    [1, -1, Math.PI * 1.5],
    [1, 1, 0],
    [-1, 1, Math.PI * 0.5],
  ] as const) {
    const r = round(i, j);
    if (!r) {
      outline.push([X + i, Z + j]);
      continue;
    }
    const [cx, cz] = [X + i * (1 - r), Z + j * (1 - r)];
    const steps = Array.from({ length: ARC + 1 }, (_, k) => start + (k / ARC) * (Math.PI / 2));
    for (const a of steps) outline.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
    corner(cell, cx, cz, r, steps);
  }
  const roofSkin =
    district === 'metro'
      ? Skin.Gravel
      : house.skin === Skin.Metal
        ? Skin.Metal
        : cellNoise(bx, by, 36) < 0.3
          ? Skin.Gravel
          : Skin.Felt;
  shell.lid(roofColor, roofSkin, outline, h);

  for (const [i, j] of SIDES) {
    const low = level(i, j);
    const side: Side = { x: X + i, z: Z + j, i, j };
    // Pozdĺž steny ide `u` tak, že pri pohľade z ulice rastie doprava.
    const u0 = -1 + round(i - j, j + i);
    const u1 = 1 - round(i + j, j - i);
    if (low >= h) {
      // Štítový múrik medzi susednými domami.
      const other = i ? Math.floor((x + i) / 4) !== bx : Math.floor((y + j) / 4) !== by;
      if (other && low === h && i + j > 0 && inside(x + i, y + j))
        shell.slab(side, 0x77736e, Skin.Concrete, -1, 1, h, h + 0.24, -0.14, 0.14, 0.05);
      continue;
    }
    const wall = shade(house.color, 0.94 + cellNoise(bx, by, 38) * 0.12);
    if (open(i, j) && j >= 0) facade(cell, side, u0, u1, wall);
    else shell.pane(side, wall, house.skin, u0, u1, low, h, 0);
    rim(cell, side, u0, u1, low);
  }
  roof(cell);
}

/** Zaoblený roh aj so soklom a rímsou. */
function corner(c: Cell, cx: number, cz: number, r: number, steps: number[]): void {
  const { shell, house, h } = c;
  const ring = (color: number, skin: Skin, r0: number, r1: number, y0: number, y1: number) => {
    for (let k = 0; k < ARC; k++) {
      const [a, b] = [steps[k + 1]!, steps[k]!];
      const p = (t: number, q: number, y: number): Vec => [
        cx + Math.cos(t) * q,
        y,
        cz + Math.sin(t) * q,
      ];
      const [na, nb]: [Vec, Vec] =
        y0 === y1
          ? [
              [0, 1, 0],
              [0, 1, 0],
            ]
          : [
              [Math.cos(a), 0, Math.sin(a)],
              [Math.cos(b), 0, Math.sin(b)],
            ];
      const sign = r0 < 0 ? -1 : 1;
      const [m, n] = sign < 0 ? [b, a] : [a, b];
      const flip = ([i, j, l]: Vec): Vec => [i * sign, j, l * sign];
      const [nm, nn] = sign < 0 ? [flip(nb), flip(na)] : [na, nb];
      shell.quad(
        color,
        skin,
        [p(m, Math.abs(r0), y0), p(n, Math.abs(r0), y0), p(n, r1, y1), p(m, r1, y1)],
        [nm, nn, nn, nm],
      );
    }
  };
  const stone = shade(house.color, 1.12);
  ring(house.color, house.skin, r, r, 0, h);
  ring(shade(house.color, 0.62), Skin.Concrete, r + 0.07, r + 0.07, 0, 0.42);
  ring(shade(house.color, 0.62), Skin.Concrete, r + 0.07, r, 0.42, 0.42);
  ring(stone, Skin.Concrete, r + 0.02, r + 0.14, h - 0.2, h - 0.02);
  ring(stone, Skin.Concrete, r + 0.14, r + 0.14, h - 0.02, h + RIM);
  ring(stone, Skin.Concrete, r + 0.14, Math.max(0.02, r - 0.14), h + RIM, h + RIM);
  ring(stone, Skin.Concrete, -Math.max(0.02, r - 0.14), Math.max(0.02, r - 0.14), h, h + RIM);
}

/** Atika s rímsou: vonku presahuje, dnu má vlastný múrik. */
function rim(c: Cell, s: Side, u0: number, u1: number, low: number): void {
  const { shell, h, house, district } = c;
  const stone = shade(house.color, 1.12);
  const p = (u: number, y: number, o: number) => Shell.at(s, u, y, o);
  // Okraje sa pri ostrom rohu prekrývajú, inak by v rímse ostal zárez.
  const [a, b] = [u0 === -1 ? u0 - 0.14 : u0, u1 === 1 ? u1 + 0.14 : u1];
  shell.quad(stone, Skin.Concrete, [
    p(a, h - 0.2, 0.02),
    p(b, h - 0.2, 0.02),
    p(b, h - 0.02, 0.14),
    p(a, h - 0.02, 0.14),
  ]);
  shell.slab(s, stone, Skin.Concrete, a, b, h - 0.02, h + RIM, -0.14, 0.14, 0.05);
  shell.quad(stone, Skin.Concrete, [
    p(b, h, -0.14),
    p(a, h, -0.14),
    p(a, h + RIM, -0.14),
    p(b, h + RIM, -0.14),
  ]);
  if (district === 'base' && low === 0 && h > 2) wire(c, s);
}

/** Žiletkový drôt na atike. */
function wire({ shell, h }: Cell, s: Side): void {
  const y = h + RIM + 0.2;
  let last = Shell.at(s, -1, y - 0.18, 0);
  for (let k = 1; k <= 14; k++) {
    const a = k * 2.24;
    const next = Shell.at(s, -1 + k / 7, y - Math.cos(a) * 0.18, Math.sin(a) * 0.18);
    shell.pipe(0xa0a4a8, Skin.Metal, 0.014, last, next, 3);
    last = next;
  }
}

/** Stena do ulice: prízemie, poschodia, sokel a to, čo na nej visí. */
function facade(c: Cell, s: Side, u0: number, u1: number, wall: number): void {
  const { shell, house, h, district, x, y } = c;
  const n = (k: number) => cellNoise(x * 3 + s.i, y * 3 + s.j, k);
  const dark = shade(wall, 0.62);
  const blank = (y0: number, y1: number) => shell.pane(s, wall, house.skin, u0, u1, y0, y1, 0);
  const plinth = (a: number, b: number) =>
    shell.slab(s, dark, Skin.Concrete, a, b, 0, 0.42, 0, 0.07, 0.03);
  if (h < 2.2) {
    blank(0, h);
    plinth(u0, u1);
    return;
  }
  if (district === 'metro') {
    metroWall(c, s, u0, u1, wall, n);
    return;
  }
  const full = u0 === -1 && u1 === 1;
  const whole = full && s.j > 0;
  let from = 0;
  const kind = n(131);
  const ceiling = Math.min(GROUND_FLOOR, h - 0.25);
  if (whole && district === 'city' && kind < 0.3) {
    shopFront(c, s, wall, ceiling, n);
    from = ceiling;
  } else if (whole && kind > 0.86) {
    // Roleta alebo vráta.
    hole(c, s, wall, -0.8, 0.8, 0, 1.7, 0, ceiling, 0.14, 0x6f7276, Skin.Metal);
    for (let k = 0; k < 9; k++)
      shell.slab(s, 0x74777c, Skin.Metal, -0.8, 0.8, k * 0.19, k * 0.19 + 0.13, -0.14, -0.1, 0.03);
    from = ceiling;
  } else if (whole && kind > 0.72) {
    door(c, s, wall, ceiling, n);
    from = ceiling;
  } else {
    if (whole) {
      opening(c, s, wall, 0, ceiling, 0.85, 1.75, 0);
      from = ceiling;
    }
    plinth(u0, u1);
  }
  if (from)
    shell.slab(s, shade(wall, 1.15), Skin.Concrete, -1, 1, from - 0.08, from + 0.04, 0, 0.07, 0.03);
  let floor = 1;
  if (full)
    for (; from + FLOOR <= h + 0.05; from += FLOOR, floor++) {
      const top = from ? from + FLOOR : GROUND_FLOOR;
      const last = top + FLOOR > h + 0.05 ? h : top;
      opening(c, s, wall, from, last, (from || 0.5) + 0.32, (from || 0.5) + 1.22, floor);
      if (last === h) {
        from = h;
        break;
      }
    }
  if (from < h) blank(from, h);

  // Zvod a rúry pri hranici domu.
  if (s.j > 0 && u0 === -1 && x % 4 === 0) {
    const pipe = (y0: number, o0: number, y1: number, o1: number) =>
      shell.pipe(
        0x63605c,
        Skin.Metal,
        0.065,
        Shell.at(s, -0.88, y0, o0),
        Shell.at(s, -0.88, y1, o1),
        6,
      );
    pipe(0.22, 0.12, h - 0.24, 0.12);
    pipe(0.06, 0.24, 0.24, 0.12);
    for (let k = 0.7; k < h - 0.4; k += 1.2)
      shell.slab(s, 0x4c4a48, Skin.Metal, -0.97, -0.79, k, k + 0.06, 0, 0.2);
  }
  if (s.j > 0 && district === 'base' && n(140) < 0.35)
    for (let k = 0; k < 9; k++) {
      const row = k < 5 ? 0 : 1;
      shell.add(
        SACK,
        k % 2 ? 0x9c8f70 : 0x8c8264,
        Skin.Plain,
        Shell.at(s, (row ? k - 6.5 : k - 2) * 0.4, 0.1 + row * 0.19, 0.12),
        [0.23, 0.12, 0.14],
      );
    }
}

type Noise = (seed: number) => number;

/** Stena s otvorom od `a` po `b` a `y0` po `y1`; v hĺbke otvoru je zadná plocha. */
function hole(
  { shell, house }: Cell,
  s: Side,
  wall: number,
  a: number,
  b: number,
  y0: number,
  y1: number,
  base: number,
  top: number,
  depth: number,
  back: number,
  skin: Skin,
): void {
  const p = (u: number, y: number, o: number) => Shell.at(s, u, y, o);
  shell.pane(s, wall, house.skin, -1, a, base, top, 0);
  shell.pane(s, wall, house.skin, b, 1, base, top, 0);
  if (y0 > base) shell.pane(s, wall, house.skin, a, b, base, y0, 0);
  shell.pane(s, wall, house.skin, a, b, y1, top, 0);
  const inner = shade(wall, 0.7);
  shell.quad(inner, Skin.Plain, [p(a, y0, 0), p(a, y0, -depth), p(a, y1, -depth), p(a, y1, 0)]);
  shell.quad(inner, Skin.Plain, [p(b, y0, -depth), p(b, y0, 0), p(b, y1, 0), p(b, y1, -depth)]);
  shell.quad(inner, Skin.Plain, [p(a, y0, 0), p(b, y0, 0), p(b, y0, -depth), p(a, y0, -depth)]);
  shell.pane(s, back, skin, a, b, y0, y1, -depth);
}

/** Dosky krížom cez otvor. */
function boards({ shell }: Cell, s: Side, w: number, y0: number, y1: number, n: Noise): void {
  const count = 2 + Math.floor(n(150) * 2);
  for (let k = 0; k < count; k++) {
    const y = y0 + ((k + 0.5) / count) * (y1 - y0);
    const tilt = (n(151 + k) - 0.5) * 0.36;
    const p = (u: number, dy: number, o: number) => Shell.at(s, u, y + dy + u * tilt, o);
    const [a, b] = [-w - 0.12, w + 0.06 + n(155 + k) * 0.12];
    const color = k % 2 ? 0x7c6048 : 0x8f7458;
    shell.quad(color, Skin.Wood, [
      p(a, -0.1, 0.05),
      p(b, -0.1, 0.05),
      p(b, 0.1, 0.05),
      p(a, 0.1, 0.05),
    ]);
    shell.quad(color, Skin.Wood, [p(a, 0.1, 0.05), p(b, 0.1, 0.05), p(b, 0.1, 0), p(a, 0.1, 0)]);
  }
}

/** Okno s ostením, rámom a parapetom; stav (svieti, vybité, zatlčené) dá šum. */
function opening(
  c: Cell,
  s: Side,
  wall: number,
  base: number,
  top: number,
  y0: number,
  y1: number,
  floor: number,
): void {
  const { shell, district, x, y, lit } = c;
  const w = district === 'hospital' ? 0.82 : district === 'base' ? 0.6 : 0.5;
  if (district === 'base') y0 += 0.42;
  const luck = cellNoise(x * 5 + s.i, y * 7 + floor, 35);
  const m = (k: number) => cellNoise(x * 5 + s.i, y * 7 + floor, k);
  const broken = luck > 0.8;
  const boarded = luck > 0.62 && !broken;
  const on = luck < 0.05;
  hole(
    c,
    s,
    wall,
    -w,
    w,
    y0,
    y1,
    base,
    top,
    0.13,
    broken ? 0x0a0b0e : 0x2a3440,
    broken ? Skin.Plain : Skin.Glass,
  );
  if (on) {
    const p = Shell.at(s, 0, y0, -0.12);
    lit.box(0xa8702c, s.i ? 0.01 : w * 2, y1 - y0, s.i ? w * 2 : 0.01, ...p);
  } else if (broken)
    // Črepy, ktoré ostali v ráme.
    for (const [k, u, v] of [
      [0, -w, 0],
      [1, w, 0],
      [2, -w, 1],
      [3, w, 1],
    ] as const) {
      const long = m(165 + k) * w * 1.1;
      if (long < 0.16) continue;
      const edge = v ? y1 : y0;
      const inward = u < 0 ? 1 : -1;
      const p = (du: number, dy: number) =>
        Shell.at(s, u + du * inward, edge + (v ? -dy : dy), -0.1);
      const high = 0.12 + m(169 + k) * 0.5;
      const points: [Vec, Vec, Vec, Vec] = [
        p(0, 0),
        p(long, 0),
        p(long * 0.3, high * 0.35),
        p(0, high),
      ];
      if (inward > 0 === (v === 1)) points.reverse();
      shell.quad(0x4c5a62, Skin.Glass, points);
    }
  else if (m(161) < 0.4)
    // Spustená žalúzia.
    shell.pane(s, 0x8e8a7e, Skin.Metal, -w, w, y1 - (0.2 + m(162) * 0.5), y1, -0.115);
  const frame = district === 'city' ? 0xa09a8c : 0x70767c;
  if (!broken || m(163) < 0.5) {
    shell.pane(s, frame, Skin.Plain, -0.025, 0.025, y0, y1, -0.09);
    if (district === 'city') shell.pane(s, frame, Skin.Plain, -w, w, y1 - 0.3, y1 - 0.26, -0.09);
  }
  for (const u of [-w, w - 0.05]) shell.pane(s, frame, Skin.Plain, u, u + 0.05, y0, y1, -0.08);
  shell.pane(s, frame, Skin.Plain, -w, w, y0, y0 + 0.05, -0.08);
  const stone = shade(wall, 1.2);
  shell.slab(s, stone, Skin.Concrete, -w - 0.1, w + 0.1, y0 - 0.09, y0, 0, 0.12, 0.03);
  if (district === 'city')
    shell.slab(s, stone, Skin.Concrete, -w - 0.08, w + 0.08, y1 + 0.02, y1 + 0.13, 0, 0.07, 0.03);
  if (boarded) boards(c, s, w, y0, y1, m);
  if (s.j <= 0 || floor === 0) return;
  if (district === 'city' && m(164) < 0.16) balcony(c, s, y0 - 0.3);
  else if (m(164) > 0.88) {
    // Klimatizácia pod oknom.
    const p = Shell.at(s, 0.55, y0 - 0.5, 0.2);
    shell.box(0x9a9c98, Skin.Metal, 0.5, 0.34, 0.3, p[0], p[1], p[2]);
    shell.pane(s, 0x24262a, Skin.Plain, 0.36, 0.62, y0 - 0.46, y0 - 0.2, 0.352);
  }
}

function balcony({ shell, n }: Cell, s: Side, y: number): void {
  shell.slab(s, 0x8a8680, Skin.Concrete, -0.86, 0.86, y - 0.1, y, 0, 0.55, 0.03);
  const iron = 0x3a3c40;
  const bar = (a: Vec, b: Vec, r = 0.018) => shell.pipe(iron, Skin.Metal, r, a, b, 4);
  for (const u of [-0.82, 0.82]) bar(Shell.at(s, u, y + 0.55, 0), Shell.at(s, u, y + 0.55, 0.52));
  bar(Shell.at(s, -0.82, y + 0.55, 0.52), Shell.at(s, 0.82, y + 0.55, 0.52), 0.025);
  for (let k = 0; k <= 8; k++) {
    // Kus zábradlia chýba.
    if (n(170) < 0.4 && k > 4 && k < 7) continue;
    const u = -0.82 + k * 0.205;
    bar(Shell.at(s, u, y, 0.52), Shell.at(s, u, y + 0.55, 0.52), 0.013);
  }
}

function door(c: Cell, s: Side, wall: number, top: number, n: Noise): void {
  const { shell, district } = c;
  const color = district === 'hospital' ? 0x6c8288 : district === 'base' ? 0x565c48 : 0x5a4436;
  hole(
    c,
    s,
    wall,
    -0.48,
    0.48,
    0,
    1.62,
    0,
    top,
    0.16,
    color,
    district === 'city' ? Skin.Wood : Skin.Metal,
  );
  for (const u of [-0.42, 0.04])
    for (const y of [0.2, 0.9])
      shell.slab(s, shade(color, 1.25), Skin.Plain, u, u + 0.38, y, y + 0.56, -0.16, -0.13, 0.02);
  shell.slab(s, 0x8c8882, Skin.Concrete, -0.62, 0.62, 0, 0.12, 0, 0.24, 0.03);
  shell.slab(s, shade(wall, 1.2), Skin.Concrete, -0.7, 0.7, 1.7, 1.8, 0, 0.42, 0.03);
  for (const u of [-0.56, 0.5])
    shell.slab(s, shade(wall, 1.15), Skin.Concrete, u, u + 0.07, 0.12, 1.7, 0, 0.04);
  if (n(171) < 0.35) boards(c, s, 0.48, 0.3, 1.6, n);
}

/** Výklad s markízou a štítom bez nápisu. */
function shopFront(c: Cell, s: Side, wall: number, top: number, n: Noise): void {
  const { shell } = c;
  const sign = [0x7c3a36, 0x3d5c60, 0x7a6a3a, 0x4a5444][Math.floor(n(172) * 4)]!;
  const broken = n(173) < 0.4;
  hole(
    c,
    s,
    wall,
    -0.86,
    0.86,
    0.4,
    1.5,
    0,
    top,
    0.2,
    broken ? 0x0c0d10 : 0x2c3844,
    broken ? Skin.Plain : Skin.Glass,
  );
  shell.slab(s, shade(sign, 0.7), Skin.Wood, -0.94, 0.94, 0, 0.4, 0, 0.06, 0.02);
  for (const u of [-0.86, -0.03, 0.8])
    shell.pane(s, 0x4a4844, Skin.Metal, u, u + 0.06, 0.4, 1.5, -0.1);
  if (n(174) < 0.4) boards(c, s, 0.84, 0.45, 1.45, n);
  const y = Math.min(1.56, top - 0.4);
  shell.slab(s, sign, Skin.Metal, -0.94, 0.94, y, y + 0.36, 0, 0.12, 0.03);
  // Ošúchané písmená, ktoré sa už nedajú prečítať.
  for (let k = 0; k < 6; k++)
    if (n(175 + k) > 0.3)
      shell.pane(
        s,
        0xa09a88,
        Skin.Plain,
        -0.62 + k * 0.21,
        -0.5 + k * 0.21,
        y + 0.1,
        y + 0.26,
        0.124,
      );
  if (n(182) < 0.6) {
    const p = (u: number, h: number, o: number) => Shell.at(s, u, h, o);
    for (let k = 0; k < 6; k++) {
      const [a, b] = [-0.94 + k * 0.313, -0.94 + (k + 1) * 0.313];
      const sag = (u: number) => 1.36 - n(183) * 0.25 * (u + 1) * 0.5;
      const color = k % 2 ? 0x78736a : sign;
      // Potrhaná markíza: jeden pás chýba.
      if (k === Math.floor(n(184) * 9)) continue;
      shell.quad(color, Skin.Plain, [
        p(a, sag(a), 0.55),
        p(b, sag(b), 0.55),
        p(b, y, 0.12),
        p(a, y, 0.12),
      ]);
      shell.quad(color, Skin.Plain, [
        p(a, sag(a) - 0.12, 0.56),
        p(b, sag(b) - 0.12, 0.56),
        p(b, sag(b), 0.55),
        p(a, sag(a), 0.55),
      ]);
    }
  }
}

/** Stena stanice: obklad s farebným pásom, výklenky, káble a servisné svetlo. */
function metroWall(c: Cell, s: Side, u0: number, u1: number, wall: number, n: Noise): void {
  const { shell, house, h, lit } = c;
  const line =
    cellNoise(Math.floor(c.x / 12), Math.floor(c.y / 12), 185) < 0.5 ? 0x7c3c34 : 0x34586a;
  const full = u0 === -1 && u1 === 1;
  const kind = n(186);
  const top = Math.min(2.5, h);
  if (full && s.j > 0 && kind < 0.24) {
    // Výklenok, za ktorým je len tma.
    hole(c, s, wall, -0.6, 0.6, 0, 1.75, 0, top, 0.35, 0x08090a, Skin.Plain);
    for (const u of [-0.7, 0.6])
      shell.slab(s, 0x74766f, Skin.Concrete, u, u + 0.1, 0, 1.85, 0, 0.07);
    shell.slab(s, 0x74766f, Skin.Concrete, -0.7, 0.7, 1.75, 1.88, 0, 0.09, 0.02);
    if (kind < 0.16)
      for (let k = 0; k < 6; k++)
        shell.pipe(
          0x55504a,
          Skin.Metal,
          0.025,
          Shell.at(s, -0.5 + k * 0.2, 0, -0.1),
          Shell.at(s, -0.5 + k * 0.2, 1.75, -0.1),
          4,
        );
  } else {
    shell.pane(s, wall, house.skin, u0, u1, 0, top, 0);
    shell.slab(s, 0x4e504c, Skin.Concrete, u0, u1, 0, 0.36, 0, 0.07, 0.03);
    shell.pane(s, line, Skin.Tiles, u0, u1, 1.32, 1.56, 0.012);
    if (full && s.j > 0 && kind < 0.5) {
      // Rám na plagát, z ktorého ostali zdrapy.
      shell.slab(s, 0x55585a, Skin.Metal, -0.62, 0.62, 0.52, 1.86, 0, 0.05, 0.02);
      shell.pane(s, 0x8d8878, Skin.Plaster, -0.55, 0.55, 0.6, 1.78, 0.054);
    }
  }
  if (top < h) shell.pane(s, 0x5e605e, Skin.Concrete, u0, u1, top, h, 0);
  for (const [y, r] of [
    [2.12, 0.07],
    [2.3, 0.035],
    [2.4, 0.035],
  ] as const)
    if (y + 0.1 < h)
      shell.pipe(0x55514c, Skin.Metal, r, Shell.at(s, u0, y, 0.12), Shell.at(s, u1, y, 0.12), 6);
  if (s.j > 0 && n(187) < 0.04 && h > 2.3) {
    const p = Shell.at(s, 0, 1.94, 0.1);
    lit.box(0xa8a060, 0.5, 0.08, 0.1, ...p);
  }
}

/** Strecha je z kamery vidno najviac, preto na nej stojí všetko, čo domy majú. */
function roof(c: Cell): void {
  const { shell, X, Z, h, district, n, lit, house } = c;
  const r = n(37);
  const [ox, oz] = [X + (n(190) - 0.5) * 0.5, Z + (n(191) - 0.5) * 0.5];
  // Nízka strecha hneď za ulicou: nič, čo by zakrylo postavy.
  if (h < 2) {
    if (r < 0.16)
      for (const k of [0, 1, 2])
        addRubble(
          shell,
          X + (n(192 + k) - 0.5) * 1.3,
          h,
          Z + (n(195 + k) - 0.5) * 1.3,
          0.08 + n(198 + k) * 0.13,
          n(201 + k),
        );
    else if (r < 0.24)
      for (const k of [0, 1])
        shell.box(
          0x7c6450,
          Skin.Wood,
          1.3,
          0.05,
          0.16,
          ox,
          h + k * 0.05,
          oz + k * 0.12,
          n(204 + k) * 3,
        );
    else if (r < 0.3)
      shell.pipe(0x5e5c5a, Skin.Metal, 0.07, [X - 0.7, h + 0.12, oz], [X + 0.7, h + 0.12, oz]);
    return;
  }
  const steel = 0x8a8e90;
  if (r < 0.08) {
    // Vzduchotechnika s ventilátorom.
    shell.box(0x55575a, Skin.Metal, 1.2, 0.1, 1, X, h, Z);
    shell.box(steel, Skin.Metal, 1.1, 0.62, 0.92, X, h + 0.1, Z);
    shell.tube(0x5a5e60, Skin.Metal, 0.36, 0.1, X, h + 0.72, Z, 11);
    shell.tube(0x101214, Skin.Plain, 0.31, 0.012, X, h + 0.82, Z, 11);
    for (const k of [0, 1])
      shell.box(0x6e7274, Skin.Metal, 0.58, 0.015, 0.11, X, h + 0.834, Z, n(206) * 3 + k * 1.57);
    const front: Side = { x: X, z: Z + 0.47, i: 0, j: 1 };
    for (let k = 0; k < 4; k++)
      shell.pane(
        front,
        0x3a3c3e,
        Skin.Plain,
        -0.45,
        0.45,
        h + 0.22 + k * 0.11,
        h + 0.255 + k * 0.11,
        0,
      );
  } else if (r < 0.13) {
    // Odvetranie s hlavicou.
    for (const k of [-0.35, 0.3]) {
      const tall = 0.45 + n(208 + (k > 0 ? 1 : 0)) * 0.4;
      shell.tube(steel, Skin.Metal, 0.11, tall, ox + k, h, oz + k * 0.4, 9);
      shell.tube(0x6c6e70, Skin.Metal, 0.2, 0.1, ox + k, h + tall + 0.05, oz + k * 0.4, 10, 0.05);
    }
  } else if (r < 0.18 && district !== 'metro' && district !== 'base') {
    // Komín s hrncami.
    const brick = district === 'city' ? 0x8c5a4c : 0x8a8c8c;
    shell.box(brick, Skin.Brick, 0.9, 1, 0.5, X, h, Z);
    shell.box(0x86827c, Skin.Concrete, 1.04, 0.1, 0.64, X, h + 1, Z);
    for (const k of [-0.26, 0, 0.26]) {
      shell.tube(0x9a6450, Skin.Plain, 0.1, 0.26, X + k, h + 1.1, Z, 9, 0.08);
      shell.tube(0x060606, Skin.Plain, 0.06, 0.012, X + k, h + 1.355, Z, 7);
    }
  } else if (r < 0.225 && district !== 'metro') {
    // Svetlík; sem-tam pod ním ešte niekto svieti.
    const on = n(210) < 0.14;
    shell.box(0x74767a, Skin.Metal, 1.5, 0.2, 1.1, X, h, Z);
    const ridge = h + 0.5;
    const glass = 0x34424e;
    const g = (i: number, k: number, j: number): Vec => [
      X + i * 0.68,
      k ? ridge : h + 0.2,
      Z + j * 0.48,
    ];
    shell.quad(glass, Skin.Glass, [g(-1, 0, 1), g(1, 0, 1), g(0.8, 1, 0), g(-0.8, 1, 0)]);
    shell.quad(glass, Skin.Glass, [g(1, 0, -1), g(-1, 0, -1), g(-0.8, 1, 0), g(0.8, 1, 0)]);
    shell.quad(glass, Skin.Glass, [g(1, 0, 1), g(1, 0, -1), g(0.8, 1, 0), g(0.8, 1, 0)]);
    shell.quad(glass, Skin.Glass, [g(-1, 0, -1), g(-1, 0, 1), g(-0.8, 1, 0), g(-0.8, 1, 0)]);
    for (let k = -2; k <= 2; k++)
      shell.pipe(0x8a8c8c, Skin.Metal, 0.022, g(k * 0.45, 0, 1.02), g(k * 0.4, 1, 0), 4);
    if (on)
      lit.add(
        new THREE.PlaneGeometry(1.1, 0.36).rotateX(-Math.PI / 2 + 0.56),
        0x8a5c26,
        X,
        h + 0.37,
        Z + 0.25,
      );
  } else if (r < 0.26) {
    // Rozvod po streche na podložkách.
    const along = n(211) < 0.5;
    for (const k of [-0.16, 0.12]) {
      const p = (t: number): Vec => (along ? [X + t, h + 0.2, Z + k] : [X + k, h + 0.2, Z + t]);
      shell.pipe(k < 0 ? 0x7a6a5e : 0x6e7276, Skin.Metal, k < 0 ? 0.1 : 0.06, p(-1), p(1), 8);
    }
    for (const t of [-0.6, 0.6])
      shell.box(
        0x6a6864,
        Skin.Concrete,
        along ? 0.16 : 0.6,
        0.12,
        along ? 0.6 : 0.16,
        X + (along ? t : 0),
        h,
        Z + (along ? 0 : t),
      );
  } else if (r < 0.285 && h > 3 && district === 'city') {
    // Vodojem z dosiek.
    for (const i of [-0.5, 0.5])
      for (const j of [-0.5, 0.5])
        shell.pipe(
          0x4a4440,
          Skin.Metal,
          0.05,
          [X + i * 1.15, h, Z + j * 1.15],
          [X + i, h + 0.95, Z + j],
          5,
        );
    shell.tube(0x80624c, Skin.Wood, 0.8, 1.25, X, h + 0.9, Z, 12, 0.77);
    for (const y of [1.15, 1.75]) shell.tube(0x3c3a38, Skin.Metal, 0.815, 0.05, X, h + y, Z, 12);
    shell.tube(0x5c5048, Skin.Metal, 0.92, 0.5, X, h + 2.15, Z, 12, 0.03);
  } else if (r < 0.31 && district !== 'metro' && (district !== 'base' || r < 0.293)) {
    // Anténa s kotvami, na základni parabola.
    if (district === 'base') {
      shell.tube(0x6c706c, Skin.Metal, 0.08, 0.7, X, h, Z, 7);
      shell.pipe(
        0x74786e,
        Skin.Metal,
        0.12,
        [X, h + 0.75, Z],
        [X + 0.3, h + 1.1, Z + 0.35],
        16,
        0.72,
      );
      shell.pipe(0x4a4c4a, Skin.Metal, 0.02, [X, h + 0.75, Z], [X + 0.55, h + 1.45, Z + 0.62], 4);
    } else {
      shell.pipe(0x6e7072, Skin.Metal, 0.03, [X, h, Z], [X + 0.06, h + 2, Z], 5);
      for (const [y, w] of [
        [1.9, 0.3],
        [1.65, 0.45],
        [1.4, 0.55],
      ] as const)
        shell.pipe(0x7c7e80, Skin.Metal, 0.015, [X - w, h + y, Z], [X + w, h + y, Z], 4);
      for (const i of [-0.8, 0.8])
        shell.pipe(0x3a3a3a, Skin.Metal, 0.008, [X + i, h, Z + 0.5], [X, h + 1.3, Z], 3);
    }
  } else if (r < 0.335 && h > 3) {
    // Výlez na strechu.
    shell.box(shade(house.color, 0.95), house.skin, 1.3, 1.35, 1.2, X, h, Z);
    shell.box(0x5a5856, Skin.Felt, 1.46, 0.1, 1.36, X, h + 1.35, Z);
    shell.box(0x4c5254, Skin.Metal, 0.6, 1.05, 0.04, X, h, Z + 0.61);
  } else if (r < 0.4)
    for (const k of [0, 1, 2, 3])
      addRubble(
        shell,
        ox + (n(212 + k) - 0.5) * 1.2,
        h,
        oz + (n(216 + k) - 0.5) * 1.2,
        0.05 + n(220 + k) ** 2 * 0.2,
        n(224 + k),
      );
  else if (r < 0.44)
    for (const k of [0, 1, 2])
      shell.box(
        0x7e6650,
        Skin.Wood,
        1.4,
        0.05,
        0.17,
        ox,
        h + k * 0.05,
        oz + (k - 1) * 0.14,
        n(228 + k) * 1.2,
      );
}
