// Pure URL helpers for the Electron main process (kept apart so they can be unit tested).

/** True only when `url` has exactly this origin (scheme, host and port). */
function sameOrigin(url, origin) {
  try { return new URL(url).origin === origin; } catch { return false; }
}

/** True for the app's own output window: the overlay page on green (OBS → Open output window). */
function isOutputWindow(url, origin) {
  if (!sameOrigin(url, origin)) return false;
  const u = new URL(url);
  return u.pathname === '/overlay' && u.searchParams.has('green');
}

/** True for a link to the app's overlay page, with or without its own framing (?cam=...). */
function isOverlay(url, origin) {
  return sameOrigin(url, origin) && new URL(url).pathname === '/overlay';
}

module.exports = { sameOrigin, isOutputWindow, isOverlay };
