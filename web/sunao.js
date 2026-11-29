/* Sunao: read the /match results aloud with the browser's built-in speechSynthesis.
 * Script text comes only from fixed Hindi or English templates plus scheme names from the server.
 * No storage, no network, no innerHTML. No income or personal values are spoken. */
(function () {
  'use strict';

  var T_INTRO = 'आपके लिए {n} योजनाएँ जाँची गई हैं।';
  var T_LIKELY = '{name} के लिए आप संभावित रूप से पात्र हो सकते हैं।';
  var T_CHECK = '{name} के लिए कुछ जाँच की ज़रूरत हो सकती है।';
  var T_UNVERIFIED = 'यह जानकारी अभी सत्यापित हो रही है।';
  var T_MISSING = 'पहला दस्तावेज़ जो चाहिए: {doc}।';
  var EN = {
    intro: '{n} schemes were checked for you.',
    likely: 'You may be eligible for {name}.',
    check: '{name} may need some checks.',
    unverified: 'This information is still being verified.',
    missing: 'The first document needed is: {doc}.'
  };
  var MAX_NAME = 200;

  function fill(template, key, value) {
    return template.replace('{' + key + '}', value);
  }

  function cleanName(value) {
    if (typeof value !== 'string') return '';
    var s = value.trim();
    return s.length > MAX_NAME ? s.slice(0, MAX_NAME) : s;
  }

  function resultList(results) {
    if (Array.isArray(results)) return results;
    if (results && Array.isArray(results.results)) return results.results;
    return [];
  }

  function buildSunaoScript(results) {
    var list = resultList(results);
    var likelyCount = 0;
    var i;
    for (i = 0; i < list.length; i++) {
      if (list[i] && (list[i].tag === 'likely' || list[i].tag === 'check_documents')) likelyCount++;
    }

    var en = window.saathiLang && window.saathiLang() === 'en';
    var sentences = [fill(en ? EN.intro : T_INTRO, 'n', String(likelyCount))];

    for (i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r || (r.tag !== 'likely' && r.tag !== 'check_documents')) continue;

      var name = cleanName(en ? r.name_en : r.name_hi);
      if (!name) continue;

      sentences.push(fill(r.tag === 'likely' ? (en ? EN.likely : T_LIKELY) : (en ? EN.check : T_CHECK), 'name', name));

      if (r.status !== 'confirmed') {
        sentences.push(en ? EN.unverified : T_UNVERIFIED);
      }

      if (r.tag === 'check_documents' && Array.isArray(r.missing_documents) && r.missing_documents.length > 0) {
        var doc = r.missing_documents[0];
        var docName = doc ? cleanName(en ? doc.name_en : doc.name_hi) : '';
        if (docName) {
          sentences.push(fill(en ? EN.missing : T_MISSING, 'doc', docName));
        }
      }
    }

    return sentences.map(function (s) { return en && window.trText ? window.trText(s) : s; }).join(' ');
  }

  function speechAvailable() {
    return typeof window !== 'undefined' &&
      typeof window.speechSynthesis !== 'undefined' &&
      typeof window.SpeechSynthesisUtterance !== 'undefined';
  }

  function hasHindiVoice() {
    var voices = window.speechSynthesis.getVoices() || [];
    for (var i = 0; i < voices.length; i++) {
      if (voices[i] && /^hi([-_]|$)/i.test(voices[i].lang || '')) return true;
    }
    return false;
  }

  function playSunao(results) {
    if (!speechAvailable()) return null;

    window.speechSynthesis.cancel();

    var utterance = new window.SpeechSynthesisUtterance(buildSunaoScript(results));
    utterance.lang = window.saathiLang && window.saathiLang() === 'en' ? window.uiLocale() : (hasHindiVoice() ? 'hi-IN' : 'en-IN');
    utterance.rate = 0.9;
    window.speechSynthesis.speak(utterance);
    return utterance;
  }

  function stopSunao() {
    if (typeof window !== 'undefined' && typeof window.speechSynthesis !== 'undefined') {
      window.speechSynthesis.cancel();
    }
  }

  if (typeof window !== 'undefined') {
    window.buildSunaoScript = buildSunaoScript;
    window.playSunao = playSunao;
    window.stopSunao = stopSunao;
  }
})();
