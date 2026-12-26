import * as THREE from 'three';
import {
  BATTERY_LOW,
  FLASHLIGHT_RANGE,
  FLASHLIGHT_SPREAD,
  FOCUS_RANGE,
  FOCUS_SPREAD,
  type Game,
  type GameEvent,
  type Zombie,
  type ZombieKind,
} from '@/game/game';
import { WEAPON_ORDER } from '@/game/weapons';
import type { View } from '@/render/view';
import { buildCity, type City } from './city';
import { Fire } from './fire';
import { pickup } from './gear';
import {
  helicopter,
  hero,
  MOODS,
  prepare,
  survivor,
  zombie,
  type Figure,
  type Gait,
} from './figures';
import { GLOW, Kit, U, splat } from './kit';

const FOV = 28;
/** Sklon kamery nad obzorom a vzdialenosť od hráča. */
const PITCH = (58 * Math.PI) / 180;
const DISTANCE = 40;
/** Výška, v ktorej sa mieri: hruď zombie, nie zem pod ňou. */
const AIM = 0.9;
const TORCH_BACK = 1.5;
/** Svetlo do diaľky slabne, na konci kužeľa sú už len obrysy. */
const TORCH_DECAY = 0.75;
const MIST = 26;
const LAMPS = 10;
const FLASHES = 3;
const CORPSES = 90;
const STAINS = 500;
const BITS = 500;

const RUN: Gait = { length: 1.9, swing: 0.72, full: 6 };
const SNEAK: Gait = { length: 1, swing: 0.42, full: 2.5, crouch: 1 };
const GAITS: Record<ZombieKind, Gait> = {
  walker: { length: 0.75, swing: 0.4, full: 1.5 },
  runner: { length: 1.5, swing: 0.75, full: 4 },
  brute: { length: 1.15, swing: 0.42, full: 1.8 },
  exploder: { length: 0.75, swing: 0.38, full: 1.5 },
  spitter: { length: 0.95, swing: 0.45, full: 2 },
  boss: { length: 1.5, swing: 0.48, full: 2.5 },
};
/** Chodci vlečú za sebou jednu nohu, každý inú. */
const DRAGGING = [0, 1].map((drag): Gait => ({ ...GAITS.walker, drag }));

interface Bit {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  color: THREE.Color;
  age: number;
  life: number;
  /** Po dopade nechá škvrnu. */
  stain: boolean;
}

interface Fall {
  figure: Figure;
  vx: number;
  vz: number;
  age: number;
}

const BLOOD = 0x5c0a10;

/** Priestorové zobrazenie hry v štýle hranatých modelov. Logiku ani ovládanie nemení. */
export class Renderer3D implements View {
  freeze = 0;
  private readonly gl = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 1, 120);
  private readonly target = new THREE.Vector3();
  private readonly observer = new ResizeObserver(() => this.resize());
  private host!: HTMLElement;
  private city!: City;
  private readonly player = hero(WEAPON_ORDER);
  private readonly torch = new THREE.SpotLight(0xffe6b4, 0, 30, 0.5, 0.6, TORCH_DECAY);
  private readonly halo = new THREE.PointLight(0x8a98b8, 2, 5.5, 0);
  private readonly beacon = new THREE.PointLight(0xff3030, 0, 12, 0);
  private lampLights: THREE.PointLight[] = [];
  private flashLights: THREE.PointLight[] = [];
  private lamps: { x: number; z: number; on: boolean; flicker: boolean }[] = [];
  private readonly zombies = new Map<number, Figure>();
  private readonly pickups = new Map<number, THREE.Mesh>();
  private readonly hits = new Map<number, number>();
  private falls: Fall[] = [];
  private corpses: Figure[] = [];
  private readonly fires = new Fire();
  private bits: Bit[] = [];
  private bitMesh!: THREE.InstancedMesh;
  private stainMesh!: THREE.InstancedMesh;
  private stains = 0;
  private flashes: {
    x: number;
    z: number;
    size: number;
    color: number;
    age: number;
    life: number;
  }[] = [];
  private tracers: { mesh: THREE.Mesh; age: number }[] = [];
  private rings: { mesh: THREE.Mesh; r: number; age: number }[] = [];
  private spits: THREE.Mesh[] = [];
  private grenades: THREE.Mesh[] = [];
  private readonly arrow = new Kit()
    .box(0xffd84a, 0.7, 0.1, 0.34, -0.2, 0, 0)
    .add(new THREE.CylinderGeometry(0.5, 0.5, 0.1, 3).rotateY(Math.PI / 2), 0xffd84a, 0.35, 0.05, 0)
    .mesh(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true }), false);
  /** Kruh pod hráčom svieti aj cez dav, inak by sa v ňom stratil. */
  private readonly spot = new THREE.Mesh(
    new THREE.RingGeometry(0.78, 0.92, 24).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: 0x5ff0e0,
      transparent: true,
      opacity: 0.5,
      depthTest: false,
    }),
  );
  private mist: { mesh: THREE.Mesh; drift: number }[] = [];
  private rotor: THREE.Mesh | null = null;
  private caller: ReturnType<typeof survivor> | null = null;
  private readonly cam = { x: 0, y: 0 };
  private readonly kick = { x: 0, y: 0 };
  private shake = 0;
  private hurt = 0;
  private swing = 0;
  private dropout = 0;

  constructor(private readonly game: Game) {}

  async init(host: HTMLElement): Promise<void> {
    this.host = host;
    prepare();
    const { map, player: p } = this.game;
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.gl.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
    this.scene.background = new THREE.Color(0x020308);
    // Mesačné svetlo: tvary mesta treba tušiť aj tam, kam nesvieti baterka.
    this.scene.add(new THREE.HemisphereLight(0x5a6c94, 0x0c0b12, 0.085));
    const moon = new THREE.DirectionalLight(0x7c92c4, 0.06);
    moon.position.set(-6, 10, 4);
    this.scene.add(moon);

    this.city = buildCity(map);
    this.scene.add(this.city.group);

    this.torch.castShadow = true;
    this.torch.shadow.mapSize.set(2048, 2048);
    // Svieti spoza hlavy, aby kužeľ začínal pri nohách; čo je bližšie, tieň nevrhá.
    this.torch.shadow.camera.near = TORCH_BACK + 0.2;
    this.torch.shadow.normalBias = 0.05;
    this.torch.shadow.bias = -0.002;
    this.scene.add(this.torch, this.torch.target, this.halo, this.beacon);
    this.beacon.position.set(map.exit.x * U, 2.5, map.exit.y * U);
    const tint =
      map.district === 'hospital' ? 0xb0ccd8 : map.district === 'metro' ? 0xa4c888 : 0xd89a50;
    // Počet svetiel je stály, inak by karta pri každej zmene prekladala shadery.
    this.lampLights = Array.from({ length: LAMPS }, () => new THREE.PointLight(tint, 0, 9, 0.6));
    this.flashLights = Array.from(
      { length: FLASHES },
      () => new THREE.PointLight(0xffd080, 0, 14, 0.7),
    );
    this.scene.add(...this.lampLights, ...this.flashLights);
    this.lamps = map.lamps.map((l, i) => {
      const hash = Math.abs(Math.sin(i * 12.9898 + map.width) * 43758.5453) % 1;
      return { x: l.x * U, z: l.y * U, on: hash < 0.42, flicker: hash < 0.26 };
    });

    this.bitMesh = new THREE.InstancedMesh(
      new THREE.TetrahedronGeometry(1),
      new THREE.MeshLambertMaterial({ flatShading: true, emissive: 0x181010 }),
      BITS,
    );
    this.stainMesh = new THREE.InstancedMesh(
      splat(),
      new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -2 }),
      STAINS,
    );
    this.stainMesh.receiveShadow = true;
    this.bitMesh.count = this.stainMesh.count = 0;
    this.bitMesh.frustumCulled = this.stainMesh.frustumCulled = false;
    // Hráč nesie svetlo, vlastným tieňom by si zakryl výhľad.
    this.player.figure.root.traverse((one) => (one.castShadow = false));
    this.scene.add(this.fires.points);
    this.scene.add(this.bitMesh, this.stainMesh, this.player.figure.root, this.arrow, this.spot);

    if (this.game.level === 10) {
      const heli = helicopter();
      heli.group.position.set(map.exit.x * U, 0, map.exit.y * U);
      heli.group.rotation.y = 0.3;
      this.rotor = heli.rotor;
      this.scene.add(heli.group);
    }
    const sv = this.game.survivor;
    if (sv) {
      // Okno na južnej stene by kamera nevidela, preto máva z okraja strechy.
      this.caller = survivor();
      const roof = new THREE.Raycaster(
        new THREE.Vector3((sv.x + sv.dirX * 5) * U, 20, (sv.y + sv.dirY * 5) * U),
        new THREE.Vector3(0, -1, 0),
      );
      this.scene.updateMatrixWorld();
      const top = roof
        .intersectObject(this.city.group)
        .find(({ object }) => ((object as THREE.Mesh).material as THREE.Material).colorWrite);
      this.caller.group.position.set(
        (sv.x + sv.dirX * 5) * U,
        top?.point.y ?? 1,
        (sv.y + sv.dirY * 5) * U,
      );
      this.scene.add(this.caller.group);
    }

    this.makeMist();
    host.classList.add('solid');
    host.appendChild(this.gl.domElement);
    this.observer.observe(host);
    this.resize();
    this.cam.x = p.x;
    this.cam.y = p.y;
    this.render(0);
    // Shadery sa preložia vopred, nech prvý výstrel netrhne.
    await this.gl.compileAsync(this.scene, this.camera);
  }

  /** Hmla pri zemi: priesvitné chumáče, ktoré zachytia baterku a vlečú sa okolo hráča. */
  private makeMist(): void {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    const soft = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    soft.addColorStop(0, 'rgba(255,255,255,0.5)');
    soft.addColorStop(0.5, 'rgba(255,255,255,0.2)');
    soft.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = soft;
    ctx.fillRect(0, 0, 64, 64);
    const material = new THREE.MeshLambertMaterial({
      map: new THREE.CanvasTexture(canvas),
      color: 0x8a94a4,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    for (let i = 0; i < MIST; i++) {
      const size = 7 + Math.random() * 7;
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(size, size * 0.6).rotateX(-Math.PI / 2),
        material,
      );
      mesh.position.set(
        this.game.player.x * U + (Math.random() - 0.5) * 48,
        0.5 + Math.random() * 0.8,
        this.game.player.y * U + (Math.random() - 0.5) * 36,
      );
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      this.mist.push({ mesh, drift: 0.25 + Math.random() * 0.5 });
    }
  }

  private updateMist(dt: number): void {
    const wrap = (v: number, c: number, half: number) =>
      v < c - half ? v + half * 2 : v > c + half ? v - half * 2 : v;
    for (const { mesh, drift } of this.mist) {
      mesh.position.x = wrap(mesh.position.x + drift * dt, this.cam.x * U, 26);
      mesh.position.z = wrap(mesh.position.z + drift * 0.3 * dt, this.cam.y * U, 19);
    }
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    this.gl.setSize(w, h);
    this.fires.fit(h * this.gl.getPixelRatio(), FOV);
    this.camera.aspect = w / h;
    // Na výšku držaná obrazovka potrebuje odstup, inak by bolo vidieť len pár políčok.
    this.camera.updateProjectionMatrix();
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    const { clientWidth: w, clientHeight: h } = this.host;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((sx / w) * 2 - 1, 1 - (sy / h) * 2), this.camera);
    const hit = ray.ray.intersectPlane(
      new THREE.Plane(new THREE.Vector3(0, 1, 0), -AIM),
      new THREE.Vector3(),
    );
    return hit ? { x: hit.x / U, y: hit.z / U } : { x: this.game.player.x, y: this.game.player.y };
  }

  // --- Udalosti hry → efekty ---

  handle(events: GameEvent[]): void {
    for (const e of events)
      switch (e.type) {
        case 'shot': {
          const big = e.weapon === 'shotgun';
          this.flash(e.x, e.y, big ? 13 : 10, 0xffd080, big ? 0.09 : 0.06);
          for (const hit of e.hits) {
            this.tracer(e, hit);
            this.sparks(hit.x, hit.y, 3, 4);
          }
          this.muzzle(e.x, e.y, e.angle, big ? 2.6 : 1.6);
          this.shake = Math.max(this.shake, big ? 3 : e.weapon === 'smg' ? 0.8 : 1.2);
          const recoil = big ? 5 : e.weapon === 'smg' ? 1.2 : 2;
          this.kick.x -= Math.cos(e.angle) * recoil;
          this.kick.y -= Math.sin(e.angle) * recoil;
          this.burst(e.x, e.y, 1, 0xd8b04a, 5, 0.5, 0.08, false, e.angle + Math.PI / 2);
          break;
        }
        case 'hit':
          this.burst(e.x, e.y, 5, BLOOD, 7, 0.6, 0.1, true, e.angle);
          this.hits.set(e.id, 0.06);
          break;
        case 'dismember':
          this.hits.set(e.id, 0.08);
          this.shake = Math.max(this.shake, 2);
          this.freeze = Math.max(this.freeze, 0.04);
          this.burst(e.x, e.y, 12, BLOOD, 9, 0.8, 0.13, true, e.angle);
          this.burst(e.x, e.y, 2, 0x39405a, 8, 1, 0.3, false, e.angle);
          break;
        case 'kill':
          this.kill(e.x, e.y, e.angle, e.kind);
          break;
        case 'noise': {
          const mesh = new THREE.Mesh(
            new THREE.RingGeometry(0.985, 1, 48).rotateX(-Math.PI / 2),
            new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true, depthTest: false }),
          );
          mesh.position.set(e.x * U, 0.1, e.y * U);
          this.scene.add(mesh);
          this.rings.push({ mesh, r: e.radius * U, age: 0 });
          break;
        }
        case 'swing':
          this.swing = 0.16;
          if (e.hit) this.shake = Math.max(this.shake, 1.5);
          break;
        case 'takedown':
          this.shake = Math.max(this.shake, 2);
          this.freeze = Math.max(this.freeze, 0.06);
          break;
        case 'focus':
          this.flash(
            e.x + Math.cos(e.angle) * 30,
            e.y + Math.sin(e.angle) * 30,
            13,
            0xffffff,
            0.12,
          );
          break;
        case 'explode':
          this.flash(e.x, e.y, 22, 0xff9a40, 0.3);
          this.shake = Math.max(this.shake, 5);
          this.freeze = Math.max(this.freeze, 0.05);
          this.stain(e.x, e.y, 2.6, 0x15130f);
          this.fires.explode(e.x * U, e.y * U);
          this.burst(e.x, e.y, 12, 0x2a2422, 10, 0.9, 0.16, false);
          break;
        case 'splash':
          this.burst(e.x, e.y, 6, 0x8ae04a, 5, 0.5, 0.12, true);
          break;
        case 'barrel': {
          const mesh = this.city.barrels.get(e.tile);
          if (mesh) this.city.group.remove(mesh);
          this.city.barrels.delete(e.tile);
          break;
        }
        case 'flame':
          this.jet(e.x, e.y, e.angle);
          this.flash(
            e.x + Math.cos(e.angle) * 24,
            e.y + Math.sin(e.angle) * 24,
            10,
            0xff8a30,
            0.08,
          );
          break;
        case 'bossStun':
        case 'grab':
          this.shake = Math.max(this.shake, 4);
          break;
        case 'survivorTrap':
          this.shake = Math.max(this.shake, 3);
          this.burst(e.x, e.y, 14, 0xbcd8f0, 9, 0.7, 0.16, false);
          break;
        case 'lurkerRise':
          this.shake = Math.max(this.shake, 2);
          break;
        case 'respawn':
          this.cam.x = this.game.player.x;
          this.cam.y = this.game.player.y;
          break;
        case 'hurt':
          this.freeze = Math.max(this.freeze, 0.03);
          this.hurt = 0.25;
          this.shake = Math.max(this.shake, 2.5);
          this.burst(e.x, e.y, 4, BLOOD, 6, 0.6, 0.1, true);
          break;
        default:
      }
  }

  private flash(x: number, y: number, size: number, color: number, life: number): void {
    this.flashes.push({ x: x * U, z: y * U, size, color, age: 0, life });
  }

  private tracer(a: { x: number; y: number }, b: { x: number; y: number }): void {
    const length = Math.hypot(b.x - a.x, b.y - a.y) * U;
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(length, 0.05, 0.05),
      new THREE.MeshBasicMaterial({ color: 0xfff2b0, transparent: true }),
    );
    mesh.position.set(((a.x + b.x) / 2) * U, 1.1, ((a.y + b.y) / 2) * U);
    mesh.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x);
    this.scene.add(mesh);
    this.tracers.push({ mesh, age: 0 });
  }

  /** Úlomky vyletia od bodu; so smerom len jedným vejárom. */
  private burst(
    x: number,
    y: number,
    count: number,
    color: number,
    speed: number,
    life: number,
    size: number,
    stain: boolean,
    angle?: number,
  ): void {
    for (let i = 0; i < count && this.bits.length < BITS; i++) {
      const a =
        angle === undefined ? Math.random() * Math.PI * 2 : angle + (Math.random() - 0.5) * 1.3;
      const v = speed * (0.4 + Math.random() * 0.8);
      this.bits.push({
        x: x * U,
        y: 1,
        z: y * U,
        vx: Math.cos(a) * v,
        vy: 1 + Math.random() * speed * 0.5,
        vz: Math.sin(a) * v,
        size: size * (0.7 + Math.random() * 0.7),
        color: new THREE.Color(color).multiplyScalar(0.8 + Math.random() * 0.4),
        age: 0,
        life,
        stain,
      });
    }
  }

  private sparks(x: number, y: number, count: number, speed: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random());
      this.fires.add(
        'ember',
        [x * U, 1, y * U],
        [Math.cos(a) * v, 2 + Math.random() * 3, Math.sin(a) * v],
        0.14,
        0.3,
      );
    }
  }

  private muzzle(x: number, y: number, angle: number, size: number): void {
    const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
    const at = [x * U + dx * 0.25, 1.2, y * U + dz * 0.25] as const;
    this.fires.add('flash', at, [0, 0, 0], size, 0.06);
    this.fires.add('fire', at, [dx * 5, 0, dz * 5], size * 0.4, 0.09, 1.4);
    this.fires.add('smoke', at, [dx * 2, 0.7, dz * 2], 0.5, 0.7, 2.6);
  }

  /** Prúd z plameňometu: tenký pri dýze, ďalej sa rozširuje a stúpa. */
  private jet(x: number, y: number, angle: number): void {
    for (let i = 0; i < 5; i++) {
      const a = angle + (Math.random() - 0.5) * 0.42;
      const v = 15 + Math.random() * 9;
      const lead = Math.random() * 0.7;
      this.fires.add(
        'fire',
        [x * U + Math.cos(a) * lead, 1.15, y * U + Math.sin(a) * lead],
        [Math.cos(a) * v, 0.2 + Math.random() * 0.9, Math.sin(a) * v],
        0.4 + Math.random() * 0.25,
        0.32 + Math.random() * 0.22,
        3.4,
      );
    }
    if (Math.random() < 0.3) {
      const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
      this.fires.add(
        'smoke',
        [x * U + dx * 5, 1.6, y * U + dz * 5],
        [dx * 3, 1.6, dz * 3],
        1.2,
        1.3,
        2.2,
      );
    }
  }

  private stain(x: number, y: number, size: number, color: number): void {
    const i = this.stains++ % STAINS;
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(x * U, 0.045 + (i % 50) * 0.0006, y * U),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6),
      new THREE.Vector3(size, 1, size * (0.6 + Math.random() * 0.4)),
    );
    this.stainMesh.setMatrixAt(i, matrix);
    this.stainMesh.setColorAt(i, new THREE.Color(color));
    this.stainMesh.count = Math.min(STAINS, this.stains);
    this.stainMesh.instanceMatrix.needsUpdate = true;
    this.stainMesh.instanceColor!.needsUpdate = true;
  }

  private kill(x: number, y: number, angle: number, kind: ZombieKind): void {
    const heavy = kind === 'brute' || kind === 'boss';
    this.burst(x, y, 12, BLOOD, 9, 0.8, 0.14, true, angle);
    this.burst(x, y, heavy ? 6 : 3, 0x7a3a38, 8, 0.9, 0.24, false, angle);
    this.stain(x + Math.cos(angle) * 8, y + Math.sin(angle) * 8, heavy ? 1.5 : 0.9, BLOOD);
    const figure = zombie(kind);
    figure.root.position.set(x * U, 0, y * U);
    // Padá dozadu, v smere zásahu.
    figure.root.rotation.y = -(angle + Math.PI);
    figure.eyes.visible = false;
    figure.mood(MOODS.dead);
    this.scene.add(figure.root);
    figure.relax(x + y);
    const slide = heavy ? 4 : 9 + Math.random() * 4;
    this.falls.push({ figure, vx: Math.cos(angle) * slide, vz: Math.sin(angle) * slide, age: 0 });
    if (kind === 'boss') this.freeze = Math.max(this.freeze, 0.35);
    else if (kind === 'brute') this.freeze = Math.max(this.freeze, 0.07);
  }

  // --- Snímka ---

  render(dt: number): void {
    const { game } = this;
    this.syncPlayer(dt);
    this.syncZombies(dt);
    this.syncItems(dt);
    this.updateBits(dt);
    this.fires.update(dt);
    this.updateMarks(dt);

    this.updateLights(dt);
    this.updateMist(dt);
    game.map.gates.forEach((gate, i) => {
      const mesh = this.city.gates[i]!;
      const goal = gate.open ? -2.8 : 0;
      mesh.position.y += (goal - mesh.position.y) * Math.min(1, dt * 8);
      mesh.visible = mesh.position.y > -2.7;
    });
    if (this.rotor) this.rotor.rotation.y += dt * 18;
    this.moveCamera(dt);
    this.gl.render(this.scene, this.camera);
  }

  private moveCamera(dt: number): void {
    const p = this.game.player;
    const k = 1 - Math.exp(-8 * dt);
    this.cam.x += (p.x + Math.cos(p.angle) * 32 - this.cam.x) * k;
    this.cam.y += (p.y + Math.sin(p.angle) * 32 - this.cam.y) * k;
    this.shake = Math.max(0, this.shake - dt * 12);
    const back = Math.exp(-14 * dt);
    this.kick.x *= back;
    this.kick.y *= back;
    const jitter = () => (Math.random() - 0.5) * this.shake;
    this.target.set(
      (this.cam.x + jitter() + this.kick.x) * U,
      0,
      (this.cam.y + jitter() + this.kick.y) * U,
    );
    this.camera.position.set(
      this.target.x,
      Math.sin(PITCH) * DISTANCE,
      this.target.z + Math.cos(PITCH) * DISTANCE,
    );
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
  }

  private syncPlayer(dt: number): void {
    const p = this.game.player;
    const { figure, guns } = this.player;
    figure.root.visible = this.game.respawn <= 0;
    figure.root.position.set(p.x * U, 0, p.y * U);
    figure.root.rotation.y = -p.angle;
    // Len keď je niekto blízko, inak by kruh rušil.
    this.spot.visible =
      figure.root.visible &&
      this.game.zombies.some((z) => z.hp > 0 && Math.hypot(z.x - p.x, z.y - p.y) < 22);
    this.spot.position.set(p.x * U, 0.1, p.y * U);
    figure.stride(p.x * U, p.y * U, p.angle, dt, p.sneaking ? SNEAK : RUN);
    for (const [id, mesh] of guns) mesh.visible = id === p.weapon;
    figure.hold(p.weapon);
    this.swing = Math.max(0, this.swing - dt);
    figure.arms.rotation.y = this.swing > 0 ? 1.2 - (this.swing / 0.16) * 2.2 : 0;
    figure.eyes.visible = p.light;
    this.hurt = Math.max(0, this.hurt - dt);
    figure.mood(this.hurt > 0 ? MOODS.windup : MOODS.normal);
  }

  private syncZombies(dt: number): void {
    for (const [id, t] of this.hits)
      if (t - dt <= 0) this.hits.delete(id);
      else this.hits.set(id, t - dt);
    const alive = new Set<number>();
    for (const z of this.game.zombies) {
      alive.add(z.id);
      let figure = this.zombies.get(z.id);
      if (!figure) {
        figure = zombie(z.kind);
        this.zombies.set(z.id, figure);
        figure.heading = -z.angle;
        this.scene.add(figure.root);
      }
      this.pose(z, figure, dt);
      if (z.burn > 0 && Math.random() < dt * 45) {
        this.fires.burn(z.x * U, 0.5 + Math.random() * 0.7, z.y * U, 0.7);
        if (Math.random() < 0.3) this.flash(z.x, z.y, 7, 0xff8a30, 0.12);
      }
    }
    for (const [id, figure] of this.zombies)
      if (!alive.has(id)) {
        this.scene.remove(figure.root);
        figure.dispose();
        this.zombies.delete(id);
      }
  }

  private pose(z: Zombie, figure: Figure, dt: number): void {
    const { time } = this.game;
    const { root, tilt, arms, eyes } = figure;
    root.position.set(z.x * U, 0, z.y * U);
    // Otočí sa plynulo, najkratšou cestou.
    const turn = -z.angle - figure.heading;
    figure.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-9 * dt));
    root.rotation.y = figure.heading;
    tilt.rotation.set(0, 0, 0);
    tilt.position.y = 0;
    const lying = z.state === 'lying';
    // Oči svietia len tomu, kto o hráčovi vie; ležiaci sa nesmie prezradiť.
    eyes.visible = z.aware && !lying && z.blind <= 0;
    const gait = z.kind === 'walker' ? DRAGGING[z.id % 2]! : GAITS[z.kind];
    figure.stride(z.x * U, z.y * U, -figure.heading, dt, gait);
    arms.rotation.z = Math.sin(z.step * Math.PI) * 0.12 + (z.kind === 'runner' ? 0.25 : 0);
    figure.legless(z.crawl);
    figure.mood(
      (this.hits.get(z.id) ?? 0) > 0
        ? MOODS.hit
        : lying
          ? MOODS.dead
          : z.blind > 0
            ? MOODS.blind
            : z.state === 'windup' || z.state === 'rising'
              ? MOODS.windup
              : z.state === 'stunned'
                ? MOODS.stunned
                : z.stagger > 0
                  ? MOODS.hurt
                  : MOODS.normal,
    );
    if (lying) {
      figure.relax(z.id);
      tilt.rotation.z = Math.PI / 2;
      tilt.position.y = 0.26;
      if (z.twitch > 0) root.rotation.y += Math.sin(time * 70) * 0.12;
    } else if (z.state === 'rising') {
      tilt.rotation.z = Math.PI / 4 + Math.sin(time * 30) * 0.12;
      tilt.position.y = 0.13;
    } else if (z.crawl) {
      tilt.rotation.z = -1.3;
      tilt.position.set(-0.7, 0.05, 0);
      arms.rotation.z = 1.2 + Math.sin(z.step * Math.PI) * 0.5;
    } else {
      tilt.position.x = 0;
      // Kolísavá chôdza, po zásahu záklon.
      tilt.rotation.x = Math.sin(z.step * Math.PI) * 0.12 + ((z.id % 5) - 2) * 0.05;
      tilt.rotation.z = z.stagger > 0 ? 0.3 : z.state === 'charge' ? -0.35 : -0.08;
    }
    if (z.blind > 0) {
      root.rotation.y += Math.sin(time * 9 + z.id) * 0.5;
      arms.rotation.z = 1.3;
    }
  }

  private syncItems(dt: number): void {
    const { game } = this;
    const present = new Set<number>();
    for (const item of game.pickups) {
      present.add(item.id);
      let mesh = this.pickups.get(item.id);
      if (!mesh) {
        mesh = pickup(item.kind, item.weapon);
        this.pickups.set(item.id, mesh);
        this.scene.add(mesh);
      }
      mesh.position.set(item.x * U, 0.35 + Math.sin(item.age * 4) * 0.12, item.y * U);
      mesh.rotation.y = item.age * 1.6;
      mesh.visible = item.age < 25 || item.permanent || Math.floor(item.age * 8) % 2 === 0;
    }
    for (const [id, mesh] of this.pickups)
      if (!present.has(id)) {
        this.scene.remove(mesh);
        this.pickups.delete(id);
      }
    const fit = (pool: THREE.Mesh[], count: number, make: () => THREE.Mesh) => {
      while (pool.length < count) {
        const mesh = make();
        this.scene.add(mesh);
        pool.push(mesh);
      }
      pool.forEach((mesh, i) => (mesh.visible = i < count));
    };
    fit(this.spits, game.spits.length, () =>
      new Kit().rock(0xa8ff50, 0.24, 0, 0, 0, 1).mesh(GLOW, false),
    );
    game.spits.forEach((one, i) => this.spits[i]!.position.set(one.x * U, 1.1, one.y * U));
    fit(this.grenades, game.grenades.length, () => pickup('grenade'));
    game.grenades.forEach((g, i) => {
      const mesh = this.grenades[i]!;
      mesh.position.set(g.x * U, 0.05, g.y * U);
      mesh.rotation.z += dt * Math.hypot(g.vx, g.vy) * 0.1;
      if (Math.floor(g.fuse * 10) % 2) this.flash(g.x, g.y, 4, 0xff4030, 0.03);
    });
    const goal = game.objective;
    const p = game.player;
    this.arrow.visible =
      !!goal &&
      Math.hypot(goal.x - p.x, goal.y - p.y) > 48 &&
      game.hordeRemaining === null &&
      game.respawn <= 0;
    if (goal && this.arrow.visible) {
      const a = Math.atan2(goal.y - p.y, goal.x - p.x);
      this.arrow.position.set((p.x + Math.cos(a) * 20) * U, 0.25, (p.y + Math.sin(a) * 20) * U);
      this.arrow.rotation.y = -a;
      (this.arrow.material as THREE.Material).opacity = 0.6 + 0.3 * Math.sin(game.time * 5);
    }
    const sv = game.survivor;
    if (sv && this.caller) {
      this.caller.group.visible = sv.phase !== 'trap';
      this.caller.arm.rotation.x = Math.sin(game.time * (sv.phase === 'calling' ? 12 : 3)) * 0.7;
      if (this.caller.group.visible)
        this.flash(sv.x + sv.dirX * 12, sv.y + sv.dirY * 12, 7, 0xffc070, 0.02);
    }
  }

  private updateBits(dt: number): void {
    const matrix = new THREE.Matrix4();
    const spin = new THREE.Quaternion();
    const axis = new THREE.Vector3(0.6, 0.6, 0.53);
    this.bits = this.bits.filter((q) => {
      q.age += dt;
      q.vy -= 18 * dt;
      const slow = Math.exp(-2.5 * dt);
      q.vx *= slow;
      q.vz *= slow;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.z += q.vz * dt;
      if (q.y < 0.06) {
        if (q.stain) {
          this.stain(q.x / U, q.z / U, q.size * 1.7, q.color.getHex());
          return false;
        }
        q.y = 0.06;
        q.vy *= -0.3;
      }
      return q.age < q.life;
    });
    this.bits.forEach((q, i) => {
      const size = q.size * (1 - (q.age / q.life) * 0.5);
      spin.setFromAxisAngle(axis, q.age * 14 + i);
      matrix.compose(new THREE.Vector3(q.x, q.y, q.z), spin, new THREE.Vector3(size, size, size));
      this.bitMesh.setMatrixAt(i, matrix);
      this.bitMesh.setColorAt(i, q.color);
    });
    this.bitMesh.count = this.bits.length;
    this.bitMesh.instanceMatrix.needsUpdate = true;
    if (this.bitMesh.instanceColor) this.bitMesh.instanceColor.needsUpdate = true;

    this.falls = this.falls.filter((fall) => {
      fall.age += dt;
      const { root, tilt } = fall.figure;
      const k = Math.min(1, fall.age / 0.32);
      tilt.rotation.z = (Math.PI / 2) * k * k;
      tilt.position.y = 0.26 * k;
      const slow = Math.exp(-7 * dt);
      fall.vx *= slow;
      fall.vz *= slow;
      root.position.x += fall.vx * dt;
      root.position.z += fall.vz * dt;
      if (fall.age < 0.6) return true;
      this.corpses.push(fall.figure);
      if (this.corpses.length > CORPSES) {
        const old = this.corpses.shift()!;
        this.scene.remove(old.root);
        old.dispose();
      }
      return false;
    });
  }

  private updateMarks(dt: number): void {
    this.tracers = this.tracers.filter((t) => {
      t.age += dt;
      (t.mesh.material as THREE.Material).opacity = Math.max(0, 0.9 - t.age * 15);
      if (t.age < 0.06) return true;
      this.drop(t.mesh);
      return false;
    });
    this.rings = this.rings.filter((ring) => {
      ring.age += dt;
      const k = Math.min(1, ring.age / 0.6);
      ring.mesh.scale.setScalar(ring.r * (0.25 + 0.75 * Math.sqrt(k)));
      (ring.mesh.material as THREE.Material).opacity = 0.09 * (1 - k) ** 2;
      if (k < 1) return true;
      this.drop(ring.mesh);
      return false;
    });
  }

  private drop(mesh: THREE.Mesh): void {
    this.scene.remove(mesh);
    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
  }

  private updateLights(dt: number): void {
    const { game } = this;
    const p = game.player;
    const [px, pz] = [p.x * U, p.y * U];
    const [dx, dz] = [Math.cos(p.angle), Math.sin(p.angle)];
    // Baterka: slabá batéria kužeľ skráti, zúži a občas na chvíľu vypadne.
    const power = game.flashlightPower;
    this.dropout = Math.max(0, this.dropout - dt);
    if (power > 0 && p.battery < BATTERY_LOW && this.dropout <= 0 && Math.random() < dt * 0.8)
      this.dropout = 0.05 + Math.random() * 0.15;
    const focus = p.focus > 0;
    const on = focus || (power > 0 && this.dropout <= 0);
    this.torch.intensity = !on || game.respawn > 0 ? 0 : focus ? 52 : 26 * (0.5 + 0.5 * power);
    this.torch.distance =
      (focus ? FOCUS_RANGE : FLASHLIGHT_RANGE * power) * game.flashlightScale * U * 1.15;
    // Kužeľ má mäkký okraj, preto je o niečo širší než ten, s ktorým ráta hra.
    this.torch.angle = focus
      ? FOCUS_SPREAD / 2 + 0.04
      : (FLASHLIGHT_SPREAD / 2) * (0.65 + 0.35 * power) + 0.07;
    this.torch.position.set(px - dx * TORCH_BACK, 1.9, pz - dz * TORCH_BACK);
    this.torch.target.position.set(px + dx * 12, 0.7, pz + dz * 12);
    this.halo.position.set(px, 3, pz);
    this.halo.intensity = power > 0 ? 0.42 : 0.36;

    // Svietia len najbližšie lampy; ďalej od stredu slabnú, nech sa neobjavia naraz.
    const powered = game.lampsPower > 0.5;
    const [cx, cz] = [this.cam.x * U, this.cam.y * U];
    const near: { x: number; z: number; d: number }[] = [];
    this.lamps.forEach((lamp, i) => {
      const steady =
        !lamp.flicker || Math.sin(game.time * 23 + lamp.x / U) + Math.sin(game.time * 7.3) > -0.6;
      const lit = powered && lamp.on && steady;
      (this.city.bulbs[i]!.material as THREE.MeshBasicMaterial).color.set(
        lit ? 0xffe2a0 : 0x2a2e3a,
      );
      const d = Math.hypot(lamp.x - cx, (lamp.z - cz) * 1.3);
      if (lit && d < 34) near.push({ x: lamp.x, z: lamp.z, d });
    });
    near.sort((a, b) => a.d - b.d);
    this.lampLights.forEach((light, i) => {
      const lamp = near[i];
      light.intensity = lamp ? 2.6 * Math.min(1, (34 - lamp.d) / 8) : 0;
      if (lamp) light.position.set(lamp.x, 3.2, lamp.z);
    });
    this.city.windows.color.setScalar(powered ? 1 : 0.12);
    this.beacon.intensity = 1.1 + 1 * Math.sin(game.time * 4);

    if (Math.floor(game.time * 2.5) % 2 === 0)
      for (const alarm of game.alarms) this.flash(alarm.x, alarm.y, 11, 0xffa030, 0.02);
    // Najsilnejšie záblesky dostanú svetlo, ostatné sa stratia v nich.
    this.flashes = this.flashes.filter((f) => f.age < f.life);
    this.flashes.sort((a, b) => b.size - a.size);
    this.flashLights.forEach((light, i) => {
      const f = this.flashes[i];
      light.intensity = f ? 6 * (1 - f.age / f.life) : 0;
      if (!f) return;
      light.color.set(f.color);
      light.distance = f.size;
      light.position.set(f.x, 1.8, f.z);
    });
    for (const f of this.flashes) f.age += Math.max(dt, 1e-3);
  }

  destroy(): void {
    this.observer.disconnect();
    this.host.classList.remove('solid');
    this.scene.traverse((one) => {
      if (one instanceof THREE.Mesh) one.geometry.dispose();
    });
    this.gl.dispose();
    this.gl.forceContextLoss();
    this.gl.domElement.remove();
  }
}
