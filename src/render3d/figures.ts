import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ZombieKind } from '@/game/game';
import type { WeaponId } from '@/game/weapons';
import { sculpt, type Blob, type Coat, type Painter, type V3 } from './body';
import { lens, shoulderLamp, side, weapon } from './gear';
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
  /** Prvé farbenie je základné, ostatné sú kusy toho istého druhu. */
  painters: readonly Painter[];
  rough: number;
  dead: boolean;
  eyes: number;
  /** Hrdina: vlasy sčesané dozadu a brada. */
  rugged?: boolean;
  extra?: (head: V3, chest: V3) => Blob[];
}

interface Shape {
  /** Ten istý tvar v rôznych farbách. */
  bodies: THREE.BufferGeometry[];
  eyes: THREE.BufferGeometry;
  joints: THREE.Vector3[];
  tall: number;
  spec: Spec;
}

const SIDES = [-1, 1] as const;

const ALIVE_HEAD = 0.92;

/** Vymodeluje telo, hlavu a dlane zvlášť, lebo tvár a prsty potrebujú jemnejšiu mriežku. */
function model(spec: Spec, coarse = 1): Shape {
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
    slab([0, 0.95, 0], 0.075, 0.115, HIPS, dead ? 'pants' : 'shirt'),
    slab([0.01 + 0.03 * u, 1.1, 0], 0.06, dead ? 0.095 : 0.104, SPINE),
    slab(chest, dead ? 0.085 : 0.1, 0.13, SPINE),
    // Bunda siaha cez opasok a dole odstáva.
    ...(dead
      ? []
      : [slab([0.005, 0.97, 0], 0.075, 0.11, HIPS), slab([0.008, 0.9, 0], 0.082, 0.108, HIPS)]),
    slab(
      [collar[0] - 0.02, collar[1] - (dead ? 0.05 : 0.045), 0],
      dead ? 0.13 : 0.155,
      0.08,
      SPINE,
    ),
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
    const shoulder: V3 = dead
      ? [collar[0] - 0.03, collar[1] - 0.06, side * 0.205 * wide]
      : [collar[0] - 0.03, collar[1] - 0.045, side * 0.228];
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
        ra: r(dead ? 0.075 : 0.07),
        rb: r(dead ? 0.062 : 0.06),
        bone: ARM[s]!,
        paint: 'sleeve',
        soft: 0.06,
      },
      {
        a: mid(shoulder, elbow!, 0.4),
        b: elbow!,
        ra: r(0.06),
        rb: r(dead ? 0.043 : 0.053),
        bone: ARM[s]!,
        paint: 'cuff',
        soft: 0.03,
      },
      {
        a: elbow!,
        b: mid(elbow!, wrist!, 0.35),
        ra: r(dead ? 0.043 : 0.053),
        rb: r(dead ? 0.048 : 0.052),
        bone: FORE[s]!,
        paint: 'forearm',
        soft: 0.03,
      },
      {
        a: mid(elbow!, wrist!, 0.35),
        b: wrist!,
        ra: r(dead ? 0.047 : 0.051),
        rb: r(dead ? 0.028 : 0.036),
        bone: FORE[s]!,
        paint: 'forearm',
        soft: 0.03,
      },
    );
    // Manžeta: látka sa pred rukavicou nazbiera.
    if (!dead)
      body.push({
        a: mid(elbow!, wrist!, 0.78),
        b: mid(elbow!, wrist!, 0.86),
        ra: r(0.045),
        rb: r(0.045),
        bone: FORE[s]!,
        paint: 'sleeve',
        soft: 0.012,
      });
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
    const curl = dead ? 1.15 : 1.9;
    const hand = (a: V3, b: V3, ra: number, rb: number): Blob => ({
      a,
      b,
      ra: r(ra),
      rb: r(rb),
      bone: FORE[s]!,
      paint: 'hand',
      soft: 0.009,
    });
    hands.push([
      hand(at(-0.05, 0, 0), at(0.02, 0, 0), 0.029, 0.03),
      hand(at(0.03, -0.024, 0), at(0.06, 0.024, 0), 0.026, 0.026),
      ...[-0.042, -0.014, 0.014, 0.042].flatMap((z, i) => {
        const spread = dead ? 1.25 + 0.12 * ((i + s) % 2) : 1;
        const long = 0.05 - Math.abs(i - 1.4) * 0.007;
        const knuckle = at(0.07, z, 0.004);
        const bend = at(0.07 + long, z * spread, 0.012 * curl);
        return [
          hand(knuckle, bend, 0.0135, 0.0115),
          hand(
            bend,
            at(0.07 + long * (dead ? 1.8 : 1.3), z * spread, 0.036 * curl),
            0.0115,
            dead ? 0.0075 : 0.0095,
          ),
        ];
      }),
      hand(at(0.01, -side * 0.03, 0), at(0.06, -side * 0.066, 0.03), 0.0165, 0.0125),
    ]);

    const hip: V3 = [0, 0.92, side * 0.095 * wide];
    // Živý stojí vzpriamene a mierne rozkročený, mŕtvy má podlomené kolená.
    const out = dead ? 0 : 0.03;
    const knee: V3 = [dead ? 0.05 : 0.022, 0.5, side * (dead ? 0.115 : 0.128) * wide];
    const ankle: V3 = [-0.03, 0.09, side * 0.12 * wide];
    const calf: V3 = [-0.005, 0.36, side * (0.12 + out * 0.6) * wide];
    const shoe = (a: V3, b: V3, ra: number, rb: number): Blob => ({
      a: [a[0], a[1], side * (a[2] + out) * wide],
      b: [b[0], b[1], side * (b[2] + out) * wide],
      ra: r(ra),
      rb: r(rb),
      bone: SHIN[s]!,
      paint: 'shoe',
      soft: 0.022,
    });
    joint(THIGH[s]!, hip);
    joint(SHIN[s]!, knee);
    body.push(
      {
        a: hip,
        b: knee,
        ra: r(dead ? 0.098 : 0.1),
        rb: r(dead ? 0.062 : 0.074),
        bone: THIGH[s]!,
        paint: 'pants',
        soft: 0.03,
      },
      {
        a: knee,
        b: calf,
        ra: r(dead ? 0.06 : 0.073),
        rb: r(dead ? 0.063 : 0.071),
        bone: SHIN[s]!,
        paint: 'shin',
        soft: 0.03,
      },
      {
        a: calf,
        b: dead ? ankle : [-0.016, 0.25, side * (0.12 + out * 0.8) * wide],
        ra: r(dead ? 0.062 : 0.071),
        rb: r(dead ? 0.04 : 0.068),
        bone: SHIN[s]!,
        paint: 'shin',
        soft: 0.03,
      },
      // Topánka: päta, špička, priehlavok a golier nad členkom.
      shoe([-0.055, 0.045, 0.12], [-0.02, 0.05, 0.122], 0.049, 0.047),
      shoe([0.04, 0.036, 0.13], [0.135, 0.032, 0.146], 0.044, 0.041),
      shoe([-0.01, 0.1, 0.12], [0.075, 0.055, 0.134], 0.041, 0.036),
      shoe([-0.028, 0.11, 0.12], [-0.026, 0.15, 0.12], 0.051, 0.053),
      // Vysoké topánky, nohavice sú v nich zastrčené.
      ...(dead
        ? []
        : [
            shoe([-0.026, 0.13, 0.12], [-0.02, 0.2, 0.12], 0.053, 0.056),
            shoe([0.03, 0.044, 0.13], [0.13, 0.042, 0.142], 0.05, 0.047),
          ]),
    );
  });
  // Golier okolo krku: hrana látky je tvar, nie len farba.
  const ring = Array.from({ length: 8 }, (_, i): V3 => {
    const a = (i / 8) * Math.PI * 2;
    const slope = Math.cos(a) * -0.022;
    return [
      collar[0] + 0.012 + Math.cos(a) * 0.082 * limb,
      collar[1] + 0.012 + slope,
      Math.sin(a) * 0.088 * limb,
    ];
  });
  ring.forEach((a, i) =>
    body.push({
      a,
      b: ring[(i + 1) % 8]!,
      ra: 0.021,
      rb: 0.021,
      bone: SPINE,
      paint: 'collar',
      soft: 0.02,
    }),
  );
  body.push(...(spec.extra?.(head, chest) ?? []));

  // Hlava: lebka, čelo, lícne kosti, nos a čeľusť, do nich očné jamy a ústa.
  const [hx, hy] = head;
  const drop = dead ? 0.045 : 0;
  // Hrdinské miery: hlava je o kúsok menšia než v skutočnosti.
  const k = dead ? 1 : ALIVE_HEAD;
  const bit = (
    a: V3,
    b: V3,
    ra: number,
    rb: number,
    soft = 0.03,
    paint = 'skin',
    cut = false,
  ): Blob => ({
    a: [hx + a[0] * k, hy + a[1] * k, a[2] * k],
    b: [hx + b[0] * k, hy + b[1] * k, b[2] * k],
    ra: ra * k,
    rb: rb * k,
    bone: HEAD,
    paint,
    soft: soft * k,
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
    dead
      ? bit([0.105, 0.005, 0], [0.128, -0.035, 0], 0.011, 0.017, 0.015)
      : bit([0.106, 0.012, 0], [0.139, -0.034, 0], 0.0105, 0.0165, 0.012),
    bit([0.06, -0.116 - drop, -0.02], [0.06, -0.116 - drop, 0.02], 0.028, 0.028, 0.03, 'jaw'),
    bit([-0.04, -0.09, 0], [-0.05, -0.19, 0], 0.05, 0.05, 0.05),
  ];
  if (spec.rugged)
    skull.push(
      // Pramene sčesané z čela dozadu, na krku dlhšie; hranatá brada.
      ...[-0.066, -0.034, 0.002, 0.036, 0.066].map((z, i) =>
        bit(
          [0.078 - Math.abs(z) * 0.5, 0.108 - Math.abs(z) * 0.35 + (i % 2) * 0.008, z],
          [-0.06, 0.118 - Math.abs(z) * 0.5, z * 1.05],
          0.025 + (i % 2) * 0.004,
          0.04,
          0.011,
          'hair',
        ),
      ),
      ...[-0.055, 0, 0.055].map((z, i) =>
        bit(
          [-0.085, 0.075, z],
          [-0.112 + Math.abs(z) * 0.4, -0.085 - (i % 2) * 0.015, z * 1.1],
          0.045,
          0.022,
          0.012,
          'hair',
        ),
      ),
      bit([0.07, -0.122, -0.03], [0.07, -0.122, 0.03], 0.032, 0.032, 0.02, 'jaw'),
      ...SIDES.map((z) =>
        bit([0, -0.07, z * 0.078], [0.055, -0.118, z * 0.045], 0.024, 0.027, 0.02, 'jaw'),
      ),
    );
  else if (!dead)
    skull.push(
      // Vlasy majú objem: vlna nad čelom, boky a zátylok.
      bit([0.06, 0.112, -0.045], [0.075, 0.105, 0.04], 0.03, 0.034, 0.03, 'hair'),
      bit([0, 0.13, -0.035], [0, 0.128, 0.04], 0.036, 0.034, 0.03, 'hair'),
      bit([-0.075, 0.09, -0.04], [-0.075, 0.09, 0.04], 0.055, 0.055, 0.03, 'hair'),
    );
  if (!dead)
    skull.push(
      bit([-0.1, -0.01, -0.04], [-0.1, -0.01, 0.04], 0.04, 0.04, 0.03, 'hair'),
      ...SIDES.flatMap((z) => [
        bit([-0.01, 0.06, z * 0.088], [-0.05, 0.02, z * 0.09], 0.024, 0.024, 0.02, 'hair'),
        // Lícna kosť, krídlo nosa a jamka, v ktorej oko sedí.
        bit([0.088, -0.028, z * 0.055], [0.05, -0.022, z * 0.082], 0.019, 0.016, 0.022),
        bit([0.122, -0.041, z * 0.012], [0.122, -0.041, z * 0.012], 0.0095, 0.0095, 0.008),
        bit(
          [0.126, 0.006, z * 0.036],
          [0.12, 0.004, z * 0.05],
          0.021,
          0.018,
          0.014,
          'socket',
          true,
        ),
      ]),
    );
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

  const seam = dead ? 1.6 : 0.35;
  const parts = [
    sculpt(body, 0.037 * coarse, spec.painters, spec.rough, seam),
    sculpt(
      skull,
      dead ? 0.018 * coarse : 0.0125 * coarse,
      spec.painters,
      dead ? spec.rough * 0.35 : 0,
    ),
    ...hands.map((one) =>
      sculpt(one, (dead ? 0.0145 : 0.011) * (dead ? coarse : 1) * Math.max(1, limb), spec.painters),
    ),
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
  const bodies = spec.painters.map((_, i) => {
    if (!i) return merged;
    // Kusy toho istého druhu majú spoločné všetko okrem farieb.
    const other = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'skinIndex', 'skinWeight'])
      other.setAttribute(name, merged.getAttribute(name));
    for (const name of ['color', 'tear']) {
      other.setAttribute(name, merged.getAttribute(name + i));
      merged.deleteAttribute(name + i);
    }
    other.setIndex(merged.index);
    other.boundingSphere = merged.boundingSphere;
    return other;
  });
  return {
    bodies,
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
  /** Košele ďalších kusov. */
  dyes: readonly [number, number];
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
    dyes: [0x5a4632, 0x6a6a62],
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
    dyes: [0x2c3a4c, 0x4a4a3a],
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
    dyes: [0x4a3426, 0x3c4432],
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
    dyes: [0x6a3c2a, 0x3a4238],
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
    dyes: [0x3a3a2c, 0x2c3444],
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
    dyes: [0x4c463e, 0x4c463e],
  },
};
/** Hodnota `Coat.by` ďaleko od hranice vrstiev. */
const FAR = 0.12;
const DRIED = new THREE.Color(0x2c0508);
const FRESH = new THREE.Color(0x5c070c);

/** Mŕtve telo: škvrnitá koža, roztrhané a zakrvavené handry. */
function rot(look: Look, seed: number, dye = 0): Painter {
  const c = (hex: number) => new THREE.Color(hex);
  const [skin, pants] = [c(look.skin), c(look.pants)];
  // Kusy toho istého druhu sa líšia košeľou, vlasmi aj tým, kde sú roztrhané.
  const shirt = dye ? c(look.shirt).lerp(c(look.dyes[dye - 1]!), 0.8) : c(look.shirt);
  const hair = c([look.hair, 0x4a3a26, 0x55524c][dye]!);
  const bald = dye === 2 ? 0.62 : dye === 1 ? 0.26 : 0.4;
  const bruise = skin.clone().lerp(c(0x3a2434), 0.65);
  const top = look.tall > 0 ? 1.68 - 0.13 * look.hunch : 0;
  const front = 0.06 + 0.32 * look.hunch;
  return (paint, p, h, n) => {
    const blotch = n(p, 9, seed);
    const flesh = () => {
      const out = skin.clone().lerp(bruise, Math.max(0, blotch - 0.35) * 1.5);
      return out.multiplyScalar(0.75 + 0.45 * n(p, 30, seed));
    };
    // Vrstvy: handra alebo vlasy hore, pod nimi koža.
    const layer = (over: THREE.Color, by: number): Coat => ({ top: over, under: flesh(), by });
    const solid = (color: THREE.Color): Coat => ({ top: color, under: color.clone(), by: -FAR });
    const cloth = (base: THREE.Color, open = -FAR) => {
      const rip = n(p, 5.5, seed + 3) - (1 - look.torn * 0.62);
      const worn = 0.6 + 0.7 * n(p, 8, seed) + 0.25 * n(p, 34, seed);
      return layer(base.clone().multiplyScalar(worn), Math.max(rip, open));
    };
    const bare = () => layer((p[1] > top - 0.12 ? hair : shirt).clone(), FAR);
    let out: Coat;
    switch (paint) {
      case 'shirt':
      case 'sleeve':
        out = cloth(shirt);
        break;
      case 'collar':
        out = cloth(shirt);
        out.top.multiplyScalar(0.75);
        break;
      // Rukáv aj nohavica sa končia nerovno.
      case 'cuff':
        out = cloth(shirt, (h + n(p, 16, seed) * 0.7 - 0.8) * 0.35);
        break;
      case 'pants':
        out = cloth(pants);
        break;
      case 'shin':
        out = cloth(pants, 0.2 + n(p, 14, seed) * 0.2 - p[1]);
        break;
      case 'shoe':
        return solid(c(p[1] < 0.028 ? 0x2a2622 : 0x120e0b).multiplyScalar(0.6 + 0.8 * blotch));
      case 'scalp':
        // Zvyšky vlasov vzadu a na temene, medzi nimi holá koža.
        out = layer(
          hair.clone().multiplyScalar(0.6 + 0.8 * n(p, 50, seed)),
          Math.max(0.035 - (p[1] - top - (p[0] - front) * 0.9), (bald - n(p, 24, seed)) * 0.25),
        );
        break;
      case 'socket':
        return solid(c(0x080405));
      case 'mouth':
        return solid(c(0x180305));
      case 'hair':
        return solid(hair.clone().multiplyScalar(0.5 + n(p, 40, seed)));
      case 'bone':
        return solid(c(0x9a8c70).lerp(DRIED, n(p, 18, seed) * 0.9));
      case 'strap':
        return solid(c(0x1a1310).multiplyScalar(0.7 + 0.6 * blotch));
      case 'gore':
        return solid(FRESH.clone().lerp(DRIED, n(p, 22, seed)));
      case 'pus':
        return solid(c(0x7c2a18).lerp(c(0xa08a3a), n(p, 12, seed)));
      case 'bile':
        return solid(c(0x55692c).lerp(c(0x2e3d1c), n(p, 14, seed)));
      case 'apron':
        out = solid(c(0x8d8674).multiplyScalar(0.6 + 0.5 * blotch));
        break;
      default:
        out = bare();
    }
    // Krv steká od úst po hrudi a zostala na rukách.
    const bib =
      Math.max(0, 1 - Math.abs(p[2]) * 5) *
      (p[0] > 0.08 ? 1 : 0) *
      (p[1] > 0.95 && p[1] < top - 0.06 ? 1 : 0);
    const stain =
      (paint === 'hand' ? 0.55 : paint === 'jaw' ? 0.6 : paint === 'apron' ? 0.5 : bib * 0.6) +
      n(p, 7, seed + 8) * 0.75;
    if (stain > 0.72)
      for (const one of [out.top, out.under])
        one.lerp(stain > 0.95 ? FRESH : DRIED, Math.min(0.92, (stain - 0.72) * 4));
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
/** Ruky vedľa brucha; keby v ňom boli zaliate, pri údere by ho ťahali za sebou. */
const ASIDE: Pose = [
  [0.08, 1.16, 0.42],
  [0.34, 1.06, 0.45],
];
const KINDS = Object.keys(LOOKS) as ZombieKind[];

/** Hrubšia sieť pre hru: kamera je v nej vždy ďaleko, trojuholníkov je však stodvadsaťkrát viac. */
const COARSE = 1.45;
const shapes = new Map<string, Shape>();

function shapeOf(kind: ZombieKind, fine: boolean): Shape {
  const key = `${kind}${fine}`;
  const known = shapes.get(key);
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
  const shape = model(
    {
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
          : kind === 'exploder'
            ? [ASIDE, ASIDE]
            : [HANG, REACH],
      painters: (kind === 'boss' ? [0] : [0, 1, 2]).map((dye) =>
        rot(look, KINDS.indexOf(kind) + 1 + dye * 7, dye),
      ),
      rough: 0.022,
      dead: true,
      eyes: kind === 'spitter' ? 0x9cff58 : kind === 'boss' ? 0xff2010 : 0xff5a28,
      extra: ([hx, hy], [cx, cy]) => {
        switch (kind) {
          case 'walker':
            // Vytrhnutý bok.
            return [
              ball([0.15, 1.1, 0.12], 0.075, SPINE, 'gore', 0.02, true),
              ...[1.13, 1.085].map((y): Blob => ({
                a: [0.1, y, 0.05],
                b: [0.13, y - 0.015, 0.16],
                ra: 0.012,
                rb: 0.011,
                bone: SPINE,
                paint: 'bone',
                soft: 0.008,
              })),
            ];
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
              // Ramená ako balvany, zhora je z neho široký blok s malou hlavou.
              ...SIDES.map((side) =>
                ball([cx - 0.05, cy + 0.12, side * 0.38], 0.135, SPINE, 'shirt', 0.1),
              ),
              ...SIDES.map((side, i) =>
                ball([0.24, 1.12, side * 0.42], 0.085, ARM[i]!, 'cuff', 0.08),
              ),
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
                  [-0.14, 1.12, -0.12],
                  [0.02, 1.42, -0.16],
                  [0.1, 1.44, 0.15],
                ] as V3[]
              ).map((at, i) => ball(at, 0.05 + (i % 3) * 0.014, SPINE, 'pus', 0.03)),
            ];
          case 'spitter':
            // Napuchnutý krk plný žlče.
            return [
              ball([hx - 0.02, hy - 0.17, 0], 0.095, SPINE, 'bile', 0.05),
              ball([cx + 0.1, cy + 0.03, 0.05], 0.06, SPINE, 'bile', 0.03),
              // Vaky na pleciach a tŕne chrbtice odlíšia pľuvača aj zhora.
              ...SIDES.map((side) =>
                ball([hx - 0.13, hy - 0.16, side * 0.13], 0.085, SPINE, 'bile', 0.03),
              ),
              ...[0, 1, 2, 3].map((i): Blob => ({
                a: [cx - 0.1 - i * 0.02, cy + 0.1 - i * 0.09, 0],
                b: [cx - 0.22 - i * 0.012, cy + 0.17 - i * 0.09, 0],
                ra: 0.026,
                rb: 0.008,
                bone: SPINE,
                paint: 'bone',
                soft: 0.02,
              })),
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
              // Remene zástery cez holý chrbát a hrb s kosťami.
              ball([cx - 0.12, cy + 0.12, 0], 0.17, SPINE, 'skin', 0.14),
              ...SIDES.flatMap((side): Blob[] => [
                {
                  a: [cx + 0.14, cy + 0.1, side * 0.12],
                  b: [cx - 0.1, cy + 0.2, side * 0.17],
                  ra: 0.03,
                  rb: 0.03,
                  bone: SPINE,
                  paint: 'strap',
                  soft: 0.02,
                },
                {
                  a: [cx - 0.1, cy + 0.2, side * 0.17],
                  b: [cx - 0.24, cy - 0.05, -side * 0.08],
                  ra: 0.03,
                  rb: 0.03,
                  bone: SPINE,
                  paint: 'strap',
                  soft: 0.02,
                },
                {
                  a: [cx - 0.08, cy + 0.12, side * 0.3],
                  b: [cx - 0.16, cy + 0.3, side * 0.42],
                  ra: 0.045,
                  rb: 0.01,
                  bone: SPINE,
                  paint: 'bone',
                  soft: 0.03,
                },
              ]),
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
    },
    fine ? 1 : COARSE,
  );
  shapes.set(key, shape);
  return shape;
}

/** Postavy vymodeluje vopred, aby sa hra nezasekla, keď sa niektorá objaví prvýkrát. */
export const prepare = (): void => KINDS.forEach((kind) => shapeOf(kind, false));
/** To isté po kúskoch, aby úvodná obrazovka reagovala. */
export async function warmUp(): Promise<void> {
  for (const fine of [true, false])
    for (const kind of KINDS) {
      shapeOf(kind, fine);
      await new Promise((done) => setTimeout(done, 16));
    }
}

/** Miera živých a kde na hlave je nakreslená tvár (v základných mierach). */
const HERO = 1.02;
const [HEAD_X, HEAD_Y] = [0.0856, 1.6696];
const FACE = {
  wide: 0.11 * ALIVE_HEAD,
  low: HEAD_Y - 0.17 * ALIVE_HEAD,
  high: 0.3 * ALIVE_HEAD,
  front: HEAD_X + 0.03,
};

/** Tvár hrdinu nakreslená tušom: na veľkej obrazovke vyzerá lepšie než vymodelované oči. */
let drawn: THREE.CanvasTexture | null = null;
function portrait(): THREE.CanvasTexture {
  if (drawn) return drawn;
  const canvas = document.createElement('canvas');
  const scale = 1024 / 0.22;
  canvas.width = 1024;
  canvas.height = Math.round(0.3 * scale);
  const ctx = canvas.getContext('2d')!;
  // Kreslí sa v mierach hlavy: z do strany, y nahor, stred medzi očami.
  ctx.setTransform(scale, 0, 0, -scale, 512, 0.13 * scale);
  ctx.lineCap = ctx.lineJoin = 'round';
  const INK = '#1a100c';
  type P = readonly [number, number];
  const path = (points: readonly P[], shut = false) => {
    ctx.beginPath();
    ctx.moveTo(...points[0]!);
    if (points.length === 2) ctx.lineTo(...points[1]!);
    for (let i = 1; i < points.length - 1; i++) {
      const [a, b] = [points[i]!, points[i + 1]!];
      const last = i === points.length - 2 && !shut;
      ctx.quadraticCurveTo(...a, last ? b[0] : (a[0] + b[0]) / 2, last ? b[1] : (a[1] + b[1]) / 2);
    }
    if (shut) {
      ctx.lineTo(...points.at(-1)!);
      ctx.closePath();
    }
  };
  const line = (width: number, color: string, ...points: P[]) => {
    path(points);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  };
  const fill = (color: string, ...points: P[]) => {
    path(points, true);
    ctx.fillStyle = color;
    ctx.fill();
  };
  // Brada: krátke ťahy v smere rastu, na brade šedivé.
  for (let i = 0; i < 4200; i++) {
    const [z, y] = [(limpness(1, i) - 0.5) * 0.2, -0.165 + limpness(2, i) * 0.17];
    const a = Math.abs(z);
    const lip = a < 0.034 && y > -0.1 && y < -0.079;
    const top = a < 0.036 ? -0.066 - a * 0.25 : -0.085 + (a - 0.036) * 1.75;
    if (lip || y > top + limpness(3, i) * 0.006) continue;
    const grey = limpness(4, i) < (a < 0.03 && y < -0.1 ? 0.45 : 0.14);
    const long = 0.005 + limpness(5, i) * 0.005;
    ctx.globalAlpha = 0.75;
    line(0.0011, grey ? '#a39a8c' : i % 3 ? '#2a1c14' : '#46301f', [z, y], [z * 1.02, y - long]);
  }
  ctx.globalAlpha = 1;
  for (const m of [-1, 1]) {
    const at = (z: number, y: number): P => [m * z, y];
    // Tieň jamky a oko prižmúrené pod ťažkým viečkom.
    ctx.globalAlpha = 0.4;
    fill(
      '#4a2a1e',
      at(0.014, 0.012),
      at(0.03, 0.024),
      at(0.066, 0.02),
      at(0.064, -0.004),
      at(0.03, -0.01),
    );
    ctx.globalAlpha = 1;
    fill(
      '#d8cfc0',
      at(0.021, 0.003),
      at(0.032, 0.0125),
      at(0.052, 0.012),
      at(0.061, 0.004),
      at(0.046, -0.003),
      at(0.03, -0.002),
    );
    ctx.save();
    path(
      [
        at(0.021, 0.003),
        at(0.032, 0.0125),
        at(0.052, 0.012),
        at(0.061, 0.004),
        at(0.046, -0.003),
        at(0.03, -0.002),
      ],
      true,
    );
    ctx.clip();
    for (const [size, color] of [
      [0.0078, '#24323a'],
      [0.0064, '#5f8796'],
      [0.0033, '#070707'],
    ] as const) {
      ctx.beginPath();
      ctx.arc(m * 0.041, 0.0055, size, 0, 7);
      ctx.fillStyle = color;
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(m * 0.041 + 0.0026, 0.0082, 0.0014, 0, 7);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.restore();
    line(0.0034, INK, at(0.02, 0.0025), at(0.032, 0.013), at(0.053, 0.0125), at(0.064, 0.0025));
    line(0.0012, INK, at(0.027, -0.001), at(0.044, -0.0045), at(0.06, 0.003));
    line(0.001, INK, at(0.026, 0.0125), at(0.042, 0.02), at(0.06, 0.013));
    // Obočie stiahnuté ku koreňu nosa.
    fill(
      INK,
      at(0.012, 0.0165),
      at(0.014, 0.0265),
      at(0.044, 0.036),
      at(0.071, 0.0255),
      at(0.046, 0.0275),
      at(0.028, 0.0205),
    );
    // Vačky, vrásky pri očiach a od nosa ku kútikom.
    line(0.0011, '#5a3426', at(0.024, -0.009), at(0.04, -0.0145), at(0.056, -0.008));
    line(0.001, '#5a3426', at(0.067, 0.004), at(0.073, 0.006), at(0.08, 0.011));
    line(0.001, '#5a3426', at(0.067, 0), at(0.074, -0.001), at(0.081, 0));
    line(0.0017, '#4a281c', at(0.021, -0.043), at(0.034, -0.055), at(0.041, -0.077));
    line(0.0013, INK, at(0.0055, 0.014), at(0.0075, 0.022), at(0.006, 0.033));
    // Krídlo nosa a nosná dierka.
    line(0.0016, INK, at(0.0165, -0.034), at(0.0215, -0.042), at(0.0155, -0.049));
    fill(INK, at(0.004, -0.05), at(0.009, -0.0465), at(0.0135, -0.0495), at(0.009, -0.0525));
    // Lícna kosť.
    line(0.0013, '#5a3426', at(0.082, -0.026), at(0.07, -0.04), at(0.056, -0.05));
  }
  // Hrana nosa je len z jednej strany, ako keď svetlo dopadá zboku.
  line(0.0014, '#5a3426', [-0.012, 0.004], [-0.0095, -0.015], [-0.0125, -0.032]);
  line(0.0011, '#5a3426', [-0.045, 0.06], [0, 0.0665], [0.047, 0.059]);
  line(0.001, '#5a3426', [-0.034, 0.075], [0.002, 0.08], [0.036, 0.074]);
  // Ústa: jeden kútik hore.
  fill(
    '#8a4a3a',
    [-0.026, -0.0875],
    [0, -0.083],
    [0.027, -0.0845],
    [0.016, -0.097],
    [-0.012, -0.0975],
  );
  line(0.0026, INK, [-0.031, -0.0895], [-0.004, -0.0885], [0.018, -0.0895], [0.034, -0.082]);
  line(0.0014, INK, [-0.013, -0.1015], [0, -0.1035], [0.013, -0.101]);
  // Jazva cez obočie.
  line(0.0026, '#c08a74', [0.052, 0.041], [0.055, 0.031], [0.06, 0.02]);
  drawn = new THREE.CanvasTexture(canvas);
  drawn.colorSpace = THREE.SRGBColorSpace;
  drawn.anisotropy = 4;
  return drawn;
}

/** Záhyby a tkanina: výška v pokojovej póze, aby sa po látke pri pohybe nekĺzala. */
const CLOTH = `
uniform sampler2D portrait;
varying vec3 vRest;
float grain(vec3 p) { return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.5); }
float lump(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec2 o = vec2(0.0, 1.0);
  return mix(
    mix(mix(grain(i), grain(i + o.yxx), f.x), mix(grain(i + o.xyx), grain(i + o.yyx), f.x), f.y),
    mix(mix(grain(i + o.xxy), grain(i + o.yxy), f.x), mix(grain(i + o.xyy), grain(i + o.yyy), f.x), f.y),
    f.z);
}
float folds(vec3 p) {
  vec3 q = p + 0.05 * vec3(lump(p * 9.0), lump(p * 9.0 + 7.0), lump(p * 9.0 + 13.0));
  float a = 1.0 - abs(2.0 * lump(q * vec3(6.0, 15.0, 6.0)) - 1.0);
  float b = 1.0 - abs(2.0 * lump(q * vec3(13.0, 22.0, 13.0) + 5.0) - 1.0);
  // Tvár a topánky záhyby nemajú.
  float k = smoothstep(0.17, 0.24, p.y) * (1.0 - smoothstep(1.5, 1.56, p.y));
  return k * (a * a * 0.008 + b * b * 0.003) + lump(p * 130.0) * 0.0007;
}`;

function flesh(color = 0xffffff, emissive = 0, cloth = false): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, color, emissive });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 tear;\nvarying vec4 vTear;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTear = tear;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vTear;')
      .replace(
        '#include <color_fragment>',
        `float soft = fwidth(vTear.w) * 0.7 + 0.0005;
        float rim = 1.0 - smoothstep(0.0, 0.014 + soft, abs(vTear.w));
        diffuseColor.rgb *= mix(vColor.rgb, vTear.rgb, smoothstep(-soft, soft, vTear.w))
          * mix(vec3(1.0), vec3(0.38, 0.2, 0.18), rim * 0.75);`,
      );
    if (!cloth) return;
    shader.uniforms.portrait = { value: portrait() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${CLOTH}`)
      .replace(
        '#include <alphamap_fragment>',
        `vec2 at = vec2(vRest.z / ${(FACE.wide * 2 * HERO).toFixed(4)} + 0.5,
          (vRest.y / ${HERO.toFixed(4)} - ${FACE.low.toFixed(4)}) / ${FACE.high.toFixed(4)});
        if (vRest.x > ${(FACE.front * HERO).toFixed(4)} && at.y > 0.0 && at.y < 1.0 && abs(at.x - 0.5) < 0.5) {
          vec4 ink = texture2D(portrait, at);
          diffuseColor.rgb = mix(diffuseColor.rgb, ink.rgb, ink.a);
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec3 across = dFdx(vViewPosition), along = dFdy(vViewPosition);
        float high = folds(vRest);
        vec3 r1 = cross(along, normal), r2 = cross(normal, across);
        float area = dot(across, r1);
        normal = normalize(abs(area) * normal
          + sign(area) * (dFdx(high) * r1 + dFdy(high) * r2));`,
      );
  };
  // Three.js rozlišuje programy podľa textu funkcie, a ten je pre obe látky rovnaký.
  material.customProgramCacheKey = () => `flesh${cloth}`;
  return material;
}
const FABRIC = flesh(0xffffff, 0, true);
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
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const d = Math.hypot((i % size) - 63.5, Math.floor(i / size) - 63.5) / 63.5;
    data.set([255, 255, 255, 255 * Math.max(0, 1 - d) ** 2.5], i * 4);
  }
  const map = new THREE.DataTexture(data, size, size);
  map.minFilter = map.magFilter = THREE.LinearFilter;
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
    // Žiara je presne na očiach, len hĺbku má bližšie ku kamere, aby ju nezakrylo vlastné čelo.
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        'gl_Position = projectionMatrix * mvPosition;',
        `gl_Position = projectionMatrix * mvPosition;
        vec4 front = projectionMatrix * vec4(mvPosition.xy, mvPosition.z + scale.x * 0.36, 1.0);
        gl_Position.z = front.z / front.w * gl_Position.w;`,
      );
    };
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
  /** Určuje farby, mieru, držanie tela aj to, ako padne. */
  readonly seed: number;
  readonly kind: ZombieKind | null;
  readonly bones: THREE.Bone[];
  readonly arms: THREE.Object3D;
  readonly legs: THREE.Object3D[];
  readonly eyes: THREE.Mesh;
  /** Kde má živý na popruhu baterku (voči trupu). */
  readonly lamp = new THREE.Vector3(0.14, 0.4, 0.14);
  private readonly skin: THREE.SkinnedMesh;
  /** Kde sú boky v pokoji. */
  private readonly rest: THREE.Vector3;

  constructor({ bodies, eyes, joints, spec }: Shape, kind: ZombieKind | null = null, seed = 0) {
    [this.kind, this.seed] = [kind, seed];
    const body = bodies[Math.floor(limpness(seed, 20) * bodies.length)]!;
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
      halo.scale.setScalar(0.55 * spec.tall);
      this.eyes.add(halo);
    }
    if (spec.dead && kind !== 'boss') {
      // Nikto nie je rovnaký: výška, šírka, hlava a ako mu visia ruky.
      const r = (k: number) => limpness(seed, k) - 0.5;
      this.skin.scale.set(1 + r(21) * 0.1, 1 + r(22) * 0.13, 1 + r(23) * 0.14);
      this.bones[HEAD]!.scale.setScalar(1 + r(24) * 0.14);
      this.quirk.neck = r(25) * 0.5;
      this.quirk.arms = [r(26) * 0.9, r(27) * 0.9];
    }
    this.tilt.add(this.skin);
    this.root.add(this.tilt);
  }

  private readonly quirk = { neck: 0, arms: [0, 0] };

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
      const arm = this.quirk.arms[i]!;
      this.bones[ARM[i]!]!.rotation.set(arm * side * 0.3, 0, arm - s * side * swing * 0.3);
      this.bones[FORE[i]!]!.rotation.z = arm * 0.5;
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
    this.bones[HEAD]!.rotation.x += this.quirk.neck;
    if (Math.abs(this.hit.x) + Math.abs(this.hit.z) < 0.01) return;
    // Trup sa zlomí v smere zásahu, hlava a ruky dobiehajú opačne.
    const { x: hx, z: hz } = this.hit;
    const spine = this.bones[SPINE]!.rotation;
    spine.x += hz * 0.4;
    spine.z -= hx * 0.4;
    spine.y += hz * 0.35;
    const head = this.bones[HEAD]!.rotation;
    head.x -= hz * 0.35;
    head.z += hx * 0.45;
    if (!this.held) for (const arm of ARM) this.bones[arm]!.rotation.z += hx * 0.5;
    const fade = Math.exp(-9 * dt);
    this.hit.x *= fade;
    this.hit.z *= fade;
  }

  /** Trhnutie po zásahu: smer v rovine hry a sila, ktorá rýchlo slabne. */
  private readonly hit = { x: 0, z: 0 };

  jolt(angle: number, power: number): void {
    const a = angle + this.root.rotation.y;
    this.hit.x = Math.cos(a) * power;
    this.hit.z = Math.sin(a) * power;
  }

  /** Útok rukami: `on`, keď je hráč na dosah. Ruky sa zdvihnú a striedavo tnú dopredu. */
  private rage = 0;

  strike(on: boolean, time: number, dt: number): void {
    this.rage += ((on ? 1 : 0) - this.rage) * (1 - Math.exp(-8 * dt));
    if (this.rage < 0.01) return;
    SIDES.forEach((side, i) => {
      // Rýchly sek, pomalý návrat.
      const t = (time * 1.7 + i * 0.5 + this.seed * 0.31) % 1;
      const chop = t < 0.25 ? 1 - t * 4 : (t - 0.25) / 0.75;
      const arm = this.bones[ARM[i]!]!.rotation;
      arm.z += this.rage * (chop * 1.5 + 0.1 - i * 0.2);
      arm.y += this.rage * side * (0.3 - chop * 0.5);
      this.bones[FORE[i]!]!.rotation.z += this.rage * chop * 0.6;
      this.bones[SPINE]!.rotation.y += this.rage * side * (chop - 0.5) * 0.28;
    });
    this.bones[HEAD]!.rotation.z += this.rage * 0.15;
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
    this.bones[SPINE]!.rotation.set((r(10) - 0.5) * 0.7, (r(11) - 0.5) * 0.7, 0.1 + r(12) * 0.25);
  }

  /** Plaziaci sa zombie o nohy prišiel. */
  legless(on: boolean): void {
    for (const leg of this.legs) leg.scale.setScalar(on ? 0.001 : 1);
  }

  mood(material: THREE.Material): void {
    this.skin.material = material;
  }

  /**
   * Mŕtvola sa už nepohne: kožu zapečie do obyčajnej siete, aby sa jej kostra neprepočítavala
   * každú snímku.
   */
  bake(): THREE.Mesh {
    this.root.updateMatrixWorld(true);
    const { skin } = this;
    const from = skin.geometry;
    const g = new THREE.BufferGeometry();
    for (const name of ['color', 'tear']) g.setAttribute(name, from.getAttribute(name));
    g.setIndex(from.index);
    const [p, n] = [from.getAttribute('position'), from.getAttribute('normal')];
    const [si, sw] = [from.getAttribute('skinIndex'), from.getAttribute('skinWeight')];
    const [points, normals] = [new Float32Array(p.count * 3), new Float32Array(p.count * 3)];
    const inverse = skin.matrixWorld.clone().invert();
    const mats = this.bones.map((bone, i) =>
      inverse.clone().multiply(bone.matrixWorld).multiply(skin.skeleton.boneInverses[i]!),
    );
    const [v, sum] = [new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < p.count; i++) {
      sum.set(0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        if (w)
          sum.addScaledVector(
            v.fromBufferAttribute(p, i).applyMatrix4(mats[si.getComponent(i, k)]!),
            w,
          );
      }
      sum.toArray(points, i * 3);
      sum.set(0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        if (w)
          sum.addScaledVector(
            v.fromBufferAttribute(n, i).transformDirection(mats[si.getComponent(i, k)]!),
            w,
          );
      }
      sum.normalize().toArray(normals, i * 3);
    }
    g.setAttribute('position', new THREE.BufferAttribute(points, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    const mesh = new THREE.Mesh(g, skin.material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(skin.matrixWorld);
    mesh.updateMatrixWorld(true);
    // Sekáč a iné veci v rukách idú s ním.
    this.bones[FORE[1]]!.children.forEach((one) => {
      if (!(one instanceof THREE.Mesh)) return;
      const held = new THREE.Mesh(one.geometry, one.material);
      held.castShadow = held.receiveShadow = true;
      held.matrixAutoUpdate = false;
      held.matrix.copy(inverse).multiply(one.matrixWorld);
      mesh.add(held);
    });
    return mesh;
  }

  /** Geometrie sú spoločné, vlastná je len kostra. */
  dispose(): void {
    this.skin.skeleton.dispose();
  }
}

/** Sekáč z boku: oblý chrbát, vyhryznuté ostrie a krv na ňom. */
const BLADE = [
  [0, 0.12],
  [0, 0.46],
  [0.1, 0.52],
  [0.78, 0.5],
  [0.87, 0.42],
  [0.88, 0.06],
  [0.8, 0],
  [0.52, 0.015],
  [0.48, 0.05],
  [0.43, 0.01],
  [0.08, 0.03],
] as const;
const EDGE = [
  [0.08, 0.035],
  [0.43, 0.015],
  [0.48, 0.055],
  [0.52, 0.02],
  [0.8, 0.005],
  [0.875, 0.06],
  [0.86, 0.17],
  [0.7, 0.13],
  [0.55, 0.2],
  [0.36, 0.12],
  [0.2, 0.15],
] as const;

let cleaver: THREE.BufferGeometry | null = null;

/** `fine` je jemná sieť pre pohľad zblízka. */
export function zombie(kind: ZombieKind, seed = 0, fine = false): Figure {
  const shape = shapeOf(kind, fine);
  const figure = new Figure(shape, kind, seed);
  if (kind === 'boss') {
    cleaver ??= new Kit()
      .tube(0x3a2618, 0.05, 0.6, 0.1, -0.3, 0, 7, 0.05, [0, 0, -Math.PI / 2])
      .add(side(BLADE, 0.03, 0.012), 0x868d96, 0.32, -0.4, 0)
      .add(side(EDGE, 0.036, 0.004), 0x4c0a0e, 0.32, -0.4, 0)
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

const [SKIN, HAIR] = [0xa97c62, 0x2c1c12];

/** Živý človek: bunda, vesta s vreckami, čisté farby bez hniloby. */
const [VEST, PLATE] = [0x33362c, 0x454b3e];
/** Kde sa končí bunda. */
const HEM = 0.855;
function alive(jacket: number, tee: number, pants: number, scarf = 0, armour = false): Painter {
  const c = (hex: number) => new THREE.Color(hex);
  return (paint, p, h, n) => {
    // Obnosené, dole zaprášené.
    const worn = 0.82 + 0.26 * n(p, 6) + 0.1 * n(p, 40);
    const dust = Math.max(0, 0.45 - p[1]) * (0.5 + n(p, 12));
    const layer = (top: number, under: number, by: number): Coat => ({
      top: c(top).multiplyScalar(worn),
      under: c(under).multiplyScalar(worn),
      by: Math.max(-FAR, Math.min(FAR, by)),
    });
    const solid = (color: number) => layer(color, color, -FAR);
    const face = (k = 1): Coat => {
      const one = layer(p[1] > 1.55 ? HAIR : jacket, SKIN, FAR);
      one.under.set(SKIN).multiplyScalar((0.95 + 0.08 * n(p, 9)) * k);
      return one;
    };
    switch (paint) {
      case 'shirt':
        // Okraj vesty: výrez okolo krku a pliec, dole končí nad opaskom.
        // Rozopnutá bunda, pod ňou tričko.
        if (p[1] < 0.95) return layer(jacket, pants, HEM - p[1]);
        if (armour)
          return layer(jacket, VEST, Math.min(0.175 - Math.abs(p[2]), 1.42 - p[1], p[1] - 1.0));
        return layer(
          jacket,
          tee,
          p[0] < 0.04 ? -FAR : Math.min(0.05 + (p[1] - 1.1) * 0.09 - Math.abs(p[2]), p[1] - 1.0),
        );
      case 'lapel':
        return solid(shade(jacket, 0.72));
      case 'vest':
        return solid(VEST);
      case 'hood':
        return solid(shade(jacket, 0.85));
      case 'scarf': {
        // Tmavší pásik po okraji a drobný vzor.
        const one = solid(scarf);
        if (n(p, 55) > 0.72) one.top.multiplyScalar(1.35);
        return one;
      }
      case 'collar':
        return solid(shade(jacket, 0.7));
      case 'sleeve':
      case 'cuff':
        return solid(jacket);
      case 'forearm':
        return layer(jacket, 0x1b1c20, (h - 0.92) * 0.15);
      case 'hand':
        return layer(jacket, 0x3a3430, FAR);
      case 'pants':
      case 'shin': {
        const one = layer(jacket, pants, HEM - p[1]);
        one.under.lerp(c(0x6a5a46), Math.min(0.5, dust));
        return one;
      }
      case 'shoe': {
        const one = solid(p[1] < 0.026 ? 0x1c1916 : 0x4a3322);
        one.top.lerp(c(0x6a5a46), Math.min(0.4, dust * 0.6));
        return one;
      }
      case 'strap':
        return solid(0x2a2018);
      case 'pack':
        return solid(0x5a4130);
      case 'plate':
        return solid(0x3a4034);
      case 'pouch':
        return solid(0x3a3528);
      case 'hair':
      case 'scalp': {
        const line = 0.012 - (p[1] - 1.68 - (p[0] - 0.06) * 0.8) - n(p, 34) * 0.03;
        const one = face();
        one.top.set(HAIR).multiplyScalar(0.45 + 1.1 * n([p[0] * 0.3, p[1] * 0.5, p[2] * 2], 60));
        // Šediny na spánkoch.
        if (scarf && Math.abs(p[2]) > 0.075 && p[1] < 1.74)
          one.top.lerp(c(0x6a6258), 0.45 * n([p[0] * 0.3, p[1], p[2]], 70));
        one.by = paint === 'hair' ? -FAR : Math.min(FAR, line);
        return one;
      }
      // Tieň v očných jamkách a strnisko.
      case 'socket':
        return face(0.8);
      case 'jaw': {
        const one = face();
        one.under.lerp(c(0x33241b), (scarf ? 0.62 : 0.32) + 0.22 * n(p, 60));
        return one;
      }
      default:
        return face();
    }
  };
}

const human = (
  painter: Painter,
  arms: Spec['arms'],
  extra?: Spec['extra'],
  rugged = false,
): Spec => ({
  tall: 1.02,
  girth: 1.04,
  hunch: 0.08,
  arms,
  painters: [painter],
  rough: 0.012,
  dead: false,
  eyes: 0xfff4d0,
  rugged,
  extra,
});

const shapesAlive = new Map<string, Shape>();

/** Hrdina: kožená bunda, červená šatka, batoh, baterka na pleci a zbraň, ktorú práve drží. */
export function hero(weapons: readonly WeaponId[], armour = false, fine = false) {
  // Úvod, úkryt aj smrť ukazujú tú istú postavu; modelovať ju stačí raz.
  const key = `${armour}${fine}`;
  const shape =
    shapesAlive.get(key) ??
    model(
      human(
        alive(0x4e3020, 0x9a958a, 0x2c3440, 0x741a14, armour),
        [
          [
            [0.29, 1.11, 0.18],
            [0.58, 1.215, 0.02],
          ],
          [
            [0.01, 1.12, 0.262],
            [0.3, 1.19, 0.12],
          ],
        ],
        (_head, [cx, cy]) => [
          // Kúpená vesta vystupuje z bundy, preto má skutočnú hranu.
          ...(armour ? [1.13, 1.22, 1.3] : []).map((y, i): Blob => ({
            a: [cx - 0.005, y, -0.092 + i * 0.006],
            b: [cx - 0.005, y, 0.092 - i * 0.006],
            ra: 0.137,
            rb: 0.137,
            bone: SPINE,
            paint: 'vest',
            soft: 0.02,
          })),
          // Červená šatka okolo krku, uzol a dva cípy.
          ...Array.from({ length: 8 }, (_, i): Blob => {
            const spot = (n: number): V3 => {
              const a = (n / 8) * Math.PI * 2;
              return [
                cx + 0.022 + Math.cos(a) * 0.082,
                cy + 0.2 - Math.cos(a) * 0.028,
                Math.sin(a) * 0.084,
              ];
            };
            return {
              a: spot(i),
              b: spot(i + 1),
              ra: 0.033,
              rb: 0.033,
              bone: SPINE,
              paint: 'scarf',
              soft: 0.014,
            };
          }),
          {
            a: [cx + 0.12, cy + 0.15, 0.004],
            b: [cx + 0.132, cy + 0.08, 0.018],
            ra: 0.034,
            rb: 0.026,
            bone: SPINE,
            paint: 'scarf',
            soft: 0.012,
          },
          {
            a: [cx + 0.125, cy + 0.14, -0.012],
            b: [cx + 0.137, cy + 0.03, -0.03],
            ra: 0.024,
            rb: 0.014,
            bone: SPINE,
            paint: 'scarf',
            soft: 0.008,
          },
          // Postavený golier a klopy koženej bundy.
          ...SIDES.flatMap((side): Blob[] => {
            const flap = (a: V3, b: V3, ra: number, rb: number): Blob => ({
              a: [a[0], a[1], a[2] * side],
              b: [b[0], b[1], b[2] * side],
              ra,
              rb,
              bone: SPINE,
              paint: 'lapel',
              soft: 0.012,
            });
            return [
              flap([cx - 0.1, cy + 0.2, 0], [cx - 0.03, cy + 0.2, 0.1], 0.03, 0.03),
              flap([cx - 0.03, cy + 0.2, 0.1], [cx + 0.07, cy + 0.145, 0.1], 0.03, 0.026),
              ...(armour
                ? []
                : [
                    flap(
                      [cx + 0.075, cy + 0.135, 0.095],
                      [cx + 0.125, cy + 0.03, 0.1],
                      0.026,
                      0.026,
                    ),
                    flap(
                      [cx + 0.125, cy + 0.03, 0.1],
                      [cx + 0.118, cy - 0.07, 0.068],
                      0.024,
                      0.012,
                    ),
                  ]),
            ];
          }),
          // Batoh: telo, priehradka vzadu, zrolovaná deka na vrchu a popruhy cez plecia.
          ...[1.08, 1.2, 1.31].map((y): Blob => ({
            a: [-0.185, y, -0.09],
            b: [-0.185, y, 0.09],
            ra: 0.095,
            rb: 0.095,
            bone: SPINE,
            paint: 'pack',
            soft: 0.05,
          })),
          {
            a: [-0.285, 1.13, -0.055],
            b: [-0.285, 1.13, 0.055],
            ra: 0.058,
            rb: 0.058,
            bone: SPINE,
            paint: 'pouch',
            soft: 0.012,
          },
          {
            a: [-0.2, 1.435, -0.17],
            b: [-0.2, 1.435, 0.17],
            ra: 0.058,
            rb: 0.058,
            bone: SPINE,
            paint: 'plate',
            soft: 0.01,
          },
          ...SIDES.flatMap((side): Blob[] => [
            {
              a: [-0.13, 1.42, side * 0.12],
              b: [0.07, 1.45, side * 0.125],
              ra: 0.026,
              rb: 0.024,
              bone: SPINE,
              paint: 'strap',
              soft: 0.012,
            },
            {
              a: [0.07, 1.45, side * 0.125],
              b: [0.158, 1.26, side * 0.105],
              ra: 0.024,
              rb: 0.022,
              bone: SPINE,
              paint: 'strap',
              soft: 0.012,
            },
          ]),
        ],
        true,
      ),
      fine ? 0.5 : 1,
    );
  shapesAlive.set(key, shape);
  const figure = new Figure(shape);
  if (fine) figure.mood(FABRIC);
  figure.hold('pistol');
  const guns = new Map<WeaponId, THREE.Mesh>();
  for (const id of weapons) {
    const mesh = weapon(id);
    mesh.position.set(0.365, -0.185, 0.115);
    mesh.scale.setScalar(1.35);
    figure.arms.add(mesh);
    guns.set(id, mesh);
  }
  /** Pevné kúsky výstroja na kosti; súradnice sú v pokojovej póze celej postavy. */
  const wear = (bone: number, kit: Kit, material: THREE.Material = LIT) => {
    const mesh = kit.mesh(material);
    mesh.castShadow = fine;
    mesh.scale.setScalar(shape.tall);
    mesh.position.copy(shape.joints[bone]!).negate();
    figure.bones[bone]!.add(mesh);
  };
  // Vrecká na zásobníky, pracky a opasok sú vlastné kúsky, aby mali hrany.
  const gear = new Kit(true);
  if (armour) {
    // Kúpené pancierovanie: plát na hrudi, chrániče pliec a kolien.
    gear.soft(PLATE, 0.05, 0.185, 0.235, 0.17, 1.165, 0, 0.022);
    gear.soft(shade(PLATE, 0.75), 0.05, 0.03, 0.2, 0.175, 1.262, 0, 0.012);
    SIDES.forEach((side, i) => {
      const cup = new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, 1.45);
      wear(
        ARM[i]!,
        new Kit(true).add(cup.scale(0.092, 0.092, 0.1), PLATE, -0.002, 1.408, side * 0.236, [
          side * 0.7,
          0,
          0,
        ]),
      );
      const knee = new THREE.SphereGeometry(1, 20, 12).scale(0.04, 0.088, 0.064);
      wear(SHIN[i]!, new Kit(true).add(knee, PLATE, 0.074, 0.5, side * 0.13));
    });
    for (const z of [-0.09, 0, 0.09])
      gear
        .soft(0x46402f, 0.05, 0.1, 0.072, 0.178, 1.055, z, 0.012)
        .soft(0x38331f, 0.056, 0.034, 0.078, 0.18, 1.13, z, 0.01)
        .soft(0x0f0f10, 0.006, 0.014, 0.016, 0.21, 1.134, z, 0.003);
    gear
      .soft(0x17181a, 0.012, 0.016, 0.21, 0.182, 1.205, 0, 0.005)
      .soft(0x17181a, 0.012, 0.016, 0.19, 0.182, 1.25, 0, 0.005)
      // Vysielačka na hrudi.
      .soft(0x1b1d20, 0.032, 0.085, 0.045, 0.202, 1.23, -0.072, 0.008)
      .tube(0x0f1011, 0.0045, 0.1, 0.202, 1.31, -0.084, 6);
    wear(SPINE, gear);
  }
  SIDES.forEach((side, i) => {
    const z = side * 0.115;
    // Na pravom stehne puzdro na popruhoch.
    if (i)
      wear(
        THIGH[i]!,
        new Kit(true)
          .soft(0x191512, 0.075, 0.16, 0.034, 0.03, 0.7, z + 0.1, 0.012)
          .soft(0x191512, 0.05, 0.12, 0.014, 0.02, 0.84, z + 0.096, 0.005)
          .soft(0x0f0f10, 0.04, 0.05, 0.026, 0.015, 0.85, z + 0.106, 0.008),
      );
    // Podrážka, opätok a šnúrky.
    const foot = side * 0.165;
    const boot = new Kit(true)
      .soft(0x14120f, 0.25, 0.026, 0.098, 0.052, -0.002, foot, 0.012, [0, -side * 0.1, 0])
      .soft(0x14120f, 0.075, 0.034, 0.092, -0.058, -0.002, side * 0.154, 0.01);
    for (let k = 0; k < 5; k++)
      boot.soft(
        0x16110c,
        0.012,
        0.009,
        0.05,
        0.088 - k * 0.022,
        0.096 + k * 0.024 + (k > 2 ? (k - 2) * 0.014 : 0),
        side * 0.162,
        0.004,
        [0, 0, 0.5],
      );
    wear(SHIN[i]!, boot);
  });
  const lamp = shoulderLamp();
  lamp.position.copy(figure.lamp);
  figure.bones[SPINE]!.add(lamp);
  return { figure, guns };
}

export function helicopter() {
  const kit = new Kit();
  const olive = 0x7c8a4a;
  const metal = 0x3a4054;
  const egg = (color: number, r: V3, at: V3) =>
    kit.add(new THREE.SphereGeometry(1, 28, 18).scale(...r), color, ...at);
  // Trup z dvoch vajec, kabína zo skla, chvost sa zužuje.
  egg(olive, [1.75, 0.95, 0.95], [-0.2, 1.65, 0]);
  egg(shade(olive, 0.9), [1.2, 0.5, 0.62], [-0.5, 2.4, 0]);
  egg(0x1c2c40, [1.02, 0.78, 0.86], [0.78, 1.78, 0]);
  egg(shade(olive, 0.8), [0.7, 0.3, 0.55], [1.1, 1.06, 0]);
  kit.tube(shade(olive, 0.85), 0.34, 3.4, -2.9, 0.3, 0, 18, 0.13, [0, 0, Math.PI / 2 - 0.06]);
  kit.soft(shade(olive, 0.7), 0.6, 1.25, 0.1, -4.55, 1.95, 0, 0.05, [0, 0, 0.35]);
  kit.soft(shade(olive, 0.7), 0.42, 0.07, 1.3, -4.2, 2, 0, 0.03);
  kit.tube(metal, 0.1, 0.55, -0.2, 2.75, 0, 14);
  for (const z of [-0.95, 0.95]) {
    kit.add(new THREE.CapsuleGeometry(0.055, 2.9, 4, 10).rotateZ(Math.PI / 2), metal, 0, 0.12, z);
    kit.add(new THREE.SphereGeometry(0.055, 8, 6), metal, 1.5, 0.16, z);
    for (const x of [-0.75, 0.75])
      kit.tube(metal, 0.04, 0.95, x, 0.12, z * 0.86, 8, 0.04, [z * -0.28, 0, 0]);
    kit.soft(shade(olive, 0.75), 0.95, 0.95, 0.05, -0.55, 1.25, z * 0.93, 0.02);
  }
  const blade = (kit: Kit, long: number, wide: number, turn: number) =>
    kit.add(
      new THREE.CylinderGeometry(1, 1, 0.045, 20).scale(long, 1, wide).rotateY(turn),
      0x22252c,
    );
  const rotor = new Kit();
  blade(rotor, 3.8, 0.15, 0);
  blade(rotor, 3.8, 0.15, Math.PI / 2);
  const spin = rotor.tube(metal, 0.2, 0.16, 0, -0.08, 0, 14).mesh();
  spin.position.set(-0.2, 3.3, 0);
  const tail = new Kit();
  blade(tail, 0.62, 0.06, 0);
  blade(tail, 0.62, 0.06, Math.PI / 2);
  const back = tail.mesh();
  back.rotation.x = Math.PI / 2;
  back.position.set(-4.6, 2.65, 0.12);
  const group = new THREE.Group();
  group.add(kit.mesh(), spin, back);
  return { group, rotor: spin };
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
