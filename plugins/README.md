# Plugins

A plugin is something more Figmod does to Figma, which a user turns on from the app’s Plugins page. Each is a folder here: a manifest, and a stylesheet, a script, or both. They come in by pull request, are read before they are merged, and go out inside the app. None is fetched from anywhere, and a plugin that is off runs nothing.

Two to copy from:

- [`layer-guides`](layer-guides): a stylesheet with an option. Lines in the Layers panel that show how deep each layer is nested.
- [`layer-states`](layer-states): a stylesheet with two options. Hidden and locked layers marked in the Layers panel.
- [`layer-names`](layer-names): a script. A tooltip with all of a layer’s name where it runs out of the Layers panel.
- [`frame-search`](frame-search): a script that adds a field and a list of its own to a panel, and a stylesheet. A search over the sizes Figma offers for a new frame.
- [`page-search`](page-search): a script that adds a field of its own under a heading and a list of its own over Figma’s, with a key of its own, a stylesheet and an option. A search over a file’s pages, by name.
- [`prototype-buttons`](prototype-buttons): a script that adds two buttons of its own beside Figma’s, and a stylesheet. Present and Preview, a click each.
- [`corner-settings`](corner-settings): a script that has Figma show what it keeps behind a button, and adds a slider and a field of its own that Figma writes for, and a stylesheet that sets Figma’s rows out anew. The four corners’ fields and corner smoothing, in the Appearance section at all times.
- [`min-max`](min-max): a script of one call and an option. A layer’s min and max width and height kept in view in the Layout section, by having Figma show its own fields.
- [`eps-import`](eps-import): a script of one call. EPS files dropped or pasted on the canvas come in as vectors, the proxy reading each as the PostScript it is.
- [`pdf-import`](pdf-import): a script of one call and two options. PDF files dropped or pasted on the canvas come in a frame a page, as vectors and text, the proxy drawing each page by the machine that reads EPS.
- [`layer-colors`](layer-colors): a script that names a submenu for a layer’s menu, keeps a word on the layers chosen and marks the Layers panel’s rows, a stylesheet and an option. A color for a layer, from its right-click menu, and its row and the rows inside it tinted.
- [`expand-layers`](expand-layers): a script that adds a button of its own beside one of Figma’s and stands in for Figma’s where it shows none, a key of its own, and a stylesheet. Expand every layer of the Layers panel, beside Collapse.
- [`export-defaults`](export-defaults): a script of a few lines and four options. The format the Export section’s “+” adds, by what is selected.
- [`export-formats`](export-formats): a script of one call, a stylesheet and an option, for the Mac app alone. WebP, AVIF, TIFF, BMP, HEIC and HEIF among the formats of the Export section.
- [`export-comments`](export-comments): a script that names items for the menus of Figma’s comments and writes two kinds of text, for the Mac app alone. A file’s comments as Markdown or CSV, copied or saved: all of them, a thread or a reply.
- [`export-names`](export-names): a script that is one rule for a name, a short stylesheet and an option. What Figma exports saved under clean names, with the Export section’s button and the Export dialog’s rows saying so.
- [`export-menu`](export-menu): a stylesheet with an option, which places a menu of Figma’s by CSS anchors. A row’s format menu in the Export section, all of it in view.
- [`hide-export-preview`](hide-export-preview): one rule. The Preview under the Export section’s button, hidden.
- [`pinned-export`](pinned-export): one rule. The Export section held at the foot of the right panel, by `position: sticky`.
- [`hide-help`](hide-help): one rule. The round “?” button over the bottom right corner, hidden.
- [`favorite-fonts`](favorite-fonts): a script that adds a button, a list and a field of its own to Figma’s font picker, and a stylesheet that draws on Figma’s rows. Stars in the font picker, and a list of the fonts that have one.
- [`selection-fonts`](selection-fonts): a script that reads the selection and adds a section of its own to a panel, and a stylesheet. The fonts of what is selected, in the Design panel, each with a button that selects the layers that have it.
- [`variable-stripes`](variable-stripes): a stylesheet. Every other row of the Variables window shaded.
- [`quiet-panel`](quiet-panel): a script that listens for the pointer. No tooltips over the right panel’s controls.
- [`team-tabs`](team-tabs): a script and a stylesheet for the tab strip. The picture of a file’s team on its tab.
- [`memory-meter`](memory-meter): a script that reads how full a file’s memory is, and a stylesheet for the tab strip that draws it as a bar or a dial.
- [`show-keys`](show-keys): a script that listens to the keyboard and the mouse, with two options. Each shortcut and click shown as it is made.
- [`letter-count`](letter-count): a script that reads the selection, and a stylesheet. The words and characters of the selected text, over the toolbar.
- [`history-frame`](history-frame): a script that asks which mode the file is in and places an element of its own, and a stylesheet. A frame round the canvas while the file is in version history, clear of a docked toolbar.
- [`collapsible-sections`](collapsible-sections): a script that marks what is Figma’s and takes a click, and a stylesheet that does the rest. The right panel’s sections, collapsed and expanded by their titles.

## Write one

1. Copy one of the two folders and give it a name of your own. The folder’s name is the plugin’s id: lower-case letters, digits and hyphens. **The id is for good.** Settings and setups keep a plugin by it, so one that is changed after a release comes up off for everyone who had it on, with its options at their defaults. What a plugin is called is `name` in its manifest, and that can change whenever it likes.
2. Run Figma through the proxy with a settings file that turns the plugin on (the main [README](../README.md#run-the-proxy-by-itself) has the rest):

   ```bash
   echo '{"plugins":{"my-plugin":{"enabled":true}}}' > ~/figmod.json
   FIGMOD_SETTINGS=~/figmod.json scripts/dev.sh start
   ```

3. Edit the plugin and reload Figma’s tab (⌘R): its files are read fresh each time. Edit the settings file and an open page follows at once, with no reload.
4. Check it: `node scripts/check-plugins.js`.
5. Open a pull request with the plugin template (add `?template=plugin.md` to the address of the page that opens it).

The Mac app shows whatever is in this folder when it is built, so a plugin needs no Swift: its card, the button that enables it and its options are drawn from the manifest. A plugin written by the project itself (`madebyfrmwrk` among its authors) is marked as verified there.

## The folder

```
plugins/my-plugin/
  plugin.json    what it is, who wrote it, its options
  plugin.css     optional: a stylesheet for Figma’s pages
  plugin.js      optional: a script for Figma’s pages
  shell.css      optional: a stylesheet for the tab strip
  preview.png    the picture on the plugin’s card in the app
```

Those names and nothing else. A plugin has at least one of the stylesheets and the script.

You need not send the picture. It is made when the plugin is merged, by the people who merge it, so that every card in the app is drawn the same way; until it has one, a plugin’s card shows a plain mark. If you want to make it yourself, `CLAUDE.md` has what it is to show, and `scripts/plugin-preview.sh` renders it from a page in `assets/plugins/`.

## `plugin.json`

```json
{
  "name": "Layer indent guides",
  "description": "Lines in the Layers panel that show how deep each layer is nested.",
  "authors": [{ "name": "Frmwrk", "github": "madebyfrmwrk" }],
  "options": [
    {
      "id": "show",
      "type": "select",
      "title": "Show guides",
      "description": "Always, or only while the pointer is over the Layers panel.",
      "default": "always",
      "choices": [
        { "value": "always", "title": "Always" },
        { "value": "hover", "title": "On hover" }
      ]
    }
  ]
}
```

| Key | | |
|---|---|---|
| `name` | required | What the app calls the plugin. At most 60 characters. |
| `description` | required | One sentence on what it does, for the row under the name. At most 200 characters. |
| `category` | optional | Where in Figma the plugin does its work: `"layers"` (layers and pages), `"design"` (the Design panel), `"export"`, `"text"` (text and fonts) or `"tabs"`. The app’s Plugins page filters by it. Leave it out for a plugin that belongs to none, which is listed under Everything else. |
| `authors` | required | Who wrote it: a `name` and a `github` login each. |
| `options` | optional | The plugin’s own settings, in the order the app shows them. At most 16. |
| `needs` | optional | `"app"`, for a plugin that works only where the Mac app runs Figmod, since it has the app do something: save a file, say. Run as the proxy by itself, Figmod leaves such a plugin out. |
| `since` | optional | The Figmod release the plugin first came in, `"0.1.7"`. The app lists the plugins of later releases first, and marks as new those of the release that is running. It is written when the plugin is merged, as its picture is made: leave it out. |

An option:

| Key | | |
|---|---|---|
| `id` | required | Lower-case letters and digits, a letter first. It is part of a settings key and of an attribute’s name, so it is not changed later. |
| `type` | required | `"boolean"`, a switch, `"select"`, a choice among a few, or `"text"`, a short text the user types. |
| `title` | required | The row’s title. |
| `description` | optional | The line under the title. |
| `default` | required | `true` or `false` for a switch; one of the values for a choice; for a text, up to 32 characters, which can be none (`""`). |
| `choices` | a choice’s | Two or more, a `value` (letters, digits and hyphens) and a `title` each. |
| `placeholder` | a text’s, optional | What the empty field shows, up to 32 characters. |
| `when` | optional | `{ "option": "format", "is": ["png", "jpg"] }`: the app shows this option only while that one, a choice earlier in the list, is one of those values. The option keeps its value while it is not shown. |

A text is whatever the user typed, up to 32 characters. The script checks it before it uses it, and never puts it into the page as markup.

There is no version, licence or list of dependencies: a plugin ships with the app, under the repository’s licence. The app’s text is American English with typographic apostrophes (’).

## `plugin.css`

Plain CSS, written as [`payload/figmod.css`](../payload/figmod.css) is. Every selector begins with the gate, which is what turns the plugin on and off:

```css
html[data-figmod-plugins~="my-plugin"]:not([data-figmod-off]) [data-testid="objects-panel"] [role="row"] { … }
```

Every plugin’s stylesheet is in every page; the settings put the plugin’s id on `<html>` while it is on, and take it off.

An option is an attribute on `<html>` beside the gate, named `data-figmod-plugin-<id>-<option>`. A switch that is on is there, and one that is off is not. A choice is there with its value:

```css
html[data-figmod-plugins~="layer-guides"][data-figmod-plugin-layer-guides-show="hover"]:not([data-figmod-off]) … { … }
```

Draw with Figma’s own tokens (`var(--color-border)`, `var(--color-bg)`, `var(--spacer-2)`), and what you draw follows Figmod’s themes and the accent. Three tokens are never set by anything: `--color-fsCanvasDefaultFill`, `--color-fsFrameDefaultFill` and `--color-fsShapeDefaultFill` are the fills of new pages, frames and shapes, and would be written into the document.

Corners follow the user’s corner radius setting where they are written with Figma’s tokens: `border-radius: var(--radius-medium, 5px)` for a field or a button, `--radius-large` for a menu or a card, and `min(10px, var(--radius-large, 10px))` for a length of your own that is to be square when the setting is Sharp.

`@media`, `@supports` and `@keyframes` are the at-rules there are; an animation’s name begins `figmod-<id>-`.

## `plugin.js`

The file is the body of a function, which is handed one thing, `figmod`. It names what starts the plugin and what stops it:

```js
'use strict';

figmod.plugin({
  start: function () {
    // figmod.options, figmod.observe(fn)
  },
  stop: function () {
    // Put back everything start changed.
  }
});
```

- **Nothing runs until the plugin is turned on.** The function is called the first time it is, once. So declare what you need at the top, and do the work in `start`.
- **`start` and `stop`** are called as the plugin is turned on and off, in the page as it is, with no reload. A changed option stops the plugin and starts it again.
- **`figmod.options`** is what the options are set to, by id: `true` or `false`, or a choice’s value. It is a copy made at each start.
- **`figmod.tab(note)`** says something of this page’s tab for the tab strip to show. It is under [The tab strip](#the-tab-strip-figmodtab-and-shellcss).
- **`figmod.selectedText()`** gives the text that is selected: `{ text: [a string for each layer], more: false }`, or `null` where there is no editor yet. The text is that of the visible text layers selected and of those inside the layers selected, or, while a text layer is being edited with some of it highlighted, that part alone. It goes through 2,000 layers at most and says with `more` that there were others. What a plugin reads of a file it is handed as text and numbers, by this and the functions after it: the objects Figma keeps for layers change the document as readily as they read it, so a plugin is never handed one.
- **`figmod.selectedFonts()`** gives the fonts of the same layers: `{ fonts: [{ family, layers, styles: [{ style, weight, layers }] }], more: false }`, a family with how many layers have it and each style of it that is used, lightest first, or `null` as `selectedText` gives it. **`figmod.selectFont(family, style)`** has Figma select, of those layers, the ones with a font of that family, or with that style of it where one is named, and answers whether it did. It does nothing unless the user has just pressed a key or a button, so it is called from the handler of a click or a key.
- **`figmod.memory()`** gives how full the file’s memory is: `{ used, limit }`, the bytes in use and the most the file may have, or `null` where there is no editor yet. It is what Figma’s own memory warning is worked out from, which comes once `used` is nine tenths of `limit`.
- **`figmod.viewingHistory()`** says whether the file is in version history, where nothing can be edited: `true` or `false`, and `false` where there is no editor yet.
- **`figmod.show(view)`** has Figma show a view of the file: `'present'`, the prototype in a tab of its own, or `'preview'`, the prototype beside the canvas. It runs Figma’s own action for the view and answers whether it ran. A plugin names a view from that list and never an action: Figma’s actions can do everything its menus can, editing a file among it.
- **`figmod.canExpandLayers()`** says whether a layer the Layers panel lists is collapsed: `true`, `false` where none is, or `null` where there is no editor yet. It goes through 10,000 rows at most, and with more than that and none of them collapsed it says `true`. **`figmod.expandLayers()`** has Figma expand every layer of the page, as ⌥ and a click on a layer’s arrow expands that one with all that is in it, and answers whether it was asked to. It changes what the Layers panel shows and nothing in a layer. It does nothing unless the user has just pressed a key or a button, so it is called from the handler of a click or a key.
- **`figmod.fourCorners(on)`** has Figma show a field for each of the four corners under Corner radius in the Appearance section, or the one field alone, as its own button there does, and answers whether it was asked to. It is the panel’s, kept for the file, and changes no layer. **`figmod.cornerSmoothing()`** gives how smooth the corners of the selected layers are: `{ value, mixed }`, the value from 0 to 1, and 0 where the layers differ, or `null` where nothing is selected. **`figmod.setCornerSmoothing(value, commit)`** has Figma give those layers a smoothness, as its own Corner smoothing window does, and answers whether it was asked to: not committed while a slider is dragged, and committed once as it is let go, so that the drag is one step to undo. It does nothing unless the user has just pressed a key or a button, or holds a button down.
- **`figmod.framePresets()`** gives the sizes Figma offers for a new frame while its Frame tool is in hand, every group of them, open or not: `[{ group, name, width, height }]`, or `null` while that list is not in the page. **`figmod.chooseFramePreset(n)`** has Figma make a frame of the nth of them, as a click on its own row does, and answers whether it did. It does nothing unless the user has just pressed a key or a button, so it is called from the handler of a click or a key.
- **`figmod.pages()`** gives the file’s pages as the left panel lists them, dividers left out: `[{ name, current }]`, or `null` while that list is not in the page or cannot be read. **`figmod.showPage(n)`** has Figma go to the nth of them, as a click on its own row does, and answers whether it was asked to. It changes which page is shown and nothing in the file. It does nothing unless the user has just pressed a key or a button, so it is called from the handler of a click or a key.
- **`figmod.chooseFont(family)`** has Figma’s font picker, while it is open, give the selected text a font family, as a click on its own row does, and answers whether it was asked to. Only a family the picker has, and only when the user has just pressed a key or a button. **`figmod.previewFont(family)`** has the picker show the text in a family without choosing it, as it does for the row under the pointer, and `figmod.previewFont(null)` ends that. Figma ends it too, wherever it ends its own: on a font being chosen, on a press on the canvas, on the picker closing.
- **`figmod.exportDefaults({ vector, frame, image, text })`** names what the Export section’s “+” adds for each kind of layer, `{ format, size }` each and all four needed: the format `'png'`, `'jpg'`, `'svg'` or `'pdf'`, and for the first two a size as Figma’s own row takes one typed (`'2x'`, `'512w'`, `'1080h'`), or none. It is taken back when the plugin stops. This is the one thing a plugin can have changed in what is written to a document, and the plugin writes none of it: Figma adds the row, by its own code, on the user’s click.
- **`figmod.exportFormats({ formats, quality })`** has the Export section offer formats Figma has none of: those named of `'webp'`, `'avif'`, `'tiff'`, `'bmp'`, `'heic'` and `'heif'` that this Mac can write, at that quality from 1 to 100 where a format has one. They are added to a row’s own format menu. A row in one of them is a PNG row in the file whose suffix ends in the format (`.webp`), which Figma writes on the user’s own choice, and what Figma exports for it is turned into the format and saved by the Mac app’s own panel. A row that already has a format keeps it, named or not. It is taken back when the plugin stops, and does nothing where there is no app: a plugin that calls it says `"needs": "app"`.
- **`figmod.exportNames(rule)`** has what Figma exports saved under names the plugin says. `rule` is a function: it is given a file’s path as Figma names it, without the extension (`Icons/Arrow Left@2x`, where `/` is a folder), and answers the path to save it under. The extension stays as it was. An answer is taken where it is a path to save under: no empty part, no `..`, no colon or backslash. Anything else, a rule that throws among it, leaves the file Figma’s name, and two files of an export that come out under one name are numbered. Only an export is asked about, a picture or a PDF. For one layer selected, the Export section’s button says the layer’s name as the rule has it: the span that holds its words is marked `data-figmod-export-name` with the label, for the plugin’s stylesheet to draw. The rows of the Export dialog (File ▸ Export…) are marked the same way, each name’s own element with the name as the rule has it. A rule is handed names and never a file. It is taken back when the plugin stops.
- **`figmod.commentMenu({ all, thread, comment, choose })`** puts items of the plugin’s in the menus of Figma’s comments: `all` in the “…” at the head of the Comments panel, once every comment of the file is loaded; `thread` in a thread’s own “…”, in the panel’s list or at the head of the thread as it stands open; and `comment` in a reply’s own “…” on an open thread. In each they are a group of their own, parted by a line from Figma’s items before them and after. An item is `{ id, title }`, six at most in each. A click calls `choose(id, { of, file, threads })` and shuts the menu: `of` is `'all'`, `'thread'` or `'comment'`, `file` is the file’s name, and `threads` every thread of the file, open and resolved, on every page, or the one thread, or the one reply by itself. A thread is `{ number, page, resolved, author, at, text, link, replies: [{ author, at, text }] }`, text and a yes or no: the number Figma shows for it, its page’s name, when it was written as an ISO date, and the address that opens it in Figma. A reply by itself is the same with what it says, no replies, `reply: true`, and its thread’s number, page and address. A thread’s first comment has no menu but the thread’s, and a reply has one only where Figma offers something to do with it, which for somebody else’s reply it may not. Nothing is changed: a comment is never resolved, marked read or deleted. It is taken back when the plugin stops.
- **`figmod.saveText(name, text)`** has the Mac app ask where to save a text and save it there, and answers whether it was asked to: a name with no folder in it that ends `.md` or `.csv`. With a third argument, a message as `figmod.notice` takes one, Figma shows it once the file is saved, and not where the user turns the saving down. It does nothing unless the user has just pressed a key or a button, and nothing where there is no app: a plugin that calls it says `"needs": "app"`. To copy a text, a plugin uses the page’s own `navigator.clipboard.writeText`, in the handler of a click.
- **`figmod.notice(text)`** has Figma show a short message, a line of up to 80 characters, where it shows its own (“Link copied to clipboard”), and answers whether it was asked to. It does nothing unless the user has just pressed a key or a button.
- **`figmod.sizeLimits(which)`** keeps a layer’s min and max width and height in view in the Design panel’s Layout section: `'all'` for a field for each of the four, set or not, which Figma’s own toggle and a limit removed then no longer put away, or `'set'` for the limits that have a value. Any other value lets go, as stopping does: the fields are Figma’s to show and put away again, from that moment. The fields are Figma’s own, as is what is typed in them.
- **`figmod.importEPS()`** has Figma take EPS files: one dropped on the canvas or pasted is read by the proxy, which runs the PostScript an EPS is and gives back what it drew as SVG, and Figma is handed the SVG in its place. Where it lands and how it is undone are Figma’s. A file that cannot be read is handed on as it came.
- **`figmod.importPDF({ paper, text })`** has Figma take PDF files: one dropped on the canvas or pasted is read by the proxy, which draws each of its pages as SVG, and Figma is handed an SVG a page in its place, named by the page’s number. Each page comes on a white rectangle unless `paper` is `false`, and its text as the outlines of its letters unless `text` is `'editable'`, which keeps text as text wherever the file says what its characters are. Where the pages land and how they are undone are Figma’s. A file that cannot be read is handed on as it came, and what a page had that was not drawn is said in Figma’s own short message.
- **`figmod.layerWords(ids, words)`** gives, for each layer id, the word the plugin keeps on that layer, or on the nearest layer it is in that has one: `{ word, own, from }`, `own` saying whether it is the layer’s own and `from` the id of the layer the word comes down from, which is the layer that has it or, where what that layer is in has the same word, where that one’s comes from; or `null` for a layer with neither or one that cannot be read; and `null` for the lot where there is no editor yet. With `words`, a list, only those words count, and a layer that has another is as one with none. A row of the Layers panel has its layer’s id: its name’s element has the test id `<id>-layers-panel-row`. The first 2,000 ids are answered for.
- **`figmod.keepLayerWord(ids, word)`** keeps a word on each of those layers, however many, or with `''` takes away the one kept, and answers whether it was asked to, which it is too where a layer would not take the word or had it already. The word is lower-case letters, digits and hyphens, a letter first, 32 characters at most. **It is written into the file**, on the layer, under the plugin’s own id, so it goes where the layer goes and is there for whoever opens the file with the plugin on. A plugin has one word a layer and is not handed another plugin’s; it is no secret, being among what any Figma plugin can read of a file. It is made as an edit of the user’s, one step to undo, and only as the user chooses an item of the plugin’s in a layer’s menu, or within some five seconds of a key or a button going down.
- **`figmod.layerMenu({ title, items, checked, choose })`** puts a submenu of the plugin’s in the menu a right click on a layer brings up, in the Layers panel and on the canvas: `title` is its name there, 60 characters at most, and `items` what it holds, `[{ id, title }]`, twelve at most, an id lower-case letters, digits and hyphens with a letter first; an item that is not so is left out. They are items of Figma’s own menu, which draws them, takes the keyboard and shuts the menu on a choice; Figma leaves them out of a file that cannot be changed. `checked(ids)` is called at each drawing of the menu, with the ids of the layers it is of, 2,000 at most, and answers the id of the item to tick, or `null`; `choose(id, ids)` is called on a choice, with every one of them. An item’s element has `figmod-<plugin>-<item>` in its id, for the stylesheet.
- **`figmod.observe(fn)`** calls `fn` whenever the page’s elements change, with the changes as a `MutationObserver` gives them. It is ended for you when the plugin stops. A function that changes the page is called for its own changes too, so it writes only what differs.
- **`start` runs early**: before the page has a `<body>`, and seconds before an editor is up. A listener on `document` needs nothing more. Anything that needs an element waits for it with `figmod.observe`.
- A plugin runs in the page itself, in top-level pages only, and its errors are its own: one that throws stops nothing else.

## The tab strip: `figmod.tab` and `shell.css`

The strip of tabs above the editor is not one of Figma’s pages. It is a page inside the Figma app, which can close tabs and windows, so no plugin’s script runs there. A plugin reaches it in two narrow ways.

Its script, in a file’s page, can say something of that page’s tab:

```js
figmod.tab({ group: 'team:' + team.id, image: team.img_url, text: 'F' });
figmod.tab({ group: 'warning', level: 62 });
figmod.tab(null); // takes it back, as stopping does
```

| Key | | |
|---|---|---|
| `group` | required | What the tab belongs to: letters, digits, `:`, `_` and `-`, 64 at most. |
| `image` | optional | A picture of that, by its `https` address on one of Figma’s own picture hosts. Any other address is left out. |
| `text` | optional | One or two characters, for where there is no picture. |
| `level` | optional | A whole number from 0 to 100, for a meter. |

Figmod carries it to the tab strip and marks the tab of that file with it. For a plugin `my-plugin`:

- on the tab, which is the element with `role="tab"`: `data-figmod-tab-my-plugin` with the group, `data-figmod-tab-my-plugin-image` where it has a picture, which is in the variable `--figmod-tab-my-plugin-image`, `data-figmod-tab-my-plugin-text` with the text, and `data-figmod-tab-my-plugin-level` with the level, which is also the number in the variable `--figmod-tab-my-plugin-level`, for a stylesheet to reckon with;
- on the strip’s `<html>`: `data-figmod-tabs-my-plugin-mixed` while the tabs so marked belong to more than one group.

`shell.css` is the plugin’s stylesheet for that page, and draws from those marks. It is written and gated exactly as `plugin.css` is: the gate and the options are on that page’s `<html>` too. Nothing can be put into a tab but what a stylesheet draws, a `::before` or `::after` among it. Two plugins cannot draw with the same one: `team-tabs` has the tab’s `::before`, and `memory-meter` its `::after` and both of the icon’s box (`[class*="tab--icon--"]`). And what is drawn takes no room of its own: Figma holds every tab’s width while the pointer is over the strip, so a tab that needs more room for a mark gets it only once the pointer has left.

The tab strip is reached only when the proxy starts Figma itself, which the Mac app does and `scripts/dev.sh` does not: under `dev.sh` a `shell.css` shows nothing.

## Finding what to change

Figma’s interface is built from hashed class names that change with every build. What holds still, and what Figmod itself uses:

- `data-testid`, which names most panels, rows and buttons (`objects-panel`, `layers-panel-expand-caret`).
- `role` and `aria-*` attributes.
- Inline styles Figma writes for its own stylesheet to read.

Not the words on the screen, which change with the language, and not a hashed class name. [`CLAUDE.md`](../CLAUDE.md) records where each of Figmod’s own features found its hooks, and what was tried and thrown out.

## The rules

A plugin’s files run in figma.com, signed in as whoever uses it, where they can read every file that person has open. So these are not style:

- **It fetches and sends nothing.** No network of any kind: no `@import`, no `url()` but a `data:` one, no `fetch`, no script or picture from elsewhere.
- **It writes nothing into the document**, and sends no input into Figma. A plugin changes how Figma looks and behaves, never what is in a file.
- **It calls nothing of Figma’s own to see what it gives back.** Figma’s internals have functions that delete pages beside the ones that read state, and they look alike.
- **It finds things by test ids, roles and attributes**, as above.
- **Turned off, it leaves nothing behind.** `stop` undoes all of `start`.
- **Where Figma has changed, it does nothing.** A stylesheet whose hooks are gone matches nothing; a script checks before it acts.
- **Its source is as it was written**: not minified, not generated, no dependencies.
- **It does one thing**, which more than a few people would turn on.

`scripts/check-plugins.js` holds a plugin to what can be told from its text: a sound manifest, the gate on every rule, nothing that fetches, a script that parses and names nothing it could send with. It catches a slip. What keeps a plugin honest is that its source is read before it is merged.
