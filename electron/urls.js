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

/** True for the links the app offers to copy: the overlay page (?cam=...) and the actions for a Stream Deck. */
function isAppLink(url, origin) {
  return sameOrigin(url, origin) && /^\/(overlay|api\/acao\/[a-z]+)$/.test(new URL(url).pathname);
}

module.exports = { sameOrigin, isOutputWindow, isAppLink };
