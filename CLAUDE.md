# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Figmod is a UI and UX client mod for the **Figma desktop app**. Figma’s app is an Electron
shell that loads its interface from figma.com; Figmod runs a local proxy that injects a
stylesheet and a script into those pages. Nothing in `Figma.app` is modified: no bundle
patching, no re-signing. That is a hard rule from the owner, not a preference.

Remote: `https://github.com/madebyfrmwrk/Figmod` (private).

```
proxy/figmod-proxy.js    the injecting proxy (plain Node, no dependencies)
payload/figmod.css       themes, accent mapping, tab-strip rules, the off-switch button
payload/figmod-apply.js  settings -> attributes on <html> + the accent's colour ramp
payload/figmod.js        canvas bridge, apply at load, 1 s settings poll, toolbar buttons, off switch
payload/figmod-tools.js  the toolbar's tools and actions: where Figma keeps each, and its icon
scripts/dev.sh           start/stop the proxy and relaunch Figma through it
assets/                  README banner and logo artwork
app/                     the Mac app (Swift 6, SwiftUI, XcodeGen). Local only: it is in
                         .gitignore and is not part of this repository
```

There is no build step and no test suite for the proxy and payload. Check changes with
`node --check <file>` and by running them against Figma.

## How it fits together

- **Proxy.** MITMs `www.figma.com` and `figma.com` only, with a self-signed certificate that
  Figma is told to accept by its public-key pin (`--ignore-certificate-errors-spki-list`).
  Everything else is tunnelled blind; WebSockets are forwarded untouched. HTML documents get
  the payload before `</head>`. The payload files and the settings file are read fresh on every
  use, so editing them needs a page reload at most, never a proxy restart.
- **Settings.** One JSON file,
  `{"theme":"default"|"darker"|"oled"|"custom","themeColor":"#rrggbb"|null,"accent":"#rrggbb"|null,"toolbar":[item…]|null,"toolbarWithoutMenus":[group…],"toolbarWithoutModes":[mode…],"toolbarPosition":"bottom"|"top"|"left"|"right","toolbarDocked":bool,"showToolbarMessage":bool,"toolbarMessage":string,"shortcuts":{action:shortcut|null},"keyboardLayout":layout|null}`,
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
- **Actions with buttons.** What Figma’s menus and shortcuts do (959 named actions; the table
  is in its bundle) goes through one dispatcher. `Fullscreen.triggerAction` reaches only the
  actions the C++ side handles, so `figmod.js` takes Figma’s module loader (an empty chunk
  pushed on `rspackChunk_figma_web_bundler` is handed it) and finds the dispatcher and the
  “can this be done now” test in the modules that mention `reportUnregisteredTrigger`, by the
  shape of their bodies. Not found, actions get no buttons. A switch’s state is read from the
  bindings (`AppStateTsApi.editorPreferences().renderRulers` and the like); neither it nor
  what can be done shows in the page, so both are polled while an action has a button.
  Shortcut text came from Figma’s own map (a jotai atom), and is static in the tools file.
- **Toolbar message.** It makes the toolbar’s wrapper (`design-toolbelt-wrapper`) a card, with
  the line under the toolbar, so the toolbar sits higher than Figma thinks. What Figma stands
  over the toolbar by the toolbar’s height (a number in its code, not a measurement) would
  land on the card: the bar of options for a tool or a selection, and its short messages. The
  stylesheet moves those up by what the card adds. The Actions panel measures the wrapper and
  needs nothing. The line is on the side of the toolbar that faces the edge it is at: over a
  toolbar at the top, and down the outside of one that stands, read from the foot on the left
  and from the top on the right. The message is the user’s text and goes into the page twice,
  escaped each time: as JSON in a script (`<` as `\u003c`) and as a CSS string.
- **Toolbar position.** Figma holds the toolbar in a strip fixed across the foot of the window
  (`positioned-design-toolbelt`), 12px clear, which centres it. The stylesheet has that strip at
  the top, or down a side of the canvas, where every row in the toolbar becomes a column and
  Figma’s own surface (two halves it slides to the row’s width) gives way to a fill on the
  toolbar. The canvas’s sides are taken with CSS anchors, from the box Figma lays over the
  canvas and from the right panel: Figma’s `--left-panel-width` and its like stay as they were
  when the panels are folded away. Docked, the 12px and the corners go. What Figma stands on
  the toolbar it places by numbers for a 48px toolbar at the foot, so each is put right in the
  stylesheet: the bar of options, the short messages (which need a toolbar that shows), the
  Actions panel (anchored to the wrapper) and, beside a toolbar that stands, a tool’s menu. A
  tooltip’s side Figma reads from attributes on its target (`data-tooltip-show-above`, which
  everything in the toolbar has, and `-left`, `-right`), and holds it inside the window without
  turning it; `figmod.js` changes those on Figma’s own elements too, marks what it changed, and
  puts them back. Not looked at: Draw and Motion mode’s own rows down a side, and the banners
  Figma can stand on the toolbar (a view-only file, the Dev Mode offer).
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
- Figma allows one instance, whatever `--user-data-dir` says. Testing a launch change means
  quitting the running Figma, so say so before doing it.
- Window captures are in the display’s colour space (Display P3 here). Convert to sRGB before
  comparing colours; greys are unaffected.
- Stop only processes you started, by PID. Never `pkill` by name.

## The Mac app (local only)

`app/` is not in the repository. Build it with
`cd app && xcodegen generate && xcodebuild -project Figmod.xcodeproj -scheme Figmod -derivedDataPath build build`.
It bundles `proxy/figmod-proxy.js` and `payload/`, so rebuild after changing either.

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
  The binary is copied to `Contents/MacOS/node` as the Node.js project signed it. Do not let
  Xcode re-sign it: that drops the entitlements its JIT needs.
- **First run.** Until the user has been through it (`OnboardingVersion`, a `UserDefaults`
  flag), the main window shows `WelcomeView` in place of its pages, over
  `WelcomeBackdropWindow`: the dark gradient that rises across the display and on out, taken
  from `~/anypip`. "Get started" sets the flag and shows the pages; it does not enable
  Figmod, which the user does from the Home page. To see it again:
  `defaults delete com.frmwrk.Figmod figmod.onboarding.completedVersion`.

- `FigmodController` holds the status the UI shows; `ProxyEngine` does the blocking work on
  its own queue. The status follows the real processes: “Running with Figmod” only once Figma
  is the proxy’s child, “Waiting for Figma” while enabled with Figma closed.
- The UI keeps to the system’s look: `NavigationSplitView`, system controls, fills and colours,
  Liquid Glass from the system on macOS 26+ (`glassButtonStyle` falls back to bordered buttons
  before that). No custom palettes or control styles; the owner rejected a lookalike theme.
- The menu bar is Quit, Close and the Edit menu (`FigmodApp`); the other standard commands are
  removed. A text field has cut, copy, paste, select all and undo only from the Edit menu’s
  key equivalents: without that menu ⌘V in a field does nothing. Every text input in the app
  must take them, so the menu stays.
- Pages are built with `PageLayout`, `PageSection` and the row views in
  `Sources/UI/PageLayout.swift`, not a `Form`: a grouped form caps its width at 704pt.
- A change to the settings brings Figma up behind the window (`revealFigma`), by handing it
  the front for a moment. Never while a text field has the focus: a key typed in that moment
  would go to Figma, and into the owner’s document.
- A click anywhere outside the text field being edited ends the editing (`MainWindow`, in
  `MainWindowController.swift`). AppKit by itself leaves the field focused, which also keeps
  Figma from being brought up for the changes that follow.
- The Shortcuts page lists Figma’s own shortcuts from `Resources/FigmaShortcuts.json`: the rows
  of Figma’s shortcut panel that are single actions, the defaults of every action under each
  layout, and Figma’s table of Mac input sources. It was written from three things read in
  Figma’s page (the panel’s rows by their React props, the shortcut table after
  `Fullscreen.reloadShortcuts(layout)` for each layout, and the input-source table in its
  bundle), and wants writing again when Figma changes its shortcuts. A shortcut another listed
  action has is offered to be taken; one a Figma action outside the list has is refused.
  `ShortcutRecorder` reads the key press from the app’s own events ahead of the menus.
- A tooltip is shown in a window of its own over the app’s (`FloatingTooltip`), never drawn in
  the page: in the page it is cut off under the sidebar, under the title bar and at the
  window’s edge. It keeps to the screen, and its point stays over what it is for.
- A choice among a few pictures is a `ThumbnailPicker`: the theme and the toolbar’s position.
  It is the system’s Appearance picker, measured, and a radio group to VoiceOver.
- The Toolbar page’s editor (`ToolbarEditor`) drags with one gesture on the whole editor, not
  one per item: an item changes parents as it crosses between the toolbar and the hidden
  tools, and a gesture of its own would end there. The arrangement is written once, on release.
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
- Never commit `proxy/cert/` or anything under `app/`.
