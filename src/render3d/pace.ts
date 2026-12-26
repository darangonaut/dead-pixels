/** Priemer snímky, od ktorého je hra pomalá, a pod ktorým sa dá skúsiť viac (ms). */
const SLOW = 19;
const FAST = 17.4;
const STEP = 0.85;
const LEAST = 0.75;

/** Prispôsobí rozlíšenie karte: pri pomalých snímkach ho zníži, nahor skúša opatrne. */
export class Pace {
  ratio: number;
  private last = 0;
  private mean = 16;
  private slow = 0;
  private calm = 0;
  /** Ako dlho musí byť pokoj pred zvýšením. Po neúspešnom pokuse sa zdvojnásobí. */
  private patience = 6;
  private sinceUp = Infinity;
  /** Začiatok série znižovania: rozlíšenie, priemer snímky a počet krokov. */
  private from = 0;
  private fromMean = 0;
  private steps = 0;
  /** Ako dlho sa rozlíšenie nemá znižovať, lebo to nepomohlo (s). */
  private hold = 0;

  constructor(private readonly most: number) {
    this.ratio = most;
  }

  /** Volá sa raz za snímku. Vráti true, keď sa rozlíšenie zmenilo. */
  measure(now: number): boolean {
    const ms = now - this.last;
    this.last = now;
    // Dlhá prestávka je skrytá karta alebo načítanie, nie pomalá karta.
    if (ms > 150) {
      this.mean = 16;
      this.slow = this.calm = 0;
      return false;
    }
    const s = ms / 1000;
    this.mean += (Math.min(ms, 60) - this.mean) * (1 - Math.exp(-s / 0.4));
    this.sinceUp += s;
    this.slow = this.mean > SLOW ? this.slow + s : 0;
    this.calm = this.mean < FAST ? this.calm + s : 0;
    this.hold = Math.max(0, this.hold - s);
    if (this.calm > 1) this.steps = 0;
    if (this.slow > 1 && this.steps >= 2 && this.mean < 40 && this.mean > this.fromMean * 0.92) {
      // Menej bodov nepomohlo: snímky obmedzuje prehliadač (šetrenie batérie), nie karta.
      this.hold = 60;
      this.steps = 0;
      return this.set(this.from);
    }
    if (this.slow > 1 && this.ratio > LEAST && !this.hold) {
      if (this.steps++ === 0) [this.from, this.fromMean] = [this.ratio, this.mean];
      if (this.sinceUp < 8) this.patience = Math.min(120, this.patience * 2);
      return this.set(this.ratio * STEP);
    }
    if (this.calm > this.patience && this.ratio < this.most) {
      this.sinceUp = 0;
      return this.set(this.ratio / STEP);
    }
    return false;
  }

  private set(ratio: number): boolean {
    this.ratio = Math.min(this.most, Math.max(LEAST, ratio));
    this.slow = this.calm = 0;
    this.mean = 16;
    return true;
  }
}
