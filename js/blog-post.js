(function () {
  "use strict";

  var api = window.MuralleryBlogApi;
  var render = window.MuralleryBlogRender;
  if (!api || !render) return;

  var loadingEl = document.getElementById("post-loading");
  var errorEl = document.getElementById("post-error");
  var articleEl = document.getElementById("post-article");
  var notFoundEl = document.getElementById("post-not-found");
  var titleEl = document.getElementById("post-title");
  var bylineEl = document.getElementById("post-byline");
  var bodyEl = document.getElementById("post-body");
  var crumbEl = document.getElementById("crumb-current");
  var robotsEl = document.getElementById("meta-robots");

  function show(el) {
    if (el) el.hidden = false;
  }
  function hide(el) {
    if (el) el.hidden = true;
  }

  function querySlug() {
    var params = new URLSearchParams(window.location.search);
    var slug = (params.get("slug") || "").trim().toLowerCase();
    if (!slug && window.location.hash) {
      slug = window.location.hash.replace(/^#/, "").trim().toLowerCase();
    }
    return slug;
  }

  function setMeta(name, content, attr) {
    attr = attr || "name";
    var el = document.querySelector('meta[' + attr + '="' + name + '"]');
    if (!el) {
      el = document.createElement("meta");
      el.setAttribute(attr, name);
      document.head.appendChild(el);
    }
    el.setAttribute("content", content);
  }

  function setSeo(post, canonicalUrl) {
    var title = post.title + " · Murallery";
    var description = post.excerpt || "Stories behind the pins on the Murallery map.";
    var author = post.author || api.defaultAuthor();
    var published = (post.published_at || "").slice(0, 10);

    document.title = title;
    setMeta("description", description);
    setMeta("author", author);
    if (published) setMeta("article:published_time", published, "property");

    var ogTitle = document.getElementById("og-title");
    var ogDesc = document.getElementById("og-description");
    var ogUrl = document.getElementById("og-url");
    var twTitle = document.getElementById("twitter-title");
    var twDesc = document.getElementById("twitter-description");
    var canonical = document.getElementById("canonical");

    if (ogTitle) ogTitle.setAttribute("content", title);
    if (ogDesc) ogDesc.setAttribute("content", description);
    if (ogUrl) ogUrl.setAttribute("content", canonicalUrl);
    if (twTitle) twTitle.setAttribute("content", title);
    if (twDesc) twDesc.setAttribute("content", description);
    if (canonical) canonical.setAttribute("href", canonicalUrl);

    if (robotsEl) robotsEl.setAttribute("content", "index,follow");

    var ld = {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: post.title,
      description: description,
      image: api.siteOrigin() + "/og.png",
      datePublished: published || undefined,
      author: { "@type": "Person", name: author },
      publisher: {
        "@type": "Organization",
        name: "Murallery",
        logo: {
          "@type": "ImageObject",
          url: api.siteOrigin() + "/apple-touch-icon.png"
        }
      },
      mainEntityOfPage: { "@type": "WebPage", "@id": canonicalUrl }
    };
    var ldEl = document.getElementById("json-ld");
    if (ldEl) ldEl.textContent = JSON.stringify(ld);
  }

  function setNotFoundSeo() {
    document.title = "Post not found · Murallery";
    setMeta("description", "This Murallery blog post is unavailable.");
    if (robotsEl) robotsEl.setAttribute("content", "noindex");
    var canonical = document.getElementById("canonical");
    if (canonical) canonical.setAttribute("href", api.siteOrigin() + "/blog/");
  }

  function authorHandle(name) {
    var clean = String(name || api.defaultAuthor()).replace(/^@/, "").trim();
    return "@" + clean;
  }

  function crumbLabel(title) {
    // Full title; CSS ellipsis on [aria-current="page"] handles overflow.
    return String(title || "Post").trim() || "Post";
  }

  async function load() {
    var slug = querySlug();
    hide(errorEl);
    hide(articleEl);
    hide(notFoundEl);
    show(loadingEl);

    if (!slug) {
      hide(loadingEl);
      setNotFoundSeo();
      show(notFoundEl);
      return;
    }

    try {
      var post = await api.getPublishedPost(slug);
      hide(loadingEl);
      if (!post) {
        setNotFoundSeo();
        show(notFoundEl);
        return;
      }

      var canonicalUrl = api.siteOrigin() + api.postHref(post.slug);
      setSeo(post, canonicalUrl);

      if (titleEl) titleEl.textContent = post.title;
      if (crumbEl) crumbEl.textContent = crumbLabel(post.title);
      if (bylineEl) {
        bylineEl.textContent =
          api.formatDate(post.published_at) + " · " + authorHandle(post.author);
      }
      if (bodyEl) bodyEl.innerHTML = render.renderBody(post.body, post.body_format);
      show(articleEl);
    } catch (err) {
      hide(loadingEl);
      if (err && err.status === 404) {
        setNotFoundSeo();
        show(notFoundEl);
        return;
      }
      if (errorEl) {
        errorEl.textContent =
          "We couldn’t load this post right now (the server may be waking up). Refresh in a moment.";
        show(errorEl);
      }
      console.warn("[blog-post]", err);
    }
  }

  load();
})();
