import * as THREE from 'three';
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

/** Farby sú vo vrcholoch, takže celé mesto aj postavy vystačia s dvoma materiálmi. */
export const LIT = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
export const GLOW = new THREE.MeshBasicMaterial({ vertexColors: true });

/** Skladá model z jednoduchých tvarov do jednej geometrie s farbami. */
export class Kit {
  private parts: THREE.BufferGeometry[] = [];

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
    const c = new THREE.Color(color);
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
