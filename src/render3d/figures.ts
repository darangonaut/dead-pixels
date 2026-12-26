import * as THREE from 'three';
import type { Pickup, ZombieKind } from '@/game/game';
import type { WeaponId } from '@/game/weapons';
import { GLOW, Kit, LIT, shade } from './kit';

/** Geometrie postavy; pozerá sa v smere +x, nohy sa hýbu okolo bedier. */
interface Shape {
  body: THREE.BufferGeometry;
  arms: THREE.BufferGeometry;
  leg: THREE.BufferGeometry;
  eyes: THREE.BufferGeometry;
  hip: number;
  gap: number;
  shoulder: number;
}

interface Look {
  skin: number;
  shirt: number;
  pants: number;
  hair: number;
  /** Šírka tela a výška postavy oproti chodcovi. */
  wide: number;
  tall: number;
}

const LOOKS: Record<ZombieKind, Look> = {
  walker: { skin: 0x8c9a78, shirt: 0x4a4652, pants: 0x2e3240, hair: 0x3a3228, wide: 1, tall: 1 },
  runner: { skin: 0xa09c80, shirt: 0x6a4038, pants: 0x2a2c38, hair: 0x5a2a20, wide: 0.82, tall: 1 },
  brute: { skin: 0x748468, shirt: 0x4a5a70, pants: 0x4a3a30, hair: 0x2a2a28, wide: 1.6, tall: 1.4 },
  exploder: {
    skin: 0xc0b048,
    shirt: 0x9a8a3a,
    pants: 0x4a4430,
    hair: 0x6a5a30,
    wide: 1.2,
    tall: 1,
  },
  spitter: {
    skin: 0x5fc070,
    shirt: 0x2f6a5c,
    pants: 0x283a40,
    hair: 0x1c3a30,
    wide: 0.85,
    tall: 1.12,
  },
  boss: { skin: 0x9aa070, shirt: 0xe4dccb, pants: 0x3a2a2a, hair: 0x1c1816, wide: 2.1, tall: 1.75 },
};

const shapes = new Map<ZombieKind, Shape>();

function shapeOf(kind: ZombieKind): Shape {
  const known = shapes.get(kind);
  if (known) return known;
  const { skin, shirt, pants, hair, wide: w, tall: t } = LOOKS[kind];
  const hip = 0.78 * t;
  const thin = Math.min(w, 1.15);
  const body = new Kit();
  // Zhrbené telo: driek, nad ním predklonený hrudník a hlava visiaca dopredu.
  body.box(shirt, 0.3 * w, 0.36 * t, 0.5 * w, 0, hip, 0);
  body.box(shirt, 0.38 * w, 0.5 * t, 0.72 * w, 0.1 * w, hip + 0.28 * t, 0, [0, 0, -0.35]);
  // Roztrhaná košeľa: obnažený bok s rebrami a zaschnutá krv.
  for (const i of [0, 1, 2])
    body.box(
      0xb8ad90,
      0.04,
      0.045 * t,
      0.26 * w,
      0.32 * w,
      hip + (0.3 + i * 0.1) * t,
      0.18 * w,
      [0, 0, -0.35],
    );
  body.box(0x5e0c12, 0.05, 0.4 * t, 0.3 * w, 0.31 * w, hip + 0.26 * t, -0.16 * w, [0, 0, -0.35]);
  const head = 0.34 * Math.sqrt(thin * t);
  const neck = hip + 0.7 * t;
  const front = 0.34 * w;
  body.box(skin, 0.22, 0.2 * t, 0.16 * thin, 0.24 * w, neck - 0.1 * t, 0, [0, 0, -0.7]);
  body.box(skin, head, head * 0.8, head * 0.86, front, neck + head * 0.25, 0, [0.16, 0, -0.12]);
  // Otvorená čeľusť a prázdne jamy okolo očí.
  body.box(
    shade(skin, 0.8),
    head * 0.7,
    head * 0.2,
    head * 0.6,
    front + head * 0.14,
    neck - head * 0.12,
    0,
    [0.16, 0, -0.35],
  );
  body.box(
    0x1a0508,
    head * 0.5,
    head * 0.3,
    head * 0.62,
    front + head * 0.27,
    neck + head * 0.08,
    0,
    [0.16, 0, 0],
  );
  for (const side of [-1, 1])
    body.box(
      0x120a0c,
      0.05,
      head * 0.28,
      head * 0.28,
      front + head * 0.5,
      neck + head * (0.62 - side * 0.03),
      side * head * 0.2,
      [0.16, 0, 0],
    );
  // Zvyšky vlasov v chumáčoch, medzi nimi holá lebka.
  body.box(
    hair,
    head * 0.45,
    head * 0.14,
    head * 0.4,
    front - head * 0.22,
    neck + head * 1,
    -head * 0.2,
    [0.16, 0.4, 0],
  );
  body.box(
    hair,
    head * 0.2,
    head * 0.5,
    head * 0.8,
    front - head * 0.5,
    neck + head * 0.45,
    0,
    [0.16, 0, 0],
  );
  body.box(
    0x5e0c12,
    head * 0.3,
    head * 0.05,
    head * 0.3,
    front + head * 0.2,
    neck + head * 1.03,
    head * 0.2,
    [0.16, 0.6, 0],
  );
  if (kind === 'exploder') {
    body.rock(skin, 0.68, 0.14, hip + 0.4, 0, 1);
    for (const [y, z] of [
      [0.72, 0.3],
      [0.35, -0.35],
      [0.8, -0.15],
      [0.45, 0.2],
    ] as const)
      body.rock(0x9a2c1c, 0.14, 0.62, hip + y - 0.1, z);
  }
  if (kind === 'spitter') body.rock(0x8fd83a, 0.15, front + 0.12, neck - 0.06, 0);
  if (kind === 'boss') {
    // Mäsiar: zakrvavená zástera a opasok.
    body.box(0xc9c0ae, 0.1, 1.7, 1.2, 0.66, hip - 0.5, 0);
    body.box(0x6a0e14, 0.12, 1.2, 0.8, 0.68, hip - 0.3, 0.1);
    body.box(0x3a241a, 1.02, 0.18, 1.4, 0.1, hip, 0);
  }
  // Dlhé ruky, každá inak: jedna siaha po hráčovi, druhá visí.
  const arms = new Kit();
  const reach = 0.86 * Math.sqrt(t) * (w > 1.3 ? 1.2 : 1);
  const limb = 0.095 * thin * (w > 1.3 ? 1.7 : 1);
  for (const side of [-1, 1]) {
    const droop = side > 0 ? -0.12 : -0.6;
    const [dx, dy] = [Math.cos(droop), Math.sin(droop)];
    const z = side * 0.4 * w;
    arms.box(
      shirt,
      reach * 0.5,
      limb * 1.25,
      limb * 1.25,
      0.1 * w + dx * reach * 0.25,
      dy * reach * 0.25 - limb / 2,
      z,
      [0, 0, droop],
    );
    arms.box(
      skin,
      reach * 0.55,
      limb,
      limb,
      0.1 * w + dx * reach * 0.72,
      dy * reach * 0.72 - limb / 2,
      z,
      [0, 0, droop],
    );
    // Prsty.
    for (const i of [-1, 0, 1])
      arms.box(
        shade(skin, 0.6),
        0.2,
        0.035,
        0.035,
        0.1 * w + dx * (reach + 0.08),
        dy * (reach + 0.08),
        z + i * 0.055,
        [0, i * 0.3, droop - 0.3],
      );
  }
  if (kind === 'boss') {
    arms.box(0x4a3020, 0.5, 0.12, 0.12, reach + 0.4, -0.2, 0.84);
    arms.box(0xa8b0bc, 0.8, 0.66, 0.06, reach + 1, -0.4, 0.84);
    arms.box(0x6a0e14, 0.7, 0.16, 0.08, reach + 1, -0.4, 0.84);
  }
  const leg = new Kit()
    .box(pants, 0.19 * w, hip * 0.6, 0.21 * w, 0, -hip * 0.6, 0)
    .box(kind === 'boss' ? pants : skin, 0.13 * w, hip * 0.45, 0.14 * w, -0.03, -hip, 0)
    .box(0x14120f, 0.32 * w, 0.1 * t, 0.2 * w, 0.06 * w, -hip, 0);
  const eyes = new Kit(true);
  for (const side of [-1, 1])
    eyes.box(
      kind === 'spitter' ? 0xa8ff60 : kind === 'boss' ? 0xff2010 : 0xff5a30,
      0.05,
      head * 0.15,
      head * 0.16,
      front + head * 0.54,
      neck + head * (0.7 - side * 0.03),
      side * head * 0.2,
    );
  const shape: Shape = {
    body: body.build(),
    arms: arms.build(),
    leg: leg.build(),
    eyes: eyes.build(),
    hip,
    gap: 0.15 * w,
    shoulder: hip + 0.6 * t,
  };
  shapes.set(kind, shape);
  return shape;
}

const tinted = (color: number) =>
  new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, color });
/** Stav zombie sa ukazuje farbou celej postavy. */
export const MOODS = {
  normal: LIT,
  hit: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  windup: tinted(0xff6a5a),
  stunned: tinted(0x9a9aff),
  hurt: tinted(0xffb0a0),
  blind: tinted(0xfff0a0),
  dead: tinted(0x9a9a9a),
};

/** Postava z častí: telo, ruky, dve nohy a oči, ktoré v tme svietia. */
export class Figure {
  readonly root = new THREE.Group();
  /** Naklonenie celého tela (pád, plazenie). */
  readonly tilt = new THREE.Group();
  readonly arms: THREE.Object3D;
  readonly legs: THREE.Mesh[];
  readonly eyes: THREE.Mesh | null;
  private readonly parts: THREE.Mesh[] = [];

  constructor(shape: Shape) {
    const part = (geometry: THREE.BufferGeometry, y: number, z = 0) => {
      const mesh = new THREE.Mesh(geometry, LIT);
      mesh.position.set(0, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      this.tilt.add(mesh);
      this.parts.push(mesh);
      return mesh;
    };
    part(shape.body, 0);
    this.arms = part(shape.arms, shape.shoulder);
    this.legs = [-1, 1].map((side) => part(shape.leg, shape.hip, side * shape.gap));
    this.eyes = new THREE.Mesh(shape.eyes, GLOW);
    this.tilt.add(this.eyes);
    this.root.add(this.tilt);
  }

  walk(step: number, swing = 0.6): void {
    const s = Math.sin(step * Math.PI) * swing;
    this.legs[0]!.rotation.z = s;
    this.legs[1]!.rotation.z = -s;
  }

  mood(material: THREE.Material): void {
    for (const part of this.parts) part.material = material;
  }
}

export const zombie = (kind: ZombieKind): Figure => new Figure(shapeOf(kind));

/** Zbraň v ruke, hlaveň v smere +x. */
function weaponKit(weapon: WeaponId): Kit {
  const kit = new Kit();
  switch (weapon) {
    case 'crowbar':
      kit.box(0xc23a34, 1.1, 0.1, 0.1, 0.5, 0, 0).box(0xc23a34, 0.1, 0.1, 0.3, 1.05, 0, 0.1);
      break;
    case 'pistol':
      kit
        .box(0x2a2e3a, 0.5, 0.16, 0.12, 0.35, 0.02, 0)
        .box(0x5a4030, 0.14, 0.2, 0.1, 0.16, -0.14, 0);
      break;
    case 'shotgun':
      kit
        .box(0x2a2e3a, 1.1, 0.12, 0.16, 0.6, 0.04, 0)
        .box(0x8a5a34, 0.4, 0.16, 0.18, 0.55, -0.06, 0);
      kit.box(0x8a5a34, 0.5, 0.2, 0.14, -0.1, -0.06, 0);
      break;
    case 'smg':
      kit.box(0x2a2e3a, 0.8, 0.18, 0.16, 0.45, 0, 0).box(0x3a4054, 0.14, 0.4, 0.1, 0.4, -0.36, 0);
      break;
    case 'flamer':
      kit.tube(0x8b93a6, 0.1, 1.1, 0.6, -0.5, 0, 6, 0.14, [0, 0, -Math.PI / 2]);
      kit.box(0xe07a2e, 0.4, 0.28, 0.28, 0.1, -0.12, 0);
  }
  return kit;
}

/** Hrdina: tyrkysová bunda, batoh, baterka na pleci a zbraň, ktorú práve drží. */
export function hero(weapons: readonly WeaponId[]) {
  const hip = 0.76;
  const body = new Kit()
    .box(0x2c6f78, 0.38, 0.68, 0.66, 0.02, hip, 0)
    .box(0x22262e, 0.42, 0.34, 0.68, 0.02, hip + 0.2, 0)
    .box(0x1c1e26, 0.42, 0.1, 0.68, 0, hip - 0.02, 0)
    .box(0x6e4630, 0.26, 0.54, 0.5, -0.3, hip + 0.1, 0)
    .box(0xd8a888, 0.31, 0.32, 0.29, 0.08, hip + 0.72, 0)
    .box(0x3a2418, 0.36, 0.14, 0.34, 0.05, hip + 0.96, 0)
    .box(0x3a2418, 0.1, 0.24, 0.32, -0.1, hip + 0.8, 0);
  const arms = new Kit();
  for (const side of [-1, 1]) {
    arms.box(0x267c84, 0.5, 0.17, 0.17, 0.22, -0.1, side * 0.36, [0, side * 0.45, 0]);
    arms.box(0xe8b48c, 0.2, 0.16, 0.16, 0.5, -0.08, side * 0.2);
  }
  const shape: Shape = {
    body: body.build(),
    arms: arms.build(),
    leg: new Kit()
      .box(0x343c54, 0.22, hip, 0.24, 0, -hip, 0)
      .box(0x20222c, 0.4, 0.14, 0.3, 0.06, -hip, 0)
      .build(),
    eyes: new Kit(true).box(0xfff4d0, 0.08, 0.12, 0.12, 0.3, hip + 0.56, 0.34).build(),
    hip,
    gap: 0.2,
    shoulder: hip + 0.56,
  };
  const figure = new Figure(shape);
  const guns = new Map<WeaponId, THREE.Mesh>();
  for (const id of weapons) {
    const mesh = weaponKit(id).mesh();
    mesh.position.x = 0.5;
    figure.arms.add(mesh);
    guns.set(id, mesh);
  }
  return { figure, guns };
}

/** Veci na zemi. */
export function pickup(kind: Pickup['kind'], weapon?: WeaponId): THREE.Mesh {
  const kit = new Kit(true);
  switch (kind) {
    case 'health':
      kit
        .box(0xf4f6fa, 0.9, 0.6, 0.7)
        .box(0xe03a3a, 0.5, 0.05, 0.16, 0, 0.6, 0)
        .box(0xe03a3a, 0.16, 0.05, 0.5, 0, 0.6, 0);
      break;
    case 'ammo':
      kit.box(0x5f7a3e, 0.8, 0.5, 0.5);
      for (const i of [-0.24, 0, 0.24]) kit.tube(0xe0b040, 0.09, 0.4, i, 0.46, 0, 6, 0.04);
      break;
    case 'cash':
      kit
        .box(0x4fae5a, 0.8, 0.16, 0.45)
        .box(0x6fcf78, 0.7, 0.14, 0.42, 0.05, 0.16, 0.03)
        .box(0xf0e8c8, 0.16, 0.34, 0.48);
      break;
    case 'grenade':
      kit.rock(0x4f7a45, 0.32, 0, 0.32, 0, 1).box(0xc8ccd6, 0.16, 0.2, 0.16, 0, 0.6, 0);
      break;
    case 'battery':
      kit
        .tube(0x2f66b0, 0.24, 0.6, 0, 0, 0, 8)
        .tube(0xe0b72e, 0.25, 0.24, 0, 0.6, 0, 8)
        .tube(0xcdd6e2, 0.1, 0.1, 0, 0.84, 0, 6);
      break;
    case 'weapon': {
      const mesh = weaponKit(weapon ?? 'pistol').mesh();
      mesh.scale.setScalar(1.3);
      return mesh;
    }
  }
  return kit.mesh();
}

export function helicopter() {
  const kit = new Kit();
  const olive = 0x7c8a4a;
  kit.rock(olive, 1.35, 0, 1.6, 0, 1);
  kit.box(olive, 2.2, 1.3, 1.7, -0.3, 1, 0);
  kit.box(0x274060, 0.9, 0.8, 1.4, 1, 1.4, 0);
  kit.box(shade(olive, 0.85), 3.4, 0.36, 0.36, -2.8, 1.8, 0);
  kit.box(shade(olive, 0.7), 0.5, 1.1, 0.14, -4.3, 1.8, 0);
  kit.tube(0x3a4054, 0.12, 0.5, -0.2, 2.7, 0, 6);
  for (const z of [-0.9, 0.9]) {
    kit.box(0x3a4054, 3, 0.1, 0.14, 0, 0.1, z);
    for (const x of [-0.7, 0.7]) kit.box(0x3a4054, 0.1, 1, 0.1, x, 0.1, z * 0.9);
  }
  const rotor = new Kit().box(0x2a2e3a, 7.4, 0.06, 0.3).box(0x2a2e3a, 0.3, 0.06, 7.4).mesh();
  rotor.position.set(-0.2, 3.2, 0);
  const group = new THREE.Group();
  group.add(kit.mesh(), rotor);
  return { group, rotor };
}

/** Preživší, ktorý máva z okraja strechy. */
export function survivor() {
  const group = new THREE.Group();
  group.add(
    new Kit()
      .box(0xf0a030, 0.5, 0.7, 0.7)
      .box(0xe8b48c, 0.4, 0.4, 0.4, 0, 0.72, 0)
      .box(0x7a4a2a, 0.46, 0.16, 0.46, 0, 1.08, 0)
      .mesh(),
  );
  const arm = new Kit()
    .box(0xf0a030, 0.18, 0.7, 0.18)
    .box(0xe8b48c, 0.18, 0.18, 0.18, 0, 0.7, 0)
    .mesh();
  arm.position.set(0, 0.6, 0.4);
  group.add(arm);
  return { group, arm };
}
