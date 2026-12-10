/**
 * Production admin backend base URL (no trailing slash).
 *
 * GitHub Pages → Render until DNS cutover.
 * On Vercel previews (*.vercel.app) use same-origin (empty string).
 * At cutover, set to "" (or delete) so murallery.com/admin hits Express on Vercel.
 *
 * Override at runtime: window.ADMIN_BASE = "https://…";
 */
(function () {
  var host =
    typeof location !== "undefined" && location.hostname ? location.hostname : "";
  if (/\.vercel\.app$/i.test(host)) {
    window.ADMIN_BASE = typeof window.ADMIN_BASE === "string" ? window.ADMIN_BASE : "";
    return;
  }
  window.ADMIN_BASE =
    window.ADMIN_BASE || "https://murallery-j0sv.onrender.com";
})();
