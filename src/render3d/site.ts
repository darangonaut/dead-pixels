import type { CityMap, Tile } from '@/game/map';

/** Pohľad na mapu pre časti, ktoré stavajú mesto. */
export interface Site {
  map: CityMap;
  /** Políčko; za okrajom mapy je budova. */
  at(x: number, y: number): Tile;
  /** Variant políčka z mapy. */
  v(x: number, y: number): number;
}
