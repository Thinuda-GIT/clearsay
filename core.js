'use strict';
// Recognises a phrase by comparing it with the person's own recordings of it. No language is built in: any sound works
// as long as the person makes it in a similar way each time.

const RATE = 16000, SIZE = 512, WINDOW = 400, HOP = 240, BANDS = 26, COEFS = 13;

const HANN = Float32Array.from({ length: WINDOW }, (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (WINDOW - 1)));
const COS = Float32Array.from({ length: SIZE / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / SIZE)), SIN = Float32Array.from({ length: SIZE / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / SIZE));
const FLIP = Uint16Array.from({ length: SIZE }, (_, i) => { let r = 0; for (let b = 1, n = i; b < SIZE; b <<= 1, n >>= 1) r = (r << 1) | (n & 1); return r; });

function power(re, im) { // spectrum of one window, in place
  for (let i = 0; i < SIZE; i++) { const j = FLIP[i]; if (j > i) { const t = re[i]; re[i] = re[j]; re[j] = t; } }
  im.fill(0);
  for (let half = 1; half < SIZE; half <<= 1) {
    const step = SIZE / (half * 2);
    for (let at = 0; at < SIZE; at += half * 2) for (let k = 0; k < half; k++) {
      const c = COS[k * step], s = SIN[k * step], i = at + k, j = i + half, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c;
      re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y;
    }
  }
  const out = new Float32Array(SIZE / 2 + 1); for (let i = 0; i <= SIZE / 2; i++) out[i] = re[i] * re[i] + im[i] * im[i]; return out;
}

// Bands that follow how people hear: narrow for low tones, wide for high ones
const mel = f => 2595 * Math.log10(1 + f / 700), hertz = m => 700 * (10 ** (m / 2595) - 1);
const FILTERS = (() => {
  const lo = mel(90), hi = mel(7000), edge = Array.from({ length: BANDS + 2 }, (_, i) => (hertz(lo + ((hi - lo) * i) / (BANDS + 1)) * SIZE) / RATE);
  return Array.from({ length: BANDS }, (_, b) => { const f = []; for (let k = Math.ceil(edge[b]); k <= edge[b + 2] && k <= SIZE / 2; k++) f.push([k, k < edge[b + 1] ? (k - edge[b]) / (edge[b + 1] - edge[b]) : (edge[b + 2] - k) / (edge[b + 2] - edge[b + 1])]); return f; });
})();
const DCT = Array.from({ length: COEFS }, (_, c) => Float32Array.from({ length: BANDS }, (_, b) => Math.cos((Math.PI * c * (b + 0.5)) / BANDS) * Math.sqrt(2 / BANDS)));

/** Turns sound (numbers from -1 to 1, 16,000 a second) into { n, dim, data }: a row of numbers for every 15 ms. */
function features(sound, o = OPTIONS) {
  const n = Math.max(1, 1 + Math.floor((sound.length - WINDOW) / HOP)), base = new Float32Array(n * COEFS), re = new Float32Array(SIZE), im = new Float32Array(SIZE), logs = new Float32Array(BANDS);
  let peak = -Infinity; const all = new Float32Array(n * BANDS);
  for (let t = 0; t < n; t++) {
    re.fill(0); for (let i = 0; i < WINDOW; i++) { const p = t * HOP + i; re[i] = ((sound[p] || 0) - 0.97 * (sound[p - 1] || 0)) * HANN[i]; }
    const spec = power(re, im);
    for (let b = 0; b < BANDS; b++) { let sum = 0; for (const [k, w] of FILTERS[b]) sum += spec[k] * w; all[t * BANDS + b] = sum; if (sum > peak) peak = sum; }
  }
  const floor = peak * o.floor + 1e-9; // anything much softer than the loudest part counts as silence
  for (let t = 0; t < n; t++) { for (let b = 0; b < BANDS; b++) logs[b] = Math.log(all[t * BANDS + b] + floor); for (let c = 0; c < COEFS; c++) { let sum = 0; const d = DCT[c]; for (let b = 0; b < BANDS; b++) sum += logs[b] * d[b]; base[t * COEFS + c] = sum; } }
  // take out the sound of the microphone and the room, then add how fast everything changes
  const dim = COEFS * 2, data = new Float32Array(n * dim);
  for (let c = 0; c < COEFS; c++) {
    let mean = 0, dev = 0; for (let t = 0; t < n; t++) mean += base[t * COEFS + c]; mean /= n; for (let t = 0; t < n; t++) dev += (base[t * COEFS + c] - mean) ** 2; dev = Math.sqrt(dev / n);
    const scale = (o.lift ? 1 + (o.lift / 2) * Math.sin((Math.PI * c) / o.lift) : 1) / (o.norm ? dev ** o.norm + 1e-3 : 1) * (c === 0 ? o.energy : 1);
    for (let t = 0; t < n; t++) data[t * dim + c] = (base[t * COEFS + c] - mean) * scale;
  }
  for (let c = 0; c < COEFS; c++) for (let t = 0; t < n; t++) { const v = k => data[Math.min(n - 1, Math.max(0, t + k)) * dim + c]; data[t * dim + COEFS + c] = (o.delta * (v(1) - v(-1) + 2 * (v(2) - v(-2)))) / 10; }
  return { n, dim, data };
}
const OPTIONS = { floor: 1e-4, lift: 22, norm: 0, energy: 0.3, delta: 2, slope: 0.35, stretch: 1 };

/** How different two recordings are, when one may be spoken slower or faster than the other. Stops early above `limit`. */
function distance(a, b, limit = Infinity, o = OPTIONS) {
  const n = a.n, m = b.n, dim = a.dim, A = a.data, B = b.data, width = Math.max(Math.abs(n - m) * 1.0 + 4, Math.ceil(o.slope * Math.max(n, m))), total = n + m;
  let before = new Float32Array(m + 1).fill(Infinity), row = new Float32Array(m + 1); before[0] = 0; const cut = limit * total;
  for (let i = 1; i <= n; i++) {
    row.fill(Infinity); const mid = (i * m) / n, from = Math.max(1, Math.floor(mid - width)), to = Math.min(m, Math.ceil(mid + width)); let best = Infinity;
    for (let j = from; j <= to; j++) {
      let d = 0; for (let k = 0, p = (i - 1) * dim, q = (j - 1) * dim; k < dim; k++) { const x = A[p + k] - B[q + k]; d += x * x; } d = Math.sqrt(d);
      const v = Math.min(before[j - 1] + 2 * d, before[j] + d * o.stretch, row[j - 1] + d * o.stretch); row[j] = v; if (v < best) best = v;
    }
    if (best > cut) return Infinity; [before, row] = [row, before];
  }
  return before[m] / total;
}

/** How much one person's recordings of the same phrase differ from each other. */
function spread(takes) {
  let sum = 0, n = 0; for (let i = 0; i < takes.length; i++) for (let j = i + 1; j < takes.length; j++) { const d = distance(takes[i], takes[j]); if (d < Infinity) { sum += d; n++; } }
  return n ? sum / n : null;
}

// How sure it must be before it speaks without asking. near: the best phrase against the second best. far: against the person's own recordings.
const SURE = { quick: { near: 0.92, far: 1.4 }, normal: { near: 0.87, far: 1.25 }, careful: { near: 0.8, far: 1.1 }, always: { near: 0, far: 0 } };

/**
 * Which phrase is this? phrases: [{ id, takes: [features], spread }].
 * Returns { act, ids }: act is 'say' (sure), 'ask' (show the choices) or 'none' (sounds like nothing it was taught). ids: nearest first.
 */
function recognise(sound, phrases, sure = SURE.normal) {
  const rows = []; let limit = Infinity;
  for (const p of phrases) {
    let best = Infinity; for (const t of p.takes) best = Math.min(best, distance(sound, t, Math.min(best, limit)));
    if (best === Infinity) continue;
    rows.push({ p, id: p.id, best, spread: p.spread }); rows.sort((a, b) => a.best - b.best); if (rows.length > 4) rows.length = 4; if (rows.length === 4) limit = rows[3].best; // only the nearest four matter
  }
  if (!rows.length) return { act: 'none', ids: [] };
  const [a, b] = rows, own = a.spread ?? 27, far = a.best / own;
  const clear = !b || a.best / b.best < sure.near && between(a.p, b.p) > SAME; // phrases that sound the same to it are always a question
  return { act: far > 1.7 ? 'none' : clear && far < sure.far ? 'say' : 'ask', ids: rows.map(r => r.id), far, near: b ? a.best / b.best : 0 };
}

/** How far two phrases are from each other, compared with how much the person varies. Up to SAME they sound the same. */
const SAME = 1;
function between(p, q) { const all = p.takes.flatMap(t => q.takes.map(x => distance(x, t))).filter(d => d < Infinity).sort((a, b) => a - b); return all.length ? all[all.length >> 2] / Math.max(p.spread ?? 0, q.spread ?? 0, 1e-6) : Infinity; }
/** Phrases that sound so alike to the app that it will have to ask. Returns their ids, most alike first. */
function alike(takes, phrases, own = spread(takes)) {
  return phrases.map(p => ({ id: p.id, r: between({ takes, spread: own }, p) })).filter(x => x.r <= SAME).sort((a, b) => a.r - b.r).map(x => x.id);
}

/**
 * Finds where someone speaks in a stream of sound. It gets used to the noise of the room by itself.
 * feed(chunk) returns 'quiet', 'speaking' or 'done'. After 'done', take() gives the sound of the phrase.
 */
const START = 30; // hundredths of a second that it listens to the room first
class Ear {
  constructor(pause = 1.2, longest = 15) { this.pause = pause; this.longest = longest; this.reset(); }
  reset() { this.sound = []; this.length = 0; this.rest = new Float32Array(0); this.levels = []; this.recent = []; this.from = null; this.last = null; this.state = 'quiet'; this.level = 0; this.loudest = -99; this.high = 0; this.before = 0; this.run = 0; this.floor = null; }
  feed(chunk) {
    if (this.state === 'done') return 'done';
    this.sound.push(chunk); this.length += chunk.length;
    const all = new Float32Array(this.rest.length + chunk.length); all.set(this.rest); all.set(chunk, this.rest.length); const step = RATE / 100; let at = 0;
    for (; at + step <= all.length && this.state !== 'done'; at += step) {
      let e = 0; for (let i = at; i < at + step; i++) { this.high = 0.94 * (this.high + all[i] - this.before); this.before = all[i]; e += this.high * this.high; } // without the hum below 150 Hz
      this.step(10 * Math.log10(e / step + 1e-10));
    }
    this.rest = all.slice(at); return this.state;
  }
  step(db) {
    const t = this.levels.push(db) - 1; this.recent.push(db); if (this.recent.length > 300) this.recent.shift();
    if (t < START) { if (t === START - 1) { const s = this.levels.slice(5).sort((a, b) => a - b); this.room = Math.max(-80, Math.min(-32, s[s.length >> 1])); this.floor = this.room; } return; } // the first moment is the sound of the room
    if (t % 10 === 0) { const s = [...this.recent].sort((a, b) => a - b); this.floor = Math.max(-80, Math.min(this.room + 6, s[Math.floor(s.length * 0.2)])); }
    this.level = Math.max(0, Math.min(1, (db - this.floor) / 35)); if (db > this.loudest) this.loudest = db;
    if (this.from === null) { this.run = db > this.floor + 9 ? this.run + 1 : Math.max(0, this.run - 2); if (this.run >= 6) { this.from = Math.max(0, t - 5 - 15); this.last = t; this.state = 'speaking'; } return; }
    this.run = db > this.floor + 7 ? Math.min(8, this.run + 1) : Math.max(0, this.run - 1); if (this.run >= 4) this.last = t; // short clicks do not count as speech
    if (t - this.last > this.pause * 100 || t - this.from > this.longest * 100) this.state = 'done';
  }
  /** The phrase without the silence around it, or null when it was only a click. */
  take() {
    if (this.from === null || this.last - this.from < 30) return null;
    const step = RATE / 100, a = this.from * step, b = Math.min(this.length, (this.last + 12) * step), out = new Float32Array(b - a); let p = 0;
    for (const c of this.sound) { if (p + c.length > a && p < b) for (let i = Math.max(0, a - p); i < c.length && p + i < b; i++) out[p + i - a] = c[i]; p += c.length; }
    return out;
  }
}

if (typeof module !== 'undefined') module.exports = { features, distance, spread, recognise, alike, Ear, SURE, RATE, HOP, OPTIONS };
