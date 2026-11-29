/*
 * "स्पष्ट नज़र" (Saaf Nazar) - display access panel.
 *
 * window.initSaaf(panelEl)
 *   Builds three switches (large text, high contrast, calm motion) and a
 *   "Check contrast" button inside panelEl. Switches only toggle classes on
 *   <html>: saaf-large-text, saaf-high-contrast, saaf-calm-motion.
 *
 * Nothing is stored. No localStorage, cookies or any persistence: the state
 * is whatever classes are on <html> while the page is open.
 *
 * The contrast check is an automated estimate of WCAG 2.x contrast for text
 * elements against their computed background. It is not a certification.
 */
(function () {
  "use strict";

  var THRESHOLD = 4.5;
  var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1 };
  var FAIL_CLASS = "saaf-fail-outline";

  var SWITCHES = [
    { key: "large", cls: "saaf-large-text", label: "बड़े अक्षर", en: "Large text" },
    { key: "contrast", cls: "saaf-high-contrast", label: "उच्च कंट्रास्ट", en: "High contrast" },
    { key: "calm", cls: "saaf-calm-motion", label: "शांत गति", en: "Calm motion" }
  ];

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

  function bi(tag, className, hi, en) {
    return window.biText(el(tag, className), hi, en);
  }

  // ---- colour maths (WCAG 2.x) -------------------------------------------

  // Parses "rgb(r, g, b)" or "rgba(r, g, b, a)". Returns null if unparsable.
  function parseRgba(str) {
    if (typeof str !== "string") {
      return null;
    }
    var m = str.match(/[\d.]+/g);
    if (!m || m.length < 3) {
      return null;
    }
    var a = m.length >= 4 ? parseFloat(m[3]) : 1;
    return {
      r: parseFloat(m[0]),
      g: parseFloat(m[1]),
      b: parseFloat(m[2]),
      a: isFinite(a) ? a : 1
    };
  }

  // Composite a translucent colour over an opaque one.
  function over(top, bottom) {
    var a = top.a;
    return {
      r: top.r * a + bottom.r * (1 - a),
      g: top.g * a + bottom.g * (1 - a),
      b: top.b * a + bottom.b * (1 - a),
      a: 1
    };
  }

  function channel(c) {
    var s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }

  function luminance(c) {
    return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
  }

  function contrastRatio(c1, c2) {
    var l1 = luminance(c1);
    var l2 = luminance(c2);
    var hi = Math.max(l1, l2);
    var lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  }

  // Effective opaque background behind an element. Assumes white at the root.
  // Returns {color, uncertain}; uncertain is true when a background image is found.
  function effectiveBackground(node) {
    var layers = [];
    var uncertain = false;
    for (var n = node; n && n.nodeType === 1; n = n.parentElement) {
      var cs = window.getComputedStyle(n);
      if (cs.backgroundImage && cs.backgroundImage !== "none") {
        uncertain = true;
      }
      var bg = parseRgba(cs.backgroundColor);
      if (bg && bg.a > 0) {
        layers.push(bg);
        if (bg.a >= 1) {
          break;
        }
      }
    }
    var color = { r: 255, g: 255, b: 255, a: 1 };
    for (var i = layers.length - 1; i >= 0; i--) {
      color = over(layers[i], color);
    }
    return { color: color, uncertain: uncertain };
  }

  function hasOwnText(node) {
    for (var c = node.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3 && /\S/.test(c.nodeValue)) {
        return true;
      }
    }
    return false;
  }

  function isVisible(node) {
    if (node.getClientRects().length === 0) {
      return false;
    }
    var cs = window.getComputedStyle(node);
    return cs.display !== "none" && cs.visibility !== "hidden";
  }

  function measure(node) {
    var cs = window.getComputedStyle(node);
    var fg = parseRgba(cs.color);
    if (!fg) {
      return null;
    }
    var bgInfo = effectiveBackground(node);
    var text = over(fg, bgInfo.color);
    return {
      ratio: contrastRatio(text, bgInfo.color),
      uncertain: bgInfo.uncertain
    };
  }

  // ---- contrast check -----------------------------------------------------

  function runContrastCheck(panelEl, output) {
    clear(output);

    var prior = document.querySelectorAll("." + FAIL_CLASS);
    for (var p = 0; p < prior.length; p++) {
      prior[p].classList.remove(FAIL_CLASS);
    }

    var bodyResult = document.body ? measure(document.body) : null;
    var checked = 0;
    var failures = 0;
    var uncertain = 0;
    var unparsed = 0;
    var lowest = null;
    var all = document.body ? document.body.querySelectorAll("*") : [];

    for (var i = 0; i < all.length; i++) {
      var node = all[i];
      if (SKIP_TAGS[node.tagName] || panelEl.contains(node) || !hasOwnText(node) || !isVisible(node)) {
        continue;
      }
      var m = measure(node);
      if (!m) {
        unparsed++;
        continue;
      }
      checked++;
      if (m.uncertain) {
        uncertain++;
      }
      if (lowest === null || m.ratio < lowest.ratio) {
        lowest = { ratio: m.ratio };
      }
      // A background image cannot be measured reliably, so it is not called a failure.
      if (m.ratio < THRESHOLD && !m.uncertain) {
        failures++;
        node.classList.add(FAIL_CLASS);
      }
    }

    var ratio = bodyResult ? bodyResult.ratio.toFixed(1) : null;
    output.appendChild(bi("p", null, "मुख्य पाठ (body): " + (ratio || "जाँच नहीं हो सकी") + ":1",
      "Body text: " + (ratio || "could not check") + ":1"));
    output.appendChild(bi("p", null, "जाँचे गए पाठ तत्व: " + checked, "Text elements checked: " + checked));
    if (lowest) {
      output.appendChild(bi("p", null, "सबसे कम अनुपात: " + lowest.ratio.toFixed(1) + ":1",
        "Lowest ratio: " + lowest.ratio.toFixed(1) + ":1"));
    }
    output.appendChild(bi("p", null, "4.5:1 से कम तत्व: " + failures, "Elements below 4.5:1: " + failures));

    var verdict;
    if (checked === 0) {
      verdict = ["कोई पाठ जाँचा नहीं जा सका", "No text could be checked"];
    } else if (failures > 0) {
      verdict = ["विफल", "Fail"];
    } else if (uncertain > 0 || unparsed > 0) {
      verdict = ["पास (कुछ तत्वों की हाथ से जाँच बाकी है)", "Pass (some elements need a manual check)"];
    } else {
      verdict = ["पास", "Pass"];
    }
    output.appendChild(bi("p", "saaf-verdict", "नतीजा: " + verdict[0], "Result: " + verdict[1]));

    if (uncertain > 0) {
      output.appendChild(bi("p", null, "बैकग्राउंड इमेज वाले तत्व: " + uncertain + " (हाथ से जाँचें)",
        "Elements over background images: " + uncertain + " (check by eye)"));
    }
    if (failures > 0) {
      output.appendChild(bi("p", null, "जिन तत्वों का कंट्रास्ट कम है, उनके चारों ओर डैश्ड बॉर्डर दिखाया गया है।",
        "Low-contrast elements are outlined with a dashed border."));
    }
    output.appendChild(bi("p", "saaf-disclaimer", "यह एक स्वचालित जाँच है, प्रमाणन नहीं।",
      "This is an automated check, not a certification."));
  }

  function clear(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  // ---- panel --------------------------------------------------------------

  function initSaaf(panelEl) {
    if (!panelEl || !document.documentElement) {
      return;
    }
    clear(panelEl);
    panelEl.classList.add("saaf-panel");
    panelEl.setAttribute("role", "region");
    window.biAria(panelEl, "दृश्य सुविधा", "Display settings");

    var root = document.documentElement;
    panelEl.appendChild(bi("h2", "saaf-title", "दृश्य सुविधा", "Display settings"));
    panelEl.appendChild(bi("p", "saaf-note", "कुछ भी सेव नहीं होता। यह पसंद केवल इस पेज के खुले रहने तक रहती है।",
      "Nothing is saved. These choices last only while this page is open."));

    var announce = el("p", "saaf-status");
    announce.setAttribute("role", "status");
    announce.setAttribute("aria-live", "polite");

    var switchButtons = {};

    function paint(sw) {
      var on = root.classList.contains(sw.cls);
      var btn = switchButtons[sw.key];
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      window.biText(btn, sw.label + ": " + (on ? "चालू" : "बंद"), sw.en + ": " + (on ? "On" : "Off"));
    }

    SWITCHES.forEach(function (sw) {
      var btn = el("button", "saaf-switch");
      btn.type = "button";
      switchButtons[sw.key] = btn;
      btn.addEventListener("click", function () {
        var on = root.classList.toggle(sw.cls);
        paint(sw);
        window.biText(announce, sw.label + (on ? " चालू" : " बंद"), sw.en + (on ? " on" : " off"));
      });
      panelEl.appendChild(btn);
      paint(sw);
    });

    var checkBtn = bi("button", "saaf-action", "रंग कंट्रास्ट जाँचें", "Check colour contrast");
    checkBtn.type = "button";
    panelEl.appendChild(checkBtn);

    var output = el("div", "saaf-result");
    checkBtn.addEventListener("click", function () {
      window.biText(announce, "कंट्रास्ट जाँच चल रही है", "Checking contrast");
      runContrastCheck(panelEl, output);
      window.biText(announce, "कंट्रास्ट जाँच पूरी हुई", "Contrast check finished");
    });

    panelEl.appendChild(announce);
    panelEl.appendChild(output);
  }

  if (typeof window !== "undefined") {
    window.initSaaf = initSaaf;
  }
})();
