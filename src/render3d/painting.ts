import * as THREE from 'three';
import backPicture from '@/assets/back.webp';
import dawnPicture from '@/assets/dawn.webp';
import heliPicture from '@/assets/heli.webp';
import overPicture from '@/assets/over.webp';
import planPicture from '@/assets/plan.webp';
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
  // Šikmé kvapky, fall je ako ďaleko už spadli.
  float rain(vec2 p, float size, float fall) {
    p.x += p.y * 0.06;
    vec2 cell = vec2(p.x * size, p.y * size * 0.09 + fall);
    cell.y += grain(vec2(floor(cell.x), 3.0)) * 9.0;
    float on = step(0.72, grain(floor(cell)));
    vec2 f = fract(cell);
    return on * smoothstep(0.12, 0.0, abs(f.x - 0.5)) * smoothstep(0.0, 0.5, f.y) * step(f.y, 0.6);
  }
  // Čo na kresbe samo svieti: oheň, okno, oči, baterka.
  float ember(vec3 c) { return smoothstep(0.12, 0.4, c.r - c.b) * smoothstep(0.2, 0.5, c.r); }
`;

/** Obdĺžnik na obrazovke; `box` je stred a polovičná veľkosť v súradniciach -1 až 1, `turn` natočenie. */
function sheet(
  uniforms: Record<string, THREE.IUniform>,
  fragment: string,
): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      uniform vec4 box; uniform float turn, aspect; varying vec2 at;
      void main() {
        at = uv;
        vec2 p = position.xy * box.zw * vec2(aspect, 1.0);
        p = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * p;
        gl_Position = vec4(box.xy + p / vec2(aspect, 1.0), 0.0, 1.0);
      }`,
    fragmentShader: NOISE + fragment,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  return mesh;
}

/** Kresba na takom obdĺžniku. Kým sa nenačíta, nevidno ju. */
function layer(url: string, uniforms: Record<string, THREE.IUniform>, fragment: string) {
  const mesh = sheet(uniforms, fragment);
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
        float wet = rain(p, 55.0, time * 2.6) + 0.6 * rain(p + 4.0, 95.0, time * 3.4);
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

/** Vrtuľník na kresbe: hlava rotora a zadný rotor (0 až 1, y nahor), dĺžka listov v šírkach kresby. */
const ROTOR = { x: 0.566, y: 0.891, long: 0.56, flat: 0.036 };
const TAIL = { x: 0.066, y: 0.706, long: 0.062 };
/** Ako dlho prilieta (s). */
const ARRIVE = 5;

/** Točiace sa listy: rozmazaný kruh, ktorý vidno zboku ako elipsu. */
const BLADES = /* glsl */ `
  uniform float time, speed; varying vec2 at;
  void main() {
    vec2 q = at * 2.0 - 1.0;
    float r = length(q);
    float blade = pow(abs(cos(atan(q.y, q.x) - time * speed)), 26.0);
    float disc = smoothstep(1.0, 0.94, r) * smoothstep(0.02, 0.12, r);
    float rim = smoothstep(0.9, 0.97, r) * smoothstep(1.0, 0.97, r);
    vec3 color = mix(vec3(0.012, 0.014, 0.02), vec3(0.5, 0.2, 0.07), rim * 0.6);
    gl_FragColor = vec4(color, disc * (0.16 + 0.68 * blade + 0.16 * rim));
    #include <colorspace_fragment>
  }`;

/** Výhra: nad mestom vychádza slnko a vrtuľník odváža hrdinu. */
export class Dawn {
  readonly scene = new THREE.Scene();
  private readonly shared = { time: { value: 0 }, aspect: { value: 1 }, turn: { value: 0 } };
  private readonly city = {
    time: this.shared.time,
    aspect: this.shared.aspect,
    box: { value: new THREE.Vector4(0, 0, 1, 1) },
    crop: { value: new THREE.Vector2(1, 1) },
    hold: { value: new THREE.Vector2(0.6, 0.55) },
    drift: { value: new THREE.Vector2() },
  };
  private readonly body = { ...this.shared, box: { value: new THREE.Vector4(0, 0, 1, 1) } };
  private readonly rotor = {
    ...this.shared,
    box: { value: new THREE.Vector4(0, 0, 1, 1) },
    speed: { value: 21 },
  };
  private readonly tail = {
    ...this.shared,
    box: { value: new THREE.Vector4(0, 0, 1, 1) },
    speed: { value: 33 },
  };
  private readonly heli = layer(
    heliPicture,
    this.body,
    /* glsl */ `
    uniform sampler2D picture; varying vec2 at;
    void main() {
      vec4 art = texture2D(picture, at);
      gl_FragColor = vec4(art.rgb * 0.85, art.a);
      #include <colorspace_fragment>
    }`,
  );
  private readonly blades = [sheet(this.tail, BLADES), sheet(this.rotor, BLADES)];
  private age = 0;

  constructor(private readonly eye: Eye) {
    const city = layer(
      dawnPicture,
      this.city,
      COVER +
        /* glsl */ `
      float near(vec2 uv, vec2 spot, float size) { return smoothstep(size, 0.0, length((uv - spot) * vec2(1.5, 1.0))); }
      // Stĺpec dymu nad ohňom sa hore rozširuje a uhýba doprava.
      float smoke(vec2 uv, vec2 fire) {
        vec2 p = uv - fire;
        return smoothstep(0.0, 0.05, p.y) * smoothstep(0.3, 0.12, p.y) * smoothstep(0.05, 0.0, abs(p.x - p.y * 0.12));
      }
      void main() {
        vec2 uv = place(at);
        vec2 a = vec2(0.273, 0.53), b = vec2(0.557, 0.513), c = vec2(0.808, 0.513);
        float rise = max(smoke(uv, a), max(smoke(uv, b), smoke(uv, c)));
        vec2 puff = uv * 26.0 - vec2(0.0, time * 1.1);
        uv += rise * 0.007 * (vec2(cloud(puff), cloud(puff + 7.0)) - 0.5);
        vec3 art = texture2D(picture, uv).rgb;
        float fire = near(uv, a, 0.045) + near(uv, b, 0.03) + near(uv, c, 0.03);
        vec3 color = art * (1.0 + fire * ember(art) * 0.7 * sin(time * 9.0) * sin(time * 6.1));
        color += vec3(0.5, 0.16, 0.04) * fire * (0.12 + 0.05 * sin(time * 8.0));
        // Slnko dýcha a hmla sa vlečie medzi domami.
        color += vec3(1.0, 0.42, 0.12) * near(uv, vec2(0.665, 0.53), 0.3) * (0.1 + 0.03 * sin(time * 0.7));
        float mist = cloud(uv * vec2(5.0, 11.0) + vec2(time * 0.06, 0.0)) * cloud(uv * vec2(11.0, 19.0) - vec2(time * 0.09, 0.0));
        float band = smoothstep(0.1, 0.35, uv.y) * smoothstep(0.55, 0.42, uv.y) * smoothstep(0.15, 0.4, uv.x);
        color += vec3(0.16, 0.15, 0.17) * mist * band;
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
    );
    this.heli.renderOrder = 1;
    this.blades.forEach((one) => {
      one.renderOrder = 2;
      one.visible = false;
    });
    this.scene.add(city, this.heli, ...this.blades);
  }

  /** Pri každom otvorení priletí odznova. */
  reset(): void {
    this.age = 0;
  }

  resize(aspect: number): void {
    this.shared.aspect.value = aspect;
    cover(aspect, 1.05, this.city.crop.value);
  }

  update(dt: number, time: number): void {
    const { pointer } = this.eye;
    const { aspect, turn } = this.shared;
    this.shared.time.value = time;
    // Prílet sa počíta, až keď je čo ukázať.
    if (this.heli.visible) this.age += dt;
    for (const one of this.blades) one.visible = this.heli.visible;
    const left = (1 - Math.min(1, this.age / ARRIVE)) ** 3;
    this.city.drift.value.set(pointer.x * 0.008, pointer.y * 0.005);

    const high = Math.min(0.56, aspect.value * 0.33) * (1 - left * 0.45);
    const wide = (high * WIDE) / aspect.value;
    const x = 0.42 - left * 2 + Math.sin(time * 0.45) * 0.015 - pointer.x * 0.015;
    const y = 0.3 + left * 0.25 + Math.sin(time * 0.9) * 0.018 - pointer.y * 0.01;
    // V rýchlosti sa predkloní, na mieste sa len kolíše.
    turn.value = -left * 0.16 + Math.sin(time * 0.7) * 0.014;
    this.body.box.value.set(x, y, wide, high);
    const [cos, sin] = [Math.cos(turn.value), Math.sin(turn.value)];
    const put = (box: THREE.Vector4, at: { x: number; y: number }, w: number, h: number) => {
      const [dx, dy] = [(at.x * 2 - 1) * high * WIDE, (at.y * 2 - 1) * high];
      box.set(x + (dx * cos - dy * sin) / aspect.value, y + dx * sin + dy * cos, w, h);
    };
    put(this.rotor.box.value, ROTOR, wide * 2 * ROTOR.long, high * 2 * WIDE * ROTOR.flat);
    put(this.tail.box.value, TAIL, wide * 2 * TAIL.long, high * 2 * WIDE * TAIL.long);
  }
}

/** Denné mesto: hrdina si nad mapou vyznačuje cestu k heliportu. */
export class Plan {
  readonly scene = new THREE.Scene();
  private readonly uniforms = {
    time: { value: 0 },
    aspect: { value: 1 },
    power: { value: 1 },
    box: { value: new THREE.Vector4(0, 0, 1, 1) },
    crop: { value: new THREE.Vector2(1, 1) },
    hold: { value: new THREE.Vector2(0.75, 0.46) },
    drift: { value: new THREE.Vector2() },
  };

  constructor(private readonly eye: Eye) {
    this.scene.add(
      layer(
        planPicture,
        this.uniforms,
        COVER +
          /* glsl */ `
        uniform float power;
        void main() {
          vec2 uv = place(at);
          vec3 art = texture2D(picture, uv).rgb;
          vec2 wide = vec2(1.5, 1.0);
          float bulb = length((uv - vec2(0.684, 0.84)) * wide);
          float torch = length((uv - vec2(0.477, 0.22)) * wide);
          // Žiarovka bliká na všetko teplé okrem okolia baterky; okno je modré a ostáva.
          float warm = smoothstep(-0.02, 0.12, art.r - art.b);
          float own = smoothstep(0.24, 0.06, torch);
          vec3 color = art * mix(1.0, power, warm * (1.0 - own));
          color += vec3(1.0, 0.55, 0.18) * smoothstep(0.42, 0.0, bulb) * 0.09 * power;
          // Prach vo svetle.
          vec2 cell = uv * wide * 34.0 + vec2(sin(time * 0.2) * 0.8, -time * 0.22);
          vec2 id = floor(cell);
          vec2 spot = vec2(grain(id), grain(id + 5.0)) * 0.6 + 0.2;
          float dust = step(0.8, grain(id + 9.0)) * smoothstep(0.07, 0.0, length(fract(cell) - spot));
          color += vec3(1.0, 0.75, 0.42) * dust * (0.5 + 0.5 * sin(time + grain(id) * 6.0)) * smoothstep(0.5, 0.05, bulb) * 0.35 * power;
          // Po červenej ceste na mape beží svetlo k heliportu.
          float red = smoothstep(0.18, 0.4, art.r - max(art.g, art.b) * 1.35);
          float map = step(0.662, uv.x) * step(uv.x, 0.9) * step(0.18, uv.y) * step(uv.y, 0.302);
          float run = mix(0.62, 1.05, fract(time * 0.22));
          color += vec3(1.0, 0.16, 0.08) * red * map * smoothstep(0.06, 0.0, abs(uv.x - run)) * 0.8;
          // Dážď za oknom.
          float pane = smoothstep(0.03, 0.12, art.b - art.r) * step(0.865, uv.x) * step(0.63, uv.y);
          color += vec3(0.4, 0.6, 0.85) * pane * (rain(uv * wide, 90.0, time * 3.0) + rain(uv * wide + 3.0, 140.0, time * 3.8)) * 0.3;
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }`,
      ),
    );
  }

  resize(aspect: number): void {
    this.uniforms.aspect.value = aspect;
    cover(aspect, 1.03, this.uniforms.crop.value);
  }

  update(_dt: number, time: number): void {
    const { pointer } = this.eye;
    const u = this.uniforms;
    u.time.value = time;
    // Žiarovka sa jemne chveje a občas na okamih takmer zhasne.
    const drop = Math.sin(time * 1.1) + Math.sin(time * 4.7) > 1.84 ? 0.4 : 1;
    u.power.value = drop * (0.97 + Math.sin(time * 17) * 0.03);
    u.drift.value.set(pointer.x * 0.007, pointer.y * 0.004);
  }
}
