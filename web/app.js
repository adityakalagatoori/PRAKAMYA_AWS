(function () {
  "use strict";

  // API_BASE comes from config.js (overwritten at deploy). Empty = same origin.
  var API_BASE = typeof window.API_BASE === "string" ? window.API_BASE : "";
  var MAX_AGE = 120;
  var MAX_INCOME = 100000000;
  var BOOL_FIELDS = ["owns_land", "has_ration_card", "has_bank_account", "women_headed"];
  var CHOICE_GROUPS = ["gender", "category", "area", "owns_land", "has_ration_card", "has_bank_account", "women_headed"];
  var PROGRESS_TOTAL = CHOICE_GROUPS.length + 2; // + age + income

  // Document codes must match documents[].code in data/schemes/*.json.
  var DOCUMENT_CODES = [
    { code: "land_record", hi: "भूमि अभिलेख", en: "Land ownership record" },
    { code: "aadhaar_linked_bank", hi: "आधार से जुड़ा बैंक खाता", en: "Bank account linked to Aadhaar" },
    { code: "vending_certificate", hi: "विक्रेता प्रमाण पत्र", en: "Street vendor certificate" },
    { code: "bank_passbook", hi: "बैंक पासबुक", en: "Bank passbook" },
    { code: "bpl_or_ration_card", hi: "बीपीएल या राशन कार्ड", en: "BPL or ration card" },
    { code: "artisan_trade_proof", hi: "कारीगर/व्यापार प्रमाण", en: "Artisan trade proof" },
    { code: "income_certificate", hi: "आय प्रमाण पत्र", en: "Income certificate" },
    { code: "caste_certificate", hi: "जाति प्रमाण पत्र", en: "Caste certificate" },
    { code: "marksheet", hi: "अंक-पत्र", en: "Previous-year marksheet" }
  ];

  var FIELD_LABELS = {
    owns_land: { hi: "भूमि", en: "Land" },
    has_ration_card: { hi: "राशन कार्ड", en: "Ration card" },
    has_bank_account: { hi: "बैंक खाता", en: "Bank account" },
    women_headed: { hi: "महिला-मुखिया", en: "Women-headed" },
    age: { hi: "उम्र", en: "Age" },
    income_annual_rs: { hi: "आय", en: "Income" },
    gender: { hi: "लिंग", en: "Gender" },
    category: { hi: "वर्ग", en: "Category" },
    area: { hi: "क्षेत्र", en: "Area" },
    documents_held: { hi: "दस्तावेज़", en: "Documents" }
  };

  var GROUPS = [
    { tag: "likely", key: "tag_likely", cls: "status status-likely" },
    { tag: "check_documents", key: "tag_check", cls: "status status-check" },
    { tag: "not_eligible", key: "tag_not", cls: "status status-no" }
  ];

  // Scheme id to category emblem. data-category values match styles.css.
  var CATEGORY_BY_ID = {
    "pmay-g": "housing",
    "pmay-u": "housing",
    "pm-kisan": "agri",
    "post-matric-sc": "education",
    "post-matric-st": "education",
    "pm-svanidhi": "income",
    "pm-vishwakarma": "income",
    "pm-ujjwala": "health",
    "tn-kmut": "income",
    "tn-pudhumai-penn": "education",
    "tn-kanavu-illam": "housing"
  };
  var EMBLEM_FILE = {
    housing: "assets/emblem-housing.svg",
    agri: "assets/emblem-land.svg",
    education: "assets/emblem-education.svg",
    income: "assets/emblem-income.svg",
    health: "assets/emblem-health.svg",
    documents: "assets/emblem-documents.svg"
  };

  // Follow-up questions shown inline under an answer. The button ticks a document.
  var REVEALS = [
    { id: "reveal-ration", on: function (c) { return c.has_ration_card === "true"; } },
    { id: "reveal-land", on: function (c) { return c.owns_land === "true"; } },
    { id: "reveal-bank", on: function (c) { return c.has_bank_account === "true"; } },
    { id: "reveal-caste", on: function (c) { return c.category === "sc" || c.category === "st"; } }
  ];

  var SUMMARY_ROWS = [
    { label: "sum_gender", group: "gender" },
    { label: "sum_category", group: "category" },
    { label: "sum_age", input: "age" },
    { label: "sum_women", group: "women_headed" },
    { label: "sum_area", group: "area" },
    { label: "sum_ration", group: "has_ration_card" },
    { label: "sum_land", group: "owns_land" },
    { label: "sum_bank", group: "has_bank_account" },
    { label: "sum_docs", docs: true },
    { label: "sum_income", input: "income", money: true }
  ];

  var SCREENS = ["landing", "consent", "profile", "guided", "results", "export", "scam", "precheck"];
  var HEADINGS = {
    landing: "h-hero",
    scam: "h-scam",
    precheck: "h-precheck",
    consent: "h-consent",
    profile: "h-profile",
    guided: "h-guided",
    results: "h-results",
    export: "h-export"
  };
  var PANELS = [
    { tab: "tab-schemes", panel: "panel-schemes" },
    { tab: "tab-cliffs", panel: "panel-cliffs" },
    { tab: "tab-compare", panel: "panel-compare" },
    { tab: "tab-dastavez", panel: "panel-dastavez" },
    { tab: "tab-naksha", panel: "panel-naksha" },
    { tab: "tab-saaf", panel: "panel-saaf" }
  ];

  var T = {
    hi: {
      err_card_title: "परिणाम अभी नहीं आए",
      err_card_body: "सर्वर से जवाब नहीं मिला। इंटरनेट जाँचें और फिर कोशिश करें। आपकी भरी हुई जानकारी सुरक्षित है।",
      cond_docs: "कुछ दस्तावेज़ जो आपने नहीं बताए, उनकी ज़रूरत है।",
      cond_unknown: "कुछ शर्तें आपकी दी गई जानकारी से जाँची नहीं जा सकीं।",
      also_check_h: "इसे भी जाँचें",
      trial_income: "परीक्षण आय (पूर्वावलोकन)",
      file_saved: "फ़ाइल सेव हो गई।",
      guided_income_note: "आय का अनुमान: {band}। सटीक राशि ऊपर लिखें।",
      skip: "मुख्य सामग्री पर जाएँ",
      app_title: "सरकारी साथी",
      lang_group: "भाषा / Language",
      hero_eyebrow: "केवल सूचना के लिए",
      hero_title: "आपके परिवार के लिए संभावित सरकारी योजनाएँ खोजें",
      hero_lead: "अपने परिवार की कुछ बातें बताइए। हम बताएँगे कौन सी योजनाएँ आप पर लागू हो सकती हैं और उनके लिए कौन से दस्तावेज़ जाँचने हैं।",
      privacy_line: "आपकी जानकारी सर्वर पर सेव नहीं होती। कुछ भी खाते या डेटाबेस में नहीं जाता। आधार या बैंक नंबर न डालें।",
      hero_start: "परिवार की प्रोफ़ाइल शुरू करें",
      hero_how: "यह कैसे काम करता है",
      how_title: "यह कैसे काम करता है",
      how1_title: "1. परिवार की जानकारी",
      how1_body: "लिंग, उम्र, क्षेत्र, ज़मीन, आय और दस्तावेज़। हर सवाल वैकल्पिक है, केवल आय ज़रूरी है।",
      how2_title: "2. संभावित योजनाएँ",
      how2_body: "योजनाएँ तीन समूहों में: संभावित, दस्तावेज़ जाँचें, और पात्र नहीं।",
      how3_title: "3. स्रोत जाँचें",
      how3_body: "हर योजना के साथ आधिकारिक स्रोत और सत्यापन की स्थिति दिखती है। अंतिम निर्णय आधिकारिक विभाग का होता है।",
      consent_title: "सूचना",
      notice_1: "यह ऐप आपकी जानकारी सर्वर पर सेव नहीं करता। आप चाहें तो अपने नतीजे की फ़ाइल अपने फ़ोन में डाउनलोड कर सकते हैं।",
      notice_2: "आधार, PAN, राशन कार्ड या बैंक खाता नंबर न डालें।",
      about_title: "इस वेबसाइट के बारे में",
      about_problem: "समस्या: पात्र लोगों को अक्सर सरकारी योजनाएँ नहीं मिलतीं, क्योंकि उन्हें पता नहीं होता कि कोई योजना उन पर लागू होती है, या आवेदन करने के साधन नहीं होते।",
      about_impact: "अपेक्षित प्रभाव: जिन लोगों को योजना मिल सकती है, वे देख सकें कि कौन सी योजनाएँ उन पर लागू हो सकती हैं और कौन से दस्तावेज़ जाँचने हैं। CAG रिपोर्ट संख्या 10, 2023 के अनुसार, 11 राज्यों और केंद्र शासित प्रदेशों में 92,602 पात्र लाभार्थियों को पेंशन की स्वीकृति और भुगतान में देरी के कारण कुल ₹61.71 करोड़ कम मिला। ऐसे बाहर रह गए लोगों की संख्या ज्ञात नहीं है।",
      about_nature: "हर योजना के नियम उसके आधिकारिक स्रोत और स्थिति (सत्यापित या सत्यापन बाकी) के साथ दिखाए जाते हैं। नतीजा केवल सूचना है, सरकारी निर्णय नहीं।",
      back: "वापस",
      consent_continue: "जारी रखें",
      profile_heading: "परिवार की प्रोफ़ाइल",
      profile_intro: "आय के अलावा सब वैकल्पिक है। आप कभी भी बदल सकते हैं। कुछ भी सेव नहीं होता।",
      rail_label: "प्रोफ़ाइल अनुभाग",
      sec_about: "बारे में",
      sec_family: "परिवार",
      sec_residence: "निवास",
      sec_land: "भूमि और खेती",
      sec_documents: "दस्तावेज़",
      sec_income: "आय",
      sec_scheme: "योजना-विशेष",
      sec_about_h: "बारे में",
      gender_legend: "लिंग",
      gender_male: "पुरुष",
      gender_female: "महिला",
      gender_other: "अन्य",
      category_legend: "वर्ग",
      category_note: "वैकल्पिक, स्व-घोषित",
      cat_general: "सामान्य",
      cat_sc: "अनुसूचित जाति (SC)",
      cat_st: "अनुसूचित जनजाति (ST)",
      cat_obc: "अन्य पिछड़ा वर्ग (OBC)",
      cat_ews: "ईडब्ल्यूएस (EWS)",
      cat_other: "अन्य",
      age_label: "उम्र (वर्ष)",
      age_hint: "0 से 120 के बीच पूरी संख्या",
      sec_family_h: "परिवार",
      family_note: "शिक्षा की जानकारी इस संस्करण में नहीं भेजी जाती। केवल परिवार से जुड़े प्रश्न पूछे जाते हैं।",
      women_legend: "महिला-मुखिया परिवार?",
      yes: "हाँ",
      no: "नहीं",
      sec_residence_h: "निवास",
      area_legend: "क्षेत्र",
      area_rural: "गाँव",
      area_urban: "शहर",
      ration_legend: "क्या राशन कार्ड है?",
      reveal_ration_q: "क्या आपके पास बीपीएल या राशन कार्ड की प्रति है?",
      reveal_have: "हाँ, मेरे पास है",
      sec_land_h: "भूमि और खेती",
      owns_land_legend: "क्या आपके पास ज़मीन है?",
      reveal_land_q: "क्या आपके पास भूमि अभिलेख (खतौनी) है?",
      sec_documents_h: "दस्तावेज़",
      docs_legend: "आपके पास कौन से दस्तावेज़ हैं?",
      bank_legend: "क्या बैंक खाता है?",
      reveal_bank_q: "क्या आपके पास बैंक पासबुक है?",
      sec_income_h: "आय",
      income_why: "आय ज़रूरी है। इसी से आय-सीमा वाली योजनाएँ जाँची जाती हैं।",
      income_label: "सालाना आय (₹)",
      income_hint: "0 से 10,00,00,000 तक पूरी संख्या",
      sec_scheme_h: "योजना-विशेष",
      reveal_caste_q: "SC या ST वर्ग की छात्रवृत्ति के लिए: क्या आपके पास जाति प्रमाण पत्र है?",
      scheme_note: "अपने राज्य की योजनाएँ भी जाँचने के लिए \"निवास\" में राज्य चुनें। अभी कुछ ही राज्यों की राज्य योजनाएँ जोड़ी गई हैं।",
      guided_btn: "निर्देशित प्रश्न",
      summary_title: "सारांश",
      progress_label: "प्रगति",
      progress_text: "{total} में से {done} उत्तर भरे गए",
      summary_empty: "अभी कुछ नहीं भरा गया।",
      sum_gender: "लिंग",
      sum_category: "वर्ग",
      sum_age: "उम्र",
      sum_women: "महिला-मुखिया",
      sum_area: "क्षेत्र",
      sum_ration: "राशन कार्ड",
      sum_land: "भूमि",
      sum_bank: "बैंक खाता",
      sum_docs: "दस्तावेज़",
      sum_docs_unit: "चुने गए",
      sum_income: "आय",
      see_results: "परिणाम देखें",
      see_hint_income: "परिणाम के लिए आय भरें।",
      see_hint_ok: "कोई भी उत्तर न भरें तो भी परिणाम देख सकते हैं।",
      refresh_paused: "फ़ॉर्म में कोई गलती है। सुधारने पर परिणाम अपने-आप अपडेट होंगे।",
      guided_heading: "निर्देशित प्रश्न",
      guided_intro: "हर प्रश्न का उत्तर चुनें। जवाब केवल इस खोज के लिए इस्तेमाल होंगे।",
      guided_back: "प्रोफ़ाइल पर लौटें",
      results_heading: "परिणाम",
      legend_label: "परिणाम की गिनती",
      legend_confirmed: "स्रोत से पुष्ट: आधिकारिक पेज से पढ़ा गया",
      legend_to_verify: "सत्यापन बाकी",
      tag_likely: "पात्र होने की संभावना",
      tag_check: "दस्तावेज़ जाँचें",
      tag_not: "पात्र नहीं",
      view_label: "दृश्य",
      tab_schemes: "योजनाएँ",
      tab_cliffs: "आय सीमा",
      tab_compare: "तुलना",
      tab_dastavez: "दस्तावेज़ केंद्र",
      tab_naksha: "राज्य",
      tab_saaf: "दृश्य सुविधा",
      listen_label: "सुनें और छापें",
      btn_listen_all: "सुनिए",
      btn_stop: "रोकें",
      btn_print_list: "कागज़ सूची छापें",
      tag_empty: "इस श्रेणी में कुछ नहीं।",
      no_schemes: "कोई योजना नहीं मिली।",
      status_confirmed: "स्रोत से पुष्ट",
      status_to_verify: "सत्यापन बाकी",
      benefit_pending: "रकम सत्यापन बाकी",
      benefit: "लाभ",
      conditions: "शर्तें",
      cond_likely: "सभी ज्ञात शर्तें पूरी हुईं और कोई दस्तावेज़ बाकी नहीं।",
      cond_check: "ज्ञात शर्तें पूरी होती दिखती हैं, पर कुछ दस्तावेज़ या जानकारी जाँचनी है।",
      cond_not: "इन शर्तों पर खरा नहीं उतरा",
      source: "स्रोत",
      source_view: "स्रोत दिखाएँ",
      document: "मूल दस्तावेज़",
      state_label: "राज्य या केंद्र शासित प्रदेश (वैकल्पिक)", state_none: "चुना नहीं", also_check: "यह भी जाँचें",
      document_open: "खोलें",
      document_goa: "गोवा सरकार की प्रति",
      source_quote: "स्रोत से उद्धरण",
      no_link: "स्रोत लिंक उपलब्ध नहीं",
      clause: "नियम",
      last_checked: "अंतिम जाँच",
      missing_docs: "ज़रूरी दस्तावेज़ जो नहीं हैं",
      where: "कहाँ से लें",
      explain_btn: "इसका मतलब समझें",
      explain_none: "इस योजना के नियम उपलब्ध नहीं हैं।",
      listen: "सुनें",
      reminder_hint: "रिमाइंडर",
      unknown_value: "पता नहीं",
      per_year: "प्रति वर्ष",
      cliff_note: "आय सीमा जो \"सत्यापन बाकी\" है, उसकी पुष्टि नहीं हुई है। आधिकारिक स्रोत पर जाँचें।",
      income_dash_title: "आय का विश्लेषण",
      slider_label: "आय बदल कर देखें",
      income_number_label: "आय (₹)",
      income_apply: "यह आय मेरी प्रोफ़ाइल में लगाएँ",
      whatif_note: "यह केवल देखने के लिए है। प्रोफ़ाइल में बदलने के लिए बटन दबाएँ।",
      whatif_needs_results: "पहले परिणाम देखें, फिर आय बदल कर देखें।",
      income_applied: "प्रोफ़ाइल में आय बदल दी गई।",
      current_income: "आपकी आय",
      threshold: "आय सीमा",
      headroom: "बची हुई गुंजाइश",
      amount_over: "सीमा से ऊपर",
      eligible_now: "आय सीमा के अंदर",
      not_eligible_now: "आय सीमा से ऊपर",
      annual_benefit: "सालाना लाभ",
      stacked: "कुल संभावित नुकसान",
      no_cliffs: "किसी योजना की पुष्ट आय सीमा दर्ज नहीं है।",
      gauge_label: "आय और सीमा का मीटर",
      file_heading: "नतीजे की फ़ाइल",
      file_note: "फ़ाइल आपके फ़ोन में डाउनलोड होती है। सर्वर पर कुछ नहीं जाता।",
      file_include_income: "आय भी शामिल करें",
      file_save: "फ़ाइल सेव करें",
      btn_export: "परिवार का सार छापें",
      file_load: "पिछली फ़ाइल चुनें",
      file_added: "नई योजनाएँ",
      file_removed: "अब सूची में नहीं",
      file_changed: "श्रेणी बदली",
      file_none: "कोई बदलाव नहीं।",
      file_error: "फ़ाइल नहीं पढ़ी जा सकी।",
      edit_profile: "प्रोफ़ाइल बदलें",
      new_search: "नई खोज",
      export_heading: "परिवार का सार",
      export_note: "यह पेज छापा या PDF में सेव किया जा सकता है। सर्वर पर कुछ नहीं जाता।",
      export_sheet_title: "सरकारी साथी · परिवार का सार",
      export_date: "तारीख़",
      export_household: "परिवार की जानकारी (जो भरी गई)",
      export_schemes: "योजनाएँ",
      export_docs: "जाँचने योग्य दस्तावेज़",
      export_none: "कुछ नहीं।",
      qr_label: "यह ऐप खोलने के लिए QR",
      btn_export_print: "छापें",
      back_results: "परिणाम पर लौटें",
      footer_proto: "केवल सूचना के लिए। यह सरकारी निर्णय नहीं है। अंतिम पात्रता आधिकारिक विभाग तय करता है।",
      err_age: "उम्र 0 से 120 के बीच पूरी संख्या होनी चाहिए।",
      err_income_required: "सालाना आय भरें।",
      err_income: "आय 0 से 10 करोड़ रुपये के बीच पूरी संख्या होनी चाहिए।",
      err_generic: "कुछ गलत हो गया। कृपया बाद में फिर कोशिश करें।",
      err_network: "जुड़ नहीं पाए। इंटरनेट जाँचें और फिर कोशिश करें।",
      err_server: "सर्वर से सही जवाब नहीं मिला। थोड़ी देर बाद फिर कोशिश करें।",
      err_stale: "नीचे के परिणाम पुराने हो सकते हैं।",
      err_profile_kept: "आपकी भरी हुई जानकारी सुरक्षित है।",
      err_summary_intro: "फ़ॉर्म में गलती:",
      retry: "फिर से कोशिश करें",
      rules_to_verify: "नियम सत्यापन बाकी",
      loading: "खोज हो रही है…",
      done: "परिणाम तैयार हैं।",
      unknown: "पता नहीं"
    },
    en: {
      err_card_title: "Results could not be loaded",
      err_card_body: "The server did not answer. Check your internet and try again. Your answers are kept.",
      cond_docs: "Some documents you have not listed are needed.",
      cond_unknown: "Some conditions could not be checked from what you entered.",
      also_check_h: "Also check",
      trial_income: "Trial income (preview)",
      file_saved: "Results file saved.",
      guided_income_note: "Income estimate: {band}. Type the exact amount above.",
      skip: "Skip to content",
      app_title: "Sarkari Saathi",
      lang_group: "Language",
      hero_eyebrow: "For information only",
      hero_title: "Find the government schemes your household may qualify for",
      hero_lead: "Tell us a few things about your family. We will show which schemes may apply to you and which documents to check for each.",
      privacy_line: "Your information is not saved on the server. Nothing goes into an account or database. Do not enter Aadhaar or bank account numbers.",
      hero_start: "Start household profile",
      hero_how: "How it works",
      how_title: "How it works",
      how1_title: "1. Household details",
      how1_body: "Gender, age, area, land, income and documents. Every question is optional except income.",
      how2_title: "2. Possible schemes",
      how2_body: "Schemes are grouped in three: likely, check documents, and not eligible.",
      how3_title: "3. Check the source",
      how3_body: "Each scheme shows its official source and whether it is confirmed or still to verify. The official department decides final eligibility.",
      consent_title: "Notice",
      notice_1: "This app does not save your information on the server. You can download your results file to your phone if you wish.",
      notice_2: "Do not enter Aadhaar, PAN, ration card or bank account numbers.",
      about_title: "About this website",
      about_problem: "The problem: eligible people often do not get government schemes they qualify for, because they do not know a scheme applies to them or lack the means to apply.",
      about_impact: "Expected impact: people who may qualify can see which schemes might apply to them and which documents to check, so fewer eligible people are left out. CAG Report No. 10 of 2023 found that 92,602 eligible beneficiaries in 11 States and UTs were short-paid a total of Rs 61.71 crore because pension was sanctioned and paid late. The number of people excluded is not known.",
      about_nature: "Each scheme rule is shown with its official source and its status (confirmed or to verify). The result is information only, not an official decision.",
      back: "Back",
      consent_continue: "Continue",
      profile_heading: "Household profile",
      profile_intro: "Everything except income is optional. You can change any answer at any time. Nothing is saved.",
      rail_label: "Profile sections",
      sec_about: "About",
      sec_family: "Family",
      sec_residence: "Residence",
      sec_land: "Land and agriculture",
      sec_documents: "Documents",
      sec_income: "Income",
      sec_scheme: "Scheme-specific",
      sec_about_h: "About",
      gender_legend: "Gender",
      gender_male: "Male",
      gender_female: "Female",
      gender_other: "Other",
      category_legend: "Category",
      category_note: "Optional, self-declared",
      cat_general: "General",
      cat_sc: "SC",
      cat_st: "ST",
      cat_obc: "OBC",
      cat_ews: "EWS",
      cat_other: "Other",
      age_label: "Age (years)",
      age_hint: "Whole number, 0 to 120",
      sec_family_h: "Family",
      family_note: "Education details are not sent in this version. Only family questions are asked here.",
      women_legend: "Women-headed household?",
      yes: "Yes",
      no: "No",
      sec_residence_h: "Residence",
      area_legend: "Area",
      area_rural: "Rural",
      area_urban: "Urban",
      ration_legend: "Ration card?",
      reveal_ration_q: "Do you have a BPL or ration card copy?",
      reveal_have: "Yes, I have it",
      sec_land_h: "Land and agriculture",
      owns_land_legend: "Own land?",
      reveal_land_q: "Do you have a land record (khatauni)?",
      sec_documents_h: "Documents",
      docs_legend: "Documents you hold",
      bank_legend: "Bank account?",
      reveal_bank_q: "Do you have a bank passbook?",
      sec_income_h: "Income",
      income_why: "Income is required. Income-limit schemes are checked against it.",
      income_label: "Annual income (₹)",
      income_hint: "Whole number, 0 to 100000000",
      sec_scheme_h: "Scheme-specific",
      reveal_caste_q: "For SC or ST scholarships: do you have a caste certificate?",
      scheme_note: "Choose your state under Residence to also check its state schemes. State schemes are added for only some states so far.",
      guided_btn: "Guided questions",
      summary_title: "Summary",
      progress_label: "Progress",
      progress_text: "{done} of {total} answered",
      summary_empty: "Nothing filled in yet.",
      sum_gender: "Gender",
      sum_category: "Category",
      sum_age: "Age",
      sum_women: "Women-headed",
      sum_area: "Area",
      sum_ration: "Ration card",
      sum_land: "Land",
      sum_bank: "Bank account",
      sum_docs: "Documents",
      sum_docs_unit: "ticked",
      sum_income: "Income",
      see_results: "See results",
      see_hint_income: "Enter your income to see results.",
      see_hint_ok: "You can see results even if some answers are blank.",
      refresh_paused: "The form has an error. Results will update automatically once it is fixed.",
      guided_heading: "Guided questions",
      guided_intro: "Pick one answer for each question. The answers are used only for this search.",
      guided_back: "Back to profile",
      results_heading: "Results",
      legend_label: "Result counts",
      legend_confirmed: "Confirmed: read from the official page",
      legend_to_verify: "To verify",
      tag_likely: "Likely eligible",
      tag_check: "Check documents",
      tag_not: "Not eligible",
      view_label: "View",
      tab_schemes: "Schemes",
      tab_cliffs: "Income limits",
      tab_compare: "Compare",
      tab_dastavez: "Document centre",
      tab_naksha: "State",
      tab_saaf: "Display",
      listen_label: "Listen and print",
      btn_listen_all: "Listen",
      btn_stop: "Stop",
      btn_print_list: "Print document checklist",
      tag_empty: "Nothing in this group.",
      no_schemes: "No schemes found.",
      status_confirmed: "Confirmed",
      status_to_verify: "To verify",
      benefit_pending: "Amount to be verified",
      benefit: "Benefit",
      conditions: "Conditions",
      cond_likely: "All known conditions are met and no documents are missing.",
      cond_check: "Known conditions appear to be met, but some documents or details need checking.",
      cond_not: "Does not meet these conditions",
      source: "Source",
      source_view: "Show source",
      document: "Original document",
      state_label: "State or union territory (optional)", state_none: "Not chosen", also_check: "Also check",
      document_open: "Open",
      document_goa: "Goa government copy",
      source_quote: "Quote from source",
      no_link: "No source link available",
      clause: "Clause",
      last_checked: "Last checked",
      missing_docs: "Missing documents",
      where: "Where to get",
      explain_btn: "What this means",
      explain_none: "No rules are available for this scheme.",
      listen: "Listen",
      reminder_hint: "Reminder",
      unknown_value: "Unknown",
      per_year: "per year",
      cliff_note: "Thresholds marked \"to verify\" are not confirmed. Check the official source.",
      income_dash_title: "Income analysis",
      slider_label: "Try a different income",
      income_number_label: "Income (₹)",
      income_apply: "Use this income in my profile",
      whatif_note: "This is for viewing only. Press the button to change your profile.",
      whatif_needs_results: "See results first, then try a different income.",
      income_applied: "Income changed in your profile.",
      current_income: "Your income",
      threshold: "Income threshold",
      headroom: "Remaining allowance",
      amount_over: "Amount over the limit",
      eligible_now: "Income limit met",
      not_eligible_now: "Above the income limit",
      annual_benefit: "Annual benefit",
      stacked: "Potential combined loss",
      no_cliffs: "No scheme has a confirmed income limit.",
      gauge_label: "Income and limit gauge",
      file_heading: "Results file",
      file_note: "The file downloads to your phone. Nothing is sent to the server.",
      file_include_income: "Include income",
      file_save: "Save results file",
      btn_export: "Print household summary",
      file_load: "Load results file",
      file_added: "Newly listed",
      file_removed: "No longer listed",
      file_changed: "Category changed",
      file_none: "No changes.",
      file_error: "The file could not be read.",
      edit_profile: "Change profile",
      new_search: "New search",
      export_heading: "Household summary",
      export_note: "This page can be printed or saved as PDF. Nothing is sent to the server.",
      export_sheet_title: "Sarkari Saathi · Household summary",
      export_date: "Date",
      export_household: "Household details (as filled in)",
      export_schemes: "Schemes",
      export_docs: "Documents to check",
      export_none: "None.",
      qr_label: "QR code for this app",
      btn_export_print: "Print",
      back_results: "Back to results",
      footer_proto: "Information only, not an official decision. The official department decides final eligibility.",
      err_age: "Age must be a whole number from 0 to 120.",
      err_income_required: "Enter your annual income.",
      err_income: "Income must be a whole number from 0 to 100000000.",
      err_generic: "Something went wrong. Please try again later.",
      err_network: "Could not connect. Check your internet and try again.",
      err_server: "The server did not answer properly. Please try again shortly.",
      err_stale: "The results below may be out of date.",
      err_profile_kept: "Your answers are kept.",
      err_summary_intro: "Please fix this:",
      retry: "Try again",
      rules_to_verify: "rules to verify",
      loading: "Searching…",
      done: "Results are ready.",
      unknown: "Unknown"
    }
  };

  var state = {
    lang: "hi",
    choices: {},      // raw strings from the choice buttons, keyed by group (null = unanswered)
    profile: null,    // last validated profile (memory only)
    match: null,
    cliff: null,
    scale: 100000,    // income scale for the gauges, from the API thresholds
    requestId: 0,
    whatIfId: 0,
    refreshTimer: null,
    whatIfTimer: null
  };

  var docNodes = [];  // {d, node} so document names can switch language

  var speechOK = typeof window.speechSynthesis !== "undefined" &&
    typeof window.SpeechSynthesisUtterance !== "undefined";

  function $(id) { return document.getElementById(id); }

  function t(key) {
    var table = T[state.lang] || T.hi;
    return table[key] !== undefined ? table[key] : (T.hi[key] || key);
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clear(node) { node.textContent = ""; }

  // Runs one optional module call. A failing module must not break the page.
  function safe(fn) {
    try { return fn(); } catch (e) { return undefined; }
  }

  // Picks name_hi / name_en style fields for the current language, with fallback.
  function pick(obj, base) {
    var primary = state.lang === "hi" ? "_hi" : "_en";
    var fallback = state.lang === "hi" ? "_en" : "_hi";
    return obj[base + primary] || obj[base + fallback] || "";
  }

  function money(n) {
    if (typeof n !== "number" || !isFinite(n)) return t("unknown_value");
    return "₹" + new Intl.NumberFormat("en-IN").format(n);
  }

  // Money as a span.num (styled nowrap) so a number never breaks mid-digit.
  function moneyNode(n, perYear) {
    var wrap = el("span", "");
    var num = el("span", "num", money(n));
    wrap.appendChild(num);
    if (perYear) wrap.appendChild(document.createTextNode(" " + t("per_year")));
    return wrap;
  }

  // Writes a money value into an existing element and marks it as a number.
  function setMoney(node, n, perYear) {
    clear(node);
    node.classList.add("num-host");
    node.appendChild(moneyNode(n, perYear));
  }

  function fieldLabel(code) {
    var f = FIELD_LABELS[code];
    return f ? (state.lang === "hi" ? f.hi : f.en) : String(code);
  }

  function isInt(n) {
    return typeof n === "number" && isFinite(n) && Math.floor(n) === n;
  }

  function isHttps(url) {
    return typeof url === "string" && /^https:\/\/[^\s]+$/.test(url);
  }

  function resultList() {
    return state.match && Array.isArray(state.match.results) ? state.match.results : [];
  }

  function cliffList() {
    return state.cliff && Array.isArray(state.cliff.cliffs) ? state.cliff.cliffs : [];
  }

  function cliffFor(id) {
    var list = cliffList();
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) return list[i];
    }
    return null;
  }

  // Shows a message from T so that it follows a later language switch.
  function say(node, message) {
    var key = Object.keys(T[state.lang]).filter(function (k) { return T[state.lang][k] === message; })[0];
    node.removeAttribute("data-bi-hi");
    node.removeAttribute("data-bi-en");
    if (key && message) window.biText(node, T.hi[key], T.en[key]);
    else node.textContent = message || "";
  }

  function setStatus(text) {
    say($("results-status"), text);
  }

  // ---- speech (browser only, no server audio) ----
  function speak(text) {
    if (!speechOK || !text) return;
    try {
      window.speechSynthesis.cancel();
      var u = new window.SpeechSynthesisUtterance(text);
      u.text = window.trText(text);
      u.lang = window.uiLocale();
      window.speechSynthesis.speak(u);
    } catch (e) {
      // Speech is optional; ignore failures.
    }
  }

  function stopSpeech() {
    if (typeof window.stopSunao === "function") {
      try { window.stopSunao(); } catch (e) { /* ignore */ }
    }
    if (!speechOK) return;
    try { window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
  }

  function listenButton(text) {
    if (!speechOK) return null;
    var b = el("button", "btn-ghost", t("listen"));
    b.type = "button";
    b.addEventListener("click", function () { speak(text); });
    return b;
  }

  // ---- building blocks ----
  function labeled(key, value) {
    var p = el("p", "");
    p.appendChild(el("strong", "", t(key) + ": "));
    p.appendChild(value && value.nodeType ? value : document.createTextNode(String(value)));
    return p;
  }

  function officialText(text) {
    var span = el("span", "");
    if (!text) { span.textContent = t("unknown_value"); return span; }
    span.setAttribute("translate", "no");
    return window.linkify(span, text);
  }

  function documentLine(url) {
    var p = el("p", "");
    p.appendChild(el("strong", "", t("document") + ": "));
    if (!isHttps(url)) {
      p.appendChild(document.createTextNode(t("no_link")));
      return p;
    }
    var a = el("a", "", t("document_open"));
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    p.appendChild(a);
    var host = new URL(url).hostname;
    var note = /\.goa\.gov\.in$/.test(host) ? t("document_goa") + ", " : "";
    p.appendChild(document.createTextNode(" (" + note + host + ")"));
    return p;
  }

  function sourceLine(url) {
    var p = el("p", "");
    p.appendChild(el("strong", "", t("source") + ": "));
    if (isHttps(url)) {
      var a = el("a", "", t("source_view"));
      a.href = url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      p.appendChild(a);
    } else {
      p.appendChild(document.createTextNode(t("no_link")));
    }
    return p;
  }

  function verifyBadge(verified) {
    return el("span", verified ? "verify-badge verified" : "verify-badge to-verify",
      verified ? t("status_confirmed") : t("status_to_verify"));
  }

  // Input for explainRules: the result fields plus the profile held in memory.
  function explainInput(x) {
    var input = {};
    Object.keys(x).forEach(function (k) { input[k] = x[k]; });
    input.profile = state.profile;
    return input;
  }

  // "What this means": plain sentences from explainer.js, shown in a details block.
  function explainDetails(x) {
    var det = el("details", "rule-explain");
    det.appendChild(el("summary", "", t("explain_btn")));
    var lines = safe(function () { return window.explainRules(explainInput(x)); }) || [];
    if (!lines.length) lines = [t("explain_none")];
    var ul = el("ul", "");
    lines.forEach(function (line) { ul.appendChild(el("li", "", line)); });
    det.appendChild(ul);
    return det;
  }

  // ---- category emblem ----
  function emblemFor(id) {
    var cat = CATEGORY_BY_ID[id] || "documents";
    return { cat: cat, src: EMBLEM_FILE[cat] };
  }

  function emblemSlot(id) {
    var emb = emblemFor(id);
    var slot = el("span", "emblem-slot");
    slot.setAttribute("data-category", emb.cat);
    var img = el("img");
    img.src = emb.src;
    img.alt = "";
    img.width = 36;
    img.height = 36;
    slot.appendChild(img);
    return slot;
  }

  // ---- results rendering ----
  // Only confirmed schemes show a benefit: the yearly amount when the official
  // text states one, otherwise the benefit description from the scheme data.
  function benefitText(x) {
    if (x.status === "confirmed") {
      if (typeof x.benefit_inr_per_year === "number") {
        return money(x.benefit_inr_per_year) + " " + t("per_year");
      }
      var described = state.lang === "en" ? x.benefit_text_en : x.benefit_text_hi;
      if (typeof described === "string" && described) return described;
    }
    return t("benefit_pending");
  }

  function conditionText(x) {
    if (x.tag === "likely") return t("cond_likely");
    if (x.tag === "check_documents") {
      var missing = Array.isArray(x.missing_documents) ? x.missing_documents : [];
      return missing.length ? t("cond_docs") : t("cond_unknown");
    }
    var names = (Array.isArray(x.failed_rules) ? x.failed_rules : []).map(fieldLabel);
    return t("cond_not") + (names.length ? ": " + names.join(", ") : "");
  }

  function schemeCard(x) {
    var verified = x.status === "confirmed";
    var card = el("article", "scheme-card");
    card.setAttribute("data-tag", String(x.tag));

    var top = el("div", "");
    top.appendChild(emblemSlot(x.id));
    var head = el("div", "scheme-head");
    head.appendChild(el("h4", "", pick(x, "name")));
    var otherLang = state.lang === "hi" ? "en" : "hi";
    // The other-language name is shown only in Hindi mode, so English mode stays English.
    if (state.lang === "hi" && x["name_" + otherLang]) {
      var alt = el("p", "scheme-alt", x["name_" + otherLang]);
      alt.lang = otherLang;
      head.appendChild(alt);
    }
    var tagClass = "status";
    GROUPS.forEach(function (g) { if (g.tag === x.tag) tagClass = g.cls; });
    head.appendChild(el("span", tagClass, t(x.tag === "likely" ? "tag_likely" : x.tag === "check_documents" ? "tag_check" : "tag_not")));
    top.appendChild(head);
    card.appendChild(top);

    var vline = el("p", "");
    vline.appendChild(verifyBadge(verified));
    card.appendChild(vline);

    card.appendChild(labeled("benefit", benefitText(x)));
    card.appendChild(labeled("conditions", conditionText(x)));
    if (x.extra_conditions_en) card.appendChild(labeled("also_check", pick(x, "extra_conditions")));
    var manual = Array.isArray(x.needs_manual_check) ? x.needs_manual_check : [];
    if (manual.length) {
      var alsoBox = el("div", "also-check");
      alsoBox.appendChild(el("p", "also-check-h", t("also_check_h")));
      var alsoList = el("ul", "");
      manual.forEach(function (item) {
        if (!item || typeof item !== "object") return;
        var li = el("li", "");
        // Hindi when the page is in Hindi; English in every other language.
        li.appendChild(el("span", "", String(state.lang === "hi" ? (item.hi || item.en || "") : (item.en || item.hi || ""))));
        alsoList.appendChild(li);
      });
      alsoBox.appendChild(alsoList);
      card.appendChild(alsoBox);
    }
    card.appendChild(labeled("clause", officialText(x.source_clause)));
    card.appendChild(labeled("last_checked", x.last_checked || t("unknown_value")));
    card.appendChild(documentLine(x.document_url));
    card.appendChild(sourceLine(x.source_url));

    if (typeof x.source_quote === "string" && x.source_quote) {
      card.appendChild(el("p", "", t("source_quote")));
      card.appendChild(el("blockquote", "", "“" + x.source_quote + "”"));
    }

    var missing = Array.isArray(x.missing_documents) ? x.missing_documents : [];
    if (missing.length) {
      card.appendChild(el("p", "", t("missing_docs")));
      var ul = el("ul", "");
      missing.forEach(function (d) {
        ul.appendChild(el("li", "", pick(d, "name") + " - " + t("where") + ": " + pick(d, "where")));
      });
      card.appendChild(ul);
    }

    card.appendChild(explainDetails(x));

    var actions = el("div", "");
    var listen = listenButton([pick(x, "name"), t(verified ? "status_confirmed" : "status_to_verify"),
      conditionText(x)].join(". "));
    if (listen) actions.appendChild(listen);
    card.appendChild(actions);

    return card;
  }

  function renderSchemes() {
    var out = $("schemes-out");
    clear(out);
    var list = state.match ? resultList() : [];
    // Summary strip counts (same numbers as the group headings).
    var strip = { likely: "strip-likely", check_documents: "strip-check", not_eligible: "strip-not" };
    GROUPS.forEach(function (g) {
      var n = list.filter(function (x) { return x && x.tag === g.tag; }).length;
      $(strip[g.tag]).textContent = String(n);
    });
    if (!state.match) return;
    if (!list.length) {
      out.appendChild(el("p", "muted", t("no_schemes")));
      return;
    }
    GROUPS.forEach(function (g) {
      var items = list.filter(function (x) { return x && x.tag === g.tag; });
      var sec = el("section", "result-group");
      sec.setAttribute("data-tag", g.tag);
      var head = el("h3", "group-head");
      head.appendChild(el("span", g.cls, t(g.key)));
      head.appendChild(el("span", "group-count", "(" + items.length + ")"));
      sec.appendChild(head);
      if (!items.length) sec.appendChild(el("p", "muted", t("tag_empty")));
      items.forEach(function (x) { sec.appendChild(schemeCard(x)); });
      out.appendChild(sec);
    });
  }

  // ---- income dashboard ----
  // Scale for the gauges: the largest threshold with headroom, from API values only.
  function incomeScale(data) {
    var max = 0;
    var cliffs = data && Array.isArray(data.cliffs) ? data.cliffs : [];
    cliffs.forEach(function (c) { if (c && typeof c.threshold_rs === "number") max = Math.max(max, c.threshold_rs); });
    var cur = data && typeof data.current_income_rs === "number" ? data.current_income_rs : 0;
    var top = Math.max(max * 1.5, cur, 100000);
    return Math.ceil(top / 10000) * 10000;
  }

  // Horizontal scale: fill to the income, marker at the API threshold.
  // Only called when threshold_rs is a number.
  function cliffScale(c, cur) {
    var scale = state.scale || 100000;
    var th = c.threshold_rs;
    var frac = Math.min(Math.max(cur / scale, 0), 1);
    var bar = el("div", "gauge");
    bar.setAttribute("role", "img");
    bar.setAttribute("aria-label", t("gauge_label") + ": " + money(cur) + " / " + money(th));
    bar.style.setProperty("--value", Math.round(frac * 100) + "%");
    bar.style.setProperty("--threshold", Math.min(Math.round(th / scale * 100), 100) + "%");
    return bar;
  }

  // Threshold dial: needle at the income, tick at the threshold, on the same scale.
  // The needle angle is also kept in data-needle. Only called when threshold_rs is a number.
  function cliffDial(c, cur) {
    var scale = state.scale || 100000;
    var frac = Math.min(Math.max(cur / scale, 0), 1);
    var angle = Math.round(-90 + 180 * frac);
    var tickAngle = Math.round(-90 + 180 * Math.min(c.threshold_rs / scale, 1));
    var dial = el("div", "cliff-dial");
    dial.setAttribute("aria-hidden", "true");
    var img = el("img");
    img.src = "assets/gauge-threshold.svg";
    img.alt = "";
    img.width = 128;
    img.height = 80;
    dial.appendChild(img);
    var tick = el("span", "dial-tick");
    tick.setAttribute("data-threshold", String(tickAngle));
    tick.style.transform = "rotate(" + tickAngle + "deg)";
    dial.appendChild(tick);
    var needle = el("span", "dial-needle");
    needle.setAttribute("data-needle", String(angle));
    needle.style.transform = "rotate(" + angle + "deg)";
    dial.appendChild(needle);
    return dial;
  }

  function cliffCard(c, cur) {
    var hasTh = typeof c.threshold_rs === "number";
    var hasCur = typeof cur === "number";
    var card = el("article", "cliff-card");

    var head = el("div", "cliff-head");
    head.appendChild(el("h4", "", pick(c, "name")));
    head.appendChild(verifyBadge(c.status === "confirmed"));
    card.appendChild(head);

    var eligible = c.currently_eligible === true;
    var top = el("div", "cliff-top");
    if (hasTh && hasCur) top.appendChild(cliffDial(c, cur));
    var fig = el("div", "cliff-figure");
    fig.appendChild(el("p", eligible ? "status status-likely" : "status status-no",
      eligible ? t("eligible_now") : t("not_eligible_now")));
    if (eligible) {
      fig.appendChild(el("p", "fig-label", t("headroom")));
      fig.appendChild(el("p", "fig-value", money(c.headroom_rs)));
    } else if (hasTh && hasCur) {
      fig.appendChild(el("p", "fig-label", t("amount_over")));
      fig.appendChild(el("p", "fig-value", money(Math.max(cur - c.threshold_rs, 0))));
    }
    top.appendChild(fig);
    card.appendChild(top);

    if (hasTh && hasCur) card.appendChild(cliffScale(c, cur));
    if (hasTh) card.appendChild(labeled("threshold", money(c.threshold_rs)));
    card.appendChild(labeled("annual_benefit", typeof c.benefit_inr_per_year === "number"
      ? money(c.benefit_inr_per_year) + " " + t("per_year")
      : t("benefit_pending")));
    card.appendChild(documentLine(c.document_url));
    card.appendChild(sourceLine(c.source_url));
    card.appendChild(labeled("clause", officialText(c.source_clause)));

    var listen = listenButton([pick(c, "name"),
      hasTh ? t("threshold") + " " + money(c.threshold_rs) : "",
      eligible ? t("eligible_now") : t("not_eligible_now")].filter(Boolean).join(". "));
    if (listen) card.appendChild(listen);
    return card;
  }

  // data: a /cliff response. whatIf true = a slider preview that does not change the profile.
  function renderCliffs(data, whatIf) {
    var out = $("cliffs-out");
    clear(out);
    if (!data) return;
    var cur = data.current_income_rs;
    if (!whatIf) {
      state.scale = incomeScale(data);
      $("income-slider").max = String(state.scale);
      $("income-slider").value = String(Math.min(cur, state.scale));
      $("income-slider").style.setProperty("--fill", (Number($("income-slider").value) / (Number($("income-slider").max) || 1) * 100) + "%");
      $("income-number").value = String(cur);
    }
    // Hero figures. The stacked loss is shown only when the API returns a number.
    $("income-now").textContent = money(cur);
    var stackBox = $("stacked-out").parentElement;
    stackBox.hidden = typeof data.stacked_loss_rs !== "number";
    $("stacked-out").textContent = typeof data.stacked_loss_rs === "number"
      ? money(data.stacked_loss_rs) + " " + t("per_year")
      : "";
    var kicker = document.querySelector(".income-kicker");
    if (kicker) kicker.textContent = t(whatIf ? "trial_income" : "current_income");
    var cliffs = Array.isArray(data.cliffs) ? data.cliffs : [];
    if (!cliffs.length) {
      out.appendChild(el("p", "muted", t("no_cliffs")));
      return;
    }
    cliffs.forEach(function (c) { if (c) out.appendChild(cliffCard(c, cur)); });
  }

  // Documents missing across all results, de-duplicated by code (for the Documents tab).
  function collectMissingDocs(list) {
    var seen = Object.create(null);
    var out = [];
    list.forEach(function (x) {
      (Array.isArray(x.missing_documents) ? x.missing_documents : []).forEach(function (d) {
        if (d && typeof d.code === "string" && !seen[d.code]) {
          seen[d.code] = true;
          out.push(d);
        }
      });
    });
    return out;
  }

  function getProfile() {
    return state.profile ? state.profile : null;
  }

  function renderSecondaryPanels() {
    var list = resultList();
    safe(function () { window.renderCompare($("panel-compare"), list, getProfile); });
    safe(function () { window.renderDastavez($("panel-dastavez"), collectMissingDocs(list), list); });
    safe(function () { window.renderNaksha($("panel-naksha"), list); });
  }

  function updateCounts() {
    var list = resultList();
    setCount("count-schemes", list.length);
    setCount("count-cliffs", cliffList().length);
    setCount("count-compare", list.length);
    setCount("count-dastavez", collectMissingDocs(list).length);
    setCount("count-naksha", list.length);
  }

  function renderAll() {
    renderSchemes();
    renderCliffs(state.cliff, false);
    renderSecondaryPanels();
    updateCounts();
  }

  function setCount(id, n) {
    var node = $(id);
    if (node) node.textContent = String(n);
  }

  function clearResultPanels() {
    ["schemes-out", "cliffs-out", "panel-compare", "panel-dastavez", "panel-naksha", "file-diff", "income-status", "export-sheet"]
      .forEach(function (id) { clear($(id)); });
    ["count-schemes", "count-cliffs", "count-compare", "count-dastavez", "count-naksha"]
      .forEach(function (id) { setCount(id, 0); });
    safe(function () { window.resetDastavez(); });
    state.diff = null;
    $("file-load").value = "";
  }

  // ---- results file (download, and diff on load) ----
  function saveResultsFile() {
    if (!state.match || typeof window.downloadResultsFile !== "function") return;
    safe(function () {
      window.downloadResultsFile(resultList(), {
        includeIncome: $("file-include-income").checked,
        profile: state.profile
      });
      say($("file-status"), t("file_saved"));
    });
  }

  function diffGroup(title, items, line) {
    var sec = el("section", "");
    sec.appendChild(el("h4", "", title + " (" + items.length + ")"));
    items.forEach(function (item) { sec.appendChild(el("p", "", line(item))); });
    return sec;
  }

  function renderDiff(box, diff) {
    clear(box);
    var added = Array.isArray(diff.added) ? diff.added : [];
    var removed = Array.isArray(diff.removed) ? diff.removed : [];
    var changed = Array.isArray(diff.tag_changed) ? diff.tag_changed : [];
    if (!added.length && !removed.length && !changed.length) {
      box.appendChild(el("p", "muted", t("file_none")));
      return;
    }
    var statusText = function (item) {
      return t(item.to_verify ? "status_to_verify" : "status_confirmed");
    };
    var tagText = function (tag) {
      var key = { likely: "tag_likely", check_documents: "tag_check", not_eligible: "tag_not" }[tag];
      return key ? t(key) : String(tag);
    };
    box.appendChild(diffGroup(t("file_added"), added, function (i) {
      return pick(i, "name") + " - " + statusText(i);
    }));
    box.appendChild(diffGroup(t("file_removed"), removed, function (i) {
      return pick(i, "name");
    }));
    box.appendChild(diffGroup(t("file_changed"), changed, function (i) {
      return pick(i, "name") + ": " + (state.lang === "hi"
        ? tagText(i.from) + " से " + tagText(i.to)
        : "from " + tagText(i.from) + " to " + tagText(i.to));
    }));
  }

  function loadResultsFile(ev) {
    var box = $("file-diff");
    clear(box);
    state.diff = null;
    var file = ev.target.files && ev.target.files[0];
    ev.target.value = "";
    if (!file || typeof window.loadResultsFile !== "function") return;
    window.loadResultsFile(file, resultList())
      .then(function (diff) { state.diff = diff; renderDiff(box, diff); })
      .catch(function (err) {
        var p = el("p", "error", "");
        if (err && err.userMessage) window.biText(p, err.userMessage, err.userMessageEn || T.en.file_error);
        else say(p, t("file_error"));
        box.appendChild(p);
      });
  }

  // ---- printable household summary and checklist ----
  function householdRows() {
    var rows = [];
    SUMMARY_ROWS.forEach(function (row) {
      var value = null;
      if (row.group) value = selectedLabel(row.group);
      else if (row.input) {
        var v = $(row.input).value.trim();
        if (v !== "") value = row.money ? money(Number(v)) : v;
      } else if (row.docs) {
        var n = checkedDocCodes().length;
        value = n ? n + " " + t("sum_docs_unit") : null;
      }
      if (value !== null) rows.push([t(row.label), value]);
    });
    var stateBox = $("state");
    if (stateBox.value) rows.push([t("state_label"), stateBox.options[stateBox.selectedIndex].textContent]);
    return rows;
  }

  // Income comparison from the in-memory /cliff response. Thresholds and amounts come only from the API;
  // the amount over is current income minus the API threshold. Stacked loss is shown only when numeric.
  function appendIncomeComparison(sheet) {
    var cliff = state.cliff;
    if (!cliff || typeof cliff.current_income_rs !== "number") return;
    var cur = cliff.current_income_rs;
    sheet.appendChild(el("h4", "", t("income_dash_title")));
    sheet.appendChild(labeled("current_income", money(cur)));
    var cliffs = cliffList().filter(function (c) { return c && typeof c.threshold_rs === "number"; });
    if (!cliffs.length) sheet.appendChild(el("p", "", t("no_cliffs")));
    cliffs.forEach(function (c) {
      var eligible = c.currently_eligible === true;
      sheet.appendChild(el("p", "export-scheme", pick(c, "name") + " - " +
        t(eligible ? "eligible_now" : "not_eligible_now") + " - " +
        t(c.status === "confirmed" ? "status_confirmed" : "status_to_verify")));
      sheet.appendChild(labeled("threshold", money(c.threshold_rs)));
      if (eligible) {
        sheet.appendChild(labeled("headroom", money(c.headroom_rs)));
      } else {
        sheet.appendChild(labeled("amount_over", money(Math.max(cur - c.threshold_rs, 0))));
      }
      if (isHttps(c.source_url)) sheet.appendChild(urlLine(c.source_url));
    });
    sheet.appendChild(labeled("stacked", typeof cliff.stacked_loss_rs === "number"
      ? money(cliff.stacked_loss_rs) + " " + t("per_year")
      : t("benefit_pending")));
  }

  function urlLine(url) {
    var p = el("p", "small export-url", t("source") + ": ");
    p.appendChild(window.extLink(url));
    return p;
  }

  function buildExportSheet() {
    var sheet = $("export-sheet");
    clear(sheet);
    sheet.appendChild(el("h3", "export-title", t("export_sheet_title")));
    sheet.appendChild(el("p", "small export-date", t("export_date") + ": " +
      new Date().toLocaleDateString(window.uiLocale())));

    sheet.appendChild(el("h4", "", t("export_household")));
    var rows = householdRows();
    var ul = el("ul", "export-list");
    if (!rows.length) ul.appendChild(el("li", "", t("export_none")));
    rows.forEach(function (r) { ul.appendChild(el("li", "", r[0] + ": " + r[1])); });
    sheet.appendChild(ul);

    appendIncomeComparison(sheet);

    sheet.appendChild(el("h4", "", t("export_schemes")));
    var list = resultList();
    if (!list.length) sheet.appendChild(el("p", "", t("no_schemes")));
    GROUPS.forEach(function (g) {
      list.filter(function (x) { return x && x.tag === g.tag; }).forEach(function (x) {
        sheet.appendChild(el("p", "export-scheme", t(g.key) + " - " + pick(x, "name") + " - " +
          t(x.status === "confirmed" ? "status_confirmed" : "status_to_verify")));
        if (isHttps(x.document_url)) sheet.appendChild(documentLine(x.document_url));
        if (isHttps(x.source_url)) {
          sheet.appendChild(urlLine(x.source_url));
        } else {
          sheet.appendChild(el("p", "small", t("source") + ": " + t("no_link")));
        }
        if (x.extra_conditions_en) sheet.appendChild(labeled("also_check", pick(x, "extra_conditions")));
        var missing = Array.isArray(x.missing_documents) ? x.missing_documents : [];
        if (missing.length) {
          sheet.appendChild(el("p", "", t("missing_docs") + ":"));
          var ml = el("ul", "export-list");
          missing.forEach(function (d) {
            ml.appendChild(el("li", "", pick(d, "name") + " - " + t("where") + ": " + pick(d, "where")));
          });
          sheet.appendChild(ml);
        }
        // Rule sentences from explainer.js; it gets the result plus the in-memory profile.
        sheet.appendChild(el("p", "", t("explain_btn") + ":"));
        var lines = safe(function () { return window.explainRules(explainInput(x)); }) || [];
        if (!lines.length) lines = [t("explain_none")];
        var eul = el("ul", "export-list");
        lines.forEach(function (line) { eul.appendChild(el("li", "", line)); });
        sheet.appendChild(eul);
      });
    });

    var docs = collectMissingDocs(list);
    if (docs.length) {
      sheet.appendChild(el("h4", "", t("export_docs")));
      var dl = el("ul", "export-list");
      docs.forEach(function (d) { dl.appendChild(el("li", "", pick(d, "name") + " - " + pick(d, "where"))); });
      sheet.appendChild(dl);
    }

    sheet.appendChild(el("p", "small export-proto", t("footer_proto")));
    appendQr(sheet);
  }

  // QR of the app's own address (no personal data). Built by qr.js.
  function appendQr(parent) {
    var loc = window.location;
    if (!/^https?:$/.test(loc.protocol)) return;
    var svg = safe(function () { return window.makeQrSvg(loc.origin + loc.pathname); });
    if (!svg) return;
    var wrap = el("div", "export-qr");
    wrap.appendChild(svg);
    wrap.appendChild(el("p", "small", t("qr_label")));
    parent.appendChild(wrap);
  }

  function heldDocCodes() {
    return state.profile && Array.isArray(state.profile.documents_held) ? state.profile.documents_held.slice() : [];
  }

  // Moves a sheet to the end of <body> for printing; the returned function puts it back.
  function detachForPrint(node) {
    var parent = node.parentNode;
    var next = node.nextSibling;
    node.classList.add("print-sheet");
    document.body.appendChild(node);
    return function () {
      node.classList.remove("print-sheet");
      parent.insertBefore(node, next);
    };
  }

  function printAll() {
    if (!state.match || typeof window.renderKagaz !== "function" || typeof window.printKagaz !== "function") return;
    safe(function () { window.renderKagaz(resultList(), heldDocCodes()); });
    var box = $("kagaz-print");
    if (box) safe(function () { appendQr(box); });
    var restore = box ? detachForPrint(box) : function () {};
    document.body.setAttribute("data-print", "checklist");
    window.addEventListener("afterprint", function clearPrintMode() {
      document.body.removeAttribute("data-print");
      restore();
      window.removeEventListener("afterprint", clearPrintMode);
    });
    safe(function () { window.printKagaz(); });
  }

  // ---- screens, tabs, status ----
  // Each screen is a history entry, so the phone's Back button returns to the
  // previous screen instead of leaving the site. The profile stays in memory.
  function openPrecheck() {
    if (typeof window.renderPrecheck === "function") {
      safe(function () { window.renderPrecheck($("precheck-body")); });
    }
    showScreen("precheck");
  }

  function showScreen(name, quiet) {
    stopSpeech();
    SCREENS.forEach(function (s) { $("screen-" + s).hidden = (s !== name); });
    if (!quiet) {
      try {
        if (!history.state || history.state.screen !== name) history.pushState({ screen: name }, "");
      } catch (e) { /* history is optional */ }
      var heading = $(HEADINGS[name]);
      if (heading) heading.focus();
      window.scrollTo(0, 0);
    }
  }

  function onPopState(ev) {
    var name = ev.state && ev.state.screen;
    if (!name || SCREENS.indexOf(name) === -1) name = "landing";
    showScreen(name, true);
    window.scrollTo(0, 0);
  }

  function setPanel(panelId) {
    PANELS.forEach(function (p) {
      var on = p.panel === panelId;
      $(p.panel).hidden = !on;
      $(p.tab).setAttribute("aria-pressed", String(on));
    });
  }

  // The optional state list, labelled in the current language.
  function fillStates() {
    var select = $("state");
    var chosen = select.value;
    while (select.options.length > 1) select.remove(1);
    (window.INDIA_STATES || []).forEach(function (s) {
      var option = el("option", "", pick(s, "name"));
      option.value = s.code;
      select.appendChild(option);
    });
    select.value = chosen;
  }

  function setLang(lang) {
    var code = window.saathiI18n.locales[lang] ? lang : "hi";
    window.saathiI18n.restore();
    state.lang = code === "hi" ? "hi" : "en";
    document.documentElement.lang = code;
    document.title = t("app_title");
    document.querySelectorAll("[data-i18n]").forEach(function (node) {
      node.textContent = t(node.getAttribute("data-i18n"));
    });
    document.querySelectorAll("[data-i18n-aria]").forEach(function (node) {
      node.setAttribute("aria-label", t(node.getAttribute("data-i18n-aria")));
    });
    docNodes.forEach(function (item) {
      item.node.textContent = state.lang === "hi" ? item.d.hi : item.d.en;
    });
    $("lang-select").value = code;
    window.applyBi();
    fillStates();
    stopSpeech();
    renderProgress();
    renderSummary();
    if (state.match) renderAll();
    if (state.diff) renderDiff($("file-diff"), state.diff);
    if (!$("screen-export").hidden) buildExportSheet();
    window.saathiI18n.use(code);
  }

  // ---- profile form ----
  function showFormError(message, fieldId) {
    var box = $("form-error");
    say(box, message);
    box.hidden = !message;
    document.querySelectorAll("#profile-form input").forEach(function (input) {
      input.setAttribute("aria-invalid", String(input.id === fieldId));
    });
    if (fieldId) $(fieldId).focus();
  }

  // Whole rupees only. Devanagari digits and commas are accepted; "2 lakh",
  // decimals and minus signs give NaN and are rejected.
  function parseRupees(raw) {
    var s = String(raw || "").trim().replace(/[\u0966-\u096F]/g, function (d) {
      return String(d.charCodeAt(0) - 0x0966);
    }).replace(/[,\s]/g, "");
    if (!/^[0-9]+$/.test(s)) return NaN;
    return Number(s);
  }

  function rupeeEcho(n) {
    if (!isInt(n) || n < 0 || n > MAX_INCOME) return "";
    var s = String(n);
    var last3 = s.slice(-3);
    var rest = s.slice(0, -3);
    if (rest) rest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",");
    return "\u20B9" + (rest ? rest + "," + last3 : last3);
  }

  function fail(message, fieldId) {
    return { ok: false, message: message, field: fieldId };
  }

  function checkedDocCodes() {
    return DOCUMENT_CODES.filter(function (d) { return $("doc-" + d.code).checked; })
      .map(function (d) { return d.code; });
  }

  // Builds the profile from the form. Only the contract's fields are sent;
  // unselected choices are omitted (= unknown to the matcher).
  function readProfile() {
    var c = state.choices;
    var p = {};

    if (c.gender) p.gender = c.gender;
    if (c.category) p.category = c.category;
    if (c.area) p.area = c.area;
    BOOL_FIELDS.forEach(function (k) {
      if (c[k] === "true" || c[k] === "false") p[k] = c[k] === "true";
    });

    var ageRaw = $("age").value.trim();
    if (ageRaw !== "") {
      var age = Number(ageRaw);
      if (!isInt(age) || age < 0 || age > MAX_AGE) return fail(t("err_age"), "age");
      p.age = age;
    }

    var incomeRaw = $("income").value.trim();
    if (incomeRaw === "") return fail(t("err_income_required"), "income");
    var income = parseRupees(incomeRaw);
    if (!isInt(income) || income < 0 || income > MAX_INCOME) return fail(t("err_income"), "income");
    p.income_annual_rs = income;

    if ($("state").value) p.state = $("state").value;
    p.documents_held = checkedDocCodes();
    p.lang = state.lang;
    return { ok: true, profile: p };
  }

  function buildDocumentChecks() {
    var box = $("docs");
    DOCUMENT_CODES.forEach(function (d) {
      var label = el("label", "doc-card");
      var input = el("input");
      input.type = "checkbox";
      input.id = "doc-" + d.code;
      input.name = "documents_held";
      input.value = d.code;
      label.appendChild(input);
      var name = el("span", "", state.lang === "hi" ? d.hi : d.en);
      label.appendChild(name);
      docNodes.push({ d: d, node: name });
      box.appendChild(label);
    });
  }

  function setChoice(group, next) {
    state.choices[group] = next;
    document.querySelectorAll('button[data-group="' + group + '"]').forEach(function (b) {
      b.setAttribute("aria-pressed", String(next !== null && b.getAttribute("data-value") === next));
    });
  }

  function selectedLabel(group) {
    var btn = document.querySelector('button[data-group="' + group + '"][aria-pressed="true"]');
    return btn ? btn.textContent : null;
  }

  function answeredCount() {
    var n = 0;
    CHOICE_GROUPS.forEach(function (g) { if (state.choices[g]) n++; });
    if ($("age").value.trim() !== "") n++;
    if ($("income").value.trim() !== "") n++;
    return n;
  }

  function renderProgress() {
    var done = answeredCount();
    var pct = Math.round(done / PROGRESS_TOTAL * 100);
    $("progress-ring").style.setProperty("--progress", String(pct));
    $("progress-bar").style.setProperty("--progress", pct + "%");
    $("progress-bar").setAttribute("aria-valuenow", String(pct));
    $("progress-text").textContent = pct + "%";
    $("progress-label").textContent = t("progress_text")
      .replace("{done}", String(done)).replace("{total}", String(PROGRESS_TOTAL));
    var incomeFilled = $("income").value.trim() !== "";
    $("see-hint").textContent = incomeFilled ? t("see_hint_ok") : t("see_hint_income");
    renderRail();
  }

  // Per-section progress for the rail: answered controls out of the section's controls.
  // Sets data-state (none | empty | partial | done) and a small "n/m" meter on each rail item.
  function renderRail() {
    document.querySelectorAll(".section-rail .rail-item").forEach(function (link) {
      var sec = $(link.getAttribute("href").slice(1));
      if (!sec) return;
      var groups = {};
      sec.querySelectorAll("button[data-group]").forEach(function (b) { groups[b.getAttribute("data-group")] = true; });
      var total = 0;
      var done = 0;
      Object.keys(groups).forEach(function (g) { total++; if (state.choices[g]) done++; });
      sec.querySelectorAll("input[type=number]").forEach(function (i) { total++; if (i.value.trim() !== "") done++; });
      if (sec.querySelector('input[name="documents_held"]')) {
        total++;
        if (sec.querySelector('input[name="documents_held"]:checked')) done++;
      }
      var s = total === 0 ? "none" : done === 0 ? "empty" : done >= total ? "done" : "partial";
      link.setAttribute("data-state", s);
      var meter = link.querySelector(".rail-meter");
      if (meter) meter.textContent = total ? done + "/" + total : "";
    });
  }

  function renderSummary() {
    var list = $("summary-list");
    clear(list);
    var rows = householdRows();
    if (!rows.length) {
      list.appendChild(el("li", "muted", t("summary_empty")));
      return;
    }
    rows.forEach(function (r) {
      var li = el("li", "");
      li.appendChild(el("strong", "", r[0] + ": "));
      li.appendChild(document.createTextNode(r[1]));
      list.appendChild(li);
    });
  }

  function updateReveals() {
    REVEALS.forEach(function (r) {
      $(r.id).hidden = !r.on(state.choices);
    });
  }

  function syncRevealButtons() {
    document.querySelectorAll("button[data-reveal]").forEach(function (b) {
      var box = $("doc-" + b.getAttribute("data-reveal"));
      b.setAttribute("aria-pressed", String(!!(box && box.checked)));
    });
  }

  // Any profile edit: refresh the summary and, when results exist, the results too.
  function onProfileChange() {
    updateReveals();
    syncRevealButtons();
    renderProgress();
    renderSummary();
    scheduleRefresh();
  }

  function scheduleRefresh() {
    if (!state.match) return;
    clearTimeout(state.refreshTimer);
    state.refreshTimer = setTimeout(function () {
      var r = readProfile();
      if (!r.ok) {
        setStatus(t("refresh_paused"));
        return;
      }
      state.profile = r.profile;
      fetchAll(false);
    }, 600);
  }

  var REQUEST_TIMEOUT_MS = 30000;

  function post(path, body) {
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, REQUEST_TIMEOUT_MS) : null;
    return fetch(API_BASE + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body,
      cache: "no-store",
      credentials: "omit",
      signal: controller ? controller.signal : undefined
    }).then(function (res) {
      if (!res.ok) throw new Error("request failed");
      return res.json();
    }).then(function (data) {
      if (timer) clearTimeout(timer);
      return data;
    }, function (err) {
      if (timer) clearTimeout(timer);
      throw err;
    });
  }

  var ACTION_IDS = ["btn-print", "btn-print-docs", "btn-export", "btn-save-file", "btn-sunao"];

  // Shown instead of results when the server cannot answer: no counts, no tabs,
  // and no print or save of results that do not exist.
  function showResultsError() {
    state.match = null;
    state.cliff = null;
    clear($("schemes-out"));
    clear($("cliffs-out"));
    ACTION_IDS.forEach(function (id) { if ($(id)) $(id).disabled = true; });
    var box = $("results-error");
    if (box) box.hidden = false;
    setStatus(t("err_generic"));
  }

  function hideResultsError() {
    var box = $("results-error");
    if (box) box.hidden = true;
    ACTION_IDS.forEach(function (id) { if ($(id)) $(id).disabled = false; });
  }

  // Runs /match and /cliff for state.profile. goResults = true also opens the results screen.
  function fetchAll(goResults) {
    var id = ++state.requestId;
    if (goResults) {
      state.match = null;
      state.cliff = null;
      clearResultPanels();
      setPanel("panel-schemes");
      showScreen("results");
    }
    setStatus(t("loading"));
    var body = JSON.stringify(state.profile);
    Promise.all([post("/match", body), post("/cliff", body)])
      .then(function (r) {
        if (id !== state.requestId) return;
        state.match = r[0];
        state.cliff = r[1];
        hideResultsError();
        renderAll();
        setStatus(t("done"));
      })
      .catch(function () {
        if (id !== state.requestId) return;
        showResultsError();
      });
  }

  function seeResults(ev) {
    if (ev) ev.preventDefault();
    var r = readProfile();
    if (!r.ok) {
      showFormError(r.message, r.field);
      return;
    }
    showFormError("", null);
    state.profile = r.profile;
    fetchAll(true);
  }

  // Income what-if: asks /cliff with a different income. Does not change the profile.
  function queueWhatIf(n) {
    clearTimeout(state.whatIfTimer);
    state.whatIfTimer = setTimeout(function () { runWhatIf(n); }, 350);
  }

  function setIncomeStatus(text) {
    say($("income-status"), text);
  }

  function runWhatIf(n) {
    if (!state.profile) {
      setIncomeStatus(t("whatif_needs_results"));
      return;
    }
    var id = ++state.whatIfId;
    var body = JSON.stringify(Object.assign({}, state.profile, { income_annual_rs: n }));
    post("/cliff", body)
      .then(function (data) {
        if (id !== state.whatIfId) return;
        renderCliffs(data, true);
        setIncomeStatus(t("whatif_note"));
      })
      .catch(function () {
        if (id !== state.whatIfId) return;
        setIncomeStatus(t("err_generic"));
      });
  }

  function applyIncome() {
    var raw = $("income-number").value.trim();
    var n = parseRupees(raw);
    if (raw === "" || !isInt(n) || n < 0 || n > MAX_INCOME) {
      setIncomeStatus(t("err_income"));
      return;
    }
    $("income").value = String(n);
    var r = readProfile();
    if (!r.ok) {
      setIncomeStatus(r.message);
      return;
    }
    state.profile = r.profile;
    setIncomeStatus(t("income_applied"));
    onProfileChange();
  }

  // Guided yes/no questions: the finished profile goes through the normal search.
  function applyGuidedAnswers(profile, band) {
    ["gender", "category", "area"].forEach(function (g) {
      if (typeof profile[g] === "string") setChoice(g, profile[g]);
    });
    BOOL_FIELDS.forEach(function (k) {
      if (typeof profile[k] === "boolean") setChoice(k, String(profile[k]));
    });
    if (typeof profile.age === "number") $("age").value = String(profile.age);
    if (typeof profile.income_annual_rs === "number") {
      $("income").value = String(profile.income_annual_rs);
      $("income-number").value = String(profile.income_annual_rs);
    }
    var held = Array.isArray(profile.documents_held) ? profile.documents_held : [];
    DOCUMENT_CODES.forEach(function (d) {
      var box = $("doc-" + d.code);
      if (box) box.checked = held.indexOf(d.code) !== -1;
    });
    syncRevealButtons();
    if (band) {
      setIncomeStatus(t("guided_income_note").replace("{band}", state.lang === "hi" ? band.hi : band.en));
    }
    onProfileChange();
  }

  function startGuided() {
    stopSpeech();
    var out = $("yatra-out");
    clear(out);
    showScreen("guided");
    if (typeof window.startYatra !== "function") return;
    window.startYatra(out, function (profile, band) {
      var p = {};
      Object.keys(profile || {}).forEach(function (k) { p[k] = profile[k]; });
      p.lang = state.lang;
      applyGuidedAnswers(p, band);
      var r = readProfile();
      if (!r.ok) {
        showScreen("profile");
        showFormError(r.message, r.field);
        return;
      }
      state.profile = r.profile;
      fetchAll(true);
    });
  }

  function playAll() {
    if (!state.match || typeof window.playSunao !== "function") return;
    try { window.playSunao(resultList()); } catch (e) { /* audio is optional */ }
  }

  function openExport() {
    buildExportSheet();
    showScreen("export");
  }

  function resetForm() {
    $("profile-form").reset();
    state.choices = {};
    document.querySelectorAll("button[data-group]").forEach(function (b) {
      b.setAttribute("aria-pressed", "false");
    });
  }

  function newSearch() {
    stopSpeech();
    clearTimeout(state.refreshTimer);
    resetForm();
    state.profile = null;
    state.match = null;
    state.cliff = null;
    showFormError("", null);
    clearResultPanels();
    $("file-include-income").checked = false;
    setStatus("");
    onProfileChange();
    showScreen("profile");
  }

  // Scroll spy for the section rail (rAF-throttled, passive listener).
  function initRail() {
    var links = Array.prototype.slice.call(document.querySelectorAll(".section-rail .rail-item"));
    function setCurrent(link) {
      links.forEach(function (l) {
        if (l === link) l.setAttribute("aria-current", "page");
        else l.removeAttribute("aria-current");
      });
    }
    // Section links scroll in place instead of adding #hash history entries,
    // so the Back button keeps returning to the previous screen.
    links.forEach(function (l) {
      l.addEventListener("click", function (ev) {
        var sec = $(l.getAttribute("href").slice(1));
        if (!sec) return;
        ev.preventDefault();
        setCurrent(l);
        sec.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
    var pending = false;
    window.addEventListener("scroll", function () {
      if (pending) return;
      pending = true;
      window.requestAnimationFrame(function () {
        pending = false;
        if ($("screen-profile").hidden) return;
        var best = null;
        var bestTop = -Infinity;
        links.forEach(function (l) {
          var sec = $(l.getAttribute("href").slice(1));
          if (!sec) return;
          var top = sec.getBoundingClientRect().top;
          if (top <= window.innerHeight * 0.4 && top > bestTop) {
            bestTop = top;
            best = l;
          }
        });
        if (best) setCurrent(best);
      });
    }, { passive: true });
  }

  function bindIncome() {
    var slider = $("income-slider");
    var number = $("income-number");
    function paintSliderFill() {
      var max = Number(slider.max) || 1;
      slider.style.setProperty("--fill", (Number(slider.value) / max * 100) + "%");
    }
    slider.addEventListener("input", function () {
      number.value = slider.value;
      paintSliderFill();
      queueWhatIf(Number(slider.value));
    });
    number.addEventListener("input", function () {
      var raw = number.value.trim();
      if (raw === "") return;
      var n = Number(raw);
      if (!isInt(n) || n < 0 || n > MAX_INCOME) {
        setIncomeStatus(t("err_income"));
        return;
      }
      slider.value = String(Math.min(n, Number(slider.max) || n));
      queueWhatIf(n);
    });
    $("income-apply").addEventListener("click", applyIncome);
  }

  function init() {
    buildDocumentChecks();

    $("lang-select").addEventListener("change", function () { setLang(this.value); });

    $("start-profile").addEventListener("click", function () { showScreen("consent"); });
    $("consent-back").addEventListener("click", function () { showScreen("landing"); });
    $("consent-continue").addEventListener("click", function () { showScreen("profile"); });

    // Choice buttons: toggle; pressing the selected one again clears it.
    $("profile-form").addEventListener("click", function (ev) {
      var reveal = ev.target.closest ? ev.target.closest("button[data-reveal]") : null;
      if (reveal) {
        var box = $("doc-" + reveal.getAttribute("data-reveal"));
        if (box) box.checked = !box.checked;
        syncRevealButtons();
        onProfileChange();
        return;
      }
      var btn = ev.target.closest ? ev.target.closest("button[data-group]") : null;
      if (!btn) return;
      var group = btn.getAttribute("data-group");
      var raw = btn.getAttribute("data-value");
      setChoice(group, state.choices[group] === raw ? null : raw);
      onProfileChange();
    });

    $("profile-form").addEventListener("input", function (ev) {
      if (ev.target && (ev.target.id === "age" || ev.target.id === "income")) onProfileChange();
      if (ev.target && ev.target.id === "income") {
        $("income-echo").textContent = rupeeEcho(parseRupees(ev.target.value));
      }
    });
    $("docs").addEventListener("change", function () {
      syncRevealButtons();
      onProfileChange();
    });
    $("profile-form").addEventListener("submit", seeResults);

    $("guided-start").addEventListener("click", startGuided);
    $("guided-start-2").addEventListener("click", startGuided);
    $("guided-back").addEventListener("click", function () { showScreen("profile"); });

    PANELS.forEach(function (p) {
      $(p.tab).addEventListener("click", function () { setPanel(p.panel); });
    });

    bindIncome();
    initRail();

    $("edit-profile").addEventListener("click", function () { showScreen("profile"); });
    $("results-retry").addEventListener("click", function () {
      if (state.profile) fetchAll(false);
    });
    $("new-search").addEventListener("click", newSearch);
    $("btn-sunao").addEventListener("click", playAll);
    $("btn-stop").addEventListener("click", function () {
      if (typeof window.stopSunao === "function") {
        try { window.stopSunao(); } catch (e) { /* ignore */ }
      }
    });
    $("btn-print").addEventListener("click", printAll);
    $("btn-print-docs").addEventListener("click", printAll);
    $("btn-export").addEventListener("click", openExport);
    $("btn-export-print").addEventListener("click", function () {
      var sheet = $("export-sheet");
      var restore = sheet ? detachForPrint(sheet) : function () {};
      document.body.setAttribute("data-print", "export");
      window.addEventListener("afterprint", function clearPrintMode() {
        document.body.removeAttribute("data-print");
        restore();
        window.removeEventListener("afterprint", clearPrintMode);
      });
      window.print();
    });
    $("export-back").addEventListener("click", function () { showScreen("results"); });
    $("open-scam").addEventListener("click", function () { showScreen("scam"); });
    $("open-precheck").addEventListener("click", function () { openPrecheck(); });
    // Same scam-check screen, reachable from the first screen without scrolling.
    $("hero-scam").addEventListener("click", function () { $("open-scam").click(); });
    $("precheck-back").addEventListener("click", function () { showScreen("landing"); });
    $("scam-back").addEventListener("click", function () { showScreen("landing"); });
    $("btn-save-file").addEventListener("click", saveResultsFile);
    $("file-load").addEventListener("change", loadResultsFile);

    // Display settings panel: switches only toggle classes on <html>.
    if (typeof window.initSaaf === "function") {
      safe(function () { window.initSaaf($("panel-saaf")); });
    }

    setLang("hi");
    onProfileChange();
    setPanel("panel-schemes");
    try { history.replaceState({ screen: "landing" }, ""); } catch (e) { /* optional */ }
    window.addEventListener("popstate", onPopState);
    showScreen("landing", true);
  }

  init();
})();
