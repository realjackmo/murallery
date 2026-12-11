/**
 * Production admin backend base URL (no trailing slash).
 *
 * Empty string = same-origin on Vercel (murallery.com and *.vercel.app).
 * Override at runtime for local work: window.ADMIN_BASE = "http://localhost:3000";
 */
(function () {
  window.ADMIN_BASE =
    typeof window.ADMIN_BASE === "string" ? window.ADMIN_BASE : "";
})();
