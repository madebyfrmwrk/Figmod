/* Figwasp settings applier — shared by the figma.com payload (payload/figwasp.js) and the
 * desktop shell's page (the tab strip), which the proxy reaches over Figma's debugging pipe.
 *
 * Defines window.__figwaspApply(settings): sets what payload/figwasp.css is gated on.
 */
window.__figwaspApply = (function () {
  'use strict';

  // ---- accent ------------------------------------------------------------------------------
  // The accent's ramps are worked out here and not in the stylesheet because Figma copies its
  // colour tokens into the canvas renderer (see payload/figwasp.js), and every value that copy
  // can read has to be a hex colour. The numbers are Figma's own: for every stop,
  // its difference in OKLCH from stop 500 of the same ramp (the dark ramp on #0c8ce9, the light
  // one on #0d99ff, Figma 126.13.5), so Figma's blue gives Figma's ramps back byte for byte.

  // colour maths (sRGB <-> OKLCH, Björn Ottosson's matrices)
  function lin(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function gam(c) { return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; }
  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }

  function parseHex(s) {
    var m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(s == null ? '' : s).trim());
    if (!m) return null;
    var h = m[1];
    if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function hex2(n) { var s = n.toString(16); return s.length < 2 ? '0' + s : s; }
  function toHex(rgb8) { return '#' + hex2(rgb8[0]) + hex2(rgb8[1]) + hex2(rgb8[2]); }

  function linearToOklch(r, g, b) {
    var l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    var m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    var s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    var L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
    var A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
    var B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
    var h = Math.atan2(B, A) * 180 / Math.PI;
    return [L, Math.sqrt(A * A + B * B), h < 0 ? h + 360 : h];
  }
  // OKLCH -> linear sRGB, not clipped. L is held to [0, 1] and C to >= 0, as CSS does.
  function oklchToLinear(L, C, H) {
    L = clamp01(L); if (C < 0) C = 0;
    var a = C * Math.cos(H * Math.PI / 180), b = C * Math.sin(H * Math.PI / 180);
    var l = L + 0.3963377774 * a + 0.2158037573 * b;
    var m = L - 0.1055613458 * a - 0.0638541728 * b;
    var s = L - 0.0894841775 * a - 1.2914855480 * b;
    l = l * l * l; m = m * m * m; s = s * s * s;
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
    ];
  }
  // linear sRGB -> 8-bit sRGB, each channel clipped to the gamut (what Chromium does on an sRGB surface)
  function to8(linRgb) {
    return [0, 1, 2].map(function (i) { return Math.round(clamp01(gam(clamp01(linRgb[i]))) * 255); });
  }
  // WCAG 2 relative luminance of a linear sRGB colour
  function luminance(linRgb) { return 0.2126 * linRgb[0] + 0.7152 * linRgb[1] + 0.0722 * linRgb[2]; }

  // Tints (100-400): [L floor, L offset, L cap, chroma factor, chroma cap, hue offset]
  var DARK_TINTS = {
    100: [0.9505, 0.3233, 0.98, 0.1339, 0.0227, -7.14],
    200: [0.9209, 0.2937, 0.97, 0.2226, 0.0378, -9.41],
    300: [0.8580, 0.2308, 0.96, 0.4076, 0.0693, -8.21],
    400: [0.7927, 0.1655, 0.95, 0.6101, 0.1037, -7.86]
  };
  var LIGHT_TINTS = {
    100: [0.9786, 0.3087, 0.99, 0.0599, 0.0109, -5.57],
    200: [0.9593, 0.2894, 0.98, 0.1190, 0.0217, -9.80],
    300: [0.8977, 0.2279, 0.97, 0.3036, 0.0555, -9.05],
    400: [0.8106, 0.1407, 0.95, 0.5772, 0.1055, -8.29]
  };
  // Dark shades (600-1000): [L offset, chroma factor, hue offset, L cap or null]
  var DARK_SHADES = {
    600: [-0.0958, 0.9132, 3.04, null],
    700: [-0.1487, 0.8635, 5.79, null],
    800: [-0.2205, 0.7953, 11.32, 0.4068],
    900: [-0.3002, 0.4929, 12.41, 0.3271],
    1000: [-0.3865, 0.2800, 19.70, 0.2407]
  };
  // Light shades (600-1000): [L offset, chroma factor, hue offset, luminance cap]
  var LIGHT_SHADES = {
    600: [-0.0839, 1.0087, 4.41, 0.1983],
    700: [-0.1406, 0.9734, 6.89, 0.1446],
    800: [-0.2150, 1.0750, 12.05, 0.0877],
    900: [-0.3366, 0.7060, 12.11, 0.0351],
    1000: [-0.4410, 0.4077, 17.87, 0.0114]
  };
  // Pale ramp (the same in both modes): [L, chroma factor, chroma cap, hue offset]
  var PALE = {
    100: [0.9680, 0.0345, 0.0059, -9.20],
    200: [0.9380, 0.0742, 0.0126, -12.39],
    300: [0.8852, 0.0957, 0.0163, 4.89],
    400: [0.7912, 0.1801, 0.0306, 8.76],
    500: [0.5686, 0.3331, 0.0566, 14.95],
    600: [0.4994, 0.3240, 0.0551, 14.86],
    700: [0.4619, 0.3254, 0.0553, 17.01],
    800: [0.3869, 0.3020, 0.0513, 20.29],
    850: [0.3468, 0.2141, 0.0364, 20.48],
    900: [0.3026, 0.1782, 0.0303, 19.58],
    1000: [0.2081, 0.0898, 0.0153, 12.58]
  };

  // The hue offsets above are a property of Figma's blue (its tints lean to cyan, its shades and
  // its pale ramp to violet). Figma's ramps for other hues turn the other way (pale yellow -7°,
  // pale pink -10°), so the offsets apply in full only near blue and fade out by 60° away:
  // 1 within 10° of Figma's blue (hue 249.1°), 0 from 60° on.
  var BLUE_HUE = 249.1, FLAT = 10, FADE_END = 60;
  function hueWeight(h) {
    var d = Math.abs(((h - BLUE_HUE) % 360 + 540) % 360 - 180);
    if (d <= FLAT) return 1;
    if (d >= FADE_END) return 0;
    var t = (d - FLAT) / (FADE_END - FLAT);
    var c = Math.cos(t * Math.PI / 2);
    return c * c;
  }

  // Text on the accent is white while the accent's WCAG luminance is under this, black from
  // here up. Every brand fill Figma ships with white text is under it, both its yellows over.
  var ON_ACCENT_THRESHOLD = 0.36;

  // '#rrggbb' -> { vars: the 39 --figwasp-* variables the stylesheet reads, onAccent: 'white' | 'black' },
  // or null when the input is not a hex colour.
  function figwaspAccent(input) {
    var rgb = parseHex(input);
    if (!rgb) return null;
    var a = [lin(rgb[0] / 255), lin(rgb[1] / 255), lin(rgb[2] / 255)];
    var lch = linearToOklch(a[0], a[1], a[2]);
    var l = lch[0], c = lch[1], h = lch[2];
    var w = hueWeight(h);
    var accent = toHex(rgb);
    var vars = {};

    function tint(t) {
      return toHex(to8(oklchToLinear(Math.max(t[0], Math.min(l + t[1], t[2])), Math.min(c * t[3], t[4]), h + t[5] * w)));
    }
    function shifted(s) { return oklchToLinear(l + s[0], c * s[1], h + s[2] * w); }

    [100, 200, 300, 400].forEach(function (s) {
      vars['--figwasp-d-blue-' + s] = tint(DARK_TINTS[s]);
      vars['--figwasp-l-blue-' + s] = tint(LIGHT_TINTS[s]);
    });
    vars['--figwasp-d-blue-500'] = accent;
    vars['--figwasp-l-blue-500'] = accent;
    [600, 700, 800, 900, 1000].forEach(function (s) {
      var d = DARK_SHADES[s];
      var L = l + d[0];
      if (d[3] !== null) L = Math.min(L, d[3]);
      vars['--figwasp-d-blue-' + s] = toHex(to8(oklchToLinear(L, c * d[1], h + d[2] * w)));

      // light: the same move, brought into sRGB, then dimmed in linear light (one factor for
      // all three channels) until its luminance is no higher than that of Figma's stop
      var g = LIGHT_SHADES[s];
      var raw = shifted(g).map(clamp01);
      var k = Math.min(1, g[3] / Math.max(luminance(raw), 0.0001));
      vars['--figwasp-l-blue-' + s] = toHex(to8([raw[0] * k, raw[1] * k, raw[2] * k]));
    });
    // light mode only: hover and pressed fills of accent-filled controls (the undimmed 600 and 700)
    vars['--figwasp-l-hover'] = toHex(to8(shifted(LIGHT_SHADES[600])));
    vars['--figwasp-l-pressed'] = toHex(to8(shifted(LIGHT_SHADES[700])));

    Object.keys(PALE).forEach(function (s) {
      var p = PALE[s];
      vars['--figwasp-pale-blue-' + s] = toHex(to8(oklchToLinear(p[0], Math.min(c * p[1], p[2]), h + p[3] * w)));
    });

    // translucent blues Figma writes as literals: the accent at 40% and 20%, stop 400 at 60% and 30%
    vars['--figwasp-accent-a40'] = accent + '66';
    vars['--figwasp-accent-a20'] = accent + '33';
    vars['--figwasp-d-blue-400-a60'] = vars['--figwasp-d-blue-400'] + '99';
    vars['--figwasp-d-blue-400-a30'] = vars['--figwasp-d-blue-400'] + '4d';
    vars['--figwasp-l-blue-400-a60'] = vars['--figwasp-l-blue-400'] + '99';
    vars['--figwasp-l-blue-400-a30'] = vars['--figwasp-l-blue-400'] + '4d';

    return { vars: vars, onAccent: luminance(a) < ON_ACCENT_THRESHOLD ? 'white' : 'black' };
  }

  // ---- settings ----------------------------------------------------------------------------
  // The stylesheet does the work; this sets what it is gated on: attributes on <html>, and the
  // accent's variables in a <style> element of our own.
  function apply(settings) {
    var html = document.documentElement;
    if (settings.theme === 'darker' || settings.theme === 'oled') html.setAttribute('data-figwasp-theme', settings.theme);
    else html.removeAttribute('data-figwasp-theme');

    var accent = settings.accent ? figwaspAccent(settings.accent) : null;
    if (!accent) { html.removeAttribute('data-figwasp-accent'); html.removeAttribute('data-figwasp-on-accent'); return; }
    var vars = document.getElementById('figwasp-vars');
    if (!vars) { vars = document.createElement('style'); vars.id = 'figwasp-vars'; (document.head || html).appendChild(vars); }
    vars.textContent = ':root{' + Object.keys(accent.vars).map(function (k) { return k + ':' + accent.vars[k]; }).join(';') + '}';
    if (accent.onAccent === 'black') html.setAttribute('data-figwasp-on-accent', 'black');
    else html.removeAttribute('data-figwasp-on-accent');
    html.setAttribute('data-figwasp-accent', '');
  }

  return apply;
})();
