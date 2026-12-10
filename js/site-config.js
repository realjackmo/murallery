/**
 * Murallery public-site config — single place to edit IDs and social URLs.
 * Load synchronously in <head> before gtm-boot.js.
 */
(function (global) {
  "use strict";

  /**
   * Google Tag Manager container ID.
   * GA4 is configured inside this container (do not also load standalone gtag/GA4).
   */
  var GTM_CONTAINER_ID = "GTM-M6NQDDNB";

  /**
   * Standalone GA4 Measurement ID — kept as a placeholder and unused while GTM is set.
   * Configure the GA4 tag in GTM instead to avoid double-counting.
   */
  var GA4_PLACEHOLDER = "G-XXXXXXXXXX";
  var GA4_MEASUREMENT_ID = "G-XXXXXXXXXX";

  /**
   * Footer social links. Only non-empty URLs are rendered.
   */
  var SOCIAL_LINKS = {
    instagram: "",
    twitter: "",
    tiktok: "",
    youtube: "",
    bluesky: ""
  };

  /**
   * Backend origin for public blog, map, and waitlist APIs.
   * Pages production stays on Render until DNS cutover.
   * Vercel previews (*.vercel.app) use same-origin (empty string).
   * At cutover, change this to "" so murallery.com hits Vercel APIs.
   * Override locally with window.MURALLERY_API_BASE = "http://localhost:3000".
   */
  var API_BASE = (function () {
    var host =
      typeof global.location !== "undefined" && global.location.hostname
        ? global.location.hostname
        : "";
    if (/\.vercel\.app$/i.test(host)) return "";
    return "https://murallery-j0sv.onrender.com";
  })();

  global.MuralleryConfig = {
    GTM_CONTAINER_ID: GTM_CONTAINER_ID,
    GA4_PLACEHOLDER: GA4_PLACEHOLDER,
    GA4_MEASUREMENT_ID: GA4_MEASUREMENT_ID,
    SOCIAL_LINKS: SOCIAL_LINKS,
    CONTACT_EMAIL: "psss@murellary.com",
    SITE_ORIGIN: "https://murallery.com",
    API_BASE: API_BASE,
    DEFAULT_BLOG_AUTHOR: "Jack Molchanov",
    CONSENT_KEY: "murallery_cookie_consent",
    UTM_KEY: "murallery_utm"
  };
})(typeof window !== "undefined" ? window : globalThis);
