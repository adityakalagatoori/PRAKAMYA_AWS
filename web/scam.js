// Scheme message check screen and the "last checked" strip.
// Text is built with textContent only. Nothing is stored in the browser.
(function () {
  "use strict";

  var LEVELS = {
    danger: { hi: "खतरा: इस संदेश पर भरोसा न करें", en: "Danger: do not act on this message" },
    caution: { hi: "सावधान: कुछ भी करने से पहले जाँच करें", en: "Caution: check before you do anything" },
    no_signs: {
      hi: "कोई आम खतरे का संकेत नहीं मिला। फिर भी इसे सुरक्षित मानकर न चलें।",
      en: "No common warning sign found. Do not assume it is safe."
    }
  };
  var LINK_KINDS = {
    official: { hi: "सरकारी पता (gov.in / nic.in)", en: "Government address (gov.in / nic.in)" },
    lookalike: { hi: "सरकारी जैसा दिखता है, पर सरकारी नहीं", en: "Looks official, but is not" },
    disguised: { hi: "असली पता छिपाया गया है", en: "Hides its real address" },
    ip_address: { hi: "सिर्फ़ अंकों वाला पता", en: "Bare number address" },
    shortened: { hi: "छोटा किया गया लिंक", en: "Shortened link" },
    not_official: { hi: "सरकारी पता नहीं", en: "Not a government address" }
  };

  var lastResult = null;
  var samples = [];

  function $(id) { return document.getElementById(id); }
  function lang() { return document.documentElement.lang === "hi" ? "hi" : "en"; }
  function api(path) { return (window.API_BASE || "") + path; }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // Both languages are added; CSS shows the one that matches <html lang>.
  function both(tag, cls, hi, en) {
    var node = el(tag, cls);
    var h = el("span", "i18n-hi", hi);
    h.lang = "hi";
    var e = el("span", "i18n-en", en);
    e.lang = "en";
    node.appendChild(h);
    node.appendChild(e);
    return node;
  }

  function clear(node) { node.textContent = ""; }

  function stopSpeech() {
    if (window.speechSynthesis) window.speechSynthesis.cancel();
  }

  function speak() {
    if (!lastResult || !window.speechSynthesis) return;
    var l = lang();
    var parts = [LEVELS[lastResult.level][l]];
    lastResult.signals.forEach(function (s) { parts.push(s["title_" + l] + (l === "hi" ? "। " : ". ") + s["why_" + l]); });
    parts = parts.concat(lastResult["advice_" + l]);
    stopSpeech();
    var u = new SpeechSynthesisUtterance(parts.map(window.trText).join(l === "hi" ? "। " : ". "));
    u.lang = window.uiLocale();
    window.speechSynthesis.speak(u);
  }

  function render(result) {
    var out = $("scam-result");
    clear(out);
    lastResult = result;
    var level = LEVELS[result.level] ? result.level : "caution";

    var banner = el("div", "scam-banner scam-" + level);
    var mark = el("span", "scam-mark");
    mark.setAttribute("aria-hidden", "true");
    banner.appendChild(mark);
    banner.appendChild(both("h3", "scam-verdict", LEVELS[level].hi, LEVELS[level].en));
    out.appendChild(banner);

    if (window.speechSynthesis) {
      var listen = both("button", "btn-secondary scam-listen", "सुनिए", "Listen");
      listen.type = "button";
      listen.addEventListener("click", speak);
      out.appendChild(listen);
    }

    if (result.signals.length) {
      out.appendChild(both("h4", "", "क्यों", "Why"));
      var list = el("ul", "scam-reasons");
      result.signals.forEach(function (s) {
        var item = el("li", "scam-reason scam-" + (s.severity === "high" ? "danger" : "caution"));
        item.appendChild(both("strong", "", s.title_hi, s.title_en));
        item.appendChild(both("p", "", s.why_hi, s.why_en));
        list.appendChild(item);
      });
      out.appendChild(list);
    }

    if (result.links.length) {
      out.appendChild(both("h4", "", "संदेश के लिंक", "Links in the message"));
      var links = el("ul", "scam-links");
      result.links.forEach(function (l) {
        var item = el("li", "");
        // Shown as plain text on purpose: a suspicious link must never be clickable.
        item.appendChild(el("code", "", l.host));
        var kind = LINK_KINDS[l.kind] || LINK_KINDS.not_official;
        item.appendChild(both("span", "scam-kind", kind.hi, kind.en));
        links.appendChild(item);
      });
      out.appendChild(links);
    }

    if (result.schemes.length) {
      out.appendChild(both("h4", "", "असली सरकारी वेबसाइट", "The real government website"));
      var real = el("ul", "scam-links");
      result.schemes.forEach(function (s) {
        var item = el("li", "");
        item.appendChild(both("span", "", s.name_hi, s.name_en));
        if (s.official_url.indexOf("https://") === 0) {
          var a = el("a", "scam-official", s.official_url.slice(8));
          a.href = s.official_url;
          a.rel = "noopener noreferrer";
          a.target = "_blank";
          item.appendChild(a);
        }
        real.appendChild(item);
      });
      out.appendChild(real);
    }

    var help = el("div", "scam-help");
    help.appendChild(both("h4", "", "अब क्या करें", "What to do now"));
    var advice = el("ul", "");
    result.advice_hi.forEach(function (text, i) { advice.appendChild(both("li", "", text, result.advice_en[i])); });
    help.appendChild(advice);
    var call = both("a", "btn-primary", "1930 पर कॉल करें", "Call 1930");
    call.href = "tel:1930";
    help.appendChild(call);
    out.appendChild(help);
    out.appendChild(both("p", "scam-note", result.disclaimer_hi, result.disclaimer_en));
  }

  function showError(hi, en) {
    var out = $("scam-result");
    clear(out);
    lastResult = null;
    var box = both("p", "scam-error", hi, en);
    box.setAttribute("role", "alert");
    out.appendChild(box);
  }

  function check() {
    var text = $("scam-text").value.trim();
    stopSpeech();
    if (!text) {
      showError("पहले संदेश चिपकाएँ।", "Paste a message first.");
      $("scam-text").focus();
      return;
    }
    var button = $("scam-check");
    button.disabled = true;
    clear($("scam-result"));
    $("scam-result").appendChild(both("p", "scam-note", "जाँच हो रही है…", "Checking…"));
    fetch(api("/scamcheck"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: text.slice(0, 1000) })
    }).then(function (res) {
      if (!res.ok) throw new Error("status " + res.status);
      return res.json();
    }).then(render).catch(function () {
      showError("जाँच नहीं हो पाई। फिर से कोशिश करें। तब तक संदेश पर भरोसा न करें।",
        "The check did not work. Try again. Until then, do not trust the message.");
    }).then(function () { button.disabled = false; });
  }

  function fillSamples() {
    var select = $("scam-sample");
    var current = select.value;
    clear(select);
    var first = el("option", "", lang() === "hi" ? "एक नमूना चुनें" : "Choose a sample");
    first.value = "";
    select.appendChild(first);
    [["scam", "ठगी जैसे नमूने", "Scam-style samples"], ["genuine", "सामान्य नमूने", "Ordinary samples"]]
      .forEach(function (group) {
        var og = el("optgroup", "");
        og.label = lang() === "hi" ? group[1] : group[2];
        samples.forEach(function (s) {
          if (s.kind !== group[0]) return;
          var option = el("option", "", lang() === "hi" ? s.title_hi : s.title_en);
          option.value = s.id;
          og.appendChild(option);
        });
        select.appendChild(og);
      });
    select.value = current;
  }

  function formatDate(iso) {
    var d = new Date(iso + "T00:00:00Z");
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString(window.uiLocale(),
      { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  }

  var watchData = null;

  // States only what the data shows: when a person read the rules, and what the
  // automatic website check last managed to do.
  function renderFreshness() {
    var box = $("freshness");
    if (!box || !watchData || !watchData.length) return;
    clear(box);
    var read = watchData.map(function (s) { return s.rules_read_on; }).filter(Boolean).sort();
    var checked = watchData.map(function (s) { return s.checked_at; }).filter(Boolean).sort();
    var ok = watchData.filter(function (s) {
      return s.status === "baseline" || s.status === "unchanged" || s.status === "changed";
    }).length;
    var changed = watchData.filter(function (s) { return s.changed; }).length;

    if (read.length) {
      var day = formatDate(read[0]);
      box.appendChild(el("p", "", lang() === "hi"
        ? "नियम सरकारी दस्तावेज़ों से आख़िरी बार पढ़े गए: " + day
        : "Rules last read from official documents: " + day));
    }
    if (checked.length) {
      var last = formatDate(checked[checked.length - 1]);
      var total = watchData.length;
      var text = lang() === "hi"
        ? "स्वचालित जाँच " + last + ": " + total + " में से " + ok + " योजनाओं के सरकारी स्रोत जाँचे जा सके।"
        : "Automatic check on " + last + ": official sources for " + ok + " of " + total + " schemes could be checked.";
      if (ok) {
        text += changed
          ? (lang() === "hi" ? " " + changed + " में बदलाव मिला, दोबारा पढ़ना होगा।" : " " + changed + " changed and need re-reading.")
          : (lang() === "hi" ? " उनमें कोई बदलाव नहीं मिला।" : " No change found in those.");
      }
      if (ok < total) {
        text += lang() === "hi" ? " बाकी अपने आप नहीं जाँचे जा सके।" : " The rest could not be checked automatically.";
      }
      box.appendChild(el("p", "freshness-auto", text));
    }
    box.hidden = !box.childNodes.length;
  }

  function init() {
    if (!$("scam-check")) return;
    $("scam-check").addEventListener("click", check);
    $("scam-clear").addEventListener("click", function () {
      stopSpeech();
      lastResult = null;
      $("scam-text").value = "";
      $("scam-sample").value = "";
      clear($("scam-result"));
      $("scam-text").focus();
    });
    $("scam-sample").addEventListener("change", function () {
      var id = $("scam-sample").value;
      samples.forEach(function (s) { if (s.id === id) $("scam-text").value = s.text; });
      clear($("scam-result"));
      lastResult = null;
    });

    fetch("scam_samples.json")
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        if (data && data.samples) { samples = data.samples; fillSamples(); }
      })
      .catch(function () { /* the screen still works without samples */ });

    fetch(api("/watch"))
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        if (data && data.schemes) { watchData = data.schemes; renderFreshness(); }
      })
      .catch(function () { /* the strip stays hidden */ });

    new MutationObserver(function () {
      stopSpeech();
      fillSamples();
      renderFreshness();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  }

  init();
})();
