import * as THREE from 'three';
import { cellNoise } from '@/game/map';
import { grim } from './kit';
import { SKIN_STEP } from './shell';

const SIZE = 512;
let noise: THREE.DataTexture | null = null;

/** Dlaždicový šum: R a A oblaky, G jemné zrno, B vzdialenosť od praskliny. */
function grain(): THREE.DataTexture {
  if (noise) return noise;
  const data = new Uint8Array(SIZE * SIZE * 4);
  /** Pripočíta hladký šum s danou periódou do poľa. */
  const layer = (into: Float32Array, period: number, seed: number, weight: number) => {
    const grid = Float32Array.from({ length: period * period }, (_, i) =>
      cellNoise(i % period, Math.floor(i / period), seed),
    );
    const step = period / SIZE;
    for (let y = 0; y < SIZE; y++) {
      const gy = Math.floor(y * step);
      const ty = y * step - gy;
      const fy = ty * ty * (3 - 2 * ty);
      const [r0, r1] = [gy * period, ((gy + 1) % period) * period];
      for (let x = 0; x < SIZE; x++) {
        const gx = Math.floor(x * step);
        const tx = x * step - gx;
        const fx = tx * tx * (3 - 2 * tx);
        const nx = (gx + 1) % period;
        const a = grid[r0 + gx]! + (grid[r0 + nx]! - grid[r0 + gx]!) * fx;
        const b = grid[r1 + gx]! + (grid[r1 + nx]! - grid[r1 + gx]!) * fx;
        into[y * SIZE + x]! += (a + (b - a) * fy) * weight;
      }
    }
  };
  const clouds = [0, 1].map((k) => {
    const f = new Float32Array(SIZE * SIZE);
    [8, 16, 32, 64, 128].forEach((period, i) => layer(f, period, 200 + k * 10 + i, 0.5 ** (i + 1)));
    return f;
  });
  const dust = new Float32Array(SIZE * SIZE);
  layer(dust, 256, 230, 0.6);
  layer(dust, 128, 231, 0.4);

  const STONES = 16;
  const point = Float32Array.from({ length: STONES * STONES * 2 }, (_, i) =>
    cellNoise(i % 32, Math.floor(i / 32), 240 + (i & 1)),
  );
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const [px, py] = [(x / SIZE) * STONES, (y / SIZE) * STONES];
      const [cx, cy] = [Math.floor(px), Math.floor(py)];
      let [first, second] = [9, 9];
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const k = (((cy + j + STONES) % STONES) * STONES + ((cx + i + STONES) % STONES)) * 2;
          const [dx, dy] = [cx + i + point[k]! - px, cy + j + point[k + 1]! - py];
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < first) [first, second] = [d, first];
          else if (d < second) second = d;
        }
      const o = (y * SIZE + x) * 4;
      const wide = (v: number) => Math.max(0, Math.min(255, ((v / 0.97 - 0.5) * 1.9 + 0.5) * 255));
      data[o] = wide(clouds[0]![o / 4]!);
      data[o + 1] = dust[o / 4]! * 255;
      data[o + 2] = Math.min(1, second - first) * 255;
      data[o + 3] = wide(clouds[1]![o / 4]!);
    }
  noise = new THREE.DataTexture(data, SIZE, SIZE);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = THREE.LinearFilter;
  noise.minFilter = THREE.LinearMipmapLinearFilter;
  noise.generateMipmaps = true;
  noise.needsUpdate = true;
  return noise;
}

const COMMON = /* glsl */ `
uniform sampler2D grain;
varying vec3 vWorld;
/** Lesk mokrých a hladkých miest a výška povrchu, z ktorej vznikne plasticita. */
float gloss = 0.0;
float relief = 0.0;
vec3 mirror = vec3(0.0);
float polish = 1.0;
float hash(vec2 p) { return fract(sin(dot(floor(p + 0.5), vec2(127.1, 311.7))) * 43758.5453); }
/** Čiara okolo násobkov \`size\`; 1 v strede škáry. */
float seam(float v, float size, float width) {
  float d = abs(fract(v / size + 0.5) - 0.5) * size;
  return 1.0 - smoothstep(width * 0.5, width * 0.5 + 0.03, d);
}
`;

const BUMP = /* glsl */ `
{
  vec3 px = dFdx(-vViewPosition);
  vec3 py = dFdy(-vViewPosition);
  vec3 r1 = cross(py, normal);
  vec3 r2 = cross(normal, px);
  float det = dot(px, r1);
  // Ostrá hrana na jednom bode by inak iskrila po štvorčekoch.
  vec2 most = 0.45 * vec2(length(px), length(py));
  float dx = clamp(dFdx(relief), -most.x, most.x);
  float dy = clamp(dFdy(relief), -most.y, most.y);
  vec3 slope = sign(det) * (dx * r1 + dy * r2);
  normal = normalize(abs(det) * normal - slope);
  mirror = reflect(-normalize(vViewPosition), normal);
}
`;

/** Lambert s povrchom dokresleným podľa polohy vo svete a s odleskom mokrých miest. */
function surface(
  name: string,
  head: string,
  paint: string,
  uniforms: Record<string, THREE.IUniform>,
  skinned: boolean,
): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: skinned });
  material.customProgramCacheKey = () => name;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { grain: { value: grain() } });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWorld;
        ${skinned ? 'flat varying float vSkin; varying vec3 vFace;' : ''}`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        ${skinned ? `vSkin = color.a * ${(65535 / SKIN_STEP).toFixed(4)}; vFace = normal;` : ''}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${COMMON}\n${head}`)
      .replace(
        '#include <lights_lambert_pars_fragment>',
        THREE.ShaderChunk.lights_lambert_pars_fragment.replace(
          'reflectedLight.directDiffuse +=',
          // Svetiel je pätnásť: odraz pohľadu je hotový vopred a mocnina sa robí násobením.
          `float shine = saturate(dot(mirror, directLight.direction));
          shine *= shine;
          shine *= shine;
          shine *= shine;
          reflectedLight.directSpecular += directLight.color * (gloss * polish * shine * shine);
          reflectedLight.directDiffuse +=`,
        ),
      )
      // Žiara okolo hráča má krátky dosah a visí tesne nad ním, jej odlesk by chodil po zemi s ním.
      .replace(
        '#include <lights_fragment_begin>',
        THREE.ShaderChunk.lights_fragment_begin
          .replace(
            'getPointLightInfo(',
            'polish = step(6.0, pointLight.distance); getPointLightInfo(',
          )
          .replace('getSpotLightInfo(', 'polish = 1.0; getSpotLightInfo('),
      )
      .replace('#include <color_fragment>', `#include <color_fragment>\n${paint}`)
      .replace('#include <normal_fragment_maps>', BUMP)
      .replace(
        'reflectedLight.indirectDiffuse + totalEmissiveRadiance',
        'reflectedLight.indirectDiffuse + reflectedLight.directSpecular + totalEmissiveRadiance',
      );
  };
  return material;
}

/** Poradie farieb zodpovedá `Ground` v `ground.ts`. */
const GROUND_TINTS = [0x565a66, 0x8d909a, 0x4c5a38, 0x7d7c7c, 0xb9c2c4, 0x66605a, 0x5a5c64];

export const groundMaterial = (tiles: THREE.DataTexture) =>
  surface(
    'ground',
    /* glsl */ `
uniform sampler2D tiles;
uniform vec3 tints[7];
/** R druh povrchu (+16 pri tráve), G steny a A koľaje v susedstve po bitoch, B značka na ceste. */
vec4 tile(vec2 c) {
  return texelFetch(tiles, clamp(ivec2(c), ivec2(0), textureSize(tiles, 0) - 1), 0) * 255.0;
}
vec4 sides(float bits) {
  return mod(floor((bits + 0.5) / vec4(1.0, 2.0, 4.0, 8.0)), 2.0);
}
`,
    /* glsl */ `
{
  vec2 p = vWorld.xz;
  vec4 big = texture2D(grain, p * 0.031);
  vec4 mid = texture2D(grain, p * 0.13 + 0.37);
  vec4 tiny = texture2D(grain, p * 0.71);
  vec2 cell = floor(p * 0.5);
  vec2 f = p - cell * 2.0;
  vec4 here = tile(cell);
  // Tráva sa rozlieza cez okraj políčka, hranica nemá byť podľa pravítka.
  float kind = mod(here.r + 0.5, 16.0);
  if (here.r > 15.5) {
    float near = mod(tile(floor((p + (vec2(mid.r, mid.a) - 0.5) * 1.5) * 0.5)).r + 0.5, 16.0);
    if (int(kind) == 2 || int(near) == 2) kind = near;
  }
  int k = int(kind);
  vec4 edge = vec4(f.x, 2.0 - f.x, f.y, 2.0 - f.y);
  vec4 wall = sides(here.g);

  vec3 c = tints[k];
  float crack = 1.0 - smoothstep(0.0, 0.055, texture2D(grain, p * 0.043 + (mid.ra - 0.5) * 0.05).b);
  float wet = 0.0;
  c *= 0.72 + 0.56 * mid.r;
  c *= 0.74 + 0.52 * tiny.g;
  relief = tiny.g * 0.012;

  if (k == 0) {
    // Záplaty: tmavší asfalt so zaliatym okrajom.
    vec2 field = vec2(5.3, 3.9);
    vec2 g = floor(p / field);
    if (hash(g) < 0.3) {
      vec2 q = abs(p - (g + 0.5) * field) - field * vec2(0.14 + 0.22 * hash(g + 7.0), 0.12 + 0.2 * hash(g + 3.0));
      float d = max(q.x, q.y) + (mid.a - 0.5) * 0.08;
      c *= mix(1.0, 0.68, smoothstep(0.03, -0.03, d));
      float tar = 1.0 - smoothstep(0.03, 0.08, abs(d));
      c *= 1.0 - 0.32 * tar;
      relief += tar * 0.012;
    }
    float web = big.a < 0.7 ? 0.0
      : 1.0 - smoothstep(0.0, 0.1, texture2D(grain, p * 0.14 + (mid.ar - 0.5) * 0.06).b);
    crack = max(crack * smoothstep(0.42, 0.58, big.a), web * smoothstep(0.7, 0.82, big.a));
    wet = smoothstep(0.56, 0.68, big.r * 0.72 + mid.a * 0.28);
    // Vyjazdené koľaje a olej.
    c *= 0.86 + 0.28 * smoothstep(0.3, 0.6, big.a);
    c *= 1.0 - 0.55 * smoothstep(0.72, 0.9, 1.0 - mid.r);
    float wear = smoothstep(0.24, 0.5, mid.a * 0.6 + tiny.g * 0.5) * 0.85;
    float mark = here.b;
    float line = 0.0;
    if (mark > 0.5 && mark < 1.5) line = step(abs(f.y - 1.0), 0.09) * step(abs(f.x - 1.0), 0.56);
    else if (mark > 1.5 && mark < 2.5) line = step(abs(f.x - 1.0), 0.09) * step(abs(f.y - 1.0), 0.56);
    else if (mark > 2.5 && mark < 3.5) line = step(abs(f.x - 1.93), 0.06);
    c = mix(c, mark < 2.5 ? vec3(0.42, 0.33, 0.13) : vec3(0.4), line * wear);
    if (mark > 3.5) {
      vec2 q = f - 1.0;
      float r = length(q);
      float lid = 1.0 - smoothstep(0.6, 0.63, r);
      float plate = max(seam(q.x + q.y, 0.2, 0.05), seam(q.x - q.y, 0.2, 0.05)) * step(r, 0.48);
      float rim = 1.0 - smoothstep(0.02, 0.05, abs(r - 0.54));
      c = mix(c, vec3(0.055, 0.052, 0.05) * (0.7 + 0.6 * mid.r) * (1.0 + plate - 0.7 * rim), lid);
      relief = mix(relief, plate * 0.02 - rim * 0.03, lid);
      crack *= 1.0 - lid;
      wet = max(wet * (1.0 - lid), lid * 0.25);
    }
  } else if (k == 1) {
    vec2 g = floor(p);
    float t = hash(g);
    float gap = max(seam(p.x, 1.0, 0.012), seam(p.y, 1.0, 0.012));
    c *= 0.82 + 0.3 * t;
    crack *= step(0.72, hash(g + 11.0));
    // Chýbajúca alebo prepadnutá platňa.
    if (t > 0.965) { c *= 0.45; relief += mid.r * 0.05; }
    c *= 1.0 - 0.68 * gap;
    relief += (1.0 - gap) * 0.03 + t * 0.004;
    c = mix(c, vec3(0.03, 0.036, 0.02), gap * smoothstep(0.5, 0.62, mid.a));
    wet = smoothstep(0.64, 0.74, big.r * 0.7 + mid.a * 0.3) * 0.7;
  } else if (k == 2) {
    // Medzi trsmi presvitá hlina, tráva je natiahnutá do stebiel.
    float blades = texture2D(grain, p * vec2(1.5, 0.42) + mid.r * 0.2).g;
    float soil = smoothstep(0.52, 0.72, mid.a * 0.65 + big.a * 0.35);
    c *= 0.45 + 1.1 * blades;
    c = mix(c, vec3(0.05, 0.036, 0.024) * (0.5 + mid.r + 0.4 * tiny.g), soil);
    c = mix(c, c * vec3(1.35, 1.15, 0.7), smoothstep(0.5, 0.8, big.r));
    relief = blades * 0.05 * (1.0 - soil) + tiny.g * 0.03;
    crack = 0.0;
  } else if (k == 3 || k == 6) {
    float gap = max(seam(p.x, 4.0, 0.04), seam(p.y, 4.0, 0.04));
    c *= 0.9 + 0.2 * hash(floor(p / 4.0));
    c *= 1.0 - 0.6 * smoothstep(0.6, 0.85, texture2D(grain, p * 0.075 + 0.6).a);
    c *= 1.0 - 0.6 * gap;
    relief = tiny.g * 0.005 - gap * 0.02;
    crack *= smoothstep(0.45, 0.6, big.a);
    wet = smoothstep(0.6, 0.72, big.r * 0.7 + mid.a * 0.3) * 0.8;
    // Varovný pás pri hrane nástupišťa.
    vec4 band = sides(here.a) * step(0.22, edge) * step(edge, vec4(0.56));
    float line = max(max(band.x, band.y), max(band.z, band.w));
    if (k == 6) line = step(0.5, fract((p.x + p.y) * 0.7)) * 0.8;
    c = mix(c, vec3(0.36, 0.23, 0.035), line * smoothstep(0.36, 0.62, mid.a * 0.7 + tiny.g * 0.4) * 0.85);
  } else if (k == 4) {
    vec2 g = floor(p / 0.5);
    float t = hash(g);
    float gap = max(seam(p.x, 0.5, 0.012), seam(p.y, 0.5, 0.012));
    c *= 0.88 + 0.16 * t;
    float gone = step(0.975, t);
    // Špina po stopách a rozliata voda.
    float dirt = smoothstep(0.48, 0.8, big.a * 0.5 + mid.r * 0.5);
    c = mix(c, c * vec3(0.42, 0.38, 0.3), dirt * 0.85);
    c = mix(c, vec3(0.05, 0.047, 0.043) * (0.6 + mid.r), gone);
    c *= 1.0 - 0.62 * gap;
    relief = (1.0 - gap) * 0.012 * (1.0 - gone) + tiny.g * 0.002 + t * 0.002;
    crack *= smoothstep(0.55, 0.7, big.r) * 0.8;
    gloss = 0.05 * (1.0 - dirt) * (1.0 - gap);
    wet = smoothstep(0.66, 0.74, big.r * 0.7 + mid.a * 0.3) * 0.7;
  } else {
    // Štrk: kamienky podľa vzdialenosti od hrany.
    float stones = texture2D(grain, p * 0.27).b;
    float more = texture2D(grain, p.yx * 0.41 + 0.3).b;
    float lump = max(smoothstep(0.02, 0.3, stones), smoothstep(0.1, 0.45, more) * 0.8);
    c *= 0.25 + 1.0 * lump;
    c = mix(c, c * vec3(0.8, 0.6, 0.45), smoothstep(0.45, 0.8, big.r));
    relief = lump * 0.09 + tiny.g * 0.01;
    crack = 0.0;
  }

  c *= 1.0 - 0.72 * crack * (1.0 - wet * 0.6);
  relief -= crack * 0.012;
  relief *= 1.0 - wet * 0.9;
  c *= 1.0 - 0.5 * wet;
  gloss = (gloss + wet * 0.22) * (1.0 - crack);
  // Pri stenách sa drží špina a svetlo tam nedosiahne.
  vec4 dark = mix(vec4(1.0), smoothstep(-0.25, 0.85 + 0.5 * (mid.r - 0.5), edge), wall);
  c *= 0.35 + 0.65 * dark.x * dark.y * dark.z * dark.w;
  diffuseColor.rgb = c;
}
`,
    { tiles: { value: tiles }, tints: { value: GROUND_TINTS.map(grim) } },
    false,
  );

export const wallMaterial = () =>
  surface(
    'wall',
    /* glsl */ `
flat varying float vSkin;
varying vec3 vFace;
/** Tehly: x = odtieň tehly, y = malta. */
vec2 bricks(vec2 p) {
  float row = floor(p.y / 0.19);
  float x = p.x + mod(row, 2.0) * 0.24;
  float gap = max(seam(p.y, 0.19, 0.012), seam(x, 0.48, 0.012));
  return vec2(hash(vec2(floor(x / 0.48), row)), gap);
}
`,
    /* glsl */ `
{
  vec3 face = abs(vFace);
  bool top = face.y > 0.6;
  // Na zaoblenom rohu sa berie súčet, inak by sa vzor na polovici oblúka zlomil.
  vec2 p = top ? vWorld.xz
    : vec2(face.x < 0.02 ? vWorld.x : face.z < 0.02 ? vWorld.z : vWorld.x - vWorld.z * sign(vFace.x * vFace.z), vWorld.y);
  int k = int(vSkin + 0.5);
  vec4 big = texture2D(grain, p * 0.037 + 0.13);
  vec4 mid = texture2D(grain, p * 0.17);
  vec4 tiny = texture2D(grain, p * 0.83);
  // Zatečená špina: šum natiahnutý zvislo.
  float run = texture2D(grain, vec2(p.x * 0.33, p.y * 0.022 + 0.4)).r;
  float crack = 1.0 - smoothstep(0.0, 0.05, texture2D(grain, p * 0.05 + (mid.ra - 0.5) * 0.05).b);
  vec3 c = diffuseColor.rgb;
  c *= 0.78 + 0.44 * mid.r;
  c *= 0.84 + 0.32 * tiny.g;
  relief = tiny.g * 0.006;

  if (k == 1 || k == 2) {
    vec2 b = bricks(p);
    vec3 clay = k == 1 ? c : vec3(0.095, 0.05, 0.036) * (0.6 + 0.8 * mid.r);
    clay *= 0.6 + 0.75 * b.x;
    clay = mix(clay, vec3(0.085, 0.08, 0.074) * (0.7 + 0.5 * tiny.g), b.y * 0.8);
    float depth = tiny.g * 0.012 - b.y * 0.025;
    if (k == 1) {
      c = clay;
      relief = depth;
      // Zvyšky plagátov a výkvety.
      c = mix(c, vec3(0.16, 0.155, 0.145), smoothstep(0.7, 0.85, big.a * 0.6 + mid.a * 0.4) * 0.5);
      crack = 0.0;
    } else {
      float rot = big.r * 0.6 + mid.a * 0.4 + 0.12 * (1.0 - smoothstep(0.0, 1.6, p.y));
      float bare = smoothstep(0.605, 0.625, rot);
      float lip = smoothstep(0.575, 0.605, rot) * (1.0 - bare);
      c *= 1.0 + 0.35 * lip;
      c = mix(c, clay, bare);
      relief = mix(relief + 0.02, depth, bare);
      crack *= (1.0 - bare) * smoothstep(0.42, 0.55, big.a);
    }
  } else if (k == 3) {
    float gap = max(seam(p.x, 2.0, 0.03), seam(p.y, top ? 2.0 : 1.4, 0.03));
    c *= 1.0 - 0.5 * gap;
    relief -= gap * 0.02;
    crack *= smoothstep(0.42, 0.56, big.a);
  } else if (k == 4) {
    // Lepenka v pásoch, spoje zaliate asfaltom, stojaca voda.
    float strip = floor(p.x / 1.1);
    float gap = max(seam(p.x, 1.1, 0.05), seam(p.y + hash(vec2(strip, 3.0)) * 6.0, 6.0, 0.05));
    c *= 0.8 + 0.4 * hash(vec2(strip, floor((p.y + hash(vec2(strip, 3.0)) * 6.0) / 6.0)));
    c *= 1.0 - 0.5 * gap;
    relief += gap * 0.02 + mid.r * 0.02;
    float wet = smoothstep(0.58, 0.68, big.r * 0.75 + mid.a * 0.25);
    c = mix(c, c * 0.42, wet);
    c = mix(c, vec3(0.036, 0.05, 0.02), smoothstep(0.6, 0.8, big.a * 0.6 + mid.a * 0.4) * 0.6);
    relief *= 1.0 - wet;
    gloss = wet * 0.25;
    crack *= 0.4;
  } else if (k == 5) {
    float stones = smoothstep(0.02, 0.3, texture2D(grain, p * 1.3).b);
    c *= 0.55 + 0.6 * stones;
    c *= 0.7 + 0.6 * big.r;
    relief = stones * 0.02;
    crack = 0.0;
  } else if (k == 6) {
    float rust = smoothstep(0.5, 0.75, mid.a * 0.55 + run * 0.45);
    c = mix(c, vec3(0.085, 0.036, 0.016) * (0.5 + tiny.g), rust * 0.85);
    gloss = 0.05 * (1.0 - rust);
    crack = 0.0;
  } else if (k == 7) {
    vec2 size = vec2(0.36, 0.24);
    float t = hash(floor(p / size));
    float gap = max(seam(p.x, size.x, 0.01), seam(p.y, size.y, 0.01));
    float gone = step(0.93, t * 0.75 + big.r * 0.4);
    c *= 0.82 + 0.26 * t;
    c = mix(c, vec3(0.055, 0.05, 0.045) * (0.5 + mid.r), gone);
    c *= 1.0 - 0.6 * gap;
    relief = (1.0 - gap) * (1.0 - gone) * 0.014;
    gloss = 0.09 * (1.0 - gone) * (1.0 - gap);
    crack *= 0.6;
  } else if (k == 8) {
    c *= 0.6 + 0.9 * smoothstep(0.3, 0.8, big.a);
    c += vec3(0.02, 0.026, 0.032) * smoothstep(0.4, 0.8, texture2D(grain, vec2(p.x * 0.1 + p.y * 0.12, 0.2)).r);
    gloss = 0.1;
    relief = 0.0;
    crack = 0.0;
  } else if (k == 9) {
    float grooves = texture2D(grain, face.y > 0.5 ? p * vec2(0.12, 1.4) : p * vec2(0.12, 1.6)).g;
    c *= 0.55 + 0.9 * grooves;
    relief = grooves * 0.015;
    crack = 0.0;
  } else if (k == 10) {
    c = diffuseColor.rgb * (0.6 + 0.7 * mid.r);
    gloss = 0.16;
    relief = mid.r * 0.01;
    crack = 0.0;
  }

  if (!top && k != 8 && k != 10) {
    c *= 1.0 - 0.55 * smoothstep(0.45, 0.85, run);
    // Od zeme vzlína vlhko a blato.
    c *= 0.5 + 0.5 * smoothstep(-0.1, 0.9 + 0.6 * (mid.r - 0.5), vWorld.y);
  }
  c *= 1.0 - 0.65 * crack;
  gloss *= 1.0 - crack;
  relief -= crack * 0.012;
  diffuseColor.rgb = c;
}
`,
    {},
    true,
  );
