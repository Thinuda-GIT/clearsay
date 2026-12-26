'use strict';
// How often is it right? Uses real recordings of six people who say the numbers 0 to 9 fifty times each.
//   git clone https://github.com/Jakobovits/free-spoken-digit-dataset
//   node evaluate.js free-spoken-digit-dataset/recordings [people] [examples per word]
// Every number becomes a phrase with a few examples. Each recording is put into the noise of a room, found by the
// Ear, and then recognised. Three numbers are never taught, to see what happens with strange words.
const fs = require('fs'), path = require('path'), { features, spread, recognise, Ear, RATE, SURE } = require('./core.js');
const [folder, people = 'nicolas,theo,yweweler', examples = '3', mode = 'normal'] = process.argv.slice(2);
let seed = 1; const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32, bell = () => (random() + random() + random() + random() - 2) * 1.73;

function wav(file) { const b = fs.readFileSync(file); let p = 12; while (b.toString('latin1', p, p + 4) !== 'data') p += 8 + b.readUInt32LE(p + 4); return Float32Array.from({ length: b.readUInt32LE(p + 4) >> 1 }, (_, i) => b.readInt16LE(p + 8 + i * 2) / 32768); }
function double(x) { // from 8,000 to 16,000 numbers a second
  const out = new Float32Array(x.length * 2);
  for (let i = 0; i < x.length; i++) { out[2 * i] = x[i]; for (let k = -8; k < 8; k++) { const t = k + 0.5; out[2 * i + 1] += ((x[i + 1 + k] || 0) * Math.sin(Math.PI * t) * (0.5 + 0.5 * Math.cos((Math.PI * t) / 8))) / (Math.PI * t); } }
  return out;
}
/** Slower or faster without changing the voice. */
function stretch(x, f) {
  const W = 640, H = 320, n = Math.floor(x.length * f), out = new Float32Array(n + W); let tail = new Float32Array(W - H);
  for (let t = 0; t * H < n; t++) { let p = Math.floor((t * H) / f), best = 0, most = -Infinity; if (t) for (let d = -160; d <= 160; d += 4) { let c = 0; for (let i = 0; i < W - H; i += 4) c += (x[p + d + i] || 0) * tail[i]; if (c > most) { most = c; best = d; } } p += best; for (let i = 0; i < W; i++) out[t * H + i] += (x[p + i] || 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / W)); tail = Float32Array.from({ length: W - H }, (_, i) => x[p + H + i] || 0); }
  return out.subarray(0, n);
}
/** Someone taps the button, waits a moment and speaks. snr: how much louder the voice is than the room, in decibels. */
function hear(word, snr, pace) {
  const x = pace ? stretch(word, 0.75 + random() * 0.7) : word, lead = Math.floor(RATE * (0.4 + random())), y = new Float32Array(lead + x.length + RATE * 2); let e = 0, low = 0; for (const v of x) e += v * v;
  const loud = (0.03 + random() * 0.07) * Math.sqrt(x.length / e), noise = 0.312 * loud * Math.sqrt(e / x.length) * 10 ** (-snr / 20);
  for (let i = 0; i < y.length; i++) y[i] = noise * (low = 0.95 * low + bell()) + (x[i - lead] || 0) * loud;
  const ear = new Ear(0.8); for (let i = 0; i < y.length && ear.state !== 'done'; i += 1024) ear.feed(y.slice(i, i + 1024));
  const sound = ear.take(); return sound && features(sound);
}

for (const [label, snr, pace] of [['quiet room', 30, false], ['quiet room, slower and faster speech', 30, true], ['noisy room', 15, false]]) {
  const c = { right: 0, asked: 0, wrong: 0, none: 0, all: 0, strange: 0, spoken: 0 };
  for (const who of people.split(',')) {
    const word = (d, n) => double(wav(path.join(folder, `${d}_${who}_${n}.wav`)));
    for (let round = 0; round < 5; round++) {
      seed = round * 7919 + 17; const known = [...Array(10).keys()].filter(d => ![round, round + 3, round + 7].some(q => q % 10 === d)), used = new Set();
      const phrases = known.map(d => { const takes = []; while (takes.length < +examples) { const n = Math.floor(random() * 50); if (used.has(`${d} ${n}`)) continue; used.add(`${d} ${n}`); const f = hear(word(d, n), 30, pace); if (f) takes.push(f); } return { id: d, takes, spread: spread(takes) }; });
      for (let d = 0; d < 10; d++) for (let q = 0; q < 12; q++) {
        let n; do n = Math.floor(random() * 50); while (used.has(`${d} ${n}`));
        const f = hear(word(d, n), snr, pace), r = f ? recognise(f, phrases, SURE[mode]) : { act: 'none', ids: [] };
        if (!known.includes(d)) { c.strange++; if (r.act === 'say') c.spoken++; continue; }
        c.all++; if (r.act === 'say') r.ids[0] === d ? c.right++ : c.wrong++; else if (r.act === 'ask' && r.ids.includes(d)) c.asked++; else c.none++;
      }
    }
  }
  const p = (n, of) => `${((100 * n) / of).toFixed(1)}%`;
  console.log(`${label}: ${p(c.right, c.all)} spoken at once and right, ${p(c.asked, c.all)} asked and right among the choices, ${p(c.none, c.all)} not recognised, ${p(c.wrong, c.all)} wrong. Words it was never taught: ${p(c.spoken, c.strange)} spoken. (${c.all} + ${c.strange} tries)`);
}
