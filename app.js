'use strict';
(async () => {
  const $ = id => document.getElementById(id), IDEAS = ['Can I have some water?', 'I need help, please.', 'I am in pain.', 'I need the toilet.', 'Yes.', 'No.', 'I am hungry.', 'I am cold.', 'Please call my family.', 'Thank you.', 'I speak slowly. Please give me a moment.', 'Please say that again.'];
  const settings = { uri: '', rate: 1, pause: 1.2, sure: 'normal', keep: false }; let phrases = [], saved = true, last = null, draft = null, busy = 0;

  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
    e.append(...kids.flat().filter(k => k != null && k !== false)); return e;
  }
  const tell = s => { $('live').textContent = ''; setTimeout(() => { $('live').textContent = s; }, 30); };
  /** A shaky hand often taps twice. The second tap within half a second does nothing. */
  const once = work => { let t = -Infinity; return e => { if (performance.now() - t < 500) return; t = performance.now(); work(e); }; };

  // Phrases: { id, text, voice: Int16Array | null, takes: [Int16Array] }, with heard and spread worked out from the takes
  const ready = p => { p.heard ??= []; while (p.heard.length > p.takes.length) p.heard.pop(); for (let i = p.heard.length; i < p.takes.length; i++) p.heard.push(features(fromPcm(p.takes[i]))); p.spread = spread(p.heard); return p; };
  const keepAll = () => Promise.all([store.put('phrases', phrases.map(({ id, text, voice, takes }) => ({ id, text, voice, takes }))), store.put('settings', { ...settings })]).catch(() => { saved = false; note('There is no space left on this device, so the last change is not saved.'); });
  const known = () => phrases.filter(p => p.heard.length).map(p => ({ id: p.id, takes: p.heard, spread: p.spread })), find = id => phrases.find(p => p.id === id);
  function learn(p, pcm) { p.takes.push(pcm); if (p.takes.length > 10) { p.takes.shift(); p.heard.shift(); } ready(p); keepAll(); }

  // Pages
  async function go() {
    await mic.stop(); voice.quiet(); busy++; const [page, id] = location.hash.slice(1).split('/'), name = { phrases: 'phrases', settings: 'settings', teach: 'teach' }[page] || (phrases.length ? 'talk' : 'start');
    document.querySelectorAll('.view').forEach(v => { v.hidden = v.id !== 'v-' + name; }); document.querySelectorAll('nav a').forEach(a => (a.hash === '#' + page ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
    ({ talk: showTalk, phrases: showList, teach: () => showTeach(id), settings: showSettings }[name] || (() => {}))();
    scrollTo(0, 0); if (go.moved) document.querySelector(`#v-${name} h1`).focus({ preventScroll: true }); go.moved = true;
  }

  // Talking
  function state(s, word, hint = '') { $('bubble').dataset.state = s; $('word').textContent = word; $('word').style.setProperty('--n', Math.max(4, ...word.split(/\s+/).map(w => w.length))); $('word').className = word.length > 90 ? 'longer' : word.length > 34 ? 'long' : word.length > 10 ? 'mid' : ''; $('hint').textContent = hint; $('talk').hidden = false; $('choices').hidden = true; $('after').toggleAttribute('data-off', s !== 'said'); }
  function showTalk() {
    state('ready', 'Talk', known().length ? 'Tap, then say it your way' : 'Teach it how you say your phrases first'); last = null;
    $('tiles').replaceChildren(...phrases.map(p => h('li', null, h('button', { type: 'button', onclick: once(() => (last?.pick ? picked(p) : speak(p))) }, p.text))));
  }
  async function listen() {
    if (!known().length) { location.hash = 'phrases'; return; }
    const turn = ++busy; voice.quiet(); last = null; state('wait', 'Wait', ''); tell('');
    const r = await mic.listen({ pause: +settings.pause, each: ear => { if (turn !== busy) return; if (ear.levels.length >= 30 && $('bubble').dataset.state === 'wait') { state('listening', 'Listening', 'Tap when you have finished'); tell('Listening'); } bars($('bars'), ear); } });
    if (turn !== busy) return;
    if (!r.sound) { state('ready', 'Talk', r.problem || 'Tap, then say it your way'); if (r.problem) tell(r.problem); return; }
    const pcm = toPcm(r.sound), a = recognise(features(fromPcm(pcm)), known(), SURE[settings.sure]); last = { pcm, ids: a.ids };
    if (a.act === 'say') return speak(find(a.ids[0]), turn);
    ask(a.act === 'none' ? 'I did not recognise that. Did you mean one of these?' : 'Which one?');
  }
  function bars(box, ear) { if (box.children.length !== 9) box.replaceChildren(...Array.from({ length: 9 }, () => h('i'))); [...box.children].forEach((b, i) => { b.style.transform = `scaleY(${Math.max(0.08, ear.level * (1 - Math.abs(i - 4) / 6) * (0.75 + 0.25 * Math.sin(ear.levels.length / 5 + i * 1.7)))})`; }); }
  function ask(title, ids = last.ids) {
    $('bubble').dataset.state = 'ask'; $('talk').hidden = true; $('choices').hidden = false; $('after').dataset.off = ''; $('which').textContent = title; last.pick = true;
    $('choices').querySelector('ul').replaceChildren(...ids.map(find).filter(Boolean).map(p => h('li', null, h('button', { type: 'button', onclick: once(() => picked(p)) }, p.text))), h('li', null, h('button', { type: 'button', class: 'none', onclick: once(() => { state('ready', 'Talk', 'Or tap the right phrase below. It will remember.'); last.pick = true; $('talk').focus(); }) }, 'None of these')));
    tell(`${title} ${ids.map(find).filter(Boolean).map(p => p.text).join(' ')}`); $('choices').querySelector('button').focus();
  }
  /** The person says which phrase it was, so this way of saying it is remembered. */
  function picked(p) { const pcm = last?.pcm; last = null; if (pcm) learn(p, pcm); speak(p, undefined, Boolean(pcm)); }
  async function speak(p, turn = ++busy, learned = false) {
    const heard = last; state('said', p.text, learned ? 'It will remember how you said this.' : ''); last = { ...heard, phrase: p, pick: false }; $('wrong').hidden = !heard?.pcm; $('again').focus({ preventScroll: true }); if (scrollY > 80) scrollTo({ top: 0 });
    const ok = await voice.say(p, settings); if (turn !== busy) return;
    if (!ok) $('hint').textContent = 'This device has no voice. Show the screen, or record a clear voice for this phrase.';
    else if (settings.keep && heard?.pcm) { await new Promise(r => setTimeout(r, 700)); if (turn === busy) listen(); }
  }
  $('talk').addEventListener('click', once(() => { const s = $('bubble').dataset.state; if (s === 'listening') mic.stop(true); else if (s === 'wait') { busy++; mic.stop(); state('ready', 'Talk', 'Tap, then say it your way'); } else listen(); }));
  $('again').addEventListener('click', once(() => { const l = last; if (!l?.phrase) return; busy++; voice.say(l.phrase, settings); }));
  $('wrong').addEventListener('click', once(() => { busy++; voice.quiet(); const no = last.phrase.id; ask('What did you mean?', last.ids.filter(i => i !== no).concat(phrases.map(p => p.id).filter(i => i !== no && !last.ids.includes(i))).slice(0, 5)); }));

  // All phrases
  function showList() {
    $('list').replaceChildren(...phrases.map((p, i) => h('li', null, h('p', null, h('b', null, p.text), h('span', null, p.takes.length ? `${p.takes.length} ${p.takes.length === 1 ? 'recording' : 'recordings'} of how you say it` : 'Only works by tapping')), h('div', { class: 'row' }, h('a', { class: 'plain', href: `#teach/${p.id}`, 'aria-label': `Change ${p.text}` }, p.takes.length ? 'Change' : 'Teach it'), i ? h('button', { type: 'button', class: 'plain', 'aria-label': `Move ${p.text} up`, onclick: () => { phrases.splice(i - 1, 0, ...phrases.splice(i, 1)); keepAll(); showList(); $('list').children[i - 1].querySelector('a').focus(); } }, 'Move up') : ''))));
    if (!phrases.length) $('list').append(h('li', null, h('p', null, 'No phrases yet.')));
  }

  // Teaching
  function showTeach(id) {
    const p = find(id); draft = { id: p?.id, voice: p?.voice || null, takes: p ? [...p.takes] : [], heard: p ? [...p.heard] : [], rec: null };
    $('teachtitle').textContent = p ? 'Change a phrase' : 'Add a phrase'; $('text').value = p?.text || ''; $('remove').hidden = !p; $('teachbad').hidden = true; $('remove').textContent = 'Delete this phrase';
    const have = new Set(phrases.map(q => q.text)); $('ideas').hidden = Boolean(p); $('ideas').querySelector('ul').replaceChildren(...IDEAS.filter(t => !have.has(t)).map(t => h('li', null, h('button', { type: 'button', onclick: () => { $('text').value = t; $('text').dispatchEvent(new Event('input')); $('hearit').focus(); } }, t)))); drawTeach();
  }
  function drawTeach(say) {
    const n = draft.takes.length, dev = voice.pick(settings.uri);
    $('voicenote').textContent = draft.voice ? 'With the clear voice you recorded.' : dev ? `With the voice of this device (${dev.name.replace(/^Microsoft | - .*$/g, '')}).` : 'This device has no voice. Ask someone to record the phrase clearly.'; $('unclear').hidden = !draft.voice || !dev; $('clear').textContent = draft.voice ? 'Record it again' : 'Record a clear voice instead'; $('hearit').hidden = !draft.voice && !dev;
    $('takenote').textContent = say || (n === 0 ? 'Say the whole phrase, a short word or just a sound. It only has to be the same each time.' : n < 3 ? `Good. ${3 - n} more.` : n === 3 ? 'That is enough. A few more on another day make it better.' : `${n} recordings.`);
    $('takes').replaceChildren(...draft.takes.map((t, i) => h('li', null, h('button', { type: 'button', class: 'plain', onclick: () => voice.play(t), 'aria-label': `Play recording ${i + 1}` }, `Play ${i + 1}`), h('button', { type: 'button', class: 'plain', 'aria-label': `Delete recording ${i + 1}`, onclick: () => { draft.takes.splice(i, 1); draft.heard.splice(i, 1); drawTeach(); $('record').focus(); } }, 'Delete'))));
    $('record').disabled = n >= 10 && !draft.rec; const odd = strange(draft.heard), twin = n >= 2 ? alike(draft.heard, phrases.filter(p => p.id !== draft.id && p.heard.length).map(p => ({ id: p.id, takes: p.heard, spread: p.spread }))) : [];
    $('warn').hidden = odd < 0 && !twin.length; $('warn').textContent = odd >= 0 ? `Recording ${odd + 1} sounds different from the others. Play it, and delete it if something went wrong.` : twin.length ? `This sounds a lot like “${find(twin[0]).text}”. It will often ask which one you mean. Another sound for one of them would help.` : '';
  }
  /** The recording that does not fit the others, or -1. */
  function strange(list) { if (list.length < 3) return -1; const D = list.map((a, i) => { const d = list.filter((_, j) => j !== i).map(b => Math.min(99, distance(a, b))).sort((x, y) => x - y); return d[(d.length - 1) >> 1]; }), o = [...D].sort((a, b) => a - b), mid = o[(o.length - 1) >> 1], top = Math.max(...D); return top > mid * 1.6 ? D.indexOf(top) : -1; }
  async function record(clear) {
    if (draft.rec) { mic.stop(true); return; }
    const d = draft, box = $('rec').querySelector('.bars'); d.rec = clear ? 'clear' : 'own'; voice.quiet(); $('record').dataset.on = ''; $('recword').textContent = 'Wait'; $('clear').disabled = !clear;
    const r = await mic.listen({ pause: +settings.pause, each: ear => { if (ear.levels.length >= 30) $('recword').textContent = clear ? 'Say it clearly' : 'Listening'; bars(box, ear); } });
    delete $('record').dataset.on; $('recword').textContent = 'Record'; $('clear').disabled = false; box.replaceChildren(); d.rec = null; if (d !== draft || location.hash.slice(1, 6) !== 'teach') return;
    if (!r.sound) return drawTeach(r.problem); const pcm = toPcm(r.sound); if (clear) { d.voice = pcm; drawTeach('The clear voice is recorded.'); return; }
    d.takes.push(pcm); d.heard.push(features(fromPcm(pcm))); drawTeach();
  }
  $('record').addEventListener('click', once(() => record(false))); $('clear').addEventListener('click', once(() => record(true))); $('unclear').addEventListener('click', () => { draft.voice = null; drawTeach(); });
  $('hearit').addEventListener('click', once(() => { const text = $('text').value.trim(); if (!text && !draft.voice) return $('text').focus(); voice.say({ text, voice: draft.voice }, settings); }));
  $('teach').addEventListener('submit', async e => {
    e.preventDefault(); const text = $('text').value.trim(), bad = s => { $('teachbad').textContent = s; $('teachbad').hidden = !s; };
    if (!text) { bad('Write what it should say.'); return $('text').focus(); } if (draft.takes.length === 1) return bad('Record it at least twice, or delete the recording to use this phrase only by tapping.');
    const p = find(draft.id) || { id: crypto.randomUUID?.() || `${Date.now()}${Math.random()}` }; Object.assign(p, { text, voice: draft.voice, takes: draft.takes, heard: draft.heard }); if (!find(p.id)) phrases.push(p); ready(p); await keepAll(); location.hash = phrases.length === 1 ? '' : 'phrases';
  });
  $('text').addEventListener('input', () => { $('teachbad').hidden = true; });
  const sureFirst = (b, text, work) => b.addEventListener('click', () => { if (b.dataset.sure) { delete b.dataset.sure; work(); } else { const was = b.textContent; b.dataset.sure = 1; b.textContent = text; setTimeout(() => { if (b.dataset.sure) { delete b.dataset.sure; b.textContent = was; } }, 5000); } });
  sureFirst($('remove'), 'Really delete it?', async () => { phrases = phrases.filter(p => p.id !== draft.id); await keepAll(); location.hash = 'phrases'; });

  // Settings
  const note = s => { $('setnote').textContent = s; $('setnote').hidden = !s; };
  function voices() { const all = voice.list(), names = new Intl.DisplayNames(['en'], { type: 'language' }), name = l => { try { return names.of(l.replace('_', '-')); } catch { return l; } }, now = voice.pick(settings.uri)?.voiceURI; $('uri').replaceChildren(...(all.length ? all.map(v => h('option', { value: v.voiceURI, selected: v.voiceURI === now }, `${name(v.lang)}: ${v.name.replace(/^Microsoft | - .*$/g, '')}`)) : [h('option', { value: '' }, 'This device has no voice')])); }
  function showSettings() { voices(); for (const k of ['rate', 'pause', 'sure']) $(k).value = settings[k]; $('keep').checked = settings.keep; note(saved ? '' : 'This browser cannot save your phrases. They are gone when you close the page.'); }
  self.speechSynthesis?.addEventListener?.('voiceschanged', () => { if (!$('v-settings').hidden) voices(); if (!$('v-teach').hidden && draft && !draft.rec) drawTeach(); });
  for (const k of ['uri', 'rate', 'pause', 'sure', 'keep']) $(k).addEventListener('change', e => { settings[k] = k === 'keep' ? e.target.checked : k === 'uri' || k === 'sure' ? e.target.value : +e.target.value; keepAll(); });
  $('tryvoice').addEventListener('click', once(async () => { if (!(await voice.say({ text: phrases[0]?.text || 'This is how I sound.' }, settings))) note('This device has no voice. Record a clear voice for each phrase instead.'); }));
  $('backup').addEventListener('click', () => { const a = h('a', { download: `clearsay-${new Date().toISOString().slice(0, 10)}.json`, href: URL.createObjectURL(new Blob([toFile(phrases, settings)], { type: 'application/json' })) }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); note('The copy is in your downloads.'); });
  $('restore').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return; let d; try { d = fromFile(await f.text()); } catch (x) { return note(x.message); }
    let n = 0; for (const p of d.phrases) if (!phrases.some(q => q.text === p.text)) { phrases.push(ready({ ...p, id: crypto.randomUUID?.() || `${Date.now()}${Math.random()}` })); n++; }
    for (const k in settings) if (typeof d.settings[k] === typeof settings[k]) settings[k] = d.settings[k]; await keepAll(); showSettings(); note(`${n} ${n === 1 ? 'phrase is' : 'phrases are'} added.${n < d.phrases.length ? ' The others were already here.' : ''}`);
  });
  sureFirst($('wipe'), 'Really delete everything?', async () => { phrases = []; await store.clear(); $('wipe').textContent = 'Delete everything'; note('Everything is deleted.'); });

  // Start
  saved = await store.open(); const s = await store.get('settings').catch(() => null); if (s) Object.assign(settings, s); phrases = (await store.get('phrases').catch(() => null)) || []; phrases.forEach(ready);
  navigator.storage?.persist?.().catch(() => {}); addEventListener('hashchange', go); addEventListener('visibilitychange', () => { if (document.hidden) { mic.stop(); if ($('bubble').dataset.state === 'listening' || $('bubble').dataset.state === 'wait') state('ready', 'Talk', 'Tap, then say it your way'); } }); await go();
  document.documentElement.dataset.ready = '';
  if ('serviceWorker' in navigator && isSecureContext && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
