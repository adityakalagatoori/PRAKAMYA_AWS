/*
 * "आपके लिए इसका मतलब" - plain-language rule explainer (Hindi and English).
 *
 * window.explainRules(schemeResult) -> string[]
 *
 * schemeResult is one /match entry: id, name_hi, tag, status, failed_rules,
 * missing_documents. The /match response does not carry the scheme's rule list
 * or the user's profile, so the caller may add two optional fields from data
 * already held in the browser session:
 *   rules:   [{field, op, value}]   copied from data/schemes/<id>.json
 *   profile: {field: value, ...}    the in-session profile (never sent anywhere)
 *
 * Outcome per rule:
 *   failed  - field is listed in failed_rules (backend is authoritative)
 *   passed  - not failed AND the profile has a known value for the field
 *   unknown - everything else (missing profile value is never a pass)
 *
 * All sentences come from fixed templates. No scheme fact is generated here.
 */
(function () {
  "use strict";

  var TO_VERIFY_SENTENCE = "यह योजना की जानकारी अभी सत्यापन बाकी है। आधिकारिक स्रोत से पुष्टि करें।";
  var STATUS = {
    passed: "पूरा",
    failed: "नहीं",
    unknown: "जाँच बाकी"
  };

  // Values shown inside templates. Only enum-like codes listed here get a label;
  // any other value skips its template and uses the generic sentence instead.
  var VALUE_LABELS = {
    area: { rural: "गाँव", urban: "शहर" },
    category: {
      general: "सामान्य",
      sc: "अनुसूचित जाति",
      st: "अनुसूचित जनजाति",
      obc: "अन्य पिछड़ा वर्ग",
      ews: "आर्थिक रूप से कमज़ोर वर्ग",
      other: "अन्य"
    },
    gender: { male: "पुरुष", female: "महिला", other: "अन्य" },
    occupation: { farmer: "किसान", labourer: "मज़दूर" }
  };

  // Keys are "field|op" or "field|op|value" (value checked first, for booleans).
  var TEMPLATES = {
    "area|eq": "इस योजना के लिए निवास क्षेत्र {v} होना ज़रूरी है।",
    "category|eq": "इस योजना के लिए वर्ग {v} होना ज़रूरी है।",
    "category|in": "इस योजना के लिए वर्ग इनमें से एक होना ज़रूरी है: {v}।",
    "gender|eq": "इस योजना के लिए लिंग {v} होना ज़रूरी है।",
    "occupation|eq": "इस योजना के लिए पेशा {v} होना ज़रूरी है।",
    "age|gte": "इस योजना के लिए उम्र {v} वर्ष या उससे अधिक होनी चाहिए।",
    "age|lte": "इस योजना के लिए उम्र {v} वर्ष या उससे कम होनी चाहिए।",
    "income_annual_rs|lte": "इस योजना के लिए सालाना आय {v} रुपये या उससे कम होनी चाहिए।",
    "income_annual_rs|gte": "इस योजना के लिए सालाना आय {v} रुपये या उससे अधिक होनी चाहिए।",
    "owns_land|eq|true": "इस योजना के लिए परिवार के नाम पर ज़मीन होना ज़रूरी है।",
    "owns_land|eq|false": "इस योजना के लिए परिवार के नाम पर ज़मीन नहीं होनी चाहिए।",
    "has_ration_card|eq|true": "इस योजना के लिए राशन कार्ड होना ज़रूरी है।",
    "has_bank_account|eq|true": "इस योजना के लिए बैंक खाता होना ज़रूरी है।",
    "women_headed|eq|true": "इस योजना के लिए परिवार की मुखिया महिला होनी चाहिए।"
  };

  var EN = {
    toVerify: "This scheme's information is still to be verified. Confirm it with the official source.",
    status: { passed: "met", failed: "not met", unknown: "still to check" },
    values: {
      area: { rural: "rural", urban: "urban" },
      category: {
        general: "General", sc: "Scheduled Caste", st: "Scheduled Tribe", obc: "Other Backward Class",
        ews: "Economically weaker section", other: "Other"
      },
      gender: { male: "male", female: "female", other: "other" },
      occupation: { farmer: "farmer", labourer: "labourer" }
    },
    templates: {
      "area|eq": "This scheme requires the area of residence to be {v}.",
      "category|eq": "This scheme requires the category to be {v}.",
      "category|in": "This scheme requires the category to be one of: {v}.",
      "gender|eq": "This scheme requires the gender to be {v}.",
      "occupation|eq": "This scheme requires the occupation to be {v}.",
      "age|gte": "This scheme requires an age of {v} years or more.",
      "age|lte": "This scheme requires an age of {v} years or less.",
      "income_annual_rs|lte": "This scheme requires a yearly income of Rs {v} or less.",
      "income_annual_rs|gte": "This scheme requires a yearly income of Rs {v} or more.",
      "owns_land|eq|true": "This scheme requires land in the family's name.",
      "owns_land|eq|false": "This scheme requires that the family owns no land.",
      "has_ration_card|eq|true": "This scheme requires a ration card.",
      "has_bank_account|eq|true": "This scheme requires a bank account.",
      "women_headed|eq|true": "This scheme requires a woman to be the head of the family."
    },
    generic: {
      passed: "One condition of this scheme matches your details.",
      failed: "One condition of this scheme does not match your details.",
      unknown: "Details for one condition of this scheme have not been given yet."
    },
    restUnknown: "The other conditions of this scheme are still to be checked."
  };

  function isEnglish() {
    return !!window.saathiLang && window.saathiLang() === "en";
  }

  // Used when a rule has no template, or its value has no label.
  var GENERIC = {
    passed: "इस योजना की एक शर्त आपकी जानकारी से मेल खाती है।",
    failed: "इस योजना की एक शर्त आपकी जानकारी से मेल नहीं खाती।",
    unknown: "इस योजना की एक शर्त के बारे में अभी जानकारी नहीं दी गई है।"
  };

  var REST_UNKNOWN = "इस योजना की बाकी शर्तों की जाँच बाकी है।";

  function isKnown(v) {
    return v !== undefined && v !== null && v !== "";
  }

  // Turn a rule value into display text, or null when no safe label exists.
  function formatValue(field, value) {
    if (typeof value === "boolean") {
      return null; // booleans use their own |true / |false templates
    }
    if (Array.isArray(value)) {
      var labels = [];
      for (var i = 0; i < value.length; i++) {
        var l = formatValue(field, value[i]);
        if (l === null) {
          return null;
        }
        labels.push(l);
      }
      return labels.join(isEnglish() ? " or " : " या ");
    }
    if (typeof value === "number" && isFinite(value)) {
      return value.toLocaleString("en-IN");
    }
    if (typeof value === "string") {
      var table = (isEnglish() ? EN.values : VALUE_LABELS)[field];
      if (table && Object.prototype.hasOwnProperty.call(table, value)) {
        return table[value];
      }
    }
    return null;
  }

  function requirementSentence(rule, outcome) {
    var op = rule.op;
    var keyBase = rule.field + "|" + op;
    var key = null;
    if (typeof rule.value === "boolean") {
      key = keyBase + "|" + String(rule.value);
    } else {
      key = keyBase;
    }
    var templates = isEnglish() ? EN.templates : TEMPLATES;
    var template = Object.prototype.hasOwnProperty.call(templates, key) ? templates[key] : null;
    if (template !== null && template.indexOf("{v}") !== -1) {
      var shown = formatValue(rule.field, rule.value);
      if (shown === null) {
        template = null;
      } else {
        template = template.replace("{v}", shown);
      }
    }
    return template !== null ? template : (isEnglish() ? EN.generic : GENERIC)[outcome];
  }

  function sentenceFor(text, outcome) {
    return isEnglish()
      ? text + " Status: " + EN.status[outcome] + "."
      : text + " स्थिति: " + STATUS[outcome] + "।";
  }

  // true / false when the rule can be checked against a known value, else null.
  function evaluate(rule, value) {
    var target = rule.value;
    switch (rule.op) {
      case "eq":
        return typeof value === typeof target ? value === target : null;
      case "neq":
        return typeof value === typeof target ? value !== target : null;
      case "lte":
        return typeof value === "number" && typeof target === "number" ? value <= target : null;
      case "gte":
        return typeof value === "number" && typeof target === "number" ? value >= target : null;
      case "in":
        return Array.isArray(target) ? target.indexOf(value) !== -1 : null;
      default:
        return null;
    }
  }

  // Failed when the backend says so, or when the known value clearly breaks the rule.
  // Passed only when the known value is checked and satisfies the rule.
  function classify(rule, failedSet, profile) {
    if (failedSet[rule.field]) {
      return "failed";
    }
    var value = profile ? profile[rule.field] : undefined;
    if (!isKnown(value)) {
      return "unknown";
    }
    var ok = evaluate(rule, value);
    if (ok === true) {
      return "passed";
    }
    if (ok === false) {
      return "failed";
    }
    return "unknown";
  }

  function explainRules(schemeResult) {
    var out = [];
    if (!schemeResult || typeof schemeResult !== "object") {
      return out;
    }

    var failedList = Array.isArray(schemeResult.failed_rules) ? schemeResult.failed_rules : [];
    var failedSet = Object.create(null);
    for (var f = 0; f < failedList.length; f++) {
      if (typeof failedList[f] === "string") {
        failedSet[failedList[f]] = true;
      }
    }
    var profile = schemeResult.profile && typeof schemeResult.profile === "object" ? schemeResult.profile : null;
    var rules = Array.isArray(schemeResult.rules) ? schemeResult.rules : null;

    if (rules) {
      var coveredFields = Object.create(null);
      for (var r = 0; r < rules.length; r++) {
        var rule = rules[r];
        if (!rule || typeof rule.field !== "string" || typeof rule.op !== "string") {
          continue;
        }
        coveredFields[rule.field] = true;
        var outcome = classify(rule, failedSet, profile);
        out.push(sentenceFor(requirementSentence(rule, outcome), outcome));
      }
      // A failed field the rule list does not cover is still reported as failed.
      for (var g = 0; g < failedList.length; g++) {
        if (typeof failedList[g] === "string" && !coveredFields[failedList[g]]) {
          coveredFields[failedList[g]] = true;
          out.push(sentenceFor((isEnglish() ? EN.generic : GENERIC).failed, "failed"));
        }
      }
    } else {
      // No rule list supplied: report failures only, and say the rest is unchecked.
      for (var h = 0; h < failedList.length; h++) {
        if (typeof failedList[h] === "string") {
          out.push(sentenceFor((isEnglish() ? EN.generic : GENERIC).failed, "failed"));
        }
      }
      out.push(sentenceFor(isEnglish() ? EN.restUnknown : REST_UNKNOWN, "unknown"));
    }

    // The income ceiling is not always a rule in the list, so it is said here too.
    if (typeof schemeResult.income_limit_rs === "number") {
      var ceiling = "₹" + schemeResult.income_limit_rs.toLocaleString("en-IN");
      out.push(isEnglish()
        ? "Income ceiling: the family's yearly income must be up to " + ceiling + "."
        : "आय सीमा: परिवार की सालाना आय " + ceiling + " तक होनी चाहिए।");
    }

    if (schemeResult.status !== "confirmed") {
      out.push(isEnglish() ? EN.toVerify : TO_VERIFY_SENTENCE);
    }
    return out;
  }

  if (typeof window !== "undefined") {
    window.explainRules = explainRules;
  }
})();
