import { describe, expect, it } from 'vitest';
import { Game, type Input } from '@/game/game';
import { parseSave, SAVE_LIMITS } from '@/game/save';
import { MAX_GRENADES, UPGRADES } from '@/game/shop';

const save = (patch: Record<string, unknown> = {}, carry: Record<string, unknown> = {}) =>
  parseSave(
    JSON.stringify({
      version: 1,
      seed: 7,
      level: 3,
      savedAt: 'x',
      ...patch,
      carry: {
        weapon: 'pistol',
        ammo: { shotgun: 5, smg: 0, flamer: 0 },
        owned: ['pistol', 'crowbar', 'shotgun'],
        score: 10,
        kills: 2,
        lives: 3,
        cash: 50,
        grenades: 2,
        upgrades: { damage: 1, flashlight: 0, health: 0, speed: 0 },
        battery: 80,
        ...carry,
      },
    }),
  );

describe('načítanie uloženia (validácia)', () => {
  it('platné uloženie prejde bez zmeny', () => {
    const s = save()!;
    expect(s.level).toBe(3);
    expect(s.carry.weapon).toBe('pistol');
    expect(s.carry.ammo.shotgun).toBe(5);
    expect(s.carry.owned).toEqual(['pistol', 'crowbar', 'shotgun']);
    expect(s.carry.upgrades.damage).toBe(1);
    expect(s.carry.battery).toBe(80);
  });

  it('úroveň oreže do rozumného rozsahu, nečíselnú nahradí prvou', () => {
    expect(save({ level: 999 })!.level).toBe(SAVE_LIMITS.level);
    expect(save({ level: -4 })!.level).toBe(1);
    expect(save({ level: 2.7 })!.level).toBe(2);
    expect(save({ level: 'x' })!.level).toBe(1);
  });

  it('neplatná alebo nevlastnená zbraň → pištoľ, neznáme zbrane z vlastníctva zmiznú', () => {
    const bad = save({}, { weapon: 'laser', owned: ['laser', 'smg', 42] })!;
    expect(bad.carry.weapon).toBe('pistol');
    expect(bad.carry.owned).toEqual(['smg', 'pistol', 'crowbar']);
    expect(save({}, { weapon: 'flamer' })!.carry.weapon).toBe('pistol');
    expect(save({}, { owned: 'všetky' })!.carry.owned).toEqual(['pistol', 'crowbar']);
  });

  it('náboje: nečíselné, záporné a obrovské hodnoty sa opravia', () => {
    const s = save({}, { ammo: { shotgun: 'NaN', smg: -5, flamer: 1e12 } })!;
    expect(s.carry.ammo).toEqual({
      crowbar: Infinity,
      pistol: Infinity,
      shotgun: 0,
      smg: 0,
      flamer: SAVE_LIMITS.ammo,
    });
    expect(save({}, { ammo: null })!.carry.ammo.shotgun).toBe(0);
  });

  it('počítadlá, životy, granáty, vylepšenia a baterka sa orežú', () => {
    const s = save(
      {},
      {
        score: -1,
        kills: 'veľa',
        lives: 1e9,
        cash: Number.MAX_VALUE,
        grenades: 500,
        upgrades: { damage: 99, flashlight: -2, speed: 'x', hacked: 7 },
        battery: 400,
      },
    )!;
    expect(s.carry.score).toBe(0);
    expect(s.carry.kills).toBe(0);
    expect(s.carry.lives).toBe(SAVE_LIMITS.lives);
    expect(s.carry.cash).toBe(SAVE_LIMITS.counter);
    expect(s.carry.grenades).toBe(MAX_GRENADES);
    expect(s.carry.upgrades).toEqual({
      damage: UPGRADES.damage.max,
      flashlight: 0,
      health: 0,
      speed: 0,
    });
    expect(s.carry.battery).toBe(100);
    expect(save({}, { lives: 0 })!.carry.lives).toBe(1);
  });

  it('chýbajúce polia dostanú predvolené hodnoty', () => {
    const s = parseSave(JSON.stringify({ version: 1, seed: 1, level: 2, carry: {} }))!;
    expect(s.carry).toMatchObject({
      weapon: 'pistol',
      owned: ['pistol', 'crowbar'],
      lives: 3,
      grenades: 2,
      battery: 100,
      score: 0,
      cash: 0,
    });
    expect(s.savedAt).toBe('');
  });

  it('nepoužiteľné dáta vrátia null', () => {
    expect(parseSave('[]')).toBeNull();
    expect(parseSave('null')).toBeNull();
    expect(parseSave(JSON.stringify({ version: 2, seed: 1, level: 1, carry: {} }))).toBeNull();
    expect(parseSave(JSON.stringify({ version: 1, seed: 'x', level: 1, carry: {} }))).toBeNull();
    expect(parseSave(JSON.stringify({ version: 1, seed: 1, level: 1, carry: [] }))).toBeNull();
  });

  it('uloženie z obchodu sa pozná, staré uloženie ho nemá', () => {
    expect(save({ shop: true })!.shop).toBe(true);
    expect(save()!.shop).toBeUndefined();
    expect(save({ shop: 'áno' })!.shop).toBeUndefined();
  });

  it('z opraveného uloženia sa dá hrať a strieľať', () => {
    const s = save({ level: 999 }, { weapon: 'laser', ammo: { smg: 'x' } })!;
    const game = new Game(s.seed, s.level, s.carry);
    const input: Input = {
      moveX: 0,
      moveY: 0,
      aim: 0,
      firing: true,
      switchWeapon: null,
      selectWeapon: null,
    };
    expect(() => {
      for (let i = 0; i < 30; i++) game.update(1 / 60, input);
    }).not.toThrow();
  });
});
