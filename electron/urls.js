// Pure URL helpers for the Electron main process (kept apart so they can be unit tested).

/** True only when `url` has exactly this origin (scheme, host and port). */
function sameOrigin(url, origin) {
  try { return new URL(url).origin === origin; } catch { return false; }
}

module.exports = { sameOrigin };
