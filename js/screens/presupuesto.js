window.App = window.App || {};
App.screens = App.screens || {};

/* Pantalla Presupuesto: cabecera de mes, progreso, calendario, recurrentes y presupuesto por categoría. */
(function () {
  var U = App.utils;
  var UI = App.ui;
  var h = U.h;
  var esc = U.esc;

  var now0 = new Date();
  var selY = now0.getFullYear();
  var selM = now0.getMonth();
  var selDay = U.today(); // "YYYY-MM-DD" o null

  var DOW = ["L", "M", "M", "J", "V", "S", "D"];

  function store() { return App.store; }
  var isLoan = function (id) { return App.store.isLoanCategory ? App.store.isLoanCategory(id) : /^prestamo_/.test(id); };

  function go(delta) {
    var d = new Date(selY, selM + delta, 1);
    selY = d.getFullYear();
    selM = d.getMonth();
    selDay = U.ym(U.today()) === selY + "-" + U.pad(selM + 1) ? U.today() : null;
    App.render();
  }

  /* ---------- Cabecera ---------- */

  function buildHeader() {
    function side(delta) {
      return h("button", { class: "pr-month-side", type: "button", "aria-label": U.monthName(selY, selM + delta), onclick: function () { go(delta); } },
        U.monthName(selY, selM + delta));
    }
    return h("header", { class: "pr-head" },
      h("h1", { class: "pr-head-title" }, "Presupuesto"),
      h("div", { class: "pr-months" },
        side(-1),
        h("div", { class: "pr-month-cur", "aria-live": "polite" }, U.monthName(selY, selM)),
        side(1)
      )
    );
  }

  /* ---------- Progreso del mes ---------- */

  function buildProgress() {
    var spent = store().monthTotals(selY, selM).expense;
    var budget = store().budgetTotal();
    var over = budget > 0 && spent > budget;
    var pct = budget > 0 ? Math.min(100, spent / budget * 100) : 0;
    var text = budget > 0 ? U.money(spent) + " de " + U.money(budget) : U.money(spent) + " gastado · sin presupuesto";
    return h("div", { class: "pr-prog" + (over ? " over" : "") },
      h("div", { class: "pr-prog-label" }, h("span", {}, "Gastado este mes"), over ? h("span", { class: "pr-prog-flag" }, "Te pasaste") : null),
      h("div", { class: "pr-prog-track" }, h("div", { class: "pr-prog-fill", style: "width:" + pct.toFixed(1) + "%" })),
      h("div", { class: "pr-prog-text" }, text)
    );
  }

  /* ---------- Calendario ---------- */

  function buildCalendar(txs, recs) {
    var dim = U.daysInMonth(selY, selM);
    var offset = (new Date(selY, selM, 1).getDay() + 6) % 7;
    var hoy = U.today();
    var prefix = selY + "-" + U.pad(selM + 1) + "-";

    // marcas por día
    var marks = {};
    function mark(date, kind, hollow) {
      var m = marks[date] || (marks[date] = {});
      m[kind + (hollow ? "H" : "")] = true;
    }
    txs.forEach(function (t) {
      if (t.type === "income") mark(t.date, "inc", false);
      else if (t.type === "expense") mark(t.date, "exp", false);
    });
    recs.forEach(function (x) {
      if (x.status === "overdue") mark(x.date, "warn", false);
      else if (x.status !== "confirmed") mark(x.date, x.recurring.type === "income" ? "inc" : "exp", true);
    });

    var grid = h("div", { class: "pr-grid" });
    DOW.forEach(function (d) { grid.appendChild(h("div", { class: "pr-dow" }, d)); });
    for (var i = 0; i < offset; i++) grid.appendChild(h("div", { class: "pr-cell-empty" }));
    for (var d = 1; d <= dim; d++) {
      (function (day) {
        var date = prefix + U.pad(day);
        var m = marks[date] || {};
        var dots = h("span", { class: "pr-dots" });
        if (m.warn) dots.appendChild(h("i", { class: "pr-dot warn" }));
        if (m.exp) dots.appendChild(h("i", { class: "pr-dot exp" }));
        if (m.inc) dots.appendChild(h("i", { class: "pr-dot inc" }));
        if (!m.warn && !m.exp && m.expH) dots.appendChild(h("i", { class: "pr-dot exp hollow" }));
        if (!m.inc && m.incH) dots.appendChild(h("i", { class: "pr-dot inc hollow" }));
        grid.appendChild(h("button", {
          type: "button",
          class: "pr-day" + (date === hoy ? " today" : "") + (date === selDay ? " sel" : "") + (m.warn ? " overdue" : ""),
          "aria-label": U.fmtDate(date),
          "aria-pressed": date === selDay ? "true" : "false",
          onclick: function () { selDay = selDay === date ? null : date; App.render(); }
        }, h("span", { class: "pr-day-n" }, String(day)), dots));
      })(d);
    }
    return grid;
  }

  function buildDayList(txs, recs) {
    if (!selDay) return null;
    var box = h("div", { class: "pr-daybox" });
    box.appendChild(h("div", { class: "pr-daytitle" }, U.fmtDate(selDay)));
    var items = [];

    txs.filter(function (t) { return t.date === selDay; }).forEach(function (t) {
      var cat = store().category(t.categoryId);
      var badge;
      var title;
      var sign = "";
      var cls = "";
      if (t.type === "transfer") {
        badge = h("span", { class: "badge pr-tbadge", style: "width:38px;height:38px", html: UI.icon("swap", 19) });
        title = t.note || "Transferencia";
      } else {
        badge = UI.catBadge(cat, 38);
        title = t.note || (isLoan(t.categoryId) && t.person ? "Préstamo · " + t.person : (cat ? cat.name : "Sin categoría"));
        sign = t.type === "income" ? "+" : "−";
        cls = t.type === "income" ? "pos" : "neg";
      }
      var acc = store().account(t.accountId);
      var sub = (cat && t.type !== "transfer" ? cat.name : "") + (acc ? (cat && t.type !== "transfer" ? " · " : "") + acc.name : "");
      if (t.period && t.date && t.period !== t.date.slice(0, 7)) {
        var pp = t.period.split("-");
        sub += (sub ? " · " : "") + "pago de " + U.monthName(Number(pp[0]), Number(pp[1]) - 1).toLowerCase();
      }
      items.push(h("div", { class: "list-item" }, badge,
        h("div", { class: "list-main" }, h("div", { class: "list-title" }, title), sub ? h("div", { class: "list-sub" }, sub) : null),
        h("div", { class: "list-amount " + cls }, sign + U.money(t.amount).replace("−", ""))));
    });

    recs.filter(function (x) { return x.date === selDay && x.status !== "confirmed"; }).forEach(function (x) {
      var r = x.recurring;
      var cat = store().category(r.categoryId);
      var inc = r.type === "income";
      var overdue = x.status === "overdue";
      var payable = !!x.bill && (overdue || x.status === "pending");
      var subTxt, subCls = "list-sub";
      if (overdue) {
        subTxt = "En mora · " + (r.categoryId === "servicios" ? "Servicio" : "Suscripción");
        subCls += " pr-warn";
      } else if (x.bill && x.status === "pending") subTxt = "Hoy toca pagar";
      else subTxt = (x.status === "pending" ? "Por validar" : "Previsto") + " · recurrente";
      items.push(h("div", {
        class: "list-item" + (payable ? " tappable" : ""),
        onclick: payable ? function () { if (App.openPayBill) App.openPayBill(x); } : null
      }, UI.catBadge(cat, 38),
        h("div", { class: "list-main" },
          h("div", { class: "list-title" }, r.name),
          h("div", { class: subCls }, subTxt)),
        h("div", { class: "list-amount " + (overdue ? "pr-warn" : "pr-planned " + (inc ? "pos" : "neg")) }, (inc ? "+" : "−") + U.money(r.amount))));
    });

    if (!items.length) box.appendChild(h("div", { class: "pr-dayempty" }, "Sin movimientos este día."));
    else items.forEach(function (it) { box.appendChild(it); });
    return box;
  }

  /* ---------- Píldoras de recurrentes ---------- */

  function recurringOf(type) {
    return store().get().recurring.filter(function (r) { return r.type === type; });
  }

  function buildPills() {
    function pill(type) {
      var exp = type === "expense";
      var active = recurringOf(type).filter(function (r) { return r.active !== false; });
      var total = active.reduce(function (s, r) { return s + (r.amount || 0); }, 0);
      var sub = exp ? (active.length ? active.length + (active.length === 1 ? " activo" : " activos") : "Ninguno aún")
        : (active.length ? active.map(function (r) { return r.name; }).join(", ") : "Ninguno aún");
      return h("button", { type: "button", class: "pr-pill " + (exp ? "exp" : "inc"), onclick: function () { openRecurring(type); } },
        h("span", { class: "pr-pill-top" },
          h("span", { class: "pr-pill-name" }, exp ? "Gastos recurrentes" : "Ingresos"),
          h("span", { class: "pr-pill-plus", html: UI.icon("plus", 18) })),
        h("span", { class: "pr-pill-total" }, U.money(total)),
        h("span", { class: "pr-pill-sub" }, sub));
    }
    return h("div", { class: "pr-pills" }, pill("expense"), pill("income"));
  }

  /* ---------- Gestión de recurrentes (sheet) ---------- */

  var DOW = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
  var MON = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

  /** Próxima fecha (hoy incluido) para un día del mes, ajustada a meses cortos: "lun 8 dic". */
  function nextPayShort(day) {
    var now = new Date();
    var d = new Date(now.getFullYear(), now.getMonth(), Math.min(day, U.daysInMonth(now.getFullYear(), now.getMonth())));
    var t = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (d < t) {
      var y = now.getFullYear(), m = now.getMonth() + 1;
      var nm = new Date(y, m, 1);
      d = new Date(nm.getFullYear(), nm.getMonth(), Math.min(day, U.daysInMonth(nm.getFullYear(), nm.getMonth())));
    }
    return DOW[d.getDay()] + " " + d.getDate() + " " + MON[d.getMonth()];
  }

  function openRecurring(type) {
    var exp = type === "expense";
    var sh = UI.sheet({ title: exp ? "Gastos recurrentes" : "Ingresos recurrentes", content: "" });

    function showList() {
      sh.setTitle(exp ? "Gastos recurrentes" : "Ingresos recurrentes");
      var list = recurringOf(type);
      var wrap = h("div", {});
      if (!list.length) {
        wrap.appendChild(h("p", { class: "pr-sheet-empty" }, exp
          ? "Aún no tienes gastos recurrentes. Añade alquiler, suscripciones, servicios o cualquier pago que se repita cada mes."
          : "Aún no tienes ingresos recurrentes. Añade tu salario u otro ingreso mensual."));
      } else {
        var ul = h("div", { class: "list" });
        list.slice().sort(function (a, b) { return (a.dayOfMonth || 0) - (b.dayOfMonth || 0); }).forEach(function (r) {
          var cat = store().category(r.categoryId);
          ul.appendChild(h("div", { class: "list-item tappable" + (r.active === false ? " pr-inactive" : ""), onclick: function () { showForm(r); } },
            UI.catBadge(cat, 40),
            h("div", { class: "list-main" },
              h("div", { class: "list-title" }, r.name),
              h("div", { class: "list-sub" }, "Día " + r.dayOfMonth + " · " + (cat ? cat.name : "Sin categoría") + (r.active === false ? " · Pausado" : ""))),
            h("div", { class: "list-amount " + (exp ? "neg" : "pos") }, U.money(r.amount))));
        });
        wrap.appendChild(ul);
      }
      wrap.appendChild(h("div", { class: "pr-sheet-add" },
        h("button", { class: "btn btn-primary", type: "button", onclick: function () { showForm(null); } }, "Añadir " + (exp ? "gasto recurrente" : "ingreso recurrente"))));
      sh.setContent(wrap);
    }

    function showForm(r) {
      var isNew = !r;
      sh.setTitle(isNew ? (exp ? "Nuevo gasto recurrente" : "Nuevo ingreso recurrente") : "Editar");
      var cats = store().get().categories.filter(function (c) { return c.kind === type && !isLoan(c.id); });
      if (r && r.categoryId && !isLoan(r.categoryId) && !cats.some(function (c) { return c.id === r.categoryId; })) {
        var extra = store().category(r.categoryId);
        if (extra) cats.push(extra);
      }

      var name = h("input", { class: "input", type: "text", maxlength: "40", placeholder: exp ? "Ej. Alquiler" : "Ej. Salario", value: r ? r.name : "" });
      var money = UI.moneyInput({ value: r ? r.amount : 0, color: exp ? "var(--red)" : "var(--green)" });
      var sel = h("select", { class: "select" },
        cats.map(function (c) { return h("option", { value: c.id }, c.name); }));
      if (r && r.categoryId) sel.value = r.categoryId;
      var day = h("input", { class: "input", type: "number", inputmode: "numeric", min: "1", max: "31", value: String(r ? r.dayOfMonth : 1) });
      // Categoría suscripciones: la etiqueta pasa a "Día de pago" y se muestra la próxima fecha calculada
      var dayLabel = h("span", { class: "label" }, "Día del mes (1-31)");
      var dayNext = h("div", { class: "pr-day-next" });
      function paintDay() {
        var subsCat = exp && (store().isBillCategory ? store().isBillCategory(sel.value) : (sel.value === "suscripciones" || sel.value === "servicios"));
        dayLabel.textContent = subsCat ? "Día de pago" : "Día del mes (1-31)";
        var dd = Math.round(Number(day.value));
        dayNext.textContent = subsCat && dd >= 1 && dd <= 31 ? "próximo: " + nextPayShort(dd) : "";
        dayNext.hidden = !dayNext.textContent;
      }
      sel.addEventListener("change", paintDay);
      day.addEventListener("input", paintDay);
      paintDay();
      var active = h("input", { type: "checkbox", class: "pr-check" });
      active.checked = r ? r.active !== false : true;
      var err = h("div", { class: "pr-err", hidden: true });

      function save() {
        var nm = name.value.trim();
        var amt = money.getValue();
        var dd = Math.round(Number(day.value));
        var msg = "";
        if (!nm) msg = "Escribe un nombre.";
        else if (!amt) msg = "Indica un importe mayor que cero.";
        else if (!(dd >= 1 && dd <= 31)) msg = "El día debe estar entre 1 y 31.";
        if (msg) { err.textContent = msg; err.hidden = false; return; }
        var data = { type: type, name: nm, amount: amt, categoryId: sel.value || "", dayOfMonth: dd, active: active.checked };
        if (isNew) store().addRecurring(data); else store().updateRecurring(r.id, data);
        UI.toast(isNew ? "Añadido" : "Guardado");
        showList();
      }

      var actions = h("div", { class: "sheet-actions" },
        h("button", { class: "btn btn-secondary", type: "button", onclick: showList }, "Cancelar"),
        h("button", { class: "btn btn-primary", type: "button", onclick: save }, "Guardar"));

      var form = h("div", {},
        h("div", { class: "field" }, h("span", { class: "label" }, "Nombre"), name),
        h("div", { class: "field" }, h("span", { class: "label" }, "Importe"), money),
        h("div", { class: "field" }, h("span", { class: "label" }, "Categoría"), sel),
        h("div", { class: "field" }, dayLabel, day, dayNext),
        h("label", { class: "pr-toggle" }, active, h("span", {}, "Activo")),
        err,
        actions);

      if (!isNew) {
        form.appendChild(h("button", {
          class: "btn btn-ghost pr-del", type: "button",
          onclick: function () {
            UI.confirm("¿Eliminar «" + r.name + "»? Los movimientos ya registrados se conservan.", { okLabel: "Eliminar", danger: true }).then(function (ok) {
              if (!ok) return;
              store().deleteRecurring(r.id);
              UI.toast("Eliminado");
              showList();
            });
          }
        }, h("span", { html: UI.icon("trash", 18) }), "Eliminar"));
      }
      sh.setContent(form);
    }

    showList();
  }

  /* ---------- Presupuesto por categoría ---------- */

  function openBudget(cat) {
    var money = UI.moneyInput({ value: cat.budget || 0, color: cat.color });
    var sh = UI.sheet({
      title: "Presupuesto de " + cat.name,
      content: h("div", {},
        h("div", { class: "pr-bud-head" }, UI.catBadge(cat, 56)),
        h("div", { class: "pr-bud-hint" }, "Máximo mensual para esta categoría"),
        money,
        h("div", { class: "sheet-actions" },
          h("button", { class: "btn btn-secondary", type: "button", onclick: function () { sh.close(); } }, "Cancelar"),
          h("button", {
            class: "btn btn-primary", type: "button",
            onclick: function () {
              store().setBudget(cat.id, money.getValue());
              sh.close();
              UI.toast("Presupuesto guardado");
            }
          }, "Guardar")))
    });
  }

  function buildCategories() {
    var spentBy = store().spentByCategory(selY, selM);
    var cats = store().get().categories.filter(function (c) { return c.kind === "expense" && !isLoan(c.id); });
    var wrap = h("div", { class: "list" });
    cats.forEach(function (c) {
      var spent = spentBy[c.id] || 0;
      var budget = c.budget || 0;
      var over = spent > budget && spent > 0;
      var pct = budget > 0 ? Math.min(100, spent / budget * 100) : (spent > 0 ? 100 : 0);
      wrap.appendChild(h("div", { class: "list-item tappable pr-cat", onclick: function () { openBudget(c); } },
        UI.catBadge(c, 42),
        h("div", { class: "list-main" },
          h("div", { class: "row-between gap-8" },
            h("div", { class: "list-title" }, c.name)),
          h("div", { class: "list-sub" + (over ? " neg" : "") }, U.money(spent) + " de " + U.money(budget)),
          h("div", { class: "pr-cat-bar" }, UI.progress(pct, over ? "var(--red)" : c.color))),
        h("span", { class: "pr-chev", html: UI.icon("chevron", 18) })));
    });
    return wrap;
  }

  function buildSummary() {
    var sal = store().salary();
    var bud = store().budgetTotal();
    var free = sal - bud;
    function row(label, value, cls) {
      return h("div", { class: "pr-sum-row" }, h("span", {}, label), h("strong", { class: cls || "" }, value));
    }
    return h("div", { class: "card-soft pr-summary" },
      row("Salario", U.money(sal)),
      row("Presupuestado", U.money(bud)),
      h("div", { class: "divider" }),
      row("Libre", U.money(free), free < 0 ? "neg" : "pos"));
  }

  /* ---------- Render ---------- */

  App.screens.presupuesto = {
    render: function (root) {
      var txs = store().get().transactions.filter(function (t) {
        return U.ym(t.date) === selY + "-" + U.pad(selM + 1);
      });
      var recs = store().recurringForMonth(selY, selM);

      root.appendChild(buildHeader());

      var card = h("section", { class: "card pr-card" },
        buildProgress(),
        buildCalendar(txs, recs),
        buildDayList(txs, recs),
        buildPills());
      root.appendChild(card);

      root.appendChild(h("div", { class: "section-title" }, "Presupuesto por categoría"));
      root.appendChild(buildCategories());
      root.appendChild(buildSummary());
    }
  };
})();
