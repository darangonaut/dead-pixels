import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Jeden pixel sveta v jednotkách scény; políčko (16 px) má dve jednotky. */
export const U = 1 / 8;
export const CELL = 2;

// Svetlo baterky ide takmer vodorovne a zem by pri bežnom výpočte ostala čierna.
// Mäkší prechod (half-Lambert) ju osvetlí a hranaté tvary si pritom nechajú rôzne odtiene.
THREE.ShaderChunk.lights_lambert_pars_fragment =
  THREE.ShaderChunk.lights_lambert_pars_fragment.replace(
    'saturate( dot( geometryNormal, directLight.direction ) )',
    'saturate( dot( geometryNormal, directLight.direction ) * 0.6 + 0.4 )',
  );

// Svetiel je v scéne stále pätnásť, no na jeden bod dosiahnu dve či tri. Zhasnuté a vzdialené
// sa preskočia skôr, než sa počíta útlm a dopad.
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(
  /pointLight = pointLights\[ i \];([\s\S]*?RE_Direct\([^;]*;)/,
  `pointLight = pointLights[ i ];
  directLight.direction = pointLight.position - geometryPosition;
  if ( pointLight.color.r + pointLight.color.b > 0.0 && ( pointLight.distance == 0.0
    || dot( directLight.direction, directLight.direction ) < pointLight.distance * pointLight.distance ) ) {
    $1
  }`,
);

/** Farby sú vo vrcholoch, takže celé mesto aj postavy vystačia s dvoma materiálmi. */
export const LIT = new THREE.MeshLambertMaterial({ vertexColors: true });
export const GLOW = new THREE.MeshBasicMaterial({ vertexColors: true });

/** Vyblednutá, špinavá farba. Sýte odtiene robia z hranatých modelov hračky. */
export function grim(color: number): THREE.Color {
  const c = new THREE.Color(color);
  const hsl = c.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  // Krv a varovná červená ostanú sýte, nech ich vidno.
  const red = hsl.h < 0.02 || hsl.h > 0.94;
  return c.setHSL(hsl.h, hsl.s * (red ? 0.75 : 0.32), hsl.l * 0.72, THREE.SRGBColorSpace);
}

/** Skladá model z jednoduchých tvarov do jednej geometrie s farbami. */
export class Kit {
  private parts: THREE.BufferGeometry[] = [];

  /** `vivid` = farby bez vyblednutia: svetlá a veci, ktoré má hráč zbadať. */
  constructor(private readonly vivid = false) {}

  add(
    geometry: THREE.BufferGeometry,
    color: number,
    x = 0,
    y = 0,
    z = 0,
    turn: [number, number, number] = [0, 0, 0],
  ): this {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.deleteAttribute('uv');
    if (turn.some(Boolean))
      g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)));
    g.translate(x, y, z);
    const c = this.vivid ? new THREE.Color(color) : grim(color);
    const count = g.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) c.toArray(colors, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(g);
    return this;
  }
  /** Kváder, `y` je jeho spodok. */
  box(
    color: number,
    w: number,
    h: number,
    d: number,
    x = 0,
    y = 0,
    z = 0,
    turn?: [number, number, number],
  ) {
    return this.add(new THREE.BoxGeometry(w, h, d), color, x, y + h / 2, z, turn);
  }
  /** Kváder so zaoblenými hranami (108 trojuholníkov), `y` je jeho spodok. */
  soft(
    color: number,
    w: number,
    h: number,
    d: number,
    x = 0,
    y = 0,
    z = 0,
    r = 0.08,
    turn?: [number, number, number],
  ) {
    const round = Math.min(r, w / 2.01, h / 2.01, d / 2.01);
    return this.add(new RoundedBoxGeometry(w, h, d, 1, round), color, x, y + h / 2, z, turn);
  }
  tube(
    color: number,
    r: number,
    h: number,
    x = 0,
    y = 0,
    z = 0,
    sides = 7,
    top = r,
    turn?: [number, number, number],
  ) {
    return this.add(new THREE.CylinderGeometry(top, r, h, sides), color, x, y + h / 2, z, turn);
  }
  /** Hrubo brúsená guľa. */
  rock(color: number, r: number, x = 0, y = 0, z = 0, detail = 0) {
    return this.add(new THREE.IcosahedronGeometry(r, detail), color, x, y, z);
  }
  /** Vodorovný trojuholník, body [x, z]. */
  tri(color: number, a: number[], b: number[], c: number[], y = 0) {
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([a[0]!, y, a[1]!, b[0]!, y, b[1]!, c[0]!, y, c[1]!], 3),
    );
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    return this.add(g, color);
  }
  get empty(): boolean {
    return this.parts.length === 0;
  }
  build(): THREE.BufferGeometry {
    const merged = mergeGeometries(this.parts);
    this.parts.forEach((g) => g.dispose());
    return merged;
  }
  mesh(material: THREE.Material = LIT, shadow = true): THREE.Mesh {
    const mesh = new THREE.Mesh(this.build(), material);
    mesh.castShadow = shadow;
    mesh.receiveShadow = material !== GLOW;
    return mesh;
  }
}

export const shade = (color: number, k: number): number =>
  new THREE.Color(color).multiplyScalar(k).getHex();

/** Nepravidelná kaluž s lalokmi a pár odstreknutými kvapkami, polomer asi 1. */
export function splat(seed = 0): THREE.BufferGeometry {
  const noise = (i: number) =>
    Math.abs(Math.sin((i + 1) * 12.9898 + seed * 78.233) * 43758.5453) % 1;
  const blob = (x: number, z: number, size: number, steps: number, rough: number) => {
    const points = Array.from({ length: steps }, (_, i) => {
      const a = (i / steps) * Math.PI * 2;
      const wave =
        Math.sin(a * 2 + noise(1) * 6) * 0.5 +
        Math.sin(a * 3 + noise(2) * 6) * 0.35 +
        Math.sin(a * 5 + noise(3) * 6) * 0.3;
      const r = size * (1 + wave * rough);
      return new THREE.Vector2(x + Math.cos(a) * r, z + Math.sin(a) * r * 0.85);
    });
    return new THREE.Shape(points);
  };
  const shapes = [blob(0, 0, 0.66, 30, 0.3)];
  for (const i of [0, 1, 2]) {
    const a = noise(4 + i) * Math.PI * 2;
    const r = 0.86 + noise(7 + i) * 0.2;
    shapes.push(blob(Math.cos(a) * r, Math.sin(a) * r, 0.05 + noise(10 + i) * 0.07, 7, 0.1));
  }
  return new THREE.ShapeGeometry(shapes).rotateX(-Math.PI / 2);
}
