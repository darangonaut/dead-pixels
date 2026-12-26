import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ZombieKind } from '@/game/game';
import type { WeaponId } from '@/game/weapons';
import { sculpt, type Blob, type Painter, type V3 } from './body';
import { lens, shoulderLamp, weapon } from './gear';
import { GLOW, Kit, LIT, shade } from './kit';

/** Poradie kostí; `ARMS` drží obe ruky naraz (a zbraň v nich). */
const [HIPS, SPINE, HEAD, ARMS] = [0, 1, 2, 3];
const ARM = [4, 6] as const;
const FORE = [5, 7] as const;
const THIGH = [8, 10] as const;
const SHIN = [9, 11] as const;
const PARENT = [-1, HIPS, SPINE, SPINE, ARMS, ARM[0], ARMS, ARM[1], HIPS, THIGH[0], HIPS, THIGH[1]];

/** Jedna ruka: lakeť a zápästie. */
type Pose = readonly [elbow: V3, wrist: V3];

/** Postava v základných mierach: asi 1,8 vysoká, pozerá sa v smere +x. */
interface Spec {
  tall: number;
  /** Hrúbka tela a končatín. */
  girth: number;
  /** Zhrbenie, 0 = vzpriamene. */
  hunch: number;
  arms: readonly [Pose, Pose];
  painter: Painter;
  rough: number;
  dead: boolean;
  eyes: number;
  extra?: (head: V3, chest: V3) => Blob[];
}

interface Shape {
  body: THREE.BufferGeometry;
  eyes: THREE.BufferGeometry;
  joints: THREE.Vector3[];
  tall: number;
  spec: Spec;
}

const SIDES = [-1, 1] as const;

/** Vymodeluje telo, hlavu a dlane zvlášť, lebo tvár a prsty potrebujú jemnejšiu mriežku. */
function model(spec: Spec): Shape {
  const { hunch: u, girth: g, dead } = spec;
  const wide = 0.35 + 0.65 * g;
  const limb = g ** 0.8;
  const chest: V3 = [0.03 + 0.1 * u, 1.3 - 0.03 * u, 0];
  const collar: V3 = [0.03 + 0.17 * u, 1.46 - 0.06 * u, 0];
  const head: V3 = [0.06 + 0.32 * u, 1.68 - 0.13 * u, 0];
  const across = (c: V3, half: number, z = 0): [V3, V3] => [
    [c[0], c[1], z - half * wide],
    [c[0], c[1], z + half * wide],
  ];
  const slab = (c: V3, half: number, r: number, bone: number, paint = 'shirt'): Blob => {
    const [a, b] = across(c, half);
    return { a, b, ra: r * g, rb: r * g, bone, paint, soft: 0.1 };
  };
  const body: Blob[] = [
    slab([0, 0.95, 0], 0.075, 0.115, HIPS, 'pants'),
    slab([0.01 + 0.03 * u, 1.1, 0], 0.06, dead ? 0.095 : 0.11, SPINE),
    slab(chest, 0.085, 0.13, SPINE),
    slab([collar[0] - 0.02, collar[1] - 0.05, 0], 0.13, 0.08, SPINE),
    {
      a: collar,
      b: [head[0] - 0.04, head[1] - 0.08, 0],
      ra: 0.075 * limb,
      rb: 0.055 * limb,
      bone: SPINE,
      paint: 'skin',
    },
  ];
  const hands: Blob[][] = [];
  const joints: THREE.Vector3[] = [];
  const joint = (bone: number, p: V3) => (joints[bone] = new THREE.Vector3(...p));
  joint(HIPS, [0, 0.95, 0]);
  joint(SPINE, [0, 1.03, 0]);
  joint(HEAD, collar);
  joint(ARMS, [collar[0] - 0.03, collar[1] - 0.06, 0]);
  SIDES.forEach((side, s) => {
    const [elbow, wrist] = spec.arms[s]!.map((p) => [p[0], p[1], side * p[2] * wide] as const);
    const shoulder: V3 = [collar[0] - 0.03, collar[1] - 0.06, side * 0.205 * wide];
    joint(ARM[s]!, shoulder);
    joint(FORE[s]!, elbow!);
    const mid = (a: V3, b: V3, t: number): V3 => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ];
    const r = (v: number) => v * limb;
    // Sval je hrubší v strede, pri kĺboch sa zužuje.
    body.push(
      {
        a: shoulder,
        b: mid(shoulder, elbow!, 0.4),
        ra: r(0.075),
        rb: r(0.062),
        bone: ARM[s]!,
        paint: 'sleeve',
        soft: 0.06,
      },
      {
        a: mid(shoulder, elbow!, 0.4),
        b: elbow!,
        ra: r(0.06),
        rb: r(0.043),
        bone: ARM[s]!,
        paint: 'cuff',
        soft: 0.03,
      },
      {
        a: elbow!,
        b: mid(elbow!, wrist!, 0.35),
        ra: r(0.043),
        rb: r(0.048),
        bone: FORE[s]!,
        paint: 'forearm',
        soft: 0.03,
      },
      {
        a: mid(elbow!, wrist!, 0.35),
        b: wrist!,
        ra: r(0.047),
        rb: r(0.028),
        bone: FORE[s]!,
        paint: 'forearm',
        soft: 0.03,
      },
    );
    // Dlaň pokračuje v smere predlaktia, prsty sú roztiahnuté a skrčené.
    const dir = new THREE.Vector3(...wrist!).sub(new THREE.Vector3(...elbow!)).normalize();
    const flat = new THREE.Vector3(0, 0, 1).addScaledVector(dir, -dir.z).normalize();
    const down = new THREE.Vector3().crossVectors(flat, dir).normalize();
    if (down.y > 0) down.negate();
    const at = (forward: number, sideways: number, drop: number): V3 => {
      const v = new THREE.Vector3(...wrist!)
        .addScaledVector(dir, r(forward))
        .addScaledVector(flat, r(sideways))
        .addScaledVector(down, r(drop));
      return [v.x, v.y, v.z];
    };
    const curl = dead ? 1 : 1.9;
    const hand = (a: V3, b: V3, ra: number, rb: number): Blob => ({
      a,
      b,
      ra: r(ra),
      rb: r(rb),
      bone: FORE[s]!,
      paint: 'hand',
      soft: 0.014,
    });
    hands.push([
      hand(at(-0.05, 0, 0), at(0.02, 0, 0), 0.029, 0.03),
      hand(at(0.03, -0.024, 0), at(0.06, 0.024, 0), 0.026, 0.026),
      ...[-0.042, -0.014, 0.014, 0.042].flatMap((z, i) => {
        const spread = dead ? 1.5 : 1;
        const long = 0.05 - Math.abs(i - 1.4) * 0.006;
        const knuckle = at(0.07, z, 0.004);
        const bend = at(0.07 + long, z * spread, 0.012 * curl);
        return [
          hand(knuckle, bend, 0.013, 0.011),
          hand(bend, at(0.07 + long * (dead ? 1.8 : 1.3), z * spread, 0.036 * curl), 0.011, 0.007),
        ];
      }),
      hand(at(0.01, -side * 0.03, 0), at(0.06, -side * 0.075, 0.03), 0.015, 0.01),
    ]);

    const hip: V3 = [0, 0.92, side * 0.095 * wide];
    const knee: V3 = [0.05, 0.5, side * 0.115 * wide];
    const ankle: V3 = [-0.03, 0.09, side * 0.12 * wide];
    joint(THIGH[s]!, hip);
    joint(SHIN[s]!, knee);
    body.push(
      { a: hip, b: knee, ra: r(0.098), rb: r(0.062), bone: THIGH[s]!, paint: 'pants', soft: 0.03 },
      {
        a: knee,
        b: [-0.005, 0.36, side * 0.12 * wide],
        ra: r(0.06),
        rb: r(0.063),
        bone: SHIN[s]!,
        paint: 'shin',
        soft: 0.03,
      },
      {
        a: [-0.005, 0.36, side * 0.12 * wide],
        b: ankle,
        ra: r(0.062),
        rb: r(0.04),
        bone: SHIN[s]!,
        paint: 'shin',
        soft: 0.03,
      },
      {
        a: [-0.05, 0.05, side * 0.12 * wide],
        b: [0.13, 0.035, side * 0.145 * wide],
        ra: r(0.05),
        rb: r(0.042),
        bone: SHIN[s]!,
        paint: 'shoe',
        soft: 0.03,
      },
    );
  });
  body.push(...(spec.extra?.(head, chest) ?? []));

  // Hlava: lebka, čelo, lícne kosti, nos a čeľusť, do nich očné jamy a ústa.
  const [hx, hy] = head;
  const drop = dead ? 0.045 : 0;
  const bit = (
    a: V3,
    b: V3,
    ra: number,
    rb: number,
    soft = 0.03,
    paint = 'skin',
    cut = false,
  ): Blob => ({
    a: [hx + a[0], hy + a[1], a[2]],
    b: [hx + b[0], hy + b[1], b[2]],
    ra,
    rb,
    bone: HEAD,
    paint,
    soft,
    cut,
  });
  const skull: Blob[] = [
    bit([-0.035, 0.03, 0], [0.025, 0.035, 0], 0.108, 0.1, 0.03, 'scalp'),
    bit([0.045, -0.035, -0.012], [0.045, -0.035, 0.012], 0.072, 0.072, 0.05),
    bit([0.095, 0.03, -0.045], [0.095, 0.03, 0.045], 0.026, 0.026, 0.03),
    ...SIDES.flatMap((z) => [
      bit([0.075, -0.03, z * 0.058], [0.02, -0.02, z * 0.085], 0.022, 0.018),
      bit([-0.02, -0.005, z * 0.105], [-0.03, 0.02, z * 0.112], 0.018, 0.02, 0.01),
      bit([-0.005, -0.06, z * 0.065], [0.06, -0.112 - drop, z * 0.03], 0.026, 0.024, 0.03, 'jaw'),
    ]),
    bit([0.105, 0.005, 0], [0.128, -0.035, 0], 0.011, 0.017, 0.015),
    bit([0.06, -0.116 - drop, -0.02], [0.06, -0.116 - drop, 0.02], 0.028, 0.028, 0.03, 'jaw'),
    bit([-0.04, -0.09, 0], [-0.05, -0.19, 0], 0.05, 0.05, 0.05),
  ];
  for (const z of SIDES) {
    if (dead)
      skull.push(
        bit(
          [0.118, 0.002, z * 0.042],
          [0.118, 0.002, z * 0.042],
          0.029,
          0.029,
          0.012,
          'socket',
          true,
        ),
      );
    if (dead)
      skull.push(
        bit([0.075, -0.078, z * 0.085], [0.03, -0.075, z * 0.1], 0.026, 0.02, 0.03, 'skin', true),
      );
  }
  if (dead)
    skull.push(
      bit([0.125, -0.092, -0.018], [0.125, -0.092, 0.018], 0.031, 0.031, 0.012, 'mouth', true),
    );

  const parts = [
    sculpt(body, 0.04, spec.painter, spec.rough),
    sculpt(skull, 0.019, spec.painter, spec.rough * 0.35),
    ...hands.map((one) => sculpt(one, 0.0155 * Math.max(1, limb), spec.painter)),
  ];
  const merged = mergeGeometries(parts);
  parts.forEach((one) => one.dispose());
  merged.scale(spec.tall, spec.tall, spec.tall);
  merged.boundingSphere = new THREE.Sphere(
    new THREE.Vector3(0.1, 0.95, 0).multiplyScalar(spec.tall),
    1.7 * spec.tall,
  );
  const eyes = new Kit(true);
  if (dead)
    for (const z of SIDES) eyes.rock(spec.eyes, 0.021, hx + 0.103, hy + 0.002, z * 0.042, 1);
  return {
    body: merged,
    eyes: spec.dead ? eyes.build().scale(spec.tall, spec.tall, spec.tall) : lens().geometry,
    joints: joints.map((p) => p.multiplyScalar(spec.tall)),
    tall: spec.tall,
    spec,
  };
}

interface Look {
  skin: number;
  shirt: number;
  pants: number;
  hair: number;
  girth: number;
  tall: number;
  hunch: number;
  /** Koľko z oblečenia je roztrhané. */
  torn: number;
}

const LOOKS: Record<ZombieKind, Look> = {
  walker: {
    skin: 0x858674,
    shirt: 0x3d4048,
    pants: 0x292c34,
    hair: 0x1c1713,
    girth: 1,
    tall: 1.04,
    hunch: 0.75,
    torn: 0.36,
  },
  runner: {
    skin: 0x9a8676,
    shirt: 0x54332c,
    pants: 0x23252c,
    hair: 0x24140e,
    girth: 0.86,
    tall: 1.02,
    hunch: 1.1,
    torn: 0.5,
  },
  brute: {
    skin: 0x70735f,
    shirt: 0x36424c,
    pants: 0x35291f,
    hair: 0x15130f,
    girth: 1.62,
    tall: 1.34,
    hunch: 0.9,
    torn: 0.44,
  },
  exploder: {
    skin: 0x968a52,
    shirt: 0x57502c,
    pants: 0x2c2a20,
    hair: 0x2c2414,
    girth: 1.12,
    tall: 1.03,
    hunch: 0.5,
    torn: 0.55,
  },
  spitter: {
    skin: 0x5f8060,
    shirt: 0x23423b,
    pants: 0x1c282b,
    hair: 0x101c16,
    girth: 0.86,
    tall: 1.14,
    hunch: 1,
    torn: 0.45,
  },
  boss: {
    skin: 0x877766,
    shirt: 0x4c463e,
    pants: 0x241b19,
    hair: 0x120e0c,
    girth: 1.78,
    tall: 1.62,
    hunch: 0.7,
    torn: 0.3,
  },
};
const DRIED = new THREE.Color(0x2c0508);
const FRESH = new THREE.Color(0x5c070c);

/** Mŕtve telo: škvrnitá koža, roztrhané a zakrvavené handry. */
function rot(look: Look, seed: number): Painter {
  const c = (hex: number) => new THREE.Color(hex);
  const [skin, shirt, pants, hair] = [c(look.skin), c(look.shirt), c(look.pants), c(look.hair)];
  const bruise = skin.clone().lerp(c(0x3a2434), 0.65);
  const top = look.tall > 0 ? 1.68 - 0.13 * look.hunch : 0;
  const front = 0.06 + 0.32 * look.hunch;
  return (paint, p, h, n) => {
    const blotch = n(p, 9, seed);
    const flesh = () => {
      const out = skin.clone().lerp(bruise, Math.max(0, blotch - 0.35) * 1.5);
      return out.multiplyScalar(0.75 + 0.45 * n(p, 30, seed));
    };
    const cloth = (base: THREE.Color) => {
      const hole = n(p, 5.5, seed + 3);
      if (hole > 1 - look.torn * 0.62)
        return hole > 1.04 - look.torn * 0.62 ? flesh() : DRIED.clone();
      return base.clone().multiplyScalar(0.6 + 0.7 * n(p, 8, seed) + 0.25 * n(p, 34, seed));
    };
    let out: THREE.Color;
    switch (paint) {
      case 'shirt':
      case 'sleeve':
        out = cloth(shirt);
        break;
      // Rukáv aj nohavica sa končia nerovno.
      case 'cuff':
        out = h + n(p, 16, seed) * 0.7 > 0.8 ? flesh() : cloth(shirt);
        break;
      case 'pants':
        out = cloth(pants);
        break;
      case 'shin':
        out = p[1] < 0.2 + n(p, 14, seed) * 0.2 ? flesh() : cloth(pants);
        break;
      case 'shoe':
        return c(0x100d0b).multiplyScalar(0.7 + 0.6 * blotch);
      case 'scalp':
        // Zvyšky vlasov vzadu a na temene, medzi nimi holá koža.
        out =
          p[1] - top - (p[0] - front) * 0.9 > 0.035 && n(p, 24, seed) > 0.36
            ? hair.clone()
            : flesh();
        break;
      case 'socket':
        return c(0x080405);
      case 'mouth':
        return c(0x180305);
      case 'gore':
        return FRESH.clone().lerp(DRIED, n(p, 22, seed));
      case 'pus':
        return c(0x7c2a18).lerp(c(0xa08a3a), n(p, 12, seed));
      case 'bile':
        return c(0x7fae3a);
      case 'apron':
        out = c(0x8d8674).multiplyScalar(0.6 + 0.5 * blotch);
        break;
      default:
        out = flesh();
    }
    // Krv steká od úst po hrudi a zostala na rukách.
    const bib =
      Math.max(0, 1 - Math.abs(p[2]) * 5) *
      (p[0] > 0.08 ? 1 : 0) *
      (p[1] > 0.95 && p[1] < top - 0.06 ? 1 : 0);
    const stain =
      (paint === 'hand' ? 0.55 : paint === 'jaw' ? 0.6 : paint === 'apron' ? 0.5 : bib * 0.6) +
      n(p, 7, seed + 8) * 0.75;
    if (stain > 0.72) out.lerp(stain > 0.95 ? FRESH : DRIED, Math.min(0.92, (stain - 0.72) * 4));
    return out;
  };
}

const REACH: Pose = [
  [0.36, 1.2, 0.25],
  [0.62, 1.27, 0.17],
];
const HANG: Pose = [
  [0.2, 1.08, 0.29],
  [0.36, 0.84, 0.23],
];
const KINDS = Object.keys(LOOKS) as ZombieKind[];

const shapes = new Map<ZombieKind, Shape>();

function shapeOf(kind: ZombieKind): Shape {
  const known = shapes.get(kind);
  if (known) return known;
  const look = LOOKS[kind];
  const ball = (
    at: V3,
    r: number,
    bone: number,
    paint: string,
    soft = 0.05,
    cut = false,
  ): Blob => ({ a: at, b: at, ra: r, rb: r, bone, paint, soft, cut });
  const shape = model({
    ...look,
    arms:
      kind === 'runner'
        ? [
            [
              [0.4, 1.3, 0.27],
              [0.66, 1.36, 0.2],
            ],
            REACH,
          ]
        : [HANG, REACH],
    painter: rot(look, KINDS.indexOf(kind) + 1),
    rough: 0.022,
    dead: true,
    eyes: kind === 'spitter' ? 0x9cff58 : kind === 'boss' ? 0xff2010 : 0xff5a28,
    extra: ([hx, hy], [cx, cy]) => {
      switch (kind) {
        case 'walker':
          // Vytrhnutý bok.
          return [ball([0.15, 1.1, 0.12], 0.075, SPINE, 'gore', 0.02, true)];
        case 'runner':
          // Dlhé zlepené vlasy.
          return [-0.07, -0.025, 0.03, 0.07].map((z, i) => ({
            a: [hx - 0.09, hy + 0.05, z] as V3,
            b: [hx - 0.13 - i * 0.008, hy - 0.16 - (i % 2) * 0.05, z * 1.5] as V3,
            ra: 0.035,
            rb: 0.012,
            bone: HEAD,
            paint: 'hair',
            soft: 0.02,
          }));
        case 'brute':
          // Mohutný chrbát a trapézy.
          return [
            {
              a: [cx - 0.13, cy + 0.1, -0.16],
              b: [cx - 0.13, cy + 0.1, 0.16],
              ra: 0.17,
              rb: 0.17,
              bone: SPINE,
              paint: 'shirt',
              soft: 0.12,
            },
            ball([0.3, 1.2, -0.16], 0.07, SPINE, 'gore', 0.02, true),
          ];
        case 'exploder':
          return [
            ball([0.15, 1.13, 0], 0.33, SPINE, 'skin', 0.12),
            ...(
              [
                [0.4, 1.28, 0.12],
                [0.45, 1.1, -0.12],
                [0.36, 1.36, -0.1],
                [0.42, 0.98, 0.1],
                [0.2, 1.3, 0.27],
                [0.16, 1.08, -0.31],
                [-0.1, 1.24, 0.14],
              ] as V3[]
            ).map((at, i) => ball(at, 0.05 + (i % 3) * 0.014, SPINE, 'pus', 0.03)),
          ];
        case 'spitter':
          // Napuchnutý krk plný žlče.
          return [
            ball([hx - 0.02, hy - 0.17, 0], 0.095, SPINE, 'bile', 0.05),
            ball([cx + 0.1, cy + 0.03, 0.05], 0.06, SPINE, 'bile', 0.03),
          ];
        case 'boss':
          return [
            {
              a: [0.14, 1.1, -0.1],
              b: [0.14, 1.1, 0.1],
              ra: 0.25,
              rb: 0.25,
              bone: SPINE,
              paint: 'apron',
              soft: 0.1,
            },
            {
              a: [0.24, 1.32, -0.1],
              b: [0.24, 1.32, 0.1],
              ra: 0.07,
              rb: 0.07,
              bone: SPINE,
              paint: 'apron',
              soft: 0.06,
            },
            ...[-0.15, 0, 0.15].map((z): Blob => ({
              a: [0.22, 0.95, z],
              b: [0.2, 0.5, z * 1.25],
              ra: 0.075,
              rb: 0.05,
              bone: HIPS,
              paint: 'apron',
              soft: 0.09,
            })),
          ];
      }
    },
  });
  shapes.set(kind, shape);
  return shape;
}

/** Postavy vymodeluje vopred, aby sa hra nezasekla, keď sa niektorá objaví prvýkrát. */
export const prepare = (): void => KINDS.forEach(shapeOf);
/** To isté po kúskoch, aby úvodná obrazovka reagovala. */
export async function warmUp(): Promise<void> {
  for (const kind of KINDS) {
    shapeOf(kind);
    await new Promise((done) => setTimeout(done, 16));
  }
}

const flesh = (color = 0xffffff, emissive = 0) =>
  new THREE.MeshLambertMaterial({ vertexColors: true, color, emissive });
/** Stav zombie sa ukazuje farbou celej postavy. */
export const MOODS = {
  normal: flesh(),
  hit: flesh(0xffffff, 0x8a5a48),
  windup: flesh(0xff7a68, 0x200400),
  stunned: flesh(0x9a9aff),
  hurt: flesh(0xffb0a0),
  blind: flesh(0xfff0a0),
  dead: flesh(0x9a9a9a),
};

const limpness = (seed: number, k: number) =>
  Math.abs(Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453) % 1;

/** Mäkká žiara okolo očí. V tme je to jediné, čo hráča varuje. */
const glare = (() => {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const d = Math.hypot((i % size) - 15.5, Math.floor(i / size) - 15.5) / 15.5;
    data.set([255, 255, 255, 255 * Math.max(0, 1 - d) ** 2.5], i * 4);
  }
  const map = new THREE.DataTexture(data, size, size);
  map.needsUpdate = true;
  return map;
})();
const glares = new Map<number, THREE.SpriteMaterial>();
function glareOf(color: number): THREE.SpriteMaterial {
  let material = glares.get(color);
  if (!material) {
    material = new THREE.SpriteMaterial({
      map: glare,
      color,
      opacity: 0.75,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    glares.set(color, material);
  }
  return material;
}

/** Ako postava chodí (v jednotkách scény). */
export interface Gait {
  /** Dĺžka kroku. */
  length: number;
  /** Rozkyv nôh v plnej rýchlosti. */
  swing: number;
  /** Rýchlosť, od ktorej je rozkyv plný. */
  full: number;
  crouch?: number;
  /** Noha, ktorú vlečie. */
  drag?: number;
}

/** Ľavá ruka: pištoľ podoprie, pri pajcri visí, ostatné zbrane drží za predpažbie. */
const HOLD: Partial<Record<WeaponId, readonly [V3, number]>> = {
  pistol: [[-0.04, -0.05, -0.67], 0.86],
  crowbar: [[0.25, 0, -1], -0.2],
};

/** Postava s kostrou: jeden súvislý povrch, ktorý sa ohýba v kĺboch, a oči, ktoré v tme svietia. */
export class Figure {
  readonly root = new THREE.Group();
  /** Naklonenie celého tela (pád, plazenie). */
  readonly tilt = new THREE.Group();
  /** Natočenie zombie, ktoré sa plynule dorovnáva. */
  heading = 0;
  readonly bones: THREE.Bone[];
  readonly arms: THREE.Object3D;
  readonly legs: THREE.Object3D[];
  readonly eyes: THREE.Mesh;
  /** Kde má živý na popruhu baterku (voči trupu). */
  readonly lamp = new THREE.Vector3(0.14, 0.4, 0.14);
  private readonly skin: THREE.SkinnedMesh;
  /** Kde sú boky v pokoji. */
  private readonly rest: THREE.Vector3;

  constructor({ body, eyes, joints, spec }: Shape) {
    this.skin = new THREE.SkinnedMesh(body, MOODS.normal);
    this.skin.castShadow = this.skin.receiveShadow = true;
    // Bez vlastnej gule by ju Three.js pre každú postavu počítalo zo všetkých vrcholov.
    this.skin.boundingSphere = body.boundingSphere;
    this.bones = joints.map(() => new THREE.Bone());
    this.rest = joints[HIPS]!.clone();
    this.bones.forEach((bone, i) => {
      const parent = PARENT[i]!;
      bone.position.copy(joints[i]!);
      if (parent >= 0) {
        bone.position.sub(joints[parent]!);
        this.bones[parent]!.add(bone);
      }
    });
    this.skin.add(this.bones[HIPS]!);
    const inverse = joints.map((p) => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
    this.skin.bind(new THREE.Skeleton(this.bones, inverse), new THREE.Matrix4());
    this.arms = this.bones[ARMS]!;
    this.legs = THIGH.map((i) => this.bones[i]!);
    // Živý má namiesto očí baterku na pleci.
    const holder = spec.dead ? HEAD : SPINE;
    this.eyes = new THREE.Mesh(eyes, GLOW);
    if (spec.dead) this.eyes.position.copy(joints[holder]!).negate();
    else this.eyes.position.copy(this.lamp);
    this.bones[holder]!.add(this.eyes);
    if (spec.dead) {
      eyes.computeBoundingSphere();
      const halo = new THREE.Sprite(glareOf(spec.eyes));
      halo.position.copy(eyes.boundingSphere!.center);
      // Pred čelo, inak by ju zhora zakryla vlastná lebka.
      halo.position.x += 0.12 * spec.tall;
      halo.position.y += 0.1 * spec.tall;
      halo.scale.setScalar(0.55 * spec.tall);
      this.eyes.add(halo);
    }
    this.tilt.add(this.skin);
    this.root.add(this.tilt);
  }

  /** Zbraň v rukách (živý človek): ruky sa pri chôdzi nehojdajú, len ju držia. */
  private held: WeaponId | null = null;

  hold(weapon: WeaponId): void {
    this.held = weapon;
  }

  private grip(): void {
    if (!this.held) return;
    const [arm, fore] = HOLD[this.held] ?? [[0, 0, 0], 0];
    this.bones[ARM[0]]!.rotation.set(arm[0], arm[1], arm[2]);
    this.bones[FORE[0]]!.rotation.z = fore;
    this.bones[ARM[1]]!.rotation.set(0, 0, 0);
  }

  /** Chôdza na mieste podľa fázy (scény mimo hry). */
  walk(step: number, swing = 0.6): void {
    const phase = step * Math.PI;
    const s = Math.sin(phase);
    // Koleno sa ohne, keď noha ide dopredu.
    const knee = (v: number) => -0.12 - Math.max(0, v) * swing * 1.3;
    THIGH.forEach((bone, i) => {
      const side = i ? -1 : 1;
      this.bones[bone]!.rotation.z = s * side * swing;
      this.bones[SHIN[i]!]!.rotation.z = knee(Math.cos(phase) * side);
      this.bones[ARM[i]!]!.rotation.set(0, 0, -s * side * swing * 0.3);
      this.bones[FORE[i]!]!.rotation.z = 0;
    });
    this.grip();
    this.bones[HIPS]!.position.copy(this.rest);
    this.bones[HIPS]!.rotation.y = 0;
    this.bones[SPINE]!.rotation.set(0, s * swing * 0.25, 0);
    this.bones[HEAD]!.rotation.set(s * swing * 0.2, -s * swing * 0.2, 0);
  }

  /** Rýchlosť a smer chôdze vyhladené v čase, natočenie bokov a fáza kroku. */
  private readonly go = { x: NaN, z: 0, vx: 0, vz: 0, hips: 0, phase: 0, pace: 0, crouch: 0 };

  /**
   * Chôdza podľa skutočného pohybu. Boky a nohy sa natočia, kam postava ide, trup ostane
   * otočený na `facing` (smer v rovine hry). Dozadu cúva, do strany prekračuje. Krok sa
   * počíta z prejdenej vzdialenosti, preto sa nohy nekĺžu.
   */
  stride(x: number, z: number, facing: number, dt: number, gait: Gait): void {
    const { go } = this;
    const moved = Math.hypot(x - go.x, z - go.z);
    if (!(moved < 2)) [go.x, go.z] = [x, z];
    else if (dt > 0) {
      const k = 1 - Math.exp(-14 * dt);
      go.vx += ((x - go.x) / dt - go.vx) * k;
      go.vz += ((z - go.z) / dt - go.vz) * k;
      [go.x, go.z] = [x, z];
      go.phase += (moved / gait.length) * Math.PI;
    }
    const speed = Math.hypot(go.vx, go.vz);
    const smooth = 1 - Math.exp(-11 * dt);
    go.pace += (Math.min(1, speed / gait.full) - go.pace) * smooth;
    go.crouch += ((gait.crouch ?? 0) - go.crouch) * smooth;
    const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    const way = speed > 0.25 ? wrap(Math.atan2(go.vz, go.vx) - facing) : go.hips;
    // Za hranicou sa boky nepretáčajú, postava radšej cúva. Rezerva bráni preskakovaniu.
    const backing = Math.abs(wrap(way - go.hips)) > Math.PI / 2 + 0.35;
    const goal = backing ? wrap(way + Math.PI) : way;
    const limit = 1.2;
    const hips = speed > 0.25 ? Math.max(-limit, Math.min(limit, goal)) : 0;
    go.hips += (hips - go.hips) * smooth;

    const s = Math.sin(go.phase);
    const swing = gait.swing * go.pace;
    const off = way - go.hips;
    const bend = go.crouch * 0.55;
    THIGH.forEach((bone, i) => {
      const side = i ? -1 : 1;
      const drag = gait.drag === i ? 0.35 : 1;
      const a = s * side * swing * drag;
      const lift = Math.max(0, Math.cos(go.phase) * side) * swing * drag;
      this.bones[bone]!.rotation.set(
        -a * Math.sin(off) + side * 0.05,
        0,
        a * Math.cos(off) + bend + lift * 0.45,
      );
      this.bones[SHIN[i]!]!.rotation.z = -0.08 - bend * 1.9 - lift * 1.5;
      this.bones[ARM[i]!]!.rotation.set(0, 0, -s * side * swing * 0.3);
      this.bones[FORE[i]!]!.rotation.z = 0;
    });
    this.grip();
    // Rozkročené alebo pokrčené nohy sú kratšie, telo klesne, aby stáli na zemi.
    const leg = this.rest.y - 0.09;
    this.bones[HIPS]!.position.y = this.rest.y - leg * (1 - Math.cos(s * swing) * Math.cos(bend));
    this.bones[HIPS]!.rotation.y = -go.hips;
    const lean = go.pace * gait.swing;
    this.bones[SPINE]!.rotation.set(
      Math.sin(way) * lean * 0.12,
      go.hips + (this.held ? 0 : s * swing * 0.25),
      -Math.cos(way) * lean * 0.16 - go.crouch * 0.3,
    );
    // Hlaveň ostane vodorovne aj v predklone.
    if (this.held) this.arms.rotation.z = -this.bones[SPINE]!.rotation.z;
    this.bones[HEAD]!.rotation.set(
      this.held ? 0 : s * swing * 0.2,
      this.held ? 0 : -s * swing * 0.2,
      go.crouch * 0.25,
    );
  }

  /** Bezvládne telo na zemi: ruky, kolená a hlava padnú, ako vyjde. */
  relax(seed: number): void {
    this.bones[HIPS]!.position.copy(this.rest);
    this.bones[HIPS]!.rotation.y = 0;
    const r = (k: number) => limpness(seed, k);
    SIDES.forEach((side, i) => {
      this.bones[ARM[i]!]!.rotation.set(-side * (0.15 + r(i) * 1.3), 0, i ? -1.15 : -0.45);
      this.bones[FORE[i]!]!.rotation.z = -0.5 + r(i + 2) * 0.6;
      this.bones[THIGH[i]!]!.rotation.set(-side * r(i + 4) * 0.35, 0, r(i + 6) * 0.35);
      this.bones[SHIN[i]!]!.rotation.z = -r(i + 6) * 0.8;
    });
    this.bones[HEAD]!.rotation.set((r(8) - 0.5) * 1.4, (r(9) - 0.5) * 0.8, 0.35);
    this.bones[SPINE]!.rotation.set((r(10) - 0.5) * 0.4, 0, 0.25);
  }

  /** Plaziaci sa zombie o nohy prišiel. */
  legless(on: boolean): void {
    for (const leg of this.legs) leg.scale.setScalar(on ? 0.001 : 1);
  }

  mood(material: THREE.Material): void {
    this.skin.material = material;
  }

  /** Geometrie sú spoločné, vlastná je len kostra. */
  dispose(): void {
    this.skin.skeleton.dispose();
  }
}

let cleaver: THREE.BufferGeometry | null = null;

export function zombie(kind: ZombieKind): Figure {
  const shape = shapeOf(kind);
  const figure = new Figure(shape);
  if (kind === 'boss') {
    cleaver ??= new Kit()
      .tube(0x3a2618, 0.05, 0.6, 0.1, -0.3, 0, 7, 0.05, [0, 0, -Math.PI / 2])
      .box(0x868d96, 0.85, 0.52, 0.035, 0.75, -0.42, 0)
      .box(0x4c0a0e, 0.7, 0.16, 0.045, 0.78, -0.43, 0)
      .build();
    const mesh = new THREE.Mesh(cleaver, LIT);
    mesh.castShadow = mesh.receiveShadow = true;
    const wrist = new THREE.Vector3(...REACH[1]);
    wrist.z *= 0.35 + 0.65 * LOOKS.boss.girth;
    mesh.position.copy(wrist.multiplyScalar(shape.tall)).sub(shape.joints[FORE[1]]!);
    figure.bones[FORE[1]]!.add(mesh);
  }
  return figure;
}

/** Živý človek: bunda, vesta s vreckami, čisté farby bez hniloby. */
function alive(jacket: number, vest: number, pants: number): Painter {
  const c = (hex: number) => new THREE.Color(hex);
  return (paint, p, h, n) => {
    const worn = 0.75 + 0.4 * n(p, 9) + 0.15 * n(p, 32);
    switch (paint) {
      case 'shirt':
        return c(p[1] < 1.02 ? 0x15161a : p[1] < 1.42 ? vest : jacket).multiplyScalar(worn);
      case 'sleeve':
      case 'cuff':
        return c(jacket).multiplyScalar(worn);
      case 'forearm':
        return c(h > 0.85 ? 0x1b1c20 : jacket).multiplyScalar(worn);
      case 'hand':
        return c(0x3a3430).multiplyScalar(worn);
      case 'pants':
      case 'shin':
        return c(pants).multiplyScalar(worn);
      case 'shoe':
        return c(0x17130f);
      case 'pack':
        return c(0x5a4130).multiplyScalar(worn);
      case 'plate':
        return c(0x363b33).multiplyScalar(worn);
      case 'pouch':
        return c(0x3a3528).multiplyScalar(worn);
      case 'scalp':
        return p[1] - 1.68 - (p[0] - 0.06) * 0.8 > -0.02
          ? c(0x2c1c12).multiplyScalar(worn)
          : c(0xb8896c);
      case 'hair':
        return c(0x2c1c12).multiplyScalar(worn);
      case 'socket':
        return c(0x2a1a14);
      default:
        return c(0xb8896c).multiplyScalar(0.85 + 0.2 * n(p, 14));
    }
  };
}

const human = (painter: Painter, arms: Spec['arms'], extra?: Spec['extra']): Spec => ({
  tall: 1.02,
  girth: 1.04,
  hunch: 0.08,
  arms,
  painter,
  rough: 0.012,
  dead: false,
  eyes: 0xfff4d0,
  extra,
});

/** Hrdina: modrá bunda, vesta, batoh, baterka na pleci a zbraň, ktorú práve drží. */
export function hero(weapons: readonly WeaponId[], armour = false) {
  const pouch = (x: number, y: number, z: number, r = 0.035): Blob => ({
    a: [x, y, z],
    b: [x + 0.005, y + 0.06, z],
    ra: r,
    rb: r,
    bone: SPINE,
    paint: 'pouch',
    soft: 0.01,
  });
  const pad = (a: V3, b: V3, r: number, bone: number): Blob => ({
    a,
    b,
    ra: r,
    rb: r,
    bone,
    paint: 'plate',
    soft: 0.012,
  });
  const shape = model(
    human(
      alive(0x2b545c, 0x20242a, 0x272c3a),
      [
        [
          [0.3, 1.13, 0.24],
          [0.58, 1.215, 0.02],
        ],
        [
          [0.06, 1.13, 0.3],
          [0.3, 1.19, 0.12],
        ],
      ],
      () => [
        ...[1.1, 1.32].map((y, i): Blob => ({
          a: [-0.2, y, -0.07],
          b: [-0.2, y, 0.07],
          ra: 0.12 - i * 0.01,
          rb: 0.12 - i * 0.01,
          bone: SPINE,
          paint: 'pack',
          soft: 0.03,
        })),
        ...[-0.09, 0, 0.09].map((z) => pouch(0.14, 1.13, z)),
        // Kúpené pancierovanie vidno: pláty na hrudi, ramenách a kolenách.
        ...(armour
          ? [
              pad([0.13, 1.27, -0.07], [0.13, 1.27, 0.07], 0.065, SPINE),
              pad([0.12, 1.36, -0.05], [0.12, 1.36, 0.05], 0.055, SPINE),
              ...SIDES.flatMap((side, i) => [
                pad([0, 1.42, side * 0.22], [0, 1.37, side * 0.26], 0.075, ARM[i]!),
                pad([0.09, 0.53, side * 0.12], [0.085, 0.45, side * 0.12], 0.055, SHIN[i]!),
              ]),
            ]
          : []),
      ],
    ),
  );
  const figure = new Figure(shape);
  figure.hold('pistol');
  const guns = new Map<WeaponId, THREE.Mesh>();
  for (const id of weapons) {
    const mesh = weapon(id);
    mesh.position.set(0.365, -0.185, 0.115);
    mesh.scale.setScalar(1.35);
    figure.arms.add(mesh);
    guns.set(id, mesh);
  }
  // Oči a obočie: živý sa má na prvý pohľad líšiť od mŕtvych.
  const face = new Kit(true);
  for (const z of SIDES)
    face
      .add(new THREE.SphereGeometry(0.0135, 10, 8), 0xcfc8bc, 0.203, 1.68, z * 0.04)
      .add(new THREE.SphereGeometry(0.0075, 8, 6), 0x1c1410, 0.2125, 1.68, z * 0.04)
      .box(0x24170f, 0.012, 0.008, 0.04, 0.21, 1.703, z * 0.042, [z * 0.12, 0, 0]);
  const eyes = face.mesh(LIT, false);
  eyes.scale.setScalar(shape.tall);
  eyes.position.copy(shape.joints[HEAD]!).negate();
  figure.bones[HEAD]!.add(eyes);
  const lamp = shoulderLamp();
  lamp.position.copy(figure.lamp);
  figure.bones[SPINE]!.add(lamp);
  return { figure, guns };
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
  const figure = new Figure(
    model(
      human(alive(0xa8661e, 0xa8661e, 0x2c3240), [
        [
          [0.03, 1.12, 0.27],
          [0.1, 0.88, 0.25],
        ],
        [
          [0.03, 1.62, 0.3],
          [0.06, 1.88, 0.24],
        ],
      ]),
    ),
  );
  figure.eyes.visible = false;
  return { group: figure.root, arm: figure.bones[ARM[1]]! };
}
