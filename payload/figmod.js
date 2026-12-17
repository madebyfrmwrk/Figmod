/* Figmod payload runtime — injected into the figma.com page by the proxy.
 *
 * Runs inside the real Figma renderer, before Figma's own scripts. It:
 *   1. keeps hold of the canvas renderer's colour bindings as Figma sets them up,
 *   2. applies the theme, accent and toolbar from the settings the proxy inlined, then follows
 *      the settings file by polling the proxy,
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

  // ---- toolbar tools -----------------------------------------------------------------------
  // A tool of one of the groups in Figma's toolbar can have a button of its own there
  // (payload/figmod-tools.js lists them): a tool from a group's menu, or the group's first tool
  // when the group is to be shown without its menu. Figma's own button for a group shows
  // whichever of its tools was used last, so without the menu it would be a button that changes;
  // ours is one tool and stays it.
  //
  // The button is ours; what it does is Figma's. A group's component holds the tools it offers
  // here and the function its menu calls to activate one, and the button finds its tool there
  // and calls that. A tool the group does not offer gets no button, and a group whose tool got
  // none keeps Figma's own, so a button can never activate another tool or leave one out.
  var TOOLS = window.__figmodTools || {};
  try { delete window.__figmodTools; } catch (e) {}
  var toolWatch = null, toolSync = 0;

  // The group's props, from React's record on its chevron's element.
  function toolGroup(id) {
    var el = document.querySelector('[data-testid="' + id + '-chevron"]');
    if (!el) return null;
    var key = Object.keys(el).filter(function (k) { return k.indexOf('__reactFiber$') === 0; })[0];
    for (var fiber = key && el[key], up = 0; fiber && up < 40; fiber = fiber.return, up++) {
      var props = fiber.memoizedProps;
      if (props && Array.isArray(props.items) && typeof props.onActivateTool === 'function') return props;
    }
    return null;
  }

  function toolItem(tool) {
    var group = toolGroup(tool.group);
    for (var i = 0; group && i < group.items.length; i++) {
      if (group.items[i] && group.items[i].recordingKey === tool.key) return { group: group, item: group.items[i] };
    }
    return null;
  }

  // Where each mode's tools are laid out, one row a mode. Move is not in them: Figma keeps it
  // in a row of its own, before whichever of these is showing.
  function toolRows() {
    var rows = [], all = document.querySelectorAll('[data-testid="toolbelt-left-side-row"]');
    for (var i = 0; i < all.length; i++) {
      var theme = all[i].firstElementChild, tools = theme && theme.firstElementChild;
      if (tools && !all[i].closest('[data-testid="toolbelt-pinned-selection-tools"]')) {
        rows.push({ tools: tools, devMode: theme.getAttribute('data-editor-theme') === 'dev-handoff' });
      }
    }
    return rows;
  }

  function toolButton(id, tool) {
    var button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('data-figmod-tool', id);
    // Figma's own tooltips are for any element that asks for one this way.
    button.setAttribute('data-tooltip-type', 'text');
    button.setAttribute('data-tooltip-show-above', 'true');
    button.innerHTML = tool.icon;
    button.addEventListener('click', function () {
      var found = toolItem(tool);
      if (found) found.group.onActivateTool(found.item.toolId);
    });
    return button;
  }

  // Only what differs is written: every write is seen by the watch below, which runs this again.
  function setAttr(el, name, value) {
    if (value === null) { if (el.hasAttribute(name)) el.removeAttribute(name); }
    else if (el.getAttribute(name) !== value) el.setAttribute(name, value);
  }

  // Give each tool that is to have a button one, in its place among Figma's own items (the
  // stylesheet orders those by the same numbers) in every mode's row, take away the buttons of
  // the others, and mark the buttons whose tool is the current one. Dev Mode's row gets Move
  // alone, the one tool of these it has. The groups that got a button for their first tool are
  // named on <html>, where the stylesheet stops displaying Figma's own.
  function syncTools() {
    toolSync = 0;
    var shown = settings.toolbar || [], menuless = settings.toolbarWithoutMenus || [];
    var rows = toolRows(), kept = [], plain = [], current = null;
    try { current = bindings && bindings.InteractionCpp.getCurrentTool(); } catch (e) {}
    shown.forEach(function (id, at) {
      var tool = TOOLS[id];
      if (!tool || !rows.length || (tool.first && menuless.indexOf(id) < 0)) return;
      var found = toolItem(tool);
      if (!found) return;
      var name = found.item.text || tool.name;
      rows.forEach(function (row) {
        if (row.devMode && id !== 'move') return;
        var button = row.tools.querySelector('[data-figmod-tool="' + id + '"]') || row.tools.appendChild(toolButton(id, tool));
        setAttr(button, 'aria-label', name);
        setAttr(button, 'data-tooltip', name);
        setAttr(button, 'data-tooltip-shortcut', found.item.shortcutText || null);
        setAttr(button, 'aria-pressed', String(current === found.item.toolId));
        if (button.style.order !== String(at + 1)) button.style.order = String(at + 1);
        kept.push(button);
      });
      if (tool.first) plain.push(id);
    });
    var buttons = document.querySelectorAll('[data-figmod-tool]');
    for (var i = 0; i < buttons.length; i++) if (kept.indexOf(buttons[i]) < 0) buttons[i].remove();
    setAttr(document.documentElement, 'data-figmod-toolbar-plain', plain.length ? plain.join(' ') : null);
    watchTools(shown.some(function (id) { return TOOLS[id] && (!TOOLS[id].first || menuless.indexOf(id) >= 0); }));
  }

  // Figma builds the toolbar again for another file or another mode, and changes the current
  // tool, without saying so. While a tool is to have a button, the page is watched for both.
  function watchTools(on) {
    if (on === !!toolWatch) return;
    if (!on) { toolWatch.disconnect(); toolWatch = null; return; }
    toolWatch = new MutationObserver(function () {
      if (!toolSync) toolSync = requestAnimationFrame(syncTools);
    });
    toolWatch.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });
  }

  // ---- settings ----------------------------------------------------------------------------
  // Applied by window.__figmodApply (payload/figmod-apply.js, inlined ahead of this script).
  var apply = window.__figmodApply;

  var settings = CONFIG.settings || {};
  apply(settings);
  syncTools();
  setInterval(function () {
    fetch(base + '/__figmod/settings').then(function (r) { return r.json(); }).then(function (s) {
      if (JSON.stringify(s) === JSON.stringify(settings)) return;
      settings = s;
      apply(settings);
      syncTools();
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
