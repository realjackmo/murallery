'use strict';

/**
 * Convert SQLite-oriented SQL used in this codebase into Postgres-friendly SQL.
 * Keeps `?` placeholders for the caller; postgres-client rewrites them to $n.
 */
function toPostgres(sql) {
  let out = String(sql);

  out = out.replace(/datetime\('now'\)/gi, 'NOW()');
  out = out.replace(/datetime\(([^)]+)\)/gi, '($1)::timestamptz');
  out = out.replace(/\s+COLLATE\s+NOCASE/gi, '');
  out = out.replace(/\bINSERT\s+OR\s+IGNORE\b/gi, 'INSERT');
  // Append ON CONFLICT DO NOTHING only for simple INSERT OR IGNORE patterns already rewritten.
  // Call sites that used INSERT OR IGNORE get a trailing marker we expand carefully:
  // Instead, handle INSERT OR IGNORE above by replacing with INSERT ... and add ON CONFLICT later
  // if the original contained INSERT OR IGNORE — detect via a second pass on original.

  return out;
}

function rewriteInsertOrIgnore(sql) {
  const original = String(sql);
  if (!/\bINSERT\s+OR\s+IGNORE\b/i.test(original)) {
    return toPostgres(original);
  }
  let out = toPostgres(original);
  // INSERT OR IGNORE → INSERT ... ON CONFLICT DO NOTHING (before any RETURNING)
  if (!/\bON\s+CONFLICT\b/i.test(out)) {
    out = out.replace(/;?\s*$/, ' ON CONFLICT DO NOTHING');
  }
  return out;
}

function normalizeSql(sql, dialect) {
  if (dialect !== 'postgres') return String(sql);
  return rewriteInsertOrIgnore(sql);
}

/**
 * better-sqlite3 accepts either positional args or a single named-params object.
 */
function normalizeParams(args) {
  if (args.length === 1 && args[0] != null && typeof args[0] === 'object' && !Array.isArray(args[0])) {
    return args[0];
  }
  if (args.length === 1 && Array.isArray(args[0])) {
    return args[0];
  }
  return args;
}

/**
 * Expand `@name` placeholders to positional `?` using a params object.
 * Leaves `?` SQL unchanged when params is an array.
 */
function bindNamed(sql, params) {
  if (params == null || Array.isArray(params) || typeof params !== 'object') {
    return { sql, values: Array.isArray(params) ? params : [] };
  }
  const values = [];
  const out = String(sql).replace(/@([a-zA-Z_][a-zA-Z0-9_]*)/g, (_m, name) => {
    values.push(params[name]);
    return '?';
  });
  // If no @names were present but object was passed, treat as misuse — return empty values
  if (values.length === 0 && /\?/.test(sql)) {
    throw new Error('Named params object passed to SQL that uses ? placeholders');
  }
  return { sql: out, values };
}

function qmarksToDollar(sql) {
  let i = 0;
  return String(sql).replace(/\?/g, () => `$${++i}`);
}

module.exports = {
  normalizeSql,
  normalizeParams,
  bindNamed,
  qmarksToDollar,
  toPostgres,
};
