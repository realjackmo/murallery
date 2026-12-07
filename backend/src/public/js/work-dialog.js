/* Murallery: "Read about this" pop-up for works
   Goes in backend/src/public/js/work-dialog.js (CSP: script-src 'self').

   Each work card has a trigger:
     <a class="read-more" href="{source_url or #work-W001}" data-dialog="work-W001">Read about this</a>
   and its dialog, rendered by the server right after the card:
     <dialog class="work-dialog" id="work-W001" aria-labelledby="work-W001-title">…</dialog>

   Without JS the link simply opens the source page (or jumps to the card).
   With JS it opens the dialog. Closes on ✕, Esc, or a click on the backdrop.
*/
(function () {
  'use strict';
  if (typeof HTMLDialogElement !== 'function') return; // very old browsers: keep the plain link

  var lastTrigger = null;

  document.addEventListener('click', function (e) {
    var trigger = e.target.closest('[data-dialog]');
    if (trigger) {
      var dlg = document.getElementById(trigger.getAttribute('data-dialog'));
      if (!dlg) return;
      e.preventDefault();
      lastTrigger = trigger;
      dlg.showModal();
      document.documentElement.classList.add('dialog-open');
      var first = dlg.querySelector('.carousel-track') || dlg.querySelector('.dialog-close');
      if (first) first.focus({ preventScroll: true });
      return;
    }
    var close = e.target.closest('.dialog-close');
    if (close) {
      close.closest('dialog').close();
      return;
    }
    // Click on the backdrop (the dialog element itself, outside its panel)
    if (e.target.tagName === 'DIALOG' && e.target.classList.contains('work-dialog')) {
      e.target.close();
    }
  });

  document.addEventListener('close', function (e) {
    if (!e.target.classList || !e.target.classList.contains('work-dialog')) return;
    document.documentElement.classList.remove('dialog-open');
    if (lastTrigger) lastTrigger.focus({ preventScroll: true });
  }, true);

  // Open straight from a shared link: /artists/banksy#work-W001
  if (location.hash && /^#work-/.test(location.hash)) {
    var d = document.getElementById(location.hash.slice(1));
    if (d && d.tagName === 'DIALOG') d.showModal();
  }
})();
