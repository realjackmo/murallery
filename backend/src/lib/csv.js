'use strict';

/**
 * Minimal CSV parser (RFC4180-ish) for works imports.
 * Expects a header row; returns { headers, rows } where rows are objects keyed by header.
 */
function parseCsv(text) {
  const input = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    const next = input[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      continue;
    }

    if (ch === ',') {
      row.push(field);
      field = '';
      continue;
    }

    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((cell) => String(cell).trim() !== '')) {
        rows.push(row);
      }
      row = [];
      continue;
    }

    field += ch;
  }

  row.push(field);
  if (row.some((cell) => String(cell).trim() !== '')) {
    rows.push(row);
  }

  if (!rows.length) {
    return { headers: [], rows: [] };
  }

  const headers = rows[0].map((h) => String(h || '').trim().toLowerCase());
  const dataRows = rows.slice(1).map((cells) => {
    const obj = {};
    headers.forEach((header, idx) => {
      obj[header] = cells[idx] != null ? String(cells[idx]).trim() : '';
    });
    return obj;
  });

  return { headers, rows: dataRows };
}

function escapeCsvCell(value) {
  if (value == null) return '';
  const s = String(value);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function toCsv(headers, rows) {
  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsvCell(row[h])).join(','));
  }
  return `${lines.join('\n')}\n`;
}

const WORK_CSV_REQUIRED = ['country', 'city'];
const WORK_CSV_OPTIONAL = [
  'name',
  'lat',
  'lng',
  'year',
  'type',
  'address',
  'precision',
  'coords_precision',
  'status',
  'about',
  'source',
  'source_url',
  'note',
  'work_ref',
  'artist_id',
  'artist',
];
const WORK_CSV_COLUMNS = [...WORK_CSV_OPTIONAL, ...WORK_CSV_REQUIRED];
const WORK_STATUSES = new Set(['Visible', 'Check', 'Removed', 'Temporary']);

function blankToNull(value) {
  if (value == null) return null;
  const s = String(value).trim();
  return s === '' ? null : s;
}

function pickRow(row, ...keys) {
  for (const key of keys) {
    const lower = String(key).toLowerCase();
    if (Object.prototype.hasOwnProperty.call(row, lower) && row[lower] != null && String(row[lower]).trim() !== '') {
      return String(row[lower]).trim();
    }
  }
  return '';
}

function normalizeWorkCsvRow(row) {
  const name = blankToNull(pickRow(row, 'name'));
  const country = pickRow(row, 'country');
  const city = pickRow(row, 'city');
  const latRaw = pickRow(row, 'lat');
  const lngRaw = pickRow(row, 'lng');

  const lat = latRaw === '' ? null : Number(latRaw);
  const lng = lngRaw === '' ? null : Number(lngRaw);

  const statusRaw = blankToNull(pickRow(row, 'status')) || 'Check';
  const status = WORK_STATUSES.has(statusRaw) ? statusRaw : null;

  return {
    name,
    country,
    city,
    lat,
    lng,
    latRaw,
    lngRaw,
    year: blankToNull(pickRow(row, 'year')),
    type: blankToNull(pickRow(row, 'type')),
    address: blankToNull(pickRow(row, 'address')),
    coords_precision: blankToNull(pickRow(row, 'precision', 'coords_precision')),
    status,
    about: blankToNull(pickRow(row, 'about')),
    note: blankToNull(pickRow(row, 'note')),
    source_url: blankToNull(pickRow(row, 'source', 'source_url')),
    external_id: blankToNull(pickRow(row, 'work_ref', 'external_id')),
  };
}

/**
 * Both lat/lng empty → OK (not pinned).
 * Only one empty → error.
 * Otherwise must be finite numbers in range.
 */
function validateWorkCoords(lat, lng, latRaw, lngRaw) {
  const latEmpty = latRaw === '' || latRaw == null;
  const lngEmpty = lngRaw === '' || lngRaw == null;
  if (latEmpty && lngEmpty) return null;
  if (latEmpty || lngEmpty) {
    return 'lat and lng must both be set, or both left empty.';
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return 'lat and lng must be numbers.';
  }
  if (lat < -90 || lat > 90) {
    return 'lat must be between -90 and 90.';
  }
  if (lng < -180 || lng > 180) {
    return 'lng must be between -180 and 180.';
  }
  return null;
}

module.exports = {
  parseCsv,
  toCsv,
  escapeCsvCell,
  WORK_CSV_COLUMNS,
  WORK_CSV_REQUIRED,
  WORK_CSV_OPTIONAL,
  WORK_STATUSES,
  normalizeWorkCsvRow,
  validateWorkCoords,
};
