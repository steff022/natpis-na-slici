'use strict';
const $ = id => document.getElementById(id);
const view = $('view'), vctx = view.getContext('2d');

const MAX_EXPORT = 4096;   // duza strana gotove slike
const MAX_PREVIEW = 1400;  // duza strana pregleda

const state = {
  img: null, name: 'slika',
  mode: 'auto', font: 'Oswald', size: 1, edge: 1,
  textTop: null,            // udeo visine slike; null = podrazumevano za "pos"
  pos: 'top',
  plates: [], sel: -1,      // okviri kao udeli {x,y,w,h} (x,y = gornji levi ugao)
};
let base = null;            // pregled: slika (+ filter), bez teksta
let textBox = null;         // gde je tekst na pregledu (udeo visine)

/* ---------- pomocne ---------- */
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
function say(t) { $('msg').textContent = t; }

/* ---------- filter "pojacaj fotku" ---------- */
function enhance(ctx, w, h) {
  const data = ctx.getImageData(0, 0, w, h), p = data.data;
  const curve = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    const s = x * x * (3 - 2 * x);             // S kriva
    curve[i] = Math.round(255 * Math.pow(x * 0.2 + s * 0.8, 1.15));
  }
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i], g = p[i + 1], b = p[i + 2];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = (Math.max(r, g, b) - Math.min(r, g, b)) > 60 ? 1.1 : 0.8; // boje ostaju, sivo se cisti
    const nl = curve[l | 0];
    p[i]     = nl + (r - l) * sat;
    p[i + 1] = nl + (g - l) * sat;
    p[i + 2] = nl + (b - l) * sat;
  }
  ctx.putImageData(data, 0, 0);
}

function renderBase(maxSide) {
  const img = state.img;
  const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const c = makeCanvas(img.naturalWidth * k, img.naturalHeight * k);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, c.width, c.height);
  if ($('fxOn').checked) enhance(ctx, c.width, c.height);
  return c;
}

/* ---------- zamucenje tablice ---------- */
// Radi i na iPhone-u (Safari nema ctx.filter): smanji na par piksela pa vrati nazad.
function blurRegion(ctx, x, y, w, h) {
  x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
  if (w < 4 || h < 4) return;
  const tiny = makeCanvas(9, Math.max(2, Math.round(9 * h / w)));
  const t = tiny.getContext('2d');
  t.imageSmoothingQuality = 'high';
  let cur = ctx.canvas, sx = x, sy = y, sw = w, sh = h;
  while (sw > tiny.width * 2) {                       // postepeno smanjivanje = gladje
    const next = makeCanvas(sw / 2, sh / 2);
    next.getContext('2d').drawImage(cur, sx, sy, sw, sh, 0, 0, next.width, next.height);
    cur = next; sx = 0; sy = 0; sw = next.width; sh = next.height;
  }
  t.drawImage(cur, sx, sy, sw, sh, 0, 0, tiny.width, tiny.height);
  let up = tiny;
  while (up.width * 3 < w) {
    const next = makeCanvas(up.width * 3, up.height * 3);
    const n = next.getContext('2d');
    n.imageSmoothingQuality = 'high';
    n.drawImage(up, 0, 0, next.width, next.height);
    up = next;
  }
  ctx.save();
  ctx.beginPath();
  const r = h * 0.15;
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.clip();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(up, x, y, w, h);
  ctx.restore();
}

/* ---------- tekst ---------- */
function fontSpec(px) {
  const weight = state.font === 'Oswald' ? '700 ' : '';
  return `${weight}${px}px "${state.font}", Impact, sans-serif`;
}

function layout(ctx, W, H) {
  const lines = $('text').value.toUpperCase().split('\n').map(s => s.trim()).filter(Boolean);
  if (!lines.length) return null;
  ctx.font = fontSpec(100);
  const capRatio = (ctx.measureText('H').actualBoundingBoxAscent || 72) / 100;
  const maxW = W * 0.88;
  const maxCap = Math.min(H * 0.088, W * 0.16) * state.size;
  let caps = lines.map(line => {
    const fit = maxW * Math.min(1, state.size) / ctx.measureText(line).width * 100 * capRatio;
    return Math.min(fit, maxCap);
  });
  if (state.mode === 'same') caps = caps.map(() => Math.min(...caps));
  if (state.mode === 'head') caps = caps.map((c, i) => i ? Math.min(c, caps[0] * 0.62) : c);

  let y = 0;
  const rows = lines.map((text, i) => {
    const cap = caps[i];
    if (i) y += Math.max(cap, caps[i - 1]) * 0.2 + cap * 0.2;   // razmak, mesta i za kvacice
    y += cap;
    return { text, size: cap / capRatio, baseline: y };
  });
  return { rows, height: y };
}

function textTopFor(H, height) {
  let top;
  if (state.textTop != null) top = state.textTop * H;
  else if (state.pos === 'top') top = H * 0.115;
  else if (state.pos === 'mid') top = (H - height) / 2;
  else top = H * 0.93 - height;
  return clamp(top, H * 0.02, Math.max(H * 0.02, H * 0.98 - height));
}

function drawText(ctx, W, H) {
  const l = layout(ctx, W, H);
  if (!l) return null;
  const top = textTopFor(H, l.height);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  for (const row of l.rows) {
    ctx.font = fontSpec(row.size);
    const x = W / 2, y = top + row.baseline, e = state.edge;
    if (e > 0) {
      ctx.shadowColor = `rgba(0,0,0,${Math.min(1, 0.75 * e)})`;
      ctx.shadowBlur = row.size * 0.14 * e;
      ctx.shadowOffsetX = row.size * 0.02 * e;
      ctx.shadowOffsetY = row.size * 0.045 * e;
      ctx.strokeStyle = '#000';
      ctx.lineWidth = row.size * 0.075 * e;
      ctx.strokeText(row.text, x, y);
      ctx.shadowColor = 'transparent';
      ctx.strokeText(row.text, x, y);
    }
    ctx.fillStyle = '#fff';
    ctx.fillText(row.text, x, y);
  }
  ctx.restore();
  return { top: top / H, height: l.height / H };
}

/* ---------- crtanje ---------- */
function compose(ctx, source, forPreview) {
  const W = source.width, H = source.height;
  ctx.drawImage(source, 0, 0);
  const blur = $('blurOn').checked;
  if (blur) for (const p of state.plates) blurRegion(ctx, p.x * W, p.y * H, p.w * W, p.h * H);
  const box = drawText(ctx, W, H);
  if (forPreview && blur) {
    state.plates.forEach((p, i) => {
      ctx.save();
      ctx.setLineDash([W * 0.012, W * 0.008]);
      ctx.lineWidth = Math.max(1.5, W * (i === state.sel ? 0.005 : 0.0025));
      ctx.strokeStyle = i === state.sel ? '#ff3fb4' : 'rgba(255,255,255,.7)';
      ctx.strokeRect(p.x * W, p.y * H, p.w * W, p.h * H);
      ctx.restore();
    });
  }
  return box;
}

let queued = false;
function draw() {
  if (!state.img || queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    textBox = compose(vctx, base, true);
  });
}
function rebuild() {
  if (!state.img) return;
  base = renderBase(MAX_PREVIEW);
  view.width = base.width;
  view.height = base.height;
  draw();
}

function syncPlateUI() {
  const p = state.plates[state.sel];
  $('pw').disabled = $('ph').disabled = $('delPlate').disabled = !p;
  if (p) { $('pw').value = p.w * 100; $('ph').value = p.h * 100; }
  $('plateTools').hidden = !$('blurOn').checked;
  $('plateInfo').textContent = state.plates.length
    ? 'Proveri da li okvir pokriva celu tablicu.'
    : 'Tablica nije pronađena. Dodaj okvir i prevuci ga preko tablice.';
}

/* ---------- ucitavanje ---------- */
async function loadFont() {
  try { await document.fonts.load(fontSpec(100), 'ČĆŽŠĐ AUTO'); } catch { /* ostaje rezervni font */ }
}

function loadImage(src, name) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = async () => {
      state.img = img;
      state.name = (name || 'slika').replace(/\.[^.]+$/, '');
      state.textTop = null;
      await loadFont();
      $('pick').hidden = true;
      $('editor').hidden = false;
      $('bar').hidden = false;
      const found = findPlate(img);
      state.plates = found ? [found] : [];
      state.sel = found ? 0 : -1;
      syncPlateUI();
      rebuild();
      say('');
      resolve();
    };
    img.onerror = () => { reject(new Error('load')); };
    img.src = src;
  });
}

$('file').addEventListener('change', async e => {
  const f = e.target.files[0];
  if (!f) return;
  const url = URL.createObjectURL(f);
  try { await loadImage(url, f.name); }
  catch { alert('Ne mogu da otvorim ovu sliku. Probaj JPG ili PNG.'); }
  finally { URL.revokeObjectURL(url); e.target.value = ''; }
});
$('other').addEventListener('click', () => $('file').click());

/* ---------- kontrole ---------- */
function segmented(id, fn) {
  $(id).addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    for (const x of $(id).children) x.classList.toggle('on', x === b);
    fn(b.dataset.v);
  });
}
segmented('mode', v => { state.mode = v; draw(); });
segmented('font', async v => { state.font = v; await loadFont(); draw(); });
segmented('pos', v => { state.pos = v; state.textTop = null; draw(); });
$('text').addEventListener('input', draw);
$('size').addEventListener('input', e => { state.size = e.target.value / 100; draw(); });
$('edge').addEventListener('input', e => { state.edge = e.target.value / 100; draw(); });
$('fxOn').addEventListener('change', rebuild);
$('blurOn').addEventListener('change', () => { syncPlateUI(); draw(); });
$('addPlate').addEventListener('click', () => {
  const ratio = state.img.naturalWidth / state.img.naturalHeight;
  state.plates.push({ x: 0.35, y: 0.6, w: 0.3, h: 0.3 * ratio / 4.3 });
  state.sel = state.plates.length - 1;
  syncPlateUI(); draw();
});
$('delPlate').addEventListener('click', () => {
  state.plates.splice(state.sel, 1);
  state.sel = state.plates.length - 1;
  syncPlateUI(); draw();
});
function resizePlate(key, pos, value) {
  const p = state.plates[state.sel];
  if (!p) return;
  const next = value / 100;
  p[pos] += (p[key] - next) / 2;   // siri se iz sredine
  p[key] = next;
  draw();
}
$('pw').addEventListener('input', e => resizePlate('w', 'x', e.target.value));
$('ph').addEventListener('input', e => resizePlate('h', 'y', e.target.value));

/* ---------- prevlacenje prstom ---------- */
let drag = null;
function point(e) {
  const r = view.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
}
const PAD = 0.025;
function plateAt(q) {
  if (!$('blurOn').checked) return -1;
  return state.plates.findIndex(p => q.x > p.x - PAD && q.x < p.x + p.w + PAD && q.y > p.y - PAD && q.y < p.y + p.h + PAD);
}
const onText = q => !!textBox && q.y > textBox.top - PAD && q.y < textBox.top + textBox.height + PAD;
// Stranica se skroluje prstom preko slike, osim kad se prst nalazi na tekstu ili tablici.
view.addEventListener('touchstart', e => {
  const q = point(e.touches[0]);
  if (plateAt(q) >= 0 || onText(q)) e.preventDefault();
}, { passive: false });
view.addEventListener('pointerdown', e => {
  const q = point(e), hit = plateAt(q);
  if (hit >= 0) {
    state.sel = hit;
    drag = { type: 'plate', dx: q.x - state.plates[hit].x, dy: q.y - state.plates[hit].y };
    syncPlateUI();
  } else if (onText(q)) {
    drag = { type: 'text', dy: q.y - textBox.top };
  } else return;
  view.setPointerCapture(e.pointerId);
  draw();
});
view.addEventListener('pointermove', e => {
  if (!drag) return;
  const q = point(e);
  if (drag.type === 'plate') {
    const p = state.plates[state.sel];
    p.x = clamp(q.x - drag.dx, 0, 1 - p.w);
    p.y = clamp(q.y - drag.dy, 0, 1 - p.h);
  } else {
    state.textTop = clamp(q.y - drag.dy, 0, 1);
  }
  draw();
});
for (const ev of ['pointerup', 'pointercancel']) view.addEventListener(ev, () => { drag = null; });

/* ---------- cuvanje ---------- */
function exportCanvas() {
  const source = renderBase(MAX_EXPORT);
  const out = makeCanvas(source.width, source.height);
  compose(out.getContext('2d'), source, false);
  return out;
}
function toFile(canvas) {
  // Sinhrono, da iPhone i dalje racuna klik kao "korisnik je trazio deljenje".
  const bin = atob(canvas.toDataURL('image/jpeg', 0.93).split(',')[1]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], `${state.name}-natpis.jpg`, { type: 'image/jpeg' });
}
function download(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  say('Slika je preuzeta.');
}
$('save').addEventListener('click', () => {
  const file = toFile(exportCanvas());
  const phone = matchMedia('(pointer: coarse)').matches;
  if (phone && navigator.canShare && navigator.canShare({ files: [file] })) {
    say('Izaberi "Sačuvaj sliku" ili aplikaciju za slanje.');
    navigator.share({ files: [file] }).then(() => say('Gotovo.')).catch(err => {
      if (err.name === 'AbortError') say('');
      else download(file);
    });
  } else download(file);
});
