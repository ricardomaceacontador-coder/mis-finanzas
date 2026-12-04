window.App = window.App || {};
App.screens = App.screens || {};

/*
 * Pantalla MOVIMIENTOS: botones Gasto/Ingreso/Transferencia, tarjeta "Termina tu espacio",
 * y panel "Transacciones" (por validar, próximos, historial) con buscador y filtros.
 * El estado de búsqueda, filtros y paginación vive en variables del módulo porque
 * app.js repinta la pantalla entera cuando cambia el store.
 */
(function () {
  var U = App.utils;
  var UI = App.ui;
  var h = U.h;

  var PAGE = 50;
  var COLORS = { expense: "var(--red)", income: "var(--green)", transfer: "var(--mv-transfer)" };
  var TYPE_NAMES = { expense: "Gasto", income: "Ingreso", transfer: "Transferencia" };

  // Estado persistente entre repintados
  var query = "";
  var searchOpen = false;
  var filters = { type: "", categoryId: "", accountId: "" };
  var shown = PAGE;

  var REPEAT_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12"/>' +
    '<path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/></svg>';

  /* ---------- Utilidades ---------- */

  function S() { return App.store; }

  function norm(s) {
    var t = String(s == null ? "" : s).toLowerCase();
    try { t = t.normalize("NFD").replace(/[̀-ͯ]/g, ""); } catch (e) { /* sin normalize */ }
    return t;
  }

  function isLoan(id) {
    if (!id) return false;
    if (S() && typeof S().isLoanCategory === "function") return !!S().isLoanCategory(id);
    return /^prestamo_/.test(String(id));
  }

  function filtersActive() { return !!(filters.type || filters.categoryId || filters.accountId); }

  function accName(id) {
    var a = id ? S().account(id) : null;
    return a ? a.name : "";
  }

  function catName(id) {
    var c = id ? S().category(id) : null;
    return c ? c.name : "";
  }

  function groupByDate(items, getDate) {
    var order = [];
    var map = {};
    items.forEach(function (it) {
      var d = getDate(it);
      if (!map[d]) { map[d] = []; order.push(d); }
      map[d].push(it);
    });
    return order.map(function (d) { return { date: d, items: map[d] }; });
  }

  function iconEl(name, size, cls) {
    return h("span", { class: cls || "mv-ic", html: UI.icon(name, size) });
  }

  function selectEl(options, value, onchange) {
    var sel = h("select", { class: "select" }, options.map(function (o) {
      return h("option", { value: o.value }, o.label);
    }));
    sel.value = value;
    sel.addEventListener("change", function () { onchange(sel.value); });
    return h("div", { class: "mv-select-wrap" }, sel, h("span", { class: "mv-select-arrow", html: UI.icon("chevron", 16) }));
  }

  /* ---------- Coincidencias (búsqueda + filtros) ---------- */

  function matchesQuery(parts) {
    var q = norm(query).trim();
    if (!q) return true;
    return parts.some(function (p) { return norm(p).indexOf(q) !== -1; });
  }

  function matchTx(t) {
    if (filters.type && t.type !== filters.type) return false;
    if (filters.categoryId && t.categoryId !== filters.categoryId) return false;
    if (filters.accountId && t.accountId !== filters.accountId && t.toAccountId !== filters.accountId) return false;
    return matchesQuery([t.note, catName(t.categoryId), accName(t.accountId), accName(t.toAccountId), t.person]);
  }

  function matchRec(x) {
    var r = x.recurring;
    if (filters.type && r.type !== filters.type) return false;
    if (filters.categoryId && r.categoryId !== filters.categoryId) return false;
    if (filters.accountId && r.accountId !== filters.accountId) return false;
    return matchesQuery([r.name, catName(r.categoryId), accName(r.accountId)]);
  }

  /* ---------- Botones superiores ---------- */

  function buildActions() {
    function btn(type, iconName, label) {
      return h("button", { class: "round-btn mv-round mv-round-" + type, type: "button", onclick: function () { openForm({ type: type }); } },
        h("span", { class: "round-btn-icon", html: UI.icon(iconName, 28) }),
        h("span", { class: "round-btn-label" }, label)
      );
    }
    return h("div", { class: "round-actions mv-actions" },
      btn("expense", "arrow-up-right", "Gasto"),
      btn("income", "arrow-down-right", "Ingreso"),
      btn("transfer", "swap", "Transferencia")
    );
  }

  /* ---------- Termina tu espacio ---------- */

  function buildSetup(sp) {
    var META = {
      presupuesto: { label: "Crear un presupuesto", icon: "calendar", go: function () { App.navigate("presupuesto"); } },
      cuenta: { label: "Agregar una cuenta", icon: "bank", go: function () { App.navigate("patrimonio"); } },
      movimiento: { label: "Añadir un movimiento", icon: "swap", go: function () { openForm({ type: "expense" }); } },
      meta: { label: "Añadir una meta", icon: "target", go: function () { App.navigate("metas"); } }
    };
    var nextKey = null;
    sp.steps.forEach(function (s) { if (!s.done && !nextKey) nextKey = s.key; });

    var segs = h("div", { class: "mv-segs" }, sp.steps.map(function (s) {
      return h("span", { class: "mv-seg" + (s.done ? " done" : "") });
    }));

    var steps = h("div", { class: "mv-steps" }, sp.steps.map(function (s) {
      var m = META[s.key] || { label: s.label, icon: "plus", go: function () {} };
      var cls = "mv-step" + (s.done ? " done" : "") + (s.key === nextKey ? " next" : "");
      return h("button", { class: cls, type: "button", onclick: m.go },
        h("span", { class: "mv-step-circle" },
          h("span", { html: UI.icon(m.icon, 22) }),
          s.done ? h("span", { class: "mv-step-check", html: UI.icon("check", 11) }) : null
        ),
        h("span", { class: "mv-step-label" }, m.label)
      );
    }));

    return h("section", { class: "card mv-setup" },
      h("div", { class: "row-between" },
        h("h2", { class: "mv-setup-title" }, "Termina tu espacio"),
        h("span", { class: "mv-setup-pct" }, sp.percent + "%")
      ),
      segs,
      steps
    );
  }

  /* ---------- Panel de transacciones ---------- */

  function buildPanel() {
    var listBox = h("div", { class: "mv-list" });

    var searchInput = h("input", {
      type: "search", placeholder: "Buscar por nota, categoría, cuenta o persona",
      autocomplete: "off", "aria-label": "Buscar movimientos"
    });
    searchInput.value = query;
    searchInput.addEventListener("input", function () {
      query = searchInput.value;
      shown = PAGE;
      renderList(listBox);
    });
    var searchWrap = h("label", { class: "search mv-search", hidden: !searchOpen },
      h("span", { html: UI.icon("search", 18) }), searchInput);

    var searchBtn = h("button", {
      class: "icon-btn mv-tool" + (searchOpen ? " active" : ""), type: "button", "aria-label": "Buscar",
      html: UI.icon("search", 20)
    });
    searchBtn.addEventListener("click", function () {
      searchOpen = !searchOpen;
      searchBtn.classList.toggle("active", searchOpen);
      searchWrap.hidden = !searchOpen;
      if (searchOpen) {
        searchInput.focus();
      } else if (query) {
        query = "";
        searchInput.value = "";
        shown = PAGE;
        renderList(listBox);
      }
    });

    var filterBtn = h("button", {
      class: "icon-btn mv-tool" + (filtersActive() ? " active" : ""), type: "button", "aria-label": "Filtrar",
      onclick: openFilters, html: UI.icon("filter", 20)
    });

    var pdfBtn = h("button", {
      class: "icon-btn mv-tool", type: "button", "aria-label": "Descargar reporte PDF",
      html: UI.icon("download", 20),
      onclick: function () {
        if (App.reporte && typeof App.reporte.openSheet === "function") App.reporte.openSheet();
        else UI.toast("Disponible pronto");
      }
    });

    var activeChips = buildActiveChips();

    renderList(listBox);

    return h("section", { class: "mv-panel" },
      h("div", { class: "row-between mv-panel-head" },
        h("h2", { class: "mv-panel-title" }, "Transacciones"),
        h("div", { class: "row gap-8" }, searchBtn, filterBtn, pdfBtn)
      ),
      searchWrap,
      activeChips,
      listBox
    );
  }

  function buildActiveChips() {
    if (!filtersActive()) return null;
    var items = [];
    function add(label, key) {
      items.push(h("button", {
        class: "chip active mv-active-chip", type: "button",
        onclick: function () { filters[key] = ""; shown = PAGE; App.render(); }
      }, label, h("span", { html: UI.icon("close", 14) })));
    }
    if (filters.type) add({ expense: "Gastos", income: "Ingresos", transfer: "Transferencias" }[filters.type], "type");
    if (filters.categoryId) add(catName(filters.categoryId) || "Categoría", "categoryId");
    if (filters.accountId) add(accName(filters.accountId) || "Cuenta", "accountId");
    return h("div", { class: "chips mv-active-chips" }, items);
  }

  /* ---------- Lista ---------- */

  function renderList(box) {
    box.innerHTML = "";
    var store = S();
    var now = new Date();
    var y = now.getFullYear();
    var m = now.getMonth();
    var hoy = U.today();

    var prev = store.recurringForMonth(y, m - 1);
    var cur = store.recurringForMonth(y, m);
    var overdue = (typeof store.overdueBills === "function" ? store.overdueBills() : []).filter(matchRec);
    var overdueKeys = {};
    overdue.forEach(function (x) { overdueKeys[x.recurring.id + "|" + x.date] = true; });
    var pending = prev.concat(cur).filter(function (x) {
      return x.status === "pending" && !overdueKeys[x.recurring.id + "|" + x.date] && matchRec(x);
    });
    var upcoming = cur.filter(function (x) { return x.status === "upcoming" && matchRec(x); });

    var all = store.get().transactions;
    var txs = all.map(function (t, i) { return { t: t, i: i }; })
      .filter(function (o) { return matchTx(o.t); })
      .sort(function (a, b) {
        if (a.t.date !== b.t.date) return a.t.date < b.t.date ? 1 : -1;
        return b.i - a.i;
      })
      .map(function (o) { return o.t; });

    if (!overdue.length && !pending.length && !upcoming.length && !txs.length) {
      var hasData = all.length > 0 || prev.length > 0 || cur.length > 0;
      if (hasData && (filtersActive() || query.trim())) {
        box.appendChild(UI.emptyState({ icon: "search", title: "Sin resultados", text: "Prueba con otra búsqueda o quita los filtros." }));
      } else {
        box.appendChild(UI.emptyState({
          icon: "swap", title: "Aún no hay movimientos",
          text: "Registra tu primer gasto o ingreso para empezar a ver tu historial.",
          actionLabel: "Añadir un gasto", onAction: function () { openForm({ type: "expense" }); }
        }));
      }
      return;
    }

    if (overdue.length) {
      box.appendChild(h("div", { class: "mv-section mv-section-overdue" }, "EN MORA"));
      groupByDate(overdue, function (x) { return x.date; }).forEach(function (g) {
        box.appendChild(h("div", { class: "mv-day" }, U.fmtDate(g.date)));
        g.items.forEach(function (x) { box.appendChild(recCard(x, false, hoy)); });
      });
    }

    if (pending.length) {
      box.appendChild(h("div", { class: "mv-section mv-section-pending" }, "POR VALIDAR"));
      groupByDate(pending, function (x) { return x.date; }).forEach(function (g) {
        box.appendChild(h("div", { class: "mv-day" }, U.fmtDate(g.date)));
        g.items.forEach(function (x) { box.appendChild(recCard(x, false, hoy)); });
      });
    }

    if (upcoming.length) {
      box.appendChild(h("div", { class: "mv-section mv-section-upcoming" }, "PRÓXIMOS"));
      groupByDate(upcoming, function (x) { return x.date; }).forEach(function (g) {
        box.appendChild(h("div", { class: "mv-day" }, U.fmtDate(g.date)));
        g.items.forEach(function (x) { box.appendChild(recCard(x, true, hoy)); });
      });
    }

    if (txs.length) {
      if (overdue.length || pending.length || upcoming.length) box.appendChild(h("div", { class: "mv-section mv-section-history" }, "HISTORIAL"));
      var visible = txs.slice(0, shown);
      groupByDate(visible, function (t) { return t.date; }).forEach(function (g) {
        box.appendChild(h("div", { class: "mv-day" }, U.fmtDate(g.date)));
        g.items.forEach(function (t) { box.appendChild(txRow(t)); });
      });
      if (txs.length > shown) {
        box.appendChild(h("button", {
          class: "btn btn-secondary btn-sm mv-more", type: "button",
          onclick: function () { shown += PAGE; renderList(box); }
        }, "Ver más (" + (txs.length - shown) + ")"));
      }
    }
  }

  function recCard(x, isUpcoming, hoy) {
    var r = x.recurring;
    var cat = r.categoryId ? S().category(r.categoryId) : null;
    var inc = r.type === "income";
    var amountText = inc ? "+" + U.money(r.amount) : U.money(-r.amount);

    var sub;
    if (isUpcoming) {
      var n = U.diffDays(hoy, x.date);
      sub = h("span", { class: "mv-chip" }, n === 1 ? "en 1 día" : "en " + n + " días");
    } else if (x.status === "overdue") {
      var days = U.diffDays(x.date, hoy);
      sub = h("span", { class: "mv-rec-sub overdue" },
        days > 0 && days <= 31 ? "En mora desde hace " + (days === 1 ? "1 día" : days + " días") : "En mora · vencía " + U.fmtDate(x.date));
    } else if (x.bill) {
      sub = h("span", { class: "mv-rec-sub" }, "Hoy toca pagar");
    } else {
      sub = h("span", { class: "mv-rec-sub" }, "Toca para confirmar");
    }

    var isOverdue = x.status === "overdue";
    var attrs = {
      class: "mv-rec " + (inc ? "inc" : "exp") + (isUpcoming ? " upcoming" : "") + (isOverdue ? " overdue" : ""),
      type: "button"
    };
    if (!isUpcoming) attrs.onclick = function () { if (x.bill || isOverdue) openPayBill(x); else openConfirmRecurring(x); };
    var el = h("button", attrs,
      h("span", { class: "mv-rec-badge" },
        UI.catBadge(cat, 44),
        isUpcoming ? null : h("span", { class: "mv-dot" })
      ),
      h("span", { class: "mv-rec-main" },
        h("span", { class: "mv-rec-name" }, h("span", { class: "mv-repeat", html: REPEAT_SVG }), h("span", { class: "mv-rec-name-text" }, r.name)),
        sub
      ),
      h("span", { class: "mv-pill " + (inc ? "pos" : "neg") }, amountText)
    );
    return el;
  }

  function txRow(t) {
    var store = S();
    var badge, title, sub, amountEl;

    if (t.type === "transfer") {
      var from = accName(t.accountId) || "Sin cuenta";
      var to = accName(t.toAccountId) || "Sin cuenta";
      badge = h("span", { class: "badge mv-transfer-badge", style: "width:42px;height:42px", html: UI.icon("swap", 21) });
      title = h("div", { class: "list-title mv-transfer-title" }, from + " → " + to);
      sub = t.note || "Transferencia";
      amountEl = h("div", { class: "list-amount mv-transfer-amount" }, U.money(t.amount));
    } else {
      var cat = t.categoryId ? store.category(t.categoryId) : null;
      badge = UI.catBadge(cat, 42);
      var inc = t.type === "income";
      var loan = isLoan(t.categoryId);
      var parts = [];
      if (loan) {
        title = h("div", { class: "list-title" }, "Préstamo · " + (t.person || "Sin nombre"));
        parts.push(inc ? "Pago recibido" : "Prestado");
        if (t.note) parts.push(t.note);
      } else {
        title = h("div", { class: "list-title" }, cat ? cat.name : (t.note || "Sin categoría"));
        if (cat && t.note) parts.push(t.note);
      }
      parts.push(accName(t.accountId) || "Sin cuenta");
      if (t.recurringId && t.period && /^\d{4}-\d{2}$/.test(t.period) && String(t.date).slice(0, 7) !== t.period) {
        parts.push("pago de " + U.monthName(Number(t.period.slice(0, 4)), Number(t.period.slice(5, 7)) - 1));
      }
      sub = parts.join(" · ");
      amountEl = h("div", { class: "list-amount " + (inc ? "pos" : "neg") }, inc ? "+" + U.money(t.amount) : U.money(-t.amount));
    }

    return h("div", { class: "list-item tappable mv-row", role: "button", tabindex: "0", onclick: function () { openForm({ txId: t.id }); } },
      badge,
      h("div", { class: "list-main" }, title, h("div", { class: "list-sub" }, sub)),
      amountEl
    );
  }

  /* ---------- Filtros ---------- */

  function openFilters() {
    var tmp = { type: filters.type, categoryId: filters.categoryId, accountId: filters.accountId };
    var sheet = UI.sheet({ title: "Filtrar" });

    function chip(label, active, onclick, lead) {
      return h("button", { class: "chip" + (active ? " active" : ""), type: "button", onclick: onclick }, lead || null, label);
    }

    function group(title, chips) {
      return h("div", { class: "field" },
        h("span", { class: "label" }, title),
        h("div", { class: "mv-chipwrap" }, chips)
      );
    }

    function paint() {
      var st = S().get();
      var typeChips = [
        chip("Todos", !tmp.type, function () { tmp.type = ""; paint(); }),
        chip("Gastos", tmp.type === "expense", function () { tmp.type = "expense"; paint(); }),
        chip("Ingresos", tmp.type === "income", function () { tmp.type = "income"; paint(); }),
        chip("Transferencias", tmp.type === "transfer", function () { tmp.type = "transfer"; paint(); })
      ];
      var catChips = [chip("Todas", !tmp.categoryId, function () { tmp.categoryId = ""; paint(); })];
      st.categories.forEach(function (c) {
        catChips.push(chip(c.name, tmp.categoryId === c.id, function () { tmp.categoryId = c.id; paint(); }, UI.catBadge(c, 20)));
      });
      var accChips = [chip("Todas", !tmp.accountId, function () { tmp.accountId = ""; paint(); })];
      st.accounts.forEach(function (a) {
        accChips.push(chip(a.name, tmp.accountId === a.id, function () { tmp.accountId = a.id; paint(); }, UI.accountBadge(a, 20)));
      });

      sheet.setContent(h("div", {},
        group("Tipo", typeChips),
        group("Categoría", catChips),
        st.accounts.length ? group("Cuenta", accChips) : null,
        h("div", { class: "sheet-actions" },
          h("button", {
            class: "btn btn-secondary", type: "button",
            onclick: function () { tmp.type = ""; tmp.categoryId = ""; tmp.accountId = ""; paint(); }
          }, "Limpiar"),
          h("button", {
            class: "btn btn-primary", type: "button",
            onclick: function () {
              filters = { type: tmp.type, categoryId: tmp.categoryId, accountId: tmp.accountId };
              shown = PAGE;
              sheet.close();
              App.render();
            }
          }, "Aplicar")
        )
      ));
    }
    paint();
  }

  /* ---------- Confirmar recurrente ---------- */

  function openConfirmRecurring(x) {
    var r = x.recurring;
    var store = S();
    var cat = r.categoryId ? store.category(r.categoryId) : null;
    var accounts = store.get().accounts;
    var inc = r.type === "income";
    var color = inc ? COLORS.income : COLORS.expense;

    var accountId = "";
    if (accounts.length) accountId = (r.accountId && store.account(r.accountId)) ? r.accountId : accounts[0].id;

    var money = UI.moneyInput({ value: r.amount, color: color });

    var accField = null;
    if (accounts.length) {
      accField = h("div", { class: "field" },
        h("span", { class: "label" }, "Cuenta"),
        selectEl(accounts.map(function (a) { return { value: a.id, label: a.name }; }), accountId, function (v) { accountId = v; })
      );
    }

    var sheet;
    var content = h("div", {},
      h("div", { class: "row gap-12 mv-conf-head" },
        UI.catBadge(cat, 46),
        h("div", { class: "grow" },
          h("div", { class: "list-title" }, r.name),
          h("div", { class: "list-sub" }, (inc ? "Ingreso" : "Gasto") + " recurrente · " + U.fmtDate(x.date))
        )
      ),
      h("div", { class: "mv-money" }, money),
      accField,
      h("div", { class: "sheet-actions" },
        h("button", { class: "btn btn-secondary", type: "button", onclick: function () { sheet.close(); } }, "Cancelar"),
        h("button", {
          class: "btn btn-primary", type: "button",
          onclick: function () {
            var amount = money.getValue();
            if (!(amount > 0)) { UI.toast("Escribe un importe mayor que 0"); money.input.focus(); return; }
            var tx = store.confirmRecurring(r.id, x.date);
            if (tx) {
              var patch = {};
              if (amount !== tx.amount) patch.amount = amount;
              if (accounts.length && accountId !== tx.accountId) patch.accountId = accountId;
              if (Object.keys(patch).length) store.updateTransaction(tx.id, patch);
            }
            sheet.close();
            UI.toast("Movimiento confirmado");
          }
        }, "Confirmar")
      )
    );
    sheet = UI.sheet({ title: "Confirmar movimiento", content: content });
  }

  /* ---------- Pagar suscripción / servicio ---------- */

  function openPayBill(x) {
    var r = x.recurring;
    var store = S();
    var cat = r.categoryId ? store.category(r.categoryId) : null;
    var accounts = store.get().accounts;
    var period = String(x.date).slice(0, 7);
    var isOverdue = x.status === "overdue";

    var accountId = "";
    if (accounts.length) accountId = (r.accountId && store.account(r.accountId)) ? r.accountId : accounts[0].id;

    var money = UI.moneyInput({ value: r.amount, color: COLORS.expense });

    var accField = null;
    if (accounts.length) {
      accField = h("div", { class: "field" },
        h("span", { class: "label" }, "Cuenta"),
        selectEl(accounts.map(function (a) { return { value: a.id, label: a.name }; }), accountId, function (v) { accountId = v; })
      );
    }

    var sheet;
    var content = h("div", {},
      h("div", { class: "row gap-12 mv-conf-head" },
        UI.catBadge(cat, 46),
        h("div", { class: "grow" },
          h("div", { class: "list-title" }, r.name),
          h("div", { class: "list-sub" }, (r.categoryId === "suscripciones" ? "Suscripción" : "Servicio") + " · " + U.fmtDate(x.date)),
          isOverdue ? h("span", { class: "mv-overdue-tag" }, "En mora") : null
        )
      ),
      h("div", { class: "mv-money" }, money),
      h("div", { class: "mv-pay-help" }, "Pon 0 si este mes no pagas nada"),
      accField,
      h("div", { class: "sheet-actions" },
        h("button", {
          class: "btn btn-secondary", type: "button",
          onclick: function () {
            store.markUnpaid(r.id, period);
            sheet.close();
            UI.toast("Queda en mora");
          }
        }, "No pagado"),
        h("button", {
          class: "btn btn-primary", type: "button",
          onclick: function () {
            var amount = money.getValue();
            if (!(amount >= 0)) amount = 0;
            store.payRecurring(r.id, period, { amount: amount, accountId: accountId });
            sheet.close();
            UI.toast("Pago registrado");
          }
        }, "Pagado")
      )
    );
    sheet = UI.sheet({ title: "Pagar " + (r.categoryId === "suscripciones" ? "suscripción" : "servicio"), content: content });
  }

  App.openPayBill = function (x) { openPayBill(x); };

  /* ---------- Formulario (nuevo / editar) ---------- */

  function openForm(opts) {
    opts = opts || {};
    var store = S();
    var tx = opts.txId ? store.transaction(opts.txId) : null;
    var editing = !!tx;
    var accounts = store.get().accounts;

    var f = {
      type: tx ? tx.type : (opts.type || "expense"),
      categoryId: tx ? tx.categoryId : "",
      accountId: tx ? tx.accountId : (accounts.length ? accounts[0].id : ""),
      toAccountId: tx ? tx.toAccountId : "",
      date: tx ? tx.date : U.today(),
      note: tx ? tx.note : "",
      person: tx ? (tx.person || "") : String(opts.person || "")
    };
    if (!tx && opts.categoryId && store.category(opts.categoryId)) {
      f.categoryId = opts.categoryId;
      if (!opts.type) f.type = store.category(opts.categoryId).kind === "income" ? "income" : "expense";
    }
    if (f.type === "transfer" && !f.toAccountId) f.toAccountId = otherAccountId(f.accountId);

    var sheet;
    var segButtons = {};
    var dyn = h("div", { class: "mv-dyn" });

    function otherAccountId(notId) {
      for (var i = 0; i < accounts.length; i++) if (accounts[i].id !== notId) return accounts[i].id;
      return "";
    }

    function titleFor() {
      if (editing) return "Editar " + TYPE_NAMES[f.type].toLowerCase();
      return f.type === "expense" ? "Nuevo gasto" : f.type === "income" ? "Nuevo ingreso" : "Nueva transferencia";
    }

    var money = UI.moneyInput({ value: tx ? tx.amount : (Number(opts.amount) > 0 ? opts.amount : 0), color: COLORS[f.type] });

    var seg = h("div", { class: "segmented mv-type" }, ["expense", "income", "transfer"].map(function (t) {
      var b = h("button", { type: "button", class: f.type === t ? "active" : "", onclick: function () { setType(t); } }, TYPE_NAMES[t]);
      segButtons[t] = b;
      return b;
    }));

    function setType(t) {
      if (f.type === t) return;
      f.type = t;
      Object.keys(segButtons).forEach(function (k) { segButtons[k].classList.toggle("active", k === t); });
      money.input.style.color = COLORS[t];
      if (t === "transfer") {
        f.categoryId = "";
        if (!f.accountId) f.accountId = accounts.length ? accounts[0].id : "";
        if (!f.toAccountId || f.toAccountId === f.accountId) f.toAccountId = otherAccountId(f.accountId);
      } else {
        var c = f.categoryId ? store.category(f.categoryId) : null;
        if (c && c.kind !== (t === "income" ? "income" : "expense")) f.categoryId = "";
      }
      sheet.setTitle(titleFor());
      renderDyn();
    }

    // Campo "Persona" (solo con categoría de préstamo). Es persistente para no perder foco al repintar.
    var personInput = h("input", {
      class: "input", type: "text", list: "mv-persons", maxlength: "60", autocomplete: "off",
      placeholder: "Nombre de la persona", "aria-label": "Persona"
    });
    personInput.value = f.person;
    personInput.addEventListener("input", function () { f.person = personInput.value; });
    var personHelp = h("div", { class: "mv-help" });
    var personList = h("datalist", { id: "mv-persons" });
    var personField = h("div", { class: "field mv-person", hidden: true },
      h("span", { class: "label" }, "Persona"), personInput, personHelp, personList);

    function updatePerson() {
      var show = f.type !== "transfer" && isLoan(f.categoryId);
      personField.hidden = !show;
      if (!show) return;
      personHelp.textContent = f.type === "income" ? "¿Quién te paga?" : "¿A quién le prestas?";
      personList.innerHTML = "";
      var names = (typeof store.personNames === "function" ? store.personNames() : []) || [];
      names.forEach(function (n) { personList.appendChild(h("option", { value: n })); });
    }

    function renderDyn() {
      updatePerson();
      dyn.innerHTML = "";

      // Categorías
      if (f.type !== "transfer") {
        var kind = f.type === "income" ? "income" : "expense";
        var cats = store.get().categories.filter(function (c) { return c.kind === kind || c.id === f.categoryId; });
        var grid = h("div", { class: "mv-cat-grid" }, cats.map(function (c) {
          return h("button", {
            type: "button", class: "mv-cat" + (f.categoryId === c.id ? " active" : ""),
            onclick: function () { f.categoryId = f.categoryId === c.id ? "" : c.id; renderDyn(); }
          }, UI.catBadge(c, 30), h("span", { class: "mv-cat-name" }, c.name));
        }));
        dyn.appendChild(h("div", { class: "field" }, h("span", { class: "label" }, "Categoría"), grid));
      }

      // Cuentas
      if (!accounts.length) {
        dyn.appendChild(h("div", { class: "card-soft mv-warn" },
          h("div", { class: "row gap-8" },
            h("span", { class: "mv-warn-ic", html: UI.icon("alert", 20) }),
            h("div", { class: "grow" },
              f.type === "transfer"
                ? "Necesitas al menos dos cuentas para hacer una transferencia."
                : "Aún no tienes cuentas. Puedes guardar el movimiento sin cuenta, pero no afectará ningún saldo.")
          ),
          h("button", {
            class: "btn btn-secondary btn-sm mv-warn-btn", type: "button",
            onclick: function () { sheet.close(); App.navigate("patrimonio"); }
          }, "Agregar una cuenta")
        ));
      } else {
        var fromOpts = accounts.map(function (a) { return { value: a.id, label: a.name }; });
        if (f.type !== "transfer") fromOpts.unshift({ value: "", label: "Sin cuenta" });
        dyn.appendChild(h("div", { class: "field" },
          h("span", { class: "label" }, f.type === "transfer" ? "Desde la cuenta" : "Cuenta"),
          selectEl(fromOpts, f.accountId, function (v) {
            f.accountId = v;
            if (f.type === "transfer" && f.toAccountId === v) f.toAccountId = otherAccountId(v);
            renderDyn();
          })
        ));
        if (f.type === "transfer") {
          var toOpts = accounts.filter(function (a) { return a.id !== f.accountId; })
            .map(function (a) { return { value: a.id, label: a.name }; });
          if (!toOpts.length) {
            dyn.appendChild(h("div", { class: "card-soft mv-warn" },
              h("div", { class: "row gap-8" },
                h("span", { class: "mv-warn-ic", html: UI.icon("alert", 20) }),
                h("div", { class: "grow" }, "Necesitas una segunda cuenta como destino de la transferencia.")
              ),
              h("button", {
                class: "btn btn-secondary btn-sm mv-warn-btn", type: "button",
                onclick: function () { sheet.close(); App.navigate("patrimonio"); }
              }, "Agregar una cuenta")
            ));
          } else {
            if (!f.toAccountId || f.toAccountId === f.accountId) f.toAccountId = toOpts[0].value;
            dyn.appendChild(h("div", { class: "field" },
              h("span", { class: "label" }, "Hacia la cuenta"),
              selectEl(toOpts, f.toAccountId, function (v) { f.toAccountId = v; })
            ));
          }
        }
      }
    }

    var dateInput = h("input", { class: "input", type: "date", "aria-label": "Fecha" });
    dateInput.value = f.date;
    dateInput.addEventListener("input", function () { f.date = dateInput.value; });
    dateInput.addEventListener("change", function () { f.date = dateInput.value; });

    var noteInput = h("input", { class: "input", type: "text", placeholder: "Añade una nota (opcional)", maxlength: "120", autocomplete: "off", "aria-label": "Nota" });
    noteInput.value = f.note;
    noteInput.addEventListener("input", function () { f.note = noteInput.value; });

    function save() {
      var amount = money.getValue();
      if (!(amount > 0)) { UI.toast("Escribe un importe mayor que 0"); money.input.focus(); return; }
      var data = {
        type: f.type,
        amount: amount,
        date: f.date || U.today(),
        categoryId: f.type === "transfer" ? "" : f.categoryId,
        accountId: f.accountId,
        toAccountId: f.type === "transfer" ? f.toAccountId : "",
        note: String(f.note || "").trim()
      };
      if (f.type !== "transfer") {
        var person = String(f.person || "").trim();
        if (isLoan(f.categoryId)) {
          if (!person) { UI.toast("Escribe el nombre de la persona"); personInput.focus(); return; }
          data.person = person;
        } else if (editing) {
          data.person = "";
        }
      } else if (editing) {
        data.person = "";
      }
      if (f.type === "transfer") {
        if (!f.accountId || !f.toAccountId) { UI.toast("Elige las cuentas de origen y destino"); return; }
        if (f.accountId === f.toAccountId) { UI.toast("Las cuentas deben ser distintas"); return; }
      }
      if (editing) store.updateTransaction(tx.id, data);
      else store.addTransaction(data);
      sheet.close();
      UI.toast(editing ? "Movimiento actualizado" : "Movimiento guardado");
    }

    function remove() {
      UI.confirm("¿Eliminar este movimiento? Esta acción no se puede deshacer.", { title: "Eliminar", okLabel: "Eliminar", danger: true })
        .then(function (ok) {
          if (!ok) return;
          store.deleteTransaction(tx.id);
          sheet.close();
          UI.toast("Movimiento eliminado");
        });
    }

    renderDyn();

    var content = h("div", { class: "mv-form" },
      seg,
      h("div", { class: "mv-money" }, money),
      dyn,
      personField,
      h("div", { class: "field" }, h("span", { class: "label" }, "Fecha"), dateInput),
      h("div", { class: "field" }, h("span", { class: "label" }, "Nota"), noteInput),
      h("button", { class: "btn btn-primary", type: "button", onclick: save }, editing ? "Guardar cambios" : "Guardar"),
      editing ? h("button", { class: "btn btn-ghost mv-delete", type: "button", onclick: remove },
        h("span", { html: UI.icon("trash", 18) }), "Eliminar movimiento") : null
    );

    sheet = UI.sheet({ title: titleFor(), content: content });
    if (!editing) setTimeout(function () { try { money.input.focus(); } catch (e) { /* sin foco */ } }, 320);
  }

  /* ---------- Registro ---------- */

  // Abre el formulario ya rellenado desde cualquier pantalla (lo usa Metas > Préstamos)
  App.openTxForm = function (o) {
    o = o || {};
    openForm({
      type: o.type, categoryId: o.categoryId, person: o.person, amount: o.amount
    });
  };

  App.screens.movimientos = {
    render: function (root) {
      var sp = S().setupProgress();
      root.appendChild(buildActions());
      if (sp.percent < 100) root.appendChild(buildSetup(sp));
      root.appendChild(buildPanel());
    }
  };
})();
