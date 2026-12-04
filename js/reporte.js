window.App = window.App || {};

/*
 * App.reporte: reporte en PDF de los movimientos de un rango de fechas.
 *
 *   App.reporte.openSheet(opts?)   // hoja "Descargar reporte PDF"; opts opcional: { from, to } "YYYY-MM-DD"
 *   App.reporte.build(opts)        // -> Blob "application/pdf"
 *   App.reporte.download(opts)     // construye y descarga mis-finanzas_AAAA-MM-DD_a_AAAA-MM-DD.pdf -> { blob, filename } | null
 *   App.reporte.share(opts)        // Promise<boolean>: comparte el PDF con la hoja del sistema (si se puede)
 *   App.reporte.summary(opts)      // { count, income, expense, saving, lent, repaid, ... } del rango (lo usa la vista previa)
 *   App.reporte.canShare()         // true si el navegador puede compartir archivos PDF
 *   opts de build/download/share/summary: { from, to, includeLoans = true, includeTransfers = true, accountId = null }
 *   (sin from/to se usa el mes actual)
 */
App.reporte = (function () {
  var U = App.utils;
  var h = U.h;

  var MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  var NAVY = "#003366", GREEN = "#2E8B57", RED = "#B23A3A", GRAY = "#D3D3D3", BEIGE = "#F5F5DC";
  var TEXT = "#0B1320", MUTED = "#62666D";
  var REG = "Helvetica", BOLD = "Helvetica-Bold";
  var LOAN_OUT = "prestamo_out", LOAN_IN = "prestamo_in";

  function store() { return App.store; }

  /* ---------- Fechas y opciones ---------- */

  function validDate(s) {
    if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    return U.toDateStr(U.parseDate(s)) === s;
  }

  /** "2026-11-01" -> "1 nov 2026" */
  function fmtShort(s) {
    var p = String(s).split("-");
    return (+p[2]) + " " + MESES[(+p[1] || 1) - 1] + " " + p[0];
  }

  function monthRange(y, m) {
    return { from: U.toDateStr(new Date(y, m, 1)), to: U.toDateStr(new Date(y, m + 1, 0)) };
  }

  /** Rangos rápidos: month, prev, last3 (3 meses naturales hasta el fin del actual), year. */
  function presetRange(key) {
    var n = new Date(), y = n.getFullYear(), m = n.getMonth();
    if (key === "prev") return monthRange(y, m - 1);
    if (key === "last3") return { from: monthRange(y, m - 2).from, to: monthRange(y, m).to };
    if (key === "year") return { from: U.toDateStr(new Date(y, 0, 1)), to: U.toDateStr(new Date(y, 11, 31)) };
    return monthRange(y, m);
  }

  function norm(o) {
    o = o || {};
    var def = presetRange("month");
    return {
      from: validDate(o.from) ? o.from : def.from,
      to: validDate(o.to) ? o.to : def.to,
      includeLoans: o.includeLoans !== false,
      includeTransfers: o.includeTransfers !== false,
      accountId: o.accountId || null
    };
  }

  /** Texto de error o "" si el rango es válido. */
  function validate(o) {
    if (!validDate(o.from) || !validDate(o.to)) return "Elige las fechas Desde y Hasta.";
    if (o.from > o.to) return "La fecha «Desde» debe ser anterior o igual a «Hasta».";
    return "";
  }

  /* ---------- Datos ---------- */

  /** Movimientos del rango según los filtros, por fecha ascendente (a igual fecha, el orden de registro). */
  function collect(o) {
    var S = store();
    var list = [];
    S.get().transactions.forEach(function (t, i) {
      var d = String(t.date || "").slice(0, 10);
      if (d < o.from || d > o.to) return;
      if (S.isLoanCategory(t.categoryId) && !o.includeLoans) return;
      if (t.type === "transfer") {
        if (!o.includeTransfers) return;
        if (o.accountId && t.accountId !== o.accountId && t.toAccountId !== o.accountId) return;
      } else if (o.accountId && t.accountId !== o.accountId) return;
      list.push({ t: t, i: i, date: d });
    });
    list.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : a.i - b.i; });
    return list;
  }

  /** Totales del rango. Ingresos/gastos excluyen préstamos y transferencias (igual que store.monthTotals). */
  function summaryOf(o, list) {
    var S = store();
    var r = { from: o.from, to: o.to, list: list, count: list.length, income: 0, expense: 0, saving: 0, lent: 0, repaid: 0, hasLoans: false, byCat: [] };
    var map = {};
    list.forEach(function (x) {
      var t = x.t;
      if (t.type === "transfer") return;
      if (t.categoryId === LOAN_OUT) { r.lent += t.amount; r.hasLoans = true; return; }
      if (t.categoryId === LOAN_IN) { r.repaid += t.amount; r.hasLoans = true; return; }
      if (t.type === "income") r.income += t.amount;
      else if (t.type === "expense") {
        r.expense += t.amount;
        var k = t.categoryId || "otros";
        map[k] = (map[k] || 0) + t.amount;
      }
    });
    r.saving = r.income - r.expense;
    Object.keys(map).forEach(function (id) {
      var c = S.category(id);
      r.byCat.push({ id: id, name: c ? c.name : "Sin categoría", color: c ? c.color : "#8F8579", total: map[id], pct: r.expense > 0 ? map[id] / r.expense * 100 : 0 });
    });
    r.byCat.sort(function (a, b) { return b.total - a.total; });
    return r;
  }

  function summary(opts) {
    var o = norm(opts);
    if (validate(o)) return summaryOf(o, []);
    return summaryOf(o, collect(o));
  }

  function accName(id) {
    var a = store().account(id);
    return a ? a.name : "";
  }

  /* ---------- PDF ---------- */

  function fmtPct(p) { return (Math.round(p * 10) / 10).toFixed(1).replace(".", ",") + "%"; }

  function fmtNow() {
    var d = new Date();
    return fmtShort(U.toDateStr(d)) + ", " + U.pad(d.getHours()) + ":" + U.pad(d.getMinutes());
  }

  function moneySigned(sign, n) { return sign + U.money(n); }

  /** Texto y color del importe de un movimiento. */
  function amountOf(t, accountId) {
    if (t.type === "income") return { text: moneySigned("+", t.amount), color: GREEN };
    if (t.type === "expense") return { text: moneySigned("-", t.amount), color: RED };
    var sign = "";
    if (accountId) sign = t.accountId === accountId ? "-" : "+";
    return { text: moneySigned(sign, t.amount), color: MUTED };
  }

  /** Título (primera línea) de un movimiento. */
  function titleOf(t) {
    var S = store();
    if (t.type === "transfer") {
      var a = accName(t.accountId), b = accName(t.toAccountId);
      return (a || "?") + " → " + (b || "?");
    }
    if (S.isLoanCategory(t.categoryId)) return t.person ? "Préstamo · " + t.person : "Préstamo";
    var c = S.category(t.categoryId);
    return c ? c.name : "Sin categoría";
  }

  function makeDoc(o) {
    var err = validate(o);
    if (err) throw new Error(err);
    var S = store();
    var list = collect(o);
    var s = summaryOf(o, list);
    var name = App.NAME || "Mis Finanzas";
    var rangeTxt = "Del " + fmtShort(o.from) + " al " + fmtShort(o.to);

    var doc = App.pdf.create({ pageSize: "A4", title: name + " - Reporte de movimientos " + o.from + " a " + o.to });
    var W = doc.width, H = doc.height;
    var M = 40, CW = W - 2 * M, BOTTOM = H - 52;
    var y;

    function newPage() {
      doc.addPage();
      doc.text(name + " — Reporte de movimientos", M, 30, { size: 8, color: MUTED });
      doc.text(rangeTxt, W - M, 30, { size: 8, color: MUTED, align: "right" });
      doc.line(M, 36, W - M, 36, { color: GRAY, width: 0.6 });
      y = 56;
    }
    function ensure(hh) {
      if (y + hh > BOTTOM) { newPage(); return true; }
      return false;
    }
    function section(t) {
      ensure(60);
      doc.text(t, M, y + 10, { font: BOLD, size: 11, color: NAVY });
      y += 16;
      doc.line(M, y, W - M, y, { color: NAVY, width: 0.8 });
      y += 8;
    }
    function fitSize(str, font, size, maxW, min) {
      while (size > min && doc.measure(str, { font: font, size: size }) > maxW) size -= 0.5;
      return size;
    }

    /* --- Encabezado --- */
    y = M + 12;
    doc.text(name + " — Reporte de movimientos", M, y, { font: BOLD, size: 17, color: NAVY });
    var user = S.get().profile && S.get().profile.name ? String(S.get().profile.name).trim() : "";
    if (user) { y += 17; doc.text("Usuario: " + user, M, y, { size: 10, color: TEXT }); }
    y += 16;
    doc.text(rangeTxt, M, y, { font: BOLD, size: 11, color: TEXT });
    if (o.accountId) {
      y += 14;
      doc.text("Cuenta: " + (accName(o.accountId) || "(cuenta eliminada)"), M, y, { size: 10, color: TEXT });
    }
    y += 14;
    doc.text("Generado el " + fmtNow(), M, y, { size: 8.5, color: MUTED });
    y += 10;
    doc.line(M, y, W - M, y, { color: NAVY, width: 1.2 });
    y += 14;

    /* --- Resumen --- */
    var gap = 10, bw = (CW - 2 * gap) / 3, bh = 46;
    [
      ["Ingresos", s.income, GREEN],
      ["Gastos", s.expense, RED],
      ["Ahorro (ingresos − gastos)", s.saving, s.saving >= 0 ? GREEN : RED]
    ].forEach(function (b, i) {
      var bx = M + i * (bw + gap);
      doc.rect(bx, y, bw, bh, { fill: BEIGE, stroke: GRAY, lineWidth: 0.6 });
      doc.text(b[0], bx + 10, y + 15, { size: 8.5, color: MUTED });
      var v = U.money(b[1]);
      doc.text(v, bx + 10, y + 36, { font: BOLD, size: fitSize(v, BOLD, 14, bw - 20, 8), color: b[2] });
    });
    y += bh + 8;
    if (s.hasLoans) {
      y += 8;
      doc.text("Préstamos: prestado " + U.money(s.lent) + " · cobrado " + U.money(s.repaid), M, y, { size: 9.5, color: TEXT });
      y += 5;
    }
    if (o.accountId) {
      if (store().account(o.accountId)) {
        y += 8;
        doc.text("Saldo actual de la cuenta: " + U.money(S.accountBalance(o.accountId)), M, y, { size: 9.5, color: TEXT });
        y += 5;
      }
    } else if (S.get().accounts.length) {
      y += 8;
      doc.text("Saldo actual de todas las cuentas: " + U.money(S.netWorth()), M, y, { size: 9.5, color: TEXT });
      y += 5;
    }
    var notes = [];
    if (!o.includeLoans) notes.push("sin préstamos");
    if (!o.includeTransfers) notes.push("sin transferencias");
    y += 8;
    doc.text("Ingresos y gastos no incluyen préstamos ni transferencias" + (notes.length ? " · Reporte " + notes.join(" y ") : "") + ".", M, y, { size: 8, color: MUTED });
    y += 14;

    if (!s.count) {
      y += 24;
      doc.text("No hay movimientos en el rango seleccionado.", W / 2, y, { font: BOLD, size: 12, color: MUTED, align: "center" });
      y += 16;
      doc.text("Prueba con otras fechas, otra cuenta o activa préstamos y transferencias.", W / 2, y, { size: 9.5, color: MUTED, align: "center" });
    } else {
      /* --- Gastos por categoría --- */
      if (s.byCat.length) {
        section("Gastos por categoría");
        doc.rect(M, y, CW, 17, { fill: BEIGE });
        doc.text("Categoría", M + 8, y + 12, { font: BOLD, size: 8.5, color: NAVY });
        doc.text("Total", M + CW - 70, y + 12, { font: BOLD, size: 8.5, color: NAVY, align: "right" });
        doc.text("%", M + CW - 8, y + 12, { font: BOLD, size: 8.5, color: NAVY, align: "right" });
        y += 17;
        s.byCat.forEach(function (c) {
          ensure(18);
          doc.rect(M + 8, y + 5, 7, 7, { fill: c.color });
          var nm = c.name, nsz = 9;
          while (nm.length > 3 && doc.measure(nm, { size: nsz }) > CW - 130) nm = nm.slice(0, -1);
          doc.text(nm === c.name ? nm : nm + "…", M + 22, y + 12, { size: nsz, color: TEXT });
          doc.text(U.money(c.total), M + CW - 70, y + 12, { size: 9, color: TEXT, align: "right" });
          doc.text(fmtPct(c.pct), M + CW - 8, y + 12, { size: 9, color: MUTED, align: "right" });
          y += 17;
          doc.line(M, y, W - M, y, { color: GRAY, width: 0.4 });
        });
        ensure(18);
        doc.text("Total gastos", M + 22, y + 12, { font: BOLD, size: 9, color: TEXT });
        doc.text(U.money(s.expense), M + CW - 70, y + 12, { font: BOLD, size: 9, color: RED, align: "right" });
        y += 22;
      }

      /* --- Tabla de movimientos --- */
      var amtRight = M + CW - 6, amtW = 88;
      var accX = amtRight - amtW - 8 - 84, accW = 84;
      var dateX = M + 6, descX = M + 70, descW = accX - 8 - descX;

      var tableHeader = function () {
        doc.rect(M, y, CW, 18, { fill: BEIGE });
        doc.line(M, y + 18, W - M, y + 18, { color: NAVY, width: 0.8 });
        doc.text("Fecha", dateX, y + 12, { font: BOLD, size: 8.5, color: NAVY });
        doc.text("Descripción", descX, y + 12, { font: BOLD, size: 8.5, color: NAVY });
        doc.text("Cuenta", accX, y + 12, { font: BOLD, size: 8.5, color: NAVY });
        doc.text("Importe", amtRight, y + 12, { font: BOLD, size: 8.5, color: NAVY, align: "right" });
        y += 18;
      };

      section("Movimientos (" + s.count + ")");
      ensure(70);
      tableHeader();

      list.forEach(function (x) {
        var t = x.t;
        var titleLines = doc.wrap(titleOf(t), descW, { size: 9 });
        var noteLines = t.note ? doc.wrap(String(t.note).replace(/\s+/g, " ").trim(), descW, { size: 7.5 }) : [];
        if (noteLines.length > 5) {
          noteLines = noteLines.slice(0, 5);
          var last = noteLines[4];
          while (last.length > 1 && doc.measure(last + "…", { size: 7.5 }) > descW) last = last.slice(0, -1);
          noteLines[4] = last + "…";
        }
        var accTxt = t.type === "transfer" ? "—" : (accName(t.accountId) || "Sin cuenta");
        var accLines = doc.wrap(accTxt, accW, { size: 8.5 });
        var descH = titleLines.length * 11 + noteLines.length * 9.5;
        var rowH = 10 + Math.max(descH, accLines.length * 10.5, 11);

        if (y + rowH > BOTTOM) { newPage(); tableHeader(); }

        var by = y + 5 + 8;
        doc.text(fmtShort(x.date), dateX, by, { size: 8.5, color: TEXT });
        titleLines.forEach(function (ln, i) { doc.text(ln, descX, by + i * 11, { size: 9, color: TEXT }); });
        noteLines.forEach(function (ln, i) { doc.text(ln, descX, by + titleLines.length * 11 + 1 + i * 9.5, { size: 7.5, color: MUTED }); });
        accLines.forEach(function (ln, i) { doc.text(ln, accX, by + i * 10.5, { size: 8.5, color: MUTED }); });
        var am = amountOf(t, o.accountId);
        doc.text(am.text, amtRight, by, { font: BOLD, size: fitSize(am.text, BOLD, 9, amtW, 7), color: am.color, align: "right" });

        y += rowH;
        doc.line(M, y, W - M, y, { color: GRAY, width: 0.4 });
      });
    }

    /* --- Pie: Página N de M --- */
    var total = doc.pageCount();
    for (var p = 1; p <= total; p++) {
      doc.setPage(p);
      doc.line(M, H - 38, W - M, H - 38, { color: GRAY, width: 0.6 });
      doc.text(name, M, H - 24, { size: 8, color: MUTED });
      doc.text("Página " + p + " de " + total, W - M, H - 24, { size: 8, color: MUTED, align: "right" });
    }
    return doc;
  }

  /** Uint8Array del PDF (útil para pruebas). */
  function buildBytes(opts) { return makeDoc(norm(opts)).toBytes(); }

  /** Blob "application/pdf". Lanza Error si el rango no es válido. */
  function build(opts) { return makeDoc(norm(opts)).toBlob(); }

  function fileName(o) { return "mis-finanzas_" + o.from + "_a_" + o.to + ".pdf"; }

  /** Construye y descarga el PDF. Devuelve { blob, filename } o null si falló. */
  function download(opts) {
    var o = norm(opts);
    var err = validate(o);
    if (err) { App.ui.toast(err); return null; }
    var blob, filename = fileName(o);
    try { blob = build(o); }
    catch (e) {
      console.error("[reporte]", e);
      App.ui.toast("No se pudo generar el reporte");
      return null;
    }
    var url = URL.createObjectURL(blob);
    var a = h("a", { href: url, download: filename, style: "display:none" });
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      if (a.parentNode) a.parentNode.removeChild(a);
      URL.revokeObjectURL(url);
    }, 4000);
    App.ui.toast("Reporte descargado");
    return { blob: blob, filename: filename };
  }

  /* ---------- Compartir ---------- */

  function canShare() {
    try {
      if (typeof File !== "function" || typeof navigator === "undefined" || typeof navigator.canShare !== "function" || typeof navigator.share !== "function") return false;
      return navigator.canShare({ files: [new File([new Blob(["%PDF-"], { type: "application/pdf" })], "a.pdf", { type: "application/pdf" })] });
    } catch (e) { return false; }
  }

  /** Comparte el PDF con la hoja del sistema. Promise<boolean>: true si se compartió. Llamar desde un gesto del usuario. */
  function share(opts) {
    var o = norm(opts);
    var err = validate(o);
    if (err) { App.ui.toast(err); return Promise.resolve(false); }
    var file;
    try { file = new File([build(o)], fileName(o), { type: "application/pdf" }); }
    catch (e) {
      console.error("[reporte]", e);
      App.ui.toast("No se pudo generar el reporte");
      return Promise.resolve(false);
    }
    if (!canShare() || !navigator.canShare({ files: [file] })) {
      App.ui.toast("Tu dispositivo no puede compartir archivos");
      return Promise.resolve(false);
    }
    return navigator.share({ files: [file], title: (App.NAME || "Mis Finanzas") + " — Reporte" }).then(function () { return true; }, function (e) {
      if (!e || e.name !== "AbortError") App.ui.toast("No se pudo compartir el reporte");
      return false;
    });
  }

  /* ---------- Hoja ---------- */

  function openSheet(opts) {
    var S = store();
    var o0 = norm(opts);
    var st = { from: o0.from, to: o0.to, includeLoans: o0.includeLoans, includeTransfers: o0.includeTransfers, accountId: o0.accountId, forceCustom: false };
    var sheet = null;

    var presets = [["month", "Este mes"], ["prev", "Mes anterior"], ["last3", "Últimos 3 meses"], ["year", "Este año"], ["custom", "Personalizado"]];
    var chipEls = {};
    var chipsRow = h("div", { class: "chips rp-chips" });
    presets.forEach(function (p) {
      var el = h("button", { class: "chip", type: "button", onclick: function () { pick(p[0]); } }, p[1]);
      chipEls[p[0]] = el;
      chipsRow.appendChild(el);
    });

    var fromInput = h("input", { class: "input rp-date", type: "date", value: st.from, "aria-label": "Desde" });
    var toInput = h("input", { class: "input rp-date", type: "date", value: st.to, "aria-label": "Hasta" });
    function onDates() {
      st.from = fromInput.value;
      st.to = toInput.value;
      st.forceCustom = false;
      refresh();
    }
    ["input", "change"].forEach(function (ev) {
      fromInput.addEventListener(ev, onDates);
      toInput.addEventListener(ev, onDates);
    });

    var accSelect = h("select", { class: "select", "aria-label": "Cuenta" },
      h("option", { value: "" }, "Todas las cuentas"),
      S.get().accounts.map(function (a) { return h("option", { value: a.id }, a.name); })
    );
    if (st.accountId && !S.account(st.accountId)) st.accountId = null;
    accSelect.value = st.accountId || "";
    accSelect.addEventListener("change", function () { st.accountId = accSelect.value || null; refresh(); });

    function toggle(label, key) {
      var input = h("input", { class: "rp-switch", type: "checkbox", role: "switch", checked: !!st[key] });
      input.addEventListener("change", function () { st[key] = input.checked; refresh(); });
      return h("label", { class: "rp-toggle" }, h("span", { class: "rp-toggle-text" }, label), input);
    }

    var errEl = h("p", { class: "rp-error", role: "alert", hidden: true });
    var preview = h("div", { class: "card-soft rp-preview", "aria-live": "polite" });

    var dlBtn = h("button", { class: "btn btn-primary", type: "button", onclick: onDownload },
      h("span", { class: "rp-btn-ic", html: App.ui.icon("download", 20) }), "Descargar PDF");
    var shBtn = canShare() ? h("button", { class: "btn btn-secondary", type: "button", onclick: onShare }, "Compartir") : null;

    function pick(key) {
      if (key === "custom") {
        st.forceCustom = true;
        refresh();
        try { fromInput.focus(); } catch (e) { /* sin foco */ }
        return;
      }
      var r = presetRange(key);
      st.from = r.from; st.to = r.to; st.forceCustom = false;
      fromInput.value = st.from;
      toInput.value = st.to;
      refresh();
    }

    function currentPreset() {
      if (st.forceCustom) return "custom";
      for (var i = 0; i < presets.length - 1; i++) {
        var r = presetRange(presets[i][0]);
        if (r.from === st.from && r.to === st.to) return presets[i][0];
      }
      return "custom";
    }

    function row(label, value, cls) {
      return h("div", { class: "row-between rp-row" }, h("span", { class: "muted" }, label), h("span", { class: "rp-val " + (cls || "") }, value));
    }

    function refresh() {
      var active = currentPreset();
      presets.forEach(function (p) { chipEls[p[0]].classList.toggle("active", p[0] === active); });

      var err = validate(st);
      errEl.hidden = !err;
      errEl.textContent = err;
      [dlBtn, shBtn].forEach(function (b) {
        if (!b) return;
        b.disabled = !!err;
        b.classList.toggle("disabled", !!err);
      });

      preview.innerHTML = "";
      if (err) {
        preview.appendChild(h("p", { class: "muted rp-count" }, "Elige un rango de fechas válido para ver la vista previa."));
        return;
      }
      var s = summary(st);
      preview.appendChild(h("p", { class: "rp-count" }, s.count === 0 ? "Sin movimientos en este rango" : s.count + (s.count === 1 ? " movimiento" : " movimientos")));
      preview.appendChild(row("Ingresos", U.money(s.income), "pos"));
      preview.appendChild(row("Gastos", U.money(s.expense), "neg"));
      preview.appendChild(row("Ahorro", U.money(s.saving), s.saving >= 0 ? "pos" : "neg"));
      if (s.hasLoans) preview.appendChild(row("Préstamos", "prestado " + U.money(s.lent) + " · cobrado " + U.money(s.repaid), ""));
    }

    function current() {
      return { from: st.from, to: st.to, includeLoans: st.includeLoans, includeTransfers: st.includeTransfers, accountId: st.accountId };
    }

    function onDownload() {
      if (validate(st)) return;
      if (download(current()) && sheet) sheet.close();
    }

    function onShare() {
      if (validate(st)) return;
      share(current()).then(function (ok) { if (ok && sheet) sheet.close(); });
    }

    var content = h("div", { class: "rp-form" },
      h("div", { class: "label" }, "Período"),
      chipsRow,
      h("div", { class: "rp-dates" },
        h("label", { class: "field" }, h("span", { class: "label" }, "Desde"), fromInput),
        h("label", { class: "field" }, h("span", { class: "label" }, "Hasta"), toInput)
      ),
      h("label", { class: "field" }, h("span", { class: "label" }, "Cuenta"), accSelect),
      h("div", { class: "rp-toggles" },
        toggle("Incluir préstamos", "includeLoans"),
        toggle("Incluir transferencias", "includeTransfers")
      ),
      errEl,
      h("div", { class: "label rp-preview-label" }, "Vista previa"),
      preview,
      h("div", { class: "sheet-actions rp-actions" }, dlBtn, shBtn)
    );

    sheet = App.ui.sheet({ title: "Descargar reporte PDF", content: content });
    refresh();
    return sheet;
  }

  return {
    openSheet: openSheet,
    build: build,
    buildBytes: buildBytes,
    download: download,
    share: share,
    canShare: canShare,
    summary: summary
  };
})();
