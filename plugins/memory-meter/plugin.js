'use strict';
// Memory meter: says of this page's tab how full the file's memory is, for the tab strip to
// show (shell.css draws it there).
//
// A file may use only so much memory, and one that runs out can no longer be opened. Figma
// says nothing of it until nine tenths are gone. The number here is the one that warning is
// worked out from, what is in use over the most there may be, as a whole percentage rounded
// down, which is how Figma writes it in its own memory panel. It is asked for every five
// seconds, as Figma asks.
//
// The tab is told the percentage and which of three states it is in, named for the colours
// of Figma's that say them: fine, from 60 a warning, and from 90 danger, where Figma's own
// warning comes.
var EVERY = 5000;
// How soon it is asked again while there is no engine to ask yet, so that a file that has
// just opened has its meter as its editor comes up.
var SOON = 1000;
var WARNING = 60, DANGER = 90;
var timer = 0;

function tell() {
  var memory = figmod.memory();
  if (memory) {
    var level = Math.max(0, Math.min(100, Math.floor(memory.used / memory.limit * 100)));
    figmod.tab({ group: level >= DANGER ? 'danger' : level >= WARNING ? 'warning' : 'success', level: level });
  } else {
    figmod.tab(null);
  }
  timer = setTimeout(tell, memory ? EVERY : SOON);
}

figmod.plugin({
  start: tell,
  stop: function () {
    clearTimeout(timer);
  }
});
