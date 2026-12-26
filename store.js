'use strict';
// Keeps everything on this device, and turns it into a backup file and back.

const store = {
  db: null, memory: new Map(),
  open() {
    return new Promise(done => {
      let r; try { r = indexedDB.open('clearsay', 1); } catch { return done(false); }
      r.onupgradeneeded = () => r.result.createObjectStore('all'); r.onsuccess = () => { this.db = r.result; done(true); }; r.onerror = () => done(false);
    });
  },
  run(mode, work) { return new Promise((done, fail) => { const t = this.db.transaction('all', mode), q = work(t.objectStore('all')); t.oncomplete = () => done(q?.result); t.onerror = t.onabort = () => fail(t.error); }); },
  get(key) { return this.db ? this.run('readonly', s => s.get(key)) : Promise.resolve(this.memory.get(key)); },
  put(key, value) { if (this.db) return this.run('readwrite', s => s.put(value, key)); this.memory.set(key, value); return Promise.resolve(); },
  clear() { if (this.db) return this.run('readwrite', s => s.clear()); this.memory.clear(); return Promise.resolve(); },
};

const pack = pcm => { const b = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
const unpack = s => { const t = atob(s), b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return new Int16Array(b.buffer); };

/** The backup file: plain text, with the recordings inside. */
const toFile = (phrases, settings) => JSON.stringify({ app: 'clearsay', version: 1, settings, phrases: phrases.map(p => ({ text: p.text, voice: p.voice ? pack(p.voice) : null, takes: p.takes.map(pack) })) });
function fromFile(text) {
  let d; try { d = JSON.parse(text); } catch { throw new Error('This is not a clearsay backup.'); }
  if (d?.app !== 'clearsay' || !Array.isArray(d.phrases)) throw new Error('This is not a clearsay backup.');
  try { return { settings: d.settings && typeof d.settings === 'object' ? d.settings : {}, phrases: d.phrases.filter(p => typeof p.text === 'string' && p.text.trim()).map(p => ({ text: p.text.trim().slice(0, 300), voice: p.voice ? unpack(p.voice) : null, takes: (p.takes || []).slice(0, 12).map(unpack) })) }; } catch { throw new Error('This backup is damaged.'); }
}

if (typeof module !== 'undefined') module.exports = { toFile, fromFile };
