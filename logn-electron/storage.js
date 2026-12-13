// Logn disk storage: every draft is a plain .txt (or .md) file in one folder.
// File names follow the draft's first line once you move past it, so the folder reads like a table of contents.
'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const EXTS = ['.txt', '.md'];
const ILLEGAL = /[\/\\:*?"<>|\u0000-\u001f\u007f]/g;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

function titleLine(text) {
  const line = (String(text).split('\n').find((l) => l.trim()) || '').trim();
  return line.replace(/^#+\s*/, '');
}
function fileTitle(text) {
  let t = titleLine(text).replace(ILLEGAL, ' ').replace(/\s+/g, ' ').trim();
  if (t.length > 60) { t = t.slice(0, 60); const sp = t.lastIndexOf(' '); if (sp > 30) t = t.slice(0, sp); }
  t = t.replace(/[. ]+$/, '').replace(/^\.+/, '');
  if (!t || RESERVED.test(t)) t = 'Untitled';
  return t;
}
function countWords(t) { const m = String(t).match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu); return m ? m.length : 0; }

async function atomicWrite(file, data) {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`);
  await fsp.writeFile(tmp, data);
  try { await fsp.rename(tmp, file); }
  catch (e) { try { await fsp.unlink(tmp); } catch (_) {} throw e; }
}
function readJSON(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; } }
async function writeJSON(file, value) { await fsp.mkdir(path.dirname(file), { recursive: true }); await atomicWrite(file, JSON.stringify(value, null, 2)); }

class Drafts {
  constructor(folder, goals) {
    this.folder = folder;
    this.goals = goals || {};     // file name -> word goal, for this folder
    this.cache = new Map();       // file name -> {mtimeMs, size, title, words}
  }
  async ensure() { await fsp.mkdir(this.folder, { recursive: true }); }
  file(id) {
    if (typeof id !== 'string' || !id || id !== path.basename(id) || id.startsWith('.')) throw new Error('That is not a draft in your Logn folder.');
    if (!EXTS.includes(path.extname(id).toLowerCase())) throw new Error('Only .txt and .md files are drafts.');
    return path.join(this.folder, id);
  }
  async list() {
    await this.ensure();
    const names = (await fsp.readdir(this.folder)).filter((n) => !n.startsWith('.') && EXTS.includes(path.extname(n).toLowerCase()));
    const out = [];
    for (const n of names) {
      try {
        const p = path.join(this.folder, n);
        const st = await fsp.stat(p);
        if (!st.isFile()) continue;
        let c = this.cache.get(n);
        if (!c || c.mtimeMs !== st.mtimeMs || c.size !== st.size) {
          const text = st.size > 8e6 ? '' : await fsp.readFile(p, 'utf8');
          c = { mtimeMs: st.mtimeMs, size: st.size, title: titleLine(text) || path.basename(n, path.extname(n)), words: countWords(text) };
          this.cache.set(n, c);
        }
        out.push({ id: n, title: c.title, words: c.words, updated: st.mtimeMs, goal: this.goals[n] || 0 });
      } catch (e) { /* unreadable file: skip it */ }
    }
    out.sort((a, b) => b.updated - a.updated);
    return out;
  }
  async read(id) {
    try { return { text: await fsp.readFile(this.file(id), 'utf8') }; }
    catch (e) { if (e.code === 'ENOENT') return { text: null }; throw e; }
  }
  async unique(base, ext, except) {
    const taken = new Set((await fsp.readdir(this.folder)).map((n) => n.toLowerCase()));
    if (except) taken.delete(except.toLowerCase());
    let name = base + ext, i = 2;
    while (taken.has(name.toLowerCase())) name = `${base} ${i++}${ext}`;
    return name;
  }
  async create(text) {
    await this.ensure();
    const name = await this.unique(fileTitle(text), '.txt', null);
    await atomicWrite(path.join(this.folder, name), String(text));
    return { id: name };
  }
  // rename: follow the first line. Callers pass it once the writer has moved past the title.
  async write(id, text, opts) {
    await this.ensure();
    const old = this.file(id);
    const ext = path.extname(id);
    let name = id;
    if (opts && opts.rename) {
      const want = fileTitle(text), base = path.basename(id, ext);
      const bare = base.replace(/ \d+$/, '');
      if (want.toLowerCase() !== base.toLowerCase() && want.toLowerCase() !== bare.toLowerCase()) name = await this.unique(want, ext, id);
    }
    if (opts && opts.unchanged) {
      // nothing new to write: only follow the title, and keep the file's modified time
      if (name === id) return { id, renamed: false };
      await fsp.rename(old, path.join(this.folder, name));
      if (this.goals[id] != null) { this.goals[name] = this.goals[id]; delete this.goals[id]; }
      this.cache.delete(id);
      return { id: name, renamed: true };
    }
    await atomicWrite(path.join(this.folder, name), String(text));
    if (name !== id) {
      try { await fsp.unlink(old); } catch (e) { /* already gone */ }
      if (this.goals[id] != null) { this.goals[name] = this.goals[id]; delete this.goals[id]; }
      this.cache.delete(id);
    }
    return { id: name, renamed: name !== id };
  }
  setGoal(id, goal) { this.file(id); const g = Math.max(0, Math.round(Number(goal) || 0)); if (g) this.goals[id] = g; else delete this.goals[id]; return g; }
  forget(id) { delete this.goals[id]; this.cache.delete(id); }
}

module.exports = { Drafts, fileTitle, titleLine, countWords, atomicWrite, readJSON, writeJSON };
