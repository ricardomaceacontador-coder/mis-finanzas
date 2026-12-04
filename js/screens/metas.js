window.App = window.App || {};
App.screens = App.screens || {};

/* Pantalla METAS: pestañas internas Metas / Préstamos / Proyección. */
(function () {
  var U = App.utils;
  var UI = App.ui;
  var S = App.store;
  var h = U.h;

  // Estado de la UI que sobrevive a los re-renders (app.js repinta al cambiar el store)
  var tab = "metas";      // "metas" | "prestamos" | "proyeccion"
  var detail = false;     // false = vista previa (tarjetas grandes), true = lista compacta
  var rootEl = null;

  var PALETTE = ["#003366", "#2E8B57", "#8B6D3A", "#C9A54A", "#2E7D4F", "#1FA896", "#0B5CAB", "#8C7CE0", "#D9668A", "#C8694E", "#E0A030", "#5B4636"];
  var DEFAULT_COLOR = PALETTE[0];

  /* ---------- Helpers ---------- */

  /** Solo acepta colores #hex (evita inyectar CSS desde datos guardados). */
  function safeColor(c) {
    return /^#[0-9a-fA-F]{3,8}$/.test(String(c || "")) ? c : DEFAULT_COLOR;
  }

  /** Color de barra/texto: en modo noche aclara los colores muy oscuros (no cambia el color guardado). */
  function barColor(color) {
    var c = safeColor(color);
    var dark = false;
    try { dark = typeof App.theme !== "undefined" && typeof App.theme.isDark === "function" && App.theme.isDark(); } catch (e) { dark = false; }
    if (!dark) return c;
    var s = c.slice(1);
    if (s.length === 3) s = s.charAt(0) + s.charAt(0) + s.charAt(1) + s.charAt(1) + s.charAt(2) + s.charAt(2);
    var r = parseInt(s.slice(0, 2), 16), g = parseInt(s.slice(2, 4), 16), b = parseInt(s.slice(4, 6), 16);
    if ((0.299 * r + 0.587 * g + 0.114 * b) / 255 >= 0.35) return c;
    return "color-mix(in srgb, " + c + ", white 35%)";
  }

  function pctOf(part, total) {
    if (!(total > 0)) return 0;
    return Math.max(0, Math.min(100, Math.round(part / total * 100)));
  }

  function gradientFor(color) {
    var c = safeColor(color);
    return "linear-gradient(145deg, " + c + ", #000000)";
  }

  /** Aporte mensual sugerido o estado de la fecha límite. */
  function deadlineInfo(g, saved) {
    if (!g.deadline) return null;
    var left = Math.max(0, (g.target || 0) - saved);
    if (left <= 0) return { date: U.fmtDate(g.deadline), hint: "¡Meta cumplida!" };
    var days = U.diffDays(U.today(), g.deadline);
    if (days < 0) return { date: U.fmtDate(g.deadline), hint: "Fecha vencida", late: true };
    var months = Math.max(1, Math.ceil(days / 30));
    return { date: U.fmtDate(g.deadline), hint: "Aporte sugerido: " + U.money(Math.ceil(left / months)) + "/mes" };
  }

  function saveFailed() {
    return !!(S.lastSaveError && S.lastSaveError());
  }

  /** Cuenta atrás: devuelve un <button> con la etiqueta e icono opcional. */
  function btn(cls, label, onclick, iconName) {
    var b = h("button", { class: cls, type: "button", onclick: onclick });
    if (iconName) b.innerHTML = UI.icon(iconName, 18);
    b.appendChild(document.createTextNode(label));
    return b;
  }

  /** Reduce una imagen a máx. 1000px de lado y devuelve dataURL JPEG 0.8 por callback(err, dataUrl). */
  function resizeImage(file, cb) {
    var reader = new FileReader();
    reader.onerror = function () { cb(new Error("lectura")); };
    reader.onload = function () {
      var img = new Image();
      img.onerror = function () { cb(new Error("imagen")); };
      img.onload = function () {
        try {
          var max = 1000;
          var w = img.naturalWidth || img.width;
          var hh = img.naturalHeight || img.height;
          var scale = Math.min(1, max / Math.max(w, hh));
          var cw = Math.max(1, Math.round(w * scale));
          var ch = Math.max(1, Math.round(hh * scale));
          var canvas = document.createElement("canvas");
          canvas.width = cw;
          canvas.height = ch;
          var ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          cb(null, canvas.toDataURL("image/jpeg", 0.8));
        } catch (e) { cb(e); }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  /* ---------- Render principal ---------- */

  function render(root) {
    rootEl = root;
    root.classList.add("metas-screen");
    root.appendChild(h("div", { class: "screen-header" }, h("h1", { class: "screen-title" }, "Metas")));

    var tabs = [
      { key: "metas", label: "Metas", icon: "target" },
      { key: "prestamos", label: "Préstamos", icon: "bank" },
      { key: "proyeccion", label: "Proyección", icon: "trend" }
    ];
    var seg = h("div", { class: "segmented metas-seg", role: "tablist" });
    tabs.forEach(function (t) {
      var b = h("button", {
        type: "button", role: "tab", "aria-selected": t.key === tab ? "true" : "false",
        class: t.key === tab ? "active" : "",
        onclick: function () { if (tab !== t.key) { tab = t.key; repaint(); } }
      });
      b.innerHTML = UI.icon(t.icon, 18) + "<span>" + U.esc(t.label) + "</span>";
      seg.appendChild(b);
    });
    root.appendChild(seg);

    var body = h("div", { class: "metas-body" });
    root.appendChild(body);
    if (tab === "metas") renderGoals(body);
    else if (tab === "prestamos") renderLoans(body);
    else renderProjection(body);
  }

  function repaint() {
    if (!rootEl) return;
    var y = window.pageYOffset || 0;
    rootEl.innerHTML = "";
    render(rootEl);
    window.scrollTo(0, y);
  }

  /* ---------- Pestaña Metas ---------- */

  function renderGoals(body) {
    var goals = S.get().goals;

    var sw = h("input", { type: "checkbox", "aria-label": "Mostrar detalle" });
    sw.checked = detail;
    sw.addEventListener("change", function () { detail = sw.checked; repaint(); });

    var preview = h("button", {
      type: "button", class: "metas-preview-pill" + (detail ? " off" : ""),
      onclick: function () { if (detail) { detail = false; repaint(); } }
    });
    preview.innerHTML = UI.icon("eye", 18) + "<span>Vista previa</span>";

    body.appendChild(h("div", { class: "metas-toolbar" },
      preview,
      h("label", { class: "metas-detail-toggle" },
        h("span", {}, "Detalle"),
        h("span", { class: "switch" }, sw, h("span", { class: "switch-track" }))
      )
    ));

    if (!goals.length) {
      body.appendChild(UI.emptyState({
        icon: "target",
        title: "Aún no tienes metas",
        text: "Crea una meta de ahorro con su foto y ve cómo avanzas."
      }));
    } else if (detail) {
      var list = h("div", { class: "list metas-list" });
      goals.forEach(function (g) { list.appendChild(goalRow(g)); });
      body.appendChild(list);
    } else {
      var grid = h("div", { class: "metas-cards" });
      goals.forEach(function (g) { grid.appendChild(goalCard(g)); });
      body.appendChild(grid);
    }

    body.appendChild(h("div", { class: "metas-add" },
      btn("btn btn-primary btn-inline metas-add-btn", "Añadir una meta", function () { openGoalForm(null); }, "plus")
    ));
  }

  function goalCard(g) {
    var saved = S.goalSaved(g);
    var pct = pctOf(saved, g.target);
    var card = h("div", {
      class: "goal-card", role: "button", tabindex: "0",
      style: "background:" + gradientFor(g.color),
      onclick: function () { openGoalSheet(g.id); },
      onkeydown: function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openGoalSheet(g.id); } }
    });
    if (g.image) card.appendChild(h("img", { class: "goal-card-img", src: g.image, alt: "" }));
    card.appendChild(h("div", { class: "goal-card-shade" }));
    card.appendChild(h("div", { class: "goal-card-top" },
      h("div", { class: "goal-card-name" }, g.name),
      h("div", { class: "goal-card-target" }, "Objetivo de " + U.money(g.target))
    ));
    card.appendChild(h("div", { class: "goal-card-bottom" },
      h("div", { class: "goal-card-saved" }, U.money(saved)),
      h("div", { class: "goal-card-sub" }, "ya ahorrados"),
      UI.progress(pct, "#fff"),
      h("div", { class: "goal-card-pct" }, pct + "%")
    ));
    return card;
  }

  function goalThumb(g) {
    var t = h("div", { class: "goal-thumb", style: "background:" + gradientFor(g.color) });
    if (g.image) t.appendChild(h("img", { src: g.image, alt: "" }));
    return t;
  }

  function goalRow(g) {
    var saved = S.goalSaved(g);
    var pct = pctOf(saved, g.target);
    var info = deadlineInfo(g, saved);
    var color = safeColor(g.color);
    var main = h("div", { class: "list-main" },
      h("div", { class: "row-between gap-8" },
        h("div", { class: "list-title" }, g.name),
        h("div", { class: "goal-row-pct" }, pct + "%")
      ),
      h("div", { class: "list-sub" }, U.money(saved) + " de " + U.money(g.target)),
      UI.progress(pct, barColor(color))
    );
    if (info) {
      main.appendChild(h("div", { class: "goal-row-deadline" + (info.late ? " late" : "") },
        "Hasta " + info.date + " · " + info.hint));
    }
    return h("div", {
      class: "list-item tappable goal-row", role: "button", tabindex: "0",
      onclick: function () { openGoalSheet(g.id); },
      onkeydown: function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openGoalSheet(g.id); } }
    }, goalThumb(g), main);
  }

  /* ---------- Hoja de una meta ---------- */

  function openGoalSheet(id) {
    var g0 = S.goal(id);
    if (!g0) return;
    var sh = UI.sheet({ title: g0.name, content: "" });
    var amountInput = null;

    function refresh() {
      var g = S.goal(id);
      if (!g) { sh.close(); return; }
      sh.setTitle(g.name);
      sh.setContent(build(g));
    }

    function build(g) {
      var saved = S.goalSaved(g);
      var pct = pctOf(saved, g.target);
      var info = deadlineInfo(g, saved);
      amountInput = UI.moneyInput({ value: 0 });

      var wrap = h("div", { class: "metas-sheet" });
      wrap.appendChild(h("div", { class: "card-soft center" },
        h("div", { class: "big-number" }, U.money(saved)),
        h("div", { class: "muted" }, "de " + U.money(g.target) + " · " + pct + "%"),
        h("div", { class: "mt-8" }, UI.progress(pct, barColor(g.color))),
        info ? h("div", { class: "goal-row-deadline mt-8" + (info.late ? " late" : "") }, "Hasta " + info.date + " · " + info.hint) : null
      ));

      wrap.appendChild(h("div", { class: "section-title" }, "Aporte"));
      wrap.appendChild(h("div", { class: "card" }, amountInput));
      wrap.appendChild(h("div", { class: "sheet-actions" },
        btn("btn btn-secondary", "Retirar", function () { withdraw(g.id); }),
        btn("btn btn-primary", "Añadir aporte", function () { contribute(g.id); })
      ));

      wrap.appendChild(h("div", { class: "section-title" }, "Historial de aportes"));
      var hist = h("div", { class: "list" });
      var items = g.contributions.slice().reverse();
      if (!items.length) {
        hist.appendChild(h("div", { class: "list-item" }, h("div", { class: "list-sub" }, "Todavía no hay aportes.")));
      } else {
        items.forEach(function (c) {
          var neg = (c.amount || 0) < 0;
          hist.appendChild(h("div", { class: "list-item" },
            h("div", { class: "list-main" }, h("div", { class: "list-title" }, neg ? "Retiro" : "Aporte"),
              h("div", { class: "list-sub" }, c.date ? U.fmtDate(c.date) : "")),
            h("div", { class: "list-amount " + (neg ? "neg" : "pos") }, (neg ? "−" : "+") + U.money(Math.abs(c.amount || 0)))
          ));
        });
      }
      wrap.appendChild(hist);

      wrap.appendChild(h("div", { class: "sheet-actions" },
        btn("btn btn-secondary", "Editar", function () { sh.close(); openGoalForm(S.goal(id)); }, "edit"),
        btn("btn btn-danger", "Eliminar", function () { removeGoal(g.id, sh); }, "trash")
      ));
      return wrap;
    }

    function contribute(goalId) {
      var n = amountInput ? amountInput.getValue() : 0;
      if (!(n > 0)) { UI.toast("Escribe un importe"); return; }
      S.addContribution(goalId, n);
      if (saveFailed()) UI.toast("No se pudo guardar el aporte (almacenamiento lleno)");
      else UI.toast("Aporte añadido");
      refresh();
    }

    function withdraw(goalId) {
      var n = amountInput ? amountInput.getValue() : 0;
      if (!(n > 0)) { UI.toast("Escribe un importe"); return; }
      if (n > S.goalSaved(goalId)) { UI.toast("No puedes retirar más de lo ahorrado"); return; }
      // addContribution() guarda el valor absoluto, así que el retiro se registra con update()
      S.update(function (s) {
        for (var i = 0; i < s.goals.length; i++) {
          if (s.goals[i].id === goalId) { s.goals[i].contributions.push({ date: U.today(), amount: -n }); break; }
        }
      });
      UI.toast(saveFailed() ? "No se pudo guardar el retiro (almacenamiento lleno)" : "Retiro registrado");
      refresh();
    }

    refresh();
  }

  function removeGoal(id, sh) {
    var g = S.goal(id);
    if (!g) return;
    UI.confirm("¿Eliminar la meta «" + g.name + "» y todo su historial de aportes?", {
      title: "Eliminar meta", okLabel: "Eliminar", danger: true
    }).then(function (ok) {
      if (!ok) return;
      S.deleteGoal(id);
      if (sh) sh.close();
      UI.toast("Meta eliminada");
    });
  }

  /* ---------- Formulario de meta ---------- */

  function openGoalForm(goal) {
    var editing = !!goal;
    var color = safeColor(goal && goal.color);
    var image = goal && goal.image ? goal.image : null;

    var nameInput = h("input", {
      class: "input", type: "text", maxlength: "60", placeholder: "Ej. Viaje a Cartagena",
      autocomplete: "off", value: goal ? goal.name : ""
    });
    var targetInput = UI.moneyInput({ value: goal ? goal.target : 0 });
    var dateInput = h("input", { class: "input", type: "date", value: goal && goal.deadline ? goal.deadline : "" });

    // Paleta
    var palette = h("div", { class: "metas-palette" });
    function paintPalette() {
      palette.innerHTML = "";
      PALETTE.forEach(function (c) {
        palette.appendChild(h("button", {
          type: "button", class: "metas-swatch" + (c === color ? " active" : ""),
          style: "background:" + c, "aria-label": "Color " + c,
          onclick: function () { color = c; paintPalette(); paintPhoto(); }
        }));
      });
    }

    // Foto
    var fileInput = h("input", { type: "file", accept: "image/*", class: "metas-file", hidden: true });
    var photoBox = h("div", { class: "metas-photo" });
    function paintPhoto() {
      photoBox.innerHTML = "";
      var prev = h("div", { class: "metas-photo-preview", style: "background:" + gradientFor(color) });
      if (image) prev.appendChild(h("img", { src: image, alt: "Vista previa de la foto" }));
      else prev.innerHTML = UI.icon("camera", 30);
      photoBox.appendChild(prev);
      var actions = h("div", { class: "row gap-8 metas-photo-actions" },
        btn("btn btn-secondary btn-sm btn-inline", image ? "Cambiar foto" : "Elegir foto", function () { fileInput.click(); }, "camera")
      );
      if (image) actions.appendChild(btn("btn btn-ghost btn-sm btn-inline", "Quitar foto", function () { image = null; paintPhoto(); }, "trash"));
      photoBox.appendChild(actions);
    }
    fileInput.addEventListener("change", function () {
      var f = fileInput.files && fileInput.files[0];
      if (!f) return;
      resizeImage(f, function (err, dataUrl) {
        if (err) { UI.toast("No se pudo leer la imagen"); return; }
        image = dataUrl;
        paintPhoto();
      });
      fileInput.value = "";
    });

    paintPalette();
    paintPhoto();

    var form = h("div", { class: "metas-form" },
      h("label", { class: "field" }, h("span", { class: "label" }, "Nombre"), nameInput),
      h("div", { class: "field" }, h("span", { class: "label" }, "Objetivo"), h("div", { class: "card" }, targetInput)),
      h("label", { class: "field" }, h("span", { class: "label" }, "Fecha límite (opcional)"), dateInput),
      h("div", { class: "field" }, h("span", { class: "label" }, "Color"), palette),
      h("div", { class: "field" }, h("span", { class: "label" }, "Foto"), photoBox, fileInput)
    );

    var sh = UI.sheet({ title: editing ? "Editar meta" : "Nueva meta", content: form });
    form.appendChild(h("div", { class: "sheet-actions" },
      btn("btn btn-secondary", "Cancelar", function () { sh.close(); }),
      btn("btn btn-primary", "Guardar", save)
    ));

    function save() {
      var name = nameInput.value.trim();
      var target = targetInput.getValue();
      if (!name) { UI.toast("Ponle un nombre a la meta"); nameInput.focus(); return; }
      if (!(target > 0)) { UI.toast("Indica el objetivo"); return; }
      var data = { name: name, target: target, color: color, image: image, deadline: dateInput.value || null };

      var id;
      if (editing) { S.updateGoal(goal.id, data); id = goal.id; }
      else { id = S.addGoal(data).id; }

      if (saveFailed()) {
        // Almacenamiento lleno: se conserva la meta pero sin la foto
        if (data.image) {
          S.updateGoal(id, { image: null });
          UI.toast(saveFailed()
            ? "No hay espacio para guardar los datos. Libera espacio o quita fotos."
            : "No hay espacio para la foto; la meta se guardó sin ella.");
        } else {
          UI.toast("No hay espacio para guardar los datos. Libera espacio.");
        }
      } else {
        UI.toast(editing ? "Meta actualizada" : "Meta creada");
      }
      sh.close();
    }
  }

  /* ---------- Pestaña Préstamos ---------- */

  function loanRemaining(l) { return Math.max(0, (l.amount || 0) - (l.paid || 0)); }

  /* ---------- Personas que te deben (v1.4) ---------- */

  var AVATAR_COLORS = ["#6B7FA6", "#8B6D3A", "#2E7D4F", "#1FA896", "#0B5CAB", "#8C7CE0", "#D9668A", "#C8694E", "#B8862B", "#5B4636"];

  function avatarColor(name) {
    var s = String(name || "").toLowerCase(), hash = 0;
    for (var i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) % 100003;
    return AVATAR_COLORS[hash % AVATAR_COLORS.length];
  }

  function avatar(name, size) {
    return h("span", {
      class: "person-avatar",
      style: "width:" + size + "px;height:" + size + "px;background:" + avatarColor(name) + ";font-size:" + Math.round(size * 0.38) + "px"
    }, U.initials(name));
  }

  function getPeople() {
    try {
      if (typeof S.people === "function") {
        var p = S.people();
        return Array.isArray(p) ? p : [];
      }
    } catch (e) { console.warn("[metas] people()", e); }
    return [];
  }

  function getLedger(name) {
    try {
      if (typeof S.personLedger === "function") {
        var l = S.personLedger(name);
        return Array.isArray(l) ? l : [];
      }
    } catch (e) { console.warn("[metas] personLedger()", e); }
    return [];
  }

  function openTxFormSafe(opts) {
    if (typeof App.openTxForm === "function") App.openTxForm(opts);
    else UI.toast("El formulario de movimientos no está disponible");
  }

  function renderPeople(body) {
    var people = getPeople();
    body.appendChild(h("div", { class: "section-title" }, "Personas que te deben"));

    if (!people.length) {
      body.appendChild(UI.emptyState({
        icon: "user",
        title: "Nadie te debe por ahora",
        text: "Cuando registres un gasto con la categoría Préstamo aparecerá aquí.",
        actionLabel: "Registrar un préstamo",
        onAction: function () { openTxFormSafe({ type: "expense", categoryId: "prestamo_out" }); }
      }));
      return;
    }

    var pending = 0;
    people.forEach(function (p) { if ((p.balance || 0) > 0) pending += p.balance; });
    body.appendChild(h("div", { class: "card-soft center people-summary" },
      h("div", { class: "label" }, "Total pendiente"),
      h("div", { class: "big-number people-total" }, U.money(pending))
    ));

    var list = h("div", { class: "list metas-list mt-16" });
    people.forEach(function (p) {
      var bal = p.balance || 0;
      var settled = bal <= 0;
      var pct = pctOf(p.repaid, p.lent);
      if (settled && (p.lent || 0) > 0) pct = 100;
      list.appendChild(h("div", {
        class: "list-item tappable person-row", role: "button", tabindex: "0",
        onclick: function () { openPersonSheet(p.name); },
        onkeydown: function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openPersonSheet(p.name); } }
      },
        avatar(p.name, 44),
        h("div", { class: "list-main person-main" },
          h("div", { class: "row-between gap-8" },
            h("div", { class: "list-title person-name" }, p.name),
            settled
              ? h("div", { class: "person-ok" }, "Al día ✓")
              : h("div", { class: "list-amount neg person-bal" }, U.money(bal))
          ),
          h("div", { class: "list-sub person-sub" }, "Prestado " + U.money(p.lent) + " · Pagado " + U.money(p.repaid)),
          UI.progress(pct, settled ? "var(--green)" : "var(--accent-2)")
        )
      ));
    });
    body.appendChild(list);
  }

  function openPersonSheet(name) {
    var people = getPeople();
    var p = null;
    var key = String(name || "").toLowerCase();
    for (var i = 0; i < people.length; i++) {
      if (people[i].name === name || String(people[i].name || "").toLowerCase() === key) { p = people[i]; break; }
    }
    if (!p) return;
    var pending = Math.max(0, p.balance || 0);
    var sh = UI.sheet({ title: p.name, content: "" });

    function go(opts) {
      sh.close();
      openTxFormSafe(opts);
    }

    var wrap = h("div", { class: "metas-sheet" });
    wrap.appendChild(h("div", { class: "card-soft center" },
      avatar(p.name, 56),
      h("div", { class: "label mt-8" }, pending > 0 ? "Pendiente" : "Al día ✓"),
      h("div", { class: "big-number" + (pending > 0 ? "" : " pos") }, U.money(pending)),
      h("div", { class: "person-stats" },
        h("div", {}, h("div", { class: "label" }, "Prestado"), h("div", { class: "person-stat-num" }, U.money(p.lent))),
        h("div", {}, h("div", { class: "label" }, "Pagado"), h("div", { class: "person-stat-num pos" }, U.money(p.repaid)))
      )
    ));

    wrap.appendChild(h("div", { class: "section-title" }, "Historial"));
    var hist = h("div", { class: "list" });
    var ledger = getLedger(p.name);
    if (!ledger.length) {
      hist.appendChild(h("div", { class: "list-item" }, h("div", { class: "list-sub" }, "Sin movimientos.")));
    } else {
      ledger.forEach(function (t) {
        var out = t.type === "expense";
        var acc = null;
        try { acc = t.accountId ? S.account(t.accountId) : null; } catch (e) { acc = null; }
        var sub = (t.date ? U.fmtDate(t.date) : "") + (acc && acc.name ? " · " + acc.name : "");
        var note = String(t.note == null ? "" : t.note).trim();
        var main = h("div", { class: "list-main" },
          h("div", { class: "list-title " + (out ? "neg" : "pos") }, out ? "Préstamo" : "Pago"),
          h("div", { class: "list-sub" }, sub)
        );
        var row = h("div", { class: "list-item person-led" },
          main,
          h("div", { class: "list-amount " + (out ? "neg" : "pos") }, (out ? "−" : "+") + U.money(Math.abs(t.amount || 0)))
        );
        if (note) {
          var noteEl = h("div", { class: "person-led-note" }, note);
          main.appendChild(noteEl);
          row.classList.add("tappable");
          row.setAttribute("role", "button");
          row.setAttribute("tabindex", "0");
          row.setAttribute("aria-expanded", "false");
          var toggle = function () {
            var open = noteEl.classList.toggle("open");
            row.setAttribute("aria-expanded", open ? "true" : "false");
          };
          row.addEventListener("click", toggle);
          row.addEventListener("keydown", function (e) {
            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); }
          });
        }
        hist.appendChild(row);
      });
    }
    wrap.appendChild(hist);

    wrap.appendChild(h("div", { class: "sheet-actions" },
      btn("btn btn-secondary", "Prestar más", function () {
        go({ type: "expense", categoryId: "prestamo_out", person: p.name });
      }),
      btn("btn btn-primary", "Registrar pago", function () {
        go({ type: "income", categoryId: "prestamo_in", person: p.name, amount: pending });
      })
    ));
    sh.setContent(wrap);
  }

  function renderLoans(body) {
    renderPeople(body);
    var loans = S.get().loans;
    var debo = 0, meDeben = 0;
    loans.forEach(function (l) {
      if (l.kind === "me_deben") meDeben += loanRemaining(l); else debo += loanRemaining(l);
    });

    body.appendChild(h("div", { class: "section-title loan-other-title" }, "Otros préstamos"));
    body.appendChild(h("div", { class: "loan-summary" },
      h("div", { class: "card loan-sum-card" },
        h("div", { class: "label" }, "Debo"),
        h("div", { class: "loan-sum-amount neg" }, U.money(debo))
      ),
      h("div", { class: "card loan-sum-card" },
        h("div", { class: "label" }, "Me deben"),
        h("div", { class: "loan-sum-amount pos" }, U.money(meDeben))
      )
    ));

    if (!loans.length) {
      body.appendChild(UI.emptyState({
        icon: "bank",
        title: "Sin préstamos",
        text: "Registra lo que debes o lo que te deben para no perder el hilo."
      }));
    } else {
      var list = h("div", { class: "list metas-list mt-16" });
      loans.forEach(function (l) {
        var pct = pctOf(l.paid, l.amount);
        var owe = l.kind !== "me_deben";
        var color = owe ? "var(--red)" : "var(--green)";
        list.appendChild(h("div", {
          class: "list-item tappable loan-row", role: "button", tabindex: "0",
          onclick: function () { openLoanSheet(l.id); },
          onkeydown: function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openLoanSheet(l.id); } }
        },
          h("div", { class: "list-main" },
            h("div", { class: "row-between gap-8" },
              h("div", { class: "list-title" }, l.name),
              h("div", { class: "list-amount" }, U.money(l.amount))
            ),
            h("div", { class: "row gap-8 loan-meta" },
              h("span", { class: "tag" }, owe ? "Debo" : "Me deben"),
              h("span", { class: "list-sub" }, "Pagado " + U.money(l.paid))
            ),
            UI.progress(pct, color)
          )
        ));
      });
      body.appendChild(list);
    }

    body.appendChild(h("div", { class: "metas-add" },
      btn("btn btn-primary btn-inline metas-add-btn", "Añadir un préstamo", function () { openLoanForm(null); }, "plus")
    ));
  }

  function openLoanSheet(id) {
    var l0 = S.loan(id);
    if (!l0) return;
    var sh = UI.sheet({ title: l0.name, content: "" });
    var payInput = null;

    function refresh() {
      var l = S.loan(id);
      if (!l) { sh.close(); return; }
      sh.setTitle(l.name);
      sh.setContent(build(l));
    }

    function build(l) {
      var owe = l.kind !== "me_deben";
      var rest = loanRemaining(l);
      var pct = pctOf(l.paid, l.amount);
      payInput = UI.moneyInput({ value: 0 });

      var wrap = h("div", { class: "metas-sheet" });
      wrap.appendChild(h("div", { class: "card-soft center" },
        h("span", { class: "tag" }, owe ? "Debo" : "Me deben"),
        h("div", { class: "big-number mt-8" }, U.money(rest)),
        h("div", { class: "muted" }, "pendiente de " + U.money(l.amount) + " · pagado " + U.money(l.paid)),
        h("div", { class: "mt-8" }, UI.progress(pct, owe ? "var(--red)" : "var(--green)")),
        l.note ? h("p", { class: "loan-note" }, l.note) : null
      ));

      if (rest > 0) {
        wrap.appendChild(h("div", { class: "section-title" }, "Registrar pago"));
        wrap.appendChild(h("div", { class: "card" }, payInput));
        wrap.appendChild(h("div", { class: "sheet-actions" },
          btn("btn btn-primary", "Registrar pago", function () { pay(l.id); })
        ));
      } else {
        wrap.appendChild(h("p", { class: "center pos mt-16" }, "¡Saldado!"));
      }

      wrap.appendChild(h("div", { class: "sheet-actions" },
        btn("btn btn-secondary", "Editar", function () { sh.close(); openLoanForm(S.loan(id)); }, "edit"),
        btn("btn btn-danger", "Eliminar", function () {
          UI.confirm("¿Eliminar el préstamo «" + l.name + "»?", { title: "Eliminar préstamo", okLabel: "Eliminar", danger: true })
            .then(function (ok) { if (ok) { S.deleteLoan(id); sh.close(); UI.toast("Préstamo eliminado"); } });
        }, "trash")
      ));
      return wrap;
    }

    function pay(loanId) {
      var l = S.loan(loanId);
      if (!l) return;
      var n = payInput ? payInput.getValue() : 0;
      if (!(n > 0)) { UI.toast("Escribe el importe del pago"); return; }
      var rest = loanRemaining(l);
      var applied = Math.min(n, rest);
      S.updateLoan(loanId, { paid: (l.paid || 0) + applied });
      UI.toast(applied < n ? "Pago ajustado a " + U.money(applied) + " (lo que quedaba)" : "Pago registrado");
      refresh();
    }

    refresh();
  }

  function openLoanForm(loan) {
    var editing = !!loan;
    var kind = loan && loan.kind === "me_deben" ? "me_deben" : "debo";

    var nameInput = h("input", {
      class: "input", type: "text", maxlength: "60", placeholder: "Ej. Préstamo a Juan",
      autocomplete: "off", value: loan ? loan.name : ""
    });
    var amountInput = UI.moneyInput({ value: loan ? loan.amount : 0 });
    var paidInput = UI.moneyInput({ value: loan ? loan.paid : 0 });
    var noteInput = h("textarea", { class: "textarea", maxlength: "200", placeholder: "Opcional" });
    noteInput.value = loan ? (loan.note || "") : "";

    var seg = h("div", { class: "segmented" });
    function paintSeg() {
      seg.innerHTML = "";
      [["debo", "Debo"], ["me_deben", "Me deben"]].forEach(function (k) {
        seg.appendChild(h("button", {
          type: "button", class: kind === k[0] ? "active" : "",
          onclick: function () { kind = k[0]; paintSeg(); }
        }, k[1]));
      });
    }
    paintSeg();

    var form = h("div", { class: "metas-form" },
      h("div", { class: "field" }, seg),
      h("label", { class: "field" }, h("span", { class: "label" }, "Nombre"), nameInput),
      h("div", { class: "field" }, h("span", { class: "label" }, "Importe"), h("div", { class: "card" }, amountInput)),
      editing ? h("div", { class: "field" }, h("span", { class: "label" }, "Pagado"), h("div", { class: "card" }, paidInput)) : null,
      h("label", { class: "field" }, h("span", { class: "label" }, "Nota"), noteInput)
    );
    var sh = UI.sheet({ title: editing ? "Editar préstamo" : "Nuevo préstamo", content: form });
    form.appendChild(h("div", { class: "sheet-actions" },
      btn("btn btn-secondary", "Cancelar", function () { sh.close(); }),
      btn("btn btn-primary", "Guardar", function () {
        var name = nameInput.value.trim();
        var amount = amountInput.getValue();
        if (!name) { UI.toast("Ponle un nombre al préstamo"); nameInput.focus(); return; }
        if (!(amount > 0)) { UI.toast("Indica el importe"); return; }
        var paid = editing ? Math.min(paidInput.getValue(), amount) : 0;
        var data = { name: name, kind: kind, amount: amount, paid: paid, note: noteInput.value.trim() };
        if (editing) S.updateLoan(loan.id, data); else S.addLoan(data);
        UI.toast(saveFailed() ? "No se pudo guardar (almacenamiento lleno)" : (editing ? "Préstamo actualizado" : "Préstamo creado"));
        sh.close();
      })
    ));
  }

  /* ---------- Pestaña Proyección ---------- */

  var PROJ_KEY = "misfinanzas.proyeccion";
  var proj = null; // { saving: number|null (null = sugerido), rate: %, years }

  function clampNum(v, min, max, fallback) {
    v = Number(v);
    if (!isFinite(v)) return fallback;
    return Math.max(min, Math.min(max, v));
  }

  function projState() {
    if (proj) return proj;
    var o = { saving: null, rate: 7, years: 30 };
    try {
      var raw = localStorage.getItem(PROJ_KEY);
      var p = raw ? JSON.parse(raw) : null;
      if (p && typeof p === "object") {
        if (typeof p.saving === "number" && isFinite(p.saving) && p.saving >= 0) o.saving = Math.round(p.saving);
        o.rate = clampNum(p.rate, 0, 15, 7);
        o.years = Math.round(clampNum(p.years, 1, 40, 30));
      }
    } catch (e) { /* sin almacenamiento: se usan los valores por defecto */ }
    proj = o;
    return o;
  }

  function projPersist() {
    try { localStorage.setItem(PROJ_KEY, JSON.stringify(proj)); } catch (e) { /* se ignora */ }
  }

  /** Ahorro mensual sugerido: media de los 3 meses anteriores con datos si es > 0; si no, lo que sobra del presupuesto. */
  function suggestedSaving() {
    var now = new Date();
    var vals = [];
    for (var i = 1; i <= 3; i++) {
      var t = S.monthTotals(now.getFullYear(), now.getMonth() - i);
      if (t.income > 0 || t.expense > 0) vals.push(t.income - t.expense);
    }
    if (vals.length) {
      var avg = vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
      if (avg > 0) return { value: Math.round(avg), source: "media de tus últimos meses" };
    }
    var rem = S.analysis().remaining;
    return { value: Math.max(0, Math.round(Number(rem) || 0)), source: "lo que te sobra del presupuesto" };
  }

  function groupDots(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, "."); }

  /** Formato compacto: CO$500.000, CO$2.000 M (millones), CO$1,5 B (billones). */
  function moneyCompact(n) {
    n = Number(n) || 0;
    var neg = n < 0;
    var a = Math.abs(n);
    var s;
    function scaled(v, suffix) {
      var txt = v < 10 ? (Math.round(v * 10) / 10).toFixed(1).replace(".", ",").replace(/,0$/, "") : groupDots(Math.round(v));
      return "CO$" + txt + " " + suffix;
    }
    if (a < 1e6) s = "CO$" + groupDots(Math.round(a));
    else if (a < 1e12) s = scaled(a / 1e6, "M");
    else s = scaled(a / 1e12, "B");
    if (s === "CO$0") neg = false;
    return (neg ? "−" : "") + s;
  }

  /** Interés compuesto mensual (rate/12). Devuelve series mes a mes con y sin rentabilidad. */
  function simulate(start, saving, ratePct, months) {
    var r = ratePct / 100 / 12;
    var withRet = [start], plain = [start];
    var v = start, p = start;
    for (var i = 1; i <= months; i++) {
      v = v * (1 + r) + saving;
      p = p + saving;
      withRet.push(v);
      plain.push(p);
    }
    return { withRet: withRet, plain: plain };
  }

  /** 4 marcas "bonitas" que cubren [min, max]: devuelve { base, step }. */
  function niceTicks(min, max) {
    var range = Math.max(max - min, 1000);
    var exp = Math.pow(10, Math.floor(Math.log(range / 3) / Math.LN10));
    var mults = [1, 2, 2.5, 5, 10, 20, 25, 50, 100];
    for (var i = 0; i < mults.length; i++) {
      var step = mults[i] * exp;
      var base = Math.floor(min / step) * step;
      if (base + 3 * step >= max - 1e-9) return { base: base, step: step };
    }
    var st = range / 3;
    return { base: min, step: st };
  }

  function buildChart(sim, months, years) {
    var W = 340, H = 236, padL = 66, padR = 16, padT = 48, padB = 34;
    var all = sim.withRet.concat(sim.plain);
    var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all);
    var tk = niceTicks(Math.min(0, lo), Math.max(hi, 0));
    var dmin = tk.base, dmax = tk.base + 3 * tk.step;
    var span = dmax - dmin || 1;
    var plotW = W - padL - padR, plotH = H - padT - padB;
    function X(i) { return padL + (months ? i / months : 0) * plotW; }
    function Y(v) { return padT + (1 - (v - dmin) / span) * plotH; }
    function f(n) { return (Math.round(n * 10) / 10).toString(); }

    function path(arr) {
      var stepM = Math.max(1, Math.ceil(months / 120));
      var d = "";
      for (var i = 0; i <= months; i += stepM) d += (d ? "L" : "M") + f(X(i)) + " " + f(Y(arr[i]));
      if ((months % stepM) !== 0) d += "L" + f(X(months)) + " " + f(Y(arr[months]));
      return d;
    }

    var svg = '<svg class="proj-svg" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Gráfico de proyección del patrimonio">';
    svg += '<defs><linearGradient id="proj-grad" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" style="stop-color: var(--accent-2)" stop-opacity=".38"/><stop offset="1" style="stop-color: var(--accent-2)" stop-opacity="0"/></linearGradient></defs>';

    // Rejilla y eje Y
    for (var k = 0; k < 4; k++) {
      var tv = tk.base + k * tk.step, ty = Y(tv);
      svg += '<line class="proj-grid" x1="' + padL + '" x2="' + (W - padR) + '" y1="' + f(ty) + '" y2="' + f(ty) + '"/>';
      svg += '<text class="proj-ylab" x="' + (padL - 8) + '" y="' + f(ty + 4) + '" text-anchor="end">' + U.esc(moneyCompact(tv)) + "</text>";
    }

    // Eje X
    var baseY = H - padB;
    svg += '<text class="proj-xlab" x="' + padL + '" y="' + (H - 10) + '" text-anchor="start">Día 1</text>';
    var xs = years >= 20 ? 10 : years >= 10 ? 5 : years >= 4 ? 2 : 1;
    for (var yr = xs; yr <= years; yr += xs) {
      var xx = X(yr * 12);
      var anchor = xx > W - padR - 24 ? "end" : "middle";
      svg += '<text class="proj-xlab" x="' + f(anchor === "end" ? W - padR : xx) + '" y="' + (H - 10) + '" text-anchor="' + anchor + '">' +
        yr + (yr === 1 ? " año" : " años") + "</text>";
    }

    // Curvas
    var lineWith = path(sim.withRet);
    svg += '<path d="' + lineWith + "L" + f(X(months)) + " " + baseY + "L" + f(X(0)) + " " + baseY + 'Z" fill="url(#proj-grad)"/>';
    svg += '<path class="proj-plain" d="' + path(sim.plain) + '"/>';
    svg += '<path class="proj-line" d="' + lineWith + '"/>';

    // Punto final con halo y píldora
    var endV = sim.withRet[months], ex = X(months), ey = Y(endV);
    svg += '<circle cx="' + f(ex) + '" cy="' + f(ey) + '" r="11" style="fill: var(--accent-2)" fill-opacity=".25"/>';
    svg += '<circle cx="' + f(ex) + '" cy="' + f(ey) + '" r="5.5" style="fill: var(--accent); stroke: var(--card)" stroke-width="2"/>';
    var label = U.money(endV);
    if (label.length > 15) label = moneyCompact(endV); // cifras enormes: formato compacto para que la píldora quepa
    var pw = Math.round(label.length * 7.6 + 22), ph = 26;
    var px = Math.max(4, Math.min(ex - pw / 2, W - 4 - pw));
    var py = Math.max(2, ey - 18 - ph);
    svg += '<rect x="' + f(px) + '" y="' + f(py) + '" width="' + pw + '" height="' + ph + '" rx="13" style="fill: var(--text)"/>';
    svg += '<text class="proj-pill" x="' + f(px + pw / 2) + '" y="' + f(py + 17.5) + '" text-anchor="middle">' + U.esc(label) + "</text>";
    return svg + "</svg>";
  }

  var MIN_GOAL_YEARS_CAP = 1200; // meses (100 años)

  function goalEta(left, saving) {
    if (!(saving > 0)) return null;
    var m = Math.ceil(left / saving);
    if (!isFinite(m) || m > MIN_GOAL_YEARS_CAP) return { far: true };
    var d = new Date();
    var idx = d.getFullYear() * 12 + d.getMonth() + Math.max(1, m);
    return { months: m, idx: idx, label: U.monthName(Math.floor(idx / 12), idx % 12).toLowerCase() };
  }

  function sliderField(opts) {
    var valEl = h("span", { class: "proj-val" }, opts.fmt(opts.value));
    var input = h("input", {
      type: "range", class: "proj-range", min: String(opts.min), max: String(opts.max),
      step: String(opts.step), "aria-label": opts.label
    });
    input.value = String(opts.value);
    function paintFill() {
      var span = (opts.max - opts.min) || 1;
      input.style.setProperty("--p", Math.max(0, Math.min(100, (Number(input.value) - opts.min) / span * 100)) + "%");
    }
    paintFill();
    input.addEventListener("input", function () {
      var v = Number(input.value);
      valEl.textContent = opts.fmt(v);
      paintFill();
      opts.onChange(v);
    });
    return h("div", { class: "proj-field" },
      h("div", { class: "row-between gap-8" }, h("span", { class: "proj-label" }, opts.label), valEl),
      input,
      opts.hint ? opts.hint : null
    );
  }

  function renderProjection(body) {
    var P = projState();
    var sug = suggestedSaving();
    var salary = Number(S.salary()) || 0;
    var start = Math.round(Number(S.netWorth()) || 0);

    var savingMax = Math.max(salary * 2, sug.value * 2, (P.saving || 0), 1000000);
    var savingStep = Math.max(1000, Math.round(savingMax / 200 / 1000) * 1000);
    savingMax = Math.ceil(savingMax / savingStep) * savingStep;

    function curSaving() { return P.saving == null ? sug.value : P.saving; }

    var out = h("div", { class: "proj-out" });

    function paintOut() {
      out.innerHTML = "";
      var saving = Math.min(curSaving(), savingMax);
      var years = P.years, months = years * 12;
      var sim = simulate(start, saving, P.rate, months);
      var finalV = sim.withRet[months];
      var contributed = sim.plain[months];
      var interest = finalV - contributed;
      var pct = finalV > 0 && interest > 0 ? Math.min(100, Math.round(interest / finalV * 100)) : 0;

      // Gráfico
      var legend = h("div", { class: "proj-legend" },
        h("span", { class: "proj-leg" }, h("i", { class: "proj-dot gold" }), "Con rentabilidad"),
        h("span", { class: "proj-leg" }, h("i", { class: "proj-dot gray" }), "Solo ahorrando")
      );
      out.appendChild(h("div", { class: "card proj-chart-card" },
        h("div", { class: "proj-chart", html: buildChart(sim, months, years) }),
        legend
      ));

      // Cifras clave
      out.appendChild(h("div", { class: "proj-stats" },
        h("div", { class: "card proj-stat" },
          h("div", { class: "label" }, "Valor final"),
          h("div", { class: "proj-stat-num" + (finalV < 0 ? " neg" : "") }, U.money(finalV))
        ),
        h("div", { class: "card proj-stat" },
          h("div", { class: "label" }, "Total aportado"),
          h("div", { class: "proj-stat-num" + (contributed < 0 ? " neg" : "") }, U.money(contributed)),
          h("div", { class: "proj-stat-sub" }, "Punto de partida + ahorro")
        ),
        h("div", { class: "card proj-stat" },
          h("div", { class: "label" }, "Intereses ganados"),
          h("div", { class: "proj-stat-num " + (interest > 0 ? "pos" : interest < 0 ? "neg" : "") }, U.money(interest)),
          h("div", { class: "proj-stat-sub" }, pct + "% del total")
        )
      ));

      // Metas en el tiempo
      out.appendChild(h("div", { class: "section-title" }, "Tus metas en el tiempo"));
      var pending = [];
      S.get().goals.forEach(function (g) {
        var left = (g.target || 0) - S.goalSaved(g);
        if (left > 0) pending.push({ g: g, left: left });
      });
      if (!S.get().goals.length) {
        out.appendChild(h("div", { class: "card center proj-empty" },
          h("p", { class: "muted" }, "Aún no tienes metas. Crea una para ver cuándo la alcanzarías con tu ahorro."),
          btn("btn btn-secondary btn-inline mt-16", "Ir a Metas", function () { tab = "metas"; repaint(); }, "target")
        ));
      } else if (!pending.length) {
        out.appendChild(h("div", { class: "card center proj-empty" }, h("p", { class: "muted" }, "¡Todas tus metas están cumplidas!")));
      } else {
        var list = h("div", { class: "list proj-goals" });
        pending.forEach(function (it) {
          var g = it.g;
          var eta = goalEta(it.left, saving);
          var when, badge = null;
          if (!eta) when = "Sin ahorro mensual no se alcanza";
          else if (eta.far) when = "En más de 100 años";
          else {
            when = "Alcanzada en " + eta.label;
            if (g.deadline) {
              var dl = U.parseDate(g.deadline);
              var late = eta.idx - (dl.getFullYear() * 12 + dl.getMonth());
              badge = late <= 0
                ? h("span", { class: "proj-badge ok" }, "a tiempo")
                : h("span", { class: "proj-badge late" }, late + (late === 1 ? " mes tarde" : " meses tarde"));
            }
          }
          if (eta && eta.far && g.deadline) badge = h("span", { class: "proj-badge late" }, "fuera de plazo");
          list.appendChild(h("div", { class: "list-item proj-goal" },
            goalThumb(g),
            h("div", { class: "list-main" },
              h("div", { class: "list-title" }, g.name),
              h("div", { class: "list-sub" }, when + " · faltan " + U.money(it.left)),
              g.deadline ? h("div", { class: "list-sub" }, "Fecha límite: " + U.fmtDate(g.deadline)) : null
            ),
            badge
          ));
        });
        out.appendChild(list);
        out.appendChild(h("p", { class: "proj-hint" }, "Calculado como si todo tu ahorro mensual fuera a cada meta, sin rentabilidad."));
      }
    }

    // Parámetros
    var savingHint = h("div", { class: "proj-hint" }, P.saving == null
      ? "Sugerido: " + U.money(sug.value) + " (" + sug.source + ")"
      : "");
    if (P.saving != null) {
      savingHint.appendChild(document.createTextNode("Sugerido: " + U.money(sug.value) + " · "));
      savingHint.appendChild(h("button", {
        type: "button", class: "proj-link",
        onclick: function () { P.saving = null; projPersist(); repaint(); }
      }, "Usar sugerido"));
    }

    var params = h("div", { class: "card proj-params" },
      sliderField({
        label: "Ahorro mensual", min: 0, max: savingMax, step: savingStep,
        value: Math.min(curSaving(), savingMax), fmt: U.money, hint: savingHint,
        onChange: function (v) { P.saving = Math.round(v); projPersist(); paintOut(); }
      }),
      sliderField({
        label: "Rentabilidad anual", min: 0, max: 15, step: 0.5, value: P.rate,
        fmt: function (v) { return String(v).replace(".", ",") + "%"; },
        onChange: function (v) { P.rate = v; projPersist(); paintOut(); }
      }),
      sliderField({
        label: "Años", min: 1, max: 40, step: 1, value: P.years,
        fmt: function (v) { return v + (v === 1 ? " año" : " años"); },
        onChange: function (v) { P.years = Math.round(v); projPersist(); paintOut(); }
      }),
      h("div", { class: "proj-start row-between gap-8" },
        h("span", { class: "proj-label" }, "Punto de partida"),
        h("span", { class: "proj-val" + (start < 0 ? " neg" : "") }, U.money(start))
      ),
      h("div", { class: "proj-hint" }, "Tu patrimonio actual (suma de tus cuentas).")
    );

    body.appendChild(params);
    body.appendChild(out);
    paintOut();
    body.appendChild(h("p", { class: "proj-note" }, "Simulación orientativa, no es asesoramiento financiero."));
  }

  App.screens.metas = { render: render };
})();
