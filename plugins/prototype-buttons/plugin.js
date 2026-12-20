'use strict';
// Present and Preview buttons: the two ways Figma plays a prototype, each a button of its
// own at the head of the right panel.
//
// Figma has one button there and a menu beside it: the button plays the prototype the way
// last chosen in the menu, in a tab of its own (Present) or beside the canvas (Preview). So
// the other way is always two clicks off, and which one the button is cannot be told
// without opening the menu. Here each has a button that is always that one. Which of the
// two are there, and in which order, is the user's (the "buttons" option: both either way
// round, or one alone), and so is whether Figma's menu stays after them. Figma's own button
// is not shown (plugin.css).
//
// They are put in the box Figma has its own pair in, so they are where those were and under
// whatever Figma lays over the panel: at its end, and brought before the menu's arrow by
// the stylesheet. Figma draws that box again as the file
// and the mode change, so it is looked for as the page changes. A button runs Figma's own
// action for its view, by figmod.show, and its tooltip is Figma's own for that action, with
// the shortcut the user has for it: Figma looks it up from the action's name.
var MARK = 'data-figmod-prototype-buttons';
// Figma's own icons for the two, from its page and its code.
var VIEWS = {
  present: { view: 'present', action: 'present-as-prototype', icon: 'M6 5.903C6 4.43 7.604 3.518 8.87 4.27l10.15 6.028c1.307.776 1.305 2.668-.003 3.441l-10.15 5.995c-1.228.725-2.768-.11-2.863-1.5L6 18.1zM7 18.1a.9.9 0 0 0 1.357.774l10.152-5.995a1 1 0 0 0 .002-1.72L8.359 5.13A.9.9 0 0 0 7 5.903z' },
  preview: { view: 'preview', action: 'toggle-inline-preview', icon: 'M18 4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM5 8v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zm4.5 3.451c0-.92.95-1.504 1.754-1.144l.158.084 3.278 2.05a1.25 1.25 0 0 1 0 2.119l-3.278 2.05A1.25 1.25 0 0 1 9.5 15.548zm1.383-.212a.25.25 0 0 0-.383.212v4.098a.25.25 0 0 0 .383.212l3.278-2.05a.25.25 0 0 0 0-.423zM6 5a1 1 0 0 0-1 1v1h14V6a1 1 0 0 0-1-1z' }
};
var SVG = 'http://www.w3.org/2000/svg';

function button(of) {
  var el = document.createElement('button'), svg = document.createElementNS(SVG, 'svg'), path = document.createElementNS(SVG, 'path');
  el.type = 'button';
  // Figma's tooltips are for any element that asks for one this way: by an action's name.
  el.setAttribute('data-tooltip-type', 'lookup');
  el.setAttribute('data-tooltip', of.action);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', of.icon);
  svg.appendChild(path);
  el.appendChild(svg);
  el.addEventListener('click', function () { figmod.show(of.view); });
  return el;
}

// Figma's own button is told by a name it keeps whichever way it plays.
function place() {
  var own = document.querySelector('button[data-onboarding-key="prototype-view-flyout"]'), box = own && own.parentElement;
  if (!box || box.querySelector(':scope > [' + MARK + ']')) return;
  var pair = document.createElement('span');
  pair.setAttribute(MARK, '');
  // The option is the views that have a button, in their order: "preview-present".
  figmod.options.buttons.split('-').forEach(function (view) {
    if (VIEWS.hasOwnProperty(view)) pair.appendChild(button(VIEWS[view]));
  });
  box.appendChild(pair);
}

figmod.plugin({
  start: function () {
    figmod.observe(place);
    place();
  },
  stop: function () {
    [].forEach.call(document.querySelectorAll('[' + MARK + ']'), function (pair) { pair.remove(); });
  }
});
