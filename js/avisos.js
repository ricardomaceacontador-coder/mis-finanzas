window.App = window.App || {};

/*
 * App.avisos: avisos de pagos próximos ("mejor esfuerzo, sin servidor").
 *
 *   supported() -> { notifications, periodic, platform: "android"|"ios"|"other" }
 *   permission() -> "granted" | "denied" | "default" | "unsupported"
 *   enable() -> Promise<{ ok, reason }>   pide permiso, notifyEnabled=true, registra periodic sync.
 *        ok:false reason "denegado" (denegado o diálogo cerrado) | "no-soportado".
 *        ok:true  reason "sin-segundo-plano" (no hay periodic sync: solo avisa con la app abierta) | null.
 *   disable() -> Promise<{ ok:true }>     notifyEnabled=false y desregistra el periodic sync.
 *   upcoming(daysBefore?) -> [{ id, name, amount, date, daysLeft }]   (daysLeft < 0 = vencido)
 *   status() -> Promise<{ enabled, permission, periodicRegistered: bool|null }>   (ASÍNCRONO)
 *   test() -> Promise<{ ok, reason }>     notificación de prueba (reason "permiso" | "no-soportado" | "error")
 *   check() -> Promise<number>            comprobación en primer plano; devuelve cuántos avisos mostró.
 *   syncPlan() -> Promise<bool>           escribe el snapshot para el service worker (se llama solo).
 *   snapshot() -> objeto                  el snapshot que se escribiría (útil para pruebas).
 *
 * Plan para el service worker: el SW no lee localStorage, así que se guarda un snapshot JSON en
 * Cache Storage (cache "misfinanzas-avisos", clave "./__avisos.json"):
 *   { enabled, time, daysBefore, payments: [{ id, name, amount, date }], notified: { id: "YYYY-MM-DD" }, updatedAt }
 * `notified[id]` = fecha (local) en que se avisó ese pago. La app lo mezcla con su registro local
 * (localStorage "misfinanzas.avisos") al leer y al escribir; el SW añade ahí los ids que avisa.
 * Limitación: lectura-modificación-escritura sin bloqueo (si app y SW escriben a la vez podría repetirse un aviso).
 * Sin Notification / service worker / https (p. ej. file://) todo degrada sin errores.
 */
App.avisos = (function () {
  var U = App.utils;
  var TAG = "avisos-pagos";
  var CACHE_NAME = "misfinanzas-avisos";
  var REG_KEY = "misfinanzas.avisos";
  var PLAN_DAYS = 40;
  var KEEP_DAYS = 45;
  var ICON = "assets/icons/icon-192.png";
  var OPEN_URL = "./index.html#/movimientos";
  var checking = false;
  var syncTimer = null;

  function S() { return App.store; }

  /* ---------- Utilidades de fecha ---------- */

  function parseDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s));
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
  }
  function dayDiff(a, b) { return Math.round((parseDate(a) - parseDate(b)) / 86400000); }
  function addDays(dateStr, n) {
    var t = new Date(parseDate(dateStr) + n * 86400000);
    return t.getUTCFullYear() + "-" + U.pad(t.getUTCMonth() + 1) + "-" + U.pad(t.getUTCDate());
  }
  function hhmm(d) { return U.pad(d.getHours()) + ":" + U.pad(d.getMinutes()); }

  /* ---------- Soporte ---------- */

  function platform() {
    try { if (App.pwa && App.pwa.platform) return App.pwa.platform(); } catch (e) { /* ignora */ }
    var ua = (navigator.userAgent || "");
    if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
    return /Android/i.test(ua) ? "android" : "other";
  }

  function supported() {
    var periodic = false;
    try { periodic = typeof ServiceWorkerRegistration !== "undefined" && "periodicSync" in ServiceWorkerRegistration.prototype; } catch (e) { periodic = false; }
    return { notifications: typeof window !== "undefined" && "Notification" in window, periodic: periodic, platform: platform() };
  }

  function permission() {
    if (!("Notification" in window)) return "unsupported";
    return Notification.permission || "default";
  }

  function swPossible() {
    return "serviceWorker" in navigator && /^https?:$/.test(location.protocol);
  }

  /** Registro del SW listo, o null si no hay (file://, sin soporte, o no llega a tiempo). */
  function getReg(timeoutMs) {
    if (!swPossible()) return Promise.resolve(null);
    return Promise.race([
      navigator.serviceWorker.ready,
      new Promise(function (res) { setTimeout(function () { res(null); }, timeoutMs || 4000); })
    ]).then(function (r) { return r || null; }, function () { return null; });
  }

  /* ---------- Pagos próximos ---------- */

  /** Gastos recurrentes activos sin confirmar: vencidos del mes actual + los que vencen hasta hoy+daysAhead. */
  function collect(daysAhead, months) {
    var now = new Date();
    var today = U.today();
    var limit = addDays(today, daysAhead);
    var out = [];
    for (var i = 0; i < months; i++) {
      var d = new Date(now.getFullYear(), now.getMonth() + i, 1);
      S().recurringForMonth(d.getFullYear(), d.getMonth()).forEach(function (x) {
        var r = x.recurring;
        if (r.type !== "expense" || x.status === "confirmed") return;
        if (x.date > limit) return;
        out.push({
          id: r.id + "@" + x.date,
          name: r.name,
          amount: r.amount || 0,
          date: x.date,
          daysLeft: dayDiff(x.date, today)
        });
      });
    }
    out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.name < b.name ? -1 : a.name > b.name ? 1 : 0); });
    return out;
  }

  function upcoming(daysBefore) {
    var n = typeof daysBefore === "number" && daysBefore >= 0 ? Math.floor(daysBefore) : S().settings().notifyDaysBefore;
    return collect(n, 2);
  }

  /* ---------- Registro de avisados (localStorage) ---------- */

  function loadReg() {
    try {
      var o = JSON.parse(localStorage.getItem(REG_KEY) || "{}");
      return o && typeof o === "object" && !Array.isArray(o) ? o : {};
    } catch (e) { return {}; }
  }
  function saveReg(reg) {
    var min = addDays(U.today(), -KEEP_DAYS);
    Object.keys(reg).forEach(function (k) { if (typeof reg[k] !== "string" || reg[k] < min) delete reg[k]; });
    try { localStorage.setItem(REG_KEY, JSON.stringify(reg)); } catch (e) { /* sin almacenamiento */ }
  }
  /** Mezcla en reg los avisados del snapshot (gana la fecha más reciente). */
  function mergeNotified(reg, snap) {
    if (!snap || !snap.notified || typeof snap.notified !== "object") return reg;
    Object.keys(snap.notified).forEach(function (k) {
      var v = snap.notified[k];
      if (typeof v === "string" && (!reg[k] || v > reg[k])) reg[k] = v;
    });
    return reg;
  }

  /* ---------- Snapshot para el service worker (Cache Storage) ---------- */

  function cacheOk() { return typeof caches !== "undefined" && caches && typeof caches.open === "function"; }
  function snapUrl() { return new URL("__avisos.json", document.baseURI).href; }

  function readSnapshot() {
    if (!cacheOk()) return Promise.resolve(null);
    try {
      return caches.open(CACHE_NAME).then(function (c) { return c.match(snapUrl()); })
        .then(function (r) { return r ? r.json() : null; })
        .catch(function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }

  function writeSnapshot(obj) {
    if (!cacheOk()) return Promise.resolve(false);
    try {
      return caches.open(CACHE_NAME).then(function (c) {
        return c.put(snapUrl(), new Response(JSON.stringify(obj), { headers: { "Content-Type": "application/json" } }));
      }).then(function () { return true; }, function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }

  function snapshot(reg) {
    var st = S().settings();
    return {
      enabled: !!st.notifyEnabled,
      time: st.notifyTime,
      daysBefore: st.notifyDaysBefore,
      payments: collect(PLAN_DAYS, 3).map(function (p) { return { id: p.id, name: p.name, amount: p.amount, date: p.date }; }),
      notified: reg || loadReg(),
      updatedAt: new Date().toISOString()
    };
  }

  function syncPlan() {
    if (!cacheOk()) return Promise.resolve(false);
    return readSnapshot().then(function (snap) {
      var reg = mergeNotified(loadReg(), snap);
      saveReg(reg);
      return writeSnapshot(snapshot(reg));
    });
  }

  function scheduleSync() {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () { try { syncPlan(); } catch (e) { /* ignora */ } }, 400);
  }

  /* ---------- Notificaciones ---------- */

  function whenText(daysLeft) {
    if (daysLeft < 0) return daysLeft === -1 ? "Venció ayer" : "Venció hace " + (-daysLeft) + " días";
    if (daysLeft === 0) return "Vence hoy";
    if (daysLeft === 1) return "Vence mañana";
    return "Vence en " + daysLeft + " días";
  }

  function show(title, opts) {
    opts = opts || {};
    opts.icon = opts.icon || ICON;
    opts.badge = opts.badge || ICON;
    opts.lang = "es";
    opts.data = opts.data || { url: OPEN_URL };
    return getReg(1500).then(function (reg) {
      if (reg && reg.showNotification) return reg.showNotification(title, opts);
      new Notification(title, opts);
    });
  }

  function notifyPayment(p) {
    return show("Pago próximo: " + p.name + " — " + U.money(p.amount), { body: whenText(p.daysLeft), tag: p.id });
  }

  function check() {
    var st = S().settings();
    if (checking || !st.notifyEnabled || permission() !== "granted") return Promise.resolve(0);
    if (hhmm(new Date()) < st.notifyTime) return Promise.resolve(0);
    checking = true;
    return readSnapshot().then(function (snap) {
      var reg = mergeNotified(loadReg(), snap);
      var today = U.today();
      var pend = upcoming().filter(function (p) { return reg[p.id] !== today; });
      if (!pend.length) { saveReg(reg); return 0; }
      pend.forEach(function (p) { reg[p.id] = today; });
      saveReg(reg);
      return Promise.all(pend.map(function (p) { return notifyPayment(p).catch(function () { /* ignora */ }); })).then(function () {
        syncPlan();
        return pend.length;
      });
    }).then(function (n) { checking = false; return n; }, function () { checking = false; return 0; });
  }

  function test() {
    var sup = supported();
    if (!sup.notifications) return Promise.resolve({ ok: false, reason: "no-soportado" });
    if (permission() !== "granted") return Promise.resolve({ ok: false, reason: "permiso" });
    return show("Mis Finanzas — así se verán tus avisos", { body: "Pago próximo: Netflix — " + U.money(32900) + " · Vence mañana", tag: "avisos-prueba" })
      .then(function () { return { ok: true, reason: null }; }, function () { return { ok: false, reason: "error" }; });
  }

  /* ---------- Activar / desactivar ---------- */

  function requestPermission() {
    return new Promise(function (resolve) {
      try {
        var r = Notification.requestPermission(function (p) { resolve(p); }); // Safari antiguo: callback
        if (r && typeof r.then === "function") r.then(resolve, function () { resolve("denied"); });
      } catch (e) { resolve("denied"); }
    });
  }

  function registerPeriodic() {
    if (!supported().periodic) return Promise.resolve(false);
    return getReg(4000).then(function (reg) {
      if (!reg || !reg.periodicSync) return false;
      return reg.periodicSync.register(TAG, { minInterval: 12 * 60 * 60 * 1000 }).then(function () { return true; }, function () { return false; });
    }).catch(function () { return false; });
  }

  function unregisterPeriodic() {
    if (!supported().periodic) return Promise.resolve(false);
    return getReg(2000).then(function (reg) {
      if (!reg || !reg.periodicSync) return false;
      return reg.periodicSync.unregister(TAG).then(function () { return true; }, function () { return false; });
    }).catch(function () { return false; });
  }

  function enable() {
    if (!supported().notifications) return Promise.resolve({ ok: false, reason: "no-soportado" });
    var p = permission() === "granted" ? Promise.resolve("granted") : (permission() === "denied" ? Promise.resolve("denied") : requestPermission());
    return p.then(function (perm) {
      if (perm !== "granted") return { ok: false, reason: "denegado" };
      S().setSetting("notifyEnabled", true);
      return registerPeriodic().then(function (okBg) {
        return syncPlan().then(function () { return { ok: true, reason: okBg ? null : "sin-segundo-plano" }; });
      });
    });
  }

  function disable() {
    S().setSetting("notifyEnabled", false);
    return unregisterPeriodic().then(function () { return syncPlan(); }).then(function () { return { ok: true }; });
  }

  function status() {
    var base = { enabled: !!S().settings().notifyEnabled, permission: permission(), periodicRegistered: null };
    if (!supported().periodic) return Promise.resolve(base);
    return getReg(1500).then(function (reg) {
      if (!reg || !reg.periodicSync || !reg.periodicSync.getTags) return base;
      return reg.periodicSync.getTags().then(function (tags) {
        base.periodicRegistered = tags.indexOf(TAG) >= 0;
        return base;
      }, function () { return base; });
    }).catch(function () { return base; });
  }

  /* ---------- Arranque ---------- */

  function init() {
    try { S().subscribe(scheduleSync); } catch (e) { /* ignora */ }
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) { check(); }
    });
    setTimeout(function () { syncPlan(); check(); }, 0);
  }

  // En la página de pruebas (App.STORAGE_KEY definido) no se toca Cache Storage ni se programa nada.
  if (!App.STORAGE_KEY) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
    else init();
  }

  return {
    supported: supported,
    permission: permission,
    enable: enable,
    disable: disable,
    upcoming: upcoming,
    status: status,
    test: test,
    check: check,
    syncPlan: syncPlan,
    snapshot: snapshot
  };
})();
