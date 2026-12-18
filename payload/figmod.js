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

  // ---- toolbar items -----------------------------------------------------------------------
  // What the toolbar shows beyond Figma's own buttons, which the stylesheet arranges: buttons
  // of ours for tools and for actions, and the dividers and spaces between them. All of it is
  // put in the rows where Figma lays out each mode's tools, at its place by `order`.
  //
  // Tools (payload/figmod-tools.js lists them). A tool of one of the toolbar's groups can have
  // a button of its own: a tool from a group's menu, or the group's first tool when the group
  // is to be shown without its menu. Figma's own button for a group shows whichever of its
  // tools was used last, so without the menu it would be a button that changes; ours is one
  // tool and stays it. The button is ours; what it does is Figma's. A group's component holds
  // the tools it offers here and the function its menu calls to activate one, and the button
  // finds its tool there and calls that. A tool the group does not offer gets no button, and a
  // group whose tool got none keeps Figma's own, so a button can never activate another tool or
  // leave one out.
  //
  // Actions (the same file). What Figma's menus and shortcuts do goes through one function of
  // its own, which takes the action's name; a button calls it. The function is found in Figma's
  // modules by what it does, since its name there is not its own, and with it the one that
  // says whether an action can be done now. Where it is not found, actions get no buttons.
  var TOOLS = window.__figmodTools || {}, ACTIONS = window.__figmodActions || {};
  try { delete window.__figmodTools; delete window.__figmodActions; } catch (e) {}
  var GAP = /^(divider|spacer)-\d+$/;
  var toolWatch = null, toolPoll = 0, toolSync = 0, figma = null, modules = null;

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

  // Figma's own buttons for single tools, where it has its tools without their menus: in a
  // view where nothing can be edited, version history for one, its toolbar is Move and the
  // Hand tool side by side and nothing else. Each is given with React's record of it, which
  // holds what a group holds for a tool: its id, its name and the function that activates it.
  function plainTools() {
    var plain = [], all = document.querySelectorAll('[data-testid="toolbelt-pinned-selection-tools"] button[data-testid$="-tool"]');
    for (var i = 0; i < all.length; i++) {
      if (all[i].closest('[role="group"]')) continue;
      var key = Object.keys(all[i]).filter(function (k) { return k.indexOf('__reactFiber$') === 0; })[0];
      for (var fiber = key && all[i][key], up = 0; fiber && up < 12; fiber = fiber.return, up++) {
        var props = fiber.memoizedProps;
        if (props && typeof props.recordingKey === 'string' && typeof props.onActivateTool === 'function' && 'toolId' in props) {
          plain.push({ el: all[i], props: props });
          break;
        }
      }
    }
    return plain;
  }

  // A tool as its group offers it, or as Figma's own button for it does where there is no
  // group: then `own` is that button. Figma names a tool there by its view and its key.
  function toolItem(tool, plain) {
    var group = toolGroup(tool.group);
    for (var i = 0; group && i < group.items.length; i++) {
      if (group.items[i] && group.items[i].recordingKey === tool.key) return { group: group, item: group.items[i] };
    }
    if (group || !tool.key) return null;
    plain = plain || plainTools();
    for (i = 0; i < plain.length; i++) {
      var props = plain[i].props;
      if (props.recordingKey.split('.').pop() === tool.key) {
        return { group: props, item: { toolId: props.toolId, text: props.tooltipText, shortcutText: props.tooltipShortcut }, own: plain[i].el };
      }
    }
    return null;
  }

  // Figma's module loader, or false where there is none. Its bundler hands the loader to a
  // chunk that asks, which an empty one does.
  function figmaModules() {
    if (modules !== null) return modules;
    modules = false;
    try { window.rspackChunk_figma_web_bundler.push([[Symbol('figmod')], {}, function (r) { modules = r; }]); } catch (e) {}
    return modules;
  }

  // Figma's dispatcher of actions and its test of whether one can be done now: { run, can },
  // or false once they have been looked for, with the editor up, and not found. The two
  // functions are in the modules that report an action nobody registered, and are told by
  // their bodies: one passes its two arguments on, the other asks the registry.
  function figmaActions() {
    if (figma !== null) return figma;
    figma = false;
    try {
      var load = figmaModules(), run = null, can = null;
      Object.keys(load.m).forEach(function (id) {
        if (String(load.m[id]).indexOf('reportUnregisteredTrigger') < 0) return;
        var exports = load(id);
        Object.keys(exports).forEach(function (name) {
          var f = exports[name], body = typeof f === 'function' ? String(f) : '';
          if (/^function \w+\((\w+),(\w+)\)\{\w+\(\1,\2\)\}$/.test(body)) run = f;
          if (/^function \w+\((\w+)\)\{return \w+\.isEnabled\(\1\)\}$/.test(body)) can = f;
        });
      });
      if (run) figma = { run: run, can: can };
    } catch (e) {}
    return figma;
  }

  // What an action's button shows as on: the value Figma keeps for it, or its opposite, or
  // that a mode is the action's.
  function actionState(action) {
    try {
      var path = action.state.split('.'), state = bindings[path[0]][path[1]]();
      if ('is' in action) return state === action.is;
      return state[path[2]].getCopy() !== !!action.inverse;
    } catch (e) { return false; }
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

  function toolButton(id, icon, press) {
    var button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('data-figmod-tool', id);
    // Figma's own tooltips are for any element that asks for one this way.
    button.setAttribute('data-tooltip-type', 'text');
    button.setAttribute('data-tooltip-show-above', 'true');
    button.innerHTML = icon;
    button.addEventListener('click', press);
    return button;
  }

  function activate(tool) {
    return function () {
      var found = toolItem(tool);
      if (found) found.group.onActivateTool(found.item.toolId);
    };
  }

  // An action takes word of where it was asked for, as Figma's own buttons give it.
  function perform(action) {
    return function () {
      var actions = figmaActions();
      if (actions && this.getAttribute('aria-disabled') !== 'true') actions.run(action.action, { source: 'toolbar' });
      if (!toolSync) toolSync = requestAnimationFrame(syncTools);
    };
  }

  // Only what differs is written: every write is seen by the watch below, which runs this again.
  function setAttr(el, name, value) {
    if (value === null) { if (el.hasAttribute(name)) el.removeAttribute(name); }
    else if (el.getAttribute(name) !== value) el.setAttribute(name, value);
  }

  function describe(button, name, shortcut, order) {
    setAttr(button, 'aria-label', name);
    setAttr(button, 'data-tooltip', name);
    setAttr(button, 'data-tooltip-shortcut', shortcut || null);
    if (button.style.order !== order) button.style.order = order;
  }

  // Give everything the settings show that is ours to make its element, in its place among
  // Figma's own items (the stylesheet orders those by the same numbers) in every mode's row,
  // and take away what is no longer shown. Dev Mode's row gets Move alone, the one thing of
  // these it has. Buttons are marked for the current tool, for what is on, and for what
  // cannot be done now. The groups that got a button for their first tool are named on
  // <html>, where the stylesheet stops displaying Figma's own.
  //
  // A group that keeps its menu shows the tool of it that was used last, and that may be one
  // with a button of its own: the same tool twice, side by side. While it is, the group's own
  // button is not displayed and a button for its first tool stands in for it, beside the
  // chevron. Figma names its button after the tool it shows (the test id), which is how the
  // tool is told.
  //
  // In a view where nothing can be edited Figma leaves out all of its toolbar but Move and the
  // Hand tool, as buttons of their own. What the settings show keeps its place there. A tool
  // Figma still offers has its button, which does what Figma's does, and Figma's own is not
  // shown beside it. Anything else of Figma's that is gone, a tool, a group or Actions, is
  // drawn where it was and cannot be used, a group with the mark of its menu.
  function syncTools() {
    toolSync = 0;
    var shown = settings.toolbar || [], menuless = settings.toolbarWithoutMenus || [];
    var rows = toolRows(), kept = [], plain = [], separate = {}, current = null, watch = false, poll = false;
    var own = plainTools(), viewing = own.length > 0, twins = [];
    try { current = bindings && bindings.InteractionCpp.getCurrentTool(); } catch (e) {}
    // An action's shortcut is the one Figma has for it now, which may be the user's or none.
    var keys = figmaShortcuts();
    function place(id, at, make, mark, everywhere) {
      rows.forEach(function (row) {
        if (row.devMode && !everywhere) return;
        var el = row.tools.querySelector(':scope > [data-figmod-tool="' + id + '"]') || row.tools.appendChild(make());
        mark(el, String(at + 1));
        kept.push(el);
      });
    }
    function stand(id, at, tool, menu) {
      place(id, at, function () { return toolButton(id, tool.icon, activate(tool)); }, function (button, order) {
        describe(button, tool.name, null, order);
        setAttr(button, 'aria-pressed', null);
        setAttr(button, 'aria-disabled', 'true');
        setAttr(button, 'data-figmod-menu', menu ? '' : null);
      });
    }
    shown.forEach(function (id, at) {
      var tool = TOOLS[id], action = ACTIONS[id];
      if (tool && tool.group && (!tool.first || menuless.indexOf(id) >= 0)) {
        watch = true;
        var found = rows.length && toolItem(tool, own);
        if (!found) {
          if (viewing) stand(id, at, tool, false);
          return;
        }
        if (found.own) twins.push(found.own);
        place(id, at, function () { return toolButton(id, tool.icon, activate(tool)); }, function (button, order) {
          describe(button, found.item.text || tool.name, found.item.shortcutText, order);
          setAttr(button, 'aria-pressed', String(current === found.item.toolId));
          setAttr(button, 'aria-disabled', null);
          setAttr(button, 'data-figmod-menu', null);
        }, id === 'move');
        if (tool.first) plain.push(id); else (separate[tool.group] = separate[tool.group] || []).push(found.item.text + '-tool');
      } else if (tool && viewing && id !== 'move' && !document.querySelector('[data-testid="' + (tool.group ? tool.group + '-chevron' : 'Actions-tool') + '"]')) {
        // One of Figma's own, a group with its menu or Actions, that this view is without.
        watch = true;
        stand(id, at, tool, !!tool.group);
      } else if (action) {
        watch = poll = true;
        var actions = rows.length && figmaActions();
        if (!actions) return;
        var on = action.state ? String(actionState(action)) : null, cannot = actions.can && !actions.can(action.action) ? 'true' : null;
        place(id, at, function () { return toolButton(id, action.icon, perform(action)); }, function (button, order) {
          describe(button, action.name, keys ? (keys.get(action.action) || [{}])[0].text : action.shortcut, order);
          setAttr(button, 'aria-pressed', on);
          setAttr(button, 'aria-disabled', cannot);
        });
      } else if (GAP.test(id)) {
        watch = true;
        place(id, at, function () {
          var gap = document.createElement('div');
          gap.setAttribute('data-figmod-tool', id);
          gap.setAttribute('data-figmod-gap', id.split('-')[0]);
          gap.setAttribute('role', 'separator');
          return gap;
        }, function (gap, order) { if (gap.style.order !== order) gap.style.order = order; });
      }
    });
    Object.keys(TOOLS).forEach(function (id) {
      var tool = TOOLS[id];
      if (!tool.first) return;
      var chevrons = document.querySelectorAll('[data-testid="' + tool.group + '-chevron"]');
      for (var i = 0; i < chevrons.length; i++) {
        var group = chevrons[i].parentElement, own = group.querySelector(':scope > button[data-testid$="-tool"]');
        var twice = !!own && (separate[tool.group] || []).indexOf(own.getAttribute('data-testid')) >= 0;
        var found = twice && toolItem(tool), standIn = group.querySelector(':scope > [data-figmod-tool]');
        if (found) {
          standIn = standIn || group.appendChild(toolButton(id, tool.icon, activate(tool)));
          describe(standIn, found.item.text || tool.name, found.item.shortcutText, '-1');
          setAttr(standIn, 'aria-pressed', 'false');
          kept.push(standIn);
        }
        setAttr(group, 'data-figmod-stand-in', found ? '' : null);
      }
    });
    var ours = document.querySelectorAll('[data-figmod-tool]');
    for (var i = 0; i < ours.length; i++) if (kept.indexOf(ours[i]) < 0) ours[i].remove();
    own.forEach(function (tool) { setAttr(tool.el, 'data-figmod-twin', twins.indexOf(tool.el) >= 0 ? '' : null); });
    setAttr(document.documentElement, 'data-figmod-toolbar-plain', plain.length ? plain.join(' ') : null);
    if (syncTooltips()) watch = true;
    watchTools(watch, poll);
  }

  // A tooltip of Figma's takes its side from attributes on what it is for, and everything in the
  // toolbar asks for it above. Figma does as asked wherever the toolbar is: over a toolbar at
  // the top the tooltip is held inside the window and covers the toolbar, and beside one that
  // stands it covers the tool above. So with the toolbar anywhere but at the foot, what is in
  // it asks for the side that faces the canvas, Figma's own elements too, which nothing else
  // decides for them: under a toolbar at the top (what Figma does when nothing is asked), and
  // beside one that stands. The bar of options is under a toolbar at the top and turns with
  // it, and is at the foot beside one that stands and does not. What was turned is marked,
  // and asks for above again once the toolbar is back at the foot. Says whether any are turned.
  var TIP_SIDES = { top: 'below', left: 'right', right: 'left' };

  function syncTooltips() {
    var html = document.documentElement, wrapper = document.querySelector('[data-testid="design-toolbelt-wrapper"]');
    var side = html.hasAttribute('data-figmod-off') ? undefined : TIP_SIDES[html.getAttribute('data-figmod-toolbar-position')];
    var within = !side || !wrapper ? null : side === 'below' ? wrapper : wrapper.querySelector(':scope > div > [role="toolbar"]');
    var turned = document.querySelectorAll('[data-figmod-tooltip]');
    for (var i = 0; i < turned.length; i++) {
      if (within && within.contains(turned[i])) continue;
      setAttr(turned[i], 'data-tooltip-show-above', 'true');
      setAttr(turned[i], 'data-tooltip-show-left', null);
      setAttr(turned[i], 'data-tooltip-show-right', null);
      turned[i].removeAttribute('data-figmod-tooltip');
    }
    var tips = within ? within.querySelectorAll('[data-tooltip-show-above], [data-figmod-tooltip]') : [];
    for (i = 0; i < tips.length; i++) {
      setAttr(tips[i], 'data-figmod-tooltip', '');
      setAttr(tips[i], 'data-tooltip-show-above', null);
      setAttr(tips[i], 'data-tooltip-show-left', side === 'left' ? 'true' : null);
      setAttr(tips[i], 'data-tooltip-show-right', side === 'right' ? 'true' : null);
    }
    return !!side;
  }

  // Figma builds the toolbar again for another file or another mode, and changes the current
  // tool, without saying so: while anything of ours is shown, or a tooltip turned, the page is
  // watched for both.
  // What is on and what can be done change with no sign in the page at all (a shortcut, the
  // selection), so while an action has a button they are looked at again a few times a second.
  function watchTools(watch, poll) {
    if (watch && !toolWatch) {
      toolWatch = new MutationObserver(function () {
        if (!toolSync) toolSync = requestAnimationFrame(syncTools);
      });
      toolWatch.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'data-testid', 'data-tooltip-show-above'] });
    } else if (!watch && toolWatch) {
      toolWatch.disconnect();
      toolWatch = null;
    }
    if (poll && !toolPoll) toolPoll = setInterval(syncTools, 400);
    else if (!poll && toolPoll) { clearInterval(toolPoll); toolPoll = 0; }
  }

  // ---- a toolbar too long for its edge ------------------------------------------------------
  // The stylesheet has the tools scroll where there is no room for them all. A trackpad scrolls
  // them either way. A mouse's wheel turns up and down only, which along a toolbar that lies is
  // across the way they scroll, so there its turn is taken for one along them.
  document.addEventListener('wheel', function (e) {
    if (e.deltaX || !e.deltaY || e.ctrlKey || e.metaKey || !(e.target instanceof Element)) return;
    var tools = e.target.closest('[data-testid="toolbelt-pinned-selection-tools"] ~ [data-testid="toolbelt-left-side-carousel"]');
    if (!tools || tools.scrollWidth <= tools.clientWidth || getComputedStyle(tools).overflowX !== 'auto') return;
    tools.scrollLeft += e.deltaY;
    e.preventDefault();
  }, { passive: false });

  // ---- a toolbar the canvas ends at --------------------------------------------------------
  // The stylesheet ends the outermost of the engine's views short of a toolbar that spans the
  // foot of the canvas or its right, so that the canvas ends there, and its scroll bars with
  // it. The engine measures that view when the window is resized and at no other time, so when
  // the view's size changes it is told that the window's has. The view comes with the editor,
  // and is looked for with the settings.
  var canvasView = null, canvasWatch = new ResizeObserver(function () { window.dispatchEvent(new Event('resize')); });

  function watchCanvas() {
    var view = document.querySelector('#fullscreen-root > .view');
    if (view === canvasView) return;
    canvasWatch.disconnect();
    canvasView = view;
    if (view) canvasWatch.observe(view);
  }

  // ---- keyboard shortcuts ------------------------------------------------------------------
  // Figma's engine matches keys itself, by a table of its own. Loading the table, it has the
  // page read every default shortcut ("Shift+R") into a key and its modifiers, through an
  // object the page gives it. That reading is where a shortcut can be changed from outside:
  // while the table is reloaded here, a default the user has changed is read as the user's
  // shortcut, or as none, and from then on the shortcut is Figma's own. Figma matches the key,
  // knows when text is being typed, and shows the shortcut in its menus and tooltips.
  //
  // The reading is told the shortcut and not whose it is, so the few actions that share a
  // default (five pairs, one of each for editing text) change together.
  var keyReader = null, keyReading = {}, keysLoading = false, keysWanted = null, keysTable = null, layoutAsked = null;

  // Figma's table of shortcuts: a Map from an action to its shortcuts, each with its text as
  // Figma shows it and as it is written. Null where there is no editor.
  function figmaShortcuts() {
    try { return bindings.AppStateTsApi.editorState().keyboardShortcuts.getCopy(); } catch (e) { return null; }
  }

  // The object the engine has its shortcuts read by, with its reading routed through
  // `keyReading` while the table is reloaded here: { read }, which reads one as Figma would. It
  // is in the module that has Figma's own (unused) hooks for custom shortcuts, and is made when
  // the editor starts, so it is looked for until it is there.
  function figmaKeyReader() {
    if (keyReader) return keyReader;
    try {
      var load = figmaModules(), reader = null;
      Object.keys(load.m).some(function (id) {
        if (String(load.m[id]).indexOf('getCustomDeletedKeyboardShortcuts(){return[]}') < 0) return false;
        var exports = load(id);
        return Object.keys(exports).some(function (name) {
          if (exports[name] && typeof exports[name].getKeyboardShortcutFromText === 'function') reader = exports[name];
          return reader;
        });
      });
      if (!reader) return null;
      var read = reader.getKeyboardShortcutFromText;
      reader.getKeyboardShortcutFromText = function (text) {
        if (!keysLoading || !Object.prototype.hasOwnProperty.call(keyReading, text)) return read.apply(this, arguments);
        return keyReading[text] === null ? null : read.call(this, keyReading[text], null);
      };
      keyReader = { read: function (text) { return read.call(reader, text, null); } };
    } catch (e) {}
    return keyReader;
  }

  // Have the engine load its table again, reading the defaults by `reading`.
  function loadShortcuts(reading) {
    keyReading = reading;
    keysLoading = true;
    try { bindings.Fullscreen.reloadKeyboardShortcuts(); } finally { keysLoading = false; }
  }

  // Give Figma the user's shortcuts. The settings hold the changed ones alone, each an action
  // with its new shortcut or null for none; every default of such an action is replaced, and a
  // default of another action that the user has given away is dropped. It is done again when
  // the settings change, and when the table is no longer as it was left: Figma reloads it for
  // itself when the keyboard layout changes, and a layout has defaults of its own.
  function syncShortcuts() {
    var off = document.documentElement.hasAttribute('data-figmod-off');
    var wanted = JSON.stringify(off ? {} : settings.shortcuts || {});
    if (keysWanted === null && wanted === '{}') return;
    var table = figmaShortcuts();
    if (!table || !table.size || !bindings.Fullscreen || !bindings.Fullscreen.reloadKeyboardShortcuts) return;
    var written = function (map) {
      var all = [];
      map.forEach(function (shortcuts, action) { all.push([action, shortcuts.map(function (s) { return s.originalText; })]); });
      return all;
    };
    if (wanted === keysWanted && JSON.stringify(written(table)) === keysTable) return;
    var reader = figmaKeyReader();
    if (!reader) return;

    // Figma's own first: the defaults are what the changes are made to.
    loadShortcuts({});
    var defaults = written(figmaShortcuts()), changes = JSON.parse(wanted), reading = {}, taken = {};
    var key = function (text) {
      var shortcut = reader.read(text);
      return shortcut && shortcut.modifierMask + ' ' + String(shortcut.key).toUpperCase();
    };
    defaults.forEach(function (entry) {
      if (!Object.prototype.hasOwnProperty.call(changes, entry[0])) return;
      var shortcut = changes[entry[0]];
      if (shortcut !== null && !key(shortcut)) return;   // not a shortcut Figma can read: its own stays
      entry[1].forEach(function (text, at) { reading[text] = at ? null : shortcut; });
      if (shortcut !== null) taken[key(shortcut)] = true;
    });
    defaults.forEach(function (entry) {
      entry[1].forEach(function (text) {
        if (!Object.prototype.hasOwnProperty.call(reading, text) && taken[key(text)]) reading[text] = null;
      });
    });
    if (Object.keys(reading).length) loadShortcuts(reading);
    keysWanted = wanted;
    keysTable = JSON.stringify(written(figmaShortcuts()));
    if (!toolSync) toolSync = requestAnimationFrame(syncTools);
  }

  // The keyboard layout the settings name is given to Figma by Figma's own action for it,
  // which keeps the choice with the user's account as its own menu does. Once for a layout: a
  // choice Figma does not take is not pressed on it every second.
  function syncLayout() {
    var layout = settings.keyboardLayout, current = null;
    if (!layout || layout === layoutAsked || !toolRows().length) return;
    try { current = localStorage.getItem('keyboardLayoutPreference'); } catch (e) {}
    layoutAsked = layout;
    var actions = current !== layout && figmaActions();
    if (actions) actions.run('keyboard-layout-' + layout.toLowerCase().replace(/_/g, '-'), { source: 'toolbar' });
  }

  // ---- settings ----------------------------------------------------------------------------
  // Applied by window.__figmodApply (payload/figmod-apply.js, inlined ahead of this script).
  var apply = window.__figmodApply;

  var settings = CONFIG.settings || {};
  apply(settings);
  syncTools();
  setInterval(function () {
    // Each time, not only on a change: the editor may not have been up yet, and Figma may have
    // reloaded its shortcuts since.
    try { watchCanvas(); syncLayout(); syncShortcuts(); } catch (e) {}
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
    syncTools();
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
