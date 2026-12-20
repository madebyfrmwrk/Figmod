'use strict';
// Team pictures in tabs: says of this page's tab which team its file belongs to, for the tab
// strip to show (shell.css draws it there).
//
// A file's page is handed the file as it loads, with the team it is in: its id, its name and
// where its picture is. That is read once the page has been read, and nothing is asked of
// Figma for it. A team with no picture is its initial. A file in no team, a draft, is in a
// group of its own with nothing to show, so that a draft beside a team's file still counts
// as two. The file handed over is the one the page loaded with: where the address no longer
// names it, nothing is said, and the address is looked at again as the page changes.
var address = null;

function note() {
  var file = window.INITIAL_OPTIONS && window.INITIAL_OPTIONS.editing_file;
  if (!file || !file.key || location.pathname.indexOf(file.key) < 0) return null;
  var team = file.team;
  if (!team || !team.id) return { group: 'drafts' };
  var said = { group: 'team:' + team.id };
  if (team.img_url) said.image = team.img_url;
  else if (team.name && team.name.trim()) said.text = Array.from(team.name.trim())[0].toUpperCase();
  return said;
}

function tell() {
  address = location.pathname;
  figmod.tab(note());
}

figmod.plugin({
  start: function () {
    // The page hands the file over in a script of its own, which comes after this one.
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tell);
    else tell();
    figmod.observe(function () {
      if (address !== null && location.pathname !== address) tell();
    });
  },
  stop: function () {
    document.removeEventListener('DOMContentLoaded', tell);
  }
});
