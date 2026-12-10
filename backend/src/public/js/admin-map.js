(function () {
  if (document.body.dataset.page !== 'map') return;

  const mapBody = document.getElementById('map-body');
  const mapEmpty = document.getElementById('map-empty');
  const mapSearchEmpty = document.getElementById('map-search-empty');
  const mapListSearch = document.getElementById('map-list-search');
  const mapAlert = document.getElementById('map-alert');
  const mapModal = document.getElementById('map-modal');
  const mapForm = document.getElementById('map-form');
  const mapModalTitle = document.getElementById('map-modal-title');
  const worksPicker = document.getElementById('map-works-picker');
  const worksFilter = document.getElementById('map-works-filter');
  const geocodeInput = document.getElementById('map-geocode-q');
  const geocodeBtn = document.getElementById('map-geocode-btn');
  const latInput = document.getElementById('map-lat');
  const lngInput = document.getElementById('map-lng');

  let workOptions = [];
  let pickerMap = null;
  let pickerMarker = null;
  let syncingCoords = false;
  let lastNominatimAt = 0;
  let slugTouched = false;

  function slugify(value) {
    return String(value || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 120);
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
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

  function filterMapList() {
    const query = (mapListSearch && mapListSearch.value.trim().toLowerCase()) || '';
    const rows = Array.from(mapBody.querySelectorAll('tr'));
    let visible = 0;
    for (const row of rows) {
      const haystack = (row.getAttribute('data-search') || '').toLowerCase();
      const match = !query || haystack.includes(query);
      row.hidden = !match;
      if (match) visible += 1;
    }
    const hasRows = rows.length > 0;
    mapEmpty.classList.toggle('hidden', hasRows);
    if (mapSearchEmpty) {
      mapSearchEmpty.classList.toggle('hidden', !hasRows || visible > 0 || !query);
    }
  }

  function selectedWorkIds() {
    return Array.from(worksPicker.querySelectorAll('input[type="checkbox"]:checked')).map((el) =>
      Number(el.value)
    );
  }

  function renderWorksPicker(selectedIds) {
    const selected = new Set((selectedIds || []).map(Number));
    const query = (worksFilter && worksFilter.value.trim().toLowerCase()) || '';
    const filtered = workOptions.filter((item) => {
      if (!query) return true;
      return String(item.label || '').toLowerCase().includes(query);
    });

    if (!filtered.length) {
      worksPicker.innerHTML = '<p class="meta">No artworks match.</p>';
      return;
    }

    worksPicker.innerHTML = filtered
      .map((item) => {
        const place = [item.city, item.country].filter(Boolean).join(', ');
        return `<label class="artwork-option" data-search="${escapeHtml(item.label)}">
          <input type="checkbox" value="${item.id}" ${selected.has(item.id) ? 'checked' : ''}>
          <span>
            <strong>${escapeHtml(item.label)}</strong>
            ${place ? `<div class="meta">${escapeHtml(place)}</div>` : ''}
          </span>
        </label>`;
      })
      .join('');
  }

  function readCoords() {
    const lat = Number(latInput.value);
    const lng = Number(lngInput.value);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return { lat, lng };
  }

  function setCoordInputs(lat, lng) {
    syncingCoords = true;
    latInput.value = String(Math.round(Number(lat) * 1e6) / 1e6);
    lngInput.value = String(Math.round(Number(lng) * 1e6) / 1e6);
    syncingCoords = false;
  }

  function ensurePicker(lat, lng) {
    const center = [Number.isFinite(lat) ? lat : 51.505, Number.isFinite(lng) ? lng : -0.09];
    if (!pickerMap) {
      pickerMap = L.map('admin-map-picker', {
        scrollWheelZoom: false,
      }).setView(center, 13);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(pickerMap);
      pickerMarker = L.marker(center, { draggable: true }).addTo(pickerMap);
      pickerMarker.on('dragend', () => {
        const pos = pickerMarker.getLatLng();
        setCoordInputs(pos.lat, pos.lng);
      });
      pickerMap.on('click', (event) => {
        pickerMarker.setLatLng(event.latlng);
        setCoordInputs(event.latlng.lat, event.latlng.lng);
      });
    } else {
      pickerMarker.setLatLng(center);
      pickerMap.setView(center, pickerMap.getZoom() || 13);
    }
    setTimeout(() => pickerMap.invalidateSize(), 50);
  }

  function syncMarkerFromInputs() {
    if (syncingCoords || !pickerMarker) return;
    const coords = readCoords();
    if (!coords) return;
    if (coords.lat < -90 || coords.lat > 90 || coords.lng < -180 || coords.lng > 180) return;
    pickerMarker.setLatLng([coords.lat, coords.lng]);
    pickerMap.panTo([coords.lat, coords.lng]);
  }

  async function loadWorkOptions() {
    const data = await api('/api/locations/works-options');
    workOptions = Array.isArray(data.items) ? data.items : [];
  }

  async function loadLocations() {
    const data = await api('/api/locations');
    mapBody.innerHTML = '';
    if (!data.items || !data.items.length) {
      mapEmpty.classList.remove('hidden');
      if (mapSearchEmpty) mapSearchEmpty.classList.add('hidden');
      filterMapList();
      return;
    }
    mapEmpty.classList.add('hidden');
    for (const item of data.items) {
      const tr = document.createElement('tr');
      const worksCount = Array.isArray(item.artworks) ? item.artworks.length : 0;
      tr.setAttribute(
        'data-search',
        [item.name, item.slug, item.address, item.status].filter(Boolean).join(' ')
      );
      tr.innerHTML = `
        <td>
          <strong>${escapeHtml(item.name)}</strong>
          <div class="meta">${escapeHtml(item.slug)}</div>
        </td>
        <td>${escapeHtml(String(item.latitude))}, ${escapeHtml(String(item.longitude))}</td>
        <td><span class="status-pill" data-status="${escapeHtml(item.status)}">${escapeHtml(item.status)}</span></td>
        <td>${worksCount}</td>
        <td>${escapeHtml(formatDate(item.updated_at))}</td>
        <td class="actions">
          <button type="button" data-edit-location="${item.id}">Edit</button>
          <button type="button" data-toggle-location="${item.id}" data-status="${escapeHtml(item.status)}">${
            item.status === 'published' ? 'Unpublish' : 'Publish'
          }</button>
          <button type="button" class="danger" data-delete-location="${item.id}">Delete</button>
        </td>`;
      mapBody.appendChild(tr);
    }
    filterMapList();
  }

  function openLocationEditor(item) {
    slugTouched = Boolean(item && item.slug);
    document.getElementById('map-id').value = item ? item.id : '';
    document.getElementById('map-name').value = item ? item.name : '';
    document.getElementById('map-slug').value = item ? item.slug : '';
    document.getElementById('map-address').value = item && item.address ? item.address : '';
    document.getElementById('map-description').value = item ? item.description || '' : '';
    document.getElementById('map-published').checked = item ? item.status === 'published' : false;
    geocodeInput.value = '';
    worksFilter.value = '';

    const lat = item ? Number(item.latitude) : 51.505;
    const lng = item ? Number(item.longitude) : -0.09;
    setCoordInputs(lat, lng);
    renderWorksPicker(item && Array.isArray(item.artworks) ? item.artworks.map((a) => a.id) : []);
    mapModalTitle.textContent = item ? 'Edit location' : 'New location';
    openModal(mapModal);
    ensurePicker(lat, lng);
  }

  async function geocodeAddress() {
    const q = geocodeInput.value.trim();
    if (!q) {
      showAlert(mapAlert, 'Enter an address to search.', 'error');
      return;
    }
    const now = Date.now();
    const waitMs = Math.max(0, 1100 - (now - lastNominatimAt));
    if (waitMs) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
    lastNominatimAt = Date.now();
    geocodeBtn.disabled = true;
    try {
      const url =
        'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=' +
        encodeURIComponent(q);
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'Accept-Language': 'en',
        },
      });
      if (!res.ok) throw new Error('Geocoding failed.');
      const results = await res.json();
      if (!Array.isArray(results) || !results.length) {
        showAlert(mapAlert, 'No results for that address.', 'error');
        return;
      }
      const hit = results[0];
      const lat = Number(hit.lat);
      const lng = Number(hit.lon);
      setCoordInputs(lat, lng);
      if (!document.getElementById('map-address').value.trim() && hit.display_name) {
        document.getElementById('map-address').value = hit.display_name;
      }
      ensurePicker(lat, lng);
      hideAlert(mapAlert);
    } catch (err) {
      showAlert(mapAlert, err.message || 'Geocoding failed.', 'error');
    } finally {
      geocodeBtn.disabled = false;
    }
  }

  document.getElementById('add-location-btn').addEventListener('click', () => openLocationEditor(null));
  mapListSearch.addEventListener('input', filterMapList);
  mapListSearch.addEventListener('search', filterMapList);
  worksFilter.addEventListener('input', () => renderWorksPicker(selectedWorkIds()));
  geocodeBtn.addEventListener('click', geocodeAddress);
  geocodeInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      geocodeAddress();
    }
  });
  latInput.addEventListener('input', syncMarkerFromInputs);
  lngInput.addEventListener('input', syncMarkerFromInputs);

  document.getElementById('map-name').addEventListener('input', (event) => {
    const slugInput = document.getElementById('map-slug');
    const id = document.getElementById('map-id').value;
    if (!id && !slugTouched) {
      slugInput.value = slugify(event.target.value);
    }
  });
  document.getElementById('map-slug').addEventListener('input', () => {
    slugTouched = true;
  });

  mapModal.querySelectorAll('[data-close="map-modal"]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(mapModal));
  });
  mapModal.addEventListener('click', (event) => {
    if (event.target === mapModal) closeModal(mapModal);
  });

  mapForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideAlert(mapAlert);
    const id = document.getElementById('map-id').value;
    const name = document.getElementById('map-name').value.trim();
    const payload = {
      name,
      slug: document.getElementById('map-slug').value.trim() || slugify(name),
      description: document.getElementById('map-description').value,
      address: document.getElementById('map-address').value.trim() || null,
      latitude: Number(latInput.value),
      longitude: Number(lngInput.value),
      status: document.getElementById('map-published').checked ? 'published' : 'draft',
      artworks: selectedWorkIds(),
    };
    try {
      if (id) {
        await api(`/api/locations/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await api('/api/locations', { method: 'POST', body: JSON.stringify(payload) });
      }
      closeModal(mapModal);
      showAlert(mapAlert, 'Saved.', 'ok');
      await loadLocations();
    } catch (err) {
      showAlert(mapAlert, err.message, 'error');
    }
  });

  mapBody.addEventListener('click', async (event) => {
    const editId = event.target.getAttribute('data-edit-location');
    const deleteId = event.target.getAttribute('data-delete-location');
    const toggleId = event.target.getAttribute('data-toggle-location');

    if (editId) {
      const data = await api(`/api/locations/${editId}`);
      openLocationEditor(data.item);
      return;
    }

    if (toggleId) {
      const current = event.target.getAttribute('data-status');
      const next = current === 'published' ? 'draft' : 'published';
      try {
        await api(`/api/locations/${toggleId}`, {
          method: 'PUT',
          body: JSON.stringify({ status: next }),
        });
        showAlert(mapAlert, next === 'published' ? 'Published.' : 'Unpublished.', 'ok');
        await loadLocations();
      } catch (err) {
        showAlert(mapAlert, err.message, 'error');
      }
      return;
    }

    if (deleteId) {
      if (!window.confirm('Delete this location?')) return;
      try {
        await api(`/api/locations/${deleteId}`, { method: 'DELETE' });
        showAlert(mapAlert, 'Deleted.', 'ok');
        await loadLocations();
      } catch (err) {
        showAlert(mapAlert, err.message, 'error');
      }
    }
  });

  (async function init() {
    try {
      const session = await api('/auth/status');
      if (!session.authenticated) {
        window.location.href = '/login';
        return;
      }
      document.getElementById('user-email').textContent = session.user.email;
      document.getElementById('logout-btn').addEventListener('click', async () => {
        try {
          await fetch('/auth/logout', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
            body: '{}',
          });
        } catch (_err) {
          // continue to login
        }
        window.location.href = '/login';
      });
      await loadWorkOptions();
      await loadLocations();
    } catch (err) {
      showAlert(mapAlert, err.message || 'Could not load map admin.', 'error');
    }
  })();
})();
