window.App = window.App || {};

/*
 * App.ui: componentes reutilizables.
 * - icon() devuelve un string SVG.
 * - ring, progress, catBadge, accountBadge, brandBadge devuelven un ELEMENTO DOM cuyo toString()
 *   devuelve su HTML, así sirven tanto en h(...) como dentro de plantillas `${...}`.
 * - sheet, moneyInput, emptyState devuelven elementos/objetos con comportamiento (no usar en plantillas de texto).
 */
App.ui = (function () {
  var U = App.utils;
  var h = U.h;

  /* ---------- Iconos (trazo, 24x24, dibujados a mano) ---------- */

  var ICONS = {
    "diamond": '<path d="M6 3h12l4 6-10 12L2 9z"/><path d="M2 9h20M9 3L7 9l5 12M15 3l2 6-5 12"/>',
    "target": '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    "swap": '<path d="M3 8h17M16 4l4 4-4 4"/><path d="M21 16H4M8 12l-4 4 4 4"/>',
    "calendar": '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    "bars": '<path d="M5 20v-9M12 20V4M19 20v-6"/>',
    "plus": '<path d="M12 5v14M5 12h14"/>',
    "back": '<path d="M15 5l-7 7 7 7"/>',
    "close": '<path d="M6 6l12 12M18 6L6 18"/>',
    "search": '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    "filter": '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',
    "cash": '<rect x="2" y="6" width="20" height="12" rx="2.5"/><circle cx="12" cy="12" r="3"/><path d="M6 12h.01M18 12h.01"/>',
    "home": '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    "bolt": '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>',
    "tv": '<rect x="3" y="5" width="18" height="12" rx="2.5"/><path d="M8 21h8M12 17v4"/>',
    "car": '<path d="M3 17v-5l2-6h14l2 6v5z"/><path d="M3 12h18"/><circle cx="7.5" cy="17" r="1.6"/><circle cx="16.5" cy="17" r="1.6"/>',
    "cart": '<path d="M3 4h3l2.5 11h10L21 7H7"/><circle cx="9.5" cy="19.5" r="1.3"/><circle cx="17.5" cy="19.5" r="1.3"/>',
    "fork": '<path d="M4 3v5a3 3 0 0 0 6 0V3M7 11v10"/><path d="M17 3c-2 2-3 5-3 8h3v10"/>',
    "bank": '<path d="M3 9l9-6 9 6"/><path d="M5 9v9M10 9v9M14 9v9M19 9v9M3 21h18"/>',
    "eye": '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    "check": '<path d="M5 12.5l4.5 4.5L19 7"/>',
    "alert": '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.01"/>',
    "arrow-up-right": '<path d="M7 17L17 7M8 7h9v9"/>',
    "arrow-down-right": '<path d="M7 7l10 10M17 8v9H8"/>',
    "trend": '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
    "trash": '<path d="M4 7h16M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
    "edit": '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>',
    "camera": '<path d="M4 8h3l2-3h6l2 3h3v12H4z"/><circle cx="12" cy="13" r="3.5"/>',
    // Extras usados por las categorías por defecto y la interfaz
    "star": '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    "heart": '<path d="M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z"/>',
    "dots": '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
    "handshake": '<path d="M2 11l4-4 4 1 3-1 5 2 4 3-4 4"/><path d="M6 7L2 11l5 5 2 1 2 2 2-1 1 1 2-1"/><path d="M10 8l4 4-2 2"/>',
    "chevron":'<path d="M9 5l7 7-7 7"/>',
    // v1.2: ajustes y temas
    "gear": '<circle cx="12" cy="12" r="3"/><path d="M12 2.8l1.5 2.4 2.8-.6.9 2.7 2.7.9-.6 2.8 2.4 1.5-2.4 1.5.6 2.8-2.7.9-.9 2.7-2.8-.6L12 21.2l-1.5-2.4-2.8.6-.9-2.7-2.7-.9.6-2.8L2.3 12l2.4-1.5-.6-2.8 2.7-.9.9-2.7 2.8.6z"/>',
    "sun": '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>',
    "moon": '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>',
    "download": '<path d="M12 4v11M7 11l5 5 5-5"/><path d="M5 20h14"/>',
    "upload": '<path d="M12 16V5M7 9l5-5 5 5"/><path d="M5 20h14"/>',
    "user": '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
    "palette": '<path d="M12 3a9 9 0 1 0 0 18c1.3 0 2-.9 2-1.8 0-1.2-1-1.4-1-2.5 0-1 .8-1.7 1.9-1.7H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3z"/><path d="M7.5 11h.01M10 7.5h.01M14.5 7.5h.01" stroke-width="3"/>',
    "shield": '<path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="M9 12l2.2 2.2L15.5 10"/>',
    "info": '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/>',
    "list": '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />',
    "refresh": '<path d="M20 11a8 8 0 0 0-14-4.5L4 9M4 4v5h5"/><path d="M4 13a8 8 0 0 0 14 4.5L20 15M20 20v-5h-5"/>',
    "wallet":'<path d="M3 7a2 2 0 0 1 2-2h13v4"/><path d="M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2z"/><path d="M16 14.5h.01" stroke-width="3"/>'
  };

  /** icon(name, size=24) -> string SVG en línea. Nombre desconocido: círculo vacío. */
  function icon(name, size) {
    size = size || 24;
    var inner = ICONS[name] || '<circle cx="12" cy="12" r="8"/>';
    return '<svg class="ic" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      inner + '</svg>';
  }

  /** Hace que un elemento se pueda interpolar en plantillas de texto. */
  function stringable(el) {
    el.toString = function () { return el.outerHTML; };
    return el;
  }

  /* ---------- Hoja inferior ---------- */

  var openSheets = 0;

  function fill(target, content) {
    target.innerHTML = "";
    if (content == null || content === false) return;
    if (typeof content === "string") target.innerHTML = content; // HTML ya escapado por quien llama
    else if (Array.isArray(content)) content.forEach(function (c) { if (c != null && c !== false) target.appendChild(c.nodeType ? c : document.createTextNode(String(c))); });
    else if (content.nodeType) target.appendChild(content);
  }

  /**
   * sheet({ title, content, onClose }) -> { close, body, setContent, setTitle }
   * content: string HTML (escapado), nodo DOM o array de nodos.
   */
  function sheet(opts) {
    opts = opts || {};
    var closed = false;

    var titleEl = h("h2", { class: "sheet-title" }, opts.title || "");
    var body = h("div", { class: "sheet-body" });
    var closeBtn = h("button", { class: "icon-btn", type: "button", "aria-label": "Cerrar", html: icon("close", 20) });
    var panel = h("div", { class: "sheet", role: "dialog", "aria-modal": "true" },
      h("div", { class: "sheet-handle" }),
      h("div", { class: "sheet-head" }, titleEl, closeBtn),
      body
    );
    var backdrop = h("div", { class: "sheet-backdrop" });
    var layer = h("div", { class: "sheet-layer" }, backdrop, panel);

    function onKey(e) {
      // Escape cierra solo la hoja que está encima
      if (e.key === "Escape" && layer.parentNode && layer.parentNode.lastElementChild === layer) close();
    }

    function close() {
      if (closed) return;
      closed = true;
      document.removeEventListener("keydown", onKey);
      layer.classList.remove("open");
      openSheets = Math.max(0, openSheets - 1);
      if (!openSheets) document.body.classList.remove("no-scroll");
      setTimeout(function () { if (layer.parentNode) layer.parentNode.removeChild(layer); }, 280);
      if (typeof opts.onClose === "function") {
        try { opts.onClose(); } catch (e) { console.error(e); }
      }
    }

    backdrop.addEventListener("click", close);
    closeBtn.addEventListener("click", close);
    document.addEventListener("keydown", onKey);

    fill(body, opts.content);
    document.body.appendChild(layer);
    openSheets++;
    document.body.classList.add("no-scroll");
    // Doble rAF para que la transición de entrada se dispare
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { layer.classList.add("open"); });
    });

    return {
      close: close,
      body: body,
      setContent: function (c) { fill(body, c); },
      setTitle: function (t) { titleEl.textContent = t || ""; }
    };
  }

  /**
   * confirm(texto, [{ title, okLabel, cancelLabel, danger }]) -> Promise<boolean>
   * Cerrar la hoja sin elegir equivale a false.
   */
  function confirmDialog(text, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var decided = false;
      var s;
      function done(v) {
        if (decided) return;
        decided = true;
        resolve(v);
        if (s) s.close();
      }
      var content = h("div", {},
        h("p", { class: "confirm-text" }, text),
        h("div", { class: "sheet-actions" },
          h("button", { class: "btn btn-secondary", type: "button", onclick: function () { done(false); } }, opts.cancelLabel || "Cancelar"),
          h("button", { class: "btn " + (opts.danger ? "btn-danger" : "btn-primary"), type: "button", onclick: function () { done(true); } }, opts.okLabel || "Aceptar")
        )
      );
      s = sheet({
        title: opts.title || "",
        content: content,
        onClose: function () { if (!decided) { decided = true; resolve(false); } }
      });
    });
  }

  /* ---------- Toast ---------- */

  var toastEl = null;
  var toastTimer = null;

  function toast(text) {
    if (toastEl && toastEl.parentNode) toastEl.parentNode.removeChild(toastEl);
    clearTimeout(toastTimer);
    var sheetOpen = !!document.querySelector(".sheet-layer");
    var el = h("div", { class: "toast" + (sheetOpen ? " top" : ""), role: "status" }, text);
    toastEl = el;
    document.body.appendChild(el);
    requestAnimationFrame(function () { el.classList.add("show"); });
    toastTimer = setTimeout(function () {
      el.classList.remove("show");
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 250);
    }, 2400);
  }

  /* ---------- Input de dinero ---------- */

  /**
   * moneyInput({ value, color, onChange }) -> elemento .money-input con
   * { getValue(), setValue(n), input } (propiedades añadidas al elemento).
   * Formatea mientras se escribe ("CO$ 250.000"); onChange(entero) en cada cambio.
   */
  function moneyInput(opts) {
    opts = opts || {};
    var input = h("input", {
      class: "money-input-field", type: "text", inputmode: "numeric",
      autocomplete: "off", placeholder: "CO$ 0", "aria-label": "Importe"
    });
    if (opts.color) input.style.color = opts.color;

    function fmt(n) {
      return n > 0 ? "CO$ " + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".") : "";
    }

    var value = Math.max(0, Math.round(Number(opts.value) || 0));
    input.value = fmt(value);

    input.addEventListener("input", function () {
      var n = U.parseMoney(input.value);
      while (n > 999999999999) n = Math.floor(n / 10); // tope de 12 dígitos
      value = n;
      input.value = fmt(n);
      try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) { /* sin selección */ }
      if (typeof opts.onChange === "function") opts.onChange(n);
    });

    var wrap = h("div", { class: "money-input" }, input);
    wrap.input = input;
    wrap.getValue = function () { return value; };
    wrap.setValue = function (n) {
      value = Math.max(0, Math.round(Number(n) || 0));
      input.value = fmt(value);
    };
    return wrap;
  }

  /* ---------- Anillo ---------- */

  /**
   * ring({ size=200, stroke=18, segments:[{value,color}], total, centerHtml })
   * total por defecto = suma de valores. Si la suma supera total, el anillo se recorta a una vuelta.
   * centerHtml: string HTML (escapado) o nodo.
   */
  function ring(opts) {
    opts = opts || {};
    var size = opts.size || 200;
    var stroke = opts.stroke || 18;
    var segs = opts.segments || [];
    var sum = segs.reduce(function (a, s) { return a + Math.max(0, s.value || 0); }, 0);
    var total = opts.total > 0 ? opts.total : sum;
    var r = (size - stroke) / 2;
    var c = size / 2;
    var circ = 2 * Math.PI * r;

    var svg = '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true">' +
      '<circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="var(--line)" stroke-width="' + stroke + '"/>' +
      '<g transform="rotate(-90 ' + c + ' ' + c + ')">';
    var acc = 0;
    segs.forEach(function (s) {
      var v = Math.max(0, s.value || 0);
      if (!v || !total) return;
      var len = Math.min(v / total * circ, circ - acc);
      if (len <= 0) return;
      svg += '<circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="' + U.esc(s.color || "var(--gold)") +
        '" stroke-width="' + stroke + '" stroke-dasharray="' + len.toFixed(2) + ' ' + (circ - len).toFixed(2) +
        '" stroke-dashoffset="' + (-acc).toFixed(2) + '"/>';
      acc += len;
    });
    svg += '</g></svg>';

    var center = h("div", { class: "ring-center" });
    fill(center, opts.centerHtml);
    var el = h("div", { class: "ring", style: "width:" + size + "px;height:" + size + "px", html: svg }, center);
    return stringable(el);
  }

  /* ---------- Barra de progreso ---------- */

  /** progress(pct 0-100, color?) -> barra. Color por defecto: dorado. */
  function progress(pct, color) {
    pct = Math.max(0, Math.min(100, Number(pct) || 0));
    var bar = h("div", { class: "progress-bar", style: "width:" + pct + "%" + (color ? ";background:" + color : "") });
    return stringable(h("div", { class: "progress", role: "progressbar", "aria-valuenow": Math.round(pct), "aria-valuemin": 0, "aria-valuemax": 100 }, bar));
  }

  /* ---------- Insignias ---------- */

  /** Círculo de color con el icono de la categoría. */
  function catBadge(category, size) {
    size = size || 40;
    var c = category || { icon: "dots", color: "#8F8579" };
    var el = h("span", {
      class: "badge",
      style: "width:" + size + "px;height:" + size + "px;background:" + (c.color || "#8F8579"),
      html: icon(c.icon || "dots", Math.round(size * 0.5))
    });
    return stringable(el);
  }

  /** Círculo de color con las iniciales de la cuenta (sin logos de marcas). */
  function accountBadge(account, size) {
    size = size || 40;
    var a = account || { name: "?", color: "#8F8579" };
    var el = h("span", {
      class: "badge badge-text",
      style: "width:" + size + "px;height:" + size + "px;background:" + (a.color || "#8F8579") + ";font-size:" + Math.round(size * 0.38) + "px"
    }, U.initials(a.name));
    return stringable(el);
  }

  /* ---------- Logos de catálogo (servicios y bancos) ---------- */

  /** true si el color hex es claro (para poner texto oscuro encima). */
  function isLightColor(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "").trim());
    if (!m) {
      var m3 = /^#?([0-9a-f]{3})$/i.exec(String(hex || "").trim());
      if (!m3) return false;
      m = [null, m3[1].replace(/(.)/g, "$1$1")];
    }
    var n = parseInt(m[1], 16);
    var lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
    return lum > 0.6;
  }

  /**
   * brandBadge(item, size=40) -> círculo (toString() = HTML).
   * item: { name, color, logo, logoKind } de un catálogo.
   *  - "mono": <img src> blanco (filter) sobre el color de la marca (negro si el color es muy claro).
   *  - "image": imagen del usuario recortada en círculo a sangre (object-fit: cover).
   *  - si no hay logo, o la imagen falla al cargar: iniciales (texto oscuro si el color es claro).
   */
  function brandBadge(item, size) {
    size = size || 40;
    var it = item || { name: "?", color: "#8F8579" };
    var color = it.color || "#8F8579";
    var light = isLightColor(color);
    var el = h("span", {
      class: "badge brand-badge",
      style: "width:" + size + "px;height:" + size + "px;background:" + color
    });

    function showInitials() {
      el.innerHTML = "";
      el.classList.add("badge-text");
      el.style.fontSize = Math.round(size * 0.38) + "px";
      el.style.color = light ? "#1E1712" : "#fff";
      el.appendChild(document.createTextNode(U.initials(it.name)));
    }

    if (it.logo && (it.logoKind === "mono" || it.logoKind === "image")) {
      var mono = it.logoKind === "mono";
      var img = h("img", {
        class: mono ? "brand-logo-mono" : "brand-logo-img",
        src: it.logo, alt: "", draggable: "false"
      });
      if (mono) {
        var s = Math.round(size * 0.56);
        img.style.width = s + "px";
        img.style.height = s + "px";
        img.style.filter = light ? "brightness(0)" : "brightness(0) invert(1)";
      } else {
        img.style.width = "100%";
        img.style.height = "100%";
        img.style.objectFit = "cover";
      }
      img.addEventListener("error", showInitials);
      el.appendChild(img);
    } else {
      showInitials();
    }
    return stringable(el);
  }

  /**
   * pickImage({ maxSize=512 }) -> Promise<dataURL|null>.
   * Abre el selector de archivos (llamar desde un gesto del usuario, p. ej. un onclick),
   * reduce la imagen para que su lado mayor no pase de maxSize y la devuelve como PNG
   * (si tiene transparencia) o JPEG 0.85. Resuelve null si se cancela o falla.
   */
  function pickImage(opts) {
    var maxSize = (opts && opts.maxSize) || 512;
    return new Promise(function (resolve) {
      var settled = false;
      var input = document.createElement("input");
      input.type = "file";
      input.accept = "image/*";
      input.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";

      function finish(v) {
        if (settled) return;
        settled = true;
        window.removeEventListener("focus", onFocus);
        if (input.parentNode) input.parentNode.removeChild(input);
        resolve(v);
      }
      // Cancelar: evento "cancel" moderno, o ventana que recupera el foco sin archivo elegido
      function onFocus() {
        setTimeout(function () {
          if (!settled && !(input.files && input.files.length)) finish(null);
        }, 1200);
      }

      input.addEventListener("cancel", function () { finish(null); });
      input.addEventListener("change", function () {
        var file = input.files && input.files[0];
        if (!file) return finish(null);
        var reader = new FileReader();
        reader.onerror = function () { finish(null); };
        reader.onload = function () {
          var img = new Image();
          img.onerror = function () { finish(null); };
          img.onload = function () {
            try {
              var w = img.naturalWidth || img.width, hh = img.naturalHeight || img.height;
              if (!w || !hh) return finish(null);
              var k = Math.min(1, maxSize / Math.max(w, hh));
              var cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(hh * k));
              var cv = document.createElement("canvas");
              cv.width = cw; cv.height = ch;
              var ctx = cv.getContext("2d");
              ctx.drawImage(img, 0, 0, cw, ch);
              var data = ctx.getImageData(0, 0, cw, ch).data;
              var alpha = false;
              for (var i = 3; i < data.length; i += 4) { if (data[i] < 250) { alpha = true; break; } }
              if (!alpha) {
                // JPEG no admite transparencia: se pinta sobre blanco por si acaso
                ctx.globalCompositeOperation = "destination-over";
                ctx.fillStyle = "#fff";
                ctx.fillRect(0, 0, cw, ch);
              }
              finish(alpha ? cv.toDataURL("image/png") : cv.toDataURL("image/jpeg", 0.85));
            } catch (e) {
              console.warn("[ui] No se pudo procesar la imagen.", e);
              finish(null);
            }
          };
          img.src = reader.result;
        };
        reader.readAsDataURL(file);
      });

      document.body.appendChild(input);
      window.addEventListener("focus", onFocus);
      input.click();
    });
  }

  /* ---------- Estado vacío ---------- */

  /** emptyState({ icon, title, text, actionLabel, onAction }) -> elemento. */
  function emptyState(opts) {
    opts = opts || {};
    return h("div", { class: "empty" },
      h("div", { class: "empty-icon", html: icon(opts.icon || "diamond", 30) }),
      opts.title ? h("h3", { class: "empty-title" }, opts.title) : null,
      opts.text ? h("p", { class: "empty-text" }, opts.text) : null,
      opts.actionLabel ? h("button", {
        class: "btn btn-primary btn-inline", type: "button",
        onclick: function () { if (typeof opts.onAction === "function") opts.onAction(); }
      }, opts.actionLabel) : null
    );
  }

  return {
    icon: icon,
    sheet: sheet,
    confirm: confirmDialog,
    toast: toast,
    moneyInput: moneyInput,
    ring: ring,
    progress: progress,
    catBadge: catBadge,
    accountBadge: accountBadge,
    brandBadge: brandBadge,
    pickImage: pickImage,
    isLightColor: isLightColor,
    emptyState: emptyState
  };
})();
