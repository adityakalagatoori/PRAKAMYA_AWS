/* Mera Badlaav: downloadable results file and a diff against a saved file.
 * Everything runs in the browser. Nothing is stored or sent to the server.
 *
 * window.downloadResultsFile(results, options)
 *   results : array of /match results (id, tag, status, ...)
 *   options : { includeIncome: boolean, profile: object|null }
 *             documents held and (only if includeIncome) income come from profile.
 *
 * window.loadResultsFile(file, currentResults) -> Promise<diff>
 *   diff = { added: [...], removed: [...], tag_changed: [...] }
 *   Each item carries id, name_hi, name_en, status and to_verify (boolean).
 */
(function () {
  "use strict";

  var MAX_BYTES = 200 * 1024;
  var TAGS = ["likely", "check_documents", "not_eligible"];
  var STATUSES = ["confirmed", "to_verify"];
  var ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
  var CODE_RE = /^[a-z0-9_]{1,64}$/;
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  var TOP_KEYS = ["app", "version", "made_on", "income_included", "income_annual_rs", "documents_held", "results"];
  var RESULT_KEYS = ["id", "tag", "status"];
  var MAX_RESULTS = 200;
  var MAX_DOCS = 20;

  function todayIso() {
    var d = new Date();
    var m = String(d.getMonth() + 1);
    var day = String(d.getDate());
    return d.getFullYear() + "-" + (m.length < 2 ? "0" + m : m) + "-" + (day.length < 2 ? "0" + day : day);
  }

  function cleanCodes(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length && out.length < MAX_DOCS; i++) {
      if (typeof list[i] === "string" && CODE_RE.test(list[i]) && out.indexOf(list[i]) === -1) {
        out.push(list[i]);
      }
    }
    return out;
  }

  window.downloadResultsFile = function (results, options) {
    var opts = options || {};
    var profile = opts.profile && typeof opts.profile === "object" ? opts.profile : {};
    var list = Array.isArray(results) ? results : [];

    var payload = {
      app: "sarkari-saathi",
      version: 1,
      made_on: todayIso(),
      income_included: opts.includeIncome === true,
      documents_held: cleanCodes(profile.documents_held),
      results: list
        .filter(function (r) { return r && typeof r.id === "string"; })
        .map(function (r) {
          return { id: r.id, tag: r.tag, status: r.status };
        })
    };
    if (payload.income_included && typeof profile.income_annual_rs === "number") {
      payload.income_annual_rs = profile.income_annual_rs;
    } else {
      payload.income_included = false;
    }

    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = "sarkari-saathi-results.json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    return blob;
  };

  function fail(msg, msgEn) {
    var e = new Error(msg);
    e.userMessage = msg;
    e.userMessageEn = msgEn;
    return e;
  }

  function validate(obj) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw fail("फ़ाइल का ढांचा सही नहीं है।", "The file structure is not valid.");
    Object.keys(obj).forEach(function (k) {
      if (TOP_KEYS.indexOf(k) === -1) throw fail("फ़ाइल में अनजान जानकारी है: " + k, "The file has unknown information: " + k);
    });
    if (obj.app !== "sarkari-saathi" || obj.version !== 1) throw fail("यह फ़ाइल इस ऐप की नहीं है या पुराने संस्करण की है।", "This file is not from this app, or is from an older version.");
    if (typeof obj.made_on !== "string" || !DATE_RE.test(obj.made_on)) throw fail("फ़ाइल की तारीख सही नहीं है।", "The date in the file is not valid.");
    if (typeof obj.income_included !== "boolean") throw fail("फ़ाइल का आय विकल्प सही नहीं है।", "The income option in the file is not valid.");
    if (obj.income_included) {
      if (!Number.isInteger(obj.income_annual_rs) || obj.income_annual_rs < 0 || obj.income_annual_rs > 100000000) {
        throw fail("फ़ाइल में आय सही नहीं है।", "The income in the file is not valid.");
      }
    } else if (obj.income_annual_rs !== undefined) {
      throw fail("फ़ाइल में आय सही नहीं है।", "The income in the file is not valid.");
    }
    if (!Array.isArray(obj.documents_held) || obj.documents_held.length > MAX_DOCS) {
      throw fail("फ़ाइल में दस्तावेज़ सूची सही नहीं है।", "The document list in the file is not valid.");
    }
    obj.documents_held.forEach(function (c) {
      if (typeof c !== "string" || !CODE_RE.test(c)) throw fail("फ़ाइल में दस्तावेज़ कोड सही नहीं है।", "A document code in the file is not valid.");
    });
    if (!Array.isArray(obj.results) || obj.results.length > MAX_RESULTS) {
      throw fail("फ़ाइल में योजनाओं की सूची सही नहीं है।", "The scheme list in the file is not valid.");
    }
    var seen = {};
    obj.results.forEach(function (r) {
      if (!r || typeof r !== "object" || Array.isArray(r)) throw fail("फ़ाइल में योजना की प्रविष्टि सही नहीं है।", "A scheme entry in the file is not valid.");
      Object.keys(r).forEach(function (k) {
        if (RESULT_KEYS.indexOf(k) === -1) throw fail("फ़ाइल में अनजान जानकारी है: " + k, "The file has unknown information: " + k);
      });
      if (typeof r.id !== "string" || !ID_RE.test(r.id)) throw fail("फ़ाइल में योजना की पहचान सही नहीं है।", "A scheme id in the file is not valid.");
      if (TAGS.indexOf(r.tag) === -1) throw fail("फ़ाइल में योजना की स्थिति सही नहीं है।", "A scheme status in the file is not valid.");
      if (STATUSES.indexOf(r.status) === -1) throw fail("फ़ाइल में सत्यापन स्थिति सही नहीं है।", "A verification status in the file is not valid.");
      if (seen[r.id]) throw fail("फ़ाइल में एक योजना दो बार है।", "A scheme appears twice in the file.");
      seen[r.id] = true;
    });
    return obj;
  }

  function item(r, extra) {
    var out = {
      id: r.id,
      name_hi: r.name_hi || "",
      name_en: r.name_en || r.id,
      status: r.status,
      to_verify: r.status !== "confirmed",
      label: r.status === "confirmed" ? "सत्यापित" : "सत्यापन बाकी (to verify)"
    };
    if (extra) {
      Object.keys(extra).forEach(function (k) { out[k] = extra[k]; });
    }
    return out;
  }

  function diff(saved, current) {
    var cur = Array.isArray(current) ? current.filter(function (r) { return r && typeof r.id === "string"; }) : [];
    var savedById = {};
    saved.results.forEach(function (r) { savedById[r.id] = r; });
    var curById = {};
    cur.forEach(function (r) { curById[r.id] = r; });

    var added = [];
    var removed = [];
    var tagChanged = [];

    cur.forEach(function (r) {
      var old = savedById[r.id];
      if (!old) {
        added.push(item(r, { tag: r.tag }));
      } else if (old.tag !== r.tag) {
        tagChanged.push(item(r, { from: old.tag, to: r.tag }));
      }
    });
    saved.results.forEach(function (r) {
      if (!curById[r.id]) removed.push(item(r, { tag: r.tag }));
    });
    return { added: added, removed: removed, tag_changed: tagChanged };
  }

  window.loadResultsFile = function (file, currentResults) {
    return new Promise(function (resolve, reject) {
      if (!file) return reject(fail("कोई फ़ाइल नहीं चुनी गई।", "No file was chosen."));
      if (typeof file.size === "number" && file.size > MAX_BYTES) {
        return reject(fail("फ़ाइल बहुत बड़ी है (200 KB से कम होनी चाहिए)।", "The file is too large (it must be under 200 KB)."));
      }
      var reader = new FileReader();
      reader.onerror = function () { reject(fail("फ़ाइल नहीं पढ़ी जा सकी।", "The file could not be read.")); };
      reader.onload = function () {
        try {
          var text = String(reader.result || "");
          if (text.length > MAX_BYTES) throw fail("फ़ाइल बहुत बड़ी है (200 KB से कम होनी चाहिए)।", "The file is too large (it must be under 200 KB).");
          var obj;
          try {
            obj = JSON.parse(text);
          } catch (e) {
            throw fail("फ़ाइल JSON नहीं है।", "The file is not JSON.");
          }
          validate(obj);
          resolve(diff(obj, currentResults));
        } catch (err) {
          reject(err.userMessage ? err : fail("फ़ाइल नहीं पढ़ी जा सकी।", "The file could not be read."));
        }
      };
      reader.readAsText(file, "utf-8");
    });
  };
})();
