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

  function renderPanel(pin) {
    var place = pin.place_name || [pin.city, pin.country].filter(Boolean).join(", ");
    panelTitle.textContent = place || pin.title || "Artwork";
    var address = pin.address
      ? '<p class="panel-address">' + escapeHtml(pin.address) + "</p>"
      : "";
    var meta = [pin.artist_name, pin.city, pin.country].filter(Boolean).join(" · ");
    var img = pin.image
      ? '<img src="' + escapeHtml(pin.image) + '" alt="" loading="lazy">'
      : '<div class="thumb-empty" aria-hidden="true"></div>';
    var note = pin.note ? '<p class="work-note">' + escapeHtml(pin.note) + "</p>" : "";
    var body =
      address +
      '<div class="works-list"><div class="work-card work-card--static">' +
      '<div class="work-thumb">' +
      img +
      '</div><div class="work-copy"><strong>' +
      escapeHtml(pin.title || "Untitled") +
      "</strong>" +
      (meta ? '<p class="work-meta">' + escapeHtml(meta) + "</p>" : "") +
      note +
      "</div></div></div>";
    if (pin.href) {
      body +=
        '<p class="panel-muted"><a href="' +
        escapeHtml(pin.href) +
        '" rel="noopener noreferrer" target="_blank">Open artwork page</a></p>';
    }
    panelBody.innerHTML = body;
    panelEl.hidden = false;
    panelEl.setAttribute("data-open", "true");
  }

  function closePanel() {
    panelEl.hidden = true;
    panelEl.removeAttribute("data-open");
    panelBody.innerHTML = "";
    panelTitle.textContent = "Artwork";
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
    .listPublishedPins()
    .then(function (items) {
      setStatus("", false);
      if (!items.length) {
        if (emptyEl) emptyEl.hidden = false;
        return;
      }

      var bounds = [];
      items.forEach(function (pin) {
        var lat = Number(pin.display_latitude != null ? pin.display_latitude : pin.latitude);
        var lng = Number(pin.display_longitude != null ? pin.display_longitude : pin.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

        var marker = L.marker([lat, lng]).addTo(map);
        var place = pin.place_name || [pin.city, pin.country].filter(Boolean).join(", ");
        marker.bindPopup(
          "<strong>" +
            escapeHtml(pin.title || "Untitled") +
            "</strong>" +
            (pin.artist_name
              ? '<div class="popup-address">' + escapeHtml(pin.artist_name) + "</div>"
              : "") +
            (place ? '<div class="popup-address">' + escapeHtml(place) + "</div>" : ""),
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
          renderPanel(pin);
        });
        bounds.push([lat, lng]);
      });

      if (bounds.length === 1) {
        map.setView(bounds[0], 13);
      } else if (bounds.length > 1) {
        map.fitBounds(bounds, {
          paddingTopLeft: [48, 48],
          paddingBottomRight: [360, 48],
          maxZoom: 14
        });
      }
    })
    .catch(function (err) {
      setStatus(err.message || "Could not load map locations.", true);
    });
})();
