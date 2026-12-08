/**
 * Murallery public-site helpers: cookie consent, Consent Mode updates,
 * dataLayer events, UTM capture, and footer social links.
 *
 * Load after site-config.js + gtm-boot.js (those belong in <head>):
 *   <script src="/js/site.js" defer></script>
 */
(function (global) {
  "use strict";

  var cfg = global.MuralleryConfig || {};

  var GA4_PLACEHOLDER = cfg.GA4_PLACEHOLDER || "G-XXXXXXXXXX";
  var GA4_MEASUREMENT_ID = cfg.GA4_MEASUREMENT_ID || GA4_PLACEHOLDER;
  var GTM_CONTAINER_ID = String(cfg.GTM_CONTAINER_ID || "").trim();
  var SOCIAL_LINKS = cfg.SOCIAL_LINKS || {
    instagram: "",
    twitter: "",
    tiktok: "",
    youtube: "",
    bluesky: ""
  };
  var CONTACT_EMAIL = cfg.CONTACT_EMAIL || "psss@murellary.com";
  var CONSENT_KEY = cfg.CONSENT_KEY || "murallery_cookie_consent";
  var UTM_KEY = cfg.UTM_KEY || "murallery_utm";
  var SITE_ORIGIN = cfg.SITE_ORIGIN || "https://murallery.com";

  var SOCIAL_LABELS = {
    instagram: "Instagram",
    twitter: "X / Twitter",
    tiktok: "TikTok",
    youtube: "YouTube",
    bluesky: "Bluesky"
  };

  var CONSENT_GRANTED = {
    analytics_storage: "granted",
    ad_storage: "granted",
    ad_user_data: "granted",
    ad_personalization: "granted"
  };

  var CONSENT_DENIED = {
    analytics_storage: "denied",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied"
  };

  // ---------------------------------------------------------------------------
  // UTM + referrer capture (sessionStorage)
  // ---------------------------------------------------------------------------
  function readStoredUtm() {
    try {
      var raw = sessionStorage.getItem(UTM_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch (err) {
      return null;
    }
  }

  function captureUtmFromLanding() {
    var existing = readStoredUtm();
    if (existing) return existing;

    var params;
    try {
      params = new URLSearchParams(global.location.search || "");
    } catch (err) {
      params = { get: function () { return null; } };
    }

    var utm = {};
    var source = (params.get("utm_source") || "").trim();
    var medium = (params.get("utm_medium") || "").trim();
    var campaign = (params.get("utm_campaign") || "").trim();
    var referrer = "";
    try {
      referrer = String(document.referrer || "").trim();
    } catch (err) {
      referrer = "";
    }

    if (source) utm.utm_source = source;
    if (medium) utm.utm_medium = medium;
    if (campaign) utm.utm_campaign = campaign;
    if (referrer) utm.referrer = referrer;

    if (Object.keys(utm).length) {
      try {
        sessionStorage.setItem(UTM_KEY, JSON.stringify(utm));
      } catch (err) {
        /* ignore quota / private mode */
      }
    }
    return Object.keys(utm).length ? utm : null;
  }

  function getUtm() {
    return readStoredUtm() || captureUtmFromLanding();
  }

  // ---------------------------------------------------------------------------
  // Cookie consent + Consent Mode / GTM / optional standalone GA4
  // ---------------------------------------------------------------------------
  function getConsent() {
    try {
      return localStorage.getItem(CONSENT_KEY);
    } catch (err) {
      return null;
    }
  }

  function setConsent(value) {
    try {
      localStorage.setItem(CONSENT_KEY, value);
    } catch (err) {
      /* ignore */
    }
  }

  function isGtmEnabled() {
    return !!GTM_CONTAINER_ID;
  }

  function isGa4Ready() {
    var id = String(GA4_MEASUREMENT_ID || "").trim();
    return id && id !== GA4_PLACEHOLDER;
  }

  function ensureGtag() {
    global.dataLayer = global.dataLayer || [];
    if (typeof global.gtag !== "function") {
      global.gtag = function gtag() {
        global.dataLayer.push(arguments);
      };
    }
    return global.gtag;
  }

  function updateConsentMode(state) {
    try {
      ensureGtag()("consent", "update", state);
    } catch (err) {
      /* ignore */
    }
  }

  /**
   * Standalone GA4 loader — disabled whenever GTM is configured.
   * Configure GA4 inside the GTM container to avoid double-counting.
   */
  function loadGa4() {
    if (isGtmEnabled()) return;
    if (!isGa4Ready()) return;
    if (global.__muralleryGa4Loaded) return;
    global.__muralleryGa4Loaded = true;

    var id = String(GA4_MEASUREMENT_ID).trim();
    var gtag = ensureGtag();
    gtag("js", new Date());
    gtag("config", id, { anonymize_ip: true });

    var script = document.createElement("script");
    script.async = true;
    script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(id);
    document.head.appendChild(script);
  }

  function enableAnalytics() {
    updateConsentMode(CONSENT_GRANTED);
    loadGa4();
  }

  function disableAnalytics() {
    updateConsentMode(CONSENT_DENIED);
  }

  /**
   * Push waitlist (and other) events to dataLayer for GTM triggers.
   * Also mirrors via gtag('event') when a standalone GA4 path is active.
   */
  function trackEvent(name, params) {
    if (getConsent() !== "accepted") return;
    global.dataLayer = global.dataLayer || [];
    var payload = { event: name };
    if (params && typeof params === "object") {
      Object.keys(params).forEach(function (key) {
        payload[key] = params[key];
      });
    }
    try {
      global.dataLayer.push(payload);
    } catch (err) {
      /* ignore */
    }
    if (!isGtmEnabled() && isGa4Ready() && typeof global.gtag === "function") {
      try {
        global.gtag("event", name, params || {});
      } catch (err) {
        /* ignore */
      }
    }
  }

  function hideBanner(banner) {
    if (!banner) return;
    banner.hidden = true;
    banner.setAttribute("aria-hidden", "true");
  }

  function ensureConsentStyles() {
    if (document.getElementById("murallery-consent-styles")) return;
    var style = document.createElement("style");
    style.id = "murallery-consent-styles";
    style.textContent =
      ".murallery-consent{" +
      "position:fixed;inset:auto 0 0 0;z-index:9999;" +
      "background:#16161A;color:#F5F2EC;" +
      "border-top:1px solid #2A2A30;" +
      "padding:16px clamp(16px,4vw,28px);" +
      "font:500 14px/1.45 Inter,system-ui,sans-serif;" +
      "box-shadow:0 -8px 32px rgba(0,0,0,.28)}" +
      ".murallery-consent[hidden]{display:none!important}" +
      ".murallery-consent__inner{" +
      "width:min(1200px,100%);margin-inline:auto;" +
      "display:flex;flex-wrap:wrap;align-items:center;" +
      "justify-content:space-between;gap:14px 20px}" +
      ".murallery-consent__copy{margin:0;max-width:62ch;color:#CFCAC1}" +
      ".murallery-consent__copy a{color:#FF8EC2;text-decoration:underline}" +
      ".murallery-consent__actions{display:flex;flex-wrap:wrap;gap:10px}" +
      ".murallery-consent__actions button{" +
      "appearance:none;border:0;border-radius:999px;cursor:pointer;" +
      "height:40px;padding:0 18px;" +
      "font:600 13px/1 Inter,system-ui,sans-serif;letter-spacing:.04em}" +
      ".murallery-consent__accept{background:#FF8EC2;color:#16161A}" +
      ".murallery-consent__decline{" +
      "background:transparent;color:#F5F2EC;border:1px solid #5A5650}" +
      ".murallery-consent__actions button:focus-visible{" +
      "outline:3px solid #FF8EC2;outline-offset:3px}" +
      ".site-footer__links{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px}" +
      ".site-footer__social{display:flex;flex-wrap:wrap;gap:8px 14px}" +
      ".site-footer__social:empty{display:none}";
    document.head.appendChild(style);
  }

  function showConsentBanner() {
    if (document.getElementById("murallery-consent")) return;
    ensureConsentStyles();

    var banner = document.createElement("div");
    banner.id = "murallery-consent";
    banner.className = "murallery-consent";
    banner.setAttribute("role", "dialog");
    banner.setAttribute("aria-live", "polite");
    banner.setAttribute("aria-label", "Cookie consent");
    banner.innerHTML =
      '<div class="murallery-consent__inner">' +
      '<p class="murallery-consent__copy">' +
      "We use optional analytics cookies (via Google Tag Manager) to understand how Murallery is used. " +
      'See our <a href="/privacy.html">Privacy &amp; cookies</a> policy. ' +
      "You can accept or decline." +
      "</p>" +
      '<div class="murallery-consent__actions">' +
      '<button type="button" class="murallery-consent__decline">Decline</button>' +
      '<button type="button" class="murallery-consent__accept">Accept</button>' +
      "</div>" +
      "</div>";

    banner.querySelector(".murallery-consent__accept").addEventListener("click", function () {
      setConsent("accepted");
      hideBanner(banner);
      enableAnalytics();
    });
    banner.querySelector(".murallery-consent__decline").addEventListener("click", function () {
      setConsent("declined");
      hideBanner(banner);
      disableAnalytics();
    });

    document.body.appendChild(banner);
  }

  function initConsent() {
    var consent = getConsent();
    if (consent === "accepted") {
      // gtm-boot already granted Consent Mode when GTM is present; keep standalone GA4 path in sync.
      enableAnalytics();
      return;
    }
    if (consent === "declined") {
      disableAnalytics();
      return;
    }
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", showConsentBanner);
    } else {
      showConsentBanner();
    }
  }

  // ---------------------------------------------------------------------------
  // Footer social links (placeholder-free)
  // ---------------------------------------------------------------------------
  function configuredSocialLinks() {
    var out = [];
    Object.keys(SOCIAL_LINKS).forEach(function (key) {
      var url = String(SOCIAL_LINKS[key] || "").trim();
      if (!url) return;
      out.push({ key: key, url: url, label: SOCIAL_LABELS[key] || key });
    });
    return out;
  }

  function renderFooterSocial() {
    ensureConsentStyles();
    var links = configuredSocialLinks();
    var hosts = document.querySelectorAll("[data-footer-social]");
    hosts.forEach(function (host) {
      host.innerHTML = "";
      if (!links.length) return;
      var nav = document.createElement("nav");
      nav.className = "site-footer__social";
      nav.setAttribute("aria-label", "Social");
      links.forEach(function (item) {
        var a = document.createElement("a");
        a.href = item.url;
        a.rel = "noopener noreferrer";
        a.target = "_blank";
        a.textContent = item.label;
        nav.appendChild(a);
      });
      host.appendChild(nav);
    });
  }

  function initFooter() {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", renderFooterSocial);
    } else {
      renderFooterSocial();
    }
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------
  var api = {
    GTM_CONTAINER_ID: GTM_CONTAINER_ID,
    GA4_MEASUREMENT_ID: GA4_MEASUREMENT_ID,
    GA4_PLACEHOLDER: GA4_PLACEHOLDER,
    SOCIAL_LINKS: SOCIAL_LINKS,
    CONTACT_EMAIL: CONTACT_EMAIL,
    SITE_ORIGIN: SITE_ORIGIN,
    getConsent: getConsent,
    getUtm: getUtm,
    trackEvent: trackEvent,
    isGa4Ready: isGa4Ready,
    isGtmEnabled: isGtmEnabled
  };

  global.MurallerySite = api;

  captureUtmFromLanding();
  initConsent();
  initFooter();
})(typeof window !== "undefined" ? window : globalThis);
