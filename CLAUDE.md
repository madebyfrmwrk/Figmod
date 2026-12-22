# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Figmod is a UI and UX client mod for the **Figma desktop app**. Figma’s app is an Electron
shell that loads its interface from figma.com; Figmod runs a local proxy that injects a
stylesheet and a script into those pages. Nothing in `Figma.app` is modified: no bundle
patching, no re-signing. That is a hard rule from the owner, not a preference.

Remote: `https://github.com/madebyfrmwrk/Figmod`. It is open source, under the MIT License.

```
proxy/figmod-proxy.js    the injecting proxy (plain Node, no dependencies)
proxy/figmod-plugins.js  how a plugin is read and what is asked of its manifest
payload/figmod.css       themes, accent mapping, tab-strip rules
payload/figmod-apply.js  settings -> attributes on <html> + the accent's colour ramp
payload/figmod.js        canvas bridge, apply at load, 1 s settings poll, toolbar buttons
payload/figmod-tools.js  the toolbar's tools and actions: where Figma keeps each, and its icon
payload/figmod-cursors.js  Figma’s cursors as its engine holds them: shapes, not pictures
payload/figmod-shell.js  marks the tab strip’s tabs with what plugins’ scripts said of them
plugins/                 the plugins, a folder each; plugins/README.md is the guide to writing one
scripts/dev.sh           start/stop the proxy and relaunch Figma through it
scripts/check-plugins.js what CI asks of every plugin
scripts/plugin-preview.sh  renders a plugin's picture for the app
assets/                  README banner and logo artwork; assets/plugins/ has the pages the
                         plugins' pictures are rendered from
app/                     the Mac app (Swift 6, SwiftUI, XcodeGen)
```

There is no build step and no test suite for the proxy and payload. Check changes with
`node --check <file>` and by running them against Figma, and the plugins with
`node scripts/check-plugins.js`. `.github/workflows/check.yml` runs both.

## How it fits together

- **Proxy.** MITMs `www.figma.com` and `figma.com` only, with a self-signed certificate that
  Figma is told to accept by its public-key pin (`--ignore-certificate-errors-spki-list`).
  Everything else is tunnelled blind; WebSockets are forwarded untouched. HTML documents get
  the payload before `</head>`. The payload files and the settings file are read fresh on every
  use, so editing them needs a page reload at most, never a proxy restart.
- **Settings.** One JSON file,
  `{"theme":"default"|"darker"|"oled"|"custom","themeColor":"#rrggbb"|null,"accent":"#rrggbb"|null,"cornerRadius":"sharp"|"default"|"rounded","toolbar":[item…]|null,"toolbarWithoutMenus":[group…],"toolbarWithoutModes":[mode…],"toolbarPosition":"bottom"|"top"|"left"|"right","toolbarDocked":bool,"toolbarSpansEdge":bool,"toolbarRespectsRulers":bool,"toolbarMessagePosition":side|null,"showToolbarMessage":bool,"toolbarMessage":string,"shortcuts":{action:shortcut|null},"keyboardLayout":layout|null,"textSize":12…16|null,"boldText":bool,"cursorSize":1.5…4|null,"cursorFill":"#rrggbb"|null,"cursorOutline":"#rrggbb"|null,"systemCursors":bool,"overrideSelectionColor":bool,"selectionColor":"#rrggbb","hideSelection":bool,"overrideGuideColor":bool,"guideColor":"#rrggbb","hideAI":bool,"withoutAI":[feature…],"plugins":{id:{"enabled":bool,"options":{option:value}}},"reloads":count}`,
  named by `FIGMOD_SETTINGS`. The proxy validates it (anything invalid is stock Figma), inlines
  it into the page as `window.__FIGMOD__.settings` and serves it at `/__figmod/settings`.
  The Mac app writes `~/Library/Application Support/Figmod/settings.json`.
- **Where Figma’s colours live.** Figma declares its tokens on `<body>` (`data-preferred-theme`,
  `data-editor-theme`), not on `<html>`. About 800 `--color-*` tokens resolve through
  `--ramp-*` stops, so the themes move the grey ramp and the accent replaces the blue and
  pale-blue ramps. Rules that target `<html>` alone do nothing.
- **Canvas.** The canvas is WASM and does not read CSS, but Figma’s own script copies the colour
  tokens from `getComputedStyle(document.body)` into the renderer when a file opens. So CSS
  present at load recolours the canvas by itself. For a live change the payload captures two of
  Figma’s binding objects at document start (`tsapi_init`) and calls the same two functions
  Figma calls: set the tokens, invalidate the viewport. Every value that can reach those tokens
  must be plain hex, which is why the accent ramp is computed in JS and not with CSS colour
  functions.
- **Custom theme.** The user's colour takes the panel's place and `figmodTheme` (in
  `figmod-apply.js`) computes the rest: every grey keeps its stock distance in CIE L* from
  it, with its hue and chroma, which gives Darker and OLED back exactly for their two colours.
  A light colour (black text has the higher contrast on it) cannot be drawn with dark-mode
  tokens, and switching Figma's own mode from the page (`data-preferred-theme` on `<body>`)
  was tried and leaves half the interface behind. So Figma stays in dark mode and its dark
  scopes are given Figma's own light-mode values: section 1b of the stylesheet, the 307
  tokens that differ between the two modes plus their enhanced-contrast forms, generated from
  the token dump. Design-editor scopes only. The accent rules treat such a scope as a light
  one. The translucent white or black ramp that draws text on the colour is given alphas that
  keep Figma's contrast on a mid-tone colour.
- **Figma’s dark mode.** The themes’ rules are for `[data-preferred-theme="dark"]` and do
  nothing in Figma’s light mode, so a theme gives Figma its dark mode (`syncMode` in
  `figmod.js`), by the action Figma’s own Theme menu runs: `set-theme-preference` with
  `{ args: { theme: 'dark' } }`. Its handler is JavaScript, so it needs the dispatcher and an
  editor: in the file browser alone nothing is switched. The action keeps the choice in
  `localStorage` (`global-debug-theme-preference`: `light`, `dark` or `system`, and none is
  `system`), tells the other tabs by a storage event and the desktop app through its own API,
  which turns the tab strip and `prefers-color-scheme` with it. It is run only where the
  choice comes to light, `system` by the media query, so a `system` that is dark stays
  `system`. Once for a theme in a page, as a layout is: light chosen in Figma afterwards
  stays until a page loads or another theme is picked. One way: back at Default, Figma stays
  dark. `<body>`’s attribute is not what is read, since FigJam has it light whatever the
  choice. Seen in the test session (19 December 2026): light to dark on picking a theme and
  on a page’s load, the engine’s rulers in the theme’s colours after it.
- **Corner radius** (21 December 2026). `cornerRadius` is Sharp, Default or Rounded,
  picked on the Appearance page as the theme is; section 9 of the stylesheet, on
  `data-figmod-corners`, and `syncCorners` in `figmod.js`.
  - **Figma rounds by three tokens**, seen live on `<html>`, `<body>` and the editor’s
    scope: `--radius-small` (.125rem), `--radius-medium` (.3125rem: a field, a button, a
    row) and `--radius-large` (.8125rem: a menu, a dialog, the toolbar). What is round by
    nature (`--radius-full`, `50%`) is not touched, the owner’s choice: an avatar, a
    switch, a radio button stay round under Sharp.
  - **Sharp** has the three at `0px`, with the unit, since they are put in `calc()`.
    **Rounded** has medium at 20px and large at 24px and leaves small: whatever is 40px
    tall or less is a pill and the 48px toolbar is one, and a taller box has corners and
    is no oval. 1000px, which he first asked for, would make ovals of menus and dialogs
    and cut off their corners’ contents; he chose pills for controls. Medium was 16px
    until he found the Tools panel’s pictures (40px) no circles, and large 20px until the
    toolbar was read at 48px.
  - **Declared on `<html>` and on every theme scope** (`[data-preferred-theme]`,
    `[data-editor-theme]`): Figma declares the tokens on `:root` today, and in the set it
    hands every page but does not yet use (`fpl-tokens-v2-radius-….css`, 2px, 6px, 10px)
    on each of those scopes too.
  - **Corners written out as lengths** do not follow a token, and there are many: icon
    buttons, the Variables window’s rows, the Actions panel’s image tools, the file
    browser’s cards. He saw the Variables rows himself with Sharp on. So `syncCorners`
    reads Figma’s stylesheets in the page, each second while the setting is on, a sheet
    again only when its count of rules has changed, and writes beside each rule with
    such a corner one of ours under the attribute (CSS nesting, so that every selector of
    the rule is under the gate) with the token of that size: to 3px small, to 7px medium,
    to 13px large. Longer is left, and so is a corner half its own rule’s box or more,
    and a scroll bar’s thumb. Rules that have only small corners are for Sharp alone.
    Live: 276 rules from 20 sheets, 26 ms for the main one in a test. No class name of
    Figma’s is kept. A shorthand with `var()` in it has empty longhands in the CSSOM,
    which is how a rule that reads a token already is passed over.
  - **Three things put right under Rounded**, each found by the owner and read where it
    was: the text inside a field is an element with the field’s corners and no padding,
    and as a pill it cut the caret off at the start of the text, so `input` and
    `textarea` read Figma’s own tokens for themselves; width and height, while their
    proportions are kept, are joined by a waist Figma draws as an SVG path for corners
    of 5px (`M 0 0h 0a 5 5…`, 18px by 24px), so the corners that face it stay 5px while
    that path is there; and a colour’s swatch (`chit--chit--`, 16px with corners of 1px
    written out) is round at his word.
  - **The tab strip** has the tokens, and its one round thing in sight, the new-tab
    button, is written out (5px) and given the token by its class; a tab in a group, a
    tab’s own buttons and a split pair were read in the strip’s stylesheet and not seen.
    A plain tab has no corners.
  - **Plugins** use the tokens for corners that are Figma’s (`var(--radius-medium, 5px)`),
    and `min()` of their own length and a token for corners of their own, so that they
    are square under Sharp.
  - **The app**: `FigmaCornerRadius` has the two sizes again for what it draws
    (`medium`, `large`: keep them equal to section 9), and the toolbar on the Toolbar
    page takes its corners from `FigmaLook.corners`; the mode switcher’s thumb is 2 less
    round than the switcher (measured: 3 in 5, 14 in 16).
  - **How it was read**: a temporary reporter in the payload and the proxy, as for the
    loading mark, taken out again. The payload folder of the built app is read fresh by
    the running proxy, so a changed payload file copied there and `reloads` raised in
    the settings file reloads Figma’s tabs with it, without Figma being started again.
  - Read back live: Sharp, in the editor, a menu, the font picker, Share, Actions,
    Variables and the file browser, nothing with a corner but the bare text inside
    fields (2px, not seen). Not seen: FigJam, Slides, Dev Mode, a light theme, a tab
    group, the Tools panel’s pictures after medium went to 20px.
- **Editor toolbar.** Section 4 of the stylesheet. `toolbar` is the items shown, in order
  (`move`, `frame`, `shape`, `pen`, `text`, `code`, `comment`, `actions`, `modes`). Nothing is
  moved in the page: a tool group is found by its chevron’s test id (`FrameTools-chevron` and
  the like, which name the group whatever tool it holds and whatever the language), hidden with
  `display: none` and ordered with `order`. Figma measures the row and resizes the toolbar’s
  surface itself. Move and the mode switcher sit in containers of their own, so they can be
  hidden but stay first and last.
- **The mode switcher’s modes.** `toolbarWithoutModes` names the ones it does not show (`draw`,
  `design`, `motion`, `dev`; Figma’s radio values are `illustration`, `design`, `metronome`
  and `handoff`). Each is hidden with `display: none` and the toolbar resizes itself. The thumb
  that marks the current mode does not follow: Figma places it by the mode’s index among all
  four, so the stylesheet moves it back a place for every mode hidden before the current one.
- **Tools with buttons of their own.** A tool from a group’s menu (`hand`, `ellipse`, …) can be
  listed in `toolbar`, and a group in `toolbarWithoutMenus` is shown as its first tool alone.
  Both get a button that `figmod.js` adds to each mode’s row: Figma’s own button for a group
  shows whichever of its tools was used last, so it cannot stand for one tool. The button does
  what Figma’s menu does. React’s record on the group’s chevron leads to the group’s props,
  which hold the tools it offers (found by `recordingKey`) and `onActivateTool`, and the button
  calls that; `Fullscreen.triggerAction("set-tool-…")` is not enough, because Figma handles
  some of those actions in JavaScript. A tool the group does not offer gets no button, and
  Figma’s own button is hidden only for a group whose button was made. The current tool, for
  the pressed state, is `InteractionCpp.getCurrentTool()`.
- **A view where nothing can be edited.** In version history Figma’s toolbar is Move and the
  Hand tool, as buttons of their own in the row it keeps Move in, and nothing else: no groups,
  no Actions. The toolbar the settings show keeps its place there, item for item. A tool Figma
  still offers is found by React’s record on its own button (the same id and `onActivateTool`
  a group has, under `recordingKey` `toolbarView.<key>`), has its button and works, and
  Figma’s own is not shown beside it (`data-figmod-twin`). Whatever else Figma left out, a
  tool, a group or Actions, is drawn where it was and cannot be used, a group with its menu’s
  mark (`data-figmod-menu`). Before this they went missing and Figma’s Hand turned up
  unasked. Move kept with its menu is Figma’s own there: Move and Hand side by side. A file
  the user may only view has not been looked at.
- **Actions with buttons.** What Figma’s menus and shortcuts do (959 named actions; the table
  is in its bundle) goes through one dispatcher. `Fullscreen.triggerAction` reaches only the
  actions the C++ side handles, so `figmod.js` takes Figma’s module loader (an empty chunk
  pushed on `rspackChunk_figma_web_bundler` is handed it) and finds the dispatcher and the
  “can this be done now” test in the modules that mention `reportUnregisteredTrigger`, by the
  shape of their bodies. Not found, actions get no buttons. A switch’s state is read from the
  bindings (`AppStateTsApi.editorPreferences().renderRulers` and the like), and so is a mode’s:
  Version history is on while `AppStateTsApi.topLevelMode()` is 1 (a getter that returns the
  number; the names are the `lyf` export of the bindings module); neither it nor
  what can be done shows in the page, so both are polled while an action has a button.
  Shortcut text came from Figma’s own map (a jotai atom), and is static in the tools file.
- **Toolbar message.** It makes the toolbar’s wrapper (`design-toolbelt-wrapper`) a card, with
  the line under the toolbar, so the toolbar sits higher than Figma thinks. What Figma stands
  over the toolbar by the toolbar’s height (a number in its code, not a measurement) would
  land on the card: the bar of options for a tool or a selection, and its short messages. The
  stylesheet moves those up by what the card adds. The Actions panel measures the wrapper and
  needs nothing. The line is on the side of the toolbar the settings name
  (`toolbarMessagePosition`), or the one that faces the edge the toolbar is at: over or under
  a toolbar that lies, down the left or the right of one that stands, read from the foot on
  the left and from the top on the right. Docked, the card has no edge: the line is against the
  toolbar and nothing is round it. The message is the user’s text and goes into the page twice,
  escaped each time: as JSON in a script (`<` as `\u003c`) and as a CSS string.
- **Toolbar position.** Figma holds the toolbar in a strip fixed across the foot of the window
  (`positioned-design-toolbelt`), 12px clear, which centres it. The stylesheet has that strip at
  the top, or down a side of the canvas, where every row in the toolbar becomes a column and
  Figma’s own surface (two halves it slides to the row’s width) gives way to a fill on the
  toolbar. The canvas’s sides are taken with CSS anchors, from the box Figma lays over the
  canvas and from the right panel: Figma’s `--left-panel-width` and its like stay as they were
  when the panels are folded away. Docked, the 12px and the corners go, and so does the shadow
  on that side, cut off with `clip-path` on the block round the toolbar: over a panel’s edge it
  hid the panel’s border. Figma’s shadow token (`--elevation-200-canvas`) also has a rim in it,
  two inset shadows that draw a lighter line just inside the edge; against a ruler’s line or a
  panel’s border it reads as that line being half as thick again along the toolbar. On the
  docked sides it is painted over with the fill by inset shadows ahead of the token in the same
  list (`--figmod-toolbar-rim`), on whatever draws the shadow: the block, or the two halves of
  Figma’s surface. The toolbar spans its edge of the canvas unless told not to: the
  strip and the wrapper are the edge’s length and the block has the fill, so the toolbar is
  still the tools. To be clear of Figma’s rulers and not over them, docked or not, the anchor is not the box
  over the canvas but one of those Figma lays there for comments (`data-comment-interaction`),
  which begin where the rulers end and where the canvas does when they are hidden. Across the
  foot or down the right, a toolbar that spans would be over the canvas’s scroll bars, which
  the engine draws: so the outermost of the engine’s views (`#fullscreen-root > .view`) is
  ended short by the toolbar’s breadth, and `figmod.js` sends the window’s `resize` when that
  view’s size changes, the one time the engine measures it. The rulers end there too. A
  toolbar that keeps clear of them stays where it was, past the ruler along its end, and that
  ruler’s lane is drawn on beside it (the strip’s `::before`: `--color-bg` and a line of
  `--color-border`, which is what the engine draws a ruler with, measured under two themes).
  Letting the toolbar have that corner reads as going over the ruler; the owner said so. Down the right, only while the panels are part of the
  window (`--left-rail-width` is on `<html>` then). Not at the top or the left, and not to be
  tried again that way: the view would have to begin later, and Figma places what it stands
  over the canvas (comment pins, a selection’s menu) from the view’s corner as if it were the
  window’s, so all of it is out by the toolbar’s breadth (measured: the canvas moved 48px, the
  boxes over it did not). Pointer positions are safe either way, taken from the view’s own
  offset. What Figma stands on
  the toolbar it places by numbers for a 48px toolbar at the foot, so each is put right in the
  stylesheet: the bar of options, the short messages (which need a toolbar that shows), the
  Actions panel (anchored to the wrapper, and never wider than 600px, the width Figma’s own wide
  view has: Figma makes it as wide as the toolbar, which here can be the whole edge) and, beside
  a toolbar that stands, a tool’s menu. Down a side a group has no chevron: Figma’s is not
  displayed, and its button is the corner of the tool that faces the canvas, drawing a small
  filled triangle there as a tool palette does (the owner’s choice, after a chevron beside the
  tool and one under it both read as odd). It does not turn while the menu is open. A
  tooltip’s side Figma reads from attributes on its target (`data-tooltip-show-above`, which
  everything in the toolbar has, and `-left`, `-right`), and holds it inside the window without
  turning it; `figmod.js` changes those on Figma’s own elements too, marks what it changed, and
  puts them back. Not looked at: Draw and Motion mode’s own rows down a side, and the banners
  Figma can stand on the toolbar (a view-only file, the Dev Mode offer).
- **A toolbar too long for its edge.** Figma lets it run over the panels and out of the
  window. One Figmod arranges or places is kept to the canvas, and the tools that do not fit
  scroll: the box Figma holds a mode’s tools in (`toolbelt-left-side-carousel`, the one after
  the pinned tools) is the scroller, so Move and the mode switcher stay at the ends. A toolbar
  that lies stays in the middle of the window, as Figma has it, by a spacer in the strip that
  gives way first: too long for that, it grows into the canvas evenly. The ends
  fade by a CSS scroll timeline on two registered lengths, with no script. Figma leaves wheel
  events over the toolbar alone (`data-fullscreen-prevent-event-capture`), so it scrolls
  natively; `figmod.js` only turns a mouse wheel’s up-and-down into along a toolbar that lies.
- **Keyboard shortcuts.** Figma’s engine (the WASM) matches keys by a table of its own, and
  loading it has the page read every default shortcut (“Shift+R”) into a key and modifiers,
  through `getKeyboardShortcutFromText` on an object the page gives it. That is the one place
  a shortcut can be changed: `figmod.js` wraps the function and has the engine reload
  (`Fullscreen.reloadKeyboardShortcuts()`), reading a default the user changed as the user’s
  shortcut, or as null for none. From then on the shortcut is Figma’s own: it matches the key,
  knows when text is being typed, and shows it in menus and tooltips. The object is found
  through the module loader, in the module holding Figma’s unused custom-shortcut hooks
  (`getCustomKeyboardShortcuts`, which the engine never calls). The defaults come from
  `AppStateTsApi.editorState().keyboardShortcuts`, read with nothing changed. The reading is
  told the shortcut and not whose it is, so the five pairs of actions that share a default
  change together. Figma reloads the table itself on a layout change, so once a second the
  table is compared with how it was left and the changes made again if it differs. Not
  possible this way: a shortcut for an action that has none, and what is not an action (keys
  held while dragging, Space to pan, Copy and Paste).
- **Keyboard layout.** Each of Figma’s 17 layouts is one of its actions
  (`keyboard-layout-danish`), which sets it as Figma’s own menu does and saves it to the
  user’s account. The stored choice is `localStorage.keyboardLayoutPreference`.
- **Text size.** Section 5 of the stylesheet. Figma sets its interface in 13 type styles, a
  size, a line height and a letter spacing each, declared in rem on `:root`
  (`--text-body-medium-font-size` and the like), and every piece of text in the editor’s panels
  reads them (measured). `textSize` is the size the body text is to have, in px, where Figma’s
  is 11: `figmod-apply.js` writes the two as `--figmod-text-scale`, and the stylesheet declares
  all 39 again, Figma’s values times that. Text alone grows; rows, fields and icons keep
  Figma’s sizes, so the layout holds, and that sets the most it can be: 16px (at 18px a number
  field shows “1…” for 100). Not the root’s font size, which is one declaration and was tried:
  Figma also writes about 400 lengths of its controls in rem (icon buttons, sliders, the Share
  button), and those grow with it out of rows that are in px. Three things are sized apart
  from the styles. The left rail’s labels are in a 40px box that “Variables” fills at 9px, so
  they are given the rail’s 56px and stop at 12px. The desktop shell’s tab titles are in px,
  and have a rule of their own. The rulers’ numbers are the engine’s and do not follow. Not
  looked at: the file browser, FigJam and Slides, and the properties of a selection (nothing
  was selected, and selecting is input into Figma).
- **Bold text.** Section 6. The type styles take their weight from two tokens on `:root`,
  `--font-weight-default` (450) and `--font-weight-strong` (550), and Inter is loaded as a
  variable font, so any weight is drawn. `boldText` has both 150 heavier, 600 and 700; 100
  heavier was tried and was hard to tell from Figma’s own. 254 of the 255 pieces of text in
  the editor’s panels followed. The one that did not has 500 written into its own rule, and
  such text keeps its weight: Figma’s class names for those are hashes, and are not chased.
  Nor are the few older rows (annotations, a component property’s pill) that read tokens of
  an older naming with the weight as a fallback. The shell’s tabs have 500 in their rule, and
  a rule of their own here. The left rail’s label box is too narrow for “Variables” in bold,
  so the rule that gives the labels the rail’s width is for either setting.
- **Cursors.** Over the canvas the cursor is the engine’s. It keeps each one as shapes, draws
  it itself in black and white with a soft shadow, and hands the pixels to its glue script
  (`_CustomCursor_new`), which keeps the picture as a rule in a `<style>` of its own in
  `<head>`, `body.<id> *, .<id>{cursor:url("<png>")<x> <y>,auto !important;…}`, and puts the
  class on the canvas’s view while that cursor is the one (`_View_setCursor`). The PNG is 8
  pixels to the px. `figmod.js` watches `<head>` and gives each such rule one of ours after
  it, which outranks it.
  - **The shapes** are in `payload/figmod-cursors.js`, read out of the engine’s binary
    (`https://static.figma.com/fullscreen/<hash>/fullscreen-wasm/compiled_wasm.wasm`, the hash
    from the page’s script tag). Its data has a table of 20-byte records: a name
    (`cursor-black-ui3.svg`), a width and height, where the data is in memory and how many
    32-bit words. The words are paths: 0 begins one, 1 moves, 2 a line, 3 a curve, 4 closes,
    5 fills with the colour that follows. The data segments leave runs of zeros out, so read
    memory as the segments laid over zeros. A cursor is white shapes and black ones, one over
    another, with 1px of white round every black shape. 71 of 76 are written that way.
  - **A fill is the inside of every shape and an outline the 1px round it**, alike on all:
    the owner’s rule, after a hand came out the other way about and then with a border twice
    as thick. Most shapes are black through, and have their black as the fill and Figma’s
    white edge as the outline. A hand, a pen or a drop is white inside a black line (more
    white than black within its outline, worked out when the file was made, `hollow`): its
    white is the fill, its line the outline, and Figma’s white edge round the line is not
    drawn. Every shape is drawn outline-first, so its outer edge is of one colour.
  - **Which cursor a picture is** the rule does not say, so the picture is matched to a
    shape: by its black, how much there is and how it lies (its moments), then by laying the
    shape over it, turned as the picture is, and taking the one that shares most (0.8 at
    least; the nine seen were 0.96 to 0.99, a resize cursor at 45° and a rotate one at 90°
    among them). Under `systemCursors` the system’s own cursor stands for a matched one that
    has a `system` name in the file (15 do, written in by hand): the arrow, the hands, the
    crosshair, the pointing hand, move, zoom, not-allowed, copy for duplicate, and resizing,
    where the engine draws at any angle and the system has four, so the nearest is the one.
    The owner asked for every one the system has, after it was the arrow alone.
  - **Colours** on a known cursor are an SVG of its shapes, over Figma’s shadow, measured: 1px
    down, blurred by 1px, half black. On one not known, and for the moment before any is
    (reading pixels waits on the picture), a filter gives the PNG’s black the fill and its
    white the outline, whatever the shape. **A size alone** is the PNG itself, shown larger by
    the scale its image set names, which is sharp to four times.
  - The picture is cropped to its ink for Chromium’s rule that a cursor over 32px which would
    reach past the page’s edge is not shown (the system’s arrow is, and over 128px nothing
    is).
  - Tried and thrown out: changing the pixels of a hand to make its inside the fill (finding
    what its line shuts in, taking the white edge off, bringing the shadow in). It left
    threads and specks, and the owner asked why it was not done from the shapes.
  - A rule exists only once the engine has wanted that cursor, so a page nobody has moved the
    pointer over has none: to test, the owner hovers the canvas, or copies of real rules are
    added to `<head>`. How the cursors look over the canvas the owner checks: no input is sent
    into Figma.
- **Selection.** The engine draws a selection from its own copy of the colour tokens, and
  three of them are the whole of it, found by giving groups of tokens no alpha with a layer
  selected and read again in the engine’s code: `borderFsDesignStrong` is the outline, the
  edge of the handles and the plate the size is on (and, by the code, the box dragged to
  select, hover and the handles of vector and text editing, in 59 functions), `textFsOndesign`
  the size itself, `iconOnbrand` the handles’ fill. Both settings are written into the
  engine’s copy alone (`resync` in `figmod.js`) and never into the CSS, because `iconOnbrand`
  is also the page’s, and a selection colour must not move the panels. A colour: the tokens
  are read not from `<body>` but from a hidden element of ours in it
  (`data-figmod-selection`), a scope as `<body>` is one, with its theme attributes, and the
  colour’s ramps from `figmodAccent` in its inline style (`--ramp-blue-*` and
  `--ramp-pale-blue-*`, `!important`, and the `--figmod-*` variables for the accent’s rules).
  Figma’s own declarations then give each token that comes of a blue stop the colour’s stop,
  and no other: 133 of 796 under an accent. The first try matched tokens by value against
  the page’s blue stops, and under a grey accent took greys for blues, the fill of new shapes
  among them. The blues that do not mean accent are pinned in that scope by the stylesheet,
  accent or none. Without an accent Figma’s few literal blues (`fsGridCellOutline`,
  `bgselectedarea`) keep Figma’s blue. What is drawn on the colour, `textFsOndesign` and
  `iconOnbrand`, is black on a pale one. Hidden: the three tokens with no alpha, never 0, which the
  engine reads as not set. Figma copies the tokens again itself (a file opening, a theme
  change) and knows neither, so `resync` runs with the settings’ poll while either is on; it
  repaints only when the copy differs. All 796 tokens have a variable on `<body>`, so nothing
  of an old copy survives. The round handles on a shape (the rings at a layer’s corners, a vector corner’s,
  a polygon’s count, an ellipse’s ratio and arc) are the exception, and cannot be helped. The
  five engine functions that draw them (the ones holding `fullscreen.canvas.radius`,
  `Radius %s`, `fullscreen.canvas.count`, `fullscreen.canvas.ratio` and
  `fullscreen.arc_tool.arc`) share two C++ function statics: `iconOnbrand` for the fill and
  `borderFsDesignStrong` for the edge, each read from the tokens behind a guard byte the
  first time one of them draws, made opaque (`| 0xff000000`), and never read again. No
  function clears the guards. So a colour set before those handles are first drawn is theirs,
  one changed after reaches them when the tab is reloaded (the owner saw both, 18 December
  2026), the accent’s as much as a selection’s, and a hidden selection still has them. Only
  a write into the engine’s memory would change that, at addresses that move with every
  build, and that is not done. So the page can be asked to load again (the owner’s idea):
  `reloads` in the settings is a count, and a page with an engine that sees it go up calls
  `location.reload()`. Up, not changed, so that a settings file unreadable for a moment (a
  count of 0) reloads nothing, and against the count as first polled, not as the page came
  with it, so that a page cannot be sent round twice. A page with no engine takes the count
  and stays. The reload is asked each second until it happens. The engine keeps a few more tokens the same way:
  `fsBorderSelectedImmutableNode`, `bgFsAssistive`, `bgFsMeasure`. Not looked at, for want of input into Figma: the box dragged to select,
  text being edited and a shape being edited while the selection is hidden.
- **Ruler guides.** A guide dragged out of a ruler is the engine’s, a line 1px wide in
  `borderFsMeasureStrong` at half its strength; a selected one is in the selection’s colour
  (`borderFsDesignStrong`). Found by giving the engine’s reds loud colours with guides on the
  page: that token alone moved them, and the engine’s code reads it in two functions only,
  the overlay pass among them, every frame and not once. `guideColor` is written over it in
  the engine’s copy, as a hidden selection is (`resync`), so a change shows at once and needs
  no reload. The width and the half strength are in the engine’s code and cannot be had from
  outside: the forum’s “thicker” guides are not possible, and “higher contrast” is a
  brighter colour and no more.
- **AI features.** Section 7 of the stylesheet, on `data-figmod-ai-hidden`, which names the
  features hidden (`withoutAI`, or all of them under `hideAI`: the proxy hands the page one
  list). Each is hidden where Figma offers it, told by what is the same in every language.
  Seen in the page: the left rail’s button (`left-panel-assistant-left-rail`), the rows of
  the Actions panel, whose outermost element has the action’s name for a test id
  (`remove-background`, `generate-image`, `auto-rename-layers`, `magic-link`,
  `find-inspiration`), the visual search button there (the box round the file input), and the
  Design tab’s MCP section (`data-onboarding-key`). A heading of that panel with every row
  under it hidden goes too, by one rule: a section with no child other than its heading or a
  hidden row, the hidden rows written into `:not()` with their conditions on `<html>`. Read
  in Figma’s code and not seen: the other actions of its AI list (the page had no image or
  text selected), `send-to-make-from-design`, and a layer’s menu, whose items have ids of the
  menu’s key, the item’s and its index (`layerMenu-auto-rename-layers-12`). Two features are
  not in the page. The agents’ mark beside a selection is the engine’s, drawn and clicked on
  the canvas, and a suggestion has no mark of its own, but each is a preference of Figma’s
  (`editorPreferences().showChatOnCanvas`, `.wantsSuggestedAiActions`) with an action that
  flips it (`toggle-show-chat-on-canvas`, `toggle-suggested-ai-actions-preference`).
  `figmod.js` runs the action while the preference is on, as Figma’s own offer to turn the
  mark off does, and notes in `localStorage` (`figmod.turnedOff.<feature>`) that it did, so
  that showing the feature again turns on what Figmod turned off and nothing the user turned
  off in Figma. Once for a change of the setting, not every second. A row hidden in the Actions panel is still one of
  Figma’s list, which keeps its place in React: the arrow keys stop on it, and Enter runs it
  where it is the first (read in Figma’s code; no key was sent to see). The same holds for
  an item hidden in a menu.
  - **What the page does not name.** Some controls have no test id and no id, only words
    that change with the language: the tools Figma stands over the toolbar for a selected
    image (`[data-secondary-toolbelt]`: Select area, Remove background, Edit with prompt)
    and the items of their More menu, the AI switches of the main menu’s Preferences, Build
    this with code in its Object menu, the Prototype tab’s button. They were first left out
    and written down as a limit, and the owner found them under “hide all” (19 December
    2026). React’s record of each has a name of Figma’s own, and `figmod.js` marks the
    element with its feature (`data-figmod-ai`, `markAI`) by the nearest that names it: the
    control’s `recordingKey` (`toolbarView.image.removeBackground`,
    `mainMenu.preferences-menu.toggle-show-chat-on-canvas`), the `boundaryKey` of the
    boundary Figma loads it in, which the disabled stand-in shown while it loads has too,
    the `name` its use is counted under (`Prototype with Agent from Design Prototype
    Panel`), or, where it has none, a name in the call its `onClick` makes
    (`.VECTORIZE_IMAGE`, `.IMAGE_SECONDARY_TOOLBAR` for visual search). A control with a
    `recordingKey` of its own is that and nothing an element round it is. The stylesheet
    hides what is marked.
  - Marked as it comes into the page, in the `MutationObserver`’s own callback and from
    the nodes it was told were added: a frame later (`requestAnimationFrame`) the tools
    were seen first, and the owner said so. The whole page is gone over only when the
    settings change.
  - The More button is marked with both features its menu holds (`image-tools
    visual-search`) and goes when both do, with the divider before it. Not in Draw mode,
    whose bar gives its image tools test ids (`image-…-tool`): there the menu can also have
    Offset vector and Simplify vector, and the button stays. Its items have no
    `recordingKey` there and are told by their calls.
  - A menu whose items are hidden is left with separators that part nothing. Which they
    are depends on what else the menu holds and on the settings, so `trimMenu` marks them
    (`data-figmod-ai-spare`): one with nothing shown before it since the last, and the last
    with nothing shown after it. The Prototype button is a section of the panel by itself
    (`.propertiesPanel`), which goes with it.
  - **A menu of groups has no separators** (the main menu’s submenus, seen live 21
    December 2026: `[role="menu"]` > group `li` > `ul` > item `li[role="menuitem"]`). A
    group draws a rule along its foot, and the room either side of it is an 8px margin on
    the group’s last item and on the next group’s first; the menu’s own head and foot are
    8px of padding on its first item and its last. So a hidden item that is a first or a
    last takes that room with it: “Use as mask” stood against the rule under it with
    “Build this with code” hidden after it, which the owner saw under Rounded and took
    for the corners’ doing. `trimGroups` gives what the hidden item had to the item
    beside it that shows (`data-figmod-ai-edge`, the lengths read from the hidden item
    and set as variables), and marks a group with nothing left to show as spare. Read
    back live: “Use as mask” at 8px above and 8px below. A group that is all hidden and
    the last of its menu was not seen.
  - The main menu’s AI balance has an id (`mainMenu.ai-balance-…`) and is no one
    feature’s: it goes when every feature is hidden.
  - Found with a recorder in the test session while the owner opened each place: what
    looked like an AI control, its attributes and React’s record of it. Seen hidden there
    for the first time: a layer’s menu (Build this with code, Find similar designs).
  - Not hidden: the toolbar’s Agent button, which this account does not have, and what a
    shortcut starts (with an image selected, Q is Select area). Read in Figma’s code and not seen: the Prototype tab’s other two buttons (Build
    this with code where the agent’s gate is off, Send to Figma Make), the More menu’s
    Separate into layers and Make text editable, and the Export panel’s rename. Not looked
    at: FigJam, Slides and Dev Mode.
  - **Home’s prompt** (`home-prompt`, 20 December 2026), which the owner found left out:
    the box over the files, “Describe what you want to build”. It is
    `[data-testid="make-prompt-box-shelf"]` in the file browser’s page (seen live, with
    `prompt-box`, `prompt-box-submit-button` and `prompt-box-dismiss-button` in it), a
    shelf with its own padding and the one child of a `display: contents` element, so
    hiding it leaves nothing. Figma’s code calls it `file_browser_prompt_box`. A feature
    of its own, the owner’s choice over putting it under Make or Agents. The Make button
    among Home’s new-file buttons is left: not asked for.
  - **The assistant in the left panel** (22 December 2026), which the owner found: a file
    just made, in a team’s project, came up with Figma’s assistant where its pages and
    layers would be (“New chat”, “What’s next?”), with every AI feature hidden.
    - **Read in Figma’s code** (the saved bundle): an onboarding that the rail’s assistant
      button carries (`AiAssistantNavBarOnboarding`) opens it by itself for an account
      Figma finds eligible. Which panel the left one shows is a value of Figma’s
      interface and none of the engine’s (a jotai atom, `activeTab`: `LAYERS`, `ASSETS`,
      `CHAT`, `TOOLS`), which the rail’s buttons set.
    - **Seen live**: each of the rail’s buttons is `aria-expanded="true"` while its panel
      is the one, and the assistant’s (`left-panel-assistant-left-rail`) is in the page
      while it is hidden. So the rail says when the assistant has the panel.
    - **`syncAssistant`** in `figmod.js`: with `agents` hidden and the assistant in the
      panel, the left panel is given back to the file by the action Figma’s Layers
      shortcut and its Panels menu run, `toggle-layers`, which the engine handles, and
      only where Figma says it can be done (it could, live, in a design file). Asked as
      the page changes, in the AI watch’s own callback, and each second. Once each time
      the assistant comes: what the action does where the layers already show is not
      known, and Figma has not drawn the rail again by the page’s next change.
    - So with the agents hidden the assistant’s panel is not to be had by its shortcut
      either.
    - Run cut out of `figmod.js` against stand-ins for the page and the dispatcher: asked
      once, again when the assistant comes again, never while the agents show, the
      editor is not up, the dispatcher is not found or Figma says it cannot.
    - **Read back live** with a temporary reader, the owner making a file in the team’s
      project and then pressing the assistant’s shortcut (⌘↩): the assistant took the
      panel four times, was asked away in the same change to the page each time, and
      was gone 30 ms after the first, with no frame drawn meanwhile. He saw no panel
      and took the shortcut for doing nothing. Files made in Drafts came up with the
      layers: Figma opened no assistant in them.
- **The loading mark** (21 December 2026). Section 8 of the stylesheet and `markLoading` in
  `figmod.js`: while a file loads, Figmod’s mark is where Figma’s logo is, over Figma’s bar.
  No setting: it is there whenever Figmod is.
  - **Figma’s loader, seen live**: a column with a test id, `[data-testid="file-load-logo"]`
    (180px by 60px, flex), whose first child is the logo’s block (22px by 30px) and whose
    second is the bar’s (180px by 5px, 54px down, with `file-progress-bar` in it). The logo
    is three rows of divs with 2px borders, 22px by 32px, moved by CSS animations; its first
    pill has a test id too (`animated-figma-logo-pill`). Every class is an atomic one
    (`x1lliihq`, `x78zum5`) that says nothing.
  - **It is not the component the saved bundle has.** The copy of Figma’s code read first
    (18 December) builds the loader with classes `progress_bar--strokedLogo--<hash>`, and
    the first version matched those and a mock made of them: nothing showed in Figma, as
    the owner said, since the build that was running had no such class. What was running
    was found by having the payload report, for a few launches, what element is at the
    page’s middle as it loads, and then that element’s markup and sizes (a temporary
    endpoint of the proxy that wrote to a scratch file, taken out again). **A saved copy of
    Figma is not Figma: what the page is made of is read in the page.**
  - **The block is marked and given our `<svg>`** (`data-figmod-loading`,
    `data-figmod-mark`), by a `MutationObserver` in its own callback, so before a frame is
    drawn; React makes the block again for each load and it is marked again. The
    stylesheet hides what Figma drew in a marked block, so where no such block is found
    Figma’s logo is as it was.
  - **Of Figma’s size**, which the owner asked for to the pixel: 32px tall, the line 2px at first
    (17.125 of the mark’s 274), from the block’s top, in its middle (the block is 22px and
    the mark 32px, so `margin-left: 50%` and a shift back), with 2px of negative margin
    under it so that the bar keeps its place. Read back live: the mark 32 by 32 at 74px of
    the 180, Figma’s three rows not displayed, the bar still 54px down.
  - **Its colour is Figma’s logo’s, by the token and not by a copy** (22 December 2026).
    Each pill of Figma’s logo has `border-color: var(--color-icon)` (the rule read in the
    page), and the mark has that token for its `color` in the stylesheet. It was first
    read from the pill as the logo came and written on the mark, and the owner once had a
    black mark on a dark page: a page that begins to load in Figma’s light mode, which a
    theme then turns dark (`syncMode`), kept the light mode’s black. Nothing is written
    on the mark now. A mock of the loader as read, with the token turned from one value
    to another after the mark was made, had the old code’s mark stay black and this one
    turn with the logo; read back live over four loads, the mark with no colour of its
    own and the logo’s in every frame. Not seen live: a load that begins light.
  - **It is written, taken back and written again** for as long as the file loads, his
    choice over resting as the website’s does: each line drawn in 0.75 s on the website’s
    curve, 0.17 s after the one before, whole for half a second, undrawn the same way, in
    a cycle of 3.6 s. One CSS animation a line (its moments were checked frozen, in a mock:
    a capture by the clock did not sample it reliably). Whole and still under Reduce Motion.
  - **The light at each line’s head**, which the owner asked for once it showed: the
    website’s (`glass-logo.tsx`), a dash 12% of the line that ends where the drawn line
    does, lit while the line moves and out over its last 0.2 s, on the way back too. The
    blur is the website’s own filter, built into the mark by `loadingMark` (a halo of 40
    twice under one of 14, in the mark’s 274, its alpha lifted 2.2 times), in the mark’s
    colour: light on a dark theme, a dark smudge on a light one. Seen frozen in a mock at
    eight times; not read back in Figma.
  - **The line is 2.25px**, a quarter over Figma’s 2px (19.27 of the 274), at his word.
  - Not seen: a light theme, FigJam, a prototype, Dev Mode, Slides, and the logo Figma
    shows where nothing is to move. No picture of Figma’s window is taken: how it looks is
    the owner’s to say.
- **Plugins.** A plugin is a folder of `plugins/` named by its id, with `plugin.json` (name,
  description, authors, options of type `boolean` or `select`) and any of `plugin.css` and
  `plugin.js`, for the pages, and `shell.css`, for the tab strip. `proxy/figmod-plugins.js` reads them, fresh on every use, and is the one place that
  says what a sound manifest is: the proxy leaves out a plugin with anything wrong, and
  `scripts/check-plugins.js` reports it. It is a file of its own because the proxy starts
  listening when it is loaded and cannot be required; the two land side by side in the app.
  - **A plugin’s id is for good once it is released** (21 December 2026). The settings
    file and a setup keep a plugin by its id, so a folder renamed is a new plugin to the
    app: off, with default options, and the old id left behind in the file. It happened
    once, before any release (`word-count` to `letter-count`), and a setup the owner had
    just exported was said to name a plugin this Figmod had not. What users see is `name`
    in the manifest, which changes freely. A list of former ids in the manifest was
    offered and turned down in favour of the rule. What the file still names and the app
    has not is passed over wherever a setup is concerned (`Setup.withKnownPlugins`): it
    is in no exported setup, in no count, and no difference between two readings. It is
    not deleted from the file by the app: were the plugins folder ever unreadable, that
    would be everyone’s plugin settings.
  - **Settings.** The folders on disk are what is gone through, and each id looked up in the
    file’s `plugins`, so nothing the file says is ever part of a path. The page is told every
    sound plugin, on or off, with every option (the manifest’s default unless the file has a
    value the manifest allows). `readSettings` runs each second for each tab, so it reads the
    manifests and never a stylesheet or a script.
  - **Stylesheets.** All of them go into every page, each in a `<style>` of its own
    (`figmod-plugin-<id>`), so one that is broken takes no other’s rules with it. Each
    rule is gated as the payload’s are, on `html[data-figmod-plugins~="<id>"]:not([data-figmod-off])`,
    and an option is `data-figmod-plugin-<id>-<option>` on `<html>` (`apply` in
    `figmod-apply.js`): there for a switch that is on, its value for a choice, gone while the
    plugin is off. An option’s id has no hyphen, so the name cannot be read two ways.
  - **Scripts.** Each is put after the payload’s in a `<script>` of its own, under the page’s
    nonce, as a function handed to `window.__figmodPlugin`, so that what is wrong with one
    stops that one alone, and so that nothing of a plugin runs while it is off: `figmod.js`
    calls the function the first time the plugin is turned on. It registers `start` and `stop`
    (`figmod.plugin`), which are called as the settings turn it on and off, and a changed
    option stops and starts it. A plugin’s script registers after `figmod.js` has run, so one
    that is on is started as it registers, not by the `sync*` calls at boot. The options it
    was started with are noted before `start` is called, so one that throws is not tried
    again each second. `figmod.observe` is a `MutationObserver` on the page, ended when the
    plugin stops. The registry is deleted at `DOMContentLoaded`, and answers each id once. A
    script is refused if it has `</script` or `<!--` in it or is not, by itself, a function’s
    body (compiled, never run): text that closed the function early would run in every page.
  - **Frame size search** (`frame-search`, 21 December 2026): a field over the sizes the
    right panel lists while the Frame tool is in hand, which the owner asked for, with
    what matches in the accent’s colour.
    - **Figma’s panel** (`FramePresetPanel`, read in its code and seen live): a heading
      (`[class*="frame_presets--panelTitleRowOuter--"]`, 40px) and after it a
      `[role="group"]` of nine groups, of which **one is open at a time**: which is a
      preference (`editorPreferences().expandedFramePresetType`). So Figma’s own rows
      cannot be filtered across groups, and the plugin lists what it finds itself.
    - **Every group’s sizes are in React’s records whether open or not**: each group’s
      element holds a list handed `framePresets` (objects with `name`, `i18nName()`,
      `width`, `height`) and `onSelectPreset`, the function a row’s click calls, which
      makes the frame (`createFrame`, in a user action named `select-frame-preset`).
      `presetGroups` in `figmod.js` finds what holds the groups from the heading’s
      record upward, by that shape. Seen live: 73 sizes in nine groups.
    - **`figmod.framePresets()`** hands a plugin the sizes as words and numbers, and
      **`figmod.chooseFramePreset(n)`** calls Figma’s function with Figma’s size: the
      list is found again at the call, and only while
      `navigator.userActivation.isActive`, so a plugin cannot have frames made by
      itself. The second thing of ours that leads to a write in a document, after
      export defaults, and by Figma’s code as that is.
    - **The plugin’s field and list are its own elements**, put after the heading; while
      something is typed Figma’s `[role="group"]`, the next element, is not displayed.
      A word is looked for in a name, and in a width and height only if it is three or
      more figures (“1920”, “402x874”): one figure was in nearly every size. Marked
      with `<mark>` elements built as nodes, never markup, in `--color-text-brand`. The
      arrows move a mark, Return chooses, Esc empties and then leaves.
    - Run in headless Chrome on a mock of the panel with the 73 real sizes: every
      search, the arrows, Return, Esc, a click, and markup typed. Rows are laid out
      where Figma’s are (32px, names 24px in, measured live).
    - **The field is Figma’s Find field, measured** in the left panel when the owner
      asked whether the heights matched (they did, 24px): a `<textarea>` in a box of
      `--color-bg-secondary` with 5px corners and no border, the magnifier in a 24px
      box in `--color-icon`, the text straight after it and 7px short of the end, and
      `outline: 1px solid` in the selection’s colour on focus. Ours had a smaller icon
      in a dimmer grey and a border for the focus.
    - The owner typed in it in Figma and it worked (21 December 2026): what is typed
      stays in the field. No key was sent by us.
  - **Present and Preview buttons** (`prototype-buttons`, 21 December 2026). At the head
    of the right panel Figma has one play button and a menu’s arrow
    (`prototype-view-flyout` in its code): the button runs `present-as-prototype` or
    `toggle-inline-preview`, whichever was last picked in the menu, and picking runs
    `set-prototype-view-present` or `-preview`. The owner wanted both up front, as a
    split button with no labels, and as a plugin, not a page of the app for one switch.
    - **Seen live**: the button is `button[data-onboarding-key="prototype-view-flyout"]`
      (its test id is the action it plays, so not that), 32px, and the arrow the
      `button[aria-haspopup="menu"]` after it, 16px, in a flex box with a 1px gap, 4px
      before Share. The plugin hides both and appends a pair of its own to the same
      box, 32px each: read back at 183px to 248px of the panel, ending where Figma’s
      did. Appended, not put among Figma’s: React leaves alone what it did not make.
    - **Its options**, added when the owner found two buttons and no menu too much its
      own way: `buttons`, one choice for which have a button and in which order
      (`present-preview`, `preview-present`, `present`, `preview`: one control, so
      neither-shown cannot be chosen, and the value is the views in order), and `menu`,
      off until asked for, which keeps Figma’s arrow after them. Ours are appended to
      the box and brought before the arrow with `order`. “Present only” with the menu
      kept is Figma’s own control with the button always Present. Every combination
      was laid out in headless Chrome on a mock of Figma’s box, with the real
      stylesheet and script: order, the round ends, and what each click asks for.
    - **A tooltip by an action’s name**: `data-tooltip-type="lookup"` with the action in
      `data-tooltip` is how Figma’s own button asks for one, and gives ours Figma’s
      words and the user’s shortcut for it.
    - **`figmod.show(view)`** is the guarded way to the dispatcher that was to come: a
      plugin names a view (`present`, `preview`), the host has the action for it
      (`VIEWS` in `figmod.js`) and runs it where `can` allows, and only with an editor
      up. An action is on that list for showing something and changing nothing in a
      file. No click was sent to try it: the owner pressed both and they worked (21
      December 2026). A fill at rest on the pair, to read as one split button, was
      tried at his word and he preferred none, as Figma’s own has none.
  - **What a plugin is not given** (20 December 2026): Figma’s action dispatcher.
    `figmaActions()` gives up for the page if it is asked before the editor is up, which a
    plugin’s `start` is, and it reaches every action, the ones that edit the document among
    them. It is to come, guarded, with the first plugin that needs it.
  - **The tab strip.** No plugin’s script runs there: the page has `window.__figmaShell`,
    which closes tabs and windows and opens files. A plugin has two narrow things. Its page
    script says something of its page’s tab, `figmod.tab({ group, image, text })`, and it has
    a stylesheet for the strip, `shell.css`, gated and checked as `plugin.css` is (`apply`
    runs in the strip too, so the plugins’ attributes are on its `<html>`).
    - **How a note travels.** `figmod.js` sends the running plugins’ notes with its request
      for the settings each second (`?page=<id>&path=<pathname>&tabs=<json>`), while there
      is one and once after, under an id made new with each load. The proxy hears it only
      from a figma.com origin and only for plugins that are on, checks each note
      (`plugins.note`: a group of a set form, a picture only by an `https` address on
      `s3-alpha.figma.com` in the characters those have, since it goes into a CSS `url()`,
      and one or two characters of text), keeps it by page under the file’s key, and forgets
      a page not heard from for 150 s. It was 5 s, and what a plugin showed went from every
      tab but the open one: a tab not showing is a hidden page, whose timers Chromium
      slows, to one a minute within a few minutes (measured with a recorder in two hidden
      tabs, 20 December 2026: gaps of 2 s, then 20 to 60 s, then 60 s). The owner’s team
      pictures had been going from background tabs unnoticed. A level on a hidden tab can
      so be a minute old. Each second it compares what the tabs are to show with
      what it last told, and tells the shells when it differs (`mark`, beside `theme`).
    - **In the strip**, `payload/figmod-shell.js` puts each plugin’s `shell.css` in a
      `<style>` of its own and marks the tabs. A tab is `[role="tab"]`; React’s record on it
      leads, within five steps up, to the tab as Figma’s main process describes it, whose
      `path` is `/file/<key>` whatever the page’s own address says (`/design/<key>/…`). The
      marks are `data-figmod-tab-<id>` (the group), `-image` with the picture in
      `--figmod-tab-<id>-image`, `-text`, and on `<html>` `data-figmod-tabs-<id>-mixed`
      while the marked tabs have more than one group. Nothing is put into React’s tree, and
      a `MutationObserver` marks again as React redraws. Home’s tab has no file and no mark.
    - Only with `FIGMOD_FIGMA` is there a pipe: under `scripts/dev.sh` none of it shows.
    - Seen live (20 December 2026, Figma 126.13.7): a file tab is a flex row with an 8px
      gap, Figma’s icon (`[class*="tab--icon--"]`, 24px, `aria-hidden`) then the name
      (`[class*="tab--tabTextContainer--"]`); a pinned tab is the icon alone, 39px; no rule
      of Figma’s uses the tab’s `::before`. The strip’s policy lets a picture come from
      anywhere (`img-src *`), which is why the proxy names the host.
  - **Team pictures in tabs** (`team-tabs`). A file’s page is handed the file at load,
    `window.INITIAL_OPTIONS.editing_file`, with `team` in it: `id`, `name`, `img_url`
    (`https://s3-alpha.figma.com/profile/…`). Nothing is fetched for it. A team with no
    picture is its initial; a file in no team is the group `drafts` with nothing drawn, so a
    draft beside a team’s file counts as two. `shell.css` draws the picture as the tab’s
    `::before`, 16px, first in the row, or in the icon’s place (`place`), and under `mixed`
    only while the strip is marked mixed. `mixed` is off until it is turned on: the owner
    had it on at first and changed it, for the pictures to show with one team’s files too. A pinned tab has the picture too: it is as wide as what is in it (39px, and 56px with the picture, measured). It was left out at first, as having no room, and the owner asked why it had none. In the icon’s place the picture is where the icon was, by measurement: the icon is a 24px box at 8px with `margin-right: -4px`, so the picture is 4px in with nothing after. With 2px each side it was off the middle of a pinned tab, whose row is never under 40px (`min-width` on the tab’s wrapper), and the owner saw the space left over. In a pinned tab that place is itself half a pixel off the middle (12px one side and 11px the other, in a row of 39px), which an icon’s outline hides and a square tile shows, and the owner saw that too: so there the picture has `margin: 0 auto` and is in the middle whatever the width, 11.5px each side, which is whole pixels on a 2x display (measured). Not
    seen: two real teams at once (a second was stood in for by a request to the proxy), a
    draft, and a file in an organisation.
  - **The checker** also asks what can be told from the text: the gate on every rule, no
    `@import`, `image-set()`, backslash or `url()` that is not `data:`, no at-rule but
    `@media`, `@supports` and `@keyframes`, and no name in a script that sends or fetches. It
    catches a slip, not intent. Review of the source is the control.
  - **Layer indent guides** (`layer-guides`). The Layers panel is a virtualized grid
    (`[role="treegrid"][data-testid="objects-panel"]`) of flat `[role="row"]` siblings in the
    order shown, 32px each, with `aria-level` from 0, and Figma writes a row’s indent in its
    inline style (`--internal_only_do_not_use_fpl-indent-width`, 24px a level), which its own
    stylesheet reads. Seen live, 20 December 2026 (Chromium 156). The lines are a `::after` on
    the row across that width, at each ancestor’s chevron (measured: 20 + 24 × level from the
    row’s left). A row always has an opaque fill of its own at `z-index: -1`, so the
    pseudo-element is at that depth and after it. The colour is `--color-bordertranslucentstrong`,
    Figma’s own for a mask’s arrow there: `--color-border` was too faint on a hovered row.
    - **Where a line ends** is the owner’s, after four tries: it begins at the head of the
      first row under its layer, close under the chevron (begun 4px down, to match the fill,
      it read as detached), and ends 4px short of the foot of the last, where the hover and
      selected fills end. Which lines end in a row is told by the next row’s level
      (`:has(+ [aria-level="n"])`, written out for 16 levels), and the row’s lines are
      pictures side by side: those that go on, those that end, the last. Shortening the lines
      on selected rows alone was tried first and left them standing out under a hovered row.
    - **Tree** (`style`): a branch to each row and the last line ending at it as a corner.
      The lines reach what they join, which the owner asked for after the first branches
      stopped 9px out: the pseudo-element is 24px wider than the indent there, a branch runs
      to 3px short of the chevron (17px) or, where a layer has none (`:not([aria-expanded])`),
      through the chevron’s place to the icon (29px), and an open layer
      (`[aria-expanded="true"]`) has the first 8px of its own line in its own row, under its
      chevron. A layer at level 0 has no branch. Tree is the style a plugin starts with, by the owner’s choice once the branches reached, and what its picture shows. A
      line still runs beside everything in a layer: CSS sees the next row, not whether a
      layer further up is the last of its own, and the rows out of view are not in the page.
    - **On hover** is asked of `[data-fpl-scroll-y]`, the panel’s scroller: the grid is only
      as tall as its rows.
  - **Hidden and locked layers** (`layer-states`, 20 December 2026), a stylesheet alone. A
    row’s lock holds the icon `[data-testid="locked-icon"]` while its layer is locked and
    its eye `[data-testid="hidden-icon"]` while it is hidden, pointer over it or not (seen
    live); a layer that is only inside one has a dot with no test id, and is not marked. The
    icon is given Figma’s `--color-icon-warning` (#f7d15f) or `--color-icon-danger`
    (#fca397) through `--fpl-icon-color`. **The row’s tint is the row’s own tokens**, not
    anything drawn: a row’s fill and the plate behind its icon are painted in `--color-bg`,
    `--color-bg-hover`, and selected in `--color-bg-selected` or
    `--color-bg-selected-secondary` (through a hashed variable Figma’s rules set from them),
    so the plugin gives the row those four as `color-mix()` of the panel’s colour and the
    icon’s: 14% of it at rest and under the pointer, 24% and 32% selected. The panel’s
    colours are kept in variables on the panel, since a token cannot be mixed from itself.
    The selected ones were added when the owner saw the accent take a marked row over: read
    back live, the fills went from #32394d and #394360 to reds. Nothing is put on the row,
    so the indent guides’ `::after` is left alone, and nothing reaches the canvas, whose
    colours Figma takes from `<body>`.
    - **The lock at rest is where the eye would be.** Figma has the end of a row as two
      boxes in a sticky grid (seen live): one for the row under the pointer, with a
      gridcell for the lock and one for the eye, `display: none` at rest, and one for the
      row at rest, with what is set alone. So a locked layer at rest had its lock a place
      short of the edge and a gap after it, which the owner found odd. The lock in the box
      at rest (the one with no eye in it) is moved the eye’s 24px over, and since the two
      boxes are swapped, not changed, each lock is brought to its place by a keyframe
      animation as its box comes to be shown, and the eye fades in. A layer that is hidden
      too has its eye at rest and its lock stays. A row comes into the page out of sight
      (the grid makes 20 beyond the view), so the animation of a row arriving is not seen.
  - **Full layer names** (`layer-names`). Figma does not shorten a long name: the panel
    scrolls sideways and the name runs under its edge, and Figma has no tooltip of its own
    there (seen live). A name is the element whose test id ends `-layers-panel-row`, which is
    `display: contents`, so its first child’s box is compared with the scroller’s
    (`[data-fpl-scroll-x]`) when the pointer comes over it, and the tooltip is a `title`. A
    title that is not the plugin’s is left alone.
  - **A plugin’s picture** (`plugins/<id>/preview.png`) is what its card in the app shows.
    Contributors are not asked for one: it is made when a plugin is merged, so that every
    card is drawn alike, and a plugin without one shows a plain mark. It is rendered by
    `scripts/plugin-preview.sh <id>` (Chrome with no window) from `assets/plugins/<id>.html`,
    which builds on `assets/plugins/preview.css`: Figma’s dark tokens under Figma’s own
    names, and the Layers panel’s rows marked up as Figma’s are. What a picture is to be:
    - **960 × 540, a PNG**: a page of 480 × 270 at 2x, 16:9, which is a card’s picture area.
      The checker refuses any other size.
    - **One piece of Figma’s interface, with the plugin on**, at its default options: the
      panel or the part of the canvas the plugin changes, and nothing round it. No window,
      no app chrome, no pointer.
    - **At Figma’s own sizes, shown at one and a half times them** (`zoom: 1.5` on the
      page’s body), so that it reads on a small card. Rows are 32px, an indent 24px, text
      11px, as measured.
    - **Stock Figma in dark mode**: the Default theme and Figma’s own blue, not a Figmod
      theme or accent. A picture is of the plugin, not of the settings it was taken under.
    - **A stylesheet plugin’s picture links the plugin’s real `plugin.css`**, with the gate
      and the options as attributes on `<html>`, so the picture cannot drift from what the
      plugin draws. A script plugin’s effect is drawn by hand (a tooltip, a mark).
    - **No words about the plugin**: no caption, no arrows, no labels. The card has its name
      and what it does. The only text is what Figma would show there.
    - **What the plugin changes is near the middle**, and one row is hovered or selected
      only where the plugin looks different on it.
    - **Made-up layers** with plain names (Home, Card, Cover, Title): nothing from a real
      file or a real person.
    - **Figma’s own icons, never ones drawn for the picture.** They are taken from Figma’s
      code as paths: the tab strip’s from `desktop_shell.js` in the app’s archive (the Home
      tab’s, a design file’s), the editor’s from its page. The owner turned down a pen drawn
      by hand in a tab (20 December 2026). The Layers panel’s (frame, image, text and the
      two chevrons, 16px, in `--color-icon-tertiary`) were read from the live panel.
    - **A team’s picture is a mark anyone knows**: Google’s G on white and Netflix’s N on
      black, from Wikimedia Commons (`File:Google Favicon 2025.svg`,
      `File:Netflix 2015 N logo.svg`), which the owner asked for in place of a made-up dot
      and a made-up initial.
    - The page runs off the foot of the picture, as a panel does, under a fade to the
      colour of what is drawn (`--color-bg` for a panel), which `preview.css` lays over the
      last quarter. A picture of something on another ground sets that colour for itself.
      Nothing is cut at the sides that matters.
  - **What is selected** (`figmod.selectedText`, 20 December 2026). Figma’s interface reads
    the scene through `getActiveTSSceneGraph()`, which one of its modules exports under that
    name (module `313302` on that day: `n.d(t,{M3:…,getActiveTSSceneGraph:…,qo:…})`). It is
    on `window` only for Figma’s staff (`internal_only_debug_tools`), so `figmaScene` finds
    the module by that text in the loader’s table. The loader has no table of what has run
    (`load.c` is undefined, seen live), so the module is asked of the loader, which only
    hands back what Figma’s interface ran long before; and only once the engine is up,
    because `figmaModules()` gives up for the page if asked before the bundler is there.
    Two modules have the text, and the one without the export is passed over.
    - `getActiveTSSceneGraph().getDirectlySelectedNodes()` are the layers selected, and of a
      layer four getters are read, as Figma reads them: `visible`, `type` (`"TEXT"`),
      `childrenNodes` and `characters`. **The same objects have setters beside the getters**
      (`set characters`, `set visible`, `set directlySelectedNodes`): nothing is assigned,
      and no layer object leaves the function. A plugin gets strings.
    - `getCurrentPage().getSelectedTextRange()` is `{ textNodeId, start, end }` while a text
      layer is edited, and with `end > start` the text given is that part of the layer. The
      owner asked for it on first trying the plugin: it had counted the whole layer.
    - 2,000 layers at most are gone through, breadth first, and a hidden layer is passed
      over with what is in it.
  - **Letter count** (`letter-count`; it was `word-count` until the owner renamed it, before
    any release had it) asks twice a second, counts with `Intl.Segmenter` (words
    as the text’s language has them, a character as a grapheme, line ends left out) and
    says so on an element of its own on `<body>`. With `reading` on it adds how long the words take to read, at 238 words a minute (the measured pace of silent reading in English): in seconds under a minute, in minutes from there. It is placed by the script, 8px from
    `[data-testid="design-toolbelt-wrapper"]` on the canvas’s side and in its middle, past
    `[data-secondary-toolbelt]` where that shows, and at the foot of `#fullscreen-root > .view`
    beside a toolbar that stands (`#fullscreen-root` itself has no height). Not by a CSS
    anchor: `figmod.css` names that element’s anchor for the toolbar, and a second
    `anchor-name` would replace the first. Seen live: at the foot, at the top, down the
    left, and over the message’s card. It comes, goes and changes by the stylesheet’s
    transitions (the owner found it abrupt): it stays on the page while the plugin runs and
    is marked `data-shown`, its width is written out from its words’ width so that it can
    ease, and where it is and how wide are set before it is marked, so it comes in in place.
    - **It gives way to what Figma puts in its place.** Over the toolbar is where Figma
      shows its short messages (`[data-testid="visual-bell-root"]`), a tool’s menu, the
      Actions panel and tooltips, and the count sat over “Copied as PNG” until the owner
      saw it: placement had been tried against the toolbar’s positions and never against
      those. They are told all at once, not listed: left alone, what is under the count’s
      place is the engine’s `<canvas>` (watched live through a message, three kinds of menu,
      the Actions panel and the bar of selection tools, each of which was on top there), so
      `document.elementFromPoint` at three points of it must give a canvas or the count is
      not shown. The count is out of that question, the pointer going through it. It is
      asked again as the page changes (`figmod.observe`, once a frame), not at the half
      second. A mode that laid something over all of the canvas would keep it hidden.
    - **Past the bars Figma leaves on the toolbar**, and still shown, which the owner asked
      for: `[data-secondary-toolbelt]` and `[data-testid="quick-actions-v2"]` while that is
      a bar (“Missing 5 layer names”, 40px). The same element is the Actions panel once
      opened (354px), told by its height, over 100px, and given way to. In a regular expression of a plugin a line or
    paragraph separator is written by its class (`\p{Zl}`), never as an escape that a tool
    may turn into the character itself, which ends the line and the expression with it.
  - **Show keys** (`show-keys`, 20 December 2026), a script and a stylesheet with nothing of
    the host’s. A capture `keydown` and `mousedown` on `window`, and the keys as `<kbd>`s in
    an element of its own on `<body>`, shown for 1.5 s.
    - **Typing is told from shortcuts by where the focus is**, watched live while the owner
      did each: with nothing typed the editor keeps the focus in a hidden field of its own,
      `input.focus-target` (1px wide); while a text layer is edited it is in
      `div.focus-target[contenteditable]`; a panel’s field is an ordinary `<input>`. So a
      key without ⌘, ⌥ or ⌃ is shown only while the focus is in that hidden input, and what
      is typed never is. `focus-target` is a plain class name, not a hashed one. With `every` on, which it is not until asked, what is typed is shown too.
    - A key is named by `event.code`, so ⌥D is D and not the sign it types: right on a US
      layout, and on another it is the US letter of that place.
    - A right or middle click always, a left click with a key held (“⇧ Click”), which turns
      to “Drag” once it has travelled 4px; every click or none by `clicks`.
    - `position` is a corner of the window (16px in; the default is its bottom left, the
      owner’s choice) or of the canvas (from `#left-panel-container` and
      `[data-testid="properties-panel"]`, 32px in to clear the rulers), and past the toolbar
      where that lies across the corner. The page’s top is under the tab strip, which is
      another page.
    - What Figma’s main process takes before a page (⌘W, ⌘T, ⌘ and a digit, see below) is
      never seen, so never shown. It shows the keys pressed, not the action: a shortcut
      changed in Figmod shows as pressed. No key or click is sent by us to try it, which
      would be input into Figma: the owner tried it.
  - **Memory meter** (`memory-meter`, 20 December 2026): how full a file’s memory is, on
    its tab. `plugin.js` asks every 5 s and says a level of its tab; `shell.css` draws it.
    - **The number is the one Figma’s own warning is worked out from**, read in its code
      (module `479890` on that day): used over limit as a percentage, polled every 5 s, its
      panel’s “limit” mark and its warning at 90. `figmod.memory()` gives the pair,
      `{ used, limit }`, from three readers of the engine’s `CorePerfInfo`, which is in the
      object handed to `tsapi_init` (`bindings`): `getTotalUsedHeapMemory()` and
      `getFileLoadPeakMemoryDeltaBytes()`, added, over `getHeapMemoryLimit()`. Each is
      `return _CorePerfInfo_…() >>> 0` in the engine’s glue. **The same object has
      writers** (`setHeapMemoryMode`, `resetLocalMax`, `resetFileLoadPeakMemory`,
      `captureFileLoadPeakMemory`, `resetAllocCountsAndTotal`): none is called. Seen live:
      46 MB of 2,147,483,648, which is 2%.
    - **Not the tab strip’s own figure.** A tab as Figma’s main process describes it has
      `memory`, megabytes of the page’s process, which Figma shows in a tab’s hover preview
      (“Memory usage: 512MB”). The page reports it only under Figma’s feature gate
      `desktop_tab_hover_memory_info` (`pollProcessMemory`, once a minute), so it is 0 for
      most, and megabytes have no limit to be a share of. I had told the owner the data
      was already in the strip, and it was not.
    - **A note’s level.** `figmod.tab({ group, level })`: a whole number from 0 to 100,
      checked in `plugins.note`, put on the tab as `data-figmod-tab-<id>-level` and
      `--figmod-tab-<id>-level`. The group is the state, named for Figma’s colour that
      says it: `success`, `warning` from 60, `danger` from 90. The colours are
      `--color-icon-success`, `-warning` and `-danger` (#7cd797, #f7d15f, #fca397 in the
      strip’s dark mode, read live), which the owner asked for in place of the accent.
      Figma’s `--color-bg-*` of the same names were tried on a mock strip: a stronger red
      (#e03e1a), but a green (#198f51) too dull at 2px on a dark tab.
    - **A tab’s anatomy**, from `desktop_shell.js` and seen live: the wrapper
      (`.file_tab--fileTab`, with `tab--pinnedTab--…`, `tab--nestedTab--…` for a tab in a
      group or one of a split pair) is `position: relative`, 38px high, 40px wide at
      least; in it the `<button role="tab">` with `aria-selected`, which fills it and has
      `padding: 0 8px`; in that the icon, a `<div>` of 24px, and, unless the tab is
      pinned, the row the name is in (`[class*="tab--tabTextContainer--"]`, a flex row
      with Figma’s mask over its end). The button to close it is in an overlay beside the
      button, over the tab’s right end. No rule of Figma’s draws with the tab’s `::after`
      or with either pseudo-element of the name’s row.
    - **The bar** is the tab’s `::after`, placed in the wrapper: its foot, from edge to
      edge, 3px, the owner’s idea. It was first a bar of 2px afloat under the tab’s
      content, 4px from the foot, and under a pinned tab’s icon, with the icon moved up
      3px so that the two sat in the middle together: the owner asked for that and then
      for the docked bar in its place, which needs neither. The fill is a background as
      wide as the level and 2px at least: at 2% of a pinned tab it was half a pixel.
    - **The dial** (`style`), which the owner asked for as a second style, is in the
      place of the tab’s icon, in the icon’s own box (a `<div>` of 24px, `display: flex`,
      `position: relative`, `overflow: hidden`, with one `<span>` in it, seen live): the
      ring is the box’s `::before`, 18px: the owner found 20px large beside a team’s picture
      of 16px, then 16px small, and asked for between the two (a conic gradient cut to a ring by a mask), and
      the number its `::after`. One box cannot be both: a mask that cuts the ring cuts the
      number. The number comes from a CSS counter set from the level’s variable, since
      `attr()` reads only the element the pseudo-element is of, and the mark is on the
      tab. It is in the tab’s colour for its name, set outright: the icon’s own colour is
      the accent on the open tab. A pinned tab has it too: it kept the bar at first, from when the dial
      was beside a name, and the owner asked why. A tab with no icon showing keeps the
      bar: one whose icon Figma has folded away in a full strip
      (`file_tab--fileIconCollapsed--…`) and a pinned tab in a call, which has no icon
      (neither seen).
    - **Why not beside the name**, where it was first, pushing the name along: **Figma
      holds every tab’s width while the pointer is over the strip** (`freezeItemWidths:
      isTabBarHovered` on its sortable, which writes each item’s width inline and lets go
      100 ms after the pointer leaves), as a browser does so that tabs do not move under
      the pointer. A dial that took 26px of its own was drawn in a tab held at its old
      width, and the tab grew only on the pointer leaving, which the owner saw and asked
      about. A tab that changes width with being opened also moves every tab between the
      old one and the new on each change. So the rule: **what a plugin draws on a tab
      takes no room**. Offered beside it and turned down: the room kept spare on every
      tab (26px of nothing after each name), Figma’s hold overridden, and a dial on every
      tab. Read back live, team pictures on and off and in either place: every tab the
      same width under the bar and under the dial (57, 265 and 182.4px; 40, 245 and 182.4).
    - **With team pictures in the icon’s place** the icon’s box is not displayed. The dial
      takes the picture’s place there: on its tab the box is displayed again
      (`!important`, over that plugin’s rule), which is as wide as the picture and its
      margin were, and the picture is not drawn. This stylesheet names the other plugin’s
      option for it (`data-figmod-plugin-team-tabs-place="replace"`), the one place a
      plugin knows of another.
    - **On the tab that is open** (`[aria-selected="true"]`), and on every marked tab
      under `all`, which is off until asked for: the owner’s choice. The meter comes in as
      its tab becomes the open one, which the owner asked for. The bar rises from under
      the tab’s foot and goes back down, and the dial and the icon change places, each
      from and to nothing at its middle. What draws them is on every marked tab, out of
      sight where the meter is not shown, so that it goes as it came, by transitions; a
      keyframe animation is only for one first drawn already shown, which a transition
      has nothing to come from. The bar under the foot is also cut off there
      (`clip-path`, moved in step with it): the strip’s page is taller than the strip
      while the pointer is over it, for Figma’s previews, so nothing ends at the foot.
  - **Export defaults** (`export-defaults`, 21 December 2026): the format the Export
    section’s “+” adds, by what is selected, where Figma adds PNG. **The one place
    Figmod changes what is written to a document**, on the user’s own click, with the
    format they chose, and by Figma’s code.
    - **Figma’s Export panel** (its chunk read; the instance seen live under
      `[data-testid="fullscreen-export-panel"]`, five records up) is a class whose
      instance has `addProperty(event)`, which “+” and a click on the empty section’s
      heading run, and `addExportOfType(format)`. Both build the default with the
      module’s `tR` (PNG at 1x, or the next scale up); the second then turns it into
      the format by `t6`, the function a change of a row’s format runs (for SVG: 1x,
      `svgIDMode: "IF_NEEDED"`, `svgOutlineText: true`), and writes once. Figma has it
      for a menu behind `showEntrypointMenusInPropertyLists`. It takes `"PNG"`,
      `"JPEG"`, `"SVG"`, `"PDF"`.
    - **The host wraps the instance’s `addProperty`** (`hookExports` in `figmod.js`) and
      calls `forceUpdate()` once, since what is drawn was handed the method as it was
      (seen live: the wrapped one reaches the list’s components after it). The wrapper
      calls `addExportOfType(format)` and then `props.onAddClick`, as Figma’s does after
      adding, or Figma’s own `addProperty` untouched: for PNG, nothing selected, a
      PDF-only panel, Motion’s timeline open, a layer of no listed kind, and layers
      whose formats differ. It stays on an instance and is Figma’s own again whenever no
      plugin has defaults set. Not carried over: Figma’s count of the click for its own
      analytics, which is in a function of the module.
    - **A layer’s kind** is read from the scene (`figmaScene`, getters `type` and
      `fills`): `TEXT`; an image, any other layer with an `IMAGE` fill, which is
      Figma’s own test in the same code; a vector (`VECTOR`, `BOOLEAN_OPERATION`,
      `LINE`, `ELLIPSE`, `STAR`, `REGULAR_POLYGON`, `RECTANGLE`, `ROUNDED_RECTANGLE`);
      a frame (`FRAME`, `GROUP`, `SYMBOL` for a component, `INSTANCE`, `SECTION`).
    - **`figmod.exportDefaults({ vector, frame, image, text })`** is all a plugin has:
      four kinds, each `{ format, size }`, the format `png`, `jpg`, `svg` or `pdf`,
      checked by the host. The plugin is its options handed over.
    - **A size**, which the owner asked for next, as text, “1920w” among his examples.
      Figma’s default is 1x and a row’s size is changed by a function of the module, so
      this is the one part that is ours: the export `addExportOfType` builds is held
      back, by standing in for the instance’s `onExportChange` while it runs (the
      method looks it up on the instance as it calls it), given `constraint` and
      `suffix`, and handed to the real one. One write. The text is read as Figma’s row
      reads one typed (its formatter’s `parse`: `w` a width, `h` a height, a scale
      otherwise, to 1024x and 32768px) and the suffix is what Figma’s own defaults have
      for their scale (`@2x`, `@3x`, `@4x`). PNG and JPG only: `t6` has SVG and PDF at
      1x. With a size set every “+” adds that size, where Figma’s goes 1x, 2x, 3x. Where
      Figma writes by another path (layers whose exports differ, in Motion) nothing is
      held and no size is given. The owner tried it with a size set and it worked (21
      December 2026); he took the one size field showing for a single setting at first,
      the other kinds being SVG and so having none.
    - Tried outside Figma with a stand-in panel, every case. **Nothing was clicked in
      Figma by us.** The owner tried it in a scratch file (21 December 2026): SVG on a
      vector, a frame and a text layer, one step to undo, PNG on an image and on a text
      layer and an image together, and a second SVG row on a second click.
  - **Options that are text, and options shown on a condition** (21 December 2026), both
    for export sizes. `"type": "text"`: up to 32 characters (`TEXT_LENGTH`), nothing in
    it that is not for showing, a default that can be empty, a `placeholder`. On
    `<html>` it is its value, and not there while empty (`apply`). `"when": { "option",
    "is": […] }` on any option: the app offers it only while that choice, earlier in
    the list, is one of those values (`isOffered` in `PluginsView`); the proxy keeps the
    value either way. In the app a string is one case (`PluginValue.string`), a
    choice’s value or a text, since `settings.json` cannot tell them apart.
  - **Striped variables** (`variable-stripes`, 21 December 2026), a stylesheet, from a
    request on Figma’s forum. The Variables window’s list is a `<table>` in
    `[data-testid="variables-modal-table"]` (seen live): a heading row
    (`variables-modal-header`, sticky) and a `<tr>` a variable, 40px, with its place in
    the list on it (`data-index`, from 0). A row is told odd by the last figure of that
    number, not by `:nth-child`, since the index is there for rows that are not all in the
    page.
    - **A row’s cells are not all its children.** The name is a `<th>` (sticky), the
      cells that fill the row out are `<td>`s, and each value is a `<td>` inside a `<div>`
      of its own. Every `<th>` and `<td>` has an opaque fill, so the shade goes on the
      cells wherever in the row they are (`tr… :is(th, td)`). It was first on the row’s
      children, and showed on the name and the row’s end alone, twice, before the cells
      were read with the window open: the owner sent a screenshot each time.
    - The shade is a `background-image` of one colour, 4% of `--color-text`, over the
      cell’s own fill, which Figma changes for a hovered and a selected row.
    - **A field in a cell** (a colour’s opacity, a `<label>` with
      `scrubbable_control--containerBordered`) is filled with `--color-bg-secondary`
      (#383838), nearly a shaded row’s colour, and the owner found it faint there. In a
      shaded cell the token is 4% lighter too, mixed from a copy kept on the table. Read
      back live: #404040 in a shaded row, #383838 in a plain one.
    - Not looked at: a group’s heading row, a row being renamed, Figma’s light mode.
  - **No tooltips in the right panel** (`quiet-panel`, 21 December 2026), a script, from
    a request on Figma’s forum.
    - **How Figma shows a tooltip**, read in its code (`figma_app`, the functions round
      `data-dropdown-tooltip`): listeners for `mouseover`, `mousemove`, `focusin` and
      more, in the capture phase, go up from the event’s target to the first element
      that asks for one (`data-tooltip`, or `data-dropdown-tooltip` beside an open
      menu) and read the rest from attributes on that element. One of them is
      `data-tooltip-ignore-mouse`: with it Figma stops there and does nothing, for the
      pointer and for the focus (unless `data-tooltip-show-on-focus` is there too).
      Its own controls have it here and there. An attribute on an ancestor cannot do
      it: the nearest element that asks wins.
    - **The plugin gives that attribute** to every element that asks for a tooltip
      between the event’s target and `[data-testid="properties-panel"]`, on `mouseover`
      and `focusin`, listening on `window` in the capture phase, so before the page’s
      own listeners. What it gave is marked (`data-figmod-quiet-panel`) and taken back
      when the plugin stops; an element that had the attribute from Figma is left.
      React leaves an attribute it did not write. Were Figma to hear of an event
      first, it would cancel the tooltip it had begun on the next `mousemove` (a
      pending one is cancelled by any) and find the mark then.
    - **It was first one rule**, `display: none` on Figma’s tooltip while the pointer
      was in the panel. The tooltip is one element for the page
      (`[data-is-the-tooltip="true"]`, an arrow and a plate, in
      `.web_stacking--nonStaticLayer`, with nothing on it to say whose it is), and
      Figma still made it: measured it while it had no size, so laid it out squeezed,
      and kept it up for its 300 ms after the pointer was gone from the panel, where
      the rule no longer held. The owner saw it flash, broken, on leaving the panel
      quickly, and sent a picture.
    - Run on a mock with Figma’s walk written out beside it: none for the pointer or
      the focus in the panel, the toolbar’s as before, an element of Figma’s own with
      the attribute untouched, everything back on stopping. Not seen in Figma by us:
      no pointer is sent.
  - **Selection fonts** (`selection-fonts`, 21 December 2026), from Figma’s forum: the
    fonts of what is selected, as a section of the Design panel, which the owner chose
    over a pill by the toolbar, each with a button that selects the layers that have it.
    - **`figmod.selectedFonts()`** is `{ fonts: [{ family, layers, styles: [{ style,
      weight, layers }] }], more }`, gone through as `selectedText` goes (visible text
      layers, 2,000 at most, the highlighted part of a layer being edited): a family
      once, with how many layers have it and each style of it that is used, lightest
      first and an upright one before a slanted one of its weight. Of a text layer it
      reads `fontNameOrMixed` and `fontWeightOrMixed`, `{ family, style }` and a number
      for text in one font, and for text in several calls
      `getStyledTextSegments(['fontName', 'fontWeight'])`, with a start and an end for a
      highlighted part: a reader, read in Figma’s code (the engine’s
      `_SceneNodeCpp_getStyledTextSegments`, handed the names to read), which Figma’s
      own accessibility code calls the same way. `set fontName` is beside the getter and
      nothing is assigned. Seen live: one family for a layer, three for a frame of
      layers. A layer with two fonts in it was not among what the owner selected.
    - **`figmod.selectFont(family, style)`**, which the owner asked for: Figma selects,
      of those layers, the ones with a font of the family, or with the style of it
      where one is named. The layers are found again at the call, by the names, only
      while `navigator.userActivation.isActive`. Figma’s button for a colour
      (`selection-paint-select-same`) calls `selectOnlySamePaint` of the engine, which
      is for paints alone, so the selection is made as Figma’s own code makes one from
      a click (its click on a code layer, read in its code):
      `l7.user('click-to-select-code-layer', () => { Egt.replaceSelection([id], true);
      glU.commit() })`. `Egt` is the binding `SceneGraphHelpers` and `glU` is
      `Fullscreen`, both in `bindings`; `l7` is Figma’s wrapper for an edit, which
      opens one of the user’s in the engine under a name (`EditScopeBindings`, the
      name a free string: Figma has 483 of them), runs the function and closes it.
      `figmaEdits` finds it through the module loader, in the module with
      `editScopeCloseListener` in its text, by its shape: a function with `user` and
      `autosave` (the export beside it, which only wraps, has no `autosave`). Ours is
      named `select-layers-by-font`. The third thing of ours that acts on a file at the
      user’s click, after export defaults and frame sizes, and the one that changes
      what is selected and nothing in a layer. **Not clicked by us**: the owner
      selected by family and by weight and both worked (21 December 2026).
    - **The commit is what makes it a step to undo.** It was first `replaceSelection`
      alone, as some of Figma’s own “Select” buttons have it (its image tools’ error
      view), and the owner found that ⌘Z after it went back not to what was selected
      before the click but to what was selected before that: with nothing committed,
      undoing took the uncommitted selection and the last step together. Where the
      wrapper is not found the selection is still made, without it.
    - **A selection of one family is listed by style**, the owner’s idea, since Figma
      has no way to select by weight: a row a style, with the button selecting the
      layers of that style. So a click on a family’s button leaves that family alone
      and its weights are then the rows. The family is still said, before the style,
      in the second grey, and the style is in the colour of text (`data-styles` on the
      section): what tells the rows apart is what is bright, in either listing. That
      was my choice of how to say both; the owner asked for the weights to be listed.
    - The host’s functions were run cut out of `figmod.js` on a stand-in scene: the
      counts, the order of styles, a layer of two fonts, a highlighted part, a hidden
      layer and a hidden frame passed over, selecting a family and a style, each as an edit of the
      user’s with a commit in it, nothing selected without the user’s press, families named `__proto__` and `constructor`
      (the tallies are objects with no prototype), and more layers than are read.
      `figmaEdits` was run against Figma’s own module, cut from the saved bundle, with
      a stand-in for the engine: found, and `user` opened and closed an edit round the
      function.
    - **The Design panel** is `[class*="properties_panel--propertiesPanel"]`, a flex
      column whose children are `display: contents` wrappers, a section each, in order
      (seen live): Position, Layout, Appearance, Fill, Stroke, Effects, Selection colors
      (`selection-paints-panel`), Layout guide (`grids-panel`), Export
      (`fullscreen-export-panel`). A section is a block with `padding-bottom: 12px` and
      a line at its foot, its heading row 40px (an `<h2>`, 11px at 550, 16px in) and its
      rows 32px (`padding: 0 8px 0 16px`).
    - **Ours is put before the first of Layout guide and Export**, which is after
      Selection colors when that is there, and a text layer alone has no Selection
      colors (read back: between Effects and Export). Placed again as the page changes
      (`figmod.observe`, once a frame) and at the half second.
    - **A row is a row of Selection colors**, read from the live panel and from
      Figma’s rules: a grid of `230px 8px 24px 4px 24px` in `padding: 0 8px 0 16px`,
      the field and two places for buttons (`icon1`, `icon2`). The field is Figma’s
      for a colour (`[data-testid^="paint-panel-color-value"]`): 230px by 24px,
      `--color-bg-secondary` with a border of the same and 5px corners, its words 8px
      in. The button is in the second place, where Figma’s that selects by a colour is
      (`selection-paint-select-same`), with that button’s mark (rings, Figma’s module
      `591191`) and as Figma’s icon button is: 24px, `--color-bg-transparent-hover`
      under the pointer, `-pressed` while pressed. Figma holds its buttons in
      `.paint_panels--iconVisibleOnHover`, `display: none` until the row’s `:hover` or
      `:focus-within`, and ours is shown the same way. Its tooltip is Figma’s, by
      `data-tooltip`, in the words Figma has for a colour: “Select 3 using this font”.
    - **The field is 262px, not Figma’s 230px**: the grid is `262px 4px 24px`. With
      the field at 230px the first place for a button stood empty beside it, and the
      owner called the space awkward and pointed at Figma’s Appearance row, whose
      fields run to 4px short of its one button.
    - **How it came to that**, in the owner’s words each time: first plain text; then
      “a split input like this”, the colour’s field in two parts, with the button as
      the second part, always shown, and a crosshair asked for in place of the rings;
      then, with Selection colors beside it, “we should have copied that”: the button
      outside the field, on hover, and the rings again. The field in two parts had a
      line before its second part (`::before`, 1px by 22px in `--color-bg`, and
      `--color-border` under the pointer, as the border is), which a field with one
      part has not; and a field nothing can be typed in has no border under the
      pointer. Figma’s first place holds a button that changes the colour for all the
      layers (styles and variables); the owner thought of the same for a font and
      called it too much.
    - **A style or a variable in Selection colors is not a field** but a button with
      an outline (`style_title--ui3SelectionStyleItemTitle`: `outline: 1px solid
      var(--color-border)`, 24px, `--color-bg-hover` under the pointer). Noted for
      text styles, which the owner wondered about listing (a layer’s is in its runs as
      `textStyleId`, and `getStyleNodeByRef` gives its name: both read in Figma’s
      code, neither called). Not built: not decided.
    - **Every font is listed, and with `scroll` on ten rows at most**, the rest
      scrolling (`max-height: 320px`). The owner asked for a height and a scroll, found
      five rows too few, and then had it an option that is off. On, there is a
      fade over the last while there is more below and none at the end. The fade is the
      list’s `::after`, sticky at its foot, with `opacity: 0` and an animation on the
      list’s own scroll timeline (`scroll(nearest block)`, the last 32px of the range):
      a list that fits has no timeline running and so no fade. Not a mask, which would
      want a registered property, and a plugin’s stylesheet may not have `@property`.
      Rendered in headless Chrome at the top, part of the way and the end: a scroll
      timeline is sampled with a frame, so reading the opacity from a script with no
      frame drawn gave 0 everywhere. No wheel was sent in Figma.
    - Run on a mock of the panel with the real stylesheet and script: the place, the
      sizes, a click on two rows, nine fonts, a family too long for its field, more
      layers than are read, nothing selected, the plugin stopped.
  - **Favorite fonts** (`favorite-fonts`, 21 December 2026), the most asked for on
    Figma’s forum: a star on a font in the picker, and the starred fonts as a list.
    - **Figma’s font picker**, read in its code (`eC` in the saved bundle) and measured
      live: `[data-testid="font-picker-wrapper-div"]`, 240px wide, a flex column of a
      search row (`font_picker--fontPickerSearchRow`, 32px and a line: a field of 224px
      by 24px in `--color-bg-secondary`, with a 24px icon, the input
      `font-picker-search-input` and a button that empties it), the row of its filter
      menu (`font_picker--fontPickerFontSetRow`, 40px), and the list in a scroller
      (`font-list-div`, rows of 28px, `button[data-family-name]`, absolutely placed).
      **The list has only the rows in view** and uses each again for another font, so
      nothing is put on a row. Figma’s own scroll bar is the list’s last 10px.
    - **A star is the row’s `::after`** and the fade behind it its `::before`, both
      drawn by the stylesheet: on `:hover`, and for a favorite by a rule the script
      writes for its name (`[data-family-name="…"]`, the name escaped as a CSS string)
      in a `<style>` of its own. A click in the row’s last 34px is the star’s, taken on
      `window` in the capture phase and stopped, so that it does not choose the font.
      The font’s name is in a holder Figma lifts (`z-index: 2`, a flex item), so the
      fade and the star are at 3 and 4: at `auto` the fade was under the name. The star
      is 14px from the row’s end, clear of Figma’s scroll bar.
    - **The button is in the filter row**, which is a grid of 28 columns whose height
      is its one row of 40px, with a menu that has a width of its own; so the row is
      set out anew as a line: `display: flex; flex: none; height: 40px`. **`flex:
      none` is what holds it at 40px**: the picker takes from its rows what the list
      wants, down to the least each can be, a grid’s least being its track and a
      line’s its content, 24px. Figma has no filter row while its own search has
      something typed in it, and the button goes with the row.
    - **The list of favorites lies over Figma’s list**, which stays in the page under
      it, so that a row is there to take `applyFont` from. A favorite is drawn as
      Figma draws a font, its name set in itself: the row’s own SVG, taken as its
      sizes and paths when the font is starred or its row next seen, kept with the
      name, and built again as elements (what is kept is checked, and never made
      markup of).
    - **`figmod.chooseFont(family)`**: every row is handed the one function the picker
      applies a font with (`applyFont(family, close, commit)`: it checks the font can
      be had, ends a preview, changes the text and commits, and closes the picker).
      The host takes it from a row in the page, checks the family is one of the
      picker’s `fonts`, and calls it, only while `navigator.userActivation.isActive`.
      By Figma’s code, so one step to undo.
    - **`figmod.previewFont(family | null)`**: Figma shows the text in the font under
      the pointer by a hook of the picker’s that a row is not handed, driven by which
      row of its own list is marked. Its two functions are, read in its code:
      `onFontChange(undefined, { fontFamily }, 0)` with a flag set (a ref), and
      `onFontChange(undefined, { fontFamily: '', selectedFontFamily }, 0)` with the
      flag cleared, `selectedFontFamily` being the font the text had (a state). The
      host does the same **with Figma’s own flag**, found in the picker’s state by its
      shape after the filter’s (`fontPicker` in `figmod.js`: a string, then `{ current:
      boolean }`, then a string or null; the record in use is the one the root points
      at). Set by us, the flag has Figma end our preview wherever it ends its own: on
      `applyFont`, on a press on the canvas, on the picker closing. Without the flag
      and the name nothing is shown. `previewFontFamily` is a property of its own in
      `updateSelectionProperties`, uncommitted. Not for more than 50 layers, as Figma.
    - **The search of the favorites is a field of ours** in Figma’s search field, with
      Figma’s input and its clear button not displayed meanwhile (Figma’s input has
      the text’s font in it when the picker opens, so that button is there from the
      start). Figma’s own input cannot be used: what is typed in it filters Figma’s
      list under ours, shows the text in the first font it finds and has Return choose
      that one. The arrows and Return are stopped at our input, so Figma’s picker does
      not hear them, and Esc is left to it. With `searchall` on there is no field of
      ours and typing in Figma’s goes back to its list, which is how it was first: the
      owner asked for the search to be of the favorites, and for this to be kept as an
      option that is off.
    - **Kept in `localStorage`** for figma.com (`figmod.favoriteFonts`): on this Mac,
      for every account, through updates of Figmod and of Figma, and gone if Figma’s
      data is. The owner was told and left it there.
    - **What went wrong, three rounds running**, and why: each fix was run on a mock of
      the picker and said to be right, and the mock had in it what Figma has not. The
      button was first given a grid column, and sat inside the menu, which has a width
      of its own; then the row was made a line, and was 24px, on the line above it,
      and the mock had the row at 40px because I had written `flex: none` into the
      mock’s copy of Figma’s rules; the fade was under the name because the mock’s
      rows had no lifted holder; the stray clear button because the mock’s search was
      empty. The owner said “you said that last round too”. It was put right by a
      mock that had only what was read from the live picker, which then showed the
      bug before the fix, and by reading the fix in the live picker before asking him
      to look.
  - **Collapsible sections** (`collapsible-sections`, 22 December 2026): the right panel’s
    sections as accordions, which the owner asked for: a click on a section’s title
    collapses it and another expands it.
    - **A section, seen live**: a block of atomic classes with `padding-bottom: 12px` and
      a 1px line at its foot, in one or two `display: contents` wrappers in the column
      (`[class*="properties_panel--propertiesPanel"]`). Five have a test id
      (`appearance-panel`, `stroke-panel-id`, `selection-paints-panel`, `grids-panel`,
      `fullscreen-export-panel`) and the rest none, Position, Layout, Fill and Effects
      among them. Its heading is a row of 40px across its head, **one or two elements
      deep** (Fill’s and Export’s are in a holder with their list), and built six ways:
      a grid of atomic classes alone (Position), `ui3_panel_title_rows--ui3PanelTitleRow`
      (Layout, Appearance, and Selection colors with a test id,
      `selection-colors-title`), `collapsible_property_panel--panelTitleRowOuter` (Fill,
      Stroke, Effects, Layout guide), `draggable_list--panelHeaderRow` (Export),
      `background_panel--panelTitleRow` (Page) and `styles--panelHeaderRow` (Styles).
    - **What they share is the title**: an `<h2>`, or Figma’s older title element
      (`[class*="panel_title--panelTitle--"]`), which has the `<h2>` in it, or the words
      alone (Page, and Export while it is empty, as a `<span>`). So the plugin goes from
      titles: the section is the nearest block round one with a line at its foot, and
      the heading the first element from the title up that is as wide as the section,
      which no collapsing changes. Told by its height it was not: a holder is as tall as
      a heading once what is in it is hidden, and the mark would have moved to it. Our
      own Selection fonts section is one by the same reading, its `<h2>` being its row.
    - **Why an empty title adds**: while a list section has nothing in it (Stroke,
      Effects, Layout guide, Export), Figma draws its title as a
      `button[class*="panel_title--panelTitle--"]`, 254px or 282px of the row, with
      `onPointerDown` on it that runs `addProperty` (read in its code, `ec` in the
      saved bundle, and the handler’s name seen on the live element), and
      `margin-bottom: -12px` on the row so that the block is 41px. That button is also
      how an empty section is told, which has nothing to collapse.
    - **An empty title still adds**, the owner’s second word on it: he first asked for a
      title never to add, and the button was given `pointer-events: none` (the press
      landed on the row behind it, and nothing was stopped on its way, since Figma’s
      menus and pickers close by hearing a press elsewhere). Seeing that an empty
      section does not collapse anyway, he had Figma’s click-to-add kept, with the
      clicks after it collapsing and expanding. Figma adds on the press, so by the
      click that ends the same press the section has something in it and would be
      collapsed at once: a press that begins in an empty section is noted (`adding`),
      and its click is not taken. A press on an empty title expands a section kept as
      collapsed, as “+” does.
    - **Styles with no style in it** (22 December 2026), which the owner found: collapsed,
      it was cut short. Its heading is then all the section has: the block holds
      `styles--localStylesPanel` and that the heading’s row alone, to which Figma gives
      `margin-bottom: -12px` as an only child (seen live; the rule is in its
      stylesheet), so that the block is 41px. Its title is a button there too, but one
      inside the `<h2>` with no name of its own, whose press opens the menu “+” has
      (`eN` in the saved bundle), and it is plain words again while that menu is open
      or a style is being made. So the section was taken for one with something in it:
      it had a chevron, and collapsed it lost its 12px a second time, 29px (read live).
      A section whose heading has nothing beside it, nor beside what holds it, is
      empty now (`alone`), by that and by no class name. Read back live at 41px with no
      chevron, and still so in the moment between the owner’s press and the new style,
      with the title plain words.
      - **The mock hid it at first.** With no styles the panel is as tall as the
        heading, so the reader took the panel for the section’s first row and the mock
        gave it that height, which no rule of Figma’s does: the margin under the
        heading went nowhere, and the code as it was passed at 41px. Built with the
        heading as the row, the mock showed 29px before the fix and 41px after.
      - Kept as collapsed, Styles is collapsed again once it has a style: its title and
        its “+” open a menu, and neither is taken for adding. In the one live reading
        of it the section was open a second after the style came, and no longer kept:
        whether by the owner’s click is not known.
    - **Two marks and nothing else go into the page**: the section’s state
      (`data-figmod-collapsible-sections`: `open`, `closed`, `empty`) and its heading
      (`-heading`). Closed, the stylesheet has the block’s 12px gone and hides whatever
      in it is not the heading, in it, or round it (`:not(…, :has(…))`, since the
      heading’s depth differs), which is 41px, an empty section’s height.
    - **Marked in the observer’s own callback** (`figmod.observe`), for a change in the
      panel: 0.035 ms a pass, measured live. It was a frame later
      (`requestAnimationFrame`) at first, and the owner saw a collapsed section open for
      a moment on selecting another layer: Figma makes the sections anew then, with no
      mark on them, and where it does so inside a frame the page is drawn before the
      next one. The same thing, and the same cure, as the AI tools’ marks. On a mock,
      with the page read as the change ends: two kept sections unmarked at 117px and
      181px with the code as it was, both closed at 41px after. The owner saw it gone,
      and a count of such moments kept in the live page while he changed layers
      stayed at none.
    - **The chevron is Figma’s own**, the two it has for a panel it collapses itself
      (modules `877118` and `686294`, 16px, in `--color-text-secondary`), as a mask on
      the heading’s `::before`, which no heading of Figma’s draws with. It is where
      Figma keeps a hidden chevron of its own in four of the six headings
      (`collapsible_panel--hiddenIcon`, at 0 and 12px of the row, 16px): the margin
      before the title, so no title moves. The headings that were not positioned are
      made `position: relative` for it; nothing in them was placed against anything
      further out.
    - **Figma collapses panels itself in Dev Mode** and not in the Design tab, where
      every panel is handed `isPanelBodyCollapsedAtom: null` (read in its code). A
      heading that shows Figma’s own chevron is left to Figma.
    - **Kept in `localStorage`** (`figmod.collapsedSections`, the titles of what is
      collapsed), the owner’s choice: in every file and through a restart. Read again
      before each change and on the `storage` event, so tabs agree. **By the title’s
      words**, since nothing else names every section and React’s records are the
      host’s to read: in another language the sections come back open.
    - **“+” expands a collapsed section**, on the press and not the click, since Figma
      adds on the press: `[class*="--addButton"]` and test ids that end `addButton`.
      The Styles section’s “+” is a menu’s button with neither, and expands nothing.
    - **Its options**, both the owner’s: `chevron` (`always`, which he chose as the
      default, `hover`: under the pointer and on a collapsed section, `never`: none,
      and a collapsed title in the second grey) and `single`, off: expanding one
      collapses the others the panel has then.
    - **How it was read**: a temporary reporter in the debug build’s copy of the payload
      and proxy, never in the repository, which wrote each state of the panel to a
      scratch file as the owner selected things.
    - Run on mocks built by a script from those readings (boxes, class names, the
      headings’ own styles as rules of one class’s weight: inline, they outranked the
      plugin’s rules and hid nothing), in headless Chrome with the real stylesheet and
      script: every kind of heading collapsed and expanded, an empty title adding and
      the clicks after it collapsing and expanding, “+” on a collapsed section, the list kept and
      told by another tab, one at a time, each chevron choice, a section React made
      anew, everything gone on stopping.
    - Read back live: with nothing selected, Page and Styles open with their chevrons,
      Export empty, and every title and block where it was with the plugin off; with a text layer, all nine sections marked, Typography
      among them (a `panelTitleRowOuter` heading), and Fill and Stroke at 41px with the
      chevron turned once the owner had clicked their titles, and Fill still collapsed
      after a reload. The owner tried an empty title: it adds, and the clicks after it
      collapse and expand.
    - **The owner’s run of every case, recorded** (22 December 2026, the reporter armed
      again): “+” on a collapsed Fill expanded it with the new fill (41px to 117px), the
      eye in a collapsed Appearance’s heading left it collapsed, an empty title added
      (Stroke, and Export with nothing selected), Typography, Page, Styles and Selection
      fonts collapsed and expanded, the Prototype tab’s two (“Preferences”, an `<h2>`,
      and its hint, `hint_panel--onboardingTitle`), `hover` applied, `single` collapsing
      the others at each expanding, and off and on again with what was kept. The
      reporter samples every 2 s and misses what is quicker.
    - **A case that was not reached**: an empty section kept as collapsed, clicked on its
      title. I had him collapse Stroke and undo twice, which took the stroke away and
      then brought back the one he had removed before it, so the section was never
      empty; he took it for a failure and doubted the undo. **A collapse is no step to
      undo**, so one ⌘Z is the stroke. Figma’s keyboard receivers, one of which a
      collapsed section hides, are kept in script and not by the page’s focus (read in
      its code), so a key should reach them as before: not seen.
    - Not seen live: that case, tabs agreeing (his second tab was a file he can only
      view, whose panel is Comments and Properties, with no section), `never`, the
      Properties tab of such a file, Dev Mode, FigJam and Slides.
  - **Already in Figma, and not built** (21 December 2026), of the six asked for from
    the forum: version history’s header is `position: sticky` and outside the list that
    scrolls (`version-history-scroll-contain`); and the font picker’s menu has
    “Installed by you” (`user_installed_fonts`, beside `all_fonts`, `document_fonts`,
    `popular_fonts`, `google_fonts`, `variable_fonts`), which is the forum’s “local
    fonts only”. The owner dropped both.
  - **Hide the help button** (`hide-help`, 20 December 2026), one rule. The round “?” is
    `[data-testid="help-widget-button"]`, the same in the editor and in the file browser
    (seen live in both), 32px, in `[data-testid="buzz-help-and-zoom-menu"]` in
    `[data-testid="bottom-right-tools-container"]`, which is fixed 24px and 20px from the
    window’s corner and so lies on the last rows of the Design panel: the owner’s own
    screenshot had it over them. Only the button is hidden: the boxes round it draw nothing,
    and by its name the menu may hold a zoom control in another editor. Its picture is the
    window’s corner with the button drawn as Figma draws it, filled, as far from the foot as
    from the side: the owner turned down a dashed ring for where it had been.
    - **A plugin added to the folder is in a page only once that page loads again**: the
      stylesheets go in with the document. Turning one on and off needs no reload.
- **⌘ and a digit** (20 December 2026). Figma’s main process takes them as it takes ⌘W, in
  `before-input-event`, and `selectTabAtIndex(n)` is written out: `n === 1` is
  `showFileBrowser()`, then tab `n − 2`; ⌘9 is the last tab. The owner wanted ⌘1 to be his
  first file. Nothing in Figma can change it, so the key is taken before Figma has it and
  the tab shown by other means, in three parts:
  - **The Mac app** (`TabHotkeys`) registers ⌘1 to ⌘8 as system hot keys
    (`RegisterEventHotKey`), which needs no permission, only while the setting is on, Figma
    runs through Figmod and Figma is the app in front. A press goes to the proxy with the
    frame of Figma’s window in front (`CGWindowListCopyWindowInfo`, front to back).
  - **Down the proxy’s standard input**, a line of JSON a press
    (`{"tab":1…8,"window":[x,y,w,h]}`): a pipe only the app that started it can write to,
    so nothing new listens on the proxy’s port.
  - **The proxy** (`showTab`) has the strip of the window in front show the tab, by
    `window.__figmaShell.showTab(id, null, 'tab')`, which is what a click on a tab calls
    and whose id is the tab element’s. Which strip: Figma marks the one whose window is in
    front (`.shell--foreground`, on while its `windowState` is not INACTIVE), and a
    fullscreen window keeps the mark while another is in front, so of several the one
    whose own frame (`screenX`, `screenY`, `outerWidth`, `outerHeight`) is the app’s is
    taken, and with none matching nothing is done. Seen live: the strip’s frame and the
    system’s equal, 0, 33, 1728, 991. For this the proxy reads answers from the pipe
    (`ask`), which it had not.
  - The tabs are `[data-testid="sortable-container"] [role="tab"]` in order, without
    Home’s (`__FILE_BROWSER_TAB__`), the new-tab page’s (`new-tab-menu`) and any that is
    `disabled`, as one in a collapsed group is; each id once, since Figma keeps a second,
    unseen copy of the tabs while it holds their widths.
  - It calls into Figma’s tab strip, the one thing of ours that does: a call that shows a
    tab, never one that closes or opens. If Figma renames it the keys do nothing until
    the setting is turned off. Not seen: a collapsed group, two windows, fullscreen.
- **⌘W cannot be asked about** (looked into for a plugin, 20 December 2026, in
  `Figma.app/Contents/Resources/app.asar`, `main.js`). Figma’s main process takes the key in
  `before-input-event` on a tab’s web contents, from a table of its own
  (`"CommandOrControl+W": "CloseTab"`), runs `closeActiveTab()` and prevents the default: no
  page and not the tab strip sees it, and the File menu’s item calls the same function. That
  process cannot be reached without changing `Figma.app`. The one thing that makes Figma ask
  is a tab marked unsaved (`setSaved(false)` from the page), whose dialog says “Close tab
  with unsaved changes?” and whose flag Figma also goes by for updates, so that is not done.
  ⌘W on the last file tab closes it and shows Home, on Home it does nothing, and ⌘⇧T reopens.
- **A change Figmod has Figma make is an edit of the user’s, and committed.** Figma makes a
  step to undo only of what is committed, and the engine does not commit by itself what a
  script asks of it. So whatever of ours calls the engine to change something (the
  selection, so far: `selectFont`) does it as Figma’s own click handlers do, read in its
  code: `l7.user('<a name>', () => { …the change…; Fullscreen.commit() })`. `l7` is
  Figma’s wrapper for an edit (`figmaEdits` in `figmod.js` finds it), which opens an edit
  of the user’s in the engine under a name, any string, and closes it; `Fullscreen.commit`
  is in `bindings`.
  - **What goes wrong without the commit is not seen until ⌘Z.** The change holds and looks
    right. Undoing then takes it together with the step before it: the owner selected a
    text layer, then a frame, then by font, and ⌘Z went back to the text layer, past the
    frame (21 December 2026). Some of Figma’s own buttons have the same slip (the
    “Select” of its image tools’ error view calls `replaceSelection` and nothing after).
  - **So the check for anything of ours that changes a file or the selection**: the owner
    does something first, then ours, then ⌘Z once, which is to undo ours alone, and
    ⌘Z again, which is to undo what he did before it. One ⌘Z is not the test: it looked
    right with a single step behind it.
  - A method of one of Figma’s own components needs neither from us, since Figma’s code
    opens the edit and commits inside it: `addExportOfType` (export defaults) and
    `onSelectPreset` (frame sizes), each one step to undo, as the owner saw.
- **Pinned tokens.** `--color-fsCanvasDefaultFill`, `--color-fsFrameDefaultFill` and
  `--color-fsShapeDefaultFill` stay at Figma’s values under every theme. They are the fills
  given to new pages, frames and shapes, and a theme must never change what is written into a
  document.
- **Tab strip.** It is `file://…/app.asar/shell.html`, a page of Figma’s own that the proxy
  never sees. With `FIGMOD_FIGMA` set, the proxy launches Figma itself with
  `--remote-debugging-pipe` (fd 3 in, fd 4 out, NUL-delimited JSON) and gives that page the
  stylesheet and settings. Only shell pages are attached to. Figma strips
  `--remote-debugging-port`, and its Electron fuses disable `NODE_OPTIONS` and `--inspect`.
  The strip’s fill goes on the bar element (`:has(> .tabContainer)`), not on `.tabContainer`,
  which overlaps the bar’s bottom border by a pixel.
- **Lifetime.** Figma is the proxy’s child and exits when the proxy does; the proxy exits when
  Figma does. A Figma that relaunches itself (an update, a changed setting) inherits the old
  arguments but not the pipe, and points at a proxy that is gone. The Mac app handles this: once
  enabled it waits for any Figma launch and relaunches it through a new proxy. The proxy
  listens on any free port (`FIGMOD_PORT=0`) and passes `--proxy-server` to Figma itself.

## Working against a live Figma

- The open document is the owner’s real work. Never mutate it: no `figma.*` writes, no
  synthetic input into Figma, no WASM memory writes. Reloading a tab is fine.
- Never call a function of Figma’s bindings to see what it gives back. Read their names and
  their source, and call only one known to be a reader. `AppStateTsApi` has `deletePages`,
  `flattenNodes` and `setCurrentTool` beside `uiState` and `editorState`, and every one of them
  reports no arguments. A probe that called each of them brought up Figma’s error page on the
  owner’s file (18 December 2026).
- Figma allows one instance, whatever `--user-data-dir` says. Testing a launch change means
  quitting the running Figma, so say so before doing it.
- **A mock of Figma has in it only what was read from Figma**, and a fix is not called
  done from a mock. A rule of the mock’s that was not measured is an assumption, and it
  hides the bug it assumes away: `flex: none` on a row, written into a mock, hid a row
  that Figma shrank (favorite fonts, 21 December 2026, three rounds). Before a fix: the
  mock shows the bug with the code as it was. After: the fix is read back in the live
  page, with the thing open (ask the owner to open it and leave it), and only then is he
  asked to look. Where it cannot be read back, say that it has not been seen.
- Window captures are in the display’s colour space (Display P3 here). Convert to sRGB before
  comparing colours; greys are unaffected.
- Stop only processes you started, by PID. Never `pkill` by name.

## The Mac app

Build it with
`cd app && xcodegen generate && xcodebuild -project Figmod.xcodeproj -scheme Figmod -derivedDataPath build build`.
The Xcode project is written by XcodeGen from `project.yml` and is not in the repository, and
neither are `app/build/` and `app/Vendor/`.
It bundles the proxy’s two scripts, `payload/` and `plugins/`, so rebuild after changing any.

- **Figma is started through `figmod-launch`** (`app/Launcher`, a tool beside the app’s
  executable, which the proxy is given as `FIGMOD_LAUNCHER`). macOS holds one process
  responsible for all it starts, and names it in privacy prompts and blocks: without the
  launcher that is Figmod for everything Figma does, and when Figma changes its own bundle
  after an update the user is told “Figmod.app was prevented from modifying apps”. The launcher
  disclaims that and becomes Figma (`POSIX_SPAWN_SETEXEC`): the same process, still the proxy’s
  child, with the pipe.
- **Node.js ships inside the app**, so users need none installed and no network.
  `app/scripts/fetch-node.sh` downloads the pinned official builds for Apple silicon and Intel,
  checks their checksums and joins them into `app/Vendor/node`; run it once before building.
  The binary is copied to `Contents/MacOS/node` as the Node.js project signed it, which is
  how a build from source runs it. A release cannot keep that signature: it asks to be debugged
  (`get-task-allow`), which notarization refuses, and Xcode's export signs it with no
  entitlements at all, and then the proxy does not start. So `release.sh` signs it again with
  the Developer ID and `Support/node.entitlements` (Node.js's own, less that one), seals the
  app over it, and checks both, and that it runs.
- **First run.** Until the user has been through it (`OnboardingVersion`, a `UserDefaults`
  flag), the main window shows `WelcomeView` in place of its pages, over
  `WelcomeBackdropWindow`: the dark gradient that rises across the display and on out, taken
  from `~/anypip`. "Get started" sets the flag and shows the pages; it does not enable
  Figmod, which the user does from the Home page. To see it again:
  `defaults delete com.frmwrk.Figmod figmod.onboarding.completedVersion`.

- `FigmodController` holds the status the UI shows; `ProxyEngine` does the blocking work on
  its own queue. The status follows the real processes: “Running with Figmod” only once Figma
  is the proxy’s child, “Waiting for Figma” while enabled with Figma closed.
- While the status is one that lasts, a ring pulses out of its dot (`StatusPulse`, in
  `StatusBadge.swift`), as AnyPip’s does: green for “Running with Figmod”, and red for “Not
  modded”, which the owner asked for (an error is red and steady). A layer animated by Core
  Animation, which animates outside the app, so the app does nothing a frame (0% CPU,
  measured with the window showing). A repeating SwiftUI animation has its view drawn again
  on every frame of the display. The ring is behind the dot and larger than it, so the
  status takes the room it did, and ends just short of the text. Not under Reduce Motion.
- **A light passes over the status’s words** (`StatusWords`, 21 December 2026), which the
  owner asked for: the text’s own colour, white in a dark window: once as “Running with Figmod” or “Not
  modded” comes (green and red at first, and he asked for white everywhere), and over and
  over for as long as “Starting…” or “Restoring…” is shown. It is the words again in the light’s colour,
  shown through a gradient as wide as the words, 1.8 s a pass.
  - **It is placed by the time since the words came** (`TimelineView(.animation)`), **and by
    no animation.** Two tries with an animation both failed the same way, and the owner
    sent a picture each time: a block of light over part of the letters’ height, “a square
    passing through”. A toolbar’s item is set in its place a moment after it is made; an
    animation begun as the words came (`withAnimation`, then `.animation(_:value:)` on the
    light alone) took that move for its own, and with a repeating one the light slid into
    place again on every pass, cut off part of the way up meanwhile. The first try moved
    the whole item. A child that animates while its parent does not is moved by itself.
  - **Both times I had called it right from captures too small to show it**, and of
    another status than the one he had sent. It showed at once at eight times, pixel for
    pixel. So an effect on text is looked at enlarged like that, in each status it has:
    Restoring… and Not modded want Figmod disabled and enabled again, by its own buttons,
    which restarts Figma. Seen so at last: all four, the letters lit from top to foot.
  - Drawn every frame while it passes: 1.8 s for one that passes once (the view is taken
    out after), the seconds of starting or restoring for one that goes on. 0% CPU at rest,
    measured. Not under Reduce Motion.
- The UI keeps to the system’s look: `NavigationSplitView`, system controls, fills and colours.
  No custom palettes or control styles; the owner rejected a lookalike theme. The sidebar
  and the toolbar are stock, and so Liquid Glass on macOS 26+.
  - **Buttons are the system’s bordered ones, flat** (`glassButtonStyle`, which keeps its
    name): grey, and blue for the one a page is for (`prominent`). They were Liquid Glass
    on macOS 26+, and the owner chose the flat ones on seeing a page drawn with them in a
    mock-up (21 December 2026).
  - **The toolbar’s button is drawn by hand** (`toolbarButtonStyle`, `FlatButtonStyle`),
    one of two controls that are: the other is the square icon buttons of the Home page’s
    announcements, below. On macOS 26 the toolbar draws a bordered button as bare words, and
    the owner wanted the flat grey one there, over a glass one. Its fill is 12.3% of the
    text’s colour, which over the toolbar is the colour a page’s button has on its plate:
    #363636 in the dark window, both read from a capture. Picked by eye from the system’s
    fills it was darker twice.
  - **The toolbar’s item** (`StatusControl`): the toolbar keeps the width an item was first
    given and sets what is wider over it off its place, so the item is another view
    (`.id`) for whatever changes its width: the status’s words and the button’s. Before
    that the button moved 9 points between “Starting…” and “Running with Figmod”. The
    toolbar sets its last item 8 points from the window’s edge and a page’s cards end 20
    from it, so the item has 12 points after it. All measured in captures of the running
    app, at launch and after (macOS 27; another system’s toolbar may set it elsewhere).
  - **The sidebar is always shown**: its visibility is a constant, and the button that
    folded it is gone. The owner asked for it not to collapse.
- **Updates** are Sparkle’s (`Updater`, the app’s one dependency that is not Apple’s, as a
  Swift package). It reads the feed at `SUFeedURL`, `https://figmod.dev/appcast.xml`, which is
  `public/appcast.xml` of the website’s repository, and takes only an update signed with the
  key whose public half is `SUPublicEDKey`: the one key Frmwrk’s apps share, kept in the
  owner’s keychain and never in a repository. It looks once a day by itself, and from Check for
  Updates in the app’s menu, the menu bar item’s menu and the Help page. Not tried yet: an
  update put on for real, which is what shows whether the Node.js beside the executable and
  the launcher come through with their signatures.
  - **A debug build is updated too** (22 December 2026): it has the app’s bundle id, its
    feed and its key. One built before a version was raised is behind the feed, and the
    release was put over it in `app/build/` at one of its restarts: the release’s
    payload and plugins where the debug build’s had been (every file with the release’s
    date), and a fix read back live an hour before was gone, taken at first for a fault
    of the fix. Build again once a version is raised; a build of the feed’s own version
    is left alone.
- **A release** is made by `app/scripts/release.sh`, in two runs, whose header says what they
  need. The first builds it into `app/releases/`: the archive (kept in `app/build/`), the
  export with the Developer ID, Node.js signed again (see above), the disk image, notarized and
  stapled (laid out by dmgbuild from `app/Support/dmg.py` as Figma’s own installer is,
  measured from its `.DS_Store`, over `Support/dmg-background.svg`, which
  `scripts/dmg-background.sh` renders to the 1x and 2x TIFF the image carries), and the feed’s entry written by Sparkle’s `generate_appcast` (the signature, the
  deltas from the releases still in `app/releases/`, the notes from
  `app/release-notes/<version>.md`). A release is made once its build is in the feed; a run
  that stopped part of the way is begun again. The second, `--publish`, builds nothing: it
  puts what the feed names on GitHub as the release `v<version>`, with the image again as
  `Figmod.dmg`, which the website’s download button names, and tags the commit it is run
  from, which must be pushed and clean. The feed is then copied to the website and deployed,
  last. Rehearsed up to notarization on 19 December 2026 (export, signing, image, the app in
  it verified and its Node.js run); notarization, `generate_appcast` and `--publish` are first
  tried by the first release.
- The menu bar is Check for Updates, Quit, Close and the Edit menu (`FigmodApp`); the other
  standard commands are removed. A text field has cut, copy, paste, select all and undo only from the Edit menu’s
  key equivalents: without that menu ⌘V in a field does nothing. Every text input in the app
  must take them, so the menu stays.
- Pages are built with `PageLayout`, `PageSection` and the row views in
  `Sources/UI/PageLayout.swift`, not a `Form`: a grouped form caps its width at 704pt. A page
  that is searched (Shortcuts, Plugins) has its title, a line on what it is for and the
  search field in a section of their own, on a plate as any other. A heading on the page
  itself, with the search at its trailing edge, was tried on both and the owner preferred
  the plate.
- A change to the settings brings Figma up behind the window (`revealFigma`), by handing it
  the front for a moment. Never while a text field has the focus: a key typed in that moment
  would go to Figma, and into the owner’s document.
- A click anywhere outside the text field being edited ends the editing (`MainWindow`, in
  `MainWindowController.swift`). AppKit by itself leaves the field focused, which also keeps
  Figma from being brought up for the changes that follow.
- A row’s subtitle is two lines at most (`RowSubtitle`, in `PageLayout.swift`). Where that
  cuts it, the second line ends early in an ellipsis and “Learn more” in the primary colour,
  plain text and not a button to look at (the owner’s choice), which opens all of it in a sheet. Whether it is cut is told by its height against the height it has with every
  line, at the same width. The button is laid over the text and takes no room from it, so
  showing it cannot change the answer: a measurement that fed back into the layout would spin.
- **The first page is “Figmod”** in the sidebar and in its title (`Page.home`,
  `FigmodHomeView`): it was “Home” for a while, and the owner found Figmod the better name
  (21 December 2026). These notes still say Home in places, and mean it. Its cards are the
  announcements and one section: what the app is, the source, and the three switches.
- **The Figmod card’s banner** (`HomeBanner`, 21 December 2026) is the head of the card,
  joined to it (`PageSection`’s `head`): white, the project’s wordmark in black at the left
  (its paths from `assets/figmod-wordmark.svg`, the mark’s line a fifth heavier than the
  artwork’s at his word) and “Make Figma yours.” in grey at the right. Still, and white in
  a dark window too.
  - **Its height is what fills the fold**: 187 points has the page end one margin (20
    points) short of the window’s foot at the default size (1080 × 680), measured in a
    capture. The owner’s aim, said after several rounds of taller and shorter. It is a
    number for that size and for the page’s cards as they are: a row added or taken away
    wants it set again.
  - The row under it has no icon and no name, which the banner has: what Figmod is, the
    version and the check for updates. The three switches are a card of their own.
  - **What is found of updates is on the version’s own line, before it** (“Up to date ·
    Version 0.1.0”), and a look in progress says nothing: a second line under the version
    made the row taller while the look lasted, and the page moved at launch (found frame
    by frame when he noticed a shift).
  - **Three that moved came before it**, each built, shown and stashed at the owner’s word
    (`git stash list`, newest first): a mesh of colour with a dial of Figmod’s features
    turning, after a clip of Calendly’s he sent (its colours sampled from the clip, its
    spokes all round a wheel 500 points in radius so that two never ran into each other);
    the mark written out on Figma’s dotted canvas and then selected; and a longer play in
    which Figma’s pointer selected the mark, dragged it smaller and the name came in.
    About fifty drawings over eight rounds went before those.
  - The announcements card is under the Figmod card now, and the page ends there: a
    “Getting Started” row of three walkthroughs and a “Your setup” grid were each there
    for a few hours and taken out.
- **The Walkthroughs page is the Plugins page’s grid** (`CardGrid`, `CardGridMetrics`,
  which both pages now use, 21 December 2026): the owner asked for the two to match
  exactly. A tutorial’s card is set out as a plugin’s is, its video’s picture to the
  card’s edges over its name, two lines on it and the button to its page. A picture opens
  the video in the sheet the Figmod page’s cards open (`WalkthroughSheet`): it was a
  column of wide cards that played in place.
  Under the video the sheet has the walkthrough’s title and its line, a button to its
  page, which closes the sheet first, and Done: Done alone under a video the owner found
  awkward (21 December 2026).
- **Updates and release notes on the Figmod page** (21 December 2026), both from the
  release’s own workings, which the owner asked for.
  - **Under the version, what the feed has**: “Up to date”, or “Update available: 0.2.0”
    with the button, “Check for Updates…” otherwise, turned to a blue “Update…”. Either
    way the button is Sparkle’s own check, in its own windows. `Updater` is Sparkle’s
    delegate and keeps what is found (`finding`): Sparkle tells its delegate at every
    look, its daily one and the user’s among them. To have something to say before those,
    the page asks once in a run of the app for a look that offers nothing
    (`checkForUpdateInformation`, `look()`), and only where the app looks by itself.
  - **“Up to date” wants a version in the feed.** Sparkle also reports up to date for a
    feed with nothing in it: `figmod.dev/appcast.xml` answered with a parking page on that
    day, and the row said “Up to date” until that was asked for
    (`SPULatestAppcastItemFoundKey`). A look that fails, or an update this Mac’s system
    cannot have, says nothing.
  - **“What’s new in 0.1.0”, with “Release Notes…”**, opens the notes of the version that
    runs in a sheet (`ReleaseNotesSheet`). They are `app/release-notes/<version>.md`, the
    file `release.sh` gives `generate_appcast`, which the feed shows in Sparkle’s window
    to whoever is offered the update: the app is built with the folder too (`project.yml`),
    so the notes can be read after updating and with no network, and no row shows for a
    version with no file. Read a line a piece: “- ” an item, “#” a heading, any other a
    paragraph, with Markdown’s marks within a line.
  - **Tried against feeds served from this Mac** (`--args -SUFeedURL http://127.0.0.1:…`,
    which is that run’s; Sparkle refuses a `file:` address): the rehearsal’s feed for up to
    date, a copy with the version raised for an update, and the real address for
    nothing. Not tried: pressing “Update…” through, and Sparkle’s daily look changing the
    row while the app stays open.
- **The offer to enable** (`EnableOffer`, 21 December 2026): while Figmod is not enabled
  (`.stock`, “Not modded”), a toast afloat at the foot of the Figmod page, in the middle:
  “Figmod is not enabled”, “Not now” and “Enable Figmod”. The owner’s fear was that somebody
  new would not see the button at the far end of the toolbar. “Enable Figmod” is
  `controller.toggle()`, so it asks first when Figma is running, as the toolbar’s does, and
  the offer stays if that is cancelled. “Not now” ends it until the app is next opened: the
  flag is in `MainWindowView`, so coming back to the page does not bring it back. Enabling
  at launch begins before the window is opened (`applicationDidFinishLaunching`): it was
  after, and the offer started to come in and went, which he saw.
  - Its surface is the window’s own colour (`windowBackgroundColor`), not a material: on a
    material the system draws a bordered button as a dark hollow, and “Not now” read as
    bare words (seen in a capture). Its corners follow its buttons’: 6 and the 8 round them.
  - Seen in the running app, opened once with `--args -enableAtLaunch NO`, which is that
    run’s and saves nothing: the toast, its question cancelled, “Not now”, the page left and
    come back to, and none while Figmod runs. Not seen: a light window.
- **The Home page’s announcements** (`HomeAnnouncements`, 21 December 2026): the card at the
  head of the page, in the place of the banner, which the owner called useless. What is new
  in Figmod, an announcement at a time, after the card Figma has over its own files, which he
  sent pictures of: a title and a line on it, and under them buttons to the one before, the
  next and to hold it, and one to the announcement’s page (`open`, as the Walkthroughs page
  has). Each has a colour of its own, and the card fades from one to the next in half a
  second as the words change in place.
  - **An announcement** is an entry of `Announcement.all`: a title, a line, a page and a
    colour. They come with the app and nothing is fetched. The first two are plugins and
    setups, my choice when he asked which to begin with.
  - **The colours are Figma’s own cards’**, measured in his pictures: `#2A2925`, the warm
    charcoal of its Profiles card, which he pointed at as the one he liked, and `#303732`,
    its Weave card’s. Dark ones, so the card is in the dark colour scheme whatever the
    window is in, and its words are white in a light window too.
  - **It set out with a picture beside the words** (plugins’ pictures side by side; a setup’s
    file with the pages’ icons going into it), larger type and the banner’s height. He asked
    for the colour alone, the type of a row (a title at 13 points, here semibold, and
    `rowSubtitle` under it), and a card as tall as what is in it: 16 points round the words
    and the buttons. Every announcement’s words are laid out and one shows, so the card is
    as tall as the tallest needs and keeps its height as they change.
  - **The next comes by itself after 30 s** (8 at first, then 15, and he asked for
    slower each time), not while
    paused nor while the window does not show (`WindowVisibility`): either begins the count
    again. The count is a line round the pause button, clockwise from the middle of its
    top, as the ring on Figma’s is: a `CAShapeLayer` whose `strokeEnd` Core Animation moves
    (`Countdown`), so the app does nothing a frame (0% CPU with it running, measured). It is
    2 points wide, in white at 70%. The pause and play signs are the outlined ones: with the
    filled ones he asked why that button looked so thick, I took it for the line and made
    that a point wide and faint, and he said the line could be thicker, just not the icon.
  - **The three small buttons are squares drawn by hand** (`squareButtonStyle`), the second
    control that is, after the toolbar’s: the system’s bordered button with an icon alone is
    as wide as the icon and a margin and 20 points tall, beside 24 for one with words
    (measured). Their fill is `.fill.secondary`, which is the fill the system’s bordered
    button has: read back equal beside it on a plate, on both colours and in a light
    window (a level of 255 apart at most). `.fill.tertiary` and the toolbar button’s own
    fill were both tried first and were off.
  - Seen in the running app: both announcements in a dark window and a light one, the
    colour part of the way through a change, the change by itself, a pause held, the
    button to a page, a narrow window and a wide one. Under Reduce Motion the change is
    at once: not seen.
  - **The banner before it** was a flat plate with the Figmod mark written out line by
    line, as the website’s hero has it, and a light going round the plate’s edge
    meanwhile: three rounds with the owner on its pace, and never committed. Before that,
    a glow stirred by a shader with the app’s icon and the project’s words on it, which is
    in the history (`HomeBanner.swift`, `BannerFlow.metal`, the `BannerGlow` and
    `BannerMark` images).
- The Accessibility page has the text size as the system’s own settings do: a row that names
  the size and opens a sheet, with a slider over a line of text at that size
  (`TextSizeSheet`, after the Text Size sheet of Accessibility ▸ Display). Bold text is a
  switch under it.
- The Cursor page is set out as the system’s Pointer settings are (Accessibility ▸ Display):
  a size slider from Normal to Large, the outline and fill colours in wells, and Reset
  Colors. A colour is kept only while it is not Figma’s own. The wells are the app’s own, on
  `ColorPanel`: SwiftUI’s `ColorPicker` was given the panel’s colour unasked when the page was
  shown, and the outline was black from launch. Over them is `CursorPreview`, because Figma is
  behind the window while the settings are changed: three of Figma’s cursors on its canvas at
  the size and in the colours set, drawn from `payload/figmod-cursors.js` (read through
  JavaScriptCore) by the rule the payload draws them by.
- **The Appearance page** (`InterfaceView`, 21 December 2026) is set out as the Toolbar
  page is: a card with what the page is for, “Reset to Default” (which asks first, and
  forgets the custom theme’s colour too) and a preview, and under it one card with the
  theme, the accent colour and the corner radius as joined rows. The reload notice is
  under that card, so that no row moves as it comes.
  - **The preview** (`AppearancePreview`) is as tall as the Toolbar page’s canvas (120
    points) and is the colour the theme gives Figma’s panels, with a field, a menu’s
    button and two buttons on it, 32 points tall, in the theme’s greys, the accent and
    the corners set. An island with a shadow round them was there first and the owner
    had it taken out; so was a preview that was Figma itself, cropped and faded, which he
    asked for and then dropped. A narrow window shows fewer of the controls.
  - **The controls answer and do nothing**, at his word: a step lighter under the
    pointer (darker on a light theme) and a step more while pressed, and the field is a
    real one that takes the focus, with Figma’s 1px outline in the accent. Its font is
    the 11-point text style (`.subheadline`), not a bare size of 11: at a bare size the
    field is a point shorter than its editor and the text rose a point on focus, which
    he saw. Measured in the running app after: the same rows and columns either way.
  - **The swatches keep clear of the row’s end** (`AccentPickerMetrics.ringReach`): the
    selected swatch’s ring and the name under the last swatch (“Custom”) ran past the
    end of the row, where the thumbnails of the other rows end, and he took the margin
    for missing. The row has the ring’s reach at each end and the last name is set
    against its swatch’s trailing edge.
  - Not tried: “Reset to Default” pressed, a light custom theme, a narrow window.
- The Selection page has a preview for the reason the Cursor page has: `SelectionPreview`, a
  layer selected on Figma’s canvas with the pointer on it (`CursorPicture`, the Cursor page’s
  one cursor), its outline, handles and size at Figma’s sizes, measured. Its colours are
  `FigmaLook`’s with the selection’s colour in the accent’s place, so the size and the
  handles’ fill are black on a pale colour, as the page has them.
  The colour is chosen as the accent is (`SwatchPickerRow`, which both pages use) and is kept
  while the override is off.
- While the colour the canvas draws a selection in (the accent, or the selection’s own while
  it has one) is not the one Figma’s files loaded with, and Figma is running with Figmod, the
  Appearance and Selection pages have a plate of its own that says so and offers to reload (`ReloadNotice`,
  under the colour’s section, a flat amber plate with the warning sign in white on an orange rounded square and the system’s button, which the owner chose from several; a glass edge, an inner glow and a button in amber were turned down). The colour is in Figma already, and it is there for as long
  as it is true: put the colour back and it goes. Not a row of that section either, which did not read as an alert. “Reload” adds one to `reloads`. Not a
  sheet: the owner was shown one after every change of colour and did not want it.
- The Guides page (named for what it changes; the rulers themselves it leaves) is the
  guides’ colour, set as a selection’s is: a switch, and under it the
  swatches (`SwatchPickerRow`), the colour kept while the switch is off.
- The Walkthroughs page, in the sidebar’s Help group with Help & Feedback, is a card for
  each feature (`Tutorial.all` in `WalkthroughsView.swift`): a video, a title, a few words
  and a button to the feature’s page. The videos are on YouTube, named by id, and nil until
  they are made, when the card says so. A video is YouTube’s picture of it with a play button
  until it is asked for, and only then a web view (`YouTubePlayer`). One plays at a time, and
  none once the window is closed, which does not take the page away. The player’s frame is
  given a page to be on (`baseURL`): YouTube refuses one with none.
- The Supporters page shows who sponsors the project on GitHub (`Supporters`). GitHub has no
  public API for that and no token is shipped, so the lists are read from the pieces of HTML
  its own Sponsors page loads (`/sponsors/madebyfrmwrk/sponsors_partial?filter=active` and
  `inactive`): a link and a picture a sponsor, and on the first of a piece the address of the
  next. Sponsors who are private are not in it. An answer that is neither empty nor a piece of
  the list is a failed reading and leaves the lists kept on disk (`supporters.json`) as they
  were. Read at most once in ten minutes, however often the page is shown. A long list shows
  its first 54 and a button for the rest.
- Help & Feedback is troubleshooting, the known limits and the version, written out in
  `HelpView.swift`. The sidebar is Figmod, then the groups Interface, Canvas, Advanced and Help. Advanced is
  Plugins, Shortcuts, then Import & Export.
  Supporters has no row: the card at the sidebar’s foot opens it, and is lit while it is the
  page shown.
- The Plugins page (`PluginsView`) has its title, a line on what plugins are and a search
  field (names, descriptions and authors) in a section, as the Shortcuts page does, and the
  plugins the app was built with
  (`Plugin.all`, the manifests in the bundle’s `plugins` folder) as a grid of cards, as many
  across as fit at 300pt and four at most (`mostAcross`): two in a window of the default size and four in one as wide as a 1728-point display, the owner’s choice after trying three and five (240pt), two and three (360pt) and three and four: the plugin’s picture, its name, what it does in two lines (all of
  it in a tooltip), who wrote it with a link to their GitHub, and a switch. A plugin with
  `madebyfrmwrk` among its authors has the verified seal beside its name; the rule is in the
  app, not the manifest, where anyone could claim it. Options are not on the card, so the
  cards of a row stay one height: a gear button opens them in a sheet
  (`PluginOptionsSheet`), a switch or a menu each, as the Shortcuts page’s layout is, and
  they can be set while the plugin is off. `InterfaceSettings.plugins` keeps only what the
  user changed. A plugin needs no Swift.
- The AI Features page has a switch that hides all of them and, under it, one a feature
  (`FigmaAIFeature`), on for shown. While all are hidden those show off, and turning one on ends
  that: “hide all” goes off and the others stay hidden, each by itself. The owner asked for
  that after the switches were first disabled while all were hidden, which read as stuck.
- **Import & Export** (`ImportExportView`, 21 December 2026), last in Advanced, under
  Shortcuts (it was under Plugins for an hour, and the owner moved it): the settings out to a `.figmod` file, a **setup**, and in
  from one. A file, after a code like a game’s seed (it would be the settings themselves,
  hundreds of characters) and a server like Vencord’s (Figmod sends nothing anywhere) were
  talked through. “Presets” did not sound right to him: it says a list to pick from.
  - **The page is a card for Import and, under it, one for Export**, which reads from its
    head to its foot: what a setup is, the list of what goes in the file, and then how
    many are chosen and “Export…”. The owner’s point, on seeing the button over the
    list: the choosing comes before the exporting. The list (`SetupSectionList`) is set
    out as the Installer’s list of what to install is, in a well: a checkbox, the page’s
    sidebar icon at 18 points, its name, and what the section holds now at the far end,
    under a heading whose checkbox is for all of them and is mixed while some are
    chosen (`Toggle(sources:)`). What is chosen is kept
    (`UserSettings.exportedSectionsKey`, in `UserDefaults`): somebody who shares their
    plugins alone does so every time, his point too. All of them until some are chosen.
    Thirty-five layouts were drawn as mock-ups on the way, after other apps’ (Safari’s
    export sheet, Finder’s sidebar settings, Migration Assistant, VS Code’s profiles),
    and before those the choice was in a sheet behind “Modify Selection…”, and then a
    switch a row on the page, which he was no fan of. The import’s sheet still has its
    switches, under “Select all”. The panel that asks where to save is a sheet of the
    window, and is not shown while another is up or closing.
  - **The announcements’ cards have a little light over their colour** from the leading
    top corner (`sheen`, white at 7% to none), which he asked for as a subtle gradient. A
    faint purple for the plugins’ card was tried the same hour and put back.
  - **The file** is JSON, `{"figmod": 1, "version", "settings": {…}, "app": {…}}`:
    `settings` has the settings file’s own keys and `app` the app’s preferences that go
    with a section. So a value is checked by the reading the settings file has
    (`InterfaceSettings.read`), and by the proxy after it. A file of a later `figmod`
    number is refused; unknown keys in one of this number are passed over and said.
  - **A section is what a page sets**, written whole and taken whole (`SetupSection`, in
    `Models/Setup.swift`): Appearance, Toolbar, AI Features, Accessibility, Cursor,
    Selection, Guides, Plugins (which are on, and their options) and Shortcuts (with
    Figma’s keyboard layout and “Number keys skip Home”). Not in a file: `reloads`; how
    the app runs on this Mac (login, menu bar, enable at launch, the welcome); favorite
    fonts, which are in Figma’s storage.
  - **Whatever is added later is in a setup**, which the owner asked for outright:
    - A plugin and its options need nothing: they are in `plugins`.
    - **A new key of the settings file must be put in a section** (`SetupSection.keys`) or
      among `unshared`. `SetupExchange` checks, as the app starts, that the keys
      `InterfaceSettings.stored` writes are those the sections name, and a debug build
      stops there (`assert`) when they are not.
    - A preference kept in `UserDefaults` that is part of how Figma is set up is added to
      its section’s `preferences` by hand: the check cannot see those.
  - **`InterfaceSettings` reads and writes in one place each**, for this: `stored` is
    what the file holds (what `save()` writes, and what a setup is made of), and `read`
    sets every setting from that (what `init` did, with each setting’s default now where
    it is declared). `take(_:)` is `read` and one save, told once. `init(reading:)` is
    settings to be looked at and never kept, which is how the sheet says what a setup
    would give before it is taken: the same reading, so what it says is what is got.
  - **Before an import or a reset the settings are kept** whole
    (`Application Support/Figmod/settings.before-import.json`), and the Reset card offers
    to put them back, once: the file goes with the restoring.
  - **Reset** (21 December 2026), a third card on the page, the owner’s ask and the place
    agreed with him (macOS has “Transfer or Reset” as one page): “Reset all settings”
    asks first, keeps the settings, and puts every section back to Figma’s own
    (`SetupExchange.reset`: the settings read from a file with nothing in it). What a
    setup holds is what is reset. Left as they are: Figma’s keyboard layout, which Figma
    keeps on the user’s account, `reloads`, and how the app runs on this Mac. The row
    that restores is a plain card under this one, for an import’s too: it was in the
    Import card. The card is set out as the reload notice is, a sign, the words and the
    button, in the colours of an error card he sent a picture of, sampled: a plate of
    `#301F22` (`PageSection`’s `tint`) and a red octagon of `#E94640`, with no border.
    Red at the amber notice’s 14% read as maroon to him, and at 32% was not what he
    wanted either.
    Tried on the owner’s live settings by the app’s own buttons: Cancel changes nothing,
    Reset gives every section its default with the layout and `reloads` kept, and
    Restore is back to the file as it was, key for key.
  - **The sheet** (`SetupImportSheet`, set out as a plugin’s options are) is on the
    window’s root, so a file opened from Finder shows it over whatever page is up. A
    switch a section the file has, each with what it holds (`SetupSection.summary`) and
    “Same as yours” where taking it changes nothing; under them, plugins the file names
    that this app has not, which are left out, and a file from a newer Figmod.
  - **The file type** is declared in `Info.plist` as Figma declares its own: an exported
    type (`com.frmwrk.figmod.setup`, “Figmod Setup”, conforming to `public.data`) and a
    document type the app owns, **with no icon named**. macOS then draws the icon: a
    page, the app’s icon on it, the extension in capitals in the system’s type. The owner
    asked for “this exact file icon with exact font” from a picture of a `.fig` file,
    which is the system’s doing and not Figma’s artwork (its `Info.plist` names no icon
    either). `public.data` and not `public.json`, so that Finder shows that icon and not
    a picture of the file’s text. `application(_:open:)` hands the file to the exchange;
    one that starts the app comes before the app has finished launching.
  - **Tried in the built app**, by its own buttons through accessibility (the app’s own
    window, not Figma’s): the system’s icon and type for a file; a file opened with the
    app running; Cancel; an import of two sections of three, the third untouched; Restore,
    back to the byte; an import of all, a plugin the app has not left out; five files that
    are no setup, each refused and said; one of wrong values, which gives defaults for its
    sections and nothing outside them; an export, every key but `reloads` and equal to
    the settings file. **Not run**: a setup that changes every section taken into the
    owner’s live settings, which would have set his Figma’s keyboard layout, kept on his
    account.
- The Shortcuts page has “Number keys skip Home” under the keyboard layout
  (`UserSettings.tabNumbersSkipHomeKey`, in `UserDefaults`: it is the app’s own doing, and
  no page reads it). `TabHotkeys` is what it turns on.
- The Shortcuts page lists Figma’s own shortcuts from `Resources/FigmaShortcuts.json`: the rows
  of Figma’s shortcut panel that are single actions, the defaults of every action under each
  layout, and Figma’s table of Mac input sources. It was written from three things read in
  Figma’s page (the panel’s rows by their React props, the shortcut table after
  `Fullscreen.reloadShortcuts(layout)` for each layout, and the input-source table in its
  bundle), and wants writing again when Figma changes its shortcuts. A shortcut another listed
  action has is offered to be taken; one a Figma action outside the list has is refused.
  `ShortcutRecorder` reads the key press from the app’s own events ahead of the menus. A search
  marks what it finds in the system’s colour for a found word (`String.marked`, in
  `SearchMark.swift`), on this page and on the plugins’ cards.
- A tooltip is shown in a window of its own over the app’s (`FloatingTooltip`), never drawn in
  the page: in the page it is cut off under the sidebar, under the title bar and at the
  window’s edge. It keeps to the screen, and its point stays over what it is for.
- A choice among a few pictures is a `ThumbnailPicker`: the theme and the toolbar’s position.
  It is the system’s Appearance picker, measured, and a radio group to VoiceOver.
- The Toolbar page’s editor (`ToolbarEditor`) drags with one gesture on the whole editor, not
  one per item: an item changes parents as it crosses between the toolbar and the hidden
  tools, and a gesture of its own would end there. The arrangement is written once, on release.
- The editor’s toolbar is drawn smaller to fit its canvas, down to three quarters, and past
  that keeps its margins while its tools scroll inside it with their ends fading, as in Figma.
  It is scaled with `scaleEffect`: the frames the editor measures for hit-testing include the
  scale. Its full width is the sum of parts each measured by itself (Move, the row of tools,
  the mode switcher). Worked out from the card as it was laid out, it fed back into that
  layout and the app span at 100% CPU: after a change to this layout, look at the CPU.
- The toolbar is drawn there as Figma draws it (`ToolbarIsland`): Figma’s sizes and shadows,
  measured, its own icons (the `FigmaIcons` assets, taken from its page) and the colours it
  will have under the user’s theme and accent (`FigmaLook`). Those come from running the
  bundled `payload/figmod-apply.js` in JavaScriptCore, so the app and the page cannot differ.
- In dark mode the window is page #101010 and sidebar #1A1A1A (`darkModeBackground`). The
  selected sidebar row is grey, never the accent (`SidebarFocusRefusal`). Page icons are
  `SidebarIcon` tiles.

## General

- **User-facing text uses the typographic apostrophe ’ (U+2019), not the straight one.** That is
  app strings, command-line output, README and docs prose. The straight ' stays where it is
  syntax or typed literally.
- Never commit `proxy/cert/`, `app/build/`, `app/Vendor/` or `app/Local.xcconfig`. The last
  holds the signing team of whoever is building, which `app/Support/Signing.xcconfig` reads
  if it is there; without it the app is signed to run on that Mac alone.
