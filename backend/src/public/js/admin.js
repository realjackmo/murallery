(function () {
  const userEmailEl = document.getElementById('user-email');
  const logoutBtn = document.getElementById('logout-btn');
  const tabWaitlist = document.getElementById('tab-waitlist');
  const tabBlog = document.getElementById('tab-blog');
  const panelWaitlist = document.getElementById('panel-waitlist');
  const panelBlog = document.getElementById('panel-blog');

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
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      ...options,
    });
    if (res.status === 401) {
      window.location.href = '/login';
      throw new Error('Unauthorized');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Request failed');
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
    const isWaitlist = name === 'waitlist';
    tabWaitlist.setAttribute('aria-selected', String(isWaitlist));
    tabBlog.setAttribute('aria-selected', String(!isWaitlist));
    panelWaitlist.classList.toggle('hidden', !isWaitlist);
    panelBlog.classList.toggle('hidden', isWaitlist);
    panelWaitlist.hidden = !isWaitlist;
    panelBlog.hidden = isWaitlist;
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

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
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

  tabWaitlist.addEventListener('click', () => selectTab('waitlist'));
  tabBlog.addEventListener('click', () => selectTab('blog'));

  document.getElementById('add-waitlist-btn').addEventListener('click', () => openWaitlistEditor(null));
  document.getElementById('add-post-btn').addEventListener('click', () => openBlogEditor(null));

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-close');
      closeModal(document.getElementById(id));
    });
  });

  [waitlistModal, blogModal].forEach((modal) => {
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

  logoutBtn.addEventListener('click', async () => {
    await api('/auth/logout', { method: 'POST', body: '{}' });
    window.location.href = '/login';
  });

  loadSession()
    .then(() => Promise.all([loadWaitlist(), loadBlog()]))
    .catch((err) => {
      console.error(err);
    });
})();
