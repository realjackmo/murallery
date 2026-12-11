/**
 * Public map pins API helpers (same-origin on Vercel by default).
 * One item = one artwork pin.
 */
(function (global) {
  "use strict";

  function apiBase() {
    var override = typeof global.MURALLERY_API_BASE === "string" ? global.MURALLERY_API_BASE.trim() : "";
    if (override) return override.replace(/\/$/, "");
    var cfg = global.MuralleryConfig || {};
    var base = typeof cfg.API_BASE === "string" ? cfg.API_BASE : "";
    return String(base).replace(/\/$/, "");
  }

  function sleep(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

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
    throw lastError || new Error("Could not reach the map API.");
  }

  async function listPublishedPins() {
    var data = await fetchJson("/api/map/pins/public");
    return Array.isArray(data.items) ? data.items : [];
  }

  // Back-compat alias used by older map-page builds.
  async function listPublishedLocations() {
    return listPublishedPins();
  }

  global.MuralleryMapApi = {
    apiBase: apiBase,
    fetchJson: fetchJson,
    listPublishedPins: listPublishedPins,
    listPublishedLocations: listPublishedLocations
  };
})(typeof window !== "undefined" ? window : globalThis);
