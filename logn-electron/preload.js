// Logn — the small, explicit bridge between the page and the disk.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const invoke = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
const on = (ch, cb) => { const h = (_e, ...a) => cb(...a); ipcRenderer.on(ch, h); return () => ipcRenderer.removeListener(ch, h); };

contextBridge.exposeInMainWorld('logn', {
  platform: process.platform,
  settings: {
    load: () => invoke('settings:load'),
    save: (s) => invoke('settings:save', s)
  },
  drafts: {
    info: () => invoke('drafts:info'),
    list: () => invoke('drafts:list'),
    read: (id) => invoke('drafts:read', id),
    create: (text) => invoke('drafts:create', text),
    write: (id, text, opts) => invoke('drafts:write', id, text, opts || {}),
    trash: (id) => invoke('drafts:trash', id),
    setGoal: (id, goal) => invoke('drafts:goal', id, goal),
    setCurrent: (id) => invoke('drafts:current', id),
    reveal: (id) => invoke('drafts:reveal', id),
    chooseFolder: () => invoke('drafts:choose-folder'),
    onChanged: (cb) => on('drafts:changed', cb)
  },
  media: {
    pick: (kind) => invoke('media:pick', kind),
    load: (kind) => invoke('media:load', kind)
  },
  exportFile: (name, ext, data) => invoke('export', name, ext, data),
  revealFile: (p) => invoke('reveal-file', p),
  fullscreen: {
    toggle: () => invoke('fullscreen:toggle'),
    get: () => invoke('fullscreen:get'),
    onChange: (cb) => on('fullscreen', cb)
  },
  onMenu: (cb) => on('menu', cb),
  onFlush: (cb) => on('flush', cb),
  flushed: () => ipcRenderer.send('flushed')
});
