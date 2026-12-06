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

const WORK_CSV_REQUIRED = ['country', 'city', 'lat', 'lng'];
const WORK_CSV_OPTIONAL = ['name'];
const WORK_CSV_COLUMNS = [...WORK_CSV_OPTIONAL, ...WORK_CSV_REQUIRED];

function normalizeWorkCsvRow(row) {
  const name = row.name != null && String(row.name).trim() !== ''
    ? String(row.name).trim()
    : null;
  const country = row.country != null ? String(row.country).trim() : '';
  const city = row.city != null ? String(row.city).trim() : '';
  const latRaw = row.lat != null ? String(row.lat).trim() : '';
  const lngRaw = row.lng != null ? String(row.lng).trim() : '';

  const lat = latRaw === '' ? null : Number(latRaw);
  const lng = lngRaw === '' ? null : Number(lngRaw);

  return { name, country, city, lat, lng, latRaw, lngRaw };
}

function validateWorkCoords(lat, lng, latRaw, lngRaw) {
  if (latRaw === '' || lngRaw === '') {
    return 'lat and lng are required.';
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
  WORK_CSV_COLUMNS,
  WORK_CSV_REQUIRED,
  WORK_CSV_OPTIONAL,
  normalizeWorkCsvRow,
  validateWorkCoords,
};
