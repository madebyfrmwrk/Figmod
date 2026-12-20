'use strict';
// Show keys: each shortcut pressed and each click that is more than a plain one, shown on the
// canvas for a moment, for whoever is watching the screen.
//
// A key is shown when it is a shortcut, never when it is typing. With Command, Option or
// Control held it is one. Without them it is one only while the keyboard is Figma's own: the
// editor keeps the focus in a hidden field of its own (an <input> of the class
// "focus-target") while nothing is being typed, and in an editable element while a text layer
// is edited, and a field of a panel is a field. So a letter typed into a layer or a field is
// not shown, and V for the Move tool is. Every key, typing too, is an option, for whoever
// wants what they type seen: it is off until it is turned on.
//
// A right or a middle click is always shown, since nothing on the screen tells it from a left
// one, and a left click with a key held, which is what a selection or a duplicate is made
// with. A click that turns into a drag is called one. Every click, or none, is an option.
//
// A few shortcuts never reach a page: Figma's app takes them first (Command-W, Command-T,
// Command and a digit). They are not shown.
//
// The keys are an element of the plugin's own on <body>, in a corner of the window or of the
// canvas, which is the window less the panels at its sides, and past the toolbar where that
// is in the way.
var MARK = 'data-figmod-show-keys';
var SHOWN = 'data-shown';
var STAY = 1500;
// How far in from a corner: of the window, and of the canvas, where it is clear of the rulers
// along the canvas's top and left, which are 20px.
var INSET = { window: 16, canvas: 32 };
var GAP = 8;
// What a key is called, by where it is on the keyboard: so Option-D is D and not the sign it types.
var NAMES = {
  Escape: 'Esc', Enter: 'Return', NumpadEnter: 'Return', Backspace: 'Delete', Delete: 'Del', Tab: 'Tab', Space: 'Space',
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', PageUp: 'Page Up', PageDown: 'Page Down', Home: 'Home', End: 'End',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: '\'', Comma: ',', Period: '.', Slash: '/', Backquote: '`'
};
var keys = null, timer = 0, press = null;

function named(code) {
  if (NAMES[code]) return NAMES[code];
  var match = /^(?:Key|Digit|Numpad)(.+)$/.exec(code);
  return match ? match[1] : /^F\d+$/.test(code) ? code : null;
}

// The keys held with it, in the order the Mac writes them.
function held(event) {
  var caps = [];
  if (event.ctrlKey) caps.push('⌃');
  if (event.altKey) caps.push('⌥');
  if (event.shiftKey) caps.push('⇧');
  if (event.metaKey) caps.push('⌘');
  return caps;
}

// Whether what is typed now is text: into a field, or into a text layer being edited.
function typing() {
  var at = document.activeElement;
  if (!at) return false;
  if (at.isContentEditable || at.tagName === 'TEXTAREA') return true;
  return at.tagName === 'INPUT' && !at.classList.contains('focus-target');
}

// Where the element's left and top are to be, for its size.
function place(width, height) {
  var position = figmod.options.position, canvas = /^canvas/.test(position), inset = canvas ? INSET.canvas : INSET.window;
  var left = canvas && document.getElementById('left-panel-container'), right = canvas && document.querySelector('[data-testid="properties-panel"]');
  var toolbar = document.querySelector('[data-testid="design-toolbelt-wrapper"]');
  var from = left ? left.getBoundingClientRect().right : 0, to = right ? right.getBoundingClientRect().left : window.innerWidth;
  if (!(to > from)) { from = 0; to = window.innerWidth; }
  var x = /left$/.test(position) ? from + inset : to - inset - width;
  var top = /-top-/.test(position), y = top ? inset : window.innerHeight - inset - height;
  // A toolbar that lies across where the keys would be has them past it, and past what
  // another plugin shows over it.
  var bar = toolbar ? toolbar.getBoundingClientRect() : null;
  if (bar && bar.width > bar.height && bar.left < x + width && bar.right > x && (bar.top < window.innerHeight / 2) === top) {
    var over = document.querySelector('[data-figmod-letter-count][data-shown]'), count = over ? over.getBoundingClientRect() : null;
    y = top ? bar.bottom + GAP : Math.min(bar.top, count ? count.top : bar.top) - GAP - height;
  }
  return { left: Math.round(x) + 'px', top: Math.round(y) + 'px' };
}

function show(caps) {
  if (!document.body) return;
  if (!keys) {
    keys = document.createElement('div');
    keys.setAttribute(MARK, '');
    document.body.appendChild(keys);
  }
  while (keys.firstChild) keys.removeChild(keys.firstChild);
  caps.forEach(function (cap) { keys.appendChild(document.createElement('kbd')).textContent = cap; });
  var at = place(keys.offsetWidth, keys.offsetHeight);
  if (keys.style.left !== at.left) keys.style.left = at.left;
  if (keys.style.top !== at.top) keys.style.top = at.top;
  if (!keys.hasAttribute(SHOWN)) {
    // Read once, so that where it is has been taken in before it starts to show.
    void keys.offsetWidth;
    keys.setAttribute(SHOWN, '');
  }
  clearTimeout(timer);
  timer = setTimeout(function () { if (keys) keys.removeAttribute(SHOWN); }, STAY);
}

function down(event) {
  var name = named(event.code);
  if (!name) return;
  if (!figmod.options.every && !event.metaKey && !event.altKey && !event.ctrlKey && typing()) return;
  show(held(event).concat(name));
}

function clicked(event) {
  var clicks = figmod.options.clicks, caps = held(event);
  if (clicks === 'none') return;
  var name = event.button === 2 ? 'Right click' : event.button === 1 ? 'Middle click' : event.button === 0 && (caps.length || clicks === 'all') ? 'Click' : null;
  if (!name) return;
  show(caps.concat(name));
  press = event.button === 0 ? { x: event.clientX, y: event.clientY, caps: caps } : null;
}

// A click that travels is a drag.
function moved(event) {
  if (!press || Math.abs(event.clientX - press.x) + Math.abs(event.clientY - press.y) < 4) return;
  show(press.caps.concat('Drag'));
  press = null;
}

function up() {
  press = null;
}

figmod.plugin({
  start: function () {
    window.addEventListener('keydown', down, true);
    window.addEventListener('mousedown', clicked, true);
    window.addEventListener('mousemove', moved, true);
    window.addEventListener('mouseup', up, true);
  },
  stop: function () {
    window.removeEventListener('keydown', down, true);
    window.removeEventListener('mousedown', clicked, true);
    window.removeEventListener('mousemove', moved, true);
    window.removeEventListener('mouseup', up, true);
    clearTimeout(timer);
    if (keys) keys.remove();
    keys = press = null;
  }
});
