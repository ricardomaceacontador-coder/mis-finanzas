window.App = window.App || {};

/*
 * App.pwa: instalación y actualización de la PWA.
 *   isStandalone() -> bool            ¿se ejecuta como app instalada?
 *   canInstall() -> bool              ¿hay un beforeinstallprompt guardado (Android/Chrome)?
 *   promptInstall() -> Promise<"accepted"|"dismissed"|"unavailable">
 *   platform() -> "android" | "ios" | "other"
 *   onChange(fn)                      fn() cuando cambia canInstall / instalada / updateAvailable
 *   updateAvailable() -> bool         hay una versión nueva esperando
 *   applyUpdate()                     activa la versión nueva y recarga
 * Sin service worker (file://, navegador sin soporte) todo sigue funcionando; solo no hay instalación/actualización.
 */
App.pwa = (function () {
  var deferredPrompt = null;
  var installed = false;
  var waitingWorker = null;
  var reloading = false;
  var listeners = [];

  function notify() {
    listeners.slice().forEach(function (fn) {
      try { fn(); } catch (e) { console.error("[pwa] error en listener", e); }
    });
  }

  function isStandalone() {
    try {
      if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) return true;
    } catch (e) { /* sin matchMedia */ }
    return window.navigator.standalone === true;
  }

  function platform() {
    var ua = (navigator.userAgent || "");
    var iPadOS = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
    if (/iPhone|iPad|iPod/.test(ua) || iPadOS) return "ios";
    if (/Android/i.test(ua)) return "android";
    return "other";
  }

  function canInstall() { return !!deferredPrompt && !installed; }

  function promptInstall() {
    if (!deferredPrompt) return Promise.resolve("unavailable");
    var ev = deferredPrompt;
    deferredPrompt = null; // el evento solo se puede usar una vez
    try {
      ev.prompt();
      return Promise.resolve(ev.userChoice).then(function (choice) {
        notify();
        return choice && choice.outcome === "accepted" ? "accepted" : "dismissed";
      }, function () { notify(); return "dismissed"; });
    } catch (e) {
      notify();
      return Promise.resolve("unavailable");
    }
  }

  function onChange(fn) { if (typeof fn === "function") listeners.push(fn); }

  function updateAvailable() { return !!waitingWorker; }

  function applyUpdate() {
    if (!waitingWorker) return;
    try { waitingWorker.postMessage({ type: "SKIP_WAITING" }); } catch (e) { /* ignora */ }
    // Respaldo: si el cambio de controlador no llega, recarga igualmente
    setTimeout(function () { if (!reloading) { reloading = true; location.reload(); } }, 3000);
  }

  function setWaiting(worker) {
    if (!worker || waitingWorker === worker) return;
    waitingWorker = worker;
    notify();
    try {
      if (App.ui && App.ui.toast) App.ui.toast("Nueva versión disponible: actualiza desde Ajustes");
    } catch (e) { /* sin toast */ }
  }

  function register() {
    if (!("serviceWorker" in navigator)) return;
    if (!/^https?:$/.test(location.protocol)) return; // file:// no admite service workers
    var hadController = !!navigator.serviceWorker.controller;

    navigator.serviceWorker.addEventListener("controllerchange", function () {
      // La primera instalación también reclama el control: solo se recarga si era una actualización
      if (!hadController || reloading) { hadController = true; return; }
      reloading = true;
      location.reload();
    });

    navigator.serviceWorker.register("sw.js").then(function (reg) {
      if (reg.waiting && navigator.serviceWorker.controller) setWaiting(reg.waiting);
      reg.addEventListener("updatefound", function () {
        var nw = reg.installing;
        if (!nw) return;
        nw.addEventListener("statechange", function () {
          if (nw.state === "installed" && navigator.serviceWorker.controller) setWaiting(nw);
        });
      });
      // Busca versión nueva al volver a la app
      document.addEventListener("visibilitychange", function () {
        if (!document.hidden) { try { reg.update(); } catch (e) { /* offline */ } }
      });
    }).catch(function (e) {
      console.warn("[pwa] no se pudo registrar el service worker", e);
    });
  }

  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    deferredPrompt = e;
    notify();
  });
  window.addEventListener("appinstalled", function () {
    installed = true;
    deferredPrompt = null;
    notify();
  });

  // Pide almacenamiento persistente (evita que el navegador borre los datos); sin avisar si falla
  try {
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().catch(function () { /* ignora */ });
    }
  } catch (e) { /* ignora */ }

  try { register(); } catch (e) { console.warn("[pwa] registro omitido", e); }

  return {
    isStandalone: isStandalone,
    canInstall: canInstall,
    promptInstall: promptInstall,
    platform: platform,
    onChange: onChange,
    updateAvailable: updateAvailable,
    applyUpdate: applyUpdate
  };
})();
