// QR code rendering for the Kagaz handoff.
// Wraps the vendored encoder in web/vendor/qrcode-generator.js (MIT, Kazuhiko Arase).
// Exposes window.makeQrSvg(text) -> SVGSVGElement built with createElementNS.
// Error correction level M, byte mode, versions 1 to 10. No network, no inline styles.
(function () {
  'use strict';

  var MAX_VERSION = 10;
  // Byte-mode capacity at ECC level M, indexed by version (ISO/IEC 18004).
  var BYTE_CAPACITY_M = [0, 14, 26, 42, 62, 84, 106, 122, 152, 180, 213];
  var QUIET_ZONE = 4;
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var BLACK = '#000000';
  var WHITE = '#ffffff';

  function encode(text) {
    if (typeof qrcode !== 'function') {
      throw new Error('QR encoder missing: load web/vendor/qrcode-generator.js first');
    }
    if (typeof text !== 'string' || text.length === 0) {
      throw new Error('QR text must be a non-empty string');
    }
    if (/[^\x20-\x7E]/.test(text)) {
      throw new Error('QR text must be printable ASCII (percent-encode it first)');
    }
    var capacity = BYTE_CAPACITY_M[MAX_VERSION];
    if (text.length > capacity) {
      throw new Error(
        'QR text is ' + text.length + ' bytes; capacity at version ' + MAX_VERSION +
        ' with ECC level M is ' + capacity + ' bytes'
      );
    }
    var qr = qrcode(0, 'M');
    qr.addData(text, 'Byte');
    qr.make();
    var moduleCount = qr.getModuleCount();
    var version = (moduleCount - 17) / 4;
    if (version < 1 || version > MAX_VERSION) {
      throw new Error('QR version ' + version + ' is outside the supported range 1 to ' + MAX_VERSION);
    }
    return { qr: qr, version: version, moduleCount: moduleCount };
  }

  function makeRect(x, y, width, height, fill) {
    var rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', String(x));
    rect.setAttribute('y', String(y));
    rect.setAttribute('width', String(width));
    rect.setAttribute('height', String(height));
    rect.setAttribute('fill', fill);
    return rect;
  }

  function makeQrSvg(text) {
    var encoded = encode(text);
    var qr = encoded.qr;
    var n = encoded.moduleCount;
    var size = n + 2 * QUIET_ZONE;

    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + size + ' ' + size);
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('shape-rendering', 'crispEdges');
    svg.setAttribute('role', 'img');
    svg.setAttribute('data-qr-version', String(encoded.version));

    // White background covers the quiet zone and every light module.
    svg.appendChild(makeRect(0, 0, size, size, WHITE));

    // One rect per horizontal run of dark modules keeps the markup small.
    for (var row = 0; row < n; row++) {
      var col = 0;
      while (col < n) {
        if (!qr.isDark(row, col)) {
          col++;
          continue;
        }
        var start = col;
        while (col < n && qr.isDark(row, col)) {
          col++;
        }
        svg.appendChild(makeRect(start + QUIET_ZONE, row + QUIET_ZONE, col - start, 1, BLACK));
      }
    }
    return svg;
  }

  window.makeQrSvg = makeQrSvg;
})();
