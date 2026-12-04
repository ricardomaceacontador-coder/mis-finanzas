window.App = window.App || {};

/*
 * App.pdf: escritor de PDF mínimo y propio (sin librerías).
 *
 *   var doc = App.pdf.create({ pageSize: "A4", title: "..." });   // "A4" (por defecto) o "LETTER"
 *   doc.width, doc.height                      // tamaño de página en puntos
 *   doc.text(str, x, y, { font, size, color, align })   // y = línea base, medida DESDE ARRIBA de la página
 *        font: "Helvetica" (defecto) | "Helvetica-Bold"; size en pt (10); color "#RRGGBB" o [r,g,b] 0-255;
 *        align: "left" (defecto) | "right" | "center" (x es el borde derecho / el centro). Devuelve el ancho usado.
 *   doc.line(x1, y1, x2, y2, { color, width })
 *   doc.rect(x, y, w, h, { fill, stroke, lineWidth })   // y = borde SUPERIOR; sin fill ni stroke rellena de negro
 *   doc.measure(str, { font, size }) -> ancho en pt;  doc.wrap(str, maxWidth, { font, size }) -> [líneas]
 *   doc.addPage() -> nº de página; doc.pageCount(); doc.setPage(n)   // n desde 1: permite escribir pies tras conocer el total
 *   doc.toBytes() -> Uint8Array;  doc.toBlob() -> Blob "application/pdf"
 *
 * Texto en WinAnsiEncoding (cp1252): á é í ó ú ñ ¿ ¡ ü, €, comillas y guiones tipográficos salen bien.
 * "−" (U+2212) se escribe como "-", "→" como "->"; lo que no existe en cp1252 se sustituye por "?".
 * Todo el archivo generado es de 8 bits (cada carácter = 1 byte), por lo que los offsets del xref son bytes exactos.
 */
App.pdf = (function () {
  var PAGE_SIZES = { A4: [595.28, 841.89], LETTER: [612, 792] };
  var FONTS = {
    "Helvetica": { res: "F1", obj: 3 },
    "Helvetica-Bold": { res: "F2", obj: 4 }
  };

  /* ---------- Anchos AFM (unidades de 1/1000 em) para los códigos 32..126 ---------- */

  var W_REG = [].concat(
    [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278], // 32-47
    [556, 556, 556, 556, 556, 556, 556, 556, 556, 556],                                // 0-9
    [278, 278, 584, 584, 584, 556, 1015],                                              // : ; < = > ? @
    [667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611], // A-Z
    [278, 278, 278, 469, 556, 333],                                                    // [ \ ] ^ _ `
    [556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500], // a-z
    [334, 260, 334, 584]                                                               // { | } ~
  );
  var W_BOLD = [].concat(
    [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278],
    [556, 556, 556, 556, 556, 556, 556, 556, 556, 556],
    [333, 333, 584, 584, 584, 611, 975],
    [722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611],
    [333, 278, 333, 584, 556, 333],
    [556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500],
    [389, 280, 389, 584]
  );

  // Caracteres fuera de ASCII cuyo ancho no es el de su letra base: [Helvetica, Helvetica-Bold]
  var W_SPECIAL = {
    "ß": [611, 611], "æ": [889, 889], "Æ": [1000, 1000], "œ": [944, 944], "Œ": [1000, 1000],
    "ø": [611, 611], "Ø": [778, 778], "ð": [556, 611], "Ð": [722, 722], "þ": [556, 611], "Þ": [667, 667],
    "¿": [611, 611], "¡": [333, 333], "×": [584, 584], "÷": [584, 584], "°": [400, 400], "·": [278, 333],
    "«": [556, 556], "»": [556, 556], "–": [556, 556], "—": [1000, 1000], "•": [350, 350], "…": [1000, 1000],
    "€": [556, 556], "’": [222, 278], "‘": [222, 278], "“": [333, 500], "”": [333, 500], "‚": [222, 278], "„": [333, 500],
    "©": [737, 737], "®": [737, 737], "™": [1000, 1000], "ª": [370, 370], "º": [365, 365], "µ": [556, 611],
    "±": [584, 584], "²": [333, 333], "³": [333, 333], "¹": [333, 333], "¼": [834, 834], "½": [834, 834], "¾": [834, 834],
    "¢": [556, 556], "£": [556, 556], "¥": [556, 556], "¤": [556, 556], "§": [556, 556], "¶": [537, 556],
    "¦": [260, 280], "¬": [584, 584], "¨": [333, 333], "´": [333, 333], "¸": [333, 333], "¯": [333, 333],
    " ": [278, 278], "ƒ": [556, 556], "†": [556, 556], "‡": [556, 556], "‰": [1000, 1000], "‹": [333, 333], "›": [333, 333]
  };

  /* ---------- Codificación cp1252 ---------- */

  // Caracteres Unicode que ocupan 0x80-0x9F en cp1252
  var CP1252_HIGH = {
    "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89,
    "Š": 0x8A, "‹": 0x8B, "Œ": 0x8C, "Ž": 0x8E, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95,
    "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9A, "›": 0x9B, "œ": 0x9C, "ž": 0x9E, "Ÿ": 0x9F
  };
  var CP1252_REV = {};
  Object.keys(CP1252_HIGH).forEach(function (ch) { CP1252_REV[CP1252_HIGH[ch]] = ch; });

  /** String -> array de bytes cp1252. Sin saltos de línea (cualquier control pasa a espacio). */
  function encode(str) {
    var s = String(str == null ? "" : str);
    if (s.normalize) s = s.normalize("NFC");
    var out = [];
    Array.from(s).forEach(function (ch) {
      if (ch === "−") { out.push(45); return; }            // signo menos U+2212 -> "-"
      if (ch === "→") { out.push(45, 62); return; }        // flecha -> "->"
      if (ch === "←") { out.push(60, 45); return; }
      var cp = ch.codePointAt(0);
      if (cp < 32) out.push(32);
      else if (cp < 127) out.push(cp);
      else if (cp === 127) out.push(63);
      else if (cp >= 0xA0 && cp <= 0xFF) out.push(cp);
      else if (CP1252_HIGH[ch] !== undefined) out.push(CP1252_HIGH[ch]);
      else out.push(63);
    });
    return out;
  }

  var widthCache = { "Helvetica": [], "Helvetica-Bold": [] };

  /** Ancho (1/1000 em) de un byte cp1252 en la fuente dada. */
  function codeWidth(font, code) {
    var cache = widthCache[font];
    if (cache[code] !== undefined) return cache[code];
    var bold = font === "Helvetica-Bold";
    var w;
    if (code >= 32 && code <= 126) {
      w = (bold ? W_BOLD : W_REG)[code - 32];
    } else {
      var ch = code >= 0x80 && code <= 0x9F ? CP1252_REV[code] : String.fromCharCode(code);
      if (ch && W_SPECIAL[ch]) w = W_SPECIAL[ch][bold ? 1 : 0];
      else if (ch) {
        var base = ch.normalize ? ch.normalize("NFD").charAt(0) : ch; // "é" -> "e": mismo ancho
        var bc = base.charCodeAt(0);
        w = bc >= 32 && bc <= 126 ? (bold ? W_BOLD : W_REG)[bc - 32] : 556;
      } else w = 556;
    }
    cache[code] = w;
    return w;
  }

  function measureCodes(codes, font, size) {
    var sum = 0;
    for (var i = 0; i < codes.length; i++) sum += codeWidth(font, codes[i]);
    return sum * size / 1000;
  }

  function fontName(f) { return FONTS[f] ? f : "Helvetica"; }

  /** Ancho en pt de un texto. */
  function measure(str, o) {
    o = o || {};
    return measureCodes(encode(str), fontName(o.font), o.size || 10);
  }

  /** Parte un texto en líneas que no superen maxWidth (respeta \n; corta palabras más largas que la línea). */
  function wrap(str, maxWidth, o) {
    var lines = [];
    String(str == null ? "" : str).split(/\r?\n/).forEach(function (para) {
      var words = para.split(/\s+/).filter(Boolean);
      if (!words.length) { lines.push(""); return; }
      var line = "";
      words.forEach(function (word) {
        var test = line ? line + " " + word : word;
        if (measure(test, o) <= maxWidth) { line = test; return; }
        if (line) { lines.push(line); line = ""; }
        if (measure(word, o) <= maxWidth) { line = word; return; }
        var chunk = "";
        Array.from(word).forEach(function (ch) {
          if (chunk && measure(chunk + ch, o) > maxWidth) { lines.push(chunk); chunk = ch; }
          else chunk += ch;
        });
        line = chunk;
      });
      lines.push(line);
    });
    return lines;
  }

  /* ---------- Utilidades de escritura ---------- */

  /** Número para el PDF: máx. 2 decimales, sin notación científica. */
  function num(x) {
    x = Math.round((Number(x) || 0) * 100) / 100;
    return String(x === 0 ? 0 : x);
  }

  function num3(x) { return String(Math.round(x * 1000) / 1000); }

  function parseColor(c, fallback) {
    if (Array.isArray(c) && c.length >= 3) {
      return [0, 1, 2].map(function (i) { return Math.max(0, Math.min(255, Number(c[i]) || 0)); });
    }
    var m = /^#?([0-9a-f]{6})$/i.exec(String(c || "").trim());
    if (!m) {
      var m3 = /^#?([0-9a-f]{3})$/i.exec(String(c || "").trim());
      if (m3) m = [null, m3[1].replace(/(.)/g, "$1$1")];
    }
    if (!m) return fallback || [0, 0, 0];
    var n = parseInt(m[1], 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  }

  function colorOp(rgb, stroke) {
    return num3(rgb[0] / 255) + " " + num3(rgb[1] / 255) + " " + num3(rgb[2] / 255) + (stroke ? " RG" : " rg");
  }

  /** Cadena literal PDF "(...)": escapa \ ( ) y escribe en octal todo byte fuera de ASCII imprimible. */
  function pdfString(codes) {
    var s = "(";
    for (var i = 0; i < codes.length; i++) {
      var c = codes[i];
      if (c === 40 || c === 41 || c === 92) s += "\\" + String.fromCharCode(c);
      else if (c >= 32 && c <= 126) s += String.fromCharCode(c);
      else s += "\\" + ("00" + c.toString(8)).slice(-3);
    }
    return s + ")";
  }

  function pad2(n) { return (n < 10 ? "0" : "") + n; }

  /* ---------- Documento ---------- */

  function create(opts) {
    opts = opts || {};
    var size = PAGE_SIZES[String(opts.pageSize || "A4").toUpperCase()] || PAGE_SIZES.A4;
    var W = size[0], H = size[1];
    var pages = [];
    var cur = null;
    var title = opts.title ? String(opts.title) : "";

    function addPage() {
      cur = { ops: [] };
      pages.push(cur);
      return pages.length;
    }
    addPage();

    function setPage(n) {
      n = Math.round(Number(n));
      if (n >= 1 && n <= pages.length) cur = pages[n - 1];
      return pages.length;
    }

    function text(str, x, y, o) {
      o = o || {};
      var font = fontName(o.font);
      var sz = o.size || 10;
      var codes = encode(str);
      if (!codes.length) return 0;
      var w = measureCodes(codes, font, sz);
      var px = o.align === "right" ? x - w : (o.align === "center" ? x - w / 2 : x);
      cur.ops.push("BT /" + FONTS[font].res + " " + num(sz) + " Tf " + colorOp(parseColor(o.color), false) +
        " " + num(px) + " " + num(H - y) + " Td " + pdfString(codes) + " Tj ET");
      return w;
    }

    function line(x1, y1, x2, y2, o) {
      o = o || {};
      cur.ops.push("q " + colorOp(parseColor(o.color, [0, 0, 0]), true) + " " + num(o.width || 1) + " w " +
        num(x1) + " " + num(H - y1) + " m " + num(x2) + " " + num(H - y2) + " l S Q");
    }

    function rect(x, y, w, h, o) {
      o = o || {};
      var fill = o.fill != null && o.fill !== false;
      var stroke = o.stroke != null && o.stroke !== false;
      if (!fill && !stroke) { fill = true; o = { fill: "#000000" }; }
      var ops = "q ";
      if (fill) ops += colorOp(parseColor(o.fill), false) + " ";
      if (stroke) ops += colorOp(parseColor(o.stroke), true) + " " + num(o.lineWidth || 1) + " w ";
      ops += num(x) + " " + num(H - y - h) + " " + num(w) + " " + num(h) + " re " + (fill && stroke ? "B" : (fill ? "f" : "S")) + " Q";
      cur.ops.push(ops);
    }

    /** Archivo completo como Uint8Array. Todo el contenido es de 8 bits: 1 carácter = 1 byte. */
    function toBytes() {
      var out = "%PDF-1.4\n%âãÏÓ\n";
      var offsets = [];
      function add(n, body) {
        offsets[n] = out.length; // bytes: el archivo solo contiene caracteres < 256
        out += n + " 0 obj\n" + body + "\nendobj\n";
      }

      var kids = [];
      pages.forEach(function (p, i) { kids.push((6 + i * 2) + " 0 R"); });

      var d = new Date();
      var created = "D:" + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
      var info = "<< " + (title ? "/Title " + pdfString(encode(title)) + " " : "") + "/Producer (Mis Finanzas) /CreationDate (" + created + ") >>";

      add(1, "<< /Type /Catalog /Pages 2 0 R >>");
      add(2, "<< /Type /Pages /Count " + pages.length + " /Kids [ " + kids.join(" ") + " ] >>");
      add(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
      add(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
      add(5, info);
      pages.forEach(function (p, i) {
        var pageNum = 6 + i * 2, contentNum = pageNum + 1;
        var stream = p.ops.join("\n") + "\n";
        add(pageNum, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + num(W) + " " + num(H) + "] " +
          "/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents " + contentNum + " 0 R >>");
        add(contentNum, "<< /Length " + stream.length + " >>\nstream\n" + stream + "endstream");
      });

      var count = 6 + pages.length * 2; // objetos 0..count-1
      var xrefPos = out.length;
      out += "xref\n0 " + count + "\n0000000000 65535 f \n";
      for (var n = 1; n < count; n++) out += ("0000000000" + offsets[n]).slice(-10) + " 00000 n \n"; // 20 bytes por entrada
      out += "trailer\n<< /Size " + count + " /Root 1 0 R /Info 5 0 R >>\nstartxref\n" + xrefPos + "\n%%EOF\n";

      var bytes = new Uint8Array(out.length);
      for (var i = 0; i < out.length; i++) {
        var c = out.charCodeAt(i);
        if (c > 255) throw new Error("PDF: carácter fuera de 8 bits en la posición " + i);
        bytes[i] = c;
      }
      return bytes;
    }

    function toBlob() { return new Blob([toBytes()], { type: "application/pdf" }); }

    return {
      width: W,
      height: H,
      addPage: addPage,
      setPage: setPage,
      pageCount: function () { return pages.length; },
      text: text,
      line: line,
      rect: rect,
      measure: measure,
      wrap: wrap,
      toBytes: toBytes,
      toBlob: toBlob
    };
  }

  return { create: create, encode: encode, measure: measure, wrap: wrap };
})();
