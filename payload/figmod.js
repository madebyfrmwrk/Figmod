/* Figmod payload runtime — injected into the figma.com page by the proxy.
 *
 * Runs inside the real Figma renderer, before Figma's own scripts. It:
 *   1. keeps hold of the canvas renderer's colour bindings as Figma sets them up,
 *   2. applies the theme and accent from the settings the proxy inlined, then follows the
 *      settings file by polling the proxy,
 *   3. pings the proxy (so we can confirm execution), and
 *   4. mounts the Figmod button beside Figma's help button (switches Figmod off and on).
 */
(function () {
  'use strict';
  if (window.__figmodRan) return;
  window.__figmodRan = true;
  // Top-level pages only: the frames Figma embeds (its plugin sandboxes) have no interface to theme.
  if (window.top !== window) return;
  var CONFIG = window.__FIGMOD__ || {};
  var PORT = CONFIG.port || 8899;
  var base = 'http://127.0.0.1:' + PORT;

  // ---- canvas bridge -----------------------------------------------------------------------
  // The canvas (C++/WASM) does not read CSS. Figma copies its colour tokens from <body>'s computed
  // style into the renderer when a file opens and when its own theme changes, so what the
  // stylesheet says at load reaches the canvas by itself, and a change made later needs that copy
  // made again. Figma's Emscripten glue hands the C++ binding objects to the app through
  // window.tsapi_init(bindings); this watches that call and keeps the bindings. In a page with no
  // editor it is never made.
  var bindings = null;
  try {
    var realInit = window.tsapi_init;
    Object.defineProperty(window, 'tsapi_init', {
      configurable: true, enumerable: true, // Figma deletes it afterwards
      get: function () {
        if (typeof realInit !== 'function') return realInit;
        return function (b) {
          if (b && b.ColorStateTsApi) bindings = b;
          return realInit.apply(this, arguments);
        };
      },
      set: function (fn) { realInit = fn; }
    });
  } catch (e) {}

  // token key -> CSS custom property, as Figma maps it
  function cssVar(key) {
    if (key.indexOf('fs') === 0) return '--color-' + key;
    return '--' + ('color' + key.charAt(0).toUpperCase() + key.slice(1))
      .replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()
      .replace('desktop-backgrounded', 'desktopBackgrounded')
      .replace('desktop-foreground', 'desktopForeground')
      .replace('desktop-fullscreen', 'desktopFullscreen');
  }

  // hex colour -> the renderer's packed ABGR; undefined for anything else
  function toABGR(str) {
    var m = /^#([0-9a-f]{3,8})$/i.exec(str.trim());
    if (!m) return undefined;
    var h = m[1];
    if (h.length === 3 || h.length === 4) h = h.replace(/./g, '$&$&');
    if (h.length !== 6 && h.length !== 8) return undefined;
    var a = h.length === 8 ? parseInt(h.slice(6, 8), 16) : 255;
    return ((a << 24) | (parseInt(h.slice(4, 6), 16) << 16) | (parseInt(h.slice(2, 4), 16) << 8) | parseInt(h.slice(0, 2), 16)) >>> 0;
  }

  // Make Figma's copy again and ask for a repaint. Does nothing until Figma has made its own
  // first copy, which reads the same CSS.
  function resync() {
    try {
      if (!bindings) return;
      var state = bindings.ColorStateTsApi.colorTokensState();
      if (!state.hasRunTokenSync.getCopy()) return;
      var current = state.currentTokens.getCopy(), style = getComputedStyle(document.body), next = {}, changed = false;
      for (var key in current) {
        var v = toABGR(style.getPropertyValue(cssVar(key)));
        next[key] = v === undefined ? current[key] : v;
        if (next[key] !== (current[key] >>> 0)) changed = true;
      }
      if (changed) state.currentTokens.set(next);
      bindings.InteractionCpp.invalidateViewport();
    } catch (e) {}
  }

  // ---- settings ----------------------------------------------------------------------------
  // Applied by window.__figmodApply (payload/figmod-apply.js, inlined ahead of this script).
  var apply = window.__figmodApply;

  var settings = CONFIG.settings || {};
  apply(settings);
  setInterval(function () {
    fetch(base + '/__figmod/settings').then(function (r) { return r.json(); }).then(function (s) {
      if (s.theme === settings.theme && s.themeColor === settings.themeColor && s.accent === settings.accent) return;
      settings = s;
      apply(settings);
      resync();
    }).catch(function () {});
  }, 1000);

  try { fetch(base + '/__figmod/alive').catch(function () {}); } catch (e) {}

  // ---- Figmod button -----------------------------------------------------------------------
  var GLYPH = '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" fill="none" viewBox="0 0 5 5"><path fill="#09ce82" d="M.004 3.058a.79.79 0 0 1 1.58 0v.436a.79.79 0 1 1-1.58 0z"/><path fill="#ff7362" d="M3.365 0a.79.79 0 0 1 0 1.579h-.671l-.054-.06L1.348.228A.8.8 0 0 0 .868 0z"/><path fill="#a25aff" d="M2.694 1.579a.79.79 0 0 1-1.17 1.057L.288 1.4c.136.112.31.179.5.179z"/><path fill="#f54e1d" d="M.868 0a.8.8 0 0 1 .48.227L2.64 1.52q.029.028.054.059H.788a.8.8 0 0 1-.5-.179L.23 1.344A.79.79 0 0 1 .055.496.79.79 0 0 1 .788 0z"/></svg>';

  // The bottom-right-most small, visible, roundish control = Figma's help button.
  function findHelp() {
    var W = innerWidth, H = innerHeight, best = null, bestScore = -1;
    var cands = document.querySelectorAll('button, [role="button"], a');
    for (var i = 0; i < cands.length; i++) {
      var b = cands[i];
      if (b.id === 'figmod-btn') continue;
      var r = b.getBoundingClientRect();
      if (r.width < 22 || r.width > 52 || r.height < 22 || r.height > 52) continue; // small control
      if (!(r.bottom > 0 && r.right > 0 && r.top < H && r.left < W)) continue;        // on-screen
      if (r.bottom < H - 150 || r.right < W - 180) continue;                          // bottom-right corner
      var score = r.right + r.bottom;
      if (score > bestScore) { bestScore = score; best = b; }
    }
    return best;
  }

  function toggleTheme(e) {
    e.preventDefault(); e.stopPropagation();
    var h = document.documentElement;
    if (h.hasAttribute('data-figmod-off')) h.removeAttribute('data-figmod-off');
    else h.setAttribute('data-figmod-off', '');
    resync();
  }

  function ensureButton() {
    var btn = document.getElementById('figmod-btn');
    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'figmod-btn';
      btn.type = 'button';
      btn.title = 'Figmod — toggle theme';
      btn.setAttribute('aria-label', 'Figmod');
      btn.innerHTML = '<span class="figmod-glyph">' + GLYPH + '</span>';
      btn.addEventListener('click', toggleTheme);
      (document.body || document.documentElement).appendChild(btn);
    }
    var help = findHelp();
    if (help) {
      var r = help.getBoundingClientRect();
      var size = Math.round(r.height);
      btn.style.width = size + 'px';
      btn.style.height = size + 'px';
      btn.style.top = Math.round(r.top) + 'px';
      btn.style.right = ''; btn.style.bottom = '';
      var rightEdge = Math.round(r.right) + 8;
      // place to the right of help; if there's no room, place to its left
      btn.style.left = (rightEdge + size > innerWidth - 2 ? Math.round(r.left) - 8 - size : rightEdge) + 'px';
    } else {
      btn.style.width = '36px'; btn.style.height = '36px';
      btn.style.left = ''; btn.style.top = '';
      btn.style.right = '12px'; btn.style.bottom = '12px';
    }
  }
  setInterval(ensureButton, 1500);
  if (document.body) ensureButton();
  else document.addEventListener('DOMContentLoaded', ensureButton);
})();
