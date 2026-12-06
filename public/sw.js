/* from.the.hide service worker.
   Bump CACHE_NAME (and APP_VERSION in js/app.js) on every release: that is
   what makes the "update available, tap to reload" line appear. */

var CACHE_NAME = "from-the-hide-v36";

var ASSETS = [
  "./",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./css/app.css",
  "./js/app.js",
  "./js/backup.js",
  "./js/colour.js",
  "./js/colour-math.js",
  "./js/data.js",
  "./js/decks.js",
  "./js/engine.js",
  "./js/lens.js",
  "./js/lenses.js",
  "./js/locations.js",
  "./js/log.js",
  "./js/look.js",
  "./js/migrate.js",
  "./js/nav.js",
  "./js/push.js",
  "./js/notify-settings.js",
  "./js/curation.js",
  "./js/review.js",
  "./js/photos.js",
  "./js/photo-import.js",
  "./js/vendor/exif-lite.js",
  "./js/vendor/suncalc.js",
  "./js/conditions.js",
  "./js/conditions-view.js",
  "./js/weather.js",
  "./js/condition-tags.js",
  "./js/light-geom.js",
  "./js/light-data.js",
  "./js/light-tracker.js",
  "./js/usage.js",
  "./js/buildings.js",
  "./js/settings.js",
  "./js/store.js",
  "./decks/index.json",
  "./decks/core.json",
  "./decks/review.json",
  "./decks/weather.json",
  "./decks/core-conditions.json"
];

self.addEventListener("install", function (event) {
  /* cache: "reload" skips the browser's HTTP cache so a new version never
     precaches an old file */
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(ASSETS.map(function (url) {
        return new Request(url, { cache: "reload" });
      }));
    })
  );
  /* no skipWaiting here: the page asks for it when the user taps the update line */
});

self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (key) {
          return key !== CACHE_NAME;
        }).map(function (key) {
          return caches.delete(key);
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf("/api/") === 0) return;

  if (req.mode === "navigate") {
    /* app shell, offline first; query strings (?c=&a=) still get the shell */
    event.respondWith(
      caches.match("./").then(function (cached) {
        return cached || fetch(req);
      })
    );
    return;
  }

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (cached) {
      if (cached) return cached;
      return fetch(req).then(function (response) {
        if (response && response.status === 200 && response.type === "basic") {
          var clone = response.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(req, clone);
          });
        }
        return response;
      });
    })
  );
});

/* ---------- Web Push ---------- */

self.addEventListener("push", function (event) {
  var data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : "" };
  }
  var title = data.title || "from.the.hide";
  var options = {
    body: data.body || "",
    icon: "icons/icon-192.png",
    badge: "icons/icon-192.png",
    tag: data.tag || "from-the-hide",
    data: { url: data.url || "./", c: data.c || null, a: data.a || null, pa: data.pa || null, pb: data.pb || null, light: data.light || null, kind: data.kind || null }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var d = event.notification.data || {};
  var targetUrl = new URL(d.url || "./", self.registration.scope);
  if (d.kind) targetUrl.searchParams.set("n", d.kind);
  var target = targetUrl.href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (clients) {
      for (var i = 0; i < clients.length; i++) {
        var client = clients[i];
        if (client.url.indexOf(self.registration.scope) === 0 && "focus" in client) {
          if (d.kind) client.postMessage({ type: "notification-tap", kind: d.kind });
          if (d.c && d.a) client.postMessage({ type: "open-pair", c: d.c, a: d.a });
          else if (d.pa && d.pb) client.postMessage({ type: "open-colour", pa: d.pa, pb: d.pb });
          else if (d.light) client.postMessage({ type: "open-light", light: d.light });
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
