'use strict';
// Letter count: how many words and characters the selected text has, over the toolbar, and
// how long it takes to read where that is asked for.
//
// Twice a second it asks what text is selected (figmod.selectedText: the visible text layers
// selected and those in what is selected, or the part highlighted in a layer being edited),
// counts, and says so on an element of its own,
// which is there only while there is text to count. Words are counted as the language of the
// text has them, so that text with no spaces between its words is counted too, and a
// character is what a reader would call one: an emoji is one, and a line's end is none.
//
// The element is on <body>, not in anything of Figma's, and is placed from where the toolbar
// is: 8px from it on the canvas's side, in the middle of it, and past the bar of tools Figma
// stands over the toolbar for some selections. Beside a toolbar that stands down a side of
// the canvas it is at the canvas's foot. It is placed here and not by a CSS anchor: Figmod's
// own stylesheet names the toolbar's anchor, and a second name would take that one's place.
//
// It comes and goes, and changes, by the stylesheet's transitions: it is kept on the page
// while the plugin runs and marked as shown or not, and its width is written out, the width
// of its words, since a width left to the text cannot be eased from one to the next. Where
// it is and how wide are set before it is marked as shown, so that it comes in where it
// belongs and does not travel there.
var MARK = 'data-figmod-letter-count';
var SHOWN = 'data-shown';
var GAP = 8;
var words = new Intl.Segmenter(undefined, { granularity: 'word' });
var graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
var number = new Intl.NumberFormat('en-US');
var pill = null, said = null, timer = 0;

function count(texts) {
  var counted = { words: 0, characters: 0 };
  texts.forEach(function (text) {
    for (var word of words.segment(text)) if (word.isWordLike) counted.words++;
    for (var character of graphemes.segment(text.replace(/[\r\n]|\p{Zl}|\p{Zp}/gu, ''))) counted.characters++;
  });
  return counted;
}

// How long the words take to read, at the pace of silent reading in English: in seconds
// under a minute, which most of an interface's text is, and in minutes from there.
var PACE = 238;

function reading(count, more) {
  var seconds = Math.max(1, Math.round(count / PACE * 60));
  return (seconds < 60 ? seconds + (more ? '+' : '') + ' sec' : Math.round(seconds / 60) + (more ? '+' : '') + ' min') + ' read';
}

// "128 words · 742 characters · 32 sec read", with a plus after a number that is of a part only.
function say(counted, more) {
  function part(n, one, many) { return number.format(n) + (more ? '+' : '') + ' ' + (n === 1 && !more ? one : many); }
  var said = [part(counted.words, 'word', 'words')];
  if (figmod.options.characters) said.push(part(counted.characters, 'character', 'characters'));
  if (figmod.options.reading) said.push(reading(counted.words, more));
  return said.join(' · ');
}

// Where the element's middle and its top are to be, or null where there is no toolbar.
function place(height) {
  var toolbar = document.querySelector('[data-testid="design-toolbelt-wrapper"]');
  if (!toolbar) return null;
  var box = toolbar.getBoundingClientRect();
  if (box.width <= box.height) {
    // A toolbar that stands: the foot of the canvas.
    // The engine's outermost view is the canvas as it is drawn; its holder has no height.
    var canvas = document.querySelector('#fullscreen-root > .view');
    var view = canvas ? canvas.getBoundingClientRect() : { left: 0, width: window.innerWidth, bottom: window.innerHeight };
    return { middle: view.left + view.width / 2, top: view.bottom - GAP - height };
  }
  var tools = document.querySelector('[data-secondary-toolbelt]'), over = tools ? tools.getBoundingClientRect() : null;
  if (over && !over.width) over = null;
  var middle = box.left + box.width / 2;
  // At the foot of the window it is over the toolbar, and at the top under it.
  if (box.top + box.height / 2 > window.innerHeight / 2) return { middle: middle, top: Math.min(box.top, over ? over.top : box.top) - GAP - height };
  return { middle: middle, top: Math.max(box.bottom, over ? over.bottom : box.bottom) + GAP };
}

function hide() {
  if (pill && pill.hasAttribute(SHOWN)) pill.removeAttribute(SHOWN);
}

function show() {
  var selected = figmod.selectedText(), text = selected && selected.text.length ? say(count(selected.text), selected.more) : null;
  if (text === null || !document.body) return hide();
  if (!pill) {
    pill = document.createElement('div');
    pill.setAttribute(MARK, '');
    said = pill.appendChild(document.createElement('span'));
    document.body.appendChild(pill);
  }
  var at = place(pill.offsetHeight);
  if (!at) return hide();
  // Only what differs is written.
  if (said.textContent !== text) said.textContent = text;
  var style = getComputedStyle(pill);
  var width = Math.ceil(said.getBoundingClientRect().width + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)) + 'px';
  var left = Math.round(at.middle) + 'px', top = Math.round(at.top) + 'px';
  if (pill.style.width !== width) pill.style.width = width;
  if (pill.style.left !== left) pill.style.left = left;
  if (pill.style.top !== top) pill.style.top = top;
  if (!pill.hasAttribute(SHOWN)) {
    // Read once, so that where it is has been taken in before it starts to show.
    void pill.offsetWidth;
    pill.setAttribute(SHOWN, '');
  }
}

figmod.plugin({
  start: function () {
    timer = setInterval(show, 500);
    window.addEventListener('resize', show);
    show();
  },
  stop: function () {
    clearInterval(timer);
    window.removeEventListener('resize', show);
    if (pill) pill.remove();
    pill = said = null;
  }
});
