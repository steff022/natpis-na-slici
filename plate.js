'use strict';
/* Trazi registarsku tablicu bez AI modela: svetao (beo ili zut) izduzen
   pravougaonik sa tamnim slovima, u donjem delu slike, sa tamnijom okolinom.
   Vraca {x,y,w,h} kao udele slike ili null. */
function findPlate(img) {
  const W = 800, H = Math.round(800 * img.naturalHeight / img.naturalWidth);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, W, H);
  const px = ctx.getImageData(0, 0, W, H).data;
  const lum = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) lum[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];

  let best = null;
  for (const threshold of [110, 135, 160, 185]) {
    const mask = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) {
      const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
      const white = lum[i] > threshold && Math.max(r, g, b) - Math.min(r, g, b) < 55;
      const yellow = r > threshold && g > threshold * 0.7 && b < r * 0.55;
      mask[i] = white || yellow ? 1 : 0;
    }
    const stack = new Int32Array(W * H);
    for (let start = 0; start < W * H; start++) {
      if (mask[start] !== 1) continue;
      let n = 0, area = 0, x0 = W, x1 = 0, y0 = H, y1 = 0;
      stack[n++] = start; mask[start] = 2;
      while (n) {
        const i = stack[--n], x = i % W, y = (i / W) | 0;
        area++;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && mask[i - 1] === 1) { mask[i - 1] = 2; stack[n++] = i - 1; }
        if (x < W - 1 && mask[i + 1] === 1) { mask[i + 1] = 2; stack[n++] = i + 1; }
        if (y > 0 && mask[i - W] === 1) { mask[i - W] = 2; stack[n++] = i - W; }
        if (y < H - 1 && mask[i + W] === 1) { mask[i + W] = 2; stack[n++] = i + W; }
      }
      const w = x1 - x0 + 1, h = y1 - y0 + 1, aspect = w / h, cy = (y0 + y1) / 2 / H;
      if (w < W * 0.12 || w > W * 0.55 || h < 14 || aspect < 2.3 || aspect > 7 || cy < 0.4 || cy > 0.93) continue;
      const fill = area / (w * h);
      if (fill < 0.4 || fill > 0.95) continue;

      // slova: dosta prelaza svetlo-tamno kroz sredinu
      let changes = 0, dark = 0, count = 0;
      for (const f of [0.35, 0.5, 0.65]) {
        const y = y0 + Math.round(h * f);
        let prev = false;
        for (let x = x0; x <= x1; x++) {
          const d = lum[y * W + x] < threshold * 0.75;
          if (x > x0 && d !== prev) changes++;
          prev = d; if (d) dark++; count++;
        }
      }
      changes /= 3;
      const darkShare = dark / count;
      if (changes < 8 || darkShare < 0.08 || darkShare > 0.55) continue;

      // okolina (ram, maska) je obicno tamnija od tablice
      let ring = 0, ringN = 0;
      const m = Math.round(h * 0.5);
      for (let y = Math.max(0, y0 - m); y <= Math.min(H - 1, y1 + m); y += 2) {
        for (let x = Math.max(0, x0 - m); x <= Math.min(W - 1, x1 + m); x += 2) {
          if (x >= x0 && x <= x1 && y >= y0 && y <= y1) continue;
          ring += lum[y * W + x]; ringN++;
        }
      }
      const ringDark = 1 - ring / Math.max(1, ringN) / 255;
      const score = ringDark * 2 + Math.min(changes, 20) / 20 - Math.abs(aspect - 4.3) * 0.12 + fill * 0.5;
      if (!best || score > best.score) best = { score, x0, y0, w, h };
    }
  }
  if (!best) return null;
  // prosirenje da uhvati plavu traku i ivice
  const x = Math.max(0, best.x0 - best.w * 0.13), y = Math.max(0, best.y0 - best.h * 0.12);
  return {
    x: x / W, y: y / H,
    w: Math.min(W - x, best.w * 1.19) / W,
    h: Math.min(H - y, best.h * 1.24) / H,
  };
}
