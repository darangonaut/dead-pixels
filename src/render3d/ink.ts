import * as THREE from 'three';

/** Prekreslí model ako komiks a pozadie nechá priehľadné: tušové obrysy, tiene v pár stupňoch a šrafovanie v tme. */
export class Ink {
  private readonly target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    samples: 4,
    depthTexture: new THREE.DepthTexture(1, 1),
  });
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly scene = new THREE.Scene();
  private readonly size = new THREE.Vector2();
  private readonly uniforms = {
    picture: { value: this.target.texture },
    depth: { value: this.target.depthTexture },
    texel: { value: new THREE.Vector2() },
    range: { value: new THREE.Vector2() },
    line: { value: 1 },
  };

  constructor() {
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
      vertexShader:
        'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform sampler2D picture, depth;
        uniform vec2 texel, range;
        uniform float line;
        varying vec2 at;
        float away(vec2 p) {
          float d = texture2D(depth, p).r * 2.0 - 1.0;
          return 2.0 * range.x * range.y / (range.y + range.x - d * (range.y - range.x));
        }
        float bright(vec3 c) { return pow(max(dot(c, vec3(0.3, 0.59, 0.11)), 0.0), 0.4545); }
        float tone(vec2 p) { return bright(texture2D(picture, p).rgb); }
        void main() {
          vec2 x = vec2(texel.x * line, 0.0), y = vec2(0.0, texel.y * line);
          vec4 paint = texture2D(picture, at);
          vec3 color = paint.rgb / max(paint.a, 0.001);
          // Zlom hĺbky je obrys; rovná šikmá plocha ho nemá, lebo sa mení rovnomerne.
          float d = away(at);
          float bend = abs(away(at + x) + away(at - x) - 2.0 * d)
            + abs(away(at + y) + away(at - y) - 2.0 * d);
          float edge = smoothstep(0.012, 0.035, bend / d);
          // Hrana farby: klopa, švík, šatka.
          vec2 slope = vec2(tone(at + x) - tone(at - x), tone(at + y) - tone(at - y));
          edge = max(edge, 0.75 * smoothstep(0.13, 0.26, length(slope)));
          float l = bright(color);
          const float STEPS = 7.0;
          float s = l * STEPS, w = fwidth(s) + 0.04;
          float flat_ = (floor(s) + smoothstep(0.5 - w, 0.5 + w, fract(s))) / STEPS;
          float want = mix(l, flat_, 0.85);
          color *= pow(max(want, 0.001) / max(l, 0.001), 2.2);
          float grey = dot(color, vec3(0.3, 0.59, 0.11));
          color = max(mix(vec3(grey), color, 1.1), 0.0);
          // Šrafy len v polotieni; v čiernej by ich nebolo vidno.
          vec2 px = at / texel / line;
          float hatch = smoothstep(0.55, 0.9, abs(fract((px.x + px.y) / 7.0) * 2.0 - 1.0));
          color *= 1.0 - 0.2 * hatch * smoothstep(0.34, 0.24, l) * smoothstep(0.04, 0.1, l);
          color = mix(color, vec3(0.004, 0.004, 0.006), edge);
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
          float solid = max(paint.a, edge);
          gl_FragColor = vec4(gl_FragColor.rgb * solid, solid);
        }`,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  render(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    gl.getDrawingBufferSize(this.size);
    const { width, height } = this.target;
    if (width !== this.size.x || height !== this.size.y)
      this.target.setSize(this.size.x, this.size.y);
    this.uniforms.texel.value.set(1 / this.size.x, 1 / this.size.y);
    this.uniforms.range.value.set(camera.near, camera.far);
    // Čiara je rovnako hrubá na malom aj veľkom okne.
    this.uniforms.line.value = Math.max(1, this.size.y / 850);
    gl.setRenderTarget(this.target);
    gl.render(scene, camera);
    gl.setRenderTarget(null);
    gl.render(this.scene, this.camera);
  }
}
