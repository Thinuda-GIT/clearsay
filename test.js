'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { features, distance, spread, recognise, alike, Ear, SURE, RATE } = require('./core.js'), { resampler, toPcm, fromPcm } = require('./speech.js'), { toFile, fromFile } = require('./store.js');

let seed = 1; const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32, near = (x, part) => x * (1 + (random() * 2 - 1) * part);
const VOWEL = { a: [750, 1250], i: [290, 2300], u: [320, 800], e: [530, 1850], o: [500, 900] };
/** A made-up voice that says vowels one after the other, a little different every time. */
function say(vowels, o = {}) {
  const pitch = near(o.pitch || 120, 0.08), each = near(0.22 * (o.slow || 1), 0.15) * RATE, n = Math.floor(each * vowels.length), out = new Float32Array(n), shift = near(1, 0.04);
  for (let k = 1; k * pitch < 3800; k++) { let turn = random() * 6.28; for (let i = 0; i < n; i++) { const at = i / each - 0.5, p = Math.max(0, Math.floor(at)), q = Math.min(vowels.length - 1, p + 1), mix = Math.min(1, Math.max(0, (at - p - 0.3) / 0.4)); let gain = 0.004; for (const f of [0, 1]) { const tone = (VOWEL[vowels[p]][f] * (1 - mix) + VOWEL[vowels[q]][f] * mix) * shift, d = (k * pitch - tone) / (90 + 60 * f); gain += Math.exp(-0.5 * d * d) / (1 + f * 1.5); } turn += (6.28318 * k * pitch * (1 + 0.02 * Math.sin(i / 4000))) / RATE; out[i] += gain * Math.sin(turn) * 0.1 * Math.min(1, i / 500, (n - i) / 500); } }
  return out;
}
const room = (x, before = 0.8, after = 2, level = 0.0008) => { const y = new Float32Array(Math.floor((before + after) * RATE) + x.length); for (let i = 0; i < y.length; i++) y[i] = (random() * 2 - 1) * level; x.forEach((v, i) => { y[Math.floor(before * RATE) + i] += v; }); return y; };
const hear = (y, pause = 1, size = 1024) => { const ear = new Ear(pause); for (let i = 0; i < y.length && ear.state !== 'done'; i += size) ear.feed(y.slice(i, i + size)); return ear; };
const teach = (id, vowels, n = 3, o) => { const takes = Array.from({ length: n }, () => features(say(vowels, o))); return { id, takes, spread: spread(takes) }; };

test('it recognises phrases that are said a little differently each time', () => {
  seed = 11; const phrases = ['aiu', 'uoa', 'iei', 'oau', 'eaio', 'aaa'].map(v => teach(v, v)); let right = 0, wrong = 0;
  for (let i = 0; i < 42; i++) { const p = phrases[i % 6].id, r = recognise(features(say(p, { slow: near(1, 0.35) })), phrases); assert.ok(r.ids.includes(p)); if (r.act === 'say') r.ids[0] === p ? right++ : wrong++; }
  assert.ok(right >= 36, `${right} right`); assert.equal(wrong, 0);
});
test('it does not speak for a sound it was never taught', () => {
  seed = 5; const phrases = ['aiu', 'uoa', 'iei'].map(v => teach(v, v)); let spoken = 0; for (let i = 0; i < 18; i++) if (recognise(features(say(['ooe', 'eua', 'uuu'][i % 3])), phrases).act === 'say') spoken++; assert.ok(spoken <= 1, String(spoken));
  const noise = Float32Array.from({ length: RATE }, () => random() - 0.5); assert.notEqual(recognise(features(noise), phrases).act, 'say');
});
test('it asks when two phrases sound alike, and warns about them', () => {
  seed = 3; const a = teach('a', 'aiu'), b = teach('b', 'aiu'), c = teach('c', 'oeo'); for (let i = 0; i < 5; i++) assert.equal(recognise(features(say('aiu')), [a, b, c]).act, 'ask');
  assert.deepEqual(alike(a.takes, [b, c]), ['b']);
});
test('“always ask” never speaks by itself, and one phrase alone also works', () => {
  seed = 9; const p = teach('x', 'aiu'), s = features(say('aiu')); assert.equal(recognise(s, [p], SURE.always).act, 'ask'); assert.equal(recognise(s, [p]).act, 'say'); assert.deepEqual(recognise(s, []), { act: 'none', ids: [] });
});
test('the same sound has no distance, and a slower one stays closer than another word', () => {
  seed = 2; const a = features(say('aiu')), slow = features(say('aiu', { slow: 1.5 })), other = features(say('uoi')); assert.equal(distance(a, a), 0); assert.ok(distance(a, slow) < distance(a, other)); assert.equal(distance(a, other, 1), Infinity);
  assert.ok(features(new Float32Array(100)).data.every(Number.isFinite)); assert.ok(features(new Float32Array(16000)).data.every(Number.isFinite));
});
test('it finds the phrase between the silences', () => {
  seed = 7; const x = say('aiua'), y = room(x), ear = hear(y); assert.equal(ear.state, 'done'); const got = ear.take();
  assert.ok(Math.abs(got.length - x.length) < 0.35 * RATE, `${got.length} for ${x.length}`); assert.equal(hear(y, 1, 300).take().length, got.length);
});
test('a pause inside the phrase does not end it, if the person needs longer pauses', () => {
  seed = 8; const one = say('ai'), two = say('uo'), y = new Float32Array(room(one, 0.8, 0.9).length + two.length + 4 * RATE); y.set(room(one, 0.8, 0.9)); y.set(room(two, 0, 4), room(one, 0.8, 0.9).length);
  assert.ok(hear(y, 0.7).take().length < 0.9 * RATE); assert.ok(hear(y, 2).take().length > 1.5 * RATE);
});
test('silence and a click are not a phrase', () => {
  seed = 4; assert.equal(hear(room(new Float32Array(0), 3, 1)).take(), null); const click = new Float32Array(400).fill(0.4); assert.equal(hear(room(click)).take(), null);
});
test('sound from any microphone speed arrives the same', () => {
  for (const rate of [48000, 44100, 8000]) {
    const x = Float32Array.from({ length: rate }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / rate)), f = resampler(rate), out = []; for (let i = 0; i < x.length; i += 777) out.push(...f(x.slice(i, i + 777)));
    assert.ok(Math.abs(out.length - RATE) < 60, `${rate}: ${out.length}`); let cross = 0; for (let i = 1; i < out.length; i++) if (out[i - 1] < 0 && out[i] >= 0) cross++; assert.ok(Math.abs(cross - 440) <= 2, `${rate}: ${cross}`); const top = Math.max(...out.slice(500, 8000)); assert.ok(top > 0.93 && top < 1.07, `${rate}: ${top}`);
  }
});
test('a backup brings everything back, and a wrong file is refused', () => {
  const pcm = toPcm(Float32Array.from([0, 0.5, -1, 1])), file = toFile([{ id: 'x', text: 'වතුර', voice: pcm, takes: [pcm, pcm] }], { rate: 1.2 }), back = fromFile(file);
  assert.equal(back.phrases[0].text, 'වතුර'); assert.deepEqual(back.phrases[0].takes[1], pcm); assert.deepEqual([...fromPcm(back.phrases[0].voice)].map(v => +v.toFixed(2)), [0, 0.5, -1, 1]); assert.equal(back.settings.rate, 1.2);
  for (const bad of ['x', '{}', '[]', 'null', '{"app":"clearsay"}']) assert.throws(() => fromFile(bad), /not a clearsay backup/);
});
