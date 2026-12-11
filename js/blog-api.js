/**
 * Public blog API helpers (same-origin on Vercel by default).
 */
(function (global) {
  "use strict";

  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function apiBase() {
    var override = typeof global.MURALLERY_API_BASE === "string" ? global.MURALLERY_API_BASE.trim() : "";
    if (override) return override.replace(/\/$/, "");
    var cfg = global.MuralleryConfig || {};
    var base = typeof cfg.API_BASE === "string" ? cfg.API_BASE : "";
    return String(base).replace(/\/$/, "");
  }

  function siteOrigin() {
    var cfg = global.MuralleryConfig || {};
    return String(cfg.SITE_ORIGIN || "https://murallery.com").replace(/\/$/, "");
  }

  function defaultAuthor() {
    var cfg = global.MuralleryConfig || {};
    return cfg.DEFAULT_BLOG_AUTHOR || "Jack Molchanov";
  }

  function postHref(slug) {
    return "/blog/post/?slug=" + encodeURIComponent(slug);
  }

  function formatDate(value) {
    if (!value) return "—";
    var raw = String(value);
    var iso = raw.length === 10 ? raw + "T12:00:00.000Z" : raw.includes(" ") ? raw.replace(" ", "T") + "Z" : raw;
    var d = new Date(iso);
    if (Number.isNaN(d.getTime())) return raw;
    return MONTHS[d.getUTCMonth()] + " " + d.getUTCDate() + ", " + d.getUTCFullYear();
  }

  function sleep(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  /**
   * Fetch JSON with one retry on transient network failures.
   */
  async function fetchJson(path, options) {
    var url = apiBase() + path;
    var opts = Object.assign(
      {
        method: "GET",
        headers: { Accept: "application/json" },
        credentials: "omit",
        cache: "no-store"
      },
      options || {}
    );

    var lastError;
    for (var attempt = 0; attempt < 2; attempt += 1) {
      try {
        if (attempt > 0) await sleep(1200);
        var res = await fetch(url, opts);
        var data = await res.json().catch(function () {
          return {};
        });
        if (!res.ok) {
          var err = new Error((data && data.error) || "Request failed (" + res.status + ")");
          err.status = res.status;
          err.data = data;
          throw err;
        }
        return data;
      } catch (err) {
        lastError = err;
        if (err && err.status === 404) throw err;
      }
    }
    throw lastError || new Error("Could not reach the blog API.");
  }

  async function listPublishedPosts() {
    var data = await fetchJson("/api/blog/public");
    return Array.isArray(data.items) ? data.items : [];
  }

  async function getPublishedPost(slug) {
    var data = await fetchJson("/api/blog/public/" + encodeURIComponent(slug));
    return data.item || null;
  }

  global.MuralleryBlogApi = {
    apiBase: apiBase,
    siteOrigin: siteOrigin,
    defaultAuthor: defaultAuthor,
    postHref: postHref,
    formatDate: formatDate,
    fetchJson: fetchJson,
    listPublishedPosts: listPublishedPosts,
    getPublishedPost: getPublishedPost
  };
})(typeof window !== "undefined" ? window : globalThis);
