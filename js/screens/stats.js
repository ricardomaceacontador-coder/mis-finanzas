window.App = window.App || {};
App.screens = App.screens || {};

/* Pantalla Stats: resumen mensual, gasto por categoría, últimos 6 meses y puntuación financiera. */
(function () {
  var U = App.utils;
  var UI = App.ui;
  var h = U.h;
  var esc = U.esc;

  var now0 = new Date();
  var selY = now0.getFullYear();
  var selM = now0.getMonth();
  var skMode = "budget"; // "budget" | "real" (conmutador del Sankey)

  function store() { return App.store; }
  var isLoan = function (id) { return App.store.isLoanCategory ? App.store.isLoanCategory(id) : /^prestamo_/.test(id); };

  function go(delta) {
    var d = new Date(selY, selM + delta, 1);
    selY = d.getFullYear();
    selM = d.getMonth();
    App.render();
  }

  /* ---------- Selector de mes ---------- */

  function buildMonthPicker() {
    return h("div", { class: "st-picker" },
      h("button", { class: "icon-btn", type: "button", "aria-label": "Mes anterior", onclick: function () { go(-1); }, html: UI.icon("back", 20) }),
      h("div", { class: "st-picker-cur" }, U.monthName(selY, selM)),
      h("button", { class: "icon-btn st-next", type: "button", "aria-label": "Mes siguiente", onclick: function () { go(1); }, html: UI.icon("back", 20) })
    );
  }

  function buildMonthPdf() {
    function p2(n) { return (n < 10 ? "0" : "") + n; }
    return h("div", { class: "st-pdf" },
      h("button", {
        class: "btn btn-secondary btn-sm st-pdf-btn", type: "button",
        onclick: function () {
          if (App.reporte && typeof App.reporte.openSheet === "function") {
            var last = new Date(selY, selM + 1, 0).getDate();
            var pre = selY + "-" + p2(selM + 1) + "-";
            App.reporte.openSheet({ from: pre + "01", to: pre + p2(last) });
          } else {
            UI.toast("Disponible pronto");
          }
        }
      }, h("span", { html: UI.icon("download", 16) }), "Descargar PDF del mes")
    );
  }

  /* ---------- Resumen ---------- */

  function buildSummary(tot) {
    var saving = tot.income - tot.expense;
    var pct = tot.income > 0 ? Math.round(saving / tot.income * 100) : 0;
    var cls = saving < 0 ? "neg" : "pos";
    function card(label, value, valueCls, sub, extra) {
      return h("div", { class: "st-stat" + (extra ? " " + extra : "") },
        h("div", { class: "st-stat-label" }, label),
        h("div", { class: "st-stat-value " + valueCls }, value),
        sub ? h("div", { class: "st-stat-sub " + (valueCls || "") }, sub) : null);
    }
    return h("div", { class: "st-stats" },
      card("Ingresos", U.money(tot.income), "pos"),
      card("Gastos", U.money(tot.expense), "neg"),
      card("Ahorro", U.money(saving), cls, null, "st-wide"),
      card("% de ahorro", (tot.income > 0 ? pct : 0) + "%", cls, tot.income > 0 ? null : "Sin ingresos este mes"));
  }

  /* ---------- Préstamos del mes ---------- */

  function buildLoans() {
    if (typeof store().loanMonthTotals !== "function") return null;
    var l = store().loanMonthTotals(selY, selM);
    if (!l || (!l.lent && !l.repaid)) return null;
    return h("div", { class: "st-loans" },
      h("span", { class: "st-loans-label" }, "Préstamos del mes:"),
      " prestado " + U.money(l.lent || 0) + " · cobrado " + U.money(l.repaid || 0));
  }

  /* ---------- Adónde va tu dinero (Sankey) ---------- */

  function buildSankey() {
    var real = skMode === "real";
    var model = real ? App.sankey.fromMonth(selY, selM) : App.sankey.fromBudget();
    var empty = App.sankey.isEmpty(model);
    var title = "Adónde va tu dinero" + (real ? " · " + U.monthName(selY, selM) : "");

    function tab(mode, label) {
      return h("button", {
        type: "button", class: skMode === mode ? "active" : "",
        onclick: function () { if (skMode !== mode) { skMode = mode; App.render(); } }
      }, label);
    }
    var card = h("div", { class: "card st-sk" },
      h("div", { class: "sk-head" },
        h("h3", { class: "st-sk-title" }, "Adónde va tu dinero"),
        empty ? null : App.sankey.expandButton(function () { App.sankey.openFullscreen(model, title); })
      ),
      h("div", { class: "segmented st-sk-toggle" }, tab("budget", "Presupuesto"), tab("real", "Real"))
    );
    if (empty) {
      card.appendChild(UI.emptyState(real
        ? { icon: "bars", title: "Sin datos de " + U.monthName(selY, selM), text: "Registra ingresos o gastos este mes para ver adónde va tu dinero." }
        : { icon: "bars", title: "Aún no hay presupuesto", text: "Define tu salario y el presupuesto por categoría para ver el diagrama." }));
    } else {
      card.appendChild(App.sankey.render({ columns: model.columns, links: model.links, height: real ? 280 : 320 }));
    }
    return card;
  }

  /* ---------- Gasto por categoría ---------- */

  function buildCategories(tot) {
    var spent = store().spentByCategory(selY, selM);
    var rows = Object.keys(spent).map(function (id) { return { id: id, amount: spent[id] }; })
      .filter(function (r) { return r.amount > 0 && !isLoan(r.id); })
      .sort(function (a, b) { return b.amount - a.amount; });
    var total = rows.reduce(function (s, r) { return s + r.amount; }, 0);
    var card = h("div", { class: "card" });
    if (!rows.length) {
      card.appendChild(h("p", { class: "st-none" }, "Sin gastos registrados este mes."));
      return card;
    }
    rows.forEach(function (r) {
      var cat = store().category(r.id);
      var pct = total > 0 ? r.amount / total * 100 : 0;
      var color = cat ? cat.color : "#8F8579";
      card.appendChild(h("div", { class: "st-cat" },
        UI.catBadge(cat, 30),
        h("div", { class: "st-cat-main" },
          h("div", { class: "st-cat-top" },
            h("span", { class: "st-cat-name" }, cat ? cat.name : "Sin categoría"),
            h("span", { class: "st-cat-amt" }, U.money(r.amount) + " ", h("em", {}, Math.round(pct) + "%"))),
          h("div", { class: "st-cat-bar" }, UI.progress(Math.max(pct, 2), color)))));
    });
    return card;
  }

  /* ---------- Últimos 6 meses ---------- */

  function niceMax(v) {
    if (v <= 0) return 4;
    var raw = v / 4;
    var exp = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var steps = [1, 2, 2.5, 5, 10];
    for (var i = 0; i < steps.length; i++) {
      if (steps[i] * exp >= raw) return steps[i] * exp * 4;
    }
    return 10 * exp * 4;
  }

  function compact(n) {
    if (n === 0) return "0";
    function t(x) { return String(Math.round(x * 100) / 100).replace(".", ","); }
    if (n >= 1e6) return t(n / 1e6) + "M";
    if (n >= 1e3) return t(n / 1e3) + "k";
    return String(n);
  }

  function buildSixMonths() {
    var data = [];
    for (var i = 5; i >= 0; i--) {
      var d = new Date(selY, selM - i, 1);
      var t = store().monthTotals(d.getFullYear(), d.getMonth());
      data.push({ label: U.monthName(d.getFullYear(), d.getMonth()).split(" ")[0], inc: t.income, exp: t.expense, cur: i === 0 });
    }
    var max = 0;
    data.forEach(function (x) { max = Math.max(max, x.inc, x.exp); });
    var card = h("div", { class: "card" });
    if (max === 0) {
      card.appendChild(h("p", { class: "st-none" }, "Aún no hay movimientos en estos 6 meses."));
      return card;
    }
    var top = niceMax(max);
    var W = 340, H = 210, L = 40, R = 6, T = 10, B = 26;
    var pw = W - L - R, ph = H - T - B;
    var svg = '<svg class="st-chart" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Ingresos y gastos de los últimos 6 meses">';
    for (var g = 0; g <= 4; g++) {
      var val = top / 4 * g;
      var y = T + ph - (val / top) * ph;
      svg += '<line class="st-grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '"/>';
      svg += '<text class="st-ytick" x="' + (L - 6) + '" y="' + (y + 3.5).toFixed(1) + '" text-anchor="end">' + compact(val) + "</text>";
    }
    var gw = pw / data.length;
    var bw = Math.min(16, gw * 0.3);
    data.forEach(function (x, idx) {
      var cx = L + gw * idx + gw / 2;
      var hi = x.inc / top * ph;
      var he = x.exp / top * ph;
      if (x.inc > 0) svg += '<rect class="st-bar-inc" x="' + (cx - bw - 1).toFixed(1) + '" y="' + (T + ph - Math.max(hi, 2)).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(hi, 2).toFixed(1) + '" rx="4"><title>' + esc(x.label + " · ingresos " + U.money(x.inc)) + "</title></rect>";
      if (x.exp > 0) svg += '<rect class="st-bar-exp" x="' + (cx + 1).toFixed(1) + '" y="' + (T + ph - Math.max(he, 2)).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(he, 2).toFixed(1) + '" rx="4"><title>' + esc(x.label + " · gastos " + U.money(x.exp)) + "</title></rect>";
      svg += '<text class="st-xtick' + (x.cur ? " cur" : "") + '" x="' + cx.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + esc(x.label) + "</text>";
    });
    svg += "</svg>";
    card.appendChild(h("div", { html: svg }));
    card.appendChild(h("div", { class: "st-legend" },
      h("span", {}, h("i", { class: "st-sw inc" }), "Ingresos"),
      h("span", {}, h("i", { class: "st-sw exp" }), "Gastos")));
    return card;
  }

  /* ---------- Puntuación ---------- */

  function buildScore() {
    var a = store().analysis();
    var len = Math.PI * 80;
    var filled = len * Math.max(0, Math.min(100, a.score)) / 100;
    var svg = '<svg class="st-gauge" viewBox="0 0 200 118" role="img" aria-label="Puntuación financiera ' + a.score + ' de 100">' +
      '<defs><linearGradient id="stGaugeGrad" gradientUnits="userSpaceOnUse" x1="20" y1="0" x2="180" y2="0">' +
      '<stop offset="0" style="stop-color:var(--accent)"/><stop offset="1" style="stop-color:var(--accent-2)"/></linearGradient></defs>' +
      '<path d="M 20 100 A 80 80 0 0 1 180 100" fill="none" style="stroke:var(--chart-grid)" stroke-width="16" stroke-linecap="round"/>' +
      (a.score > 0 ? '<path d="M 20 100 A 80 80 0 0 1 180 100" fill="none" stroke="url(#stGaugeGrad)" stroke-width="16" stroke-linecap="round" stroke-dasharray="' + filled.toFixed(2) + " " + (len + 4).toFixed(2) + '"/>' : "") +
      '<text class="st-score" x="100" y="96" text-anchor="middle">' + a.score + "</text>" +
      '<text class="st-score-of" x="100" y="114" text-anchor="middle">de 100</text></svg>';

    var wrap = h("div", {});
    wrap.appendChild(h("div", { class: "card st-score-card" }, h("div", { html: svg })));

    function items(list, kind) {
      if (!list.length) return null;
      var box = h("div", { class: "st-notes" });
      list.forEach(function (it) {
        box.appendChild(h("div", { class: "st-note " + kind },
          h("span", { class: "st-note-ic", html: UI.icon(kind === "good" ? "check" : "alert", 16) }),
          h("div", {}, h("div", { class: "st-note-title" }, it.title), h("div", { class: "st-note-text" }, it.text))));
      });
      return box;
    }
    var good = items(a.strengths, "good");
    var warn = items(a.warnings, "warn");
    if (good) { wrap.appendChild(h("div", { class: "st-sub" }, "Puntos fuertes")); wrap.appendChild(good); }
    if (warn) { wrap.appendChild(h("div", { class: "st-sub" }, "A vigilar")); wrap.appendChild(warn); }
    return wrap;
  }

  /* ---------- Render ---------- */

  App.screens.stats = {
    render: function (root) {
      var tot = store().monthTotals(selY, selM);
      root.appendChild(h("div", { class: "screen-header" }, h("h1", { class: "screen-title" }, "Stats")));
      root.appendChild(buildMonthPicker());
      root.appendChild(buildMonthPdf());

      if (tot.income === 0 && tot.expense === 0) {
        root.appendChild(h("div", { class: "card st-empty" }, UI.emptyState({
          icon: "bars",
          title: "Sin movimientos este mes",
          text: "Cuando registres ingresos o gastos en " + U.monthName(selY, selM) + ", verás aquí tu resumen."
        })));
      } else {
        root.appendChild(buildSummary(tot));
      }

      var loans = buildLoans();
      if (loans) root.appendChild(loans);

      root.appendChild(h("div", { class: "mt-16" }, buildSankey()));

      if (tot.income !== 0 || tot.expense !== 0) {
        root.appendChild(h("div", { class: "section-title" }, "Gasto por categoría"));
        root.appendChild(buildCategories(tot));
      }

      root.appendChild(h("div", { class: "section-title" }, "Últimos 6 meses"));
      root.appendChild(buildSixMonths());
      root.appendChild(h("div", { class: "section-title" }, "Puntuación financiera"));
      root.appendChild(buildScore());
    }
  };
})();
