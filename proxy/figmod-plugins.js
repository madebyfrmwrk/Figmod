'use strict';
// Figmod's plugins, as the proxy and scripts/check-plugins.js both read them.
//
// A plugin is a folder of plugins/ whose name is its id, holding plugin.json (what it is, who
// made it and the options it has) and any of plugin.css and plugin.js, for Figma's pages, and
// shell.css, for its tab strip. They come
// into the repository by pull request and go out inside the app; none is fetched from anywhere.
// plugins/README.md is the guide to writing one.
//
// Everything is read fresh on every call, as the payload is, so editing a plugin needs a page
// reload at most.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// A plugin's id, which is its folder's name and its key in the settings: the form the proxy
// asks of a toolbar item's name.
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// An option's id. With the plugin's it names an attribute on <html>, and having no hyphen it
// cannot be read as part of the plugin's.
const OPTION = /^[a-z][a-z0-9]*$/;
// A GitHub login, which is how an author is named.
const LOGIN = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;
const NAME_LENGTH = 60;
const DESCRIPTION_LENGTH = 200;
const OPTIONS_LENGTH = 16;
// The Figmod release a plugin first came in, as the app's version is written.
const RELEASE = /^\d+\.\d+(\.\d+)?$/;
// Where in Figma a plugin does its work, which the app's Plugins page filters by. A plugin
// that names none is listed under everything else.
const CATEGORIES = ['layers', 'design', 'export', 'text', 'tabs'];
// The most a text option holds. What the user types into one is theirs, so it is held to a
// length and to having nothing in it that is not for showing.
const TEXT_LENGTH = 32;
const typed = (v) => typeof v === 'string' && v.length <= TEXT_LENGTH && !/[\u0000-\u001f\u007f]/.test(v);
// The files a plugin can have beside its manifest, and what would end the element each is put
// in before its time: a stylesheet's own, and a script's, which a comment opened the HTML
// way can also keep from ending.
const FILES = { css: 'plugin.css', shell: 'shell.css', js: 'plugin.js' };
const ENDS = { css: /<\/style/i, shell: /<\/style/i, js: /<\/script|<!--/i };
// What a plugin's script may say of its page's tab, for the tab strip to show: what the tab
// belongs to, a picture of that, and a character or two where there is no picture. The
// picture is one of Figma's own, by where it is kept, and its address goes into a stylesheet
// as it is, so it is held to the characters those addresses have.
const GROUP = /^[A-Za-z0-9:_-]{1,64}$/;
const IMAGE_HOSTS = new Set(['s3-alpha.figma.com']);
const IMAGE = /^[A-Za-z0-9:/._~%?&=+-]{1,512}$/;

// A file or a folder that is one, and not a link to one: a plugin holds its own files.
function kind(file) {
  try {
    const stat = fs.lstatSync(file);
    return stat.isFile() ? 'file' : stat.isDirectory() ? 'folder' : null;
  } catch (e) { return null; }
}

const text = (v, length) => typeof v === 'string' && v.trim() === v && v.length > 0 && v.length <= length;
const only = (object, keys) => Object.keys(object).filter((k) => !keys.includes(k));
const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// What is wrong with an option, said for whoever wrote it; nothing where it is sound. `seen`
// is the options before it, by id: an option can be shown only while one of those, a choice,
// is among the values it names.
function optionProblems(option, seen) {
  if (!plain(option)) return ['an option is not an object'];
  const problems = [], name = 'option "' + option.id + '"';
  if (typeof option.id !== 'string' || !OPTION.test(option.id)) return ['an option’s id must be lower-case letters and digits, a letter first'];
  if (seen.has(option.id)) problems.push(name + ' is there twice');
  if (!text(option.title, NAME_LENGTH)) problems.push(name + ' needs a title of at most ' + NAME_LENGTH + ' characters');
  if ('description' in option && !text(option.description, DESCRIPTION_LENGTH)) problems.push(name + ' has a description that is empty or over ' + DESCRIPTION_LENGTH + ' characters');
  if (option.type === 'boolean') {
    if (typeof option.default !== 'boolean') problems.push(name + ' needs a default of true or false');
    only(option, ['id', 'type', 'title', 'description', 'default', 'when']).forEach((k) => problems.push(name + ' has "' + k + '", which a boolean option does not'));
  } else if (option.type === 'select') {
    const choices = Array.isArray(option.choices) ? option.choices : [];
    const sound = choices.length >= 2 && choices.every((c, i) => plain(c) && typeof c.value === 'string' && ID.test(c.value) &&
      text(c.title, NAME_LENGTH) && !only(c, ['value', 'title']).length && choices.findIndex((o) => plain(o) && o.value === c.value) === i);
    if (!sound) problems.push(name + ' needs two or more choices, each a value (lower-case letters, digits and hyphens) and a title, no value twice');
    else if (!choices.some((c) => c.value === option.default)) problems.push(name + ' needs a default that is one of its choices');
    only(option, ['id', 'type', 'title', 'description', 'default', 'choices', 'when']).forEach((k) => problems.push(name + ' has "' + k + '", which a select option does not'));
  } else if (option.type === 'text') {
    if (!typed(option.default)) problems.push(name + ' needs a default of at most ' + TEXT_LENGTH + ' characters, which can be none');
    if ('placeholder' in option && !text(option.placeholder, TEXT_LENGTH)) problems.push(name + ' has a placeholder that is empty or over ' + TEXT_LENGTH + ' characters');
    only(option, ['id', 'type', 'title', 'description', 'default', 'placeholder', 'when']).forEach((k) => problems.push(name + ' has "' + k + '", which a text option does not'));
  } else {
    problems.push(name + ' needs a type of "boolean", "select" or "text"');
  }
  if ('when' in option) {
    const when = option.when, other = plain(when) && typeof when.option === 'string' ? seen.get(when.option) : null;
    const sound = other && other.type === 'select' && Array.isArray(other.choices) && Array.isArray(when.is) && when.is.length > 0 &&
      when.is.every((v, i) => other.choices.some((c) => plain(c) && c.value === v) && when.is.indexOf(v) === i) && !only(when, ['option', 'is']).length;
    if (!sound) problems.push(name + ' has a "when" that is not a select option before it and some of its values');
  }
  return problems;
}

// What is wrong with a manifest; nothing where it is sound.
function manifestProblems(manifest) {
  if (!plain(manifest)) return ['plugin.json is not an object'];
  const problems = [];
  if (!text(manifest.name, NAME_LENGTH)) problems.push('needs a name of at most ' + NAME_LENGTH + ' characters');
  if (!text(manifest.description, DESCRIPTION_LENGTH)) problems.push('needs a description of at most ' + DESCRIPTION_LENGTH + ' characters');
  const authors = manifest.authors;
  if (!Array.isArray(authors) || !authors.length || !authors.every((a, i) => plain(a) && text(a.name, NAME_LENGTH) &&
    typeof a.github === 'string' && LOGIN.test(a.github) && !only(a, ['name', 'github']).length &&
    authors.findIndex((o) => plain(o) && o.github === a.github) === i)) {
    problems.push('needs authors, each a name and a GitHub login, none twice');
  }
  if ('options' in manifest) {
    if (!Array.isArray(manifest.options) || manifest.options.length > OPTIONS_LENGTH) {
      problems.push('options must be a list of at most ' + OPTIONS_LENGTH);
    } else {
      const seen = new Map();
      manifest.options.forEach((option) => {
        problems.push(...optionProblems(option, seen));
        if (plain(option)) seen.set(option.id, option);
      });
    }
  }
  if ('category' in manifest && !CATEGORIES.includes(manifest.category)) {
    problems.push('category must be where in Figma the plugin does its work, one of "' + CATEGORIES.join('", "') + '"');
  }
  if ('since' in manifest && !(typeof manifest.since === 'string' && RELEASE.test(manifest.since))) {
    problems.push('since must be the Figmod release the plugin first came in, as "0.1.7"');
  }
  if ('needs' in manifest && manifest.needs !== 'app') problems.push('needs can only be "app", for a plugin that works with the Mac app alone');
  only(manifest, ['name', 'description', 'category', 'authors', 'options', 'since', 'needs']).forEach((k) => problems.push('has "' + k + '", which a manifest does not'));
  return problems;
}

// The plugins in a folder, in the order of their ids: each with its manifest's fields and
// which files it has. A folder that is no plugin's is passed over, and one whose manifest has
// something wrong with it is given with its problems, for the proxy to leave out and the
// check to report.
function list(dir) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) {}
  return names.filter((id) => ID.test(id) && kind(path.join(dir, id)) === 'folder').sort().map((id) => {
    const folder = path.join(dir, id);
    let manifest = null, problems;
    if (kind(path.join(folder, 'plugin.json')) !== 'file') {
      problems = ['has no plugin.json'];
    } else {
      try { manifest = JSON.parse(fs.readFileSync(path.join(folder, 'plugin.json'), 'utf8')); } catch (e) {}
      problems = manifest === null ? ['plugin.json is not JSON'] : manifestProblems(manifest);
    }
    const sound = !problems.length;
    return {
      id,
      name: sound ? manifest.name : id,
      description: sound ? manifest.description : '',
      authors: sound ? manifest.authors : [],
      options: sound ? manifest.options || [] : [],
      needsApp: sound && manifest.needs === 'app',
      css: kind(path.join(folder, FILES.css)) === 'file',
      shell: kind(path.join(folder, FILES.shell)) === 'file',
      js: kind(path.join(folder, FILES.js)) === 'file',
      problems,
    };
  });
}

// The plugins that can go into a page: the sound ones, less those that need the Mac app
// where it is not the app that runs the proxy.
function usable(dir, hasApp) {
  return list(dir).filter((plugin) => !plugin.problems.length && (hasApp || !plugin.needsApp));
}

// What keeps a plugin's stylesheet or script out of the page; nothing where it can go in. A
// script is the body of a function the page calls once the plugin is turned on, so it must
// be one, by itself: text that closed that function early would run in every page, on or off.
function fileProblems(which, source) {
  const problems = [];
  if (ENDS[which].test(source)) problems.push(FILES[which] + ' has ' + (which === 'js' ? '"</script" or "<!--"' : '"</style"') + ' in it');
  if (which === 'js') {
    // A first line of "#!" compiles here and not inside the function the page is given.
    if (/^#!/.test(source)) problems.push(FILES.js + ' begins with "#!"');
    // Compiled and never run.
    try { vm.compileFunction(source, ['figmod']); } catch (e) { problems.push(FILES.js + ' does not parse: ' + e.message); }
  }
  return problems;
}

// A plugin's stylesheet for the pages ('css') or for the tab strip ('shell'), or its script
// ('js'), or nothing where it has none or it cannot go into the page.
function read(dir, plugin, which) {
  if (!plugin[which]) return '';
  let source = '';
  try { source = fs.readFileSync(path.join(dir, plugin.id, FILES[which]), 'utf8'); } catch (e) {}
  return fileProblems(which, source).length ? '' : source;
}

// What the page is told of the plugins: for each one it can have, whether it is on and what each of
// its options is. `stored` is the settings file's "plugins", the user's to have written
// anything in: a plugin it does not name is off, and an option it does not name, or names
// wrongly, is as the manifest has it. The folders are what is gone through, so nothing in the
// file is ever part of a path.
function settings(dir, stored, hasApp) {
  const known = plain(stored) ? stored : {};
  const own = (object, k) => Object.prototype.hasOwnProperty.call(object, k);
  const result = {};
  usable(dir, hasApp).forEach((plugin) => {
    const state = own(known, plugin.id) && plain(known[plugin.id]) ? known[plugin.id] : {};
    const chosen = plain(state.options) ? state.options : {};
    const options = {};
    plugin.options.forEach((option) => {
      const value = own(chosen, option.id) ? chosen[option.id] : undefined;
      const valid = option.type === 'boolean' ? typeof value === 'boolean'
        : option.type === 'text' ? typed(value) : option.choices.some((c) => c.value === value);
      options[option.id] = valid ? value : option.default;
    });
    result[plugin.id] = { enabled: state.enabled === true, options };
  });
  return result;
}

// What a plugin said of its tab, as far as it may be said, or nothing. It names what the tab
// belongs to; a picture that is not one of Figma's own, text that is too long, or a level
// that is not a whole number from 0 to 100, is left out of it.
function note(raw) {
  if (!plain(raw) || typeof raw.group !== 'string' || !GROUP.test(raw.group)) return null;
  const checked = { group: raw.group };
  if (typeof raw.image === 'string' && IMAGE.test(raw.image)) {
    let url = null;
    try { url = new URL(raw.image); } catch (e) {}
    if (url && url.protocol === 'https:' && IMAGE_HOSTS.has(url.host) && url.href === raw.image) checked.image = raw.image;
  }
  if (typeof raw.text === 'string' && raw.text.trim() === raw.text && Array.from(raw.text).length >= 1 && Array.from(raw.text).length <= 2 &&
    !/[\u0000-\u001f\u007f]/.test(raw.text)) checked.text = raw.text;
  if (Number.isInteger(raw.level) && raw.level >= 0 && raw.level <= 100) checked.level = raw.level;
  return checked;
}

module.exports = { FILES, list, usable, read, fileProblems, settings, note };
