window.App = window.App || {};

/* App.utils: utilidades puras (formato de dinero/fechas, DOM, escape de HTML). */
App.utils = (function () {
  var MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  var DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

  function pad(n) { return (n < 10 ? "0" : "") + n; }

  /* ---------- Dinero ---------- */

  /** 6360000 -> "CO$6.360.000"; -32900 -> "−CO$32.900" (signo menos U+2212). */
  function money(n) {
    n = Math.round(Number(n) || 0);
    var neg = n < 0;
    var s = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return (neg ? "−" : "") + "CO$" + s;
  }

  /** "CO$ 250.000" -> 250000. Ignora todo lo que no sea dígito. */
  function parseMoney(str) {
    var d = String(str == null ? "" : str).replace(/\D/g, "");
    return d ? parseInt(d, 10) : 0;
  }

  /* ---------- Ids ---------- */

  /** Id corto único (tiempo + aleatorio + contador). */
  var seq = 0;
  function uid() {
    seq = (seq + 1) % 1296;
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + seq.toString(36);
  }

  /* ---------- Fechas ("YYYY-MM-DD" siempre en hora local) ---------- */

  function toDateStr(d) {
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  /** "YYYY-MM-DD" -> Date local (a medianoche). */
  function parseDate(str) {
    var p = String(str).split("-");
    return new Date(+p[0], (+p[1] || 1) - 1, +p[2] || 1);
  }

  function today() { return toDateStr(new Date()); }

  /** "2026-11-27" -> "2026-11" */
  function ym(dateStr) { return String(dateStr).slice(0, 7); }

  /** "2026-11-27" -> "viernes, 27 nov" */
  function fmtDate(dateStr) {
    var d = parseDate(dateStr);
    return DIAS[d.getDay()] + ", " + d.getDate() + " " + MESES_CORTOS[d.getMonth()];
  }

  /** (2026, 10) -> "Nov 2026". m va de 0 a 11 (tolera desbordes: m=12 -> enero siguiente). */
  function monthName(y, m) {
    var d = new Date(y, m, 1);
    var nombre = MESES_CORTOS[d.getMonth()];
    return nombre.charAt(0).toUpperCase() + nombre.slice(1) + " " + d.getFullYear();
  }

  /** Días que tiene el mes m (0-11) del año y. */
  function daysInMonth(y, m) { return new Date(y, m + 1, 0).getDate(); }

  /** Días desde a hasta b (positivo si b es posterior). */
  function diffDays(a, b) {
    return Math.round((parseDate(b) - parseDate(a)) / 86400000);
  }

  /** Suma n días (puede ser negativo) a una fecha "YYYY-MM-DD". */
  function addDays(dateStr, n) {
    var d = parseDate(dateStr);
    d.setDate(d.getDate() + n);
    return toDateStr(d);
  }

  /* ---------- Texto ---------- */

  /** Escapa texto del usuario antes de meterlo en HTML. */
  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /** "Banco de Bogotá" -> "BB"; "Nequi" -> "NE". Máximo 2 letras, en mayúscula. */
  function initials(name) {
    var words = String(name || "").trim().split(/\s+/).filter(function (w) {
      return /[A-Za-zÁÉÍÓÚÑáéíóúñ0-9]/.test(w);
    });
    if (!words.length) return "?";
    // Ignora conectores cortos ("de", "del", "la") si hay otras palabras
    var sig = words.filter(function (w) { return !/^(de|del|la|las|el|los|y|e)$/i.test(w); });
    if (sig.length) words = sig;
    var out = words.length === 1 ? words[0].slice(0, 2) : words[0].charAt(0) + words[1].charAt(0);
    return out.toUpperCase();
  }

  /* ---------- DOM ---------- */

  function appendChildren(el, children) {
    for (var i = 0; i < children.length; i++) {
      var c = children[i];
      if (c === null || c === undefined || c === false) continue;
      if (Array.isArray(c)) appendChildren(el, c);
      else if (c.nodeType) el.appendChild(c);
      else el.appendChild(document.createTextNode(String(c)));
    }
  }

  /**
   * h(tag, attrs, ...children) -> elemento DOM.
   * attrs: class, style (string u objeto), html (innerHTML, ya escapado),
   *        onclick/oninput/... (funciones), value, data-*, aria-*, booleanos.
   *        null/undefined/false se omiten.
   * children: string/número (texto), nodos, arrays (se aplanan), null/false (se ignoran).
   * attrs es opcional: h("div", "texto") también vale.
   */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    var rest = Array.prototype.slice.call(arguments, 2);
    if (attrs != null && (typeof attrs !== "object" || attrs.nodeType || Array.isArray(attrs))) {
      rest.unshift(attrs);
      attrs = null;
    }
    if (attrs) {
      for (var k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
        var v = attrs[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === "class" || k === "className") el.className = v;
        else if (k === "style") {
          if (typeof v === "string") el.style.cssText = v;
          else for (var s in v) el.style[s] = v[s];
        }
        else if (k === "html") el.innerHTML = v;
        else if (k === "value") el.value = v;
        else if (k.slice(0, 2) === "on" && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (v === true) el.setAttribute(k, "");
        else el.setAttribute(k, v);
      }
    }
    appendChildren(el, rest);
    return el;
  }

  return {
    money: money,
    parseMoney: parseMoney,
    uid: uid,
    today: today,
    ym: ym,
    fmtDate: fmtDate,
    monthName: monthName,
    esc: esc,
    h: h,
    initials: initials,
    // Extras (no están en la especificación, pero son útiles para las pantallas)
    pad: pad,
    toDateStr: toDateStr,
    parseDate: parseDate,
    daysInMonth: daysInMonth,
    diffDays: diffDays,
    addDays: addDays
  };
})();
