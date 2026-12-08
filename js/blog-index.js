(function () {
  "use strict";

  var api = window.MuralleryBlogApi;
  if (!api) return;

  var listEl = document.getElementById("posts-list");
  var loadingEl = document.getElementById("posts-loading");
  var errorEl = document.getElementById("posts-error");
  var emptyEl = document.getElementById("posts-empty");

  function show(el, text) {
    if (!el) return;
    if (text != null) el.textContent = text;
    el.hidden = false;
  }

  function hide(el) {
    if (!el) return;
    el.hidden = true;
  }

  function esc(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function cardHtml(post) {
    return (
      '<a class="post-card" href="' +
      esc(api.postHref(post.slug)) +
      '">' +
      '<p class="meta">' +
      esc(api.formatDate(post.published_at)) +
      "</p>" +
      "<h3>" +
      esc(post.title) +
      "</h3>" +
      "<p>" +
      esc(post.excerpt || "Read the article.") +
      "</p>" +
      "</a>"
    );
  }

  async function load() {
    hide(errorEl);
    hide(emptyEl);
    show(loadingEl, "Loading posts…");
    if (listEl) listEl.innerHTML = "";

    try {
      var items = await api.listPublishedPosts();
      hide(loadingEl);
      if (!items.length) {
        show(emptyEl);
        return;
      }
      if (listEl) listEl.innerHTML = items.map(cardHtml).join("\n");
    } catch (err) {
      hide(loadingEl);
      show(
        errorEl,
        "We couldn’t load the blog right now (the server may be waking up). Refresh in a moment — published posts will appear here."
      );
      console.warn("[blog]", err);
    }
  }

  load();
})();
