/**
 * Production admin backend base URL (no trailing slash).
 *
 * Live Render service: https://murallery-j0sv.onrender.com
 * Override at runtime if needed: window.ADMIN_BASE = "https://…";
 * Jack: keep Render env BASE_URL in sync with this origin, then redeploy once.
 */
window.ADMIN_BASE =
  window.ADMIN_BASE || "https://murallery-j0sv.onrender.com";
