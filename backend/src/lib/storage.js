'use strict';

const fs = require('fs');
const path = require('path');

function useSupabaseStorage() {
  return Boolean(
    process.env.SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY &&
      String(process.env.SUPABASE_URL).trim() &&
      String(process.env.SUPABASE_SERVICE_ROLE_KEY).trim()
  );
}

function resolveUploadsDir() {
  // Lazy: avoids pulling sqlite/better-sqlite3 into the Postgres/Vercel path
  // until disk uploads are actually needed.
  const { resolveDbPath } = require('../db');
  const dir = path.join(path.dirname(resolveDbPath()), 'uploads');
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.join(dir, 'artists'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'works'), { recursive: true });
  return dir;
}

function getBucket() {
  return process.env.SUPABASE_STORAGE_BUCKET || 'uploads';
}

function getSupabaseAdmin() {
  const { createClient } = require('@supabase/supabase-js');
  return createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

/**
 * Normalize object key: folder/filename only (no leading slash, no bucket prefix).
 */
function buildObjectPath(folder, filename) {
  const safeFolder = folder === 'works' ? 'works' : 'artists';
  const safeName = String(filename || '')
    .replace(/^\/+/, '')
    .split('/')
    .pop();
  if (!safeName) {
    throw Object.assign(new Error('Upload filename is required'), { status: 400 });
  }
  return `${safeFolder}/${safeName}`;
}

/**
 * Persist an uploaded image. Returns a public URL path or absolute URL.
 * @param {{ buffer: Buffer, filename: string, folder: 'artists'|'works', contentType: string }}
 */
async function saveUpload({ buffer, filename, folder, contentType }) {
  const objectPath = buildObjectPath(folder, filename);

  if (useSupabaseStorage()) {
    const supabase = getSupabaseAdmin();
    const bucket = getBucket();
    const body = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    const { error } = await supabase.storage.from(bucket).upload(objectPath, body, {
      contentType: contentType || 'application/octet-stream',
      upsert: false,
      cacheControl: '3600',
    });
    if (error) {
      throw Object.assign(new Error(error.message || 'Storage upload failed'), {
        status: 500,
      });
    }
    const { data } = supabase.storage.from(bucket).getPublicUrl(objectPath);
    if (!data || !data.publicUrl) {
      throw Object.assign(new Error('Storage upload succeeded but public URL was empty'), {
        status: 500,
      });
    }
    return data.publicUrl;
  }

  const safeFolder = objectPath.startsWith('works/') ? 'works' : 'artists';
  const destDir = path.join(resolveUploadsDir(), safeFolder);
  fs.mkdirSync(destDir, { recursive: true });
  const base = path.basename(objectPath);
  fs.writeFileSync(path.join(destDir, base), buffer);
  return `/uploads/${objectPath}`;
}

module.exports = {
  useSupabaseStorage,
  resolveUploadsDir,
  saveUpload,
  getBucket,
  buildObjectPath,
};
