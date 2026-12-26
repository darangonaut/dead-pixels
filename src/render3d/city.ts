import * as THREE from 'three';
import { cellNoise, Tile, type CityMap } from '@/game/map';
import { addBuilding, MARGIN } from './buildings';
import { addGround, addLitter, AROUND, groundTiles, potted } from './ground';
import { CELL, Kit, LIT, U } from './kit';
import {
  barrelKit,
  bed,
  bulb,
  car,
  crate,
  desk,
  gateKit,
  helipad,
  lampPost,
  pillar,
  tree,
} from './props';
import { Shell } from './shell';
import type { Site } from './site';
import { groundMaterial, wallMaterial } from './surface';

export interface City {
  group: THREE.Group;
  barrels: Map<number, THREE.Mesh>;
  gates: THREE.Mesh[];
  /** Rozsvietené okná; pri výpadku prúdu zhasnú. */
  windows: THREE.MeshBasicMaterial;
  /** Žiarovka každej lampy. */
  bulbs: THREE.Mesh[];
}

/** Postaví celú úroveň. Kreslí sa po kúskoch, aby karta mohla vynechať, čo nie je vidieť. */
export function buildCity(map: CityMap): City {
  const { width, height } = map;
  const group = new THREE.Group();
  const at = (x: number, y: number): Tile =>
    x < 0 || y < 0 || x >= width || y >= height
      ? Tile.Building
      : (map.tiles[y * width + x] as Tile);
  const v = (x: number, y: number) => map.variant[y * width + x]!;
  const site: Site = { map, at, v };
  const barrels = new Map<number, THREE.Mesh>();
  const windows = new THREE.MeshBasicMaterial({ vertexColors: true });
  const barrel = barrelKit().build();

  const ground = groundMaterial(groundTiles(site));
  const walls = wallMaterial();
  const hidden = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    // Tieň vrhá už privrátená strana, inak by baterka svietila na strechu vnútri prekážky.
    shadowSide: THREE.FrontSide,
  });

  const CHUNK = 12;
  for (let cy = -MARGIN; cy < height + MARGIN; cy += CHUNK)
    for (let cx = -MARGIN; cx < width + MARGIN; cx += CHUNK) {
      const plane = new Shell();
      const shell = new Shell();
      const solid = new Kit();
      const lit = new Kit(true);
      const blocker = new Kit();
      for (let y = cy; y < Math.min(height + MARGIN, cy + CHUNK); y++)
        for (let x = cx; x < Math.min(width + MARGIN, cx + CHUNK); x++) {
          const t = at(x, y);
          const X = x * CELL;
          const Z = y * CELL;
          const mx = X + 1;
          const mz = Z + 1;
          if (t === Tile.Building) {
            addBuilding(site, x, y, shell, lit, blocker);
            // Zaoblený roh domu odkryje kúsok zeme pod sebou.
            if (AROUND.some(([i, j]) => at(x + i, y + j) !== Tile.Building))
              addGround(site, x, y, plane, shell);
            continue;
          }
          addGround(site, x, y, plane, shell);
          addLitter(x, y, shell);
          if (t === Tile.Car && !(v(x, y) & 0x20)) car(site, x, y, solid, lit);
          else if (t === Tile.Tree) tree(solid, mx, mz, cellNoise(x, y, 5), potted(site, x, y));
          else if (t === Tile.Lamp) lampPost(solid, mx, mz);
          else if (t === Tile.Crate) crate(site, solid, mx, mz, cellNoise(x, y, 8));
          else if (t === Tile.Pillar) pillar(solid, mx, mz);
          else if (t === Tile.Bed) bed(site, solid, mx, mz, cellNoise(x, y, 9));
          else if (t === Tile.Desk) desk(site, solid, lit, mx, mz);
          else if (t === Tile.Barrel) {
            const mesh = new THREE.Mesh(barrel, LIT);
            mesh.position.set(mx, 0, mz);
            mesh.castShadow = mesh.receiveShadow = true;
            barrels.set(y * width + x, mesh);
            group.add(mesh);
          }
        }
      if (!plane.empty) group.add(plane.mesh(ground, false));
      // Svetlo zastaví `blocker`; tisíce ríms a okien by v tieňoch len stáli čas.
      if (!shell.empty) group.add(shell.mesh(walls, false));
      if (!solid.empty) group.add(solid.mesh());
      if (!lit.empty) group.add(lit.mesh(windows, false));
      if (!blocker.empty) {
        // Neviditeľná prekážka: nízky múrik na juhu má svetlo zastaviť rovnako ako vysoká stena.
        const mesh = blocker.mesh(hidden);
        mesh.receiveShadow = false;
        // Kreslí sa len do tieňov; v obraze by zbytočne prechádzala tisíce bodov.
        mesh.onBeforeShadow = () => mesh.geometry.setDrawRange(0, Infinity);
        mesh.onAfterShadow = () => mesh.geometry.setDrawRange(0, 0);
        mesh.geometry.setDrawRange(0, 0);
        group.add(mesh);
      }
    }
  helipad(map, group);

  const bulbs = map.lamps.map((l) => {
    const mesh = bulb(l.x * U, l.y * U);
    group.add(mesh);
    return mesh;
  });
  const gates = map.gates.map((gate) => {
    const mesh = gateKit(gate.tiles.length * CELL).mesh();
    mesh.position.set(gate.x * U, gate.open ? -2.8 : 0, gate.y * U);
    if (gate.vertical) mesh.rotation.y = Math.PI / 2;
    group.add(mesh);
    return mesh;
  });
  return { group, barrels, gates, windows, bulbs };
}
