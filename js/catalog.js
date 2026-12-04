window.App = window.App || {};

/*
 * App.catalog: componente compartido para editar los catálogos (suscripciones, servicios y bancos).
 *   App.catalog.editSheet(kind, item?) -> Promise<item|null>
 *      kind: "subs" | "servs" | "banks". Sin item = crear; con item = editar.
 *      Resuelve con el ítem guardado, o null si se cierra sin guardar o se elimina.
 *   App.catalog.cardThemes -> [{ id, label }] (los 7 diseños de tarjeta de los bancos)
 *   App.catalog.palette    -> colores de la paleta
 * Depende de App.utils, App.store y App.ui. Estilos en css/catalog.css (prefijo cat-).
 */
App.catalog = (function () {
  var U = App.utils;
  var h = U.h;

  var PALETTE = ["#003366", "#2E8B57", "#8B6D3A", "#C8694E", "#E0A030", "#2E7D4F", "#1FA896", "#0B5CAB", "#8C7CE0", "#D9668A", "#D32F2F", "#1E1712"];

  var CARD_THEMES = [
    { id: "bancolombia", label: "Bancolombia" },
    { id: "nequi", label: "Nequi" },
    { id: "davivienda", label: "Davivienda" },
    { id: "daviplata", label: "Daviplata" },
    { id: "bbva", label: "BBVA" },
    { id: "cash", label: "Efectivo" },
    { id: "generic", label: "Genérico" }
  ];

  function sameColor(a, b) { return String(a || "").toLowerCase() === String(b || "").toLowerCase(); }

  /**
   * editSheet(kind, item?) -> Promise<item|null>
   */
  function editSheet(kind, item) {
    if (kind !== "subs" && kind !== "servs" && kind !== "banks") return Promise.resolve(null);
    var S = App.store, ui = App.ui;
    var editing = !!(item && item.id);
    var isBank = kind === "banks";

    // Borrador: se trabaja sobre una copia y solo se guarda al pulsar el botón.
    // Sin id (ítem parcial o ausente) es creación: name/color/theme/logo son valores iniciales.
    var draft = {
      name: item && item.name ? String(item.name).slice(0, 40) : "",
      color: item && item.color ? item.color : PALETTE[0],
      logo: item ? (item.logo || null) : null,
      logoKind: item ? (item.logo ? (item.logoKind || "image") : null) : null,
      theme: item ? (item.theme || "generic") : "generic"
    };
    var original = editing && item.builtin ? S.catalogBuiltin(kind, item.id) : null;

    return new Promise(function (resolve) {
      var decided = false;
      var sh;
      function done(v) {
        if (decided) return;
        decided = true;
        resolve(v);
        if (sh) sh.close();
      }

      /* ---- Vista previa ---- */
      var previewBox = h("div", { class: "cat-preview" });
      function drawPreview() {
        previewBox.innerHTML = "";
        previewBox.appendChild(ui.brandBadge({
          name: draft.name || "?", color: draft.color, logo: draft.logo, logoKind: draft.logoKind
        }, 84));
      }

      /* ---- Nombre ---- */
      var nameInput = h("input", {
        class: "input", type: "text", maxlength: "40", autocomplete: "off",
        placeholder: isBank ? "Nombre del banco" : "Nombre del servicio",
        value: draft.name
      });
      nameInput.addEventListener("input", function () { draft.name = nameInput.value; drawPreview(); });

      /* ---- Paleta ---- */
      var swatches = h("div", { class: "cat-palette", role: "radiogroup", "aria-label": "Color" });
      var colors = PALETTE.slice();
      // Si el color del ítem (p. ej. el de una marca) no está en la paleta, se añade al principio
      if (!colors.some(function (c) { return sameColor(c, draft.color); })) colors.unshift(draft.color);
      function drawSwatches() {
        swatches.innerHTML = "";
        colors.forEach(function (c) {
          var on = sameColor(c, draft.color);
          swatches.appendChild(h("button", {
            type: "button", class: "cat-swatch" + (on ? " on" : ""),
            style: "background:" + c, role: "radio", "aria-checked": on ? "true" : "false",
            "aria-label": "Color " + c,
            onclick: function () { draft.color = c; drawSwatches(); drawPreview(); drawThemes(); }
          }, on ? h("span", { html: ui.icon("check", 16) }) : null));
        });
      }

      /* ---- Imagen ---- */
      var imgActions = h("div", { class: "cat-img-actions" });
      function drawImgActions() {
        imgActions.innerHTML = "";
        imgActions.appendChild(h("button", {
          type: "button", class: "btn btn-secondary btn-sm btn-inline",
          html: ui.icon("camera", 18) + "<span>" + (draft.logo ? "Cambiar imagen" : "Adjuntar imagen") + "</span>",
          onclick: function () {
            ui.pickImage({ maxSize: 512 }).then(function (data) {
              if (!data) return;
              draft.logo = data;
              draft.logoKind = "image";
              drawPreview(); drawImgActions(); drawThemes();
            });
          }
        }));
        if (draft.logo) {
          imgActions.appendChild(h("button", {
            type: "button", class: "btn btn-ghost btn-sm btn-inline",
            onclick: function () {
              draft.logo = null; draft.logoKind = null;
              drawPreview(); drawImgActions(); drawThemes();
            }
          }, "Quitar imagen"));
        }
        // Builtin con logo de fábrica y distinto del actual: permite volver a él
        if (original && original.logo && draft.logo !== original.logo) {
          imgActions.appendChild(h("button", {
            type: "button", class: "btn btn-ghost btn-sm btn-inline",
            onclick: function () {
              draft.logo = original.logo; draft.logoKind = original.logoKind;
              drawPreview(); drawImgActions(); drawThemes();
            }
          }, "Logo original"));
        }
      }

      /* ---- Diseño de tarjeta (solo bancos) ---- */
      var themeGrid = h("div", { class: "cat-themes", role: "radiogroup", "aria-label": "Diseño de tarjeta" });
      function drawThemes() {
        if (!isBank) return;
        themeGrid.innerHTML = "";
        CARD_THEMES.forEach(function (t) {
          var on = draft.theme === t.id;
          themeGrid.appendChild(h("button", {
            type: "button", class: "cat-theme" + (on ? " on" : ""), role: "radio",
            "aria-checked": on ? "true" : "false", "aria-label": t.label,
            onclick: function () { draft.theme = t.id; drawThemes(); }
          },
            h("span", { class: "cat-theme-card cat-theme-" + t.id, style: "--cat-c:" + draft.color },
              h("span", { class: "cat-theme-chip" })),
            h("span", { class: "cat-theme-label" }, t.label)
          ));
        });
      }

      /* ---- Guardar / eliminar ---- */
      function save() {
        var name = draft.name.trim();
        if (!name) {
          ui.toast("Escribe un nombre");
          nameInput.focus();
          return;
        }
        var data = { name: name, color: draft.color, logo: draft.logo, logoKind: draft.logoKind };
        if (isBank) data.theme = draft.theme;
        var saved = editing ? S.updateCatalogItem(kind, item.id, data) : S.addCatalogItem(kind, data);
        if (S.lastSaveError && S.lastSaveError()) ui.toast("No se pudo guardar: sin espacio en el teléfono");
        done(saved);
      }

      function remove() {
        var txt = item.builtin
          ? "¿Quitar «" + item.name + "» de la lista? Podrás volver a mostrarlo cuando quieras."
          : "¿Eliminar «" + item.name + "» de la lista?";
        ui.confirm(txt, { okLabel: item.builtin ? "Quitar" : "Eliminar", danger: true }).then(function (ok) {
          if (!ok) return;
          S.removeCatalogItem(kind, item.id);
          done(null);
        });
      }

      /* ---- Montaje ---- */
      drawPreview(); drawSwatches(); drawImgActions(); drawThemes();

      var content = h("div", { class: "cat-form" },
        previewBox,
        h("div", { class: "field" }, h("label", { class: "label" }, "Nombre"), nameInput),
        h("div", { class: "field" }, h("span", { class: "label" }, "Color"), swatches),
        h("div", { class: "field" }, h("span", { class: "label" }, "Imagen"), imgActions),
        isBank ? h("div", { class: "field" }, h("span", { class: "label" }, "Diseño de tarjeta"), themeGrid) : null,
        h("div", { class: "sheet-actions" },
          h("button", { class: "btn btn-primary", type: "button", onclick: save }, editing ? "Guardar" : "Añadir")
        ),
        editing ? h("button", { class: "btn btn-ghost cat-remove", type: "button", onclick: remove }, "Eliminar de la lista") : null
      );

      nameInput.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); save(); } });

      sh = ui.sheet({
        title: editing ? (isBank ? "Editar banco" : "Editar servicio") : (isBank ? "Nuevo banco" : "Nuevo servicio"),
        content: content,
        onClose: function () { if (!decided) { decided = true; resolve(null); } }
      });
    });
  }

  return {
    editSheet: editSheet,
    cardThemes: CARD_THEMES,
    palette: PALETTE
  };
})();
