<p align="center">
  <img alt="Figmod: Make Figma yours." src="assets/figmod-banner.png" width="100%">
</p>

<p align="center">
  An open-source UI and UX client mod for the Figma desktop app on Mac.
</p>

<p align="center">
  <a href="#about">About</a> &middot;
  <a href="#what-it-does">What it does</a> &middot;
  <a href="#plugins">Plugins</a> &middot;
  <a href="#install">Install</a> &middot;
  <a href="#build-the-app">Build</a> &middot;
  <a href="#how-it-works">How it works</a> &middot;
  <a href="#limits">Limits</a> &middot;
  <a href="#contributing">Contributing</a> &middot;
  <a href="#sponsor">Sponsor</a> &middot;
  <a href="#license">License</a>
</p>

<div align="center">

[![macOS 14+][macos-badge]][macos-url]
[![Swift 6][swift-badge]][swift-url]
[![License MIT][license-badge]][license-url]
[![Website][site-badge]][site-url]

</div>

## About

Figmod changes how the Figma desktop app looks and works: themes, an accent colour and corners of your choosing, a toolbar you arrange, shortcuts of your own, and plugins that anyone can write.

Figma’s desktop app is an Electron shell that loads its interface from figma.com. Figmod sits between the two as a local proxy and adds its own stylesheet and script to the pages Figma loads. Nothing in `Figma.app` is modified, so there is no re-signing and no re-login, and it keeps working across Figma updates.

This repository holds all of it: the proxy, the payload it injects, the plugins, and the Mac app that runs them and provides the settings window.

<p align="center">
  <a href="https://youtu.be/5hO0VsLPISE"><img alt="Watch the Figmod trailer on YouTube" src="assets/readme/trailer.jpg" width="100%"></a>
</p>

## What it does

<table>
  <tr>
    <td width="50%"><img alt="Switching Figma’s theme from the Appearance page" src="assets/readme/themes.gif"><br><b>Themes and accent colour</b></td>
    <td width="50%"><img alt="Moving the toolbar to the left side of the canvas" src="assets/readme/toolbar.gif"><br><b>A toolbar you arrange</b></td>
  </tr>
  <tr>
    <td width="50%"><img alt="Giving Figma’s cursors an orange colour" src="assets/readme/cursor.gif"><br><b>Cursor size and colour</b></td>
    <td width="50%"><img alt="Recording a new shortcut for Rulers" src="assets/readme/shortcuts.gif"><br><b>Your own keyboard shortcuts</b></td>
  </tr>
  <tr>
    <td width="50%"><img alt="Giving the selection an orange colour of its own" src="assets/readme/selection.gif"><br><b>Selection colour</b></td>
    <td width="50%"><img alt="Hiding all of Figma’s AI features at once" src="assets/readme/ai.gif"><br><b>AI features out of the way</b></td>
  </tr>
</table>

- **Themes.** Darker and OLED, for Figma’s dark mode, or a colour of your own: the panels take it, and text, icons and outlines turn dark on a light colour and stay white on a dark one. A theme puts a Figma that is in light mode into dark mode. Default is stock Figma, untouched.
- **Accent colour.** Replaces Figma’s blue in the design editor: buttons, selected rows and tools, and on the canvas the selection outline, handles, size badge and ruler highlight.
- **Corner radius.** Figma’s controls and boxes can be sharp, every corner square, or rounded, with fields and buttons as pills and larger corners on menus and dialogs. What is round by nature stays round: an avatar, a switch, a radio button.
- **Menus.** Figma’s menus follow the theme, or are black, white or a colour of your own: right-click menus, dropdown lists and the main menu take it, with dark text on a light colour and white on a dark one. Under Darker, or a custom theme darker than Figma’s own, they keep the lightness Figma has menus at, or are half a step below the panels where that is darker: a whole step below such panels, where Figma has them, is next to black.
- **Tab strip.** The strip above the editor follows the theme too.
- **Toolbar.** The design editor’s toolbar shows what you choose, in the order you choose. A tool that Figma keeps in a group’s menu can have a button of its own, and a group can be shown without its menu. Things Figma does from its menus can have buttons too: the View menu’s switches, zoom, undo and redo, what it does to a selection, and its panels. Dividers and spaces go between them, and the toolbar can sit in a card over a line of your own text. It can be at the top of the window, or stand down the left or the right of the canvas, and can be docked against the edge it is at, and span it. A toolbar with more tools than the canvas has room for scrolls, and does not run over Figma’s panels. It can also be hidden altogether, with its tools still on their shortcuts.
- **Text size.** The text of Figma’s interface can be larger, up to 16px where Figma’s own is 11px: its panels, menus, tooltips and tab titles. The canvas is not scaled, as it is by Figma’s interface scale.
- **Bold text.** The same text can be heavier, on its own or with a larger size.
- **Cursor.** The cursors Figma draws over its canvas can be up to four times their size, and take a fill and an outline colour of your own, as the Mac’s pointer does. The Mac’s own cursors can stand in for Figma’s, where it has them.
- **Selection.** What is selected on the canvas can have a colour of its own, apart from the accent: its outline, its handles, the plate its size is on and what else the canvas draws in that colour. Or it can be not drawn at all, while it stays selected.
- **Ruler guides.** The guides dragged out of the rulers can have a colour of your own in place of Figma’s red.
- **Keyboard shortcuts.** Figma’s actions can have shortcuts of your own, or none, and Figma’s own menus and tooltips show them. Figma’s keyboard layout can be set from the app too, and ⌘1 can be made your first tab, where Figma has it be Home.
- **AI features.** Figma’s AI features can be hidden, all of them or one by one: Agents and its mark beside a selection, the suggestions of AI tools, the image and text tools, Rename layers, Add interactions, visual search, Figma Make, the MCP section and the prompt at the top of Home.
- **Plugins.** Smaller additions, each one a folder of this repository that anyone can write, and each turned on by itself. They are [listed below](#plugins).
- **Setups.** The settings can be saved to a `.figmod` file, to send to someone or to open on another Mac, and a file opened in the app is taken a part at a time: its theme without its shortcuts, say. What was there before can be put back, and every setting can be returned to Figma’s own at once.
- **Loading mark.** While a file loads, Figmod’s mark is drawn where Figma’s logo is.
- **Live changes.** A change to the settings file reaches an open Figma as it is made, without a reload.

## Plugins

Smaller additions to Figma, each turned on by itself on the app’s Plugins page. These come with the app:

<table>
    <tr>
    <td width="33%" valign="top"><img alt="Stroke and Effects collapsed over an open Selection colors section" src="plugins/collapsible-sections/preview.png"><br><b>Collapsible sections</b><br>Click a section’s title in the right panel to collapse it, and again to expand it. What you collapsed stays collapsed in every file.</td>
    <td width="33%" valign="top"><img alt="Four corner fields and a Corner smoothing slider under Opacity and Corner radius" src="plugins/corner-settings/preview.png"><br><b>Corner settings up front</b><br>A field for each corner and the corner smoothing slider, in the Appearance section at all times, where Figma keeps each behind a button.</td>
    <td width="33%" valign="top"><img alt="The Layers panel’s heading with Expand and Collapse side by side" src="plugins/expand-layers/preview.png"><br><b>Expand layers</b><br>A button in the Layers panel that expands every layer, and ⌥⇧L for it, beside Figma’s that collapses them. Each is dimmed while it has nothing to do.</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img alt="The Comments panel’s menu with Copy all as Markdown, Copy all as CSV and two to save" src="plugins/export-comments/preview.png"><br><b>Export comments</b><br>Copies or saves a file’s comments as Markdown or CSV, from the menus of the Comments panel: every comment, one thread or one reply.</td>
    <td width="33%" valign="top"><img alt="The Export section with a row set to SVG" src="plugins/export-defaults/preview.png"><br><b>Export defaults</b><br>The Export section’s “+” adds the format and size you choose for what is selected, where Figma always adds PNG at 1x.</td>
    <td width="33%" valign="top"><img alt="A row’s format menu with WebP, AVIF and more after Figma’s own" src="plugins/export-formats/preview.png"><br><b>Extended export options</b><br>Adds WebP, AVIF, TIFF, BMP, HEIC and HEIF to the formats of the Export section. With the Figmod app only.</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img alt="A row’s format menu, all of it, open above the row" src="plugins/export-menu/preview.png"><br><b>Whole export menu</b><br>Opens a row’s format menu in the Export section with every format in view, above the row or over it, where Figma cuts it short and has it scroll.</td>
    <td width="33%" valign="top"><img alt="The Export section’s button reading Export hero-section" src="plugins/export-names/preview.png"><br><b>Clean export names</b><br>Saves exported files under clean names: lowercase, with hyphens or underscores for spaces and symbols. Hero Section@2x.png becomes hero-section@2x.png.</td>
    <td width="33%" valign="top"><img alt="The font picker with a star beside each font" src="plugins/favorite-fonts/preview.png"><br><b>Favorite fonts</b><br>Star fonts in the font picker, and see only the ones you starred.</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img alt="A search for “iphone 16” over the sizes for a new frame" src="plugins/frame-search/preview.png"><br><b>Frame size search</b><br>A search over the sizes Figma offers for a new frame, in every group at once, by name or by size.</td>
    <td width="33%" valign="top"><img alt="The Export section with its Preview under the button" src="plugins/hide-export-preview/preview.png"><br><b>Hide the export preview</b><br>Takes the Preview out from under the Export section’s button in the right panel. The export settings and the button stay.</td>
    <td width="33%" valign="top"><img alt="The help button over the last rows of the Design panel" src="plugins/hide-help/preview.png"><br><b>Hide the help button</b><br>Takes the round “?” button off the bottom right of the editor and of Home. Help stays in Figma’s Help menu.</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img alt="The icon of an EPS file on the canvas" src="plugins/eps-import/preview.png"><br><b>Import EPS</b><br>An EPS file dropped on the canvas, or pasted, comes in as vectors, where Figma says the file failed to import. Figmod reads the PostScript itself, on the Mac.</td>
    <td width="33%" valign="top"><img alt="The icon of a PDF file" src="plugins/pdf-import/preview.png"><br><b>Import PDF</b><br>A PDF dropped on the canvas, or pasted, comes in a frame a page, as vectors and text that can be edited, where Figma says PDF import is not supported. Figmod reads the file itself, on the Mac.</td>
    <td width="33%" valign="top"><img alt="Two groups of layers tinted blue and green in the Layers panel" src="plugins/layer-colors/preview.png"><br><b>Layer colors</b><br>Gives a layer a color from its right-click menu, and tints it and everything inside it in the Layers panel. The color is kept in the file.</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img alt="The Layers panel with lines joining nested layers" src="plugins/layer-guides/preview.png"><br><b>Layer indent guides</b><br>Lines in the Layers panel that show how deep each layer is nested.</td>
    <td width="33%" valign="top"><img alt="A tooltip with the whole of a long layer name" src="plugins/layer-names/preview.png"><br><b>Full layer names</b><br>Point at a layer whose name runs out of the Layers panel to see all of it.</td>
    <td width="33%" valign="top"><img alt="A locked layer and a hidden one, tinted in the Layers panel" src="plugins/layer-states/preview.png"><br><b>Hidden and locked layers</b><br>Marks the layers that are hidden or locked in the Layers panel, so they are easy to spot.</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img alt="“3 words · 18 characters” over the toolbar, for a selected text layer" src="plugins/letter-count/preview.png"><br><b>Letter count</b><br>Counts the words and characters of the text you select, or of all the text in what you select.</td>
    <td width="33%" valign="top"><img alt="A bar along the foot of the open tab" src="plugins/memory-meter/preview.png"><br><b>Memory meter</b><br>Shows on a file’s tab how much of its memory is used, long before Figma warns that it is running out.</td>
    <td width="33%" valign="top"><img alt="The Layout section with Min width, Min height, Max width and Max height under Resizing" src="plugins/min-max/preview.png"><br><b>Always show min and max</b><br>Keeps a layer’s min and max width and height in view in the Design panel’s Layout section, where Figma puts them away until asked.</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img alt="A search for “home” under the Pages heading, over the pages found" src="plugins/page-search/preview.png"><br><b>Page search</b><br>A search over a file’s pages, by name, in a field under the Pages heading, with ⌥⌘F to go to it. A click or Return goes to a page found.</td>
    <td width="33%" valign="top"><img alt="The Export section at the foot of the panel, a Fill row running under it" src="plugins/pinned-export/preview.png"><br><b>Pinned export section</b><br>Keeps the Export section at the foot of the right panel, in view however far up the panel is scrolled.</td>
    <td width="33%" valign="top"><img alt="Present and Preview as two buttons beside Share" src="plugins/prototype-buttons/preview.png"><br><b>Present and Preview buttons</b><br>Present and Preview at the top of the right panel as buttons of their own, in place of Figma’s play button.</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img alt="A tooltip over a button of the right panel" src="plugins/quiet-panel/preview.png"><br><b>No tooltips in the right panel</b><br>Stops the tooltips that come up over the right panel’s controls. Tooltips everywhere else stay.</td>
    <td width="33%" valign="top"><img alt="A Selection fonts section that lists three fonts" src="plugins/selection-fonts/preview.png"><br><b>Selection fonts</b><br>Lists the fonts used in what you select, in the Design panel, and selects the layers that use one.</td>
    <td width="33%" valign="top"><img alt="⌘ and D shown in a corner of the canvas" src="plugins/show-keys/preview.png"><br><b>Show keys</b><br>Shows each shortcut and click as you make it, for anyone watching your screen.</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img alt="Tabs with their teams’ pictures before their names" src="plugins/team-tabs/preview.png"><br><b>Team pictures in tabs</b><br>Shows the team’s picture on each tab, to tell files of different teams apart.</td>
    <td width="33%" valign="top"><img alt="The Variables window with every other row shaded" src="plugins/variable-stripes/preview.png"><br><b>Striped variables</b><br>Shades every other row of the Variables window, so a value is easier to follow across to its name.</td>
    <td width="33%" valign="top"><img alt="A frame round the canvas with a “Version history” label on its top edge" src="plugins/history-frame/preview.png"><br><b>Version history frame</b><br>Puts a frame in the accent color round the canvas while a file is in version history, with a label that says so.</td>
  </tr>
</table>

A plugin is a folder of [`plugins/`](plugins): a manifest that says what it is, who wrote it and which options it has, and a stylesheet, a script, or both. The Mac app lists them on its Plugins page, a card each, with a button to enable it and the plugin’s options, drawn from the manifest.

Plugins are written by whoever wants one, sent as pull requests, read before they are merged, and shipped inside the app. None is downloaded: what a plugin can do in Figma’s pages is what the code in this repository does. One that is off runs nothing.

[`plugins/README.md`](plugins/README.md) is the guide: the manifest, how a stylesheet and a script are written, how to try one against Figma, and the rules a plugin keeps.

## Install

Download the Mac app from [figmod.dev](https://figmod.dev) or from this repository’s [releases](https://github.com/madebyfrmwrk/Figmod/releases). It needs macOS Sonoma or later and the Figma desktop app, or Figma Beta, and nothing else: Node.js is inside it. Where a Mac has both, Figmod runs both, or the one you choose.

Open it and click Enable Figmod: Figma restarts through it. The app keeps itself up to date, looking for a new version once a day, or at once from Check for Updates in its menu.

For help, see [figmod.dev/help](https://figmod.dev/help).

<a href="https://youtu.be/TiGd65uR98o"><img alt="Watch the full walkthrough on YouTube" src="assets/readme/walkthrough.jpg" width="100%"></a>

[Watch the full walkthrough](https://youtu.be/TiGd65uR98o): every page of the app, in eleven minutes.

## Build the app

The app is in `app/`: Swift 6 and SwiftUI, with its Xcode project written by [XcodeGen](https://github.com/yonaskolb/XcodeGen) from `app/project.yml`. It needs Xcode 26 and XcodeGen.

```bash
cd app
scripts/fetch-node.sh    # once: downloads the pinned Node.js builds into app/Vendor and checks them
xcodegen generate
xcodebuild -project Figmod.xcodeproj -scheme Figmod -derivedDataPath build build
open build/Build/Products/Debug/Figmod.app
```

With no signing team the app is signed to run on your Mac alone, which is all a build from source needs. To sign it with a team of your own, see `app/Support/Signing.xcconfig`. The app bundles the proxy’s two scripts, `payload/` and `plugins/`, so build again after changing any of them.

## Run the proxy by itself

The proxy and the payload run without the app, which is the quickest way to work on them. That needs macOS, Node.js, OpenSSL and the Figma desktop app.

```bash
scripts/dev.sh start   # start the proxy and relaunch Figma through it
scripts/dev.sh stop    # stop the proxy and relaunch Figma as shipped
```

The first start generates a self-signed certificate in `proxy/cert/`. Figma is launched with that one certificate pinned, so it still validates every other site.

Settings are read from a JSON file named by `FIGMOD_SETTINGS`:

```bash
echo '{"theme":"oled","themeColor":null,"accent":"#ff24bd"}' > ~/figmod.json
FIGMOD_SETTINGS=~/figmod.json scripts/dev.sh start
```

`theme` is `default`, `darker`, `oled` or `custom`; `themeColor` is the `#rrggbb` the custom theme uses; `accent` is `#rrggbb` or `null` for Figma’s own blue; `cornerRadius` is `sharp`, `default` or `rounded`; `menuTheme` is `match`, for menus as the theme has them, `oled`, `white` or `custom`, and `menuColor` is the `#rrggbb` the custom one uses. A missing or invalid file means stock Figma.

Eleven more keys arrange the toolbar. `toolbar` lists the items it shows, in order, or is `null` for Figma’s own, which is `move`, `frame`, `shape`, `pen`, `text`, `code`, `comment`, `actions` and `modes`. The first seven are groups: a tool with a menu of others, and each of those can be listed as well, for a button of its own: `hand`, `scale`, `section`, `slice`, `line`, `arrow`, `ellipse`, `polygon`, `star`, `media`, `pencil`, `text-path`, `spec`, `sticky`, `annotation` and `measurement`. Figma keeps `move` first and `modes` last. The actions that can be listed are in `payload/figmod-tools.js` (`rulers`, `zoom-fit`, `undo`, `component`, `libraries` and the rest), and `divider-1`, `spacer-1` and their like put a line or a gap between two items. `toolbarWithoutMenus` lists the groups to show as their one tool, with no menu. `toolbarWithoutModes` lists the modes to leave out of the mode switcher: `draw`, `design`, `motion` and `dev`. `showToolbarMessage` set to `true` puts the toolbar in a card over `toolbarMessage`, a line of up to 80 characters. `toolbarPosition` is `bottom`, where Figma has the toolbar, `top`, or `left` or `right` for a toolbar that stands down that side of the canvas, and `toolbarDocked` set to `true` puts it against that edge, with square corners, in place of 12px clear of it. Docked, it is as long as that edge of the canvas, with its tools in the middle, unless `toolbarSpansEdge` is `false`; across the foot or down the right, the canvas then ends at the toolbar, so its scroll bars are not under it. It keeps clear of Figma’s rulers while they are shown, 12px off them or docked against them, unless `toolbarRespectsRulers` is `false`, which leaves it over them. `toolbarMessagePosition` is the side of the toolbar the message is on: `top` or `bottom` of a toolbar that lies, `left` or `right` of one that stands, or `null` for the side that faces the edge. `hideToolbar` set to `true` shows no toolbar at all; the other ten are kept in the file for when it is shown again.

Two keys are for the keyboard. `shortcuts` gives Figma’s actions other shortcuts: `{"toggle-rulers": "Alt+Shift+9", "toggle-outlines": null}` puts Rulers on ⌥⇧9 and leaves Show outlines with none. An action is named as Figma names it and a shortcut written as Figma writes it, its modifiers (`Meta`, `Control`, `Alt`, `Shift`) and a key joined by `+`. A shortcut given takes the place of every shortcut Figma has for the action, and Figma’s own menus and tooltips show it. `keyboardLayout` is one of Figma’s layouts by its own name (`US_QWERTY`, `GERMAN`, `FRENCH_AZERTY`, `UK_MAC` and the rest), or `null` to leave Figma its choice; it is set through Figma’s own setting, which Figma keeps with the account.

`textSize` is the size of the interface’s text in px, `12` to `16`, or `null` for Figma’s own, which is 11. `boldText` set to `true` makes that text heavier: weight 600 where Figma has 450, and 700 where it has 550.

Four keys are for the cursors over the canvas, which Figma draws itself. `cursorSize` is how many times their own size they are, `1.5` to `4` in halves, or `null` for Figma’s. `cursorFill` and `cursorOutline` are `#rrggbb` for what Figma has in black and in white, or `null`. `systemCursors` set to `true` shows the system’s own cursors in place of Figma’s, wherever it has one: the arrow, the hands, the crosshair, resizing and a few more.

Three keys are for a selection on the canvas. `overrideSelectionColor` set to `true` gives it `selectionColor`, a `#rrggbb`, in place of the accent; the colour is kept in the file while it is not asked for. `hideSelection` set to `true` draws no outline, handles or size for what is selected.

`reloads` is a count: a Figma page that sees it go up loads itself again. It is there because Figma’s engine takes a few of its colours once, so a new accent or selection colour is in all of the canvas only after a reload.

`overrideGuideColor` set to `true` gives the rulers’ guides `guideColor`, a `#rrggbb`, in place of Figma’s red.

Two keys hide Figma’s AI features. `hideAI` set to `true` hides all of them. `withoutAI` lists the ones to hide while it is not: `agents`, `canvas-agents`, `suggestions`, `image-tools`, `text-tools`, `rename-layers`, `add-interactions`, `visual-search`, `make`, `mcp`, `balance` and `home-prompt`. Two of those are preferences of Figma’s own, its mark for Agents beside a selection and its suggestions of AI tools: Figmod turns the preference off through Figma’s own action, and turns back on what it turned off.

`plugins` turns plugins on and sets their options, by each plugin’s id, which is its folder’s name in `plugins/`: `{"layer-guides": {"enabled": true, "options": {"show": "hover"}}}`. A plugin that is not named is off, and an option that is not named is as the plugin’s manifest has it.

`scripts/dev.sh` launches Figma itself, which leaves the tab strip out of reach. To theme it as well, let the proxy launch Figma (see `FIGMOD_FIGMA` below).

### Proxy environment

| Variable | Meaning | Default |
|---|---|---|
| `FIGMOD_PORT` | Listen port; `0` takes any free one | `8899` |
| `FIGMOD_CERT`, `FIGMOD_KEY` | Certificate and key for figma.com | `proxy/cert/` |
| `FIGMOD_PAYLOAD` | Directory of the payload files | `payload/` |
| `FIGMOD_PLUGINS` | Directory of the plugins, a folder each | `plugins/` |
| `FIGMOD_SETTINGS` | Settings JSON | none |
| `FIGMOD_FIGMA` | Figma’s executable. The proxy launches it through itself, with the script’s own arguments, and exits when it does | not launched |
| `FIGMOD_LAUNCHER` | A program to start Figma through, given Figma’s executable and arguments as its own, which becomes Figma. The Mac app’s makes Figma answer to macOS for itself | none |

## How it works

```
Figma.app ──CONNECT──▶ figmod-proxy ──TLS──▶ figma.com
   ▲                        │
   │                        ├─ HTML documents: payload added before </head>
   │                        └─ everything else: passed through
   └── DevTools pipe ◀──────┘   (tab strip only, when the proxy launched Figma)
```

- **Proxy** (`proxy/figmod-proxy.js`). Intercepts `www.figma.com` and `figma.com` only; every other host is tunnelled blind. WebSockets are forwarded untouched, and so are figma.com’s security headers: the injected script runs under the nonce the page’s own policy names. It serves the current settings at `/__figmod/settings` on loopback, readable by figma.com pages only.
- **Payload** (`payload/`). `figmod-tools.js` lists the tools of the toolbar’s groups and the actions that can have buttons, with Figma’s icons for them. `figmod-cursors.js` holds Figma’s cursors as shapes, read out of its engine, so that they can be drawn in other colours. `figmod.css` holds the themes and the accent mapping, written against Figma’s own colour tokens. `figmod-apply.js` turns the settings into attributes on `<html>` and computes the accent’s colour ramp. `figmod.js` applies them at load and polls for changes. `figmod-shell.js` runs in the tab strip, and marks its tabs with what the plugins’ scripts said of them.
- **Plugins** (`plugins/`). The proxy puts every plugin’s stylesheet and script into the page with the payload. A stylesheet’s rules hang on the plugin’s id being among those on `<html>`, and a script is a function that `figmod.js` calls only once the plugin is turned on, then starts and stops as the settings say. No plugin’s script runs in the tab strip: a script says what its page’s tab is to show, the proxy checks it and passes it on, and the plugin’s stylesheet for the strip draws it.
- **Canvas.** Figma copies its colour tokens from the page into its renderer when a file opens. Colours present at load reach the canvas by themselves; for a change made later, the payload hands the renderer the new tokens and asks for a repaint, through the same two functions Figma uses.
- **Tab strip.** It is a page inside `Figma.app`, not figma.com, so no proxy sees it. When the proxy launches Figma it opens a DevTools pipe (`--remote-debugging-pipe`) and gives that one page the same stylesheet and settings. No other page is touched over the pipe.

## Limits

- Themes apply to dark mode only, so a theme sets Figma’s own theme to dark, once a file is open: in the file browser alone there is nothing to set it with. Back at Default, Figma stays dark. A light custom colour is drawn with Figma’s own light-mode colours while Figma stays in dark mode, in the design editor only; FigJam, Dev Mode and Slides keep Figma’s dark.
- On a strongly coloured surface of middling lightness, Figma’s coloured text (component names, links) has little contrast. The neutral text is adjusted for it; the coloured text is not.
- The accent applies to the design editor. FigJam and Dev Mode keep their own colours.
- The canvas page colour and the default fills for new frames and shapes stay Figma’s own under every theme, so a theme never changes what is written into a document.
- Corner radius has been looked at in the design editor and the file browser. FigJam, Slides and Dev Mode have not.
- Text size changes text alone. Rows, fields and icons keep Figma’s sizes, which is why it stops at 16px. The numbers on the rulers do not follow, and the labels of the left rail stop at 12px, the most the rail is wide enough for.
- Bold text reaches the text that takes its weight from Figma’s type styles, which is nearly all of it. Text Figma gives a weight of its own, such as a subheading in a panel, keeps that weight.
- A cursor over 32px is not shown where it would reach past the edge of Figma’s page, and the system’s arrow is there in its place. That is Chromium’s rule. At the larger sizes it is met near the top and the foot of the window.
- A selection that is not drawn is hidden by the colour the canvas draws it in, and whatever else the canvas draws in that colour goes with it. The round handles on a shape, such as the rings that round a layer’s corners, are the exception: Figma’s engine takes their colour once, when it first draws them, and keeps them opaque. So a selection colour or an accent changed after that reaches them when the tab is reloaded, and a selection that is not drawn still has them.
- A guide is 1px wide and drawn at half the strength of its colour, both by Figma’s engine: a guide cannot be made thicker, and it stands out more only by a brighter colour.
- An AI feature that is hidden is not shown; it is not turned off for the account. What is hidden is where Figma offers it in the design editor: the Agents button of the left rail, the rows of the Actions panel, a layer’s menu, the MCP section, the image tools it stands over the toolbar for a selected image and their More menu, the Prototype tab’s button, and in the main menu the AI switches of Preferences, Build this with code and AI balance. Where Figma opens the Agents panel by itself, the left panel is given back to the file. A shortcut stays: with an image selected Q still starts Select area. A row hidden in the Actions panel, or an item hidden in a menu, is still in Figma’s list for the keyboard: the arrow keys stop on it, and Enter runs it where it is the first. The file browser, FigJam, Slides and Dev Mode have not been looked at.
- Import PDF draws what a page is drawn with. It does not read pictures packed as JPEG 2000, JBIG2 or fax, which scans often are, nor a form’s fields and notes laid over a page, nor a file that wants a password. Text kept as text is spaced as Figma spaces it, and is in Inter where the Mac has not the font. After a very large import is undone, a hundred pages or so, a later undo can bring it back: Figma does the same with that many SVG files dropped at once.
- Modifying a client may be against Figma’s terms. Use Figmod at your own risk.

## Contributing

Issues and pull requests are welcome. Before you open a pull request:

- **Nothing in `Figma.app` is ever modified.** No patching of its bundle and no re-signing. Figmod works from outside, and a change that cannot does not belong in it.
- **Try it against Figma.** There is no test suite for the proxy and the payload. Check a script with `node --check`, then run it; the app is checked by building it.
- **A plugin has a guide of its own.** [`plugins/README.md`](plugins/README.md) says how one is written and what it must keep to; `node scripts/check-plugins.js` checks what can be checked.
- **Read `CLAUDE.md`.** It records how each feature reaches into Figma, what was tried and thrown out, and how to work against a live Figma without touching the file that is open in it.

A security problem is reported in private: see [SECURITY.md](SECURITY.md).

### Contributors

Everyone who has contributed code to Figmod:

<a href="https://github.com/madebyfrmwrk/Figmod/graphs/contributors">
  <img alt="Figmod’s contributors" src="https://contrib.rocks/image?repo=madebyfrmwrk/Figmod&anon=0&columns=25&max=100&r=true">
</a>

## Sponsor

Figmod is free, and its sponsors keep it going. If it is useful to you, you can sponsor it on [GitHub Sponsors](https://github.com/sponsors/madebyfrmwrk). Public sponsors are shown on the app’s Supporters page.

## License

[MIT](LICENSE), for Figmod’s own code and artwork.

Some of what is here is Figma’s and not Figmod’s to license: Figma’s icons, in `payload/figmod-tools.js` and `app/Resources/Assets.xcassets`, the shapes of its cursors, in `payload/figmod-cursors.js`, and the names of its actions and shortcuts, in `app/Resources/FigmaShortcuts.json`. They are here so that Figmod can draw and name Figma’s own controls as Figma does, and they remain Figma’s.

The app runs the proxy on [Node.js](https://nodejs.org) and updates itself with [Sparkle](https://sparkle-project.org). Both are fetched when the app is built, and each is under its own license.

Figma is a trademark of Figma, Inc. Figmod is not affiliated with or endorsed by Figma, Inc.

[macos-badge]: https://img.shields.io/badge/macOS-14%2B-000000?logo=apple&logoColor=white
[macos-url]: https://www.apple.com/macos/
[swift-badge]: https://img.shields.io/badge/Swift-6-F05138?logo=swift&logoColor=white
[swift-url]: https://www.swift.org
[license-badge]: https://img.shields.io/badge/license-MIT-blue
[license-url]: LICENSE
[site-badge]: https://img.shields.io/badge/website-figmod.dev-blue
[site-url]: https://figmod.dev
