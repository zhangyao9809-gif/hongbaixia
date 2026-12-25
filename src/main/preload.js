const { contextBridge, ipcRenderer } = require('electron');
const call = (name) => (...a) => ipcRenderer.invoke('hbx', name, ...a);
contextBridge.exposeInMainWorld('hbx', {
  ...Object.fromEntries(['boot', 'rom', 'readSave', 'writeSave', 'keepSave', 'setFav', 'pick', 'start', 'addTime', 'setCore', 'prefs', 'test', 'setMode', 'rescan', 'bar', 'fullscreen'].map((n) => [n, call(n)])),
  on: (name, fn) => { if (['library', 'live', 'closing', 'fullscreen'].includes(name)) ipcRenderer.on(name, (_e, v) => fn(v)); },
  closed: () => ipcRenderer.send('hbx-closed'), drawn: () => ipcRenderer.send('hbx-drawn'),
});
