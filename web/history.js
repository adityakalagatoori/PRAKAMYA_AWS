// Source check history (GET /history).
//
// Hook in index.html (nothing else is needed):
//   <link rel="stylesheet" href="history.css">
//   <section class="check-history no-print" id="check-history" aria-labelledby="h-history" hidden></section>
//   <script src="history.js"></script>   (after config.js and translate.js)
//
// Hindi is written here. Every other language gets the English text, which
// translate.js swaps when its dictionary has it. Text is set with textContent
// only. Nothing is stored in the browser and nothing about the user is sent.
(function () {
  "use strict";

  var STATUSES = {
    baseline: { kind: "ok", hi: "जाँच हुई: पहली प्रति सेव की गई, तुलना के लिए अभी कुछ नहीं", en: "Checked: first copy saved, nothing to compare yet" },
    unchanged: { kind: "ok", hi: "जाँच हुई: कोई बदलाव नहीं मिला", en: "Checked: no change found" },
    changed: { kind: "changed", hi: "जाँच हुई: बदलाव मिला, नियम दोबारा पढ़ने होंगे", en: "Checked: change found, rules need re-reading" },
    fetch_failed: { kind: "failed", hi: "जाँच नहीं हो पाई: सरकारी स्रोत खुल नहीं सका", en: "Check failed: the official source could not be fetched" },
    anchor_not_found: { kind: "failed", hi: "जाँच नहीं हो पाई: पेज पर अपेक्षित पंक्ति नहीं मिली", en: "Check failed: the expected text was not found on the page" },
    no_anchor: { kind: "failed", hi: "जाँच नहीं हुई: इस योजना के लिए स्वचालित जाँच अभी नहीं है", en: "Not checked: no automatic check is set up for this scheme" }
  };

  var box = document.getElementById("check-history");
  if (!box) return;
  var data = null;
  var failed = false;
  var open = false;

  function hindi() { return document.documentElement.lang === "hi"; }

  function el(tag, cls, hi, en) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (en !== undefined) {
      node.lang = hindi() ? "hi" : "en";
      node.textContent = hindi() ? hi : en;
    }
    return node;
  }

  function formatTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString(window.uiLocale ? window.uiLocale() : (hindi() ? "hi-IN" : "en-IN"), {
      day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit",
      timeZone: "Asia/Kolkata", timeZoneName: "short"
    });
  }

  // Counts central schemes whose newest recorded check actually read the source.
  // A scheme with no record counts as not checked.
  function headline() {
    var seen = {};
    var ok = 0;
    data.entries.forEach(function (e) {
      if (seen[e.scheme_id]) return;
      seen[e.scheme_id] = true;
      var status = STATUSES[e.status];
      if (e.level === "central" && status && status.kind !== "failed") ok += 1;
    });
    var total = data.central_total;
    return el("p", "check-history-headline",
      "हर योजना की ताज़ा दर्ज जाँच: " + total + " में से " + ok + " केंद्रीय योजनाओं के सरकारी स्रोत जाँचे जा सके।",
      "Latest recorded check of each scheme: " + ok + " of " + total + " central schemes could be checked.");
  }

  function row(entry) {
    var status = STATUSES[entry.status];
    var item = el("li", "check-history-item is-" + status.kind);
    var name = (hindi() ? entry.name_hi : entry.name_en) || entry.scheme_id;
    item.appendChild(el("strong", "", name, name));
    var time = el("time", "check-history-time");
    time.dateTime = entry.checked_at;
    time.textContent = formatTime(entry.checked_at);
    item.appendChild(time);
    item.appendChild(el("span", "check-history-status", status.hi, status.en));
    if (entry.hash) {
      var mark = el("span", "check-history-hash");
      mark.appendChild(el("span", "", "पढ़ी गई सामग्री की पहचान", "Fingerprint of what was read"));
      var code = el("code", "");
      code.setAttribute("translate", "no");
      code.textContent = entry.hash;
      mark.appendChild(document.createTextNode(" "));
      mark.appendChild(code);
      item.appendChild(mark);
    }
    return item;
  }

  function render() {
    if (!data && !failed) return;
    box.textContent = "";
    var title = el("h2", "", "सरकारी स्रोत जाँच का इतिहास", "Source check history");
    title.id = "h-history";
    box.appendChild(title);
    box.hidden = false;

    if (failed) {
      box.appendChild(el("p", "", "जाँच का इतिहास अभी लोड नहीं हो पाया।",
        "The check history could not be loaded just now."));
      return;
    }
    var entries = data.entries.filter(function (e) { return STATUSES.hasOwnProperty(e.status); });
    if (!entries.length) {
      box.appendChild(el("p", "", "अभी तक कोई जाँच दर्ज नहीं है।", "No checks have been recorded yet."));
      return;
    }
    box.appendChild(headline());
    box.appendChild(el("p", "check-history-note",
      "असफल जाँचें भी दिखाई जाती हैं। जिस स्रोत की जाँच नहीं हो पाई, वह बदला हो सकता है। केवल सरकारी स्रोतों की जानकारी दर्ज होती है, आपके बारे में कुछ नहीं।",
      "Failed checks are shown too. A source that could not be checked may have changed. Only facts about official sources are recorded, nothing about you."));

    var details = el("details", "");
    details.open = open;
    details.addEventListener("toggle", function () { open = details.open; });
    details.appendChild(el("summary", "",
      "हाल की जाँचें देखें (" + entries.length + ")",
      "Show recent checks (" + entries.length + ")"));
    var list = el("ol", "check-history-list");
    entries.forEach(function (e) { list.appendChild(row(e)); });
    details.appendChild(list);
    box.appendChild(details);
  }

  fetch((window.API_BASE || "") + "/history")
    .then(function (res) {
      if (!res.ok) throw new Error("status " + res.status);
      return res.json();
    })
    .then(function (body) {
      if (!body || !Array.isArray(body.entries)) throw new Error("bad reply");
      data = body;
      render();
    })
    .catch(function () {
      failed = true;
      render();
    });

  new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
})();
