'use strict';

/**
 * SSL options for node-pg / connect-pg-simple.
 * Supabase (including the 6543 pooler) requires TLS; many serverless
 * environments need rejectUnauthorized:false for the pooler chain.
 */
function pgSslOptions(databaseUrl = process.env.DATABASE_URL) {
  if (process.env.PG_SSL === '0') return false;

  const url = String(databaseUrl || '');
  const forceSsl =
    process.env.PG_SSL === '1' ||
    process.env.VERCEL === '1' ||
    process.env.NODE_ENV === 'production' ||
    /supabase\.(co|com)/i.test(url) ||
    /[?&]sslmode=(require|verify-full|verify-ca)/i.test(url);

  if (!forceSsl) return undefined;
  return { rejectUnauthorized: false };
}

function createPgPoolConfig(databaseUrl = process.env.DATABASE_URL) {
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required for Postgres mode');
  }
  const defaultMax = process.env.VERCEL ? 1 : 4;
  return {
    connectionString: databaseUrl,
    max: Number(process.env.PG_POOL_MAX || defaultMax),
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    ssl: pgSslOptions(databaseUrl),
  };
}

module.exports = { pgSslOptions, createPgPoolConfig };
