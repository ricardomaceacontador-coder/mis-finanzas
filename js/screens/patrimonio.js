window.App = window.App || {};
App.screens = App.screens || {};

/* Pantalla Patrimonio: total, tarjetas de cuenta, distribución (treemap) y flujo de alta/detalle de cuentas. */
(function () {
  var U = App.utils;
  var UI = App.ui;
  var S = App.store;
  var h = U.h;

  var HIDE_KEY = "misfinanzas.ocultar";

  var TYPES = [
    { key: "cuenta",    label: "Cuenta",    plural: "Cuentas",     sub: "Cuenta corriente, de nómina o billetera digital", color: "#003366", fg: "#FFFFFF" },
    { key: "ahorro",    label: "Ahorro",    plural: "Ahorros",     sub: "Cuenta de ahorros, CDT o fondo de reserva",       color: "#2E8B57", fg: "#FFFFFF" },
    { key: "inversion", label: "Inversión", plural: "Inversiones", sub: "Acciones, fondos, fiducias, cripto…",             color: "#D3D3D3", fg: "#000000" },
    { key: "efectivo",  label: "Efectivo",  plural: "Efectivo",    sub: "Dinero en mano, alcancía, vales",                 color: "#F5F5DC", fg: "#000000" }
  ];
  // Treemap "por cuenta": mismos tonos de la paleta, con el color de texto legible sobre cada uno
  var SOFT_COLORS = [
    { color: "#003366", fg: "#FFFFFF" }, { color: "#2E8B57", fg: "#FFFFFF" },
    { color: "#D3D3D3", fg: "#000000" }, { color: "#F5F5DC", fg: "#000000" }
  ];

  var PALETTE = ["#003366", "#2E8B57", "#8B6D3A", "#2E7D4F", "#1464A5", "#820AD1", "#D8232A", "#E8B923", "#1FA896", "#3A3A3A"];

  var distMode = "tipo"; // "tipo" | "cuenta" (se conserva entre re-renders)

  /* ---------- Utilidades ---------- */

  function isHidden() {
    try { return localStorage.getItem(HIDE_KEY) === "1"; } catch (e) { return false; }
  }
  function setHidden(v) {
    try { localStorage.setItem(HIDE_KEY, v ? "1" : "0"); } catch (e) { /* sin almacenamiento */ }
  }

  function norm(s) {
    return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  }

  function rgb(hex) {
    var m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || ""));
    if (!m) return null;
    var s = m[1];
    if (s.length === 3) s = s.charAt(0) + s.charAt(0) + s.charAt(1) + s.charAt(1) + s.charAt(2) + s.charAt(2);
    return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
  }
  function shade(hex, amt) { // amt < 0 oscurece mezclando con negro
    var c = rgb(hex);
    if (!c) return hex;
    var f = 1 + amt;
    return "rgb(" + c.map(function (v) { return Math.max(0, Math.min(255, Math.round(v * f))); }).join(",") + ")";
  }
  function isLight(hex) {
    var c = rgb(hex);
    if (!c) return false;
    return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255 > 0.68;
  }

  function typeInfo(key) {
    for (var i = 0; i < TYPES.length; i++) if (TYPES[i].key === key) return TYPES[i];
    return TYPES[0];
  }

  function amt(text, cls) { return h("span", { class: "amt" + (cls ? " " + cls : "") }, text); }

  /* ---------- Tarjeta de cuenta ---------- */

  var THEME_IDS = ["bancolombia", "nequi", "davivienda", "daviplata", "bbva", "cash", "generic"];

  /** Banco del catálogo de una cuenta: por institutionId; si no, intenta casar por nombre (cuentas antiguas). */
  function bankFor(acc) {
    if (!acc) return null;
    if (acc.institutionId) {
      var b = S.catalogItem("banks", acc.institutionId);
      if (b) return b;
    }
    var all = (S.get().catalogs && S.get().catalogs.banks) || [];
    var n = norm(acc.name).trim();
    if (!n) return null;
    var i, found = null;
    for (i = 0; i < all.length; i++) {
      if (norm(all[i].name).trim() === n && !all[i].hidden) return all[i];
      if (norm(all[i].name).trim() === n && !found) found = all[i];
    }
    return found;
  }

  /** Diseño efectivo: cardTheme propio de la cuenta > theme del banco > generic. */
  function simpleStyle() {
    try { return typeof App.store.settings === "function" && (App.store.settings() || {}).cardStyle === "simple"; } catch (e) { return false; }
  }

  function themeFor(acc) {
    if (simpleStyle()) return "generic"; // estilo "simple": solo el color de la cuenta
    if (acc && THEME_IDS.indexOf(acc.cardTheme) >= 0) return acc.cardTheme;
    var b = bankFor(acc);
    return b && THEME_IDS.indexOf(b.theme) >= 0 ? b.theme : "generic";
  }

  function buildCard(acc, balance, asDiv) {
    var color = acc.color || PALETTE[0];
    var money = U.money(balance);
    var theme = themeFor(acc);
    var bank = bankFor(acc);
    var showLogo = bank && bank.logoKind === "image" && bank.logo;
    var el = h(asDiv ? "div" : "button", {
      class: "pat-card pat-t-" + theme + (theme === "generic" && isLight(color) ? " dark-text" : "") + (money.length > 12 ? " long" : ""),
      type: asDiv ? null : "button",
      style: "--pc:" + color + ";--pc2:" + shade(color, -0.3),
      "aria-label": acc.name + ", " + money
    },
      h("span", { class: "pat-card-top" },
        showLogo ? UI.brandBadge(bank, 22) : null,
        h("span", { class: "pat-card-name" }, acc.name)
      ),
      h("span", { class: "pat-chip" }),
      h("span", { class: "pat-card-bal" }, amt(money))
    );
    return el;
  }

  /* ---------- Treemap ---------- */

  /** Reparte el rectángulo (unidades arbitrarias) entre los items (ordenados desc) dividiendo en dos mitades de suma parecida. */
  function layout(items, x, y, w, hh, out) {
    if (!items.length) return;
    if (items.length === 1) { out.push({ item: items[0], x: x, y: y, w: w, h: hh }); return; }
    var total = items.reduce(function (a, i) { return a + i.value; }, 0);
    var acc = 0, idx = 1, best = Infinity;
    for (var k = 1; k < items.length; k++) {
      acc += items[k - 1].value;
      var diff = Math.abs(total / 2 - acc);
      if (diff < best) { best = diff; idx = k; }
    }
    var a = items.slice(0, idx), b = items.slice(idx);
    var sa = a.reduce(function (s, i) { return s + i.value; }, 0);
    var ratio = total > 0 ? sa / total : 0.5;
    if (w >= hh) {
      layout(a, x, y, w * ratio, hh, out);
      layout(b, x + w * ratio, y, w * (1 - ratio), hh, out);
    } else {
      layout(a, x, y, w, hh * ratio, out);
      layout(b, x, y + hh * ratio, w, hh * (1 - ratio), out);
    }
  }

  function pctText(v, total) {
    var p = total > 0 ? v / total * 100 : 0;
    if (p > 0 && p < 1) return "<1%";
    return Math.round(p) + "%";
  }

  /** Formato compacto: "CO$4,04 M" / "CO$850 k". */
  function moneyCompact(n) {
    function t(x) { return String(Math.round(x * 100) / 100).replace(".", ","); }
    if (n >= 1e6) return "CO$" + t(n / 1e6) + " M";
    if (n >= 1e3) return "CO$" + Math.round(n / 1e3) + " k";
    return U.money(n);
  }

  /** Elige texto y tamaño de fuente del importe para que quepa en un bloque de ancho w (px del layout). */
  function fitAmount(value, w, base) {
    var avail = Math.max(10, w - 24);
    var full = U.money(value);
    var CH = 0.58; // ancho medio de un carácter, relativo al tamaño de fuente
    var size = base;
    var text = full;
    if (full.length * size * CH > avail) {
      text = moneyCompact(value);
      size = Math.max(9, Math.min(base, avail / (text.length * CH)));
    }
    return { text: text, size: Math.round(size * 10) / 10 };
  }

  function buildTreemap(mode) {
    var accounts = S.get().accounts;
    var items = [];
    var negatives = false;
    if (mode === "tipo") {
      TYPES.forEach(function (t, i) {
        var sum = 0;
        accounts.forEach(function (a) {
          if ((a.type || "cuenta") === t.key) sum += Math.max(0, S.accountBalance(a.id));
        });
        if (sum > 0) items.push({ label: t.plural, value: sum, color: t.color, fg: t.fg });
      });
    } else {
      accounts.forEach(function (a, i) {
        var b = S.accountBalance(a.id);
        if (b < 0) negatives = true;
        if (b > 0) {
          var sc = SOFT_COLORS[items.length % SOFT_COLORS.length];
          items.push({ label: a.name, value: b, color: sc.color, fg: sc.fg });
        }
      });
    }
    if (mode === "tipo") {
      accounts.forEach(function (a) { if (S.accountBalance(a.id) < 0) negatives = true; });
    }

    var wrap = h("div", {});
    if (!items.length) {
      wrap.appendChild(h("div", { class: "card-soft center muted" }, "Aún no hay saldo positivo para repartir."));
      return wrap;
    }
    items.sort(function (a, b) { return b.value - a.value; });
    var total = items.reduce(function (s, i) { return s + i.value; }, 0);
    var W = 340, H = 280;
    var rects = [];
    layout(items, 0, 0, W, H, rects);

    var box = h("div", { class: "pat-treemap" });
    rects.forEach(function (r) {
      var it = r.item;
      var big = r.w >= 90 && r.h >= 54;
      var mid = !big && r.w >= 56 && r.h >= 36;
      var label = it.label + " · " + pctText(it.value, total);
      var fit = big || mid ? fitAmount(it.value, r.w, big ? 18 : 12) : null;
      var inner = h("div", {
        class: "pat-block" + (big ? " big" : mid ? " mid" : " tiny"),
        title: label + " (" + U.money(it.value) + ")",
        style: "background:linear-gradient(145deg," + it.color + "," + shade(it.color, -0.14) + ");color:" + it.fg
      },
        fit ? h("span", { class: "pat-block-amt", style: "font-size:" + fit.size + "px" }, amt(fit.text)) : null,
        big || mid ? h("span", { class: "pat-block-name" }, label) : null
      );
      box.appendChild(h("div", {
        class: "pat-cell",
        style: "left:" + (r.x / W * 100).toFixed(3) + "%;top:" + (r.y / H * 100).toFixed(3) + "%;width:" + (r.w / W * 100).toFixed(3) + "%;height:" + (r.h / H * 100).toFixed(3) + "%"
      }, inner));
    });
    wrap.appendChild(box);
    if (negatives) wrap.appendChild(h("p", { class: "pat-note" }, "Las cuentas con saldo negativo no aparecen en la distribución."));
    return wrap;
  }

  /* ---------- Piezas de formulario compartidas ---------- */

  function swatches(current, onPick, extra) {
    var colors = PALETTE.slice();
    if (extra && colors.indexOf(extra) < 0) colors.unshift(extra);
    if (current && colors.indexOf(current) < 0) colors.unshift(current);
    var wrap = h("div", { class: "pat-swatches", role: "radiogroup", "aria-label": "Color" });
    colors.forEach(function (c) {
      var b = h("button", {
        class: "pat-swatch" + (c === current ? " active" : ""),
        type: "button", role: "radio", "aria-label": "Color " + c, "aria-checked": c === current ? "true" : "false",
        style: "background:" + c,
        html: UI.icon("check", 18),
        onclick: function () {
          Array.prototype.forEach.call(wrap.children, function (x) { x.classList.remove("active"); x.setAttribute("aria-checked", "false"); });
          b.classList.add("active");
          b.setAttribute("aria-checked", "true");
          onPick(c);
        }
      });
      wrap.appendChild(b);
    });
    return wrap;
  }

  function typeChips(current, onPick) {
    var wrap = h("div", { class: "chips pat-type-chips" });
    TYPES.forEach(function (t) {
      var b = h("button", {
        class: "chip" + (t.key === current ? " active" : ""), type: "button",
        onclick: function () {
          Array.prototype.forEach.call(wrap.children, function (x) { x.classList.remove("active"); });
          b.classList.add("active");
          onPick(t.key);
        }
      }, t.label);
      wrap.appendChild(b);
    });
    return wrap;
  }

  /* ---------- Flujo: agregar una cuenta ---------- */

  var STEP_TITLES = ["Nombre de la cuenta", "Tipo de cuenta", "Saldo actual", "Color"];

  function openAddFlow() {
    var data = { name: "", type: "cuenta", color: PALETTE[0], bankColor: null, institutionId: null, balance: 0 };
    var step = 1;
    var editMode = false;
    var sh = UI.sheet({ title: STEP_TITLES[0], content: "" });

    function frame(inner) {
      return h("div", { class: "pat-flow" },
        h("div", { class: "row gap-12 pat-flow-top" },
          step > 1 ? h("button", {
            class: "icon-btn", type: "button", "aria-label": "Atrás", html: UI.icon("back", 20),
            onclick: function () { step--; show(); }
          }) : null,
          h("div", { class: "grow" }, UI.progress(step / 4 * 100))
        ),
        inner
      );
    }

    function show() {
      sh.setTitle(STEP_TITLES[step - 1]);
      var inner = step === 1 ? step1() : step === 2 ? step2() : step === 3 ? step3() : step4();
      sh.setContent(frame(inner));
    }

    function pick(bank) {
      data.name = String(bank.name).slice(0, 40);
      data.color = bank.color || PALETTE[0];
      data.bankColor = data.color;
      data.institutionId = bank.id;
      data.type = bank.theme === "cash" ? "efectivo" : "cuenta";
      step = 2;
      show();
    }

    function hasHiddenBuiltin() {
      var all = (S.get().catalogs && S.get().catalogs.banks) || [];
      return all.some(function (b) { return b.builtin && b.hidden; });
    }

    function step1() {
      var list = h("div", { class: "list pat-banklist" });
      var input = h("input", { type: "text", placeholder: "Busca o crea tu tarjeta...", autocomplete: "off", "aria-label": "Buscar o crear cuenta" });
      var search = h("label", { class: "search", html: UI.icon("search", 18) }, input);
      var linkEdit = h("button", { class: "pat-link", type: "button" });
      var restoreHolder = h("div", {});

      function createBank() {
        var raw = input.value.trim();
        var p = App.catalog.editSheet("banks", { name: raw });
        p.then(function (item) { if (item) pick(item); else paint(); });
      }

      function removeBank(b) {
        UI.confirm(
          b.builtin ? "¿Quitar «" + b.name + "» de la lista? Podrás volver a mostrarlo con «Restaurar bancos»."
                    : "¿Eliminar «" + b.name + "» de la lista?",
          { title: "Quitar banco", okLabel: b.builtin ? "Quitar" : "Eliminar", cancelLabel: "Cancelar", danger: true }
        ).then(function (ok) {
          if (!ok) return;
          S.removeCatalogItem("banks", b.id);
          paint();
        });
      }

      function editBank(b) {
        App.catalog.editSheet("banks", b).then(function () { paint(); });
      }

      function paint() {
        var q = norm(input.value.trim());
        list.innerHTML = "";
        linkEdit.textContent = editMode ? "Listo" : "Editar lista";
        restoreHolder.innerHTML = "";
        if (hasHiddenBuiltin()) {
          restoreHolder.appendChild(h("button", {
            class: "pat-link pat-link-restore", type: "button",
            onclick: function () { S.restoreCatalog("banks"); paint(); UI.toast("Bancos restaurados"); }
          }, "Restaurar bancos"));
        }
        S.catalog("banks").filter(function (b) { return norm(b.name).indexOf(q) >= 0; }).forEach(function (b) {
          var open = function () { if (editMode) editBank(b); else pick(b); };
          list.appendChild(h("div", {
            class: "list-item tappable pat-bank-row", role: "button", tabindex: "0",
            onclick: open,
            onkeydown: function (e) { if (e.key === "Enter") open(); }
          },
            UI.brandBadge(b, 44),
            h("div", { class: "list-main" }, h("div", { class: "list-title pat-bank-name" }, b.name)),
            editMode ? h("button", {
              class: "icon-btn pat-bank-del", type: "button", "aria-label": "Quitar " + b.name, html: UI.icon("trash", 18),
              onclick: function (e) { e.stopPropagation(); removeBank(b); }
            }) : null
          ));
        });
        var raw = input.value.trim();
        list.appendChild(h("div", {
          class: "list-item tappable", role: "button", tabindex: "0",
          onclick: createBank,
          onkeydown: function (e) { if (e.key === "Enter") createBank(); }
        },
          h("span", { class: "badge pat-custom-badge", style: "width:44px;height:44px", html: UI.icon("plus", 20) }),
          h("div", { class: "list-main" },
            h("div", { class: "list-title" }, "+ Crear un banco o cuenta"),
            h("div", { class: "pat-wrap-sub" }, raw
              ? "Crear «" + raw + "» con su color, imagen y diseño"
              : "O agrega algo distinto: efectivo, vales de comida, cuenta conjunta…")
          )
        ));
      }

      linkEdit.addEventListener("click", function () { editMode = !editMode; paint(); });
      input.addEventListener("input", paint);
      input.addEventListener("keydown", function (e) {
        if (e.key !== "Enter") return;
        e.preventDefault();
        var q = norm(input.value.trim());
        var first = S.catalog("banks").filter(function (b) { return norm(b.name).indexOf(q) >= 0; })[0];
        if (first && q) { if (!editMode) pick(first); } else createBank();
      });
      paint();
      return h("div", {},
        h("div", { class: "row-between pat-list-head" },
          h("div", { class: "pat-list-title" }, "Elige tu banco"),
          linkEdit
        ),
        search,
        restoreHolder,
        h("div", { class: "mt-16" }, list)
      );
    }

    function step2() {
      var list = h("div", { class: "list" });
      TYPES.forEach(function (t) {
        list.appendChild(h("div", {
          class: "list-item tappable", role: "button", tabindex: "0",
          onclick: function () { data.type = t.key; step = 3; show(); },
          onkeydown: function (e) { if (e.key === "Enter") { data.type = t.key; step = 3; show(); } }
        },
          h("span", { class: "badge", style: "width:40px;height:40px;background:" + t.color + ";color:" + t.fg, html: UI.icon(t.key === "efectivo" ? "cash" : t.key === "inversion" ? "trend" : t.key === "ahorro" ? "wallet" : "bank", 20) }),
          h("div", { class: "list-main" },
            h("div", { class: "list-title" }, t.label),
            h("div", { class: "pat-wrap-sub" }, t.sub)
          ),
          data.type === t.key ? h("span", { class: "pat-tick", html: UI.icon("check", 20) }) : null
        ));
      });
      return h("div", {},
        h("p", { class: "muted pat-step-hint" }, "¿Qué tipo de cuenta es " + data.name + "?"),
        list
      );
    }

    function step3() {
      var mi = UI.moneyInput({ value: data.balance, color: data.color, onChange: function (v) { data.balance = v; } });
      setTimeout(function () { try { mi.input.focus(); } catch (e) { /* sin foco */ } }, 320);
      return h("div", {},
        h("p", { class: "muted pat-step-hint" }, "¿Cuánto tienes hoy en " + data.name + "?"),
        h("div", { class: "card pat-balance-card" }, mi),
        h("div", { class: "mt-16" },
          h("button", { class: "btn btn-primary", type: "button", onclick: function () { data.balance = mi.getValue(); step = 4; show(); } }, "Continuar")
        ),
        h("p", { class: "pat-note" }, "Déjalo en cero si la cuenta está vacía.")
      );
    }

    function step4() {
      var holder = h("div", { class: "pat-preview" + (isHidden() ? " pat-hide" : "") });
      function paintPreview() {
        holder.innerHTML = "";
        holder.appendChild(buildCard({ name: data.name, color: data.color, institutionId: data.institutionId }, data.balance, true));
      }
      paintPreview();
      var themed = themeFor({ name: data.name, institutionId: data.institutionId }) !== "generic";
      return h("div", {},
        holder,
        h("div", { class: "label mt-16" }, "Elige un color"),
        swatches(data.color, function (c) { data.color = c; paintPreview(); }, data.bankColor),
        themed ? h("p", { class: "pat-note" }, "El diseño de la tarjeta lo define el banco; el color se usa en listas y movimientos.") : null,
        h("div", { class: "mt-24" },
          h("button", {
            class: "btn btn-primary", type: "button",
            onclick: function () {
              S.addAccount({ name: data.name, type: data.type, color: data.color, initialBalance: data.balance, institutionId: data.institutionId || undefined });
              sh.close();
              UI.toast("Cuenta creada");
            }
          }, "Crear cuenta")
        )
      );
    }

    show();
  }

  /* ---------- Detalle de cuenta ---------- */

  function movementRow(t, accId) {
    var cat = t.categoryId ? S.category(t.categoryId) : null;
    var badge, title, sign;
    if (t.type === "transfer") {
      var out = t.accountId === accId;
      var other = S.account(out ? t.toAccountId : t.accountId);
      badge = UI.catBadge({ icon: "swap", color: "#2E6DA4" }, 40);
      title = (out ? "Transferencia a " : "Transferencia de ") + (other ? other.name : "otra cuenta");
      sign = out ? -1 : 1;
    } else {
      badge = UI.catBadge(cat || { icon: "dots", color: "#8F8579" }, 40);
      title = cat ? cat.name : "Sin categoría";
      sign = t.type === "income" ? 1 : -1;
    }
    var sub = U.fmtDate(t.date) + (t.note ? " · " + t.note : "");
    return h("div", { class: "list-item" },
      badge,
      h("div", { class: "list-main" },
        h("div", { class: "list-title" }, title),
        h("div", { class: "list-sub" }, sub)
      ),
      h("div", { class: "list-amount " + (sign > 0 ? "pos" : "neg") },
        amt((sign > 0 ? "+" : "−") + U.money(t.amount).replace("−", ""))
      )
    );
  }

  function openDetail(accId) {
    var acc = S.account(accId);
    if (!acc) return;
    var legacyBank = bankFor(acc);
    var d = {
      name: acc.name, type: acc.type || "cuenta", color: acc.color || PALETTE[0], initial: acc.initialBalance || 0,
      institutionId: legacyBank ? legacyBank.id : null,
      cardTheme: THEME_IDS.indexOf(acc.cardTheme) >= 0 ? acc.cardTheme : null
    };
    var balance = S.accountBalance(accId);

    var nameInput = h("input", { class: "input", type: "text", value: acc.name, maxlength: "40", "aria-label": "Nombre de la cuenta" });

    // Vista previa de la tarjeta + selector de banco y diseño
    var previewHolder = h("div", { class: "pat-preview pat-detail-preview" });
    var themeGrid = h("div", { class: "cat-themes pat-themes", role: "radiogroup", "aria-label": "Diseño de tarjeta" });
    var bankSelect = h("select", { class: "select", "aria-label": "Banco" });

    function currentAcc() {
      return { name: nameInput.value.trim() || d.name, color: d.color, institutionId: d.institutionId, cardTheme: d.cardTheme };
    }
    function paintPreview() {
      previewHolder.innerHTML = "";
      previewHolder.appendChild(buildCard(currentAcc(), balance, true));
    }
    function paintThemes() {
      var cur = themeFor(currentAcc());
      themeGrid.innerHTML = "";
      App.catalog.cardThemes.forEach(function (t) {
        var on = cur === t.id;
        themeGrid.appendChild(h("button", {
          type: "button", class: "cat-theme" + (on ? " on" : ""), role: "radio",
          "aria-checked": on ? "true" : "false", "aria-label": t.label,
          onclick: function () { d.cardTheme = t.id; paintThemes(); paintPreview(); }
        },
          h("span", { class: "cat-theme-card cat-theme-" + t.id, style: "--cat-c:" + d.color },
            h("span", { class: "cat-theme-chip" })),
          h("span", { class: "cat-theme-label" }, t.label)
        ));
      });
    }
    function fillBankSelect() {
      bankSelect.innerHTML = "";
      bankSelect.appendChild(h("option", { value: "" }, "Sin banco"));
      var banks = S.catalog("banks").slice();
      var cur = d.institutionId ? S.catalogItem("banks", d.institutionId) : null;
      if (cur && banks.indexOf(cur) < 0 && banks.every(function (b) { return b.id !== cur.id; })) banks.unshift(cur);
      banks.forEach(function (b) {
        var o = h("option", { value: b.id }, b.name);
        if (b.id === d.institutionId) o.selected = true;
        bankSelect.appendChild(o);
      });
      if (!d.institutionId) bankSelect.value = "";
    }
    bankSelect.addEventListener("change", function () {
      d.institutionId = bankSelect.value || null;
      d.cardTheme = null; // vuelve al diseño del banco elegido
      paintThemes(); paintPreview();
    });
    nameInput.addEventListener("input", paintPreview);
    fillBankSelect(); paintThemes(); paintPreview();
    var mi = UI.moneyInput({ value: d.initial, onChange: function (v) { d.initial = v; } });

    var txs = S.get().transactions
      .map(function (t, i) { return { t: t, i: i }; })
      .filter(function (x) { return x.t.accountId === accId || x.t.toAccountId === accId; })
      .sort(function (a, b) { return a.t.date < b.t.date ? 1 : a.t.date > b.t.date ? -1 : b.i - a.i; })
      .slice(0, 10)
      .map(function (x) { return x.t; });

    var sh;
    var content = h("div", { class: "pat-detail" + (isHidden() ? " pat-hide" : "") },
      h("div", { class: "center pat-detail-head" },
        h("div", { class: "pat-detail-label" }, "Saldo actual"),
        h("div", { class: "pat-detail-bal " + (balance < 0 ? "neg" : "") }, amt(U.money(balance)))
      ),
      previewHolder,
      h("div", { class: "field" }, h("span", { class: "label" }, "Nombre"), nameInput),
      h("div", { class: "field" }, h("span", { class: "label" }, "Banco"), bankSelect),
      simpleStyle()
        ? h("p", { class: "pat-note" }, "Estás usando tarjetas simples. Cámbialo en Configuración → Diseño.")
        : h("div", { class: "field" }, h("span", { class: "label" }, "Diseño de tarjeta"), themeGrid),
      h("div", { class: "field" }, h("span", { class: "label" }, "Tipo"), typeChips(d.type, function (k) { d.type = k; })),
      h("div", { class: "field" }, h("span", { class: "label" }, "Color"), swatches(d.color, function (c) { d.color = c; paintThemes(); paintPreview(); })),
      h("div", { class: "field" },
        h("span", { class: "label" }, "Saldo inicial"),
        h("div", { class: "card-soft" }, mi),
        h("p", { class: "pat-note" }, "El saldo actual se calcula con este saldo inicial más tus movimientos.")
      ),
      h("button", {
        class: "btn btn-primary", type: "button",
        onclick: function () {
          var name = nameInput.value.trim();
          if (!name) { UI.toast("Pon un nombre a la cuenta"); nameInput.focus(); return; }
          S.updateAccount(accId, { name: name.slice(0, 40), type: d.type, color: d.color, initialBalance: mi.getValue(), institutionId: d.institutionId || null, cardTheme: d.cardTheme || null });
          sh.close();
          UI.toast("Cuenta actualizada");
        }
      }, "Guardar cambios"),
      h("button", {
        class: "btn btn-ghost pat-delete", type: "button",
        onclick: function () {
          UI.confirm(
            "¿Eliminar «" + acc.name + "»? Sus ingresos y gastos se conservan, pero quedarán sin cuenta asignada. " +
            "Las transferencias que la involucran se borrarán. Esta acción no se puede deshacer.",
            { title: "Eliminar cuenta", okLabel: "Eliminar", cancelLabel: "Cancelar", danger: true }
          ).then(function (ok) {
            if (!ok) return;
            S.deleteAccount(accId);
            sh.close();
            UI.toast("Cuenta eliminada");
          });
        }
      }, h("span", { html: UI.icon("trash", 18) }), "Eliminar cuenta"),
      h("div", { class: "section-title" }, "Últimos movimientos"),
      txs.length
        ? h("div", { class: "list" }, txs.map(function (t) { return movementRow(t, accId); }))
        : h("div", { class: "card-soft center muted" }, "Esta cuenta aún no tiene movimientos.")
    );

    sh = UI.sheet({ title: acc.name, content: content });
  }

  /* ---------- Render ---------- */

  function render(root) {
    root.classList.add("pat");
    if (isHidden()) root.classList.add("pat-hide");

    var accounts = S.get().accounts;
    var total = S.netWorth();
    var digits = U.money(Math.abs(total)).replace("CO$", "");

    // Cabecera
    var eye = h("button", {
      class: "pat-eye", type: "button", "aria-pressed": isHidden() ? "true" : "false",
      html: UI.icon("eye", 16) + "<span>Vista previa</span>",
      onclick: function () {
        var v = !root.classList.contains("pat-hide");
        root.classList.toggle("pat-hide", v);
        setHidden(v);
        eye.setAttribute("aria-pressed", v ? "true" : "false");
      }
    });
    root.appendChild(h("div", { class: "pat-head" },
      h("div", { class: "pat-head-label" }, "Patrimonio total"),
      h("div", { class: "pat-total" + (digits.length > 11 ? " long" : "") },
        h("span", { class: "pat-pill" }, "CO$"),
        amt((total < 0 ? "−" : "") + digits, "pat-total-num")
      ),
      eye
    ));

    // Tarjetas
    var grid = h("div", { class: "pat-grid" });
    accounts.forEach(function (a) {
      var card = buildCard(a, S.accountBalance(a.id), false);
      card.addEventListener("click", function () { openDetail(a.id); });
      grid.appendChild(card);
    });
    grid.appendChild(h("button", { class: "pat-card pat-add", type: "button", onclick: openAddFlow },
      h("span", { class: "pat-add-icon", html: UI.icon("plus", 22) }),
      h("span", { class: "pat-add-text" }, "Agregar una cuenta")
    ));
    root.appendChild(grid);

    // Distribución
    root.appendChild(h("div", { class: "section-title" }, "Distribución"));
    if (!accounts.length) {
      root.appendChild(UI.emptyState({
        icon: "wallet",
        title: "Aún no tienes cuentas",
        text: "Agrega tu primera cuenta para ver cómo se reparte tu patrimonio.",
        actionLabel: "Agregar una cuenta",
        onAction: openAddFlow
      }));
      return;
    }

    var holder = h("div", {});
    function paintDist() { holder.innerHTML = ""; holder.appendChild(buildTreemap(distMode)); }
    var btnTipo = h("button", { type: "button", class: distMode === "tipo" ? "active" : "", onclick: function () { setMode("tipo"); } }, "Categoría");
    var btnCuenta = h("button", { type: "button", class: distMode === "cuenta" ? "active" : "", onclick: function () { setMode("cuenta"); } }, "Cuenta");
    function setMode(m) {
      distMode = m;
      btnTipo.classList.toggle("active", m === "tipo");
      btnCuenta.classList.toggle("active", m === "cuenta");
      paintDist();
    }
    paintDist();
    root.appendChild(h("div", { class: "segmented pat-seg" }, btnTipo, btnCuenta));
    root.appendChild(h("div", { class: "mt-16" }, holder));
  }

  App.screens.patrimonio = { render: render };
})();
