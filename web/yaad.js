/* Yaad Dilaiye: calendar reminder files (RFC 5545) for scheme windows.
 * Pure client side. Nothing stored, no network call.
 *
 * window.buildIcs(opts) -> Blob (text/calendar)
 *   opts: {
 *     summary      : string (required)
 *     start        : Date or ISO string (UTC, required)
 *     end          : Date or ISO string (UTC, required, after start)
 *     description  : string (optional)
 *     url          : string (optional, https only)
 *     alarms       : array of days before start, default [7, 1]
 *   }
 *
 * window.reminderButton(container, scheme)
 *   Shows a download button for scheme.window_open and/or scheme.window_close
 *   (YYYY-MM-DD) when present and valid. Otherwise shows the pending text.
 */
(function () {
  "use strict";

  var PENDING = "तारीख की पुष्टि बाकी है";
  var PENDING_EN = "Date not yet confirmed";
  var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

  function pad(n, w) {
    var s = String(n);
    while (s.length < w) s = "0" + s;
    return s;
  }

  function icsUtc(d) {
    return pad(d.getUTCFullYear(), 4) + pad(d.getUTCMonth() + 1, 2) + pad(d.getUTCDate(), 2) +
      "T" + pad(d.getUTCHours(), 2) + pad(d.getUTCMinutes(), 2) + pad(d.getUTCSeconds(), 2) + "Z";
  }

  function escapeText(s) {
    return String(s)
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      .replace(/\r\n|\r|\n/g, "\\n");
  }

  // Fold a content line at 75 octets (UTF-8), never splitting a character.
  function fold(line) {
    var out = [];
    var cur = "";
    var curBytes = 0;
    var limit = 75;
    var chars = Array.from(line);
    for (var i = 0; i < chars.length; i++) {
      var ch = chars[i];
      var b = new TextEncoder().encode(ch).length;
      if (curBytes + b > limit) {
        out.push(cur);
        cur = " " + ch;
        curBytes = 1 + b;
        limit = 75;
      } else {
        cur += ch;
        curBytes += b;
      }
    }
    out.push(cur);
    return out.join("\r\n");
  }

  function randomUid() {
    var rnd;
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      rnd = window.crypto.randomUUID();
    } else {
      rnd = "";
      for (var i = 0; i < 4; i++) {
        rnd += Math.floor(Math.random() * 0x100000000).toString(16);
      }
    }
    return rnd + "@sarkari-saathi";
  }

  function toDate(v) {
    var d = v instanceof Date ? v : new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }

  window.buildIcs = function (opts) {
    if (!opts || typeof opts !== "object") throw new Error("buildIcs: opts required");
    var start = toDate(opts.start);
    var end = toDate(opts.end);
    if (!start || !end || end <= start) throw new Error("buildIcs: invalid dates");
    var summary = String(opts.summary || "").trim();
    if (!summary) throw new Error("buildIcs: summary required");
    var alarms = Array.isArray(opts.alarms) ? opts.alarms : [7, 1];

    var lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Sarkari Saathi//Yaad Dilaiye//HI",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      "UID:" + randomUid(),
      "DTSTAMP:" + icsUtc(new Date()),
      "DTSTART:" + icsUtc(start),
      "DTEND:" + icsUtc(end),
      "SUMMARY:" + escapeText(summary)
    ];
    if (opts.description) {
      lines.push("DESCRIPTION:" + escapeText(opts.description));
    }
    if (opts.url && /^https:\/\//.test(opts.url)) {
      lines.push("URL:" + escapeText(opts.url));
    }
    alarms.forEach(function (days) {
      if (typeof days !== "number" || days < 0 || days > 365) return;
      lines.push("BEGIN:VALARM");
      lines.push("ACTION:DISPLAY");
      lines.push("DESCRIPTION:" + escapeText(summary));
      lines.push("TRIGGER:-P" + Math.floor(days) + "D");
      lines.push("END:VALARM");
    });
    lines.push("END:VEVENT");
    lines.push("END:VCALENDAR");

    var text = lines.map(fold).join("\r\n") + "\r\n";
    return new Blob([text], { type: "text/calendar;charset=utf-8" });
  };

  function parseDate(s) {
    if (typeof s !== "string") return null;
    var m = DATE_RE.exec(s);
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    var dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return dt;
  }

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  window.reminderButton = function (container, scheme) {
    if (!container) return;
    container.textContent = "";
    var name = scheme && (scheme.name_hi || scheme.name_en || scheme.id) || "योजना";
    var nameEn = scheme && (scheme.name_en || scheme.name_hi || scheme.id) || "Scheme";
    var slug = scheme && typeof scheme.id === "string" && /^[a-z0-9-]{1,64}$/.test(scheme.id) ? scheme.id : "scheme";
    var entries = [
      { key: "window_open", label: "आवेदन शुरू होने की याद दिलाएँ", labelEn: "Remind me when applications open",
        text: "आवेदन शुरू होने की तिथि", textEn: "applications open", suffix: "open" },
      { key: "window_close", label: "आवेदन बंद होने की याद दिलाएँ", labelEn: "Remind me before applications close",
        text: "आवेदन की अंतिम तिथि", textEn: "last date to apply", suffix: "close" }
    ];
    var shown = 0;

    entries.forEach(function (e) {
      var dt = parseDate(scheme && scheme[e.key]);
      if (!dt) return;
      shown++;
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "yaad-btn";
      window.biText(btn, e.label, e.labelEn);
      window.biAria(btn, e.label + ": " + name, e.labelEn + ": " + nameEn);
      btn.addEventListener("click", function () {
        var end = new Date(dt.getTime() + 24 * 60 * 60 * 1000);
        var blob = window.buildIcs({
          summary: window.trText(window.L(name + ": " + e.text, nameEn + ": " + e.textEn)),
          start: dt,
          end: end,
          description: window.trText(window.L("तारीख का स्रोत: ", "Source of the date: ")).trim() + " " + (scheme.source_url || ""),
          url: scheme.source_url,
          alarms: [7, 1]
        });
        downloadBlob(blob, "sarkari-saathi-" + slug + "-" + e.suffix + ".ics");
      });
      container.appendChild(btn);
    });

    if (!shown) {
      var p = document.createElement("p");
      p.className = "yaad-pending";
      window.biText(p, PENDING, PENDING_EN);
      container.appendChild(p);
    }
  };
})();
