/* Service worker de Mis Finanzas: precache del app shell y funcionamiento sin conexión.
 * Al publicar una versión nueva, cambia VERSION aquí y App.VERSION en js/app.js (deben coincidir). */
var VERSION = "1.3.0";
var CACHE = "misfinanzas-v" + VERSION;

/* Rutas relativas a este archivo (la raíz de la app). TODAS deben existir: un 404 hace fallar la instalación. */
var SHELL = [
  "./index.html",
  "./manifest.webmanifest",
  "./css/base.css",
  "./css/catalog.css",
  "./css/sankey.css",
  "./css/screens/ajustes.css",
  "./css/screens/metas.css",
  "./css/screens/movimientos.css",
  "./css/screens/onboarding.css",
  "./css/screens/patrimonio.css",
  "./css/screens/presupuesto.css",
  "./css/screens/stats.css",
  "./js/utils.js",
  "./js/store.js",
  "./js/ui.js",
  "./js/catalog.js",
  "./js/sankey.js",
  "./js/screens/onboarding.js",
  "./js/screens/patrimonio.js",
  "./js/screens/metas.js",
  "./js/screens/movimientos.js",
  "./js/screens/presupuesto.js",
  "./js/screens/stats.js",
  "./js/screens/ajustes.js",
  "./js/pwa.js",
  "./js/app.js",
  "./assets/logos/duolingo.svg",
  "./assets/logos/hbomax.svg",
  "./assets/logos/icloud.svg",
  "./assets/logos/netflix.svg",
  "./assets/logos/primevideo.svg",
  "./assets/logos/spotify.svg",
  "./assets/logos/strava.svg",
  "./assets/logos/xbox.svg",
  "./assets/logos/youtube.svg",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/icon-maskable-512.png",
  "./assets/icons/apple-touch-icon-180.png",
  "./assets/icons/favicon-32.png"
];

self.addEventListener("install", function (event) {
  // No se llama a skipWaiting aquí: la versión nueva espera a que el usuario pulse "Actualizar" (mensaje SKIP_WAITING).
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(SHELL.map(function (u) { return new Request(u, { cache: "reload" }); }));
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) {
        return k.indexOf("misfinanzas-") === 0 && k !== CACHE;
      }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Navegaciones: index.html desde caché; si no está, red.
  if (req.mode === "navigate") {
    event.respondWith(
      caches.match("./index.html", { cacheName: CACHE }).then(function (hit) {
        return hit || fetch(req);
      })
    );
    return;
  }

  // Resto: cache-first (solo lo precacheado), con red como respaldo.
  event.respondWith(
    caches.match(req, { cacheName: CACHE, ignoreSearch: true }).then(function (hit) {
      return hit || fetch(req);
    })
  );
});
