/**
 * Markdown → HTML and HTML sanitizer for public blog bodies.
 * Keep the allowlist tight to prevent XSS from admin-authored HTML.
 */
(function (global) {
  "use strict";

  var ALLOWED_TAGS = {
    P: 1,
    BR: 1,
    H1: 1,
    H2: 1,
    H3: 1,
    H4: 1,
    H5: 1,
    H6: 1,
    UL: 1,
    OL: 1,
    LI: 1,
    A: 1,
    IMG: 1,
    STRONG: 1,
    EM: 1,
    B: 1,
    I: 1,
    BLOCKQUOTE: 1,
    PRE: 1,
    CODE: 1,
    FIGURE: 1,
    FIGCAPTION: 1,
    TABLE: 1,
    THEAD: 1,
    TBODY: 1,
    TR: 1,
    TH: 1,
    TD: 1,
    HR: 1,
    SPAN: 1,
    SECTION: 1,
    DIV: 1,
    SUP: 1,
    SUB: 1
  };

  var ALLOWED_ATTRS = {
    A: { href: 1, title: 1, rel: 1, target: 1 },
    IMG: { src: 1, alt: 1, title: 1, width: 1, height: 1, loading: 1 },
    TD: { colspan: 1, rowspan: 1 },
    TH: { colspan: 1, rowspan: 1, scope: 1 },
    SECTION: { "aria-labelledby": 1, id: 1 },
    H2: { id: 1 },
    DIV: { id: 1 },
    SPAN: {},
    P: {},
    FIGURE: {},
    FIGCAPTION: {},
    CODE: {},
    PRE: {}
  };

  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function isSafeUrl(value, allowRelative) {
    if (value == null || value === "") return false;
    var url = String(value).trim();
    if (/^\s*javascript:/i.test(url) || /^\s*vbscript:/i.test(url) || /^\s*data:/i.test(url)) {
      return false;
    }
    if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url) || url.charAt(0) === "#") return true;
    if (allowRelative && (url.charAt(0) === "/" || url.indexOf("://") === -1)) return true;
    return false;
  }

  function markdownToHtml(md) {
    var text = String(md || "").replace(/\r\n?/g, "\n");
    var lines = text.split("\n");
    var html = [];
    var inUl = false;
    var inOl = false;
    var inCode = false;
    var codeBuf = [];
    var para = [];

    function closeLists() {
      if (inUl) {
        html.push("</ul>");
        inUl = false;
      }
      if (inOl) {
        html.push("</ol>");
        inOl = false;
      }
    }

    function flushPara() {
      if (!para.length) return;
      html.push("<p>" + inlineFormat(para.join(" ").trim()) + "</p>");
      para = [];
    }

    function inlineFormat(s) {
      var out = escapeHtml(s);
      out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, function (_, alt, src, title) {
        if (!isSafeUrl(src, true)) return escapeHtml(alt || "");
        var t = title ? ' title="' + escapeHtml(title) + '"' : "";
        return '<img src="' + escapeHtml(src) + '" alt="' + escapeHtml(alt || "") + '"' + t + " loading=\"lazy\">";
      });
      out = out.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, function (_, label, href, title) {
        if (!isSafeUrl(href, true)) return escapeHtml(label);
        var t = title ? ' title="' + escapeHtml(title) + '"' : "";
        var rel = /^https?:\/\//i.test(href) ? ' rel="noopener noreferrer"' : "";
        return '<a href="' + escapeHtml(href) + '"' + t + rel + ">" + label + "</a>";
      });
      out = out.replace(/`([^`]+)`/g, function (_, code) {
        return "<code>" + code + "</code>";
      });
      out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
      out = out.replace(/__([^_]+)__/g, "<strong>$1</strong>");
      out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
      out = out.replace(/_([^_]+)_/g, "<em>$1</em>");
      return out;
    }

    for (var i = 0; i < lines.length; i += 1) {
      var line = lines[i];

      if (/^```/.test(line)) {
        if (inCode) {
          html.push("<pre><code>" + escapeHtml(codeBuf.join("\n")) + "</code></pre>");
          codeBuf = [];
          inCode = false;
        } else {
          flushPara();
          closeLists();
          inCode = true;
        }
        continue;
      }
      if (inCode) {
        codeBuf.push(line);
        continue;
      }

      if (/^\s*$/.test(line)) {
        flushPara();
        closeLists();
        continue;
      }

      var heading = line.match(/^(#{1,6})\s+(.*)$/);
      if (heading) {
        flushPara();
        closeLists();
        var level = heading[1].length;
        html.push("<h" + level + ">" + inlineFormat(heading[2]) + "</h" + level + ">");
        continue;
      }

      if (/^>\s?/.test(line)) {
        flushPara();
        closeLists();
        html.push("<blockquote><p>" + inlineFormat(line.replace(/^>\s?/, "")) + "</p></blockquote>");
        continue;
      }

      if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        flushPara();
        closeLists();
        html.push("<hr>");
        continue;
      }

      var ul = line.match(/^\s*[-*+]\s+(.*)$/);
      if (ul) {
        flushPara();
        if (inOl) {
          html.push("</ol>");
          inOl = false;
        }
        if (!inUl) {
          html.push("<ul>");
          inUl = true;
        }
        html.push("<li>" + inlineFormat(ul[1]) + "</li>");
        continue;
      }

      var ol = line.match(/^\s*\d+\.\s+(.*)$/);
      if (ol) {
        flushPara();
        if (inUl) {
          html.push("</ul>");
          inUl = false;
        }
        if (!inOl) {
          html.push("<ol>");
          inOl = true;
        }
        html.push("<li>" + inlineFormat(ol[1]) + "</li>");
        continue;
      }

      closeLists();
      para.push(line);
    }

    if (inCode) html.push("<pre><code>" + escapeHtml(codeBuf.join("\n")) + "</code></pre>");
    flushPara();
    closeLists();
    return html.join("\n");
  }

  function sanitizeHtml(dirty) {
    if (typeof document === "undefined") {
      return String(dirty || "").replace(/<script[\s\S]*?<\/script>/gi, "");
    }
    var template = document.createElement("template");
    template.innerHTML = String(dirty || "");

    function clean(node) {
      var children = Array.prototype.slice.call(node.childNodes);
      for (var i = 0; i < children.length; i += 1) {
        var child = children[i];
        if (child.nodeType === 8) {
          child.remove();
          continue;
        }
        if (child.nodeType === 3) continue;
        if (child.nodeType !== 1) {
          child.remove();
          continue;
        }

        var tag = child.tagName;
        if (!ALLOWED_TAGS[tag]) {
          while (child.firstChild) node.insertBefore(child.firstChild, child);
          child.remove();
          continue;
        }

        var allowed = ALLOWED_ATTRS[tag] || {};
        var attrs = Array.prototype.slice.call(child.attributes);
        for (var a = 0; a < attrs.length; a += 1) {
          var attr = attrs[a];
          var name = attr.name.toLowerCase();
          var value = attr.value;
          if (name.indexOf("on") === 0 || name === "style") {
            child.removeAttribute(attr.name);
            continue;
          }
          if (name === "class") {
            // Keep layout classes used by seeded HTML (lede, status, next, credits, figure).
            var safeClass = String(value || "")
              .split(/\s+/)
              .filter(function (c) {
                return /^[a-z][a-z0-9_-]*$/i.test(c);
              })
              .join(" ");
            if (safeClass) child.setAttribute("class", safeClass);
            else child.removeAttribute("class");
            continue;
          }
          if (!allowed[name]) {
            child.removeAttribute(attr.name);
            continue;
          }
          if ((name === "href" || name === "src") && !isSafeUrl(value, true)) {
            child.removeAttribute(attr.name);
            continue;
          }
          if (name === "href" && /^https?:\/\//i.test(value)) {
            child.setAttribute("rel", "noopener noreferrer");
          }
        }

        if (tag === "A" && !child.getAttribute("href")) {
          while (child.firstChild) node.insertBefore(child.firstChild, child);
          child.remove();
          continue;
        }
        if (tag === "IMG" && !child.getAttribute("src")) {
          child.remove();
          continue;
        }

        clean(child);
      }
    }

    clean(template.content);
    return template.innerHTML;
  }

  function renderBody(body, bodyFormat) {
    var html = bodyFormat === "html" ? String(body || "") : markdownToHtml(body);
    return sanitizeHtml(html);
  }

  global.MuralleryBlogRender = {
    escapeHtml: escapeHtml,
    markdownToHtml: markdownToHtml,
    sanitizeHtml: sanitizeHtml,
    renderBody: renderBody
  };
})(typeof window !== "undefined" ? window : globalThis);
