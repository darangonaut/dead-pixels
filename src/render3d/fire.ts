import * as THREE from 'three';

const LIMIT = 1100;
const KINDS = { fire: 0, smoke: 1, flash: 2, ember: 3 } as const;
export type Puff = keyof typeof KINDS;

interface Particle {
  kind: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  grow: number;
  age: number;
  life: number;
  seed: number;
}

const vertex = /* glsl */ `
  attribute vec4 look; // druh, vek 0 až 1, náhoda, veľkosť
  uniform float scale;
  varying vec3 vLook;
  void main() {
    vLook = look.xyz;
    vec4 at = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * at;
    gl_PointSize = min(look.w * scale / -at.z, 500.0);
  }`;

// Farby sú prednásobené priehľadnosťou: oheň svieti cez seba, dym zakrýva, stačí jedno kreslenie.
const fragment = /* glsl */ `
  varying vec3 vLook;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float kind = vLook.x, age = vLook.y, seed = vLook.z * 40.0;
    float a = seed + age * (kind < 0.5 ? 0.6 : 1.2);
    vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * p;
    float n = noise(q * 2.2 + seed) * 0.62 + noise(q * 5.0 - seed) * 0.38;
    float d = length(p);
    if (kind > 2.5) {
      float core = pow(max(0.0, 1.0 - d), 2.0) * (1.0 - age);
      gl_FragColor = vec4(vec3(1.0, 0.5, 0.12) * core * 1.6, 0.0);
    } else if (kind > 1.5) {
      float ray = pow(max(0.0, 1.0 - abs(q.x * q.y) * 9.0), 3.0);
      float core = pow(max(0.0, 1.0 - d), 1.6) * (0.55 + 0.7 * ray) * (1.0 - age);
      gl_FragColor = vec4(vec3(1.0, 0.8, 0.45) * core * 1.7, 0.0);
    } else if (kind > 0.5) {
      float body = smoothstep(1.0, 0.25, d + (n - 0.5) * 0.9);
      float alpha = body * 0.42 * (1.0 - age) * smoothstep(0.0, 0.15, age);
      gl_FragColor = vec4(vec3(0.045, 0.04, 0.038) * (0.6 + n) * alpha, alpha);
    } else {
      // Plameň: okraje vyhlodáva šum, od bielej po tmavočervenú chladne vekom.
      float heat = smoothstep(1.0, 0.05, d + (n - 0.42) * 1.25 + age * 0.45) * (1.0 - age * 0.75);
      vec3 c = mix(vec3(0.45, 0.05, 0.01), vec3(1.0, 0.36, 0.05), smoothstep(0.08, 0.42, heat));
      c = mix(c, vec3(1.0, 0.68, 0.34), smoothstep(0.45, 0.85, heat));
      float alpha = smoothstep(0.0, 0.3, heat) * (1.0 - age);
      // Čiastočné krytie: veľa plameňov cez seba sa inak sčíta do zelenožltej.
      gl_FragColor = vec4(c * alpha * 0.9, alpha * 0.55);
    }
  }`;

/** Oheň, dym a záblesky ako mäkké častice, všetky v jednom kreslení. */
export class Fire {
  readonly points: THREE.Points;
  private list: Particle[] = [];
  private readonly spots = new Float32Array(LIMIT * 3);
  private readonly looks = new Float32Array(LIMIT * 4);
  private readonly material = new THREE.ShaderMaterial({
    uniforms: { scale: { value: 1 } },
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.spots, 3));
    g.setAttribute('look', new THREE.BufferAttribute(this.looks, 4));
    g.setDrawRange(0, 0);
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  /** Veľkosť bodov závisí od výšky plátna v pixeloch a uhla kamery. */
  fit(height: number, fov: number): void {
    this.material.uniforms.scale!.value = height / (2 * Math.tan((fov * Math.PI) / 360));
  }

  /** `at` a `v` sú v jednotkách scény, `grow` je násobok veľkosti na konci. */
  add(
    kind: Puff,
    at: readonly [number, number, number],
    v: readonly [number, number, number],
    size: number,
    life: number,
    grow = 1,
  ): void {
    if (this.list.length >= LIMIT) return;
    const [x, y, z] = at;
    const [vx, vy, vz] = v;
    this.list.push({
      kind: KINDS[kind],
      x,
      y,
      z,
      vx,
      vy,
      vz,
      size,
      grow,
      age: 0,
      life,
      seed: Math.random(),
    });
  }

  /** Horiaci oheň na mieste: jazyky stúpajú, občas dym a iskra. */
  burn(x: number, y: number, z: number, size: number): void {
    const r = () => (Math.random() - 0.5) * size;
    this.add(
      'fire',
      [x + r(), y, z + r()],
      [r() * 0.4, 1.3 + Math.random() * 1.2, r() * 0.4],
      size * (0.8 + Math.random() * 0.5),
      0.45 + Math.random() * 0.35,
      0.45,
    );
    if (Math.random() < 0.16)
      this.add('smoke', [x, y + size, z], [r(), 1.4, r()], size * 1.3, 1.6, 2.4);
    if (Math.random() < 0.12)
      this.add('ember', [x + r(), y + size * 0.4, z + r()], [r() * 2, 2.4, r() * 2], 0.09, 1);
  }

  explode(x: number, z: number): void {
    this.add('flash', [x, 1.1, z], [0, 0, 0], 9, 0.14);
    for (let i = 0; i < 34; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 2 + Math.random() * 7;
      this.add(
        'fire',
        [x, 0.7, z],
        [Math.cos(a) * v, 1 + Math.random() * 4.5, Math.sin(a) * v],
        1 + Math.random() * 1.1,
        0.35 + Math.random() * 0.4,
        1.7,
      );
    }
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 0.8 + Math.random() * 2.5;
      this.add(
        'smoke',
        [x + Math.cos(a), 0.9, z + Math.sin(a)],
        [Math.cos(a) * v, 1.2 + Math.random(), Math.sin(a) * v],
        1.8,
        1.4 + Math.random() * 1.2,
        2.4,
      );
    }
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 6 + Math.random() * 12;
      this.add(
        'ember',
        [x, 0.8, z],
        [Math.cos(a) * v, 2 + Math.random() * 7, Math.sin(a) * v],
        0.16,
        0.5 + Math.random() * 0.7,
      );
    }
  }

  update(dt: number): void {
    const slow = Math.exp(-2.8 * dt);
    this.list = this.list.filter((q) => {
      q.age += dt;
      q.vx *= slow;
      q.vz *= slow;
      if (q.kind === KINDS.ember) q.vy -= 9 * dt;
      q.x += q.vx * dt;
      q.y = Math.max(0.05, q.y + q.vy * dt);
      q.z += q.vz * dt;
      return q.age < q.life;
    });
    this.list.forEach((q, i) => {
      const age = q.age / q.life;
      this.spots.set([q.x, q.y, q.z], i * 3);
      this.looks.set([q.kind, age, q.seed, q.size * (1 + (q.grow - 1) * age)], i * 4);
    });
    const g = this.points.geometry;
    g.setDrawRange(0, this.list.length);
    g.attributes.position!.needsUpdate = g.attributes.look!.needsUpdate = true;
  }
}
