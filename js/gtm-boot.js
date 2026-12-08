/**
 * Standard Google Tag Manager boot + Consent Mode v2 defaults.
 * Must run in <head> after site-config.js and before page paint tags fire.
 *
 * Order: dataLayer → consent default (denied) → consent update if previously
 * accepted → official gtm.js loader.
 */
(function (global) {
  "use strict";

  var cfg = global.MuralleryConfig || {};
  var containerId = String(cfg.GTM_CONTAINER_ID || "").trim();
  if (!containerId) return;

  global.dataLayer = global.dataLayer || [];
  function gtag() {
    global.dataLayer.push(arguments);
  }
  global.gtag = gtag;

  // Consent Mode v2 — deny by default before GTM loads.
  gtag("consent", "default", {
    analytics_storage: "denied",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
    wait_for_update: 500
  });

  // If the visitor already accepted, grant before the container starts.
  try {
    if (global.localStorage.getItem(cfg.CONSENT_KEY || "murallery_cookie_consent") === "accepted") {
      gtag("consent", "update", {
        analytics_storage: "granted",
        ad_storage: "granted",
        ad_user_data: "granted",
        ad_personalization: "granted"
      });
    }
  } catch (err) {
    /* private mode / blocked storage */
  }

  // Official GTM head loader
  (function (w, d, s, l, i) {
    w[l] = w[l] || [];
    w[l].push({ "gtm.start": new Date().getTime(), event: "gtm.js" });
    var f = d.getElementsByTagName(s)[0];
    var j = d.createElement(s);
    var dl = l !== "dataLayer" ? "&l=" + l : "";
    j.async = true;
    j.src = "https://www.googletagmanager.com/gtm.js?id=" + i + dl;
    f.parentNode.insertBefore(j, f);
  })(global, document, "script", "dataLayer", containerId);
})(typeof window !== "undefined" ? window : globalThis);
