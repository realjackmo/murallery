'use strict';

const fs = require('fs');
const path = require('path');
const { Pool, types } = require('pg');
const { normalizeSql, normalizeParams, bindNamed, qmarksToDollar } = require('./sql');

// Match better-sqlite3 JSON: return ints as numbers (BIGSERIAL is int8).
types.setTypeParser(types.builtins.INT8, (val) => {
  const n = Number(val);
  return Number.isSafeInteger(n) ? n : val;
});
types.setTypeParser(types.builtins.INT4, (val) => Number(val));
types.setTypeParser(types.builtins.FLOAT8, (val) => Number(val));


function loadInitSql() {
  const migrationPath = path.resolve(
    __dirname,
    '..',
    '..',
    '..',
    'supabase',
    'migrations',
    '20260310000000_init.sql'
  );
  return fs.readFileSync(migrationPath, 'utf8');
}

function buildQuery(sql, params) {
  const normalized = normalizeSql(sql, 'postgres');
  if (params && !Array.isArray(params) && typeof params === 'object') {
    const bound = bindNamed(normalized, params);
    return { text: qmarksToDollar(bound.sql), values: bound.values };
  }
  const values = Array.isArray(params) ? params : [];
  return { text: qmarksToDollar(normalized), values };
}

function withReturning(sql) {
  let rewritten = normalizeSql(sql, 'postgres');
  const isInsert = /^\s*INSERT\b/i.test(rewritten);
  const hasReturning = /\bRETURNING\b/i.test(rewritten);
  if (isInsert && !hasReturning) {
    rewritten = `${rewritten.replace(/;?\s*$/, '')} RETURNING id`;
  }
  return rewritten;
}

function openPostgresClient(databaseUrl = process.env.DATABASE_URL) {
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required for Postgres mode');
  }

  const pool = new Pool({
    connectionString: databaseUrl,
    max: Number(process.env.PG_POOL_MAX || 4),
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    ssl: process.env.PG_SSL === '0' ? false : undefined,
  });

  function makeStatement(executor, sql) {
    return {
      async get(...args) {
        const p = normalizeParams(args);
        const { text, values } = buildQuery(sql, p);
        const result = await executor.query(text, values);
        return result.rows[0];
      },
      async all(...args) {
        const p = normalizeParams(args);
        const { text, values } = buildQuery(sql, p);
        const result = await executor.query(text, values);
        return result.rows;
      },
      async run(...args) {
        const p = normalizeParams(args);
        const rewritten = withReturning(sql);
        const { text, values } = buildQuery(rewritten, p);
        // buildQuery runs normalizeSql again — pass already-normalized via identity
        // Fix: build from rewritten without double ON CONFLICT issues
        const bound =
          p && !Array.isArray(p) && typeof p === 'object'
            ? bindNamed(rewritten, p)
            : { sql: rewritten, values: Array.isArray(p) ? p : [] };
        const finalText = qmarksToDollar(bound.sql);
        const result = await executor.query(finalText, bound.values);
        const lastInsertRowid =
          result.rows[0] && result.rows[0].id != null ? Number(result.rows[0].id) : 0;
        return {
          lastInsertRowid,
          changes: result.rowCount || 0,
        };
      },
    };
  }

  function attachApi(executor) {
    const api = {
      dialect: 'postgres',
      pool,
      prepare(sql) {
        return makeStatement(executor, sql);
      },
      async get(sql, ...args) {
        return makeStatement(executor, sql).get(...args);
      },
      async all(sql, ...args) {
        return makeStatement(executor, sql).all(...args);
      },
      async run(sql, ...args) {
        return makeStatement(executor, sql).run(...args);
      },
      async exec(sql) {
        await executor.query(sql);
      },
      async migrate() {
        await executor.query(loadInitSql());
      },
      async transaction(fn) {
        const conn = await pool.connect();
        try {
          await conn.query('BEGIN');
          const txApi = attachApi(conn);
          const result = await fn(txApi);
          await conn.query('COMMIT');
          return result;
        } catch (err) {
          try {
            await conn.query('ROLLBACK');
          } catch (_e) {
            /* ignore */
          }
          throw err;
        } finally {
          conn.release();
        }
      },
      async close() {
        await pool.end();
      },
    };
    return api;
  }

  return attachApi(pool);
}

module.exports = { openPostgresClient, buildQuery };
