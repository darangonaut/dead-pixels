import { describe, expect, it } from 'vitest';
import { UNREACHABLE, FlowField } from '@/game/flowfield';
import { Game, ZOMBIES, type Input } from '@/game/game';
import { generateLevel, isSolid, setGate, TILE, type CityMap } from '@/game/map';
import { createRng, shuffle } from '@/game/rng';

const idle: Input = {
  moveX: 0,
  moveY: 0,
  aim: null,
  firing: false,
  switchWeapon: null,
  selectWeapon: null,
};
const solidAt = (map: CityMap, at: { x: number; y: number }) =>
  isSolid(map, Math.floor(at.x / TILE), Math.floor(at.y / TILE));
const levels = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const seeds = Array.from({ length: 25 }, (_, i) => i + 1);

describe('čo našli skúšobní hráči', () => {
  it('zamiešanie volá náhodu vždy rovnako často, mesto je v každom prehliadači rovnaké', () => {
    let calls = 0;
    const rng = createRng(3);
    const out = shuffle([1, 2, 3, 4, 5, 6], () => (calls++, rng()));
    expect(calls).toBe(5);
    expect([...out].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('kto pri výpadku prebehne ďalej, tomu sa horda v ďalšom úseku neprepíše', () => {
    let checked = 0;
    for (const level of [2, 4, 6, 8])
      for (const seed of seeds) {
        const game = new Game(seed, level);
        const o = game.outage;
        const next = o && game.map.rooms[o.room + 1];
        if (!o || next?.encounter !== 'horde') continue;
        checked++;
        const p = game.player;
        const room = game.map.rooms[o.room]!;
        [p.x, p.y, p.hp] = [room.entry.x, room.entry.y, 1e6];
        game.room = o.room;
        o.phase = 'flicker';
        game.update(1 / 60, idle);
        [p.x, p.y] = [next.entry.x, next.entry.y];
        for (let t = 0; t < 10; t += 1 / 60) game.update(1 / 60, idle);
        expect(o.phase).toBe('done');
        // Horda patrí úseku, kde hráč je: po jej dobití sa brána von otvorí.
        for (let t = 0; t < 40; t += 1 / 60) {
          game.zombies = [];
          p.hp = 1e6;
          game.update(1 / 60, idle);
        }
        expect(game.map.gates[next.doorOut!]!.open).toBe(true);
      }
    expect(checked).toBeGreaterThan(5);
  });

  it('boss sa dostane k stojacemu hráčovi', () => {
    for (const level of [5, 10])
      for (const seed of seeds.slice(0, 8)) {
        const game = new Game(seed, level);
        const room = game.map.rooms.find((r) => r.encounter === 'boss')!;
        const p = game.player;
        [p.x, p.y, p.light] = [room.entry.x, room.entry.y, false];
        game.room = room.index - 1;
        let reached = false;
        for (let t = 0; t < 90 && !reached; t += 1 / 60) {
          p.hp = 1e6;
          game.update(1 / 60, idle);
          game.zombies = game.zombies.filter((z) => z.kind === 'boss');
          const boss = game.boss;
          reached = !!boss && Math.hypot(boss.x - p.x, boss.y - p.y) < ZOMBIES.boss.radius + 8;
        }
        expect(reached, `úroveň ${level}, mesto ${seed}`).toBe(true);
      }
  });

  it('zombie, zásoby ani miesto návratu nie sú v prekážke', () => {
    for (const level of levels)
      for (const seed of seeds) {
        const map = generateLevel(seed, level);
        for (const gate of map.gates) setGate(map, gate.id, true);
        const flow = new FlowField(map);
        flow.update(map.spawn.x, map.spawn.y);
        for (const room of map.rooms) {
          for (const at of [room.entry, ...room.loot, ...room.roamers])
            expect(solidAt(map, at), `úroveň ${level}, mesto ${seed}, ${room.type}`).toBe(false);
          const tile =
            Math.floor(room.entry.y / TILE) * map.width + Math.floor(room.entry.x / TILE);
          expect(flow.dist[tile]).not.toBe(UNREACHABLE);
        }
      }
  });

  it('odmena za hordu sa dá zobrať', () => {
    for (const seed of seeds) {
      const game = new Game(seed, 7);
      game.outage = null;
      for (const room of game.map.rooms.filter((r) => r.encounter === 'horde')) {
        const p = game.player;
        [p.x, p.y, p.hp] = [room.entry.x, room.entry.y, 1e6];
        game.pickups = [];
        for (let t = 0; t < 40 && !game.pickups.length; t += 1 / 60) {
          game.update(1 / 60, idle);
          game.zombies = [];
        }
        expect(game.pickups.length).toBeGreaterThan(0);
        for (const item of game.pickups) expect(solidAt(game.map, item)).toBe(false);
      }
    }
  });

  it('prepínanie zbraní preskočí prázdne', () => {
    const game = new Game(1, 1);
    const p = game.player;
    p.owned = ['pistol', 'crowbar', 'shotgun', 'smg'];
    p.ammo.shotgun = 0;
    p.ammo.smg = 200;
    p.weapon = 'crowbar';
    game.update(1 / 60, { ...idle, switchWeapon: 1 });
    expect(p.weapon).toBe('smg');
    game.update(1 / 60, { ...idle, switchWeapon: 1 });
    expect(p.weapon).toBe('pistol');
  });

  it('náboje bez kúpenej zbrane sa zmenia na peniaze', () => {
    const game = new Game(1, 1);
    const { x, y } = game.player;
    game.pickups = [{ id: 1, kind: 'ammo', x, y, age: 0, permanent: true }];
    game.takeEvents();
    game.update(1 / 60, idle);
    expect(game.cash).toBe(25);
    expect(game.takeEvents()).toContainEqual({ type: 'pickup', kind: 'cash', weapon: undefined });
  });

  it('na posledné dve zombie z hordy ukazuje šípka', () => {
    const game = new Game(1, 2);
    const room = game.map.rooms.find((r) => r.encounter === 'horde')!;
    const p = game.player;
    [p.x, p.y, p.hp] = [room.entry.x, room.entry.y, 1e6];
    game.outage = null;
    game.update(1 / 60, idle);
    expect(game.hordeRemaining).toBeGreaterThan(2);
    expect(game.objective).toBeNull();
    for (let t = 0; t < 40 && game.hordeRemaining! > 1; t += 1 / 60) {
      game.zombies = game.zombies.slice(-1);
      p.hp = 1e6;
      game.update(1 / 60, idle);
    }
    expect(game.hordeRemaining).toBe(1);
    expect(game.objective).toBe(game.zombies[0]);
  });
});
