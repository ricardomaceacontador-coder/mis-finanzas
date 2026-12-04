/* Service worker de Mis Finanzas: precache del app shell y funcionamiento sin conexión.
 * Al publicar una versión nueva, cambia VERSION aquí y App.VERSION en js/app.js (deben coincidir). */
var VERSION = "1.7.0";
var CACHE = "misfinanzas-v" + VERSION;
var AVISOS_CACHE = "misfinanzas-avisos"; // snapshot del plan de avisos (lo escribe js/avisos.js)

/* Rutas relativas a este archivo (la raíz de la app). TODAS deben existir: un 404 hace fallar la instalación. */
var SHELL = [
  "./index.html",
  "./manifest.webmanifest",
  "./css/base.css",
  "./css/catalog.css",
  "./css/sankey.css",
  "./css/reporte.css",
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
  "./js/pdf.js",
  "./js/reporte.js",
  "./js/sankey.js",
  "./js/screens/onboarding.js",
  "./js/screens/patrimonio.js",
  "./js/screens/metas.js",
  "./js/screens/movimientos.js",
  "./js/screens/presupuesto.js",
  "./js/screens/stats.js",
  "./js/screens/ajustes.js",
  "./js/pwa.js",
  "./js/avisos.js",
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
        return k.indexOf("misfinanzas-") === 0 && k !== CACHE && k !== AVISOS_CACHE; // el plan de avisos sobrevive a las actualizaciones
      }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

/* ---------- Avisos de pagos próximos (periodic background sync, mejor esfuerzo) ---------- */

function avisosUrl() { return new URL("./__avisos.json", self.location.href).href; }

function avisosPad(n) { return (n < 10 ? "0" : "") + n; }

function avisosDateStr(d) { return d.getFullYear() + "-" + avisosPad(d.getMonth() + 1) + "-" + avisosPad(d.getDate()); }

function avisosDays(dateStr, todayStr) {
  var a = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr), b = /^(\d{4})-(\d{2})-(\d{2})/.exec(todayStr);
  if (!a || !b) return NaN;
  return Math.round((Date.UTC(+a[1], +a[2] - 1, +a[3]) - Date.UTC(+b[1], +b[2] - 1, +b[3])) / 86400000);
}

function avisosMoney(n) {
  return "CO$" + String(Math.round(Math.abs(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function avisosWhen(left) {
  if (left < 0) return left === -1 ? "Venció ayer" : "Venció hace " + (-left) + " días";
  if (left === 0) return "Vence hoy";
  if (left === 1) return "Vence mañana";
  return "Vence en " + left + " días";
}

function avisosRead() {
  return caches.open(AVISOS_CACHE).then(function (c) { return c.match(avisosUrl()); })
    .then(function (r) { return r ? r.json() : null; }).catch(function () { return null; });
}

function avisosCheck() {
  return avisosRead().then(function (snap) {
    if (!snap || !snap.enabled || !Array.isArray(snap.payments)) return;
    var now = new Date();
    var hhmm = avisosPad(now.getHours()) + ":" + avisosPad(now.getMinutes());
    if (hhmm < String(snap.time || "09:00")) return;
    var today = avisosDateStr(now);
    var notified = snap.notified && typeof snap.notified === "object" ? snap.notified : {};
    var daysBefore = Math.max(0, Math.min(7, Number(snap.daysBefore) || 0));
    var list = [];
    snap.payments.forEach(function (p) {
      var left = avisosDays(p.date, today);
      if (isNaN(left) || left > daysBefore || left < -31 || notified[p.id] === today) return;
      list.push({ id: p.id, name: p.name, amount: p.amount, left: left });
    });
    if (!list.length) return;
    // Marca primero como avisados (relee el snapshot para no pisar lo que haya escrito la app)
    return avisosRead().then(function (fresh) {
      var snap2 = fresh || snap;
      snap2.notified = snap2.notified && typeof snap2.notified === "object" ? snap2.notified : {};
      list.forEach(function (p) { snap2.notified[p.id] = today; });
      return caches.open(AVISOS_CACHE).then(function (c) {
        return c.put(avisosUrl(), new Response(JSON.stringify(snap2), { headers: { "Content-Type": "application/json" } }));
      });
    }).then(function () {
      var base = { icon: "./assets/icons/icon-192.png", badge: "./assets/icons/icon-192.png", lang: "es", data: { url: "./index.html#/movimientos" } };
      if (list.length > 2) {
        var names = list.slice(0, 3).map(function (p) { return p.name; }).join(", ") + (list.length > 3 ? "…" : "");
        return self.registration.showNotification(list.length + " pagos próximos: " + names, Object.assign({ body: "Toca para revisarlos", tag: "avisos-pagos-grupo" }, base));
      }
      return Promise.all(list.map(function (p) {
        return self.registration.showNotification("Pago próximo: " + p.name + " — " + avisosMoney(p.amount),
          Object.assign({ body: avisosWhen(p.left), tag: p.id }, base));
      }));
    });
  }).catch(function (e) { /* mejor esfuerzo */ });
}

self.addEventListener("periodicsync", function (event) {
  if (event.tag === "avisos-pagos") event.waitUntil(avisosCheck());
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var url = (event.notification.data && event.notification.data.url) || "./index.html#/movimientos";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (wins) {
      for (var i = 0; i < wins.length; i++) {
        if (wins[i].focus) return wins[i].focus();
      }
      return self.clients.openWindow(url);
    })
  );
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
