/*
 * Kagaz Checklist: printable A4 document list for Sarkari Saathi.
 * Stateless: no storage, no network calls. All result text is set via
 * textContent / createElement only (never innerHTML).
 */
(function () {
  "use strict";

  var CONTAINER_ID = "kagaz-print";
  var TAG_LABELS = {
    likely: ["संभावित", "Likely"],
    check_documents: ["दस्तावेज़ जांचें", "Check documents"]
  };

  function getContainer() {
    var el = document.getElementById(CONTAINER_ID);
    if (!el) {
      el = document.createElement("div");
      el.id = CONTAINER_ID;
      document.body.appendChild(el);
    }
    return el;
  }

  function clear(el) {
    while (el.firstChild) {
      el.removeChild(el.firstChild);
    }
  }

  function make(tag, className, text) {
    var el = document.createElement(tag);
    if (className) {
      el.className = className;
    }
    if (text !== undefined && text !== null) {
      el.textContent = String(text);
    }
    return el;
  }

  function buildDocLine(doc) {
    var line = make("li", "kagaz-doc");
    line.appendChild(make("span", "kagaz-box", ""));
    line.appendChild(make("span", "kagaz-doc-name", window.L(doc.name_hi, doc.name_en || doc.name_hi)));
    var where = window.L(doc.where_hi, doc.where_en || doc.where_hi);
    if (where) {
      line.appendChild(make("span", "kagaz-doc-where", " (" + where + ")"));
    }
    return line;
  }

  function buildScheme(item, heldSet) {
    var card = make("section", "kagaz-scheme");

    var head = make("div", "kagaz-scheme-head");
    head.appendChild(make("span", "kagaz-scheme-name",
      window.L(item.name_hi || item.name_en, item.name_en || item.name_hi) || ""));
    head.appendChild(make("span", "kagaz-tag", window.L(TAG_LABELS[item.tag][0], TAG_LABELS[item.tag][1])));
    card.appendChild(head);

    var docs = Array.isArray(item.missing_documents) ? item.missing_documents : [];
    var missing = docs.filter(function (d) {
      return d && !heldSet[d.code];
    });
    if (missing.length > 0) {
      var list = make("ul", "kagaz-docs");
      missing.forEach(function (d) {
        list.appendChild(buildDocLine(d));
      });
      card.appendChild(list);
    }

    if (item.source_url) {
      var source = make("div", "kagaz-source");
      source.appendChild(window.extLink(item.source_url));
      card.appendChild(source);
    }

    if (item.status !== "confirmed") {
      card.appendChild(make("div", "kagaz-pending", window.L("सत्यापन बाकी", "To be verified")));
    }

    return card;
  }

  window.renderKagaz = function renderKagaz(results, profileDocsHeld) {
    var container = getContainer();
    clear(container);

    var heldSet = {};
    if (Array.isArray(profileDocsHeld)) {
      profileDocsHeld.forEach(function (code) {
        heldSet[String(code)] = true;
      });
    }

    var page = make("div", "kagaz-page");
    page.appendChild(make("h1", "kagaz-title", window.L("कागज़ सूची", "Document checklist")));

    var list = Array.isArray(results) ? results : [];
    var shown = list.filter(function (item) {
      return item && Object.prototype.hasOwnProperty.call(TAG_LABELS, item.tag);
    });

    if (shown.length === 0) {
      page.appendChild(make("p", "kagaz-empty", window.L("कोई संभावित योजना नहीं मिली।", "No likely scheme was found.")));
    } else {
      shown.forEach(function (item) {
        page.appendChild(buildScheme(item, heldSet));
      });
    }

    container.appendChild(page);
    return container;
  };

  window.printKagaz = function printKagaz() {
    window.print();
  };
})();
