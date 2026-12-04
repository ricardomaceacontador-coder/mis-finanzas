window.App = window.App || {};

/*
 * App.sankey: diagrama de flujo (Sankey) dibujado a mano en SVG.
 *
 *  App.sankey.render({ columns, links, height, width, fontSize, onNodeTap }) -> elemento DOM (.sankey > svg)
 *    columns: [ [nodo, ...], [nodo, ...], ... ]  (una lista de nodos por columna; node.col se rellena con el índice)
 *             nodo = { id, label, value, color, col? }.  También vale model.nodes (lista plana con node.col).
 *    links:   [ { from: idNodo, to: idNodo, value } ]
 *    height:  alto del viewBox (por defecto 300). width: ancho del viewBox; si se omite se usa el ancho real del
 *             contenedor (escala 1:1, texto de 11px reales) y se repinta al cambiar.
 *    fullDetail: true mantiene las 3 columnas aunque el ancho sea < 420px (pantalla completa). Sin él, en móvil
 *             solo se ven 2 columnas y el desglose de la 3.ª se muestra al tocar el nodo (panel bajo el gráfico).
 *    onNodeTap(nodo): opcional; se llama al tocar una barra o su etiqueta.
 *  App.sankey.fromBudget()        -> { columns, links } en 3 columnas desde el presupuesto del store
 *  App.sankey.fromMonth(y, m)     -> { columns, links } en 2 columnas con los movimientos reales del mes (m: 0-11)
 *  App.sankey.isEmpty(model)      -> true si no hay nada que dibujar
 *  App.sankey.openFullscreen(model, title)  -> overlay a pantalla completa con el diagrama más alto
 *  App.sankey.expandButton(onclick)         -> botón cuadrado beige con icono de expandir
 *  App.sankey.expandIcon(size)              -> string SVG del icono de expandir
 */
App.sankey = (function () {
  var U = App.utils;
  var h = U.h;
  var esc = U.esc;

  var GREEN = "var(--green)"; // tokens: se usan dentro de style="fill:..." (los atributos fill/stroke no admiten var())
  var RED = "var(--red)";
  var GOLD = "var(--accent-2)";
  var GREY = "#8F8579";
  var SUB_COLORS = ["#8C7CE0", "#6B5B95", "#A99BEA", "#5B4FB3", "#B9AEF0", "#7466C9"];
  var SERV_COLORS = ["#E08A2E", "#B86B1B", "#F0A85A", "#9C5A14", "#F5C48A", "#CC7A22"];

  /* ---------- Medición aproximada de texto (sin DOM) ---------- */

  function est(s, fs, bold) {
    var w = 0;
    s = String(s);
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (" iljtf.,:;!|'".indexOf(ch) >= 0) w += 0.3;
      else if ("mwMW@".indexOf(ch) >= 0) w += 0.86;
      else if (ch >= "A" && ch <= "Z") w += 0.66;
      else if (ch >= "0" && ch <= "9") w += 0.58;
      else w += 0.55;
    }
    return w * fs * (bold ? 1.07 : 1);
  }

  /** Recorta name con "…" hasta que quepa en maxW; devuelve "" si ni una letra + "…" caben. */
  function fitName(name, maxW, fs) {
    name = String(name);
    if (est(name, fs, true) <= maxW) return name;
    for (var i = name.length - 1; i >= 1; i--) {
      var cand = name.slice(0, i).replace(/\s+$/, "") + "…";
      if (est(cand, fs, true) <= maxW) return cand;
    }
    return "";
  }

  /* ---------- Normalización del modelo ---------- */

  function normalize(model) {
    var cols = [];
    var byId = {};
    function add(n, c) {
      var v = Math.round(Number(n && n.value) || 0);
      if (!n || !(v > 0) || byId[n.id]) return;
      var node = { id: String(n.id), label: n.label == null ? "" : String(n.label), value: v, color: n.color || GREY, col: c };
      byId[node.id] = node;
      while (cols.length <= c) cols.push([]);
      cols[c].push(node);
    }
    if (model && Array.isArray(model.columns)) {
      model.columns.forEach(function (list, c) {
        while (cols.length <= c) cols.push([]);
        (list || []).forEach(function (n) { add(n, c); });
      });
    } else if (model && Array.isArray(model.nodes)) {
      model.nodes.forEach(function (n) { add(n, Math.max(0, n.col | 0)); });
    }
    while (cols.length && !cols[cols.length - 1].length) cols.pop();
    var links = [];
    ((model && model.links) || []).forEach(function (l) {
      var v = Number(l && l.value) || 0;
      var a = byId[l && l.from], b = byId[l && l.to];
      if (!(v > 0) || !a || !b || b.col <= a.col) return;
      links.push({ from: a, to: b, value: v });
    });
    return { cols: cols, byId: byId, links: links };
  }

  function isEmpty(model) {
    var m = normalize(model);
    return !m.cols.length || !m.links.length;
  }

  /* ---------- Dibujo ---------- */

  function render(opts) {
    opts = opts || {};
    var fixedW = opts.width ? Math.max(200, Math.round(opts.width)) : 0;
    var H = Math.max(120, Math.round(opts.height || 300));
    var fs = Math.max(11, opts.fontSize || 11); // texto efectivo >= 11px (el viewBox se mide a escala 1:1)
    var full = !!opts.fullDetail;
    var m = normalize(opts);
    var box = h("div", { class: "sankey" });
    if (!m.cols.length || !m.links.length) return box;

    var svgHost = h("div", { class: "sk-svg" });
    var detail = h("div", { class: "sk-detail" });
    box.appendChild(svgHost);
    box.appendChild(detail);
    var tappable = typeof opts.onNodeTap === "function";
    var curW = 0, openId = null, kids = {};

    function renderDetail() {
      var ids = Object.keys(kids);
      if (!ids.length) { detail.innerHTML = ""; detail.style.display = "none"; return; }
      detail.style.display = "";
      var node = openId && kids[openId] ? m.byId[openId] : null;
      if (!node) {
        detail.innerHTML = '<div class="sk-hint">' + (ids.length === 1
          ? "Toca «" + esc(m.byId[ids[0]].label) + "» para ver su desglose."
          : "Toca las etiquetas punteadas para ver su desglose.") + "</div>";
        return;
      }
      var rows = kids[openId].map(function (k) {
        return '<div class="sk-detail-row"><i style="background:' + esc(k.color) + '"></i><span class="sk-detail-name">' + esc(k.label) +
          '</span><b>' + esc(U.money(k.value)) + "</b></div>";
      }).join("");
      detail.innerHTML = '<div class="sk-detail-card"><div class="sk-detail-head"><span>' + esc(node.label) + "</span><b>" + esc(U.money(node.value)) +
        "</b></div>" + rows + "</div>";
    }

    function paint(W) {
      curW = W;
      var compact = W < 420 && !full;
      var cols = m.cols, links = m.links;
      kids = {};
      if (compact && cols.length > 2) {
        // Móvil: solo 2 columnas; el desglose de la 3.ª se ofrece al tocar el nodo de la 2.ª
        var tmp = {};
        links.forEach(function (l) {
          if (l.from.col === 1 && l.to.col >= 2) (tmp[l.from.id] = tmp[l.from.id] || []).push(l.to);
        });
        Object.keys(tmp).forEach(function (id) {
          var arr = tmp[id];
          if (arr.length > 1 || arr[0].label !== m.byId[id].label) kids[id] = arr;
        });
        cols = cols.slice(0, 2);
        links = links.filter(function (l) { return l.to.col <= 1; });
      }
      if (openId && !kids[openId]) openId = null;
      var ncols = cols.length;
      var outside = ncols === 2 && W < 420; // etiquetas fuera de las bandas, a la derecha de cada barra

      var nodeW = 10, padX = 4, padY = 6, minH = 5;
      var availH = H - 2 * padY;
      var maxN = 0;
      cols.forEach(function (c) { maxN = Math.max(maxN, c.length); });
      var gap = maxN > 1 ? Math.min(7, availH * 0.25 / (maxN - 1)) : 0;

      // Escala común (misma altura por peso en todas las columnas), con altura mínima por nodo
      function colSum(c) { return c.reduce(function (s, n) { return s + n.value; }, 0); }
      var k = Infinity;
      cols.forEach(function (c) {
        var avail = availH - (c.length - 1) * gap;
        k = Math.min(k, avail / colSum(c));
      });
      for (var it = 0; it < 5; it++) {
        var nk = Infinity;
        cols.forEach(function (c) {
          var avail = availH - (c.length - 1) * gap;
          var smallN = 0, rest = 0;
          c.forEach(function (n) { if (n.value * k < minH) smallN++; else rest += n.value; });
          var kc = rest > 0 ? (avail - smallN * minH) / rest : k;
          nk = Math.min(nk, kc);
        });
        if (!(nk > 0)) nk = 0.0001;
        if (nk >= k - 1e-9) break;
        k = nk;
      }

      // Posiciones horizontales
      var pillGap = outside ? 8 : 4;
      var labelCap = Math.max(104, Math.min(200, Math.round(W * 0.44)));
      var xs = [];
      var span = ncols > 1 ? (W - 2 * padX - nodeW) / (ncols - 1) : 0;
      cols.forEach(function (c, ci) {
        xs[ci] = ncols > 1 ? padX + ci * span : padX + (W - 2 * padX - nodeW) / 2;
      });
      if (outside) xs[1] = W - padX - labelCap - pillGap - nodeW;
      cols.forEach(function (c, ci) {
        var total = (c.length - 1) * gap;
        c.forEach(function (n) { n.x = xs[ci]; n.h = Math.max(minH, n.value * k); total += n.h; });
        var y = padY + Math.max(0, (availH - total) / 2);
        c.forEach(function (n) { n.y = y; y += n.h + gap; });
      });

      // Enlaces: ordenados por la posición del otro extremo para evitar cruces
      links.forEach(function (l) { l.t = Math.max(l.value * k, 0.8); });
      var svg = "";
      var linkSvg = "";
      cols.forEach(function (c) {
        c.forEach(function (n) {
          n.outs = links.filter(function (l) { return l.from === n; }).sort(function (a, b) { return a.to.y - b.to.y; });
          n.ins = links.filter(function (l) { return l.to === n; }).sort(function (a, b) { return a.from.y - b.from.y; });
        });
      });
      cols.forEach(function (c) {
        c.forEach(function (n) {
          var off = 0;
          n.outs.forEach(function (l) { l.y0 = n.y + off; off += l.t; });
          off = 0;
          n.ins.forEach(function (l) { l.y1 = n.y + off; off += l.t; });
        });
      });
      links.forEach(function (l) {
        var x0 = l.from.x + nodeW, x1 = l.to.x, xm = (x0 + x1) / 2;
        var a = l.y0, b = l.y0 + l.t, c2 = l.y1, d = l.y1 + l.t;
        function f(v) { return v.toFixed(2); }
        linkSvg += '<path class="sk-link" d="M' + f(x0) + " " + f(a) + " C" + f(xm) + " " + f(a) + " " + f(xm) + " " + f(c2) + " " + f(x1) + " " + f(c2) +
          " L" + f(x1) + " " + f(d) + " C" + f(xm) + " " + f(d) + " " + f(xm) + " " + f(b) + " " + f(x0) + " " + f(b) + ' Z" style="fill:' + esc(l.to.color) +
          '" fill-opacity="0.3"><title>' + esc(l.from.label + " → " + l.to.label + ": " + U.money(l.value)) + "</title></path>";
      });
      svg += linkSvg;

      // Barras
      var nodeSvg = "";
      cols.forEach(function (c) {
        c.forEach(function (n) {
          var tp = tappable || kids[n.id];
          nodeSvg += '<g class="sk-node' + (tp ? " tap" : "") + '" data-id="' + esc(n.id) + '"><rect x="' + n.x.toFixed(2) + '" y="' + n.y.toFixed(2) +
            '" width="' + nodeW + '" height="' + n.h.toFixed(2) + '" rx="' + (nodeW / 2) + '" style="fill:' + esc(n.color) + '"><title>' +
            esc(n.label + ": " + U.money(n.value)) + "</title></rect></g>";
        });
      });
      svg += nodeSvg;

      // Etiquetas (píldoras blancas). Modo "outside": todas a la derecha de su barra, fuera de las bandas.
      // Modo clásico: última columna a la izquierda de su barra; el resto a la derecha.
      var G = ncols > 1 ? span : W / 2;
      var half = Math.max(40, (G - nodeW - 8) / 2 - 1);
      var padPill = 5;
      var pillSvg = "", guideSvg = "";
      cols.forEach(function (c, ci) {
        var left = !outside && ncols > 1 && ci === ncols - 1;
        var cap;
        if (outside) cap = ci === 0 ? Math.max(60, Math.min(labelCap, xs[1] - (xs[0] + nodeW + pillGap) - 8)) : labelCap;
        else if (ncols === 1) cap = W - nodeW - 2 * padX - 8;
        else if (left || ci === ncols - 2) cap = half;
        else cap = Math.max(half, G - nodeW - 12);

        function makeItems(level) {
          return c.map(function (n) {
            var amt = U.money(n.value);
            var inner = cap - 2 * padPill;
            var sp = est(" ", fs, true), amtW = est(amt, fs, true);
            var singleW = est(n.label, fs, true) + sp + amtW;
            var it2 = { n: n, amt: amt };
            if (n.label && singleW <= inner) {
              it2.mode = "single"; it2.w = singleW + 2 * padPill; it2.hh = fs * 1.75;
            } else if (level === 1) {
              var nm1 = n.label ? fitName(n.label, inner - sp - amtW, fs) : "";
              if (nm1) { it2.mode = "single"; it2.label = nm1; it2.w = est(nm1, fs, true) + sp + amtW + 2 * padPill; it2.hh = fs * 1.75; }
              else { it2.mode = "amount"; it2.w = amtW + 2 * padPill; it2.hh = fs * 1.75; }
            } else {
              var nm = n.label ? fitName(n.label, inner, fs) : "";
              if (nm) {
                it2.mode = "double"; it2.name = nm;
                it2.w = Math.max(est(nm, fs, true), amtW) + 2 * padPill; it2.hh = fs * 2.8;
              } else {
                it2.mode = "amount"; it2.w = amtW + 2 * padPill; it2.hh = fs * 1.75;
              }
            }
            it2.w = Math.min(it2.w, cap);
            it2.mid = n.y + n.h / 2;
            it2.top = it2.mid - it2.hh / 2;
            return it2;
          });
        }
        var items = makeItems(0);
        // Si no caben apiladas, se pasa a una sola línea por píldora
        var stackH = items.reduce(function (s, p) { return s + p.hh + 2; }, 0);
        if (stackH > H - 2) items = makeItems(1);

        // Separación vertical dentro de la columna
        var order = items.slice().sort(function (a, b) { return a.top - b.top; });
        var i;
        var prev = 1;
        for (i = 0; i < order.length; i++) { order[i].top = Math.max(order[i].top, prev); prev = order[i].top + order[i].hh + 2; }
        var limit = H - 1;
        for (i = order.length - 1; i >= 0; i--) {
          if (order[i].top + order[i].hh > limit) order[i].top = limit - order[i].hh;
          limit = order[i].top - 2;
        }

        items.forEach(function (p) {
          var n = p.n;
          var cx = left ? n.x - pillGap - p.w / 2 : n.x + nodeW + pillGap + p.w / 2;
          cx = Math.min(W - p.w / 2 - 1, Math.max(p.w / 2 + 1, cx));
          var cy = p.top + p.hh / 2;
          var col = esc(n.color);
          var t = "";
          function tx(y, inner, weight) {
            return '<text x="' + cx.toFixed(2) + '" y="' + (y + fs * 0.35).toFixed(2) + '" text-anchor="middle" font-size="' + fs +
              '" font-weight="' + weight + '" style="fill:' + col + '">' + inner + "</text>";
          }
          if (p.mode === "single") {
            t = '<text x="' + cx.toFixed(2) + '" y="' + (cy + fs * 0.35).toFixed(2) + '" text-anchor="middle" font-size="' + fs + '" style="fill:' + col + '">' +
              '<tspan font-weight="600">' + esc(p.label || n.label) + '</tspan><tspan font-weight="800"> ' + esc(p.amt) + "</tspan></text>";
          } else if (p.mode === "double") {
            t = tx(cy - fs * 0.62, esc(p.name), 600) + tx(cy + fs * 0.68, esc(p.amt), 800);
          } else {
            t = tx(cy, esc(p.amt), 800);
          }
          // Línea guía cuando la píldora se ha desplazado de su barra
          if (Math.abs(cy - p.mid) > 3) {
            var gx0 = left ? n.x : n.x + nodeW, gx1 = left ? n.x - pillGap : n.x + nodeW + pillGap;
            guideSvg += '<path d="M' + gx0.toFixed(2) + " " + p.mid.toFixed(2) + " L" + gx1.toFixed(2) + " " + cy.toFixed(2) +
              '" fill="none" style="stroke:' + col + '" stroke-opacity=".75" stroke-width="1.2" stroke-linecap="round"/>';
          }
          var tp = tappable || kids[n.id];
          pillSvg += '<g class="sk-pill' + (tp ? " tap" : "") + (kids[n.id] ? " has-kids" : "") + '" data-id="' + esc(n.id) + '"><rect x="' + (cx - p.w / 2).toFixed(2) +
            '" y="' + p.top.toFixed(2) + '" width="' + p.w.toFixed(2) + '" height="' + p.hh.toFixed(2) + '" rx="' + Math.min(p.hh / 2, 11).toFixed(2) +
            '" style="fill:var(--card);stroke:' + (kids[n.id] ? col : "var(--line)") + '" stroke-width="' + (kids[n.id] ? 1.2 : 0.8) + '"' +
            (kids[n.id] ? ' stroke-dasharray="3 2"' : "") + "/>" + t + "<title>" + esc(n.label + ": " + U.money(n.value)) + "</title></g>";
        });
      });
      svg += guideSvg + pillSvg;

      var label = "Diagrama de flujo del dinero: " + cols[0].map(function (n) { return n.label + " " + U.money(n.value); }).join(", ");
      svgHost.innerHTML = '<svg viewBox="0 0 ' + W + " " + H + '" width="100%" preserveAspectRatio="xMidYMid meet" role="img" aria-label="' + esc(label) +
        '" font-family="system-ui,-apple-system,\'Segoe UI\',Roboto,sans-serif">' + svg + "</svg>";
      renderDetail();
    }

    box.addEventListener("click", function (e) {
      var el = e.target && e.target.closest ? e.target.closest("[data-id]") : null;
      if (!el || !box.contains(el)) return;
      var node = m.byId[el.getAttribute("data-id")];
      if (!node) return;
      if (tappable) opts.onNodeTap(node);
      if (kids[node.id]) { openId = openId === node.id ? null : node.id; renderDetail(); }
    });

    if (fixedW) {
      paint(fixedW);
    } else {
      // Ancho automático: se dibuja a escala 1:1 con el ancho real del contenedor (texto legible) y se repinta si cambia.
      var est0 = Math.min(window.innerWidth || 360, 480) - 72;
      paint(Math.max(200, Math.round(est0)));
      var check = function () {
        var w = Math.round(box.clientWidth);
        if (w >= 200 && Math.abs(w - curW) >= 1) paint(w);
      };
      if (typeof ResizeObserver === "function") new ResizeObserver(check).observe(box);
      else {
        setTimeout(check, 0);
        window.addEventListener("resize", function () { if (box.isConnected) check(); });
      }
    }
    return box;
  }

  /* ---------- Modelos ---------- */

  /**
   * Construye columnas y enlaces.
   *  o.income, o.srcLabel, o.excessLabel, o.cats: [{ id, label, value, color }], o.savingsLabel,
   *  o.three (bool), o.split(cat) -> [{ label, value, color }] | null
   */
  function buildFlow(o) {
    var cats = o.cats.filter(function (c) { return c.value > 0; });
    var sum = cats.reduce(function (s, c) { return s + c.value; }, 0);
    var income = Math.max(0, o.income);
    var excess = Math.max(0, sum - income);
    var saving = Math.max(0, income - sum);
    var c0 = [], c1 = [], c2 = [], links = [];

    if (income > 0) c0.push({ id: "src", label: o.srcLabel, value: income, color: GREEN });
    if (excess > 0) c0.push({ id: "exc", label: income > 0 ? o.excessLabel : o.noIncomeLabel, value: excess, color: RED });

    var avail = income;
    cats.forEach(function (c) {
      c1.push({ id: "c:" + c.id, label: c.label, value: c.value, color: c.color });
      var fromSrc = Math.min(c.value, avail);
      avail -= fromSrc;
      if (fromSrc > 0) links.push({ from: "src", to: "c:" + c.id, value: fromSrc });
      if (c.value - fromSrc > 0) links.push({ from: "exc", to: "c:" + c.id, value: c.value - fromSrc });
    });
    if (saving > 0) {
      c1.push({ id: "ahorro", label: o.savingsLabel || "Ahorro", value: saving, color: GOLD });
      links.push({ from: "src", to: "ahorro", value: saving });
    }

    if (o.three) {
      cats.forEach(function (c) {
        var items = o.split ? o.split(c) : null;
        if (items && items.length) {
          items.forEach(function (it, i) {
            var id = "d:" + c.id + ":" + i;
            c2.push({ id: id, label: it.label, value: it.value, color: it.color });
            links.push({ from: "c:" + c.id, to: id, value: it.value });
          });
        } else {
          c2.push({ id: "d:" + c.id, label: c.label, value: c.value, color: c.color });
          links.push({ from: "c:" + c.id, to: "d:" + c.id, value: c.value });
        }
      });
      if (saving > 0) {
        c2.push({ id: "ahorro-d", label: o.savingsLabel || "Ahorro", value: saving, color: GOLD });
        links.push({ from: "ahorro", to: "ahorro-d", value: saving });
      }
    }
    return { columns: o.three ? [c0, c1, c2] : [c0, c1], links: links };
  }

  /** Reparte la categoría en sus recurrentes de gasto activos; null si no hay. Siempre suma c.value. */
  function splitRecurring(c) {
    var recs = App.store.get().recurring.filter(function (r) {
      return r.type === "expense" && r.active !== false && r.categoryId === c.id && r.amount > 0;
    });
    if (!recs.length) return null;
    var total = recs.reduce(function (s, r) { return s + r.amount; }, 0);
    var items = [];
    if (total > c.value) {
      // Presupuesto menor que la suma de recurrentes: se escalan proporcionalmente
      var left = c.value;
      recs.forEach(function (r, i) {
        var v = i === recs.length - 1 ? left : Math.min(left, Math.round(r.amount / total * c.value));
        left -= v;
        if (v > 0) items.push({ label: r.name, value: v });
      });
    } else {
      recs.forEach(function (r) { items.push({ label: r.name, value: r.amount }); });
      if (c.value - total > 0) items.push({ label: "Otros " + c.label.toLowerCase(), value: c.value - total, rest: true });
    }
    var tones = c.id === "servicios" ? SERV_COLORS : SUB_COLORS;
    items.forEach(function (it, i) { it.color = it.rest ? c.color : tones[i % tones.length]; });
    return items;
  }

  function fromBudget() {
    var S = App.store;
    var isLoan = function (id) { return S.isLoanCategory ? S.isLoanCategory(id) : /^prestamo_/.test(id); };
    var cats = S.get().categories.filter(function (c) { return c.kind === "expense" && c.budget > 0 && !isLoan(c.id); })
      .map(function (c) { return { id: c.id, label: c.name, value: Math.round(c.budget), color: c.color }; });
    return buildFlow({
      income: S.salary(), srcLabel: "Salario", excessLabel: "Exceso", noIncomeLabel: "Sin salario",
      cats: cats, three: true,
      split: function (c) { return (c.id === "suscripciones" || c.id === "servicios") ? splitRecurring(c) : null; }
    });
  }

  function fromMonth(y, mo) {
    var S = App.store;
    var tot = S.monthTotals(y, mo);
    var spent = S.spentByCategory(y, mo);
    var cats = [], other = 0;
    var isLoan = function (id) { return S.isLoanCategory ? S.isLoanCategory(id) : /^prestamo_/.test(id); };
    Object.keys(spent).forEach(function (id) {
      if (isLoan(id)) return;
      var c = S.category(id);
      if (c) cats.push({ id: c.id, label: c.name, value: spent[id], color: c.color });
      else other += spent[id];
    });
    cats.sort(function (a, b) { return b.value - a.value; });
    if (other > 0) cats.push({ id: "_sin", label: "Sin categoría", value: other, color: GREY });
    return buildFlow({
      income: tot.income, srcLabel: "Ingresos", excessLabel: "Déficit", noIncomeLabel: "Sin ingresos",
      cats: cats, three: false
    });
  }

  /* ---------- Botón y pantalla completa ---------- */

  function expandIcon(size) {
    size = size || 18;
    return '<svg class="ic" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>';
  }

  function expandButton(onclick) {
    return h("button", { class: "sk-expand", type: "button", "aria-label": "Ver a pantalla completa", html: expandIcon(18), onclick: onclick });
  }

  function openFullscreen(model, title) {
    var UI = App.ui;
    var closed = false;
    var body = h("div", { class: "sk-full-body" });
    var closeBtn = h("button", { class: "icon-btn", type: "button", "aria-label": "Cerrar", html: UI.icon("close", 22) });
    var overlay = h("div", { class: "sk-full", role: "dialog", "aria-modal": "true" },
      h("div", { class: "sk-full-head" }, h("h2", { class: "sk-full-title" }, title || "Adónde va tu dinero"), closeBtn),
      body
    );
    var resizeTimer = null;

    function paint() {
      // Ancho real disponible (menos el padding de 8px por lado) para dibujar a escala 1:1 y que el texto mida 11px reales
      var avail = (body.clientWidth || window.innerWidth - 24) - 16;
      var w = Math.max(280, Math.min(Math.floor(avail), 900));
      var hgt = Math.max(320, Math.min(window.innerHeight - 130, 1400));
      body.innerHTML = "";
      body.appendChild(render({ columns: model.columns, links: model.links, nodes: model.nodes, width: w, height: hgt, fontSize: 11, fullDetail: true }));
    }
    function onResize() { clearTimeout(resizeTimer); resizeTimer = setTimeout(function () { if (!closed) paint(); }, 150); }
    function onKey(e) { if (e.key === "Escape") close(); }
    function close() {
      if (closed) return;
      closed = true;
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      clearTimeout(resizeTimer);
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      if (!document.querySelector(".sheet-layer")) document.body.classList.remove("no-scroll");
    }
    closeBtn.addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    document.body.appendChild(overlay);
    document.body.classList.add("no-scroll");
    paint();
    return { close: close };
  }

  return {
    render: render,
    fromBudget: fromBudget,
    fromMonth: fromMonth,
    isEmpty: isEmpty,
    openFullscreen: openFullscreen,
    expandButton: expandButton,
    expandIcon: expandIcon
  };
})();
