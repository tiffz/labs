// Decides which apps the directory shows this visitor. Loaded in <head>, so the answer is known before
// the first paint; the rules it switches are at the end of /styles/labs-home.css.
//  - in-development: localhost only.
//  - private: localhost, or signed into a private app on this device.
// This only controls the directory. Production still serves every /app/ URL.
(function () {
  // The private apps use a restricted Google OAuth client (only the owner + husband can complete
  // sign-in), so a persisted identity effectively means "one of us". Synchronous localStorage read;
  // key mirrors IDENTITY_STORAGE_KEY in src/shared/google/encoreGoogleTokenStorage.ts.
  function hasPrivateAppAccess() {
    try {
      var identity = JSON.parse(window.localStorage.getItem('encore_google_identity_v1') || 'null');
      return !!(identity && typeof identity.email === 'string' && identity.email.trim());
    } catch (e) {
      return false;
    }
  }

  var isLocal = /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
  var show = document.documentElement.classList;
  if (isLocal) show.add('labs-shows-in-development');
  if (isLocal || hasPrivateAppAccess()) show.add('labs-shows-private');
})();
