// Reads question papers in the browser: PDF (text layer or OCR) and photos (OCR).
// Free tools only: pdf.js and Tesseract.js (Bangla + English), both run on the admin's device.
import { itemsToLines, looksGarbled } from './parser.js';
import { findColumnSplit, toGray } from './layout.js';

const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const TARGET_WIDTH = 1700;

let pdfjsLib = null;
let ocrWorker = null;

async function getPdfjs() {
  if (!pdfjsLib) {
    pdfjsLib = await import(PDFJS);
    pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
  }
  return pdfjsLib;
}

function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src));
    document.head.append(s);
  });
}

async function getOcr(log) {
  if (!ocrWorker) {
    if (!window.Tesseract) await loadScript(TESSERACT);
    log('Loading the Bangla + English reader (first time takes a little while)…');
    ocrWorker = await window.Tesseract.createWorker(['ben', 'eng'], 1, {
      logger: m => { if (m.status === 'recognizing text') log(null, m.progress); },
    });
    await ocrWorker.setParameters({ tessedit_pageseg_mode: '4', preserve_interword_spaces: '1' });
  }
  return ocrWorker;
}

// OCR of one page for the cross-check: lines with their boxes in page pixels.
export async function ocrPage(canvas, log = () => {}) {
  return (await ocrCanvas(canvas, 0, log)).lines;
}

export async function stopOcr() {
  if (ocrWorker) { await ocrWorker.terminate(); ocrWorker = null; }
}

async function ocrCanvas(canvas, pageIndex, log) {
  const worker = await getOcr(log);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const split = findColumnSplit(toGray(img.data, canvas.width, canvas.height), canvas.width, canvas.height);
  const rects = split
    ? [{ left: 0, top: 0, width: split, height: canvas.height }, { left: split, top: 0, width: canvas.width - split, height: canvas.height }]
    : [{ left: 0, top: 0, width: canvas.width, height: canvas.height }];
  const lines = [];
  for (const rectangle of rects) {
    const { data } = await worker.recognize(canvas, { rectangle }, { blocks: true, text: false });
    for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
      const text = (l.text || '').trim();
      if (text) lines.push({ text, page: pageIndex, bbox: { ...l.bbox } });
    }
  }
  return { lines, columns: split ? 2 : 1 };
}

function blankCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.round(w); c.height = Math.round(h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

async function imageToCanvas(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(3, Math.max(1, TARGET_WIDTH / bmp.width));
  const c = blankCanvas(bmp.width * scale, bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}

// files: FileList/array. mode: 'auto' | 'ocr'
// returns { pages: [{canvas, name, method}], lines }
export async function readFiles(files, { mode = 'auto', log = () => {}, startPage = 0 } = {}) {
  const pages = [];
  const lines = [];
  for (const file of files) {
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (isPdf) {
      const pdfjs = await getPdfjs();
      const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
      for (let p = 1; p <= doc.numPages; p++) {
        log(`${file.name} ${p}/${doc.numPages}`);
        const page = await doc.getPage(p);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: TARGET_WIDTH / base.width });
        const canvas = blankCanvas(viewport.width, viewport.height);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        const index = startPage + pages.length;
        let method = 'ocr';
        let pageLines = [];
        if (mode !== 'ocr') {
          const tc = await page.getTextContent();
          const items = tc.items.map(it => {
            const t = pdfjs.Util.transform(viewport.transform, it.transform);
            const hgt = Math.hypot(t[2], t[3]);
            return { str: it.str, x: t[4], y: t[5], w: it.width * viewport.scale, h: hgt, eol: it.hasEOL };
          });
          const text = items.map(i => i.str).join(' ');
          if (!looksGarbled(text)) { pageLines = itemsToLines(items, index); method = 'text'; }
        }
        if (method === 'ocr') {
          log(`${file.name} ${p} OCR…`);
          pageLines = (await ocrCanvas(canvas, index, log)).lines;
        }
        pages.push({ canvas, name: `${file.name} p${p}`, method });
        lines.push(...pageLines);
      }
    } else {
      log(`${file.name} OCR…`);
      const canvas = await imageToCanvas(file);
      const index = startPage + pages.length;
      const r = await ocrCanvas(canvas, index, log);
      pages.push({ canvas, name: file.name, method: 'ocr' });
      lines.push(...r.lines);
    }
  }
  return { pages, lines };
}

// Cut a box out of a page as a PNG blob (with a little white margin).
export function cropToBlob(canvas, box, pad = 14) {
  const x0 = Math.max(0, Math.floor(box.x0 - pad)), y0 = Math.max(0, Math.floor(box.y0 - pad));
  const x1 = Math.min(canvas.width, Math.ceil(box.x1 + pad)), y1 = Math.min(canvas.height, Math.ceil(box.y1 + pad));
  const w = Math.max(1, x1 - x0), hgt = Math.max(1, y1 - y0);
  const out = blankCanvas(w, hgt);
  out.getContext('2d').drawImage(canvas, x0, y0, w, hgt, 0, 0, w, hgt);
  return new Promise(res => out.toBlob(res, 'image/png'));
}

// Pages as pictures only (no OCR), for the AI helper.
// returns [{canvas, name}]
export async function renderPages(files, { log = () => {}, maxPages = 30, onPage = null } = {}) {
  const out = [];
  for (const file of files) {
    if (out.length >= maxPages) { out.cut = true; break; }
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (isPdf) {
      const pdfjs = await getPdfjs();
      const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
      if (out.length + doc.numPages > maxPages) out.cut = true;
      for (let p = 1; p <= doc.numPages && out.length < maxPages; p++) {
        log(`${file.name} ${p}/${doc.numPages}`);
        const page = await doc.getPage(p);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: TARGET_WIDTH / base.width });
        const canvas = blankCanvas(viewport.width, viewport.height);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        out.push({ canvas, name: `${file.name} p${p}` });
        onPage?.(out.at(-1), out.length - 1);
      }
    } else {
      log(`${file.name}`);
      out.push({ canvas: await imageToCanvas(file), name: file.name });
      onPage?.(out.at(-1), out.length - 1);
    }
  }
  return out;
}
