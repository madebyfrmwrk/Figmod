'use strict';
// Export comments: a file's comments as Markdown or as a CSV, to copy or to save, from the
// menus of the Comments panel. The "…" at the panel's head has every comment of the file,
// open and resolved, on every page; a thread's own "…" has that thread; and a reply's, on
// a thread that stands open, has that reply. The same four items in each.
//
// The plugin names its items and writes the text. Figmod does the rest, since the menus
// are Figma's and are told by what a plugin's script does not read: it puts the items in,
// hands over the comments on a click, as text, and has the Mac app ask where a file is to
// be saved. Nothing is sent anywhere, and no comment is changed.
//
// The CSV is a row a thread with a Summary, which is the one column Jira's own CSV
// wizard asks for; the other columns are matched to fields there. Linear takes no file
// without a key, so for Linear the Markdown is pasted.

// A day as it is read, and a moment as a tracker reads one.
function day(at) {
  var date = new Date(at);
  return isNaN(date) ? '' : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
function moment(at) {
  return /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(at) ? at.slice(0, 10) + ' ' + at.slice(11, 16) : '';
}

// Threads by page, in the order the pages first come, and by number within a page.
function byPage(threads) {
  var pages = [], named = {};
  threads.forEach(function (thread) {
    var key = 'page ' + thread.page;
    if (!named[key]) pages.push(named[key] = { name: thread.page, threads: [] });
    named[key].threads.push(thread);
  });
  pages.forEach(function (page) {
    page.threads.sort(function (a, b) { return (parseInt(a.number, 10) || 0) - (parseInt(b.number, 10) || 0); });
  });
  return pages;
}

// Somebody's words as Markdown is to show them. A comment is anybody's: left as written,
// it could be a heading, a link that says one place and goes to another, or a picture
// fetched from somebody's server once the export is shown as Markdown. So what could
// make one of those has a backslash before it: a backtick, a square bracket and the
// start of a tag anywhere, and at the head of a line what begins a heading, a quote, a
// list, a rule, a fence or a table. Stars and underscores within a line are left, to
// stress what they were typed to stress.
function plain(text) {
  return String(text).replace(/[\\`\[\]<]/g, '\\$&').replace(/^(\s*)([#>\-+*=~_|])/gm, '$1\\$2').replace(/^(\s*\d+)([.)])/gm, '$1\\$2');
}

// One thread: who said it and when, what was said, the replies quoted under it, and the
// way back to it in Figma, whose address has no bracket to end the link early.
function threadMarkdown(thread) {
  var head = [thread.number ? '#' + thread.number : '', thread.reply ? 'Reply' : '', plain(thread.author), day(thread.at), thread.resolved ? 'Resolved' : 'Open'];
  var lines = ['### ' + head.filter(Boolean).join(' · '), '', plain(thread.text.trim()), ''];
  thread.replies.forEach(function (reply) {
    var said = ('**' + plain(reply.author) + '**, ' + day(reply.at) + ': ' + plain(reply.text.trim())).split('\n');
    lines.push(said.map(function (line) { return '> ' + line; }).join('\n'), '');
  });
  lines.push('[Open in Figma](' + thread.link.replace(/\(/g, '%28').replace(/\)/g, '%29') + ')', '');
  return lines.join('\n');
}

function markdown(file, threads) {
  var resolved = threads.filter(function (thread) { return thread.resolved; }).length;
  var count = threads.length + (threads.length === 1 ? ' comment' : ' comments') + ': ' + (threads.length - resolved) + ' open, ' + resolved + ' resolved.';
  var lines = ['# Comments on ' + plain(file), '', count, ''];
  byPage(threads).forEach(function (page) {
    lines.push('## ' + plain(page.name || 'No page'), '');
    page.threads.forEach(function (thread) { lines.push(threadMarkdown(thread)); });
  });
  return lines.join('\n');
}

// A cell, quoted. What would begin a formula in a spreadsheet has an apostrophe before
// it, which a spreadsheet takes for text: a comment is anybody's words. Not at the head
// of the cell alone, but wherever some reading of the file could begin a cell: a CSV
// pasted into a spreadsheet as text is cells by its lines and its tabs, and a
// spreadsheet set for another separator parts a line at each. So at the head of every
// line and after every comma, semicolon and bar, past what a reader may take off there:
// spaces, quotes and marks that are not seen. A tab, and any other control but a line's
// end, is written as a space. The signs are = + - @ and their full-width forms, which a
// spreadsheet reads the same.
function cell(text) {
  var said = String(text).replace(/[^\P{Cc}\n\r]/gu, ' ').replace(/((?:^|[,;|])[\p{Zs}\p{Cf}"]*)(?=[=+\-@\uFF1D\uFF0B\uFF0D\uFF20])/gmu, '$1\'');
  return '"' + said.replace(/"/g, '""') + '"';
}

function csv(threads) {
  var rows = [['Summary', 'Description', 'Status', 'Author', 'Created', 'Page', 'Link']];
  byPage(threads).forEach(function (page) {
    page.threads.forEach(function (thread) {
      var first = thread.text.trim().split('\n')[0];
      var summary = (thread.number ? '#' + thread.number + ' ' : 'Comment: ') + (thread.reply ? 'Reply: ' : '') + (first.length > 120 ? first.slice(0, 119) + '…' : first);
      var said = [thread.author + ', ' + day(thread.at) + ': ' + thread.text.trim()];
      thread.replies.forEach(function (reply) { said.push(reply.author + ', ' + day(reply.at) + ': ' + reply.text.trim()); });
      said.push(thread.link);
      rows.push([summary, said.join('\n\n'), thread.resolved ? 'Resolved' : 'Open', thread.author, moment(thread.at), thread.page, thread.link]);
    });
  });
  return rows.map(function (row) { return row.map(cell).join(','); }).join('\r\n') + '\r\n';
}

// A file's name of the file's own, with nothing in it a name cannot have, and what of it
// is in the file.
function named(file, what, extension) {
  var name = String(file).replace(/[\/\\:\u0000-\u001f\u007f]/g, '-').trim().slice(0, 120);
  return (name ? name + ' ' + what : what.charAt(0).toUpperCase() + what.slice(1)) + '.' + extension;
}

// Copies a text and, once it is copied, has Figma say so, as it does after its own
// Copy link.
function copy(text, said) {
  navigator.clipboard.writeText(text).then(function () { figmod.notice(said); }, function () {});
}

// The four items, which every menu has: for all the comments in the panel's own.
function items(all) {
  return [
    { id: 'copy', title: all ? 'Copy all as Markdown' : 'Copy as Markdown' },
    { id: 'copy-csv', title: all ? 'Copy all as CSV' : 'Copy as CSV' },
    { id: 'save', title: all ? 'Save all as Markdown…' : 'Save as Markdown…' },
    { id: 'save-csv', title: all ? 'Save all as CSV…' : 'Save as CSV…' }
  ];
}

// A click on one: what the menu is of, as the text asked for, copied or saved.
function choose(id, comments) {
  var threads = comments.threads, all = comments.of === 'all', one = threads[0];
  // A thread's own menu, or a reply's, is of that one, resolved or not.
  if (all && !figmod.options.resolved) threads = threads.filter(function (thread) { return !thread.resolved; });
  if (!all && !one) return;
  var kind = /csv$/.test(id) ? 'CSV' : 'Markdown';
  var text = kind === 'CSV' ? csv(threads) : all ? markdown(comments.file, threads) : threadMarkdown(one);
  var said = all ? threads.length + (threads.length === 1 ? ' comment' : ' comments') : 'Comment';
  if (/^copy/.test(id)) return copy(text, said + ' copied as ' + kind);
  var what = all ? 'comments' : 'comment' + (/^\d+$/.test(one.number) ? ' ' + one.number : '') + (one.reply ? ' reply' : '');
  figmod.saveText(named(comments.file, what, kind === 'CSV' ? 'csv' : 'md'), text, said + ' saved as ' + kind);
}

figmod.plugin({
  start: function () {
    figmod.commentMenu({ all: items(true), thread: items(false), comment: items(false), choose: choose });
  },
  stop: function () {
    figmod.commentMenu(null);
  }
});
