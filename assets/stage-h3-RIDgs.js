import{$ as e,A as t,B as n,Ct as r,Et as i,H as a,Tt as o,U as s,W as c,ht as l,it as u,k as d,l as f,mt as p,ot as m,pt as h,rt as g,s as _,t as v,vt as y,xt as b,z as x}from"./pace-CTNGjuTF.js";var S=class{target=new i(1,1,{type:s,samples:4,depthTexture:new x(1,1)});camera=new g(-1,1,1,-1,0,1);scene=new p;size=new r;uniforms={picture:{value:this.target.texture},depth:{value:this.target.depthTexture},texel:{value:new r},range:{value:new r},line:{value:1}};constructor(){let t=new l({uniforms:this.uniforms,depthTest:!1,depthWrite:!1,blending:0,vertexShader:`varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,fragmentShader:`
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
        }`}),n=new e(new m(2,2),t);n.frustumCulled=!1,this.scene.add(n)}render(e,t,n){e.getDrawingBufferSize(this.size);let{width:r,height:i}=this.target;(r!==this.size.x||i!==this.size.y)&&this.target.setSize(this.size.x,this.size.y),this.uniforms.texel.value.set(1/this.size.x,1/this.size.y),this.uniforms.range.value.set(n.near,n.far),this.uniforms.line.value=Math.max(1,this.size.y/850),e.setRenderTarget(this.target),e.render(t,n),e.setRenderTarget(null),e.render(this.scene,this.camera)}},C=new URL(`back-BaJX2FdN.webp`,import.meta.url).href,w=new URL(`dawn-CbIEZ7Yv.webp`,import.meta.url).href,T=new URL(`heli-Bt6ydpU6.webp`,import.meta.url).href,E=new URL(`hero-BZy-Vb7j.webp`,import.meta.url).href,D=new URL(`hero-vest-CTVSS9pN.webp`,import.meta.url).href,O=new URL(`over-vGwncj_X.webp`,import.meta.url).href,k=new URL(`passer-rAwu7rZv.webp`,import.meta.url).href,A=new URL(`plan-CxN7E7p3.webp`,import.meta.url).href,j=new URL(`rest-BhlMdtbO.webp`,import.meta.url).href,M=new URL(`room-CNX2xZWi.webp`,import.meta.url).href,N=new URL(`street-DhQNmEuQ.webp`,import.meta.url).href,P=1.5,F=2/3,I=3,L=`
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
`;function R(t,n){let r=new l({uniforms:t,transparent:!0,depthTest:!1,depthWrite:!1,vertexShader:`
      uniform vec4 box; uniform float turn, aspect; varying vec2 at;
      void main() {
        at = uv;
        vec2 p = position.xy * box.zw * vec2(aspect, 1.0);
        p = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * p;
        gl_Position = vec4(box.xy + p / vec2(aspect, 1.0), 0.0, 1.0);
      }`,fragmentShader:L+n}),i=new e(new m(2,2),r);return i.frustumCulled=!1,i}function z(e,t,n){let r=R(t,n);return r.visible=!1,t.picture={value:B(e,()=>r.visible=!0)},r}function B(e,t){let n=new b().load(e,t);return n.colorSpace=h,n.anisotropy=4,n}var V=`
  uniform sampler2D picture; uniform vec2 crop, hold, drift; uniform float time, aspect;
  varying vec2 at;
  vec2 place(vec2 p) { return hold + (p - hold) * crop + drift; }
`;function H(e,t,n){n.set(Math.min(1,e/P),Math.min(1,P/e)).divideScalar(t)}var U=class{eye;scene=new p;shared={time:{value:0},aspect:{value:1},power:{value:1},aim:{value:new r(.45,.45)},from:{value:new r(.8,.5)}};ground={...this.shared,box:{value:new o(0,0,1,1)},crop:{value:new r(1,1)},hold:{value:new r(.5,.4)},drift:{value:new r}};hero={...this.shared,box:{value:new o(0,0,1,1)}};moved=-3;constructor(e){this.eye=e;let t=z(N,this.ground,V+`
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
      }`),n=z(C,this.hero,`
      uniform sampler2D picture; uniform vec2 aim, from; uniform float power;
      varying vec2 at;
      void main() {
        vec4 art = texture2D(picture, at);
        // Svetlo sa vracia od toho, na čo svieti: čím bližšie k nemu, tým viac.
        float back = smoothstep(0.7, 0.1, distance(aim, from)) * power;
        vec3 color = art.rgb * (vec3(0.3, 0.34, 0.42) + vec3(0.32, 0.26, 0.17) * back);
        gl_FragColor = vec4(color, art.a);
        #include <colorspace_fragment>
      }`);n.renderOrder=1,this.scene.add(t,n)}resize(e){this.shared.aspect.value=e,H(e,1.04,this.ground.crop.value)}update(e,t){let{pointer:n}=this.eye;n.fresh&&(this.moved=t),n.fresh=!1;let r=t-this.moved>I?{x:Math.sin(t*.33)*.62-.08,y:Math.sin(t*.21)*.16-.08}:n,{aim:i,from:a,power:o,aspect:s}=this.shared,c=1-Math.exp(-7*e);i.value.x+=((r.x+1)/2-i.value.x)*c,i.value.y+=((r.y+1)/2-i.value.y)*c,this.shared.time.value=t,o.value=Math.sin(t*1.7)+Math.sin(t*4.3)>1.86?.25:1;let l=i.value.x-.5;this.ground.drift.value.set(l*.02,(i.value.y-.5)*.01);let u=1.82,d=u*F/s.value,f=.97-d*.49-l*.02,p=-1.1600000000000001+Math.sin(t*1.4)*.003;this.hero.box.value.set(f,p,d,u),a.value.set((f+(1.41-1)*d+1)/2,(p+(1.564-1)*u+1)/2),this.eye.light(i.value.x,i.value.y,o.value)}},W=class{eye;scene=new p;uniforms={time:{value:0},aspect:{value:1},power:{value:1},fade:{value:0},box:{value:new o(0,0,1,1)},crop:{value:new r(1,1)},hold:{value:new r(.45,.56)},drift:{value:new r}};age=0;constructor(e){this.eye=e,this.scene.add(z(O,this.uniforms,V+`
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
        }`))}reset(){this.age=0}resize(e){this.uniforms.aspect.value=e}update(e,t){let{pointer:n}=this.eye,r=this.uniforms;this.age+=e,r.time.value=t,r.fade.value=Math.min(1,this.age/1.6)**1.5,r.power.value=Math.sin(t*1.3)+Math.sin(t*5.7)>1.7?.3:1,H(r.aspect.value,1.03+.05*(1-Math.exp(-this.age/14)),r.crop.value),r.drift.value.set(n.x*.008,n.y*.004)}},G={x:.566,y:.891,long:.56,flat:.036},K={x:.066,y:.706,long:.062},q=5,J=`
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
  }`,Y=class{eye;scene=new p;shared={time:{value:0},aspect:{value:1},turn:{value:0}};city={time:this.shared.time,aspect:this.shared.aspect,box:{value:new o(0,0,1,1)},crop:{value:new r(1,1)},hold:{value:new r(.6,.55)},drift:{value:new r}};body={...this.shared,box:{value:new o(0,0,1,1)}};rotor={...this.shared,box:{value:new o(0,0,1,1)},speed:{value:21}};tail={...this.shared,box:{value:new o(0,0,1,1)},speed:{value:33}};heli=z(T,this.body,`
    uniform sampler2D picture; varying vec2 at;
    void main() {
      vec4 art = texture2D(picture, at);
      gl_FragColor = vec4(art.rgb * 0.85, art.a);
      #include <colorspace_fragment>
    }`);blades=[R(this.tail,J),R(this.rotor,J)];age=0;constructor(e){this.eye=e;let t=z(w,this.city,V+`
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
      }`);this.heli.renderOrder=1,this.blades.forEach(e=>{e.renderOrder=2,e.visible=!1}),this.scene.add(t,this.heli,...this.blades)}reset(){this.age=0}resize(e){this.shared.aspect.value=e,H(e,1.05,this.city.crop.value)}update(e,t){let{pointer:n}=this.eye,{aspect:r,turn:i}=this.shared;this.shared.time.value=t,this.heli.visible&&(this.age+=e);for(let e of this.blades)e.visible=this.heli.visible;let a=(1-Math.min(1,this.age/q))**3;this.city.drift.value.set(n.x*.008,n.y*.005);let o=Math.min(.56,r.value*.33)*(1-a*.45),s=o*P/r.value,c=.42-a*2+Math.sin(t*.45)*.015-n.x*.015,l=.3+a*.25+Math.sin(t*.9)*.018-n.y*.01;i.value=-a*.16+Math.sin(t*.7)*.014,this.body.box.value.set(c,l,s,o);let[u,d]=[Math.cos(i.value),Math.sin(i.value)],f=(e,t,n,i)=>{let[a,s]=[(t.x*2-1)*o*P,(t.y*2-1)*o];e.set(c+(a*u-s*d)/r.value,l+a*d+s*u,n,i)};f(this.rotor.box.value,G,s*2*G.long,o*2*P*G.flat),f(this.tail.box.value,K,s*2*K.long,o*2*P*K.long)}},X=class{eye;scene=new p;uniforms={time:{value:0},aspect:{value:1},power:{value:1},box:{value:new o(0,0,1,1)},crop:{value:new r(1,1)},hold:{value:new r(.75,.46)},drift:{value:new r}};constructor(e){this.eye=e,this.scene.add(z(A,this.uniforms,V+`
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
        }`))}resize(e){this.uniforms.aspect.value=e,H(e,1.03,this.uniforms.crop.value)}update(e,t){let{pointer:n}=this.eye,r=this.uniforms;r.time.value=t;let i=Math.sin(t*1.1)+Math.sin(t*4.7)>1.84?.4:1;r.power.value=i*(.97+Math.sin(t*17)*.03),r.drift.value.set(n.x*.007,n.y*.004)}},Z=class{eye;scene=new p;shared={time:{value:0},aspect:{value:1},power:{value:1},tough:{value:0},hero:{value:B(E)},vest:{value:B(D)}};room={...this.shared,box:{value:new o(0,0,1,1)},crop:{value:new r(1,1)},hold:{value:new r(.4,.4)},drift:{value:new r},stand:{value:new o(0,0,1,1)},passer:{value:B(k)}};body={...this.shared,box:{value:new o(0,0,1,1)}};constructor(e){this.eye=e;let t=z(M,this.room,V+`
      uniform float power, tough; uniform vec4 stand; uniform sampler2D hero, vest, passer;
      float body(vec2 p) {
        vec2 q = (p - stand.xy) / stand.zw * 0.5 + 0.5;
        if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return 0.0;
        return mix(texture2D(hero, q).a, texture2D(vest, q).a, tough);
      }
      void main() {
        vec2 uv = place(at);
        vec3 art = texture2D(picture, uv).rgb;
        vec2 wide = vec2(1.5, 1.0);
        float lantern = length((uv - vec2(0.8255, 0.263)) * wide);
        float bulb = length((uv - vec2(0.428, 0.849)) * wide);
        float warm = smoothstep(-0.02, 0.12, art.r - art.b);
        float own = smoothstep(0.42, 0.1, lantern);
        float flame = 0.9 + 0.1 * sin(time * 9.0) * sin(time * 5.3);
        vec3 color = art * mix(1.0, mix(power, flame, own), warm);
        color += vec3(1.0, 0.55, 0.18) * smoothstep(0.4, 0.0, bulb) * 0.07 * power;
        // Mŕtvi za oknom: vidno ich len cez sklo, dosky ostávajú pred nimi.
        vec2 q = (uv - vec2(mix(-0.27, 0.24, fract(time / 19.0) * 1.35), 0.505 + 0.004 * sin(time * 3.2))) / 0.33;
        if (uv.x > 0.077 && uv.x < 0.219 && uv.y > 0.52 && uv.y < 0.826 && q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) {
          vec4 one = texture2D(passer, q);
          color = mix(color, one.rgb * 1.6, one.a * smoothstep(0.015, 0.05, art.b - art.r));
        }
        // Tieň na stene a pod nohami, inak by hrdina pôsobil ako nálepka.
        vec2 p = at * 2.0 - 1.0, far = vec2(-0.13 / aspect, -0.05);
        float dark = 0.0;
        for (int i = 0; i < 8; i++) {
          float a = float(i) * 0.785;
          dark += body(p - far + vec2(cos(a) / aspect, sin(a)) * 0.022) / 8.0;
        }
        color *= 1.0 - 0.62 * dark * power * smoothstep(0.32, 0.36, uv.y);
        vec2 foot = (p - vec2(stand.x, stand.y - stand.w * 0.95)) * vec2(aspect, 1.0);
        color *= 1.0 - 0.75 * smoothstep(1.0, 0.2, length(foot / vec2(0.42, 0.085)));
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`),n=R(this.body,`
      uniform sampler2D hero, vest; uniform float tough, power; varying vec2 at;
      void main() {
        vec4 art = tough > 0.5 ? texture2D(vest, at) : texture2D(hero, at);
        gl_FragColor = vec4(art.rgb * mix(0.5, 0.95, power), art.a);
        #include <colorspace_fragment>
      }`);n.renderOrder=1,this.scene.add(t,n)}look(e){this.shared.tough.value=+(e.upgrades.health>0)}resize(e){this.shared.aspect.value=e,H(e,1.03,this.room.crop.value)}update(e,t){let{pointer:n}=this.eye,{aspect:r,power:i}=this.shared;this.shared.time.value=t,i.value=Math.sin(t*.9)+Math.sin(t*5.1)>1.9?.35:1,this.room.drift.value.set(n.x*.006,n.y*.003);let a=.67*(1+Math.sin(t*1.5)*.0025),o=(r.value>1?-.33:0)-n.x*.008;this.body.box.value.set(o,a-.7,a*F/r.value,a),this.room.stand.value.copy(this.body.box.value)}},Q=class{eye;scene=new p;uniforms={time:{value:0},aspect:{value:1},box:{value:new o(0,0,1,1)},crop:{value:new r(1,1)},hold:{value:new r(.75,.46)},drift:{value:new r}};constructor(e){this.eye=e,this.scene.add(z(j,this.uniforms,V+`
        void main() {
          vec2 uv = place(at);
          vec2 wide = vec2(1.5, 1.0), fire = vec2(0.573, 0.29);
          // Plameň sa vlní, smerom hore viac.
          float flame = smoothstep(0.045, 0.02, abs(uv.x - fire.x)) * smoothstep(0.215, 0.25, uv.y) * smoothstep(0.42, 0.34, uv.y);
          vec2 lick = vec2(uv.x * 45.0, uv.y * 22.0 - time * 3.4);
          uv.x += flame * 0.014 * smoothstep(0.21, 0.36, uv.y) * (cloud(lick) - 0.5) * 2.0;
          uv.y += flame * 0.018 * (cloud(lick + 5.0) - 0.5);
          // Para nad hrnčekom.
          float steam = smoothstep(0.04, 0.015, abs(uv.x - 0.737)) * smoothstep(0.475, 0.5, uv.y) * smoothstep(0.6, 0.55, uv.y);
          uv.x += steam * 0.007 * (cloud(vec2(uv.x * 30.0, uv.y * 24.0 - time * 1.1)) - 0.5);
          vec3 art = texture2D(picture, uv).rgb;
          float near = length((uv - fire) * wide);
          float warm = smoothstep(0.0, 0.14, art.r - art.b);
          float beat = 0.5 + 0.5 * cloud(vec2(time * 5.0, 2.0));
          vec3 color = art * (1.0 - warm * 0.3 * (1.0 - beat) * smoothstep(1.0, 0.05, near));
          color += vec3(1.0, 0.4, 0.1) * smoothstep(0.45, 0.0, near) * (0.03 + 0.07 * beat);
          // Iskry.
          vec2 cell = vec2((uv.x + sin(uv.y * 14.0 + time) * 0.006) * 60.0, uv.y * 14.0 - time * 1.5);
          vec2 id = floor(cell);
          float spark = step(0.8, grain(id)) * smoothstep(0.16, 0.0, length((fract(cell) - 0.5) * vec2(1.0, 2.8)));
          color += vec3(1.0, 0.5, 0.12) * spark * smoothstep(0.05, 0.01, abs(uv.x - fire.x)) * smoothstep(0.36, 0.4, uv.y) * smoothstep(0.62, 0.42, uv.y);
          // Dážď len vonku na ulici.
          float outside = smoothstep(0.02, 0.1, art.b - art.r) * smoothstep(0.43, 0.47, uv.x) * smoothstep(0.7, 0.66, uv.x) * step(0.6, uv.y);
          color += vec3(0.4, 0.58, 0.8) * outside * (rain(uv * wide, 80.0, time * 3.0) + rain(uv * wide + 3.0, 130.0, time * 3.8)) * 0.28;
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }`))}resize(e){this.uniforms.aspect.value=e,H(e,1.03,this.uniforms.crop.value)}update(e,t){let{pointer:n}=this.eye;this.uniforms.time.value=t,this.uniforms.drift.value.set(n.x*.007,n.y*.004)}},$=40,ee=class{camera=new u($,1,.05,90);pointer={x:0,y:0,fresh:!1};gl=new d({antialias:!0,alpha:!0});icons=new Map;street=null;hideout=null;fallen=null;dawn=null;plan=null;rest=null;now=null;host=null;ink=null;raf=0;last=0;time=0;pace=new v(Math.min(1.5,window.devicePixelRatio||1));constructor(){this.gl.shadowMap.enabled=!0,this.gl.shadowMap.type=1,this.gl.domElement.className=`stage`,window.addEventListener(`resize`,()=>this.resize()),window.addEventListener(`pointermove`,e=>{this.pointer.x=e.clientX/window.innerWidth*2-1,this.pointer.y=1-e.clientY/window.innerHeight*2,this.pointer.fresh=!0})}title(e){this.street??=new U(this),this.show(this.street,e),this.fallen??=new W(this),_()}shop(e,t){this.hideout??=new Z(this),this.hideout.look(t),this.show(this.hideout,e)}look(e){this.hideout?.look(e)}over(e){this.fallen??=new W(this),this.fallen.reset(),this.show(this.fallen,e)}daily(e){this.plan??=new X(this),this.show(this.plan,e)}pause(e){this.rest??=new Q(this),this.show(this.rest,e)}victory(e){this.dawn??=new Y(this),this.dawn.reset(),this.show(this.dawn,e)}show(e,t){this.host=t,this.now=e,t.prepend(this.gl.domElement),this.resize(),cancelAnimationFrame(this.raf),this.last=performance.now(),this.frame(this.last)}stop(){cancelAnimationFrame(this.raf),this.host=this.now=null,this.gl.domElement.remove()}light(e,t,n){this.host?.style.setProperty(`--torch-x`,`${e*window.innerWidth}px`),this.host?.style.setProperty(`--torch-y`,`${(1-t)*window.innerHeight}px`),this.host?.style.setProperty(`--torch`,String(n))}resize(){let[e,t]=[window.innerWidth,window.innerHeight],{ratio:n}=this.pace;this.gl.setPixelRatio(n),this.gl.setSize(e,t),this.camera.aspect=e/t,this.camera.updateProjectionMatrix(),this.now?.resize(e/t)}frame(e){this.raf=requestAnimationFrame(e=>this.frame(e));let t=Math.min(.05,Math.max(0,(e-this.last)/1e3));this.last=e,this.now&&this.host&&!this.host.hidden&&(this.time+=t,this.pace.measure(e)&&this.resize(),this.now.update(t,this.time),this.gl.render(this.now.scene,this.camera))}icon(e){let i=this.icons.get(e);if(!i){let o=new p;o.add(new c(13161704,6969932,4.2));let s=new n(16768168,7);s.position.set(-2,3,4),o.add(s);let l=f(e);l.rotation.set(.18,-.4,e.startsWith(`weapon`)?.62:.12);let d=new a().add(l);o.add(d);let m=new t().setFromObject(l).getBoundingSphere(new y);l.position.sub(m.center);let h=new u(20,1,.01,50);h.position.z=m.radius*(e.startsWith(`weapon`)?.8:.94)/Math.sin(10*Math.PI/180);let g=this.gl.getPixelRatio(),_=this.gl.getSize(new r);this.gl.setPixelRatio(1),this.gl.setSize(144,144,!1),this.gl.setClearColor(0,0),(this.ink??=new S).render(this.gl,o,h),i=document.createElement(`canvas`),i.width=i.height=144,i.getContext(`2d`).drawImage(this.gl.domElement,0,0),l.geometry.dispose(),this.gl.setPixelRatio(g),this.gl.setSize(_.x,_.y,!1),this.icons.set(e,i)}let o=document.createElement(`canvas`);return o.className=`icon`,o.width=i.width,o.height=i.height,o.getContext(`2d`).drawImage(i,0,0),o}};export{ee as Stage};