# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Figwasp is a UI and UX client mod for the **Figma desktop app**. Figma’s app is an Electron
shell that loads its interface from figma.com; Figwasp runs a local proxy that injects a
stylesheet and a script into those pages. Nothing in `Figma.app` is modified: no bundle
patching, no re-signing. That is a hard rule from the owner, not a preference.

Remote: `https://github.com/madebyfrmwrk/Figwasp` (private).

```
proxy/figwasp-proxy.js    the injecting proxy (plain Node, no dependencies)
payload/figwasp.css       themes, accent mapping, tab-strip rules, the off-switch button
payload/figwasp-apply.js  settings -> attributes on <html> + the accent's colour ramp
payload/figwasp.js        canvas bridge, apply at load, 1 s settings poll, off switch
scripts/dev.sh            start/stop the proxy and relaunch Figma through it
assets/                   README banner and logo artwork
app/                      the Mac app (Swift 6, SwiftUI, XcodeGen). Local only: it is in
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
- **Settings.** One JSON file, `{"theme":"default"|"darker"|"oled","accent":"#rrggbb"|null}`,
  named by `FIGWASP_SETTINGS`. The proxy validates it (anything invalid is stock Figma), inlines
  it into the page as `window.__FIGWASP__.settings` and serves it at `/__figwasp/settings`.
  The Mac app writes `~/Library/Application Support/Figwasp/settings.json`.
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
- **Pinned tokens.** `--color-fsCanvasDefaultFill`, `--color-fsFrameDefaultFill` and
  `--color-fsShapeDefaultFill` stay at Figma’s values under every theme. They are the fills
  given to new pages, frames and shapes, and a theme must never change what is written into a
  document.
- **Tab strip.** It is `file://…/app.asar/shell.html`, a page of Figma’s own that the proxy
  never sees. With `FIGWASP_FIGMA` set, the proxy launches Figma itself with
  `--remote-debugging-pipe` (fd 3 in, fd 4 out, NUL-delimited JSON) and gives that page the
  stylesheet and settings. Only shell pages are attached to. Figma strips
  `--remote-debugging-port`, and its Electron fuses disable `NODE_OPTIONS` and `--inspect`.
  The strip’s fill goes on the bar element (`:has(> .tabContainer)`), not on `.tabContainer`,
  which overlaps the bar’s bottom border by a pixel.
- **Lifetime.** Figma is the proxy’s child and exits when the proxy does; the proxy exits when
  Figma does. A Figma that relaunches itself (an update, a changed setting) inherits the old
  arguments but not the pipe, and points at a proxy that is gone. The Mac app handles this: once
  enabled it waits for any Figma launch and relaunches it through a new proxy. The proxy
  listens on any free port (`FIGWASP_PORT=0`) and passes `--proxy-server` to Figma itself.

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
`cd app && xcodegen generate && xcodebuild -project Figwasp.xcodeproj -scheme Figwasp -derivedDataPath build build`.
It bundles `proxy/figwasp-proxy.js` and `payload/`, so rebuild after changing either.

- `FigwaspController` holds the status the UI shows; `ProxyEngine` does the blocking work on
  its own queue. The status follows the real processes: “Running with Figwasp” only once Figma
  is the proxy’s child, “Waiting for Figma” while enabled with Figma closed.
- The UI keeps to the system’s look: `NavigationSplitView`, system controls, fills and colours,
  Liquid Glass from the system on macOS 26+ (`glassButtonStyle` falls back to bordered buttons
  before that). No custom palettes or control styles; the owner rejected a lookalike theme.
- Pages are built with `PageLayout`, `PageSection` and the row views in
  `Sources/UI/PageLayout.swift`, not a `Form`: a grouped form caps its width at 704pt.
- In dark mode the window is page #101010 and sidebar #1A1A1A (`darkModeBackground`). The
  selected sidebar row is grey, never the accent (`SidebarFocusRefusal`). Page icons are
  `SidebarIcon` tiles.

## General

- **User-facing text uses the typographic apostrophe ’ (U+2019), not the straight one.** That is
  app strings, command-line output, README and docs prose. The straight ' stays where it is
  syntax or typed literally.
- Never commit `proxy/cert/` or anything under `app/`.
