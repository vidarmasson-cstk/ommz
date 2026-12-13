// Logn — renderer: scenes, editor, sound, panels. Everything durable goes through window.logn (see preload.js).
(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mq = (q) => { try { return matchMedia(q).matches; } catch (e) { return false; } };
const debounce = (fn, ms) => { let t; const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; d.cancel = () => clearTimeout(t); return d; };
const REDUCE = mq('(prefers-reduced-motion: reduce)');
const DARKPREF = mq('(prefers-color-scheme: dark)');
const COARSE = mq('(pointer: coarse)');
const API = window.logn;
const MAC = API && API.platform === 'darwin';
const MOD = MAC ? 'Cmd' : 'Ctrl';
const FADE_MS = 650;

const app = $('#app'), sc = $('#scroller'), sheet = $('#sheet'), mirror = $('#mirror'), ed = $('#editor');
if (MAC) document.documentElement.classList.add('mac');

// ---------- toast ----------
let toastT;
function toast(msg, ms) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms || 3200); }

// ---------- settings (userData/settings.json) ----------
const FONTS = {
  newsreader: { name: 'Newsreader', css: '"Newsreader","Iowan Old Style",Georgia,serif', file: 'newsreader', scale: 1, lh: 1.62, pdf: 11.5 },
  garamond: { name: 'EB Garamond', css: '"EB Garamond",Garamond,"Iowan Old Style",Georgia,serif', file: 'ebgaramond', scale: 1.1, lh: 1.56, pdf: 12.5 },
  hanken: { name: 'Hanken Grotesk', css: '"Hanken Grotesk",ui-sans-serif,system-ui,sans-serif', file: 'hankengrotesk', scale: 0.94, lh: 1.6, pdf: 11 },
  courier: { name: 'Courier Prime', css: '"Courier Prime","Courier New",Courier,monospace', file: 'courierprime', scale: 0.92, lh: 1.55, pdf: 10.5 }
};
const DEF = { scene: DARKPREF ? 'night' : 'snowfield', motion: !REDUCE, track: 'still-water', music: true, musicVol: 0.55, keys: 'notes', keysVol: 0.6, font: 'newsreader', size: 21, width: 660, fade: !REDUCE, typewriter: true, dim: true, spell: false, fileName: '' };
const S = Object.assign({}, DEF);
const saveSettings = debounce(() => { API.settings.save(S).catch(() => {}); }, 300);

// ---------- grain ----------
(function grain() {
  try {
    const c = document.createElement('canvas'); c.width = c.height = 160; const g = c.getContext('2d');
    const im = g.createImageData(160, 160);
    for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 255; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
    g.putImageData(im, 0, 0);
    $('#grain').style.backgroundImage = `url(${c.toDataURL('image/png')})`;
  } catch (e) {}
})();

// ---------- scenes ----------
const Scene = (() => {
  const base = $('#bgBase'), low = $('#bgLow'), fx = $('#bgFx'), ghost = $('#ghost');
  const gb = base.getContext('2d'), gl = low.getContext('2d'), gf = fx.getContext('2d');
  let cur = null, dpr = 1, fxState = null, lowState = {}, raf = 0, lastFrame = 0, userImg = null, imgTone = 'light';
  const t0 = performance.now();
  function hash(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }
  function size() {
    const W = innerWidth, H = innerHeight; dpr = Math.min(window.devicePixelRatio || 1, 2);
    base.width = fx.width = Math.max(1, Math.round(W * dpr)); base.height = fx.height = Math.max(1, Math.round(H * dpr));
    low.width = Math.max(32, Math.ceil(W / 6)); low.height = Math.max(20, Math.ceil(H / 6));
  }
  function vars(s) {
    if (s.id !== 'image') return { v: s.vars, tone: s.tone };
    return imgTone === 'dark'
      ? { v: { ground: '#111214', ink: '#f2f2f0', caret: '#e6e6e6', accent: '#d8d8d4', sel: 'rgba(255,255,255,.2)' }, tone: 'dark' }
      : { v: { ground: '#e9e9e7', ink: '#151515', caret: '#3b3b3b', accent: '#3b3b3b', sel: 'rgba(0,0,0,.14)' }, tone: 'light' };
  }
  function apply(s) {
    const { v, tone } = vars(s), T = tone === 'dark' ? SceneKit.DARK : SceneKit.LIGHT, st = document.documentElement.style;
    st.setProperty('--ground', v.ground); st.setProperty('--ink', v.ink); st.setProperty('--caret', v.caret); st.setProperty('--accent', v.accent); st.setProperty('--sel', v.sel);
    st.setProperty('--glass', T.glass); st.setProperty('--edge', T.edge); st.setProperty('--ui', T.ui); st.setProperty('--ui-soft', T.uiSoft); st.setProperty('--ui-faint', T.uiFaint); st.setProperty('--shadow', T.shadow);
    st.setProperty('--knob', tone === 'dark' ? '#10141b' : '#ffffff'); st.setProperty('--grain', tone === 'dark' ? '.09' : '.07');
    st.colorScheme = tone; document.documentElement.dataset.tone = tone;
  }
  function drawBase() {
    gb.setTransform(1, 0, 0, 1, 0, 0);
    if (cur.base) cur.base(gb, base.width, base.height, SceneKit.mulberry32(hash(cur.id)), userImg);
    else { gb.fillStyle = vars(cur).v.ground; gb.fillRect(0, 0, base.width, base.height); }
    if (cur.id === 'image' && userImg) { gb.fillStyle = imgTone === 'dark' ? 'rgba(8,9,11,.42)' : 'rgba(250,250,248,.42)'; gb.fillRect(0, 0, base.width, base.height); }
  }
  function frame(now) {
    const t = (now - t0) / 1000 + 40;
    const dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 0.033;
    lastFrame = now;
    if (cur.low) cur.low(gl, low.width, low.height, t, lowState);
    if (cur.fx && fxState) cur.fx.draw(gf, fx.width, fx.height, t, S.motion ? dt : 0, fxState, dpr);
  }
  function loop(now) {
    raf = 0;
    if (!S.motion || !cur || (!cur.low && !cur.fx)) return;
    if (!document.hidden && now - lastFrame >= 32) frame(now);
    raf = requestAnimationFrame(loop);
  }
  function start() { if (!raf && S.motion) { lastFrame = 0; raf = requestAnimationFrame(loop); } }
  function snapshot() {
    try {
      ghost.width = base.width; ghost.height = base.height;
      const g = ghost.getContext('2d'); g.drawImage(base, 0, 0);
      if (!low.hidden) g.drawImage(low, 0, 0, ghost.width, ghost.height);
      if (!fx.hidden) g.drawImage(fx, 0, 0);
      ghost.hidden = false; ghost.style.transition = 'none'; ghost.style.opacity = '1';
      requestAnimationFrame(() => requestAnimationFrame(() => { ghost.style.transition = REDUCE ? 'none' : 'opacity 1.4s ease'; ghost.style.opacity = '0'; }));
      setTimeout(() => { if (ghost.style.opacity === '0') { ghost.hidden = true; ghost.width = ghost.height = 1; } }, 1700);
    } catch (e) {}
  }
  function set(id, instant) {
    let s = SceneKit.list.find((x) => x.id === id);
    if (!s || (s.id === 'image' && !userImg)) s = SceneKit.list.find((x) => x.id === DEF.scene);
    if (cur && !instant) snapshot();
    cur = s; lowState = {}; lastFrame = 0;
    apply(s);
    low.hidden = !s.low; fx.hidden = !s.fx;
    gl.clearRect(0, 0, low.width, low.height); gf.clearRect(0, 0, fx.width, fx.height);
    drawBase();
    fxState = s.fx ? s.fx.init(fx.width, fx.height, Math.random) : null;
    frame(performance.now());
    if (S.motion) start();
    return s.id;
  }
  const resize = debounce(() => { size(); if (cur) { drawBase(); fxState = cur.fx ? cur.fx.init(fx.width, fx.height, Math.random) : null; frame(performance.now()); } }, 160);
  addEventListener('resize', resize);
  function thumb(s, canvas) {
    const w = canvas.width, h = canvas.height, g = canvas.getContext('2d');
    g.clearRect(0, 0, w, h);
    if (s.base) s.base(g, w, h, SceneKit.mulberry32(hash(s.id)), s.id === 'image' ? userImg : null);
    else { g.fillStyle = s.vars.ground; g.fillRect(0, 0, w, h); }
    if (s.low) {
      const c = document.createElement('canvas'); c.width = Math.ceil(w / 4); c.height = Math.ceil(h / 4);
      s.low(c.getContext('2d'), c.width, c.height, 52, {}); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, w, h);
    }
    if (s.fx) { const c = document.createElement('canvas'); c.width = w; c.height = h; const st = s.fx.init(w, h, SceneKit.mulberry32(7)); s.fx.draw(c.getContext('2d'), w, h, 52, 0, st, 0.6); g.drawImage(c, 0, 0); }
  }
  async function setImage(blob) {
    try {
      const url = URL.createObjectURL(blob);
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const c = document.createElement('canvas'); c.width = 24; c.height = 16; const g = c.getContext('2d'); g.drawImage(img, 0, 0, 24, 16);
      const d = g.getImageData(0, 0, 24, 16).data; let L = 0;
      for (let i = 0; i < d.length; i += 4) L += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      imgTone = L / (d.length / 4) < 120 ? 'dark' : 'light';
      userImg = img; return true;
    } catch (e) { return false; }
  }
  function setMotion(on) { if (on) start(); else { if (raf) cancelAnimationFrame(raf); raf = 0; } }
  size();
  return { set, thumb, setImage, setMotion, hasImage: () => !!userImg, current: () => cur && cur.id };
})();

// ---------- typography & effects ----------
function applyType() {
  const F = FONTS[S.font], st = document.documentElement.style;
  st.setProperty('--f-write', F.css);
  st.setProperty('--fs', (S.size * F.scale).toFixed(2) + 'px');
  st.setProperty('--lh', String(F.lh));
  st.setProperty('--measure', S.width + 'px');
  st.setProperty('--fade', (S.fade ? FADE_MS : 0) + 'ms');
  app.classList.toggle('tw', !!S.typewriter);
  ed.spellcheck = !!S.spell;
  requestAnimationFrame(() => { Ed.render(); Ed.keepCaret(true, true); });
}

// ---------- words ----------
const WELCOME = [
  'Logn',
  '',
  'Logn is the Icelandic word for a windless calm, the moment the water goes still. This is a quiet room for writing.',
  '',
  'Start typing and everything else fades away. Move the mouse to bring the controls back.',
  '',
  'Scene changes what sits behind the page. Sound picks the music, from slow piano and lofi beats to synthwave, bossa nova and rain on a roof. Keys sets how your typing sounds; with Musical notes, every key plays a note in the key of the music. Page holds the typeface, text size, line length and the typing effects.',
  '',
  'Every draft is saved as you type, as a plain text file in your Logn folder, named after its first line. Drafts lists them and lets you open or move the folder. Save a copy writes a .txt, .md or PDF file wherever you like.',
  '',
  `${MOD}+N starts a new draft, ${MOD}+O opens Drafts and ${MOD}+Shift+S saves a copy. ${MOD}+1 to 4 open Scene, Sound, Keys and Page. Esc shows or hides the controls.`,
  '',
  'This note is not saved unless you change it. Start a new draft whenever you are ready.'
].join('\n');
function countWords(t) { const m = t.match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu); return m ? m.length : 0; }
function titleOf(t) { const line = (t.split('\n').find((l) => l.trim()) || '').trim().replace(/^#+\s*/, ''); return line ? (line.length > 64 ? line.slice(0, 62).trimEnd() + '…' : line) : 'Untitled draft'; }
const nf = new Intl.NumberFormat();

// ---------- drafts on disk ----------
// curId is the draft's file name in the folder; null means a new draft that has no file yet.
const D = {
  list: [], folder: '', display: '',
  curId: null, pending: { text: '', goal: 0, welcome: false },
  lastSaved: '', saving: false, again: false, lastTyped: 0, goneWarned: false, gen: 0
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// finish any save in flight, then save once more; used before switching drafts, quitting or exporting
async function flushSave(rename) { saveSoon.cancel(); while (D.saving) await sleep(25); await saveNow({ rename: rename !== false }); while (D.saving) await sleep(25); }
const PENDING = '~new';
function curKey() { return D.curId || PENDING; }
function curEntry() { return D.curId ? D.list.find((d) => d.id === D.curId) : null; }
function curGoal() { const e = curEntry(); return e ? e.goal || 0 : D.pending.goal || 0; }
function setSaveState(txt, err) { const s = $('#saveState'); s.textContent = txt; s.classList.toggle('err', !!err); }
async function refreshList() {
  try { D.list = await API.drafts.list(); } catch (e) { D.list = []; }
  return D.list;
}
const saveSoon = debounce(() => saveNow(), 450);
async function saveNow(opts) {
  opts = opts || {};
  const text = ed.value;
  if (!D.curId) {
    if (!text.trim()) { setSaveState(''); return; }
    if (D.pending.welcome && text === WELCOME) { setSaveState(''); return; }
  } else if (text === D.lastSaved && !opts.rename) { setSaveState('Saved'); return; }
  if (D.saving) { D.again = opts.rename ? 'rename' : (D.again || true); return; }
  D.saving = true; setSaveState('Saving');
  const gen = D.gen;
  try {
    const rename = !!opts.rename || Ed.curPara > 0;
    if (!D.curId) {
      const r = await API.drafts.create(text);
      if (D.pending.goal) await API.drafts.setGoal(r.id, D.pending.goal);
      if (gen === D.gen) { moveKey(PENDING, r.id); D.curId = r.id; D.pending = { text: '', goal: 0, welcome: false }; }
    } else {
      const r = await API.drafts.write(D.curId, text, { rename, unchanged: text === D.lastSaved });
      if (gen === D.gen && r.id !== D.curId) { moveKey(D.curId, r.id); D.curId = r.id; }
    }
    if (gen === D.gen) { D.lastSaved = text; D.goneWarned = false; }
    setSaveState(ed.value === text ? 'Saved' : 'Saving');
    await refreshList();
    if (openPanel === 'drafts') renderDrafts();
  } catch (err) {
    setSaveState('Not saved', true);
    toast("Couldn't save to disk. " + String((err && err.message) || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 5000);
  } finally {
    const again = D.again; D.saving = false; D.again = false;
    if (again) saveNow({ rename: again === 'rename' });
  }
}
function moveKey(from, to) { if (Stats.base[from] != null) { Stats.base[to] = Stats.base[from]; delete Stats.base[from]; } }

function loadIntoEditor(text, caret) {
  ed.value = text;
  Ed.reset();
  const pos = caret != null ? clamp(caret, 0, ed.value.length) : ed.value.length;
  try { ed.setSelectionRange(pos, pos); } catch (err) {}
  Ed.render();
  requestAnimationFrame(() => Ed.keepCaret(true, true));
}
async function openDraft(id, opts) {
  opts = opts || {};
  if (D.curId !== id || opts.fresh) await flushSave(true);
  D.gen++;
  let text = '';
  if (id) {
    const r = await API.drafts.read(id).catch(() => ({ text: null }));
    if (r.text == null) { toast("That draft's file isn't in your Logn folder any more."); await refreshList(); renderDrafts(); return false; }
    text = r.text;
  } else text = opts.text || '';
  D.curId = id || null;
  if (!id) D.pending = { text, goal: 0, welcome: !!opts.welcome };
  D.lastSaved = id ? text : '';
  API.drafts.setCurrent(D.curId).catch(() => {});
  loadIntoEditor(text, opts.caret);
  const words = countWords(text);
  if (Stats.base[curKey()] == null) Stats.base[curKey()] = words;
  Stats.goalHit = curGoal() > 0 && words >= curGoal();
  setSaveState(id ? 'Saved' : '');
  updateStats(true); renderDrafts(); renderSave(); syncGoalInput();
  if (!opts.noFocus) focusEditor();
  return true;
}
async function newDraft() { await openDraft(null, { text: '', fresh: true }); closePanel(); }
function focusEditor() { try { ed.focus({ preventScroll: true }); } catch (e) { ed.focus(); } }

// changes made outside Logn: another editor, a sync service, Finder
const onDiskChange = debounce(async () => {
  await refreshList();
  if (openPanel === 'drafts') renderDrafts();
  if (!D.curId || D.saving) return;
  if (!D.list.some((d) => d.id === D.curId)) {
    if (Date.now() - D.lastTyped > 1500 && D.saving) return;
    if (!D.goneWarned) { D.goneWarned = true; toast("This draft's file was moved or deleted outside Logn. Keep writing and it is saved again.", 5200); }
    D.lastSaved = '\u0000'; saveSoon();
    return;
  }
  const r = await API.drafts.read(D.curId).catch(() => ({ text: null }));
  if (r.text == null || r.text === D.lastSaved || r.text === ed.value) return;
  if (Date.now() - D.lastTyped < 3000) return; // you're mid-sentence; your version is saved next
  const caret = ed.selectionEnd;
  D.lastSaved = r.text;
  loadIntoEditor(r.text, caret);
  updateStats(true);
  toast('Updated from the file on disk');
}, 250);

// ---------- editor ----------
const Ed = {
  fresh: [], nodes: [], cache: [], prev: '', focused: false, manual: false, target: null, animating: false, pointer: false,
  lastKeyAt: 0, lastBackAt: 0, curPara: 0,
  esc(s) { return s.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;')); },
  para(p, start, co, fr, now) {
    if (!fr.length && co < 0) return p.length ? this.esc(p) : '<br>';
    const ages = new Map(); for (const f of fr) ages.set(f.pos - start, now - f.t);
    let out = '', seg = 0;
    for (let k = 0; k <= p.length; k++) {
      if (k === co) { out += this.esc(p.slice(seg, k)) + '<span class="k"></span>'; seg = k; }
      if (k < p.length && ages.has(k) && k >= seg) {
        let end = k + 1; const c = p.charCodeAt(k); if (c >= 0xd800 && c <= 0xdbff) end = k + 2;
        out += this.esc(p.slice(seg, k)) + `<span class="f" style="animation-delay:-${Math.round(ages.get(k))}ms">${this.esc(p.slice(k, end))}</span>`;
        seg = end; if (co > k && co < end) co = end;
      }
    }
    out += this.esc(p.slice(seg));
    if (!p.length) out += '<br>';
    return out;
  },
  render() {
    const val = ed.value, now = performance.now();
    this.fresh = S.fade ? this.fresh.filter((f) => now - f.t < FADE_MS) : [];
    const caret = ed.selectionEnd, selecting = ed.selectionStart !== ed.selectionEnd;
    const parts = val.split('\n');
    let off = 0, cur = -1;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i], start = off, end = start + p.length;
      let co = -1;
      if (cur < 0 && caret >= start && caret <= end) { cur = i; co = caret - start; }
      const fr = this.fresh.length ? this.fresh.filter((f) => f.pos >= start && f.pos < end) : [];
      const html = this.para(p, start, co, fr, now);
      let node = this.nodes[i];
      if (!node) { node = document.createElement('div'); node.className = 'p'; mirror.appendChild(node); this.nodes[i] = node; this.cache[i] = null; }
      if (this.cache[i] !== html) { node.innerHTML = html; this.cache[i] = html; }
      node.classList.toggle('cur', i === cur);
      off = end + 1;
    }
    while (this.nodes.length > parts.length) { this.nodes.pop().remove(); this.cache.pop(); }
    this.curPara = Math.max(0, cur);
    app.classList.toggle('dim', !!S.dim && this.focused && !selecting);
  },
  reset() { mirror.textContent = ''; this.nodes = []; this.cache = []; this.fresh = []; this.prev = ed.value; },
  marker() { return mirror.querySelector('.k'); },
  pan() { const m = this.marker(); if (!m) return 0; const w = sheet.clientWidth || 1; return clamp((m.offsetLeft / w - 0.5) * 0.8, -0.45, 0.45); },
  keepCaret(force, instant) {
    if (this.manual && !force) return;
    const m = this.marker(); if (!m) return;
    const r = m.getBoundingClientRect();
    const vh = innerHeight;
    const lineH = parseFloat(getComputedStyle(mirror).lineHeight) || 34;
    const mid = r.top + Math.max(r.height, lineH * 0.6) / 2;
    let delta = 0;
    if (S.typewriter) delta = mid - vh * 0.45;
    else { const lo = vh * 0.14, hi = vh * 0.78; if (mid > hi) delta = mid - vh * 0.62; else if (mid < lo) delta = mid - vh * 0.32; }
    if (Math.abs(delta) < 1) return;
    const maxS = sc.scrollHeight - sc.clientHeight;
    this.target = clamp(sc.scrollTop + delta, 0, Math.max(0, maxS));
    if (instant || REDUCE) { sc.scrollTop = this.target; this.target = null; return; }
    if (!this.animating) { this.animating = true; requestAnimationFrame(() => this.step()); }
  },
  step() {
    if (this.target == null) { this.animating = false; return; }
    const d = this.target - sc.scrollTop, before = sc.scrollTop;
    if (Math.abs(d) < 0.75) { sc.scrollTop = this.target; this.target = null; this.animating = false; return; }
    sc.scrollTop = before + (Math.abs(d) < 3 ? d : d * 0.16);
    if (sc.scrollTop === before) { this.target = null; this.animating = false; return; }
    requestAnimationFrame(() => this.step());
  }
};

function soundKind(e) {
  const it = e.inputType || '';
  if (it === 'insertLineBreak' || it === 'insertParagraph') return { kind: 'enter' };
  if (it.startsWith('delete')) return { kind: 'back' };
  if (it === 'insertText') {
    const d = e.data || ''; const ch = d.slice(-1);
    if (!ch) return null;
    if (ch === ' ' || ch === ' ') return { kind: 'space' };
    if (ch === '\n') return { kind: 'enter' };
    if (/[.!?…]/.test(ch)) return { kind: 'punct', ch };
    return { kind: 'char', ch };
  }
  return null;
}
ed.addEventListener('input', (e) => {
  const val = ed.value, old = Ed.prev;
  let p = 0; const ml = Math.min(val.length, old.length);
  while (p < ml && val.charCodeAt(p) === old.charCodeAt(p)) p++;
  let s = 0; while (s < ml - p && val.charCodeAt(val.length - 1 - s) === old.charCodeAt(old.length - 1 - s)) s++;
  const removed = old.length - p - s, inserted = val.length - p - s;
  if (Ed.fresh.length) Ed.fresh = Ed.fresh.filter((f) => f.pos < p || f.pos >= p + removed).map((f) => (f.pos >= p + removed ? { pos: f.pos + inserted - removed, t: f.t } : f));
  if (S.fade && inserted > 0 && inserted <= 8 && !e.isComposing) {
    const now = performance.now();
    for (let k = 0; k < inserted; k++) { const ch = val[p + k]; const cc = val.charCodeAt(p + k); if (ch !== ' ' && ch !== '\n' && ch !== '\t' && !(cc >= 0xdc00 && cc <= 0xdfff)) Ed.fresh.push({ pos: p + k, t: now }); }
  }
  Ed.prev = val;
  Ed.manual = false;
  Ed.render();
  Ed.keepCaret(true);
  const snd = e.isComposing ? null : soundKind(e);
  if (snd) playKey(snd);
  typed();
});
ed.addEventListener('compositionend', (e) => { const ch = (e.data || '').slice(-1); if (ch) playKey({ kind: 'char', ch }); });
function playKey(snd) {
  const now = performance.now();
  if (snd.kind === 'back') { if (now - Ed.lastBackAt < 45) return; Ed.lastBackAt = now; }
  const dt = now - Ed.lastKeyAt; Ed.lastKeyAt = now;
  if (!engine) ensureAudio();
  if (!engine) return;
  const vel = clamp(0.42 + (dt - 90) / 500, 0.38, 0.85) + (Math.random() - 0.5) * 0.08;
  engine.key(snd.kind, { vel, code: snd.ch ? snd.ch.toLowerCase().codePointAt(0) : 0, pan: Ed.pan() });
}
function typed() {
  D.lastTyped = Date.now();
  hideUIForTyping();
  if (D.curId || ed.value.trim()) setSaveState('Saving');
  saveSoon();
  Stats.touch();
  updateStatsSoon();
  if (hintShown) hideHint();
}
ed.addEventListener('keydown', (e) => {
  if (e.key === 'Tab' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
    e.preventDefault();
    if (!document.execCommand || !document.execCommand('insertText', false, '\t')) { const a = ed.selectionStart, b = ed.selectionEnd; ed.setRangeText('\t', a, b, 'end'); ed.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: '\t' })); }
  }
});
const caretMoved = () => { if (document.activeElement !== ed) return; requestAnimationFrame(() => { const before = Ed.curPara; Ed.render(); if (!Ed.pointer) { Ed.manual = false; Ed.keepCaret(); } if (before === 0 && Ed.curPara > 0 && D.curId) saveNow({ rename: true }); }); };
document.addEventListener('selectionchange', caretMoved);
ed.addEventListener('keyup', (e) => { if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End' || e.key.startsWith('Page')) caretMoved(); });
ed.addEventListener('pointerdown', () => { Ed.pointer = true; });
addEventListener('pointerup', () => { if (Ed.pointer) { Ed.pointer = false; caretMoved(); } });
ed.addEventListener('focus', () => { Ed.focused = true; Ed.render(); });
ed.addEventListener('blur', () => { Ed.focused = false; app.classList.remove('dim'); });
sc.addEventListener('wheel', () => { Ed.manual = true; Ed.target = null; }, { passive: true });
sc.addEventListener('touchmove', () => { Ed.manual = true; Ed.target = null; }, { passive: true });
sc.addEventListener('scroll', () => { if (ed.scrollTop) ed.scrollTop = 0; }, { passive: true });
sc.addEventListener('mousedown', (e) => {
  if (openPanel) closePanel(true);
  if (e.target === sc || e.target.id === 'page') { e.preventDefault(); focusEditor(); }
});
addEventListener('resize', debounce(() => { Ed.render(); Ed.keepCaret(true, true); }, 120));

// ---------- stats & goal ----------
const Stats = {
  base: {}, active: 0, last: 0, goalHit: false,
  touch() { const n = Date.now(); if (this.last && n - this.last < 30000) this.active += n - this.last; this.last = n; }
};
function fmtMin(ms) { const m = Math.floor(ms / 60000); if (m < 60) return m + ' min'; return Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; }
function updateStats(silent) {
  const words = countWords(ed.value);
  $('#stWords').textContent = nf.format(words) + (words === 1 ? ' word' : ' words');
  $('#stTime').textContent = fmtMin(Stats.active);
  let session = 0;
  for (const key in Stats.base) {
    const w = key === curKey() ? words : (D.list.find((d) => d.id === key) || {}).words;
    if (w == null) continue;
    session += Math.max(0, w - Stats.base[key]);
  }
  $('#stSession').textContent = '+' + nf.format(session) + ' this session';
  const goal = curGoal(), line = $('#goalLine');
  if (goal) {
    $('#goalBtn').textContent = nf.format(Math.min(words, goal)) + ' of ' + nf.format(goal);
    line.style.width = Math.min(100, (words / goal) * 100) + '%';
    const done = words >= goal; line.classList.toggle('done', done);
    if (done && !Stats.goalHit && !silent) { Stats.goalHit = true; toast('Goal reached: ' + nf.format(goal) + ' words'); if (engine && S.keys !== 'off') engine.goalChime(); }
    if (!done) Stats.goalHit = false;
  } else { $('#goalBtn').textContent = 'Set a goal'; line.style.width = '0'; line.classList.remove('done'); }
}
const updateStatsSoon = debounce(() => updateStats(), 260);
setInterval(() => { if (document.visibilityState === 'visible') $('#stTime').textContent = fmtMin(Stats.active); }, 20000);

// ---------- controls fade ----------
let uiTimer = 0, overChrome = false, openPanel = null;
function showUI(ms) {
  app.classList.add('ui-on'); app.classList.remove('typing');
  clearTimeout(uiTimer); uiTimer = setTimeout(maybeHide, ms || 2600);
  startMeter();
}
function maybeHide() {
  const a = document.activeElement;
  if (openPanel || overChrome || (a && a !== ed && a !== document.body && a.closest && a.closest('.chrome,.panel'))) { uiTimer = setTimeout(maybeHide, 2600); return; }
  app.classList.remove('ui-on');
}
function hideUIForTyping() {
  if (openPanel) return;
  clearTimeout(uiTimer); app.classList.remove('ui-on');
  if (!COARSE) app.classList.add('typing');
}
let lastMove = null;
document.addEventListener('mousemove', (e) => {
  if (lastMove && Math.abs(e.clientX - lastMove[0]) + Math.abs(e.clientY - lastMove[1]) < 3) return;
  lastMove = [e.clientX, e.clientY];
  showUI();
}, { passive: true });
$$('#rail,#foot,.panel,#mark').forEach((el) => { el.addEventListener('pointerenter', () => { overChrome = true; }); el.addEventListener('pointerleave', () => { overChrome = false; }); });
$('#menuBtn').addEventListener('click', () => { if (app.classList.contains('ui-on')) { closePanel(true); app.classList.remove('ui-on'); } else showUI(6000); });

// ---------- panels ----------
function setPanelOpen(p, open) { p.classList.toggle('open', open); p.inert = !open; p.setAttribute('aria-hidden', open ? 'false' : 'true'); }
$$('.panel').forEach((p) => setPanelOpen(p, false));
function openPanelNamed(name, keep) {
  if (openPanel === name && !keep) { closePanel(); return; }
  if (openPanel) setPanelOpen($('#panel-' + openPanel), false);
  const p = $('#panel-' + name); if (!p) return;
  openPanel = name;
  if (name === 'scene') renderTiles();
  if (name === 'sound') renderTracks();
  if (name === 'keys') renderKeys();
  if (name === 'page') renderPage();
  if (name === 'drafts') { renderDrafts(); refreshList().then(renderDrafts); }
  if (name === 'save') renderSave();
  setPanelOpen(p, true);
  $$('.rb[data-panel]').forEach((b) => b.setAttribute('aria-expanded', String(b.dataset.panel === name)));
  showUI();
  try { p.focus({ preventScroll: true }); } catch (e) {}
}
function closePanel(keepFocus) {
  if (!openPanel) return;
  setPanelOpen($('#panel-' + openPanel), false);
  openPanel = null;
  $$('.rb[data-panel]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  if (!keepFocus) focusEditor();
  clearTimeout(uiTimer); uiTimer = setTimeout(maybeHide, 2200);
}
$$('.rb[data-panel]').forEach((b) => b.addEventListener('click', () => openPanelNamed(b.dataset.panel)));
$$('[data-close]').forEach((b) => b.addEventListener('click', () => closePanel()));
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (openPanel) { e.preventDefault(); closePanel(); return; }
  if (app.classList.contains('ui-on') && document.activeElement !== ed) { app.classList.remove('ui-on'); focusEditor(); return; }
  e.preventDefault(); showUI(5000); const b = $('.rb'); if (b) b.focus();
});

// menu bar commands from the main process
API.onMenu((cmd) => {
  if (cmd === 'new') newDraft();
  else if (cmd === 'drafts') openPanelNamed('drafts', true);
  else if (cmd === 'save') { flushSave(true).then(() => { showUI(1800); if (D.curId && $('#saveState').textContent === 'Saved') toast('Saved as ' + D.curId); }); }
  else if (cmd === 'export') openPanelNamed('save', true);
  else if (['scene', 'sound', 'keys', 'page'].includes(cmd)) openPanelNamed(cmd);
  else if (cmd === 'music') toggleMusic();
  else if (cmd === 'change-folder') changeFolder();
});
API.onFlush(async () => { try { await flushSave(true); } finally { API.flushed(); } });

// ---------- full screen ----------
const fsBtn = $('#fsBtn');
fsBtn.addEventListener('click', () => { API.fullscreen.toggle().catch(() => {}); });
function fsLabel(on) { fsBtn.setAttribute('aria-pressed', String(on)); $('.lbl', fsBtn).textContent = on ? 'Leave full screen' : 'Full screen'; $('.sr', fsBtn).textContent = on ? 'Leave full screen' : 'Full screen'; setTimeout(() => Ed.keepCaret(true, true), 250); }
API.fullscreen.onChange(fsLabel);

// ---------- audio ----------
let engine = null, actx = null, hintShown = true;
const PLAY_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.5v9l7.5-4.5z"/></svg>';
const PAUSE_ICON = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="1.5" width="2.8" height="9" rx=".8"/><rect x="7.2" y="1.5" width="2.8" height="9" rx=".8"/></svg>';
const TRACKS = [
  { id: 'still-water', name: 'Still Water', mood: 'Piano', desc: 'Felt piano drifting in D major' },
  { id: 'long-shadows', name: 'Long Shadows', mood: 'Piano', desc: 'Slow piano over a low drone in A minor' },
  { id: 'fog-bank', name: 'Fog Bank', mood: 'Drones', desc: 'Warm chords that change every few breaths' },
  { id: 'undertow', name: 'Undertow', mood: 'Drones', desc: 'A low drone with slowly rising overtones' },
  { id: 'glass-garden', name: 'Glass Garden', mood: 'Bells', desc: 'Sparse glass bells over a soft hum' },
  { id: 'wind-chimes', name: 'Wind Chimes', mood: 'Bells', desc: 'Tuned chimes stirred by a gusting wind' },
  { id: 'rain', name: 'Rain', mood: 'Places', desc: 'Steady rain, a gutter drip, far thunder' },
  { id: 'shoreline', name: 'Shoreline', mood: 'Places', desc: 'Slow waves folding onto a stony beach' },
  { id: 'reading-room', name: 'Reading Room', mood: 'Places', desc: 'A quiet library: pages, footsteps, a chair' },
  { id: 'moor-wind', name: 'Moor Wind', mood: 'Places', desc: 'Open wind over heath and stone' },
  { id: 'late-bus', name: 'Late Bus', mood: 'Lofi', desc: 'Dusty electric piano over a lazy boom-bap' },
  { id: 'window-seat', name: 'Window Seat', mood: 'Lofi', desc: 'Soft piano, rain on the glass, a slow head-nod' },
  { id: 'sunday-tape', name: 'Sunday Tape', mood: 'Lofi', desc: 'Warm chords, a bouncy beat, a little vibraphone' },
  { id: 'night-drive', name: 'Night Drive', mood: 'Electronic', desc: 'Synthwave: a pulsing bass, wide pads, city lights' },
  { id: 'low-orbit', name: 'Low Orbit', mood: 'Electronic', desc: 'Dub techno: soft kick, chord echoes, deep space' },
  { id: 'circuit-garden', name: 'Circuit Garden', mood: 'Electronic', desc: 'Interlocking bleeps in shifting patterns' },
  { id: 'polar-lights', name: 'Polar Lights', mood: 'Electronic', desc: 'A slow-sweeping sequencer under cold pads' },
  { id: 'pixel-hearth', name: 'Pixel Hearth', mood: 'Electronic', desc: 'Gentle 8-bit arpeggios by a warm fire' },
  { id: 'after-hours', name: 'After Hours', mood: 'Jazz', desc: 'A brushed trio: walking bass, ride, electric piano' },
  { id: 'blue-hour', name: 'Blue Hour', mood: 'Jazz', desc: 'Bossa nova: nylon chords, rim clicks and a shaker' }
];
function ensureAudio() {
  if (engine) { if (actx.state !== 'running') actx.resume().catch(() => {}); return; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  try { actx = new AC({ latencyHint: 'interactive' }); } catch (e) { try { actx = new AC(); } catch (e2) { return; } }
  try { engine = createEngine(actx, { onError: (err) => console.warn('Logn audio:', err) }); } catch (e) { console.warn(e); engine = null; return; }
  engine.setMusicVolume(S.musicVol); engine.setKeysVolume(S.keysVol); engine.setKeySet(S.keys);
  setInterval(() => engine.tick(), 150);
  actx.resume().catch(() => {});
  if (S.music) startMusic();
  updateNowPlaying();
  if (hintShown) hideHint();
}
['pointerdown', 'keydown'].forEach((t) => document.addEventListener(t, (e) => { if (t === 'keydown' && ['Meta', 'Control', 'Shift', 'Alt'].includes(e.key)) return; ensureAudio(); }, { capture: true, passive: true }));
function hideHint() { hintShown = false; $('#hint').classList.add('gone'); }
async function loadFileBuffer() {
  if (!engine) return false;
  if (engine.hasFile()) return true;
  const m = await API.media.load('audio').catch(() => null); if (!m) return false;
  try { const buf = await actx.decodeAudioData(m.data.buffer.slice(m.data.byteOffset, m.data.byteOffset + m.data.byteLength)); engine.setFileBuffer(buf); return true; } catch (e) { return false; }
}
async function startMusic() {
  if (!engine) return;
  if (S.track === 'file' && !(await loadFileBuffer())) { S.track = DEF.track; saveSettings(); }
  engine.play(S.track);
  updateNowPlaying();
}
function trackMeta(id) { if (id === 'file') return { name: S.fileName || 'Your file', desc: 'Looping from your computer' }; return TRACKS.find((t) => t.id === id) || { name: '', desc: '' }; }
function updateNowPlaying() {
  const m = trackMeta(S.track), on = S.music;
  $('#nowName').textContent = m.name; $('#nowDesc').textContent = on ? m.desc : 'Paused';
  $('#footTrack').textContent = on ? m.name : 'Music paused';
  const fp = $('#footPlay'); fp.innerHTML = on ? PAUSE_ICON : PLAY_ICON; fp.setAttribute('aria-label', on ? 'Pause music' : 'Play music');
  $('#playToggle').innerHTML = (on ? PAUSE_ICON : PLAY_ICON) + (on ? 'Pause' : 'Play');
  $$('#trackList .track, #fileTrack .track').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.id === S.track)));
}
function toggleMusic() {
  S.music = !S.music; saveSettings();
  ensureAudio();
  if (engine) { if (S.music) startMusic(); else engine.stop(); }
  updateNowPlaying();
}
$('#footPlay').addEventListener('click', toggleMusic);
$('#playToggle').addEventListener('click', toggleMusic);
let meterRaf = 0;
function startMeter() {
  if (meterRaf) return;
  const bars = $$('.now .bars i');
  const tick = () => {
    meterRaf = 0;
    if (!app.classList.contains('ui-on') || openPanel !== 'sound') { bars.forEach((b) => (b.style.height = '3px')); return; }
    const lv = engine && S.music ? Math.min(1, engine.level() * 9) : 0;
    bars.forEach((b, i) => { b.style.height = (3 + lv * 13 * (0.6 + 0.4 * Math.sin(performance.now() / (180 + i * 70) + i))) + 'px'; });
    meterRaf = requestAnimationFrame(tick);
  };
  meterRaf = requestAnimationFrame(tick);
}

// ---------- panel: scene ----------
function renderTiles() {
  const groups = { still: $('#tilesStill'), moving: $('#tilesMoving'), custom: $('#tilesCustom') };
  Object.values(groups).forEach((g) => (g.textContent = ''));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  SceneKit.list.forEach((s) => {
    if (s.id === 'image' && !Scene.hasImage()) return;
    const b = document.createElement('button');
    b.className = 'tile'; b.setAttribute('role', 'radio'); b.dataset.id = s.id;
    b.setAttribute('aria-checked', String(Scene.current() === s.id));
    const c = document.createElement('canvas'); c.width = Math.round(150 * dpr); c.height = Math.round(94 * dpr);
    const label = document.createElement('span');
    label.innerHTML = '<span class="tn"></span><span class="td"></span>';
    label.querySelector('.tn').textContent = s.id === 'image' && S.imageName ? S.imageName : s.name;
    label.querySelector('.td').textContent = s.kind === 'custom' ? 'From your computer' : s.motion ? (s.kind === 'still' ? 'Still, with ' + s.motion.toLowerCase() : s.motion) : 'Still';
    b.append(c, label);
    b.addEventListener('click', () => { S.scene = Scene.set(s.id); saveSettings(); $$('.tile').forEach((t) => t.setAttribute('aria-checked', String(t.dataset.id === S.scene))); });
    groups[s.kind === 'custom' ? 'custom' : s.kind].appendChild(b);
    requestAnimationFrame(() => { try { Scene.thumb(s, c); } catch (e) {} });
  });
  $('#tilesCustom').previousElementSibling.hidden = !Scene.hasImage();
  $('#optMotion').checked = !!S.motion;
}
$('#optMotion').addEventListener('change', (e) => { S.motion = e.target.checked; saveSettings(); Scene.setMotion(S.motion); });
$('#pickImage').addEventListener('click', async () => {
  let m;
  try { m = await API.media.pick('image'); } catch (e) { toast("That image couldn't be copied into Logn."); return; }
  if (!m) return;
  if (!(await Scene.setImage(new Blob([m.data])))) { toast("That file couldn't be opened as an image."); return; }
  S.imageName = m.name; S.scene = Scene.set('image'); saveSettings(); renderTiles();
});

// ---------- panel: sound ----------
function trackButton(t, onPick) {
  const b = document.createElement('button');
  b.className = 'track'; b.setAttribute('role', 'radio'); b.dataset.id = t.id;
  b.innerHTML = '<span class="dot"></span><span><span class="tn"></span><span class="td"></span></span>';
  b.querySelector('.tn').textContent = t.name; b.querySelector('.td').textContent = t.desc;
  b.addEventListener('click', onPick);
  return b;
}
async function pickTrack(id) {
  S.track = id; S.music = true; saveSettings();
  ensureAudio(); if (engine) await startMusic();
  updateNowPlaying();
}
function renderTracks() {
  const list = $('#trackList'); list.textContent = '';
  [['Piano', 'Piano'], ['Lofi', 'Lofi beats'], ['Electronic', 'Electronica'], ['Jazz', 'Jazz and bossa'], ['Drones', 'Drones'], ['Bells', 'Bells and chimes'], ['Places', 'Places']].forEach(([m, label]) => {
    const h = document.createElement('div'); h.className = 'sub'; h.textContent = label; list.appendChild(h);
    const g = document.createElement('div'); g.className = 'group'; g.setAttribute('role', 'radiogroup'); g.setAttribute('aria-label', label);
    TRACKS.filter((t) => t.mood === m).forEach((t) => g.appendChild(trackButton(t, () => pickTrack(t.id))));
    list.appendChild(g);
  });
  const ft = $('#fileTrack'); ft.textContent = '';
  if (S.fileName) ft.appendChild(trackButton({ id: 'file', name: S.fileName, desc: 'Looping from your computer' }, () => pickTrack('file')));
  $('#volMusic').value = S.musicVol; $('#volMusicOut').textContent = Math.round(S.musicVol * 100);
  updateNowPlaying(); startMeter();
}
$('#volMusic').addEventListener('input', (e) => { S.musicVol = +e.target.value; $('#volMusicOut').textContent = Math.round(S.musicVol * 100); if (engine) engine.setMusicVolume(S.musicVol); saveSettings(); });
$('#pickAudio').addEventListener('click', async () => {
  ensureAudio(); if (!engine) { toast("Audio isn't available."); return; }
  let m;
  try { m = await API.media.pick('audio'); } catch (e) { toast(String((e && e.message) || 'That file could not be copied into Logn.').replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); return; }
  if (!m) return;
  try {
    const buf = await actx.decodeAudioData(m.data.buffer.slice(m.data.byteOffset, m.data.byteOffset + m.data.byteLength));
    engine.setFileBuffer(buf);
    S.fileName = (m.name || 'Your file').slice(0, 60); S.track = 'file'; S.music = true; saveSettings();
    engine.play('file'); renderTracks();
  } catch (err) { toast("That file couldn't be played. Try an MP3, M4A, WAV, FLAC or OGG file."); }
});

// ---------- panel: keys ----------
const KEYSETS = [
  { id: 'notes', name: 'Musical notes', desc: "Each key plays a note in the music's key" },
  { id: 'typewriter', name: 'Typewriter', desc: 'Type bars, space bar, bell and carriage return' },
  { id: 'clicks', name: 'Soft clicks', desc: 'Muted felt and wood' },
  { id: 'drops', name: 'Water drops', desc: 'Small tuned droplets' },
  { id: 'off', name: 'Silent', desc: 'No key sounds' }
];
function renderKeys() {
  const box = $('#keyOpts'); box.textContent = '';
  KEYSETS.forEach((k) => {
    const b = trackButton(k, () => {
      S.keys = k.id; saveSettings(); ensureAudio();
      if (engine) { engine.setKeySet(k.id); if (k.id !== 'off') engine.demoKeys(k.id); }
      $$('#keyOpts .track').forEach((t) => t.setAttribute('aria-checked', String(t.dataset.id === S.keys)));
    });
    b.setAttribute('aria-checked', String(S.keys === k.id));
    box.appendChild(b);
  });
  $('#volKeys').value = S.keysVol; $('#volKeysOut').textContent = Math.round(S.keysVol * 100);
}
$('#volKeys').addEventListener('input', (e) => { S.keysVol = +e.target.value; $('#volKeysOut').textContent = Math.round(S.keysVol * 100); if (engine) engine.setKeysVolume(S.keysVol); saveSettings(); });
$('#volKeys').addEventListener('change', () => { ensureAudio(); if (engine && S.keys !== 'off') engine.key('char', { vel: 0.6, code: 101, pan: 0 }); });

// ---------- panel: page ----------
function renderPage() {
  const box = $('#fontOpts'); box.textContent = '';
  Object.entries(FONTS).forEach(([id, F]) => {
    const b = document.createElement('button'); b.className = 'font'; b.setAttribute('role', 'radio'); b.dataset.id = id;
    b.setAttribute('aria-checked', String(S.font === id));
    b.innerHTML = '<span class="aa">Aa</span><span class="fn"></span>';
    b.querySelector('.aa').style.fontFamily = F.css; b.querySelector('.fn').textContent = F.name;
    b.addEventListener('click', () => { S.font = id; saveSettings(); applyType(); $$('#fontOpts .font').forEach((x) => x.setAttribute('aria-checked', String(x.dataset.id === id))); });
    box.appendChild(b);
  });
  $('#optSize').value = S.size; $('#optSizeOut').textContent = S.size + ' px';
  $('#optWidth').value = S.width; $('#optWidthOut').textContent = S.width + ' px';
  $('#optFade').checked = !!S.fade; $('#optTw').checked = !!S.typewriter; $('#optDim').checked = !!S.dim; $('#optSpell').checked = !!S.spell;
  syncGoalInput();
}
$('#optSize').addEventListener('input', (e) => { S.size = +e.target.value; $('#optSizeOut').textContent = S.size + ' px'; saveSettings(); applyType(); });
$('#optWidth').addEventListener('input', (e) => { S.width = +e.target.value; $('#optWidthOut').textContent = S.width + ' px'; saveSettings(); applyType(); });
[['#optFade', 'fade'], ['#optTw', 'typewriter'], ['#optDim', 'dim'], ['#optSpell', 'spell']].forEach(([sel, key]) => $(sel).addEventListener('change', (e) => { S[key] = e.target.checked; saveSettings(); applyType(); }));
function syncGoalInput() { const g = curGoal(); $('#goalInput').value = g ? g : ''; }
$('#goalInput').addEventListener('change', async (e) => {
  const v = Math.max(0, Math.round(+e.target.value || 0));
  if (D.curId) { await API.drafts.setGoal(D.curId, v).catch(() => {}); await refreshList(); } else D.pending.goal = v;
  Stats.goalHit = false; updateStats(true);
});
$('#goalBtn').addEventListener('click', () => { openPanelNamed('page', true); setTimeout(() => { const g = $('#goalInput'); g.focus(); if (g.select) g.select(); }, 60); });

// ---------- panel: drafts ----------
const rtf = (() => { try { return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }); } catch (e) { return null; } })();
function ago(t) {
  const s = (Date.now() - t) / 1000;
  if (s < 50) return 'just now';
  if (!rtf) return new Date(t).toLocaleString();
  if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute');
  if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour');
  if (s < 86400 * 7) return rtf.format(-Math.round(s / 86400), 'day');
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
const TRASH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 7h15M9.5 7V5h5v2M6.5 7l1 12.5h9L17.5 7M10.5 10.5v6M13.5 10.5v6"/></svg>';
function renderDrafts() {
  const ul = $('#draftList'); if (!ul) return; ul.textContent = '';
  $('#folderPath').textContent = D.display || D.folder;
  if (!D.curId && ed.value.trim() && !(D.pending.welcome && ed.value === WELCOME)) {
    const li = document.createElement('li'); li.className = 'draft cur';
    li.innerHTML = '<button class="open"><span class="dn"></span><span class="dm"><span class="unsaved">Saving…</span></span></button>';
    li.querySelector('.dn').textContent = titleOf(ed.value); ul.appendChild(li);
  }
  D.list.forEach((d) => {
    const li = document.createElement('li'); li.className = 'draft' + (d.id === D.curId ? ' cur' : '');
    const open = document.createElement('button'); open.className = 'open';
    open.innerHTML = '<span class="dn"></span><span class="dm"></span>';
    open.querySelector('.dn').textContent = d.title || 'Untitled draft';
    open.querySelector('.dm').textContent = `${nf.format(d.words || 0)} words · ${ago(d.updated)} · ${d.id}`;
    open.title = d.id;
    if (d.id === D.curId) open.setAttribute('aria-current', 'true');
    open.addEventListener('click', async () => { if (d.id !== D.curId) await openDraft(d.id); closePanel(); });
    const del = document.createElement('button'); del.className = 'del'; del.innerHTML = TRASH; del.setAttribute('aria-label', 'Move ' + d.id + ' to the Trash');
    del.addEventListener('click', () => {
      if (li.querySelector('.confirm')) return;
      const c = document.createElement('div'); c.className = 'confirm';
      c.innerHTML = '<span>Move this draft to the Trash?</span><span style="display:flex;gap:6px"><button class="btn small" data-a="keep">Keep</button><button class="btn small solid" data-a="del">Move</button></span>';
      c.querySelector('[data-a=keep]').addEventListener('click', () => c.remove());
      c.querySelector('[data-a=del]').addEventListener('click', () => trashDraft(d.id));
      li.appendChild(c); c.querySelector('[data-a=keep]').focus();
    });
    li.append(open, del); ul.appendChild(li);
  });
  if (!D.list.length && !ul.children.length) { const li = document.createElement('li'); li.className = 'note'; li.textContent = 'No drafts in this folder yet. Start typing and the first one appears here.'; ul.appendChild(li); }
}
async function trashDraft(id) {
  const wasCur = id === D.curId;
  if (wasCur) await flushSave(false);
  try { await API.drafts.trash(id); } catch (e) { toast("Couldn't move that file to the Trash."); return; }
  await refreshList();
  if (wasCur) {
    D.curId = null;
    const next = D.list[0];
    if (next) await openDraft(next.id, { noFocus: true }); else await openDraft(null, { text: '', noFocus: true });
  }
  renderDrafts(); toast('Moved to the Trash');
}
$('#newDraft').addEventListener('click', () => newDraft());
$('#showFolder').addEventListener('click', () => API.drafts.reveal(D.curId).catch(() => {}));
async function changeFolder() { await flushSave(true); const r = await API.drafts.chooseFolder().catch(() => null); if (r) await switchFolder(r); }
$('#changeFolder').addEventListener('click', changeFolder);
async function switchFolder(info) {
  D.folder = info.folder; D.display = info.display;
  D.gen++; D.curId = null; Stats.base = {};
  await refreshList();
  if (D.list[0]) await openDraft(D.list[0].id, { noFocus: true }); else await openDraft(null, { text: '', noFocus: true });
  renderDrafts(); toast('Drafts folder: ' + D.display);
}
API.drafts.onChanged(() => onDiskChange());

// ---------- panel: save a copy ----------
function fileBase() { return titleOf(ed.value).replace(/…$/, '').replace(/[\/\\:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Untitled draft'; }
function renderSave() {
  const w = $('#saveWhat'); if (!w) return;
  w.textContent = `“${titleOf(ed.value)}”, ${nf.format(countWords(ed.value))} words.`;
  $('#pdfDesc').textContent = 'A4 pages set in ' + FONTS[S.font].name;
}
function toMarkdown(t) {
  const lines = t.replace(/\r/g, '').split('\n');
  const first = lines.findIndex((l) => l.trim());
  if (first >= 0 && lines.length > first + 1 && lines[first].trim().length < 80 && !/[.!?,;:]$/.test(lines[first].trim()) && !/^#/.test(lines[first])) lines[first] = '# ' + lines[first].trim();
  return lines.join('\n') + (t.endsWith('\n') ? '' : '\n');
}
async function fontB64(file) {
  try {
    const r = await fetch('fonts/' + file + '.ttf'); if (!r.ok) return null;
    const b = new Uint8Array(await r.arrayBuffer()); let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  } catch (e) { return null; }
}
async function makePdf(text) {
  if (!window.jspdf) throw new Error('PDF library missing');
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  const F = FONTS[S.font], b64 = await fontB64(F.file);
  let fam = S.font === 'hanken' ? 'helvetica' : S.font === 'courier' ? 'courier' : 'times';
  if (b64) { doc.addFileToVFS(F.file + '.ttf', b64); doc.addFont(F.file + '.ttf', 'Body', 'normal'); fam = 'Body'; }
  doc.setFont(fam, 'normal');
  doc.setProperties({ title: titleOf(text), creator: 'Logn' });
  const W = 595.28, H = 841.89, ML = 80, MR = 80, MT = 92, MB = 86, maxW = W - ML - MR;
  const fs = F.pdf, lh = fs * 1.62;
  let y = MT, page = 1;
  const foot = () => { doc.setFontSize(8.5); doc.setTextColor(150); doc.text(String(page), W / 2, H - 48, { align: 'center' }); doc.setTextColor(28); doc.setFontSize(fs); };
  const lines = text.replace(/\r/g, '').split('\n');
  while (lines.length && !lines[0].trim()) lines.shift();
  if (lines.length > 1 && lines[0].trim().length < 80 && !/[.!?,;:]$/.test(lines[0].trim())) {
    doc.setFontSize(fs * 1.75); doc.setTextColor(28);
    doc.splitTextToSize(lines.shift().trim().replace(/^#+\s*/, ''), maxW).forEach((l) => { doc.text(l, ML, y); y += fs * 1.75 * 1.28; });
    y += fs * 1.1;
  }
  doc.setFontSize(fs); doc.setTextColor(28);
  for (const para of lines) {
    if (!para.trim()) { y += lh * 0.55; continue; }
    for (const l of doc.splitTextToSize(para.replace(/\t/g, '    '), maxW)) {
      if (y > H - MB) { foot(); doc.addPage(); page++; y = MT; }
      doc.text(l, ML, y); y += lh;
    }
  }
  foot();
  return new Uint8Array(doc.output('arraybuffer'));
}
async function exportAs(fmt) {
  await flushSave(true);
  const note = $('#saveNote');
  let data;
  try {
    note.textContent = fmt === 'pdf' ? 'Setting the pages…' : '';
    data = fmt === 'txt' ? ed.value : fmt === 'md' ? toMarkdown(ed.value) : await makePdf(ed.value);
  } catch (e) { note.textContent = "The PDF couldn't be made. Try .txt or .md instead."; return; }
  try {
    const r = await API.exportFile(fileBase(), fmt, data);
    if (r && r.saved) {
      note.textContent = '';
      const a = document.createElement('button'); a.className = 'linkbtn'; a.textContent = 'Show ' + r.name;
      a.addEventListener('click', () => API.revealFile(r.path));
      note.append('Saved. ', a);
    } else note.textContent = '';
  } catch (e) { note.textContent = "That copy couldn't be written. Check the folder and try again."; }
}
$$('.fmt').forEach((b) => b.addEventListener('click', () => exportAs(b.dataset.fmt)));
$('#copyText').addEventListener('click', () => {
  const t = ed.value, note = $('#saveNote');
  const fallback = () => { focusEditor(); ed.select(); note.textContent = `All text is selected. Press ${MOD}+C to copy it.`; };
  try { navigator.clipboard.writeText(t).then(() => { note.textContent = 'Copied ' + nf.format(countWords(t)) + ' words.'; }, fallback); } catch (e) { fallback(); }
});

// ---------- boot ----------
(async function boot() {
  if (!API) { document.body.textContent = 'Logn needs to run inside its desktop app.'; return; }
  const saved = await API.settings.load().catch(() => ({}));
  Object.assign(S, saved || {});
  if (!FONTS[S.font]) S.font = DEF.font;
  if (S.track === 'file' && !S.fileName) S.track = DEF.track;
  applyType();
  const wantImage = S.scene === 'image';
  S.scene = Scene.set(wantImage ? DEF.scene : S.scene, true);
  if (wantImage) { const m = await API.media.load('image').catch(() => null); if (m && (await Scene.setImage(new Blob([m.data])))) S.scene = Scene.set('image', true); }
  const info = await API.drafts.info();
  D.folder = info.folder; D.display = info.display;
  await refreshList();
  const start = D.list.find((d) => d.id === info.current) || D.list[0];
  if (start) await openDraft(start.id, { noFocus: false });
  else await openDraft(null, { text: WELCOME, welcome: true, caret: 0 });
  updateNowPlaying();
  if (!(S.music || S.keys !== 'off')) hideHint();
  fsLabel(await API.fullscreen.get().catch(() => false));
  showUI(4500);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { Ed.render(); Ed.keepCaret(true, true); });
})();
})();
