/* Rajya Naksha: text state picker (no map geometry).
 * window.renderNaksha(container, schemes)
 *   schemes: array of scheme summaries (id, name_en, name_hi, level, status, source_url).
 * Selecting a state calls GET {API_BASE}/schemes?state=XX.
 * window.INDIA_STATES: [{code, name_hi, name_en}] for 28 states and 8 UTs.
 */
(function () {
  "use strict";

  // Two-letter codes follow common Indian government usage (vehicle/registry style).
  // Odisha = OD, Telangana = TG, Uttarakhand = UK, DNH and DD = DN.
  var STATES = [
    { code: "AP", name_en: "Andhra Pradesh", name_hi: "आंध्र प्रदेश" },
    { code: "AR", name_en: "Arunachal Pradesh", name_hi: "अरुणाचल प्रदेश" },
    { code: "AS", name_en: "Assam", name_hi: "असम" },
    { code: "BR", name_en: "Bihar", name_hi: "बिहार" },
    { code: "CG", name_en: "Chhattisgarh", name_hi: "छत्तीसगढ़" },
    { code: "GA", name_en: "Goa", name_hi: "गोवा" },
    { code: "GJ", name_en: "Gujarat", name_hi: "गुजरात" },
    { code: "HR", name_en: "Haryana", name_hi: "हरियाणा" },
    { code: "HP", name_en: "Himachal Pradesh", name_hi: "हिमाचल प्रदेश" },
    { code: "JH", name_en: "Jharkhand", name_hi: "झारखंड" },
    { code: "KA", name_en: "Karnataka", name_hi: "कर्नाटक" },
    { code: "KL", name_en: "Kerala", name_hi: "केरल" },
    { code: "MP", name_en: "Madhya Pradesh", name_hi: "मध्य प्रदेश" },
    { code: "MH", name_en: "Maharashtra", name_hi: "महाराष्ट्र" },
    { code: "MN", name_en: "Manipur", name_hi: "मणिपुर" },
    { code: "ML", name_en: "Meghalaya", name_hi: "मेघालय" },
    { code: "MZ", name_en: "Mizoram", name_hi: "मिज़ोरम" },
    { code: "NL", name_en: "Nagaland", name_hi: "नागालैंड" },
    { code: "OD", name_en: "Odisha", name_hi: "ओडिशा" },
    { code: "PB", name_en: "Punjab", name_hi: "पंजाब" },
    { code: "RJ", name_en: "Rajasthan", name_hi: "राजस्थान" },
    { code: "SK", name_en: "Sikkim", name_hi: "सिक्किम" },
    { code: "TN", name_en: "Tamil Nadu", name_hi: "तमिलनाडु" },
    { code: "TG", name_en: "Telangana", name_hi: "तेलंगाना" },
    { code: "TR", name_en: "Tripura", name_hi: "त्रिपुरा" },
    { code: "UP", name_en: "Uttar Pradesh", name_hi: "उत्तर प्रदेश" },
    { code: "UK", name_en: "Uttarakhand", name_hi: "उत्तराखंड" },
    { code: "WB", name_en: "West Bengal", name_hi: "पश्चिम बंगाल" },
    { code: "AN", name_en: "Andaman and Nicobar Islands", name_hi: "अंडमान और निकोबार द्वीप समूह" },
    { code: "CH", name_en: "Chandigarh", name_hi: "चंडीगढ़" },
    { code: "DN", name_en: "Dadra and Nagar Haveli and Daman and Diu", name_hi: "दादरा और नगर हवेली और दमन और दीव" },
    { code: "DL", name_en: "Delhi", name_hi: "दिल्ली" },
    { code: "JK", name_en: "Jammu and Kashmir", name_hi: "जम्मू और कश्मीर" },
    { code: "LA", name_en: "Ladakh", name_hi: "लद्दाख" },
    { code: "LD", name_en: "Lakshadweep", name_hi: "लक्षद्वीप" },
    { code: "PY", name_en: "Puducherry", name_hi: "पुडुचेरी" }
  ];

  var MSG_NONE = ["इस राज्य की अलग योजनाएँ अभी जोड़ी नहीं गई हैं", "No separate schemes for this state have been added yet"];
  var MSG_ERROR = ["अभी जानकारी नहीं मिल पाई। कुछ देर बाद फिर कोशिश करें।", "Could not get the information just now. Try again in a while."];
  var MSG_PICK = ["राज्य चुनें", "Choose a state"];

  window.INDIA_STATES = STATES;

  function apiBase() {
    return typeof window.API_BASE === "string" ? window.API_BASE : "";
  }

  function isCentral(s) {
    return !s || s.level !== "state";
  }

  function statusLabel(s) {
    return s.status === "confirmed" ? ["सत्यापित", "Verified"] : ["सत्यापन बाकी", "To be verified"];
  }

  function bi(node, pair) {
    return window.biText(node, pair[0], pair[1]);
  }

  function listSchemes(parent, items, emptyText) {
    var ul = document.createElement("ul");
    ul.className = "naksha-list";
    if (!items.length) {
      var li0 = document.createElement("li");
      bi(li0, emptyText);
      ul.appendChild(li0);
    }
    items.forEach(function (s) {
      var li = document.createElement("li");
      li.className = "naksha-item";
      var name = document.createElement("p");
      name.className = "naksha-name";
      bi(name, [s.name_hi || s.name_en || s.id, s.name_en || s.name_hi || s.id]);
      li.appendChild(name);
      if (s.name_en && s.name_hi) {
        // Hindi mode also shows the English name; English mode shows it once.
        var en = document.createElement("p");
        bi(en, [s.name_en, ""]);
        li.appendChild(en);
      }
      var st = document.createElement("p");
      st.className = "naksha-status";
      bi(st, statusLabel(s));
      li.appendChild(st);
      if (typeof s.source_url === "string" && /^https:\/\//.test(s.source_url)) {
        var a = document.createElement("a");
        a.href = s.source_url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        bi(a, ["आधिकारिक स्रोत", "Official source"]);
        li.appendChild(a);
      }
      ul.appendChild(li);
    });
    parent.appendChild(ul);
  }

  window.renderNaksha = function (container, schemes) {
    if (!container) return;
    container.textContent = "";
    var all = Array.isArray(schemes) ? schemes : [];
    var central = all.filter(isCentral);

    var section = document.createElement("section");
    section.className = "naksha-panel";
    section.setAttribute("aria-labelledby", "naksha-heading");

    var h = document.createElement("h2");
    h.id = "naksha-heading";
    bi(h, ["राज्य के अनुसार योजनाएँ", "Schemes by state"]);
    section.appendChild(h);

    var label = document.createElement("label");
    label.setAttribute("for", "naksha-state");
    bi(label, ["अपना राज्य या केंद्र शासित प्रदेश चुनें", "Choose your state or union territory"]);
    var sel = document.createElement("select");
    sel.id = "naksha-state";
    var first = document.createElement("option");
    first.value = "";
    bi(first, MSG_PICK);
    sel.appendChild(first);
    STATES.forEach(function (s) {
      var o = document.createElement("option");
      o.value = s.code;
      bi(o, [s.name_hi + " (" + s.name_en + ")", s.name_en]);
      sel.appendChild(o);
    });
    section.appendChild(label);
    section.appendChild(sel);

    var status = document.createElement("p");
    status.className = "naksha-status-line";
    status.setAttribute("aria-live", "polite");
    section.appendChild(status);

    var out = document.createElement("div");
    out.className = "naksha-out";
    section.appendChild(out);
    container.appendChild(section);

    sel.addEventListener("change", function () {
      var code = sel.value;
      out.textContent = "";
      status.removeAttribute("data-bi-hi");
      status.textContent = "";
      if (!code) return;
      var st = STATES.filter(function (s) { return s.code === code; })[0];
      bi(status, ["जानकारी देखी जा रही है...", "Looking up..."]);

      fetch(apiBase() + "/schemes?state=" + encodeURIComponent(code))
        .then(function (res) {
          if (!res.ok) throw new Error("status");
          return res.json();
        })
        .then(function (data) {
          var list = Array.isArray(data) ? data : (data && Array.isArray(data.schemes) ? data.schemes : []);
          var stateOnly = list.filter(function (s) {
            return s && s.level === "state";
          });
          bi(status, [st.name_hi + " के लिए परिणाम", "Results for " + st.name_en]);
          var head = document.createElement("h3");
          bi(head, ["राज्य-स्तर की योजनाएँ", "State schemes"]);
          out.appendChild(head);
          if (!stateOnly.length) {
            var none = document.createElement("p");
            none.className = "naksha-none";
            bi(none, MSG_NONE);
            out.appendChild(none);
            var h2 = document.createElement("h3");
            bi(h2, ["केंद्र सरकार की योजनाएँ", "Central government schemes"]);
            out.appendChild(h2);
            listSchemes(out, central, ["कोई केंद्रीय योजना उपलब्ध नहीं है।", "No central scheme is available."]);
          } else {
            listSchemes(out, stateOnly, ["कोई योजना उपलब्ध नहीं है।", "No scheme is available."]);
          }
        })
        .catch(function () {
          bi(status, MSG_ERROR);
        });
    });
  };
})();
