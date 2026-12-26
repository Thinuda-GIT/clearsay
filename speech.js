'use strict';
// The microphone, and speaking out loud.

const mic = {
  /** Listens until Ear hears a whole phrase. Gives { sound } or { problem }. each(ear) is called about 15 times a second. */
  async listen({ pause, wait = 9, each = () => {} }) {
    await this.stop(); const me = (this.now = { over: false }); let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true } }); } catch (e) { return { problem: e.name === 'NotFoundError' ? 'This device has no microphone. You can still tap a phrase.' : 'clearsay needs the microphone to hear you. Allow it in the browser, or tap a phrase instead.' }; }
    if (me.over) { stream.getTracks().forEach(t => t.stop()); return { problem: '' }; }
    let audio, source; try { audio = new AudioContext({ sampleRate: RATE }); source = audio.createMediaStreamSource(stream); } catch { audio?.close(); audio = new AudioContext(); source = audio.createMediaStreamSource(stream); } // some browsers want the speed of the microphone
    const code = "registerProcessor('tap', class extends AudioWorkletProcessor { constructor() { super(); this.all = new Float32Array(1024); this.n = 0; } process(i) { const x = i[0][0]; if (x) for (const v of x) { this.all[this.n++] = v; if (this.n === 1024) { this.port.postMessage(this.all.slice()); this.n = 0; } } return true; } });";
    await audio.audioWorklet.addModule('data:text/javascript,' + encodeURIComponent(code)); audio.resume(); // a data address also works when the page is opened as a file
    if (me.over) { stream.getTracks().forEach(t => t.stop()); audio.close(); return { problem: '' }; }
    const ear = new Ear(pause), node = new AudioWorkletNode(audio, 'tap', { numberOfOutputs: 0 }), slower = audio.sampleRate === RATE ? x => x : resampler(audio.sampleRate);
    return new Promise(done => {
      const end = result => { if (me.over) return; me.over = true; node.port.onmessage = null; stream.getTracks().forEach(t => t.stop()); audio.close(); done(result); };
      const finish = () => { const sound = ear.take(); end(sound ? { sound } : { problem: ear.from === null ? (ear.loudest < -70 ? 'The microphone gives no sound. Is it switched off?' : 'I did not hear anything. Try again, a little closer.') : 'That was very short. Try again.' }); };
      me.end = keep => (keep ? finish() : end({ problem: '' }));
      node.port.onmessage = e => { const state = ear.feed(slower(e.data)); each(ear); if (state === 'done' || state === 'quiet' && ear.levels.length > wait * 100) finish(); };
      source.connect(node); stream.getAudioTracks()[0].onended = finish;
    });
  },
  /** Stop now. With keep, what was heard so far still counts. */
  async stop(keep = false) { const n = this.now; if (n && !n.over) { if (n.end) n.end(keep); else n.over = true; } },
};

/** Changes sound from any speed to 16,000 numbers a second, piece by piece. */
function resampler(rate) {
  const step = rate / 16000, half = Math.ceil(12 * step), cut = Math.min(1, 1 / step) * 0.95; let rest = new Float32Array(half), at = half;
  return chunk => {
    const all = new Float32Array(rest.length + chunk.length); all.set(rest); all.set(chunk, rest.length); const out = [];
    for (; at + half < all.length; at += step) { const mid = Math.floor(at); let sum = 0; for (let i = mid - half + 1; i <= mid + half; i++) { const t = i - at, x = Math.PI * t * cut; sum += (all[i] || 0) * (Math.abs(x) < 1e-6 ? 1 : Math.sin(x) / x) * cut * (0.5 + 0.5 * Math.cos((Math.PI * t) / (half + 1))); } out.push(sum); }
    const drop = Math.max(0, Math.floor(at) - half); rest = all.slice(drop); at -= drop; return Float32Array.from(out);
  };
}

const voice = {
  list: () => (self.speechSynthesis?.getVoices() || []).slice().sort((a, b) => a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name)),
  pick(uri) { const all = this.list(), lang = (navigator.language || 'en').slice(0, 2); return all.find(v => v.voiceURI === uri) || all.find(v => v.lang.startsWith(lang) && v.default) || all.find(v => v.lang.startsWith(lang)) || all.find(v => v.default) || all[0] || null; },
  /** Says a phrase: with a recording if there is one, otherwise with the voice of the device. Gives false when neither works. */
  async say(phrase, { uri, rate = 1 } = {}) {
    this.quiet();
    if (phrase.voice) return this.play(phrase.voice);
    const v = this.pick(uri); if (!v) return false;
    return new Promise(done => {
      const u = new SpeechSynthesisUtterance(phrase.text); u.voice = v; u.lang = v.lang; u.rate = rate; const over = ok => { clearTimeout(limit); done(ok); }, limit = setTimeout(() => over(true), 3000 + phrase.text.length * 250);
      u.onend = () => over(true); u.onerror = e => over(e.error === 'interrupted' || e.error === 'canceled'); this.current = u; speechSynthesis.speak(u);
    });
  },
  play(pcm) {
    return new Promise(done => { const a = (this.audio = new AudioContext()), b = a.createBuffer(1, Math.max(1, pcm.length), RATE), s = a.createBufferSource(); let top = 1; for (const x of pcm) top = Math.max(top, Math.abs(x)); b.getChannelData(0).set(Float32Array.from(pcm, x => (x / top) * 0.9)); s.buffer = b; s.connect(a.destination); s.onended = () => { a.close(); done(true); }; a.resume(); s.start(); });
  },
  quiet() { self.speechSynthesis?.cancel(); if (this.audio?.state === 'running') this.audio.close(); },
};

const toPcm = x => Int16Array.from(x, v => Math.max(-32768, Math.min(32767, Math.round(v * 32767)))), fromPcm = x => Float32Array.from(x, v => v / 32767);
if (typeof module !== 'undefined') module.exports = { resampler, toPcm, fromPcm };
