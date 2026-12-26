import { PixelCanvas } from '@/render/PixelCanvas';

const GLYPHS: Record<string, string[]> = {
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  I: ['###', '.#.', '.#.', '.#.', '.#.', '.#.', '###'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  ' ': ['...', '...', '...', '...', '...', '...', '...'],
};

/** Logo DEAD PIXELS: krvavo červené písmená so stekajúcimi kvapkami. */
export function drawLogo(text = 'DEAD PIXELS'): HTMLCanvasElement {
  const scale = 2;
  const width = [...text].reduce((w, ch) => w + (GLYPHS[ch]![0]!.length + 1) * scale, 0);
  const pc = new PixelCanvas(width + 4, 7 * scale + 12);
  let cursor = 2;
  let seed = 7;
  for (const ch of text) {
    const glyph = GLYPHS[ch]!;
    glyph.forEach((row, gy) => {
      for (let gx = 0; gx < row.length; gx++) {
        if (row[gx] !== '#') continue;
        const color = gy < 2 ? 0xe03a3a : gy < 5 ? 0xb01e2a : 0x7a1020;
        pc.fillRect(cursor + gx * scale, 2 + gy * scale, scale, scale, color);
        // Kvapky stekajú z niektorých spodných bodov.
        if (gy === 6) {
          seed = (seed * 9301 + 49297) % 233280;
          if (seed % 3 === 0) {
            const len = 2 + (seed % 7);
            pc.fillRect(cursor + gx * scale, 2 + 7 * scale, 1, len, 0x7a1020);
          }
        }
      }
    });
    cursor += (glyph[0]!.length + 1) * scale;
  }
  pc.outline(0x0d0b14);
  return pc.toCanvas();
}

/** Logo pre 3D verziu: nápis natretý krvou, odretý a so stekajúcimi kvapkami. */
export async function drawBloodLogo(text = 'DEAD PIXELS'): Promise<HTMLCanvasElement> {
  const font = '800 250px "Barlow Condensed"';
  // Bez písma sa nápis nakreslí náhradným, úvod kvôli nemu nesmie ostať prázdny.
  await document.fonts.load(font, text).catch(() => undefined);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = font;
  const width = Math.ceil(ctx.measureText(text).width);
  canvas.width = width + 60;
  canvas.height = 340;
  const rand = (i: number) => Math.abs(Math.sin(i * 91.345 + 3.1) * 47453.5453) % 1;
  const paint = ctx.createLinearGradient(0, 40, 0, 240);
  paint.addColorStop(0, '#b3161c');
  paint.addColorStop(0.6, '#8c0e14');
  paint.addColorStop(1, '#5e070c');
  ctx.font = font;
  ctx.fillStyle = paint;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, 30, 222);
  // Rozmazaný okraj: ťah handrou, nie tlačené písmo.
  ctx.globalAlpha = 0.35;
  for (let i = 1; i < 5; i++) ctx.fillText(text, 30 + i * 1.6, 222 + Math.sin(i) * 2);
  ctx.globalAlpha = 1;
  // Kvapky tečú len odtiaľ, kde je farba.
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const wet = (x: number, y: number) => data[(y * canvas.width + x) * 4 + 3]! > 200;
  for (let i = 0; i < 46; i++) {
    const x = Math.floor(34 + rand(i) * (width - 8));
    if (!wet(x, 214)) continue;
    const long = 12 + rand(i + 60) ** 2 * 92;
    const thick = 2 + rand(i + 120) * 3.4;
    ctx.fillStyle = '#6a090e';
    ctx.beginPath();
    ctx.moveTo(x - thick * 1.7, 214);
    ctx.quadraticCurveTo(x - thick * 0.55, 226, x - thick * 0.5, 214 + long);
    ctx.arc(x, 214 + long, thick * 0.85, Math.PI, 0, true);
    ctx.quadraticCurveTo(x + thick * 0.55, 226, x + thick * 1.7, 214);
    ctx.fill();
  }
  // Odreté miesta a škrabance.
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 1100; i++) {
    ctx.globalAlpha = 0.25 + rand(i + 9) * 0.6;
    const r = 0.5 + rand(i + 700) ** 6 * 3.4;
    ctx.beginPath();
    ctx.ellipse(
      rand(i + 200) * canvas.width,
      30 + rand(i + 5000) * 200,
      r * 1.6,
      r,
      rand(i) * 3,
      0,
      7,
    );
    ctx.fill();
  }
  ctx.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    ctx.globalAlpha = 0.5;
    ctx.lineWidth = 0.6 + rand(i) * 1.6;
    const [x, y] = [rand(i + 30) * canvas.width, 40 + rand(i + 80) * 170];
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 60 + rand(i) * 130, y - 14 + rand(i + 4) * 10);
    ctx.stroke();
  }
  return canvas;
}
