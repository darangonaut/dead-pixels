import * as THREE from 'three';

function draw(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  paint(canvas.getContext('2d')!);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/** Mäkký kruh so žiarou. */
export const ringMap = () =>
  draw(256, 256, (ctx) => {
    ctx.strokeStyle = ctx.shadowColor = '#fff';
    ctx.shadowBlur = 18;
    ctx.lineWidth = 4;
    ctx.arc(128, 128, 104, 0, Math.PI * 2);
    ctx.stroke();
    ctx.stroke();
  });

/** Zaoblená šípka v smere +x, dozadu slabne. */
export const arrowMap = () =>
  draw(256, 256, (ctx) => {
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.shadowColor = '#e08a2a';
    ctx.shadowBlur = 16;
    [
      [40, 0.25, 11],
      [84, 0.5, 15],
      [130, 1, 20],
    ].forEach(([x, alpha, width]) => {
      ctx.globalAlpha = alpha!;
      ctx.lineWidth = width!;
      ctx.strokeStyle = '#f0b860';
      ctx.beginPath();
      ctx.moveTo(x!, 128 - 46);
      ctx.quadraticCurveTo(x! + 26, 128 - 18, x! + 44, 128);
      ctx.quadraticCurveTo(x! + 26, 128 + 18, x!, 128 + 46);
      ctx.stroke();
    });
  });

/** Stopa strely: tenké jadro, ktoré sa k strelcovi stráca. */
export const traceMap = () =>
  draw(128, 16, (ctx) => {
    const image = ctx.createImageData(128, 16);
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 128; x++) {
        const across = Math.max(0, 1 - Math.abs(y - 7.5) / 7.5) ** 2.5;
        const along = Math.min(1, x / 90) * Math.min(1, (127 - x) / 8);
        image.data.set([255, 255, 255, 255 * across * along], (y * 128 + x) * 4);
      }
    ctx.putImageData(image, 0, 0);
  });
