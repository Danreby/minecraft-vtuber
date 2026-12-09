// The only bridge between the page and the desktop app. The page stays a normal web
// page (it also runs in Chrome with npm start); window.desktop just adds a few extras.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  isApp: true,
  copyOverlayUrl: () => ipcRenderer.invoke('copy-overlay-url'),
  onRenderMode: (cb) => ipcRenderer.on('render-mode', (_e, mode) => cb(mode)),
});
