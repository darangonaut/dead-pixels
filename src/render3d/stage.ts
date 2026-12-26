import * as THREE from 'three';
import type { Carry } from '@/game/game';
import type { ShopItemId } from '@/game/shop';
import { type CityMap, Tile } from '@/game/map';
import { WEAPON_ORDER } from '@/game/weapons';
import { addBuilding } from './buildings';
import { addCar } from './car';
import { type Figure, helicopter, hero, MOODS, warmUp, zombie } from './figures';
import { Fire } from './fire';
import { goods, weapon } from './gear';
import { Ink } from './ink';
import { Pace } from './pace';
import { BLOOD, Gore, POOL } from './gore';
import { CELL, GLOW, Kit, LIT, shade, splat } from './kit';
import { Shell, Skin } from './shell';
import type { Site } from './site';
import { wallMaterial } from './surface';

const FOV = 40;
/** V hre sú domy nízke, aby nezakryli ulicu. Tu sa na ne pozerá zo zeme, preto sú väčšie. */
const HOUSE = 1.55;
/** Po tomto čase bez pohybu myši baterka blúdi sama (s). */
const IDLE = 3;
const rand = (i: number) => Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;

interface Set3D {
  /** Prekreslí sa ako komiks. */
  readonly inked?: boolean;
  scene: THREE.Scene;
  update(dt: number, time: number): void;
  resize(aspect: number): void;
}

/** Flákatý povrch (asfalt, omietka): farba aj lesk sa menia po škvrnách. */
function grunge(size: number, repeat: number, low: number, high: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const tone = (v: number, a: number) => `rgba(${v},${v},${v},${a})`;
  ctx.fillStyle = tone((low + high) / 2, 1);
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 260; i++) {
    const r = size * (0.02 + rand(i) * 0.12);
    const [x, y] = [rand(i + 400) * size, rand(i + 800) * size];
    const v = low + (high - low) * rand(i + 1200);
    // Cez okraj sa škvrna zopakuje, aby sa dlaždice spojili.
    for (const dx of [-size, 0, size])
      for (const dy of [-size, 0, size]) {
        const soft = ctx.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
        soft.addColorStop(0, tone(v, 0.4));
        soft.addColorStop(1, tone(v, 0));
        ctx.fillStyle = soft;
        ctx.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
      }
  }
  for (let i = 0; i < size * 26; i++) {
    ctx.fillStyle = tone(rand(i + 5000) * 255, 0.09);
    ctx.fillRect(rand(i) * size, rand(i + 9000) * size, 1.4, 1.4);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeat, repeat);
  map.anisotropy = 8;
  return map;
}

/** Kužeľ svetla viditeľný v hmle. Dĺžka 1 v smere +x, veľkosť určí mierka. */
function beam(): THREE.Mesh {
  const g = new THREE.CylinderGeometry(1, 0.05, 1, 40, 24, true)
    .rotateZ(-Math.PI / 2)
    .translate(0.5, 0, 0);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { power: { value: 1 } },
    vertexShader: /* glsl */ `
      varying float along; varying vec3 n; varying vec3 eye;
      void main() {
        along = position.x;
        vec4 at = modelViewMatrix * vec4(position, 1.0);
        n = normalize(normalMatrix * normal);
        eye = normalize(-at.xyz);
        gl_Position = projectionMatrix * at;
      }`,
    fragmentShader: /* glsl */ `
      uniform float power; varying float along; varying vec3 n; varying vec3 eye;
      void main() {
        // Na hrane vyjde pri vyhladzovaní aj viac než 1 a mocnina by nemala výsledok.
        float edge = pow(abs(dot(normalize(n), normalize(eye))), 2.2);
        float a = edge * pow(max(0.0, 1.0 - along), 1.7) * smoothstep(0.0, 0.03, along) * 0.2 * power;
        gl_FragColor = vec4(vec3(1.0, 0.9, 0.7) * a, 1.0);
      }`,
  });
  return new THREE.Mesh(g, material);
}

const lamp = (color: number, power: number, distance: number, at: [number, number, number]) => {
  const light = new THREE.PointLight(color, power, distance, 1.4);
  light.position.set(...at);
  return light;
};

/** Nočná ulica: hrdina zozadu, baterka ide za myšou a mŕtvi sa blížia, keď na nich nesvieti. */
class Street implements Set3D {
  readonly scene = new THREE.Scene();
  private readonly player = hero(['pistol'], false, true);
  private readonly torch = new THREE.SpotLight(0xffe2ae, 460, 44, 0.25, 0.65, 1.25);
  private readonly cone = beam();
  private readonly fires = new Fire();
  private readonly glow = lamp(0xff7a2a, 30, 22, [-3.6, 1.4, -17]);
  private readonly dead: { figure: Figure; x: number; z: number; step: number; speed: number }[] =
    [];
  private readonly stone = wallMaterial();
  private readonly rain: THREE.LineSegments;
  private readonly aim = new THREE.Vector3(0, 1.4, -14);
  private moved = -IDLE;

  constructor(private readonly stage: Stage) {
    const { scene } = this;
    scene.background = new THREE.Color(0x04060a);
    scene.fog = new THREE.FogExp2(0x05070c, 0.042);
    scene.add(new THREE.HemisphereLight(0x51648c, 0x08080c, 0.32));
    const moon = new THREE.DirectionalLight(0x7c92c4, 0.35);
    moon.position.set(-4, 9, -8);
    scene.add(moon);

    const road = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 80).rotateX(-Math.PI / 2).translate(0, 0, -25),
      new THREE.MeshStandardMaterial({
        color: 0x3a3d44,
        map: grunge(512, 12, 90, 210),
        roughnessMap: grunge(256, 5, 40, 255),
        roughness: 0.85,
      }),
    );
    road.receiveShadow = true;
    scene.add(road);
    this.buildStreet();

    const p = this.player;
    p.figure.root.traverse((one) => (one.castShadow = false));
    scene.add(
      p.figure.root,
      this.torch,
      this.torch.target,
      this.cone,
      this.glow,
      this.fires.points,
    );
    // Slabé svetlo zozadu, aby hrdina nesplynul s tmou.
    scene.add(lamp(0x8fa6cc, 9, 7, [0.2, 3.4, 3.4]));
    this.torch.castShadow = true;
    this.torch.shadow.mapSize.set(2048, 2048);
    this.torch.shadow.camera.near = 0.6;
    this.torch.shadow.bias = -0.001;
    this.torch.shadow.normalBias = 0.03;

    const kinds = ['walker', 'runner', 'walker', 'spitter', 'brute', 'walker', 'walker'] as const;
    kinds.forEach((kind, i) => {
      const figure = zombie(kind, i * 5.3 + 2, true);
      const one = {
        figure,
        x: -2.4 + ((i * 2.9) % 6.4),
        z: -9 - i * 3.1,
        step: rand(i) * 2,
        speed: kind === 'runner' ? 0.9 : 0.5,
      };
      scene.add(figure.root);
      this.dead.push(one);
    });

    const drops = new Float32Array(700 * 6);
    for (let i = 0; i < 700; i++) {
      const [x, y, z] = [(rand(i) - 0.5) * 16, rand(i + 900) * 7, 3 - rand(i + 1800) * 20];
      drops.set([x, y, z, x + 0.015, y + 0.22, z], i * 6);
    }
    this.rain = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(drops, 3)),
      new THREE.LineBasicMaterial({ color: 0x8fa2c0, transparent: true, opacity: 0.13 }),
    );
    this.rain.frustumCulled = false;
    scene.add(this.rain);
  }

  private buildStreet(): void {
    const kit = new Kit();
    const lit = new Kit(true);
    // Domy sú tie isté ako v hre: dva rady políčok natočené fasádou do ulice.
    const site: Site = {
      map: { width: 80, height: 4, district: 'city' } as CityMap,
      at: (_, y) => (y < 2 ? Tile.Building : Tile.Road),
      v: () => 0,
    };
    const row = 22;
    for (const s of [-1, 1]) {
      const shell = new Shell();
      const glow = new Kit(true);
      const first = s > 0 ? 40 : 4;
      for (let x = first; x < first + row; x++)
        for (const y of [0, 1]) addBuilding(site, x, y, shell, glow, new Kit());
      const place = new THREE.Matrix4()
        .makeTranslation(s * 6.95, 0, s > 0 ? 6 - row * CELL * HOUSE : 6)
        .multiply(new THREE.Matrix4().makeRotationY((-s * Math.PI) / 2))
        .multiply(new THREE.Matrix4().makeScale(HOUSE, HOUSE, HOUSE))
        .multiply(new THREE.Matrix4().makeTranslation(-first * CELL, 0, -2 * CELL));
      const houses = shell.mesh(this.stone);
      houses.geometry.applyMatrix4(place);
      this.scene.add(houses);
      if (glow.empty) continue;
      const windows = glow.mesh(undefined, false);
      windows.geometry.applyMatrix4(place);
      this.scene.add(windows);
    }
    const path = new Shell();
    for (const s of [-1, 1]) {
      path.box(0x74767c, Skin.Concrete, 2.6, 0.14, 66, s * 5.75, 0, -27);
      // Obrubník z kameňov, sem-tam jeden vypadol.
      for (let i = 0; i < 44; i++)
        if (rand(i + (s > 0 ? 90 : 140)) > 0.06)
          path.box(0x9a9da6, Skin.Concrete, 0.22, 0.17, 1.46, s * 4.42, 0, 5 - i * 1.5);
    }
    this.scene.add(path.mesh(this.stone));
    // Stredová čiara je ošúchaná.
    for (let i = 0; i < 14; i++)
      if (rand(i + 70) > 0.25) kit.box(0x8b7f58, 0.13, 0.012, 1.7, 0, 0, 1 - i * 3.6);
    addCar(kit, lit, { color: 0x6a2622 }, -3.3, -7.2, 1.15);
    addCar(kit, lit, { color: 0x3a3c40, burnt: true }, 3.4, -13.5, -0.7);
    addCar(kit, lit, { color: 0xb9b8b0, ambulance: true }, -1.2, -25, 0.5);
    addCar(kit, lit, { color: 0x34506a }, 3.3, -21.5, 1.9);
    // Lampy: jedna sa nakláňa.
    [
      [-4.7, -4, 0.02],
      [4.7, -10.5, -0.14],
      [-4.7, -20, 0.05],
    ].forEach(([x, z, lean], i) => {
      const inward = x! < 0 ? 1 : -1;
      kit.tube(0x26282c, 0.075, 5.2, x, 0, z, 9, 0.05, [0, 0, lean!]);
      kit.box(0x26282c, 1.3, 0.08, 0.12, x! + inward * 0.6 - lean! * 5, 5.1, z, [0, 0, lean!]);
      kit.box(i === 1 ? 0x17181a : 0x35332c, 0.5, 0.1, 0.2, x! + inward * 1.1 - lean! * 5, 5, z);
    });
    // Sud, v ktorom horí.
    kit.add(new THREE.CylinderGeometry(0.42, 0.42, 1.05, 18, 1, true), 0x4a2a1c, -3.6, 0.52, -17);
    for (const y of [0.35, 0.72])
      kit.add(
        new THREE.TorusGeometry(0.43, 0.025, 5, 20).rotateX(Math.PI / 2),
        0x2c1a12,
        -3.6,
        y,
        -17,
      );
    // Papiere a sutina.
    for (let i = 0; i < 90; i++) {
      const [x, z] = [(rand(i + 300) - 0.5) * 11, 3 - rand(i + 500) * 30];
      const y = Math.abs(x) > 4.4 ? 0.145 : 0.005;
      if (i % 3)
        kit.add(new THREE.DodecahedronGeometry(0.03 + rand(i) * 0.08, 0), 0x4c4a48, x, y + 0.02, z);
      else kit.box(0x9c968a, 0.2, 0.004, 0.29, x, y, z, [0, rand(i) * 6, 0]);
    }
    const street = kit.mesh();
    this.scene.add(street, lit.mesh(undefined, false));

    const blood = new THREE.Mesh(
      splat(0.3).scale(1.1, 1, 0.9),
      new THREE.MeshPhongMaterial({ color: 0x2a0508, specular: 0x553333, shininess: 60 }),
    );
    blood.position.set(-1.5, 0.012, -3.9);
    this.scene.add(blood);
    const body = zombie('walker', 0, true);
    body.eyes.visible = false;
    body.mood(MOODS.dead);
    body.relax(4);
    body.tilt.rotation.z = Math.PI / 2;
    body.tilt.position.y = 0.17;
    body.root.position.set(-1.1, 0, -3.8);
    body.root.rotation.y = 0.5;
    this.scene.add(body.root);
  }

  resize(aspect: number): void {
    const half = Math.tan((FOV * Math.PI) / 360) * 4.3;
    this.player.figure.root.position.set(Math.min(2.1, half * aspect * 0.5), 0, 0.7);
  }

  update(dt: number, time: number): void {
    const { stage } = this;
    const { camera, pointer } = stage;
    camera.position.set(pointer.x * 0.12, 1.72 + Math.sin(time * 0.8) * 0.012, 5);
    camera.lookAt(0.1 + pointer.x * 0.25, 1.62, -10);
    camera.updateMatrixWorld();

    if (pointer.fresh) this.moved = time;
    pointer.fresh = false;
    const auto = time - this.moved > IDLE;
    const at = auto
      ? { x: Math.sin(time * 0.33) * 0.62 - 0.08, y: Math.sin(time * 0.21) * 0.16 - 0.02 }
      : pointer;
    const goal = new THREE.Vector3(at.x, at.y, 0.5)
      .unproject(camera)
      .sub(camera.position)
      .normalize();
    // Mieri sa na zem alebo do diaľky, podľa toho, čo je bližšie.
    const far = goal.y < -0.02 ? Math.min(15, -1.7 / goal.y) : 15;
    goal.multiplyScalar(far).add(camera.position);
    goal.z = Math.min(goal.z, -2.5);
    this.aim.lerp(goal, 1 - Math.exp(-7 * dt));

    const { figure } = this.player;
    const { root } = figure;
    const from = new THREE.Vector3(root.position.x - 0.14, 1.47, root.position.z - 0.3);
    const dir = this.aim.clone().sub(from).normalize();
    root.rotation.y = Math.atan2(-dir.z, dir.x) * 0.75 + (Math.PI / 2) * 0.25;
    figure.walk(0, 0);
    figure.bones[1]!.rotation.y = Math.sin(time * 1.6) * 0.012;
    const flicker = Math.sin(time * 1.7) + Math.sin(time * 4.3) > 1.86 ? 0.25 : 1;
    this.torch.intensity = 460 * flicker;
    this.torch.position.copy(from);
    this.torch.target.position.copy(this.aim);
    this.cone.position.copy(from);
    this.cone.scale.set(16, 3.5, 3.5);
    this.cone.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);
    (this.cone.material as THREE.ShaderMaterial).uniforms.power!.value = flicker * 2.4;
    stage.light(this.aim, flicker);

    for (const one of this.dead) {
      const to = new THREE.Vector3(one.x, 1.2, one.z).sub(from);
      const away = to.length();
      const seen = flicker === 1 && to.normalize().dot(dir) > 0.965;
      // Osvetlený stuhne, v tme ide ďalej. Úplne blízko sa stratí a príde znova z diaľky.
      if (!seen) {
        one.step += dt * one.speed * 1.7;
        const k = (dt * one.speed) / away;
        one.x += (root.position.x - 1.2 - one.x) * k * (away < 12 ? 0.35 : 0.1);
        one.z += dt * one.speed;
        if (one.z > -3.6) [one.x, one.z] = [-2.4 + Math.random() * 6.2, -32 - Math.random() * 6];
      }
      const { figure: f } = one;
      f.root.position.set(one.x, 0, one.z);
      f.root.rotation.y = Math.atan2(-(root.position.z + 3 - one.z), root.position.x - 1 - one.x);
      f.walk(one.step, 0.42);
      f.tilt.rotation.x = Math.sin(one.step * Math.PI) * 0.07;
      if (seen) f.bones[2]!.rotation.x = Math.sin(time * 23) * 0.05;
    }
    this.fires.burn(-3.6, 1, -17, 0.75);
    this.fires.update(dt);
    this.glow.intensity = 26 + Math.sin(time * 13) * 5 + Math.sin(time * 31) * 4;

    const drops = this.rain.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < drops.count; i += 2) {
      let y = drops.getY(i) - dt * 9;
      if (y < 0) y += 7;
      drops.setY(i, y);
      drops.setY(i + 1, y + 0.22);
    }
    drops.needsUpdate = true;
  }

  fit(height: number): void {
    this.fires.fit(height, FOV);
  }
}

/** Úkryt medzi úrovňami: hrdina pod hojdajúcou sa žiarovkou, za oknom prechádzajú mŕtvi. */
class Hideout implements Set3D {
  readonly inked = true;
  readonly scene = new THREE.Scene();
  private readonly plain = hero(WEAPON_ORDER, false, true);
  private armoured: ReturnType<typeof hero> | null = null;
  private readonly bulb = new THREE.PointLight(0xffe0bc, 15, 14, 1.3);
  private readonly lantern = lamp(0xff9440, 3, 6, [0, 0, 0]);
  private readonly fill = new THREE.PointLight(0xb8c4d8, 5, 5, 1.2);
  private readonly cord = new THREE.Group();
  private readonly torch = new THREE.SpotLight(0xffe2ae, 0, 9, 0.42, 0.7, 1);
  private readonly cone = beam();
  private readonly passer = zombie('walker', 0, true);
  private readonly bench = new THREE.Group();
  private readonly guns = new Map(WEAPON_ORDER.map((id) => [id, weapon(id)] as const));
  private readonly room = new THREE.Group();
  private turn = 0;
  private bright = 0;

  constructor(private readonly stage: Stage) {
    const { scene, room } = this;
    scene.background = new THREE.Color(0x030406);
    scene.add(new THREE.HemisphereLight(0x46567a, 0x0a0806, 0.35), room);
    const plaster = new THREE.MeshStandardMaterial({
      color: 0x5d5b55,
      map: grunge(512, 2, 90, 225),
      roughness: 0.95,
    });
    const wall = (w: number, h: number, x: number, y: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.25), plaster);
      mesh.position.set(x, y, -2.4);
      mesh.receiveShadow = true;
      room.add(mesh);
    };
    // Stena s oknom (stred okna x = −1,75, y = 1,75).
    wall(6, 5, -5.45, 2);
    wall(12, 5, 4.95, 2);
    wall(1.4, 1.1, -1.75, 0.55);
    wall(1.4, 2.4, -1.75, 3.6);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(22, 10).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: 0x47433e,
        map: grunge(512, 4, 70, 210),
        roughnessMap: grunge(256, 3, 60, 255),
      }),
    );
    floor.receiveShadow = true;
    room.add(floor);
    const night = new THREE.Mesh(
      new THREE.PlaneGeometry(9, 5),
      new THREE.MeshBasicMaterial({ color: 0x1b2a3c }),
    );
    night.position.set(-1.75, 2, -5);
    room.add(night, this.passer.root);
    this.passer.eyes.visible = false;
    this.passer.mood(new THREE.MeshBasicMaterial({ color: 0x05070a }));

    const kit = new Kit();
    type Turn = [number, number, number];
    const plank = (
      color: number,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      turn?: Turn,
    ) => kit.soft(color, w, h, d, x, y, z, 0.014, turn);
    /** Debna: doskové boky a zosilnené rohy. */
    const crate = (
      color: number,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
    ) => {
      plank(color, w, h, d, x, y, z);
      const rows = Math.max(2, Math.round(h / 0.13));
      for (let i = 0; i < rows; i++)
        plank(
          shade(color, 0.85 + rand(i + x * 9) * 0.4),
          w + 0.02,
          h / rows - 0.014,
          0.02,
          x,
          y + (i * h) / rows + 0.007,
          z + d / 2,
        );
      for (const side of [-1, 1])
        plank(shade(color, 0.7), 0.06, h, 0.03, x + side * (w / 2 - 0.03), y, z + d / 2 + 0.016);
    };
    // Dosky cez okno, stôl s náradím, police a plechové dvere.
    [
      [0.12, 0.1],
      [0.62, -0.07],
      [1.02, 0.16],
    ].forEach(([y, lean]) => {
      plank(0x6a4c33, 1.75, 0.2, 0.05, -1.75, 1.1 + y!, -2.24, [0, 0, lean!]);
      for (const side of [-1, 1])
        kit.add(
          new THREE.SphereGeometry(0.014, 8, 6),
          0x2b2a2a,
          -1.75 + side * 0.76,
          1.2 + y! + side * lean! * 0.76,
          -2.21,
        );
    });
    // Stôl z dosák, medzi nimi škáry.
    for (let i = 0; i < 4; i++)
      plank(0x5b4430, 2.7 + rand(i) * 0.06, 0.06, 0.2, 0.72, 0.88, -2.07 + i * 0.212);
    plank(0x4a3622, 2.5, 0.1, 0.04, 0.72, 0.77, -1.36);
    for (const x of [-0.5, 1.95])
      for (const z of [-2.05, -1.45]) plank(0x46331f, 0.1, 0.88, 0.1, x, 0, z);
    plank(0x46331f, 2.4, 0.05, 0.7, 0.72, 0.28, -1.75);
    crate(0x3f4433, 0.5, 0.34, 0.45, 0.1, 0.33, -1.75);
    crate(0x4a3a28, 0.62, 0.26, 0.45, 0.8, 0.33, -1.75);
    crate(0x3f4433, 0.4, 0.42, 0.45, 1.5, 0.33, -1.75);
    for (const y of [1.75, 2.3]) {
      plank(0x5b4430, 2.3, 0.05, 0.32, 0.85, y, -2.12);
      for (const x of [-0.05, 1.75])
        kit.tube(0x2c2d30, 0.012, 0.3, x, y - 0.24, -2.14, 8, 0.012, [0.75, 0, 0]);
    }
    // Plechovky s viečkami, fľaše a zaváraniny.
    for (let i = 0; i < 11; i++) {
      const y = i < 6 ? 1.8 : 2.35;
      const high = 0.13 + rand(i + 3) * 0.17;
      const x = -0.1 + (i % 6) * 0.36 + rand(i + 9) * 0.08;
      const radius = 0.05 + rand(i) * 0.035;
      const color = [0x6c675c, 0x59331f, 0x3d4d47][i % 3]!;
      kit.tube(color, radius, high, x, y, -2.12, 18);
      if (i % 3 === 2) {
        kit.tube(color, radius, 0.05, x, y + high, -2.12, 18, 0.018);
        kit.tube(color, 0.018, 0.07, x, y + high + 0.05, -2.12, 12);
      } else kit.tube(0x8a867c, radius + 0.004, 0.014, x, y + high - 0.004, -2.12, 18);
    }
    // Plechové dvere so závorou.
    kit.soft(0x2c2f33, 1.7, 3, 0.1, -4, 0, -2.25, 0.03);
    for (let y = 0.2; y < 2.9; y += 0.3) kit.soft(0x3b3f45, 1.6, 0.05, 0.05, -4, y, -2.18, 0.02);
    plank(0x5b4430, 1.95, 0.16, 0.09, -4, 1.3, -2.12, [0, 0, 0.03]);
    crate(0x574431, 0.8, 0.56, 0.6, -3, 0, -1.6);
    crate(0x4d3b29, 0.5, 0.35, 0.45, -2.75, 0.56, -1.7);
    // Vpravo, za ponukou: sud, posteľ s dekou, skriňa, kanister a rúry pod stropom.
    kit.tube(0x3d2a20, 0.33, 0.95, 2.75, 0, -1.6, 28);
    for (const y of [0.03, 0.32, 0.63, 0.93])
      kit.add(
        new THREE.TorusGeometry(0.335, 0.016, 6, 28).rotateX(Math.PI / 2),
        0x2a1c15,
        2.75,
        y,
        -1.6,
      );
    for (const x of [3.35, 5.35])
      for (const z of [-2.05, -1.15]) kit.tube(0x33363a, 0.025, x < 4 ? 0.85 : 0.6, x, 0, z, 10);
    kit.soft(0x5a5a52, 2.05, 0.18, 0.95, 4.35, 0.36, -1.6, 0.08);
    kit.soft(0x43503f, 1.35, 0.1, 1.02, 4.7, 0.49, -1.58, 0.05);
    kit.soft(0x43503f, 1.3, 0.42, 0.04, 4.7, 0.14, -1.09, 0.02, [0.06, 0, 0]);
    kit.soft(0x86806f, 0.42, 0.15, 0.62, 3.62, 0.52, -1.6, 0.07, [0, 0, 0.1]);
    kit.soft(0x3c4248, 0.95, 2.05, 0.42, 6.1, 0, -2.05, 0.03);
    for (const x of [5.86, 6.34]) {
      kit.soft(0x454c53, 0.44, 1.92, 0.03, x, 0.06, -1.83, 0.015);
      for (const y of [1.6, 1.68, 1.76]) kit.soft(0x1b1e21, 0.26, 0.02, 0.02, x, y, -1.815, 0.008);
    }
    kit.soft(0x5a2119, 0.34, 0.42, 0.17, 2.5, 0, -0.75, 0.04, [0, 0.4, 0]);
    kit.tube(0x2a1210, 0.03, 0.08, 2.4, 0.41, -0.71, 12);
    for (const [y, radius] of [
      [3.1, 0.06],
      [2.88, 0.035],
    ] as const)
      kit.add(
        new THREE.CylinderGeometry(radius, radius, 9, 14).rotateZ(Math.PI / 2),
        0x3a3230,
        4.2,
        y,
        -2.15,
      );
    // Mapa s vyznačenou cestou a rádio, ktoré ešte svieti.
    kit.soft(0x8a7f66, 1.25, 0.85, 0.01, 3.9, 1.5, -2.265, 0.004, [0, 0, -0.03]);
    for (let i = 0; i < 9; i++)
      kit.soft(
        i % 3 ? 0x5c5442 : 0x7a1a16,
        0.16 + rand(i + 31) * 0.4,
        0.012,
        0.006,
        3.5 + rand(i + 5) * 0.75,
        1.6 + rand(i + 17) * 0.62,
        -2.255,
        0.003,
        [0, 0, rand(i + 23) * 3],
      );
    crate(0x4d3b29, 0.6, 0.5, 0.5, 5.35, 0, -0.75);
    kit.soft(0x23262a, 0.42, 0.24, 0.16, 5.35, 0.5, -0.75, 0.03);
    kit.tube(0x5a5a5c, 0.005, 0.5, 5.52, 0.72, -0.78, 6, 0.003, [0, 0, -0.3]);
    // Petrolejka na zemi: ukáže aspoň obrysy vecí pod ponukou.
    kit.tube(0x3a2c1c, 0.075, 0.07, 3.3, 0, -0.55, 18);
    kit.tube(0x3a2c1c, 0.05, 0.05, 3.3, 0.23, -0.55, 18, 0.03);
    for (const a of [0, 1.57, 3.14, 4.71])
      kit.tube(
        0x3a2c1c,
        0.006,
        0.18,
        3.3 + Math.cos(a) * 0.055,
        0.06,
        -0.55 + Math.sin(a) * 0.055,
        6,
      );
    kit.add(new THREE.TorusGeometry(0.075, 0.005, 6, 20), 0x3a2c1c, 3.3, 0.27, -0.55);
    room.add(
      new Kit(true).soft(0xc06a1c, 0.09, 0.03, 0.01, 5.28, 0.62, -0.667, 0.004).mesh(GLOW, false),
      new Kit(true)
        .add(
          new THREE.SphereGeometry(1, 14, 10).scale(0.03, 0.06, 0.03),
          0xffa040,
          3.3,
          0.14,
          -0.55,
        )
        .mesh(GLOW, false),
      this.lantern,
    );
    this.lantern.position.set(3.3, 0.35, -0.4);
    // Čiary na stene, koľko nocí prešlo.
    for (let i = 0; i < 13; i++)
      kit.box(
        0x24211f,
        0.014,
        0.17,
        0.004,
        -0.62 + (i % 5) * 0.055 - (i % 5 === 4 ? 0.14 : 0),
        1.78 - Math.floor(i / 5) * 0.25,
        -2.27,
        [0, 0, i % 5 === 4 ? 1.1 : 0],
      );
    room.add(kit.mesh());
    room.add(this.bench);

    const wire = new Kit(true)
      .tube(0x0c0c0d, 0.008, 1.6, 0, -1.6, 0, 6)
      .tube(0x1c1c1e, 0.035, 0.09, 0, -1.66, 0, 10)
      .mesh();
    wire.castShadow = false;
    const glass = new THREE.Mesh(
      new THREE.SphereGeometry(0.052, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xffd9a0 }),
    );
    glass.position.y = -1.71;
    this.bulb.position.y = -1.74;
    this.bulb.castShadow = true;
    this.bulb.shadow.mapSize.set(1024, 1024);
    this.bulb.shadow.bias = -0.003;
    this.bulb.shadow.normalBias = 0.03;
    this.bulb.shadow.radius = 4;
    this.cord.add(wire, glass, this.bulb);
    this.cord.position.set(1.05, 4.35, 0.95);
    room.add(this.cord, lamp(0x5a80b8, 7, 6, [-1.75, 1.9, -3]));
    // Žiarovka visí nad hlavou; bez svetla spredu by trup ostal v tme.
    room.add(this.fill);
    this.fill.position.set(0.1, 1.15, 2.5);
    scene.add(this.plain.figure.root, this.torch, this.torch.target, this.cone);
  }

  private get player() {
    return this.armoured?.figure.root.visible ? this.armoured : this.plain;
  }

  /** Hrdina s aktuálnou (alebo skúšanou) výbavou. */
  look(carry: Carry): void {
    const tough = carry.upgrades.health > 0;
    if (tough && !this.armoured) {
      this.armoured = hero(WEAPON_ORDER, true, true);
      this.scene.add(this.armoured.figure.root);
    }
    this.plain.figure.root.visible = !tough;
    if (this.armoured) this.armoured.figure.root.visible = tough;
    const { figure, guns } = this.player;
    figure.hold(carry.weapon);
    for (const [id, mesh] of guns) mesh.visible = id === carry.weapon;
    this.bright = 5 + carry.upgrades.flashlight * 3;
    // Ostatné vlastnené zbrane ležia na stole.
    this.bench.clear();
    carry.owned
      .filter((id) => id !== carry.weapon)
      .forEach((id, i) => {
        const mesh = this.guns.get(id)!;
        mesh.scale.setScalar(1.15);
        mesh.rotation.set(-Math.PI / 2 + 0.05, 0, 0.16 - i * 0.1);
        mesh.position.set(-0.2 + (i % 2) * 1.15, 0.97, -1.95 + Math.floor(i / 2) * 0.4);
        this.bench.add(mesh);
      });
  }

  resize(aspect: number): void {
    // Hrdina stojí v ľavej časti, vpravo je ponuka.
    const half = Math.tan((FOV * Math.PI) / 360) * 4.4;
    const x = aspect > 1 ? -half * aspect * 0.33 : 0;
    this.room.position.x = x - 0.35;
    for (const one of [this.plain, this.armoured]) one?.figure.root.position.set(x, 0, 0);
  }

  update(dt: number, time: number): void {
    const { camera, pointer } = this.stage;
    camera.position.set(pointer.x * 0.1, 1.45, 4.4);
    camera.lookAt(pointer.x * 0.05, 1.12, 0);
    const swing = Math.sin(time * 1.25) * 0.11;
    this.cord.rotation.set(Math.sin(time * 0.9) * 0.05, 0, swing);
    const dim = Math.sin(time * 0.9) + Math.sin(time * 5.1) > 1.9 ? 0.35 : 1;
    this.bulb.intensity = 10 * dim;
    this.lantern.intensity = 3 + Math.sin(time * 9) * 0.25 + Math.sin(time * 23) * 0.2;

    const { figure } = this.player;
    figure.root.position.x = this.plain.figure.root.position.x;
    this.turn += (-0.95 + pointer.x * 0.35 - this.turn) * Math.min(1, dt * 4);
    figure.root.rotation.y = this.turn + Math.sin(time * 0.5) * 0.06;
    figure.walk(0.1, 0);
    // Uvoľnený postoj: ľavá noha kúsok vpredu, špičky von, zbraň sklonená, pohľad spod obočia.
    const [left, right, leftShin, rightShin] = [8, 10, 9, 11].map((n) => figure.bones[n]!.rotation);
    left!.set(0, 0.12, 0.14);
    leftShin!.z = -0.14;
    right!.set(0, -0.3, -0.05);
    rightShin!.z = 0.05;
    figure.arms.rotation.z = -0.16;
    // Dych.
    figure.bones[1]!.rotation.z = Math.sin(time * 1.5) * 0.012;
    figure.bones[2]!.rotation.set(
      0,
      Math.sin(time * 0.7) * 0.12,
      Math.sin(time * 1.5) * 0.015 - 0.07,
    );
    figure.root.updateMatrixWorld(true);
    const from = figure.eyes.getWorldPosition(new THREE.Vector3());
    const dir = new THREE.Vector3(1, -0.16, 0)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), figure.root.rotation.y)
      .normalize();
    this.torch.position.copy(from);
    this.torch.target.position.copy(from).add(dir);
    this.torch.intensity = this.bright;
    this.cone.position.copy(from).addScaledVector(dir, 0.09);
    this.cone.scale.set(2.6, 0.8, 0.8);
    this.cone.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);
    (this.cone.material as THREE.ShaderMaterial).uniforms.power!.value = this.bright / 9;

    // Za oknom občas niekto prejde.
    const t = (time * 0.42) % 11;
    this.passer.root.position.set(-4.6 + t * 0.75, 0, -3.5);
    this.passer.walk(time * 0.8, 0.35);
  }
}

/** Koniec: hrdina leží, baterka mu vypadla a v jej svetle stoja tí, čo ho dostali. */
class Fallen implements Set3D {
  readonly scene = new THREE.Scene();
  private readonly torch = new THREE.SpotLight(0xffdfae, 90, 26, 0.5, 0.8, 1.1);
  private readonly cone = beam();
  private readonly gore = new Gore();
  private readonly crowd: { figure: Figure; x: number; z: number; step: number }[] = [];

  constructor(private readonly stage: Stage) {
    const { scene } = this;
    scene.background = new THREE.Color(0x020304);
    scene.fog = new THREE.FogExp2(0x030406, 0.09);
    scene.add(
      new THREE.HemisphereLight(0x51648c, 0x08080c, 0.3),
      lamp(0x9fb2d0, 7, 6, [-0.6, 1.9, 2.9]),
    );
    const road = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2).translate(0, 0, -12),
      new THREE.MeshStandardMaterial({
        color: 0x34363c,
        map: grunge(512, 8, 80, 210),
        roughnessMap: grunge(256, 4, 30, 255),
        roughness: 0.8,
      }),
    );
    road.receiveShadow = true;
    this.gore.group.position.y = -0.04;
    scene.add(road, this.gore.group);

    const { figure, guns } = hero(['pistol'], false, true);
    guns.get('pistol')!.visible = false;
    figure.relax(7);
    figure.eyes.visible = false;
    figure.tilt.rotation.z = Math.PI / 2;
    figure.tilt.position.y = 0.21;
    figure.root.position.set(0.45, 0, 1.05);
    figure.root.rotation.y = 0.12;
    scene.add(figure.root);
    const dropped = weapon('pistol');
    dropped.position.set(0.75, 0.03, 1.95);
    dropped.rotation.set(Math.PI / 2, 0, 0.7);
    scene.add(dropped);

    const from = new THREE.Vector3(1.15, 0.05, 1.2);
    const to = new THREE.Vector3(0.7, 0.8, -6);
    const dir = to.clone().sub(from).normalize();
    this.torch.position.copy(from);
    this.torch.target.position.copy(to);
    this.torch.castShadow = true;
    this.torch.shadow.mapSize.set(1024, 1024);
    this.torch.shadow.camera.near = 0.3;
    this.torch.shadow.bias = -0.002;
    this.cone.position.copy(from);
    this.cone.scale.set(9, 3.4, 3.4);
    this.cone.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);
    const body = new Kit(true)
      .add(new THREE.CylinderGeometry(0.03, 0.022, 0.2, 14).rotateZ(-Math.PI / 2), 0x1d1f22)
      .mesh();
    body.position.copy(from).addScaledVector(dir, -0.1);
    body.quaternion.copy(this.cone.quaternion);
    scene.add(this.torch, this.torch.target, this.cone, body);

    const kinds = ['walker', 'runner', 'brute', 'walker', 'spitter', 'walker', 'exploder'] as const;
    kinds.forEach((kind, i) => {
      const figure = zombie(kind, i * 3.7 + 1, true);
      const one = {
        figure,
        x: [-1.6, 0.5, 2.3, 1.4, -0.6, 3.4, -2.9][i]!,
        z: [-2.6, -2.9, -4.4, -6, -5.4, -7, -5][i]!,
        step: rand(i) * 2,
      };
      figure.root.rotation.y = Math.atan2(-(0.9 - one.z), -0.4 - one.x);
      scene.add(figure.root);
      this.crowd.push(one);
    });
  }

  /** Kaluž sa pri každom otvorení rozlieva odznova. */
  reset(): void {
    this.gore.stain(-0.75, 1.3, 1.15, BLOOD, POOL, 0.22, 0.4);
    this.crowd.forEach((one, i) => (one.z = [-2.6, -2.9, -4.4, -6, -5.4, -7, -5][i]! - 2.2));
  }

  resize(): void {}

  update(dt: number, time: number): void {
    const { camera, pointer } = this.stage;
    camera.position.set(-0.2 + pointer.x * 0.1, 0.62 + Math.sin(time * 0.5) * 0.01, 4.4);
    camera.lookAt(0.05 + pointer.x * 0.15, 1.02, -3);
    this.gore.update(dt);
    const flicker = Math.sin(time * 1.3) + Math.sin(time * 5.7) > 1.7 ? 0.2 : 1;
    this.torch.intensity = 90 * flicker;
    (this.cone.material as THREE.ShaderMaterial).uniforms.power!.value = flicker * 1.6;
    this.crowd.forEach((one, i) => {
      // Dôjdu k nemu a zostanú sa kolísať.
      const goal = [-2.6, -2.9, -4.4, -6, -5.4, -7, -5][i]!;
      const pace = Math.min(1, Math.max(0, goal - one.z));
      one.z += pace * dt * 0.6;
      one.step += pace * dt * 1.1;
      const { figure } = one;
      figure.root.position.set(one.x, 0, one.z);
      figure.walk(one.step, 0.1 + 0.3 * pace);
      figure.tilt.rotation.set(Math.sin(time * 0.8 + i) * 0.05, 0, -0.04);
      figure.bones[2]!.rotation.x = Math.sin(time * 0.6 + i * 2) * 0.16;
    });
  }
}

/** Dom na obzore: odstúpené poschodia, komíny a vodojemy na streche, niektoré rozbité. */
function skyscraper(kit: Kit, lit: Kit, i: number): void {
  const n = (k: number) => rand(i * 7.3 + k * 31.7);
  const z = -14 - n(1) * 50;
  const x = (n(2) - 0.5) * 92;
  const [w, d] = [2 + n(3) ** 2 * 5, 2.4 + n(4) * 3];
  // Blízke domy ostanú nízke, nech nezakryjú svitanie.
  const high = 2 + n(5) * 6 + (n(6) > 0.85 && z < -24 ? 5 + n(7) * 4 : 0);
  const color = [0x2c2a2e, 0x322b2a, 0x262a30][i % 3]!;
  const dark = shade(color, 0.8);
  const base = -10;
  const top = base + high;
  kit.soft(color, w, high, d, x, base, z, 0.05);
  kit.soft(dark, w + 0.16, 0.16, d + 0.16, x, top - 0.06, z, 0.05);
  // Zvislé rebrá a pásy okien rozbijú holú stenu.
  for (let k = 0; k <= Math.floor(w / 0.9); k++)
    kit.box(dark, 0.09, high - 0.3, 0.08, x - w / 2 + 0.15 + k * 0.9, base, z + d / 2 + 0.02);
  for (let y = top - 0.8; y > Math.max(base + 1, top - 6); y -= 0.75) {
    kit.box(shade(color, 0.5), w - 0.35, 0.36, 0.05, x, y, z + d / 2);
    if (n(y * 3 + 11) > 0.84)
      lit.box(
        n(y) > 0.5 ? 0x9a5a1e : 0x6a5a34,
        0.24,
        0.3,
        0.06,
        x + (n(y * 5) - 0.5) * (w - 0.8),
        y + 0.03,
        z + d / 2 + 0.01,
      );
  }
  const spot = (k: number) => x + (n(k) - 0.5) * w * 0.65;
  const kind = Math.floor(n(8) * 5);
  if (kind === 0) {
    // Ustúpené vrchné poschodia a stožiar.
    kit.soft(color, w * 0.66, 1.3, d * 0.66, x, top, z, 0.05);
    kit.soft(dark, w * 0.38, 1, d * 0.4, x, top + 1.3, z, 0.05);
    kit.tube(dark, 0.045, 2.6, x, top + 2.3, z, 6, 0.012);
  } else if (kind === 1) {
    // Vodojem na nohách.
    const at = spot(9);
    for (const s of [-1, 1]) kit.tube(dark, 0.04, 0.8, at + s * 0.3, top, z + 0.2, 6);
    kit.tube(0x332822, 0.45, 0.85, at, top + 0.7, z, 14);
    kit.tube(dark, 0.5, 0.35, at, top + 1.55, z, 14, 0.03);
  } else if (kind === 2) {
    // Sedlová strecha s komínmi.
    kit.add(
      new THREE.CylinderGeometry(0.02, 0.72, 0.9, 4, 1)
        .rotateY(Math.PI / 4)
        .scale(w * 0.98, 1, d * 0.98),
      dark,
      x,
      top + 0.5,
      z,
    );
    for (const k of [10, 11]) {
      kit.soft(0x3a2a25, 0.3, 1.3, 0.3, spot(k), top, z + d * 0.2, 0.04);
      kit.soft(dark, 0.38, 0.09, 0.38, spot(k), top + 1.28, z + d * 0.2, 0.03);
    }
  } else if (kind === 3) {
    // Zrútený roh: schody z múrov a trčiace prúty.
    for (let k = 0; k < 5; k++) {
      const h = 0.3 + n(k + 12) * (1.7 - k * 0.28);
      const at = x - w / 2 + (k + 0.5) * (w / 5);
      kit.soft(color, w / 5 + 0.03, h, d * 0.5, at, top, z, 0.04, [0, 0, (n(k + 20) - 0.5) * 0.12]);
      if (n(k + 26) > 0.4)
        kit.tube(0x1d1a1a, 0.018, 0.7, at, top + h - 0.1, z, 5, 0.012, [0, 0, n(k + 30) - 0.5]);
    }
  } else {
    // Strojovňa, vetranie a antény.
    kit.soft(dark, 1, 0.75, 1, spot(13), top, z, 0.06);
    kit.tube(dark, 0.22, 0.45, spot(14), top, z + 0.4, 12);
    for (const k of [15, 16]) {
      kit.tube(dark, 0.022, 1.2 + n(k) * 1.4, spot(k), top, z, 5);
      kit.box(dark, 0.5, 0.025, 0.025, spot(k), top + 1.05, z);
    }
  }
}

/** Výhra: vrtuľník odlieta nad mesto, za ktorým začína svitať. */
class Dawn implements Set3D {
  readonly scene = new THREE.Scene();
  private readonly heli = helicopter();
  private readonly fires = new Fire();
  private readonly lead = new THREE.SpotLight(0xfff0d0, 900, 60, 0.13, 0.7, 1.2);
  private readonly cone = beam();
  private readonly blink = lamp(0xff2a20, 0, 6, [0, 0, 0]);
  private wide = 1.6;

  constructor(private readonly stage: Stage) {
    const { scene } = this;
    scene.fog = new THREE.FogExp2(0x2a1c1c, 0.013);
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [8, 512];
    const ctx = canvas.getContext('2d')!;
    const sky = ctx.createLinearGradient(0, 0, 0, 512);
    [
      [0, '#04060c'],
      [0.24, '#0e1220'],
      [0.38, '#33242c'],
      [0.48, '#7a3c28'],
      [0.55, '#c06a30'],
      [1, '#2a1a18'],
    ].forEach(([at, color]) => sky.addColorStop(at as number, color as string));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 8, 512);
    scene.background = new THREE.CanvasTexture(canvas);
    (scene.background as THREE.Texture).colorSpace = THREE.SRGBColorSpace;
    scene.add(new THREE.HemisphereLight(0x5c6a8c, 0x3a2016, 1.5));
    const sun = new THREE.DirectionalLight(0xff9a50, 2.2);
    sun.position.set(6, 3, -14);
    scene.add(sun);

    const kit = new Kit();
    const lit = new Kit(true);
    for (let i = 0; i < 95; i++) skyscraper(kit, lit, i);
    // Žeriav nad rozostavaným domom.
    const [cx, cz] = [-7.5, -27];
    for (const [dx, dz] of [
      [-0.3, -0.3],
      [0.3, -0.3],
      [-0.3, 0.3],
      [0.3, 0.3],
    ] as const)
      kit.tube(0x2a2422, 0.05, 15, cx + dx, -10, cz + dz, 6);
    for (let y = 0; y < 14; y++)
      kit.tube(0x2a2422, 0.03, 1.15, cx, -9.8 + y, cz + 0.3, 5, 0.03, [0, 0, y % 2 ? 0.6 : -0.6]);
    const beamAt = (y: number, long: number, x: number) =>
      kit.add(
        new THREE.CylinderGeometry(0.045, 0.045, long, 6).rotateZ(Math.PI / 2),
        0x2a2422,
        cx + x,
        y,
        cz,
      );
    beamAt(5, 14, 4.4);
    beamAt(5.6, 11, 3);
    for (let i = 0; i < 12; i++)
      kit.tube(0x2a2422, 0.025, 0.8, cx - 2 + i, 4.9, cz, 5, 0.025, [0, 0, i % 2 ? 0.7 : -0.7]);
    kit.tube(0x2a2422, 0.04, 1.8, cx, 5, cz, 6);
    kit.soft(0x25211f, 1.3, 0.9, 0.8, cx - 2.3, 4.5, cz, 0.06);
    kit.tube(0x1c1a1a, 0.018, 4.5, cx + 8, 0.5, cz, 5);
    kit.soft(0x25211f, 1.6, 0.14, 0.14, cx + 8, 0.4, cz, 0.05, [0, 0, 0.12]);
    scene.add(kit.mesh(LIT, false), lit.mesh(undefined, false));
    this.heli.group.add(this.lead, this.lead.target, this.cone, this.blink);
    this.lead.position.set(1.4, 0.9, 0);
    this.lead.target.position.set(7, -5, 0);
    this.cone.position.copy(this.lead.position);
    this.cone.scale.set(15, 1.9, 1.9);
    this.cone.rotation.z = -0.8;
    this.blink.position.set(-4.6, 2.9, 0);
    scene.add(this.heli.group, this.fires.points);
  }

  resize(aspect: number): void {
    this.wide = aspect;
  }

  fit(height: number): void {
    this.fires.fit(height, FOV);
  }

  update(dt: number, time: number): void {
    const { camera, pointer } = this.stage;
    camera.position.set(pointer.x * 0.5, 2 + pointer.y * 0.2, 12);
    camera.lookAt(pointer.x, 2.4, -10);
    const { group, rotor } = this.heli;
    group.position.set(
      this.wide * 3 + Math.sin(time * 0.25) * 0.8,
      1.6 + Math.sin(time * 0.6) * 0.35,
      -4,
    );
    group.rotation.set(Math.sin(time * 0.5) * 0.05, 0.55 + Math.sin(time * 0.17) * 0.15, -0.1);
    rotor.rotation.y += dt * 26;
    (this.cone.material as THREE.ShaderMaterial).uniforms.power!.value = 1.3;
    this.blink.intensity = time % 1.2 < 0.12 ? 1.6 : 0;
    // V meste dohoria posledné ohne.
    [-17, -4, 21].forEach((x, i) => {
      if (Math.random() < dt * 9)
        this.fires.add('smoke', [x, -2.5, -24 - i * 7], [0.5, 1.5, 0], 2.6, 6, 3.6);
      if (Math.random() < dt * 14)
        this.fires.add('fire', [x + Math.random(), -3, -23 - i * 7], [0, 1.2, 0], 1.3, 0.8, 0.5);
    });
    this.fires.update(dt);
  }
}

/** Trojrozmerné obrazovky mimo hry: úvod, denné mesto, obchod, prehra a výhra. */
export class Stage {
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 90);
  readonly pointer = { x: 0, y: 0, fresh: false };
  private readonly gl = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  private readonly icons = new Map<string, HTMLCanvasElement>();
  private street: Street | null = null;
  private hideout: Hideout | null = null;
  private fallen: Fallen | null = null;
  private dawn: Dawn | null = null;
  private now: Set3D | null = null;
  private host: HTMLElement | null = null;
  private ink: Ink | null = null;
  private raf = 0;
  private last = 0;
  private time = 0;
  private readonly pace = new Pace(Math.min(1.5, window.devicePixelRatio || 1));

  constructor() {
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.gl.domElement.className = 'stage';
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('pointermove', (e) => {
      this.pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      this.pointer.y = 1 - (e.clientY / window.innerHeight) * 2;
      this.pointer.fresh = true;
    });
  }

  async title(host: HTMLElement): Promise<void> {
    this.host = host;
    await warmUp();
    // Kým sa postavy modelovali, hráč mohol začať hru alebo prepnúť vzhľad.
    if (this.host !== host) return;
    this.street ??= new Street(this);
    this.show(this.street, host);
  }

  shop(host: HTMLElement, carry: Carry): void {
    this.hideout ??= new Hideout(this);
    this.hideout.look(carry);
    this.show(this.hideout, host);
  }

  look(carry: Carry): void {
    this.hideout?.look(carry);
  }

  over(host: HTMLElement): void {
    this.fallen ??= new Fallen(this);
    this.fallen.reset();
    this.show(this.fallen, host);
  }

  victory(host: HTMLElement): void {
    this.dawn ??= new Dawn(this);
    this.show(this.dawn, host);
  }

  private show(scene: Set3D, host: HTMLElement): void {
    this.host = host;
    this.now = scene;
    host.prepend(this.gl.domElement);
    this.resize();
    cancelAnimationFrame(this.raf);
    this.last = performance.now();
    this.frame(this.last);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.host = this.now = null;
    this.gl.domElement.remove();
  }

  /** Kde na obrazovke svieti baterka: podľa toho sa rozsvieti nápis. */
  light(at: THREE.Vector3, power: number): void {
    const p = at.clone().project(this.camera);
    this.host?.style.setProperty('--torch-x', `${((p.x + 1) / 2) * window.innerWidth}px`);
    this.host?.style.setProperty('--torch-y', `${((1 - p.y) / 2) * window.innerHeight}px`);
    this.host?.style.setProperty('--torch', String(power));
  }

  private resize(): void {
    const [w, h] = [window.innerWidth, window.innerHeight];
    const { ratio } = this.pace;
    this.gl.setPixelRatio(ratio);
    this.gl.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.street?.fit(h * ratio);
    this.dawn?.fit(h * ratio);
    this.now?.resize(w / h);
  }

  private frame(now: number): void {
    this.raf = requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (!this.now || !this.host || this.host.hidden) return;
    this.time += dt;
    if (this.pace.measure(now)) this.resize();
    this.now.update(dt, this.time);
    if (this.now.inked) (this.ink ??= new Ink()).render(this.gl, this.now.scene, this.camera);
    else this.gl.render(this.now.scene, this.camera);
  }

  /** Obrázok tovaru vyfotený z modelu. */
  icon(id: ShopItemId): HTMLCanvasElement {
    let shot = this.icons.get(id);
    if (!shot) {
      const size = 144;
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xc8d4e8, 0x4a3c30, 1.9));
      const key = new THREE.DirectionalLight(0xffdca8, 4.2);
      key.position.set(-2, 3, 4);
      scene.add(key);
      const mesh = goods(id);
      mesh.rotation.set(0.18, -0.4, id.startsWith('weapon') ? 0.62 : 0.12);
      const group = new THREE.Group().add(mesh);
      scene.add(group);
      const ball = new THREE.Box3().setFromObject(mesh).getBoundingSphere(new THREE.Sphere());
      mesh.position.sub(ball.center);
      const camera = new THREE.PerspectiveCamera(20, 1, 0.01, 50);
      camera.position.z =
        (ball.radius * (id.startsWith('weapon') ? 0.8 : 0.94)) / Math.sin((10 * Math.PI) / 180);
      const ratio = this.gl.getPixelRatio();
      const old = this.gl.getSize(new THREE.Vector2());
      this.gl.setPixelRatio(1);
      this.gl.setSize(size, size, false);
      this.gl.setClearColor(0x000000, 0);
      this.gl.render(scene, camera);
      shot = document.createElement('canvas');
      shot.width = shot.height = size;
      shot.getContext('2d')!.drawImage(this.gl.domElement, 0, 0);
      mesh.geometry.dispose();
      this.gl.setPixelRatio(ratio);
      this.gl.setSize(old.x, old.y, false);
      this.icons.set(id, shot);
    }
    const copy = document.createElement('canvas');
    copy.className = 'icon';
    copy.width = shot.width;
    copy.height = shot.height;
    copy.getContext('2d')!.drawImage(shot, 0, 0);
    return copy;
  }
}
