import * as THREE from 'three';
import { carBurnt, type CityMap } from '@/game/map';
import { addCar } from './car';
import { CELL, GLOW, Kit, LIT, shade, U } from './kit';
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

export function tree(kit: Kit, X: number, Z: number, n: number): void {
  kit.tube(0x5e4030, 0.18, 1.2, X, 0, Z, 5);
  const green = [0x3f7a48, 0x4c8a42, 0x2f6b50][Math.floor(n * 3)]!;
  kit.tube(green, 0.95, 1.2, X, 0.8, Z, 7, 0.4);
  kit.tube(shade(green, 1.15), 0.75, 1.3, X, 1.7, Z, 7, 0);
}

export function crate(
  { map: { district } }: Site,
  kit: Kit,
  X: number,
  Z: number,
  n: number,
): void {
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

export function bed({ map: { district } }: Site, kit: Kit, X: number, Z: number, n: number): void {
  const sheet = district === 'hospital' ? 0x6fb0d8 : 0x9a9a80;
  for (const i of [-0.6, 0.6])
    for (const j of [-0.8, 0.8]) kit.box(0x6a7284, 0.12, 0.5, 0.12, X + i, 0, Z + j);
  kit.box(0xe6ecf2, 1.4, 0.3, 1.8, X, 0.45, Z);
  kit.box(sheet, 1.46, 0.12, 1.1, X, 0.72, Z + 0.35);
  kit.box(0xffffff, 0.9, 0.16, 0.4, X, 0.75, Z - 0.6);
  if (n < 0.3) kit.box(0x8a1a22, 0.6, 0.02, 0.5, X, 0.84, Z + 0.3, [0, n * 9, 0]);
}

export function desk({ map: { district } }: Site, kit: Kit, lit: Kit, X: number, Z: number): void {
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

export function lampPost(kit: Kit, X: number, Z: number): void {
  kit.tube(0x2c3040, 0.24, 0.3, X, 0, Z, 6);
  kit.tube(0x3a4054, 0.09, 3.6, X, 0, Z, 5);
  kit.box(0x3a4054, 0.7, 0.14, 0.36, X, 3.6, Z);
}

export function pillar(kit: Kit, X: number, Z: number): void {
  kit.box(0x9aa0ae, 1.1, 2.5, 1.1, X, 0, Z);
  kit.box(0xd8a52e, 1.16, 0.4, 1.16, X, 0.5, Z);
}

/** Žiarovka lampy; vlastný materiál, lebo každá bliká sama. */
export function bulb(X: number, Z: number): THREE.Mesh {
  return new Kit(true)
    .box(0xffffff, 0.5, 0.1, 0.26, X, 3.5, Z)
    .mesh(new THREE.MeshBasicMaterial({ color: 0xffe2a0 }), false);
}

/** Mreža brány, stred v nule, pozdĺž osi x. */
export function gateKit(length: number): Kit {
  const kit = new Kit();
  for (let i = 0.2; i < length; i += 0.45) kit.tube(0x8b93a6, 0.07, 2.5, i - length / 2, 0, 0, 5);
  for (const y of [0.3, 1.3, 2.3]) kit.box(0x5a6274, length, 0.14, 0.18, 0, y, 0);
  kit.box(0xe0b72e, 1.1, 0.5, 0.24, 0, 1.55, 0);
  return kit;
}

export const barrelKit = () => {
  const kit = new Kit().tube(0xc8302c, 0.62, 1.4, 0, 0, 0, 9);
  for (const y of [0, 0.62, 1.3]) kit.tube(0x8e1f22, 0.67, 0.12, 0, y, 0, 9);
  kit.box(0xf0c030, 0.5, 0.42, 0.08, 0, 0.78, 0.6);
  kit.tube(0xf0c030, 0.34, 0.06, 0, 1.4, 0, 3);
  return kit;
};

export function helipad(map: CityMap, group: THREE.Group): void {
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
