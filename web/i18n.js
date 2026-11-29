/* Shared language and link helpers for the optional modules.
 * The current language is <html lang>. Text set with biText() carries both
 * languages, so a language switch swaps it in place without re-rendering
 * (the user keeps their place). No storage, no network, no innerHTML.
 */
(function () {
  "use strict";

  function lang() {
    return document.documentElement.lang === "hi" ? "hi" : "en";
  }

  function L(hi, en) {
    return lang() === "en" ? en : hi;
  }

  function biText(node, hi, en) {
    node.setAttribute("data-bi-hi", hi);
    node.setAttribute("data-bi-en", en);
    node.textContent = L(hi, en);
    return node;
  }

  function biAria(node, hi, en) {
    node.setAttribute("data-bi-aria-hi", hi);
    node.setAttribute("data-bi-aria-en", en);
    node.setAttribute("aria-label", L(hi, en));
    return node;
  }

  // Called by app.js after the language changes.
  function applyBi() {
    var l = lang();
    document.querySelectorAll("[data-bi-hi]").forEach(function (node) {
      node.textContent = node.getAttribute("data-bi-" + l);
    });
    document.querySelectorAll("[data-bi-aria-hi]").forEach(function (node) {
      node.setAttribute("aria-label", node.getAttribute("data-bi-aria-" + l));
    });
  }

  // A link that opens in a new tab. Anything that is not https stays plain text.
  function extLink(url, text) {
    if (typeof url !== "string" || !/^https:\/\/[^\s]+$/.test(url)) {
      return document.createTextNode(text === undefined ? String(url || "") : text);
    }
    var a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.className = "ext-link";
    a.textContent = text === undefined ? url : text;
    return a;
  }

  // Appends text to parent, turning any https address inside it into a link.
  function linkify(parent, text) {
    String(text).split(/(https:\/\/[^\s"'<>]+)/).forEach(function (part, i) {
      if (!part) return;
      if (i % 2 === 0) {
        parent.appendChild(document.createTextNode(part));
        return;
      }
      // Keep sentence punctuation outside the link.
      var tail = "";
      while (/[.,;:!?\]]$/.test(part) || (/\)$/.test(part) && part.indexOf("(") === -1)) {
        tail = part.slice(-1) + tail;
        part = part.slice(0, -1);
      }
      parent.appendChild(extLink(part));
      if (tail) parent.appendChild(document.createTextNode(tail));
    });
    return parent;
  }

  window.saathiLang = lang;
  window.L = L;
  window.biText = biText;
  window.biAria = biAria;
  window.applyBi = applyBi;
  window.extLink = extLink;
  window.linkify = linkify;
})();
