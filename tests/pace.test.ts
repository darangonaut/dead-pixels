import { describe, expect, it } from 'vitest';
import { Pace } from '@/render3d/pace';

/** Nechá bežať `seconds` sekúnd; dĺžku snímky určí rozlíšenie. */
function run(pace: Pace, seconds: number, frame: (ratio: number) => number, start = 0): number {
  let now = start;
  while (now < start + seconds * 1000) pace.measure((now += frame(pace.ratio)));
  return now;
}

describe('prispôsobenie rozlíšenia', () => {
  it('pomalej karte ho zníži a potom ide plynule', () => {
    const pace = new Pace(1.5);
    const card = (ratio: number) => Math.max(16.7, 50 * (ratio / 1.5) ** 2);
    run(pace, 15, card);
    expect(card(pace.ratio)).toBeLessThan(20);
  });

  it('pri obmedzení na 30 snímok za sekundu nechá obraz ostrý', () => {
    const pace = new Pace(1.5);
    const now = run(pace, 10, () => 33.3);
    expect(pace.ratio).toBe(1.5);
    run(pace, 30, () => 33.3, now);
    expect(pace.ratio).toBe(1.5);
  });

  it('plynulú hru nemení', () => {
    const pace = new Pace(1.5);
    run(pace, 20, () => 16.7);
    expect(pace.ratio).toBe(1.5);
  });
});
