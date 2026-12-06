/**
 * Production admin backend base URL (no trailing slash).
 *
 * Matches the Render Blueprint service name in /render.yaml
 * (`murallery-admin` → https://murallery-admin.onrender.com).
 * Override at runtime if needed: window.ADMIN_BASE = "https://…";
 * After Jack deploys, confirm the live .onrender.com URL and update
 * this value if the service was renamed.
 */
window.ADMIN_BASE =
  window.ADMIN_BASE || "https://murallery-admin.onrender.com";
