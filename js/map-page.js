(function () {
  "use strict";

  var api = window.MuralleryMapApi;
  var statusEl = document.getElementById("map-status");
  var errorEl = document.getElementById("map-error");
  var emptyEl = document.getElementById("map-empty");
  var panelEl = document.getElementById("map-panel");
  var panelTitle = document.getElementById("map-panel-title");
  var panelBody = document.getElementById("map-panel-body");
  var panelClose = document.getElementById("map-panel-close");
  var mapHost = document.getElementById("public-map");

  if (!api || !mapHost || typeof L === "undefined") {
    if (errorEl) {
      errorEl.hidden = false;
      errorEl.textContent = "Map libraries failed to load.";
    }
    return;
  }

  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function setStatus(message, isError) {
    if (statusEl) {
      statusEl.hidden = !message || isError;
      statusEl.textContent = isError ? "" : message || "";
    }
    if (errorEl) {
      errorEl.hidden = !isError;
      errorEl.textContent = isError ? message || "Something went wrong." : "";
    }
    if (emptyEl) emptyEl.hidden = true;
  }

  function artworkCard(work) {
    var img = work.image
      ? '<img src="' + escapeHtml(work.image) + '" alt="" loading="lazy">'
      : '<div class="thumb-empty" aria-hidden="true"></div>';
    var meta = [work.artist_name, work.city, work.country].filter(Boolean).join(" · ");
    var note = work.note ? '<p class="work-note">' + escapeHtml(work.note) + "</p>" : "";
    var inner =
      '<div class="work-thumb">' +
      img +
      '</div><div class="work-copy"><strong>' +
      escapeHtml(work.title || "Untitled") +
      "</strong>" +
      (meta ? '<p class="work-meta">' + escapeHtml(meta) + "</p>" : "") +
      note +
      "</div>";
    if (work.href) {
      return (
        '<a class="work-card" href="' +
        escapeHtml(work.href) +
        '" rel="noopener noreferrer" target="_blank">' +
        inner +
        "</a>"
      );
    }
    return '<div class="work-card work-card--static">' + inner + "</div>";
  }

  function renderPanel(location) {
    panelTitle.textContent = location.name || "Location";
    var desc = location.description
      ? "<p>" + escapeHtml(location.description) + "</p>"
      : "";
    var address = location.address
      ? '<p class="panel-address">' + escapeHtml(location.address) + "</p>"
      : "";
    var works = Array.isArray(location.artworks) ? location.artworks : [];
    var worksHtml = works.length
      ? '<div class="works-list">' + works.map(artworkCard).join("") + "</div>"
      : '<p class="panel-muted">No artworks linked yet.</p>';
    panelBody.innerHTML = address + desc + worksHtml;
    panelEl.hidden = false;
    panelEl.setAttribute("data-open", "true");
  }

  function closePanel() {
    panelEl.hidden = true;
    panelEl.removeAttribute("data-open");
    panelBody.innerHTML = "";
    panelTitle.textContent = "Location";
  }

  panelClose.addEventListener("click", closePanel);

  var map = L.map(mapHost, {
    scrollWheelZoom: true,
    attributionControl: true
  }).setView([20, 0], 2);

  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  }).addTo(map);

  setStatus("Loading locations…", false);

  api
    .listPublishedLocations()
    .then(function (items) {
      setStatus("", false);
      if (!items.length) {
        if (emptyEl) emptyEl.hidden = false;
        return;
      }

      var bounds = [];
      items.forEach(function (location) {
        var lat = Number(location.latitude);
        var lng = Number(location.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
        var marker = L.marker([lat, lng]).addTo(map);
        var popupWorks = (location.artworks || [])
          .slice(0, 3)
          .map(function (work) {
            return "<li>" + escapeHtml(work.title || "Untitled") + "</li>";
          })
          .join("");
        // Compact hover popup; click opens the side panel (avoids popup/panel overlap).
        marker.bindPopup(
          "<strong>" +
            escapeHtml(location.name) +
            "</strong>" +
            (location.address
              ? '<div class="popup-address">' + escapeHtml(location.address) + "</div>"
              : "") +
            (popupWorks ? "<ul class='popup-works'>" + popupWorks + "</ul>" : ""),
          { maxWidth: 240, closeButton: false, autoPan: false }
        );
        marker.on("mouseover", function () {
          if (!panelEl.getAttribute("data-open")) marker.openPopup();
        });
        marker.on("mouseout", function () {
          marker.closePopup();
        });
        marker.on("click", function () {
          marker.closePopup();
          renderPanel(location);
        });
        bounds.push([lat, lng]);
      });

      if (bounds.length === 1) {
        map.setView(bounds[0], 13);
      } else if (bounds.length > 1) {
        map.fitBounds(bounds, {
          paddingTopLeft: [48, 48],
          paddingBottomRight: [360, 48],
          maxZoom: 12
        });
      }
    })
    .catch(function (err) {
      setStatus(err.message || "Could not load map locations.", true);
    });
})();
