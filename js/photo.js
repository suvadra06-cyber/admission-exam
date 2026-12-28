// Photo of a written answer: take it with the camera (or pick a file), drag the four corners to the edges of the
// paper, turn it, and it comes out as a straight, clean page.
import { h, icon, toast, bnNum } from './common.js';

const WORK = 1600;      // longest side while editing
const OUT = 1400;       // longest side of the finished page
const QUALITY = 0.8;

async function load(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  if (!bmp) throw new Error('ছবিটি খোলা যায়নি।');
  const k = Math.min(1, WORK / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c;
}

function turn(src, right) {
  const c = document.createElement('canvas');
  c.width = src.height; c.height = src.width;
  const x = c.getContext('2d');
  x.translate(c.width / 2, c.height / 2); x.rotate((right ? 1 : -1) * Math.PI / 2);
  x.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

// The matrix that takes the unit square's corners to the four points p (clockwise from the top left).
function squareTo(p) {
  const [a, b, c, d] = p;
  const sx = a.x - b.x + c.x - d.x, sy = a.y - b.y + c.y - d.y;
  const dx1 = b.x - c.x, dx2 = d.x - c.x, dy1 = b.y - c.y, dy2 = d.y - c.y;
  const den = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (sx * dy2 - dx2 * sy) / den, k = (dx1 * sy - sx * dy1) / den;
  return [b.x - a.x + g * b.x, d.x - a.x + k * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + k * d.y, a.y, g, k];
}

// Straighten the part of the picture inside the four corners.
export function straighten(src, pts, clean) {
  const len = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  let w = Math.max(len(pts[0], pts[1]), len(pts[3], pts[2])), ht = Math.max(len(pts[0], pts[3]), len(pts[1], pts[2]));
  const k = Math.min(OUT / Math.max(w, ht), 1.5);
  w = Math.max(20, Math.round(w * k)); ht = Math.max(20, Math.round(ht * k));
  const S = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, src.width, src.height), sd = S.data, W = src.width, H = src.height;
  const c = document.createElement('canvas'); c.width = w; c.height = ht;
  const x = c.getContext('2d'), D = x.createImageData(w, ht), dd = D.data;
  const m = squareTo(pts);
  for (let j = 0, o = 0; j < ht; j++) {
    const v = (j + 0.5) / ht;
    for (let i = 0; i < w; i++, o += 4) {
      const u = (i + 0.5) / w, z = m[6] * u + m[7] * v + 1;
      const fx = Math.min(W - 1.001, Math.max(0, (m[0] * u + m[1] * v + m[2]) / z)), fy = Math.min(H - 1.001, Math.max(0, (m[3] * u + m[4] * v + m[5]) / z));
      const x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0, p = (y0 * W + x0) * 4, q = p + W * 4;
      for (let e = 0; e < 3; e++) dd[o + e] = (sd[p + e] * (1 - ax) + sd[p + 4 + e] * ax) * (1 - ay) + (sd[q + e] * (1 - ax) + sd[q + 4 + e] * ax) * ay;
      dd[o + 3] = 255;
    }
  }
  if (clean) {
    // Paper to white, ink kept: each small block is measured against its own brightness, so a shadow across the page goes away.
    const B = 32, bw = Math.ceil(w / B) + 1, bh = Math.ceil(ht / B) + 1, light = new Float32Array(bw * bh);
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      const hist = [];
      for (let yy = Math.max(0, by * B - B / 2); yy < Math.min(ht, by * B + B / 2); yy += 4) for (let xx = Math.max(0, bx * B - B / 2); xx < Math.min(w, bx * B + B / 2); xx += 4) {
        const t = (yy * w + xx) * 4; hist.push((dd[t] * 3 + dd[t + 1] * 6 + dd[t + 2]) / 10);
      }
      hist.sort((a, b) => a - b); light[by * bw + bx] = Math.max(70, hist[Math.floor(hist.length * 0.8)] || 255);
    }
    for (let j = 0, o = 0; j < ht; j++) for (let i = 0; i < w; i++, o += 4) {
      const gx = i / B, gy = j / B, x0 = gx | 0, y0 = gy | 0, ax = gx - x0, ay = gy - y0, t = y0 * bw + x0;
      const l = (light[t] * (1 - ax) + light[Math.min(t + 1, light.length - 1)] * ax) * (1 - ay) + (light[Math.min(t + bw, light.length - 1)] * (1 - ax) + light[Math.min(t + bw + 1, light.length - 1)] * ax) * ay;
      for (let e = 0; e < 3; e++) { const g = dd[o + e] / l; dd[o + e] = g > 0.92 ? 255 : Math.max(0, (g - 0.18) / 0.74) * 255; }
    }
  }
  x.putImageData(D, 0, 0);
  return c;
}

const toJpeg = c => new Promise(ok => c.toBlob(ok, 'image/jpeg', QUALITY));

// The full-screen editor for one photo. Resolves to a JPEG blob, or null when cancelled.
export async function editPhoto(file, title = 'খাতার ছবি') {
  let pic = await load(file), clean = true;
  return new Promise(done => {
    let pts;
    const reset = () => { const a = pic.width * 0.04, b = pic.height * 0.04; pts = [{ x: a, y: b }, { x: pic.width - a, y: b }, { x: pic.width - a, y: pic.height - b }, { x: a, y: pic.height - b }]; };
    reset();
    const view = h('canvas', { class: 'ph-canvas' });
    const stage = h('div', { class: 'ph-stage' }, view);
    let k = 1, drag = -1;
    const draw = () => {
      const box = stage.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1), pad = 22;
      k = Math.min((box.width - pad * 2) / pic.width, (box.height - pad * 2) / pic.height);
      const w = pic.width * k + pad * 2, ht = pic.height * k + pad * 2;
      view.width = w * dpr; view.height = ht * dpr; view.style.width = `${w}px`; view.style.height = `${ht}px`;
      const x = view.getContext('2d'); x.scale(dpr, dpr); x.translate(pad, pad);
      x.drawImage(pic, 0, 0, pic.width * k, pic.height * k);
      const path = () => { x.beginPath(); pts.forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](p.x * k, p.y * k)); x.closePath(); };
      x.save(); x.beginPath(); x.rect(-pad, -pad, w, ht); pts.slice().reverse().forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](p.x * k, p.y * k)); x.closePath(); x.fillStyle = 'rgba(12,9,22,.6)'; x.fill('evenodd'); x.restore();
      path(); x.strokeStyle = '#6fe3c9'; x.lineWidth = 2.5; x.stroke();
      pts.forEach((p, i) => { x.beginPath(); x.arc(p.x * k, p.y * k, i === drag ? 15 : 11, 0, 7); x.fillStyle = '#6fe3c9'; x.fill(); x.lineWidth = 3; x.strokeStyle = '#fff'; x.stroke(); });
    };
    const at = ev => { const r = view.getBoundingClientRect(); return { x: (ev.clientX - r.left - 22) / k, y: (ev.clientY - r.top - 22) / k }; };
    view.addEventListener('pointerdown', ev => {
      const p = at(ev); let best = 1e9;
      pts.forEach((q, i) => { const d = Math.hypot(p.x - q.x, p.y - q.y) * k; if (d < best) { best = d; drag = i; } });
      if (best > 60) { drag = -1; return; }
      view.setPointerCapture(ev.pointerId); ev.preventDefault(); draw();
    });
    view.addEventListener('pointermove', ev => {
      if (drag < 0) return;
      const p = at(ev); pts[drag] = { x: Math.max(0, Math.min(pic.width, p.x)), y: Math.max(0, Math.min(pic.height, p.y)) }; draw();
    });
    const up = () => { if (drag >= 0) { drag = -1; draw(); } };
    view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
    const tool = (ic, label, fn, cls = '') => h('button', { class: `ph-tool ${cls}`, 'aria-label': label, onclick: fn }, icon(ic), h('span', {}, label));
    const cleanBtn = tool('spark', 'পরিষ্কার', () => { clean = !clean; cleanBtn.classList.toggle('on', clean); }, 'on');
    const end = v => { window.removeEventListener('resize', draw); back.remove(); document.body.classList.remove('sheet-open'); done(v); };
    const okBtn = h('button', { class: 'btn big', onclick: async () => {
      // the four corners must still go round the page the right way
      const area = pts.reduce((s, p, i) => { const q = pts[(i + 1) % 4]; return s + p.x * q.y - q.x * p.y; }, 0) / 2;
      if (area < pic.width * pic.height * 0.01) { toast('কোণগুলো ঠিক জায়গায় বসান।', 'bad'); return; }
      okBtn.disabled = true;
      await new Promise(r => setTimeout(r, 30));
      end(await toJpeg(straighten(pic, pts, clean)));
    } }, 'এই পাতাটি নিন');
    const back = h('div', { class: 'ph-edit', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'ph-head' }, h('button', { class: 'ph-x', 'aria-label': 'বাতিল', onclick: () => end(null) }, icon('cross')), h('b', {}, title), h('span', { class: 'ph-x', style: 'visibility:hidden' })),
      stage,
      h('div', { class: 'ph-tools' }, tool('rotate', 'বামে', () => { pic = turn(pic, false); reset(); draw(); }), tool('redo', 'ডানে', () => { pic = turn(pic, true); reset(); draw(); }),
        tool('crop', 'পুরো ছবি', () => { pts = [{ x: 0, y: 0 }, { x: pic.width, y: 0 }, { x: pic.width, y: pic.height }, { x: 0, y: pic.height }]; draw(); }), cleanBtn),
      h('div', { class: 'ph-foot' }, okBtn));
    document.body.append(back); document.body.classList.add('sheet-open');
    window.addEventListener('resize', draw);
    requestAnimationFrame(draw);
  });
}

// Two buttons, camera and gallery. Each photo goes through the editor; onPage gets the finished pages one by one.
export function photoButtons(onPage, { max = 6, count = () => 0 } = {}) {
  const input = cam => h('input', { type: 'file', accept: 'image/*', ...(cam ? { capture: 'environment' } : { multiple: true }), class: 'hidden', onchange: async ev => {
    const files = [...ev.target.files]; ev.target.value = '';
    for (const f of files) {
      if (count() >= max) { toast(`সর্বোচ্চ ${bnNum(max)}টি পাতা দেওয়া যায়।`, 'bad'); break; }
      try { const b = await editPhoto(f); if (b) await onPage(b); } catch (e) { toast(e.message || String(e), 'bad'); }
    }
  } });
  const a = input(true), b = input(false);
  return h('div', { class: 'photo-btns' }, a, b, h('button', { class: 'btn', onclick: () => a.click() }, 'ছবি তুলুন'),
    h('button', { class: 'btn ghost', onclick: () => b.click() }, 'ফাইল থেকে দিন'));
}

export const blobToBase64 = b => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = bad; r.readAsDataURL(b); });
