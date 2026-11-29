/*
 * "दस्तावेज़ चित्र" - document picture guide with a tick checklist.
 *
 * window.renderDastavez(container, documents, results)
 *   documents: [{code, name_hi, where_hi, ...}] (de-duplicated by code here too)
 *   results:   /match entries. Each card lists the schemes that need that
 *              document: a scheme needs it when its missing_documents (or,
 *              if provided, its documents) include the document's code.
 *              Scheme names come from name_hi (fallback name_en, then id).
 * window.resetDastavez()  clears all ticks (call on "New search").
 *
 * Ticks live in memory only. Illustrations are generic line drawings, each
 * captioned as a sample, not a real document. Built with DOM APIs only
 * (no innerHTML).
 */
(function () {
  "use strict";

  var SVG_NS = "http://www.w3.org/2000/svg";
  var CAPTION = ["नमूना, असली दस्तावेज़ नहीं", "Sample, not a real document"];
  var TO_VERIFY_LABEL = ["सत्यापन बाकी", "To be verified"];
  var NEEDED_BY = ["यह योजना में ज़रूरी है:", "Needed for:"];
  var NOTE = ["यह निशान केवल आपकी अपनी याद के लिए है। दस्तावेज़ की असली पुष्टि केवल जारी करने वाला कार्यालय करता है।",
    "This tick is only for your own memory. Only the issuing office can verify a document."];
  var EMPTY = ["इस खोज के लिए दस्तावेज़ों की सूची उपलब्ध नहीं है।", "No document list is available for this search."];
  var WHERE_FALLBACK = ["कहाँ से मिलेगा, इसकी जानकारी सत्यापन बाकी है", "Where to get it is still to be verified"];

  // Fixed code -> generic shape. Unknown codes use "page".
  var ART_BY_CODE = {
    land_record: "page",
    income_certificate: "page",
    caste_certificate: "frame",
    birth_certificate: "frame",
    disability_certificate: "frame",
    domicile_certificate: "frame",
    bank_passbook: "book",
    ration_card: "card"
  };

  // Ticks in memory only.
  var ticked = Object.create(null);

  function resetDastavez() {
    ticked = Object.create(null);
  }

  function clear(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function el(tag, className, text) {
    var n = document.createElement(tag);
    if (className) {
      n.className = className;
    }
    if (text !== undefined && text !== null) {
      n.textContent = String(text);
    }
    return n;
  }

  function bi(tag, className, pair) {
    return window.biText(el(tag, className), pair[0], pair[1]);
  }

  function svgEl(name, attrs) {
    var n = document.createElementNS(SVG_NS, name);
    for (var k in attrs) {
      if (Object.prototype.hasOwnProperty.call(attrs, k)) {
        n.setAttribute(k, String(attrs[k]));
      }
    }
    return n;
  }

  function line(svg, x1, y1, x2, y2, light) {
    svg.appendChild(svgEl("line", {
      x1: x1, y1: y1, x2: x2, y2: y2,
      "class": light ? "dc-art-line dc-art-line-light" : "dc-art-line"
    }));
  }

  function frame(svg, x, y, w, h, rx) {
    svg.appendChild(svgEl("rect", {
      x: x, y: y, width: w, height: h, rx: rx, "class": "dc-art-frame"
    }));
  }

  // Generic shapes only: no emblem, letterhead, seal, stamp or form grid.
  function buildIllustration(code) {
    var kind = Object.prototype.hasOwnProperty.call(ART_BY_CODE, code) ? ART_BY_CODE[code] : "page";
    var svg = svgEl("svg", {
      viewBox: "0 0 120 120",
      width: 120,
      height: 120,
      "class": "dc-art",
      "aria-hidden": "true",
      focusable: "false"
    });

    if (kind === "book") {
      frame(svg, 22, 16, 76, 88, 6);
      line(svg, 36, 16, 36, 104, false);
      line(svg, 48, 36, 84, 36, false);
      line(svg, 48, 50, 84, 50, true);
      line(svg, 48, 64, 84, 64, true);
      line(svg, 48, 78, 76, 78, true);
    } else if (kind === "card") {
      frame(svg, 12, 34, 96, 56, 8);
      svg.appendChild(svgEl("rect", {
        x: 24, y: 48, width: 18, height: 14, rx: 2, "class": "dc-art-frame"
      }));
      line(svg, 52, 50, 96, 50, false);
      line(svg, 52, 62, 90, 62, true);
      line(svg, 24, 78, 84, 78, true);
    } else if (kind === "frame") {
      frame(svg, 20, 12, 80, 96, 3);
      frame(svg, 28, 20, 64, 80, 2);
      line(svg, 38, 46, 82, 46, false);
      line(svg, 38, 60, 82, 60, true);
      line(svg, 38, 74, 74, 74, true);
    } else {
      frame(svg, 26, 10, 68, 100, 4);
      line(svg, 38, 28, 82, 28, false);
      line(svg, 38, 42, 82, 42, true);
      line(svg, 38, 56, 82, 56, true);
      line(svg, 38, 70, 82, 70, true);
      line(svg, 38, 84, 70, 84, true);
    }
    return svg;
  }

  function uniqueByCode(list) {
    var seen = Object.create(null);
    var out = [];
    if (!Array.isArray(list)) {
      return out;
    }
    for (var i = 0; i < list.length; i++) {
      var d = list[i];
      if (!d || typeof d.code !== "string" || d.code === "") {
        continue;
      }
      if (seen[d.code]) {
        continue;
      }
      seen[d.code] = true;
      out.push(d);
    }
    return out;
  }

  function hasCode(list, code) {
    if (!Array.isArray(list)) {
      return false;
    }
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].code === code) {
        return true;
      }
    }
    return false;
  }

  function schemeLabel(r) {
    var id = String(r.id || "");
    return [r.name_hi || r.name_en || id, r.name_en || r.name_hi || id];
  }

  // Map document code -> [{id, label, toVerify}] for every scheme that needs it.
  function schemesByCode(results) {
    var map = Object.create(null);
    if (!Array.isArray(results)) {
      return map;
    }
    for (var i = 0; i < results.length; i++) {
      var r = results[i];
      if (!r || typeof r !== "object") {
        continue;
      }
      var key = String(r.id || i);
      var entry = {
        id: key,
        label: schemeLabel(r),
        toVerify: r.status !== "confirmed"
      };
      var codes = Object.create(null);
      var lists = [r.missing_documents, r.documents];
      for (var l = 0; l < lists.length; l++) {
        if (!Array.isArray(lists[l])) {
          continue;
        }
        for (var j = 0; j < lists[l].length; j++) {
          var m = lists[l][j];
          if (m && typeof m.code === "string") {
            codes[m.code] = true;
          }
        }
      }
      for (var code in codes) {
        if (!Object.prototype.hasOwnProperty.call(codes, code)) {
          continue;
        }
        if (!map[code]) {
          map[code] = [];
        }
        map[code].push(entry);
      }
    }
    return map;
  }

  function countTicked(docs) {
    var n = 0;
    for (var i = 0; i < docs.length; i++) {
      if (ticked[docs[i].code]) {
        n++;
      }
    }
    return n;
  }

  function renderDastavez(container, documents, results) {
    if (!container) {
      return;
    }
    clear(container);

    var docs = uniqueByCode(documents);
    var bySchemes = schemesByCode(results);

    var section = el("section", "dc-section");
    section.setAttribute("aria-labelledby", "dc-heading");

    var heading = bi("h3", "dc-heading", ["दस्तावेज़ चित्र", "Document pictures"]);
    heading.id = "dc-heading";
    section.appendChild(heading);

    if (docs.length === 0) {
      section.appendChild(bi("p", "dc-empty", EMPTY));
      container.appendChild(section);
      return;
    }

    var progressText = el("p", "dc-progress");
    progressText.setAttribute("role", "status");
    var bar = el("progress", "dc-progress-bar");
    bar.max = docs.length;

    function updateProgress() {
      var n = countTicked(docs);
      window.biText(progressText, docs.length + " में से " + n + " इकट्ठे किए गए", n + " of " + docs.length + " collected");
      bar.value = n;
    }

    section.appendChild(progressText);
    section.appendChild(bar);
    section.appendChild(bi("p", "dc-note", NOTE));

    var grid = el("div", "dc-grid");
    for (var i = 0; i < docs.length; i++) {
      grid.appendChild(buildCard(docs[i], bySchemes[docs[i].code] || [], updateProgress));
    }
    section.appendChild(grid);

    container.appendChild(section);
    updateProgress();
  }

  function buildNeededBy(schemes) {
    var wrap = el("div", "dc-needed");
    wrap.appendChild(bi("p", "dc-needed-title", NEEDED_BY));
    var list = el("ul", "dc-chips");
    for (var i = 0; i < schemes.length; i++) {
      var s = schemes[i];
      var chip = el("li", "dc-chip");
      chip.appendChild(bi("span", "dc-chip-name", s.label));
      if (s.toVerify) {
        chip.appendChild(bi("span", "dc-chip-flag", TO_VERIFY_LABEL));
      }
      list.appendChild(chip);
    }
    wrap.appendChild(list);
    return wrap;
  }

  function buildCard(doc, schemes, onChange) {
    var card = el("article", "dc-card");

    var figure = el("figure", "dc-figure");
    figure.appendChild(buildIllustration(doc.code));
    figure.appendChild(bi("figcaption", "dc-caption", CAPTION));
    card.appendChild(figure);

    card.appendChild(bi("h4", "dc-name", [doc.name_hi || doc.code, doc.name_en || doc.name_hi || doc.code]));

    var where = el("p", "dc-where");
    where.appendChild(bi("span", "dc-label", ["कहाँ से मिलेगा: ", "Where to get it: "]));
    where.appendChild(bi("span", "", [doc.where_hi || WHERE_FALLBACK[0], doc.where_en || WHERE_FALLBACK[1]]));
    card.appendChild(where);

    if (schemes.length > 0) {
      card.appendChild(buildNeededBy(schemes));
    }

    var label = el("label", "dc-tick");
    var input = document.createElement("input");
    input.type = "checkbox";
    input.checked = !!ticked[doc.code];
    input.addEventListener("change", function () {
      if (input.checked) {
        ticked[doc.code] = true;
      } else {
        delete ticked[doc.code];
      }
      onChange();
    });
    label.appendChild(input);
    label.appendChild(bi("span", "dc-tick-text", ["मेरे पास है", "I have it"]));
    card.appendChild(label);

    return card;
  }

  if (typeof window !== "undefined") {
    window.renderDastavez = renderDastavez;
    window.resetDastavez = resetDastavez;
  }
})();
