/* Murallery — Artists list: search + Country + Status filters
   Replaces backend/src/public/js/artists-search.js (CSP: script-src 'self').
   The server renders a <form method="get"> that already works without JS
   (?q=&country=&status=). This script makes it instant and keeps the URL in sync.

   Each row: <tr class="artist-item" data-href="/artists/banksy" data-countries="UK" data-status="Active"
                 data-name="banksy" data-from="UK" data-based="UK" data-works="7"
                 data-search="name origin based-in countries">
   Sortable headers: <th aria-sort="…"><button type="button" data-sort="name|from|based|status|works">…</button></th>
*/
(() => {
  document.documentElement.classList.add('js');

  const form = document.getElementById('artist-filters');
  if (!form) return;

  const input = document.getElementById('artist-search');
  const box = input.closest('.m-search');
  const clearSearch = box.querySelector('.m-search__clear');
  const country = document.getElementById('filter-country');
  const status = document.getElementById('filter-status');
  const count = document.getElementById('artist-count');
  const empty = document.getElementById('no-results');
  const clearAll = document.getElementById('clear-filters');
  const items = [...document.querySelectorAll('.artist-item')];

  // Accent-insensitive: "lodz" finds Łódź, "oscar" finds Óscar
  const norm = (s) =>
    (s || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/ł/g, 'l')
      .replace(/ı/g, 'i')
      .toLowerCase()
      .trim();

  const index = items.map((el) => ({
    el,
    text: norm(el.dataset.search || el.textContent),
    countries: (el.dataset.countries || '').split('|').filter(Boolean),
    status: el.dataset.status || '',
  }));

  const state = () => ({
    q: input.value.trim(),
    country: country.value,
    status: status.value,
  });

  function run() {
    const s = state();
    const terms = norm(s.q).split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const it of index) {
      const hit =
        terms.every((t) => it.text.includes(t)) &&
        (!s.country || it.countries.includes(s.country)) &&
        (!s.status || it.status === s.status);
      it.el.hidden = !hit;
      if (hit) shown++;
    }
    const filtered = Boolean(s.q || s.country || s.status);
    box.classList.toggle('has-value', s.q.length > 0);
    clearSearch.hidden = s.q.length === 0;
    clearAll.hidden = !filtered;
    count.textContent = filtered
      ? `${shown} of ${items.length} artists`
      : `${items.length} artists`;
    empty.hidden = shown > 0;

    const url = new URL(location);
    for (const k of ['q', 'country', 'status']) {
      s[k] ? url.searchParams.set(k, s[k]) : url.searchParams.delete(k);
    }
    history.replaceState(null, '', url);
  }

  let t;
  input.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(run, 80);
  });
  country.addEventListener('change', run);
  status.addEventListener('change', run);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    run();
  });

  clearSearch.addEventListener('click', () => {
    input.value = '';
    run();
    input.focus();
  });
  clearAll.addEventListener('click', () => {
    input.value = '';
    country.value = '';
    status.value = '';
    run();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      input.value = '';
      run();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== input && !/input|textarea|select/i.test(e.target.tagName)) {
      e.preventDefault();
      input.focus();
    }
  });

  // Sorting (client-side; the server renders A→Z by name)
  const tbody = document.querySelector('.artists-table tbody');
  const heads = [...document.querySelectorAll('.artists-table th[data-col]')];
  function sortBy(key, dir) {
    const rows = [...tbody.querySelectorAll('tr.artist-item')];
    const val = (r) => (key === 'works' ? Number(r.dataset.works) || 0 : norm(r.dataset[key]));
    rows.sort((a, b) => {
      const x = val(a), y = val(b);
      if (x === y) return norm(a.dataset.name).localeCompare(norm(b.dataset.name));
      if (x === '' ) return 1; // blanks always last
      if (y === '') return -1;
      return (x > y ? 1 : -1) * (dir === 'descending' ? -1 : 1);
    });
    rows.forEach((r) => tbody.appendChild(r));
    heads.forEach((h) => h.setAttribute('aria-sort', h.dataset.col === key ? dir : 'none'));
  }
  heads.forEach((th) => {
    th.querySelector('button').addEventListener('click', () => {
      const key = th.dataset.col;
      const dir = th.getAttribute('aria-sort') === 'ascending' ? 'descending'
        : th.getAttribute('aria-sort') === 'descending' ? 'ascending'
        : key === 'works' ? 'descending' : 'ascending';
      sortBy(key, dir);
    });
  });

  // Whole row is clickable; the artist name stays the real link for keyboard/screen readers
  tbody.addEventListener('click', (e) => {
    if (e.target.closest('a')) return;
    const tr = e.target.closest('tr.artist-item');
    if (tr && tr.dataset.href) location.href = tr.dataset.href;
  });

  // Start from the URL (the server already pre-filtered; this just syncs the UI)
  const p = new URLSearchParams(location.search);
  input.value = p.get('q') || '';
  if (p.get('country')) country.value = p.get('country');
  if (p.get('status')) status.value = p.get('status');
  run();
})();
