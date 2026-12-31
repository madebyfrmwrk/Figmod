/* Figmod payload runtime — injected into the figma.com page by the proxy.
 *
 * Runs inside the real Figma renderer, before Figma's own scripts. It:
 *   1. keeps hold of the canvas renderer's colour bindings as Figma sets them up,
 *   2. applies the theme, accent and toolbar from the settings the proxy inlined, then follows
 *      the settings file by asking the proxy, each second and as it says the file has changed,
 *   3. starts and stops the plugins' scripts (plugins/) as the settings turn them on and off, and
 *   4. pings the proxy (so we can confirm execution).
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

  // What a selection is drawn in, among the engine's tokens: its outline, the edge of its
  // handles and the plate its size is on are one token, and the size itself and the handles'
  // fill two more (found by giving them no alpha, a group at a time, with a layer selected).
  // The last is also the page's own, for an icon on a brand fill, which is why a selection is
  // hidden in the engine's copy and not in the stylesheet.
  var SELECTION = ['borderFsDesignStrong', 'textFsOndesign', 'iconOnbrand'];
  // What the rulers' guides are drawn in, at half its strength, and little else is (found by
  // giving the engine's reds loud colours with guides on the page). A guide that is selected
  // is in the selection's colour.
  var GUIDE = 'borderFsMeasureStrong';
  // A colour with no alpha, for what is not to be drawn. Never nothing at all, which black
  // would come to: the engine takes a token of 0 for one that is not set, and where it draws
  // the handles gives them another colour.
  function unseen(colour) { return ((colour & 0xffffff) || 1) >>> 0; }

  // The tokens as a selection colour would have them, for the canvas alone. A hidden element
  // of our own is a scope as <body> is one, with the same theme, and has the colour's ramps
  // where the page has Figma's blue or the accent's: so Figma's own declarations give every
  // token that comes of a blue stop the colour's stop, and no other token is touched. What
  // the scope does not declare it has from <body>.
  var selectionScope = null;
  function selectionStyle(colour) {
    var ramp = window.__figmodApply.accent(colour), body = document.body, rules = ['display:none'];
    if (!ramp) return null;
    var light = body.getAttribute('data-preferred-theme') === 'light' ||
      document.documentElement.getAttribute('data-figmod-surface') === 'light';
    // The accent's variables, for the stylesheet's rules, and the ramps themselves, for where
    // there is no accent and those rules are not in force.
    Object.keys(ramp.vars).forEach(function (name) { rules.push(name + ':' + ramp.vars[name]); });
    [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000].forEach(function (stop) {
      rules.push('--ramp-blue-' + stop + ':' + ramp.vars['--figmod-' + (light ? 'l' : 'd') + '-blue-' + stop] + '!important');
    });
    [100, 200, 300, 400, 500, 600, 700, 800, 850, 900, 1000].forEach(function (stop) {
      rules.push('--ramp-pale-blue-' + stop + ':' + ramp.vars['--figmod-pale-blue-' + stop] + '!important');
    });
    if (!selectionScope) {
      selectionScope = document.createElement('div');
      selectionScope.setAttribute('data-figmod-selection', '');
    }
    var scope = selectionScope, css = rules.join(';');
    ['data-preferred-theme', 'data-editor-theme', 'data-enhanced-contrast'].forEach(function (name) {
      var value = body.getAttribute(name);
      if (value === null) scope.removeAttribute(name); else if (scope.getAttribute(name) !== value) scope.setAttribute(name, value);
    });
    if (scope.getAttribute('style') !== css) scope.setAttribute('style', css);
    if (scope.parentNode !== body) body.appendChild(scope);
    return { style: getComputedStyle(scope), on: ramp.onAccent === 'black' ? 0xff000000 : 0xffffffff };
  }

  // Make Figma's copy again, and ask for a repaint where it came out another. Does nothing
  // until Figma has made its own first copy, which reads the same CSS.
  //
  // Three things are in this copy that are not in the CSS, because they are the canvas's alone.
  // A selection colour: the tokens are read where that colour has the accent's place, and
  // what is drawn on the colour, a selection's size and the fill of its handles, is black on
  // a pale one. A selection that is not drawn: its tokens with no alpha. And a colour for the
  // rulers' guides. Figma's own copy knows none of them, so while one is asked for this is
  // made again with the settings' poll, which costs a repaint only when Figma has copied since.
  function resync() {
    try {
      if (!bindings) return;
      var state = bindings.ColorStateTsApi.colorTokensState();
      if (!state.hasRunTokenSync.getCopy()) return;
      var current = state.currentTokens.getCopy(), next = {}, changed = false;
      var ours = !document.documentElement.hasAttribute('data-figmod-off');
      var selection = ours && settings.selectionColor ? selectionStyle(settings.selectionColor) : null;
      var style = selection ? selection.style : getComputedStyle(document.body);
      for (var key in current) {
        var v = toABGR(style.getPropertyValue(cssVar(key)));
        if (v === undefined) v = current[key] >>> 0;
        if (selection && (key === 'textFsOndesign' || key === 'iconOnbrand')) v = selection.on;
        if (ours && settings.guideColor && key === GUIDE) v = toABGR(settings.guideColor);
        if (ours && settings.hideSelection && SELECTION.indexOf(key) >= 0) v = unseen(v);
        next[key] = v;
        if (v !== (current[key] >>> 0)) changed = true;
      }
      if (!changed) return;
      state.currentTokens.set(next);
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

  // ---- cursors -----------------------------------------------------------------------------
  // Over the canvas the cursor is the engine's. It keeps each one as shapes, draws it itself,
  // black and white with a soft shadow, and has the page keep the picture as a rule of its own
  // in a <style> in <head>:
  //   body.<id> *, .<id>{cursor:url("<png>")<x> <y>,auto !important;…image-set(url("<png>")8x)…}
  // The class is on the canvas's view while that cursor is the one. The PNG is 8 pixels to the
  // px (256 across for a cursor of 32, on a 2x display), four times what the display shows.
  //
  // For a size or colours of the user's, each such rule is given another after it, of ours,
  // that outranks it, with an SVG for its picture.
  //
  // A size alone has Figma's PNG in the SVG, cropped to its ink and shown larger by the scale
  // the image set names: four times before a pixel of it is stretched. That is text, written
  // as Figma's rule arrives, so the cursor is never Figma's first and then ours.
  //
  // Colours want the shapes, and the page is given none: a rule is a picture and does not say
  // of which cursor. But the shapes are known (payload/figmod-cursors.js has them out of the
  // engine), so the picture is matched to one of them: by its black, how much of it there is
  // and how it lies, and then by laying the shape over it, turned as the picture is (a resize
  // cursor is drawn at the angle of the edge it is on). A cursor that is known is drawn from
  // its shapes: the fill inside every one and 1px of the outline round it, where a hand or a
  // pen, white inside a black line in Figma's own colours, has that line for its outline.
  // Under it is Figma's shadow, measured: 1px down, blurred by 1px, half black.
  //
  // The system's own cursors can stand for Figma's, wherever it has one: the arrow, the hands,
  // the crosshair, resizing and a few more, each named with its shapes. The engine draws its
  // resize cursor at any angle and the system has four, so the nearest of them is the one.
  //
  // Reading a picture's pixels waits on the picture, so until a cursor is known, and for one
  // that never is, the colours are given to the PNG by a filter: its black the fill and its
  // white the outline, whatever the shape, with the black that is under half there, the
  // shadow, left black.
  //
  // The PNG is cropped for a rule of Chromium's: a cursor over 32px that would reach past the
  // page's edge is not shown, and the system's arrow is there in its place (and one over 128px
  // is never shown). Figma's are 32px with the ink in a part of that, so at twice the size an
  // arrow kept whole gives way within 56px of the foot of the window, and cropped within 28px.
  var CURSOR = /^body\.(\S+) \*, \.\1\{cursor:url\("(data:image\/png;base64,[^"]+)"\)(\d+) (\d+),auto !important;/;
  var CURSOR_SCALE = /\)([\d.]+)x\)/;
  var KNOWN = window.__figmodCursors || {};
  // The system's resize cursors, by CSS's names for them, an eighth of a turn apart from the
  // one that lies across.
  var RESIZES = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];
  // To match a picture to a shape, both are weighed on a grid of this many cells to the px,
  // and are the same cursor when this much of their black is shared.
  var CELLS = 2, LIKENESS = 0.8;
  var cursors = new Map(), cursorLooks = new WeakMap(); // by Figma's <style>: ours, and what its pixels told
  var cursorKnown = null, cursorGrid = document.createElement('canvas');

  function wantsCursors() {
    return settings.cursorSize || settings.cursorFill || settings.cursorOutline || settings.systemCursors;
  }

  // A PNG's width and height: the 17th to the 24th of its bytes.
  function pngSize(url) {
    var head = atob(url.substr(url.indexOf(',') + 1, 32));
    function int(at) {
      return (head.charCodeAt(at) << 24 | head.charCodeAt(at + 1) << 16 | head.charCodeAt(at + 2) << 8 | head.charCodeAt(at + 3)) >>> 0;
    }
    return [int(16), int(20)];
  }

  // What Figma's rule says: the class, the PNG, its hot spot in px and its pixels to the px.
  function readCursor(figma) {
    var text = figma.textContent, found = CURSOR.exec(text), scale = found && CURSOR_SCALE.exec(text);
    return found && { id: found[1], png: found[2], x: +found[3], y: +found[4], per: scale ? +scale[1] : 1 };
  }

  // A grid of black, weighed: how much there is, where its middle is (in px), how far it
  // spreads along itself and across, and the angle it lies at.
  function weigh(black, width, height) {
    var area = 0, x = 0, y = 0, xx = 0, yy = 0, xy = 0, row, column, much;
    for (row = 0; row < height; row++) {
      for (column = 0; column < width; column++) {
        much = black[row * width + column];
        area += much; x += much * column; y += much * row;
      }
    }
    x /= area; y /= area;
    for (row = 0; row < height; row++) {
      for (column = 0; column < width; column++) {
        much = black[row * width + column] / area;
        xx += much * (column - x) * (column - x); yy += much * (row - y) * (row - y); xy += much * (column - x) * (row - y);
      }
    }
    var mid = (xx + yy) / 2, off = Math.sqrt((xx - yy) * (xx - yy) / 4 + xy * xy);
    return { black: black, area: area, x: (x + 0.5) / CELLS, y: (y + 0.5) / CELLS, along: mid + off, across: mid - off, turn: Math.atan2(2 * xy, xx - yy) / 2 };
  }

  // A known cursor's black on a grid, as Figma draws it: its white, and over that each shape's
  // paths in their own colours. Placed as the picture it is tried against is, or as it is.
  function blackOf(known, width, height, place) {
    cursorGrid.width = width; cursorGrid.height = height;
    var context = cursorGrid.getContext('2d', { willReadFrequently: true });
    context.setTransform(CELLS, 0, 0, CELLS, 0, 0);
    if (place) { context.translate(place.x, place.y); context.rotate(place.turn); context.translate(-place.fromX, -place.fromY); }
    context.fillStyle = '#fff';
    context.fill(new Path2D(known.rim));
    known.shapes.forEach(function (shape) {
      shape.paints.forEach(function (paint) {
        context.fillStyle = paint[0] === 'k' ? '#000' : '#fff';
        context.fill(new Path2D(paint[1]));
      });
    });
    var pixels = context.getImageData(0, 0, width, height).data, black = new Float32Array(width * height);
    for (var at = 0; at < black.length; at++) black[at] = pixels[at * 4 + 3] / 255 * (1 - pixels[at * 4] / 255);
    return black;
  }

  // Which known cursor a picture's black is, and how it is placed: none, where no shape
  // shares enough of it.
  function knowCursor(seen, width, height) {
    if (!cursorKnown) {
      cursorKnown = Object.keys(KNOWN).map(function (name) {
        var box = KNOWN[name].box, weighed = weigh(blackOf(KNOWN[name], box[0] * CELLS, box[1] * CELLS), box[0] * CELLS, box[1] * CELLS);
        weighed.name = name;
        return weighed;
      });
    }
    var best = null;
    cursorKnown.forEach(function (known) {
      if (Math.abs(known.area - seen.area) > 0.15 * seen.area || Math.abs(known.along - seen.along) > 0.15 * seen.along + 0.5 ||
          Math.abs(known.across - seen.across) > 0.2 * seen.across + 0.5) return;
      // A shape that lies some way is turned to lie as the picture does, which leaves two ways
      // round. One that is as broad as it is long is taken as it is.
      var turns = seen.along > 1.3 * seen.across ? [seen.turn - known.turn, seen.turn - known.turn + Math.PI] : [0];
      turns.forEach(function (turn) {
        turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        // As good as not turned and not moved is not: the shape is then where Figma has it,
        // to the pixel.
        var still = Math.abs(turn) < 0.02 && Math.abs(seen.x - known.x) < 0.4 && Math.abs(seen.y - known.y) < 0.4;
        var place = still ? null : { x: seen.x, y: seen.y, turn: turn, fromX: known.x, fromY: known.y };
        var black = blackOf(KNOWN[known.name], width, height, place), shared = 0, either = 0;
        for (var at = 0; at < black.length; at++) { shared += Math.min(black[at], seen.black[at]); either += Math.max(black[at], seen.black[at]); }
        if (!best || shared / either > best.likeness) best = { name: known.name, place: place, likeness: shared / either };
      });
    });
    return best && best.likeness >= LIKENESS ? best : null;
  }

  // CSS's name for the system's own cursor for one that is known, where the system has one.
  function systemCursor(seen) {
    var system = KNOWN[seen.name].system;
    if (system !== RESIZES[0] || !seen.place) return system;
    return RESIZES[(Math.round(seen.place.turn / (Math.PI / 4)) % 4 + 4) % 4];
  }

  // A known cursor in two colours, as SVG: the fill inside each shape and the outline round
  // it. Every shape is first its outline in the outline's colour, so that its outer edge is
  // of that colour alone. One that is black through has 1px more of it round that, and then
  // its black as the fill and its white as the outline. A hollow one has what its line leaves
  // open in the fill, and then its white as the fill and its black, the line, as the outline.
  function drawCursor(known, fill, outline) {
    return known.shapes.map(function (shape) {
      var inks = shape.hollow ? { k: outline, w: fill } : { k: fill, w: outline };
      return '<path d="' + shape.outline + '" fill="' + outline + '"' +
        (shape.hollow ? '/>' + (shape.inside ? '<path d="' + shape.inside + '" fill="' + fill + '"/>' : '')
          : ' stroke="' + outline + '" stroke-width="2" stroke-linejoin="round"/>') +
        shape.paints.map(function (paint) { return '<path d="' + paint[1] + '" fill="' + inks[paint[0]] + '"/>'; }).join('');
    }).join('');
  }

  // Our rule for one of Figma's, or none where Figma's is to stand as it is.
  function cursorRule(figma) {
    var cursor = readCursor(figma), look = cursorLooks.get(figma), scope = 'html:not([data-figmod-off]) ';
    var selector = scope + 'body.' + cursor.id + ' *, ' + scope + '.' + cursor.id;
    var system = settings.systemCursors && look && look.known && systemCursor(look.known);
    if (system) return selector + '{cursor:' + system + ' !important}';
    if (!settings.cursorSize && !settings.cursorFill && !settings.cursorOutline) return '';
    var size = pngSize(cursor.png), per = cursor.per, by = settings.cursorSize || 1, colored = settings.cursorFill || settings.cursorOutline;
    var fill = settings.cursorFill || '#000000', outline = settings.cursorOutline || '#ffffff';
    // In px: left, top, width and height.
    var box = look ? look.box : [0, 0, Math.ceil(size[0] / per), Math.ceil(size[1] / per)];
    // The SVG's own pixels to a px of the cursor at its size, and what is drawn in it.
    var dense, drawn;
    if (colored && look && look.known) {
      var place = look.known.place;
      dense = 4;
      drawn = '<filter id="shadow" filterUnits="userSpaceOnUse" x="' + box[0] + '" y="' + box[1] + '" width="' + box[2] + '" height="' + box[3] +
        '"><feDropShadow dx="0" dy="1" stdDeviation="1" flood-opacity=".5"/></filter><g filter="url(#shadow)"><g' +
        (place ? ' transform="translate(' + place.x.toFixed(3) + ' ' + place.y.toFixed(3) + ') rotate(' + (place.turn * 180 / Math.PI).toFixed(2) +
          ') translate(' + (-place.fromX).toFixed(3) + ' ' + (-place.fromY).toFixed(3) + ')"' : '') + '>' +
        drawCursor(KNOWN[look.known.name], fill, outline) + '</g></g>';
    } else {
      dense = per / by;
      drawn = (colored ? '<filter id="tones" color-interpolation-filters="sRGB">' +
        '<feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0" result="shadow"/><feComponentTransfer in="SourceGraphic">' +
        ['R', 'G', 'B'].map(function (name, i) {
          var from = parseInt(fill.substr(1 + 2 * i, 2), 16) / 255, to = parseInt(outline.substr(1 + 2 * i, 2), 16) / 255;
          return '<feFunc' + name + ' type="table" tableValues="' + from.toFixed(4) + ' ' + to.toFixed(4) + '"/>';
        }).join('') + '<feFuncA type="linear" slope="2" intercept="-1"/></feComponentTransfer><feComposite in2="shadow"/></filter>' : '') +
        '<g transform="scale(' + 1 / per + ')"><image href="' + cursor.png + '" width="' + size[0] + '" height="' + size[1] + '"' +
        (colored ? ' filter="url(#tones)"' : '') + '/></g>';
    }
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + box[2] * dense * by + '" height="' + box[3] * dense * by +
      '" viewBox="' + box.join(' ') + '">' + drawn + '</svg>';
    return selector + '{cursor:image-set(url("data:image/svg+xml;base64,' + btoa(svg) + '")' + dense + 'x)' +
      (cursor.x - box[0]) * by + ' ' + (cursor.y - box[1]) * by + ',auto !important}';
  }

  function dropCursor(figma) {
    var ours = cursors.get(figma);
    if (!ours) return;
    ours.remove();
    cursors.delete(figma);
  }

  function syncCursor(figma) {
    var rule = cursorRule(figma), ours = cursors.get(figma);
    if (!rule) { dropCursor(figma); return; }
    if (!ours) cursors.set(figma, ours = document.createElement('style'));
    ours.textContent = rule;
    if (ours.previousSibling !== figma) figma.after(ours);
  }

  // Reads a cursor's pixels for the box of px that holds its ink, and for which cursor it is.
  function measureCursor(figma) {
    var cursor = readCursor(figma), image = new Image();
    image.onload = function () {
      var canvas = document.createElement('canvas'), width = canvas.width = image.naturalWidth, height = canvas.height = image.naturalHeight;
      var context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(image, 0, 0);
      var pixels = context.getImageData(0, 0, width, height).data, left = width, top = height, right = -1, bottom = -1;
      var per = cursor.per, across = Math.ceil(width / per) * CELLS, down = Math.ceil(height / per) * CELLS;
      var black = new Float32Array(across * down), cell = CELLS * CELLS / (per * per);
      for (var y = 0; y < height; y++) {
        for (var x = 0; x < width; x++) {
          var at = (y * width + x) * 4, alpha = pixels[at + 3];
          if (!alpha) continue;
          if (x < left) left = x;
          if (x > right) right = x;
          if (y < top) top = y;
          if (y > bottom) bottom = y;
          // Solid black: the shadow is black as well, and is nowhere solid.
          if (alpha === 255) black[Math.floor(y * CELLS / per) * across + Math.floor(x * CELLS / per)] += (1 - pixels[at] / 255) * cell;
        }
      }
      if (right < 0) return;
      // The box holds the hot spot too, an even number of px from its corner: a whole px then
      // at every size, the halves among them.
      left = Math.min(Math.floor(left / per), cursor.x); top = Math.min(Math.floor(top / per), cursor.y);
      left -= (cursor.x - left) % 2; top -= (cursor.y - top) % 2;
      cursorLooks.set(figma, {
        box: [left, top, Math.max(Math.ceil((right + 1) / per), cursor.x + 1) - left, Math.max(Math.ceil((bottom + 1) / per), cursor.y + 1) - top],
        known: knowCursor(weigh(black, across, down), across, down)
      });
      if (figma.isConnected && wantsCursors()) syncCursor(figma);
    };
    image.src = cursor.png;
  }

  function takeCursor(figma) {
    if (!CURSOR.test(figma.textContent)) return;
    if (!cursorLooks.has(figma)) measureCursor(figma);
    syncCursor(figma);
  }

  function syncCursors() {
    var wanted = wantsCursors();
    cursors.forEach(function (ours, figma) { if (!wanted || !figma.isConnected) dropCursor(figma); });
    if (wanted) Array.prototype.forEach.call(document.head.querySelectorAll('style'), takeCursor);
  }

  new MutationObserver(function (changes) {
    changes.forEach(function (change) {
      Array.prototype.forEach.call(change.removedNodes, dropCursor);
      if (wantsCursors()) Array.prototype.forEach.call(change.addedNodes, function (node) { if (node.nodeName === 'STYLE') takeCursor(node); });
    });
  }).observe(document.head, { childList: true });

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

  // ---- Figma's own dark mode ----------------------------------------------------------------
  // A theme is drawn in Figma's dark mode and does nothing in its light one. So a theme is
  // given Figma's dark mode, by the action Figma's own Theme menu runs, which tells its other
  // tabs and the desktop app as the menu does. Figma's choice is light, dark or the system's,
  // kept in localStorage, and it is made dark only where it comes to light. Once for a theme,
  // as a layout is: light chosen in Figma afterwards is not pressed on every second.
  var themeAsked = null;

  function syncMode() {
    var theme = settings.theme, choice = null;
    if (theme === themeAsked || !toolRows().length) return;
    themeAsked = theme;
    if (!theme || theme === 'default') return;
    try { choice = localStorage.getItem('global-debug-theme-preference'); } catch (e) {}
    var light = choice === 'light' || (choice !== 'dark' && !matchMedia('(prefers-color-scheme: dark)').matches);
    var actions = light && figmaActions();
    if (actions) actions.run('set-theme-preference', { args: { theme: 'dark' }, source: 'toolbar' });
  }

  // ---- Figma's own switches for AI ----------------------------------------------------------
  // Two of the AI features are not in the page to be hidden. The agents' mark beside a
  // selection is the engine's, drawn on the canvas and clicked there, and a suggestion of an
  // AI tool has nothing to tell it by. Figma has a preference for each in its own menu, so
  // hiding one is turning that off, by the action the menu runs and only while it is on, as
  // Figma's own offer to turn the mark off does. What was turned off here is noted, so that
  // showing it again turns on what this turned off and never what the user did in Figma.
  var PREFERENCES = {
    'canvas-agents': { action: 'toggle-show-chat-on-canvas', preference: 'showChatOnCanvas' },
    suggestions: { action: 'toggle-suggested-ai-actions-preference', preference: 'wantsSuggestedAiActions' }
  };
  // What each was last asked to be. Once for a change of mind: a switch Figma does not move
  // is not pressed every second.
  var preferencesAsked = {};

  function syncPreferences() {
    var actions = bindings && toolRows().length && figmaActions();
    if (!actions) return;
    Object.keys(PREFERENCES).forEach(function (feature) {
      var hide = (settings.withoutAI || []).indexOf(feature) >= 0, action = PREFERENCES[feature].action;
      var note = 'figmod.turnedOff.' + feature, ours, on;
      // A page that may not flip the preference leaves it, and the note, to one that may.
      if (preferencesAsked[feature] === hide || (actions.can && !actions.can(action))) return;
      try {
        ours = localStorage.getItem(note) !== null;
        on = bindings.AppStateTsApi.editorPreferences()[PREFERENCES[feature].preference].getCopy();
      } catch (e) { return; }
      // To be pressed: it is on and is to be hidden, or was turned off here and is to be shown.
      if (hide ? on : ours && !on) actions.run(action, { source: 'toolbar' });
      try {
        if (hide && on) localStorage.setItem(note, '1');
        if (!hide) localStorage.removeItem(note);
      } catch (e) {}
      preferencesAsked[feature] = hide;
    });
  }

  // ---- Figma's assistant in the left panel ----------------------------------------------------
  // In a file just made Figma puts its assistant in the left panel by itself, where the
  // file's pages and layers would be (the owner's find, 22 December 2026; an onboarding of
  // Figma's, read in its code, opens it). The rail's button for it is hidden with the
  // agents, and its panel is not for showing either: the left panel is given back to the
  // file, by the action Figma's own Layers shortcut runs. Which panel the left one shows
  // the rail says, each of its buttons being expanded while its panel is the one. Asked
  // once each time the assistant comes, not again while Figma has yet to draw what it was
  // asked: what the action does where the layers already show is not known.
  var ASSISTANT = '[data-testid="left-panel-assistant-left-rail"][aria-expanded="true"]';
  var assistantAsked = false;

  function syncAssistant() {
    var shows = (settings.withoutAI || []).indexOf('agents') >= 0 && !!document.querySelector(ASSISTANT);
    if (!shows) assistantAsked = false;
    if (!shows || assistantAsked) return;
    var actions = bindings && toolRows().length && figmaActions();
    if (!actions || (actions.can && !actions.can('toggle-layers'))) return;
    assistantAsked = true;
    actions.run('toggle-layers', { source: 'toolbar' });
  }

  // ---- Figma's AI tools that the page does not name -----------------------------------------
  // Some of what Figma offers for AI has nothing in the page to be told by, no test id and no
  // id, only words that change with the language: the tools it stands over the toolbar for a
  // selected image and the items of their More menu, its switches for AI in the main menu's
  // Preferences and its Object menu, the Prototype tab's buttons. React's record of each has
  // a name of Figma's own: the control's (recordingKey), that of the boundary Figma loads it
  // in, which its stand-in while it loads has too (boundaryKey), the name its use is counted
  // under (name), or, where it has none of them, a name in the call it makes. So each is
  // marked here with its feature (data-figmod-ai) as it comes into the page, and the
  // stylesheet hides what is marked. The More button is marked with both the features its
  // menu holds, and is hidden once both are.
  var AI_NAMES = {
    'toolbarView.image.select': 'image-tools',
    'toolbarView.image.removeBackground': 'image-tools',
    'toolbarView.image.edit': 'image-tools',
    'toolbarView.image.expandImage': 'image-tools',
    'toolbarView.image.boostResolution': 'image-tools',
    'toolbarView.image.separateIntoLayers': 'image-tools',
    'toolbarView.image.makeTextEditable': 'image-tools',
    'toolbarView.image.moreTools': 'image-tools visual-search',
    'select-area-toolbelt-button': 'image-tools',
    'remove-background-toolbelt-button': 'image-tools',
    'edit-image-toolbelt-button': 'image-tools',
    'expand-image-menu-item': 'image-tools',
    'boost-resolution-menu-item': 'image-tools',
    'vectorize-image-menu-item': 'image-tools',
    'separate-image-layers': 'image-tools',
    'make-image-text-editable': 'image-tools',
    'mainMenu.preferences-menu.toggle-ai-sound-notification': 'agents',
    'mainMenu.preferences-menu.toggle-show-chat-on-canvas': 'canvas-agents',
    'mainMenu.preferences-menu.toggle-suggested-ai-actions-preference': 'suggestions',
    'mainMenu.object-menu.create-make-from-design': 'make',
    'Prototype with Agent from Design Prototype Panel': 'add-interactions',
    'Build this with code from Design Prototype Panel': 'make',
    'Send to Figma Make from Prototype Panel': 'make'
  };
  var AI_CALLS = [
    [/\.(?:EXPAND_IMAGE|BOOST_RESOLUTION|VECTORIZE_IMAGE)\b/, 'image-tools'],
    [/\.(?:IMAGE|DRAW)_SECONDARY_TOOLBAR\b/, 'visual-search']
  ];
  var AI_CONTROLS = '[data-secondary-toolbelt] button, [role^="menuitem"], [data-testid="properties-panel"] button';
  var aiWatch = null;

  function aiName(name) {
    return typeof name === 'string' && AI_NAMES.hasOwnProperty(name) ? AI_NAMES[name] : null;
  }

  // The feature a control is of, by the nearest of React's records that names it. A control
  // with a name of its own is that and nothing an element round it is.
  function aiControl(el) {
    var key = Object.keys(el).filter(function (k) { return k.indexOf('__reactFiber$') === 0; })[0];
    for (var fiber = key && el[key], up = 0; fiber && up < 10; fiber = fiber.return, up++) {
      var props = fiber.memoizedProps;
      if (!props) continue;
      if (typeof props.recordingKey === 'string') return aiName(props.recordingKey);
      var feature = aiName(props.boundaryKey) || aiName(props.name);
      if (feature) return feature;
      if (typeof props.onClick !== 'function') continue;
      var call = String(props.onClick);
      for (var i = 0; i < AI_CALLS.length; i++) if (AI_CALLS[i][0].test(call)) return AI_CALLS[i][1];
    }
    return null;
  }

  // Whether the settings hide a control: one that is marked, with every feature it is marked with.
  function aiHidden(el) {
    var features = el.getAttribute('data-figmod-ai'), hidden = settings.withoutAI || [];
    return !!features && features.split(' ').every(function (feature) { return hidden.indexOf(feature) >= 0; });
  }

  // A menu with items of theirs is left with separators that part nothing once those are
  // hidden: one with nothing shown before it since the last, and the last with nothing shown
  // after it. Which they are depends on what else the menu holds, so they are marked here
  // (data-figmod-ai-spare) for the settings as they are, and not left to the stylesheet.
  function trimMenu(menu) {
    trimSeparators(menu);
    trimGroups(menu);
  }

  function trimSeparators(menu) {
    if (!menu.querySelector(':scope > [data-figmod-ai]')) return;
    var shown = false, last = null;
    for (var el = menu.firstElementChild; el; el = el.nextElementSibling) {
      var role = el.getAttribute('role') || '';
      if (role === 'separator') {
        setAttr(el, 'data-figmod-ai-spare', shown ? null : '');
        if (shown) last = el;
        shown = false;
      } else if (role.indexOf('menuitem') === 0 && !aiHidden(el)) {
        shown = true;
      }
    }
    if (last && !shown) setAttr(last, 'data-figmod-ai-spare', '');
  }

  // Figma's menus of groups have no separators. A group draws a rule along its own foot,
  // and the room either side of the rule is a margin on the group's last item and on the
  // next group's first; the menu's own room at its head and foot is padding on its first
  // item and its last (read in Figma's stylesheet: `:first-child` and `:last-child` of the
  // items). So an item that is not displayed takes that room with it where it is the first
  // or the last: with "Build this with code" hidden after it, "Use as mask" stood against
  // the rule under it, and the owner saw it. What such an item had is given to the item
  // beside it that shows, as lengths in variables under `data-figmod-ai-edge`, and a group
  // with no item left to show is not displayed. An item is one hidden by any of our rules,
  // marked or told by its id.
  var EDGES = { top: ['margin-top', 'padding-top'], bottom: ['margin-bottom', 'padding-bottom'] };

  function trimGroups(menu) {
    var i, was = menu.querySelectorAll('[data-figmod-ai-edge]');
    for (i = 0; i < was.length; i++) {
      was[i].removeAttribute('data-figmod-ai-edge');
      ['top', 'bottom'].forEach(function (side) {
        EDGES[side].forEach(function (property) { was[i].style.removeProperty('--figmod-ai-edge-' + property); });
      });
    }
    was = menu.querySelectorAll('[data-figmod-ai-spare]:not([role="separator"])');
    for (i = 0; i < was.length; i++) was[i].removeAttribute('data-figmod-ai-spare');

    function shows(el) { return getComputedStyle(el).display !== 'none'; }
    var items = menu.querySelectorAll('[role^="menuitem"]');
    for (i = 0; i < items.length; i++) {
      var item = items[i];
      if (shows(item)) continue;
      var before = item.previousElementSibling, after = item.nextElementSibling;
      while (before && !shows(before)) before = before.previousElementSibling;
      while (after && !shows(after)) after = after.nextElementSibling;
      if (!before && !after) {
        // Nothing beside it shows: the group goes, which is what holds the items and
        // whatever holds only that.
        var group = item.parentElement;
        while (group !== menu && group.parentElement !== menu && group.parentElement.children.length === 1) group = group.parentElement;
        if (group !== menu) group.setAttribute('data-figmod-ai-spare', '');
        continue;
      }
      var style = getComputedStyle(item);
      [['top', before, after], ['bottom', after, before]].forEach(function (edge) {
        var side = edge[0], heir = edge[2];
        if (edge[1] || !heir || !EDGES[side].some(function (property) { return parseFloat(style.getPropertyValue(property)) > 0; })) return;
        EDGES[side].forEach(function (property) { heir.style.setProperty('--figmod-ai-edge-' + property, style.getPropertyValue(property)); });
        heir.setAttribute('data-figmod-ai-edge', ((heir.getAttribute('data-figmod-ai-edge') || '') + ' ' + side).trim());
      });
    }
  }

  // Marks the controls in what has just come into the page, or in all of it.
  function markAI(root) {
    var controls = root.querySelectorAll(AI_CONTROLS), menus = root.querySelectorAll('[role="menu"]');
    for (var i = 0; i < controls.length; i++) setAttr(controls[i], 'data-figmod-ai', aiControl(controls[i]));
    if (root.matches(AI_CONTROLS)) setAttr(root, 'data-figmod-ai', aiControl(root));
    var menu = root.closest('[role="menu"]');
    if (menu) trimMenu(menu);
    for (i = 0; i < menus.length; i++) trimMenu(menus[i]);
  }

  // Figma draws them when the selection changes or a menu opens, with no other sign, so the
  // page is watched while any AI feature is hidden. They are marked as the page changes and
  // not a frame later, when they would have been seen first. All of the page is gone over
  // when the settings change, for what was there already and for the separators.
  function syncAI() {
    var wanted = (settings.withoutAI || []).length > 0;
    if (wanted && !aiWatch) {
      aiWatch = new MutationObserver(function (changes) {
        for (var i = 0; i < changes.length; i++) {
          for (var j = 0; j < changes[i].addedNodes.length; j++) {
            if (changes[i].addedNodes[j].nodeType === 1) markAI(changes[i].addedNodes[j]);
          }
        }
        syncAssistant();
      });
      aiWatch.observe(document.documentElement, { childList: true, subtree: true });
    } else if (!wanted && aiWatch) {
      aiWatch.disconnect();
      aiWatch = null;
    }
    if (wanted) markAI(document.documentElement);
  }

  // ---- the loading mark --------------------------------------------------------------------
  // While a file loads Figma shows its logo over a bar, in a column with a test id
  // (`file-load-logo`): the logo's block first, then the bar's (seen live, 21 December 2026;
  // the classes are atomic and say nothing). The block is marked, which has the stylesheet not
  // display what Figma drew in it (section 8), and Figmod's mark is put in it: as it comes
  // into the page, in the observer's own callback, so that it is there before a frame is
  // drawn. React makes the block again for each load, and it is marked again. The mark's four
  // lines are the website's, in the order they are written in.
  var MARK_LINES = [
    'M62.4783 9C73.2702 10.072 83.7728 14.739 92.0398 23.0059L171.668 102.635C172.843 103.81 173.946 105.031 174.976 106.291H57.5475C45.8451 106.291 35.1085 102.158 26.7159 95.2732L23.2442 91.8015C9.12789 77.6851 5.50333 57.0523 12.366 39.587C19.5366 21.6628 37.0629 9.00022 57.5475 9H62.4783Z',
    'M216.353 9C243.219 9 264.998 30.7796 264.999 57.6456C264.999 84.5119 243.219 106.291 216.353 106.291H174.983C173.953 105.031 172.85 103.81 171.675 102.635L92.0469 23.0059C83.7821 14.7414 73.283 10.0746 62.4941 9.00109L216.353 9Z',
    'M174.979 106.279C190.596 125.386 189.494 153.595 171.673 171.417C152.675 190.414 121.874 190.414 102.877 171.417L26.7197 95.261C35.1123 102.146 45.8501 106.279 57.5524 106.279H174.979Z',
    'M57.9152 264.997C31.0489 264.997 9.26953 243.202 9.26953 216.318V197.466C9.26953 170.581 31.0489 148.787 57.9152 148.787C84.7814 148.787 106.561 170.581 106.561 197.466V216.318C106.561 243.202 84.7814 264.997 57.9152 264.997Z'
  ];
  var LOADER = '[data-testid="file-load-logo"]';

  function loadingMark() {
    var svg = 'http://www.w3.org/2000/svg';
    var mark = document.createElementNS(svg, 'svg');
    mark.setAttribute('data-figmod-mark', '');
    mark.setAttribute('viewBox', '0 0 274 274');
    mark.setAttribute('aria-hidden', 'true');
    // The lines, and over them the lights at their heads, blurred as one by the website's
    // filter (components/glass-logo.tsx): a wide halo twice under a tighter one, lifted. Its
    // box is the mark's and not a dash's. Two marks in a page would have the same filter
    // under the one id, which is as good.
    function element(name, attributes) {
      var made = document.createElementNS(svg, name);
      Object.keys(attributes).forEach(function (key) { made.setAttribute(key, attributes[key]); });
      return made;
    }
    var filter = element('filter', { id: 'figmod-mark-glow', filterUnits: 'userSpaceOnUse', x: '-274', y: '-274', width: '822', height: '822', 'color-interpolation-filters': 'sRGB' });
    filter.appendChild(element('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: '40', result: 'halo' }));
    filter.appendChild(element('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: '14', result: 'core' }));
    var merge = element('feMerge', { result: 'glow' });
    ['halo', 'halo', 'core'].forEach(function (name) { merge.appendChild(element('feMergeNode', { in: name })); });
    filter.appendChild(merge);
    var lift = element('feComponentTransfer', { in: 'glow' });
    lift.appendChild(element('feFuncA', { type: 'linear', slope: '2.2' }));
    filter.appendChild(lift);
    mark.appendChild(filter);
    var lights = element('g', { filter: 'url(#figmod-mark-glow)' });
    [mark, lights].forEach(function (holder) {
      MARK_LINES.forEach(function (line, index) {
        var path = document.createElementNS(svg, 'path');
        path.setAttribute('d', line);
        path.setAttribute('pathLength', '1');
        path.style.setProperty('--figmod-mark-line', String(index));
        holder.appendChild(path);
      });
    });
    mark.appendChild(lights);
    return mark;
  }

  // The mark's colour is the stylesheet's, the token Figma's own logo is drawn in, and none is
  // given it here: one read from the logo as it came stayed as it was when the theme turned
  // after it, black on a dark page.
  function markLoading(root) {
    if (!root.querySelectorAll || document.documentElement.hasAttribute('data-figmod-off')) return;
    var within = root.closest(LOADER);
    var loaders = within ? [within] : root.querySelectorAll(LOADER);
    Array.prototype.forEach.call(loaders, function (loader) {
      var logo = loader.firstElementChild;
      // The column is the logo's block and the bar's: a first child with the bar in it, or
      // one that is ours already, is not a logo to take the place of.
      if (!logo || logo.querySelector('[data-testid="file-progress-bar"], [data-figmod-mark]')) return;
      logo.setAttribute('data-figmod-loading', '');
      logo.appendChild(loadingMark());
    });
  }

  new MutationObserver(function (changes) {
    for (var i = 0; i < changes.length; i++) {
      for (var j = 0; j < changes[i].addedNodes.length; j++) {
        if (changes[i].addedNodes[j].nodeType === 1) markLoading(changes[i].addedNodes[j]);
      }
    }
  }).observe(document.documentElement, { childList: true, subtree: true });

  // ---- corner radius ----------------------------------------------------------------------
  // The setting moves Figma's three corner tokens (section 9 of the stylesheet), and most of
  // Figma's interface reads them. The rest has its corners written out as lengths, 5px or
  // .3125rem, under class names that change with every build: icon buttons, the rows of the
  // Variables window, the file browser's cards (all seen live with Sharp on). So Figma's own
  // stylesheets are read here, in the page, and each rule with such a corner is given a rule
  // of ours beside it, under the setting's attribute, with the token of that size in the
  // length's place. Nothing of Figma's names is kept, and nothing is done while the corners
  // are Figma's own.
  //
  // A corner is taken for a token's by its size: up to 3px small, up to 7px medium, up to
  // 13px large, which is Figma's largest. Longer ones are left, and so is a corner that is
  // half the box its own rule gives it or more: those are round by nature, a dot or an
  // avatar, which the setting leaves alone. A scroll bar's thumb is left for the same reason.
  var CORNERS = ['border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius'];
  var CORNER_GATE = 'html[data-figmod-corners]:not([data-figmod-off])';
  var CORNER_GATE_SHARP = 'html[data-figmod-corners="sharp"]:not([data-figmod-off])';
  var cornerSheets = new WeakMap(), cornerRules = {}, cornerStyle = null;

  function cornerLength(value) {
    var length = /^(\d*\.?\d+)(px|rem)$/.exec(value);
    return length ? parseFloat(length[1]) * (length[2] === 'rem' ? 16 : 1) : null;
  }

  // What a rule of Figma's is to have beside it, as text, or nothing.
  function cornerRule(rule) {
    if (/figmod|::-webkit-scrollbar/.test(rule.selectorText)) return '';
    var style = rule.style, width = cornerLength(style.width), height = cornerLength(style.height);
    var least = width && height ? Math.min(width, height) : width || height, lines = [];
    CORNERS.forEach(function (corner) {
      var length = cornerLength(style.getPropertyValue(corner).trim());
      if (!length || length < 1 || length > 13 || (least && length * 2 >= least)) return;
      var token = length <= 3 ? 'small' : length <= 7 ? 'medium' : 'large';
      lines.push(corner + ':var(--radius-' + token + ')' + (style.getPropertyPriority(corner) ? '!important' : ''));
    });
    // Nested, so that each of the rule's selectors is under the gate, a pseudo-element's too.
    if (!lines.length) return '';
    // Rounded leaves the small corners as Figma has them, so a rule that has only those is
    // for Sharp alone: under Rounded it would make 2px of a corner of 1px or 3px.
    var gate = lines.every(function (line) { return line.indexOf('--radius-small') > 0; }) ? CORNER_GATE_SHARP : CORNER_GATE;
    return gate + '{' + rule.selectorText + '{' + lines.join(';') + '}}';
  }

  // The same for every rule of a list, those inside a condition under that condition again.
  // A layer is not said again: ours are to outrank what is in it.
  function cornerTexts(rules, out) {
    for (var i = 0; i < rules.length; i++) {
      var rule = rules[i];
      if (rule.selectorText && rule.style) {
        if (rule.style.borderTopLeftRadius || rule.style.borderBottomRightRadius || rule.style.borderTopRightRadius || rule.style.borderBottomLeftRadius) {
          var text = cornerRule(rule);
          if (text) out.push(text);
        }
      } else if (rule.cssRules && !(rule instanceof CSSKeyframesRule)) {
        var inner = [];
        cornerTexts(rule.cssRules, inner);
        var condition = rule instanceof CSSMediaRule ? '@media ' : rule instanceof CSSSupportsRule ? '@supports '
          : window.CSSContainerRule && rule instanceof CSSContainerRule ? '@container ' : null;
        if (condition) inner = inner.length ? [condition + rule.conditionText + '{' + inner.join('') + '}'] : [];
        Array.prototype.push.apply(out, inner);
      }
    }
  }

  // Each second while the setting is on. A sheet is read again only when it has a rule more
  // or fewer than when it was last read: Figma loads sheets as it goes, and writes rules into
  // one of its own as components are first shown.
  function syncCorners() {
    if (settings.cornerRadius !== 'sharp' && settings.cornerRadius !== 'rounded') return;
    for (var i = 0; i < document.styleSheets.length; i++) {
      var sheet = document.styleSheets[i], rules;
      if (sheet.ownerNode && /^figmod/.test(sheet.ownerNode.id || '')) continue;
      try { rules = sheet.cssRules; } catch (e) { continue; }
      if (cornerSheets.get(sheet) === rules.length) continue;
      cornerSheets.set(sheet, rules.length);
      var texts = [];
      cornerTexts(rules, texts);
      texts.forEach(function (text) {
        if (cornerRules[text]) return;
        cornerRules[text] = true;
        if (!cornerStyle) {
          cornerStyle = document.createElement('style');
          cornerStyle.id = 'figmod-corners';
          (document.head || document.documentElement).appendChild(cornerStyle);
        }
        try { cornerStyle.sheet.insertRule(text, cornerStyle.sheet.cssRules.length); } catch (e) {}
      });
    }
  }

  // ---- plugins -----------------------------------------------------------------------------
  // A plugin's script (plugins/<id>/plugin.js) is put after this one by the proxy, in an element
  // of its own, as a function handed to window.__figmodPlugin. Nothing of it runs until the
  // plugin is turned on: then the function is called, once, with the object the plugin knows
  // as `figmod`, on which it names what starts it and what stops it,
  //   figmod.plugin({ start: function () { … }, stop: function () { … } });
  // and those are called as the settings turn it on and off. A changed option stops it and
  // starts it again. It starts where this script does, before the page has a <body> and
  // seconds before an editor is up, so what it needs it waits for: figmod.observe(fn) calls fn
  // as the page changes, and is ended for it when it stops. figmod.options is a copy of what
  // its options are set to, made each time it starts. Whatever a plugin throws is its own.
  //
  // The tab strip is another page, which no plugin's script is in. What a plugin wants shown
  // on this page's tab it says with figmod.tab({ group, image, text }): what the tab belongs
  // to, a picture of that and a character where there is none. It goes to the proxy with the
  // settings' request, the proxy checks it and tells the tab strip, and the plugin's shell.css
  // draws it there. figmod.tab(null) takes it back, and so does the plugin stopping. A note
  // can also carry a level, a whole number from 0 to 100, for a meter drawn there.
  //
  // What is selected a plugin cannot ask Figma: the objects Figma has for layers write to the
  // document as readily as they read it. figmod.selectedText() is what it is given, and no
  // more: the text of the visible text layers in the selection, a string each, with those in
  // the layers selected, or the text highlighted in a layer being edited.
  //
  // figmod.selectedFonts() is the fonts of the same layers, as names: a family, how many
  // layers have it, and its styles, each with its weight and how many layers have that.
  // figmod.selectFont(family, style) has Figma select those of the layers that have a font
  // of that family, or that style of it where one is named, and only on the user's own
  // press of a key or a button.
  //
  // figmod.memory() is how full the file's memory is, as Figma's own warning counts it.
  //
  // figmod.viewingHistory() is whether the file is in version history, where nothing can be
  // edited.
  //
  // figmod.show(view) has Figma show a view of the file, by the action its own button for
  // it runs: 'present', the prototype in a tab of its own, or 'preview', the prototype
  // beside the canvas. Those two and no others: what Figma's actions can do is everything
  // its menus can, editing a file among it, so a plugin names a view from a list kept here
  // and never an action. It answers whether the action was run.
  //
  // figmod.canExpandLayers() is whether a layer the Layers panel lists is collapsed.
  // figmod.expandLayers() has Figma expand every layer of the page, as ⌥ and a click on a
  // layer's arrow expands that one with all that is in it, and only on the user's own press
  // of a key or a button.
  //
  // figmod.fourCorners(on) has Figma show a field for each of the four corners in the
  // Appearance section, or the one field alone, as its own button there does.
  // figmod.cornerSmoothing() is how smooth the corners of the selected layers are, and
  // figmod.setCornerSmoothing(value, commit) has Figma give them a smoothness, as its own
  // window for it does, and only while the user presses a key or a button. It changes
  // the selected layers, as chooseFont does, and by Figma's own call.
  //
  // figmod.framePresets() is the list of sizes Figma offers for a new frame while its Frame
  // tool is the one in hand, every group of them, open or not: [{ group, name, width,
  // height }], or null while the list is not in the page. figmod.chooseFramePreset(n) has
  // Figma make a frame of the nth, as a click on its row does, and only on the user's own
  // press of a key or a button.
  //
  // figmod.pages() is the file's pages as the left panel lists them, dividers left out:
  // [{ name, current }], or null while that list is not in the page or its rows cannot be
  // read. figmod.showPage(n) has
  // Figma go to the nth, as a click on its row does, and only on the user's own press of a
  // key or a button. It changes which page is shown and nothing in the file.
  //
  // figmod.chooseFont(family) has Figma's font picker, while it is open, give the selected
  // text that family, as a click on its row does, and only on the user's own press of a key
  // or a button.
  // figmod.previewFont(family) has the picker show the text in that family without
  // choosing it, as it does for the row under the pointer, and previewFont(null) ends that.
  //
  // figmod.exportDefaults({ vector, frame, image, text }) names what the Export section's
  // "+" is to add for each kind of layer, { format, size }: the format 'png', 'jpg', 'svg'
  // or 'pdf', and for the first two a size as Figma's own row takes one typed ('2x', '512w',
  // '1080h'), or none. It is the one thing a plugin can have changed in what is written to a
  // document, and it is Figma that writes it, on the user's own click (see the Export
  // panel, below).
  //
  // figmod.exportFormats({ formats, quality }) has the Export section offer formats Figma
  // has none of, where there is a Mac app to save them: those named of 'webp', 'avif',
  // 'tiff', 'bmp', 'heic' and 'heif', at that quality, 1 to 100, for the ones that have one. A row in one of them is a PNG
  // row in the file, marked by its suffix, and that is written by Figma, on the user's own
  // choice in the row's menu.
  //
  // figmod.exportNames(rule) has what Figma exports saved under names the plugin says: rule
  // is a function, given a file's path as Figma names it, without the extension, which
  // answers the path to save it under (see Export names, below).
  var plugins = {};
  // Figma's own way to the scene, once found, and when it was last looked for. Not looked for
  // until the engine is up: the module loader gives up for the page if asked before then.
  var scene = null, sceneSought = 0;
  // The most layers gone through for a plugin at a time, so that a page selected whole does
  // not hold the page up.
  var LAYERS = 2000;

  // The function Figma's interface gets the scene from, getActiveTSSceneGraph, which one of
  // its modules exports under that name, or null while it is not to be had. Taken from what
  // the loader has already run where it says what that is, and looked for again no sooner
  // than five seconds on: the search reads every module's text.
  function figmaScene() {
    if (scene || !bindings || Date.now() - sceneSought < 5000) return scene;
    sceneSought = Date.now();
    try {
      var load = figmaModules(), ids = load ? Object.keys(load.m) : [];
      for (var i = 0; i < ids.length && !scene; i++) {
        if (String(load.m[ids[i]]).indexOf('getActiveTSSceneGraph:') < 0) continue;
        var run = load.c ? load.c[ids[i]] && load.c[ids[i]].exports : load(ids[i]);
        if (run && typeof run.getActiveTSSceneGraph === 'function') scene = run.getActiveTSSceneGraph;
      }
    } catch (e) {}
    return scene;
  }

  // Figma's own wrapper for a change the user makes, once found, and when it was last looked
  // for: a function with one of the same for each kind of change (user, system, autosave…),
  // which opens an edit of that kind in the engine under a name, runs what it is handed and
  // closes it. It is in the module that reports a listener for an edit's close that threw,
  // and is told by having autosave, which the one beside it, that only wraps, has not.
  // Looked for as the scene is.
  var edits = null, editsSought = 0;

  function figmaEdits() {
    if (edits || !bindings || Date.now() - editsSought < 5000) return edits;
    editsSought = Date.now();
    try {
      var load = figmaModules(), ids = load ? Object.keys(load.m) : [];
      for (var i = 0; i < ids.length && !edits; i++) {
        if (String(load.m[ids[i]]).indexOf('editScopeCloseListener') < 0) continue;
        var run = load.c ? load.c[ids[i]] && load.c[ids[i]].exports : load(ids[i]);
        Object.keys(run || {}).forEach(function (name) {
          var made = run[name];
          if (typeof made === 'function' && typeof made.user === 'function' && typeof made.autosave === 'function') edits = made;
        });
      }
    } catch (e) {}
    return edits;
  }

  // { text: [the characters of each visible text layer selected or in what is selected],
  // more: whether there were layers left when it stopped }, or null where there is no editor
  // or the scene is not to be had. Of a layer only four things are read, each a getter that
  // Figma's own code reads the same way: whether it shows, its type, what is in it, and a
  // text layer's characters. Nothing is ever set on one, and none leaves this function.
  // While text is being edited with some of it highlighted, the text is that part alone: the
  // page says which layer and from where to where (getSelectedTextRange, a reader too).
  function selectedText() {
    try {
      var get = figmaScene(), graph = get && get();
      if (!graph) return null;
      var layers = graph.getDirectlySelectedNodes().slice(), text = [];
      var page = graph.getCurrentPage(), range = page && page.getSelectedTextRange();
      if (range && range.end > range.start) {
        for (var n = 0; n < layers.length; n++) {
          if (layers[n].id === range.textNodeId && layers[n].type === 'TEXT') {
            return { text: [String(layers[n].characters).slice(range.start, range.end)], more: false };
          }
        }
      }
      for (var at = 0; at < layers.length && at < LAYERS; at++) {
        var layer = layers[at];
        if (!layer.visible) continue;
        if (layer.type === 'TEXT') text.push(String(layer.characters));
        else {
          var inside = layer.childrenNodes;
          for (var i = 0; i < inside.length; i++) layers.push(inside[i]);
        }
      }
      return { text: text, more: layers.length > LAYERS };
    } catch (e) { return null; }
  }

  // The visible text layers of the selection, those selected and those in what is selected,
  // gone through as selectedText goes through them: { layers, more }. For the two functions
  // below, and never handed on.
  function textLayers(graph) {
    var layers = graph.getDirectlySelectedNodes().slice(), text = [];
    for (var at = 0; at < layers.length && at < LAYERS; at++) {
      var layer = layers[at];
      if (!layer.visible) continue;
      if (layer.type === 'TEXT') text.push(layer);
      else {
        var inside = layer.childrenNodes;
        for (var i = 0; i < inside.length; i++) layers.push(inside[i]);
      }
    }
    return { layers: text, more: layers.length > LAYERS };
  }

  // The fonts of a text layer, or of a part of it, { family, style, weight } each, read as
  // Figma's own code reads them: fontNameOrMixed and fontWeightOrMixed are the font and its
  // weight for text that is in one, and for text in several the layer is asked for its runs
  // (getStyledTextSegments, a reader: it is handed the names of what to read and hands back
  // a list), each with its fontName and fontWeight. The same objects set a font as readily
  // (set fontName): nothing is assigned.
  function layerFonts(layer, start, end) {
    if (start === undefined) {
      var font = layer.fontNameOrMixed;
      if (font && typeof font === 'object' && typeof font.family === 'string' && typeof font.style === 'string') {
        return [{ family: font.family, style: font.style, weight: layer.fontWeightOrMixed }];
      }
    }
    var read = ['fontName', 'fontWeight'];
    var runs = start === undefined ? layer.getStyledTextSegments(read) : layer.getStyledTextSegments(read, start, end);
    return runs.filter(function (run) {
      return run.fontName && typeof run.fontName.family === 'string' && typeof run.fontName.style === 'string';
    }).map(function (run) {
      return { family: run.fontName.family, style: run.fontName.style, weight: run.fontWeight };
    });
  }

  // { fonts: [{ family, layers, styles: [{ style, weight, layers }] }], more }: the fonts of
  // the selection's text layers, or null as selectedText gives it. A family is listed once,
  // in the order the families are come to, with each style of it that is used, the lightest
  // first and an upright one before a slanted one of its weight, and layers is how many
  // layers have the family, or the style. While text is edited with some of it highlighted,
  // the fonts are those of that part. A plugin gets names and numbers.
  function selectedFonts() {
    try {
      var get = figmaScene(), graph = get && get();
      if (!graph) return null;
      var fonts = [], byFamily = Object.create(null);
      var add = function (found) {
        var counted = Object.create(null);
        found.forEach(function (font) {
          var family = byFamily[font.family];
          if (!family) fonts.push(family = byFamily[font.family] = { family: font.family, layers: 0, styles: [] });
          var style = family.styles.filter(function (known) { return known.style === font.style; })[0];
          if (!style) family.styles.push(style = { style: font.style, weight: typeof font.weight === 'number' ? font.weight : 400, layers: 0 });
          // A layer is counted once for a family and once for a style, however many runs it has.
          var name = font.family + '\n' + font.style;
          if (!counted[font.family]) {
            counted[font.family] = true;
            family.layers++;
          }
          if (!counted[name]) {
            counted[name] = true;
            style.layers++;
          }
        });
      };
      var slanted = function (style) { return /italic|oblique/i.test(style.style) ? 1 : 0; };
      var done = function (more) {
        fonts.forEach(function (family) {
          family.styles.sort(function (a, b) { return a.weight - b.weight || slanted(a) - slanted(b); });
        });
        return { fonts: fonts, more: more };
      };
      var page = graph.getCurrentPage(), range = page && page.getSelectedTextRange();
      if (range && range.end > range.start) {
        var edited = graph.getDirectlySelectedNodes();
        for (var n = 0; n < edited.length; n++) {
          if (edited[n].id === range.textNodeId && edited[n].type === 'TEXT') {
            add(layerFonts(edited[n], range.start, range.end));
            return done(false);
          }
        }
      }
      var text = textLayers(graph);
      text.layers.forEach(function (layer) { add(layerFonts(layer)); });
      return done(text.more);
    } catch (e) { return null; }
  }

  // Has Figma select, of the selection's text layers, those with a font of this family, or
  // with this style of it where one is named, and says whether it did. Only on the user's
  // own press of a key or a button. The layers are found again here, by the names, and the
  // selection is made as Figma's own code makes one from a click (its click on a code
  // layer): inside an edit of the user's, replaceSelection of the engine's SceneGraphHelpers
  // with the ids, and Fullscreen's commit, which is what makes it a step of its own to undo.
  // Without the commit the selection held, but undoing went past it and past the selection
  // before it, to the one before that. Where the wrapper for an edit is not to be had, the
  // selection is made without it, and undoes that way. It changes what is selected and
  // nothing in a layer.
  function selectFont(family, style) {
    try {
      if (typeof family !== 'string' || (style !== undefined && typeof style !== 'string')) return false;
      if (!navigator.userActivation || !navigator.userActivation.isActive) return false;
      var helpers = bindings && bindings.SceneGraphHelpers, get = figmaScene(), graph = get && get();
      if (!graph || !helpers || typeof helpers.replaceSelection !== 'function') return false;
      var ids = textLayers(graph).layers.filter(function (layer) {
        return layerFonts(layer).some(function (font) {
          return font.family === family && (style === undefined || font.style === style);
        });
      }).map(function (layer) { return layer.guid; });
      if (!ids.length) return false;
      var edit = figmaEdits(), engine = bindings.Fullscreen;
      if (edit && engine && typeof engine.commit === 'function') {
        edit.user('select-layers-by-font', function () {
          helpers.replaceSelection(ids, true);
          engine.commit();
        });
      } else helpers.replaceSelection(ids, true);
      return true;
    } catch (e) { return false; }
  }

  // { used, limit }: the bytes of memory the file has in use and the most it may have, or
  // null where there is no engine or it names no limit. It is the pair Figma's own memory
  // warning is worked out from, which reads the same three things every five seconds and
  // warns once one is nine tenths of the other. They are on the engine's CorePerfInfo, where
  // each is a reader that hands back a number. That object also has what resets its counts
  // and what changes how much memory the engine may take: none of those is called.
  function memory() {
    try {
      var info = bindings && bindings.CorePerfInfo, limit = info ? info.getHeapMemoryLimit() : 0;
      return limit > 0 ? { used: info.getTotalUsedHeapMemory() + info.getFileLoadPeakMemoryDeltaBytes(), limit: limit } : null;
    } catch (e) { return null; }
  }

  // Whether the file is in version history, where nothing can be edited: the mode Figma's own
  // Version history action is on in (figmod-tools.js), a getter that hands back a number.
  // False where there is no engine yet.
  function viewingHistory() {
    try { return bindings.AppStateTsApi.topLevelMode() === 1; } catch (e) { return false; }
  }

  // The views a plugin can ask for, each by Figma's action for it. Every one of them shows
  // something and changes nothing in a file: that is what puts an action on this list.
  var VIEWS = { present: 'present-as-prototype', preview: 'toggle-inline-preview' };

  // Runs a view's action, as a button of Figma's would, where Figma says it can be run now.
  // Not before there is an editor: the actions are looked for once for a page, and one
  // asked too soon would have them given up for it.
  function show(view) {
    if (!VIEWS.hasOwnProperty(view) || !bindings) return false;
    try {
      var actions = figmaActions();
      if (!actions || (actions.can && !actions.can(VIEWS[view]))) return false;
      actions.run(VIEWS[view], { source: 'toolbar' });
      return true;
    } catch (e) { return false; }
  }

  // ---- import ----
  // Figma reads no EPS and no PDF: one dropped on the canvas, or pasted, ends in “Files
  // failed to import”, or in word that PDF import is not supported. A plugin can have EPS
  // files read (importEPS), or PDF files (importPDF): each is handed to the proxy, which
  // runs the program an EPS is, or draws a PDF's pages by the same machine, and gives back
  // what was drawn as SVG (proxy/figmod-eps.js, proxy/figmod-pdf.js). Figma is given the SVG
  // in the file's place, one for an EPS and one for each page of a PDF, to import as it
  // imports any SVG: several come in side by side, as several files dropped at once do.
  //
  // Dropped or pasted, files reach Figma's engine by one function of the page's, seen live:
  // `window._fullscreen_.fileArrayToString(files)`, which names each file to the engine. A
  // drop is `HTMLWindow.dropEvent(…, fileArrayToString(files))` and a paste has the engine
  // ask for the clipboard's files, which come by the same function. So that function is
  // stood in for, and where a file goes, how it is undone and what is said of a file Figma
  // cannot read are all Figma's.
  //
  // A drop is not handed on until its files are read. Figma's own drop is already a thing
  // of two parts, the files named and then the engine told (Figma itself reads a dropped
  // folder between the two), so the telling is stood in for too: the files' names are held,
  // the proxy asked for each in turn with the page free meanwhile and Figma's own message
  // with a spinner showing, and then Figma's own function is called as it would have been,
  // with the same place and keys, and the SVG in the files' places. The message stays up
  // until what was dropped is on the page. A paste cannot wait:
  // the engine asks for the clipboard's files in the middle of pasting and has them at
  // once, so there the proxy is asked and waited for, for the time the file takes, which
  // is the one place the page waits on the proxy. A file the proxy cannot read is handed
  // on as it came, and Figma says of it what it says today.
  var importing = null;

  // Whether some running plugin has files of a kind read.
  function reads(kind) {
    return Object.keys(plugins).some(function (id) { return plugins[id].running && plugins[id].imports === kind; });
  }

  // What the proxy made of a file: for an EPS { svg, notes }, for a PDF { pages, notes,
  // left, of }, or of either { error }. `asked` is what is asked of the reading, as the
  // proxy takes it in the request's address. Waited for (`readFile`), or to come
  // (`readFileLater`).
  function readFile(kind, file, asked) {
    try {
      // More than the proxy takes: not sent, to be turned down after the wait of sending it.
      if (file.size > 268435456) return { error: 'too large' };
      var ask = new XMLHttpRequest();
      ask.open('POST', base + '/__figmod/' + kind + (asked || ''), false);
      // As bytes of no type, which the browser sends without first asking the proxy's leave.
      ask.send(new Blob([file]));
      var read = JSON.parse(ask.responseText);
      return read && typeof read === 'object' ? read : { error: 'could not be read' };
    } catch (e) {
      return { error: 'could not be read' };
    }
  }
  function readFileLater(kind, file, asked) {
    var failed = function () { return { error: 'could not be read' }; };
    if (file.size > 268435456) return Promise.resolve({ error: 'too large' });
    return fetch(base + '/__figmod/' + kind + (asked || ''), { method: 'POST', body: new Blob([file]) }).then(function (answer) { return answer.json(); }).then(function (read) { return read && typeof read === 'object' ? read : failed(); }, failed);
  }

  // The parts of a file that were not drawn, as the reader names them: a word each.
  function leftOut(read) {
    return Array.isArray(read.notes) ? read.notes.filter(function (note) { return /^[a-z]{1,12}$/.test(note); }) : [];
  }

  // What Figma is given in an EPS's place, from what the proxy made of it: the files, or
  // none for one that could not be read, and what is to be said of it, if anything.
  function fromEPS(read, file, name) {
    if (typeof read.svg !== 'string') return { files: null, said: name + ' could not be read as EPS' };
    var left = leftOut(read);
    return { files: [new File([read.svg], file.name.replace(/\.eps$/i, '.svg'), { type: 'image/svg+xml' })], said: left.length ? name + ' came in without its ' + left.join(' and ') : null };
  }

  // And in a PDF's: a file a page, named by the page's number where there is more than one.
  function fromPDF(read, file, name) {
    var pages = Array.isArray(read.pages) ? read.pages.filter(function (one) { return one && typeof one.svg === 'string' && one.page > 0; }) : [];
    if (!pages.length) return { files: null, said: name + (/needs a password/.test(read.error) ? ' needs a password to open' : ' could not be read as PDF') };
    var left = leftOut(read), lost = left.length ? ['its ' + left.join(' and ')] : [];
    if (read.left > 0) lost.push(read.left + ' of its ' + (read.of > 0 ? read.of + ' ' : '') + 'pages');
    var stem = file.name.replace(/\.pdf$/i, ''), many = read.of > 1 || pages.length > 1;
    return {
      files: pages.map(function (one) { return new File([one.svg], stem + (many ? ' ' + one.page : '') + '.svg', { type: 'image/svg+xml' }); }),
      said: lost.length ? name + ' came in without ' + lost.join(', and ') : null
    };
  }

  // A page of a PDF comes on white paper unless the plugin that has PDFs read asks for
  // none, and its text as the outlines of its letters unless it asks for text.
  function askedOfPDF() {
    var how = function (name) { return Object.keys(plugins).some(function (id) { return plugins[id].running && plugins[id].imports === 'pdf' && plugins[id][name]; }); };
    var asked = [];
    if (how('importsBare')) asked.push('paper=0');
    if (how('importsText')) asked.push('text=editable');
    return asked.length ? '?' + asked.join('&') : '';
  }

  var IMPORTS = [
    { kind: 'eps', is: /\.eps$/i, asked: function () { return ''; }, from: fromEPS },
    { kind: 'pdf', is: /\.pdf$/i, asked: askedOfPDF, from: fromPDF }
  ];
  // How a file is to be read, if it is one some running plugin has read.
  function readBy(file) {
    if (!file || typeof file.name !== 'string') return null;
    for (var i = 0; i < IMPORTS.length; i++) if (IMPORTS[i].is.test(file.name) && reads(IMPORTS[i].kind)) return IMPORTS[i];
    return null;
  }
  var shortName = function (file) { return file.name.length > 40 ? file.name.slice(0, 39) + '…' : file.name; };

  // The files with SVG in the place of each EPS and each PDF that is to be read and could
  // be, the proxy waited for. Whatever goes wrong here, Figma is given the files as they
  // came: this runs inside Figma's own handling of a paste, which is not to be stopped by it.
  function withFilesRead(files) {
    try {
      if (!files || !Array.prototype.some.call(files, readBy)) return files;
      var out = [];
      Array.prototype.forEach.call(files, function (file) {
        var by = readBy(file), made = by ? by.from(readFile(by.kind, file, by.asked()), file, shortName(file)) : null;
        if (made && made.said) say(made.said);
        if (made && made.files) Array.prototype.push.apply(out, made.files); else out.push(file);
      });
      return out;
    } catch (e) {
      return files;
    }
  }

  // Figma's own message with a spinner, which it shows while a dropped picture is added
  // ("Adding image…"), for as long as files are read and until what came of them is on
  // the page. Figma keeps that message by one object, which counts the pictures being
  // added and has two functions of its own to put the message up, with any words, and to
  // take it down: those two are called, and the count is left alone. The object is in the
  // module that names both, and is told by having them. So where Figma goes on to add the
  // files' own pictures, its message takes this one's place and its ending ends both.
  var loading = null, loadingSought = 0;

  function figmaLoading() {
    if (loading || Date.now() - loadingSought < 5000) return loading;
    loadingSought = Date.now();
    try {
      var load = figmaModules(), ids = load ? Object.keys(load.m) : [];
      for (var i = 0; i < ids.length && !loading; i++) {
        var text = String(load.m[ids[i]]);
        if (text.indexOf('startLoadingImage') < 0 || text.indexOf('pendingImageCount') < 0) continue;
        var made = load(ids[i]);
        Object.getOwnPropertyNames(made || {}).forEach(function (name) {
          var one = made[name];
          if (one && typeof one.queueBell === 'function' && typeof one.dequeueBell === 'function') loading = one;
        });
      }
    } catch (e) {}
    return loading;
  }
  function reading(text) {
    try { var bell = figmaLoading(); if (bell) bell.queueBell(text, 300); } catch (e) {}
  }
  function readingOver() {
    try { var bell = figmaLoading(); if (bell) bell.dequeueBell(); } catch (e) {}
  }

  // What is on the page and what is selected, as a word to tell one moment from another
  // by: Figma selects what it has just brought in.
  function pageNow() {
    try {
      var get = figmaScene(), graph = get && get(), page = graph && graph.getCurrentPage();
      if (!page) return null;
      return page.childrenNodes.length + ' ' + graph.getDirectlySelectedNodes().map(function (node) { return node.id; }).join(',');
    } catch (e) { return null; }
  }

  // A drop whose files are being read: each in turn, and then Figma's own telling of the
  // engine, as it would have been. The message stays until what was dropped shows, which
  // the engine takes a while over for a long file, or for half a minute at the most.
  // Whatever goes wrong, the engine is told of the files as they came.
  function dropLater(self, tell, args, held) {
    var files = held.files, out = [], said = null, at = 0, read = 0;
    var toRead = files.filter(readBy);
    reading(toRead.length === 1 ? 'Importing ' + shortName(toRead[0]) : 'Importing ' + toRead.length + ' files');
    var over = function () { readingOver(); if (said) say(said); };
    var finish = function (given) {
      var before = pageNow(), began = Date.now();
      try { tell.call(self, args[0], args[1], args[2], args[3], held.name.call(held.app, given)); } catch (e) {}
      if (!read || before === null) return over();
      var wait = setInterval(function () {
        if (pageNow() === before && Date.now() - began < 30000) return;
        clearInterval(wait);
        over();
      }, 200);
      return undefined;
    };
    var next = function () {
      try {
        if (at >= files.length) return finish(out);
        var file = files[at++], by = readBy(file);
        if (!by) { out.push(file); return next(); }
        return readFileLater(by.kind, file, by.asked()).then(function (answer) {
          var made = by.from(answer, file, shortName(file));
          if (made.said) said = made.said;
          if (made.files) { read++; Array.prototype.push.apply(out, made.files); } else out.push(file);
          next();
        }, function () { out.push(file); next(); });
      } catch (e) {
        return finish(files);
      }
    };
    next();
  }

  // Three of Figma's functions are stood in for while a plugin has files read: the one that
  // names files to the engine, and the engine's own for a drop and for the clipboard, which
  // are how it is known what the names are wanted for.
  function syncImport() {
    var wanted = Object.keys(plugins).some(function (id) { return plugins[id].running && plugins[id].imports; });
    var app = window._fullscreen_, engine = bindings && bindings.HTMLWindow;
    if (!app || typeof app.fileArrayToString !== 'function' || !engine || typeof engine.dropEvent !== 'function' || typeof engine.clipboardEvent !== 'function') return;
    if (wanted && !(importing && app.fileArrayToString === importing.ours.name && engine.dropEvent === importing.ours.drop && engine.clipboardEvent === importing.ours.paste)) {
      if (importing) letGoOfImport(app, engine);
      var real = { name: app.fileArrayToString, drop: engine.dropEvent, paste: engine.clipboardEvent }, state = { pasting: 0, held: null };
      var ours = {
        // In a paste the files are read at once. Otherwise they are named as they came and
        // kept, for a drop that follows in the same turn to have read.
        name: function (files) {
          if (state.pasting) return real.name.call(this, withFilesRead(files));
          var named = real.name.call(this, files);
          try { state.held = files && Array.prototype.some.call(files, readBy) ? { files: Array.prototype.slice.call(files), named: named, name: real.name, app: this } : null; } catch (e) { state.held = null; }
          return named;
        },
        drop: function (view, x, y, modifiers, named) {
          var held = state.held;
          state.held = null;
          if (!held || held.named !== named) return real.drop.apply(this, arguments);
          return dropLater(this, real.drop, [view, x, y, modifiers], held);
        },
        paste: function () {
          state.pasting++;
          try { return real.paste.apply(this, arguments); } finally { state.pasting--; }
        }
      };
      importing = { real: real, ours: ours };
      app.fileArrayToString = ours.name; engine.dropEvent = ours.drop; engine.clipboardEvent = ours.paste;
    } else if (!wanted && importing) {
      letGoOfImport(app, engine);
    }
  }
  function letGoOfImport(app, engine) {
    if (app.fileArrayToString === importing.ours.name) app.fileArrayToString = importing.real.name;
    if (engine.dropEvent === importing.ours.drop) engine.dropEvent = importing.real.drop;
    if (engine.clipboardEvent === importing.ours.paste) engine.clipboardEvent = importing.real.paste;
    importing = null;
  }

  // ---- size limits ----
  // A layer's min and max width and height are one row of the Design panel's Layout section,
  // and which of the four it shows is a piece of the panel's own state, all hidden until the
  // W or H field's toggle shows an axis's and put away again as Figma likes. Read in Figma's
  // code (30 December 2026), with two ways to have them stay:
  //
  //   - Figma has built it and left it off. The row asks one of Figma's feature gates,
  //     and with a yes shows every limit that has a value, whatever its state says. The
  //     gates are asked of one object, by a function looked up on it at each asking.
  //   - The state is an atom in the store Figma hands its interface: { width: { min, max },
  //     height: { min, max } }. All true, the row has all four fields, set or not.
  //
  // So for a plugin the gate is answered yes here, every other gate's answer being Figma's
  // as it came, or the atom is held all true through Figma's own changes to it. Nothing is
  // drawn here and nothing set in a file: the fields and what is typed in them are Figma's.
  //
  // The gate, the store and the atom are found through the module loader, by what their
  // modules say and what they are, and only with an editor up.
  var LIMITS_GATE = 'tl_always_show_min_max_controls';
  // Figma's parts, once looked for: { flags, store, atom }, each null where not found, and
  // whether that was with Figma's interface drawn, after which they are not looked for again.
  var limitsFigma = null, limitsLooked = false;
  // Whether Figma's answer to its gates is stood in for, and the end of the watch on the
  // atom while it is held.
  var limitsGate = false, limitsHeld = null;

  // Whether a value is the panel's state for the row: the four limits, each shown or not.
  function isLimitsState(value) {
    var axis = function (a) { return !!a && typeof a.min === 'boolean' && typeof a.max === 'boolean'; };
    return !!value && axis(value.width) && axis(value.height);
  }

  // Figma's flags object, its store and the row's atom. Each is in the one module that has
  // a text of its own: the flags' class has both functions named here, the store's its two
  // lists, and the atom's the name of a menu item of the row's. An export is told by what it
  // is, and the atom, of the atoms its module has, by its value in the store.
  //
  // Looked for as soon as there is an engine, which is before Figma's interface is drawn, so
  // that the fields are there when the panel first is; and once more when the interface is
  // drawn, where the first look was too soon for some part. Never after that.
  function figmaLimits() {
    var whole = limitsFigma && limitsFigma.flags && limitsFigma.store && limitsFigma.atom;
    if (whole || (limitsFigma && limitsLooked)) return limitsFigma;
    var drawn = toolRows().length > 0;
    if (limitsFigma && !drawn) return limitsFigma;
    limitsLooked = drawn;
    limitsFigma = { flags: null, store: null, atom: null };
    try {
      var load = figmaModules(), atoms = [];
      var each = function (id, fn) {
        var exports = load(id);
        Object.keys(exports).forEach(function (name) { try { fn(exports[name]); } catch (e) {} });
      };
      Object.keys(load.m).forEach(function (id) {
        var source = String(load.m[id]);
        if (source.indexOf('updateFeatureGateForTesting(') >= 0 && source.indexOf('setDelegate(') >= 0) {
          each(id, function (x) { if (x && typeof x.getFeatureGate === 'function' && typeof x.setDelegate === 'function') limitsFigma.flags = x; });
        } else if (source.indexOf('rerenderAtomsProviders=') >= 0) {
          each(id, function (x) { if (x && x.jotaiAtomStore && typeof x.get === 'function' && typeof x.set === 'function' && typeof x.sub === 'function') limitsFigma.store = x; });
        } else if (source.indexOf('"remove-min-and-max"') >= 0) {
          each(id, function (x) { if (x && typeof x.read === 'function' && typeof x.write === 'function') atoms.push(x); });
        }
      });
      var store = limitsFigma.store;
      if (store) atoms.forEach(function (atom) { if (!limitsFigma.atom && isLimitsState(store.get(atom))) limitsFigma.atom = atom; });
    } catch (e) {}
    return limitsFigma;
  }

  // The atom all true, where it is not: Figma's toggles and a limit removed each hide a field.
  // Figma's store calls this as the atom changes, in the middle of its own write, so nothing
  // is thrown from here.
  function holdLimits() {
    try {
      var store = limitsFigma.store, atom = limitsFigma.atom, shown = store.get(atom);
      if (isLimitsState(shown) && shown.width.min && shown.width.max && shown.height.min && shown.height.max) return;
      store.set(atom, { width: { min: true, max: true }, height: { min: true, max: true } });
    } catch (e) {}
  }

  // The row asks the gate as it is drawn, and nothing has it drawn again when the answer
  // changes: a layer already selected would keep its row as it was until the panel next
  // changed. So the row's state is written anew, one of the four turned and then the whole
  // put back as it was, in the same turn. Figma's hooks go by which object the state is, and
  // the row and the W and H fields are all that read it (read in Figma's code): they are
  // drawn once more, with nothing changed.
  function redrawLimits() {
    try {
      var store = limitsFigma.store, atom = limitsFigma.atom, was = store.get(atom);
      if (!isLimitsState(was)) return;
      store.set(atom, { width: { min: !was.width.min, max: was.width.max }, height: { min: was.height.min, max: was.height.max } });
      store.set(atom, { width: { min: was.width.min, max: was.width.max }, height: { min: was.height.min, max: was.height.max } });
    } catch (e) {}
  }

  // Has Figma as the running plugins ask: all four where any asks for them, else the limits
  // that have a value where one asks for those. Where none asks, the gate is Figma's own
  // function again and the atom is let go at all false, which is how Figma starts it.
  //
  // Asked again with the settings' poll: a plugin starts long before there is an editor.
  function syncLimits() {
    var asked = null;
    Object.keys(plugins).forEach(function (id) {
      var which = plugins[id].running ? plugins[id].limits : null;
      if (which === 'all' || (which === 'set' && !asked)) asked = which;
    });
    if (!bindings || (!asked && !limitsGate && !limitsHeld)) return;
    try {
      var parts = figmaLimits(), flags = parts.flags, answered = limitsGate, held = limitsHeld;
      if (asked === 'set' && flags && !limitsGate) {
        // Figma's own function is kept by the stand-in itself, which answers as Figma
        // does once it is let go: Figma may still hold it after it is off the object.
        var real = flags.getFeatureGate;
        flags.getFeatureGate = function (name) { return (limitsGate && name === LIMITS_GATE) || real.apply(this, arguments); };
        limitsGate = true;
      } else if (asked !== 'set' && limitsGate) {
        delete flags.getFeatureGate;
        limitsGate = false;
      }
      if (asked === 'all' && parts.store && parts.atom && !limitsHeld) {
        holdLimits();
        limitsHeld = parts.store.sub(parts.atom, holdLimits);
      } else if (asked !== 'all' && limitsHeld) {
        limitsHeld();
        limitsHeld = null;
        parts.store.set(parts.atom, { width: { min: false, max: false }, height: { min: false, max: false } });
      }
      // The gate's answer changed and the state was not written for all four: nothing else
      // has the row drawn again.
      if (answered !== limitsGate && held === limitsHeld) redrawLimits();
    } catch (e) {}
  }

  // ---- the Layers panel's layers, expanded ----
  // The Layers panel has a button that collapses every layer and none that expands them.
  // What Figma has is ⌥ and a click on one layer's arrow, which expands it with everything
  // in it: setExpandedRecursive of the engine's SceneGraphHelpers, with the layer and true.
  // Dev Mode's own Collapse button calls the same with the page and false, and Fullscreen's
  // commit after it. Expanding every layer is that with the page and true.
  //
  // The panel's rows are the page's own list of them (orderedLayersPanelChildren: every layer
  // that shows, in order, so nothing inside a collapsed one), and of a row the panel reads
  // whether it has an arrow (shouldShowExpansionToggleInLayersPanel) and whether it is open
  // (isExpandedInLayersPanel). All three are getters.

  // The most rows gone through to say whether one is collapsed. All of them are gone
  // through only where none is, at about a millisecond a thousand, measured.
  var ROWS = 10000;

  // Whether a layer the Layers panel lists is collapsed, or null where there is no editor or
  // the scene is not to be had. A collapsed layer inside a collapsed one is not listed and
  // need not be: the one it is in is. Where there are more rows than are gone through and
  // none of those is collapsed, it cannot be told, and the answer is that one may be.
  function canExpandLayers() {
    try {
      var get = figmaScene(), graph = get && get(), page = graph && graph.getCurrentPage();
      if (!page) return null;
      var rows = page.orderedLayersPanelChildren;
      for (var i = 0; i < rows.length && i < ROWS; i++) {
        var layer = graph.get(rows[i]);
        if (layer && layer.shouldShowExpansionToggleInLayersPanel && !layer.isExpandedInLayersPanel) return true;
      }
      return rows.length > ROWS;
    } catch (e) { return null; }
  }

  // Has Figma expand every layer of the page, as far down as they go, and says whether it
  // was asked to. Only on the user's own press of a key or a button. It changes what the
  // Layers panel shows and nothing in a layer.
  function expandLayers() {
    try {
      if (!navigator.userActivation || !navigator.userActivation.isActive) return false;
      var helpers = bindings && bindings.SceneGraphHelpers, engine = bindings && bindings.Fullscreen;
      var get = figmaScene(), graph = get && get(), page = graph && graph.getCurrentPage();
      if (!page || !helpers || !engine || typeof helpers.setExpandedRecursive !== 'function' || typeof engine.commit !== 'function') return false;
      helpers.setExpandedRecursive(page.guid, true);
      engine.commit();
      return true;
    } catch (e) { return false; }
  }

  // ---- a word kept on a layer ----
  // A plugin can keep one word of its own on a layer, in the file: the name of a colour,
  // say. It is kept the way Figma's own interface keeps a word of its own on a layer ("AAL"
  // on one whose auto layout it suggested): setSharedPluginData, here under Figmod's name
  // and the plugin's id, and read back with getSharedPluginData. So the word goes where the
  // layer goes, into a copy of the layer or of the file, and whoever has the file open with
  // the plugin on has it. A plugin names neither where the word is kept nor a layer: it
  // hands over ids, as a row of the Layers panel has its layer's, and words.
  //
  // Seen live (30 December 2026): a layer of the scene has both functions and parentGuid,
  // its id is the one its row in the Layers panel is named by, and one nothing was kept on
  // answers the empty string. For eleven rows and what each is in, 33 askings, 0.2 ms.
  var WORDS = 'figmod';
  var WORD = /^[a-z][a-z0-9-]{0,31}$/;
  // Whether the user is, at this moment, choosing an item a plugin has in a layer's menu
  // (see chooseLayerMenu, below).
  var layerChoice = false;

  // Whether something of the scene is a layer: the file and its pages are not.
  function isLayer(node) {
    return !!node && node.type !== 'DOCUMENT' && node.type !== 'CANVAS';
  }

  // For each layer named, { word, own, from }: the word the plugin keeps on it, or else on
  // the nearest layer it is in that has one; whether it is the layer's own; and the id of
  // the layer the word comes down from. That is the layer that has it, unless what that
  // layer is in has the same word, by its own or from above, and then it is where that one's
  // comes from: a layer given the word of what it is in is one with it, as a layer given none
  // is, and not a beginning of its own. Null for a layer that has none either way, and null
  // for them all where there is no editor or the scene is not to be had. Two readers of a
  // layer are called and nothing is set; what a layer is in is asked about once, however
  // many of the layers named are in it.
  //
  // With a list of words, only those count: a layer that has another is as one that has
  // none, and has the word of what it is in. So a word a later version of a plugin keeps,
  // which this one does not know, hides nothing of what this one does. A layer that cannot
  // be read is one with no word, and the rest are still answered for.
  function layerWords(key, ids, words) {
    try {
      var get = figmaScene(), graph = get && get();
      if (!graph || !Array.isArray(ids)) return null;
      var counts = function (word) {
        return typeof word === 'string' && WORD.test(word) && (!Array.isArray(words) || words.indexOf(word) >= 0);
      };
      var known = Object.create(null);
      var of = function (id) {
        if (id in known) return known[id];
        var said = null;
        try {
          var layer = graph.get(id);
          if (isLayer(layer)) {
            var word = layer.getSharedPluginData(WORDS, key), above = layer.parentGuid ? of(layer.parentGuid) : null;
            if (counts(word)) said = { word: word, own: true, from: above && above.word === word ? above.from : id };
            else if (above) said = { word: above.word, own: false, from: above.from };
          }
        } catch (e) {}
        return (known[id] = said);
      };
      return ids.slice(0, LAYERS).map(function (id) {
        var said = typeof id === 'string' && id ? of(id) : null;
        return said && { word: said.word, own: said.own, from: said.from };
      });
    } catch (e) { return null; }
  }

  // Keeps a word on each layer named, or with the empty string takes away the one kept,
  // and says whether it was asked to. It is a change to the file, so it is made as Figma's
  // own code makes one of the user's, an edit under a name with a commit in it (see
  // figmaEdits), which is one step to undo; and only as the user chooses an item of the
  // plugin's in a layer's menu, or has just pressed a key or a button (the browser says so
  // for some five seconds after the press), of a word of the form above, and where that way
  // of making an edit was found: nothing is written without it. A layer that will not take
  // a word (the engine says so by throwing) is passed over, and the rest still have theirs.
  // Every layer named is written to, however many: a word kept on some of what was selected
  // and not on the rest, with nothing to say so, would be worse than the wait.
  function keepLayerWord(key, ids, word) {
    try {
      if (!layerChoice && !(navigator.userActivation && navigator.userActivation.isActive)) return false;
      if (word !== '' && !(typeof word === 'string' && WORD.test(word))) return false;
      var get = figmaScene(), graph = get && get(), wrap = figmaEdits(), engine = bindings && bindings.Fullscreen;
      if (!graph || !wrap || !engine || typeof engine.commit !== 'function' || !Array.isArray(ids)) return false;
      var layers = ids.map(function (id) { return typeof id === 'string' && id ? graph.get(id) : null; }).filter(isLayer);
      if (!layers.length) return false;
      // Only a layer whose word is another is written to, and with none such there is no
      // edit at all: an edit that changes nothing is not to be a step to undo. Nor is one
      // committed where no layer took the word.
      var differing = layers.filter(function (layer) {
        try { return layer.getSharedPluginData(WORDS, key) !== word; } catch (e) { return false; }
      });
      if (!differing.length) return true;
      wrap.user('keep-layer-word', function () {
        var kept = 0;
        differing.forEach(function (layer) {
          try { layer.setSharedPluginData(WORDS, key, word); kept++; } catch (e) {}
        });
        if (kept) engine.commit();
      });
      return true;
    } catch (e) { return false; }
  }

  // ---- a layer's menu ----
  // A plugin can have a submenu of its own in the menu a right click on a layer brings up,
  // in the Layers panel or on the canvas, and is told which of its items was chosen, and
  // for which layers.
  //
  // The menu is Figma's own, and so are the items (read in Figma's code, 30 December 2026).
  // Its component has a function, contextMenu, that returns the list of what the menu is to
  // hold each time the menu is drawn, and an item of that list is a name and its words with
  // either children, which is a submenu, or a callback and whether it is ticked, which is a
  // choice. So that function is stood in for, and a submenu of that kind added to what
  // Figma's own returns: Figma draws it, lights it under the pointer, takes the arrow keys,
  // shuts the menu on a choice and runs the callback inside an edit of the user's. An item
  // is named figmod-<plugin>-<item>, which is in its id in the page, for a stylesheet. It
  // is marked as editing, so Figma leaves it out of a file that cannot be changed.
  //
  // The component is none of what Figma's modules hand out, so it is taken from the first
  // menu that opens, by React's record of it: the stand-in is put on its class, for every
  // menu after, and that first menu is drawn again. Drawn again at once, by React's own
  // flushSync, in the turn the menu came into the page: asked for in the ordinary way,
  // React draws it when it next has a moment, and the menu is seen without the submenu
  // first (the owner saw it come a moment late, 31 December 2026). The menu's own
  // selection, which the component is handed, says which layers it is of. It is put beside
  // the items that hide and lock, a layer's state as this is, and where those are not, at
  // the menu's foot.
  var layerMenus = [], layerMenuClass = null, layerMenuOwn = null, layerMenuWatch = null;

  // React's way of drawing at once what it was asked to draw (flushSync, of react-dom),
  // once found, and when it was last looked for: in the module that names itself react-dom.
  // Looked for as the scene is.
  // Not for ever: where three goings through Figma's modules have not found it, it is not
  // there to find, and the first menu is drawn again in the ordinary way.
  var flush = null, flushSought = 0, flushLooks = 0;

  function figmaFlush() {
    if (flush || !bindings || flushLooks >= 3 || Date.now() - flushSought < 5000) return flush;
    flushSought = Date.now();
    try {
      var load = figmaModules(), ids = load ? Object.keys(load.m) : [];
      if (ids.length) flushLooks++;
      for (var i = 0; i < ids.length && !flush; i++) {
        if (String(load.m[ids[i]]).indexOf('react-dom.production.min.js') < 0) continue;
        var run = load.c ? load.c[ids[i]] && load.c[ids[i]].exports : load(ids[i]);
        if (run && typeof run.flushSync === 'function') flush = run.flushSync;
      }
    } catch (e) {}
    return flush;
  }

  // What a plugin asks of a layer's menu, where it is sound: { title, items: [{ id, title }],
  // checked, choose }.
  function layerMenuChecked(plugin, wanted) {
    var worded = function (text) { return typeof text === 'string' && !!text && text.length <= 60; };
    var items = (wanted && Array.isArray(wanted.items) ? wanted.items : []).filter(function (item) {
      return item && typeof item.id === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(item.id) && worded(item.title);
    }).slice(0, 12).map(function (item) { return { id: item.id, title: item.title }; });
    if (!wanted || typeof wanted.choose !== 'function' || !worded(wanted.title) || !items.length) return null;
    return { plugin: plugin, title: wanted.title, items: items, checked: typeof wanted.checked === 'function' ? wanted.checked : null, choose: wanted.choose };
  }

  // A choice of one of a plugin's items: the plugin is told which, and for which layers,
  // while it still asks. It is Figma's menu that calls this and nothing else can, on the
  // user's choice of the item, by a click, the release of a button held or a key. So what
  // the plugin keeps on those layers as it is told is the user's doing (keepLayerWord), with
  // no asking whether a button was just pressed: a release long after its press is none,
  // to the browser, and a choice made that way would be shut away with nothing kept.
  function chooseLayerMenu(wanted, id, ids) {
    if (layerMenus.indexOf(wanted) < 0) return;
    layerChoice = true;
    try { wanted.choose(id, ids.slice()); } catch (e) {}
    layerChoice = false;
  }

  // What Figma's function returned for a menu, with a submenu for each plugin that asks,
  // where the menu is of layers. Whatever goes wrong, Figma's own list. A choice is for
  // every layer the menu is of; the tick, which is asked for at each drawing of the menu,
  // goes by no more of them than are gone through at a time.
  function withLayerMenus(menu, items) {
    try {
      var selection = menu.props && menu.props.sceneGraphSelection;
      var ids = selection && typeof selection === 'object' ? Object.keys(selection) : [];
      if (!layerMenus.length || !ids.length || !Array.isArray(items)) return items;
      var ours = layerMenus.map(function (wanted) {
        var name = 'figmod-' + wanted.plugin, ticked = null;
        try { ticked = wanted.checked ? wanted.checked(ids.slice(0, LAYERS)) : null; } catch (e) {}
        return { name: name, displayText: wanted.title, flags: ['edit'], children: wanted.items.map(function (item) {
          return { name: name + '-' + item.id, displayText: item.title, flags: ['edit'], checked: item.id === ticked, callback: function () { chooseLayerMenu(wanted, item.id, ids); } };
        }) };
      });
      var after = -1;
      items.forEach(function (item, i) {
        if (item && (item.action === 'toggle-locked-for-selected-nodes' || item.action === 'unlock-all')) after = i;
      });
      return after < 0 ? items.concat([{ separator: true }], ours) : items.slice(0, after + 1).concat(ours, items.slice(after + 1));
    } catch (e) { return items; }
  }

  // Takes Figma's menu component from a layer's menu that has just come into the page, if
  // one has, and stands in for its function. An item of that menu has an id that begins
  // with the menu's name, and is looked for in what was added to the page and nowhere
  // else: this is asked at every change to the page until the first of those menus opens,
  // which may be never.
  function findLayerMenu(changes) {
    var ITEM = '[id^="layerMenu-"]', item = null;
    for (var c = 0; c < changes.length && !item && !layerMenuClass; c++) {
      for (var n = 0, added = changes[c].addedNodes; n < added.length && !item; n++) {
        if (added[n].nodeType === 1) item = added[n].matches(ITEM) ? added[n] : added[n].querySelector(ITEM);
      }
    }
    for (var fiber = item && fiberOf(item), up = 0; fiber && up < 200; fiber = fiber.return, up++) {
      var made = fiber.stateNode;
      if (!made || typeof made.contextMenu !== 'function' || typeof made.forceUpdate !== 'function' || !made.props || !('sceneGraphSelection' in made.props)) continue;
      var held = Object.getPrototypeOf(made);
      if (!Object.prototype.hasOwnProperty.call(held, 'contextMenu')) return;
      // The stand-in keeps Figma's function for itself: were something of Figma's to hold
      // the stand-in after it is taken off the class, it would still have Figma's to call.
      var own = held.contextMenu;
      layerMenuClass = held;
      layerMenuOwn = own;
      held.contextMenu = function () { return withLayerMenus(this, own.apply(this, arguments)); };
      layerMenuWatch.disconnect();
      layerMenuWatch = null;
      var drawn = false, draw = function () { drawn = true; made.forceUpdate(); }, now = figmaFlush();
      try { if (now) now(draw); } catch (e) {}
      try { if (!drawn) draw(); } catch (e) {}
      return;
    }
  }

  // While a running plugin asks, the page is watched for the first of those menus, and from
  // then on Figma's function is stood in for. Once none asks it is Figma's own again.
  // React's flushSync is looked for ahead of that first menu, here and with the settings'
  // poll, since a plugin starts before there is an editor to find it in.
  function syncLayerMenu() {
    layerMenus = Object.keys(plugins).filter(function (id) { return plugins[id].running && plugins[id].layerMenu; }).map(function (id) { return plugins[id].layerMenu; });
    if (layerMenus.length && !layerMenuClass) figmaFlush();
    if (layerMenus.length && !layerMenuClass && !layerMenuWatch) {
      layerMenuWatch = new MutationObserver(function (changes) { try { findLayerMenu(changes); } catch (e) {} });
      layerMenuWatch.observe(document.documentElement, { childList: true, subtree: true });
    } else if (!layerMenus.length) {
      if (layerMenuWatch) { layerMenuWatch.disconnect(); layerMenuWatch = null; }
      if (layerMenuClass) { layerMenuClass.contextMenu = layerMenuOwn; layerMenuClass = layerMenuOwn = null; }
    }
  }

  // ---- the Appearance section's corners ----
  // Under Corner radius the Appearance section has a button that shows a field for each of
  // the four corners, and with those a button that opens a window with how smooth the
  // corners are. Both are had here without the buttons.
  //
  // Whether the four fields show Figma's button keeps in two places, read in its code: in
  // the engine, for the file (Fullscreen's setCornerRadiusToolPreferencesForFile), which is
  // read again as the selection changes, and in the panel's own state, which the button is
  // handed the setter of (setRectangleCornerToolIndependentActive). A click sets both. It is
  // the panel's and no layer's: read with a layer selected while the button was pressed,
  // nothing of the layer changed.
  //
  // How smooth the corners are is a layer's cornerSmoothing, from 0 to 1, a getter. Figma's
  // window writes it by one call, updateSelectionProperties of the page's own handle on the
  // engine (window._fullscreen_), with shouldCommit 0 while its slider is dragged and 1 as it
  // is let go, so that a drag is one step to undo.

  // Whether the user holds a button of the pointer down: a slider is dragged for longer
  // than the browser counts a press as just made. The release is still held for what it
  // asks itself, and over once it has been heard. The window losing the focus ends it too,
  // heard on the window alone: a field's own loss of focus, which a press on a slider
  // brings, is not that.
  var holding = false;
  function letGo() {
    setTimeout(function () { holding = false; }, 0);
  }
  window.addEventListener('pointerdown', function (event) { if (event.isTrusted) holding = true; }, true);
  window.addEventListener('pointerup', letGo, true);
  window.addEventListener('pointercancel', letGo, true);
  window.addEventListener('blur', letGo);

  // Has Figma show the four corners' fields, or the one field alone, as its own button
  // does, and says whether it was asked to. Only where that button is in the page and can be
  // pressed.
  function fourCorners(on) {
    try {
      var button = document.querySelector('[data-testid="appearance-panel"] [data-testid="individual-corners-toggle-button"]');
      var engine = bindings && bindings.Fullscreen;
      if (!button || button.getAttribute('aria-disabled') === 'true' || !engine || typeof engine.setCornerRadiusToolPreferencesForFile !== 'function') return false;
      for (var fiber = fiberOf(button), up = 0; fiber && up < 12; fiber = fiber.return, up++) {
        var set = fiber.memoizedProps && fiber.memoizedProps.setRectangleCornerToolIndependentActive;
        if (typeof set !== 'function') continue;
        engine.setCornerRadiusToolPreferencesForFile(!!on);
        set(!!on);
        return true;
      }
    } catch (e) {}
    return false;
  }

  // { value, mixed }: how smooth the corners of the selected layers are, from 0 to 1, and
  // whether they differ, where the value is 0. Null where nothing is selected, or there is
  // no editor.
  function cornerSmoothing() {
    try {
      var get = figmaScene(), graph = get && get();
      if (!graph) return null;
      var layers = graph.getDirectlySelectedNodes(), value = null;
      for (var i = 0; i < layers.length && i < LAYERS; i++) {
        var smooth = layers[i].cornerSmoothing;
        if (typeof smooth !== 'number') continue;
        if (value !== null && smooth !== value) return { value: 0, mixed: true };
        value = smooth;
      }
      return value === null ? null : { value: value, mixed: false };
    } catch (e) { return null; }
  }

  // Has Figma give the selected layers' corners a smoothness, from 0 to 1, as its own
  // window does, and says whether it was asked to. Committed or not, as the caller says: not
  // while a slider is dragged, and at its end. Only while the user presses: has just pressed
  // a key or a button, or holds one down.
  function setCornerSmoothing(value, commit) {
    try {
      if (typeof value !== 'number' || !(value >= 0 && value <= 1)) return false;
      if (!holding && !(navigator.userActivation && navigator.userActivation.isActive)) return false;
      var page = window._fullscreen_;
      if (!bindings || !page || typeof page.updateSelectionProperties !== 'function') return false;
      page.updateSelectionProperties({ cornerSmoothing: Math.round(value * 100) / 100 }, { shouldCommit: commit ? 1 : 0 });
      return true;
    } catch (e) { return false; }
  }

  // ---- the Frame tool's sizes ----
  // With the Frame tool in hand the right panel lists sizes for a new frame, in groups of
  // which one is open at a time. The panel hands each group's list its sizes and one
  // function, onSelectPreset, which a click on a row calls with that row's size and which
  // makes the frame. React keeps what each group was handed whether it is open or not, so
  // all of them are read from the record of what holds the groups, found from the panel's
  // heading upward by the shape of what it was handed.
  //
  // A plugin is given the sizes as words and numbers. The sizes themselves, and the
  // function, stay here: a plugin names one by its place in the list it was last given, and
  // Figma's own function is called with Figma's own size. Only while the browser says the
  // user has just pressed something (a plugin cannot have frames made by itself), and with
  // the list looked for again, so that nothing is called that is no longer in the page.
  var PRESETS_HEAD = '[class*="frame_presets--panelTitleRowOuter--"]';

  // The groups as the panel handed them on: [{ name, sizes, choose }], or null.
  function presetGroups() {
    var head = document.querySelector(PRESETS_HEAD);
    if (!head) return null;
    var key = Object.keys(head).filter(function (k) { return k.indexOf('__reactFiber$') === 0; })[0];
    for (var fiber = key && head[key], up = 0; fiber && up < 12; fiber = fiber.return, up++) {
      var groups = presetGroupsOf(fiber.memoizedProps);
      if (groups) return groups;
      // What holds the groups is beside the heading, under the same record.
      for (var child = fiber.child; child; child = child.sibling) {
        groups = presetGroupsOf(child.memoizedProps);
        if (groups) return groups;
      }
    }
    return null;
  }

  // What a record was handed, if it is the groups: elements whose second part holds a list
  // with sizes and the function that makes a frame of one.
  function presetGroupsOf(props) {
    var held = props && props.children;
    if (!Array.isArray(held) || !held.length) return null;
    var groups = [];
    for (var i = 0; i < held.length; i++) {
      var parts = held[i] && held[i].props && held[i].props.children;
      var list = Array.isArray(parts) && parts[1] && parts[1].props && parts[1].props.children && parts[1].props.children.props;
      if (!list || !Array.isArray(list.framePresets) || typeof list.onSelectPreset !== 'function') return null;
      groups.push({ name: String(held[i].key), sizes: list.framePresets, choose: list.onSelectPreset });
    }
    return groups;
  }

  // Every size as [group, size, choose], in the panel's order.
  function presetList() {
    var groups = presetGroups(), all = [];
    (groups || []).forEach(function (group) {
      group.sizes.forEach(function (size) { all.push([group.name, size, group.choose]); });
    });
    return groups ? all : null;
  }

  function framePresets() {
    try {
      var all = presetList();
      return all && all.map(function (one) {
        var size = one[1];
        return { group: one[0], name: String(typeof size.i18nName === 'function' ? size.i18nName() : size.name), width: Number(size.width), height: Number(size.height) };
      });
    } catch (e) { return null; }
  }

  function chooseFramePreset(n) {
    try {
      var all = navigator.userActivation && navigator.userActivation.isActive ? presetList() : null;
      if (!all || !Number.isInteger(n) || !all[n]) return false;
      all[n][2](all[n][1]);
      return true;
    } catch (e) { return false; }
  }

  // ---- the Pages list ----
  // The left panel lists the file's pages a row each, and every row is in the page whether
  // it is in view or not. A row's element was handed the row itself, with the page's name
  // and whether it is a divider, and the row's button was handed the function a click on it
  // runs: nothing for a divider or a page being renamed, a word that it cannot be had for a
  // page that is not loaded while offline, and otherwise Figma goes to the page. That is
  // which page is shown, and nothing in the file.
  //
  // What an element was handed is read from the element, where React keeps the latest: its
  // record of the element may be the older of the two it has, with a name from before a
  // page was renamed.
  //
  // A plugin is given the names. It names a page by its place in the list it was last
  // given, and the button's own function is called as Figma's own playback of a recorded
  // click calls it: with a stand-in for the event that says no key is held, which is all
  // that is read of it. Only while the browser says the user has just pressed something,
  // and with the rows looked for again, so that nothing is called that is no longer in the
  // page.
  var PAGES = '[data-testid="pagesList"]';
  var PAGE_ROW = PAGES + ' [data-testid="PagesRowWrapper"]';

  function handedTo(el) {
    var key = el && Object.keys(el).filter(function (k) { return k.indexOf('__reactProps$') === 0; })[0];
    return key ? el[key] : null;
  }

  // The pages as the list has them, dividers left out: [{ name, current, go }]. Null where
  // there is no list, or no row of it was handed what a row is: a list that cannot be read
  // is not one with no pages in it.
  function pageRows() {
    var all = [], read = 0;
    [].forEach.call(document.querySelectorAll(PAGE_ROW), function (row) {
      var held = handedTo(row), first = held && [].concat(held.children)[0], page = first && first.props;
      if (!page || typeof page.nodeName !== 'string' || typeof page.isDivider !== 'boolean') return;
      read++;
      var button = row.querySelector('button'), click = (handedTo(button) || {}).onClick;
      if (page.isDivider || typeof click !== 'function') return;
      all.push({ name: page.nodeName, current: button.getAttribute('aria-current') === 'page', go: click });
    });
    return read ? all : null;
  }

  function pages() {
    try {
      var rows = pageRows();
      return rows && rows.map(function (row) { return { name: row.name, current: row.current }; });
    } catch (e) { return null; }
  }

  function showPage(n) {
    try {
      var rows = navigator.userActivation && navigator.userActivation.isActive ? pageRows() : null;
      if (!rows || !Number.isInteger(n) || !rows[n]) return false;
      rows[n].go({ altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, preventDefault: function () {}, stopPropagation: function () {} });
      return true;
    } catch (e) { return false; }
  }

  // Figma's font picker, while it is open: { props, apply, flag, selected }, or null. props
  // are what its component was handed, the fonts it has and onFontChange among them. apply
  // is the one function it applies a font with, which every row is handed (applyFont): it is
  // taken from a row that is in the page. flag and selected are the picker's own two for a
  // font shown before it is chosen (below), read from its state where they are found by
  // their shape, after the picker's filter: a holder of yes or no, and a name or none.
  var FONT_PICKER = '[data-testid="font-picker-wrapper-div"]';
  var FONT_ROW = FONT_PICKER + ' [data-testid="font-list-div"] button[data-family-name]';

  function fiberOf(el) {
    var key = el && Object.keys(el).filter(function (k) { return k.indexOf('__reactFiber$') === 0; })[0];
    return key ? el[key] : null;
  }

  function fontPicker() {
    var fiber = fiberOf(document.querySelector(FONT_PICKER)), picker = null;
    for (var up = 0; fiber && up < 12; fiber = fiber.return, up++) {
      var props = fiber.memoizedProps;
      if (props && props.fonts && typeof props.onFontChange === 'function' && typeof fiber.type === 'function') {
        picker = { props: props, apply: null, flag: null, selected: null };
        break;
      }
    }
    if (!picker) return null;
    // React keeps two records of a component and an element may lead to the older: the one
    // in use is the one its root points at.
    var root = fiber;
    while (root.return) root = root.return;
    if (root.stateNode && root.stateNode.current !== root && fiber.alternate) fiber = fiber.alternate;
    for (var held = fiber.memoizedState; held && held.next && held.next.next; held = held.next) {
      var flag = held.next.memoizedState, selected = held.next.next.memoizedState;
      if (typeof held.memoizedState !== 'string' || !/^[a-z_]+$/.test(held.memoizedState)) continue;
      if (!flag || typeof flag !== 'object' || typeof flag.current !== 'boolean' || Object.keys(flag).length !== 1) continue;
      if (selected !== null && typeof selected !== 'string') continue;
      picker.flag = flag;
      picker.selected = selected;
      break;
    }
    for (var row = fiberOf(document.querySelector(FONT_ROW)), n = 0; row && n < 6 && !picker.apply; row = row.return, n++) {
      var handed = row.memoizedProps;
      if (handed && typeof handed.applyFont === 'function' && handed.fontItem) picker.apply = handed.applyFont;
    }
    return picker;
  }

  function hasFont(picker, family) {
    return typeof family === 'string' && Object.prototype.hasOwnProperty.call(picker.props.fonts, family);
  }

  // Has the picker give the selected text a font family, as a click on one of its rows does,
  // and says whether it was asked to. Only on the user's own press of a key or a button, and
  // only a family the picker has. applyFont takes the family's name: it checks the font can
  // be had, ends a font being shown before it is chosen, changes the text in a step of its
  // own to undo, and closes the picker. A plugin names a family.
  function chooseFont(family) {
    try {
      if (!navigator.userActivation || !navigator.userActivation.isActive) return false;
      var picker = fontPicker();
      if (!picker || !picker.apply || !hasFont(picker, family)) return false;
      picker.apply(family);
      return true;
    } catch (e) { return false; }
  }

  // Has the picker show the selected text in a font family without choosing it, as it does
  // for the row under the pointer, or, with null, end that: says whether it did. It is what
  // Figma's own two functions for it do, read in its code, which a row cannot be handed:
  // to show, the picker's flag is set and onFontChange called with no font and
  // { fontFamily } to show, uncommitted; to end, the flag is cleared and onFontChange
  // called with { fontFamily: '', selectedFontFamily: the font the text has }. The flag is
  // the picker's own, and is set here so that Figma ends what we began wherever it ends its
  // own: on a font being chosen, on a press on the canvas, on the picker closing. Without
  // the flag and the name, which are found by their shape, nothing is shown. Not for more
  // than 50 layers, which is Figma's limit too.
  function previewFont(family) {
    try {
      var picker = fontPicker(), get = figmaScene(), graph = get && get();
      if (!picker || !picker.flag) return false;
      if (family === null) {
        if (!picker.flag.current) return false;
        picker.flag.current = false;
        picker.props.onFontChange(undefined, { fontFamily: '', selectedFontFamily: picker.selected || '' }, 0);
        return true;
      }
      if (!hasFont(picker, family) || !graph || graph.getDirectlySelectedNodes().length > 50) return false;
      picker.flag.current = true;
      picker.props.onFontChange(undefined, { fontFamily: family }, 0);
      return true;
    } catch (e) { return false; }
  }

  // ---- the Export section's "+" ----
  // The "+" of the Design panel's Export section adds PNG, whatever is selected. The panel
  // is a class of Figma's whose instance has two methods: addProperty, which the "+" and a
  // click on the empty section's heading run, and addExportOfType(format), which builds the
  // same default, turns it into the format by the function that a change of a row's format
  // runs, and writes it once. Figma has the second for a menu it keeps behind a switch.
  //
  // So for a plugin's defaults nothing is made here and nothing is written here: the
  // instance's addProperty is wrapped, and where the selection has a format of its own it
  // calls the instance's addExportOfType with it, and then tells whoever holds the panel, as
  // Figma's does after adding. Everywhere else it calls Figma's own, untouched: with nothing
  // selected (the page's export), a panel for PDF alone, Motion's timeline open (Figma's
  // default there is a video), a layer of no kind listed here, and layers whose formats
  // differ. PNG is Figma's own too. The wrapper stays on an instance once it is there, and
  // is Figma's own again whenever no plugin has defaults set.
  //
  // What kind a layer is: text; an image, which is any other layer with an image among its
  // fills (Figma's own test for one); a vector or a shape; and what holds layers. Read with
  // the scene's getters, type and fills, and nothing set.
  //
  // A size is the one part that is ours. Figma's default is 1x, and a row's size is changed
  // by a function of its module, out of reach. So where a size is wanted the export Figma
  // builds is held back for a moment, by standing in for the panel's writer while
  // addExportOfType runs, given the size, and handed to the writer: one write still, and
  // one step to undo. The size is read as Figma's row reads one (a number, then x, w or h,
  // a scale where none is said, to its limits), and the suffix is the one Figma's defaults
  // have for their scale: "@2x", "@3x", "@4x", or none. With a size set every "+" adds that
  // size, where Figma's own goes from 1x to 2x to 3x.
  // The Export section's outermost element, whichever layer it is for.
  var EXPORT_SECTION = '[data-testid="fullscreen-export-panel"]';
  var EXPORT_FORMATS = { png: 'PNG', jpg: 'JPEG', svg: 'SVG', pdf: 'PDF' };
  var EXPORT_KINDS = {
    VECTOR: 'vector', BOOLEAN_OPERATION: 'vector', LINE: 'vector', ELLIPSE: 'vector', STAR: 'vector',
    REGULAR_POLYGON: 'vector', RECTANGLE: 'vector', ROUNDED_RECTANGLE: 'vector',
    FRAME: 'frame', GROUP: 'frame', SYMBOL: 'frame', INSTANCE: 'frame', SECTION: 'frame'
  };
  // The suffix Figma's own defaults have, by their scale.
  var EXPORT_SUFFIXES = { 2: '@2x', 3: '@3x', 4: '@4x' };
  // What is wanted, by kind and in Figma's names, while a running plugin has set it.
  var exportsWanted = null, exportsWatch = null, exportsAsked = false;

  // What a plugin handed over, as far as it may be: every kind with one of the formats, and
  // a size where the format has one and it reads as one.
  function exportsChecked(map) {
    if (!map || typeof map !== 'object') return null;
    var checked = {};
    for (var kinds = ['vector', 'frame', 'image', 'text'], i = 0; i < kinds.length; i++) {
      var wanted = map[kinds[i]];
      if (!wanted || typeof wanted !== 'object' || !EXPORT_FORMATS.hasOwnProperty(wanted.format)) return null;
      var format = EXPORT_FORMATS[wanted.format];
      checked[kinds[i]] = { format: format, size: format === 'PNG' || format === 'JPEG' ? exportSize(wanted.size) : null };
    }
    return checked;
  }

  // A size as Figma's Export row reads one that is typed: { type, value }, or null where
  // the text is none.
  function exportSize(text) {
    var read = /^\s*(\d+(?:\.\d+)?)\s*([xwh]?)\s*$/i.exec(typeof text === 'string' ? text : '');
    if (!read) return null;
    var type = { w: 'CONTENT_WIDTH', h: 'CONTENT_HEIGHT' }[read[2].toLowerCase()] || 'CONTENT_SCALE';
    var value = Math.min(parseFloat(read[1]), type === 'CONTENT_SCALE' ? 1024 : 32768);
    return value > 0 ? { type: type, value: value } : null;
  }

  function exportKind(layer) {
    var type = layer.type, fills = layer.fills;
    if (type === 'TEXT') return 'text';
    if (fills && fills.some(function (fill) { return fill && fill.type === 'IMAGE'; })) return 'image';
    return EXPORT_KINDS.hasOwnProperty(type) ? EXPORT_KINDS[type] : null;
  }

  // What "+" is to add for what the panel has selected, { format, size }, or null where it
  // is Figma's: PNG at no size of ours among it.
  function exportWanted(panel) {
    try {
      var props = panel.props;
      if (!exportsWanted || !props || props.pdfOnly || (props.isTimelineOpen && props.canExportVideo)) return null;
      var ids = Object.keys(props.sceneGraphSelection || {}), get = figmaScene(), graph = get && get(), all = null;
      if (!graph || !ids.length || ids.length > LAYERS) return null;
      for (var i = 0; i < ids.length; i++) {
        var layer = graph.get(ids[i]), kind = layer && exportKind(layer), wanted = kind && exportsWanted[kind];
        if (!wanted || (all && JSON.stringify(wanted) !== JSON.stringify(all))) return null;
        all = wanted;
      }
      return all.format === 'PNG' && !all.size ? null : all;
    } catch (e) { return null; }
  }

  // Has the panel add the format at the size: the export Figma builds, held back from the
  // panel's writer, given the size and written. Where Figma writes it some other way (layers
  // whose exports differ, in Motion) nothing is held, and it is as Figma wrote it.
  function addSized(panel, wanted) {
    var write = panel.onExportChange, built = null;
    panel.onExportChange = function (exports) { built = exports; };
    try { panel.addExportOfType(wanted.format); } finally { panel.onExportChange = write; }
    if (!Array.isArray(built) || !built.length) return;
    var size = wanted.size, suffix = size.type === 'CONTENT_SCALE' && EXPORT_SUFFIXES[size.value] || '';
    var added = Object.assign({}, built[built.length - 1], { constraint: { type: size.type, value: size.value }, suffix: suffix });
    write(built.slice(0, -1).concat([added]));
  }

  // Wraps a panel's addProperty, once, and has the panel drawn again: the "+" already there
  // was handed the method as it was.
  function hookExports(panel) {
    var add = panel.addProperty;
    if (add.figmod) return;
    panel.addProperty = function (event) {
      var wanted = exportWanted(panel);
      if (!wanted) return add.apply(this, arguments);
      if (wanted.size) addSized(panel, wanted);
      else panel.addExportOfType(wanted.format);
      var told = panel.props.onAddClick;
      if (typeof told === 'function' && told() && event && typeof event.stopPropagation === 'function') event.stopPropagation();
    };
    panel.addProperty.figmod = true;
    panel.forceUpdate();
  }

  // The Export panel's instance, from an element in it: the nearest of React's records whose
  // instance has the two methods.
  function exportPanel(el) {
    var key = Object.keys(el).filter(function (k) { return k.indexOf('__reactFiber$') === 0; })[0];
    for (var fiber = key && el[key], up = 0; fiber && up < 40; fiber = fiber.return, up++) {
      var held = fiber.stateNode;
      if (held && typeof held.addExportOfType === 'function' && typeof held.addProperty === 'function' && typeof held.onExportChange === 'function' && typeof held.forceUpdate === 'function') return held;
    }
    return null;
  }

  function findExports() {
    exportsAsked = false;
    if (!exportsWanted) return;
    [].forEach.call(document.querySelectorAll(EXPORT_SECTION), function (el) {
      try { var panel = exportPanel(el); if (panel) hookExports(panel); } catch (e) {}
    });
  }

  // The defaults are those of the first running plugin that set any. While there are some
  // the page is watched for the panel, which comes and goes with what is selected.
  function syncExports() {
    exportsWanted = null;
    Object.keys(plugins).forEach(function (id) {
      if (!exportsWanted && plugins[id].running && plugins[id].exports) exportsWanted = plugins[id].exports;
    });
    if (exportsWanted && !exportsWatch) {
      exportsWatch = new MutationObserver(function () {
        if (exportsAsked) return;
        exportsAsked = true;
        requestAnimationFrame(findExports);
      });
      exportsWatch.observe(document.documentElement, { childList: true, subtree: true });
    } else if (!exportsWanted && exportsWatch) {
      exportsWatch.disconnect();
      exportsWatch = null;
    }
    findExports();
  }

  // ---- exports in formats Figma has none of ----
  // Figma exports PNG, JPG, SVG and PDF. A plugin can have it export WebP, AVIF, TIFF, BMP,
  // HEIC and HEIF too, where the Mac app runs the proxy: the proxy says which of them this
  // Mac can write, and none where there is no app to save them.
  //
  // What a row exports is a closed list in the file, and Figma's code throws at any other.
  // So such a row is a PNG row in the file, and its suffix says the rest: a PNG row whose
  // suffix ends ".webp" is a WebP row. The suffix is the one thing of a PNG row Figma keeps
  // as it was written, and it goes where the row goes. Without Figmod the row exports
  // "name.webp.png".
  //
  // The saving (seen live, 24 December 2026). The engine hands every file of an export to
  // the app object Figma keeps at window._fullscreen_, by desktopAppQueueFileForWriting
  // (name, bytes), and then calls desktopAppWriteFiles once, looking both up on the object
  // at each call. Figma's desktop app saves a file only under one of its own extensions,
  // so a file in another format cannot go that way. Both functions are stood in for: a
  // run's files are held, and where none is marked they are handed to Figma's own as they
  // came. Where one is, every file of the run goes to the proxy, a marked one in its
  // format, and the Mac app asks once where they all go. WebP is made here, by the canvas,
  // which is the one thing on a Mac that writes it; the rest the proxy makes from the PNG.
  // What cannot be made or saved is handed to Figma as it came, under Figma's name.
  //
  // The menu (seen live, the same day). A row's format menu is written out in Figma's code,
  // with no list to add to. It opens as a listbox in an overlay, Figma's options and after
  // them two scroll arrows, and the formats are put between: copies of Figma's own option,
  // with none of React's handlers, lit under the pointer by Figma's own rule. Choosing one
  // is one write, made by the rows' own list, by the function its rows' own controls write
  // with: the row as PNG, as Figma's own change of format makes one, with the mark on its
  // suffix. One step to undo. Figma's own PNG on a marked row changes nothing by itself,
  // the row being PNG already, so that choice takes the mark off here.
  //
  // What Figma writes afterwards goes through the panel's onExportChange, and is tidied
  // there in the same write: a row Figma turned to another format loses its mark, and the
  // "@2x" before a mark follows a change of scale, as Figma has a suffix of its own follow.
  var FORMATS = { webp: 'WebP', avif: 'AVIF', tiff: 'TIFF', bmp: 'BMP', heic: 'HEIC', heif: 'HEIF' };
  var FORMAT = 'data-figmod-export-format';
  // What Figma's app saves that the proxy can take with the rest of a run, as it is.
  var FORMATS_KEPT = /\.(png|jpg|svg|pdf)$/;
  var formatsOffered = (Array.isArray(CONFIG.exports) ? CONFIG.exports : []).filter(function (format) { return FORMATS.hasOwnProperty(format); });
  var FORMAT_MARK = new RegExp('\\.(' + Object.keys(FORMATS).join('|') + ')$', 'i');
  // A marked row's file as Figma names it: the suffix, the number Figma gives a second file
  // of a name where it counts them after the suffix, and Figma's extension.
  var FORMAT_FILE = new RegExp('\\.(' + Object.keys(FORMATS).join('|') + ')(-\\d+)?\\.png$', 'i');
  // What a running plugin has asked for, while one has: { formats, quality }, the formats a
  // row's menu is to offer and the quality, 1 to 100. A format this Mac writes that is not
  // among them is still a row's that has it, and is saved as it.
  var formatsWanted = null, formatsWatch = null, formatsAsked = false;

  function formatOf(suffix) {
    var read = FORMAT_MARK.exec(typeof suffix === 'string' ? suffix : '');
    return read && formatsOffered.indexOf(read[1].toLowerCase()) >= 0 ? read[1].toLowerCase() : null;
  }

  // A file of a run as it is to be saved: under its own name in the format it has, or, for
  // a marked one, under the name without Figma's extension, in the format marked.
  function formatFile(name, bytes) {
    var read = FORMAT_FILE.exec(name), format = read && read[1].toLowerCase();
    if (!read || formatsOffered.indexOf(format) < 0) return { name: name, bytes: bytes, format: null };
    return { name: name, bytes: bytes, format: format, as: name.slice(0, read.index) + (read[2] || '') + '.' + format };
  }

  // The colour space a PNG is in, as a canvas names it: Display P3 where its profile says
  // so by name, which a PNG has before its pixels.
  function pngSpace(bytes) {
    for (var at = 8; at + 12 <= bytes.length;) {
      var length = (bytes[at] << 24 | bytes[at + 1] << 16 | bytes[at + 2] << 8 | bytes[at + 3]) >>> 0;
      var type = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7]);
      if (type === 'IDAT') break;
      if (type === 'iCCP') return /p3/i.test(String.fromCharCode.apply(null, bytes.subarray(at + 8, at + 8 + Math.min(length, 79)))) ? 'display-p3' : 'srgb';
      at += 12 + length;
    }
    return 'srgb';
  }

  // A PNG as WebP, by the canvas: without loss at the best quality, and not at all past
  // the 16383 pixels a side WebP has, where the canvas would cut the picture short.
  function webp(bytes, quality) {
    return createImageBitmap(new Blob([bytes], { type: 'image/png' })).then(function (picture) {
      if (picture.width > 16383 || picture.height > 16383) throw new Error('too large for WebP');
      var canvas = document.createElement('canvas');
      canvas.width = picture.width;
      canvas.height = picture.height;
      canvas.getContext('2d', { colorSpace: pngSpace(bytes) }).drawImage(picture, 0, 0);
      picture.close();
      return new Promise(function (resolve, reject) {
        canvas.toBlob(function (made) { return made && made.type === 'image/webp' ? resolve(made) : reject(new Error('no WebP')); }, 'image/webp', quality / 100);
      });
    });
  }

  // Hands a run's files to the proxy and has them saved. Resolves once they are, with how
  // many were, which is none where the user has turned the saving down, and rejects
  // where they could not be.
  function saveFormats(files, quality) {
    var batch = (Math.random().toString(36) + Math.random().toString(36)).replace(/[^a-z0-9]/g, '').slice(0, 16);
    var sent = function (path, body) {
      return fetch(base + path, { method: 'POST', body: body }).then(function (answer) { if (!answer.ok) throw new Error('refused'); return answer.json(); });
    };
    return Promise.all(files.map(function (file) {
      var made = file.format === 'webp' ? webp(file.bytes, quality) : Promise.resolve(file.bytes);
      var format = file.format || /[^.]+$/.exec(file.name)[0];
      return made.then(function (body) {
        // Sent as bytes of no type: a body that names one, as the canvas's WebP does, has
        // the browser ask the proxy's leave before it sends, and the proxy answers no such
        // question.
        return sent('/__figmod/export?batch=' + batch + '&name=' + encodeURIComponent(file.as || file.name) + '&format=' + format + '&quality=' + quality, new Blob([body]));
      });
    })).then(function () { return sent('/__figmod/export/save?batch=' + batch); }).then(function (answer) { return answer && answer.saved > 0 ? answer.saved : 0; });
  }

  // Stands in for the two functions the engine hands an export's files to, once, on the
  // object Figma keeps. With no plugin asking, for formats or for names, each call is
  // Figma's own.
  function hookFunnel() {
    var app = window._fullscreen_;
    if (!app || typeof app.desktopAppQueueFileForWriting !== 'function' || typeof app.desktopAppWriteFiles !== 'function' || app.desktopAppWriteFiles.figmod) return;
    var queue = app.desktopAppQueueFileForWriting, write = app.desktopAppWriteFiles, held = [];
    var figmas = function (files) {
      files.forEach(function (file) { queue.call(app, file.name, file.bytes); });
      write.call(app);
    };
    app.desktopAppQueueFileForWriting = function (name, bytes) {
      if (!(formatsWanted || namesWanted) || typeof name !== 'string' || !(bytes instanceof Uint8Array)) return queue.apply(this, arguments);
      // A copy: the bytes are the engine's own, and are read here after it has moved on.
      held.push(formatFile(name, new Uint8Array(bytes)));
    };
    app.desktopAppWriteFiles = function () {
      var files = held, quality = formatsWanted && formatsWanted.quality;
      held = [];
      if (!files.length) return write.apply(this, arguments);
      // A run with nothing marked in it, or with something in it the proxy does not take,
      // is Figma's to save.
      var ours = quality && files.some(function (file) { return file.format; }) &&
        files.every(function (file) { return file.format || FORMATS_KEPT.test(file.name); });
      // Named for where they go: should the proxy not take them, they are named again as
      // Figma's to save.
      var named = function (ours) { return namesWanted ? nameFiles(files, ours) : files; };
      if (!ours) return figmas(named(false));
      saveFormats(named(true), quality).catch(function () { figmas(named(false)); });
    };
    app.desktopAppWriteFiles.figmod = true;
  }

  // The row a format select is in: Figma's list of the rows, the row's place in it and its
  // export as the list has it now. The list is a component of Figma's, found from the
  // select by React's records, whose instance writes one row by onPropertyChange, as each
  // of its rows' own controls does. The export is taken from the instance and the place
  // from the page, not from React's record of the row: React keeps two records of each
  // thing, and the one an element leads to can be the older, with the row as it was.
  function exportRow(trigger) {
    var grid = trigger.closest('[data-fpl-grid-root]'), at = trigger.closest('[data-fpl-grid-row]');
    var index = grid && at ? [].indexOf.call(grid.querySelectorAll('[data-fpl-grid-row]'), at) : -1;
    var key = Object.keys(trigger).filter(function (k) { return k.indexOf('__reactFiber$') === 0; })[0];
    for (var fiber = key && trigger[key], up = 0; fiber && up < 80; fiber = fiber.return, up++) {
      var list = fiber.stateNode;
      if (!list || typeof list.onPropertyChange !== 'function' || !list.props) continue;
      var rows = list.props.propertyList;
      if (list.props.disablePropertyMutations || !Array.isArray(rows) || rows.length !== grid.querySelectorAll('[data-fpl-grid-row]').length) return null;
      return rows[index] && typeof rows[index] === 'object' ? { list: list, index: index, setting: rows[index] } : null;
    }
    return null;
  }

  // What Figma's select keeps for its menu, from its trigger: the functions that choose
  // and that close it. Only of a format select of the Export section. In the Design panel
  // Figma names it; in Dev Mode, whose Export section is the same panel with the same
  // list of rows (seen live, 29 December 2026), nothing in it is named, and the select is
  // told by what it has chosen, a format of Figma's.
  function formatSelect(trigger) {
    var key = Object.keys(trigger).filter(function (k) { return k.indexOf('__reactFiber$') === 0; })[0];
    for (var fiber = key && trigger[key], up = 0; fiber && up < 20; fiber = fiber.return, up++) {
      var held = fiber.memoizedProps && fiber.memoizedProps.value;
      if (held && typeof held === 'object' && typeof held.handleSelect === 'function' && typeof held.setOpen === 'function') {
        var named = typeof held.recordingKey === 'string' ? /^exportsPanel\.exportList\.\d+\.imageType$/.test(held.recordingKey)
          : !!trigger.closest(EXPORT_SECTION) && /^(PNG|JPEG|SVG|PDF)$/.test(held.selectedValue);
        return named ? held : null;
      }
    }
    return null;
  }

  // A row's export as a PNG row with the suffix given: what Figma's own change of a row
  // to PNG makes of it, a row that was a PDF going back to 1x.
  function formatRow(setting, suffix) {
    return {
      imageType: 'PNG', contentsOnly: setting.contentsOnly, colorProfile: setting.colorProfile,
      useAbsoluteBounds: setting.useAbsoluteBounds, useBicubicSampler: setting.useBicubicSampler, suffix: suffix,
      constraint: setting.imageType === 'PDF' ? { type: 'CONTENT_SCALE', value: 1 } : setting.constraint
    };
  }

  // Sets the row of a format menu's trigger to a format of ours, or, with none, takes the
  // mark off it, and closes the menu. On the user's own press alone.
  function chooseFormat(trigger, format) {
    var row = exportRow(trigger), select = formatSelect(trigger);
    if (!row || !select || !navigator.userActivation || !navigator.userActivation.isActive) return;
    var suffix = String(row.setting.suffix || '').replace(FORMAT_MARK, '');
    row.list.onPropertyChange(row.index, formatRow(row.setting, format ? suffix + '.' + format : suffix));
    select.setOpen(false);
    trigger.focus({ preventScroll: true });
  }

  // The format menus that have been filled, and when each opened.
  var formatMenus = new WeakMap();

  // Has a format menu that is open hold the formats wanted, after Figma's options, and says
  // on the menu which of them its row has. A menu is filled as it opens, and again when
  // what is wanted changes under it; with nothing wanted, what was put in is taken out.
  function fillFormats(list) {
    var trigger = document.querySelector('[aria-controls="' + CSS.escape(list.id) + '"][aria-expanded="true"]');
    var png = list.querySelector(':scope > li[data-fpl-select-value="PNG"]'), select = trigger && png ? formatSelect(trigger) : null;
    var row = formatsWanted && select ? exportRow(trigger) : null;
    var has = row && row.setting.imageType === 'PNG' ? formatOf(row.setting.suffix) : null;
    // What the menu is to have of ours: the formats wanted, and the row's own whether
    // wanted or not. None in a menu that is not a row's, or with no plugin asking.
    var wanted = row ? formatsOffered.filter(function (format) { return formatsWanted.formats.indexOf(format) >= 0 || format === has; }) : [];
    var ours = [].slice.call(list.querySelectorAll(':scope > li[' + FORMAT + ']'));
    if (has && list.getAttribute(FORMAT) !== has) list.setAttribute(FORMAT, has);
    else if (!has && list.hasAttribute(FORMAT)) list.removeAttribute(FORMAT);
    // A menu that has them already is left as it is: it is made again only where what is
    // wanted has changed while it was open, as it does when the plugin's options do.
    if (ours.map(function (option) { return option.getAttribute(FORMAT); }).join() === wanted.join()) return;
    ours.forEach(function (option) { option.remove(); });
    // Figma is told its menu has other options than it had, by the function each of its
    // own options tells it by, and measures the menu again. It holds the menu to the
    // height it last measured, and by itself measures only when the menu's size changes:
    // which it does as options go, and cannot as they come, being held. So options put
    // back into an open menu were there and out of sight, past its foot.
    if (select && typeof select.notifyItemRegistered === 'function') select.notifyItemRegistered();
    if (!wanted.length) return;
    var before = list.querySelector(':scope > [data-fpl-select-direction]'), opened = formatMenus.get(list);
    // An option is chosen as Figma's own are: on the release of the button over it, after
    // a press on it or once the menu has been open for the 300 ms Figma waits, so that the
    // press that opened the menu chooses nothing. Figma closes its menu on that release,
    // and a click never comes.
    var chosenBy = function (option, choose) {
      var pressed = false;
      option.addEventListener('pointerdown', function () { pressed = true; });
      option.addEventListener('pointerup', function (event) {
        if (event.button === 0 && (pressed || performance.now() - opened >= 300)) choose();
      });
    };
    if (opened === undefined) {
      formatMenus.set(list, opened = performance.now());
      // Figma's own PNG, chosen on a row of ours: Figma has nothing to change, so the mark
      // is taken off here. Listened for once, however often the menu is filled.
      chosenBy(png, function () { if (list.hasAttribute(FORMAT)) chooseFormat(trigger, null); });
    }
    wanted.forEach(function (format) {
      var option = png.cloneNode(true), words = option.querySelector('span');
      if (!words) return;
      option.removeAttribute('data-fpl-select-value');
      // Figma lights an option that is marked as not the one lit while the pointer is over
      // it, and its own lit one is put out by the function its options put it out with.
      option.setAttribute('data-fpl-selected', 'false');
      option.removeAttribute('id');
      option.setAttribute(FORMAT, format);
      option.setAttribute('aria-selected', String(format === has));
      option.setAttribute('tabindex', '-1');
      words.textContent = FORMATS[format];
      option.addEventListener('pointerenter', function () {
        var select = formatSelect(trigger);
        if (select && typeof select.handleHighlight === 'function') select.handleHighlight(null);
      });
      chosenBy(option, function () { chooseFormat(trigger, format); });
      list.insertBefore(option, before);
    });
  }

  // What Figma is about to write of the Export section's rows, tidied: against the rows
  // as they were, by their places.
  function tidyFormats(rows, were) {
    if (!Array.isArray(rows)) return rows;
    return rows.map(function (row, i) {
      var suffix = row && typeof row.suffix === 'string' ? row.suffix : '', mark = FORMAT_MARK.exec(suffix);
      if (!mark || !Object.prototype.hasOwnProperty.call(FORMATS, mark[1].toLowerCase())) return row;
      var before = suffix.slice(0, mark.index), was = Array.isArray(were) && rows.length === were.length ? were[i] : null;
      if (row.imageType !== 'PNG') return Object.assign({}, row, { suffix: before });
      var scaled = was && was.constraint && row.constraint && was.constraint.type === 'CONTENT_SCALE' && row.constraint.type === 'CONTENT_SCALE' &&
        was.constraint.value !== row.constraint.value && was.suffix === suffix && before !== '' && before === (EXPORT_SUFFIXES[was.constraint.value] || '');
      return scaled ? Object.assign({}, row, { suffix: (EXPORT_SUFFIXES[row.constraint.value] || '') + mark[0] }) : row;
    });
  }

  // Stands in for a panel's writer, once, and has the rows' selects marked again whenever
  // React has drawn the panel again: a change that is only of a suffix, an undo of a
  // format of ours among them, changes nothing in the page for the page's watch to see.
  function hookFormats(panel) {
    var write = panel.onExportChange, drawn = panel.componentDidUpdate;
    if (write.figmod) return;
    panel.componentDidUpdate = function () {
      try { [].forEach.call(document.querySelectorAll(EXPORT_SECTION), markFormats); } catch (e) {}
      if (typeof drawn === 'function') return drawn.apply(this, arguments);
    };
    panel.onExportChange = function (rows) {
      var given = [].slice.call(arguments);
      if (formatsWanted) given[0] = tidyFormats(rows, panel.props && panel.props.exportSettings);
      return write.apply(this, given);
    };
    panel.onExportChange.figmod = true;
  }

  // Each row's format select says the row's real format, for the stylesheet to draw.
  function markFormats(section) {
    [].forEach.call(section.querySelectorAll('button[data-fpl-select-trigger]'), function (trigger) {
      var row = formatsWanted && formatSelect(trigger) ? exportRow(trigger) : null;
      var has = row && row.setting.imageType === 'PNG' ? formatOf(row.setting.suffix) : null;
      var words = trigger.querySelector('span');
      if (!words) return;
      if (has && words.getAttribute(FORMAT) !== FORMATS[has]) words.setAttribute(FORMAT, FORMATS[has]);
      else if (!has && words.hasAttribute(FORMAT)) words.removeAttribute(FORMAT);
    });
  }

  // The Export dialog, File > Export... (seen live, 29 December 2026), has a row for each
  // export of the page, and in it, in the element whose id ends "-desc", a line that says
  // the export's size and format: "2x PNG" for a row of ours, being a PNG row to Figma. The
  // row's export is in React's record of the row. The line is marked with what it is to
  // say, the format's name in place of "PNG", and the stylesheet draws that over it.
  // Marked as the page changes and not a frame later: the dialog comes all at once. The
  // record an element leads to can be the older of the two React keeps: a row whose format
  // is changed while the dialog is open may say the format it had until it is drawn again.
  var FORMAT_LINE = 'data-figmod-export-line';

  function markLines() {
    [].forEach.call(document.querySelectorAll('[role="dialog"] [id$="-desc"] > :first-child'), function (line) {
      var text = line.textContent, has = null;
      if (formatsWanted && /PNG$/.test(text)) {
        for (var fiber = fiberOf(line), up = 0; fiber && up < 8; fiber = fiber.return, up++) {
          var setting = fiber.memoizedProps && fiber.memoizedProps.exportSetting;
          if (!setting || typeof setting !== 'object') continue;
          has = setting.imageType === 'PNG' ? formatOf(setting.suffix) : null;
          break;
        }
      }
      var said = has ? text.slice(0, -3) + FORMATS[has] : null;
      if (said === null) { if (line.hasAttribute(FORMAT_LINE)) line.removeAttribute(FORMAT_LINE); }
      else if (line.getAttribute(FORMAT_LINE) !== said) line.setAttribute(FORMAT_LINE, said);
    });
  }

  function findFormats() {
    formatsAsked = false;
    [].forEach.call(document.querySelectorAll(EXPORT_SECTION), function (section) {
      try {
        var panel = formatsWanted && exportPanel(section);
        if (panel) hookFormats(panel);
        markFormats(section);
      } catch (e) {}
    });
    if (formatsWanted) { try { hookFunnel(); } catch (e) {} }
    [].forEach.call(document.querySelectorAll('[data-fpl-floating-overlay] ul[role="listbox"]'), function (list) {
      try { fillFormats(list); } catch (e) {}
    });
    try { markLines(); } catch (e) {}
  }

  // What is wanted is what the first running plugin that asked wants. While one has, the
  // page is watched for the panel and for its menus.
  function syncFormats() {
    formatsWanted = null;
    Object.keys(plugins).forEach(function (id) {
      if (!formatsWanted && formatsOffered.length && plugins[id].running && plugins[id].formats) formatsWanted = plugins[id].formats;
    });
    if (formatsWanted && !formatsWatch) {
      formatsWatch = new MutationObserver(function () {
        try { markLines(); } catch (e) {}
        if (formatsAsked) return;
        formatsAsked = true;
        requestAnimationFrame(findFormats);
      });
      formatsWatch.observe(document.documentElement, { childList: true, subtree: true });
    } else if (!formatsWanted && formatsWatch) {
      formatsWatch.disconnect();
      formatsWatch = null;
    }
    findFormats();
  }

  // ---- export names ----
  // A plugin can say what an exported file is saved as: a function that is given a file's
  // path as Figma names it, without the extension, and answers the path to save it under.
  // It is asked for each file of a run where the run is held (the saving, above), before
  // the files go on to Figma's own functions or to the proxy: so Figma's own panel asks
  // where to save, with the name in it. A file in a format of ours is asked about by the
  // name it is saved under, without the mark.
  //
  // The extension is not the plugin's to say, and is put back as it was. An answer is taken
  // where it is a path to save under, by what the proxy asks of one: parts with "/" between
  // them, which are folders, none of them a way out of the folder chosen. Anything else,
  // and a rule that throws, leaves the file the name it had. Two files of a run that come
  // out under one name would be one file on a Mac: the later is numbered, as Figma numbers
  // a second layer of a name.
  //
  // The Export section's button (seen live, 29 December 2026) says what it exports: for one
  // layer "Export" and the layer's name, one text in a span of its own inside the span
  // that cuts it short, and for several how many. The same rule is asked about that name,
  // and the span that cuts is marked with the label as it then reads, for the plugin's
  // stylesheet to draw in place of Figma's. Nothing of React's is changed. The name is the
  // one selected layer's, from the scene, and is looked for in the label, whose other
  // words are in the user's language: where it is there once, or the label ends with it.
  // Of a name with a slash in it the label has what is after the last (seen by the owner).
  // Marked as the page changes and not a frame later, or a label would be seen as Figma
  // has it at every selection.
  //
  // The Export dialog, File > Export... (seen live, the same day), lists every export of
  // the page, a row each, all of them in the page at once (43 in the owner's file, none
  // made as the list scrolls). A row's name is one text in an element of its own, whose id
  // ends "-title" in one whose id ends "-export-name": of a name with a slash in it, what
  // is after the last. The rule is asked about each as it reads, and the element marked
  // with the answer. A name is asked about once, however many rows and times it is seen.
  var NAME = 'data-figmod-export-name';
  var EXPORT_TITLES = '[role="dialog"] [id$="-export-name"] [id$="-title"]';
  var namesWanted = null, namesWatch = null, namesSaid = Object.create(null);
  // The last label read, what it was marked with and when it was asked about.
  var nameRead = null, nameSaid = null, nameAsked = 0, nameAgain = 0;

  // A path to save under: in each part no more than a Mac's 255 bytes for a name.
  function nameSound(name) {
    if (typeof name !== 'string' || !name || name.length > 1024 || /[\u0000-\u001f\u007f:\\]/.test(name)) return false;
    return name.split('/').every(function (part) {
      return part && part !== '.' && part !== '..' && part.trim() === part && new TextEncoder().encode(part).length <= 255;
    });
  }

  // A run's files named, each by the name it goes on under: what a file in a format of
  // ours is saved as where the run is the proxy's, and otherwise the name Figma is handed.
  // The files are not changed: these are others, with the names.
  //
  // What the plugin is asked about ends where the extension begins, and in a marked file
  // that is Figma's to save, where the mark does: the mark stays for the file to be told
  // by. Only an export is named, a picture or a PDF. What else may come this way, a copy
  // of the file itself, keeps Figma's name, and so does a name with no extension.
  //
  // Names are one where a Mac's disk has them one: whatever the case of their letters, and
  // however their accents are written.
  function nameFiles(files, ours) {
    var taken = Object.create(null);
    var one = function (name) { return name.normalize('NFD').toUpperCase(); };
    return files.map(function (file) {
      var as = !!(ours && file.format), name = as ? file.as : file.name;
      var mark = !as && file.format ? FORMAT_FILE.exec(name) : null, end = mark ? mark.index : name.lastIndexOf('.');
      if (end > name.lastIndexOf('/') + 1 && (file.format || FORMATS_KEPT.test(name))) {
        var stem = name.slice(0, end), tail = name.slice(end), said = null;
        try { said = namesWanted(stem); } catch (e) {}
        if (nameSound(said) && nameSound(said + tail)) stem = said;
        name = stem + tail;
        for (var n = 1; taken[one(name)]; n++) name = stem + '-' + n + tail;
      }
      taken[one(name)] = true;
      return { name: as ? file.name : name, bytes: file.bytes, format: file.format, as: as ? name : file.as };
    });
  }

  // The button's label as the plugin would have it, or null where it is Figma's to say:
  // more or fewer layers than one, a name that is not in it, a name the rule leaves.
  function nameLabel(label) {
    var get = figmaScene(), graph = get && get(), layers = graph && graph.getDirectlySelectedNodes();
    var name = layers && layers.length === 1 ? layers[0].name : null, said = null;
    if (typeof name !== 'string') return null;
    try { said = namesWanted(name); } catch (e) {}
    if (!nameSound(said)) return null;
    // The label has the name without the spaces at its ends, and of a name with folders
    // in it the file's own alone, what is after the last slash.
    var shown = name.trim();
    if (label.indexOf(shown) < 0) {
      shown = name.slice(name.lastIndexOf('/') + 1).trim();
      said = said.slice(said.lastIndexOf('/') + 1);
    }
    var at = label.indexOf(shown), last = label.lastIndexOf(shown);
    if (!shown || at < 0 || (at !== last && last + shown.length !== label.length)) return null;
    return said !== shown ? label.slice(0, last) + said + label.slice(last + shown.length) : null;
  }

  // What the rule makes of a name as a row of the dialog has it, or null where the name is
  // left as it is.
  function nameTitle(name) {
    if (name in namesSaid) return namesSaid[name];
    var said = null;
    try { said = namesWanted(name); } catch (e) {}
    return (namesSaid[name] = nameSound(said) && said !== name ? said : null);
  }

  // Marks the label of a section's button, or takes its mark off. The button is the one
  // React's record names, and its label the one text in it.
  function markName(section) {
    [].forEach.call(section.querySelectorAll('button'), function (button) {
      var fiber = fiberOf(button), props = fiber && fiber.return && fiber.return.memoizedProps;
      if (!props || props.recordingKey !== 'exportsPanel.export') return;
      var words = button.querySelector('span > span:only-child:not(:has(*))'), cut = words && words.parentElement;
      if (!cut) return;
      // A label marked is not asked about again. One left to Figma is, since the scene may
      // not have been there to ask, or the selection not yet the one the label is of: half
      // a second on, and then as the page changes, twice a second at most, the scene's
      // answer being as long as the selection is.
      var label = words.textContent, now = performance.now();
      if (label !== nameRead && !nameAgain) nameAgain = setTimeout(function () { nameAgain = nameAsked = 0; findNames(); }, 500);
      if (label !== nameRead || (nameSaid === null && now - nameAsked >= 500)) {
        nameRead = label;
        nameAsked = now;
        nameSaid = nameLabel(label);
      }
      if (nameSaid === null) cut.removeAttribute(NAME);
      else if (cut.getAttribute(NAME) !== nameSaid) cut.setAttribute(NAME, nameSaid);
    });
  }

  function findNames() {
    if (!namesWanted) {
      nameRead = nameSaid = null;
      [].forEach.call(document.querySelectorAll('[' + NAME + ']'), function (cut) { cut.removeAttribute(NAME); });
      return;
    }
    try { hookFunnel(); } catch (e) {}
    [].forEach.call(document.querySelectorAll(EXPORT_SECTION), function (section) {
      try { markName(section); } catch (e) {}
    });
    [].forEach.call(document.querySelectorAll(EXPORT_TITLES), function (title) {
      var said = nameTitle(title.textContent);
      if (said === null) { if (title.hasAttribute(NAME)) title.removeAttribute(NAME); }
      else if (title.getAttribute(NAME) !== said) title.setAttribute(NAME, said);
    });
  }

  // The names are those of the first running plugin that has a rule for them. While one
  // has, the page is watched for Figma's app object, which comes with the editor, and for
  // the button, whose label React changes in place.
  function syncNames() {
    namesWanted = null;
    Object.keys(plugins).forEach(function (id) {
      if (!namesWanted && plugins[id].running && plugins[id].names) namesWanted = plugins[id].names;
    });
    if (namesWanted && !namesWatch) {
      namesWatch = new MutationObserver(findNames);
      namesWatch.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    } else if (!namesWanted && namesWatch) {
      namesWatch.disconnect();
      namesWatch = null;
    }
    nameRead = null;
    namesSaid = Object.create(null);
    findNames();
  }

  // ---- comments, taken out of the file ----
  // A plugin can have items of its own in the menus of Figma's comments, and is handed the
  // comments on a click of one: every thread of the file, the thread a menu is of, or the
  // one reply.
  //
  // Where the comments are (seen live, 28 December 2026). Figma holds them in a React
  // context round the whole editor: { threads: { status, data }, areAllCommentsLoaded }
  // beside the functions that write comments, which are not touched. Every thread of the
  // file is in it, open and resolved, on whatever page, a few seconds after the file
  // loads and with the Comments panel shut: the panel's filters and its search are applied
  // by what reads the context, and the list it shows is a part of it. A thread is its page
  // and its comments in order, the first of them the thread's own. The panel has a context
  // of its own nearer its menus, with the same threads beside its filters and no word on
  // whether every comment is loaded: the comments' own is the one that has that word.
  //
  // The menus (seen live, the same day) are Figma's menu component, with no test id and
  // words that change with the language, so each is told by React's record of it. The one
  // at the head of the Comments panel has an item React keys "mark_all_read". A thread's,
  // in the panel's list or at the head of the thread as it stands open, is under a
  // component that was handed the thread, and a reply's, on an open thread, under one
  // handed the reply, with the thread's further up. The thread's first comment has no
  // menu but the thread's, and a reply of somebody else's has none at all where Figma
  // offers nothing to do with it. Items are copies of one of Figma's own, with none of
  // React's handlers, lit under the pointer by Figma's own rule, and the menu is shut by
  // the function Figma's own items shut it with. Nothing is written: a comment is never
  // resolved, marked read or deleted from here.
  var COMMENT_ITEM = 'data-figmod-comment-item', COMMENT_LINE = 'data-figmod-comment-line';
  // The most a text a plugin has saved can be, in characters.
  var TEXT_MOST = 8 << 20;
  // What a running plugin has asked for, while one has: { all, thread, comment, choose },
  // the items for the panel's menu, for a thread's and for a reply's, an id and a title
  // each, and the function a click calls.
  var commentsWanted = null, commentsWatch = null;

  // What a plugin asks of the comments' menus, where it is sound.
  function commentsChecked(wanted) {
    var items = function (list) {
      return (Array.isArray(list) ? list : []).filter(function (item) {
        return item && /^[a-z][a-z0-9-]{0,31}$/.test(item.id) && typeof item.title === 'string' && item.title && item.title.length <= 60;
      }).slice(0, 6).map(function (item) { return { id: item.id, title: item.title }; });
    };
    if (!wanted || typeof wanted.choose !== 'function') return null;
    var checked = { all: items(wanted.all), thread: items(wanted.thread), comment: items(wanted.comment), choose: wanted.choose };
    return checked.all.length || checked.thread.length || checked.comment.length ? checked : null;
  }

  // The words of a comment: Figma keeps them as parts, a mention or a link being a part.
  function commentWords(parts) {
    return (Array.isArray(parts) ? parts : []).map(function (part) {
      if (!part || typeof part !== 'object') return '';
      return typeof part.t === 'string' ? part.t : commentWords(part.children);
    }).join('');
  }

  // What one comment says, by whom and when.
  function commentSaid(comment) {
    return {
      author: comment.user && typeof comment.user.handle === 'string' ? comment.user.handle : '',
      at: typeof comment.created_at === 'string' ? comment.created_at : '',
      text: commentWords(comment.message_meta)
    };
  }

  // A thread as a plugin is handed it: text, numbers and a yes or no, nothing of Figma's
  // own. Null for what is no comment (a mention on the canvas) or has none left.
  function commentThread(thread) {
    var said = thread && !thread.isCanvasMention && Array.isArray(thread.comments) ? thread.comments.filter(function (comment) {
      return comment && typeof comment === 'object' && !comment.deleted_at;
    }) : [];
    if (!said.length || said[0].parent_id) return null;
    var first = commentSaid(said[0]), node = said[0].client_meta && said[0].client_meta.node_id;
    // The address Figma's own Copy link gives a comment: the file's, the layer the comment
    // is on and the thread.
    first.link = location.origin + location.pathname + (typeof node === 'string' && /^[\d:;]+$/.test(node) ? '?node-id=' + node.replace(/:/g, '-') : '') + '#' + encodeURIComponent(String(thread.id));
    first.number = said[0].order_id == null ? '' : String(said[0].order_id);
    first.page = typeof thread.pageName === 'string' ? thread.pageName : '';
    first.resolved = !!said[0].resolved_at;
    first.replies = said.slice(1).map(commentSaid);
    return first;
  }

  // One reply of a thread by itself, in a thread's shape: what it says, under its
  // thread's number, page and address, which are the only ones it has. Null as a thread.
  function commentReply(thread, comment) {
    var whole = commentThread(thread);
    if (!whole || comment.deleted_at) return null;
    var alone = commentSaid(comment);
    alone.link = whole.link;
    alone.number = whole.number;
    alone.page = whole.page;
    alone.resolved = whole.resolved;
    alone.replies = [];
    alone.reply = true;
    return alone;
  }

  // What an open menu of Figma's is to the comments, from React's records: the panel's
  // own, a thread's or a single reply's, with the function that shuts it and, once every
  // comment is loaded, the threads. Null for any other menu.
  function commentMenu(box) {
    var items = box.querySelectorAll('[role="menuitem"]'), all = false, found = null;
    for (var i = 0; i < items.length && !all; i++) {
      for (var fiber = fiberOf(items[i]), up = 0; fiber && up < 8 && !all; fiber = fiber.return, up++) all = fiber.key === 'mark_all_read';
    }
    var menu = { kind: null, thread: null, comment: null, shut: null, threads: null }, past = false;
    for (fiber = fiberOf(box), up = 0; fiber && up < 5000 && !found; fiber = fiber.return, up++) {
      var props = fiber.memoizedProps;
      if (!props || typeof props !== 'object') continue;
      // What is the menu's own is nearer than any holder of threads. A reply's menu was
      // handed the reply, with its thread further up; a thread's was handed the thread,
      // with its first comment where it is the menu at the head of an open thread.
      if (!past && !menu.shut && props.manager && typeof props.manager === 'object' && typeof props.manager.setOpen === 'function') menu.shut = props.manager;
      if (!past && !all && !menu.thread) {
        if (!menu.comment && props.comment && typeof props.comment === 'object' && props.comment.parent_id) menu.comment = props.comment;
        if (props.thread && typeof props.thread === 'object' && Array.isArray(props.thread.comments)) menu.thread = props.thread;
      }
      var held = props.value;
      if (!held || typeof held !== 'object' || !held.threads || typeof held.threads !== 'object' || !('status' in held.threads)) continue;
      past = true;
      if ('areAllCommentsLoaded' in held) found = held;
    }
    if (!found || !menu.shut || (!all && !menu.thread)) return null;
    if (menu.comment && menu.thread.comments.indexOf(menu.comment) < 0) menu.comment = null;
    menu.kind = all ? 'all' : menu.comment ? 'comment' : 'thread';
    if (found.areAllCommentsLoaded === true && found.threads.status === 'loaded' && Array.isArray(found.threads.data)) menu.threads = found.threads.data;
    return menu;
  }

  // Has an open menu of the comments hold the items wanted: at the foot of the panel's
  // own, and in a thread's or a reply's before Figma's item that deletes, which is after
  // its Copy link and its Edit, or at the foot where it has none. They are a group of
  // their own: a line parts them from the item before them and from the one after. A line
  // is a copy of one the menu has, and where it has none, as a thread's and a reply's
  // have not, an element made here that the stylesheet draws as Figma draws its own. The
  // panel's are for every comment, and are there once every comment is loaded.
  function fillComments(box) {
    var list = box.querySelector('ul[role="menu"]');
    var ours = list ? [].slice.call(list.querySelectorAll(':scope > [' + COMMENT_ITEM + ']')) : [];
    if (!list) return;
    if (!commentsWanted) { ours.forEach(function (item) { item.remove(); }); return; }
    // Asked of every open menu at each change of the page, which is no longer than a menu
    // is open: the panel's own has no items of ours until every comment is loaded.
    var menu = ours.length ? null : commentMenu(box);
    if (!menu) return;
    var wanted = menu.kind === 'all' ? (menu.threads ? commentsWanted.all : []) : commentsWanted[menu.kind];
    var model = list.querySelector('li[role="menuitem"]'), foot = list.querySelector(':scope > [data-fpl-select-direction="down"]');
    if (!wanted.length || !model || !model.querySelector('span')) return;
    var before = foot, own = list.querySelector(':scope > li[role="separator"]');
    if (menu.kind !== 'all') {
      [].forEach.call(list.querySelectorAll(':scope > li[role="menuitem"]'), function (row) {
        for (var fiber = fiberOf(row), up = 0; fiber && up < 8; fiber = fiber.return, up++) {
          if (fiber.key === 'deleteThread' || fiber.key === 'delete') before = row;
        }
      });
    }
    var line = function () {
      var made = own ? own.cloneNode(true) : document.createElement('li');
      if (!own) {
        made.setAttribute('role', 'separator');
        made.setAttribute(COMMENT_LINE, '');
      }
      made.setAttribute(COMMENT_ITEM, '');
      list.insertBefore(made, before);
    };
    // Only an item is parted from: a group of Figma's draws a line under itself, and
    // where ours are the first of the menu nothing is before them.
    var last = before ? before.previousElementSibling : list.lastElementChild;
    if (last && /^menuitem/.test(last.getAttribute('role') || '')) line();
    wanted.forEach(function (item) {
      var row = model.cloneNode(true);
      ['id', 'aria-disabled', 'data-fpl-selected', 'aria-checked'].forEach(function (name) { row.removeAttribute(name); });
      row.setAttribute(COMMENT_ITEM, item.id);
      row.querySelector('span').textContent = item.title;
      row.addEventListener('click', function () { chooseComments(box, item.id); });
      list.insertBefore(row, before);
    });
    if (before !== foot) line();
  }

  // A click on an item of ours: the plugin is handed what the menu is of, as it is now,
  // and which of the three it is, and the menu is shut. On the user's own press alone.
  function chooseComments(box, id) {
    var menu = commentMenu(box), wanted = commentsWanted;
    if (!menu || !wanted || !navigator.userActivation || !navigator.userActivation.isActive) return;
    var threads = menu.kind === 'all' ? (menu.threads || []).map(commentThread) : [menu.kind === 'comment' ? commentReply(menu.thread, menu.comment) : commentThread(menu.thread)];
    try { wanted.choose(id, { of: menu.kind, file: document.title.replace(/\s+[–-]\s+Figma$/, ''), threads: threads.filter(Boolean) }); } catch (e) {}
    menu.shut.setOpen(false);
  }

  function findComments() {
    [].forEach.call(document.querySelectorAll('[data-fpl-menu-container]'), function (box) {
      try { fillComments(box); } catch (e) {}
    });
  }

  // What is wanted is what the first running plugin that asked wants. While one has, the
  // page is watched for the menus, which are filled as they come: a frame later they
  // would be seen without the items first.
  function syncComments() {
    commentsWanted = null;
    Object.keys(plugins).forEach(function (id) {
      if (!commentsWanted && plugins[id].running && plugins[id].comments) commentsWanted = plugins[id].comments;
    });
    if (commentsWanted && !commentsWatch) {
      commentsWatch = new MutationObserver(findComments);
      commentsWatch.observe(document.documentElement, { childList: true, subtree: true });
    } else if (!commentsWanted && commentsWatch) {
      commentsWatch.disconnect();
      commentsWatch = null;
    }
    findComments();
  }

  // Figma's own way to a short message over the toolbar, as it shows one after its own
  // Copy link ("Link copied to clipboard"), once found, and when it was last looked for. A
  // message is an action handed to the page's store, and the function that makes one is
  // in the module that keeps the messages shown, told by its shape: seven arguments, the
  // message's kind first and how long it stays fourth. It adds to the messages Figma is
  // showing and touches nothing else.
  var bell = null, bellSought = 0;

  function figmaBell() {
    if (bell || Date.now() - bellSought < 5000) return bell;
    bellSought = Date.now();
    try {
      var load = figmaModules(), ids = load ? Object.keys(load.m) : [];
      for (var i = 0; i < ids.length && !bell; i++) {
        if (String(load.m[ids[i]]).indexOf('getLatestBell') < 0) continue;
        var made = load(ids[i]);
        Object.keys(made || {}).forEach(function (name) {
          if (typeof made[name] === 'function' && made[name].length === 7 && String(made[name]).indexOf('timeoutOverride') >= 0) bell = made[name];
        });
      }
    } catch (e) {}
    return bell;
  }

  // The page's store, from React's records: what its interface hands every action to.
  function figmaStore() {
    for (var fiber = fiberOf(document.querySelector('#react-page button')); fiber; fiber = fiber.return) {
      var held = fiber.memoizedProps && fiber.memoizedProps.value, store = held && typeof held === 'object' ? held.store : null;
      if (store && typeof store.dispatch === 'function' && typeof store.getState === 'function') return store;
    }
    return null;
  }

  // Whether a text is a message for Figma to show: a line, of 80 characters at most.
  function noticeable(text) {
    return typeof text === 'string' && !!text.trim() && text.length <= 80 && !/[\u0000-\u001f\u007f]/.test(text);
  }

  // Has Figma show a short message a plugin has for the user. On the user's own press
  // alone. Whether it was asked to.
  function notice(text) {
    if (!navigator.userActivation || !navigator.userActivation.isActive || !noticeable(text)) return false;
    return say(text);
  }

  function say(text) {
    try {
      var made = figmaBell(), store = made && figmaStore();
      if (!store) return false;
      store.dispatch(made('figmod-notice', false, { message: text }));
      return true;
    } catch (e) { return false; }
  }

  // Has the Mac app save a text a plugin made, where the user says, by the way an export
  // in a format of ours is saved: a file of one name, ending .md or .csv. On the user's
  // own press alone. Whether it was asked to. With a message, Figma shows it once the
  // file is saved, and not where the user turned the saving down: by then the press is
  // long over, so it is not asked for again.
  function saveText(name, text, said) {
    if (!navigator.userActivation || !navigator.userActivation.isActive) return false;
    if (typeof name !== 'string' || !/^[^\/\\:\u0000-\u001f\u007f]{1,200}\.(md|csv)$/.test(name) || name.trim() !== name) return false;
    if (typeof text !== 'string' || !text || text.length > TEXT_MOST) return false;
    saveFormats([{ name: name, bytes: new TextEncoder().encode(text) }], 100).then(function (saved) {
      if (saved && noticeable(said)) say(said);
    }, function () {});
    return true;
  }

  // This page, to the proxy: an id of its own, made new with every load.
  var PAGE = Math.random().toString(36).slice(2, 12), tabsSaid = '{}';

  // What the running plugins say of this page's tab, by plugin, as the proxy is told it: with
  // the request for the settings while there is something said, and once more when there no
  // longer is.
  function tabsQuery() {
    var notes = {};
    Object.keys(plugins).forEach(function (id) {
      if (plugins[id].running && plugins[id].note) notes[id] = plugins[id].note;
    });
    var said = JSON.stringify(notes), query = '';
    if (said !== '{}' || tabsSaid !== '{}') {
      query = '?page=' + PAGE + '&path=' + encodeURIComponent(location.pathname) + '&tabs=' + encodeURIComponent(said);
    }
    tabsSaid = said;
    return query;
  }

  // Ends what a plugin was left watching the page with.
  function unwatch(plugin) {
    plugin.watches.forEach(function (watch) { watch.disconnect(); });
    plugin.watches = [];
  }

  // What the plugin is handed. Asked to watch while it is not running, it is not heard: a
  // timer of a plugin that has stopped would leave a watch nobody ends.
  function pluginHandle(plugin) {
    return {
      options: {},
      plugin: function (hooks) { plugin.hooks = hooks || {}; },
      tab: function (note) { plugin.note = note && typeof note === 'object' ? note : null; },
      selectedText: function () { return plugin.running ? selectedText() : null; },
      selectedFonts: function () { return plugin.running ? selectedFonts() : null; },
      selectFont: function (family, style) { return plugin.running ? selectFont(family, style) : false; },
      memory: function () { return plugin.running ? memory() : null; },
      viewingHistory: function () { return plugin.running ? viewingHistory() : false; },
      show: function (view) { return plugin.running ? show(view) : false; },
      canExpandLayers: function () { return plugin.running ? canExpandLayers() : null; },
      expandLayers: function () { return plugin.running ? expandLayers() : false; },
      layerWords: function (ids, words) { return plugin.running ? layerWords(plugin.id, ids, words) : null; },
      keepLayerWord: function (ids, word) { return plugin.running ? keepLayerWord(plugin.id, ids, word) : false; },
      layerMenu: function (wanted) {
        plugin.layerMenu = plugin.running ? layerMenuChecked(plugin.id, wanted) : null;
        syncLayerMenu();
      },
      fourCorners: function (on) { return plugin.running ? fourCorners(on) : false; },
      cornerSmoothing: function () { return plugin.running ? cornerSmoothing() : null; },
      setCornerSmoothing: function (value, commit) { return plugin.running ? setCornerSmoothing(value, commit) : false; },
      framePresets: function () { return plugin.running ? framePresets() : null; },
      chooseFramePreset: function (n) { return plugin.running ? chooseFramePreset(n) : false; },
      pages: function () { return plugin.running ? pages() : null; },
      showPage: function (n) { return plugin.running ? showPage(n) : false; },
      chooseFont: function (family) { return plugin.running ? chooseFont(family) : false; },
      previewFont: function (family) { return plugin.running ? previewFont(family) : false; },
      exportDefaults: function (map) {
        plugin.exports = plugin.running ? exportsChecked(map) : null;
        syncExports();
      },
      exportFormats: function (wanted) {
        var quality = wanted && wanted.quality, formats = wanted && wanted.formats;
        var sound = plugin.running && Number.isInteger(quality) && quality >= 1 && quality <= 100 && Array.isArray(formats);
        plugin.formats = sound ? { quality: quality, formats: formats.filter(function (format) { return FORMATS.hasOwnProperty(format); }) } : null;
        syncFormats();
      },
      exportNames: function (rule) {
        plugin.names = plugin.running && typeof rule === 'function' ? rule : null;
        syncNames();
      },
      commentMenu: function (wanted) {
        plugin.comments = plugin.running ? commentsChecked(wanted) : null;
        syncComments();
      },
      saveText: function (name, text, said) { return plugin.running ? saveText(name, text, said) : false; },
      notice: function (text) { return plugin.running ? notice(text) : false; },
      sizeLimits: function (which) {
        plugin.limits = plugin.running && (which === 'set' || which === 'all') ? which : null;
        syncLimits();
      },
      importEPS: function () {
        plugin.imports = plugin.running ? 'eps' : null;
        syncImport();
      },
      importPDF: function (how) {
        plugin.imports = plugin.running ? 'pdf' : null;
        plugin.importsBare = !!how && how.paper === false;
        plugin.importsText = !!how && how.text === 'editable';
        syncImport();
      },
      observe: function (fn) {
        if (!plugin.running || typeof fn !== 'function') return;
        var watch = new MutationObserver(function (changes) { try { fn(changes); } catch (e) {} });
        watch.observe(document.documentElement, { childList: true, subtree: true });
        plugin.watches.push(watch);
      }
    };
  }

  // Has the plugin running or not, as the settings say, with the options they give it. The
  // options it was started with are noted before it starts: one that throws is not started
  // again each time the settings are read. It is stopped, for what it did before it threw.
  function syncPlugin(id) {
    var plugin = plugins[id], state = (settings.plugins || {})[id];
    var off = document.documentElement.hasAttribute('data-figmod-off');
    var wanted = state && state.enabled && !off ? JSON.stringify(state.options) : null;
    if (wanted === plugin.started) return;
    if (plugin.running) {
      try { if (plugin.hooks.stop) plugin.hooks.stop(); } catch (e) {}
      plugin.running = false;
      plugin.note = null;
      unwatch(plugin);
      if (plugin.exports) { plugin.exports = null; syncExports(); }
      if (plugin.formats) { plugin.formats = null; syncFormats(); }
      if (plugin.names) { plugin.names = null; syncNames(); }
      if (plugin.comments) { plugin.comments = null; syncComments(); }
      if (plugin.limits) { plugin.limits = null; syncLimits(); }
      if (plugin.imports) { plugin.imports = null; syncImport(); }
      if (plugin.layerMenu) { plugin.layerMenu = null; syncLayerMenu(); }
    }
    plugin.started = wanted;
    if (wanted === null) return;
    try {
      if (!plugin.handle) {
        plugin.handle = pluginHandle(plugin);
        plugin.body(plugin.handle);
      }
      plugin.handle.options = JSON.parse(wanted);
      plugin.running = true;
      if (plugin.hooks.start) plugin.hooks.start();
    } catch (e) {
      try { if (plugin.hooks.stop) plugin.hooks.stop(); } catch (e) {}
      plugin.running = false;
      plugin.note = null;
      unwatch(plugin);
      if (plugin.exports) { plugin.exports = null; syncExports(); }
      if (plugin.formats) { plugin.formats = null; syncFormats(); }
      if (plugin.names) { plugin.names = null; syncNames(); }
      if (plugin.comments) { plugin.comments = null; syncComments(); }
      if (plugin.limits) { plugin.limits = null; syncLimits(); }
      if (plugin.imports) { plugin.imports = null; syncImport(); }
      if (plugin.layerMenu) { plugin.layerMenu = null; syncLayerMenu(); }
    }
  }

  function syncPlugins() {
    Object.keys(plugins).forEach(syncPlugin);
  }

  // A plugin's script hands itself over as it is read, which is after this script has run: so
  // one that is on is started here and not below. Each id is heard once, and the function is
  // taken away when the page has been read, as the tools' and the actions' tables are.
  window.__figmodPlugin = function (id, body) {
    if (typeof id !== 'string' || typeof body !== 'function' || Object.prototype.hasOwnProperty.call(plugins, id)) return;
    plugins[id] = { id: id, body: body, handle: null, hooks: {}, started: null, running: false, watches: [], note: null };
    syncPlugin(id);
  };
  document.addEventListener('DOMContentLoaded', function () {
    try { delete window.__figmodPlugin; } catch (e) {}
  });

  // ---- settings ----------------------------------------------------------------------------
  // Applied by window.__figmodApply (payload/figmod-apply.js, inlined ahead of this script).
  var apply = window.__figmodApply;

  var settings = CONFIG.settings || {};
  apply(settings);
  syncTools();
  syncCursors();
  syncAI();
  // The engine reads a few of its colours once and keeps them (the round handles on a shape
  // are the ones seen), so a colour changed since is theirs only in a page loaded again. The
  // settings count the times that was asked for, and a page with an engine that sees the
  // count go up loads itself again. Up, and not only changed: a settings file that cannot be
  // read for a moment counts as none. The count is taken from what is polled, never from the
  // settings the page came with: whatever those were, a page that has just loaded is not sent
  // round again. Asked each second until it has gone, since Figma holds a page that has
  // changes still to save.
  var reloads = null;

  // A toolbar that is to go leaves first. Figma brings its toolbar in by an animation of its
  // own (seen live: its `transform` from 120% of its height below to its place, in 200ms),
  // which plays again whenever the toolbar comes back from not being displayed: so one shown
  // again comes up into place, and one hidden went at once. Here it goes the same way back,
  // and the settings that show no toolbar are taken when it has gone: until then everything
  // is where it was, the toolbar's place and what goes with it included.
  //
  // The way out is one animation, turned round where the toolbar is to stay after all and
  // round again where it is not, so that what was asked for last is what shows, from where
  // the toolbar is. `wanted` is what is taken at its end, and there only while it is on its
  // way out. By `translate`, which Figma's animation has nothing of and is added to, so a
  // toolbar hidden as it comes in goes from where it is. Sooner than Figma brings one in, and
  // at one speed: eased in over 200ms it hardly moved at first, which the owner found late.
  // Not in a tab nobody sees, nor under Reduce Motion.
  var LEAVE = [{ translate: '0 0' }, { translate: '0 120%' }], LEAVE_TIME = 140;
  var leaving = null, wanted = null;

  function showsToolbar(s) { return !(s.toolbar && !s.toolbar.length); }

  // The toolbar, where it can be seen to leave.
  function toolbarInSight() {
    if (document.hidden || document.documentElement.hasAttribute('data-figmod-off') || matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
    return document.querySelector('[data-testid="design-toolbelt-wrapper"] [role="toolbar"]');
  }

  function takeSettings(s) {
    settings = s;
    apply(settings);
    syncTools();
    syncCursors();
    syncAI();
    syncPlugins();
    resync();
  }

  // Settings that differ from the last heard: taken at once, but for ones that show no
  // toolbar where the page has one.
  function heed(s) {
    var toolbar = showsToolbar(settings) && !showsToolbar(s) && toolbarInSight();
    if (toolbar) {
      if (!leaving) (leaving = toolbar.animate(LEAVE, { duration: LEAVE_TIME, fill: 'forwards' })).onfinish = left;
      else if (!wanted) leaving.reverse();
      wanted = s;
      return;
    }
    if (wanted) leaving.reverse();
    wanted = null;
    if (JSON.stringify(s) !== JSON.stringify(settings)) takeSettings(s);
  }

  // The toolbar has gone, or is back in its place.
  function left() {
    var ended = leaving, s = wanted;
    leaving = wanted = null;
    try { if (s) takeSettings(s); } finally { ended.cancel(); }
  }

  // Asked each second, and as the proxy says the settings have changed: so an answer can come
  // after that of a later asking, and is passed over then.
  var asked = 0, answered = 0;
  function poll() {
    var mine = ++asked;
    fetch(base + '/__figmod/settings' + tabsQuery()).then(function (r) { return r.json(); }).then(function (s) {
      if (mine < answered) return;
      answered = mine;
      if (reloads === null || !bindings) reloads = s.reloads;
      if (s.reloads > reloads) return location.reload();
      if (JSON.stringify(s) !== JSON.stringify(wanted || settings)) heed(s);
    }).catch(function () {});
  }

  setInterval(function () {
    // Each time, not only on a change: the editor may not have been up yet, and Figma may have
    // reloaded its shortcuts since.
    try { watchCanvas(); syncLayout(); syncShortcuts(); syncMode(); syncPreferences(); syncAssistant(); syncLimits(); syncImport(); syncLayerMenu(); } catch (e) {}
    try { syncCorners(); } catch (e) {}
    if (settings.selectionColor || settings.hideSelection || settings.guideColor) resync();
    poll();
  }, 1000);

  // The proxy says when the settings file has changed, so that a change shows as it is made
  // and not at the next second. Heeded in a tab that is seen: a setting dragged changes ten
  // times a second, and every other tab taking each would be work nobody sees, so those keep
  // to the asking each second, which the browser slows for them. That asking is also what is
  // left where the proxy cannot be heard.
  try {
    new WebSocket(base.replace('http', 'ws') + '/__figmod/changes').onmessage = function () { if (!document.hidden) poll(); };
  } catch (e) {}

  try { fetch(base + '/__figmod/alive').catch(function () {}); } catch (e) {}

})();
