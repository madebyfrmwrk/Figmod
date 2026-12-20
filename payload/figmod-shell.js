/* Figmod in the tab strip: the page of Figma's own that holds a window's tabs
 * (app.asar/shell.html), which the proxy reaches over Figma's debugging pipe.
 *
 * The proxy runs this each time what the tabs are to show has changed, with the plugins'
 * stylesheets for the strip and what the pages said of their tabs. No plugin's script is ever
 * here: this page can close tabs and windows. A plugin's script, in a file's own page, says
 * what its tab belongs to (figmod.tab in payload/figmod.js); here each tab is marked with
 * that, and the plugin's shell.css draws from the marks, gated as every stylesheet of ours is.
 * payload/figmod.css lists the marks.
 *
 * A tab is the element with role="tab", and which file it has open is in React's record of
 * it: the tab as Figma's main process describes it, whose path is the kind of file and its
 * key ("/file/<key>"). Nothing is put into React's tree: a mark is an attribute or a variable
 * on an element React made, written only where it differs. React draws tabs again as they
 * are moved, opened and closed, so the strip is watched and marked again.
 *
 * With no stylesheet and nothing said, everything this put in is taken out.
 */
window.__figmodShell = window.__figmodShell || (function () {
  'use strict';
  var TAB = 'data-figmod-tab-', TABS = 'data-figmod-tabs-', VARIABLE = '--figmod-tab-', STYLE = 'figmod-plugin-';
  var FILE_KEY = /^\/[a-z]+\/([0-9A-Za-z]{22,128})(?:\/|$)/;
  var notes = {}, watch = null, asked = false;

  // The key of the file a tab has open, from React's record on its element; null for a tab
  // that has no file, as Home's has none.
  function fileKey(element) {
    var name = Object.keys(element).filter(function (k) { return k.indexOf('__reactFiber$') === 0; })[0];
    var record = name ? element[name] : null;
    for (var hops = 0; record && hops < 8; hops++, record = record.return) {
      var tab = record.memoizedProps && record.memoizedProps.tab;
      if (tab && typeof tab.path === 'string') {
        var key = FILE_KEY.exec(tab.path);
        return key ? key[1] : null;
      }
    }
    return null;
  }

  // Has the element's attributes that begin so be the ones wanted, and no others.
  function setAttributes(element, prefix, wanted) {
    [].slice.call(element.attributes).forEach(function (attribute) {
      if (attribute.name.indexOf(prefix) === 0 && !(attribute.name in wanted)) element.removeAttribute(attribute.name);
    });
    Object.keys(wanted).forEach(function (name) {
      if (element.getAttribute(name) !== wanted[name]) element.setAttribute(name, wanted[name]);
    });
  }

  function mark() {
    asked = false;
    var groups = {};
    [].forEach.call(document.querySelectorAll('[role="tab"]'), function (element) {
      var key = fileKey(element), said = key && notes[key] || {}, attributes = {}, variables = {};
      Object.keys(said).forEach(function (id) {
        var note = said[id];
        attributes[TAB + id] = note.group;
        if (note.text) attributes[TAB + id + '-text'] = note.text;
        if (note.image) {
          attributes[TAB + id + '-image'] = '';
          variables[VARIABLE + id + '-image'] = 'url("' + note.image + '")';
        }
        // A level is said twice: as an attribute, for a rule to hang on, and as a number a
        // stylesheet can reckon with.
        if (typeof note.level === 'number') {
          attributes[TAB + id + '-level'] = String(note.level);
          variables[VARIABLE + id + '-level'] = String(note.level);
        }
        (groups[id] = groups[id] || {})[note.group] = true;
      });
      setAttributes(element, TAB, attributes);
      [].slice.call(element.style).forEach(function (name) {
        if (name.indexOf(VARIABLE) === 0 && !(name in variables)) element.style.removeProperty(name);
      });
      Object.keys(variables).forEach(function (name) {
        if (element.style.getPropertyValue(name) !== variables[name]) element.style.setProperty(name, variables[name]);
      });
    });
    // The tabs a plugin marked belong to more than one thing, or they do not.
    var mixed = {};
    Object.keys(groups).forEach(function (id) {
      if (Object.keys(groups[id]).length > 1) mixed[TABS + id + '-mixed'] = '';
    });
    setAttributes(document.documentElement, TABS, mixed);
  }

  // Marked once for all that changed in a frame, not once a change.
  function ask() {
    if (asked) return;
    asked = true;
    requestAnimationFrame(mark);
  }

  return function (styles, said) {
    notes = said || {};
    [].forEach.call(document.querySelectorAll('style[id^="' + STYLE + '"]'), function (style) {
      if (!(style.id.slice(STYLE.length) in styles)) style.remove();
    });
    Object.keys(styles).forEach(function (id) {
      var style = document.getElementById(STYLE + id);
      if (!style) { style = document.createElement('style'); style.id = STYLE + id; (document.head || document.documentElement).appendChild(style); }
      if (style.textContent !== styles[id]) style.textContent = styles[id];
    });
    mark();
    var wanted = Object.keys(styles).length > 0 || Object.keys(notes).length > 0;
    if (wanted && !watch) {
      watch = new MutationObserver(ask);
      watch.observe(document.documentElement, { childList: true, subtree: true });
    } else if (!wanted && watch) {
      watch.disconnect();
      watch = null;
    }
    if (!wanted) delete window.__figmodShell;
  };
})();
