(function () {
  const page = document.body.dataset.page || 'hub';
  const userEmailEl = document.getElementById('user-email');
  const logoutBtn = document.getElementById('logout-btn');

  const waitlistBody = document.getElementById('waitlist-body');
  const waitlistEmpty = document.getElementById('waitlist-empty');
  const waitlistSearchEmpty = document.getElementById('waitlist-search-empty');
  const waitlistListSearch = document.getElementById('waitlist-list-search');
  const waitlistAlert = document.getElementById('waitlist-alert');
  const waitlistModal = document.getElementById('waitlist-modal');
  const waitlistForm = document.getElementById('waitlist-form');
  const waitlistModalTitle = document.getElementById('waitlist-modal-title');

  const blogBody = document.getElementById('blog-body');
  const blogEmpty = document.getElementById('blog-empty');
  const blogSearchEmpty = document.getElementById('blog-search-empty');
  const blogListSearch = document.getElementById('blog-list-search');
  const blogAlert = document.getElementById('blog-alert');
  const blogModal = document.getElementById('blog-modal');
  const blogForm = document.getElementById('blog-form');
  const blogModalTitle = document.getElementById('blog-modal-title');

  const artistsBody = document.getElementById('artists-body');
  const artistsEmpty = document.getElementById('artists-empty');
  const artistsSearchEmpty = document.getElementById('artists-search-empty');
  const artistsListSearch = document.getElementById('artists-list-search');
  const artistsAlert = document.getElementById('artists-alert');
  const artistsListView = document.getElementById('artists-list-view');
  const artistsDetailView = document.getElementById('artists-detail-view');
  const artistDetailAlert = document.getElementById('artist-detail-alert');
  const artistForm = document.getElementById('artist-form');
  const artistCreateModal = document.getElementById('artist-create-modal');
  const artistCreateForm = document.getElementById('artist-create-form');
  const artistCreateAlert = document.getElementById('artist-create-alert');
  const artistPictureUploadBtn = document.getElementById('artist-picture-upload-btn');
  const worksBody = document.getElementById('works-body');
  const worksEmpty = document.getElementById('works-empty');
  const workModal = document.getElementById('work-modal');
  const workForm = document.getElementById('work-form');
  const workModalTitle = document.getElementById('work-modal-title');
  const worksImportForm = document.getElementById('works-import-form');

  let currentArtist = null;
  let currentWorks = [];

  function slugify(value) {
    return String(value || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 120);
  }

  function formatDate(value) {
    if (!value) return '—';
    const d = new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z');
    if (Number.isNaN(d.getTime())) return value;
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function showAlert(el, message, kind) {
    el.textContent = message;
    el.classList.remove('hidden', 'alert-error', 'alert-ok');
    el.classList.add(kind === 'error' ? 'alert-error' : 'alert-ok');
  }

  function hideAlert(el) {
    el.classList.add('hidden');
    el.textContent = '';
  }

  async function api(url, options) {
    const opts = { credentials: 'same-origin', ...options };
    const headers = { Accept: 'application/json', ...(opts.headers || {}) };
    if (!(opts.body instanceof FormData)) {
      headers['Content-Type'] = headers['Content-Type'] || 'application/json';
    } else {
      delete headers['Content-Type'];
    }
    opts.headers = headers;

    const res = await fetch(url, opts);
    if (res.status === 401) {
      window.location.href = '/login';
      throw new Error('Unauthorized');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = Array.isArray(data.details) && data.details.length
        ? ` ${data.details.slice(0, 3).join(' ')}`
        : '';
      throw new Error((data.error || 'Request failed') + detail);
    }
    return data;
  }

  function openModal(el) {
    el.classList.remove('hidden');
    el.hidden = false;
  }

  function closeModal(el) {
    el.classList.add('hidden');
    el.hidden = true;
  }


  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function loadSession() {
    const data = await api('/auth/status');
    if (!data.authenticated) {
      window.location.href = '/login';
      return;
    }
    userEmailEl.textContent = data.user.email;
  }

  function filterWaitlistList() {
    const query = (waitlistListSearch && waitlistListSearch.value.trim().toLowerCase()) || '';
    const rows = Array.from(waitlistBody.querySelectorAll('tr'));
    let visible = 0;
    for (const row of rows) {
      const haystack = (row.getAttribute('data-search') || '').toLowerCase();
      const match = !query || haystack.includes(query);
      row.hidden = !match;
      if (match) visible += 1;
    }
    const hasRows = rows.length > 0;
    waitlistEmpty.classList.toggle('hidden', hasRows);
    if (waitlistSearchEmpty) {
      waitlistSearchEmpty.classList.toggle('hidden', !hasRows || visible > 0 || !query);
    }
  }

  function filterBlogList() {
    const query = (blogListSearch && blogListSearch.value.trim().toLowerCase()) || '';
    const rows = Array.from(blogBody.querySelectorAll('tr'));
    let visible = 0;
    for (const row of rows) {
      const haystack = (row.getAttribute('data-search') || '').toLowerCase();
      const match = !query || haystack.includes(query);
      row.hidden = !match;
      if (match) visible += 1;
    }
    const hasRows = rows.length > 0;
    blogEmpty.classList.toggle('hidden', hasRows);
    if (blogSearchEmpty) {
      blogSearchEmpty.classList.toggle('hidden', !hasRows || visible > 0 || !query);
    }
  }

  function waitlistStatusLabel(item) {
    return item.unsubscribed ? 'Unsubscribed' : 'Subscribed';
  }

  function syncWaitlistExportHref() {
    const exportBtn = document.getElementById('export-waitlist-btn');
    const excludeToggle = document.getElementById('waitlist-exclude-unsubscribed');
    if (!exportBtn) return;
    const exclude = !excludeToggle || excludeToggle.checked;
    exportBtn.href = exclude
      ? '/api/waitlist/export.csv?exclude_unsubscribed=1'
      : '/api/waitlist/export.csv';
  }

  async function loadWaitlist() {
    const data = await api('/api/waitlist');
    waitlistBody.innerHTML = '';
    if (!data.items.length) {
      waitlistEmpty.classList.remove('hidden');
      if (waitlistSearchEmpty) waitlistSearchEmpty.classList.add('hidden');
      filterWaitlistList();
      return;
    }
    waitlistEmpty.classList.add('hidden');
    for (const item of data.items) {
      const tr = document.createElement('tr');
      const status = waitlistStatusLabel(item);
      const searchBits = [item.email, item.source, status, item.notes, item.utm_source, item.utm_campaign]
        .filter(Boolean)
        .join(' ');
      tr.setAttribute('data-search', searchBits);
      const statusClass = item.unsubscribed ? 'badge badge-muted' : 'badge badge-ok';
      tr.innerHTML = `
        <td>${escapeHtml(item.email)}</td>
        <td><span class="badge">${escapeHtml(item.source)}</span></td>
        <td><span class="${statusClass}">${escapeHtml(status)}</span></td>
        <td class="muted">${escapeHtml(formatDate(item.created_at))}</td>
        <td class="muted">${escapeHtml(item.notes || '—')}</td>
        <td class="actions"><div class="row-actions">
          <button type="button" data-edit-waitlist="${item.id}">Edit</button>
          <button type="button" class="danger" data-delete-waitlist="${item.id}">Delete</button>
        </div></td>`;
      waitlistBody.appendChild(tr);
    }
    filterWaitlistList();
  }

  async function loadBlog() {
    const data = await api('/api/blog');
    blogBody.innerHTML = '';
    if (!data.items.length) {
      blogEmpty.classList.remove('hidden');
      if (blogSearchEmpty) blogSearchEmpty.classList.add('hidden');
      filterBlogList();
      return;
    }
    blogEmpty.classList.add('hidden');
    for (const item of data.items) {
      const tr = document.createElement('tr');
      const statusLabel = item.published ? 'published' : 'draft';
      const searchBits = [item.title, item.slug, statusLabel].filter(Boolean).join(' ');
      tr.setAttribute('data-search', searchBits);
      const status = item.published
        ? '<span class="badge badge-on">Published</span>'
        : '<span class="badge badge-off">Draft</span>';
      tr.innerHTML = `
        <td>${escapeHtml(item.title)}</td>
        <td class="muted">${escapeHtml(item.slug)}</td>
        <td>${status}</td>
        <td class="muted">${escapeHtml(formatDate(item.updated_at))}</td>
        <td class="actions"><div class="row-actions">
          <button type="button" data-edit-blog="${item.id}">Edit</button>
          <button type="button" class="danger" data-delete-blog="${item.id}">Delete</button>
        </div></td>`;
      blogBody.appendChild(tr);
    }
    filterBlogList();
  }

  function showArtistsList() {
    currentArtist = null;
    currentWorks = [];
    artistsDetailView.classList.add('hidden');
    artistsDetailView.hidden = true;
    artistsListView.classList.remove('hidden');
    artistsListView.hidden = false;
  }

  function setPicturePreview(url) {
    const img = document.getElementById('artist-picture-preview');
    const placeholder = document.getElementById('artist-picture-placeholder');
    if (url) {
      img.src = url;
      img.classList.remove('hidden');
      placeholder.classList.add('hidden');
    } else {
      img.removeAttribute('src');
      img.classList.add('hidden');
      placeholder.classList.remove('hidden');
    }
  }

  function updatePictureCaptionPreview() {
    const preview = document.getElementById('artist-picture-caption-preview');
    if (!preview) return;
    const credit = document.getElementById('artist-picture-credit').value.trim();
    const source = document.getElementById('artist-picture-source').value.trim();
    if (!credit) {
      preview.textContent = '';
      return;
    }
    preview.textContent = source
      ? `Caption preview: Photo: ${credit} (linked to source)`
      : `Caption preview: Photo: ${credit}`;
  }

  function fillCountryDatalist(artists) {
    const list = document.getElementById('country-datalist');
    if (!list) return;
    const set = new Set();
    for (const item of artists || []) {
      if (item.origin_country) set.add(item.origin_country);
      String(item.based_countries || '')
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((c) => set.add(c));
    }
    list.innerHTML = [...set]
      .sort((a, b) => a.localeCompare(b))
      .map((c) => `<option value="${escapeHtml(c)}"></option>`)
      .join('');
  }

  function renderWorks(works) {
    currentWorks = works || [];
    worksBody.innerHTML = '';
    if (!currentWorks.length) {
      worksEmpty.classList.remove('hidden');
      return;
    }
    worksEmpty.classList.add('hidden');
    for (const work of currentWorks) {
      const photoCount = Array.isArray(work.photos) ? work.photos.length : 0;
      const coords =
        work.lat != null && work.lng != null ? `${work.lat}, ${work.lng}` : '—';
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${escapeHtml(work.name || '—')}</td>
        <td>${escapeHtml(work.city || '—')}</td>
        <td>${escapeHtml(work.country || '—')}</td>
        <td class="muted">${escapeHtml(coords)}</td>
        <td><span class="badge">${escapeHtml(work.status || 'Check')}</span></td>
        <td class="muted">${photoCount}</td>
        <td class="actions"><div class="row-actions">
          <button type="button" data-edit-work="${work.id}">Edit</button>
          <button type="button" class="danger" data-delete-work="${work.id}">Delete</button>
        </div></td>`;
      worksBody.appendChild(tr);
    }
  }

  function renderWorkPhotos(photos) {
    const strip = document.getElementById('work-photos-strip');
    if (!strip) return;
    const list = photos || [];
    if (!list.length) {
      strip.innerHTML = '<p class="hint">No photos yet.</p>';
      return;
    }
    strip.innerHTML = list
      .map(
        (photo, index) => `
      <div class="work-photo-thumb" data-photo-id="${photo.id}">
        <img src="${escapeHtml(photo.url)}" alt="${escapeHtml(photo.alt || '')}">
        <div class="row-actions">
          <button type="button" data-photo-up="${photo.id}" ${index === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" data-photo-down="${photo.id}" ${index === list.length - 1 ? 'disabled' : ''}>↓</button>
          <button type="button" class="danger" data-photo-delete="${photo.id}">×</button>
        </div>
        <p class="hint">${escapeHtml(photo.credit || 'No credit')}</p>
      </div>`
      )
      .join('');
  }

  function fillArtistForm(artist) {
    document.getElementById('artist-id').value = artist.id;
    document.getElementById('artist-name').value = artist.name || '';
    document.getElementById('artist-slug').value = artist.slug || '';
    document.getElementById('artist-slug').dataset.touched = '1';
    document.getElementById('artist-status').value = artist.status || 'Active';
    document.getElementById('artist-origin').value = artist.origin || '';
    document.getElementById('artist-based-in').value = artist.based_in || '';
    document.getElementById('artist-origin-country').value = artist.origin_country || '';
    document.getElementById('artist-based-countries').value = artist.based_countries || '';
    document.getElementById('artist-bio').value = artist.short_bio || '';
    document.getElementById('artist-instagram').value = artist.instagram || '';
    document.getElementById('artist-website').value = artist.website || '';
    document.getElementById('artist-picture-url').value = artist.picture_url || '';
    document.getElementById('artist-picture-credit').value = artist.picture_credit || '';
    document.getElementById('artist-picture-source').value = artist.picture_source_url || '';
    document.getElementById('artist-detail-title').textContent = artist.name;
    const link = document.getElementById('artist-public-link');
    link.href = `/artists/${encodeURIComponent(artist.slug)}`;
    link.textContent = `/artists/${artist.slug}`;
    setPicturePreview(artist.picture_url);
    updatePictureCaptionPreview();
  }

  async function openArtistDetail(id) {
    hideAlert(artistDetailAlert);
    const data = await api(`/api/artists/${id}`);
    currentArtist = data.item;
    fillArtistForm(data.item);
    renderWorks(data.works || []);
    artistsListView.classList.add('hidden');
    artistsListView.hidden = true;
    artistsDetailView.classList.remove('hidden');
    artistsDetailView.hidden = false;
  }

  function filterArtistsList() {
    const query = (artistsListSearch && artistsListSearch.value.trim().toLowerCase()) || '';
    const rows = Array.from(artistsBody.querySelectorAll('tr'));
    let visible = 0;
    for (const row of rows) {
      const name = (row.getAttribute('data-artist-name') || '').toLowerCase();
      const match = !query || name.includes(query);
      row.hidden = !match;
      if (match) visible += 1;
    }
    const hasRows = rows.length > 0;
    artistsEmpty.classList.toggle('hidden', hasRows);
    if (artistsSearchEmpty) {
      artistsSearchEmpty.classList.toggle('hidden', !hasRows || visible > 0 || !query);
    }
  }

  async function loadArtists() {
    const data = await api('/api/artists');
    artistsBody.innerHTML = '';
    fillCountryDatalist(data.items || []);
    if (!data.items.length) {
      artistsEmpty.classList.remove('hidden');
      if (artistsSearchEmpty) artistsSearchEmpty.classList.add('hidden');
      filterArtistsList();
      return;
    }
    artistsEmpty.classList.add('hidden');
    for (const item of data.items) {
      const tr = document.createElement('tr');
      tr.setAttribute('data-artist-name', item.name || '');
      tr.innerHTML = `
        <td>${escapeHtml(item.name)}</td>
        <td class="muted">${escapeHtml(item.origin || '—')}</td>
        <td class="muted">${escapeHtml(item.based_in || '—')}</td>
        <td><span class="badge">${escapeHtml(item.status)}</span></td>
        <td class="muted">${escapeHtml(item.works_count || 0)}</td>
        <td class="actions"><div class="row-actions">
          <button type="button" data-open-artist="${item.id}">Manage</button>
          <button type="button" class="danger" data-delete-artist="${item.id}">Delete</button>
        </div></td>`;
      artistsBody.appendChild(tr);
    }
    filterArtistsList();
  }

  function openWaitlistEditor(item) {
    document.getElementById('waitlist-id').value = item ? item.id : '';
    document.getElementById('waitlist-email').value = item ? item.email : '';
    document.getElementById('waitlist-source').value = item ? item.source : 'manual';
    document.getElementById('waitlist-notes').value = item ? item.notes || '' : '';
    waitlistModalTitle.textContent = item ? 'Edit email' : 'Add email';
    openModal(waitlistModal);
  }

  function openBlogEditor(item) {
    document.getElementById('blog-id').value = item ? item.id : '';
    document.getElementById('blog-title').value = item ? item.title : '';
    document.getElementById('blog-slug').value = item ? item.slug : '';
    document.getElementById('blog-format').value = item ? item.body_format : 'markdown';
    document.getElementById('blog-body').value = item ? item.body : '';
    document.getElementById('blog-published').checked = item ? Boolean(item.published) : false;
    blogModalTitle.textContent = item ? 'Edit post' : 'New post';
    openModal(blogModal);
  }

  function openWorkEditor(item) {
    document.getElementById('work-id').value = item ? item.id : '';
    document.getElementById('work-name').value = item ? item.name || '' : '';
    document.getElementById('work-year').value = item ? item.year || '' : '';
    document.getElementById('work-type').value = item ? item.type || '' : '';
    document.getElementById('work-country').value = item ? item.country || '' : '';
    document.getElementById('work-city').value = item ? item.city || '' : '';
    document.getElementById('work-address').value = item ? item.address || '' : '';
    document.getElementById('work-paste-coords').value = '';
    document.getElementById('work-lat').value = item && item.lat != null ? item.lat : '';
    document.getElementById('work-lng').value = item && item.lng != null ? item.lng : '';
    document.getElementById('work-precision').value = item ? item.coords_precision || '' : '';
    document.getElementById('work-status').value = item ? item.status || 'Check' : 'Check';
    document.getElementById('work-about').value = item ? item.about || '' : '';
    document.getElementById('work-note').value = item ? item.note || '' : '';
    document.getElementById('work-source-url').value = item ? item.source_url || '' : '';
    document.getElementById('work-photo-file').value = '';
    document.getElementById('work-photo-url').value = '';
    document.getElementById('work-photo-credit').value = '';
    document.getElementById('work-photo-source').value = '';
    document.getElementById('work-photo-credit-warning').hidden = true;
    const photosSection = document.getElementById('work-photos-section');
    if (photosSection) {
      photosSection.hidden = !item;
      renderWorkPhotos(item && item.photos ? item.photos : []);
    }
    workModalTitle.textContent = item ? 'Edit work' : 'Add work';
    openModal(workModal);
  }

  if (page === 'waitlist') {
    document.getElementById('add-waitlist-btn').addEventListener('click', () => openWaitlistEditor(null));
    syncWaitlistExportHref();
    const excludeToggle = document.getElementById('waitlist-exclude-unsubscribed');
    if (excludeToggle) {
      excludeToggle.addEventListener('change', syncWaitlistExportHref);
    }
    if (waitlistListSearch) {
      waitlistListSearch.addEventListener('input', filterWaitlistList);
      waitlistListSearch.addEventListener('search', filterWaitlistList);
    }
  }
  if (page === 'blog') {
    document.getElementById('add-post-btn').addEventListener('click', () => openBlogEditor(null));
    if (blogListSearch) {
      blogListSearch.addEventListener('input', filterBlogList);
      blogListSearch.addEventListener('search', filterBlogList);
    }
  }

  function resetArtistCreateForm() {
    artistCreateForm.reset();
    document.getElementById('create-artist-status').value = 'Active';
    delete document.getElementById('create-artist-slug').dataset.touched;
    hideAlert(artistCreateAlert);
  }

  async function uploadArtistPicture(artistId, file) {
    const formData = new FormData();
    formData.append('picture', file);
    return api(`/api/artists/${artistId}/picture`, {
      method: 'POST',
      body: formData,
    });
  }

  if (page === 'artists') {
  if (artistsListSearch) {
    artistsListSearch.addEventListener('input', filterArtistsList);
    artistsListSearch.addEventListener('search', filterArtistsList);
  }

  document.getElementById('add-artist-btn').addEventListener('click', () => {
    resetArtistCreateForm();
    openModal(artistCreateModal);
  });

  document.getElementById('add-work-btn').addEventListener('click', () => openWorkEditor(null));
  document.getElementById('artists-back-btn').addEventListener('click', async () => {
    showArtistsList();
    hideAlert(artistsAlert);
    await loadArtists();
  });
  } // end early artists buttons

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-close');
      closeModal(document.getElementById(id));
    });
  });

  [waitlistModal, blogModal, artistCreateModal, workModal].forEach((modal) => {
    if (!modal) return;
    modal.addEventListener('click', (event) => {
      if (event.target === modal) closeModal(modal);
    });
  });

  if (page === 'blog') {
  document.getElementById('blog-title').addEventListener('input', (event) => {
    const slugInput = document.getElementById('blog-slug');
    const id = document.getElementById('blog-id').value;
    if (!id && !slugInput.dataset.touched) {
      slugInput.value = slugify(event.target.value);
    }
  });

  document.getElementById('blog-slug').addEventListener('input', (event) => {
    event.target.dataset.touched = '1';
  });
  }

  if (page === 'artists') {
  document.getElementById('create-artist-name').addEventListener('input', (event) => {
    const slugInput = document.getElementById('create-artist-slug');
    if (!slugInput.dataset.touched) {
      slugInput.value = slugify(event.target.value);
    }
  });

  document.getElementById('create-artist-slug').addEventListener('input', (event) => {
    event.target.dataset.touched = '1';
  });

  document.getElementById('artist-name').addEventListener('input', (event) => {
    const slugInput = document.getElementById('artist-slug');
    if (!slugInput.dataset.touched) {
      slugInput.value = slugify(event.target.value);
    }
  });

  document.getElementById('artist-slug').addEventListener('input', (event) => {
    event.target.dataset.touched = '1';
  });

  const pictureUrlInput = document.getElementById('artist-picture-url');
  if (pictureUrlInput) {
    pictureUrlInput.addEventListener('input', (event) => {
      setPicturePreview(event.target.value.trim());
    });
  }

  } // end page === artists (slug/picture listeners)

  if (page === 'waitlist') {
  waitlistForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideAlert(waitlistAlert);
    const id = document.getElementById('waitlist-id').value;
    const payload = {
      email: document.getElementById('waitlist-email').value.trim(),
      source: document.getElementById('waitlist-source').value,
      notes: document.getElementById('waitlist-notes').value.trim() || null,
    };
    try {
      if (id) {
        await api(`/api/waitlist/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      } else {
        await api('/api/waitlist/admin', { method: 'POST', body: JSON.stringify(payload) });
      }
      closeModal(waitlistModal);
      showAlert(waitlistAlert, 'Saved.', 'ok');
      await loadWaitlist();
    } catch (err) {
      showAlert(waitlistAlert, err.message, 'error');
    }
  });

  } // end artists create/form/works

  if (page === 'blog') {
  blogForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideAlert(blogAlert);
    const id = document.getElementById('blog-id').value;
    const title = document.getElementById('blog-title').value.trim();
    const payload = {
      title,
      slug: document.getElementById('blog-slug').value.trim() || slugify(title),
      body: document.getElementById('blog-body').value,
      body_format: document.getElementById('blog-format').value,
      published: document.getElementById('blog-published').checked,
    };
    try {
      if (id) {
        await api(`/api/blog/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await api('/api/blog', { method: 'POST', body: JSON.stringify(payload) });
      }
      closeModal(blogModal);
      showAlert(blogAlert, 'Saved.', 'ok');
      await loadBlog();
    } catch (err) {
      showAlert(blogAlert, err.message, 'error');
    }
  });

  } // end waitlist form

  if (page === 'artists') {
  artistCreateForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideAlert(artistsAlert);
    hideAlert(artistCreateAlert);
    const name = document.getElementById('create-artist-name').value.trim();
    const payload = {
      name,
      slug: document.getElementById('create-artist-slug').value.trim() || slugify(name),
      status: document.getElementById('create-artist-status').value,
      origin: document.getElementById('create-artist-origin').value.trim(),
      based_in: document.getElementById('create-artist-based-in').value.trim(),
      origin_country: '',
      based_countries: '',
      short_bio: document.getElementById('create-artist-bio').value,
      instagram: document.getElementById('create-artist-instagram').value.trim(),
      website: document.getElementById('create-artist-website').value.trim(),
      picture_url: document.getElementById('create-artist-picture-url').value.trim(),
    };
    const pictureFile = document.getElementById('create-artist-picture-file').files[0];
    try {
      let data = await api('/api/artists', { method: 'POST', body: JSON.stringify(payload) });
      if (pictureFile) {
        data = await uploadArtistPicture(data.item.id, pictureFile);
      }
      closeModal(artistCreateModal);
      resetArtistCreateForm();
      await openArtistDetail(data.item.id);
      showAlert(
        artistDetailAlert,
        pictureFile ? 'Artist created with picture. Add works below.' : 'Artist created. Add works below.',
        'ok'
      );
    } catch (err) {
      showAlert(artistCreateAlert, err.message, 'error');
    }
  });

  artistForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!currentArtist) return;
    hideAlert(artistDetailAlert);
    const name = document.getElementById('artist-name').value.trim();
    const payload = {
      name,
      slug: document.getElementById('artist-slug').value.trim() || slugify(name),
      status: document.getElementById('artist-status').value,
      origin: document.getElementById('artist-origin').value.trim(),
      based_in: document.getElementById('artist-based-in').value.trim(),
      origin_country: document.getElementById('artist-origin-country').value.trim(),
      based_countries: document.getElementById('artist-based-countries').value.trim(),
      short_bio: document.getElementById('artist-bio').value,
      instagram: document.getElementById('artist-instagram').value.trim(),
      website: document.getElementById('artist-website').value.trim(),
      picture_url: document.getElementById('artist-picture-url').value.trim(),
      picture_credit: document.getElementById('artist-picture-credit').value.trim(),
      picture_source_url: document.getElementById('artist-picture-source').value.trim(),
    };
    const pictureFile = document.getElementById('artist-picture-file').files[0];
    try {
      let data = await api(`/api/artists/${currentArtist.id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      if (pictureFile) {
        data = await uploadArtistPicture(currentArtist.id, pictureFile);
        document.getElementById('artist-picture-file').value = '';
      }
      currentArtist = data.item;
      fillArtistForm(data.item);
      renderWorks(data.works || []);
      showAlert(artistDetailAlert, pictureFile ? 'Artist and picture saved.' : 'Artist saved.', 'ok');
    } catch (err) {
      showAlert(artistDetailAlert, err.message, 'error');
    }
  });

  if (artistPictureUploadBtn) artistPictureUploadBtn.addEventListener('click', async () => {
    if (!currentArtist) return;
    hideAlert(artistDetailAlert);
    const fileInput = document.getElementById('artist-picture-file');
    if (!fileInput.files || !fileInput.files[0]) {
      showAlert(artistDetailAlert, 'Choose a picture file first.', 'error');
      return;
    }
    try {
      const data = await uploadArtistPicture(currentArtist.id, fileInput.files[0]);
      currentArtist = data.item;
      fillArtistForm(data.item);
      fileInput.value = '';
      showAlert(artistDetailAlert, 'Picture uploaded.', 'ok');
    } catch (err) {
      showAlert(artistDetailAlert, err.message, 'error');
    }
  });

  document.getElementById('work-paste-coords').addEventListener('change', (event) => {
    const raw = String(event.target.value || '').trim();
    const match = raw.match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
    if (!match) return;
    document.getElementById('work-lat').value = match[1];
    document.getElementById('work-lng').value = match[2];
  });

  ['artist-picture-credit', 'artist-picture-source'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', updatePictureCaptionPreview);
  });

  document.getElementById('work-photo-credit').addEventListener('input', (event) => {
    const warn = document.getElementById('work-photo-credit-warning');
    const hasUrlOrFile =
      document.getElementById('work-photo-url').value.trim() ||
      (document.getElementById('work-photo-file').files &&
        document.getElementById('work-photo-file').files[0]);
    warn.hidden = !(hasUrlOrFile && !event.target.value.trim());
  });

  document.getElementById('work-photo-add-btn').addEventListener('click', async () => {
    if (!currentArtist) return;
    const workId = document.getElementById('work-id').value;
    if (!workId) {
      showAlert(artistDetailAlert, 'Save the work first, then add photos.', 'error');
      return;
    }
    const file = document.getElementById('work-photo-file').files[0];
    const url = document.getElementById('work-photo-url').value.trim();
    const credit = document.getElementById('work-photo-credit').value.trim();
    const source_url = document.getElementById('work-photo-source').value.trim();
    if (!file && !url) {
      showAlert(artistDetailAlert, 'Choose a photo file or paste a URL.', 'error');
      return;
    }
    if (!credit) {
      document.getElementById('work-photo-credit-warning').hidden = false;
    }
    try {
      let data;
      if (file) {
        const formData = new FormData();
        formData.append('picture', file);
        formData.append('credit', credit);
        formData.append('source_url', source_url);
        data = await api(`/api/artists/${currentArtist.id}/works/${workId}/photos`, {
          method: 'POST',
          body: formData,
        });
      } else {
        data = await api(`/api/artists/${currentArtist.id}/works/${workId}/photos`, {
          method: 'POST',
          body: JSON.stringify({ url, credit, source_url }),
        });
      }
      renderWorkPhotos(data.photos || []);
      document.getElementById('work-photo-file').value = '';
      document.getElementById('work-photo-url').value = '';
      document.getElementById('work-photo-credit').value = '';
      document.getElementById('work-photo-source').value = '';
      const refreshed = await api(`/api/artists/${currentArtist.id}`);
      currentWorks = refreshed.works || [];
      renderWorks(currentWorks);
      showAlert(artistDetailAlert, 'Photo added.', 'ok');
    } catch (err) {
      showAlert(artistDetailAlert, err.message, 'error');
    }
  });

  document.getElementById('work-photos-strip').addEventListener('click', async (event) => {
    if (!currentArtist) return;
    const workId = document.getElementById('work-id').value;
    if (!workId) return;
    const del = event.target.getAttribute('data-photo-delete');
    const up = event.target.getAttribute('data-photo-up');
    const down = event.target.getAttribute('data-photo-down');
    const work = currentWorks.find((row) => String(row.id) === workId);
    const photos = (work && work.photos) || [];
    try {
      if (del) {
        if (!window.confirm('Remove this photo?')) return;
        const data = await api(
          `/api/artists/${currentArtist.id}/works/${workId}/photos/${del}`,
          { method: 'DELETE' }
        );
        renderWorkPhotos(data.photos || []);
        const refreshed = await api(`/api/artists/${currentArtist.id}`);
        currentWorks = refreshed.works || [];
        renderWorks(currentWorks);
        return;
      }
      if (up || down) {
        const id = Number(up || down);
        const ids = photos.map((p) => p.id);
        const idx = ids.indexOf(id);
        if (idx < 0) return;
        const swapWith = up ? idx - 1 : idx + 1;
        if (swapWith < 0 || swapWith >= ids.length) return;
        const next = ids.slice();
        const tmp = next[idx];
        next[idx] = next[swapWith];
        next[swapWith] = tmp;
        const data = await api(
          `/api/artists/${currentArtist.id}/works/${workId}/photos/order`,
          { method: 'POST', body: JSON.stringify({ ids: next }) }
        );
        renderWorkPhotos(data.photos || []);
        const refreshed = await api(`/api/artists/${currentArtist.id}`);
        currentWorks = refreshed.works || [];
        const updated = currentWorks.find((row) => String(row.id) === workId);
        if (updated) updated.photos = data.photos;
      }
    } catch (err) {
      showAlert(artistDetailAlert, err.message, 'error');
    }
  });

  workForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!currentArtist) return;
    hideAlert(artistDetailAlert);
    const id = document.getElementById('work-id').value;
    const payload = {
      name: document.getElementById('work-name').value.trim() || null,
      year: document.getElementById('work-year').value.trim() || null,
      type: document.getElementById('work-type').value.trim() || null,
      country: document.getElementById('work-country').value.trim(),
      city: document.getElementById('work-city').value.trim(),
      address: document.getElementById('work-address').value.trim() || null,
      lat: document.getElementById('work-lat').value,
      lng: document.getElementById('work-lng').value,
      coords_precision: document.getElementById('work-precision').value || null,
      status: document.getElementById('work-status').value,
      about: document.getElementById('work-about').value.trim() || null,
      note: document.getElementById('work-note').value.trim() || null,
      source_url: document.getElementById('work-source-url').value.trim() || null,
    };
    try {
      let saved;
      if (id) {
        saved = await api(`/api/artists/${currentArtist.id}/works/${id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        saved = await api(`/api/artists/${currentArtist.id}/works`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      const data = await api(`/api/artists/${currentArtist.id}`);
      currentArtist = data.item;
      renderWorks(data.works || []);
      if (!id && saved.item) {
        openWorkEditor(saved.item);
        showAlert(artistDetailAlert, 'Work saved. You can add photos now.', 'ok');
      } else {
        closeModal(workModal);
        showAlert(artistDetailAlert, 'Work saved.', 'ok');
      }
    } catch (err) {
      showAlert(artistDetailAlert, err.message, 'error');
    }
  });

  worksImportForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!currentArtist) return;
    hideAlert(artistDetailAlert);
    const fileInput = document.getElementById('works-csv-file');
    if (!fileInput.files || !fileInput.files[0]) {
      showAlert(artistDetailAlert, 'Choose a CSV file first.', 'error');
      return;
    }
    const formData = new FormData();
    formData.append('file', fileInput.files[0]);
    try {
      const data = await api(`/api/artists/${currentArtist.id}/works/import`, {
        method: 'POST',
        body: formData,
      });
      renderWorks(data.works || []);
      fileInput.value = '';
      showAlert(artistDetailAlert, `Imported ${data.imported} work(s).`, 'ok');
    } catch (err) {
      showAlert(artistDetailAlert, err.message, 'error');
    }
  });

  document.getElementById('delete-artist-btn').addEventListener('click', async () => {
    if (!currentArtist) return;
    if (!window.confirm(`Delete artist “${currentArtist.name}” and all their works?`)) return;
    try {
      await api(`/api/artists/${currentArtist.id}`, { method: 'DELETE' });
      showArtistsList();
      showAlert(artistsAlert, 'Artist deleted.', 'ok');
      await loadArtists();
    } catch (err) {
      showAlert(artistDetailAlert, err.message, 'error');
    }
  });

  } // end blog form

  if (page === 'waitlist') {
  waitlistBody.addEventListener('click', async (event) => {
    const editId = event.target.getAttribute('data-edit-waitlist');
    const deleteId = event.target.getAttribute('data-delete-waitlist');
    if (editId) {
      const data = await api('/api/waitlist');
      const item = data.items.find((row) => String(row.id) === editId);
      if (item) openWaitlistEditor(item);
    }
    if (deleteId) {
      if (!window.confirm('Delete this waitlist email?')) return;
      try {
        await api(`/api/waitlist/${deleteId}`, { method: 'DELETE' });
        showAlert(waitlistAlert, 'Deleted.', 'ok');
        await loadWaitlist();
      } catch (err) {
        showAlert(waitlistAlert, err.message, 'error');
      }
    }
  });

  } // end waitlistBody

  if (page === 'blog') {
  blogBody.addEventListener('click', async (event) => {
    const editId = event.target.getAttribute('data-edit-blog');
    const deleteId = event.target.getAttribute('data-delete-blog');
    if (editId) {
      const data = await api(`/api/blog/${editId}`);
      openBlogEditor(data.item);
    }
    if (deleteId) {
      if (!window.confirm('Delete this blog post?')) return;
      try {
        await api(`/api/blog/${deleteId}`, { method: 'DELETE' });
        showAlert(blogAlert, 'Deleted.', 'ok');
        await loadBlog();
      } catch (err) {
        showAlert(blogAlert, err.message, 'error');
      }
    }
  });

  } // end blogBody

  if (page === 'artists') {
  artistsBody.addEventListener('click', async (event) => {
    const openId = event.target.getAttribute('data-open-artist');
    const deleteId = event.target.getAttribute('data-delete-artist');
    if (openId) {
      try {
        await openArtistDetail(openId);
      } catch (err) {
        showAlert(artistsAlert, err.message, 'error');
      }
    }
    if (deleteId) {
      if (!window.confirm('Delete this artist and all their works?')) return;
      try {
        await api(`/api/artists/${deleteId}`, { method: 'DELETE' });
        showAlert(artistsAlert, 'Deleted.', 'ok');
        await loadArtists();
      } catch (err) {
        showAlert(artistsAlert, err.message, 'error');
      }
    }
  });

  worksBody.addEventListener('click', async (event) => {
    const editId = event.target.getAttribute('data-edit-work');
    const deleteId = event.target.getAttribute('data-delete-work');
    if (editId) {
      const item = currentWorks.find((row) => String(row.id) === editId);
      if (item) openWorkEditor(item);
    }
    if (deleteId) {
      if (!currentArtist) return;
      if (!window.confirm('Delete this work?')) return;
      try {
        await api(`/api/artists/${currentArtist.id}/works/${deleteId}`, { method: 'DELETE' });
        const data = await api(`/api/artists/${currentArtist.id}`);
        renderWorks(data.works || []);
        showAlert(artistDetailAlert, 'Work deleted.', 'ok');
      } catch (err) {
        showAlert(artistDetailAlert, err.message, 'error');
      }
    }
  });

  } // end artistsBody/worksBody

  logoutBtn.addEventListener('click', async () => {
    await api('/auth/logout', { method: 'POST', body: '{}' });
    window.location.href = '/login';
  });

  loadSession()
    .then(async () => {
      if (page === 'waitlist') {
        await loadWaitlist();
      } else if (page === 'blog') {
        await loadBlog();
      } else if (page === 'artists') {
        await loadArtists();
        const params = new URLSearchParams(window.location.search);
        const artistId = params.get('artist');
        if (artistId) {
          await openArtistDetail(artistId);
        }
      }
    })
    .catch((err) => {
      console.error(err);
    });
})();
