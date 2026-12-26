/**
 * imposter-hold.js — "press and hold" buttons for Imposter.
 *
 * holdToConfirm(btn, onDone, ms) makes a button fire only after it has been
 * held down for `ms`. Letting go early does nothing. A tap or click alone
 * never fires it. Works with a finger, a mouse, and Space/Enter on a keyboard.
 *
 * While held the button carries the class `holding`; CSS grows a fill bar
 * across it over the same time (via the --hold-ms variable) so you can see
 * how long is left.
 */
(function (root) {
  'use strict';

  function holdToConfirm(btn, onDone, ms) {
    ms = ms || 1500;
    let timer = null;
    btn.style.setProperty('--hold-ms', ms + 'ms');

    function start(e) {
      if (e && e.cancelable) e.preventDefault();
      if (timer) return;
      btn.classList.add('holding');
      timer = setTimeout(() => {
        timer = null;
        btn.classList.remove('holding');
        onDone();
      }, ms);
    }
    function stop() {
      if (timer) { clearTimeout(timer); timer = null; }
      btn.classList.remove('holding');
    }

    btn.addEventListener('pointerdown', e => {
      if (e.button !== undefined && e.button !== 0) return;
      // Keep getting pointerup even if the finger slides a little.
      try { btn.setPointerCapture && btn.setPointerCapture(e.pointerId); } catch (_) { /* fine */ }
      start(e);
    });
    ['pointerup', 'pointercancel', 'lostpointercapture', 'blur'].forEach(t => btn.addEventListener(t, stop));
    btn.addEventListener('keydown', e => {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      e.preventDefault();
      if (!e.repeat) start();
    });
    btn.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') stop(); });
    // A long press on a phone would otherwise open the copy/share menu.
    btn.addEventListener('contextmenu', e => e.preventDefault());

    return { cancel: stop };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { holdToConfirm };
  else root.ImpHold = { holdToConfirm };
})(typeof window !== 'undefined' ? window : this);
