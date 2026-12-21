// Desktop app: runs the local server in-process and shows the control page in its own
// window, which keeps tracking at full speed when a fullscreen game covers it.
// The OBS / Streamlabs overlay stays at http://localhost:8417/overlay.
const { app, BrowserWindow, Tray, Menu, dialog, clipboard, session, shell, nativeImage, globalShortcut, safeStorage } = require('electron');
const { sameOrigin, isOutputWindow, isOverlay } = require('./urls.js');
const path = require('path');
const fs = require('fs');
const { start } = require('../server.js');

const PORT = 8417;                     // fixed: Streamlabs keeps this URL
const ORIGIN = `http://localhost:${PORT}`;
const OVERLAY_URL = `${ORIGIN}/overlay`;
const TEST = process.env.MCVT_TEST === '1';
const ICON = path.join(__dirname, 'icon.png');

// Normally Windows tells Chromium the window is hidden when a fullscreen game covers it,
// and Chromium throttles or pauses the page, webcam included. Same flags start.bat uses.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

let win = null, tray = null, server = null, quitting = false;

if (!app.requestSingleInstanceLock()) {
  app.exit(0);
} else {
  app.on('second-instance', () => showWindow());
  app.whenReady().then(main);
}

const prefsFile = () => path.join(app.getPath('userData'), 'prefs.json');
function readPrefs() { try { return JSON.parse(fs.readFileSync(prefsFile(), 'utf8')); } catch { return {}; } }
function writePrefs(p) { try { fs.writeFileSync(prefsFile(), JSON.stringify({ ...readPrefs(), ...p })); } catch (e) { console.warn(e); } }

async function main() {
  // Tests get a profile of their own and must never touch the data you use while developing.
  const dataDir = app.isPackaged || TEST ? path.join(app.getPath('userData'), 'data') : path.join(__dirname, '..', 'data');
  try {
    // The Streamlabs token is kept with Windows' own encryption, readable only by this Windows user.
    const secret = safeStorage.isEncryptionAvailable() ? {
      encrypt: (s) => safeStorage.encryptString(s).toString('base64'),
      decrypt: (s) => safeStorage.decryptString(Buffer.from(s, 'base64')),
    } : null;
    server = await start({ port: PORT, dataDir, quiet: true, streamlabs: { secret, url: TEST ? process.env.MCVT_STREAMLABS_URL : undefined } });
  } catch (err) {
    if (!TEST) {
      dialog.showErrorBox('Minecraft VTuber', err.code === 'EADDRINUSE'
        ? `A porta ${PORT} já está em uso. Feche a outra cópia do Minecraft VTuber (ou o terminal do npm start) e abra de novo.`
        : `Não foi possível iniciar o servidor local:\n${err.message}`);
    }
    app.exit(1);
    return;
  }

  // Camera, mic and clipboard only for our own page; everything else is refused.
  const ours = (url) => sameOrigin(url, ORIGIN);
  const allowed = new Set(['media', 'clipboard-sanitized-write', 'clipboard-read']);
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => cb(allowed.has(permission) && ours(details.requestingUrl || wc.getURL())));
  session.defaultSession.setPermissionCheckHandler((wc, permission, origin) => allowed.has(permission) && ours(origin));

  createWindow();
  createTray();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#1d2230',
    title: 'Minecraft VTuber',
    icon: ICON,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      backgroundThrottling: false,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadURL(ORIGIN);

  // Links to other sites open in the normal browser.
  // The output window (the model on green, for window capture) is the app's own page, in its own window.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isOutputWindow(url, ORIGIN)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 1280, height: 720, title: 'Minecraft VTuber: saída', icon: ICON, autoHideMenuBar: true, backgroundColor: '#00ff00',
          // Captured by OBS or a screen share even when covered: never slow it down.
          webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
        },
      };
    }
    if (url.startsWith('https:')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('did-create-window', (child) => {   // the output window stays on this app's pages too
    child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    child.webContents.on('will-navigate', (e, url) => { if (!sameOrigin(url, ORIGIN)) e.preventDefault(); });
  });
  win.webContents.on('will-navigate', (e, url) => { if (!sameOrigin(url, ORIGIN)) e.preventDefault(); });
  win.webContents.on('will-redirect', (e, url) => { if (!sameOrigin(url, ORIGIN)) e.preventDefault(); });

  // Tell the page how much to draw: nothing when nobody can see it, a little while a
  // game has focus. Tracking and the overlay keep going either way.
  const mode = (m) => { if (!win.isDestroyed()) win.webContents.send('render-mode', m); };
  win.on('minimize', () => mode('off'));
  win.on('hide', () => mode('off'));
  win.on('restore', () => mode(win.isFocused() ? 'full' : 'slow'));
  win.on('show', () => mode(win.isFocused() ? 'full' : 'slow'));
  win.on('focus', () => mode('full'));
  win.on('blur', () => { if (win.isVisible() && !win.isMinimized()) mode('slow'); });

  win.on('close', async (e) => {
    if (quitting || TEST) return;
    let { closeToTray } = readPrefs();
    if (closeToTray === undefined) {
      e.preventDefault();
      const { response } = await dialog.showMessageBox(win, {
        type: 'question',
        buttons: ['Continuar na bandeja', 'Sair'],
        defaultId: 0,
        cancelId: 0,
        title: 'Minecraft VTuber',
        message: 'Continuar rodando na bandeja?',
        detail: 'Na bandeja, o rastreamento e o overlay do Streamlabs continuam funcionando. Para sair de vez, use "Sair" no ícone perto do relógio.',
      });
      closeToTray = response === 0;
      writePrefs({ closeToTray });
      if (closeToTray) win.hide(); else quit();
      return;
    }
    if (closeToTray) { e.preventDefault(); win.hide(); }
  });
  win.on('closed', () => { win = null; });
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip('Minecraft VTuber');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Mostrar janela', click: showWindow },
    { label: 'Copiar link do overlay', click: () => clipboard.writeText(OVERLAY_URL) },
    { type: 'separator' },
    { label: 'Sair', click: quit },
  ]));
  tray.on('double-click', showWindow);
}

function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function quit() {
  quitting = true;
  app.quit();
}

app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { if (TEST) app.quit(); });   // otherwise it lives on in the tray
app.on('will-quit', () => { globalShortcut.unregisterAll(); server?.close(); });

// IPC from the preload.
const { ipcMain } = require('electron');
ipcMain.handle('copy-overlay-url', (_e, url) => clipboard.writeText(isOverlay(url, ORIGIN) ? url : OVERLAY_URL));
// Shortcuts that work while a game has focus: [[key, id], ...] become Ctrl+Alt+key. Returns the keys Windows refused.
ipcMain.handle('set-hotkeys', (e, list) => {
  if (!win || e.sender !== win.webContents || !Array.isArray(list)) return [];
  globalShortcut.unregisterAll();
  return list.slice(0, 40).filter(([key, id]) => {
    if (!/^[a-z0-9=-]$/.test(key)) return true;
    try { return !globalShortcut.register(`Control+Alt+${key.toUpperCase()}`, () => win?.webContents.send('hotkey', String(id))); } catch { return true; }
  }).map(([key]) => String(key));
});
