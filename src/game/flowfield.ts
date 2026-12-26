import type { Vec } from './geometry';
import { isSolid, TILE, type CityMap } from './map';

export const UNREACHABLE = 0xffff;

/**
 * Mapa vzdialeností k hráčovi (BFS po políčkach, aj diagonálne). Zombie idú vždy na
 * susedné políčko s menšou hodnotou — jedna mapa stačí pre celú hordu.
 */
export class FlowField {
  readonly dist: Uint16Array;
  private queue: Int32Array;
  targetTile = -1;
  private revision = -1;

  constructor(private readonly map: CityMap) {
    this.dist = new Uint16Array(map.width * map.height);
    this.queue = new Int32Array(map.width * map.height);
  }

  update(x: number, y: number): void {
    const { width, height } = this.map;
    const tx = Math.floor(x / TILE);
    const ty = Math.floor(y / TILE);
    const target = ty * width + tx;
    if (target === this.targetTile && this.map.revision === this.revision) return;
    this.targetTile = target;
    this.revision = this.map.revision;
    this.dist.fill(UNREACHABLE);
    let head = 0;
    let tail = 0;
    this.dist[target] = 0;
    this.queue[tail++] = target;
    while (head < tail) {
      const i = this.queue[head++]!;
      const cx = i % width;
      const cy = (i - cx) / width;
      const d = this.dist[i]! + 1;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (ox === 0 && oy === 0) continue;
          const nx = cx + ox;
          const ny = cy + oy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          if (isSolid(this.map, nx, ny)) continue;
          // Diagonála len ak sa nedá zaseknúť o roh.
          if (
            ox !== 0 &&
            oy !== 0 &&
            (isSolid(this.map, cx + ox, cy) || isSolid(this.map, cx, cy + oy))
          )
            continue;
          const n = ny * width + nx;
          if (this.dist[n]! <= d) continue;
          this.dist[n] = d;
          this.queue[tail++] = n;
        }
      }
    }
  }

  /** Smer (jednotkový vektor) k hráčovi z bodu, alebo null, ak nevedie cesta. */
  direction(x: number, y: number): Vec | null {
    const { width, height } = this.map;
    const cx = Math.floor(x / TILE);
    const cy = Math.floor(y / TILE);
    if (cx < 0 || cy < 0 || cx >= width || cy >= height) return null;
    let best = this.dist[cy * width + cx]!;
    let bx = 0;
    let by = 0;
    for (let oy = -1; oy <= 1; oy++)
      for (let ox = -1; ox <= 1; ox++) {
        const nx = cx + ox;
        const ny = cy + oy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const d = this.dist[ny * width + nx]!;
        // Medzi dvoma rohmi sa neprejde, rovnako ako pri výpočte vzdialeností.
        if (d < best && !isSolid(this.map, nx, cy) && !isSolid(this.map, cx, ny)) {
          best = d;
          bx = ox;
          by = oy;
        }
      }
    if (bx === 0 && by === 0) return null;
    const tx = (cx + bx + 0.5) * TILE - x;
    const ty = (cy + by + 0.5) * TILE - y;
    const len = Math.hypot(tx, ty) || 1;
    return { x: tx / len, y: ty / len };
  }
}

/**
 * Mapa vzdialeností pre bossa: je širší než políčko, preto chodí po rohoch políčok
 * a prejde len tam, kde sú voľné všetky štyri políčka okolo rohu.
 */
export class WideField {
  private readonly dist: Uint16Array;
  private readonly free: Uint8Array;
  private readonly queue: Int32Array;
  private readonly width: number;
  private target = -1;
  private revision = -1;

  constructor(
    private readonly map: CityMap,
    private readonly flow: FlowField,
  ) {
    this.width = map.width + 1;
    const size = this.width * (map.height + 1);
    this.dist = new Uint16Array(size);
    this.free = new Uint8Array(size);
    this.queue = new Int32Array(size);
  }

  /** Zmestí sa boss stredom na roh políčok? */
  fits(cx: number, cy: number): boolean {
    if (cx < 1 || cy < 1 || cx >= this.map.width || cy >= this.map.height) return false;
    return (
      !isSolid(this.map, cx - 1, cy - 1) &&
      !isSolid(this.map, cx, cy - 1) &&
      !isSolid(this.map, cx - 1, cy) &&
      !isSolid(this.map, cx, cy)
    );
  }

  /** Volá sa až po prepočítaní `flow`: cieľom sú rohy, z ktorých je to k hráčovi najbližšie. */
  private update(): void {
    if (this.target === this.flow.targetTile && this.revision === this.map.revision) return;
    this.target = this.flow.targetTile;
    this.revision = this.map.revision;
    const { map, flow, width, dist, free, queue } = this;
    const near = (i: number) => {
      const cx = i % width;
      const t = ((i - cx) / width) * map.width + cx;
      const up = t - map.width;
      return Math.min(flow.dist[t]!, flow.dist[t - 1]!, flow.dist[up]!, flow.dist[up - 1]!);
    };
    let best = UNREACHABLE;
    for (let i = 0; i < free.length; i++) {
      const cx = i % width;
      free[i] = this.fits(cx, (i - cx) / width) ? 1 : 0;
      if (free[i]) best = Math.min(best, near(i));
    }
    dist.fill(UNREACHABLE);
    let tail = 0;
    if (best < UNREACHABLE)
      for (let i = 0; i < free.length; i++)
        if (free[i] && near(i) === best) {
          dist[i] = 0;
          queue[tail++] = i;
        }
    for (let head = 0; head < tail; head++) {
      const i = queue[head]!;
      for (const n of this.steps(i)) {
        if (dist[n]! <= dist[i]! + 1) continue;
        dist[n] = dist[i]! + 1;
        queue[tail++] = n;
      }
    }
  }

  /** Susedné rohy, na ktoré sa dá prejsť; uhlopriečne len popri voľných. */
  private steps(i: number): number[] {
    const { free, width } = this;
    const out: number[] = [];
    for (const oy of [-width, 0, width])
      for (const ox of [-1, 0, 1])
        if ((ox || oy) && free[i + ox + oy] && free[i + ox] && free[i + oy]) out.push(i + ox + oy);
    return out;
  }

  /** Smer k hráčovi, alebo null, ak je boss v cieli či cesta nevedie. */
  direction(x: number, y: number): Vec | null {
    this.update();
    const { dist, free, width } = this;
    const cx = Math.round(x / TILE);
    const cy = Math.round(y / TILE);
    const at = cy * width + cx;
    const to = (i: number): Vec => {
      const px = (i % width) * TILE - x;
      const py = Math.floor(i / width) * TILE - y;
      const len = Math.hypot(px, py) || 1;
      return { x: px / len, y: py / len };
    };
    if (free[at]) {
      let best = at;
      for (const n of this.steps(at)) if (dist[n]! < dist[best]!) best = n;
      return best === at ? null : to(best);
    }
    // Rozbeh ho dostal do úzkeho miesta: najprv späť na najbližší voľný roh.
    let back = -1;
    let bestD = Infinity;
    for (let oy = -2; oy <= 2; oy++)
      for (let ox = -2; ox <= 2; ox++) {
        if (!this.fits(cx + ox, cy + oy)) continue;
        const d = Math.hypot((cx + ox) * TILE - x, (cy + oy) * TILE - y);
        if (d < bestD) {
          bestD = d;
          back = (cy + oy) * width + cx + ox;
        }
      }
    return back < 0 ? null : to(back);
  }
}
