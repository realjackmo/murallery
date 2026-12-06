(() => {
  const CARD_SELECTOR = '.artist-card'; // matches <li class="artist-card"> on /artists
  const input = document.getElementById('artist-search');
  if (!input) return;
  const box = input.closest('.m-search');
  const clear = box.querySelector('.m-search__clear');
  const count = document.getElementById('artist-search-count');
  const empty = document.querySelector('.m-search__empty');
  const cards = [...document.querySelectorAll(CARD_SELECTOR)];

  // Accent-insensitive: "lodz" finds Łódź, "oscar" finds Óscar
  const norm = (s) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ł/g, 'l')
      .replace(/ı/g, 'i')
      .toLowerCase()
      .trim();
  const index = cards.map((el) => ({ el, text: norm(el.textContent) }));

  function run() {
    const q = norm(input.value);
    const terms = q.split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const { el, text } of index) {
      const hit = terms.every((t) => text.includes(t)); // every word must match
      el.hidden = !hit;
      if (hit) shown++;
    }
    box.classList.toggle('has-value', q.length > 0);
    clear.hidden = q.length === 0;
    count.textContent = q ? `${shown} of ${cards.length} artists` : `${cards.length} artists`;
    empty.hidden = shown > 0;
    if (!shown) empty.querySelector('span').textContent = input.value.trim();
    const url = new URL(location); // keep the search in the URL
    q ? url.searchParams.set('q', input.value.trim()) : url.searchParams.delete('q');
    history.replaceState(null, '', url);
  }

  let t;
  input.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(run, 80);
  });
  clear.addEventListener('click', () => {
    input.value = '';
    run();
    input.focus();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      input.value = '';
      run();
    }
  });
  document.addEventListener('keydown', (e) => {
    // "/" jumps to search
    if (
      e.key === '/' &&
      document.activeElement !== input &&
      !/input|textarea/i.test(e.target.tagName)
    ) {
      e.preventDefault();
      input.focus();
    }
  });

  input.value = new URLSearchParams(location.search).get('q') || '';
  run();
})();
