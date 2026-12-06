(function () {
  const input = document.getElementById('artists-search');
  const list = document.getElementById('artists-list');
  const empty = document.getElementById('artists-search-empty');
  if (!input || !list) return;

  const items = Array.from(list.querySelectorAll('[data-artist-name]'));

  function applyFilter() {
    const query = input.value.trim().toLowerCase();
    let visible = 0;
    for (const item of items) {
      const name = (item.getAttribute('data-artist-name') || '').toLowerCase();
      const match = !query || name.includes(query);
      item.hidden = !match;
      if (match) visible += 1;
    }
    if (empty) {
      empty.hidden = visible > 0 || items.length === 0;
      empty.classList.toggle('hidden', empty.hidden);
    }
  }

  input.addEventListener('input', applyFilter);
  input.addEventListener('search', applyFilter);
})();
