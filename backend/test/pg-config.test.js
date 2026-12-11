'use strict';

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { pgSslOptions, createPgPoolConfig } = require('../src/db/pg-config');

describe('pg-config', () => {
  const prev = {};

  beforeEach(() => {
    for (const key of ['PG_SSL', 'VERCEL', 'NODE_ENV', 'DATABASE_URL', 'PG_POOL_MAX']) {
      prev[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(prev)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('enables TLS for Supabase pooler URLs', () => {
    const url =
      'postgresql://postgres.abc:secret@aws-0-us-east-1.pooler.supabase.com:6543/postgres';
    assert.deepEqual(pgSslOptions(url), { rejectUnauthorized: false });
  });

  it('disables TLS when PG_SSL=0', () => {
    process.env.PG_SSL = '0';
    assert.equal(pgSslOptions('postgresql://postgres.abc:x@db.supabase.co:5432/postgres'), false);
  });

  it('uses a single pool connection by default on Vercel', () => {
    process.env.VERCEL = '1';
    process.env.DATABASE_URL = 'postgresql://u:p@localhost:5432/db';
    assert.equal(createPgPoolConfig().max, 1);
    assert.deepEqual(createPgPoolConfig().ssl, { rejectUnauthorized: false });
  });
});
