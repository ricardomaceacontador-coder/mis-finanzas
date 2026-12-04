window.App = window.App || {};

/*
 * App.store: datos + cálculos. Persistencia en localStorage["misfinanzas.v1"].
 * (Para pruebas se puede definir App.STORAGE_KEY ANTES de cargar este archivo.)
 */
App.store = (function () {
  var U = App.utils;
  var KEY = App.STORAGE_KEY || "misfinanzas.v1";
  var state = null;
  var listeners = [];
  var lastSaveError = null;

  /* ---------- Estado inicial ---------- */

  function defaultCategories() {
    return [
      { id: "salario",       name: "Salario",       icon: "cash",   color: "#2E7D4F", kind: "income",  budget: 0 },
      { id: "alquiler",      name: "Alquiler",      icon: "home",   color: "#8B6914", kind: "expense", budget: 0 },
      { id: "suscripciones", name: "Suscripciones", icon: "tv",     color: "#8C7CE0", kind: "expense", budget: 0 },
      { id: "servicios",     name: "Servicios",     icon: "bolt",   color: "#E08A2E", kind: "expense", budget: 0 },
      { id: "transporte",    name: "Transporte",    icon: "car",    color: "#0B5CAB", kind: "expense", budget: 0 },
      { id: "supermercado",  name: "Supermercado",  icon: "cart",   color: "#1FA896", kind: "expense", budget: 0 },
      { id: "restaurantes",  name: "Restaurantes",  icon: "fork",   color: "#C8694E", kind: "expense", budget: 0 },
      { id: "ocio",          name: "Ocio",          icon: "star",   color: "#E0A030", kind: "expense", budget: 0 },
      { id: "salud",         name: "Salud",         icon: "heart",  color: "#D9668A", kind: "expense", budget: 0 },
      { id: "otros",         name: "Otros",         icon: "dots",   color: "#8F8579", kind: "expense", budget: 0 },
      // v1.4: préstamos a personas (no son consumo ni ingreso real; ver isLoanCategory)
      { id: "prestamo_out",  name: "Préstamo",      icon: "handshake", color: "#6B7FA6", kind: "expense", budget: 0 },
      { id: "prestamo_in",   name: "Préstamo",      icon: "handshake", color: "#6B7FA6", kind: "income",  budget: 0 }
    ];
  }

  var LOAN_OUT = "prestamo_out";
  var LOAN_IN = "prestamo_in";

  /** true si la categoría es de préstamo a personas (prestamo_out / prestamo_in). */
  function isLoanCategory(id) { return id === LOAN_OUT || id === LOAN_IN; }

  /** Migración: añade las categorías de préstamo que falten (sin duplicar) y fuerza su presupuesto a 0. */
  function ensureLoanCategories(s) {
    defaultCategories().forEach(function (dc) {
      if (!isLoanCategory(dc.id)) return;
      var found = null;
      for (var i = 0; i < s.categories.length; i++) if (s.categories[i] && s.categories[i].id === dc.id) { found = s.categories[i]; break; }
      if (!found) s.categories.push(dc);
      else found.budget = 0;
    });
  }

  /** Migración: si falta la categoría "servicios", se inserta tras "suscripciones" (o al final). */
  function ensureServiciosCategory(s) {
    for (var i = 0; i < s.categories.length; i++) if (s.categories[i] && s.categories[i].id === "servicios") return;
    var dc = null;
    defaultCategories().forEach(function (c) { if (c.id === "servicios") dc = c; });
    var pos = -1;
    for (var j = 0; j < s.categories.length; j++) if (s.categories[j] && s.categories[j].id === "suscripciones") { pos = j; break; }
    if (pos < 0) s.categories.push(dc);
    else s.categories.splice(pos + 1, 0, dc);
  }

  // Categorías de pagos periódicos ("bill"): suscripciones y servicios
  var BILL_CATS = ["suscripciones", "servicios"];
  function isBillCategory(id) { return BILL_CATS.indexOf(id) >= 0; }

  /* ---------- Catálogos (suscripciones, servicios y bancos) ---------- */

  var CATALOG_KINDS = ["subs", "servs", "banks"];

  // [id, nombre, color] (sin logo)
  var SERVS_BUILTIN = [
    ["energia",        "Energía",        "#F2B705"],
    ["agua",           "Agua",           "#2B8FD6"],
    ["gas",            "Gas natural",    "#E0702E"],
    ["internet",       "Internet",       "#6B5BD6"],
    ["movil",          "Plan móvil",     "#1FA896"],
    ["television",     "Televisión",     "#C8694E"],
    ["administracion", "Administración", "#8B6914"],
    ["aseo",           "Aseo",           "#5E9E3A"]
  ];

  // [id, nombre, color de marca, logo mono (archivo en assets/logos sin .svg) o null]
  var SUBS_BUILTIN = [
    ["netflix",    "Netflix",        "#E50914", "netflix"],
    ["disneyplus", "Disney+",        "#113CCF", null],
    ["spotify",    "Spotify",        "#1DB954", "spotify"],
    ["hbomax",     "HBO Max",        "#5822B4", "hbomax"],
    ["primevideo", "Prime Video",    "#00A8E1", "primevideo"],
    ["youtube",    "YouTube Premium", "#FF0000", "youtube"],
    ["duolingo",   "Duolingo",       "#58CC02", "duolingo"],
    ["strava",     "Strava",         "#FC4C02", "strava"],
    ["smartfit",   "Smart Fit",      "#F5B400", null],
    ["bodytech",   "Bodytech",       "#E30613", null],
    ["rappipro",   "Rappi Pro",      "#FF441F", null],
    ["icloud",     "iCloud",         "#3693F3", "icloud"],
    ["googleone",  "Google One",     "#4285F4", null],
    ["xbox",       "Xbox Game Pass", "#107C10", "xbox"]
  ];

  // [id, nombre, color, theme] (ningún banco tiene logo incluido)
  var BANKS_BUILTIN = [
    ["cash",             "Efectivo",            "#2E7D4F", "cash"],
    ["bancolombia",      "Bancolombia",         "#1B2A5C", "bancolombia"],
    ["nequi",            "Nequi",               "#7B2D8E", "nequi"],
    ["davivienda",       "Davivienda",          "#E1251B", "davivienda"],
    ["daviplata",        "Daviplata",           "#E8344E", "daviplata"],
    ["bbva",             "BBVA",                "#1464A5", "bbva"],
    ["nubank",           "Nubank",              "#820AD1", "generic"],
    ["bancodebogota",    "Banco de Bogotá",     "#003F87", "generic"],
    ["bancodeoccidente", "Banco de Occidente",  "#00539F", "generic"],
    ["bancopopular",     "Banco Popular",       "#00A651", "generic"],
    ["scotiabank",       "Scotiabank Colpatria", "#EC111A", "generic"],
    ["bancocajasocial",  "Banco Caja Social",   "#0072CE", "generic"],
    ["avvillas",         "AV Villas",           "#1B9E3E", "generic"],
    ["itau",             "Itaú",                "#EC7000", "generic"],
    ["lulobank",         "Lulo Bank",           "#C6E200", "generic"],
    ["rappipay",         "RappiPay",            "#FF441F", "generic"],
    ["bancofalabella",   "Banco Falabella",     "#6A9A1F", "generic"]
  ];

  /** Builtin recién creados de un catálogo. */
  function builtinList(kind) {
    if (kind === "subs") {
      return SUBS_BUILTIN.map(function (r) {
        return {
          id: r[0], name: r[1], color: r[2],
          logo: r[3] ? "assets/logos/" + r[3] + ".svg" : null,
          logoKind: r[3] ? "mono" : null,
          builtin: true, hidden: false
        };
      });
    }
    if (kind === "servs") {
      return SERVS_BUILTIN.map(function (r) {
        return { id: r[0], name: r[1], color: r[2], logo: null, logoKind: null, builtin: true, hidden: false };
      });
    }
    return BANKS_BUILTIN.map(function (r) {
      return {
        id: r[0], name: r[1], color: r[2], logo: null, logoKind: null,
        theme: r[3], builtin: true, hidden: false
      };
    });
  }

  function builtinCatalogs() { return { subs: builtinList("subs"), servs: builtinList("servs"), banks: builtinList("banks") }; }

  /**
   * Garantiza state.catalogs: crea el objeto si falta (migración), repara ítems inválidos,
   * quita ids duplicados y añade los builtin que falten (sin tocar los ya existentes,
   * ocultos o editados por el usuario).
   */
  function syncCatalogs(s) {
    if (!s.catalogs || typeof s.catalogs !== "object" || Array.isArray(s.catalogs)) s.catalogs = {};
    var fresh = builtinCatalogs();
    CATALOG_KINDS.forEach(function (kind) {
      var src = Array.isArray(s.catalogs[kind]) ? s.catalogs[kind] : [];
      var seen = {};
      var list = [];
      src.forEach(function (it) {
        if (!it || typeof it !== "object" || !it.id || seen[it.id]) return;
        seen[it.id] = true;
        if (typeof it.name !== "string") it.name = String(it.id);
        if (!it.color) it.color = "#8F8579";
        if (!it.logo) { it.logo = null; it.logoKind = null; }
        else if (it.logoKind !== "mono" && it.logoKind !== "image") it.logoKind = "image";
        it.builtin = !!it.builtin;
        it.hidden = !!it.hidden;
        if (kind === "banks" && !it.theme) it.theme = "generic";
        list.push(it);
      });
      fresh[kind].forEach(function (b) { if (!seen[b.id]) { seen[b.id] = true; list.push(b); } });
      s.catalogs[kind] = list;
    });
  }

  /* ---------- Ajustes (v1.2) ---------- */

  var SETTING_OPTIONS = {
    theme: ["light", "dark", "system", "schedule"],
    accent: ["navy", "sea", "gold", "green", "blue", "purple", "terracotta"],
    fontScale: [1, 1.12, 1.25],
    cardStyle: ["themed", "simple"]
  };

  function defaultSettings() {
    return {
      theme: "light",
      scheduleFrom: "19:00",
      scheduleTo: "06:00",
      accent: "navy",
      fontScale: 1,
      cardStyle: "themed",
      hideAmountsOnStart: false,
      // Avisos de pagos próximos (js/avisos.js)
      notifyEnabled: false,
      notifyDaysBefore: 1,
      notifyTime: "09:00",
      // Marca de migración a la paleta v2 (el acento por defecto pasó de gold a navy); ver normSettings
      paletteV2: true
    };
  }

  function validTime(v) {
    return typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
  }

  /** Valida un valor de ajuste. Devuelve { ok, value } (value ya normalizado). */
  function checkSetting(key, value) {
    if (SETTING_OPTIONS[key]) {
      var n = key === "fontScale" ? Number(value) : value;
      return SETTING_OPTIONS[key].indexOf(n) >= 0 ? { ok: true, value: n } : { ok: false };
    }
    if (key === "scheduleFrom" || key === "scheduleTo" || key === "notifyTime") return validTime(value) ? { ok: true, value: value } : { ok: false };
    if (key === "hideAmountsOnStart" || key === "notifyEnabled" || key === "paletteV2") return typeof value === "boolean" ? { ok: true, value: value } : { ok: false };
    if (key === "notifyDaysBefore") {
      return typeof value === "number" && isFinite(value) && Math.floor(value) === value && value >= 0 && value <= 7
        ? { ok: true, value: value } : { ok: false };
    }
    return { ok: false };
  }

  /** Devuelve ajustes completos y válidos (rellena lo que falte o sea inválido con los defaults). */
  function normSettings(src) {
    var out = defaultSettings();
    if (src && typeof src === "object" && !Array.isArray(src)) {
      Object.keys(out).forEach(function (k) {
        if (!(k in src)) return;
        var c = checkSetting(k, src[k]);
        if (c.ok) out[k] = c.value;
      });
      // Migración única a la paleta v2: el antiguo acento por defecto (gold) pasa a navy.
      // Con la marca paletteV2 ya puesta no se toca (una elección posterior de gold se respeta).
      if (src.paletteV2 !== true) {
        if (src.accent === "gold") out.accent = "navy";
        out.paletteV2 = true;
      }
    }
    return out;
  }

  function defaultState() {
    return {
      version: 1,
      profile: { name: "", onboarded: false, createdAt: new Date().toISOString() },
      categories: defaultCategories(),
      accounts: [],
      transactions: [],
      recurring: [],
      goals: [],
      loans: [],
      catalogs: builtinCatalogs(),
      settings: defaultSettings()
    };
  }

  /** Completa lo que falte en un estado cargado (por si viene de una versión antigua o incompleta). */
  function normalize(s) {
    var d = defaultState();
    if (!s || typeof s !== "object" || Array.isArray(s)) return d;
    s.version = 1;
    if (!s.profile || typeof s.profile !== "object") s.profile = d.profile;
    if (typeof s.profile.name !== "string") s.profile.name = "";
    s.profile.onboarded = !!s.profile.onboarded;
    if (!s.profile.createdAt) s.profile.createdAt = d.profile.createdAt;
    ["categories", "accounts", "transactions", "recurring", "goals", "loans"].forEach(function (k) {
      if (!Array.isArray(s[k])) s[k] = d[k];
    });
    if (!s.categories.length) s.categories = d.categories;
    ensureLoanCategories(s);
    ensureServiciosCategory(s);
    syncCatalogs(s);
    s.settings = normSettings(s.settings);
    return s;
  }

  /* ---------- Persistencia ---------- */

  function load() {
    var raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { return defaultState(); }
    if (!raw) return defaultState();
    try {
      return normalize(JSON.parse(raw));
    } catch (e) {
      // JSON corrupto: guardamos una copia por si hay que rescatarla y arrancamos limpio
      console.warn("[store] Datos corruptos en localStorage, se reinicia el estado.", e);
      try { localStorage.setItem(KEY + ".corrupto", raw); } catch (e2) { /* sin espacio: se ignora */ }
      return defaultState();
    }
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      lastSaveError = null;
      return true;
    } catch (e) {
      // Cuota llena (p. ej. demasiadas fotos de metas) o almacenamiento bloqueado
      lastSaveError = e;
      console.warn("[store] No se pudo guardar en localStorage.", e);
      return false;
    }
  }

  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  function notify() {
    listeners.slice().forEach(function (fn) {
      try { fn(state); } catch (e) { console.error("[store] error en suscriptor", e); }
    });
  }

  /* ---------- API básica ---------- */

  /** Estado actual. No mutar directamente: usar update(). */
  function get() { return state; }

  /** fn(copia) muta una copia del estado; luego se guarda y se avisa a los suscriptores. Devuelve lo que devuelva fn. */
  function update(fn) {
    var copy = clone(state);
    var result = fn(copy);
    state = normalize(copy);
    save();
    notify();
    return result;
  }

  /** Devuelve una función para desuscribirse. */
  function subscribe(fn) {
    listeners.push(fn);
    return function () {
      var i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    };
  }

  /** Borra todo y vuelve al estado inicial. */
  function reset() {
    state = defaultState();
    save();
    notify();
  }

  /* ---------- Ajustes, copia de seguridad y borrado (v1.2) ---------- */

  var HIDE_KEY = "misfinanzas.ocultar";
  var PROJ_KEY = "misfinanzas.proyeccion";

  /** Objeto settings actual (no mutar: usar setSetting). */
  function settings() { return state.settings; }

  /** Cambia un ajuste si el valor es válido. Devuelve true/false. */
  function setSetting(key, value) {
    var c = checkSetting(key, value);
    if (!c.ok) return false;
    update(function (s) { s.settings[key] = c.value; });
    return true;
  }

  /** String JSON { app, version, exportedAt, state }. */
  function exportData() {
    return JSON.stringify({
      app: "misfinanzas",
      version: state.version,
      exportedAt: new Date().toISOString(),
      state: state
    }, null, 2);
  }

  /** Reemplaza el estado por el de un export. Devuelve { ok, error }. */
  function importData(text) {
    var data;
    try { data = JSON.parse(String(text)); } catch (e) { return { ok: false, error: "El archivo no es un JSON válido." }; }
    if (!data || typeof data !== "object" || data.app !== "misfinanzas") {
      return { ok: false, error: "El archivo no es una copia de seguridad de esta app." };
    }
    var st = data.state;
    if (!st || typeof st !== "object" || Array.isArray(st)) {
      return { ok: false, error: "La copia de seguridad no contiene datos." };
    }
    var previous = state;
    state = normalize(clone(st));
    if (!save()) {
      state = previous;
      return { ok: false, error: "No hay espacio suficiente para guardar los datos importados." };
    }
    notify();
    return { ok: true };
  }

  /** Borra todo (estado inicial, sin onboarding) y las claves auxiliares. */
  function wipeAll() {
    state = defaultState();
    try { localStorage.removeItem(HIDE_KEY); localStorage.removeItem(PROJ_KEY); } catch (e) { /* sin almacenamiento */ }
    save();
    notify();
  }

  function findById(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function category(id) { return findById(state.categories, id); }
  function account(id) { return findById(state.accounts, id); }
  function goal(id) { return findById(state.goals, id); }
  // Extras de lectura
  function transaction(id) { return findById(state.transactions, id); }
  function loan(id) { return findById(state.loans, id); }
  function recurringItem(id) { return findById(state.recurring, id); }

  /* ---------- Helpers genéricos de CRUD ---------- */

  function addTo(listName, item) {
    update(function (s) { s[listName].push(item); });
    return findById(state[listName], item.id);
  }

  function patchIn(listName, id, patch) {
    update(function (s) {
      var it = findById(s[listName], id);
      if (it) Object.assign(it, patch, { id: id });
    });
    return findById(state[listName], id);
  }

  function removeFrom(listName, id) {
    update(function (s) {
      s[listName] = s[listName].filter(function (x) { return x.id !== id; });
    });
  }

  function intAmount(n) { return Math.abs(Math.round(Number(n) || 0)); }

  /* ---------- Cálculos ---------- */

  function accountBalance(id) {
    var a = account(id);
    if (!a) return 0;
    var bal = a.initialBalance || 0;
    state.transactions.forEach(function (t) {
      if (t.type === "income" && t.accountId === id) bal += t.amount;
      else if (t.type === "expense" && t.accountId === id) bal -= t.amount;
      else if (t.type === "transfer") {
        if (t.accountId === id) bal -= t.amount;
        if (t.toAccountId === id) bal += t.amount;
      }
    });
    return bal;
  }

  function netWorth() {
    return state.accounts.reduce(function (sum, a) { return sum + accountBalance(a.id); }, 0);
  }

  function monthPrefix(y, m) {
    var d = new Date(y, m, 1);
    return d.getFullYear() + "-" + U.pad(d.getMonth() + 1);
  }

  /** Ingresos y gastos del mes (m: 0-11). Las transferencias no cuentan. */
  function monthTotals(y, m) {
    var p = monthPrefix(y, m);
    var out = { income: 0, expense: 0 };
    state.transactions.forEach(function (t) {
      if (U.ym(t.date) !== p || isLoanCategory(t.categoryId)) return;
      if (t.type === "income") out.income += t.amount;
      else if (t.type === "expense") out.expense += t.amount;
    });
    return out;
  }

  /** { [categoryId]: total gastado } del mes. */
  function spentByCategory(y, m) {
    var p = monthPrefix(y, m);
    var out = {};
    state.transactions.forEach(function (t) {
      if (t.type !== "expense" || U.ym(t.date) !== p || isLoanCategory(t.categoryId)) return;
      var k = t.categoryId || "otros";
      out[k] = (out[k] || 0) + t.amount;
    });
    return out;
  }

  function budgetTotal() {
    return state.categories.reduce(function (sum, c) {
      return sum + (c.kind === "expense" && !isLoanCategory(c.id) ? (c.budget || 0) : 0);
    }, 0);
  }

  /** Suma de recurrentes de ingreso activos; si no hay, el presupuesto de la categoría "salario". */
  function salary() {
    var total = 0;
    state.recurring.forEach(function (r) {
      if (r.type === "income" && r.active !== false) total += r.amount || 0;
    });
    if (total > 0) return total;
    var c = category("salario");
    return c ? (c.budget || 0) : 0;
  }

  /**
   * Recurrentes activos del mes m (0-11) con su estado: confirmed | pending | upcoming | overdue.
   * La transacción del mes se busca por (t.period || mes de t.date). Cada ítem: { recurring, date, status,
   * transactionId, bill, paidDate }. "overdue" solo en gastos de categoría bill (suscripciones/servicios):
   * fecha ya pasada sin pagar, o la de hoy si el recurrente la marcó en r.unpaid.
   */
  function recurringForMonth(y, m) {
    var p = monthPrefix(y, m);
    var dim = U.daysInMonth(y, m);
    var hoy = U.today();
    var list = [];
    state.recurring.forEach(function (r) {
      if (r.active === false) return;
      var day = Math.min(Math.max(1, r.dayOfMonth || 1), dim);
      var date = p + "-" + U.pad(day);
      var tx = null;
      for (var i = 0; i < state.transactions.length; i++) {
        var t = state.transactions[i];
        if (t.recurringId === r.id && (t.period || U.ym(t.date)) === p) { tx = t; break; }
      }
      if (!tx && r.createdAt) {
        var cd = new Date(r.createdAt);
        if (!isNaN(cd.getTime())) {
          var cDate = cd.getFullYear() + "-" + U.pad(cd.getMonth() + 1) + "-" + U.pad(cd.getDate());
          if (p < cDate.slice(0, 7)) return;
          if (p === cDate.slice(0, 7) && date < cDate) return;
        }
      }
      var bill = r.type === "expense" && isBillCategory(r.categoryId);
      var status;
      if (tx) status = "confirmed";
      else if (bill) {
        if (date < hoy) status = "overdue";
        else if (date === hoy) status = (Array.isArray(r.unpaid) && r.unpaid.indexOf(p) >= 0) ? "overdue" : "pending";
        else status = "upcoming";
      } else status = date <= hoy ? "pending" : "upcoming";
      list.push({ recurring: r, date: date, status: status, transactionId: tx ? tx.id : null, bill: bill, paidDate: tx ? tx.date : null });
    });
    list.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    return list;
  }

  /* ---------- Transacciones ---------- */

  function cleanPerson(p) { return String(p == null ? "" : p).trim().replace(/\s+/g, " "); }

  function normTx(t) {
    var out = {
      id: t.id || U.uid(),
      type: t.type === "income" || t.type === "transfer" ? t.type : "expense",
      amount: intAmount(t.amount),
      date: t.date || U.today(),
      categoryId: t.categoryId || "",
      accountId: t.accountId || "",
      toAccountId: t.toAccountId || "",
      note: t.note || "",
      recurringId: t.recurringId || ""
    };
    var person = cleanPerson(t.person);
    if (person) out.person = person;
    if (typeof t.period === "string" && /^\d{4}-\d{2}$/.test(t.period)) out.period = t.period; // mes al que corresponde el pago de un recurrente
    return out;
  }

  /**
   * Crea la transacción. Conserva `person` (recortado, espacios internos colapsados).
   * Si la categoría es de préstamo (isLoanCategory) y falta `person`, NO se guarda y devuelve null.
   */
  function addTransaction(t) {
    var tx = normTx(t || {});
    if (isLoanCategory(tx.categoryId) && !tx.person) return null;
    return addTo("transactions", tx);
  }

  /**
   * Modifica una transacción. `person` se recorta. Si el resultado final tiene categoría de préstamo
   * y quedaría sin persona, no se cambia nada y devuelve null (también null si el id no existe).
   */
  function updateTransaction(id, patch) {
    patch = Object.assign({}, patch);
    if ("amount" in patch) patch.amount = intAmount(patch.amount);
    if ("person" in patch) patch.person = cleanPerson(patch.person);
    var cur = findById(state.transactions, id);
    if (!cur) return null;
    var merged = Object.assign({}, cur, patch);
    if (isLoanCategory(merged.categoryId) && !cleanPerson(merged.person)) return null;
    update(function (s) {
      var it = findById(s.transactions, id);
      Object.assign(it, patch, { id: id });
      if ("person" in it && !it.person) delete it.person;
    });
    return findById(state.transactions, id);
  }

  function deleteTransaction(id) { removeFrom("transactions", id); }

  /**
   * Crea la transacción de un recurrente para la fecha dada (por defecto hoy).
   * Si ese mes ya estaba confirmado, devuelve la existente (no duplica).
   * Si el recurrente no tiene cuenta, usa la primera cuenta existente.
   */
  function confirmRecurring(recurringId, date) {
    var r = recurringItem(recurringId);
    if (!r) return null;
    date = date || U.today();
    var p = U.ym(date);
    for (var i = 0; i < state.transactions.length; i++) {
      var t = state.transactions[i];
      if (t.recurringId === recurringId && (t.period || U.ym(t.date)) === p) return t;
    }
    var accId = r.accountId || (state.accounts.length ? state.accounts[0].id : "");
    return addTransaction({
      type: r.type,
      amount: r.amount,
      date: date,
      categoryId: r.categoryId,
      accountId: accId,
      note: r.name,
      recurringId: r.id,
      period: p
    });
  }

  /**
   * Registra el pago real de un recurrente para el mes `period` ("YYYY-MM"). opts: { amount, accountId, date }.
   * Si ya hay transacción para ese period, la devuelve. amount 0 se permite (undefined usa r.amount);
   * date por defecto hoy (fecha real del pago). Quita period de r.unpaid.
   */
  function payRecurring(recurringId, period, opts) {
    var r = recurringItem(recurringId);
    if (!r || !/^\d{4}-\d{2}$/.test(String(period || ""))) return null;
    opts = opts || {};
    for (var i = 0; i < state.transactions.length; i++) {
      var t = state.transactions[i];
      if (t.recurringId === recurringId && (t.period || U.ym(t.date)) === period) return t;
    }
    var tx = normTx({
      type: r.type,
      amount: opts.amount === undefined || opts.amount === null ? r.amount : opts.amount,
      date: opts.date || U.today(),
      categoryId: r.categoryId,
      accountId: opts.accountId || r.accountId || (state.accounts.length ? state.accounts[0].id : ""),
      note: r.name,
      recurringId: r.id,
      period: period
    });
    update(function (s) {
      s.transactions.push(tx);
      var rr = findById(s.recurring, recurringId);
      if (rr && Array.isArray(rr.unpaid)) rr.unpaid = rr.unpaid.filter(function (x) { return x !== period; });
    });
    return findById(state.transactions, tx.id);
  }

  /** Marca el mes `period` del recurrente como "no pagado" (cuenta como vencido aunque sea hoy). Sin duplicar. */
  function markUnpaid(recurringId, period) {
    var r = recurringItem(recurringId);
    if (!r || !/^\d{4}-\d{2}$/.test(String(period || ""))) return null;
    update(function (s) {
      var rr = findById(s.recurring, recurringId);
      if (!Array.isArray(rr.unpaid)) rr.unpaid = [];
      if (rr.unpaid.indexOf(period) < 0) rr.unpaid.push(period);
    });
    return recurringItem(recurringId);
  }

  /** Pagos vencidos (status "overdue") desde 12 meses atrás hasta el mes actual, por fecha asc. */
  function overdueBills() {
    var now = new Date();
    var out = [];
    for (var k = 12; k >= 0; k--) {
      var d = new Date(now.getFullYear(), now.getMonth() - k, 1);
      recurringForMonth(d.getFullYear(), d.getMonth()).forEach(function (it) {
        if (it.status === "overdue") out.push(it);
      });
    }
    out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    return out;
  }

  /* ---------- Cuentas ---------- */

  function addAccount(a) {
    a = a || {};
    var acc = {
      id: a.id || U.uid(),
      name: a.name || "Cuenta",
      type: a.type || "cuenta",
      color: a.color || "#8B6D3A",
      initialBalance: Math.round(Number(a.initialBalance) || 0),
      createdAt: a.createdAt || new Date().toISOString()
    };
    if (a.institutionId) acc.institutionId = a.institutionId; // id del banco en catalogs.banks (opcional)
    return addTo("accounts", acc);
  }

  function updateAccount(id, patch) {
    patch = Object.assign({}, patch);
    if ("initialBalance" in patch) patch.initialBalance = Math.round(Number(patch.initialBalance) || 0);
    return patchIn("accounts", id, patch);
  }

  /**
   * Elimina la cuenta. Sus ingresos/gastos se conservan (siguen contando en presupuesto y stats)
   * pero quedan sin cuenta; las transferencias que la involucran se borran.
   */
  function deleteAccount(id) {
    update(function (s) {
      s.accounts = s.accounts.filter(function (a) { return a.id !== id; });
      s.transactions = s.transactions.filter(function (t) {
        return !(t.type === "transfer" && (t.accountId === id || t.toAccountId === id));
      });
      s.transactions.forEach(function (t) { if (t.accountId === id) t.accountId = ""; });
      s.recurring.forEach(function (r) { if (r.accountId === id) r.accountId = ""; });
    });
  }

  /* ---------- Metas ---------- */

  function addGoal(g) {
    g = g || {};
    return addTo("goals", {
      id: g.id || U.uid(),
      name: g.name || "Meta",
      target: intAmount(g.target),
      image: g.image || null,
      color: g.color || "#8B6D3A",
      deadline: g.deadline || null,
      contributions: Array.isArray(g.contributions) ? g.contributions : [],
      createdAt: g.createdAt || new Date().toISOString()
    });
  }

  function updateGoal(id, patch) {
    patch = Object.assign({}, patch);
    if ("target" in patch) patch.target = intAmount(patch.target);
    return patchIn("goals", id, patch);
  }

  function deleteGoal(id) { removeFrom("goals", id); }

  /** Total ahorrado. Acepta la meta o su id. */
  function goalSaved(g) {
    if (typeof g === "string") g = goal(g);
    if (!g || !g.contributions) return 0;
    return g.contributions.reduce(function (sum, c) { return sum + (c.amount || 0); }, 0);
  }

  /** Añade un aporte (date opcional, por defecto hoy). */
  function addContribution(goalId, amount, date) {
    update(function (s) {
      var g = findById(s.goals, goalId);
      if (g) g.contributions.push({ date: date || U.today(), amount: intAmount(amount) });
    });
    return goal(goalId);
  }

  /* ---------- Préstamos ---------- */

  function addLoan(l) {
    l = l || {};
    return addTo("loans", {
      id: l.id || U.uid(),
      name: l.name || "Préstamo",
      kind: l.kind === "me_deben" ? "me_deben" : "debo",
      amount: intAmount(l.amount),
      paid: intAmount(l.paid),
      note: l.note || "",
      createdAt: l.createdAt || new Date().toISOString()
    });
  }

  function updateLoan(id, patch) {
    patch = Object.assign({}, patch);
    if ("amount" in patch) patch.amount = intAmount(patch.amount);
    if ("paid" in patch) patch.paid = intAmount(patch.paid);
    return patchIn("loans", id, patch);
  }

  function deleteLoan(id) { removeFrom("loans", id); }

  /* ---------- Recurrentes ---------- */

  function addRecurring(r) {
    r = r || {};
    var rec = {
      id: r.id || U.uid(),
      type: r.type === "income" ? "income" : "expense",
      name: r.name || "Recurrente",
      amount: intAmount(r.amount),
      categoryId: r.categoryId || "",
      accountId: r.accountId || "",
      dayOfMonth: Math.min(31, Math.max(1, Math.round(Number(r.dayOfMonth) || 1))),
      active: r.active !== false,
      createdAt: r.createdAt || new Date().toISOString()
    };
    if (r.serviceId) rec.serviceId = r.serviceId; // id del servicio en catalogs.subs o catalogs.servs (opcional)
    if (Array.isArray(r.unpaid)) rec.unpaid = r.unpaid.slice(); // meses ("YYYY-MM") marcados como no pagados
    return addTo("recurring", rec);
  }

  function updateRecurring(id, patch) {
    patch = Object.assign({}, patch);
    if ("amount" in patch) patch.amount = intAmount(patch.amount);
    if ("dayOfMonth" in patch) patch.dayOfMonth = Math.min(31, Math.max(1, Math.round(Number(patch.dayOfMonth) || 1)));
    if ("unpaid" in patch && !Array.isArray(patch.unpaid)) delete patch.unpaid; // unpaid solo se conserva si es array
    return patchIn("recurring", id, patch);
  }

  function deleteRecurring(id) { removeFrom("recurring", id); }

  /* ---------- Categorías (extras) ---------- */

  function updateCategory(id, patch) {
    if (isLoanCategory(id)) {
      patch = Object.assign({}, patch);
      delete patch.budget; // las categorías de préstamo no se presupuestan
    }
    return patchIn("categories", id, patch);
  }

  /** Atajo para fijar el presupuesto mensual de una categoría. En categorías de préstamo no hace nada. */
  function setBudget(categoryId, amount) {
    if (isLoanCategory(categoryId)) return category(categoryId);
    return patchIn("categories", categoryId, { budget: intAmount(amount) });
  }

  /* ---------- Préstamos a personas (v1.4) ---------- */

  /** Clave de agrupación: sin mayúsculas, sin tildes, espacios colapsados. */
  function personKey(name) {
    return cleanPerson(name).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  }

  /** Transacciones de préstamo con persona, con su índice original. */
  function loanTxs() {
    var list = [];
    state.transactions.forEach(function (t, i) {
      if (isLoanCategory(t.categoryId) && personKey(t.person)) list.push({ t: t, i: i });
    });
    return list;
  }

  /** Más reciente primero (fecha desc; a igual fecha, la añadida más tarde). */
  function byRecent(a, b) {
    if (a.t.date !== b.t.date) return a.t.date < b.t.date ? 1 : -1;
    return b.i - a.i;
  }

  /** { lent, repaid } del mes (m: 0-11): prestado (prestamo_out) y cobrado (prestamo_in). */
  function loanMonthTotals(y, m) {
    var p = monthPrefix(y, m);
    var out = { lent: 0, repaid: 0 };
    state.transactions.forEach(function (t) {
      if (U.ym(t.date) !== p) return;
      if (t.categoryId === LOAN_OUT) out.lent += t.amount;
      else if (t.categoryId === LOAN_IN) out.repaid += t.amount;
    });
    return out;
  }

  /** [{ key, name, lent, repaid, balance, lastDate, count }] por balance desc (empate: último movimiento más reciente). */
  function people() {
    var map = {};
    var order = [];
    loanTxs().sort(byRecent).reverse().forEach(function (x) { // de más antiguo a más reciente
      var k = personKey(x.t.person);
      var p = map[k];
      if (!p) { p = map[k] = { key: k, name: "", lent: 0, repaid: 0, balance: 0, lastDate: "", count: 0 }; order.push(p); }
      if (x.t.categoryId === LOAN_OUT) p.lent += x.t.amount; else p.repaid += x.t.amount;
      p.name = cleanPerson(x.t.person); // al final queda la forma más reciente
      if (x.t.date > p.lastDate) p.lastDate = x.t.date;
      p.count++;
    });
    order.forEach(function (p) { p.balance = p.lent - p.repaid; });
    order.sort(function (a, b) {
      if (b.balance !== a.balance) return b.balance - a.balance;
      return a.lastDate < b.lastDate ? 1 : a.lastDate > b.lastDate ? -1 : 0;
    });
    return order;
  }

  /** Transacciones de la persona (ambos tipos), más reciente primero. Compara sin mayúsculas ni tildes. */
  function personLedger(name) {
    var k = personKey(name);
    if (!k) return [];
    return loanTxs().filter(function (x) { return personKey(x.t.person) === k; })
      .sort(byRecent).map(function (x) { return x.t; });
  }

  /** Nombres conocidos (forma más reciente de cada persona), para autocompletar. */
  function personNames() { return people().map(function (p) { return p.name; }); }

  /* ---------- Catálogos: API ---------- */

  function validKind(kind) { return CATALOG_KINDS.indexOf(kind) >= 0; }

  /** Ítems visibles (sin hidden) del catálogo "subs", "servs" o "banks". */
  function catalog(kind) {
    if (!validKind(kind)) return [];
    return state.catalogs[kind].filter(function (x) { return !x.hidden; });
  }

  /** Ítem por id (incluye ocultos). null si no existe. */
  function catalogItem(kind, id) {
    if (!validKind(kind) || !id) return null;
    return findById(state.catalogs[kind], id);
  }

  /** Versión original (de fábrica) de un builtin, o null si no es builtin. Sirve para "restaurar logo". */
  function catalogBuiltin(kind, id) {
    if (!validKind(kind)) return null;
    return findById(builtinList(kind), id);
  }

  /** Limpia los campos editables de un ítem. */
  function cleanCatalogFields(kind, it) {
    var out = {};
    if ("name" in it) out.name = String(it.name || "").trim();
    if ("color" in it) out.color = it.color || "#8F8579";
    if ("logo" in it || "logoKind" in it) {
      var logo = it.logo || null;
      out.logo = logo;
      out.logoKind = logo ? (it.logoKind === "mono" ? "mono" : "image") : null;
    }
    if (kind === "banks" && "theme" in it) out.theme = it.theme || "generic";
    return out;
  }

  /** Crea un ítem propio (builtin:false). Devuelve el ítem guardado. */
  function addCatalogItem(kind, item) {
    if (!validKind(kind)) return null;
    item = item || {};
    var base = { name: "Nuevo", color: "#8B6D3A", logo: null, logoKind: null };
    if (kind === "banks") base.theme = "generic";
    var it = Object.assign(base, cleanCatalogFields(kind, item));
    if (!it.name) it.name = "Nuevo";
    it.id = item.id && !catalogItem(kind, item.id) ? item.id : "u" + U.uid();
    it.builtin = false;
    it.hidden = false;
    update(function (s) { s.catalogs[kind].push(it); });
    return catalogItem(kind, it.id);
  }

  /** Modifica nombre/color/logo/logoKind/theme. id, builtin y hidden no se cambian por aquí. */
  function updateCatalogItem(kind, id, patch) {
    if (!validKind(kind)) return null;
    var clean = cleanCatalogFields(kind, patch || {});
    if ("name" in clean && !clean.name) delete clean.name;
    update(function (s) {
      var it = findById(s.catalogs[kind], id);
      if (it) Object.assign(it, clean);
    });
    return catalogItem(kind, id);
  }

  /** Builtin: se oculta (hidden:true). Propio: se borra. */
  function removeCatalogItem(kind, id) {
    if (!validKind(kind)) return;
    update(function (s) {
      var it = findById(s.catalogs[kind], id);
      if (!it) return;
      if (it.builtin) it.hidden = true;
      else s.catalogs[kind] = s.catalogs[kind].filter(function (x) { return x.id !== id; });
    });
  }

  /** Vuelve a mostrar los builtin ocultos. Devuelve cuántos restauró. */
  function restoreCatalog(kind) {
    if (!validKind(kind)) return 0;
    var n = 0;
    update(function (s) {
      s.catalogs[kind].forEach(function (it) { if (it.builtin && it.hidden) { it.hidden = false; n++; } });
    });
    return n;
  }

  /* ---------- Análisis del presupuesto ---------- */

  /** Mayor entre el presupuesto de la categoría y la suma de sus recurrentes activos de gasto. */
  function fixedFor(catId) {
    var c = category(catId);
    var budget = c ? (c.budget || 0) : 0;
    var rec = 0;
    state.recurring.forEach(function (r) {
      if (r.type === "expense" && r.active !== false && r.categoryId === catId) rec += r.amount || 0;
    });
    return Math.max(budget, rec);
  }

  /**
   * Reglas simples (lo usan onboarding y stats):
   *  - remaining = salario - presupuesto asignado; keepPct = remaining / salario
   *  - fixed = alquiler + suscripciones + servicios; peso sobre el salario
   *  - score 0-100: base 40 + ahorro (hasta 30) + gastos fijos (hasta 12)
   *                 + colchón para imprevistos (6) + metas (6) + presupuesto repartido (6)
   */
  function analysis() {
    var sal = salary();
    var fixed = fixedFor("alquiler") + fixedFor("suscripciones") + fixedFor("servicios");
    var budgeted = budgetTotal();
    var remaining = sal - budgeted;
    var keepPct = sal > 0 ? Math.round(remaining / sal * 100) : 0;
    var yearlySavings = remaining * 12;
    var fixedPct = sal > 0 ? fixed / sal : 0;
    var otros = category("otros");
    var hasMargin = sal > 0 && (remaining >= sal * 0.05 || (otros && otros.budget > 0));
    var hasGoals = state.goals.length > 0;
    var assigned = state.categories.filter(function (c) { return c.kind === "expense" && c.budget > 0 && !isLoanCategory(c.id); }).length;

    var strengths = [];
    var warnings = [];
    var score;

    if (sal <= 0) {
      score = 10;
      warnings.push({ title: "Sin salario definido", text: "Indica tu ingreso mensual para poder analizar tu presupuesto." });
    } else {
      score = 40;

      // Ahorro (% del salario que conserva)
      if (keepPct >= 30) { score += 30; strengths.push({ title: "Ahorro excelente", text: "Conservas el " + keepPct + "% de tu salario cada mes." }); }
      else if (keepPct >= 20) { score += 22; strengths.push({ title: "Buen ahorro", text: "Conservas el " + keepPct + "% de tu salario, por encima de la regla del 20%." }); }
      else if (keepPct >= 10) { score += 12; warnings.push({ title: "Ahorro justo", text: "Solo conservas el " + keepPct + "%. Intenta llegar al 20%." }); }
      else if (keepPct >= 0) { score += 4; warnings.push({ title: "Poco margen de ahorro", text: "Conservas el " + keepPct + "% de tu salario; casi todo está asignado." }); }
      else { score -= 20; warnings.push({ title: "Te pasas del salario", text: "Tu presupuesto supera tu salario en " + U.money(-remaining) + " al mes." }); }

      // Peso de los gastos fijos (alquiler + suscripciones + servicios)
      var fp = Math.round(fixedPct * 100);
      if (fixedPct <= 0.4) { score += 12; strengths.push({ title: "Gastos fijos ligeros", text: "Alquiler, suscripciones y servicios suman el " + fp + "% de tu salario." }); }
      else if (fixedPct <= 0.55) { score += 6; }
      else {
        if (fixedPct > 0.65) score -= 10;
        warnings.push({ title: "Gastos fijos pesados", text: "Alquiler, suscripciones y servicios suman el " + fp + "% de tu salario ("+ U.money(fixed) + ")." });
      }

      // Colchón para imprevistos
      if (hasMargin) { score += 6; strengths.push({ title: "Colchón para imprevistos", text: "Dejas margen libre para gastos inesperados." }); }
      else { score -= 4; warnings.push({ title: "Sin colchón", text: "No dejas margen para imprevistos. Reserva algo en «Otros»." }); }

      // Metas
      if (hasGoals) { score += 6; strengths.push({ title: "Tienes metas", text: "Ahorrar con un objetivo claro ayuda a mantener el rumbo." }); }
      else warnings.push({ title: "Aún sin metas", text: "Crea una meta de ahorro para darle destino a lo que te sobra." });

      // Presupuesto repartido
      if (assigned >= 3) score += 6;
      else warnings.push({ title: "Presupuesto incompleto", text: "Solo has presupuestado " + assigned + (assigned === 1 ? " categoría." : " categorías.") });
    }

    score = Math.max(0, Math.min(100, Math.round(score)));
    return {
      salary: sal,
      fixed: fixed,
      budgeted: budgeted,
      remaining: remaining,
      keepPct: keepPct,
      yearlySavings: yearlySavings,
      score: score,
      strengths: strengths,
      warnings: warnings
    };
  }

  /** Pasos para "Termina tu espacio": presupuesto, cuenta, movimiento, meta. */
  function setupProgress() {
    var steps = [
      { key: "presupuesto", label: "Crea tu presupuesto", done: budgetTotal() > 0 },
      { key: "cuenta", label: "Añade una cuenta", done: state.accounts.length > 0 },
      { key: "movimiento", label: "Registra un movimiento", done: state.transactions.length > 0 },
      { key: "meta", label: "Crea una meta", done: state.goals.length > 0 }
    ];
    var done = steps.filter(function (s) { return s.done; }).length;
    return { steps: steps, percent: Math.round(done / steps.length * 100) };
  }

  /* ---------- Arranque ---------- */
  state = load();
  // "Ocultar importes al abrir": deja el ojo de Patrimonio en oculto al arrancar
  if (state.settings.hideAmountsOnStart) {
    try { localStorage.setItem(HIDE_KEY, "1"); } catch (e) { /* sin almacenamiento */ }
  }

  return {
    settings: settings,
    setSetting: setSetting,
    exportData: exportData,
    importData: importData,
    wipeAll: wipeAll,
    get: get,
    update: update,
    subscribe: subscribe,
    reset: reset,
    category: category,
    account: account,
    goal: goal,
    accountBalance: accountBalance,
    netWorth: netWorth,
    monthTotals: monthTotals,
    spentByCategory: spentByCategory,
    budgetTotal: budgetTotal,
    salary: salary,
    recurringForMonth: recurringForMonth,
    confirmRecurring: confirmRecurring,
    isBillCategory: isBillCategory,
    payRecurring: payRecurring,
    markUnpaid: markUnpaid,
    overdueBills: overdueBills,
    addTransaction: addTransaction,
    updateTransaction: updateTransaction,
    deleteTransaction: deleteTransaction,
    addAccount: addAccount,
    updateAccount: updateAccount,
    deleteAccount: deleteAccount,
    addGoal: addGoal,
    updateGoal: updateGoal,
    deleteGoal: deleteGoal,
    addContribution: addContribution,
    goalSaved: goalSaved,
    addLoan: addLoan,
    updateLoan: updateLoan,
    deleteLoan: deleteLoan,
    addRecurring: addRecurring,
    updateRecurring: updateRecurring,
    deleteRecurring: deleteRecurring,
    analysis: analysis,
    setupProgress: setupProgress,
    // Extras
    transaction: transaction,
    loan: loan,
    recurringItem: recurringItem,
    updateCategory: updateCategory,
    setBudget: setBudget,
    // Préstamos a personas (v1.4)
    isLoanCategory: isLoanCategory,
    loanMonthTotals: loanMonthTotals,
    people: people,
    personLedger: personLedger,
    personNames: personNames,
    // Catálogos
    catalog: catalog,
    catalogItem: catalogItem,
    catalogBuiltin: catalogBuiltin,
    addCatalogItem: addCatalogItem,
    updateCatalogItem: updateCatalogItem,
    removeCatalogItem: removeCatalogItem,
    restoreCatalog: restoreCatalog,
    storageKey: KEY,
    lastSaveError: function () { return lastSaveError; }
  };
})();
