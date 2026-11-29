/* Head-to-head comparison of two schemes from the results list.
 * window.renderCompare(container, results, getProfile)
 *   results    : array of /match result objects (id, name_hi, name_en, ...)
 *   getProfile : function returning the last submitted profile object, or null
 * No storage. Profile is sent to POST /compare and kept only in memory.
 */
(function () {
  "use strict";

  var MSG_PICK = ["दो अलग-अलग योजनाएँ चुनें।", "Choose two different schemes."];
  var MSG_NO_PROFILE = ["तुलना के लिए पहले प्रोफ़ाइल भरें।", "Fill in your profile first to compare."];
  var MSG_ERROR = ["अभी तुलना नहीं हो पाई। कुछ देर बाद फिर कोशिश करें।", "Could not compare just now. Try again in a while."];
  var DISCLAIMER_EN = "This is information only. The official department decides final eligibility.";

  function apiBase() {
    return typeof window.API_BASE === "string" ? window.API_BASE : "";
  }

  function schemeLabel(r) {
    return window.L(r.name_hi || r.name_en, r.name_en || r.name_hi) || r.id;
  }

  function bi(node, pair) {
    return window.biText(node, pair[0], pair[1]);
  }

  function asText(v) {
    if (v === null || v === undefined) return "";
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return String(v);
    if (typeof v === "object") {
      var keys = ["label_hi", "label_en", "name_hi", "name_en", "field", "code", "id"];
      var parts = [];
      for (var i = 0; i < keys.length; i++) {
        if (typeof v[keys[i]] === "string") parts.push(v[keys[i]]);
      }
      if (parts.length) return parts.join(" / ");
    }
    return String(v);
  }

  function makeOption(select, value, text) {
    var o = document.createElement("option");
    o.value = value;
    o.textContent = text;
    select.appendChild(o);
  }

  function makeSelect(id, label, results) {
    var wrap = document.createElement("div");
    wrap.className = "cmp-field";
    var lab = document.createElement("label");
    lab.setAttribute("for", id);
    bi(lab, label);
    var sel = document.createElement("select");
    sel.id = id;
    makeOption(sel, "", window.L("चुनें", "Choose"));
    bi(sel.options[0], ["चुनें", "Choose"]);
    results.forEach(function (r) {
      if (r && typeof r.id === "string") makeOption(sel, r.id, schemeLabel(r));
    });
    wrap.appendChild(lab);
    wrap.appendChild(sel);
    return { wrap: wrap, select: sel };
  }

  function addRow(tbody, cells) {
    var tr = document.createElement("tr");
    cells.forEach(function (c, idx) {
      var cell;
      if (idx === 0) {
        cell = document.createElement("th");
        cell.setAttribute("scope", "row");
      } else {
        cell = document.createElement("td");
      }
      cell.textContent = asText(c);
      tr.appendChild(cell);
    });
    tbody.appendChild(tr);
  }

  function renderTable(box, data, labelA, labelB) {
    var table = document.createElement("table");
    table.className = "cmp-table";
    var caption = document.createElement("caption");
    bi(caption, ["तुलना तालिका", "Comparison table"]);
    table.appendChild(caption);

    var thead = document.createElement("thead");
    var htr = document.createElement("tr");
    [window.L("बिंदु", "Point"), labelA, labelB].forEach(function (t) {
      var th = document.createElement("th");
      th.setAttribute("scope", "col");
      th.textContent = t;
      htr.appendChild(th);
    });
    thead.appendChild(htr);
    table.appendChild(thead);

    var tbody = document.createElement("tbody");
    var a = data.a || {};
    var b = data.b || {};
    var tags = {
      likely: window.L("पात्र होने की संभावना", "Likely eligible"),
      check_documents: window.L("दस्तावेज़ जाँचें", "Check documents"),
      not_eligible: window.L("पात्र नहीं", "Not eligible")
    };
    function docs(entry) {
      var list = Array.isArray(entry.missing_documents) ? entry.missing_documents : [];
      return list.map(function (d) { return window.L(d.name_hi, d.name_en); }).join("; ") ||
        window.L("कोई नहीं", "None");
    }
    addRow(tbody, [window.L("नतीजा", "Result"), tags[a.tag] || "", tags[b.tag] || ""]);
    addRow(tbody, [window.L("बाकी दस्तावेज़", "Documents still needed"), docs(a), docs(b)]);
    table.appendChild(tbody);
    box.appendChild(table);
  }

  window.renderCompare = function (container, results, getProfile) {
    if (!container) return;
    container.textContent = "";
    var list = Array.isArray(results) ? results : [];

    var section = document.createElement("section");
    section.className = "cmp-panel";
    section.setAttribute("aria-labelledby", "cmp-heading");

    var h = document.createElement("h2");
    h.id = "cmp-heading";
    bi(h, ["योजनाओं की सीधी तुलना", "Compare two schemes"]);
    section.appendChild(h);

    if (list.length < 2) {
      var none = document.createElement("p");
      bi(none, ["तुलना के लिए कम से कम दो योजनाएँ चाहिए।", "At least two schemes are needed to compare."]);
      section.appendChild(none);
      container.appendChild(section);
      return;
    }

    var a = makeSelect("cmp-a", ["पहली योजना", "First scheme"], list);
    var b = makeSelect("cmp-b", ["दूसरी योजना", "Second scheme"], list);
    var form = document.createElement("div");
    form.className = "cmp-form";
    form.appendChild(a.wrap);
    form.appendChild(b.wrap);

    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cmp-btn";
    bi(btn, ["तुलना करें", "Compare"]);

    var status = document.createElement("p");
    status.className = "cmp-status";
    status.setAttribute("aria-live", "polite");

    var out = document.createElement("div");
    out.className = "cmp-out";

    section.appendChild(form);
    section.appendChild(btn);
    section.appendChild(status);
    section.appendChild(out);
    container.appendChild(section);

    btn.addEventListener("click", function () {
      out.textContent = "";
      var idA = a.select.value;
      var idB = b.select.value;
      if (!idA || !idB || idA === idB) {
        bi(status, MSG_PICK);
        return;
      }
      var profile = typeof getProfile === "function" ? getProfile() : null;
      if (!profile || typeof profile !== "object") {
        bi(status, MSG_NO_PROFILE);
        return;
      }
      bi(status, ["तुलना हो रही है...", "Comparing..."]);
      btn.disabled = true;

      var body = {};
      Object.keys(profile).forEach(function (k) { body[k] = profile[k]; });
      // Backend /compare reads the two scheme ids as "a" and "b".
      body.lang = window.saathiLang();
      body.a = idA;
      body.b = idB;

      fetch(apiBase() + "/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      })
        .then(function (res) {
          if (!res.ok) throw new Error("status");
          return res.json();
        })
        .then(function (data) {
          btn.disabled = false;
          status.removeAttribute("data-bi-hi");
          status.textContent = "";
          // A reply in the other language would be wrong after a switch.
          if (body.lang !== window.saathiLang()) return;
          var labelA = schemeLabel(list.filter(function (r) { return r.id === idA; })[0] || { id: idA });
          var labelB = schemeLabel(list.filter(function (r) { return r.id === idB; })[0] || { id: idB });
          if (data && data.verdict_text) {
            var v = document.createElement("p");
            v.className = "cmp-verdict";
            v.textContent = data.verdict_text;
            out.appendChild(v);
          }
          renderTable(out, data || {}, labelA, labelB);
          if (data && data.disclaimer) {
            var d = document.createElement("p");
            d.className = "cmp-disclaimer";
            d.textContent = window.L(data.disclaimer, DISCLAIMER_EN);
            out.appendChild(d);
          }
        })
        .catch(function () {
          btn.disabled = false;
          bi(status, MSG_ERROR);
        });
    });
  };
})();
