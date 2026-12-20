'use strict';
// No tooltips in the right panel.
//
// Figma shows a tooltip for what is under the pointer, or has the focus, by going up from it
// to the first element that asks for one (data-tooltip, or data-dropdown-tooltip beside an
// open menu). Such an element can also say that the pointer is to give it none
// (data-tooltip-ignore-mouse, Figma's own, which a few of its controls have): then Figma
// goes no further and shows nothing, for the pointer or for the focus.
//
// So the tooltip is stopped where it would begin, and not hidden once it is there. As the
// pointer comes over something in the right panel, or the focus into it, every element from
// there up to the panel that asks for a tooltip is given that attribute, before Figma hears
// of the same event: this listens on the window, ahead of the page. What is given one is
// marked, and has it taken away again when the plugin stops. An element that had it from
// Figma is left as it was.
//
// It was first a rule that did not display Figma's tooltip while the pointer was in the
// panel. Figma still made the tooltip, measured it while it had no size, and left it up for
// a moment after the pointer was gone from the panel, where it showed, squeezed.
var PANEL = '[data-testid="properties-panel"]';
var ASKS = '[data-tooltip], [data-dropdown-tooltip]';
var IGNORE = 'data-tooltip-ignore-mouse';
var MARK = 'data-figmod-quiet-panel';

function quiet(event) {
  var at = event.target, panel = at && at.nodeType === 1 ? at.closest(PANEL) : null;
  for (; panel && at && at !== panel; at = at.parentElement) {
    if (!at.matches(ASKS) || at.hasAttribute(IGNORE)) continue;
    at.setAttribute(IGNORE, 'true');
    at.setAttribute(MARK, '');
  }
}

figmod.plugin({
  start: function () {
    window.addEventListener('mouseover', quiet, true);
    window.addEventListener('focusin', quiet, true);
  },
  stop: function () {
    window.removeEventListener('mouseover', quiet, true);
    window.removeEventListener('focusin', quiet, true);
    [].forEach.call(document.querySelectorAll('[' + MARK + ']'), function (marked) {
      marked.removeAttribute(IGNORE);
      marked.removeAttribute(MARK);
    });
  }
});
