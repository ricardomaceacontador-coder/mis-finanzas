window.App = window.App || {};
App.screens = App.screens || {};

/*
 * Pantalla Ajustes (#/ajustes). Contrato: docs/ESPEC.md, "Configuración y temas (v1.2)".
 * Asume (con protección si faltan): App.store.settings/setSetting/exportData/importData/wipeAll,
 * App.back, App.navigate, App.render, App.NAME, App.VERSION.
 * Los borradores (nombre, salario, día) viven en variables del módulo para sobrevivir a un re-render.
 */
(function () {
  var U = App.utils;
  var UI = App.ui;
  var h = U.h;

  var ACCENTS = [
    { id: "navy", label: "Corporativo", color: "#003366" },
    { id: "sea", label: "Verde mar", color: "#2E8B57" },
    { id: "gold", label: "Dorado", color: "#8B6D3A" },
    { id: "green", label: "Verde", color: "#2E7D4F" },
    { id: "blue", label: "Azul", color: "#0B5CAB" },
    { id: "purple", label: "Morado", color: "#6E59C9" },
    { id: "terracotta", label: "Terracota", color: "#B5543A" }
  ];
  var THEMES = [
    { id: "light", label: "Día", thumb: ["l", "l"] },
    { id: "dark", label: "Noche", thumb: ["d", "d"] },
    { id: "system", label: "Igual que el teléfono", thumb: ["l", "d"] },
    { id: "schedule", label: "Por horario", thumb: ["l", "d"], clock: true }
  ];
  var DEFAULTS = {
    theme: "light", scheduleFrom: "19:00", scheduleTo: "06:00", accent: "navy",
    fontScale: 1, cardStyle: "themed", hideAmountsOnStart: false
  };

  // Borradores (sobreviven a re-renders)
  var nameDraft = null;                // string | null
  var salDraft = null;                 // { amount, day } | null
  var fileInput = null;

  function S() { return App.store; }

  /* ---------- Helpers ---------- */

  function settings() {
    var s = null;
    try {
      if (typeof S().settings === "function") s = S().settings();
      else s = S().get().settings;
    } catch (e) { s = null; }
    return Object.assign({}, DEFAULTS, s || {});
  }

  function setSetting(key, value) {
    if (typeof S().setSetting === "function") { S().setSetting(key, value); return; }
    S().update(function (st) { st.settings = Object.assign({}, DEFAULTS, st.settings || {}); st.settings[key] = value; });
  }

  function toast(t) { try { UI.toast(t); } catch (e) { /* sin toast */ } }

  function rerender() { if (typeof App.render === "function") App.render(); }

  function goBack() {
    if (typeof App.back === "function") App.back();
    else if (typeof App.navigate === "function") App.navigate("movimientos");
  }

  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  function todayStr() {
    var d = new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  function ic(name, size) { return UI.icon(name, size || 18); }

  /* ---------- Bloques de construcción ---------- */

  function section(title) { return h("div", { class: "aj-section" }, title); }

  function iconBox(name, cls) { return h("span", { class: "aj-ico" + (cls ? " " + cls : ""), html: ic(name, 18) }); }

  /** Fila tocable: icono, etiqueta (+ sub), valor y chevron. */
  function navRow(opts) {
    return h("button", { class: "aj-row", type: "button", onclick: opts.onClick },
      opts.icon ? iconBox(opts.icon, opts.iconClass) : null,
      h("span", { class: "aj-label" + (opts.danger ? " aj-danger" : "") }, opts.label,
        opts.sub ? h("small", {}, opts.sub) : null),
      opts.value ? h("span", { class: "aj-value" }, opts.value) : null,
      opts.noChevron ? null : h("span", { class: "aj-chev", html: ic("chevron", 16) })
    );
  }

  function segmented(options, current, onPick) {
    var box = h("div", { class: "aj-seg", role: "radiogroup" });
    options.forEach(function (o) {
      box.appendChild(h("button", {
        type: "button", class: o.value === current ? "on" : "", role: "radio",
        "aria-checked": o.value === current ? "true" : "false",
        onclick: function () { if (o.value !== current) onPick(o.value); }
      }, o.label));
    });
    return box;
  }

  /* ---------- 1. Perfil ---------- */

  function buildProfile() {
    var st = S().get();
    var input = h("input", {
      class: "aj-input", type: "text", maxlength: "40", autocomplete: "off", placeholder: "Tu nombre",
      "aria-label": "Nombre", value: nameDraft != null ? nameDraft : ((st.profile && st.profile.name) || "")
    });
    input.addEventListener("input", function () { nameDraft = input.value; });
    function commit() {
      if (nameDraft == null) return;
      var v = nameDraft.trim();
      nameDraft = null;
      S().update(function (s) { s.profile.name = v; });
    }
    input.addEventListener("change", commit);
    input.addEventListener("blur", commit);
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); input.blur(); } });
    return h("div", { class: "aj-card" },
      h("div", { class: "aj-block" }, h("div", { class: "aj-block-label" }, "Nombre"), input)
    );
  }

  /* ---------- 2. Diseño ---------- */

  function thumb(t) {
    var el = h("span", { class: "aj-thumb", "aria-hidden": "true" },
      h("i", { class: t.thumb[0] }), h("i", { class: t.thumb[1] }));
    if (t.clock) el.appendChild(h("span", { class: "clk" }));
    return el;
  }

  function buildDesign() {
    var set = settings();
    var card = h("div", { class: "aj-card" });

    // Tema
    card.appendChild(h("div", { class: "aj-sub" }, "Tema"));
    THEMES.forEach(function (t) {
      var on = set.theme === t.id;
      card.appendChild(h("button", {
        type: "button", class: "aj-theme" + (on ? " on" : ""), role: "radio", "aria-checked": on ? "true" : "false",
        onclick: function () { if (!on) setSetting("theme", t.id); }
      }, thumb(t), h("span", { class: "aj-label" }, t.label),
        h("span", { class: "aj-tcheck", html: ic("check", 14) })));
    });
    if (set.theme === "schedule") {
      var from = h("input", { class: "aj-input sm", type: "time", value: set.scheduleFrom || "19:00", "aria-label": "Desde" });
      var to = h("input", { class: "aj-input sm", type: "time", value: set.scheduleTo || "06:00", "aria-label": "Hasta" });
      from.addEventListener("change", function () { if (from.value) setSetting("scheduleFrom", from.value); });
      to.addEventListener("change", function () { if (to.value) setSetting("scheduleTo", to.value); });
      card.appendChild(h("div", { class: "aj-note", style: "padding-bottom:6px" }, "Modo noche entre estas horas:"));
      card.appendChild(h("div", { class: "aj-times" },
        h("label", {}, "Desde", from), h("label", {}, "Hasta", to)));
    }

    // Acento
    var accents = h("div", { class: "aj-accents", role: "radiogroup", "aria-label": "Color de acento" });
    ACCENTS.forEach(function (a) {
      var on = set.accent === a.id;
      accents.appendChild(h("button", {
        type: "button", class: "aj-acc" + (on ? " on" : ""), style: "background:" + a.color,
        role: "radio", "aria-checked": on ? "true" : "false", "aria-label": a.label,
        onclick: function () { if (!on) setSetting("accent", a.id); },
        html: on ? ic("check", 18) : ""
      }));
    });
    card.appendChild(h("div", { class: "aj-block", style: "border-top:1px solid var(--line)" },
      h("div", { class: "aj-block-label" }, "Color de acento"), accents));

    // Tamaño de letra
    var fs = Number(set.fontScale) || 1;
    card.appendChild(h("div", { class: "aj-block", style: "border-top:1px solid var(--line)" },
      h("div", { class: "aj-block-label" }, "Tamaño de letra"),
      segmented([{ value: 1, label: "Normal" }, { value: 1.12, label: "Grande" }, { value: 1.25, label: "Muy grande" }],
        fs, function (v) { setSetting("fontScale", v); })));

    // Estilo de tarjetas
    card.appendChild(h("div", { class: "aj-block", style: "border-top:1px solid var(--line)" },
      h("div", { class: "aj-block-label" }, "Tarjetas de cuenta"),
      segmented([{ value: "themed", label: "Por banco" }, { value: "simple", label: "Simple" }],
        set.cardStyle === "simple" ? "simple" : "themed", function (v) { setSetting("cardStyle", v); })));
    return card;
  }

  /* ---------- 3. Ingresos y presupuesto ---------- */

  function findSalary() {
    var list = S().get().recurring || [];
    var i;
    for (i = 0; i < list.length; i++) if (list[i].type === "income" && list[i].name === "Salario") return list[i];
    for (i = 0; i < list.length; i++) if (list[i].type === "income" && list[i].categoryId === "salario") return list[i];
    return null;
  }

  function saveSalary() {
    var rec = findSalary();
    var amount = salDraft ? salDraft.amount : (rec && rec.active !== false ? rec.amount : 0);
    var day = Math.min(31, Math.max(1, Math.round(Number(salDraft ? salDraft.day : (rec ? rec.dayOfMonth : 27))) || 27));
    amount = Math.max(0, Math.round(Number(amount) || 0));
    salDraft = null;
    if (rec) {
      if (amount > 0) S().updateRecurring(rec.id, { amount: amount, dayOfMonth: day, active: true });
      else S().updateRecurring(rec.id, { amount: 0, dayOfMonth: day, active: false });
    } else if (amount > 0) {
      S().addRecurring({
        type: "income", name: "Salario", categoryId: "salario", amount: amount,
        dayOfMonth: day, active: true, createdAt: new Date().toISOString()
      });
    }
    toast(amount > 0 ? "Salario guardado" : "Salario desactivado");
    rerender();
  }

  function buildIncome() {
    var rec = findSalary();
    var curAmount = rec && rec.active !== false ? (rec.amount || 0) : 0;
    var curDay = rec ? (rec.dayOfMonth || 27) : 27;
    var amount = salDraft ? salDraft.amount : curAmount;
    var day = salDraft ? salDraft.day : curDay;

    var money = UI.moneyInput({
      value: amount, color: "var(--text)",
      onChange: function (n) { salDraft = { amount: n, day: salDraft ? salDraft.day : curDay }; }
    });
    var dayInput = h("input", {
      class: "aj-input aj-day", type: "number", inputmode: "numeric", min: "1", max: "31",
      "aria-label": "Día de pago", value: String(day)
    });
    dayInput.addEventListener("input", function () {
      salDraft = { amount: salDraft ? salDraft.amount : curAmount, day: dayInput.value };
    });

    var card = h("div", { class: "aj-card" },
      h("div", { class: "aj-block" },
        h("div", { class: "aj-block-label" }, "Salario mensual"),
        h("div", { class: "aj-sal" }, money, h("div", {}, h("div", { class: "aj-block-label", style: "text-align:center;margin-bottom:4px" }, "Día"), dayInput)),
        h("button", { class: "btn btn-primary btn-sm aj-save", type: "button", onclick: saveSalary }, "Guardar salario"),
        h("div", { class: "aj-note", style: "padding:8px 0 0" }, "Pon 0 para desactivar el salario recurrente.")
      ),
      navRow({ icon: "calendar", label: "Presupuesto por categoría", onClick: function () { if (typeof App.navigate === "function") App.navigate("presupuesto"); } }),
      navRow({
        icon: "target", label: "Repetir registro inicial", sub: "Conserva tus datos",
        onClick: function () {
          UI.confirm("Volverás a ver el registro inicial. Tus datos se conservan.", { title: "Repetir registro inicial", okLabel: "Repetir" }).then(function (ok) {
            if (!ok) return;
            S().update(function (s) { s.profile.onboarded = false; });
            rerender();
          });
        }
      })
    );
    return card;
  }

  /* ---------- 4. Listas ---------- */

  function hiddenCount(kind) {
    var st = S().get();
    var list = (st.catalogs && st.catalogs[kind]) || [];
    var n = 0;
    list.forEach(function (it) {
      var full = S().catalogItem(kind, it.id);
      if (full && full.hidden) n++;
    });
    return n;
  }

  function buildCatalog(kind, title) {
    var box = h("div", {});
    box.appendChild(h("div", { class: "aj-sub" }, title));
    S().catalog(kind).forEach(function (it) {
      box.appendChild(h("button", {
        type: "button", class: "aj-row aj-brand",
        onclick: function () { if (App.catalog && typeof App.catalog.editSheet === "function") App.catalog.editSheet(kind, it); }
      }, UI.brandBadge(it, 36), h("span", { class: "aj-label" }, it.name),
        h("span", { class: "aj-chev", html: ic("chevron", 16) })));
    });
    box.appendChild(h("button", {
      type: "button", class: "aj-row",
      onclick: function () { if (App.catalog && typeof App.catalog.editSheet === "function") App.catalog.editSheet(kind); }
    }, iconBox("plus"), h("span", { class: "aj-label aj-link" }, "Nuevo")));
    var hid = hiddenCount(kind);
    if (hid > 0) {
      box.appendChild(h("button", {
        type: "button", class: "aj-row",
        onclick: function () { S().restoreCatalog(kind); toast("Restaurados"); }
      }, h("span", { class: "aj-label aj-link" }, "Restaurar ocultos (" + hid + ")")));
    }
    return box;
  }

  function buildLists() {
    return h("div", { class: "aj-card" },
      buildCatalog("subs", "Suscripciones"),
      h("div", { style: "border-top:1px solid var(--line)" }),
      buildCatalog("servs", "Servicios"),
      h("div", { style: "border-top:1px solid var(--line)" }),
      buildCatalog("banks", "Bancos"));
  }

  /* ---------- 5. Privacidad ---------- */

  function buildPrivacy() {
    var on = !!settings().hideAmountsOnStart;
    return h("div", { class: "aj-card" },
      h("button", {
        type: "button", class: "aj-row", role: "switch", "aria-checked": on ? "true" : "false",
        onclick: function () { setSetting("hideAmountsOnStart", !on); }
      }, iconBox("eye"), h("span", { class: "aj-label" }, "Ocultar importes al abrir"),
        h("span", { class: "aj-switch" + (on ? " on" : "") }))
    );
  }

  /* ---------- 6. Copia de seguridad ---------- */

  function exportData() {
    if (typeof S().exportData !== "function") { toast("Exportar no está disponible"); return; }
    try {
      var text = S().exportData();
      var blob = new Blob([text], { type: "application/json" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = "mis-finanzas-" + todayStr() + ".json";
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { if (a.parentNode) a.parentNode.removeChild(a); URL.revokeObjectURL(url); }, 1500);
      toast("Copia descargada");
    } catch (e) {
      console.error("[ajustes] exportar", e);
      toast("No se pudo crear la copia");
    }
  }

  function importData() {
    if (typeof S().importData !== "function") { toast("Importar no está disponible"); return; }
    if (fileInput && fileInput.parentNode) fileInput.parentNode.removeChild(fileInput);
    var input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
    fileInput = input;
    input.addEventListener("change", function () {
      var file = input.files && input.files[0];
      if (input.parentNode) input.parentNode.removeChild(input);
      if (fileInput === input) fileInput = null;
      if (!file) return;
      var reader = new FileReader();
      reader.onerror = function () { toast("No se pudo leer el archivo"); };
      reader.onload = function () {
        var text = String(reader.result || "");
        UI.confirm("Esto reemplazará tus datos actuales por los de la copia. No se puede deshacer.",
          { title: "Importar datos", okLabel: "Reemplazar", danger: true }).then(function (ok) {
          if (!ok) return;
          var res;
          try { res = S().importData(text); } catch (e) { res = { ok: false, error: String(e && e.message || e) }; }
          if (res && res.ok) { toast("Datos importados"); rerender(); }
          else toast("No se pudo importar" + (res && res.error ? ": " + res.error : ""));
        });
      };
      reader.readAsText(file);
    });
    document.body.appendChild(input);
    input.click();
  }

  function buildReports() {
    return h("div", { class: "aj-card" },
      navRow({
        icon: "download", label: "Reporte en PDF", sub: "Movimientos y totales por rango de fechas",
        onClick: function () {
          if (App.reporte && typeof App.reporte.openSheet === "function") App.reporte.openSheet();
          else toast("Disponible pronto");
        }
      })
    );
  }

  function buildBackup() {
    return h("div", { class: "aj-card" },
      navRow({ icon: "download", label: "Exportar datos", sub: "Descarga un archivo .json", onClick: exportData }),
      navRow({ icon: "upload", label: "Importar datos", sub: "Reemplaza lo que hay ahora", onClick: importData }),
      h("div", { class: "aj-note" }, "Tus datos viven solo en este teléfono. Si lo cambias o desinstalas la app, se pierden: guarda una copia de vez en cuando.")
    );
  }

  /* ---------- 7. Zona peligrosa ---------- */

  function wipeSecondStep() {
    var sh;
    var input = h("input", {
      class: "aj-input aj-wipe-input", type: "text", autocomplete: "off", autocapitalize: "characters",
      placeholder: "BORRAR", "aria-label": "Escribe BORRAR"
    });
    var okBtn = h("button", { class: "btn btn-danger disabled", type: "button" }, "Borrar todo");
    function valid() { return input.value.trim().toUpperCase() === "BORRAR"; }
    input.addEventListener("input", function () { okBtn.classList.toggle("disabled", !valid()); });
    okBtn.addEventListener("click", function () {
      if (!valid()) return;
      if (typeof S().wipeAll === "function") S().wipeAll();
      else S().reset();
      nameDraft = null; salDraft = null;
      if (sh) sh.close();
      if (typeof App.navigate === "function") App.navigate("movimientos");
      rerender();
    });
    sh = UI.sheet({
      title: "Confirmación final",
      content: h("div", {},
        h("p", { class: "confirm-text" }, "Escribe BORRAR para eliminar todos tus datos de este teléfono."),
        input,
        h("div", { class: "sheet-actions" },
          h("button", { class: "btn btn-secondary", type: "button", onclick: function () { sh.close(); } }, "Cancelar"),
          okBtn)
      )
    });
    setTimeout(function () { try { input.focus(); } catch (e) { /* sin foco */ } }, 350);
  }

  function buildDanger() {
    return h("div", { class: "aj-card" },
      h("button", {
        type: "button", class: "aj-row",
        onclick: function () {
          UI.confirm("Se borrarán todas tus cuentas, movimientos, metas y ajustes. Esta acción no se puede deshacer.",
            { title: "Borrar todos los datos", okLabel: "Continuar", danger: true }).then(function (ok) {
            if (ok) setTimeout(wipeSecondStep, 320);
          });
        }
      }, iconBox("trash", "red"), h("span", { class: "aj-label aj-danger" }, "Borrar todos los datos"))
    );
  }

  /* ---------- App en tu teléfono (PWA) ---------- */

  // Menú de tres puntos vertical (no existe en App.ui)
  var VDOTS = '<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M12 5h.01M12 12h.01M12 19h.01"/></svg>';

  var pwaSubscribed = false;           // una sola suscripción para toda la vida del módulo
  var pwaUnsub = null;

  /** Llama a App.pwa[name] solo si existe (contrato en paralelo, o file://). */
  function pwa(name, fallback) {
    try {
      if (App.pwa && typeof App.pwa[name] === "function") return App.pwa[name]();
    } catch (e) { console.warn("[ajustes] pwa." + name, e); }
    return fallback;
  }

  function isStandalone() { return pwa("isStandalone", false) === true; }

  function detectPlatform() {
    var p = pwa("platform", null);
    if (p === "android" || p === "ios" || p === "other") return p;
    var ua = (navigator.userAgent || "");
    if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
    if (/Android/i.test(ua)) return "android";
    return "other";
  }

  function isLocalFile() { return window.location && window.location.protocol === "file:"; }

  function subscribePwa() {
    if (pwaSubscribed) return;
    if (!(App.pwa && typeof App.pwa.onChange === "function")) return;
    pwaSubscribed = true;
    try {
      var r = App.pwa.onChange(function () {
        // Solo refresca si la pantalla Ajustes está visible; así no hace falta desuscribir al salir
        if (document.querySelector(".aj-pwa")) rerender();
      });
      if (typeof r === "function") pwaUnsub = r;
    } catch (e) { pwaSubscribed = false; console.warn("[ajustes] pwa.onChange", e); }
  }

  var HOWTO = {
    ios: {
      title: "iPhone (Safari)",
      steps: [
        { icon: "search", text: "Abre esta página en Safari (no en otra app)." },
        { icon: "upload", text: "Toca el botón Compartir, el cuadrado con la flecha hacia arriba." },
        { icon: "plus", text: "Desliza y elige «Añadir a pantalla de inicio»." },
        { icon: "check", text: "Toca «Añadir». Verás el icono de la app en tu pantalla." }
      ]
    },
    android: {
      title: "Android (Chrome)",
      steps: [
        { icon: "search", text: "Abre esta página en Chrome." },
        { svg: VDOTS, text: "Toca el menú ⋮ (los tres puntos, arriba a la derecha)." },
        { icon: "download", text: "Elige «Instalar app» o «Añadir a pantalla de inicio»." },
        { icon: "check", text: "Confirma con «Instalar». Verás el icono de la app en tu pantalla." }
      ]
    }
  };

  function stepList(guide) {
    var box = h("div", { class: "aj-guide" }, h("div", { class: "aj-guide-title" }, guide.title));
    var ol = h("div", { class: "aj-steps" });
    guide.steps.forEach(function (s, i) {
      ol.appendChild(h("div", { class: "aj-step" },
        h("span", { class: "aj-step-n" }, String(i + 1)),
        h("span", { class: "aj-ico", html: s.svg || ic(s.icon, 18) }),
        h("span", { class: "aj-step-text" }, s.text)));
    });
    box.appendChild(ol);
    return box;
  }

  function openHowTo() {
    var plat = detectPlatform();
    var order = plat === "android" ? ["android", "ios"] : ["ios", "android"];
    var content = h("div", { class: "aj-howto" });
    if (isLocalFile()) {
      content.appendChild(h("div", { class: "aj-warn" },
        h("span", { class: "aj-ico", html: ic("info", 18) }),
        h("span", {}, "Abriste esta página como archivo local. Para instalarla en el teléfono hay que abrirla desde una dirección web (https). " +
          "Los datos de una copia no se pasan solos: usa Exportar datos en esta copia e Importar datos en la nueva.")));
    }
    content.appendChild(h("p", { class: "aj-howto-intro" }, "Instálala para abrirla como una app, a pantalla completa y sin barra del navegador."));
    order.forEach(function (k, i) {
      var g = stepList(HOWTO[k]);
      if (i === 0 && (plat === "ios" || plat === "android")) g.firstChild.appendChild(h("span", { class: "aj-tag" }, "Tu teléfono"));
      content.appendChild(g);
    });
    UI.sheet({ title: "Cómo instalarla", content: content });
  }

  function doInstall() {
    var p;
    try { p = App.pwa.promptInstall(); } catch (e) { p = null; }
    if (!p || typeof p.then !== "function") { openHowTo(); return; }
    p.then(function (res) {
      if (res === "accepted") toast("Instalando la app…");
      else if (res === "dismissed") toast("Instalación cancelada");
      else { toast("Tu navegador no ofrece el aviso: sigue los pasos"); openHowTo(); }
    }, function () { toast("No se pudo instalar"); openHowTo(); });
  }

  function buildPwa() {
    subscribePwa();
    var card = h("div", { class: "aj-card aj-pwa" });
    if (isStandalone()) {
      card.appendChild(h("div", { class: "aj-row aj-static" },
        iconBox("check", "green"),
        h("span", { class: "aj-label" }, "La app está instalada en este teléfono")));
    } else if (pwa("canInstall", false) === true) {
      card.appendChild(h("div", { class: "aj-block" },
        h("button", { class: "btn btn-primary", type: "button", onclick: doInstall }, "Instalar app"),
        h("div", { class: "aj-note", style: "padding:10px 0 0" }, "Ábrela como una app, a pantalla completa y sin barra del navegador.")));
    } else {
      card.appendChild(navRow({
        icon: "download", label: "Cómo instalarla",
        sub: isLocalFile() ? "Hace falta abrirla desde una dirección web" : "Pasos para tu teléfono",
        onClick: openHowTo
      }));
    }
    if (pwa("updateAvailable", false) === true) {
      card.appendChild(h("div", { class: "aj-block" },
        h("button", {
          class: "btn btn-primary", type: "button",
          onclick: function () {
            try { if (App.pwa && typeof App.pwa.applyUpdate === "function") App.pwa.applyUpdate(); }
            catch (e) { console.error("[ajustes] applyUpdate", e); toast("No se pudo actualizar"); }
          }
        }, "Actualizar a la nueva versión")));
    }
    return card;
  }

  /* ---------- Avisos de pagos ---------- */

  var DAY_OPTS = [
    { value: 0, label: "Mismo día" }, { value: 1, label: "1" }, { value: 2, label: "2" },
    { value: 3, label: "3" }, { value: 5, label: "5" }, { value: 7, label: "7" }
  ];
  var NOTE_ANDROID = "Android revisa los avisos aproximadamente una vez al día; la notificación llega cerca de la hora elegida, no exacta, y puede retrasarse si el teléfono ahorra batería. Al abrir la app siempre verás los pagos próximos.";
  var NOTE_OPEN = "En este dispositivo los avisos llegan cuando abres la app.";
  var NOTE_WEB = "Las notificaciones requieren abrir la app desde su dirección web e instalarla.";
  var NOTE_DENIED = "Permiso de notificaciones bloqueado: actívalo en los ajustes del navegador/teléfono";

  var avStatus = null;                 // último status() conocido
  var avBlocked = false;               // enable() devolvió "denegado"
  var avNoBg = false;                  // enable() devolvió "sin-segundo-plano"
  var avBusy = false;                  // enable()/test() en curso

  function avOk(name) { return !!(App.avisos && typeof App.avisos[name] === "function"); }

  function avCall(name, fallback) {
    try { if (avOk(name)) return App.avisos[name](); } catch (e) { console.warn("[ajustes] avisos." + name, e); }
    return fallback;
  }

  function refreshAvStatus() {
    if (!avOk("status")) return;
    var p;
    try { p = Promise.resolve(App.avisos.status()); } catch (e) { return; }
    p.then(function (st) {
      var a = JSON.stringify(st || null), b = JSON.stringify(avStatus);
      if (a === b) return;
      avStatus = st || null;
      if (document.querySelector(".aj-av")) rerender();
    }, function () { /* sin estado */ });
  }

  function avEnable() {
    if (!avOk("enable")) { toast("Los avisos no están disponibles"); return Promise.resolve({ ok: false, reason: "no-disponible" }); }
    avBusy = true;
    var p;
    try { p = Promise.resolve(App.avisos.enable()); } catch (e) { p = Promise.resolve({ ok: false, reason: "error" }); }
    return p.then(function (res) { return res || { ok: false, reason: "error" }; },
      function () { return { ok: false, reason: "error" }; }).then(function (res) { avBusy = false; return res; });
  }

  function avApply(res) {
    var reason = res && res.reason;
    avBlocked = reason === "denegado";
    avNoBg = reason === "sin-segundo-plano";
    if (res && res.ok) { setSetting("notifyEnabled", true); toast("Avisos activados"); }
    else if (avNoBg) { setSetting("notifyEnabled", true); toast("Avisos activados"); }
    else { setSetting("notifyEnabled", false); if (!avBlocked) toast("No se pudieron activar los avisos"); }
    refreshAvStatus();
    rerender();
  }

  function avToggle(on) {
    if (avBusy) return;
    if (!on) {
      avBlocked = false; avNoBg = false;
      try { if (avOk("disable")) { var r = App.avisos.disable(); if (r && typeof r.then === "function") r.then(null, function () {}); } }
      catch (e) { console.warn("[ajustes] avisos.disable", e); }
      setSetting("notifyEnabled", false);
      rerender();
      return;
    }
    avEnable().then(avApply);
    rerender();
  }

  function avTest() {
    if (avBusy) return;
    var run = function () {
      try { if (avOk("test")) { var r = App.avisos.test(); if (r && typeof r.then === "function") r.then(null, function () {}); } else toast("Los avisos no están disponibles"); }
      catch (e) { console.warn("[ajustes] avisos.test", e); toast("No se pudo enviar la prueba"); }
    };
    if (avCall("permission", "unsupported") === "granted") { run(); return; }
    avEnable().then(function (res) {
      if (res && (res.ok || res.reason === "sin-segundo-plano")) { avBlocked = false; run(); rerender(); }
      else { avBlocked = res && res.reason === "denegado"; rerender(); }
    });
    rerender();
  }

  function whenText(n) {
    if (n <= 0) return "hoy";
    if (n === 1) return "mañana";
    return "en " + n + " días";
  }

  function avNotes() {
    var sup = avCall("supported", null) || {};
    var plat = sup.platform || detectPlatform();
    var notes = [];
    if (avBlocked || avCall("permission", "default") === "denied") notes.push(NOTE_DENIED);
    if (isLocalFile() || !avOk("supported") || sup.notifications === false) notes.push(NOTE_WEB);
    else if (plat === "ios" || sup.periodic === false || avNoBg) notes.push(NOTE_OPEN);
    else notes.push(NOTE_ANDROID);
    return notes;
  }

  function buildAvisos() {
    subscribePwa();
    refreshAvStatus();
    var set = settings();
    var on = set.notifyEnabled === true;
    var days = Number(set.notifyDaysBefore);
    if (isNaN(days)) days = 1;
    var time = /^\d{2}:\d{2}$/.test(set.notifyTime || "") ? set.notifyTime : "09:00";
    var denied = avBlocked || avCall("permission", "default") === "denied";
    var off = !on;

    var card = h("div", { class: "aj-card aj-av" });

    card.appendChild(h("button", {
      type: "button", class: "aj-row", role: "switch", "aria-checked": on ? "true" : "false",
      disabled: avBusy ? "disabled" : false,
      onclick: function () { avToggle(!on); }
    }, iconBox("calendar"), h("span", { class: "aj-label" }, "Avisarme de pagos próximos"),
      h("span", { class: "aj-switch" + (on ? " on" : "") })));

    if (denied) card.appendChild(h("div", { class: "aj-note aj-av-warn", role: "status" }, NOTE_DENIED));

    var body = h("div", { class: "aj-av-body" + (off ? " aj-off" : ""), "aria-disabled": off ? "true" : "false" });

    // Días antes
    var seg = segmented(DAY_OPTS, days, function (v) { setSetting("notifyDaysBefore", v); });
    Array.prototype.forEach.call(seg.children, function (b, i) {
      b.disabled = off;
      b.setAttribute("aria-label", DAY_OPTS[i].value === 0 ? "El mismo día" : DAY_OPTS[i].label + (DAY_OPTS[i].value === 1 ? " día antes" : " días antes"));
    });
    body.appendChild(h("div", { class: "aj-block" },
      h("div", { class: "aj-block-label" }, "Cuántos días antes"), seg));

    // Hora
    var timeInput = h("input", { class: "aj-input sm aj-av-time", type: "time", value: time, "aria-label": "Hora del aviso", disabled: off ? "disabled" : false });
    timeInput.addEventListener("change", function () { if (timeInput.value) setSetting("notifyTime", timeInput.value); });
    body.appendChild(h("div", { class: "aj-block aj-av-timerow" },
      h("div", { class: "aj-block-label", style: "margin:0;flex:1" }, "Hora del aviso"), timeInput));

    // Vista previa
    var list = avCall("upcoming", []);
    if (!Array.isArray(list)) list = [];
    var prev = h("div", { class: "aj-block" }, h("div", { class: "aj-block-label" }, "Próximos avisos"));
    if (!list.length) prev.appendChild(h("div", { class: "aj-av-empty" }, "No hay pagos dentro de este plazo"));
    list.slice(0, 4).forEach(function (it) {
      prev.appendChild(h("div", { class: "aj-av-item" },
        h("span", { class: "aj-av-name" }, it.name || "Pago"),
        h("span", { class: "aj-av-amt" }, U.money(Number(it.amount) || 0)),
        h("span", { class: "aj-av-when" }, whenText(Number(it.daysLeft) || 0))));
    });
    body.appendChild(prev);

    // Probar
    body.appendChild(h("div", { class: "aj-block" },
      h("button", { class: "btn btn-secondary", type: "button", disabled: off || avBusy ? "disabled" : false, onclick: avTest }, "Probar notificación")));

    card.appendChild(body);
    avNotes().forEach(function (t) { if (t !== NOTE_DENIED) card.appendChild(h("div", { class: "aj-note" }, t)); });
    return card;
  }

  /* ---------- 8. Acerca de ---------- */

  function buildAbout() {
    return h("div", { class: "aj-card" },
      h("div", { class: "aj-about" },
        h("b", {}, App.NAME || "Mis Finanzas"),
        h("span", {}, "Versión " + (App.VERSION || "1.2.0")),
        h("span", {}, "Modo: " + (isStandalone() ? "Instalada" : "En el navegador")),
        h("span", {}, "Tus datos se guardan solo en este dispositivo.")
      )
    );
  }

  /* ---------- Render ---------- */

  App.screens.ajustes = {
    render: function (root) {
      root.appendChild(h("div", { class: "aj-head" },
        h("button", { class: "icon-btn", type: "button", "aria-label": "Atrás", html: ic("back", 20), onclick: goBack }),
        h("h1", { class: "aj-title" }, "Configuración")
      ));
      // Sin instalar, "App en tu teléfono" va arriba (es lo más accionable); ya instalada, baja tras "Diseño".
      var installed = isStandalone();
      if (!installed) {
        root.appendChild(section("App en tu teléfono"));
        root.appendChild(buildPwa());
      }
      root.appendChild(section("Perfil"));
      root.appendChild(buildProfile());
      root.appendChild(section("Diseño"));
      root.appendChild(buildDesign());
      root.appendChild(section("Avisos de pagos"));
      root.appendChild(buildAvisos());
      if (installed) {
        root.appendChild(section("App en tu teléfono"));
        root.appendChild(buildPwa());
      }
      root.appendChild(section("Ingresos y presupuesto"));
      root.appendChild(buildIncome());
      root.appendChild(section("Listas"));
      root.appendChild(buildLists());
      root.appendChild(section("Privacidad"));
      root.appendChild(buildPrivacy());
      root.appendChild(section("Reportes"));
      root.appendChild(buildReports());
      root.appendChild(section("Copia de seguridad"));
      root.appendChild(buildBackup());
      root.appendChild(section("Zona peligrosa"));
      root.appendChild(buildDanger());
      root.appendChild(section("Acerca de"));
      root.appendChild(buildAbout());
    }
  };
})();
