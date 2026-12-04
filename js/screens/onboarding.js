window.App = window.App || {};
App.screens = App.screens || {};

/*
 * Pantalla ONBOARDING: asistente de 10 pasos.
 *   name -> salary -> alquiler -> suscripciones -> servicios -> transporte -> supermercado -> restaurantes -> summary -> final
 *
 * El estado del asistente (paso, nombre, borradores de importes, listas de suscripciones y servicios) vive en
 * variables del módulo, no en el DOM: app.js re-renderiza la pantalla cada vez que cambia el store, y render()
 * siempre repinta desde ese estado. Los importes se guardan en el store al salir de cada paso (Continuar /
 * Confirmar / Atrás); las suscripciones y los servicios (pasos de cuadrícula, configurados en LIST_KIND:
 * categoría -> catálogo "subs"/"servs") se guardan en cuanto se añade, edita o quita uno.
 */
(function () {
  var U = App.utils;
  var UI = App.ui;
  var S = App.store;
  var h = U.h;

  var STEPS = ["name", "salary", "alquiler", "suscripciones", "servicios", "transporte", "supermercado", "restaurantes", "summary", "final"];
  var BUDGET_CATS = ["alquiler", "suscripciones", "servicios", "transporte", "supermercado", "restaurantes"];
  // Pasos de cuadrícula (lista de ítems del catálogo con importe): categoría -> tipo de catálogo
  var LIST_KIND = { suscripciones: "subs", servicios: "servs" };
  var SALARY_DAY = 27;
  var ANNUAL_RATE = 0.07;

  // Solo para recurrentes antiguos que no corresponden a ningún ítem del catálogo (color derivado del nombre)
  var PALETTE = ["#8C7CE0", "#0B5CAB", "#1FA896", "#C8694E", "#E0A030", "#D9668A", "#8B6914", "#2E7D4F", "#6B5B95", "#B5651D"];

  /* ---------- Estado del asistente (módulo) ---------- */
  var inited = false;
  var rootEl = null;
  var stepIdx = 0;
  var name = "";
  var salary = 0;
  var drafts = {};   // { catId: importe } de las 5 categorías (el borrador del paso activo incluido)
  // "Respondido": distingue campo vacío (sin responder) de un 0 escrito explícitamente. Solo vive en memoria:
  // el store no puede distinguir ambos casos (0 = sin salario / sin presupuesto), así que tras recargar
  // la página solo cuentan como respondidos los importes > 0.
  var answered = {}; // { salario: bool, alquiler: bool, transporte: bool, ... }
  // { catId: [{ key, serviceId|null, name, amount, day, createdAt }] }  (key = id del catálogo de esa categoría)
  var lists = { suscripciones: [], servicios: [] };
  var editMode = false; // "Editar lista" de la cuadrícula
  var finishing = false;

  /* ---------- Utilidades ---------- */

  function money(n) { return U.money(n); }

  function findSub(catId, key) {
    var subs = lists[catId];
    for (var i = 0; i < subs.length; i++) if (subs[i].key === key) return subs[i];
    return null;
  }

  /** ¿El paso tiene respuesta? Salario/presupuestos: se escribió algo (0 incluido). Pasos de lista: hay ítems con importe. */
  function isAnswered(id) {
    if (LIST_KIND[id]) return listTotal(id) > 0;
    return !!answered[id];
  }

  function listTotal(catId) {
    return lists[catId].reduce(function (a, x) { return a + x.amount; }, 0);
  }

  /** Ítem del catálogo de la categoría (incluye ocultos) por nombre; para recurrentes antiguos sin serviceId. */
  function catalogByName(catId, n) {
    var low = String(n || "").trim().toLowerCase();
    var list = (S.get().catalogs && S.get().catalogs[LIST_KIND[catId]]) || [];
    for (var i = 0; i < list.length; i++) if (String(list[i].name).toLowerCase() === low) return list[i];
    return null;
  }

  function colorFor(nm) {
    var sum = 0;
    String(nm || "").split("").forEach(function (c) { sum += c.charCodeAt(0); });
    return PALETTE[sum % PALETTE.length];
  }

  /** Reduce el tamaño de letra de un input/elemento según la longitud del texto. */
  function fitSize(el, len, base) {
    var f = len <= 9 ? 1 : len <= 11 ? 0.86 : len <= 13 ? 0.72 : 0.6;
    el.style.fontSize = Math.round(base * f) + "px";
  }

  /**
   * Input de importe que distingue vacío de 0 (UI.moneyInput no puede: formatea 0 como "").
   * amountInput({ value: null|número, color, onChange(n|null) }) -> elemento .money-input con { input, getValue() }.
   * getValue() devuelve null si está vacío, o el entero (0 incluido) si se escribió algo.
   */
  function amountInput(opts) {
    var input = h("input", {
      class: "money-input-field", type: "text", inputmode: "numeric",
      autocomplete: "off", placeholder: "CO$ 0", "aria-label": "Importe"
    });
    if (opts.color) input.style.color = opts.color;
    var value = opts.value === null || opts.value === undefined ? null : Math.max(0, Math.round(Number(opts.value) || 0));
    function fmt(n) { return n === null ? "" : "CO$ " + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, "."); }
    input.value = fmt(value);
    input.addEventListener("input", function () {
      var digits = input.value.replace(/\D/g, "");
      var n = null;
      if (digits) {
        n = parseInt(digits.slice(0, 12), 10); // tope de 12 dígitos
        if (!isFinite(n)) n = 0;
      }
      value = n;
      input.value = fmt(n);
      try { input.setSelectionRange(input.value.length, input.value.length); } catch (e) { /* sin selección */ }
      if (typeof opts.onChange === "function") opts.onChange(n);
    });
    var wrap = h("div", { class: "money-input" }, input);
    wrap.input = input;
    wrap.getValue = function () { return value; };
    return wrap;
  }

  /** Día por defecto para recurrentes antiguos sin día guardado (hoy + 6, ajustado a 1-28). */
  function subDay() {
    var d = new Date().getDate() + 6;
    return ((d - 1) % 28) + 1;
  }

  /** Próxima fecha de pago "YYYY-MM-DD" (hoy incluido) para un día del mes; en meses cortos se ajusta al último día. */
  function nextPayDate(day) {
    var now = new Date();
    var y = now.getFullYear(), m = now.getMonth();
    var t = U.today();
    var d = Math.min(Math.max(1, day || 1), U.daysInMonth(y, m));
    var s = y + "-" + U.pad(m + 1) + "-" + U.pad(d);
    if (s >= t) return s;
    var nm = new Date(y, m + 1, 1);
    d = Math.min(Math.max(1, day || 1), U.daysInMonth(nm.getFullYear(), nm.getMonth()));
    return nm.getFullYear() + "-" + U.pad(nm.getMonth() + 1) + "-" + U.pad(d);
  }

  /**
   * createdAt coherente con store.recurringForMonth (omite meses anteriores al de createdAt y, en ese mes,
   * fechas anteriores al día de createdAt). Para que el primer cobro mostrado sea justo la fecha elegida:
   *  - fecha en un mes futuro  -> createdAt = día 1 de ese mes (no se muestra nada antes);
   *  - fecha en el mes actual  -> createdAt = ahora (la fecha elegida es >= hoy, así que no se omite).
   */
  function createdAtFor(dateStr) {
    var p = dateStr.split("-");
    var y = +p[0], m = +p[1] - 1;
    var now = new Date();
    if (y > now.getFullYear() || (y === now.getFullYear() && m > now.getMonth())) return new Date(y, m, 1).toISOString();
    return now.toISOString();
  }

  var DOW = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
  var MON = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  function shortDate(dateStr) {
    var d = U.parseDate(dateStr);
    return DOW[d.getDay()] + " " + d.getDate() + " " + MON[d.getMonth()];
  }

  /* ---------- Hidratación (por si se recargó la página a mitad del asistente) ---------- */

  function hydrate() {
    var st = S.get();
    name = st.profile.name || "";
    var sal = null;
    st.recurring.forEach(function (r) {
      if (!sal && r.type === "income" && r.categoryId === "salario") sal = r;
    });
    salary = sal ? (sal.amount || 0) : 0;
    answered = { salario: salary > 0 };
    BUDGET_CATS.forEach(function (id) {
      var c = S.category(id);
      drafts[id] = c ? (c.budget || 0) : 0;
      answered[id] = drafts[id] > 0;
    });
    Object.keys(LIST_KIND).forEach(function (catId) {
      var subs = lists[catId] = [];
      st.recurring.forEach(function (r) {
        if (r.type === "expense" && r.categoryId === catId && r.active !== false && r.amount > 0) {
          // Por serviceId; si no lo tiene (recurrente antiguo), por nombre; si tampoco, queda como ítem suelto
          var item = (r.serviceId && S.catalogItem(LIST_KIND[catId], r.serviceId)) || catalogByName(catId, r.name);
          subs.push({
            recId: r.id, key: item ? item.id : "otro:" + U.uid(), serviceId: item ? item.id : null,
            name: item ? item.name : r.name, amount: r.amount, createdAt: r.createdAt, day: r.dayOfMonth || subDay()
          });
        }
      });
      if (subs.length) drafts[catId] = listTotal(catId);
    });
  }

  /* ---------- Guardado en el store ---------- */

  function commitSalary() {
    var stored = 0;
    S.get().recurring.forEach(function (r) {
      if (!stored && r.type === "income" && r.categoryId === "salario") stored = r.amount || 0;
    });
    var exists = S.get().recurring.some(function (r) { return r.type === "income" && r.categoryId === "salario"; });
    if (salary === stored && (salary > 0) === exists) return;
    S.update(function (s) {
      var idx = -1;
      for (var i = 0; i < s.recurring.length; i++) {
        if (s.recurring[i].type === "income" && s.recurring[i].categoryId === "salario") { idx = i; break; }
      }
      if (salary > 0) {
        if (idx >= 0) { s.recurring[idx].amount = salary; s.recurring[idx].active = true; }
        else s.recurring.push({ id: U.uid(), type: "income", name: "Salario", amount: salary, categoryId: "salario", accountId: "", dayOfMonth: SALARY_DAY, active: true, createdAt: new Date().toISOString() });
      } else if (idx >= 0) {
        s.recurring.splice(idx, 1);
      }
    });
  }

  function commitBudget(id) {
    var c = S.category(id);
    var v = drafts[id] || 0;
    if (c && (c.budget || 0) !== v) S.setBudget(id, v);
  }

  /** Reemplaza los recurrentes de la categoría (suscripciones/servicios) por la lista actual y deja el presupuesto = suma (una sola escritura). */
  function commitList(catId) {
    var total = listTotal(catId);
    drafts[catId] = total;
    S.update(function (s) {
      // Los ítems con recId reutilizan su recurrente (conserva id, accountId, active, unpaid...) para no romper
      // el vínculo con transacciones ya pagadas; solo se crean los nuevos y se borran los que salieron de la lista.
      var byId = {};
      s.recurring.forEach(function (r) {
        if (r.type === "expense" && r.categoryId === catId) byId[r.id] = r;
      });
      var kept = {};
      var fresh = [];
      lists[catId].forEach(function (x) {
        var rec = x.recId ? byId[x.recId] : null;
        if (rec && !kept[rec.id]) {
          kept[rec.id] = true;
          rec.name = x.name;
          rec.amount = x.amount;
          rec.dayOfMonth = x.day || subDay();
          if (x.serviceId) rec.serviceId = x.serviceId; else delete rec.serviceId;
        } else {
          rec = { id: U.uid(), type: "expense", name: x.name, amount: x.amount, categoryId: catId, accountId: "", dayOfMonth: x.day || subDay(), active: true, createdAt: x.createdAt || new Date().toISOString() };
          if (x.serviceId) rec.serviceId = x.serviceId;
          x.recId = rec.id;
          kept[rec.id] = true;
          fresh.push(rec);
        }
      });
      s.recurring = s.recurring.filter(function (r) {
        return !(r.type === "expense" && r.categoryId === catId) || kept[r.id];
      }).concat(fresh);
      for (var i = 0; i < s.categories.length; i++) {
        if (s.categories[i].id === catId) { s.categories[i].budget = total; break; }
      }
    });
  }

  function commitCurrent() {
    var k = STEPS[stepIdx];
    if (k === "salary") commitSalary();
    else if (!LIST_KIND[k] && BUDGET_CATS.indexOf(k) >= 0) commitBudget(k);
  }

  /* ---------- Navegación ---------- */

  function go(i) {
    stepIdx = Math.max(0, Math.min(STEPS.length - 1, i));
    editMode = false;
    paint();
    window.scrollTo(0, 0);
  }
  function next() { commitCurrent(); go(stepIdx + 1); }
  function back() { commitCurrent(); go(stepIdx - 1); }

  function finish() {
    if (finishing) return;
    finishing = true;
    var nm = name.trim();
    S.update(function (s) {
      if (nm) s.profile.name = nm;
      s.profile.onboarded = true;
    });
    App.navigate("movimientos");
  }

  /* ---------- Piezas comunes ---------- */

  function backBtn() {
    return h("button", {
      class: "icon-btn ob-back", type: "button", "aria-label": "Atrás",
      style: stepIdx === 0 ? "visibility:hidden" : null,
      html: UI.icon("back", 22), onclick: back
    });
  }

  function topBar() {
    var pct = Math.round((stepIdx + 1) / STEPS.length * 100);
    return h("div", { class: "ob-top" },
      backBtn(),
      h("div", { class: "ob-bar", role: "progressbar", "aria-valuenow": pct, "aria-valuemin": 0, "aria-valuemax": 100 },
        h("div", { class: "ob-bar-fill", style: "width:" + pct + "%" }))
    );
  }

  function onEnter(input, fn) {
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); input.blur(); fn(); }
    });
  }

  /* ---------- Paso 1: nombre ---------- */

  function viewName() {
    var btn = h("button", { class: "btn btn-primary", type: "button", onclick: next }, "Continuar");
    btn.disabled = !name.trim();
    var input = h("input", {
      class: "ob-name-input", type: "text", maxlength: "30", placeholder: "Tu nombre",
      autocomplete: "given-name", "aria-label": "Tu nombre", value: name,
      oninput: function () { name = input.value; btn.disabled = !name.trim(); }
    });
    onEnter(input, function () { if (name.trim()) next(); });
    setTimeout(function () { try { if (input.isConnected && !name) input.focus({ preventScroll: true }); } catch (e) { /* sin foco */ } }, 60);

    return h("section", { class: "ob" },
      topBar(),
      h("div", { class: "ob-body" },
        h("h1", { class: "ob-title" }, "Para empezar, ¿cómo ", h("span", { class: "ob-gold" }, "te llamas"), "?"),
        h("div", { class: "ob-name-wrap" }, input)
      ),
      h("div", { class: "ob-foot" }, btn)
    );
  }

  /* ---------- Paso 2: salario ---------- */

  function viewSalary() {
    var btn = h("button", { class: "btn btn-primary", type: "button", onclick: next });
    function paintBtn() { btn.textContent = !answered.salario ? "Más tarde →" : (salary > 0 ? "Continuar" : "Confirmar"); }
    paintBtn();

    var mi = amountInput({
      value: answered.salario ? salary : null, color: "var(--green)",
      onChange: function (n) {
        answered.salario = n !== null;
        salary = n || 0;
        fitSize(mi.input, mi.input.value.length, 34); paintBtn();
      }
    });
    fitSize(mi.input, mi.input.value.length, 34);
    onEnter(mi.input, next);

    return h("section", { class: "ob" },
      topBar(),
      h("div", { class: "ob-body" },
        h("h1", { class: "ob-title" }, "Para empezar, ingresa tu salario"),
        h("div", { class: "ob-ring ob-ring-salary" }, UI.ring({ size: 280, stroke: 24, segments: [], centerHtml: mi })),
        h("p", { class: "ob-hint" }, "Podrás cambiar este importe más tarde")
      ),
      h("div", { class: "ob-foot" }, btn)
    );
  }

  /* ---------- Pasos 3-7: presupuesto por categoría ---------- */

  function viewBudget(catId) {
    var cat = S.category(catId) || { id: catId, name: catId, icon: "dots", color: "#8F8579" };
    var color = cat.color;
    var isList = !!LIST_KIND[catId];

    // Fila superior de iconos: salario + las categorías de presupuesto
    var amtLabel = null;
    var cats = h("div", { class: "ob-cats" });
    ["salario"].concat(BUDGET_CATS).forEach(function (id, i) {
      var c = S.category(id) || { icon: "dots", color: "#8F8579" };
      var active = id === catId;
      var passed = id === "salario" ? true : BUDGET_CATS.indexOf(id) + 2 < stepIdx;
      var colored = active || (passed && isAnswered(id));
      var dot = h("span", {
        class: "ob-cat-dot" + (colored ? " on" : ""),
        style: colored ? "background:" + c.color : null,
        html: UI.icon(c.icon, 20), title: c.name
      });
      var amt = h("span", { class: "ob-cat-amt", style: active ? "color:" + color : null }, active && isAnswered(id) ? money(drafts[id] || 0) : "");
      if (active) amtLabel = amt;
      cats.appendChild(h("div", { class: "ob-cat" }, dot, amt));
    });

    // Anillo de "restante"
    var ringHost = h("div", { class: "ob-ring" });
    function drawRing() {
      var sum = 0;
      var segs = [];
      BUDGET_CATS.forEach(function (id) {
        var v = drafts[id] || 0;
        sum += v;
        if (v > 0) segs.push({ value: v, color: (S.category(id) || {}).color });
      });
      var remaining = salary - sum;
      var over = remaining < 0;
      var amount = h("div", { class: "ob-ring-amt" + (over ? " over" : "") }, money(Math.abs(remaining)));
      fitSize(amount, money(Math.abs(remaining)).length, 30);
      var center = h("div", { class: "ob-ring-center" },
        amount,
        h("div", { class: "ob-ring-lbl" + (over ? " over" : "") }, over ? "de exceso" : "restante")
      );
      ringHost.innerHTML = "";
      ringHost.appendChild(UI.ring({ size: 240, stroke: 22, segments: segs, total: Math.max(salary, sum), centerHtml: center }));
    }
    drawRing();

    var btn = h("button", { type: "button", onclick: next });
    function paintBtn() {
      var ok = isAnswered(catId);
      btn.textContent = ok ? "Confirmar" : "Más tarde →";
      btn.className = "btn " + (ok ? "ob-confirm" : "ob-later");
      btn.style.background = ok ? color : "";
    }
    paintBtn();

    function refresh() {
      drawRing();
      if (amtLabel) amtLabel.textContent = isAnswered(catId) ? money(drafts[catId] || 0) : "";
      paintBtn();
    }

    var header = h("div", { class: "row gap-12" },
      UI.catBadge(cat, 48),
      h("div", { class: "grow" },
        h("div", { class: "ob-card-name" }, cat.name),
        h("div", { class: "ob-card-sub" }, isList ? "Monto mensual" : "Presupuesto mensual")
      )
    );
    var card = h("div", { class: "card ob-card" }, header);

    if (isList) {
      card.appendChild(h("div", { class: "ob-subs-total", style: "color:" + color }, money(listTotal(catId)) + " al mes"));
      card.appendChild(buildGrid(catId, color));
    } else {
      var mi = amountInput({
        value: answered[catId] ? (drafts[catId] || 0) : null, color: color,
        onChange: function (n) {
          answered[catId] = n !== null;
          drafts[catId] = n || 0;
          fitSize(mi.input, mi.input.value.length, 40); refresh();
        }
      });
      fitSize(mi.input, mi.input.value.length, 40);
      onEnter(mi.input, next);
      card.appendChild(h("div", { class: "ob-card-input" }, mi));
    }

    return h("section", { class: "ob" },
      h("div", { class: "ob-top" }, backBtn(), cats),
      h("div", { class: "ob-body" },
        ringHost,
        card,
        h("p", { class: "ob-hint" }, "Podrás cambiar este importe más tarde")
      ),
      h("div", { class: "ob-foot" }, btn)
    );
  }

  /* ---------- Suscripciones: cuadrícula del catálogo + hoja de precio ---------- */

  /** Ítems a mostrar: el catálogo visible + servicios con importe cuyo ítem ya no está visible (ocultos o sueltos). */
  function gridItems(catId) {
    var kind = LIST_KIND[catId];
    var items = S.catalog(kind).slice();
    var seen = {};
    items.forEach(function (i) { seen[i.id] = true; });
    lists[catId].forEach(function (x) {
      if (seen[x.key]) return;
      var it = x.serviceId ? S.catalogItem(kind, x.serviceId) : null;
      items.push(it || { id: x.key, name: x.name, color: colorFor(x.name), logo: null, logoKind: null, orphan: true });
    });
    return items;
  }

  function removeFromList(catId, item) {
    UI.confirm(
      item.builtin ? "¿Quitar «" + item.name + "» de la lista? Podrás volver a mostrarlo con «Restaurar servicios»." : "¿Eliminar «" + item.name + "» de la lista?",
      { okLabel: item.builtin ? "Quitar" : "Eliminar", danger: true }
    ).then(function (ok) {
      if (!ok) return;
      var had = !!findSub(catId, item.id);
      if (had) lists[catId] = lists[catId].filter(function (x) { return x.key !== item.id; });
      if (!item.orphan) S.removeCatalogItem(LIST_KIND[catId], item.id);
      if (had) commitList(catId);
      paint();
    });
  }

  function editItem(catId, item) {
    App.catalog.editSheet(LIST_KIND[catId], item).then(function (res) {
      var sub = findSub(catId, item.id);
      if (sub) {
        var cur = S.catalogItem(LIST_KIND[catId], item.id);
        if (res) sub.name = res.name;                       // renombrado: el recurrente sigue al catálogo
        else if (!cur || cur.hidden) lists[catId] = lists[catId].filter(function (x) { return x !== sub; }); // eliminado desde la hoja
        else return paint();
        commitList(catId);
      }
      paint();
    });
  }

  function buildGrid(catId, color) {
    var wrap = h("div", { class: "ob-subs" });
    var hiddenCount = ((S.get().catalogs && S.get().catalogs[LIST_KIND[catId]]) || []).filter(function (x) { return x.builtin && x.hidden; }).length;

    var bar = h("div", { class: "ob-grid-bar" },
      h("button", { class: "ob-link", type: "button", onclick: function () { editMode = !editMode; paint(); } }, editMode ? "Listo" : "Editar lista"),
      hiddenCount ? h("button", {
        class: "ob-link ob-link-soft", type: "button",
        onclick: function () { S.restoreCatalog(LIST_KIND[catId]); UI.toast("Servicios restaurados"); paint(); }
      }, "Restaurar servicios") : null
    );
    wrap.appendChild(bar);

    var grid = h("div", { class: "ob-grid" });

    function tile(item) {
      var sub = findSub(catId, item.id);
      var btn = h("button", {
        class: "ob-tile" + (sub ? " sel" : ""), type: "button",
        style: sub ? "border-color:" + color : null,
        onclick: function () {
          if (!editMode) openPriceSheet(catId, item, color);
          else if (item.orphan) openPriceSheet(catId, item, color);
          else editItem(catId, item);
        }
      },
        UI.brandBadge(item, 48),
        h("span", { class: "ob-tile-name" }, item.name),
        h("span", { class: "ob-tile-amt", style: "color:" + color }, sub ? money(sub.amount) : ""),
        h("span", { class: "ob-tile-day" }, sub ? "Día " + (sub.day || subDay()) : "")
      );
      var x = editMode ? h("button", {
        class: "ob-tile-x", type: "button", "aria-label": "Quitar " + item.name + " de la lista",
        html: UI.icon("close", 14), onclick: function () { removeFromList(catId, item); }
      }) : null;
      return h("div", { class: "ob-tile-wrap" }, btn, x);
    }

    gridItems(catId).forEach(function (it) { grid.appendChild(tile(it)); });

    // Siempre al final: crear un servicio nuevo (nombre, color e imagen) y pedir su precio
    grid.appendChild(h("div", { class: "ob-tile-wrap" },
      h("button", {
        class: "ob-tile ob-tile-new", type: "button",
        onclick: function () {
          App.catalog.editSheet(LIST_KIND[catId]).then(function (it) { if (it) openPriceSheet(catId, it, color); });
        }
      },
        h("span", { class: "ob-tile-plus", html: UI.icon("plus", 22) }),
        h("span", { class: "ob-tile-name" }, "+ Nuevo"),
        h("span", { class: "ob-tile-amt" }, ""),
        h("span", { class: "ob-tile-day" }, "")
      )
    ));
    wrap.appendChild(grid);
    return wrap;
  }

  /** Hoja para fijar/editar el precio mensual de un servicio del catálogo. Un servicio suelto (antiguo, sin catálogo) pide también el nombre. */
  function openPriceSheet(catId, item, color) {
    var key = item.id;
    var orphan = !!item.orphan;
    var ex = findSub(catId, key);
    var sh = null;

    var nameIn = orphan ? h("input", {
      class: "input", type: "text", maxlength: "30", placeholder: "Nombre del servicio",
      "aria-label": "Nombre del servicio", value: ex ? ex.name : item.name
    }) : null;
    var mi = UI.moneyInput({ value: ex ? ex.amount : 0, color: color });
    fitSize(mi.input, 0, 40);
    mi.input.addEventListener("input", function () { fitSize(mi.input, mi.input.value.length, 40); });

    // Fecha del próximo pago: por defecto hoy + 6 días; al editar, la próxima fecha según su dayOfMonth
    var todayStr = U.today();
    var dateIn = h("input", {
      class: "input", type: "date", "aria-label": "Próximo pago", min: todayStr,
      value: ex ? nextPayDate(ex.day || subDay()) : U.addDays(todayStr, 6)
    });
    var repeatTxt = h("p", { class: "ob-sheet-repeat" });
    function validDate() {
      var v = dateIn.value;
      return /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= todayStr && U.toDateStr(U.parseDate(v)) === v ? v : "";
    }
    function paintRepeat() {
      var v = validDate();
      repeatTxt.textContent = v ? "Se repetirá el día " + U.parseDate(v).getDate() + " de cada mes" : "Elige una fecha válida";
    }
    dateIn.addEventListener("input", paintRepeat);
    dateIn.addEventListener("change", paintRepeat);
    paintRepeat();

    function save() {
      var amt = mi.getValue();
      var nm = orphan ? nameIn.value.trim() : item.name;
      if (orphan && !nm) { UI.toast("Escribe el nombre del servicio"); return; }
      if (amt <= 0) { UI.toast("Indica el precio mensual"); return; }
      var date = validDate();
      if (!date) { UI.toast("Indica la fecha del próximo pago"); return; }
      var day = U.parseDate(date).getDate();
      var created = createdAtFor(date);
      var found = findSub(catId, key);
      if (found) { found.name = nm; found.amount = amt; found.day = day; found.createdAt = created; }
      else lists[catId].push({ key: key, serviceId: orphan ? null : key, name: nm, amount: amt, day: day, createdAt: created });
      if (sh) sh.close();
      commitList(catId);
      paint();
    }
    function remove() {
      lists[catId] = lists[catId].filter(function (x) { return x.key !== key; });
      if (sh) sh.close();
      commitList(catId);
      paint();
    }

    onEnter(mi.input, save);
    var actions = h("div", { class: "sheet-actions" });
    if (ex) actions.appendChild(h("button", { class: "btn btn-secondary", type: "button", onclick: remove }, "Quitar"));
    actions.appendChild(h("button", { class: "btn btn-primary", type: "button", onclick: save }, "Guardar"));

    var content = h("div", {},
      nameIn ? h("label", { class: "field" }, h("span", { class: "label" }, "Nombre"), nameIn) : null,
      h("div", { class: "label ob-sheet-label" }, "Precio mensual"),
      h("div", { class: "ob-sheet-money" }, mi),
      h("label", { class: "field ob-sheet-date" }, h("span", { class: "label" }, "Próximo pago"), dateIn, repeatTxt),
      actions
    );
    sh = UI.sheet({ title: ex ? ex.name : item.name, content: content });
    setTimeout(function () {
      try { (nameIn || mi.input).focus({ preventScroll: true }); } catch (e) { /* sin foco */ }
    }, 320);
  }

  /* ---------- Paso 8: resumen ---------- */

  function viewSummary() {
    var a = S.analysis();
    var model = App.sankey.fromBudget();
    var hasFlow = !App.sankey.isEmpty(model);

    var flow = h("div", { class: "card ob-flow-card" },
      h("div", { class: "sk-head" },
        h("h3", { class: "ob-card-title" }, "Adónde va tu dinero"),
        hasFlow ? App.sankey.expandButton(function () { App.sankey.openFullscreen(model, "Adónde va tu dinero"); }) : null
      )
    );
    if (a.salary > 0) {
      flow.appendChild(h("p", { class: "ob-remaining" },
        a.remaining >= 0 ? "Te quedan " : "Te pasas ",
        h("strong", { class: a.remaining >= 0 ? "pos" : "neg" }, money(Math.abs(a.remaining))),
        " cada mes."
      ));
    } else {
      flow.appendChild(h("p", { class: "ob-remaining" }, (answered.salario ? "Indicaste un salario de " + money(0) + ". Puedes cambiarlo después desde Presupuesto." : "Aún no indicaste tu salario. Puedes añadirlo después desde Presupuesto.")));
    }
    if (hasFlow) flow.appendChild(App.sankey.render({ columns: model.columns, links: model.links, height: 300 }));

    function items(list, cls, mark, emptyText) {
      var box = h("div", { class: "ob-items" });
      if (!list.length) box.appendChild(h("p", { class: "ob-empty" }, emptyText));
      list.forEach(function (it) {
        box.appendChild(h("div", { class: "ob-item" },
          h("span", { class: "ob-item-ic " + cls, html: mark }),
          h("div", { class: "grow" },
            h("div", { class: "ob-item-title" }, it.title),
            h("div", { class: "ob-item-text" }, it.text)
          )
        ));
      });
      return box;
    }

    return h("section", { class: "ob" },
      topBar(),
      h("div", { class: "ob-body" },
        h("h1", { class: "ob-title ob-title-sm" }, "Análisis de tu presupuesto"),
        flow,
        h("h3", { class: "ob-sec" }, "Puntos fuertes ", h("span", { class: "ob-item-ic ok sm", html: UI.icon("check", 14) })),
        items(a.strengths, "ok", UI.icon("check", 16), "Aún no hay puntos fuertes: ajusta tu presupuesto para conseguirlos."),
        h("h3", { class: "ob-sec" }, "Puntos a vigilar ", h("span", { class: "ob-item-ic warn sm" }, "!")),
        items(a.warnings, "warn", "!", "Todo en orden, no hay nada que vigilar.")
      ),
      h("div", { class: "ob-foot" }, h("button", { class: "btn btn-primary", type: "button", onclick: next }, "Continuar"))
    );
  }

  /* ---------- Paso 9: final (proyección a 30 años + puntuación) ---------- */

  function futureValue(annual, years) {
    if (annual <= 0) return 0;
    return annual * (Math.pow(1 + ANNUAL_RATE, years) - 1) / ANNUAL_RATE;
  }

  function growthSvg(annual) {
    var W = 320, H = 170, pl = 8, pr = 8, pt = 30, pb = 8;
    var final30 = futureValue(annual, 30);
    var max = final30 > 0 ? final30 : 1;
    var pts = [];
    for (var y = 0; y <= 30; y++) {
      var x = pl + (W - pl - pr) * y / 30;
      var yy = pt + (H - pt - pb) * (1 - futureValue(annual, y) / max);
      pts.push([x, yy]);
    }
    var line = pts.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1); }).join(" ");
    var area = line + " L" + pts[30][0].toFixed(1) + " " + (H - pb) + " L" + pts[0][0].toFixed(1) + " " + (H - pb) + " Z";
    var end = pts[30];
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Ahorro acumulado a 30 años: ' + U.esc(money(final30)) + '">' +
      '<defs><linearGradient id="obGrow" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" style="stop-color:var(--accent-2)" stop-opacity=".45"/><stop offset="1" style="stop-color:var(--accent-2)" stop-opacity="0"/></linearGradient></defs>' +
      '<line x1="' + pl + '" y1="' + (H - pb) + '" x2="' + (W - pr) + '" y2="' + (H - pb) + '" style="stroke:var(--line)" stroke-width="2"/>' +
      '<path d="' + area + '" fill="url(#obGrow)"/>' +
      '<path d="' + line + '" fill="none" style="stroke:var(--accent)" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<circle cx="' + end[0].toFixed(1) + '" cy="' + end[1].toFixed(1) + '" r="6" style="fill:var(--card);stroke:var(--accent)" stroke-width="3.5"/>' +
      '<text x="' + (end[0] - 4).toFixed(1) + '" y="' + (end[1] - 12).toFixed(1) + '" text-anchor="end" ' +
      'style="font-size:17px;font-weight:800;fill:var(--accent)">' + U.esc(money(final30)) + '</text>' +
      '</svg>';
  }

  function gaugeSvg(score) {
    var r = 90, cx = 110, cy = 112;
    var d = "M " + (cx - r) + " " + cy + " A " + r + " " + r + " 0 0 1 " + (cx + r) + " " + cy;
    return '<svg viewBox="0 0 220 134" role="img" aria-label="Puntuación financiera ' + score + ' de 100">' +
      '<path d="' + d + '" pathLength="100" fill="none" style="stroke:var(--line)" stroke-width="16" stroke-linecap="round"/>' +
      (score > 0 ? '<path d="' + d + '" pathLength="100" fill="none" style="stroke:var(--accent-2)" stroke-width="16" stroke-linecap="round" stroke-dasharray="' + score + ' 100"/>' : '') +
      '<text x="' + cx + '" y="' + (cy - 12) + '" text-anchor="middle" style="font-size:54px;font-weight:900;letter-spacing:-2px;fill:var(--accent)">' + score + '</text>' +
      '<text x="' + cx + '" y="' + (cy + 12) + '" text-anchor="middle" style="font-size:13px;font-weight:700;fill:var(--muted)">de 100</text>' +
      '</svg>';
  }

  function viewFinal() {
    var a = S.analysis();
    var annual = Math.max(0, a.remaining) * 12;
    var sub = annual > 0
      ? "Ahorrando " + money(a.remaining) + " al mes con un 7% anual compuesto, en 30 años podrías acumular " + money(futureValue(annual, 30)) + "."
      : "Ajusta tu presupuesto para que cada mes te sobre algo y empieces a ahorrar.";

    return h("section", { class: "ob" },
      topBar(),
      h("div", { class: "ob-body" },
        h("h1", { class: "ob-title" }, "Tu ahorro puede llevarte lejos."),
        h("p", { class: "ob-sub" }, sub),
        h("div", { class: "card ob-chart" },
          h("div", { html: growthSvg(annual) }),
          h("div", { class: "ob-axis" },
            h("span", {}, "Día 1"), h("span", {}, "10 años"), h("span", {}, "20 años"), h("span", {}, "30 años"))
        ),
        h("div", { class: "card ob-gauge" },
          h("div", { class: "ob-gauge-title" }, "Puntuación financiera"),
          h("div", { html: gaugeSvg(a.score) })
        )
      ),
      h("div", { class: "ob-foot" }, h("button", { class: "btn btn-primary", type: "button", onclick: finish }, "Empezar"))
    );
  }

  /* ---------- Pintado ---------- */

  function paint() {
    if (!rootEl) return;
    var key = STEPS[stepIdx];
    var node;
    if (key === "name") node = viewName();
    else if (key === "salary") node = viewSalary();
    else if (BUDGET_CATS.indexOf(key) >= 0) node = viewBudget(key);
    else if (key === "summary") node = viewSummary();
    else node = viewFinal();
    rootEl.innerHTML = "";
    rootEl.appendChild(node);
  }

  App.screens.onboarding = {
    render: function (root) {
      rootEl = root;
      if (!inited) { hydrate(); inited = true; }
      paint();
    }
  };
})();
