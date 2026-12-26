import * as THREE from 'three';
import type { Carry } from '@/game/game';
import type { ShopItemId } from '@/game/shop';
import { warmUp } from './figures';
import { goods } from './gear';
import { Ink } from './ink';
import { Pace } from './pace';
import { Dawn, Fallen, Hideout, Plan, Rest, Street } from './painting';

const FOV = 40;

interface Set3D {
  scene: THREE.Scene;
  update(dt: number, time: number): void;
  resize(aspect: number): void;
}

/** Obrazovky mimo hry: kresby z `painting.ts` a ikony tovaru vyfotené z modelov. */
export class Stage {
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 90);
  readonly pointer = { x: 0, y: 0, fresh: false };
  private readonly gl = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  private readonly icons = new Map<string, HTMLCanvasElement>();
  private street: Street | null = null;
  private hideout: Hideout | null = null;
  private fallen: Fallen | null = null;
  private dawn: Dawn | null = null;
  private plan: Plan | null = null;
  private rest: Rest | null = null;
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

  title(host: HTMLElement): void {
    this.street ??= new Street(this);
    this.show(this.street, host);
    // Kresba smrti sa načíta vopred a zombie sa vymodelujú, kým hráč číta ponuku.
    this.fallen ??= new Fallen(this);
    void warmUp();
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

  daily(host: HTMLElement): void {
    this.plan ??= new Plan(this);
    this.show(this.plan, host);
  }

  pause(host: HTMLElement): void {
    this.rest ??= new Rest(this);
    this.show(this.rest, host);
  }

  victory(host: HTMLElement): void {
    this.dawn ??= new Dawn(this);
    this.dawn.reset();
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

  /** Kde na obrazovke svieti baterka (0 až 1, y nahor): podľa toho sa rozsvieti nápis. */
  light(x: number, y: number, power: number): void {
    this.host?.style.setProperty('--torch-x', `${x * window.innerWidth}px`);
    this.host?.style.setProperty('--torch-y', `${(1 - y) * window.innerHeight}px`);
    this.host?.style.setProperty('--torch', String(power));
  }

  private resize(): void {
    const [w, h] = [window.innerWidth, window.innerHeight];
    const { ratio } = this.pace;
    this.gl.setPixelRatio(ratio);
    this.gl.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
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
    this.gl.render(this.now.scene, this.camera);
  }

  /** Obrázok tovaru vyfotený z modelu. */
  icon(id: ShopItemId): HTMLCanvasElement {
    let shot = this.icons.get(id);
    if (!shot) {
      const size = 144;
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xc8d4e8, 0x6a5a4c, 4.2));
      const key = new THREE.DirectionalLight(0xffdca8, 7);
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
      (this.ink ??= new Ink()).render(this.gl, scene, camera);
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
