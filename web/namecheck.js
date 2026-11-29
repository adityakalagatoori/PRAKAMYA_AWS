/* Compares a person's name as written on two documents.
 * Pure functions: no DOM, no network, no storage. Names never leave the browser.
 *
 * compareNames(a, b) -> { result, words }
 *   result: "empty" | "same" | "format" | "title" | "spacing" | "order" |
 *           "initial" | "missing" | "spelling" | "different" |
 *           "sounds_same" | "sounds_different" | "unsupported"
 *   words : the pieces that differ, as [fromA, fromB] pairs
 */
(function (root) {
  "use strict";

  var TITLES = ["shri", "sri", "shree", "smt", "shrimati", "kumari", "km", "mr", "mrs", "ms",
    "late", "dr", "श्री", "श्रीमती", "सुश्री", "कुमारी", "स्व", "डॉ"];

  function clean(name) {
    return String(name || "").normalize("NFC").replace(/[‌‍]/g, "").trim();
  }

  function words(name) {
    return clean(name).toLowerCase().split(/[\s.,\-'’()\/_]+/).filter(Boolean);
  }

  function withoutTitles(list) {
    return list.filter(function (w) { return TITLES.indexOf(w) === -1; });
  }

  function script(name) {
    var latin = /[a-z]/i.test(name);
    var deva = /[ऀ-ॿ]/.test(name);
    var other = /[^\u0000-\u007fऀ-ॿ‘’‌‍]/.test(name);
    if (other || (latin && deva)) return "other";
    if (deva) return "deva";
    return latin ? "latin" : "other";
  }

  function distance(a, b) {
    var row = [], i, j, prev, keep;
    for (j = 0; j <= b.length; j++) row[j] = j;
    for (i = 1; i <= a.length; i++) {
      prev = row[0];
      row[0] = i;
      for (j = 1; j <= b.length; j++) {
        keep = row[j];
        row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = keep;
      }
    }
    return row[b.length];
  }

  // ---- Hindi (Devanagari) against English: an approximate "sounds alike" check.
  var CONSONANTS = {
    "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "n", "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "n",
    "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n", "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
    "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m", "य": "y", "र": "r", "ल": "l", "व": "v",
    "श": "sh", "ष": "sh", "स": "s", "ह": "h", "ळ": "l"
  };
  var VOWELS = {
    "अ": "a", "आ": "a", "इ": "i", "ई": "i", "उ": "u", "ऊ": "u", "ऋ": "ri", "ए": "e", "ऐ": "ai",
    "ओ": "o", "औ": "au", "ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u", "ृ": "ri", "े": "e",
    "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ं": "n", "ँ": "n", "ः": "h"
  };

  function toLatin(word) {
    var out = "", i, c, next;
    var chars = word.normalize("NFD").replace(/़/g, "");
    for (i = 0; i < chars.length; i++) {
      c = chars[i];
      next = chars[i + 1];
      if (CONSONANTS[c]) {
        out += CONSONANTS[c];
        // Inherent "a", except before a vowel sign, a virama, or at the word end.
        if (next !== undefined && next !== "्" && !/[ा-ौ]/.test(next)) out += "a";
      } else if (VOWELS[c]) {
        out += VOWELS[c];
      }
    }
    return out;
  }

  // Common spelling variants collapse to one form: Laxmi/Lakshmi, Pooja/Puja.
  function sound(word) {
    return word.replace(/ksh|x/g, "ks").replace(/aa/g, "a").replace(/ee|y$/g, "i").replace(/oo/g, "u")
      .replace(/w/g, "v").replace(/ph/g, "f").replace(/sh/g, "s").replace(/([bcdgjkpt])h/g, "$1")
      .replace(/q/g, "k").replace(/z/g, "j").replace(/(.)\1+/g, "$1")
      // Drop every "a" after the first letter: Hindi spelling often omits it.
      .replace(/(?!^)a/g, "");
  }

  function crossScript(listA, listB, aIsDeva) {
    var left = listA.map(function (w) { return sound(aIsDeva ? toLatin(w) : w); });
    var right = listB.map(function (w) { return sound(aIsDeva ? w : toLatin(w)); });
    var same = left.length === right.length && left.every(function (w, i) { return w === right[i]; });
    return { result: same ? "sounds_same" : "sounds_different", words: [] };
  }

  function compareNames(a, b) {
    var rawA = clean(a), rawB = clean(b);
    if (!words(rawA).length || !words(rawB).length) return { result: "empty", words: [] };
    if (rawA === rawB) return { result: "same", words: [] };

    var sA = script(rawA), sB = script(rawB);
    if (sA === "other" || sB === "other") {
      // Same script on both sides can still be compared word by word.
      if (words(rawA).join(" ") === words(rawB).join(" ")) return { result: "format", words: [] };
      return { result: "unsupported", words: [] };
    }

    var allA = words(rawA), allB = words(rawB);
    var listA = withoutTitles(allA), listB = withoutTitles(allB);
    if (sA !== sB) return crossScript(listA, listB, sA === "deva");

    if (allA.join(" ") === allB.join(" ")) return { result: "format", words: [] };
    if (listA.join(" ") === listB.join(" ")) return { result: "title", words: [] };
    if (listA.join("") === listB.join("")) return { result: "spacing", words: [] };
    if (listA.slice().sort().join(" ") === listB.slice().sort().join(" ")) return { result: "order", words: [] };

    // Pair off identical words, then explain what is left over.
    var restA = listA.slice(), restB = listB.slice();
    listA.forEach(function (w) {
      var j = restB.indexOf(w);
      if (j !== -1) {
        restB.splice(j, 1);
        restA.splice(restA.indexOf(w), 1);
      }
    });

    var initials = [], spelling = [];
    restA.slice().forEach(function (w) {
      var j = restB.findIndex(function (x) {
        return (w.length === 1 && x.charAt(0) === w) || (x.length === 1 && w.charAt(0) === x);
      });
      if (j !== -1) {
        initials.push([w, restB[j]]);
        restB.splice(j, 1);
        restA.splice(restA.indexOf(w), 1);
      }
    });
    restA.slice().forEach(function (w) {
      var j = restB.findIndex(function (x) {
        var limit = Math.max(w.length, x.length) > 5 ? 2 : 1;
        return Math.min(w.length, x.length) > 2 && (distance(w, x) <= limit || sound(w) === sound(x));
      });
      if (j !== -1) {
        spelling.push([w, restB[j]]);
        restB.splice(j, 1);
        restA.splice(restA.indexOf(w), 1);
      }
    });

    var shared = listA.length - restA.length;
    if (restA.length && restB.length) return { result: "different", words: [[restA.join(" "), restB.join(" ")]] };
    if ((restA.length || restB.length) && !shared) return { result: "different", words: [] };
    if (spelling.length) return { result: "spelling", words: spelling };
    if (restA.length || restB.length) return { result: "missing", words: [[restA.join(" "), restB.join(" ")]] };
    if (initials.length) return { result: "initial", words: initials };
    return { result: "different", words: [] };
  }

  var api = { compareNames: compareNames };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.NameCheck = api;
})(typeof window !== "undefined" ? window : this);
