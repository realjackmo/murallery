'use strict';

const fs = require('fs');
const path = require('path');
const { resolveDbPath } = require('../db');

function useSupabaseStorage() {
  return Boolean(
    process.env.SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY &&
      String(process.env.SUPABASE_URL).trim() &&
      String(process.env.SUPABASE_SERVICE_ROLE_KEY).trim()
  );
}

function resolveUploadsDir() {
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
 * Persist an uploaded image. Returns a public URL path or absolute URL.
 * @param {{ buffer: Buffer, filename: string, folder: 'artists'|'works', contentType: string }}
 */
async function saveUpload({ buffer, filename, folder, contentType }) {
  const safeFolder = folder === 'works' ? 'works' : 'artists';
  const objectPath = `${safeFolder}/${filename}`;

  if (useSupabaseStorage()) {
    const supabase = getSupabaseAdmin();
    const bucket = getBucket();
    const { error } = await supabase.storage.from(bucket).upload(objectPath, buffer, {
      contentType: contentType || 'application/octet-stream',
      upsert: false,
    });
    if (error) {
      throw Object.assign(new Error(error.message || 'Storage upload failed'), {
        status: 500,
      });
    }
    const { data } = supabase.storage.from(bucket).getPublicUrl(objectPath);
    return data.publicUrl;
  }

  const destDir = path.join(resolveUploadsDir(), safeFolder);
  fs.mkdirSync(destDir, { recursive: true });
  fs.writeFileSync(path.join(destDir, filename), buffer);
  return `/uploads/${objectPath}`;
}

module.exports = {
  useSupabaseStorage,
  resolveUploadsDir,
  saveUpload,
  getBucket,
};
