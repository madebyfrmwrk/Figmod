'use strict';
// Expand layers: a button at the head of the Layers panel that expands every layer, before
// Figma's own that collapses them.
//
// Figma has a button that collapses every layer, there only while one is expanded, and none
// that expands them. Here the two are always there, and each is dimmed while it has nothing
// to do: Expand while no layer the panel lists is collapsed, Collapse while none is
// expanded.
//
// Collapse is Figma's own button wherever Figma shows it. Where it shows none, a dimmed one
// of ours is where it would be, and the stylesheet shows that one only then (plugin.css):
// the two are never seen together. Expand has Figma expand the page as it expands one layer
// with all that is in it (figmod.expandLayers), and is dimmed by what Figma says of the
// panel's rows (figmod.canExpandLayers), asked after a press, when Figma's button comes or
// goes, when the list of layers grows or shrinks, and twice a second for what changes it
// without any of those.
//
// Both are put in the box Figma keeps for its button, after the title of the Layers
// section, and set in order by the stylesheet. Figma draws that box again as the panel
// changes, so it is looked for as the page changes.
//
// Option-Shift-L presses Expand, as Option-L is Figma's own for Collapse. Nothing of Figma's
// has that key: no action in any of its keyboard layouts, and none of its app's own.
var MARK = 'data-figmod-expand-layers';
// Figma's own icons: its Collapse button's, and for Expand its Motion timeline's.
var ICONS = {
  expand: 'M12.5 16a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1zm5.647-1.854a.5.5 0 0 1 .707.707l-2 2-.079.065a.5.5 0 0 1-.628-.064l-2-2-.065-.079a.5.5 0 0 1 .693-.693l.079.064 1.646 1.647zM12.5 13a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1zm0-3a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1zm3.646-2.854a.5.5 0 0 1 .63-.064l.078.064 2 2a.5.5 0 0 1-.707.708L16.5 8.207l-1.646 1.647-.079.064a.5.5 0 0 1-.693-.693l.064-.079zM12.5 7a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1z',
  collapse: 'M12.5 16a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1zm3.725-1.918a.5.5 0 0 1 .628.064l2 2a.5.5 0 1 1-.707.707L16.5 15.208l-1.646 1.646a.5.5 0 1 1-.707-.707l2-2zM12.5 13a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1zm0-3a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1zm5.647-2.854a.5.5 0 1 1 .707.708l-2 2a.5.5 0 0 1-.63.064l-.078-.064-2-2a.5.5 0 1 1 .707-.708L16.5 8.793zM12.5 7a.5.5 0 0 1 0 1h-7a.5.5 0 0 1 0-1z'
};
var SVG = 'http://www.w3.org/2000/svg';
var timer = 0, seen = '';

function button(which) {
  var el = document.createElement('button'), svg = document.createElementNS(SVG, 'svg'), path = document.createElementNS(SVG, 'path');
  el.type = 'button';
  el.setAttribute(MARK, which);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', ICONS[which]);
  svg.appendChild(path);
  el.appendChild(svg);
  return el;
}

// Figma's box for its Collapse button: what comes after the button that opens and closes
// the section the layers are in, which names the section it controls. It is that box only
// while it holds nothing but Figma's button and ours.
function box(list) {
  for (var el = list; el; el = el.parentElement) {
    var title = el.id && document.querySelector('button[aria-controls="' + CSS.escape(el.id) + '"]');
    if (!title) continue;
    var found = title.nextElementSibling;
    return found && [].every.call(found.children, function (child) {
      return child.hasAttribute(MARK) || child.getAttribute('data-testid') === 'collapse-layers-button';
    }) ? found : null;
  }
  return null;
}

// Expand is dimmed while no layer is collapsed.
function sync() {
  var expand = document.querySelector('[' + MARK + '="expand"]');
  if (!expand) return;
  if (figmod.canExpandLayers()) expand.removeAttribute('aria-disabled');
  else expand.setAttribute('aria-disabled', 'true');
}

// What a press of Expand does, by the pointer or by its key: nothing while it is dimmed.
function press() {
  var expand = document.querySelector('[' + MARK + '="expand"]');
  if (expand && expand.getAttribute('aria-disabled') !== 'true' && figmod.expandLayers()) sync();
}

// Whether what is typed now is text: into a field, or into a text layer being edited. While
// nothing is, Figma keeps the focus in a hidden field of its own, of the class "focus-target".
function typing() {
  var at = document.activeElement;
  if (!at) return false;
  if (at.isContentEditable || at.tagName === 'TEXTAREA') return true;
  return at.tagName === 'INPUT' && !at.classList.contains('focus-target');
}

// Option-Shift-L, while Expand is in the page and nothing is being typed: typed, it is a
// letter of its own. The key is told by its keyCode, 76 for L: with Option held what a key
// types is a sign, and where a key is on the keyboard is not the same letter in every layout.
function key(event) {
  if (event.keyCode !== 76 || !event.altKey || !event.shiftKey || event.metaKey || event.ctrlKey || typing()) return;
  if (!document.querySelector('[' + MARK + '="expand"]')) return;
  event.preventDefault();
  if (!event.repeat) press();
}

// Not where the layers cannot be read: an Expand that is never to be pressed is not shown.
function place(list) {
  var into = box(list);
  if (!into || into.querySelector(':scope > [' + MARK + ']') || figmod.canExpandLayers() === null) return;
  var expand = button('expand'), collapse = button('collapse');
  expand.setAttribute('aria-label', 'Expand layers');
  expand.setAttribute('data-tooltip-type', 'text');
  expand.setAttribute('data-tooltip', 'Expand layers');
  expand.setAttribute('data-tooltip-shortcut', '⌥⇧L');
  expand.addEventListener('click', press);
  // Figma's own tooltip for its button, which it looks up from the action's name.
  collapse.setAttribute('data-tooltip-type', 'lookup');
  collapse.setAttribute('data-tooltip', 'collapse-layers');
  collapse.setAttribute('aria-disabled', 'true');
  into.appendChild(expand);
  into.appendChild(collapse);
  sync();
}

// As the page changes. Figma's button coming or going is when to ask again, and so is the
// list of layers growing or shrinking: how tall it is Figma writes on a box round it.
function look() {
  var list = document.querySelector('[data-testid="objects-panel"]'), sized = list && list.closest('[style*="min-height"]');
  var now = (sized ? sized.style.minHeight : '') + (document.querySelector('[data-testid="collapse-layers-button"]') ? ' some' : ' none');
  place(list);
  if (now === seen) return;
  seen = now;
  sync();
}

figmod.plugin({
  start: function () {
    figmod.observe(look);
    look();
    timer = setInterval(sync, 500);
    window.addEventListener('keydown', key, true);
  },
  stop: function () {
    clearInterval(timer);
    window.removeEventListener('keydown', key, true);
    [].forEach.call(document.querySelectorAll('[' + MARK + ']'), function (el) { el.remove(); });
  }
});
