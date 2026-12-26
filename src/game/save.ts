import type { Carry } from './game';
import { MAX_GRENADES, NO_UPGRADES, UPGRADES, type UpgradeId, type Upgrades } from './shop';
import { STARTING_WEAPONS, WEAPON_ORDER, type WeaponId } from './weapons';

/** Uložený postup: začiatok poslednej úrovne s výbavou. */
export interface SaveData {
  version: 1;
  seed: number;
  level: number;
  carry: Carry;
  savedAt: string;
  /** Uložené v obchode pred touto úrovňou: pokračuje sa nákupom. */
  shop?: boolean;
}

/** Rozumné hranice uložených hodnôt — čo je mimo, sa oreže (ručne upravené / poškodené dáta). */
export const SAVE_LIMITS = {
  /** Nekonečný režim pokračuje za 10. úrovňou; hordy aj tak rastú len po strop. */
  level: 99,
  /** +1 život za každú dokončenú úroveň. */
  lives: 99,
  ammo: 9999,
  /** Skóre, zabitia aj peniaze. */
  counter: 1e9,
} as const;

/** JSON nevie Infinity (pištoľ) — ukladá sa ako null. */
export function serializeSave(save: SaveData): string {
  return JSON.stringify(save, (_, v) => (v === Infinity ? null : v));
}

/** Konečné číslo orezané do <min, max>, inak `fallback`. */
function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;
}

/** Celé číslo orezané do <min, max>, inak `fallback`. */
function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  return Math.floor(clampNumber(value, min, max, fallback));
}

const isWeapon = (value: unknown): value is WeaponId =>
  typeof value === 'string' && (WEAPON_ORDER as readonly string[]).includes(value);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Načíta uložený postup; poškodené alebo neznáme dáta vráti ako null, nezmysly oreže. */
export function parseSave(text: string | null): SaveData | null {
  if (!text) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(raw) || raw.version !== 1 || !isObject(raw.carry)) return null;
  if (typeof raw.seed !== 'number' || !Number.isFinite(raw.seed)) return null;
  const c = raw.carry;
  const ammo = isObject(c.ammo) ? c.ammo : {};
  const upgrades = isObject(c.upgrades) ? c.upgrades : {};

  const owned = [
    ...new Set([...(Array.isArray(c.owned) ? c.owned.filter(isWeapon) : []), ...STARTING_WEAPONS]),
  ];
  const weapon = isWeapon(c.weapon) && owned.includes(c.weapon) ? c.weapon : 'pistol';
  const ammoOf = (id: WeaponId) => clampInt(ammo[id], 0, SAVE_LIMITS.ammo, 0);
  const cleanUpgrades: Upgrades = { ...NO_UPGRADES };
  for (const id of Object.keys(NO_UPGRADES) as UpgradeId[]) {
    cleanUpgrades[id] = clampInt(upgrades[id], 0, UPGRADES[id].max, 0);
  }

  const carry: Carry = {
    weapon,
    ammo: {
      crowbar: Infinity,
      pistol: Infinity,
      shotgun: ammoOf('shotgun'),
      smg: ammoOf('smg'),
      flamer: ammoOf('flamer'),
    },
    owned,
    score: clampNumber(c.score, 0, SAVE_LIMITS.counter, 0),
    kills: clampInt(c.kills, 0, SAVE_LIMITS.counter, 0),
    lives: clampInt(c.lives, 1, SAVE_LIMITS.lives, 3),
    cash: clampNumber(c.cash, 0, SAVE_LIMITS.counter, 0),
    grenades: clampInt(c.grenades, 0, MAX_GRENADES, 2),
    upgrades: cleanUpgrades,
    battery: clampNumber(c.battery, 0, 100, 100),
  };
  return {
    version: 1,
    seed: Math.trunc(raw.seed),
    level: clampInt(raw.level, 1, SAVE_LIMITS.level, 1),
    carry,
    savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : '',
    ...(raw.shop === true && { shop: true }),
  };
}
