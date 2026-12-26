import {
  Application,
  BlurFilter,
  CanvasSource,
  Container,
  Graphics,
  RenderTexture,
  Sprite,
  Texture,
} from 'pixi.js';
import {
  BATTERY_LOW,
  FLASHLIGHT_RANGE,
  FLASHLIGHT_SPREAD,
  FOCUS_RANGE,
  FOCUS_SPREAD,
  DIG_TIME,
  type Game,
  type GameEvent,
  type ZombieKind,
} from '@/game/game';
import { Tile } from '@/game/map';
import { visibilityFan } from '@/game/geometry';
import { WEAPON_ORDER, type WeaponId } from '@/game/weapons';
import type { View } from './view';
import { PixelCanvas } from './PixelCanvas';
import {
  C,
  PX,
  drawBlood,
  drawClod,
  drawCorpse,
  drawMound,
  drawCrawler,
  drawDot,
  drawGib,
  drawLimb,
  drawSilhouette,
  drawArrow,
  drawBarrel,
  drawFlame,
  drawGrenadeSprite,
  drawGate,
  drawGround,
  drawPickup,
  drawHelicopter,
  drawPlayer,
  drawRotor,
  drawScorch,
  drawSpit,
  drawProps,
  drawRoofs,
  drawWindow,
  drawZombie,
  lightCanvas,
} from './sprites';

/** Textúra z pixel artu: kresba má PX pixelov na pixel sveta, takže sa zmenší na veľkosť sveta. */
function texture(pc: PixelCanvas): Texture {
  return new Texture({
    source: new CanvasSource({ resource: pc.toCanvas(), resolution: PX, scaleMode: 'nearest' }),
  });
}

/** Veľký obrázok (celé mesto) rozrezaný na dlaždice, aby neprekročil limit textúry GPU. */
function tiledSprite(pc: PixelCanvas, size = 2048): Container {
  const root = new Container();
  for (let y0 = 0; y0 < pc.height; y0 += size)
    for (let x0 = 0; x0 < pc.width; x0 += size) {
      const w = Math.min(size, pc.width - x0);
      const h = Math.min(size, pc.height - y0);
      const part = new PixelCanvas(w, h);
      for (let y = 0; y < h; y++) {
        const from = ((y0 + y) * pc.width + x0) * 4;
        part.data.set(pc.data.subarray(from, from + w * 4), y * w * 4);
      }
      const sprite = new Sprite(texture(part));
      sprite.position.set(x0 / PX, y0 / PX);
      root.addChild(sprite);
    }
  return root;
}

interface Particle {
  sprite: Sprite;
  vx: number;
  vy: number;
  life: number;
  age: number;
  /** Po dopade zostane na zemi (krv, nábojnica). */
  stain: boolean;
  friction: number;
  /** Otáčanie za letu (rad/s). */
  spin: number;
}

interface Flash {
  x: number;
  y: number;
  size: number;
  age: number;
  life: number;
}

interface Tracer {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  age: number;
}

const DARKNESS = 0.93;

/** PixiJS zobrazenie hry: mesto, postavy, krv, tma so svetlami a efekty. */
export class Renderer implements View {
  readonly app = new Application();
  private world = new Container();
  private decals!: RenderTexture;
  private stamp = new Container();
  private stampSprite = new Sprite();
  private pickupsLayer = new Container();
  private actors = new Container();
  private effects = new Container();
  private glow = new Container();
  private tracerGfx = new Graphics();
  /** Kruhy hluku (nad tmou — hráč vidí, kam až je počuť výstrel). */
  private ringGfx = new Graphics();
  private rings: { x: number; y: number; r: number; age: number }[] = [];
  private beamGfx = new Graphics();
  /** Švihy pajcerom (krátky oblúk). */
  private swings: { x: number; y: number; angle: number; age: number }[] = [];
  /** Slabá batéria: baterka občas na chvíľu vypadne (s). */
  private dropout = 0;
  private darkFill = new Graphics();
  private lightGfx = new Graphics();
  /** Koreň pre svetlá: režim „erase“ musí mať dieťa, nie koreň vykresľovaný do textúry. */
  private lightRoot = new Container();
  private lightSprites = new Container();
  private flashRoot = new Container();
  private dark!: RenderTexture;
  private darkSprite!: Sprite;
  private roofs!: Container;
  private zoom = 3;
  private viewW = 0;
  private viewH = 0;
  private cam = { x: 0, y: 0 };
  private shake = 0;

  private tex = {
    player: new Map<string, Texture>(),
    zombie: new Map<string, Texture>(),
    corpse: new Map<ZombieKind, Texture>(),
    clod: Texture.EMPTY,
    mound: Texture.EMPTY,
    blood: [] as Texture[],
    pickup: new Map<string, Texture>(),
    drop: Texture.EMPTY,
    spark: Texture.EMPTY,
    shell: Texture.EMPTY,
    light: Texture.EMPTY,
    spit: Texture.EMPTY,
    acid: Texture.EMPTY,
    scorch: Texture.EMPTY,
    /** Biele siluety zombie (bliknutie pri zásahu). */
    white: new Map<string, Texture>(),
    crawler: new Map<string, Texture>(),
    limb: [] as Texture[],
    gib: [] as Texture[],
  };
  /** Zombie práve zasiahnuté (id → zostávajúci čas bliknutia). */
  private hitFlash = new Map<number, number>();
  /** Zastavenie hry pri silnom zásahu (s) — slučka v main.ts počas neho nesimuluje. */
  freeze = 0;
  /** Spätný ráz kamery pri výstrele (px). */
  private kick = { x: 0, y: 0 };
  private zombieSprites = new Map<number, Sprite>();
  private pickupSprites = new Map<number, Sprite>();
  private player = new Sprite();
  private particles: Particle[] = [];
  private flashes: Flash[] = [];
  private tracers: Tracer[] = [];
  private lamps: {
    x: number;
    y: number;
    poly: number[];
    on: boolean;
    flicker: boolean;
    glow: Sprite;
  }[] = [];
  private hurtFlash = 0;
  private gateSprites: Sprite[] = [];
  private arrow = new Sprite();
  private beacon = new Sprite();
  private heli = new Container();
  private rotor: Sprite | null = null;
  private spitSprites: Sprite[] = [];
  private grenadeSprites: Sprite[] = [];
  private barrelSprites = new Map<number, Sprite>();
  private flameTex: Texture[] = [];
  /** Okno s preživším (nad strechami, viditeľné aj v tme). */
  private windowLayer = new Container();
  private windowSprite: Sprite | null = null;
  private windowTex: Texture[] = [];
  /** Blikajúce svetlá áut s alarmom (podľa políčka auta). */
  private alarmGlows = new Map<number, Sprite>();
  private grenadeTex: Texture[] = [];

  constructor(private readonly game: Game) {}

  async init(host: HTMLElement): Promise<void> {
    await this.app.init({
      resizeTo: host,
      background: C.ink,
      antialias: false,
      roundPixels: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
    });
    host.appendChild(this.app.canvas);
    const map = this.game.map;

    this.tex.blood = Array.from({ length: 6 }, (_, i) => texture(drawBlood(i)));
    for (const kind of ['walker', 'runner', 'brute', 'exploder', 'spitter', 'boss'] as const) {
      this.tex.corpse.set(kind, texture(drawCorpse(kind)));
      for (const f of [0, 1]) {
        const pc = drawZombie(kind, f);
        this.tex.zombie.set(`${kind}${f}`, texture(pc));
        this.tex.white.set(`${kind}${f}`, texture(drawSilhouette(pc)));
      }
    }
    for (const kind of ['walker', 'runner'] as const)
      for (const f of [0, 1]) {
        const pc = drawCrawler(kind, f);
        this.tex.crawler.set(`${kind}${f}`, texture(pc));
        this.tex.white.set(`crawl${kind}${f}`, texture(drawSilhouette(pc)));
      }
    this.tex.limb = [0, 1].map((v) => texture(drawLimb(v)));
    this.tex.gib = [0, 1, 2].map((v) => texture(drawGib(v)));
    for (const w of WEAPON_ORDER)
      for (const f of [0, 1]) this.tex.player.set(`${w}${f}`, texture(drawPlayer(f, w)));
    this.tex.drop = texture(drawDot(C.blood));
    this.tex.spark = texture(drawDot(C.yellow, 1, 1));
    this.tex.shell = texture(drawDot(0xd8b04a, 2, 1));
    this.tex.spit = texture(drawSpit());
    this.tex.acid = texture(drawDot(0x7fd040));
    this.tex.scorch = texture(drawScorch());
    this.flameTex = [0, 1, 2].map((v) => texture(drawFlame(v)));
    this.grenadeTex = [false, true].map((lit) => texture(drawGrenadeSprite(lit)));
    // Výbušné sudy ako samostatné sprity (dajú sa zničiť).
    const barrelTex = texture(drawBarrel());
    for (let i = 0; i < map.tiles.length; i++) {
      if (map.tiles[i] !== Tile.Barrel) continue;
      const sprite = new Sprite(barrelTex);
      sprite.anchor.set(0.5);
      sprite.position.set((i % map.width) * 16 + 8, Math.floor(i / map.width) * 16 + 8);
      this.barrelSprites.set(i, sprite);
    }
    const light = Texture.from(lightCanvas(128));
    light.source.scaleMode = 'linear';
    this.tex.light = light;

    const ground = tiledSprite(drawGround(map));
    const props = tiledSprite(drawProps(map));
    // Strechy nad tmou, stlmené ako v mesačnom svetle — mesto je čitateľné aj v tme.
    this.roofs = tiledSprite(drawRoofs(map));
    for (const part of this.roofs.children) (part as Sprite).tint = 0x4a4a5e;
    // Stopy (krv, spáleniny) v jemnom rozlíšení, ak to GPU zvládne.
    const worldW = map.width * 16;
    const worldH = map.height * 16;
    const gl = (this.app.renderer as { gl?: WebGLRenderingContext }).gl;
    const maxTex: number = gl?.getParameter(gl.MAX_TEXTURE_SIZE) ?? 4096;
    this.decals = RenderTexture.create({
      width: worldW,
      height: worldH,
      resolution: Math.max(worldW, worldH) * PX <= maxTex ? PX : 1,
    });
    this.decals.source.scaleMode = 'nearest';
    this.stamp.addChild(this.stampSprite);
    this.stampSprite.anchor.set(0.5);

    // Lampy: polygón svetla s tieňmi sa počíta raz (mapa sa nemení).
    this.lamps = map.lamps.map((l, i) => {
      const glow = new Sprite(this.tex.light);
      glow.anchor.set(0.5);
      glow.position.set(l.x, l.y);
      glow.width = glow.height = 150;
      // Farba svetla podľa štvrte: teplé lampy, studené žiarivky v nemocnici, zelenkasté metro.
      glow.tint =
        map.district === 'hospital' ? 0xc8e4ff : map.district === 'metro' ? 0xc8ffb0 : 0xffc070;
      glow.alpha = 0.12;
      glow.blendMode = 'add';
      this.glow.addChild(glow);
      const hash = Math.abs(Math.sin(i * 12.9898 + map.width) * 43758.5453) % 1;
      return {
        ...l,
        poly: visibilityFan(map, l.x, l.y, 80, 0, Math.PI * 2, 72),
        on: hash < 0.75,
        flicker: hash < 0.15,
        glow,
      };
    });

    this.player.anchor.set(0.5);
    this.actors.addChild(this.player);
    const sv = this.game.survivor;
    if (sv) {
      this.windowTex = [drawWindow(0, false), drawWindow(1, false), drawWindow(0, true)].map(
        texture,
      );
      this.windowSprite = new Sprite(this.windowTex[0]);
      this.windowSprite.anchor.set(0.5);
      this.windowSprite.position.set(sv.x, sv.y);
      this.windowSprite.rotation = Math.atan2(sv.dirY, sv.dirX);
      this.windowLayer.addChild(this.windowSprite);
    }
    this.lightGfx.blendMode = 'erase';
    this.beamGfx.blendMode = 'add';
    this.lightRoot.addChild(this.lightGfx);
    this.flashRoot.addChild(this.lightSprites);
    // Brány (mreže): viditeľné, keď sú zatvorené.
    this.gateSprites = map.gates.map((gate) => {
      const sprite = new Sprite(texture(drawGate(gate.vertical)));
      sprite.anchor.set(0.5);
      sprite.position.set(gate.x, gate.y);
      sprite.alpha = gate.open ? 0 : 1;
      return sprite;
    });
    this.arrow = new Sprite(texture(drawArrow()));
    this.arrow.anchor.set(0.5);
    this.beacon = new Sprite(this.tex.light);
    this.beacon.anchor.set(0.5);
    this.beacon.position.set(map.exit.x, map.exit.y);
    this.beacon.width = this.beacon.height = 120;
    this.beacon.tint = 0xff3030;
    if (this.game.level === 10) {
      // Záverečná úroveň: na heliporte čaká vojenský vrtuľník.
      const heli = new Sprite(texture(drawHelicopter()));
      heli.anchor.set(0.35, 0.5);
      heli.position.set(map.exit.x, map.exit.y);
      heli.rotation = -0.3;
      this.rotor = new Sprite(texture(drawRotor()));
      this.rotor.anchor.set(0.5);
      this.rotor.position.set(map.exit.x, map.exit.y);
      this.heli.addChild(heli, this.rotor);
    }
    this.beacon.blendMode = 'add';
    this.world.addChild(
      ground,
      new Sprite(this.decals),
      props,
      ...this.barrelSprites.values(),
      ...this.gateSprites,
      this.pickupsLayer,
      this.heli,
      this.actors,
      this.effects,
      this.glow,
      this.beacon,
    );
    this.effects.addChild(this.tracerGfx);
    this.app.stage.addChild(this.world);
    this.tex.clod = texture(drawClod());
    this.tex.mound = texture(drawMound());
    for (const grave of this.game.graves)
      for (const at of grave.done ? grave.spots : grave.spots.slice(0, 1)) this.heap(at.x, at.y);
    this.resize();
    this.app.renderer.on('resize', () => this.resize());
    this.cam = { x: this.game.player.x, y: this.game.player.y };
  }

  private resize(): void {
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    // Kratšia strana ukáže ~180 px sveta; na dotykovom displeji (mobil) väčšie priblíženie,
    // postavy musia byť dobre vidieť. Pixel kresby (1/PX pixela sveta) má na obrazovke
    // celý počet fyzických pixelov, aby boli pixely ostré a rovnako veľké.
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const dpr = this.app.renderer.resolution;
    const target = Math.min(w, h) / (coarse ? 130 : 180);
    const art = Math.max(1, Math.min(Math.floor((6 * dpr) / PX), Math.round((target * dpr) / PX)));
    this.zoom = (art * PX) / dpr;
    this.world.scale.set(this.zoom);
    this.viewW = Math.ceil(w / this.zoom) + 2;
    this.viewH = Math.ceil(h / this.zoom) + 2;
    this.dark?.destroy(true);
    this.dark = RenderTexture.create({ width: this.viewW, height: this.viewH, resolution: 0.5 });
    this.dark.source.scaleMode = 'linear';
    if (this.darkSprite) this.darkSprite.texture = this.dark;
    else {
      this.darkSprite = new Sprite(this.dark);
      // Mäkké okraje svetla.
      this.darkSprite.filters = [new BlurFilter({ strength: 3, quality: 2 })];
      this.world.addChild(
        this.darkSprite,
        this.roofs,
        this.windowLayer,
        this.beamGfx,
        this.ringGfx,
        this.arrow,
      );
    }
  }

  /** Bod obrazovky (CSS px) → svetové súradnice. */
  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return { x: (sx - this.world.x) / this.zoom, y: (sy - this.world.y) / this.zoom };
  }

  // --- Udalosti hry → efekty ---

  handle(events: GameEvent[]): void {
    for (const e of events) {
      switch (e.type) {
        case 'shot': {
          const big = e.weapon === 'shotgun';
          this.flashes.push({
            x: e.x,
            y: e.y,
            size: big ? 110 : 80,
            age: 0,
            life: big ? 0.09 : 0.06,
          });
          for (const hit of e.hits)
            this.tracers.push({ x1: e.x, y1: e.y, x2: hit.x, y2: hit.y, age: 0 });
          this.shake = Math.max(this.shake, big ? 3 : e.weapon === 'smg' ? 0.8 : 1.2);
          // Spätný ráz: kamera trhne proti smeru výstrelu.
          const recoil = big ? 5 : e.weapon === 'smg' ? 1.2 : 2;
          this.kick.x -= Math.cos(e.angle) * recoil;
          this.kick.y -= Math.sin(e.angle) * recoil;
          // Nábojnica vyletí doprava od zbrane.
          const side = e.angle + Math.PI / 2;
          this.particle(
            this.tex.shell,
            e.x,
            e.y,
            Math.cos(side) * 40,
            Math.sin(side) * 40,
            0.4,
            true,
            6,
          );
          for (const hit of e.hits)
            for (let i = 0; i < 2; i++)
              this.particle(
                this.tex.spark,
                hit.x,
                hit.y,
                (Math.random() - 0.5) * 60,
                (Math.random() - 0.5) * 60,
                0.15,
                false,
                4,
              );
          break;
        }
        case 'hit':
          this.splatter(e.x, e.y, e.angle, 4, false);
          this.hitFlash.set(e.id, 0.06);
          break;
        case 'dismember':
          // Nohy odletia, zombie sa plazí ďalej.
          this.hitFlash.set(e.id, 0.08);
          this.shake = Math.max(this.shake, 2);
          this.freeze = Math.max(this.freeze, 0.04);
          this.splatter(e.x, e.y, e.angle, 12, true);
          for (let i = 0; i < 2; i++) {
            const a = e.angle + (i ? 0.7 : -0.7) + (Math.random() - 0.5) * 0.5;
            const sp = 70 + Math.random() * 60;
            this.particle(
              this.tex.limb[i]!,
              e.x,
              e.y,
              Math.cos(a) * sp,
              Math.sin(a) * sp,
              0.45,
              true,
              6,
              (Math.random() - 0.5) * 30,
            );
          }
          break;
        case 'noise':
          this.rings.push({ x: e.x, y: e.y, r: e.radius, age: 0 });
          break;
        case 'swing':
          this.swings.push({ x: e.x, y: e.y, angle: e.angle, age: 0 });
          if (e.hit) this.shake = Math.max(this.shake, 1.5);
          break;
        case 'takedown':
          this.shake = Math.max(this.shake, 2);
          this.freeze = Math.max(this.freeze, 0.06);
          break;
        case 'focus':
          this.flashes.push({
            x: e.x + Math.cos(e.angle) * 30,
            y: e.y + Math.sin(e.angle) * 30,
            size: 120,
            age: 0,
            life: 0.12,
          });
          break;
        case 'explode': {
          this.flashes.push({ x: e.x, y: e.y, size: 180, age: 0, life: 0.25 });
          this.shake = Math.max(this.shake, 5);
          this.freeze = Math.max(this.freeze, 0.05);
          this.stampDecal(this.tex.scorch, e.x, e.y, Math.random() * Math.PI * 2, 0.9);
          for (let i = 0; i < 24; i++) {
            const a = Math.random() * Math.PI * 2;
            const sp = 40 + Math.random() * 120;
            this.particle(
              i % 3 === 0 ? this.tex.spark : this.tex.acid,
              e.x,
              e.y,
              Math.cos(a) * sp,
              Math.sin(a) * sp,
              0.35,
              i % 2 === 0,
              5,
            );
          }
          break;
        }
        case 'splash':
          for (let i = 0; i < 5; i++)
            this.particle(
              this.tex.acid,
              e.x,
              e.y,
              (Math.random() - 0.5) * 60,
              (Math.random() - 0.5) * 60,
              0.25,
              true,
              6,
            );
          break;
        case 'barrel':
          this.barrelSprites.get(e.tile)?.destroy();
          this.barrelSprites.delete(e.tile);
          break;
        case 'flame':
          for (let i = 0; i < 3; i++) {
            const a = e.angle + (Math.random() - 0.5) * 0.6;
            const sp = 150 + Math.random() * 90;
            this.particle(
              this.flameTex[i % 3]!,
              e.x,
              e.y,
              Math.cos(a) * sp,
              Math.sin(a) * sp,
              0.32,
              false,
              2,
            );
          }
          this.flashes.push({
            x: e.x + Math.cos(e.angle) * 24,
            y: e.y + Math.sin(e.angle) * 24,
            size: 90,
            age: 0,
            life: 0.08,
          });
          break;
        case 'bossStun':
          this.shake = Math.max(this.shake, 4);
          break;
        case 'survivorTrap':
          this.shake = Math.max(this.shake, 3);
          for (let i = 0; i < 12; i++) {
            const a = Math.random() * Math.PI * 2;
            const sp = 30 + Math.random() * 90;
            this.particle(
              this.tex.spark,
              e.x,
              e.y,
              Math.cos(a) * sp,
              Math.sin(a) * sp,
              0.4,
              false,
              4,
            );
          }
          break;
        case 'lurkerRise':
          this.shake = Math.max(this.shake, 2);
          break;
        case 'dig':
          this.heap(e.x, e.y);
          this.shake = Math.max(this.shake, 1.5);
          this.clods(e.x, e.y, 12);
          break;
        case 'grab':
          this.shake = Math.max(this.shake, 4);
          break;
        case 'kill': {
          this.splatter(e.x, e.y, e.angle, 10, true);
          // Mŕtvola odkĺzne v smere zásahu a až potom zostane na zemi.
          const heavy = e.kind === 'brute' || e.kind === 'boss';
          const slide = heavy ? 30 : 75 + Math.random() * 30;
          this.particle(
            this.tex.corpse.get(e.kind)!,
            e.x,
            e.y,
            Math.cos(e.angle) * slide,
            Math.sin(e.angle) * slide,
            0.3,
            true,
            9,
            0,
            e.angle,
          );
          // Kúsky mäsa.
          for (let i = 0; i < (heavy ? 6 : 3); i++) {
            const a = e.angle + (Math.random() - 0.5) * 1.6;
            const sp = 50 + Math.random() * 90;
            this.particle(
              this.tex.gib[i % 3]!,
              e.x,
              e.y,
              Math.cos(a) * sp,
              Math.sin(a) * sp,
              0.35,
              true,
              6,
              (Math.random() - 0.5) * 20,
            );
          }
          if (e.kind === 'boss') this.freeze = Math.max(this.freeze, 0.35);
          else if (e.kind === 'brute') this.freeze = Math.max(this.freeze, 0.07);
          break;
        }
        case 'respawn':
          this.cam = { x: this.game.player.x, y: this.game.player.y };
          break;
        case 'hurt':
          this.freeze = Math.max(this.freeze, 0.03);
          this.hurtFlash = 0.25;
          this.shake = Math.max(this.shake, 2.5);
          this.splatter(e.x, e.y, Math.random() * Math.PI * 2, 3, false);
          break;
        default:
      }
    }
  }

  private splatter(x: number, y: number, angle: number, drops: number, pool: boolean): void {
    for (let i = 0; i < drops; i++) {
      const a = angle + (Math.random() - 0.5) * 1.2;
      const speed = 30 + Math.random() * 70;
      this.particle(this.tex.drop, x, y, Math.cos(a) * speed, Math.sin(a) * speed, 0.35, true, 5);
    }
    if (pool) {
      const blood = this.tex.blood[Math.floor(Math.random() * this.tex.blood.length)]!;
      this.stampDecal(
        blood,
        x + Math.cos(angle) * 6,
        y + Math.sin(angle) * 6,
        Math.random() * Math.PI * 2,
      );
    }
  }

  private particle(
    tex: Texture,
    x: number,
    y: number,
    vx: number,
    vy: number,
    life: number,
    stain: boolean,
    friction: number,
    spin = 0,
    rotation = 0,
  ): void {
    if (this.particles.length > 600) return;
    const sprite = new Sprite(tex);
    sprite.anchor.set(0.5);
    sprite.position.set(x, y);
    sprite.rotation = rotation;
    this.effects.addChild(sprite);
    this.particles.push({ sprite, vx, vy, life, age: 0, stain, friction, spin });
  }

  /** Rozhrabaná zem; natočenie závisí od miesta, takže druhé otlačenie nič nezmení. */
  private heap(x: number, y: number): void {
    this.stampDecal(this.tex.mound, x, y, x * 0.7 + y * 1.3);
  }

  /** Hrudy hliny odletujúce od miesta, kde sa niekto vyhrabáva. */
  private clods(x: number, y: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 20 + Math.random() * 40;
      const [vx, vy] = [Math.cos(a) * v, Math.sin(a) * v];
      this.particle(this.tex.clod, x, y, vx, vy, 0.4 + Math.random() * 0.3, true, 5);
    }
  }

  /** Trvalá stopa na zemi (krv, mŕtvola, nábojnica). */
  private stampDecal(tex: Texture, x: number, y: number, rotation: number, alpha = 1): void {
    this.stampSprite.texture = tex;
    this.stampSprite.position.set(x, y);
    this.stampSprite.rotation = rotation;
    this.stampSprite.alpha = alpha;
    this.app.renderer.render({ container: this.stamp, target: this.decals, clear: false });
  }

  // --- Snímka ---

  render(dt: number): void {
    const game = this.game;
    const p = game.player;
    this.syncActors(dt);
    this.updateParticles(dt);

    // Kamera: hráč s výhľadom v smere mierenia, otrasy pri streľbe.
    const lookX = p.x + Math.cos(p.angle) * 32;
    const lookY = p.y + Math.sin(p.angle) * 32;
    const k = 1 - Math.exp(-8 * dt);
    this.cam.x += (lookX - this.cam.x) * k;
    this.cam.y += (lookY - this.cam.y) * k;
    this.shake = Math.max(0, this.shake - dt * 12);
    const back = Math.exp(-14 * dt);
    this.kick.x *= back;
    this.kick.y *= back;
    const sx = (Math.random() - 0.5) * this.shake + this.kick.x;
    const sy = (Math.random() - 0.5) * this.shake + this.kick.y;
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    // Zarovnanie na fyzické pixely (ostré pixely aj pri neceločíselnom devicePixelRatio).
    const dpr = this.app.renderer.resolution;
    this.world.position.set(
      Math.round((w / 2 - (this.cam.x + sx) * this.zoom) * dpr) / dpr,
      Math.round((h / 2 - (this.cam.y + sy) * this.zoom) * dpr) / dpr,
    );

    // Brány sa plynulo objavia / zmiznú.
    this.game.map.gates.forEach((gate, i) => {
      const sprite = this.gateSprites[i]!;
      const target = gate.open ? 0 : 1;
      sprite.alpha += (target - sprite.alpha) * Math.min(1, dt * 8);
      sprite.visible = sprite.alpha > 0.02;
    });
    // Šípka k ďalším dverám / heliportu (kým nie je horda).
    const goal = game.objective;
    const far = goal && Math.hypot(goal.x - p.x, goal.y - p.y) > 48;
    this.arrow.visible = !!far && game.hordeRemaining === null && game.respawn <= 0;
    if (goal && this.arrow.visible) {
      const a = Math.atan2(goal.y - p.y, goal.x - p.x);
      this.arrow.position.set(
        Math.round(p.x + Math.cos(a) * 20),
        Math.round(p.y + Math.sin(a) * 20),
      );
      this.arrow.rotation = a;
      this.arrow.alpha = 0.55 + 0.35 * Math.sin(game.time * 5);
    }
    this.beacon.alpha = 0.25 + 0.2 * Math.sin(game.time * 4);
    // Preživší v okne: máva (pri volaní rýchlo), svetlo izby dopadá pred okno.
    const sv = game.survivor;
    const front = game.survivorFront;
    if (sv && front && this.windowSprite) {
      const fast = sv.phase === 'calling';
      const frame = Math.floor(game.time * (fast ? 5 : 1.5)) % 2;
      this.windowSprite.texture = this.windowTex[sv.phase === 'trap' ? 2 : frame]!;
      if (sv.phase !== 'trap')
        this.flashes.push({ x: front.x, y: front.y, size: 60, age: 0, life: 0.05 });
    }
    // Alarm auta: smerovky blikajú oranžovo a osvetľujú okolie.
    const blink = Math.floor(game.time * 2.5) % 2 === 0;
    const sounding = new Set<number>();
    for (const alarm of game.alarms) {
      sounding.add(alarm.tile);
      let glow = this.alarmGlows.get(alarm.tile);
      if (!glow) {
        glow = new Sprite(this.tex.light);
        glow.anchor.set(0.5);
        glow.position.set(alarm.x, alarm.y);
        glow.width = glow.height = 90;
        glow.tint = 0xffa030;
        glow.blendMode = 'add';
        this.glow.addChild(glow);
        this.alarmGlows.set(alarm.tile, glow);
      }
      glow.visible = blink;
      glow.alpha = 0.55;
      if (blink) this.flashes.push({ x: alarm.x, y: alarm.y, size: 64, age: 0, life: 0.05 });
    }
    for (const [tile, glow] of this.alarmGlows)
      if (!sounding.has(tile)) {
        glow.destroy();
        this.alarmGlows.delete(tile);
      }
    if (this.rotor) this.rotor.rotation += dt * 18;
    // Granáty (blikajúca poistka).
    while (this.grenadeSprites.length < game.grenades.length) {
      const sprite = new Sprite(this.grenadeTex[0]);
      sprite.anchor.set(0.5);
      this.effects.addChild(sprite);
      this.grenadeSprites.push(sprite);
    }
    this.grenadeSprites.forEach((sprite, i) => {
      const g = game.grenades[i];
      sprite.visible = !!g;
      if (!g) return;
      sprite.position.set(Math.round(g.x), Math.round(g.y));
      sprite.texture = this.grenadeTex[Math.floor(g.fuse * 10) % 2]!;
    });
    // Horiace zombie: plamene a svetlo.
    for (const z of game.zombies) {
      if (z.burn <= 0 || Math.random() > dt * 14) continue;
      this.particle(
        this.flameTex[Math.floor(Math.random() * 3)]!,
        z.x + (Math.random() - 0.5) * 8,
        z.y + (Math.random() - 0.5) * 8,
        (Math.random() - 0.5) * 10,
        -20,
        0.4,
        false,
        2,
      );
      this.flashes.push({ x: z.x, y: z.y, size: 50, age: 0, life: 0.12 });
    }
    // Pľuvance kyseliny.
    while (this.spitSprites.length < game.spits.length) {
      const sprite = new Sprite(this.tex.spit);
      sprite.anchor.set(0.5);
      this.effects.addChild(sprite);
      this.spitSprites.push(sprite);
    }
    this.spitSprites.forEach((sprite, i) => {
      const spit = game.spits[i];
      sprite.visible = !!spit;
      if (spit) sprite.position.set(Math.round(spit.x), Math.round(spit.y));
    });
    this.player.visible = game.respawn <= 0;
    this.drawTracers(dt);
    this.drawDarkness(dt);
  }

  private syncActors(dt: number): void {
    const game = this.game;
    const p = game.player;
    const frame = Math.floor(p.step) % 2;
    this.player.texture = this.tex.player.get(`${p.weapon}${frame}`)!;
    this.player.position.set(Math.round(p.x), Math.round(p.y));
    this.player.rotation = p.angle;
    this.hurtFlash = Math.max(0, this.hurtFlash - dt);
    this.player.tint = this.hurtFlash > 0 ? 0xff6060 : 0xffffff;

    for (const [id, t] of this.hitFlash)
      if (t - dt <= 0) this.hitFlash.delete(id);
      else this.hitFlash.set(id, t - dt);
    const alive = new Set<number>();
    for (const z of game.zombies) {
      alive.add(z.id);
      let sprite = this.zombieSprites.get(z.id);
      if (!sprite) {
        sprite = new Sprite();
        sprite.anchor.set(0.5);
        this.actors.addChildAt(sprite, 0);
        this.zombieSprites.set(z.id, sprite);
      }
      const frame = Math.floor(z.step) % 2;
      const flash = (this.hitFlash.get(z.id) ?? 0) > 0;
      const crawler = z.crawl && (z.kind === 'walker' || z.kind === 'runner');
      const key = crawler ? `crawl${z.kind}${frame}` : `${z.kind}${frame}`;
      sprite.texture = flash
        ? this.tex.white.get(key)!
        : crawler
          ? this.tex.crawler.get(`${z.kind}${frame}`)!
          : this.tex.zombie.get(key)!;
      sprite.position.set(Math.round(z.x), Math.round(z.y));
      sprite.rotation = z.angle + (z.stagger > 0 ? 0.3 : 0);
      sprite.scale.set(1);
      sprite.visible = true;
      if (z.state === 'digging') {
        // Vyhrabáva sa: z tmavej hliny sa dvíha a rastie.
        const out = Math.max(0, 1 - z.stateTime / DIG_TIME);
        const light = Math.round(70 + 185 * out);
        sprite.visible = out > 0;
        sprite.scale.set(0.5 + 0.5 * out);
        sprite.rotation = z.angle + Math.sin(game.time * 14 + z.id) * 0.25 * (1 - out);
        sprite.tint = (light << 16) | (light << 8) | light;
        if (out > 0 && Math.random() < dt * 12) this.clods(z.x, z.y, 1);
        continue;
      }
      if (z.state === 'lying') {
        // Falošný mŕtvy vyzerá ako mŕtvola; pri šklbnutí sa trhne.
        sprite.texture = this.tex.corpse.get(z.kind)!;
        sprite.rotation = z.angle + (z.twitch > 0 ? Math.sin(game.time * 70) * 0.12 : 0);
        sprite.tint = 0xffffff;
        continue;
      }
      if (z.state === 'rising') {
        // Vstáva: strieda sa mŕtvola a živá postava, telo sa dvíha.
        const k = Math.floor(game.time * 18) % 2;
        sprite.texture = k ? this.tex.zombie.get(`${z.kind}0`)! : this.tex.corpse.get(z.kind)!;
        sprite.scale.set(1 + Math.sin(game.time * 30) * 0.06);
        sprite.tint = 0xffb0b0;
        continue;
      }
      if (z.blind > 0) {
        // Oslepená: potáca sa a drží sa za oči.
        sprite.rotation = z.angle + Math.sin(game.time * 9 + z.id) * 0.5;
        sprite.tint = 0xfff0a0;
        continue;
      }
      sprite.tint =
        z.state === 'windup'
          ? 0xff7070
          : z.state === 'stunned'
            ? 0xaaaaff
            : z.stagger > 0
              ? 0xffaaaa
              : 0xffffff;
    }
    for (const [id, sprite] of this.zombieSprites)
      if (!alive.has(id)) {
        sprite.destroy();
        this.zombieSprites.delete(id);
      }

    const present = new Set<number>();
    for (const item of game.pickups) {
      present.add(item.id);
      let sprite = this.pickupSprites.get(item.id);
      if (!sprite) {
        const key = `${item.kind}${item.weapon ?? ''}`;
        let t = this.tex.pickup.get(key);
        if (!t) {
          t = texture(drawPickup(item.kind, item.weapon as WeaponId | undefined));
          this.tex.pickup.set(key, t);
        }
        sprite = new Sprite(t);
        sprite.anchor.set(0.5);
        this.pickupsLayer.addChild(sprite);
        this.pickupSprites.set(item.id, sprite);
      }
      sprite.position.set(Math.round(item.x), Math.round(item.y + Math.sin(item.age * 4) * 1.5));
      // Pred zmiznutím bliká.
      sprite.visible = item.age < 25 || Math.floor(item.age * 8) % 2 === 0;
    }
    for (const [id, sprite] of this.pickupSprites)
      if (!present.has(id)) {
        sprite.destroy();
        this.pickupSprites.delete(id);
      }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const q = this.particles[i]!;
      q.age += dt;
      const f = Math.exp(-q.friction * dt);
      q.vx *= f;
      q.vy *= f;
      q.sprite.x += q.vx * dt;
      q.sprite.y += q.vy * dt;
      q.spin *= f;
      q.sprite.rotation += q.spin * dt;
      if (q.age >= q.life) {
        if (q.stain)
          this.stampDecal(q.sprite.texture, q.sprite.x, q.sprite.y, q.sprite.rotation, 0.9);
        q.sprite.destroy();
        this.particles.splice(i, 1);
      }
    }
    for (const f of this.flashes) f.age += dt;
    this.flashes = this.flashes.filter((f) => f.age < f.life);
  }

  private drawTracers(dt: number): void {
    const g = this.tracerGfx.clear();
    for (const t of this.tracers) {
      t.age += dt;
      g.moveTo(t.x1, t.y1)
        .lineTo(t.x2, t.y2)
        .stroke({ width: 1, color: 0xfff2b0, alpha: Math.max(0, 0.9 - t.age * 15) });
    }
    this.tracers = this.tracers.filter((t) => t.age < 0.06);
    // Švih pajcerom: oblúk pred hráčom.
    for (const sw of this.swings) {
      sw.age += dt;
      const k = sw.age / 0.12;
      const from = sw.angle - 0.9 + k * 0.4;
      g.arc(sw.x, sw.y, 12, from, from + 1.4).stroke({
        width: 1.5,
        color: 0xe8e4dc,
        alpha: Math.max(0, 0.8 * (1 - k)),
      });
    }
    this.swings = this.swings.filter((sw) => sw.age < 0.12);
    // Hluk: kruh sa rozšíri na dosah zvuku a vybledne.
    const rg = this.ringGfx.clear();
    for (const ring of this.rings) {
      ring.age += dt;
      const k = Math.min(1, ring.age / 0.6);
      rg.circle(ring.x, ring.y, ring.r * (0.25 + 0.75 * Math.sqrt(k))).stroke({
        width: 1,
        color: 0xfff2b0,
        alpha: 0.3 * (1 - k) ** 2,
      });
    }
    this.rings = this.rings.filter((ring) => ring.age < 0.6);
    // Sústredený lúč: jasný pás svetla (nad tmou).
    const bg = this.beamGfx.clear();
    const p = this.game.player;
    if (p.focus > 0) {
      const range = FOCUS_RANGE * this.game.flashlightScale;
      const pts = visibilityFan(this.game.map, p.x, p.y, range, p.angle, FOCUS_SPREAD, 24);
      bg.poly(pts).fill({ color: 0xfff6d0, alpha: 0.35 * Math.min(1, p.focus / 0.15) });
    }
  }

  /**
   * Tma: textúra veľkosti výhľadu sa vyplní čiernou a svetlá sa z nej „vygumujú“
   * (baterka a lampy s tieňmi od budov a áut, záblesky výstrelov, kruh okolo hráča).
   */
  private drawDarkness(dt: number): void {
    const game = this.game;
    const p = game.player;
    const vx = this.cam.x - this.viewW / 2;
    const vy = this.cam.y - this.viewH / 2;
    this.darkSprite.position.set(vx, vy);
    this.darkSprite.width = this.viewW;
    this.darkSprite.height = this.viewH;

    this.darkFill
      .clear()
      .rect(0, 0, this.viewW, this.viewH)
      .fill({ color: 0x04030a, alpha: DARKNESS });
    this.app.renderer.render({ container: this.darkFill, target: this.dark, clear: true });

    const g = this.lightGfx.clear();
    const poly = (points: number[], alpha: number) => {
      const shifted = points.map((v, i) => (i % 2 === 0 ? v - vx : v - vy));
      g.poly(shifted).fill({ color: 0xffffff, alpha });
    };
    // Lampy (len tie vo výhľade); niektoré blikajú, niektoré nesvietia.
    const time = game.time;
    const powered = game.lampsPower > 0.5;
    for (const lamp of this.lamps) {
      const visible =
        lamp.x > vx - 90 &&
        lamp.x < vx + this.viewW + 90 &&
        lamp.y > vy - 90 &&
        lamp.y < vy + this.viewH + 90;
      const flickerOn = !lamp.flicker || Math.sin(time * 23 + lamp.x) + Math.sin(time * 7.3) > -0.6;
      lamp.glow.visible = powered && lamp.on && flickerOn;
      if (!visible || !lamp.glow.visible) continue;
      poly(lamp.poly, 0.55);
    }
    // Maják heliportu pulzuje.
    const ex = game.map.exit;
    if (
      ex.x > vx - 80 &&
      ex.x < vx + this.viewW + 80 &&
      ex.y > vy - 80 &&
      ex.y < vy + this.viewH + 80
    )
      poly(
        visibilityFan(game.map, ex.x, ex.y, 60, 0, Math.PI * 2, 48),
        0.3 + 0.25 * Math.sin(time * 4),
      );
    // Baterka: tri vrstvy kužeľa (mäkký okraj ďaleko), okolo hráča malý kruh. Slabá batéria
    // kužeľ skráti, zúži a občas na chvíľu vypadne.
    const power = game.flashlightPower;
    this.dropout = Math.max(0, this.dropout - dt);
    if (power > 0 && p.battery < BATTERY_LOW && this.dropout <= 0 && Math.random() < dt * 0.8)
      this.dropout = 0.05 + Math.random() * 0.15;
    if (power > 0 && this.dropout <= 0) {
      const reach = FLASHLIGHT_RANGE * game.flashlightScale * power;
      const spread = FLASHLIGHT_SPREAD * (0.65 + 0.35 * power);
      for (const [range, alpha] of [
        [reach, 0.45],
        [reach * 0.7, 0.35],
        [reach * 0.42, 0.25],
      ] as const) {
        poly(visibilityFan(game.map, p.x, p.y, range, p.angle, spread, 72), alpha);
      }
    }
    // Sústredený lúč: úzky a ostrý, ďaleko.
    if (p.focus > 0)
      poly(
        visibilityFan(
          game.map,
          p.x,
          p.y,
          FOCUS_RANGE * game.flashlightScale,
          p.angle,
          FOCUS_SPREAD,
          32,
        ),
        0.9,
      );
    // Vypnutá baterka: oči si zvyknú len na najbližšie okolie.
    poly(
      visibilityFan(game.map, p.x, p.y, power > 0 ? 34 : 26, 0, Math.PI * 2, 48),
      power > 0 ? 0.55 : 0.4,
    );
    this.app.renderer.render({ container: this.lightRoot, target: this.dark, clear: false });

    // Záblesky výstrelov (mäkké kruhy bez tieňov).
    this.lightSprites.removeChildren();
    for (const f of this.flashes) {
      const s = new Sprite(this.tex.light);
      s.anchor.set(0.5);
      s.position.set(f.x - vx, f.y - vy);
      s.width = s.height = f.size;
      s.alpha = 1 - f.age / f.life;
      s.blendMode = 'erase';
      this.lightSprites.addChild(s);
    }
    if (this.flashes.length > 0)
      this.app.renderer.render({ container: this.flashRoot, target: this.dark, clear: false });
    this.lightSprites.removeChildren().forEach((s) => s.destroy());
    void dt;
  }

  destroy(): void {
    this.app.destroy(true, { children: true });
  }
}
