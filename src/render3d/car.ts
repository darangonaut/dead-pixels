import * as THREE from 'three';
import { side } from './gear';
import { type Kit, shade } from './kit';

export interface CarLook {
  color: number;
  burnt?: boolean;
  ambulance?: boolean;
}

/** Vrak auta, stred v [x, z], predok mieri v smere +x otočenom o `turn`. `lit` svieti aj v tme. */
export function addCar(kit: Kit, lit: Kit, look: CarLook, x: number, z: number, turn = 0): void {
  const { color, burnt, ambulance } = look;
  const place = (target: Kit, g: THREE.BufferGeometry, tint: number, lx = 0, y = 0, lz = 0) =>
    target.add(g.translate(lx, y, lz), tint, x, 0, z, [0, turn, 0]);
  const glass = burnt ? 0x050506 : 0x10161e;
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  if (ambulance) {
    place(
      kit,
      side(
        [
          [-1.78, 0.32],
          [1.72, 0.32],
          [1.78, 0.75],
          [1.62, 0.95],
          [1.05, 1.08],
          [0.72, 1.72],
          [0.55, 1.95],
          [-1.7, 1.98],
          [-1.78, 1.85],
        ],
        1.5,
        0.05,
      ),
      color,
    );
    place(
      kit,
      side(
        [
          [0.98, 1.1],
          [0.7, 1.66],
          [0.35, 1.66],
          [0.35, 1.1],
        ],
        1.56,
        0.03,
      ),
      glass,
    );
    place(kit, box(2.1, 0.16, 1.63), 0xa3242a, -0.62, 1.02);
    place(kit, box(0.3, 0.1, 1.2), 0x1a1c20, 0.35, 2.05);
    for (const s of [-0.42, 0.42]) place(lit, box(0.2, 0.13, 0.36), 0x2f7fe0, 0.35, 2.16, s);
  } else {
    // Karoséria, užšia kabína so sklom a strecha.
    place(
      kit,
      side(
        [
          [-1.75, 0.34],
          [-1.3, 0.28],
          [1.4, 0.28],
          [1.76, 0.36],
          [1.78, 0.62],
          [1.6, 0.78],
          [0.85, 0.9],
          [-1.15, 0.94],
          [-1.7, 0.86],
          [-1.8, 0.6],
        ],
        1.48,
        0.06,
      ),
      color,
    );
    place(
      kit,
      side(
        [
          [-1.32, 0.92],
          [0.9, 0.88],
          [0.32, 1.36],
          [-0.78, 1.38],
        ],
        1.28,
        0.05,
      ),
      glass,
    );
    place(
      kit,
      side(
        [
          [-0.78, 1.36],
          [0.32, 1.34],
          [0.22, 1.43],
          [-0.68, 1.45],
        ],
        1.2,
        0.05,
      ),
      shade(color, burnt ? 0.8 : 1.05),
    );
    for (const s of [-0.67, 0.67]) place(kit, box(0.07, 0.5, 0.05), color, -0.22, 1.15, s);
  }
  for (const wx of [-1.12, 1.12])
    for (const s of [-0.72, 0.72]) {
      // Blatník, pneumatika a disk.
      place(
        kit,
        new THREE.CylinderGeometry(0.4, 0.4, 0.2, 18).rotateX(Math.PI / 2),
        0x08080a,
        wx,
        0.36,
        s * 1.01,
      );
      place(
        kit,
        new THREE.CylinderGeometry(0.32, 0.32, 0.24, 18).rotateX(Math.PI / 2),
        0x141416,
        wx,
        burnt ? 0.26 : 0.32,
        s * 1.04,
      );
      if (!burnt)
        place(
          kit,
          new THREE.CylinderGeometry(0.17, 0.17, 0.26, 10).rotateX(Math.PI / 2),
          0x5b5e63,
          wx,
          0.32,
          s * 1.05,
        );
    }
  place(kit, box(0.1, 0.12, 1.5), 0x17181b, 1.83, 0.42);
  place(kit, box(0.1, 0.12, 1.5), 0x17181b, -1.85, 0.42);
  for (const s of [-0.55, 0.55]) {
    place(kit, box(0.08, 0.12, 0.28), burnt ? 0x0a0a0b : 0x8d938f, 1.8, 0.64, s);
    place(kit, box(0.06, 0.12, 0.28), burnt ? 0x0a0a0b : 0x6a1010, -1.84, 0.7, s);
  }
}
