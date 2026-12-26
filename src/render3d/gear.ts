import * as THREE from 'three';
import type { Pickup } from '@/game/game';
import type { ShopItemId } from '@/game/shop';
import type { WeaponId } from '@/game/weapons';
import { GLOW, Kit } from './kit';
import { limb } from './shapes';

/** Kov a plast: na rozdiel od tiel sa na svetle zaleskne. */
export const STEEL = new THREE.MeshPhongMaterial({
  vertexColors: true,
  specular: 0x6a6a70,
  shininess: 38,
});

const [METAL, DARK, WOOD, BRASS, RED] = [0x34373d, 0x17181b, 0x4d2f1b, 0xb08a3c, 0x7c1a16];

/** Bočný obrys so skosenými hranami, hrúbka `d` je naprieč. */
export function side(points: readonly (readonly [number, number])[], d: number, bevel = 0.004) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: d,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: 6,
  });
  return g.translate(0, 0, -d / 2);
}
/** Valec pozdĺž hlavne. */
const rod = (r: number, from: number, to: number, end = r, sides = 14) =>
  new THREE.CylinderGeometry(end, r, to - from, sides)
    .rotateZ(-Math.PI / 2)
    .translate((from + to) / 2, 0, 0);
const guard = (r = 0.02) => new THREE.TorusGeometry(r, 0.0035, 6, 16);
const GRIP = [
  [-0.03, 0.005],
  [0.028, 0.005],
  [0.012, -0.11],
  [-0.05, -0.105],
] as const;

/** Zbraň v skutočných mierach: počiatok je v dlani, hlaveň mieri v smere +x. */
function weaponKit(weapon: WeaponId): Kit {
  const kit = new Kit(true);
  switch (weapon) {
    case 'crowbar': {
      const path = new THREE.CatmullRomCurve3(
        [
          [-0.2, -0.03],
          [-0.15, 0],
          [0.36, 0],
          [0.43, 0.012],
          [0.465, 0.05],
          [0.45, 0.095],
          [0.41, 0.11],
        ].map(([x, y]) => new THREE.Vector3(x, y, 0)),
      );
      kit.add(new THREE.TubeGeometry(path, 40, 0.0115, 7), RED);
      // Odretá farba tam, kde sa ním páči.
      kit.add(new THREE.ConeGeometry(0.014, 0.05, 5).rotateZ(1.25), 0x8a8d92, 0.392, 0.115, 0);
      kit.add(new THREE.ConeGeometry(0.014, 0.05, 5).rotateZ(2.2), 0x8a8d92, -0.215, -0.045, 0);
      break;
    }
    case 'pistol':
      kit
        .add(
          side(
            [
              [-0.038, 0.02],
              [0.165, 0.02],
              [0.165, 0.05],
              [0.158, 0.056],
              [-0.038, 0.056],
            ],
            0.02,
          ),
          METAL,
        )
        .add(
          side(
            [
              [-0.034, 0.002],
              [0.15, 0.006],
              [0.15, 0.02],
              [-0.034, 0.02],
            ],
            0.019,
          ),
          DARK,
        )
        .add(side(GRIP, 0.022), DARK)
        .add(guard(), DARK, 0.05, -0.012, 0)
        .add(rod(0.0085, 0.16, 0.176), 0x0a0a0c, 0, 0.038, 0)
        .box(0x0c0c0e, 0.012, 0.007, 0.006, 0.148, 0.058, 0)
        .box(0x0c0c0e, 0.012, 0.008, 0.016, -0.028, 0.058, 0);
      for (const x of [-0.022, -0.012, -0.002])
        kit.box(0x202226, 0.004, 0.026, 0.0295, x, 0.026, 0);
      break;
    case 'shotgun':
      kit
        .add(
          side(
            [
              [-0.07, -0.004],
              [0.15, -0.004],
              [0.165, 0.012],
              [0.165, 0.05],
              [-0.045, 0.055],
            ],
            0.032,
          ),
          METAL,
        )
        .add(rod(0.0125, 0.15, 0.66), METAL, 0, 0.038, 0)
        .add(rod(0.0085, 0.655, 0.664), 0x060607, 0, 0.038, 0)
        .add(rod(0.0125, 0.15, 0.54), 0x26282c, 0, 0.01, 0)
        .add(rod(0.023, 0.17, 0.33), WOOD, 0, 0.012, 0)
        .add(
          side(
            [
              [-0.055, 0.046],
              [-0.055, 0],
              [-0.1, -0.05],
              [-0.13, -0.05],
              [-0.16, -0.028],
              [-0.28, -0.066],
              [-0.285, 0.034],
              [-0.14, 0.03],
            ],
            0.026,
            0.007,
          ),
          WOOD,
        )
        .add(
          side(
            [
              [-0.285, -0.07],
              [-0.302, -0.068],
              [-0.305, 0.036],
              [-0.285, 0.036],
            ],
            0.032,
          ),
          DARK,
        )
        .add(guard(0.022), DARK, -0.012, -0.022, 0)
        .rock(BRASS, 0.006, 0.65, 0.054, 0, 1)
        .box(0x0c0c0e, 0.07, 0.02, 0.041, 0.07, 0.024, 0);
      for (let x = 0.185; x < 0.32; x += 0.022)
        kit.add(rod(0.0245, x, x + 0.006), 0x2e1a0e, 0, 0.012, 0);
      break;
    case 'smg':
      kit
        .add(
          side(
            [
              [-0.15, 0.006],
              [0.12, 0.004],
              [0.15, 0.016],
              [0.15, 0.056],
              [0.13, 0.064],
              [-0.15, 0.06],
            ],
            0.032,
          ),
          DARK,
        )
        .add(
          side(
            [
              [0.14, 0.004],
              [0.28, 0.012],
              [0.28, 0.05],
              [0.14, 0.054],
            ],
            0.036,
            0.006,
          ),
          0x24262a,
        )
        .add(rod(0.0095, 0.28, 0.39), METAL, 0, 0.034, 0)
        .add(rod(0.014, 0.37, 0.42), METAL, 0, 0.034, 0)
        .add(guard(0.018), METAL, 0.3, 0.066, 0, [0, Math.PI / 2, 0])
        .add(side(GRIP, 0.024), DARK)
        .add(guard(), DARK, 0.05, -0.014, 0)
        // Zahnutý zásobník.
        .add(
          side(
            [
              [0.088, 0.004],
              [0.128, 0.004],
              [0.136, -0.07],
              [0.162, -0.16],
              [0.124, -0.172],
              [0.098, -0.08],
            ],
            0.018,
          ),
          METAL,
        )
        .add(rod(0.006, -0.28, -0.14), METAL, 0, 0.05, 0.012)
        .add(rod(0.006, -0.28, -0.14), METAL, 0, 0.05, -0.012)
        .add(
          side(
            [
              [-0.295, -0.04],
              [-0.28, -0.04],
              [-0.272, 0.062],
              [-0.292, 0.062],
            ],
            0.03,
          ),
          DARK,
        )
        .add(rod(0.012, -0.12, -0.09), METAL, 0, 0.076, 0);
      break;
    case 'flamer': {
      kit
        .add(rod(0.026, -0.2, 0.3), 0x3d4238, 0, 0.03, 0)
        .add(rod(0.017, 0.3, 0.54), METAL, 0, 0.03, 0)
        .add(rod(0.02, 0.53, 0.62, 0.032), 0x1c1714, 0, 0.03, 0)
        .add(rod(0.006, 0.26, 0.6), BRASS, 0, 0.066, 0)
        .add(
          new THREE.CapsuleGeometry(0.052, 0.2, 6, 16).rotateZ(Math.PI / 2),
          0x8a3516,
          0.17,
          -0.075,
          0,
        )
        .add(rod(0.0535, 0.12, 0.135), DARK, 0, -0.075, 0)
        .add(rod(0.0535, 0.21, 0.225), DARK, 0, -0.075, 0)
        .add(side(GRIP, 0.024), DARK, -0.02, 0, 0)
        .add(guard(), DARK, 0.03, -0.014, 0)
        .add(
          side(
            [
              [-0.2, 0.05],
              [-0.2, 0.01],
              [-0.28, -0.05],
              [-0.295, -0.05],
              [-0.295, 0.05],
            ],
            0.022,
          ),
          DARK,
        );
      const hose = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.02, -0.075, 0),
        new THREE.Vector3(-0.05, -0.09, 0.04),
        new THREE.Vector3(-0.12, -0.03, 0.05),
        new THREE.Vector3(-0.13, 0.03, 0.02),
      ]);
      kit.add(new THREE.TubeGeometry(hose, 16, 0.009, 7), 0x0d0d0f);
    }
  }
  return kit;
}

export const weapon = (id: WeaponId): THREE.Mesh => weaponKit(id).mesh(STEEL);

/** Náboj postavený na dne. */
function round(kit: Kit, x: number, z: number, r: number, h: number, tip: number, y = 0) {
  kit.tube(BRASS, r, h, x, y, z, 12);
  kit.add(new THREE.SphereGeometry(r * 0.92, 10, 8).scale(1, 1.7, 1), tip, x, y + h, z);
}
const canvasBag = 0x4a4f38;

/** Predmety v obchode aj na zemi, asi v jednotkovej veľkosti. */
function itemKit(id: string): Kit {
  const kit = new Kit(true);
  switch (id) {
    case 'health':
      // Plátená lekárnička s popruhom.
      kit
        .add(
          side(
            [
              [-0.4, 0.03],
              [0.4, 0.03],
              [0.42, 0.42],
              [0.36, 0.52],
              [-0.36, 0.52],
              [-0.42, 0.42],
            ],
            0.42,
            0.04,
          ),
          0xb9b4a4,
        )
        .add(
          side(
            [
              [-0.36, 0.5],
              [0.36, 0.5],
              [0.3, 0.56],
              [-0.3, 0.56],
            ],
            0.46,
            0.02,
          ),
          0xa19c8c,
        )
        .add(new THREE.TorusGeometry(0.13, 0.022, 6, 14, Math.PI), 0x35332c, 0, 0.56, 0);
      for (const z of [-0.262, 0.262])
        kit.box(0xa81820, 0.3, 0.1, 0.012, 0, 0.23, z).box(0xa81820, 0.1, 0.3, 0.012, 0, 0.13, z);
      kit
        .box(0xa81820, 0.32, 0.012, 0.11, 0, 0.576, 0)
        .box(0xa81820, 0.11, 0.012, 0.32, 0, 0.577, 0);
      break;
    case 'ammo':
      // Otvorená muničná debnička.
      kit
        .add(
          side(
            [
              [-0.4, 0],
              [0.4, 0],
              [0.4, 0.36],
              [-0.4, 0.36],
            ],
            0.4,
            0.02,
          ),
          canvasBag,
        )
        .box(0x14150f, 0.74, 0.02, 0.36, 0, 0.375, 0)
        .box(0x3b3f2c, 0.84, 0.05, 0.03, 0, 0.3, 0.215)
        .add(
          side(
            [
              [-0.4, 0],
              [0.4, 0],
              [0.4, 0.4],
              [-0.4, 0.4],
            ],
            0.03,
            0.012,
          ),
          canvasBag,
          0,
          0.38,
          -0.25,
          [-0.35, 0, 0],
        );
      for (let x = -0.3; x <= 0.31; x += 0.12)
        for (const z of [-0.1, 0.06]) round(kit, x, z, 0.042, 0.2, 0x8a4a2a, 0.3);
      break;
    case 'cash':
      kit
        .add(
          side(
            [
              [-0.36, 0],
              [0.36, 0],
              [0.36, 0.12],
              [-0.36, 0.12],
            ],
            0.32,
            0.01,
          ),
          0x5f7a5c,
        )
        .add(
          side(
            [
              [-0.36, 0],
              [0.36, 0],
              [0.36, 0.1],
              [-0.36, 0.1],
            ],
            0.32,
            0.01,
          ),
          0x6d8a68,
          0.05,
          0.13,
          0.02,
          [0, 0.22, 0],
        )
        .box(0xb0a684, 0.12, 0.14, 0.35, 0, 0, 0)
        .box(0xb0a684, 0.12, 0.125, 0.35, 0.05, 0.125, 0.02, [0, 0.22, 0]);
      break;
    case 'grenade': {
      kit.add(new THREE.SphereGeometry(0.27, 14, 12).scale(1, 1.25, 1), 0x3c4a2c, 0, 0.34, 0);
      for (let i = -2; i <= 2; i++) {
        const y = i * 0.115;
        kit.add(
          new THREE.TorusGeometry(
            0.272 * Math.sqrt(Math.max(0.05, 1 - (y / 0.34) ** 2)),
            0.013,
            5,
            18,
          ).rotateX(Math.PI / 2),
          0x1d2415,
          0,
          0.34 + y,
          0,
        );
      }
      for (let i = 0; i < 4; i++)
        kit.add(
          new THREE.TorusGeometry(0.272, 0.012, 5, 22).scale(1, 1.25, 1).rotateY((i * Math.PI) / 4),
          0x1d2415,
          0,
          0.34,
          0,
        );
      kit
        .tube(METAL, 0.085, 0.13, 0, 0.64, 0, 10)
        .add(
          side(
            [
              [0, 0.76],
              [0.13, 0.78],
              [0.34, 0.5],
              [0.33, 0.24],
              [0.29, 0.24],
              [0.29, 0.5],
              [0.12, 0.72],
              [0, 0.71],
            ],
            0.07,
            0.008,
          ),
          0x6d7076,
        )
        .add(new THREE.TorusGeometry(0.1, 0.014, 6, 16), 0xb0b3b8, -0.16, 0.74, 0);
      break;
    }
    case 'battery':
      for (const x of [-0.17, 0.17]) {
        kit
          .tube(0x15171b, 0.15, 0.42, x, 0, 0, 18)
          .tube(0xa9812e, 0.15, 0.17, x, 0.42, 0, 18)
          .tube(0x9a9da2, 0.055, 0.05, x, 0.59, 0, 12);
      }
      kit.box(0x8f1c1c, 0.62, 0.07, 0.31, 0, 0.16, 0);
      break;
    case 'ammo:shotgun':
      for (const [x, z] of [
        [-0.22, 0.05],
        [0, -0.06],
        [0.22, 0.07],
      ] as const)
        kit
          .tube(BRASS, 0.095, 0.15, x, 0, z, 16)
          .tube(0x8d1d18, 0.088, 0.38, x, 0.15, z, 16)
          .tube(0x6a1310, 0.07, 0.015, x, 0.53, z, 10);
      kit
        .add(rod(0.088, -0.25, 0.13), 0x8d1d18, 0, 0.09, 0.3)
        .add(rod(0.095, -0.4, -0.25), BRASS, 0, 0.09, 0.3);
      break;
    case 'ammo:smg':
      kit.add(
        side(
          [
            [-0.16, 0.56],
            [0.14, 0.62],
            [0.2, 0.2],
            [0.36, -0.2],
            [0.08, -0.32],
            [-0.12, 0.14],
          ],
          0.08,
          0.04,
        ),
        0x3a3d43,
        -0.08,
        0.3,
        0,
      );
      round(kit, 0.42, 0.1, 0.05, 0.2, 0x8a4a2a);
      round(kit, 0.42, -0.12, 0.05, 0.2, 0x8a4a2a);
      break;
    case 'ammo:flamer':
      kit
        .add(
          side(
            [
              [-0.32, 0],
              [0.32, 0],
              [0.32, 0.55],
              [0.16, 0.7],
              [-0.32, 0.7],
            ],
            0.16,
            0.07,
          ),
          0x7a2a14,
        )
        .add(new THREE.TorusGeometry(0.14, 0.028, 6, 14, Math.PI), 0x4a180b, -0.1, 0.71, 0)
        .tube(DARK, 0.065, 0.14, 0.28, 0.6, 0, 12, 0.055, [0, 0, -0.75])
        .box(0xb9a040, 0.26, 0.2, 0.012, 0, 0.24, 0.155);
      break;
    case 'up:damage':
      for (const x of [-0.26, 0, 0.26]) round(kit, x, 0, 0.095, 0.42, 0x9a5230);
      break;
    case 'up:flashlight':
      kit
        .add(rod(0.09, -0.42, 0.22), 0x25272b, 0, 0.3, 0)
        .add(rod(0.09, 0.22, 0.36, 0.17), 0x25272b, 0, 0.3, 0)
        .add(rod(0.17, 0.36, 0.44), 0x1a1b1e, 0, 0.3, 0)
        .add(rod(0.145, 0.42, 0.446), 0xffefb8, 0, 0.3, 0)
        .box(0x7a1814, 0.1, 0.03, 0.05, 0.05, 0.385, 0);
      for (let x = -0.36; x < 0; x += 0.06) kit.add(rod(0.095, x, x + 0.025), 0x121315, 0, 0.3, 0);
      break;
    case 'up:health':
      // Nepriestrelná vesta.
      kit
        .add(
          side(
            [
              [-0.34, 0],
              [0.34, 0],
              [0.36, 0.44],
              [0.26, 0.56],
              [0.24, 0.8],
              [0.12, 0.8],
              [0.09, 0.62],
              [-0.09, 0.62],
              [-0.12, 0.8],
              [-0.24, 0.8],
              [-0.26, 0.56],
              [-0.36, 0.44],
            ],
            0.09,
            0.07,
          ),
          0x2b2f2a,
        )
        .box(0x3a3f36, 0.46, 0.24, 0.05, 0, 0.32, 0.13);
      for (const x of [-0.2, 0, 0.2]) kit.box(0x434839, 0.16, 0.2, 0.09, x, 0.05, 0.14);
      break;
    case 'up:speed':
      // Vysoké topánky.
      for (const z of [-0.17, 0.17]) {
        const x = z > 0 ? 0.05 : -0.08;
        const sole = new THREE.Shape().setFromPoints(
          new THREE.SplineCurve(
            [
              [-0.27, 0],
              [-0.21, 0.1],
              [-0.02, 0.085],
              [0.2, 0.13],
              [0.38, 0.07],
              [0.4, -0.04],
              [0.22, -0.125],
              [-0.02, -0.09],
              [-0.21, -0.1],
              [-0.27, 0],
            ].map(([a, b]) => new THREE.Vector2(a, b)),
          ).getPoints(36),
        );
        kit
          .add(
            new THREE.ExtrudeGeometry(sole, {
              depth: 0.05,
              bevelSize: 0.012,
              bevelThickness: 0.012,
              bevelSegments: 2,
            }).rotateX(-Math.PI / 2),
            0x0d0c0b,
            x,
            0.012,
            z,
          )
          // Priehlavok, zvršok nad členkom a mäkký lem.
          .add(
            limb(
              [
                [-0.27, 0.13, 0],
                [-0.22, 0.15, 0],
                [-0.08, 0.17, 0],
                [0.08, 0.17, 0],
                [0.24, 0.14, 0],
                [0.35, 0.12, 0],
                [0.4, 0.1, 0],
              ],
              [0.03, 0.09, 0.115, 0.125, 0.12, 0.085, 0.02],
              16,
            ),
            0x3d2c1e,
            x,
            0,
            z,
          )
          .add(
            limb(
              [
                [0.0, 0.1, 0],
                [-0.05, 0.25, 0],
                [-0.09, 0.4, 0],
                [-0.09, 0.56, 0],
                [-0.08, 0.68, 0],
              ],
              [0.13, 0.14, 0.125, 0.135, 0.145],
              16,
            ),
            0x33251a,
            x,
            0,
            z,
          )
          .add(
            new THREE.TorusGeometry(0.135, 0.028, 8, 18).rotateX(Math.PI / 2),
            0x241910,
            x - 0.08,
            0.68,
            z,
          )
          .add(
            new THREE.CircleGeometry(0.12, 16).rotateX(-Math.PI / 2),
            0x070605,
            x - 0.08,
            0.7,
            z,
          );
        for (let i = 0; i < 5; i++)
          kit.add(
            new THREE.CapsuleGeometry(0.011, 0.11, 3, 6).rotateX(
              Math.PI / 2 + (i % 2 ? 0.25 : -0.25),
            ),
            0x8f8468,
            x + (i === 0 ? 0.13 : 0.075 - i * 0.012),
            0.29 + i * 0.075,
            z,
          );
      }
  }
  return kit;
}

/** Veci na zemi, trochu nadsadené, aby sa v tme nestratili. */
export function pickup(kind: Pickup['kind'], held?: WeaponId): THREE.Mesh {
  const mesh = kind === 'weapon' ? weapon(held ?? 'pistol') : itemKit(kind).mesh(STEEL);
  mesh.scale.setScalar(kind === 'weapon' ? 1.9 : 0.72);
  return mesh;
}

/** Model na ikonu v obchode. */
export function goods(id: ShopItemId): THREE.Mesh {
  const [kind, what] = id.split(':') as [string, WeaponId];
  if (kind === 'weapon') return weapon(what);
  return itemKit(id === 'grenades' ? 'grenade' : id === 'batteries' ? 'battery' : id).mesh(STEEL);
}

/** Baterka na popruhu batoha. */
export const shoulderLamp = (): THREE.Mesh =>
  new Kit(true)
    .add(rod(0.022, -0.09, 0.05), 0x1b1c1f)
    .add(rod(0.022, 0.05, 0.085, 0.034), 0x26282c)
    .mesh(STEEL);
export const lens = (): THREE.Mesh =>
  new Kit(true).add(rod(0.03, 0.084, 0.09), 0xfff4d0).mesh(GLOW, false);
