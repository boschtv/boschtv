/* Laptop-only helper. Makes Chrome behave a little like a VIDAA TV for testing.
   Keys are turned into the codes a VIDAA remote sends. The Hisense_* functions are fakes. */
(function () {
  var map = {
    F1: 403, F2: 404, F3: 405, F4: 406,        // red green yellow blue
    p: 415, o: 19, k: 463, s: 413,             // play, pause, play/pause, stop
    '[': 412, ']': 417,                        // rewind, fast forward
    '=': 427, '-': 428,                        // channel up, channel down
    Escape: 8                                  // Back (the real key sends 8, like Backspace)
  };
  document.addEventListener('keydown', function (e) {
    if (e.isTrusted === false) { return; }
    var code = map[e.key];
    if (!code) { return; }
    e.preventDefault(); e.stopImmediatePropagation();
    var ev = new Event('keydown', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'keyCode', { get: function () { return code; } });
    Object.defineProperty(ev, 'which', { get: function () { return code; } });
    Object.defineProperty(ev, 'key', { get: function () { return 'VIDAA-' + code; } });
    (document.activeElement || document).dispatchEvent(ev);
  }, true);
  var fake = {
    Hisense_GetDeviceID: 'dev-laptop-0000', Hisense_GetFirmWareVersion: 'V0000.09.09A.P0930',
    Hisense_GetModelName: 'LAPTOP-CHROME', Hisense_GetBrand: 'hisense', Hisense_GetCountryCode: 'NLD',
    Hisense_Get4KSupportState: true, Hisense_GetSupportForHDR: '1', Hisense_GetResolution: '1920,1080,0,60'
  };
  Object.keys(fake).forEach(function (k) { if (!window[k]) { window[k] = function () { return fake[k]; }; } });
})();
