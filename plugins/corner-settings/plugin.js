'use strict';
// Corner settings up front: in the Appearance section, a field for each corner and how
// smooth the corners are, there at all times.
//
// Figma has one Corner radius field and a button beside it that shows four more, a corner
// each, and with those a second button, which opens a window with a slider for how smooth
// the corners are. Here the four fields are shown (figmod.fourCorners), the slider and its
// field are in the section itself, under the corners, and neither button is: the
// stylesheet has the rows take the room the buttons had (plugin.css).
//
// The four fields are Figma's own. The slider and its field are ours, set out and drawn as
// those of Figma's window are, with its mark at the smoothness iOS has and the word under
// it, which gives that smoothness when pressed. What they set, Figma writes
// (figmod.setCornerSmoothing): not committed while the slider is dragged and committed as
// it is let go, so that a drag is one step to undo.
//
// They are put after the row that has Figma's own button for its window, wherever Figma
// has that: under the four corners, or under Corner radius for a layer with one radius.
// Figma draws the section again as the selection changes, so it is looked at as the page
// changes, and the smoothness is asked for then and ten times a second: an undo changes it
// and nothing in the page.
var MARK = 'data-figmod-corner-settings';
var PANEL = '[data-testid="appearance-panel"]';
var FOUR = '[data-testid="individual-corners-toggle-button"]';
var control = null, slider = null, field = null;
// What the control shows, the button the four fields were last asked of, whether they were
// had by us, the slider being dragged, and a field being left without its text taken.
var shown = null, asked = null, turned = false, dragging = false, leaving = false, timer = 0;

function part(tag, name) {
  var el = document.createElement(tag);
  el.setAttribute(MARK, name);
  return el;
}

function show(now) {
  var percent = Math.round(now.value * 100), words = now.mixed ? 'Mixed' : percent + '%';
  if (!shown || shown.value !== now.value || shown.mixed !== now.mixed) {
    control.style.setProperty('--figmod-corner-settings-at', percent + '%');
    slider.setAttribute('aria-valuenow', percent);
    slider.setAttribute('aria-valuetext', words);
    slider.toggleAttribute('data-modified', percent !== 0);
    slider.toggleAttribute('data-mixed', now.mixed);
  }
  if (document.activeElement !== field && field.value !== words) field.value = words;
  shown = now;
}

// What Figma says the smoothness is, but for a slider that is being dragged: it is ahead.
function sync() {
  if (!control || !control.isConnected || dragging) return;
  var now = figmod.cornerSmoothing();
  if (now) show(now);
}

// A hundredth is the least there is: a drag that has not moved one writes nothing.
function set(value, commit) {
  value = Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
  if (!commit && shown && !shown.mixed && shown.value === value) return;
  if (figmod.setCornerSmoothing(value, commit)) show({ value: value, mixed: false });
}

// Where along the slider the pointer is, from 0 to 1.
function along(event) {
  var box = slider.getBoundingClientRect();
  return box.width ? (event.clientX - box.left) / box.width : 0;
}

// The slider is let go: what it is at is committed, and the focus given up, so that Figma's
// keys, undo among them, work at once. Tabbed to, the slider keeps it and has the arrows.
function drop(value) {
  dragging = false;
  set(value, true);
  slider.blur();
}

function build() {
  var label = part('span', 'label'), ios = part('button', 'ios');
  control = part('div', '');
  slider = part('div', 'slider');
  field = part('input', 'field');
  // Figma keeps from its canvas the keys of what is so marked: the arrows here move the
  // slider and not the selected layer.
  control.setAttribute('data-fullscreen-prevent-event-capture-keys', 'true');
  label.textContent = 'Corner smoothing';
  slider.setAttribute('role', 'slider');
  slider.setAttribute('tabindex', '0');
  slider.setAttribute('aria-label', 'Corner smoothing');
  slider.setAttribute('aria-valuemin', '0');
  slider.setAttribute('aria-valuemax', '100');
  ['range', 'hint', 'thumb'].forEach(function (name) { slider.appendChild(part('i', name)); });
  field.type = 'text';
  field.spellcheck = false;
  field.autocomplete = 'off';
  field.setAttribute('aria-label', 'Corner smoothing');
  ios.type = 'button';
  ios.textContent = 'iOS';

  slider.addEventListener('pointerdown', function (event) {
    if (event.button !== 0) return;
    slider.setPointerCapture(event.pointerId);
    dragging = true;
    set(along(event), false);
  });
  slider.addEventListener('pointermove', function (event) {
    if (dragging) set(along(event), false);
  });
  slider.addEventListener('pointerup', function (event) {
    if (dragging) drop(along(event));
  });
  slider.addEventListener('pointercancel', function () {
    if (dragging) drop(shown ? shown.value : 0);
  });
  // By the keys: a hundredth a press, a tenth with Shift, and the ends.
  slider.addEventListener('keydown', function (event) {
    var step = event.shiftKey ? 0.1 : 0.01, from = shown ? shown.value : 0, to = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') to = from + step;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') to = from - step;
    else if (event.key === 'Home') to = 0;
    else if (event.key === 'End') to = 1;
    else if (event.key === 'Escape') slider.blur();
    if (to === null) return;
    event.preventDefault();
    set(to, true);
  });

  ios.addEventListener('click', function () {
    set(0.6, true);
    ios.blur();
  });

  field.addEventListener('focus', function () { field.select(); });
  // What is typed is taken as the field is left, which Return does and Escape does without
  // taking it. The arrows take it at once, one more or less, ten with Shift. No key typed
  // here goes on to Figma.
  field.addEventListener('keydown', function (event) {
    event.stopPropagation();
    if (event.key === 'Enter') field.blur();
    else if (event.key === 'Escape') {
      leaving = true;
      field.blur();
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      var typed = parseFloat(field.value), from = isNaN(typed) ? (shown ? shown.value * 100 : 0) : typed;
      set((from + (event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 10 : 1)) / 100, true);
      if (shown) field.value = Math.round(shown.value * 100) + '%';
      field.select();
    }
  });
  field.addEventListener('blur', function () {
    var typed = parseFloat(field.value), was = shown && !shown.mixed ? Math.round(shown.value * 100) : null;
    if (!leaving && !isNaN(typed) && Math.round(typed) !== was) set(typed / 100, true);
    leaving = false;
    if (shown) show(shown);
  });

  control.appendChild(label);
  control.appendChild(slider);
  control.appendChild(field);
  control.appendChild(ios);
}

// The four fields, where Figma's button for them is there, can be pressed and has them
// folded away: asked for once of a button. One that they could not be had of is left to
// the user, and marked for the stylesheet to show.
function four(panel) {
  var button = panel && panel.querySelector(FOUR + '[aria-expanded="false"]:not([aria-disabled="true"])');
  if (!button || button === asked) return;
  asked = button;
  if (figmod.fourCorners(true)) turned = true;
  else button.setAttribute(MARK, 'kept');
}

// The slider, after the row that has Figma's own button for its window, and nowhere while
// Figma has no such button or the smoothness cannot be read.
function place(panel) {
  var theirs = panel && panel.querySelector('[data-testid="cornerSmoothingToggle"]'), row = theirs && theirs.closest('fieldset');
  var after = row ? row.parentElement : null;
  if (after && control && control.previousElementSibling === after) return;
  if (!after || !figmod.cornerSmoothing()) {
    if (control) control.remove();
    return;
  }
  if (!control) build();
  after.after(control);
}

function look() {
  var panel = document.querySelector(PANEL);
  four(panel);
  place(panel);
  sync();
}

figmod.plugin({
  start: function () {
    figmod.observe(look);
    look();
    timer = setInterval(sync, 100);
  },
  // The four fields are folded away again where they were had by us.
  stop: function () {
    clearInterval(timer);
    if (turned) figmod.fourCorners(false);
    [].forEach.call(document.querySelectorAll(FOUR + '[' + MARK + ']'), function (button) { button.removeAttribute(MARK); });
    if (control) control.remove();
    control = slider = field = shown = asked = null;
    turned = dragging = false;
  }
});
