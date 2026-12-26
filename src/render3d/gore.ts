import * as THREE from 'three';
import { noise } from './body';

const MARKS = 600;
const BITS = 500;
/** Strana jedného vzoru fľaku v textúre (dva krát dva vzory). */
const SIZE = 160;

export const BLOOD = 0x30050a;
export const ACID = 0x35501a;
export const SOOT = 0x0b0a09;

/** Vzory fľakov: kaluž, fŕkance, šmuha v smere +x a začadená zem. */
export const [POOL, SPATTER, STREAK, SCORCH] = [0, 1, 2, 3];

interface Bit {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  /** Sploštenie: kvapka je guľatá, úlomok nepravidelný. */
  flat: number;
  color: THREE.Color;
  age: number;
  life: number;
  /** Po dopade nechá škvrnu. */
  stain: boolean;
}

export interface Burst {
  count: number;
  color: number;
  speed: number;
  life: number;
  size: number;
  stain?: boolean;
  /** So smerom letia len jedným vejárom. */
  angle?: number;
}

const rand = (i: number) => Math.abs(Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1;

/** Fľaky ako zliate kvapky: každá pridá svoje pole a okraj je tam, kde súčet prekročí prah. */
function patterns(): THREE.DataTexture {
  const side = SIZE * 2;
  const data = new Uint8Array(side * side * 4);
  type Drop = [x: number, y: number, r: number, stretch: number];
  const sets: Drop[][] = [[], [], [], []];
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const far = Math.sqrt(i / 9) * 0.36;
    sets[POOL]!.push([Math.cos(a) * far, Math.sin(a) * far * 0.8, 0.1 + rand(i) * 0.06, 1]);
  }
  // Výbežky, ktorými kaluž steká, a kvapky okolo nej.
  for (let i = 0; i < 16; i++) {
    const a = rand(i + 20) * Math.PI * 2;
    const far = 0.5 + rand(i + 30) * 0.36;
    sets[POOL]!.push([Math.cos(a) * far, Math.sin(a) * far, 0.015 + rand(i + 60) * 0.035, 1]);
  }
  for (let i = 0; i < 46; i++) {
    const a = rand(i + 40) * Math.PI * 2;
    const far = rand(i + 90) * 0.86;
    sets[SPATTER]!.push([
      Math.cos(a) * far,
      Math.sin(a) * far,
      0.012 + rand(i + 170) * (1 - far) * 0.05,
      1,
    ]);
  }
  sets[SPATTER]!.push([0.05, 0, 0.13, 1]);
  for (let i = 0; i < 26; i++) {
    const along = rand(i + 140);
    sets[STREAK]!.push([
      -0.75 + along * 1.5,
      (rand(i + 200) - 0.5) * (0.12 + along * 0.6),
      0.075 * (1.15 - along),
      2.6,
    ]);
  }
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    sets[SCORCH]!.push([Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0.24, 1]);
  }
  const step = (low: number, high: number, v: number) => {
    const t = Math.min(1, Math.max(0, (v - low) / (high - low)));
    return t * t * (3 - 2 * t);
  };
  sets.forEach((drops, k) => {
    for (let j = 0; j < SIZE; j++)
      for (let i = 0; i < SIZE; i++) {
        const [px, py] = [(i / (SIZE - 1)) * 2 - 1, (j / (SIZE - 1)) * 2 - 1];
        // Zvlnenie: okraj sa vpíja do nerovností zeme.
        const x =
          px + (noise([px, py, k], 3.2) - 0.5) * 0.3 + (noise([px, py, k], 11) - 0.5) * 0.07;
        const y =
          py + (noise([py, px, k], 3.4) - 0.5) * 0.3 + (noise([py, px, k], 12) - 0.5) * 0.07;
        let sum = 0;
        for (const [dx, dy, r, stretch] of drops) {
          const d = ((x - dx) / stretch) ** 2 + (y - dy) ** 2;
          sum += (r * r) / (d + 1e-4);
        }
        const soft = k === SCORCH;
        const edge = 1 - step(0.86, 1, Math.max(Math.abs(px), Math.abs(py)));
        const wisp = soft ? 0.35 + 1.3 * noise([px, py, 5], 5) * noise([px, py, 7], 14) * 2 : 1;
        const alpha =
          edge * (soft ? 0.9 * step(0.5, 3.6, sum * wisp) : 0.93 * step(0.85, 1.25, sum));
        // Okraj zasychá prvý, preto je tmavší.
        const tone = soft
          ? 1
          : (0.45 + 0.4 * step(1.1, 2.8, sum)) * (0.7 + 0.5 * noise([px, py, 9], 6));
        const at = ((j + (k >> 1) * SIZE) * side + i + (k & 1) * SIZE) * 4;
        data.set([255 * tone, 255 * tone, 255 * tone, 255 * alpha], at);
      }
  });
  const map = new THREE.DataTexture(data, side, side);
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

/** Kvapky a úlomky vo vzduchu a fľaky, ktoré sa na zemi pomaly rozlejú a zaschnú. */
export class Gore {
  readonly group = new THREE.Group();
  private bits: Bit[] = [];
  private readonly drops: THREE.InstancedMesh;
  private readonly marks: THREE.InstancedMesh;
  /** Vzor, čas vzniku, ako rýchlo sa rozlieva a koľko stmavne. */
  private readonly look = new THREE.InstancedBufferAttribute(new Float32Array(MARKS * 4), 4);
  private readonly clock = { value: 0 };
  private used = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly at = new THREE.Vector3();
  private readonly size = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly c = new THREE.Color();

  constructor() {
    this.drops = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshLambertMaterial(),
      BITS,
    );
    const plane = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    plane.setAttribute('look', this.look);
    const material = new THREE.MeshLambertMaterial({
      map: patterns(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.clock = this.clock;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute vec4 look;\nuniform float clock;\nvarying float vDry;',
        )
        .replace(
          '#include <uv_vertex>',
          `vMapUv = uv * 0.5 + vec2(mod(look.x, 2.0), floor(look.x * 0.5)) * 0.5;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float past = clock - look.y;
          transformed.xz *= 1.0 - 0.6 * exp(-past * look.z);
          vDry = look.w * (1.0 - exp(-past * 0.09));`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vDry;')
        .replace(
          '#include <color_fragment>',
          '#include <color_fragment>\ndiffuseColor.rgb *= 1.0 - vDry;',
        );
    };
    this.marks = new THREE.InstancedMesh(plane, material, MARKS);
    this.marks.receiveShadow = true;
    this.drops.setColorAt(0, this.c);
    this.marks.setColorAt(0, this.c);
    this.drops.count = this.marks.count = 0;
    this.drops.frustumCulled = this.marks.frustumCulled = false;
    this.group.add(this.drops, this.marks);
  }

  /** Úlomky alebo kvapky vyletia od bodu (v jednotkách scény). */
  burst(x: number, z: number, one: Burst): void {
    for (let i = 0; i < one.count && this.bits.length < BITS; i++) {
      const a =
        one.angle === undefined
          ? Math.random() * Math.PI * 2
          : one.angle + (Math.random() - 0.5) * 1.3;
      const v = one.speed * (0.4 + Math.random() * 0.8);
      this.bits.push({
        x,
        y: 1,
        z,
        vx: Math.cos(a) * v,
        vy: 1 + Math.random() * one.speed * 0.5,
        vz: Math.sin(a) * v,
        // Veľa drobných a len pár veľkých.
        size: one.size * (0.35 + Math.random() ** 2 * 0.9),
        flat: one.stain ? 1 : 0.35 + Math.random() * 0.5,
        color: new THREE.Color(one.color).multiplyScalar(0.7 + Math.random() * 0.5),
        age: 0,
        life: one.life,
        stain: !!one.stain,
      });
    }
  }

  /** `spread` je rýchlosť rozlievania, `turn` natočenie vzoru v smere pohybu. */
  stain(
    x: number,
    z: number,
    size: number,
    color: THREE.Color | number,
    pattern = POOL,
    spread = 9,
    turn = Math.random() * 6,
  ): void {
    const i = this.used++ % MARKS;
    this.q.setFromAxisAngle(this.at.set(0, 1, 0), -turn);
    this.m.compose(
      this.at.set(x, 0.045, z),
      this.q,
      this.size.set(size, 1, size * (0.7 + Math.random() * 0.3)),
    );
    this.marks.setMatrixAt(i, this.m);
    this.marks.setColorAt(i, this.c.set(color));
    this.look.setXYZW(i, pattern, this.clock.value, spread, pattern === SCORCH ? 0 : 0.6);
    this.marks.count = Math.min(MARKS, this.used);
    this.marks.instanceMatrix.needsUpdate = this.look.needsUpdate = true;
    this.marks.instanceColor!.needsUpdate = true;
  }

  update(dt: number): void {
    this.clock.value += dt;
    if (!this.bits.length && !this.drops.count) return;
    const slow = Math.exp(-2.5 * dt);
    let kept = 0;
    for (const q of this.bits) {
      q.age += dt;
      q.vy -= 18 * dt;
      q.vx *= slow;
      q.vz *= slow;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.z += q.vz * dt;
      if (q.y < 0.06) {
        if (q.stain) {
          const speed = Math.hypot(q.vx, q.vz);
          const fast = speed > 2.5;
          const size = q.size * (fast ? 4 : 3.6);
          this.stain(q.x, q.z, size, q.color, fast ? STREAK : SPATTER, 14, Math.atan2(q.vz, q.vx));
          continue;
        }
        q.y = 0.06;
        q.vy *= -0.3;
        q.vx *= 0.7;
        q.vz *= 0.7;
      }
      if (q.age >= q.life) continue;
      this.bits[kept] = q;
      this.draw(q, kept++);
    }
    this.bits.length = this.drops.count = kept;
    this.drops.instanceMatrix.needsUpdate = this.drops.instanceColor!.needsUpdate = true;
  }

  /** Kvapka sa v lete natiahne, úlomok sa prevaľuje. */
  private draw(q: Bit, i: number): void {
    const size = q.size * Math.min(1, (q.life - q.age) * 6);
    const speed = Math.hypot(q.vx, q.vy, q.vz);
    if (q.stain) {
      this.q.setFromUnitVectors(
        this.at.set(1, 0, 0),
        this.dir.set(q.vx, q.vy, q.vz).divideScalar(speed || 1),
      );
      const long = 1 + Math.min(2.6, speed * 0.28);
      this.size.set(size * long, size / Math.sqrt(long), size / Math.sqrt(long));
    } else {
      this.q.setFromAxisAngle(this.dir.set(0.6, 0.6, 0.53), q.age * 11 * q.flat + i);
      this.size.set(size, size * q.flat, size * (1.4 - q.flat));
    }
    this.m.compose(this.at.set(q.x, q.y, q.z), this.q, this.size);
    this.drops.setMatrixAt(i, this.m);
    this.drops.setColorAt(i, q.color);
  }
}
