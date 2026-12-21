// The only bridge between the page and the desktop app. The page stays a normal web
// page (it also runs in Chrome with npm start); window.desktop just adds a few extras.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  isApp: true,
  copyOverlayUrl: (url) => ipcRenderer.invoke('copy-overlay-url', url),
  setHotkeys: (list) => ipcRenderer.invoke('set-hotkeys', list),
  onHotkey: (cb) => ipcRenderer.on('hotkey', (_e, id) => cb(id)),
  onRenderMode: (cb) => ipcRenderer.on('render-mode', (_e, mode) => cb(mode)),
});
