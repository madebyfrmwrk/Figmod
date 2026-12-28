/* Figmod settings applier — shared by the figma.com payload (payload/figmod.js) and the
 * desktop shell's page (the tab strip), which the proxy reaches over Figma's debugging pipe.
 *
 * Defines window.__figmodApply(settings): sets what payload/figmod.css is gated on.
 */
window.__figmodApply = (function () {
  'use strict';

  // ---- accent ------------------------------------------------------------------------------
  // The accent's ramps are worked out here and not in the stylesheet because Figma copies its
  // colour tokens into the canvas renderer (see payload/figmod.js), and every value that copy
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

  // '#rrggbb' -> { vars: the 39 --figmod-* variables the stylesheet reads, onAccent: 'white' | 'black' },
  // or null when the input is not a hex colour.
  function figmodAccent(input) {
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
      vars['--figmod-d-blue-' + s] = tint(DARK_TINTS[s]);
      vars['--figmod-l-blue-' + s] = tint(LIGHT_TINTS[s]);
    });
    vars['--figmod-d-blue-500'] = accent;
    vars['--figmod-l-blue-500'] = accent;
    [600, 700, 800, 900, 1000].forEach(function (s) {
      var d = DARK_SHADES[s];
      var L = l + d[0];
      if (d[3] !== null) L = Math.min(L, d[3]);
      vars['--figmod-d-blue-' + s] = toHex(to8(oklchToLinear(L, c * d[1], h + d[2] * w)));

      // light: the same move, brought into sRGB, then dimmed in linear light (one factor for
      // all three channels) until its luminance is no higher than that of Figma's stop
      var g = LIGHT_SHADES[s];
      var raw = shifted(g).map(clamp01);
      var k = Math.min(1, g[3] / Math.max(luminance(raw), 0.0001));
      vars['--figmod-l-blue-' + s] = toHex(to8([raw[0] * k, raw[1] * k, raw[2] * k]));
    });
    // light mode only: hover and pressed fills of accent-filled controls (the undimmed 600 and 700)
    vars['--figmod-l-hover'] = toHex(to8(shifted(LIGHT_SHADES[600])));
    vars['--figmod-l-pressed'] = toHex(to8(shifted(LIGHT_SHADES[700])));

    Object.keys(PALE).forEach(function (s) {
      var p = PALE[s];
      vars['--figmod-pale-blue-' + s] = toHex(to8(oklchToLinear(p[0], Math.min(c * p[1], p[2]), h + p[3] * w)));
    });

    // translucent blues Figma writes as literals: the accent at 40% and 20%, stop 400 at 60% and 30%
    vars['--figmod-accent-a40'] = accent + '66';
    vars['--figmod-accent-a20'] = accent + '33';
    vars['--figmod-d-blue-400-a60'] = vars['--figmod-d-blue-400'] + '99';
    vars['--figmod-d-blue-400-a30'] = vars['--figmod-d-blue-400'] + '4d';
    vars['--figmod-l-blue-400-a60'] = vars['--figmod-l-blue-400'] + '99';
    vars['--figmod-l-blue-400-a30'] = vars['--figmod-l-blue-400'] + '4d';

    return { vars: vars, onAccent: luminance(a) < ON_ACCENT_THRESHOLD ? 'white' : 'black' };
  }

  // ---- custom theme ------------------------------------------------------------------------
  // The neutrals a custom colour stands for, worked out here for the reason the accent's ramps
  // are: they reach the canvas renderer, so they have to be hex. The colour takes the place of
  // the panel, and the other stops keep the distance in CIE L* that Figma's own have from it,
  // with the colour's hue and chroma. That is the move the Darker and OLED themes make.

  // Figma's grey ramp (126.13.5)
  var GREY = {
    100: '#f5f5f5', 200: '#e6e6e6', 300: '#d9d9d9', 400: '#b3b3b3', 500: '#757575',
    600: '#444444', 700: '#383838', 800: '#2c2c2c', 900: '#1e1e1e', 1000: '#111111'
  };
  // The panels of the two named themes, whose greys the stylesheet has written out: each is
  // the custom theme for this colour.
  var PANELS = { darker: '#1b1b1b', oled: '#000000' };
  // CIE L* of a WCAG luminance
  function lstar(y) { return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : y * 24389 / 27; }
  function greyLstar(stop) { return lstar(lin(parseHex(GREY[stop])[0] / 255)); }

  // Figma's text, icons and outlines are white or black at some alpha: the alpha, out of 255,
  // of each stop of its two translucent ramps.
  var WHITE_ALPHA = { 100: 0x0d, 200: 0x1a, 300: 0x33, 400: 0x66, 500: 0xb2, 600: 0xcc, 700: 0xd9, 800: 0xe5, 900: 0xf2 };
  var BLACK_ALPHA = { 100: 0x0d, 200: 0x1a, 300: 0x33, 400: 0x4d, 500: 0x80, 600: 0xcc, 700: 0xd9, 800: 0xe5, 900: 0xf2 };

  // WCAG contrast of two 8-bit sRGB colours
  function contrast(a, b) {
    function y(c) { return luminance([lin(c[0] / 255), lin(c[1] / 255), lin(c[2] / 255)]); }
    var ya = y(a), yb = y(b);
    return (Math.max(ya, yb) + 0.05) / (Math.min(ya, yb) + 0.05);
  }
  // white (255) or black (0) at an alpha over a colour, as the browser blends them
  function over(ink, alpha, rgb) {
    return rgb.map(function (ch) { return ink * alpha + ch * (1 - alpha); });
  }

  // Black text on the colour has the higher contrast from this WCAG luminance up, white below.
  var LIGHT_SURFACE = Math.sqrt(1.05 * 0.05) - 0.05;
  // An unfocused window's tab strip is this much darker than the panel in stock Figma.
  var STRIP_OFFSET = -4.2;

  // '#rrggbb' -> { vars: the --figmod-* variables the stylesheet reads, surface: 'dark' | 'light',
  // floor: whether the colour is next to black, menu: the colour the theme's menus are to
  // have where that is not the grey its own ramp has for them, or null }, or null when the
  // input is not a hex colour.
  // A dark colour stands where the stop named does in Figma's greys: the panel's, grey-800,
  // unless another is named.
  function figmodTheme(input, stop) {
    var rgb = parseHex(input);
    if (!rgb) return null;
    stop = stop || 800;
    var c = [lin(rgb[0] / 255), lin(rgb[1] / 255), lin(rgb[2] / 255)];
    var lch = linearToOklch(c[0], c[1], c[2]);
    var y = luminance(c), l = lstar(y);
    var color = toHex(rgb);
    var vars = {};

    // the colour's hue and chroma at a CIE lightness: OKLCH's own lightness is searched for it
    function at(target) {
      var lo = 0, hi = 1;
      for (var i = 0; i < 24; i++) {
        var mid = (lo + hi) / 2;
        if (lstar(luminance(oklchToLinear(mid, lch[1], lch[2]).map(clamp01))) < target) lo = mid; else hi = mid;
      }
      return toHex(to8(oklchToLinear(hi, lch[1], lch[2])));
    }

    // The translucent ramp that draws on the colour, each stop at the alpha that stands out
    // from the colour as much as Figma's stands out from its own surface, and never at less
    // than Figma's. A colour in the middle leaves less room than white or the stock panel do.
    function overlays(prefix, ink, alphas, reference) {
      Object.keys(alphas).forEach(function (s) {
        var lo = alphas[s] / 255, hi = 1;
        var want = contrast(over(ink, lo, reference), reference);
        if (contrast(over(ink, lo, rgb), rgb) >= want) hi = lo;
        else for (var i = 0; i < 16; i++) {
          var mid = (lo + hi) / 2;
          if (contrast(over(ink, mid, rgb), rgb) < want) lo = mid; else hi = mid;
        }
        vars[prefix + s] = (ink ? '#ffffff' : '#000000') + hex2(Math.round(hi * 255));
      });
    }

    if (y >= LIGHT_SURFACE) {
      // the colour stands where white does in light mode
      overlays('--figmod-l-black-', 0, BLACK_ALPHA, [255, 255, 255]);
      [100, 200, 300, 400, 500].forEach(function (s) {
        vars['--figmod-l-grey-' + s] = at(Math.max(0, l + greyLstar(s) - 100));
      });
      vars['--figmod-l-surface'] = color;
      vars['--figmod-l-surface-a60'] = color + '99';
      // Figma's menus are dark under light panels too, on its own grey. It is named because
      // the light values this theme gives every dark scope reach the scope inside a menu,
      // and a menu whose colour is named has that scope set for it.
      return { vars: vars, surface: 'light', floor: false, menu: GREY[900] };
    }

    overlays('--figmod-white-', 255, WHITE_ALPHA, parseHex(GREY[stop]));
    var own = greyLstar(stop);
    [600, 700, 800, 900, 1000].forEach(function (s) {
      vars['--figmod-grey-' + s] = s === stop ? color : at(Math.max(0, l + greyLstar(s) - own));
    });
    vars['--figmod-strip'] = at(Math.max(0, l + STRIP_OFFSET));
    // A menu is a stop below the panel, which under a panel darker than Figma's own is
    // darker than any menu of Figma's, and next to black under Darker: #0b0b0b, over a
    // canvas that stays #1e1e1e. So under such a panel the menus keep the lightness Figma's
    // have, until that is less than half a stop below the panel, and are then half a stop
    // below it: of the panel's own colour they had no edge against it.
    var kept = at(Math.max(0, Math.min(greyLstar(900), l - (greyLstar(800) - greyLstar(900)) / 2)));
    var menu = stop === 800 && l < greyLstar(800) && kept !== vars['--figmod-grey-900'] ? kept : null;
    return { vars: vars, surface: 'dark', floor: l + greyLstar(900) - own <= 0, menu: menu };
  }

  // ---- menus -------------------------------------------------------------------------------
  // A colour for Figma's menus that is not the grey a stop below the panels, the user's own or
  // the one a theme has for them, is worked out as the custom theme's is, with the colour
  // where grey-900 stands, which is a menu's ground. Its variables are the theme's under
  // names of the menu's own, --figmod-menu-*.
  function figmodMenu(input) {
    var theme = figmodTheme(input, 900);
    if (!theme) return null;
    var vars = {};
    Object.keys(theme.vars).forEach(function (k) { vars[k.replace('--figmod-', '--figmod-menu-')] = theme.vars[k]; });
    return { vars: vars, surface: theme.surface };
  }

  // ---- toolbar -----------------------------------------------------------------------------
  // The editor's toolbar: which of Figma's own items it shows, the place in it of every item
  // (Figma's, which the stylesheet puts in order, and the tools payload/figmod.js gives buttons
  // of their own), and the line of text under it. The text goes into a CSS string.
  var TOOLBAR_ITEMS = ['move', 'frame', 'shape', 'pen', 'text', 'code', 'comment', 'actions', 'modes'];

  function figmodToolbar(shown, message) {
    var vars = {}, hidden = [];
    if (shown) {
      TOOLBAR_ITEMS.forEach(function (id) {
        var at = shown.indexOf(id);
        if (at < 0) hidden.push(id); else vars['--figmod-tool-' + id] = at + 1;
      });
      if (!shown.length) hidden.push('all');
    }
    if (message) vars['--figmod-toolbar-message'] = '"' + message.replace(/[\\"]/g, '\\$&') + '"';
    return { vars: vars, hidden: hidden.join(' ') };
  }

  // ---- text size ---------------------------------------------------------------------------
  // The size of Figma's body text, in px. The settings name the size it is to have, and the
  // stylesheet grows every size of text there is by the same amount.
  var TEXT_SIZE = 11;

  function figmodText(size) {
    return { vars: { '--figmod-text-scale': size / TEXT_SIZE } };
  }

  // ---- settings ----------------------------------------------------------------------------
  // The stylesheet does the work; this sets what it is gated on: attributes on <html>, and the
  // theme's, the accent's, the menus', the toolbar's and the text's variables in a <style>
  // element of our own. A plugin's stylesheet is gated the same way: on its id among the
  // plugins that are on, and on an attribute for each of its options.
  function apply(settings) {
    var html = document.documentElement;
    var theme = settings.theme === 'custom' ? figmodTheme(settings.themeColor) : null;
    var accent = settings.accent ? figmodAccent(settings.accent) : null;
    // The menus' colour is the user's own, or the one the theme has for them. A named theme
    // is the custom one for its panels' colour.
    var themed = theme || (PANELS[settings.theme] ? figmodTheme(PANELS[settings.theme]) : null);
    var menuColor = settings.menuColor || (themed && themed.menu);
    var menu = menuColor ? figmodMenu(menuColor) : null;
    var toolbar = settings.toolbar || settings.toolbarMessage
      ? figmodToolbar(settings.toolbar, settings.toolbarMessage) : null;
    var text = settings.textSize ? figmodText(settings.textSize) : null;

    // The variables first: an attribute whose variables are not there yet shows Figma's own.
    if (theme || accent || menu || toolbar || text) {
      var rules = [];
      [theme, accent, menu, toolbar, text].forEach(function (part) {
        if (part) Object.keys(part.vars).forEach(function (k) { rules.push(k + ':' + part.vars[k]); });
      });
      var vars = document.getElementById('figmod-vars');
      if (!vars) { vars = document.createElement('style'); vars.id = 'figmod-vars'; (document.head || html).appendChild(vars); }
      vars.textContent = ':root{' + rules.join(';') + '}';
    }

    function set(name, value) {
      if (value === null) html.removeAttribute(name); else html.setAttribute(name, value);
    }
    var named = settings.theme === 'darker' || settings.theme === 'oled';
    set('data-figmod-theme', theme ? 'custom' : named ? settings.theme : null);
    set('data-figmod-surface', theme && theme.surface === 'light' ? 'light' : null);
    set('data-figmod-floor', theme && theme.floor ? '' : null);
    set('data-figmod-on-accent', accent && accent.onAccent === 'black' ? 'black' : null);
    set('data-figmod-accent', accent ? '' : null);
    // Menus on the grey a stop below the panels, as Figma has them, are no attribute.
    set('data-figmod-menu', menu ? menu.surface : null);
    // The main menu's ground is a menu's grey in Figma's dark mode and the panels' in its
    // light mode. So under a light theme it takes a colour of the user's, and not the grey
    // the theme has for its menus.
    set('data-figmod-main-menu', menu && (settings.menuColor || themed.surface === 'dark') ? '' : null);
    // Figma's own corners are no attribute.
    set('data-figmod-corners', settings.cornerRadius === 'sharp' || settings.cornerRadius === 'rounded' ? settings.cornerRadius : null);
    set('data-figmod-toolbar', settings.toolbar ? '' : null);
    set('data-figmod-toolbar-hidden', toolbar && toolbar.hidden ? toolbar.hidden : null);
    var modes = settings.toolbarWithoutModes || [];
    set('data-figmod-modes-hidden', modes.length ? modes.join(' ') : null);
    // Where the toolbar is, while it has an item to be anywhere with. No attribute is the foot.
    var placed = !settings.toolbar || settings.toolbar.length > 0, position = settings.toolbarPosition || 'bottom';
    var docked = placed && settings.toolbarDocked;
    set('data-figmod-toolbar-position', placed && position !== 'bottom' ? position : null);
    set('data-figmod-toolbar-docked', docked ? '' : null);
    set('data-figmod-toolbar-spans', docked && settings.toolbarSpansEdge ? '' : null);
    set('data-figmod-toolbar-rulers', placed && settings.toolbarRespectsRulers ? '' : null);
    // The message's side of the toolbar: the one asked for where the toolbar has it (over or
    // under one that lies, left or right of one that stands), and otherwise the side that
    // faces the edge the toolbar is at.
    var stands = position === 'left' || position === 'right', side = settings.toolbarMessagePosition;
    if (!side || (side === 'left' || side === 'right') !== stands) side = position;
    set('data-figmod-toolbar-message', settings.toolbarMessage ? side : null);
    set('data-figmod-text-size', text ? '' : null);
    set('data-figmod-bold-text', settings.boldText ? '' : null);
    var ai = settings.withoutAI || [];
    set('data-figmod-ai-hidden', ai.length ? ai.join(' ') : null);
    // A switch that is on is there, and a choice or a text is its value, a text with nothing
    // in it not being there. A plugin that is off has none.
    var plugins = settings.plugins || {}, on = [];
    Object.keys(plugins).forEach(function (id) {
      var plugin = plugins[id];
      if (plugin.enabled) on.push(id);
      Object.keys(plugin.options).forEach(function (option) {
        var value = plugin.options[option];
        set('data-figmod-plugin-' + id + '-' + option, !plugin.enabled || value === false || value === '' ? null : value === true ? '' : value);
      });
    });
    set('data-figmod-plugins', on.length ? on.join(' ') : null);
  }

  // The Mac app draws the toolbar in the colours Figma will show it in, with these.
  apply.accent = figmodAccent;
  apply.theme = figmodTheme;
  apply.menu = figmodMenu;
  return apply;
})();
