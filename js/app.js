window.App = window.App || {};

/* Arranque, enrutado por hash y barra inferior. Se carga el último. */
App.NAME = "Mis Finanzas";
App.VERSION = "1.8.0"; // mantener igual que VERSION en sw.js
App.screens = App.screens || {};

/*
 * App.theme: motor de temas. Aplica en <html>:
 *   data-theme="light|dark" (resuelto), data-accent="<acento>" y --app-zoom (escala de letra, CSS zoom sobre #app).
 * Se aplica al cargar este archivo (antes del primer render) y cada vez que cambian los ajustes.
 */
App.theme = (function () {
  var S = App.store;
  var root = document.documentElement;
  var mq = null;
  try { mq = window.matchMedia("(prefers-color-scheme: dark)"); } catch (e) { mq = null; }
  var META_COLORS = { light: "#F5F5DC", dark: "#0A1626" };
  var current = null;     // "light" | "dark" actualmente aplicado
  var listeners = [];

  function minutes(hhmm) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ""));
    return m ? (+m[1]) * 60 + (+m[2]) : null;
  }

  /** ¿La hora actual está dentro de [from, to)? El rango puede cruzar la medianoche (19:00 -> 06:00). */
  function inRange(from, to, now) {
    var f = minutes(from), t = minutes(to);
    if (f === null || t === null || f === t) return false;
    var n = now.getHours() * 60 + now.getMinutes();
    return f < t ? (n >= f && n < t) : (n >= f || n < t);
  }

  /** "light" | "dark" según el ajuste `theme`. */
  function resolve() {
    var st = S.settings();
    if (st.theme === "dark") return "dark";
    if (st.theme === "system") return mq && mq.matches ? "dark" : "light";
    if (st.theme === "schedule") return inRange(st.scheduleFrom, st.scheduleTo, new Date()) ? "dark" : "light";
    return "light";
  }

  function setMeta(mode) {
    var meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "theme-color");
      document.head.appendChild(meta);
    }
    meta.setAttribute("content", META_COLORS[mode]);
  }

  function apply() {
    var st = S.settings();
    var mode = resolve();
    var changed = mode !== current;
    if (root.getAttribute("data-theme") !== mode) root.setAttribute("data-theme", mode);
    if (root.getAttribute("data-accent") !== st.accent) root.setAttribute("data-accent", st.accent);
    var z = String(st.fontScale || 1);
    if (root.style.getPropertyValue("--app-zoom") !== z) root.style.setProperty("--app-zoom", z);
    current = mode;
    setMeta(mode);
    if (changed) {
      listeners.slice().forEach(function (fn) {
        try { fn(mode); } catch (e) { console.error("[theme] error en listener", e); }
      });
    }
  }

  function isDark() { return current === "dark"; }

  /** Botón rápido: alterna día/noche y fija el tema a "light" o "dark" (sale de system/schedule). */
  function toggle() {
    S.setSetting("theme", isDark() ? "light" : "dark");
    apply();
  }

  /** fn(modoResuelto) se llama cuando cambia entre claro y oscuro (también por system/schedule). */
  function onChange(fn) { listeners.push(fn); }

  S.subscribe(apply);
  if (mq) {
    if (mq.addEventListener) mq.addEventListener("change", apply);
    else if (mq.addListener) mq.addListener(apply);
  }
  setInterval(function () { if (S.settings().theme === "schedule") apply(); }, 60000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) apply(); });
  apply();

  return { apply: apply, isDark: isDark, toggle: toggle, onChange: onChange, resolve: resolve };
})();

(function () {
  var U = App.utils;
  var UI = App.ui;
  var h = U.h;

  var DEFAULT_ROUTE = "movimientos";
  var TABS = [
    { route: "patrimonio",   label: "Patrimonio",  icon: "diamond" },
    { route: "metas",        label: "Metas",       icon: "target" },
    { route: "movimientos",  label: "Mov.",        icon: "swap" },
    { route: "presupuesto",  label: "Presupuesto", icon: "calendar" },
    { route: "stats",        label: "Stats",       icon: "bars" }
  ];

  var appEl = null;     // #app
  var viewEl = null;    // contenedor de la pantalla (.screen); es el "root" que reciben las pantallas
  var navEl = null;     // barra inferior (null en onboarding y ajustes)
  var topbarEl = null;  // barra superior #topbar (solo en "main")
  var themeBtn = null;  // #btn-theme
  var tabEls = {};      // route -> <a>
  var dotEl = null;     // punto rojo de "Mov."
  var shell = "";       // "onboarding" | "ajustes" | "main": qué estructura está montada
  var currentRoute = null;
  var settingsOrigin = null; // pestaña desde la que se abrió ajustes (para volver)
  var renderQueued = false;
  var deferTimer = null;

  /* ---------- Ruta ---------- */

  function routeFromHash() {
    var m = /^#\/([a-z]+)/.exec(location.hash || "");
    var r = m ? m[1] : "";
    if (r === "ajustes") return r;
    return TABS.some(function (t) { return t.route === r; }) ? r : DEFAULT_ROUTE;
  }

  function navigate(route) {
    var target = "#/" + route;
    if (location.hash === target) render(); else location.hash = target;
  }

  /** Vuelve a la ruta anterior (desde ajustes: la pestaña de la que venías; por defecto movimientos). */
  function back() {
    if (currentRoute === "ajustes" && settingsOrigin) {
      var from = settingsOrigin;
      history.back();
      // Si el historial no cambió la ruta (p. ej. se abrió desde otro punto), se navega directamente
      setTimeout(function () { if (currentRoute === "ajustes") navigate(from); }, 200);
    } else {
      navigate(DEFAULT_ROUTE);
    }
  }

  /* ---------- Estructura (shell) ---------- */

  function updateThemeBtn() {
    if (!themeBtn) return;
    var dark = App.theme.isDark();
    themeBtn.innerHTML = UI.icon(dark ? "sun" : "moon", 20);
    themeBtn.setAttribute("aria-label", dark ? "Cambiar a modo día" : "Cambiar a modo noche");
    themeBtn.setAttribute("title", dark ? "Modo día" : "Modo noche");
  }

  function mountShell(mode) {
    appEl.innerHTML = "";
    tabEls = {};
    dotEl = null;
    navEl = null;
    topbarEl = null;
    themeBtn = null;
    viewEl = h("main", { class: "screen" + (mode !== "main" ? " screen-full" : "") });
    appEl.appendChild(viewEl);

    if (mode === "main") {
      // Barra superior: tema (sol/luna) y ajustes (engranaje)
      themeBtn = h("button", {
        class: "topbar-btn", id: "btn-theme", type: "button",
        onclick: function () { App.theme.toggle(); }
      });
      topbarEl = h("div", { class: "topbar", id: "topbar" },
        themeBtn,
        h("button", {
          class: "topbar-btn", id: "btn-settings", type: "button",
          "aria-label": "Ajustes", title: "Ajustes",
          html: UI.icon("gear", 20),
          onclick: function () { navigate("ajustes"); }
        })
      );
      appEl.appendChild(topbarEl);
      updateThemeBtn();

      navEl = h("nav", { class: "tabbar", "aria-label": "Navegación principal" });
      TABS.forEach(function (t) {
        var a = h("a", { class: "tab", href: "#/" + t.route, "data-route": t.route },
          h("span", { class: "tab-icon", html: UI.icon(t.icon, 24) }),
          h("span", { class: "tab-label" }, t.label)
        );
        if (t.route === "movimientos") {
          dotEl = h("span", { class: "tab-dot", hidden: true });
          a.querySelector(".tab-icon").appendChild(dotEl);
        }
        tabEls[t.route] = a;
        navEl.appendChild(a);
      });
      appEl.appendChild(navEl);
    }
    shell = mode;
  }

  function refreshTabbar() {
    if (shell !== "main") return;
    Object.keys(tabEls).forEach(function (r) {
      var on = r === currentRoute;
      tabEls[r].classList.toggle("active", on);
      if (on) tabEls[r].setAttribute("aria-current", "page"); else tabEls[r].removeAttribute("aria-current");
    });
    if (dotEl) {
      var now = new Date();
      var pending = App.store.recurringForMonth(now.getFullYear(), now.getMonth()).some(function (x) { return x.status === "pending"; });
      var overdue = typeof App.store.overdueBills === "function" && App.store.overdueBills().length > 0;
      dotEl.hidden = !(pending || overdue);
    }
  }

  /* ---------- Render ---------- */

  function paintScreen(name) {
    var screen = App.screens[name];
    viewEl.setAttribute("data-screen", name);
    try {
      if (screen && typeof screen.render === "function") {
        screen.render(viewEl);
      } else {
        viewEl.appendChild(UI.emptyState({
          icon: "alert",
          title: "En construcción",
          text: "Esta pantalla estará disponible muy pronto.",
          actionLabel: name === "ajustes" ? "Volver" : null,
          onAction: back
        }));
      }
    } catch (e) {
      console.error("[app] error al pintar la pantalla " + name, e);
      viewEl.innerHTML = "";
      viewEl.appendChild(UI.emptyState({
        icon: "alert",
        title: "Algo salió mal",
        text: "No se pudo mostrar esta pantalla. Prueba con otra pestaña."
      }));
    }
  }

  /**
   * Pinta la pantalla activa. Si cambia de ruta sube al inicio;
   * si es un re-render por cambio de datos conserva el scroll.
   */
  function render(opts) {
    opts = opts || {};
    var onboarded = App.store.get().profile.onboarded;
    // Sin registro inicial no se puede estar en ajustes: al terminar el onboarding se entra a la ruta por defecto
    if (!onboarded && /^#\/ajustes/.test(location.hash || "")) {
      try { history.replaceState(null, "", "#/" + DEFAULT_ROUTE); } catch (e) { /* sin history API */ }
    }
    var route = onboarded ? routeFromHash() : "onboarding";
    var mode = !onboarded ? "onboarding" : (route === "ajustes" ? "ajustes" : "main");
    var routeChanged = route !== currentRoute || mode !== shell;

    if (route === "ajustes" && currentRoute !== "ajustes") {
      settingsOrigin = TABS.some(function (t) { return t.route === currentRoute; }) ? currentRoute : null;
    }
    if (mode !== shell) mountShell(mode);
    currentRoute = route;

    var scrollY = window.pageYOffset || document.documentElement.scrollTop || 0;
    // Mantiene la altura mientras se repinta para que el navegador no recorte el scroll
    viewEl.style.minHeight = viewEl.offsetHeight + "px";
    viewEl.innerHTML = "";
    paintScreen(route);
    viewEl.style.minHeight = "";

    window.scrollTo(0, routeChanged && !opts.keepScroll ? 0 : scrollY);
    refreshTabbar();
  }

  /** Re-render por cambios del store (agrupado en un frame). Se pospone si el usuario está escribiendo en la pantalla. */
  function scheduleRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(function () {
      renderQueued = false;
      var a = document.activeElement;
      var typing = a && viewEl && viewEl.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
      if (typing) {
        // Se vuelve a intentar al salir del campo (con margen para no comerse el clic de un botón)
        a.addEventListener("blur", function onBlur() {
          a.removeEventListener("blur", onBlur);
          clearTimeout(deferTimer);
          deferTimer = setTimeout(scheduleRender, 250);
        });
        return;
      }
      render({ keepScroll: true });
    });
  }

  /* ---------- Arranque ---------- */

  function boot() {
    appEl = document.getElementById("app");
    if (!appEl) { console.error("[app] falta el contenedor #app"); return; }
    document.title = App.NAME;
    App.store.subscribe(scheduleRender);
    App.theme.onChange(updateThemeBtn);
    window.addEventListener("hashchange", function () { render(); });
    render();
  }

  // API pública mínima
  App.navigate = navigate;
  App.back = back;
  App.render = function () { render({ keepScroll: true }); };
  App.currentRoute = function () { return currentRoute; };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
