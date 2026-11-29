/* "Check before you apply" screen.
 * window.renderPrecheck(container) builds it once; leaving the page clears it.
 * Names typed here are compared in the browser by namecheck.js. They are never
 * sent, stored or logged: this file makes no network or storage calls.
 */
(function () {
  "use strict";

  var SOURCE_RULES = "https://www.pib.gov.in/PressReleasePage.aspx?PRID=2298039";
  var SOURCE_STOPPED = "https://www.pib.gov.in/PressReleasePage.aspx?PRID=2149696";
  var STATUS_PAGE = "https://pmkisan.gov.in";

  var DOCS = [
    ["aadhaar", "आधार कार्ड पर नाम", "Name on Aadhaar card"],
    ["bank", "बैंक पासबुक पर नाम", "Name in bank passbook"],
    ["land", "भूमि रिकॉर्ड / दूसरे दस्तावेज़ पर नाम", "Name on land record or other document"]
  ];

  var QUESTIONS = [
    { id: "ekyc",
      no: ["e-KYC पूरा नहीं है।", "e-KYC is not done."],
      q: ["क्या आपका e-KYC हो चुका है?", "Is your e-KYC done?"],
      fix: ["e-KYC पूरा करें: PM-KISAN पोर्टल या ऐप (OTP या चेहरा), या जन सेवा केंद्र (उंगली का निशान)।",
        "Complete e-KYC: on the PM-KISAN portal or app (OTP or face), or at a Common Service Centre (fingerprint)."] },
    { id: "bank",
      no: ["बैंक खाता आधार से जुड़ा नहीं है।", "The bank account is not linked to Aadhaar."],
      q: ["क्या आपका बैंक खाता आधार से जुड़ा है?", "Is your bank account linked to Aadhaar?"],
      fix: ["अपनी बैंक शाखा में जाकर खाते को आधार से जोड़ने के लिए कहें।",
        "Ask your bank branch to link the account with your Aadhaar."] },
    { id: "land",
      no: ["भूमि रिकॉर्ड पोर्टल पर जुड़ा नहीं है।", "The land record is not seeded on the portal."],
      q: ["क्या आपका भूमि रिकॉर्ड PM-KISAN पोर्टल पर जुड़ा (seeded) है?", "Is your land record seeded on the PM-KISAN portal?"],
      fix: ["गाँव या ब्लॉक के कृषि या राजस्व कार्यालय में पूछें।",
        "Ask at your village or block agriculture or revenue office."] }
  ];

  var VERDICTS = {
    same: ["ok", "लिखा हुआ नाम एक जैसा है।", "The names you typed are identical."],
    format: ["ok", "सिर्फ़ बड़े-छोटे अक्षर, बिंदु या खाली जगह का फ़र्क़ है।", "Only capital letters, dots or spaces differ."],
    title: ["check", "एक में श्री / श्रीमती जैसा संबोधन जुड़ा है।", "One has a title such as Shri or Smt."],
    spacing: ["check", "नाम के हिस्से एक में जुड़े और दूसरे में अलग लिखे हैं।", "Parts of the name are joined in one and separate in the other."],
    order: ["check", "नाम के शब्दों का क्रम अलग है।", "The words are in a different order."],
    initial: ["check", "एक में पूरा शब्द है, दूसरे में सिर्फ़ पहला अक्षर।", "One has a full word where the other has only an initial."],
    missing: ["fix", "एक दस्तावेज़ में नाम का एक हिस्सा नहीं है।", "Part of the name is missing on one document."],
    spelling: ["fix", "वर्तनी (spelling) अलग है।", "The spelling differs."],
    different: ["fix", "ये नाम अलग दिखते हैं।", "These names look different."],
    sounds_same: ["check", "हिंदी और अंग्रेज़ी में नाम मिलता-जुलता लगता है। यह अंदाज़ा है, खुद भी देखें।",
      "The Hindi and English names seem to sound alike. This is approximate, so check by eye."],
    sounds_different: ["fix", "हिंदी और अंग्रेज़ी नाम अलग लगते हैं। यह अंदाज़ा है, खुद भी देखें।",
      "The Hindi and English names seem different. This is approximate, so check by eye."],
    unsupported: ["check", "इन लिपियों की तुलना यहाँ नहीं हो सकती। खुद मिलाकर देखें।",
      "These scripts cannot be compared here. Please compare them yourself."]
  };

  var MARK = {
    ok: ["फ़र्क़ नहीं", "No difference"],
    check: ["जाँच लें", "Check this"],
    fix: ["पहले ठीक करें", "Fix this first"]
  };

  function L(hi, en) {
    return window.L ? window.L(hi, en) : (document.documentElement.lang === "en" ? en : hi);
  }

  function node(tag, cls, pair) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (pair) {
      if (window.biText) window.biText(n, pair[0], pair[1]);
      else n.textContent = L(pair[0], pair[1]);
    }
    return n;
  }

  function link(url, pair) {
    var a = node("a", "", pair);
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  }

  function radio(name, value, pair) {
    var label = node("label", "pre-choice");
    var input = document.createElement("input");
    input.type = "radio";
    input.name = name;
    input.value = value;
    label.appendChild(input);
    label.appendChild(node("span", "", pair));
    return label;
  }

  function item(kind, title, detail) {
    var li = node("li", "pre-item pre-" + kind);
    li.appendChild(node("strong", "pre-mark", MARK[kind]));
    li.appendChild(node("span", "pre-title", title));
    if (detail) li.appendChild(detail);
    return li;
  }

  function nameResults(values) {
    var out = [];
    var filled = DOCS.filter(function (d) { return values[d[0]].trim(); });
    // Compare every document with the first one filled in (normally Aadhaar).
    filled.slice(1).forEach(function (doc) {
      var base = filled[0];
      var res = window.NameCheck.compareNames(values[base[0]], values[doc[0]]);
      var info = VERDICTS[res.result];
      if (!info) return;
      var detail = node("span", "pre-detail");
      detail.textContent = "“" + values[base[0]].trim() + "”  /  “" + values[doc[0]].trim() + "”";
      var title = [base[1] + " और " + doc[1] + ": " + info[1], base[2] + " and " + doc[2].toLowerCase() + ": " + info[2]];
      out.push({ kind: info[0], el: item(info[0], title, detail) });
    });
    return out;
  }

  window.renderPrecheck = function (container) {
    if (!container || container.getAttribute("data-built")) return;
    container.setAttribute("data-built", "1");

    container.appendChild(node("p", "pre-intro", [
      "योग्य होने पर भी पैसा अटक सकता है। जमा करने से पहले जाँच लें।",
      "Money can get stuck even when you are eligible. Check before you apply."]));
    container.appendChild(node("p", "pre-privacy", [
      "नाम इसी फ़ोन पर मिलाए जाते हैं। कहीं भेजे या सहेजे नहीं जाते।",
      "Names are compared on this phone. They are not sent or saved anywhere."]));

    var form = document.createElement("form");
    form.className = "pre-form";
    form.noValidate = true;

    var scheme = node("fieldset", "pre-group");
    scheme.appendChild(node("legend", "", ["किस योजना के लिए?", "For which scheme?"]));
    scheme.appendChild(radio("pre-scheme", "pm-kisan", ["पीएम-किसान", "PM-KISAN"]));
    scheme.appendChild(radio("pre-scheme", "other", ["कोई और (सिर्फ़ नाम की जाँच)", "Another scheme (names only)"]));
    scheme.querySelector("input").checked = true;
    form.appendChild(scheme);

    var names = node("fieldset", "pre-group");
    names.appendChild(node("legend", "", ["हर दस्तावेज़ पर नाम ठीक वैसे ही लिखें", "Type the name exactly as written on each"]));
    var inputs = {};
    DOCS.forEach(function (doc) {
      var wrap = node("div", "pre-field");
      var label = node("label", "", [doc[1], doc[2]]);
      label.htmlFor = "pre-name-" + doc[0];
      var input = document.createElement("input");
      input.type = "text";
      input.id = "pre-name-" + doc[0];
      input.maxLength = 80;
      input.autocomplete = "off";
      input.spellcheck = false;
      inputs[doc[0]] = input;
      wrap.appendChild(label);
      wrap.appendChild(input);
      names.appendChild(wrap);
    });
    form.appendChild(names);

    var questions = node("div", "pre-questions");
    QUESTIONS.forEach(function (q) {
      var set = node("fieldset", "pre-group");
      set.appendChild(node("legend", "", q.q));
      set.appendChild(radio("pre-q-" + q.id, "yes", ["हाँ", "Yes"]));
      set.appendChild(radio("pre-q-" + q.id, "no", ["नहीं", "No"]));
      set.appendChild(radio("pre-q-" + q.id, "unsure", ["पता नहीं", "Not sure"]));
      questions.appendChild(set);
    });
    form.appendChild(questions);

    var button = node("button", "pre-button", ["जाँच करें", "Check"]);
    button.type = "submit";
    form.appendChild(button);
    container.appendChild(form);

    var result = node("div", "pre-result");
    result.setAttribute("aria-live", "polite");
    container.appendChild(result);

    function isKisan() {
      return form.querySelector("input[name='pre-scheme']:checked").value === "pm-kisan";
    }

    form.addEventListener("change", function () {
      questions.hidden = !isKisan();
      result.textContent = "";
    });
    form.addEventListener("input", function () { result.textContent = ""; });

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      result.textContent = "";
      var values = {};
      DOCS.forEach(function (doc) { values[doc[0]] = inputs[doc[0]].value; });

      var found = nameResults(values);
      var unanswered = 0;
      if (isKisan()) {
        QUESTIONS.forEach(function (q) {
          var picked = form.querySelector("input[name='pre-q-" + q.id + "']:checked");
          if (!picked) { unanswered++; return; }
          if (picked.value === "yes") return;
          var kind = picked.value === "no" ? "fix" : "check";
          found.push({ kind: kind, el: item(kind, kind === "fix" ? q.no : q.q, node("span", "pre-detail", q.fix)) });
        });
      }

      if (!found.length && (unanswered || DOCS.filter(function (d) { return values[d[0]].trim(); }).length < 2)) {
        result.appendChild(node("p", "pre-note", [
          "कम से कम दो नाम लिखें और सभी सवालों के जवाब दें।",
          "Type at least two names and answer every question."]));
        return;
      }

      var order = { fix: 0, check: 1, ok: 2 };
      found.sort(function (a, b) { return order[a.kind] - order[b.kind]; });
      var problems = found.filter(function (f) { return f.kind !== "ok"; }).length;

      result.appendChild(node("h3", "", problems
        ? ["पहले इन्हें देखें (" + problems + ")", "Look at these first (" + problems + ")"]
        : ["आपके लिखे में कोई फ़र्क़ नहीं मिला", "No difference found in what you typed"]));
      var list = node("ul", "pre-list");
      found.forEach(function (f) { list.appendChild(f.el); });
      result.appendChild(list);

      if (unanswered) {
        result.appendChild(node("p", "pre-note", [
          "कुछ सवालों के जवाब बाकी हैं।", "Some questions are still unanswered."]));
      }
      result.appendChild(node("p", "pre-note", [
        "यह भुगतान या मंज़ूरी की गारंटी नहीं है। नाम सुधारना हो तो दस्तावेज़ जारी करने वाले कार्यालय से पूछें।",
        "This does not guarantee payment or approval. To correct a name, ask the office that issued the document."]));

      if (isKisan()) {
        var sources = node("p", "pre-sources");
        sources.appendChild(node("span", "", [
          "भूमि रिकॉर्ड, आधार से जुड़ा खाता और e-KYC अनिवार्य हैं: ",
          "Land seeding, Aadhaar-linked account and e-KYC are mandatory: "]));
        sources.appendChild(link(SOURCE_RULES, ["PIB, 12 अगस्त 2026", "PIB, 12 August 2026"]));
        sources.appendChild(document.createTextNode(" · "));
        sources.appendChild(link(SOURCE_STOPPED, ["अधूरा होने पर भुगतान रुका (PIB, 2025)", "Payments stopped if incomplete (PIB, 2025)"]));
        sources.appendChild(document.createTextNode(" · "));
        sources.appendChild(link(STATUS_PAGE, ["अपनी स्थिति देखें", "Check your own status"]));
        result.appendChild(sources);
      }
    });

    // Do not leave names on screen for the next person using the phone.
    window.addEventListener("pagehide", function () {
      form.reset();
      result.textContent = "";
      questions.hidden = false;
    });
  };
})();
