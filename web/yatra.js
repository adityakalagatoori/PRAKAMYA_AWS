/* Sunao Yatra style yes/no journey. Fixed Hindi and English copy, no emoji, no storage.
 * window.startYatra(container, onComplete)
 *   Calls onComplete(profile) once all questions are answered.
 *   profile follows CONTRACT.md: age, gender, category, income_annual_rs,
 *   owns_land, has_ration_card, has_bank_account, state (if chosen), lang "hi".
 *
 * Age band maps to the lowest age in the band; income band maps to the
 * highest value in the band (so income limits are never shown as met by
 * accident). Both are approximations and are stated on screen.
 */
(function () {
  "use strict";

  var AGE_BANDS = [
    { label: "18 से कम", en: "Under 18", age: 0 },
    { label: "18 से 39", en: "18 to 39", age: 18 },
    { label: "40 से 59", en: "40 to 59", age: 40 },
    { label: "60 या अधिक", en: "60 or older", age: 60 }
  ];
  var GENDERS = [
    { label: "पुरुष", en: "Male", value: "male" },
    { label: "महिला", en: "Female", value: "female" },
    { label: "अन्य", en: "Other", value: "other" }
  ];
  var CATEGORIES = [
    { label: "सामान्य", en: "General", value: "general" },
    { label: "अनुसूचित जाति (SC)", en: "Scheduled Caste (SC)", value: "sc" },
    { label: "अनुसूचित जनजाति (ST)", en: "Scheduled Tribe (ST)", value: "st" },
    { label: "अन्य पिछड़ा वर्ग (OBC)", en: "Other Backward Class (OBC)", value: "obc" },
    { label: "ईडब्ल्यूएस (EWS)", en: "Economically weaker section (EWS)", value: "ews" },
    { label: "अन्य", en: "Other", value: "other" }
  ];
  var INCOME_BANDS = [
    { label: "1 लाख रुपये तक", en: "Up to Rs 1 lakh", income: 100000 },
    { label: "1 लाख से 2.5 लाख रुपये", en: "Rs 1 lakh to 2.5 lakh", income: 250000 },
    { label: "2.5 लाख से 5 लाख रुपये", en: "Rs 2.5 lakh to 5 lakh", income: 500000 },
    { label: "5 लाख रुपये से अधिक", en: "More than Rs 5 lakh", income: 500001 }
  ];

  function stateCodes() {
    return Array.isArray(window.INDIA_STATES) ? window.INDIA_STATES : [];
  }

  function buildSteps() {
    var steps = [];
    steps.push({
      question: "आप किस राज्य या केंद्र शासित प्रदेश में रहते हैं?",
      questionEn: "Which state or union territory do you live in?",
      options: stateCodes().map(function (s) {
        return { label: s.name_hi, en: s.name_en, aria: s.name_hi + " चुनें", ariaEn: "Choose " + s.name_en,
          apply: function (p) { p.state = s.code; } };
      }).concat([{ label: "छोड़ें", en: "Skip", aria: "राज्य छोड़ें", ariaEn: "Skip state", apply: function () {} }]),
      grid: true
    });
    steps.push({
      question: "आपकी उम्र किस श्रेणी में है?",
      questionEn: "Which age group are you in?",
      options: AGE_BANDS.map(function (b) {
        return { label: b.label, en: b.en, aria: "उम्र " + b.label, ariaEn: "Age " + b.en, apply: function (p) { p.age = b.age; } };
      })
    });
    steps.push({
      question: "आप पुरुष हैं, महिला हैं या अन्य?",
      questionEn: "Are you male, female or other?",
      options: GENDERS.map(function (g) {
        return { label: g.label, en: g.en, aria: "लिंग " + g.label, ariaEn: "Gender " + g.en, apply: function (p) { p.gender = g.value; } };
      })
    });
    steps.push({
      question: "आपकी जाति श्रेणी क्या है? (आप स्वयं जो बताएँ)",
      questionEn: "What is your social category? (as you declare it)",
      options: CATEGORIES.map(function (c) {
        return { label: c.label, en: c.en, aria: "श्रेणी " + c.label, ariaEn: "Category " + c.en, apply: function (p) { p.category = c.value; } };
      })
    });
    steps.push({
      income: true,
      question: "परिवार की कुल सालाना आय किस सीमा में है?",
      questionEn: "What is the family's total yearly income?",
      options: INCOME_BANDS.map(function (i) {
        return { label: i.label, en: i.en, aria: "आय " + i.label, ariaEn: "Income " + i.en, apply: function (p) { p.income_annual_rs = i.income; } };
      })
    });
    steps.push(yesNo("क्या आपके पास अपनी ज़मीन है?", "Do you own land?", "ज़मीन", "land", "owns_land"));
    steps.push(yesNo("क्या आपके पास राशन कार्ड है?", "Do you have a ration card?", "राशन कार्ड", "ration card", "has_ration_card"));
    steps.push(yesNo("क्या आपका बैंक खाता है?", "Do you have a bank account?", "बैंक खाता", "bank account", "has_bank_account"));
    steps.push({
      question: "आप गाँव में रहते हैं या शहर में?",
      questionEn: "Do you live in a village or a city?",
      options: [
        { label: "गाँव", en: "Village", aria: "गाँव में रहते हैं", ariaEn: "Live in a village", apply: function (p) { p.area = "rural"; } },
        { label: "शहर", en: "City", aria: "शहर में रहते हैं", ariaEn: "Live in a city", apply: function (p) { p.area = "urban"; } }
      ],
      yesno: true
    });
    steps.push(docYesNo("क्या आपके पास बैंक पासबुक है?", "Do you have a bank passbook?", "bank_passbook"));
    steps.push(docYesNo("क्या आपका बैंक खाता आधार से जुड़ा है?", "Is your bank account linked to Aadhaar?", "aadhaar_linked_bank"));
    return steps;
  }

  function yesNo(question, questionEn, noun, nounEn, field) {
    return {
      question: question,
      questionEn: questionEn,
      options: [
        { label: "हाँ", en: "Yes", aria: noun + " है", ariaEn: "Yes, " + nounEn, apply: function (p) { p[field] = true; } },
        { label: "नहीं", en: "No", aria: noun + " नहीं है", ariaEn: "No " + nounEn, apply: function (p) { p[field] = false; } }
      ],
      yesno: true
    };
  }

  // A yes answer adds the document code; a no answer adds nothing.
  function docYesNo(question, questionEn, code) {
    return {
      question: question,
      questionEn: questionEn,
      options: [
        { label: "हाँ", en: "Yes", aria: "हाँ", ariaEn: "Yes", apply: function (p) {
          p.documents_held = (p.documents_held || []).concat([code]); } },
        { label: "नहीं", en: "No", aria: "नहीं", ariaEn: "No", apply: function () {} }
      ],
      yesno: true
    };
  }

  window.startYatra = function (container, onComplete) {
    if (!container) return;
    var steps = buildSteps();
    var profile = { lang: "hi" };
    var incomeBand = null;
    var index = 0;

    container.textContent = "";
    var panel = document.createElement("section");
    panel.className = "yatra-panel";
    panel.setAttribute("aria-labelledby", "yatra-q");

    var progress = document.createElement("p");
    progress.className = "yatra-progress";

    var question = document.createElement("h2");
    question.id = "yatra-q";
    question.tabIndex = -1;

    var note = document.createElement("p");
    note.className = "yatra-note";
    window.biText(note, "उम्र और आय की श्रेणी लगभग है। सही जानकारी के लिए आधिकारिक स्रोत देखें।",
      "Age and income groups are approximate. Check the official source for exact details.");

    var group = document.createElement("div");
    group.className = "yatra-options";
    group.setAttribute("role", "group");
    group.setAttribute("aria-labelledby", "yatra-q");

    var back = document.createElement("button");
    back.type = "button";
    back.className = "yatra-back";
    window.biText(back, "पिछला प्रश्न", "Previous question");

    panel.appendChild(progress);
    panel.appendChild(question);
    panel.appendChild(note);
    panel.appendChild(group);
    panel.appendChild(back);
    container.appendChild(panel);

    function render() {
      var step = steps[index];
      var position = (index + 1) + " / " + steps.length;
      window.biText(progress, "प्रश्न " + position, "Question " + position);
      window.biText(question, step.question, step.questionEn);
      group.textContent = "";
      group.className = "yatra-options" + (step.grid ? " yatra-grid" : "");
      step.options.forEach(function (opt) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = "yatra-btn" + (step.yesno ? " yatra-yesno" : "");
        window.biText(b, opt.label, opt.en);
        window.biAria(b, opt.aria, opt.ariaEn);
        b.addEventListener("click", function () {
          if (step.income) incomeBand = { hi: opt.label, en: opt.en };
          opt.apply(profile);
          advance();
        });
        group.appendChild(b);
      });
      back.hidden = index === 0;
      question.focus();
    }

    function advance() {
      index += 1;
      if (index >= steps.length) {
        panel.textContent = "";
        var done = document.createElement("p");
        window.biText(done, "सभी प्रश्न पूरे हुए। परिणाम देखे जा रहे हैं।", "All questions answered. Looking up results.");
        done.setAttribute("aria-live", "polite");
        panel.appendChild(done);
        var copy = {};
        Object.keys(profile).forEach(function (k) { copy[k] = profile[k]; });
        if (typeof onComplete === "function") onComplete(copy, incomeBand);
        return;
      }
      render();
    }

    back.addEventListener("click", function () {
      if (index === 0) return;
      index -= 1;
      render();
    });

    render();
  };
})();
