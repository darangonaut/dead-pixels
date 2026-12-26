import type { DailyMod } from './daily';
import { FlowField, UNREACHABLE, WideField } from './flowfield';
import { castRay, clearWay, lineOfSight, moveCircle, type Vec } from './geometry';
import {
  carHasAlarm,
  carHead,
  FINAL_LEVEL,
  generateLevel,
  isOpaque,
  isSolid,
  setGate,
  Tile,
  TILE,
  tileAt,
  type CityMap,
  type Room,
} from './map';
import { createRng, shuffle } from './rng';
import { SpatialHash } from './spatial';
import {
  damageFactor,
  flashlightFactor,
  BATTERY_PACK,
  MAX_GRENADES,
  maxHpFor,
  NO_UPGRADES,
  speedFactor,
  type Upgrades,
} from './shop';
import { STARTING_WEAPONS, WEAPON_ORDER, WEAPONS, type WeaponId } from './weapons';

export type ZombieKind = 'walker' | 'runner' | 'brute' | 'exploder' | 'spitter' | 'boss';

export interface Zombie {
  id: number;
  kind: ZombieKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  angle: number;
  /** Čas do ďalšieho úderu (s). */
  cooldown: number;
  /** Po zásahu krátko zakolíše (s). */
  stagger: number;
  /** Fáza animácie chôdze. */
  step: number;
  /** Zbadala hráča (inak sa pomaly túla). */
  aware: boolean;
  /** Úsek, v ktorom vznikla (pri návrate na kontrolný bod sa zruší). */
  room: number;
  wander: number;
  maxHp: number;
  /** Odpočet schopnosti (pľuvanec, útok bossa) (s). */
  timer: number;
  /**
   * Boss: príprava, rozbeh alebo omráčenie po náraze do steny. Falošný mŕtvy: leží
   * (`lying`) a vstáva (`rising`). Pochovaný: vyhrabáva sa (`digging`).
   */
  state: 'normal' | 'windup' | 'charge' | 'stunned' | 'lying' | 'rising' | 'digging';
  stateTime: number;
  dirX: number;
  dirY: number;
  /** Horí (s) — po zásahu plameňometom. */
  burn: number;
  /** Falošný mŕtvy: práve sa šklbol (s, pre animáciu). */
  twitch: number;
  /** Index vo `Game.lurkers`, ak je to falošný mŕtvy. */
  lurker?: number;
  /** Láka ju zvuk (alarm auta): kam ide a ako dlho ešte (s). */
  lure: Vec | null;
  lureTime: number;
  /** Oslepená sústredeným lúčom baterky (s) — stojí a neútočí. */
  blind: number;
  /** Prišla o nohy: plazí sa pomaly za hráčom. */
  crawl: boolean;
  /** Stuhnutá od ležania v zemi: ide pomalšie než ostatné. */
  stiff: boolean;
}

/** Spustený alarm auta: húka, bliká a láka zombie z okolia. */
export interface CarAlarm {
  /** Predná časť auta (index políčka). */
  tile: number;
  x: number;
  y: number;
  /** Zostávajúci čas (s). */
  t: number;
}

/**
 * Výpadok prúdu: v tichom úseku zablikajú a zhasnú všetky lampy, z tmy sa ozve krik
 * a príde horda. Po jej vyčistení sa prúd vráti.
 */
export interface Outage {
  room: number;
  phase: 'armed' | 'flicker' | 'dark' | 'horde' | 'done';
  /** Čas vo fáze (s). */
  t: number;
}

/**
 * Preživší v okne: volá o pomoc. Keď k nemu hráč príde, hodí mu zásoby — alebo je to
 * pasca a z bytu za ním sa vyvalí skupina zombie.
 */
export interface Survivor {
  room: number;
  /** Stred okna (políčko steny budovy). */
  x: number;
  y: number;
  /** Smer z okna do úseku (jednotkový). */
  dirX: number;
  dirY: number;
  trap: boolean;
  phase: 'waiting' | 'calling' | 'gift' | 'trap';
  /** Čas do ďalšieho volania (s). */
  t: number;
}

/** Falošný mŕtvy: leží pri ceste ako mŕtvola a vstane, keď okolo neho hráč prejde. */
export interface Lurker {
  room: number;
  x: number;
  y: number;
  kind: ZombieKind;
  /** Už vstal alebo bol zabitý — po návrate na kontrolný bod sa neobjaví znova. */
  done: boolean;
}

/** Rozhrabaná zem: keď hráč príde blízko, postupne sa z nej vyhrabú pomalé zombie. */
export interface Grave {
  room: number;
  /** Miesta, kde vylezú; prvé je pri ceste a jediné vidno vopred. */
  spots: Vec[];
  /** Už sa vyhrabali — po návrate na kontrolný bod sa neobjavia znova. */
  done: boolean;
}

/** Hodený granát: kĺže po zemi, odráža sa od stien a po zapálenej rozbuške vybuchne. */
export interface Grenade {
  x: number;
  y: number;
  vx: number;
  vy: number;
  fuse: number;
}

/** Pľuvanec kyseliny (pľujúca zombie). */
export interface Spit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
}

export interface Pickup {
  id: number;
  kind: 'ammo' | 'health' | 'weapon' | 'cash' | 'grenade' | 'battery';
  weapon?: WeaponId;
  /** Hodnota balíka peňazí. */
  value?: number;
  x: number;
  y: number;
  age: number;
  /** Položené pri generovaní úrovne — nezmizne. */
  permanent: boolean;
}

export interface Player {
  x: number;
  y: number;
  angle: number;
  hp: number;
  weapon: WeaponId;
  ammo: Record<WeaponId, number>;
  owned: WeaponId[];
  cooldown: number;
  /** Krátka nezraniteľnosť po zásahu (s). */
  hurt: number;
  step: number;
  grenades: number;
  /** Schmatla ho zombie zozadu (s) — pohyb je pomalší. */
  grabbed: number;
  /** Batéria baterky (0–100). */
  battery: number;
  /** Baterka zapnutá. */
  light: boolean;
  /** Sústredený lúč práve svieti (s) a čas do ďalšieho (s). */
  focus: number;
  focusCooldown: number;
  /** Plíži sa (pomalšie a ticho). */
  sneaking: boolean;
  /** Odpočet do ďalšieho hlasného kroku (s). */
  stepNoise: number;
}

/** Čo si hráč nesie do ďalšej úrovne. */
export interface Carry {
  weapon: WeaponId;
  ammo: Record<WeaponId, number>;
  owned: WeaponId[];
  score: number;
  kills: number;
  lives: number;
  cash: number;
  grenades: number;
  upgrades: Upgrades;
  /** Batéria baterky (0–100); chýba v starších uloženiach. */
  battery?: number;
}

/** Peniaze za zabitie podľa druhu zombie. */
export const CASH_PER_KILL: Readonly<Record<ZombieKind, number>> = {
  walker: 2,
  runner: 3,
  brute: 8,
  exploder: 4,
  spitter: 4,
  boss: 120,
};

export interface Input {
  /** Pohyb (-1..1). */
  moveX: number;
  moveY: number;
  /** Smer mierenia (uhol v radiánoch) alebo null = nemeniť. */
  aim: number | null;
  firing: boolean;
  /** Prepnutie zbrane: +1 / -1, alebo null. */
  switchWeapon: number | null;
  selectWeapon: number | null;
  /** Hodiť granát; `throwDistance` = ako ďaleko (px), inak predvolene. */
  throwGrenade?: boolean;
  throwDistance?: number | null;
  /** Plížiť sa (Shift / malé vychýlenie páčky). */
  sneak?: boolean;
  /** Zapnúť / vypnúť baterku. */
  toggleLight?: boolean;
  /** Sústredený lúč: oslepí zombie pred hráčom. */
  focus?: boolean;
}

export type GameEvent =
  | { type: 'shot'; weapon: WeaponId; x: number; y: number; angle: number; hits: Vec[] }
  | { type: 'hit'; id: number; x: number; y: number; angle: number; kind: ZombieKind }
  | { type: 'dismember'; id: number; x: number; y: number; angle: number; kind: ZombieKind }
  | { type: 'kill'; x: number; y: number; angle: number; kind: ZombieKind }
  | { type: 'hurt'; x: number; y: number }
  | { type: 'pickup'; kind: Pickup['kind']; weapon?: WeaponId }
  | { type: 'groan'; x: number; y: number; kind: ZombieKind }
  | { type: 'room'; room: number }
  | { type: 'horde'; room: number }
  | { type: 'cleared'; room: number }
  | { type: 'gate'; gate: number; open: boolean }
  | { type: 'died'; lives: number }
  | { type: 'respawn' }
  | { type: 'levelComplete'; level: number; final: boolean }
  | { type: 'explode'; x: number; y: number }
  | { type: 'spit'; x: number; y: number }
  | { type: 'splash'; x: number; y: number }
  | { type: 'boss'; room: number }
  | { type: 'bossWindup'; x: number; y: number }
  | { type: 'bossStun'; x: number; y: number }
  | { type: 'flame'; x: number; y: number; angle: number }
  | { type: 'throw'; x: number; y: number }
  | { type: 'barrel'; tile: number }
  | { type: 'twitch'; x: number; y: number }
  | { type: 'lurkerRise'; x: number; y: number }
  | { type: 'dig'; x: number; y: number }
  | { type: 'grab'; x: number; y: number }
  | { type: 'powerFlicker' }
  | { type: 'blackout' }
  | { type: 'scream'; x: number; y: number }
  | { type: 'powerBack' }
  | { type: 'alarm'; x: number; y: number }
  | { type: 'alarmEnd'; tile: number }
  | { type: 'survivorCall'; x: number; y: number; first: boolean }
  | { type: 'survivorGift'; x: number; y: number }
  | { type: 'survivorTrap'; x: number; y: number }
  | { type: 'noise'; x: number; y: number; radius: number }
  | { type: 'swing'; x: number; y: number; angle: number; hit: boolean }
  | { type: 'takedown'; x: number; y: number }
  | { type: 'focus'; x: number; y: number; angle: number }
  | { type: 'light'; on: boolean }
  | { type: 'batteryLow' }
  | { type: 'gameover' };

export const PLAYER_RADIUS = 5;
const PLAYER_SPEED = 72;
const ZOMBIE_RADIUS = 5;
const AWARE_RANGE = 150;
const RESPAWN_DELAY = 1.6;

export const ZOMBIES: Readonly<
  Record<ZombieKind, { hp: number; speed: number; damage: number; score: number; radius: number }>
> = {
  walker: { hp: 3, speed: 24, damage: 10, score: 10, radius: ZOMBIE_RADIUS },
  runner: { hp: 2, speed: 58, damage: 7, score: 15, radius: ZOMBIE_RADIUS - 1 },
  brute: { hp: 14, speed: 18, damage: 25, score: 50, radius: ZOMBIE_RADIUS + 3 },
  exploder: { hp: 4, speed: 20, damage: 0, score: 25, radius: ZOMBIE_RADIUS + 2 },
  spitter: { hp: 3, speed: 30, damage: 6, score: 25, radius: ZOMBIE_RADIUS },
  boss: { hp: 160, speed: 26, damage: 35, score: 1000, radius: ZOMBIE_RADIUS + 6 },
};

const EXPLOSION_RADIUS = 44;
/** Falošný mŕtvy vstane, keď je hráč bližšie (px) a otočený chrbtom, alebo úplne pri ňom. */
const LURKER_REACH = 30;
const LURKER_CLOSE = 16;
const LURKER_RISE = 0.5;
/** Ako blízko musí hráč prísť, aby sa zem pohla. */
const GRAVE_REACH = 44;
/** Ako dlho sa zombie vyhrabáva (s); druhá a ďalšie začnú vždy o kúsok neskôr. */
export const DIG_TIME = 1.9;
const DIG_DELAY = 0.55;
const STIFF_SPEED = 0.6;
/** Výpadok: blikanie (s), potom tma, krik a horda (časy od začiatku tmy). */
const OUTAGE_FLICKER = 1.2;
const OUTAGE_SCREAM = 1.4;
const OUTAGE_HORDE = 3;
/** Alarm auta: ako dlho húka (s) a odkiaľ priláka zombie (px). */
export const ALARM_TIME = 9;
const ALARM_RANGE = 280;
/** Preživší: odkiaľ ho hráč počuje volať a ako blízko musí prísť k oknu (px). */
const SURVIVOR_HEAR = 150;
const SURVIVOR_REACH = 40;
const SPIT_SPEED = 110;

/** Baterka: dosah a šírka kužeľa (px, rad). */
export const FLASHLIGHT_RANGE = 200;
export const FLASHLIGHT_SPREAD = 0.95;
/** Batéria: spotreba za sekundu svietenia a hranica slabej batérie. */
const BATTERY_DRAIN = 100 / 210;
export const BATTERY_LOW = 20;
/** Sústredený lúč: cena, trvanie, dobíjanie, dosah, šírka a oslepenie (s). */
const FOCUS_COST = 12;
const FOCUS_TIME = 0.35;
const FOCUS_COOLDOWN = 1.8;
export const FOCUS_RANGE = 230;
export const FOCUS_SPREAD = 0.34;
const BLIND_TIME = 1.8;
/** Kroky (bez plíženia) počuť na pár metrov, každých pár desatín sekundy. */
const STEP_NOISE = 46;
/** Výbuch počuť ďaleko. */
const BLAST_NOISE = 320;

/**
 * Od tejto úrovne hordy (a ďalšie dobiehajúce zombie) už nerastú: nekonečný režim by inak
 * hnal stovky zombie naraz (úroveň 25 = 110 v úseku). Meranie (M1, Chrome): 150–200 zombie
 * naraz drží 60 fps aj pri 6× spomalenom CPU (simulácia 1–3 ms/snímka), takže strop má rezervu.
 */
export const HORDE_LEVEL_CAP = 25;

/** Úroveň, podľa ktorej sa počítajú počty zombie (orezaná stropom). */
export const hordeLevel = (level: number) => Math.min(level, HORDE_LEVEL_CAP);

/** Zloženie hordy v úseku podľa úrovne. */
export function hordeComposition(rawLevel: number): Record<ZombieKind, number> {
  const level = hordeLevel(rawLevel);
  const total = 10 + level * 4;
  const runners = Math.floor(total * Math.min(0.45, 0.1 + level * 0.07));
  const brutes = level >= 2 ? Math.floor(level / 2) : 0;
  const exploders = level >= 3 ? Math.floor((level - 1) / 2) : 0;
  const spitters = level >= 5 ? Math.floor((level - 3) / 2) : 0;
  return {
    walker: total - runners - brutes - exploders - spitters,
    runner: runners,
    brute: brutes,
    exploder: exploders,
    spitter: spitters,
    boss: 0,
  };
}

/**
 * Celý herný stav a simulácia jednej úrovne (bez grafiky). Renderer a zvuk reagujú
 * na `events`.
 */
export class Game {
  readonly map: CityMap;
  readonly player: Player;
  readonly level: number;
  zombies: Zombie[] = [];
  pickups: Pickup[] = [];
  spits: Spit[] = [];
  grenades: Grenade[] = [];
  cash: number;
  readonly upgrades: Upgrades;
  /** Výbuchy, ktoré prídu o chvíľu (reťaz sudov). */
  private pendingBlasts: { x: number; y: number; t: number }[] = [];
  readonly flow: FlowField;
  /** Cesty pre bossa, ten sa všade nezmestí. */
  private readonly wide: WideField;
  score: number;
  kills: number;
  lives: number;
  time = 0;
  over = false;
  complete = false;
  /** Úsek, v ktorom hráč práve je, a posledný kontrolný bod. */
  room = 0;
  checkpoint = 0;
  /** Úseky, ktorých udalosť už prebehla (horda vyčistená, túlavé zombie vypustené). */
  private started = new Set<number>();
  private cleared = new Set<number>();
  /** Odpočet do návratu na kontrolný bod po smrti (s). */
  respawn = 0;
  private hordeQueue: ZombieKind[] = [];
  private hordeRoom = -1;
  private spawnTimer = 0;
  private nextId = 1;
  private events: GameEvent[] = [];
  private readonly rng: () => number;
  private readonly hash = new SpatialHash<Zombie>(32);
  private readonly nearby: Zombie[] = [];
  /** Samostatný zoznam pre hluk (volá sa aj počas prechodu `nearby`). */
  private readonly heard: Zombie[] = [];
  /** Zombie, ktorým aktuálny výstrel odtrhol nohy (ďalšie broky ich minú). */
  private readonly maimed = new Set<Zombie>();
  private flowTimer = 0;
  private groanTimer = 2;
  /** Náhoda pre prekvapenia (oddelená, aby nemenila mapu ani priebeh boja). */
  private readonly surprise: () => number;
  readonly lurkers: Lurker[] = [];
  readonly graves: Grave[] = [];
  outage: Outage | null = null;
  alarms: CarAlarm[] = [];
  survivor: Survivor | null = null;
  /** Zombie, ktoré sa ešte vyvalia z okna (pasca). */
  private ambush = { left: 0, timer: 0 };
  /** Autá, ktorých alarm už húkal (každé len raz). */
  private alarmed = new Set<number>();

  /** Mutácia denného mesta (inak null). */
  readonly mod: DailyMod | null;

  constructor(seed: number, level = 1, carry?: Carry, mod: DailyMod | null = null) {
    this.level = level;
    this.mod = mod;
    this.rng = createRng(seed ^ 0x51ed ^ level);
    this.map = generateLevel(seed, level);
    this.flow = new FlowField(this.map);
    this.wide = new WideField(this.map, this.flow);
    this.score = carry?.score ?? 0;
    this.kills = carry?.kills ?? 0;
    this.lives = carry?.lives ?? 3;
    this.cash = carry?.cash ?? 0;
    this.upgrades = carry ? { ...carry.upgrades } : { ...NO_UPGRADES };
    this.player = {
      x: this.map.spawn.x,
      y: this.map.spawn.y,
      angle: 0,
      hp: maxHpFor(this.upgrades),
      weapon: carry?.weapon ?? 'pistol',
      ammo: carry
        ? { ...carry.ammo, flamer: carry.ammo.flamer ?? 0, crowbar: Infinity }
        : { crowbar: Infinity, pistol: Infinity, shotgun: 0, smg: 0, flamer: 0 },
      owned: carry ? [...carry.owned] : [...STARTING_WEAPONS],
      cooldown: 0,
      hurt: 0,
      step: 0,
      grenades: carry?.grenades ?? 2,
      grabbed: 0,
      // Do novej úrovne pár nájdených batérií navyše.
      battery: carry ? Math.min(100, (carry.battery ?? 100) + (mod ? 0 : 30)) : 100,
      light: true,
      focus: 0,
      focusCooldown: 0,
      sneaking: false,
      stepNoise: 0,
    };
    for (const w of STARTING_WEAPONS) if (!this.player.owned.includes(w)) this.player.owned.push(w);
    // Zásoby položené v úsekoch.
    for (const room of this.map.rooms)
      for (const item of room.loot)
        this.pickups.push({
          id: this.nextId++,
          kind: item.kind,
          value: item.kind === 'cash' ? 20 + this.level * 5 : undefined,
          x: item.x,
          y: item.y,
          age: 0,
          permanent: true,
        });
    this.flow.update(this.player.x, this.player.y);
    this.surprise = createRng(seed ^ 0x5eed ^ Math.imul(level, 7919));
    this.planLurkers();
    this.planOutage();
    this.planSurvivor();
    this.planGraves(createRng(seed ^ 0xd16 ^ Math.imul(level, 104729)));
  }

  /** Bod pred oknom preživšieho (v úseku). */
  get survivorFront(): Vec | null {
    const sv = this.survivor;
    return sv ? { x: sv.x + sv.dirX * TILE, y: sv.y + sv.dirY * TILE } : null;
  }

  /**
   * Preživší v okne: na 1. úrovni vždy (a skutočný), potom v asi 70 % úrovní;
   * od 2. úrovne je to v 40 % prípadov pasca. Okno je v stene tichého úseku pri ceste.
   */
  private planSurvivor(): void {
    if (this.level > 1 && this.surprise() >= 0.7) return;
    const trap = this.level > 1 && this.surprise() < 0.4;
    const taken = new Set([...this.lurkers.map((l) => l.room), this.outage?.room]);
    // Najprv úseky bez iného prekvapenia (v náhodnom poradí), potom ostatné tiché.
    const quiet = shuffle(this.quietRooms(), this.surprise);
    const order = [
      ...quiet.filter((r) => !taken.has(r.index)),
      ...quiet.filter((r) => taken.has(r.index)),
    ];
    for (const room of order) {
      this.survivor = this.windowIn(room, trap);
      if (this.survivor) return;
    }
  }

  /** Okno v stene úseku najbližšie k ceste (nie pri bráne ani pri vstupe), inak null. */
  private windowIn(room: Room, trap: boolean): Survivor | null {
    const out = room.doorOut !== null ? this.map.gates[room.doorOut]! : this.map.exit;
    const goal = {
      x: room.entry.x + (out.x - room.entry.x) * 0.55,
      y: room.entry.y + (out.y - room.entry.y) * 0.55,
    };
    const gateTiles = this.map.gates.flatMap((g) => g.tiles);
    const w = this.map.width;
    let best: Survivor | null = null;
    let bestD = Infinity;
    const consider = (wx: number, wy: number, dx: number, dy: number) => {
      if (tileAt(this.map, wx, wy) !== Tile.Building) return;
      const ix = wx + dx;
      const iy = wy + dy;
      if (isSolid(this.map, ix, iy) || tileAt(this.map, ix, iy) === Tile.Track) return;
      if (gateTiles.some((g) => Math.abs((g % w) - wx) + Math.abs(Math.floor(g / w) - wy) < 4))
        return;
      const x = (wx + 0.5) * TILE;
      const y = (wy + 0.5) * TILE;
      if (Math.hypot(x - room.entry.x, y - room.entry.y) < TILE * 4) return;
      const d = Math.hypot(x - goal.x, y - goal.y);
      if (d >= bestD) return;
      bestD = d;
      best = { room: room.index, x, y, dirX: dx, dirY: dy, trap, phase: 'waiting', t: 0 };
    };
    for (let x = room.x0; x <= room.x1; x++) {
      consider(x, room.y0 - 1, 0, 1);
      consider(x, room.y1 + 1, 0, -1);
    }
    for (let y = room.y0; y <= room.y1; y++) {
      consider(room.x0 - 1, y, 1, 0);
      consider(room.x1 + 1, y, -1, 0);
    }
    return best;
  }

  /** Výpadok prúdu: na 2. úrovni vždy, potom v zhruba 60 % úrovní, v tichom úseku. */
  private planOutage(): void {
    if (this.level < 2 || (this.level !== 2 && this.surprise() >= 0.6)) return;
    const taken = new Set(this.lurkers.map((l) => l.room));
    const rooms = this.quietRooms().filter((r) => !taken.has(r.index));
    if (rooms.length === 0) return;
    const room = rooms[Math.floor(this.surprise() * rooms.length)]!;
    this.outage = { room: room.index, phase: 'armed', t: 0 };
  }

  /** Sila lámp 0–1 (pri výpadku blikajú, potom zhasnú). */
  get lampsPower(): number {
    if (this.mod === 'dark') return 0;
    const o = this.outage;
    if (!o || o.phase === 'armed' || o.phase === 'done') return 1;
    if (o.phase === 'flicker') return Math.sin(o.t * 37) + Math.sin(o.t * 13) > 0.3 ? 1 : 0;
    return 0;
  }

  /** Úseky bez udalosti (pokoj, túlavé zombie) — miesto pre prekvapenia. */
  private quietRooms(): Room[] {
    return this.map.rooms.filter((r) => r.encounter === 'calm' || r.encounter === 'roam');
  }

  /** Voľné políčko najbližšie k bodu (svet) vo vnútri úseku, ďalej od vstupu. */
  private freeSpotNear(
    room: Room,
    x: number,
    y: number,
    minFromEntry: number,
    tracks = true,
  ): Vec | null {
    let best: Vec | null = null;
    let bestD = Infinity;
    for (let ty = room.y0 + 1; ty <= room.y1 - 1; ty++)
      for (let tx = room.x0 + 1; tx <= room.x1 - 1; tx++) {
        if (isSolid(this.map, tx, ty)) continue;
        if (!tracks && tileAt(this.map, tx, ty) === Tile.Track) continue;
        const at = { x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE };
        if (Math.hypot(at.x - room.entry.x, at.y - room.entry.y) < minFromEntry) continue;
        const d = Math.hypot(at.x - x, at.y - y);
        if (d < bestD) {
          bestD = d;
          best = at;
        }
      }
    return best;
  }

  /** Falošní mŕtvi: 1 (od 4. úrovne 2) v tichých úsekoch, kúsok vedľa cesty k bráne von. */
  private planLurkers(): void {
    const rooms = shuffle(this.quietRooms(), this.surprise);
    const count = Math.min(rooms.length, this.level >= 4 ? 2 : 1);
    for (const room of rooms.slice(0, count)) {
      const out = room.doorOut !== null ? this.map.gates[room.doorOut]! : this.map.exit;
      const t = 0.45 + this.surprise() * 0.2;
      const side = (this.surprise() < 0.5 ? -1 : 1) * TILE * 1.2;
      const dx = out.x - room.entry.x;
      const dy = out.y - room.entry.y;
      const len = Math.hypot(dx, dy) || 1;
      const at = this.freeSpotNear(
        room,
        room.entry.x + dx * t + (-dy / len) * side,
        room.entry.y + dy * t + (dx / len) * side,
        TILE * 4,
      );
      if (!at) continue;
      const kind: ZombieKind = this.level >= 3 && this.surprise() < 0.4 ? 'runner' : 'walker';
      this.lurkers.push({ room: room.index, x: at.x, y: at.y, kind, done: false });
    }
  }

  /**
   * Hroby pri ceste: jeden, od 4. úrovne dva, v tichých úsekoch bez falošných mŕtvych a výpadku.
   * Vlastná náhoda, aby ostatné prekvapenia ostali, kde boli.
   */
  private planGraves(rng: () => number): void {
    const taken = new Set([...this.lurkers.map((l) => l.room), this.outage?.room]);
    const quiet = shuffle(this.quietRooms(), rng);
    const order = [
      ...quiet.filter((r) => !taken.has(r.index)),
      ...quiet.filter((r) => taken.has(r.index)),
    ];
    const size = 2 + (this.level >= 3 ? 1 : 0) + (this.level >= 7 ? 1 : 0);
    const count = this.level >= 4 ? 2 : 1;
    for (const room of order) {
      // Úsek zo samých koľajníc hrob nemá, skúsi sa ďalší.
      if (this.graves.length >= count) return;
      const out = room.doorOut !== null ? this.map.gates[room.doorOut]! : this.map.exit;
      const t = 0.4 + rng() * 0.25;
      const turn = rng() * Math.PI * 2;
      const spots: Vec[] = [];
      for (let i = 0; i < size; i++) {
        const a = turn + (i / (size - 1)) * Math.PI * 2;
        const far = i === 0 ? 0 : 30;
        const at = this.freeSpotNear(
          room,
          room.entry.x + (out.x - room.entry.x) * t + Math.cos(a) * far,
          room.entry.y + (out.y - room.entry.y) * t + Math.sin(a) * far,
          TILE * 4,
          false,
        );
        if (at && !spots.some((s) => Math.hypot(s.x - at.x, s.y - at.y) < TILE)) spots.push(at);
      }
      if (spots.length) this.graves.push({ room: room.index, spots, done: false });
    }
  }

  /** Hráč prišiel k hrobu: zem sa pohne a zombie začnú jedna po druhej liezť von. */
  private updateGraves(): void {
    const p = this.player;
    for (const grave of this.graves) {
      const [first] = grave.spots;
      if (grave.done || grave.room !== this.room || !first) continue;
      if (Math.hypot(first.x - p.x, first.y - p.y) > GRAVE_REACH) continue;
      grave.done = true;
      grave.spots.forEach((at, i) => {
        const z = this.spawnZombie('walker', at.x, at.y, grave.room);
        z.state = 'digging';
        z.stateTime = DIG_TIME + i * DIG_DELAY;
        z.stiff = true;
        z.angle = Math.atan2(p.y - at.y, p.x - at.x);
      });
      this.events.push({ type: 'dig', x: first.x, y: first.y });
    }
  }

  /** Stav na prenesenie do ďalšej úrovne (+1 život za dokončenie). */
  carry(): Carry {
    const p = this.player;
    return {
      weapon: p.weapon,
      ammo: { ...p.ammo },
      owned: [...p.owned],
      score: this.score,
      kills: this.kills,
      lives: this.lives + 1,
      cash: this.cash,
      grenades: p.grenades,
      upgrades: { ...this.upgrades },
      battery: p.battery,
    };
  }

  takeEvents(): GameEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }

  get currentRoom(): Room {
    return this.map.rooms[this.room]!;
  }

  update(dt: number, input: Input): void {
    if (this.over || this.complete) return;
    this.time += dt;
    if (this.respawn > 0) {
      this.respawn -= dt;
      if (this.respawn <= 0) this.returnToCheckpoint();
      return;
    }
    this.hash.rebuild(this.zombies);
    this.updatePlayer(dt, input);
    this.updateRoom();
    this.updateOutage(dt);
    this.flowTimer -= dt;
    if (this.flowTimer <= 0) {
      this.flowTimer = 0.2;
      this.flow.update(this.player.x, this.player.y);
    }
    this.updateHorde(dt);
    this.updateAlarms(dt);
    this.updateSurvivor(dt);
    this.updateGraves();
    this.updateZombies(dt);
    this.updateSpits(dt);
    this.updateGrenades(dt);
    this.updatePickups(dt);
    // Cieľ: heliport.
    const exit = this.map.exit;
    if (
      this.room === this.map.rooms.length - 1 &&
      Math.hypot(this.player.x - exit.x, this.player.y - exit.y) < 26
    ) {
      this.complete = true;
      this.events.push({
        type: 'levelComplete',
        level: this.level,
        final: this.level === FINAL_LEVEL,
      });
    }
  }

  // --- Hráč ---

  private updatePlayer(dt: number, input: Input): void {
    const p = this.player;
    let mx = input.moveX;
    let my = input.moveY;
    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    p.sneaking = !!input.sneak;
    const moving = len > 0.05;
    if (moving) p.step += dt * (p.sneaking ? 6 : 10) * Math.min(1, len);
    p.grabbed = Math.max(0, p.grabbed - dt);
    const speed =
      PLAYER_SPEED *
      speedFactor(this.upgrades) *
      (p.grabbed > 0 ? 0.35 : 1) *
      (p.sneaking ? 0.5 : 1);
    moveCircle(this.map, p, PLAYER_RADIUS, mx * speed * dt, my * speed * dt);
    // Kroky: kto sa neplíži, toho počuť (aj cez steny).
    p.stepNoise -= dt;
    if (moving && !p.sneaking && p.stepNoise <= 0) {
      p.stepNoise = 0.4;
      this.noise(p.x, p.y, STEP_NOISE, false);
    }
    this.updateFlashlight(dt, input);
    if (input.aim !== null) p.angle = input.aim;
    p.hurt = Math.max(0, p.hurt - dt);

    if (input.selectWeapon !== null) {
      const id = WEAPON_ORDER[input.selectWeapon];
      if (id && p.owned.includes(id)) p.weapon = id;
    }
    if (input.switchWeapon !== null && p.owned.length > 1) {
      // Prázdne zbrane sa preskočia, inak by sa k ďalším nedalo dostať.
      const loaded = p.owned.filter((id) => id === p.weapon || p.ammo[id] > 0);
      const i = loaded.indexOf(p.weapon);
      p.weapon = loaded[(i + input.switchWeapon + loaded.length) % loaded.length]!;
    }
    // Prázdna zbraň: späť na pištoľ.
    if (p.ammo[p.weapon] <= 0) p.weapon = 'pistol';

    p.cooldown = Math.max(0, p.cooldown - dt);
    if (input.firing && p.cooldown === 0) {
      if (p.weapon === 'crowbar') this.swing();
      else this.fire();
    }
    if (input.throwGrenade && p.grenades > 0) this.throwGrenade(input.throwDistance ?? 90);
  }

  private throwGrenade(distance: number): void {
    const p = this.player;
    p.grenades--;
    // Rýchlosť tak, aby granát s trením doletel približne na zadanú vzdialenosť.
    const d = Math.max(30, Math.min(150, distance));
    const v = d * 3;
    this.grenades.push({
      x: p.x + Math.cos(p.angle) * 6,
      y: p.y + Math.sin(p.angle) * 6,
      vx: Math.cos(p.angle) * v,
      vy: Math.sin(p.angle) * v,
      fuse: 1.1,
    });
    this.events.push({ type: 'throw', x: p.x, y: p.y });
  }

  private updateGrenades(dt: number): void {
    for (const g of this.grenades) {
      g.fuse -= dt;
      const f = Math.exp(-3 * dt);
      g.vx *= f;
      g.vy *= f;
      // Odraz od pevných prekážok (po osiach).
      const nx = g.x + g.vx * dt;
      if (isSolid(this.map, Math.floor(nx / TILE), Math.floor(g.y / TILE))) g.vx *= -0.5;
      else g.x = nx;
      const ny = g.y + g.vy * dt;
      if (isSolid(this.map, Math.floor(g.x / TILE), Math.floor(ny / TILE))) g.vy *= -0.5;
      else g.y = ny;
    }
    for (const g of this.grenades.filter((g) => g.fuse <= 0)) this.explode(g.x, g.y, 'grenade');
    this.grenades = this.grenades.filter((g) => g.fuse > 0);
    // Reťaz sudov: výbuchy s malým oneskorením.
    for (const b of this.pendingBlasts) b.t -= dt;
    const due = this.pendingBlasts.filter((b) => b.t <= 0);
    this.pendingBlasts = this.pendingBlasts.filter((b) => b.t > 0);
    for (const b of due) this.explode(b.x, b.y, 'barrel');
  }

  /** Plameňomet: kužeľ ohňa zraní a zapáli zombie, zapáli aj sudy. */
  private flame(): void {
    const p = this.player;
    const def = WEAPONS.flamer;
    const dmg = def.damage * damageFactor(this.upgrades);
    for (const z of this.hash.near(p.x, p.y, def.range + 12, this.nearby)) {
      if (z.hp <= 0) continue;
      const dx = z.x - p.x;
      const dy = z.y - p.y;
      const d = Math.hypot(dx, dy);
      if (d > def.range + ZOMBIES[z.kind].radius) continue;
      let diff = Math.atan2(dy, dx) - p.angle;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      if (Math.abs(diff) > def.spread / 2 || !lineOfSight(this.map, p, z)) continue;
      z.hp -= dmg;
      z.burn = 3;
      z.aware = true;
      if (z.hp <= 0) this.killZombie(z, p.angle);
    }
    // Sudy v plameni.
    for (let k = 1; k <= 4; k++) {
      const x = p.x + Math.cos(p.angle) * k * 14;
      const y = p.y + Math.sin(p.angle) * k * 14;
      const tx = Math.floor(x / TILE);
      const ty = Math.floor(y / TILE);
      if (tileAt(this.map, tx, ty) === Tile.Barrel) this.destroyBarrel(tx, ty, 0.3);
      if (isOpaque(this.map, tx, ty)) break;
    }
    this.events.push({
      type: 'flame',
      x: p.x + Math.cos(p.angle) * 8,
      y: p.y + Math.sin(p.angle) * 8,
      angle: p.angle,
    });
  }

  /** Sud vybuchne (o chvíľu) a zmizne z mapy. */
  private destroyBarrel(tx: number, ty: number, delay = 0.12): void {
    const i = ty * this.map.width + tx;
    if (this.map.tiles[i] !== Tile.Barrel) return;
    this.map.tiles[i] = this.map.variant[i]!;
    this.map.revision++;
    this.events.push({ type: 'barrel', tile: i });
    this.pendingBlasts.push({ x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE, t: delay });
  }

  private fire(): void {
    const p = this.player;
    const weapon = WEAPONS[p.weapon];
    p.cooldown = 1 / weapon.rate;
    if (Number.isFinite(p.ammo[p.weapon])) p.ammo[p.weapon]--;
    if (p.weapon === 'flamer') {
      this.flame();
      this.noise(p.x, p.y, weapon.noise, false);
      return;
    }
    const muzzle = { x: p.x + Math.cos(p.angle) * 7, y: p.y + Math.sin(p.angle) * 7 };
    const hits: Vec[] = [];
    this.maimed.clear();
    for (let i = 0; i < weapon.pellets; i++) {
      const angle = p.angle + (this.rng() - 0.5) * weapon.spread;
      hits.push(
        this.hitscan(
          muzzle,
          angle,
          weapon.range,
          weapon.damage * damageFactor(this.upgrades),
          weapon.knockback,
        ),
      );
    }
    this.events.push({
      type: 'shot',
      weapon: p.weapon,
      x: muzzle.x,
      y: muzzle.y,
      angle: p.angle,
      hits,
    });
    // Výstrel počuť: zombie v okolí zbystria, ďalšie prídu pozrieť, čo sa deje.
    this.noise(p.x, p.y, weapon.noise);
  }

  /**
   * Hluk: zombie bližšie ako ~polovica dosahu zbystria a idú po hráčovi, ďalšie v dosahu
   * prídu preskúmať miesto zvuku. Falošných mŕtvych a bossa nepreruší.
   */
  private noise(x: number, y: number, radius: number, visible = true): void {
    if (visible) this.events.push({ type: 'noise', x, y, radius });
    for (const z of this.hash.near(x, y, radius, this.heard)) {
      if (z.aware || z.hp <= 0 || z.kind === 'boss' || z.state === 'lying' || z.state === 'rising')
        continue;
      const d = Math.hypot(z.x - x, z.y - y);
      if (d > radius) continue;
      if (d < radius * 0.45) z.aware = true;
      else {
        z.lure = { x, y };
        z.lureTime = Math.max(z.lureTime, 4);
      }
    }
  }

  /** Pajcer: tichý úder do oblúka pred hráčom (najviac dve zombie). Nič netušiacu zloží naraz. */
  private swing(): void {
    const p = this.player;
    const def = WEAPONS.crowbar;
    p.cooldown = 1 / def.rate;
    const dmg = def.damage * damageFactor(this.upgrades);
    const targets = this.hash
      .near(p.x, p.y, def.range + 12, this.nearby)
      .filter((z) => {
        if (z.hp <= 0) return false;
        const dx = z.x - p.x;
        const dy = z.y - p.y;
        if (Math.hypot(dx, dy) > def.range + ZOMBIES[z.kind].radius) return false;
        let diff = Math.atan2(dy, dx) - p.angle;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        return Math.abs(diff) <= def.spread / 2 && lineOfSight(this.map, p, z);
      })
      .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))
      .slice(0, 2);
    for (const z of targets) {
      const unaware = !z.aware || z.state === 'lying';
      const angle = Math.atan2(z.y - p.y, z.x - p.x);
      if (unaware && z.kind !== 'boss' && z.kind !== 'brute') {
        // Tiché zneškodnenie zozadu / v tme.
        z.hp = 0;
        this.score += 15 * this.level;
        this.events.push({ type: 'takedown', x: z.x, y: z.y });
      } else z.hp -= unaware ? dmg * 3 : dmg;
      z.stagger = 0.25;
      z.aware = true;
      const resist = z.kind === 'boss' ? 0.08 : z.kind === 'brute' ? 0.4 : 1;
      z.vx += Math.cos(angle) * def.knockback * 20 * resist;
      z.vy += Math.sin(angle) * def.knockback * 20 * resist;
      if (z.hp <= 0) this.killZombie(z, angle);
      else this.events.push({ type: 'hit', id: z.id, x: z.x, y: z.y, angle, kind: z.kind });
    }
    this.events.push({
      type: 'swing',
      x: p.x + Math.cos(p.angle) * 8,
      y: p.y + Math.sin(p.angle) * 8,
      angle: p.angle,
      hit: targets.length > 0,
    });
    this.noise(p.x, p.y, def.noise, false);
  }

  /** Baterka: zapnutie, spotreba batérie, sústredený lúč. */
  private updateFlashlight(dt: number, input: Input): void {
    const p = this.player;
    if (input.toggleLight) {
      p.light = !p.light;
      this.events.push({ type: 'light', on: p.light });
    }
    if (p.light && p.battery > 0) {
      const before = p.battery;
      const drain = BATTERY_DRAIN * (1 - this.upgrades.flashlight * 0.1);
      p.battery = Math.max(0, p.battery - drain * dt);
      if (before >= BATTERY_LOW && p.battery < BATTERY_LOW)
        this.events.push({ type: 'batteryLow' });
    }
    p.focus = Math.max(0, p.focus - dt);
    p.focusCooldown = Math.max(0, p.focusCooldown - dt);
    if (input.focus) this.focusBeam();
  }

  /** Sústredený lúč: krátky silný záblesk do úzkeho kužeľa oslepí zombie (boss len nakrátko). */
  private focusBeam(): void {
    const p = this.player;
    if (p.focusCooldown > 0 || p.battery < FOCUS_COST) return;
    if (!p.light) {
      p.light = true;
      this.events.push({ type: 'light', on: true });
    }
    p.battery -= FOCUS_COST;
    p.focus = FOCUS_TIME;
    p.focusCooldown = FOCUS_COOLDOWN;
    const range = FOCUS_RANGE * this.flashlightScale;
    for (const z of this.zombies) {
      if (z.hp <= 0 || z.state === 'lying' || z.state === 'charge' || z.state === 'digging')
        continue;
      const dx = z.x - p.x;
      const dy = z.y - p.y;
      const d = Math.hypot(dx, dy);
      const r = ZOMBIES[z.kind].radius;
      if (d > range + r) continue;
      let diff = Math.atan2(dy, dx) - p.angle;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      if (Math.abs(diff) > FOCUS_SPREAD / 2 + Math.atan2(r, d) || !lineOfSight(this.map, p, z))
        continue;
      z.blind = z.kind === 'boss' ? 0.9 : BLIND_TIME;
      z.aware = true;
      if (z.state === 'rising') z.state = 'normal';
      if (z.kind === 'boss' && z.state === 'windup') {
        z.state = 'normal';
        z.timer = 2;
      }
    }
    this.events.push({ type: 'focus', x: p.x, y: p.y, angle: p.angle });
  }

  /** Sila baterky 0–1 (0 = vypnutá; vybitá ešte slabo žeraví). */
  get flashlightPower(): number {
    const p = this.player;
    if (!p.light) return 0;
    if (p.battery <= 0) return 0.35;
    if (p.battery < BATTERY_LOW) return 0.35 + (0.65 * p.battery) / BATTERY_LOW;
    return 1;
  }

  /**
   * Na akú vzdialenosť si nič netušiaca zombie hráča všimne: svetlo do tváre je vidieť
   * zďaleka, v tme a pri plížení len zblízka.
   */
  private noticeRange(z: Zombie, dist: number): number {
    const p = this.player;
    const sneak = p.sneaking ? 0.6 : 1;
    const power = this.flashlightPower;
    if (power <= 0) return 60 * sneak;
    let diff = Math.atan2(z.y - p.y, z.x - p.x) - p.angle;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    const lit =
      Math.abs(diff) < FLASHLIGHT_SPREAD / 2 &&
      dist < FLASHLIGHT_RANGE * this.flashlightScale * power;
    if (lit) return AWARE_RANGE + 20 * power;
    return (85 + 40 * power) * sneak;
  }

  /** Strela: prvá zombie na lúči do steny. Vráti bod dopadu. */
  private hitscan(from: Vec, angle: number, range: number, damage: number, knockback: number): Vec {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const wall = castRay(this.map, from.x, from.y, dx, dy, range, isSolidForBullets);
    // Zásah suda: o kúsok za bodom dopadu.
    const hx = Math.floor((from.x + dx * (wall + 1)) / TILE);
    const hy = Math.floor((from.y + dy * (wall + 1)) / TILE);
    const barrelHit = wall < range && tileAt(this.map, hx, hy) === Tile.Barrel;
    let best: Zombie | null = null;
    let bestT = wall;
    for (const z of this.hash.near(
      from.x + (dx * wall) / 2,
      from.y + (dy * wall) / 2,
      wall / 2 + 10,
      this.nearby,
    )) {
      if (z.hp <= 0 || this.maimed.has(z)) continue; // už zabitá / zmrzačená iným brokom
      const r = ZOMBIES[z.kind].radius + 1;
      // Priesečník lúča s kruhom.
      const ox = z.x - from.x;
      const oy = z.y - from.y;
      const t = ox * dx + oy * dy;
      if (t < 0 || t > bestT) continue;
      const d2 = ox * ox + oy * oy - t * t;
      if (d2 > r * r) continue;
      best = z;
      bestT = t;
    }
    if (best) {
      best.hp -= damage;
      best.stagger = 0.12;
      best.aware = true;
      // Obri a boss sa takmer neodhodia.
      const resist = best.kind === 'boss' ? 0.08 : best.kind === 'brute' ? 0.4 : 1;
      best.vx += dx * knockback * 20 * resist;
      best.vy += dy * knockback * 20 * resist;
      if (best.kind === 'boss') best.stagger = 0;
      if (best.hp <= 0 && this.dismember(best, angle, knockback)) {
        // Prežila bez nôh — plazí sa ďalej.
      } else if (best.hp <= 0) this.killZombie(best, angle);
      else
        this.events.push({
          type: 'hit',
          id: best.id,
          x: best.x,
          y: best.y,
          angle,
          kind: best.kind,
        });
    } else if (barrelHit) this.destroyBarrel(hx, hy);
    else if (wall < range) this.triggerAlarm(hx, hy);
    return { x: from.x + dx * bestT, y: from.y + dy * bestT };
  }

  /**
   * Silný zásah strelou občas odtrhne chodcovi alebo bežcovi nohy: namiesto smrti sa plazí
   * ďalej (pomaly, so zvyškom života). Brokovnica častejšie.
   */
  private dismember(z: Zombie, angle: number, knockback: number): boolean {
    if (z.crawl || (z.kind !== 'walker' && z.kind !== 'runner') || !z.aware) return false;
    if (this.rng() >= (knockback >= 5 ? 0.3 : 0.12)) return false;
    z.crawl = true;
    z.hp = 1;
    this.maimed.add(z);
    z.stagger = 0.4;
    z.burn = 0;
    this.events.push({ type: 'dismember', id: z.id, x: z.x, y: z.y, angle, kind: z.kind });
    return true;
  }

  private killZombie(z: Zombie, angle: number): void {
    this.zombies = this.zombies.filter((other) => other !== z);
    if (z.lurker !== undefined) this.lurkers[z.lurker]!.done = true;
    this.kills++;
    this.score += ZOMBIES[z.kind].score * this.level;
    this.cash += CASH_PER_KILL[z.kind];
    this.events.push({ type: 'kill', x: z.x, y: z.y, angle, kind: z.kind });
    if (z.kind === 'exploder') this.explode(z.x, z.y);
    const dropChance =
      z.kind === 'brute' || z.kind === 'boss' ? 1 : this.mod === 'scarce' ? 0.035 : 0.07;
    if (this.rng() < dropChance) this.drop(z.x, z.y);
    if (z.kind === 'boss') {
      this.drop(z.x + 10, z.y);
      this.drop(z.x - 10, z.y);
    }
  }

  /** Výbuch nafúknutej zombie: zraní hráča aj ostatné zombie v okolí (aj reťazovo). */
  private explode(x: number, y: number, source: 'zombie' | 'grenade' | 'barrel' = 'zombie'): void {
    this.events.push({ type: 'explode', x, y });
    const p = this.player;
    const radius = source === 'zombie' ? EXPLOSION_RADIUS : 54;
    // Vlastný granát hráča zraní menej.
    const hurt = source === 'grenade' ? 18 : source === 'barrel' ? 35 : 40;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < radius && this.respawn <= 0)
      this.damagePlayer(Math.round(hurt * (1 - d / (radius * 1.3))));
    // Sudy v dosahu vybuchnú tiež (reťaz).
    const r = Math.ceil(radius / TILE);
    const cx = Math.floor(x / TILE);
    const cy = Math.floor(y / TILE);
    for (let ty = cy - r; ty <= cy + r; ty++)
      for (let tx = cx - r; tx <= cx + r; tx++)
        if (
          tileAt(this.map, tx, ty) === Tile.Barrel &&
          Math.hypot((tx + 0.5) * TILE - x, (ty + 0.5) * TILE - y) < radius
        )
          this.destroyBarrel(tx, ty);
        else if (Math.hypot((tx + 0.5) * TILE - x, (ty + 0.5) * TILE - y) < radius)
          this.triggerAlarm(tx, ty);
    const zombieDamage = source === 'zombie' ? 5 : 9;
    for (const z of [...this.zombies]) {
      const dz = Math.hypot(z.x - x, z.y - y);
      if (dz >= radius || z.hp <= 0) continue;
      z.hp -= (z.kind === 'boss' ? zombieDamage * 1.6 : zombieDamage) * damageFactor(this.upgrades);
      z.aware = true;
      z.vx += ((z.x - x) / (dz || 1)) * 120;
      z.vy += ((z.y - y) / (dz || 1)) * 120;
      if (z.hp <= 0) this.killZombie(z, Math.atan2(z.y - y, z.x - x));
    }
    this.noise(x, y, BLAST_NOISE, false);
  }

  private damagePlayer(amount: number): void {
    const p = this.player;
    if (amount <= 0 || this.over || this.respawn > 0) return;
    p.hp -= amount;
    p.hurt = 0.35;
    this.events.push({ type: 'hurt', x: p.x, y: p.y });
    if (p.hp <= 0) {
      p.hp = 0;
      this.die();
    }
  }

  private drop(x: number, y: number): void {
    const p = this.player;
    const missing = WEAPON_ORDER.find((w) => !p.owned.includes(w));
    const kind: Pickup['kind'] =
      missing && this.rng() < 0.35
        ? 'weapon'
        : p.hp < this.maxHp * 0.6 && this.rng() < 0.4
          ? 'health'
          : p.battery < 40 && this.rng() < 0.5
            ? 'battery'
            : 'ammo';
    this.pickups.push({
      id: this.nextId++,
      kind,
      weapon: kind === 'weapon' ? missing : undefined,
      x,
      y,
      age: 0,
      permanent: false,
    });
  }

  // --- Úseky: vstup, horda, kontrolný bod ---

  private updateRoom(): void {
    const { map, player } = this;
    const tx = Math.floor(player.x / TILE);
    const ty = Math.floor(player.y / TILE);
    const index = map.roomOf[ty * map.width + tx] ?? -1;
    if (index < 0 || index === this.room) return;
    const room = map.rooms[index]!;
    // Do úseku sa počíta až za bránou (nie na prahu).
    if (tx < room.x0 || tx > room.x1 || ty < room.y0 || ty > room.y1) return;
    this.room = index;
    this.events.push({ type: 'room', room: index });
    if (index > this.checkpoint) this.checkpoint = index;
    this.startRoom(room);
  }

  /** Spustí udalosť úseku (raz): vypustí túlavé zombie, pri horde zavrie bránu za hráčom. */
  private startRoom(room: Room): void {
    if (this.started.has(room.index)) return;
    this.started.add(room.index);
    for (const r of room.roamers) {
      const z = this.spawnZombie(r.kind, r.x, r.y, room.index);
      z.aware = false;
    }
    this.lurkers.forEach((l, i) => {
      if (l.room !== room.index || l.done) return;
      const z = this.spawnZombie(l.kind, l.x, l.y, room.index);
      z.aware = false;
      z.state = 'lying';
      z.lurker = i;
      z.timer = 1.5 + this.surprise() * 2;
    });
    if (
      (room.encounter === 'horde' || room.encounter === 'boss') &&
      !this.cleared.has(room.index)
    ) {
      if (room.doorIn !== null) this.setGate(room.doorIn, false);
      const comp: Record<ZombieKind, number> =
        room.encounter === 'boss'
          ? {
              walker: 4 + hordeLevel(this.level),
              runner: 2,
              brute: 0,
              exploder: 1,
              spitter: 0,
              boss: 0,
            }
          : this.mutate(hordeComposition(this.level));
      this.fillHorde(comp);
      if (room.encounter === 'boss') {
        const at = this.bossPoint(room) ?? {
          x: (room.x0 + room.x1) * 8,
          y: (room.y0 + room.y1) * 8,
        };
        this.spawnZombie('boss', at.x, at.y, room.index).aware = true;
        this.events.push({ type: 'boss', room: room.index });
      }
      this.hordeRoom = room.index;
      this.spawnTimer = 1;
      if (room.encounter === 'horde') this.events.push({ type: 'horde', room: room.index });
    }
  }

  /** Mutácia dňa mení zloženie hord: viac bežcov alebo obrov. */
  private mutate(comp: Record<ZombieKind, number>): Record<ZombieKind, number> {
    const out = { ...comp };
    if (this.mod === 'runners') {
      const moved = Math.floor(out.walker * 0.5);
      out.walker -= moved;
      out.runner += moved;
    }
    if (this.mod === 'brutes') {
      out.brute += 2;
      out.walker = Math.max(0, out.walker - 2);
    }
    return out;
  }

  /** Front hordy podľa zloženia, v náhodnom poradí. */
  private fillHorde(comp: Record<ZombieKind, number>): void {
    this.hordeQueue = [];
    for (const kind of ['walker', 'runner', 'brute', 'exploder', 'spitter'] as const)
      for (let i = 0; i < comp[kind]; i++) this.hordeQueue.push(kind);
    this.hordeQueue = shuffle(this.hordeQueue, this.rng);
  }

  /** Výpadok prúdu: spustí sa uprostred úseku, potom blikanie → tma → krik → horda. */
  private updateOutage(dt: number): void {
    const o = this.outage;
    if (!o || o.phase === 'done' || o.phase === 'horde') return;
    const room = this.map.rooms[o.room]!;
    if (o.phase === 'armed') {
      const p = this.player;
      if (this.room !== o.room) return;
      if (Math.hypot(p.x - room.entry.x, p.y - room.entry.y) < TILE * 5) return;
      o.phase = 'flicker';
      o.t = 0;
      this.events.push({ type: 'powerFlicker' });
      return;
    }
    // Kto ešte pred hordou prebehol ďalej, tomu sa svetlo vráti. Horda by sa inak zrodila za ním
    // a prepísala by tú, do ktorej práve vošiel.
    if (this.room !== o.room) {
      if (o.phase === 'dark') this.events.push({ type: 'powerBack' });
      o.phase = 'done';
      return;
    }
    const before = o.t;
    o.t += dt;
    if (o.phase === 'flicker') {
      if (o.t < OUTAGE_FLICKER) return;
      o.phase = 'dark';
      o.t = 0;
      this.events.push({ type: 'blackout' });
      return;
    }
    // Tma: krik z hlbín úseku, potom horda (brány sa zabuchnú).
    if (before < OUTAGE_SCREAM && o.t >= OUTAGE_SCREAM) {
      const at = this.spawnPoint(room) ?? room.entry;
      this.events.push({ type: 'scream', x: at.x, y: at.y });
    }
    if (o.t < OUTAGE_HORDE) return;
    // Na prahu brány sa počká: zabuchla by sa v hráčovi alebo za ním.
    const tx = Math.floor(this.player.x / TILE);
    const ty = Math.floor(this.player.y / TILE);
    if (tx < room.x0 || tx > room.x1 || ty < room.y0 || ty > room.y1) return;
    o.phase = 'horde';
    if (room.doorIn !== null) this.setGate(room.doorIn, false);
    if (room.doorOut !== null) this.setGate(room.doorOut, false);
    const full = this.mutate(hordeComposition(this.level));
    const comp = { ...full };
    for (const kind of Object.keys(comp) as ZombieKind[]) comp[kind] = Math.floor(full[kind] * 0.6);
    comp.walker = Math.max(4, comp.walker);
    this.fillHorde(comp);
    this.hordeRoom = o.room;
    this.spawnTimer = 0.6;
    this.events.push({ type: 'horde', room: o.room });
  }

  private setGate(id: number, open: boolean): void {
    if (this.map.gates[id]?.open === open) return;
    setGate(this.map, id, open);
    this.events.push({ type: 'gate', gate: id, open });
  }

  private updateHorde(dt: number): void {
    if (this.hordeRoom < 0) return;
    const room = this.map.rooms[this.hordeRoom]!;
    if (this.hordeQueue.length > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnTimer = Math.max(0.25, 0.8 - this.level * 0.05);
        const kind = this.hordeQueue.pop()!;
        const at = this.spawnPoint(room);
        if (at) this.spawnZombie(kind, at.x, at.y, room.index).aware = true;
        else this.hordeQueue.push(kind);
      }
      return;
    }
    if (this.zombies.some((z) => z.room === room.index && z.state !== 'lying')) return;
    // Úsek vyčistený: brány sa otvoria a v strede zostane odmena.
    this.cleared.add(room.index);
    this.hordeRoom = -1;
    if (this.outage?.room === room.index && this.outage.phase === 'horde') {
      this.outage.phase = 'done';
      this.events.push({ type: 'powerBack' });
    }
    if (room.doorIn !== null) this.setGate(room.doorIn, true);
    if (room.doorOut !== null) this.setGate(room.doorOut, true);
    const cx = ((room.x0 + room.x1 + 1) / 2) * TILE;
    const cy = ((room.y0 + room.y1 + 1) / 2) * TILE;
    // V strede môže stáť turniket alebo posteľ, odmena patrí vedľa.
    const prize = this.freeSpotNear(room, cx, cy, 0) ?? { x: cx, y: cy };
    this.drop(prize.x, prize.y);
    this.score += 100 * this.level;
    this.events.push({ type: 'cleared', room: room.index });
  }

  /** Miesto zrodu bossa: roh políčok, kam sa zmestí, ďaleko od hráča. */
  private bossPoint(room: Room): Vec | null {
    const spots: Vec[] = [];
    for (let y = room.y0 + 1; y <= room.y1; y++)
      for (let x = room.x0 + 1; x <= room.x1; x++) {
        const at = { x: x * TILE, y: y * TILE };
        if (this.wide.fits(x, y) && Math.hypot(at.x - this.player.x, at.y - this.player.y) >= 90)
          spots.push(at);
      }
    return shuffle(spots, this.rng)[0] ?? null;
  }

  /** Miesto zrodu hordy: voľné políčko v úseku ďaleko od hráča, najlepšie mimo dohľadu. */
  private spawnPoint(room: Room): Vec | null {
    let fallback: Vec | null = null;
    for (let attempt = 0; attempt < 40; attempt++) {
      const tx = room.x0 + Math.floor(this.rng() * (room.x1 - room.x0 + 1));
      const ty = room.y0 + Math.floor(this.rng() * (room.y1 - room.y0 + 1));
      if (isSolid(this.map, tx, ty)) continue;
      const at = { x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE };
      const d = Math.hypot(at.x - this.player.x, at.y - this.player.y);
      if (d < 90) continue;
      // Z uzavretého kúta by sa zombie nedostala von a úsek by sa nedal vyčistiť.
      if (this.flow.dist[ty * this.map.width + tx] === UNREACHABLE) continue;
      fallback ??= at;
      if (!lineOfSight(this.map, this.player, at)) return at;
    }
    return fallback;
  }

  spawnZombie(kind: ZombieKind, x: number, y: number, room = this.room): Zombie {
    const z: Zombie = {
      id: this.nextId++,
      kind,
      x,
      y,
      vx: 0,
      vy: 0,
      hp: ZOMBIES[kind].hp,
      angle: this.rng() * Math.PI * 2,
      cooldown: 0,
      stagger: 0,
      step: this.rng() * 10,
      aware: true,
      room,
      wander: 0,
      maxHp: 0,
      timer: 1 + this.rng() * 2,
      state: 'normal',
      stateTime: 0,
      dirX: 0,
      dirY: 0,
      burn: 0,
      twitch: 0,
      lure: null,
      lureTime: 0,
      blind: 0,
      crawl: false,
      stiff: false,
    };
    if (kind === 'boss') z.hp = ZOMBIES.boss.hp + this.level * 12;
    z.maxHp = z.hp;
    this.zombies.push(z);
    return z;
  }

  // --- Smrť a kontrolný bod ---

  private die(): void {
    this.lives--;
    this.events.push({ type: 'died', lives: this.lives });
    if (this.lives <= 0) {
      this.over = true;
      this.events.push({ type: 'gameover' });
      return;
    }
    this.respawn = RESPAWN_DELAY;
  }

  /** Návrat na začiatok úseku s kontrolným bodom: úsek sa obnoví, zombie v ňom zmiznú. */
  private returnToCheckpoint(): void {
    const room = this.map.rooms[this.checkpoint]!;
    const p = this.player;
    p.hp = this.maxHp;
    p.hurt = 1;
    p.battery = Math.max(p.battery, 25);
    p.x = room.entry.x;
    p.y = room.entry.y;
    this.score = Math.floor(this.score * 0.85);
    // Zombie z tohto a ďalších úsekov preč; úsek začne odznova.
    this.zombies = this.zombies.filter((z) => z.room < this.checkpoint);
    for (const r of this.map.rooms)
      if (r.index >= this.checkpoint) {
        this.started.delete(r.index);
        if (!this.cleared.has(r.index) && r.encounter === 'horde') {
          if (r.doorIn !== null) this.setGate(r.doorIn, true);
          if (r.doorOut !== null) this.setGate(r.doorOut, false);
        }
      }
    // Výpadok v úseku za kontrolným bodom začne odznova (svetlá späť, brány otvorené).
    const o = this.outage;
    if (o && o.room >= this.checkpoint && o.phase !== 'armed' && o.phase !== 'done') {
      o.phase = 'armed';
      o.t = 0;
      const room = this.map.rooms[o.room]!;
      if (room.doorIn !== null) this.setGate(room.doorIn, true);
      if (room.doorOut !== null) this.setGate(room.doorOut, true);
    }
    for (const alarm of this.alarms) this.events.push({ type: 'alarmEnd', tile: alarm.tile });
    this.alarms = [];
    this.ambush.left = 0;
    this.hordeQueue = [];
    this.hordeRoom = -1;
    this.spits = [];
    this.grenades = [];
    this.pendingBlasts = [];
    this.room = -1;
    this.flow.targetTile = -1;
    this.updateRoom();
    this.events.push({ type: 'respawn' });
  }

  // --- Zombie ---

  private updateZombies(dt: number): void {
    const p = this.player;
    this.groanTimer -= dt;
    for (const z of [...this.zombies]) {
      if (z.hp <= 0) continue;
      if (z.burn > 0) {
        z.burn -= dt;
        z.hp -= 1.4 * dt * damageFactor(this.upgrades);
        if (z.hp <= 0) {
          this.killZombie(z, z.angle);
          continue;
        }
      }
      if (z.state === 'digging') {
        const before = z.stateTime;
        z.stateTime -= dt;
        z.vx = z.vy = 0;
        if (before > DIG_TIME && z.stateTime <= DIG_TIME)
          this.events.push({ type: 'dig', x: z.x, y: z.y });
        if (z.stateTime <= 0) {
          z.state = 'normal';
          // Hráč, ktorý stojí hneď vedľa, má chvíľu ujsť.
          z.cooldown = 0.6;
        }
        continue;
      }
      if (z.state === 'lying' || z.state === 'rising') {
        this.updateLurker(z, dt);
        if (this.respawn > 0 || this.over) return;
        continue;
      }
      const def = ZOMBIES[z.kind];
      if (z.blind > 0) {
        // Oslepená: potáca sa na mieste, neútočí.
        z.blind -= dt;
        z.vx *= Math.exp(-10 * dt);
        z.vy *= Math.exp(-10 * dt);
        moveCircle(this.map, z, def.radius, z.vx * dt, z.vy * dt);
        z.cooldown = Math.max(z.cooldown, 0.3);
        continue;
      }
      const toX = p.x - z.x;
      const toY = p.y - z.y;
      const dist = Math.hypot(toX, toY) || 0.001;
      const sees = dist < 220 && lineOfSight(this.map, z, p);
      if (!z.aware && sees && dist < this.noticeRange(z, dist)) z.aware = true;
      let ax = 0;
      let ay = 0;
      let speed = def.speed * (z.stiff ? STIFF_SPEED : 1);
      z.timer -= dt;

      if (z.kind === 'boss' && z.state !== 'normal') {
        // Boss: nádych → rozbeh rovno za hráčom → omráčenie pri náraze do steny.
        z.stateTime -= dt;
        if (z.state === 'windup') {
          speed = 0;
          z.angle = Math.atan2(toY, toX);
          z.dirX = toX / dist;
          z.dirY = toY / dist;
          if (z.stateTime <= 0) {
            z.state = 'charge';
            z.stateTime = 0.9;
          }
        } else if (z.state === 'charge') {
          const before = { x: z.x, y: z.y };
          moveCircle(this.map, z, def.radius, z.dirX * 160 * dt, z.dirY * 160 * dt);
          const moved = Math.hypot(z.x - before.x, z.y - before.y);
          if (dist < def.radius + PLAYER_RADIUS + 4 && p.hurt === 0) this.damagePlayer(def.damage);
          if (moved < 160 * dt * 0.3) {
            z.state = 'stunned';
            z.stateTime = 1.4;
            this.events.push({ type: 'bossStun', x: z.x, y: z.y });
          } else if (z.stateTime <= 0) {
            z.state = 'normal';
            z.timer = 3;
          }
          z.step += dt * 6;
          continue;
        } else if (z.stateTime <= 0) {
          z.state = 'normal';
          z.timer = 2.5;
        } else speed = 0;
      }

      // Alarm auta: zombie ide za zvukom, kým nemá hráča priamo pred sebou.
      z.lureTime = Math.max(0, z.lureTime - dt);
      const lure = z.lureTime > 0 && !(sees && dist < 80) ? z.lure : null;
      if (lure && speed > 0) {
        const lx = lure.x - z.x;
        const ly = lure.y - z.y;
        const ld = Math.hypot(lx, ly) || 1;
        // Pri aute postáva a búcha doň.
        if (ld > 16) {
          ax = lx / ld;
          ay = ly / ld;
        } else speed *= 0.15;
        z.angle = Math.atan2(ly, lx);
      } else if (z.aware && speed > 0) {
        // Blízko a na dohľad: rovno k hráčovi, inak po mape vzdialeností.
        let dir: Vec | null =
          dist < 70 && sees && clearWay(this.map, z, p, def.radius * 0.95)
            ? { x: toX / dist, y: toY / dist }
            : (z.kind === 'boss' ? this.wide : this.flow).direction(z.x, z.y);
        if (!dir) dir = { x: toX / dist, y: toY / dist };
        ax = dir.x;
        ay = dir.y;
        z.angle = Math.atan2(sees ? toY : dir.y, sees ? toX : dir.x);
        if (z.kind === 'spitter' && sees && dist < 170) {
          // Pľujúca si drží odstup a krúži okolo hráča.
          const side = z.id % 2 === 0 ? 1 : -1;
          if (dist < 75) {
            ax = -toX / dist;
            ay = -toY / dist;
          } else if (dist < 130) {
            ax = (-toY / dist) * side;
            ay = (toX / dist) * side;
            speed *= 0.6;
          }
          if (z.timer <= 0) {
            z.timer = 2.2;
            // Mieri na hráča s malým rozptylom — dá sa uhnúť.
            const a = Math.atan2(p.y - z.y, p.x - z.x) + (this.rng() - 0.5) * 0.15;
            this.spits.push({
              x: z.x,
              y: z.y,
              vx: Math.cos(a) * SPIT_SPEED,
              vy: Math.sin(a) * SPIT_SPEED,
              life: 2.5,
            });
            this.events.push({ type: 'spit', x: z.x, y: z.y });
          }
        }
        if (z.kind === 'boss' && z.state === 'normal' && sees && dist < 190 && z.timer <= 0) {
          z.state = 'windup';
          z.stateTime = 0.7;
          this.events.push({ type: 'bossWindup', x: z.x, y: z.y });
        }
      } else if (!z.aware) {
        // Túlanie: pomaly jedným smerom, občas zmena.
        z.wander -= dt;
        if (z.wander <= 0) {
          z.wander = 1.5 + this.rng() * 3;
          z.angle = this.rng() < 0.3 ? z.angle : this.rng() * Math.PI * 2;
        }
        ax = Math.cos(z.angle);
        ay = Math.sin(z.angle);
        speed *= 0.35;
      }
      // Oddeľovanie od ostatných (horda sa rozprestrie).
      for (const o of this.hash.near(z.x, z.y, 18, this.nearby)) {
        if (o === z) continue;
        const ox = z.x - o.x;
        const oy = z.y - o.y;
        const d = Math.hypot(ox, oy);
        const min = def.radius + ZOMBIES[o.kind].radius;
        if (d > 0 && d < min) {
          ax += (ox / d) * (min - d) * 0.25;
          ay += (oy / d) * (min - d) * 0.25;
        }
      }
      if (z.crawl) speed *= 0.35;
      if (z.stagger > 0) speed *= 0.2;
      z.stagger = Math.max(0, z.stagger - dt);
      z.vx *= Math.exp(-10 * dt);
      z.vy *= Math.exp(-10 * dt);
      moveCircle(this.map, z, def.radius, (ax * speed + z.vx) * dt, (ay * speed + z.vy) * dt);
      z.step += dt * speed * 0.25;

      // Útok: nafúknutá pri hráčovi vybuchne, ostatné udierajú.
      z.cooldown = Math.max(0, z.cooldown - dt);
      const reach = def.radius + PLAYER_RADIUS + 2;
      if (z.kind === 'exploder' && dist < reach + 4 && this.respawn <= 0) {
        this.killZombie(z, Math.atan2(toY, toX));
        if (this.respawn > 0 || this.over) return;
        continue;
      }
      if (dist < reach && z.cooldown === 0 && this.respawn <= 0) {
        z.cooldown = 0.8;
        z.aware = true;
        if (p.hurt === 0) {
          this.damagePlayer(z.crawl ? Math.ceil(def.damage * 0.6) : def.damage);
          if (this.respawn > 0 || this.over) return;
        }
      }
      if (this.groanTimer <= 0 && dist < 220 && this.rng() < 0.05) {
        this.groanTimer = 1.2 + this.rng() * 2;
        this.events.push({ type: 'groan', x: z.x, y: z.y, kind: z.kind });
      }
    }
  }

  /**
   * Falošný mŕtvy: leží a občas sa šklbne (varovanie). Keď ho hráč obíde a otočí sa
   * k nemu chrbtom (alebo stúpi úplne k nemu), vstane a schmatne ho zozadu.
   */
  private updateLurker(z: Zombie, dt: number): void {
    const p = this.player;
    const dx = p.x - z.x;
    const dy = p.y - z.y;
    const dist = Math.hypot(dx, dy);
    z.vx = 0;
    z.vy = 0;
    z.twitch = Math.max(0, z.twitch - dt);
    z.stateTime -= dt;
    if (z.state === 'lying') {
      z.timer -= dt;
      if (z.timer <= 0) {
        z.timer = 2 + this.surprise() * 2.5;
        if (dist < 150) {
          z.twitch = 0.3;
          this.events.push({ type: 'twitch', x: z.x, y: z.y });
        }
      }
      // Hráč je chrbtom: zombie je za smerom, kam mieri.
      const behind = Math.cos(Math.atan2(-dy, -dx) - p.angle) < 0.2;
      const hit = z.hp < z.maxHp;
      if (hit || dist < LURKER_CLOSE || (dist < LURKER_REACH && behind)) {
        z.state = 'rising';
        z.stateTime = hit ? 0.2 : LURKER_RISE;
        z.angle = Math.atan2(dy, dx);
        this.lurkers[z.lurker!]!.done = true;
        this.events.push({ type: 'lurkerRise', x: z.x, y: z.y });
      }
      return;
    }
    // Vstáva: na konci schmatne hráča, ak je stále na dosah.
    z.angle = Math.atan2(dy, dx);
    if (z.stateTime > 0) return;
    z.state = 'normal';
    z.aware = true;
    z.cooldown = 0.8;
    const def = ZOMBIES[z.kind];
    if (dist < def.radius + PLAYER_RADIUS + 8 && this.respawn <= 0 && p.hurt === 0) {
      p.grabbed = 0.8;
      this.events.push({ type: 'grab', x: p.x, y: p.y });
      this.damagePlayer(def.damage);
    }
  }

  /**
   * Zásah auta spustí alarm (ak ho auto má a ešte nehúkalo): z okolia pribehnú ďalšie
   * zombie a všetky v dosahu idú k autu — dá sa to použiť ako návnada.
   */
  private triggerAlarm(tx: number, ty: number): void {
    const head = carHead(this.map, tx, ty);
    if (head === null || this.alarmed.has(head) || !carHasAlarm(this.map, head)) return;
    this.alarmed.add(head);
    const hx = head % this.map.width;
    const hy = Math.floor(head / this.map.width);
    const horizontal = (this.map.variant[head]! & 0x10) !== 0;
    const at = {
      x: (hx + (horizontal ? 1 : 0.5)) * TILE,
      y: (hy + (horizontal ? 0.5 : 1)) * TILE,
    };
    this.alarms.push({ tile: head, ...at, t: ALARM_TIME });
    this.events.push({ type: 'alarm', ...at });
    // Mimo hordy pribehnú ďalšie zombie z tmy.
    const room = this.map.rooms[this.room];
    if (this.hordeRoom >= 0 || !room) return;
    const count = 2 + Math.floor(hordeLevel(this.level) / 2);
    for (let i = 0; i < count; i++) {
      const spot = this.spawnPoint(room);
      if (!spot) break;
      const kind: ZombieKind = this.level >= 2 && this.rng() < 0.35 ? 'runner' : 'walker';
      const z = this.spawnZombie(kind, spot.x, spot.y, room.index);
      z.aware = false;
      z.lure = { ...at };
      z.lureTime = 1;
    }
  }

  /** Preživší volá, keď ho hráč počuje; pri okne hodí zásoby alebo spustí pascu. */
  private updateSurvivor(dt: number): void {
    const sv = this.survivor;
    const front = this.survivorFront;
    if (sv && front && (sv.phase === 'waiting' || sv.phase === 'calling')) {
      const p = this.player;
      const d = Math.hypot(p.x - front.x, p.y - front.y);
      const hears = this.room === sv.room && d < SURVIVOR_HEAR && lineOfSight(this.map, front, p);
      sv.t -= dt;
      if (hears && sv.t <= 0) {
        this.events.push({ type: 'survivorCall', x: sv.x, y: sv.y, first: sv.phase === 'waiting' });
        sv.phase = 'calling';
        sv.t = 3.2;
      }
      if (sv.phase === 'calling' && d < SURVIVOR_REACH && this.respawn <= 0) {
        if (sv.trap) {
          sv.phase = 'trap';
          this.ambush = { left: 4 + Math.floor(hordeLevel(this.level) / 2), timer: 0.5 };
          this.events.push({ type: 'survivorTrap', x: sv.x, y: sv.y });
        } else {
          sv.phase = 'gift';
          // Zásoby dopadnú pred okno, k hráčovi.
          const kinds: Pickup['kind'][] = [
            'health',
            this.player.battery < 60 ? 'battery' : 'ammo',
            this.rng() < 0.5 ? 'grenade' : 'cash',
          ];
          kinds.forEach((kind, i) => {
            const side = (i - 1) * 12;
            this.pickups.push({
              id: this.nextId++,
              kind,
              value: kind === 'cash' ? 20 + this.level * 5 : undefined,
              x: front.x + sv.dirX * 10 - sv.dirY * side,
              y: front.y + sv.dirY * 10 + sv.dirX * side,
              age: 0,
              permanent: true,
            });
          });
          this.events.push({ type: 'survivorGift', x: sv.x, y: sv.y });
        }
      }
    }
    // Pasca: zombie sa po jednej vyvaľujú z okna.
    if (sv && front && this.ambush.left > 0) {
      this.ambush.timer -= dt;
      if (this.ambush.timer <= 0) {
        this.ambush.timer = 0.35;
        this.ambush.left--;
        const kind: ZombieKind = this.level >= 2 && this.rng() < 0.4 ? 'runner' : 'walker';
        const z = this.spawnZombie(kind, front.x, front.y, sv.room);
        z.vx = sv.dirX * 90 + (this.rng() - 0.5) * 60;
        z.vy = sv.dirY * 90 + (this.rng() - 0.5) * 60;
      }
    }
  }

  /** Húkajúce alarmy lákajú zombie v dosahu k autu. */
  private updateAlarms(dt: number): void {
    for (const alarm of this.alarms) {
      alarm.t -= dt;
      for (const z of this.hash.near(alarm.x, alarm.y, ALARM_RANGE, this.nearby)) {
        if (z.kind === 'boss' || ['lying', 'rising', 'digging'].includes(z.state)) continue;
        z.lure = { x: alarm.x, y: alarm.y };
        z.lureTime = 0.6;
      }
    }
    for (const alarm of this.alarms.filter((a) => a.t <= 0))
      this.events.push({ type: 'alarmEnd', tile: alarm.tile });
    this.alarms = this.alarms.filter((a) => a.t > 0);
  }

  /** Pľuvance letia rovno, zastaví ich stena alebo hráč. */
  private updateSpits(dt: number): void {
    const p = this.player;
    this.spits = this.spits.filter((s) => {
      s.life -= dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      const tx = Math.floor(s.x / TILE);
      const ty = Math.floor(s.y / TILE);
      if (s.life <= 0 || isOpaque(this.map, tx, ty) || tileAt(this.map, tx, ty) === Tile.Building) {
        this.events.push({ type: 'splash', x: s.x, y: s.y });
        return false;
      }
      if (Math.hypot(s.x - p.x, s.y - p.y) < PLAYER_RADIUS + 3 && this.respawn <= 0) {
        if (p.hurt === 0) this.damagePlayer(12);
        this.events.push({ type: 'splash', x: s.x, y: s.y });
        return false;
      }
      return true;
    });
  }

  // --- Predmety ---

  private updatePickups(dt: number): void {
    const p = this.player;
    for (const item of this.pickups) item.age += dt;
    this.pickups = this.pickups.filter((item) => {
      let kind = item.kind;
      if (!item.permanent && item.age > 30) return false;
      if (Math.hypot(item.x - p.x, item.y - p.y) > 11) return true;
      if (item.kind === 'health') {
        if (p.hp >= this.maxHp) return true; // plné zdravie: nechať na neskôr
        p.hp = Math.min(this.maxHp, p.hp + 35);
      } else if (item.kind === 'cash') {
        this.cash += item.value ?? 20;
      } else if (item.kind === 'battery') {
        if (p.battery >= 100) return true;
        p.battery = Math.min(100, p.battery + BATTERY_PACK);
      } else if (item.kind === 'grenade') {
        if (p.grenades >= MAX_GRENADES) return true;
        p.grenades = Math.min(MAX_GRENADES, p.grenades + 2);
      } else if (item.kind === 'weapon' && item.weapon) {
        if (!p.owned.includes(item.weapon)) p.owned.push(item.weapon);
        p.ammo[item.weapon] += WEAPONS[item.weapon].ammoPack;
        p.weapon = item.weapon;
      } else {
        const guns = p.owned.filter((w) => Number.isFinite(p.ammo[w]));
        for (const w of guns) p.ammo[w] += Math.ceil(WEAPONS[w].ammoPack / 2);
        // Bez kúpenej zbrane by náboje nič nedali.
        if (!guns.length) {
          kind = 'cash';
          this.cash += 20 + this.level * 5;
        }
      }
      this.events.push({ type: 'pickup', kind, weapon: item.weapon });
      return false;
    });
  }

  get maxHp(): number {
    return maxHpFor(this.upgrades);
  }

  /** Dosah baterky (vylepšenie) — násobok pre renderer. */
  get flashlightScale(): number {
    return flashlightFactor(this.upgrades);
  }

  /** Boss v aktívnom úseku (pre ukazovateľ života), inak null. */
  get boss(): Zombie | null {
    return this.zombies.find((z) => z.kind === 'boss') ?? null;
  }

  /** Zombie zostávajúce v aktívnej horde (na scéne + čakajúce), inak null. */
  get hordeRemaining(): number | null {
    if (this.hordeRoom < 0) return null;
    return (
      this.hordeQueue.length +
      this.zombies.filter((z) => z.room === this.hordeRoom && z.state !== 'lying').length
    );
  }

  /** Kam ísť ďalej: otvorená výstupná brána úseku alebo heliport, pri horde posledné dve zombie. */
  get objective(): Vec | null {
    const left = this.hordeRemaining;
    if (left !== null) {
      if (left > 2 || this.hordeQueue.length) return null;
      const p = this.player;
      const way = (z: Vec) => Math.hypot(z.x - p.x, z.y - p.y);
      return (
        this.zombies
          .filter((z) => z.room === this.hordeRoom && z.state !== 'lying')
          .sort((a, b) => way(a) - way(b))[0] ?? null
      );
    }
    const room = this.map.rooms[this.room];
    if (!room) return null;
    if (room.encounter === 'exit') return this.map.exit;
    if (room.doorOut === null) return null;
    const gate = this.map.gates[room.doorOut]!;
    return gate.open ? gate : null;
  }
}

/** Strely zastavia pevné prekážky okrem stromov a lámp (tie sú tenké). */
function isSolidForBullets(map: CityMap, tx: number, ty: number): boolean {
  return isSolid(map, tx, ty) && !isThin(map, tx, ty);
}

function isThin(map: CityMap, tx: number, ty: number): boolean {
  const t = tileAt(map, tx, ty);
  // Cez stromy, lampy a mreže brány sa dá strieľať.
  return t === Tile.Tree || t === Tile.Lamp || t === Tile.Gate;
}
