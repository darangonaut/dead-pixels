import * as THREE from 'three';
import backPicture from '@/assets/back.webp';
import overPicture from '@/assets/over.webp';
import streetPicture from '@/assets/street.webp';

/** Šírka ku výške kresieb pozadia a hrdinu. */
const WIDE = 1.5;
const TALL = 2 / 3;
/** Po tomto čase bez pohybu myši baterka blúdi sama (s). */
const IDLE = 3;

interface Eye {
  readonly pointer: { x: number; y: number; fresh: boolean };
  light(x: number, y: number, power: number): void;
}

const NOISE = /* glsl */ `
  float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float cloud(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(grain(i), grain(i + vec2(1.0, 0.0)), f.x),
      mix(grain(i + vec2(0.0, 1.0)), grain(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  // Čo na kresbe samo svieti: oheň, okno, oči, baterka.
  float ember(vec3 c) { return smoothstep(0.12, 0.4, c.r - c.b) * smoothstep(0.2, 0.5, c.r); }
`;

/** Kresba na obdĺžniku obrazovky; `box` je stred a polovičná veľkosť v súradniciach -1 až 1. */
function layer(
  url: string,
  uniforms: Record<string, THREE.IUniform>,
  fragment: string,
): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      uniform vec4 box; varying vec2 at;
      void main() { at = uv; gl_Position = vec4(box.xy + position.xy * box.zw, 0.0, 1.0); }`,
    fragmentShader: NOISE + fragment,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  const map = new THREE.TextureLoader().load(url, () => (mesh.visible = true));
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  uniforms.picture = { value: map };
  return mesh;
}

/** Ako kresbu orezať, aby vyplnila okno: `crop` je veľkosť výrezu, `hold` bod, ktorý sa nehýbe. */
const COVER = /* glsl */ `
  uniform sampler2D picture; uniform vec2 crop, hold, drift; uniform float time, aspect;
  varying vec2 at;
  vec2 place(vec2 p) { return hold + (p - hold) * crop + drift; }
`;

function cover(aspect: number, zoom: number, crop: THREE.Vector2): void {
  crop.set(Math.min(1, aspect / WIDE), Math.min(1, WIDE / aspect)).divideScalar(zoom);
}

/** Úvod: tmavá ulica, hrdina zozadu a baterka, ktorá ide za myšou. */
export class Street {
  readonly scene = new THREE.Scene();
  private readonly shared = {
    time: { value: 0 },
    aspect: { value: 1 },
    power: { value: 1 },
    /** Kam svieti a odkiaľ (0 až 1, y nahor). */
    aim: { value: new THREE.Vector2(0.45, 0.45) },
    from: { value: new THREE.Vector2(0.8, 0.5) },
  };
  private readonly ground = {
    ...this.shared,
    box: { value: new THREE.Vector4(0, 0, 1, 1) },
    crop: { value: new THREE.Vector2(1, 1) },
    hold: { value: new THREE.Vector2(0.5, 0.4) },
    drift: { value: new THREE.Vector2() },
  };
  private readonly hero = { ...this.shared, box: { value: new THREE.Vector4(0, 0, 1, 1) } };
  private moved = -IDLE;

  constructor(private readonly eye: Eye) {
    const street = layer(
      streetPicture,
      this.ground,
      COVER +
        /* glsl */ `
      uniform vec2 aim, from; uniform float power;
      float rain(vec2 p, float size, float speed) {
        p.x += p.y * 0.06;
        vec2 cell = vec2(p.x * size, p.y * size * 0.09 + time * speed);
        cell.y += grain(vec2(floor(cell.x), 3.0)) * 9.0;
        float on = step(0.72, grain(floor(cell)));
        vec2 f = fract(cell);
        return on * smoothstep(0.12, 0.0, abs(f.x - 0.5)) * smoothstep(0.0, 0.5, f.y) * step(f.y, 0.6);
      }
      void main() {
        vec2 uv = place(at);
        // Nad ohňom sa chveje vzduch.
        float heat = smoothstep(0.13, 0.0, length((uv - vec2(0.165, 0.45)) * vec2(1.5, 0.8)));
        uv += heat * 0.006 * (vec2(cloud(uv * 60.0 - vec2(0.0, time * 6.0)), cloud(uv * 60.0 + 9.0 - vec2(0.0, time * 6.0))) - 0.5);
        vec3 art = texture2D(picture, uv).rgb;
        float own = ember(art);
        float flame = 0.8 + 0.2 * sin(time * 11.0) * sin(time * 7.3);
        vec3 color = art * vec3(0.1, 0.13, 0.2) + art * own * (heat > 0.0 ? flame : 0.75);
        // Kruh svetla; aim je v okne, preto treba vyrovnať pomer strán.
        vec2 wide = vec2(aspect, 1.0);
        float d = length((at - aim) * wide);
        float edge = 0.23 + 0.012 * cloud(vec2(atan(at.y - aim.y, at.x - aim.x) * 4.0, 1.0));
        float spot = smoothstep(edge, edge * 0.55, d);
        color += art * vec3(1.35, 1.12, 0.78) * (spot + 0.13 * smoothstep(0.7, 0.1, d)) * power;
        // Lúč v daždi.
        vec2 a = from * wide, b = aim * wide, p = at * wide;
        vec2 way = b - a;
        float t = dot(p - a, way) / max(dot(way, way), 0.0001);
        float off = abs((p.x - a.x) * way.y - (p.y - a.y) * way.x) / max(length(way), 0.0001);
        float width = mix(0.012, edge * 0.8, clamp(t, 0.0, 1.0));
        float beam = smoothstep(width, width * 0.35, off) * smoothstep(0.0, 0.04, t) * smoothstep(1.0, 0.55, t);
        beam *= 0.65 + 0.35 * cloud(p * 5.0 + vec2(time * 0.25, -time * 0.1));
        color += vec3(1.0, 0.86, 0.6) * beam * 0.075 * power;
        float wet = rain(p, 55.0, 2.6) + 0.6 * rain(p + 4.0, 95.0, 3.4);
        color += vec3(0.5, 0.6, 0.75) * wet * (0.02 + 0.22 * max(spot, beam * 0.6) * power);
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
    );
    const hero = layer(
      backPicture,
      this.hero,
      /* glsl */ `
      uniform sampler2D picture; uniform vec2 aim, from; uniform float power;
      varying vec2 at;
      void main() {
        vec4 art = texture2D(picture, at);
        // Svetlo sa vracia od toho, na čo svieti: čím bližšie k nemu, tým viac.
        float back = smoothstep(0.7, 0.1, distance(aim, from)) * power;
        vec3 color = art.rgb * (vec3(0.3, 0.34, 0.42) + vec3(0.32, 0.26, 0.17) * back);
        gl_FragColor = vec4(color, art.a);
        #include <colorspace_fragment>
      }`,
    );
    hero.renderOrder = 1;
    this.scene.add(street, hero);
  }

  resize(aspect: number): void {
    this.shared.aspect.value = aspect;
    cover(aspect, 1.04, this.ground.crop.value);
  }

  update(dt: number, time: number): void {
    const { pointer } = this.eye;
    if (pointer.fresh) this.moved = time;
    pointer.fresh = false;
    const auto = time - this.moved > IDLE;
    const at = auto
      ? { x: Math.sin(time * 0.33) * 0.62 - 0.08, y: Math.sin(time * 0.21) * 0.16 - 0.08 }
      : pointer;
    const { aim, from, power, aspect } = this.shared;
    const k = 1 - Math.exp(-7 * dt);
    aim.value.x += ((at.x + 1) / 2 - aim.value.x) * k;
    aim.value.y += ((at.y + 1) / 2 - aim.value.y) * k;
    this.shared.time.value = time;
    power.value = Math.sin(time * 1.7) + Math.sin(time * 4.3) > 1.86 ? 0.25 : 1;
    // Pozadie a hrdina sa posúvajú opačne, tak má kresba hĺbku.
    const lean = aim.value.x - 0.5;
    this.ground.drift.value.set(lean * 0.02, (aim.value.y - 0.5) * 0.01);
    // Záber od pása hore: ľavá ruka so zbraňou je na kresbe otočená naopak a musí ostať pod okrajom.
    const high = 1.82;
    const wide = (high * TALL) / aspect.value;
    const x = 0.97 - wide * 0.49 - lean * 0.02;
    const y = 0.66 - high + Math.sin(time * 1.4) * 0.003;
    this.hero.box.value.set(x, y, wide, high);
    // Kde na kresbe drží baterku.
    from.value.set((x + (0.705 * 2 - 1) * wide + 1) / 2, (y + (0.782 * 2 - 1) * high + 1) / 2);
    this.eye.light(aim.value.x, aim.value.y, power.value);
  }
}

/** Koniec: hrdina leží na ceste, baterka dohasína a mŕtvi stoja v hmle nad ním. */
export class Fallen {
  readonly scene = new THREE.Scene();
  private readonly uniforms = {
    time: { value: 0 },
    aspect: { value: 1 },
    power: { value: 1 },
    fade: { value: 0 },
    box: { value: new THREE.Vector4(0, 0, 1, 1) },
    crop: { value: new THREE.Vector2(1, 1) },
    hold: { value: new THREE.Vector2(0.45, 0.56) },
    drift: { value: new THREE.Vector2() },
  };
  private age = 0;

  constructor(private readonly eye: Eye) {
    this.scene.add(
      layer(
        overPicture,
        this.uniforms,
        COVER +
          /* glsl */ `
        uniform float power, fade;
        void main() {
          vec2 uv = place(at);
          vec3 art = texture2D(picture, uv).rgb;
          // Bliká len to, na čo svieti baterka; mesačné odlesky ostávajú.
          float warm = smoothstep(0.02, 0.16, art.r - art.b);
          vec3 color = art * mix(1.0, power, warm * 0.85);
          float mist = cloud(uv * vec2(4.0, 7.0) + vec2(time * 0.07, 0.0)) * cloud(uv * vec2(9.0, 13.0) - vec2(time * 0.11, 0.0));
          float band = smoothstep(0.42, 0.55, uv.y) * smoothstep(0.95, 0.6, uv.y) * smoothstep(0.35, 0.65, uv.x);
          color += mix(vec3(0.05, 0.07, 0.1), vec3(0.16, 0.1, 0.05) * power, smoothstep(0.35, 0.0, distance(uv, vec2(0.68, 0.55)))) * mist * band;
          gl_FragColor = vec4(color * fade, 1.0);
          #include <colorspace_fragment>
        }`,
      ),
    );
  }

  /** Pri každom otvorení sa vynorí z tmy odznova. */
  reset(): void {
    this.age = 0;
  }

  resize(aspect: number): void {
    this.uniforms.aspect.value = aspect;
  }

  update(dt: number, time: number): void {
    const { pointer } = this.eye;
    const u = this.uniforms;
    this.age += dt;
    u.time.value = time;
    u.fade.value = Math.min(1, this.age / 1.6) ** 1.5;
    u.power.value = Math.sin(time * 1.3) + Math.sin(time * 5.7) > 1.7 ? 0.3 : 1;
    // Pomalé priblíženie k ležiacemu.
    cover(u.aspect.value, 1.03 + 0.05 * (1 - Math.exp(-this.age / 14)), u.crop.value);
    u.drift.value.set(pointer.x * 0.008, pointer.y * 0.004);
  }
}
