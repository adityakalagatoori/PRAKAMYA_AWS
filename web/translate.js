/* Telugu, Tamil, Kannada, Bengali, Malayalam and Gujarati.
 * The app renders these in English; this layer swaps each string for the one in
 * lang/<code>.js as it appears, and puts the English back before a switch.
 * Anything without a translation stays in English. Elements marked
 * translate="no" (official quotes and clause text) are never touched.
 * No storage, no network except the same-origin dictionary file, no innerHTML.
 */
(function () {
  "use strict";

  var LOCALES = {
    hi: "hi-IN", en: "en-IN", te: "te-IN", ta: "ta-IN",
    kn: "kn-IN", bn: "bn-IN", ml: "ml-IN", gu: "gu-IN"
  };
  var ATTRS = ["aria-label", "title", "placeholder", "alt", "label"];
  var SKIP = "[translate=no], script, style, textarea, noscript, blockquote, .i18n-hi";

  var dicts = (window.SAATHI_DICTS = window.SAATHI_DICTS || {});
  var dict = null;
  var patterns = [];
  var code = "hi";
  var texts = new WeakMap(); // text node -> {en, out}
  var attrs = new WeakMap(); // element -> {name: {en, out}}
  var langs = new WeakMap(); // element -> original lang attribute
  var misses = {};

  function has(key) { return Object.prototype.hasOwnProperty.call(dict, key); }

  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

  function compile() {
    patterns = Object.keys(dict).filter(function (k) { return /\{\w+\}/.test(k); })
      .sort(function (a, b) { return b.replace(/\{\w+\}/g, "").length - a.replace(/\{\w+\}/g, "").length; })
      .map(function (key) {
        var names = [];
        var source = key.split(/(\{\w+\})/).map(function (part) {
          var m = /^\{(\w+)\}$/.exec(part);
          if (!m) return escapeRe(part);
          names.push(m[1]);
          return "(.+?)";
        }).join("");
        // One word plus a hole ("Income {v}") would swallow ordinary sentences, so
        // those apply only when the captured value is itself a known string.
        var strict = /^(\w+ \{v\}|\{v\} \w+)$/.test(key);
        return { re: new RegExp("^" + source + "$"), names: names, out: dict[key], strict: strict };
      });
  }

  // Numbers, links and punctuation need no translation.
  function neutral(s) {
    return !/[A-Za-z]{2}/.test(s.replace(/https?:\/\/\S+|\S+\.(gov|nic)\.in\S*|Rs|OTP|PIN|UPI|APK|QR|PDF/g, ""));
  }

  function joined(parts, glue, depth) {
    var changed = false;
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var hit = null;
      for (var j = parts.length; j > i + 1 && hit === null; j--) {
        var run = parts.slice(i, j).join(glue);
        if (has(run)) {
          hit = dict[run];
          i = j - 1;
        }
      }
      if (hit === null) {
        hit = find(parts[i], depth + 1);
        if (hit === null) {
          if (!neutral(parts[i])) return null;
          out.push(parts[i]);
          continue;
        }
      }
      changed = true;
      out.push(hit);
    }
    return changed ? out.join(glue) : null;
  }

  // Returns the translation of an English string, or null.
  function find(s, depth) {
    s = String(s).replace(/\s+/g, " ").trim();
    if (!s || !dict || depth > 4) return null;
    if (has(s)) return dict[s];
    for (var i = 0; i < patterns.length; i++) {
      var m = patterns[i].re.exec(s);
      if (!m || (patterns[i].strict && !has(m[1]))) continue;
      var p = patterns[i];
      return p.out.replace(/\{(\w+)\}/g, function (all, name) {
        var at = p.names.indexOf(name);
        if (at === -1) return all;
        var value = m[at + 1];
        var inner = find(value, depth + 1);
        return inner === null ? value : inner;
      });
    }
    var tail = /^(.*?)(\s*[:.…]+)$/.exec(s);
    if (tail && has(tail[1])) return dict[tail[1]] + tail[2];
    var separators = [" - ", " · ", " | ", ": ", "; ", ", "];
    for (var j = 0; j < separators.length; j++) {
      var parts = s.split(separators[j]);
      if (parts.length > 1) {
        var out = joined(parts, separators[j], depth);
        if (out !== null) return out;
      }
    }
    var sentences = s.split(/(?<=[.?!])\s+/);
    if (sentences.length > 1) return joined(sentences, " ", depth);
    if (tail) {
      var head = find(tail[1], depth + 1);
      if (head !== null) return head + tail[2];
    }
    return null;
  }

  function skipped(el) { return !el || !!el.closest(SKIP); }

  function doText(node) {
    var el = node.parentElement;
    if (skipped(el)) return;
    var record = texts.get(node);
    if (record && node.nodeValue === record.out) return;
    var en = node.nodeValue;
    if (!/[A-Za-z]/.test(en)) return;
    var hit = find(en, 0);
    if (hit === null) {
      if (!neutral(en)) misses[en.replace(/\s+/g, " ").trim()] = true;
      return;
    }
    var out = en.match(/^\s*/)[0] + hit + en.match(/\s*$/)[0];
    texts.set(node, { en: en, out: out });
    node.nodeValue = out;
    if (el.getAttribute("lang") === "en") {
      langs.set(el, "en");
      el.setAttribute("lang", code);
    }
  }

  function doAttrs(el) {
    if (skipped(el)) return;
    ATTRS.forEach(function (name) {
      var value = el.getAttribute(name);
      if (!value || !/[A-Za-z]/.test(value)) return;
      var records = attrs.get(el) || {};
      if (records[name] && records[name].out === value) return;
      var hit = find(value, 0);
      if (hit === null) {
        if (!neutral(value)) misses[value] = true;
        return;
      }
      records[name] = { en: value, out: hit };
      attrs.set(el, records);
      el.setAttribute(name, hit);
    });
  }

  function walk(root, text, element) {
    if (root.nodeType === 3) { text(root); return; }
    if (root.nodeType !== 1) return;
    element(root);
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      var n = walker.currentNode;
      if (n.nodeType === 3) text(n);
      else element(n);
    }
  }

  var observer = new MutationObserver(function (list) {
    if (!dict) return;
    list.forEach(function (change) {
      if (change.type === "childList") {
        change.addedNodes.forEach(function (n) { walk(n, doText, doAttrs); });
      } else if (change.type === "characterData") {
        doText(change.target);
      } else {
        doAttrs(change.target);
      }
    });
  });

  function restore() {
    observer.disconnect();
    walk(document.documentElement, function (node) {
      var record = texts.get(node);
      if (record && node.nodeValue === record.out) node.nodeValue = record.en;
      texts.delete(node);
    }, function (el) {
      var records = attrs.get(el);
      if (records) {
        Object.keys(records).forEach(function (name) {
          if (el.getAttribute(name) === records[name].out) el.setAttribute(name, records[name].en);
        });
        attrs.delete(el);
      }
      if (langs.has(el)) {
        el.setAttribute("lang", langs.get(el));
        langs.delete(el);
      }
    });
    dict = null;
  }

  function start() {
    dict = dicts[code];
    misses = {};
    compile();
    walk(document.documentElement, doText, doAttrs);
    observer.observe(document.documentElement, {
      subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS
    });
  }

  // Call restore() before the app re-renders, then use(code) after it.
  function use(next) {
    code = LOCALES[next] ? next : "hi";
    if (code === "hi" || code === "en") return;
    if (dicts[code]) { start(); return; }
    var script = document.createElement("script");
    var wanted = code;
    script.src = "lang/" + wanted + ".js";
    script.onload = function () { if (code === wanted && !dict && dicts[wanted]) start(); };
    document.head.appendChild(script);
  }

  window.saathiI18n = {
    locales: LOCALES,
    restore: restore,
    use: use,
    ready: function () { return !!dict; },
    misses: function () { return Object.keys(misses); }
  };
  // For text that never reaches the page: speech and calendar files.
  window.trText = function (s) {
    var hit = dict ? find(s, 0) : null;
    return hit === null ? s : hit;
  };
  // Locale for dates and speech in the chosen language.
  window.uiLocale = function () { return LOCALES[code] || "en-IN"; };
})();
