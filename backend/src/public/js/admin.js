(function () {
  const userEmailEl = document.getElementById('user-email');
  const logoutBtn = document.getElementById('logout-btn');
  const tabWaitlist = document.getElementById('tab-waitlist');
  const tabBlog = document.getElementById('tab-blog');
  const tabArtists = document.getElementById('tab-artists');
  const panelWaitlist = document.getElementById('panel-waitlist');
  const panelBlog = document.getElementById('panel-blog');
  const panelArtists = document.getElementById('panel-artists');

  const waitlistBody = document.getElementById('waitlist-body');
  const waitlistEmpty = document.getElementById('waitlist-empty');
  const waitlistAlert = document.getElementById('waitlist-alert');
  const waitlistModal = document.getElementById('waitlist-modal');
  const waitlistForm = document.getElementById('waitlist-form');
  const waitlistModalTitle = document.getElementById('waitlist-modal-title');

  const blogBody = document.getElementById('blog-body');
  const blogEmpty = document.getElementById('blog-empty');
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

  function selectTab(name) {
    const tabs = {
      waitlist: { tab: tabWaitlist, panel: panelWaitlist },
      blog: { tab: tabBlog, panel: panelBlog },
      artists: { tab: tabArtists, panel: panelArtists },
    };
    Object.entries(tabs).forEach(([key, value]) => {
      const selected = key === name;
      value.tab.setAttribute('aria-selected', String(selected));
      value.panel.classList.toggle('hidden', !selected);
      value.panel.hidden = !selected;
    });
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

  async function loadWaitlist() {
    const data = await api('/api/waitlist');
    waitlistBody.innerHTML = '';
    if (!data.items.length) {
      waitlistEmpty.classList.remove('hidden');
      return;
    }
    waitlistEmpty.classList.add('hidden');
    for (const item of data.items) {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${escapeHtml(item.email)}</td>
        <td><span class="badge">${escapeHtml(item.source)}</span></td>
        <td class="muted">${escapeHtml(formatDate(item.created_at))}</td>
        <td class="muted">${escapeHtml(item.notes || '—')}</td>
        <td class="actions"><div class="row-actions">
          <button type="button" data-edit-waitlist="${item.id}">Edit</button>
          <button type="button" class="danger" data-delete-waitlist="${item.id}">Delete</button>
        </div></td>`;
      waitlistBody.appendChild(tr);
    }
  }

  async function loadBlog() {
    const data = await api('/api/blog');
    blogBody.innerHTML = '';
    if (!data.items.length) {
      blogEmpty.classList.remove('hidden');
      return;
    }
    blogEmpty.classList.add('hidden');
    for (const item of data.items) {
      const tr = document.createElement('tr');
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

  function renderWorks(works) {
    currentWorks = works || [];
    worksBody.innerHTML = '';
    if (!currentWorks.length) {
      worksEmpty.classList.remove('hidden');
      return;
    }
    worksEmpty.classList.add('hidden');
    for (const work of currentWorks) {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${escapeHtml(work.name || '—')}</td>
        <td>${escapeHtml(work.country || '—')}</td>
        <td>${escapeHtml(work.city || '—')}</td>
        <td class="muted">${escapeHtml(work.lat)}</td>
        <td class="muted">${escapeHtml(work.lng)}</td>
        <td class="actions"><div class="row-actions">
          <button type="button" data-edit-work="${work.id}">Edit</button>
          <button type="button" class="danger" data-delete-work="${work.id}">Delete</button>
        </div></td>`;
      worksBody.appendChild(tr);
    }
  }

  function fillArtistForm(artist) {
    document.getElementById('artist-id').value = artist.id;
    document.getElementById('artist-name').value = artist.name || '';
    document.getElementById('artist-slug').value = artist.slug || '';
    document.getElementById('artist-slug').dataset.touched = '1';
    document.getElementById('artist-status').value = artist.status || 'Active';
    document.getElementById('artist-origin').value = artist.origin || '';
    document.getElementById('artist-based-in').value = artist.based_in || '';
    document.getElementById('artist-bio').value = artist.short_bio || '';
    document.getElementById('artist-instagram').value = artist.instagram || '';
    document.getElementById('artist-website').value = artist.website || '';
    document.getElementById('artist-picture-url').value = artist.picture_url || '';
    document.getElementById('artist-detail-title').textContent = artist.name;
    const link = document.getElementById('artist-public-link');
    link.href = `/artists/${encodeURIComponent(artist.slug)}`;
    link.textContent = `/artists/${artist.slug}`;
    setPicturePreview(artist.picture_url);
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
    document.getElementById('work-country').value = item ? item.country || '' : '';
    document.getElementById('work-city').value = item ? item.city || '' : '';
    document.getElementById('work-lat').value = item ? item.lat : '';
    document.getElementById('work-lng').value = item ? item.lng : '';
    workModalTitle.textContent = item ? 'Edit work' : 'Add work';
    openModal(workModal);
  }

  tabWaitlist.addEventListener('click', () => selectTab('waitlist'));
  tabBlog.addEventListener('click', () => selectTab('blog'));
  tabArtists.addEventListener('click', () => {
    selectTab('artists');
    showArtistsList();
  });

  document.getElementById('add-waitlist-btn').addEventListener('click', () => openWaitlistEditor(null));
  document.getElementById('add-post-btn').addEventListener('click', () => openBlogEditor(null));

  if (artistsListSearch) {
    artistsListSearch.addEventListener('input', filterArtistsList);
    artistsListSearch.addEventListener('search', filterArtistsList);
  }

  function resetArtistCreateForm() {
    artistCreateForm.reset();
    document.getElementById('create-artist-status').value = 'Active';
    delete document.getElementById('create-artist-slug').dataset.touched;
    hideAlert(artistCreateAlert);
  }

  document.getElementById('add-artist-btn').addEventListener('click', () => {
    resetArtistCreateForm();
    openModal(artistCreateModal);
  });

  async function uploadArtistPicture(artistId, file) {
    const formData = new FormData();
    formData.append('picture', file);
    return api(`/api/artists/${artistId}/picture`, {
      method: 'POST',
      body: formData,
    });
  }
  document.getElementById('add-work-btn').addEventListener('click', () => openWorkEditor(null));
  document.getElementById('artists-back-btn').addEventListener('click', async () => {
    showArtistsList();
    hideAlert(artistsAlert);
    await loadArtists();
  });

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-close');
      closeModal(document.getElementById(id));
    });
  });

  [waitlistModal, blogModal, artistCreateModal, workModal].forEach((modal) => {
    modal.addEventListener('click', (event) => {
      if (event.target === modal) closeModal(modal);
    });
  });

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
      short_bio: document.getElementById('artist-bio').value,
      instagram: document.getElementById('artist-instagram').value.trim(),
      website: document.getElementById('artist-website').value.trim(),
      picture_url: document.getElementById('artist-picture-url').value.trim(),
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

  artistPictureUploadBtn.addEventListener('click', async () => {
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

  workForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!currentArtist) return;
    hideAlert(artistDetailAlert);
    const id = document.getElementById('work-id').value;
    const payload = {
      name: document.getElementById('work-name').value.trim() || null,
      country: document.getElementById('work-country').value.trim(),
      city: document.getElementById('work-city').value.trim(),
      lat: document.getElementById('work-lat').value,
      lng: document.getElementById('work-lng').value,
    };
    try {
      if (id) {
        await api(`/api/artists/${currentArtist.id}/works/${id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await api(`/api/artists/${currentArtist.id}/works`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      closeModal(workModal);
      const data = await api(`/api/artists/${currentArtist.id}`);
      currentArtist = data.item;
      renderWorks(data.works || []);
      showAlert(artistDetailAlert, 'Work saved.', 'ok');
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

  logoutBtn.addEventListener('click', async () => {
    await api('/auth/logout', { method: 'POST', body: '{}' });
    window.location.href = '/login';
  });

  loadSession()
    .then(() => Promise.all([loadWaitlist(), loadBlog(), loadArtists()]))
    .catch((err) => {
      console.error(err);
    });
})();
