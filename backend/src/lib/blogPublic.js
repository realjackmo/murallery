'use strict';

const DEFAULT_AUTHOR = 'Jack Molchanov';
const PUBLIC_CACHE = 'public, max-age=60, stale-while-revalidate=30';

function cleanTitle(title) {
  return String(title || '')
    .replace(/\s*·\s*Murallery(?:\s+(?:Blog|Journal))?\s*$/i, '')
    .trim();
}

function stripTags(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function excerptFromBody(body, bodyFormat, maxLen = 180) {
  const raw = String(body || '');
  let text = '';

  if (bodyFormat === 'html' || /<[a-z][\s\S]*>/i.test(raw)) {
    const lede = raw.match(/<p\b[^>]*class=["'][^"']*\blede\b[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
    text = stripTags(lede ? lede[1] : raw);
  } else {
    text = raw
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_`~>#|-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  if (!text) return 'Read the article.';
  if (text.length <= maxLen) return text;
  const cut = text.slice(0, maxLen - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

function formatPublicListItem(row) {
  return {
    id: row.id,
    slug: row.slug,
    title: cleanTitle(row.title),
    excerpt: excerptFromBody(row.body, row.body_format),
    published_at: row.published_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
    author: DEFAULT_AUTHOR,
  };
}

function formatPublicItem(row) {
  return {
    id: row.id,
    slug: row.slug,
    title: cleanTitle(row.title),
    body: row.body,
    body_format: row.body_format,
    excerpt: excerptFromBody(row.body, row.body_format),
    published_at: row.published_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
    author: DEFAULT_AUTHOR,
  };
}

function setPublicCache(res) {
  res.setHeader('Cache-Control', PUBLIC_CACHE);
  res.setHeader('Vary', 'Origin');
}

function siteOrigin() {
  const raw = (process.env.SITE_URL || 'https://murallery.com').trim().replace(/\/$/, '');
  return raw || 'https://murallery.com';
}

function postPublicUrl(slug) {
  return `${siteOrigin()}/blog/post/?slug=${encodeURIComponent(slug)}`;
}

function buildBlogSitemapXml(rows) {
  const urls = rows
    .map((row) => {
      const lastmod = (row.updated_at || row.published_at || '').slice(0, 10);
      return `  <url>
    <loc>${postPublicUrl(row.slug)}</loc>
    <changefreq>weekly</changefreq>
    <priority>0.7</priority>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ''}
  </url>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
}

module.exports = {
  DEFAULT_AUTHOR,
  PUBLIC_CACHE,
  cleanTitle,
  excerptFromBody,
  formatPublicListItem,
  formatPublicItem,
  setPublicCache,
  siteOrigin,
  postPublicUrl,
  buildBlogSitemapXml,
};
