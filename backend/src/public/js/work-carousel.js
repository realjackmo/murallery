/* Murallery — work photo carousel
   Goes in backend/src/public/js/work-carousel.js (CSP: script-src 'self', so no inline JS).
   Progressive enhancement: without JS the track is still a swipeable, scroll-snapping strip.
   Markup contract (rendered by the server):

   <div class="carousel" data-carousel aria-roledescription="carousel" aria-label="Photos of …">
     <div class="carousel-track" tabindex="0">
       <figure class="carousel-slide" aria-roledescription="slide" aria-label="1 of 3">…</figure>
     </div>
     <button class="carousel-btn prev" type="button" aria-label="Previous photo" hidden>…</button>
     <button class="carousel-btn next" type="button" aria-label="Next photo" hidden>…</button>
     <div class="carousel-dots" hidden></div>
     <span class="carousel-count" hidden></span>
   </div>
*/
(function () {
  'use strict';

  function setup(root) {
    var track = root.querySelector('.carousel-track');
    var slides = Array.prototype.slice.call(root.querySelectorAll('.carousel-slide'));
    if (!track || slides.length < 2) return;

    var prev = root.querySelector('.carousel-btn.prev');
    var next = root.querySelector('.carousel-btn.next');
    var dotsBox = root.querySelector('.carousel-dots');
    var count = root.querySelector('.carousel-count');
    var current = 0;

    var dots = slides.map(function (_, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'carousel-dot';
      b.setAttribute('aria-label', 'Show photo ' + (i + 1) + ' of ' + slides.length);
      b.addEventListener('click', function () { go(i); });
      dotsBox.appendChild(b);
      return b;
    });

    [prev, next, dotsBox, count].forEach(function (el) { if (el) el.hidden = false; });
    root.classList.add('is-ready');

    function go(i) {
      i = Math.max(0, Math.min(slides.length - 1, i));
      var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      track.scrollTo({ left: slides[i].offsetLeft - track.offsetLeft, behavior: reduce ? 'auto' : 'smooth' });
    }

    function update(i) {
      current = i;
      dots.forEach(function (d, j) { d.setAttribute('aria-current', j === i ? 'true' : 'false'); });
      slides.forEach(function (s, j) { s.setAttribute('aria-hidden', j === i ? 'false' : 'true'); });
      prev.disabled = i === 0;
      next.disabled = i === slides.length - 1;
      if (count) count.textContent = (i + 1) + ' / ' + slides.length;
    }

    prev.addEventListener('click', function () { go(current - 1); });
    next.addEventListener('click', function () { go(current + 1); });
    track.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); go(current + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(current - 1); }
    });

    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting && en.intersectionRatio > 0.6) update(slides.indexOf(en.target));
        });
      }, { root: track, threshold: [0.6] });
      slides.forEach(function (s) { io.observe(s); });
    } else {
      track.addEventListener('scroll', function () {
        update(Math.round(track.scrollLeft / track.clientWidth));
      }, { passive: true });
    }
    update(0);
  }

  function init() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-carousel]'), setup);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
