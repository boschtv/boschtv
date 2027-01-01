/* Laptop-only helper: makes Chrome send the key codes of a Titan OS remote, and gives the page a fake of the
   TV's exit function. Never put it on a host. */
(function () {
  var jvc = /Vestel/.test(navigator.userAgent);
  var map = {
    F1: 403, F2: 404, F3: 405, F4: 406,        // red green yellow blue
    p: 415, o: 19, k: 179, s: 413,             // play, pause, play/pause, stop
    '[': 412, ']': 417,                        // rewind, fast forward
    '=': 33, '-': 34,                          // channel up, channel down
    Escape: jvc ? 461 : 8                      // Back: 461 on a JVC, 8 on the others
  };
  document.addEventListener('keydown', function (e) {
    if (e.isTrusted === false) { return; }
    var code = map[e.key];
    // Letters go into a text field as they are.
    var typing = /^(INPUT|TEXTAREA)$/.test((document.activeElement || {}).tagName || '');
    if (!code || (typing && e.key.length === 1)) { return; }
    e.preventDefault(); e.stopImmediatePropagation();
    var ev = new Event('keydown', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'keyCode', { get: function () { return code; } });
    Object.defineProperty(ev, 'which', { get: function () { return code; } });
    Object.defineProperty(ev, 'key', { get: function () { return 'TITANOS-' + code; } });
    (document.activeElement || document).dispatchEvent(ev);
  }, true);
  window.SmartTvA_API = { exit: function () { document.title = 'SmartTvA_API.exit()'; console.log('SmartTvA_API.exit()'); } };
})();
