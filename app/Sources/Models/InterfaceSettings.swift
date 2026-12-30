import Combine
import Foundation

/// A look for Figma's interface in dark mode. The raw value is what `settings.json` carries.
enum FigmaTheme: String, CaseIterable, Identifiable {
    case standard = "default"
    case darker
    case oled
    /// The user's own, made from `InterfaceSettings.themeColor`.
    case custom

    var id: Self { self }
}

/// What Figma's menus take their colour from. The raw value is what `settings.json` carries.
enum FigmaMenuTheme: String, CaseIterable, Identifiable {
    /// The theme, which is where Figma's own come from.
    case match
    /// Black.
    case oled
    case white
    /// The user's own, `InterfaceSettings.menuColor`.
    case custom

    var id: Self { self }
}

/// How round the corners of Figma's interface are: its fields, buttons, menus and dialogs.
enum FigmaCornerRadius: String, CaseIterable, Identifiable {
    case sharp
    /// Figma's own.
    case standard = "default"
    case rounded

    var id: Self { self }

    /// What Figma's `--radius-medium` is under it, in points: a field's corners, a button's.
    /// These two are section 9 of `payload/figmod.css`, said again for what the app draws.
    var medium: CGFloat {
        switch self {
        case .sharp: 0
        case .standard: 5
        case .rounded: 20
        }
    }

    /// What its `--radius-large` is: a menu's corners, a dialog's, the toolbar's.
    var large: CGFloat {
        switch self {
        case .sharp: 0
        case .standard: 13
        case .rounded: 24
        }
    }
}

/// Something the toolbar at the foot of Figma's design editor can show: a tool of one of its
/// groups, Actions, the mode switcher, something Figma does from its menus, or a divider or a
/// space between the others.
enum FigmaToolbarItem: Hashable, Identifiable {
    case move, hand, scale
    case frame, section, slice
    /// Rectangle, the first of the shape tools.
    case shape
    case line, arrow, ellipse, polygon, star, media
    case pen, pencil
    case text, textPath
    case code, spec
    case comment, sticky, annotation, measurement
    case actions
    /// The switch between Draw, Design and the other modes.
    case modes

    // What Figma does from its View menu, each on or off.
    case rulers, layoutGuides, pixelGrid, outlines, pixelPreview, cursors, showComments, minimizeUI
    case zoomFit, zoomSelection, zoom100, undo, redo
    // What it does to the selection.
    case component, autoLayout, group, ungroup, frameSelection, mask, union, subtract, intersect, exclude, flatten, outlineStroke
    case libraries, variables, versionHistory, export, find, eyedropper, present, lastPlugin

    // Between the others. There can be any number of each, told apart by a number.
    case divider(Int), spacer(Int)

    /// Every item but the dividers and the spaces, by what `settings.json` calls it. The tools
    /// are in Figma's order, a group's first tool and then the tools of its menu.
    private static let named: KeyValuePairs<String, FigmaToolbarItem> = [
        "move": .move, "hand": .hand, "scale": .scale,
        "frame": .frame, "section": .section, "slice": .slice,
        "shape": .shape, "line": .line, "arrow": .arrow, "ellipse": .ellipse, "polygon": .polygon, "star": .star, "media": .media,
        "pen": .pen, "pencil": .pencil,
        "text": .text, "text-path": .textPath,
        "code": .code, "spec": .spec,
        "comment": .comment, "sticky": .sticky, "annotation": .annotation, "measurement": .measurement,
        "actions": .actions, "modes": .modes,
        "rulers": .rulers, "layout-guides": .layoutGuides, "pixel-grid": .pixelGrid, "outlines": .outlines,
        "pixel-preview": .pixelPreview, "cursors": .cursors, "show-comments": .showComments, "minimize-ui": .minimizeUI,
        "zoom-fit": .zoomFit, "zoom-selection": .zoomSelection, "zoom-100": .zoom100, "undo": .undo, "redo": .redo,
        "component": .component, "auto-layout": .autoLayout, "group": .group, "ungroup": .ungroup,
        "frame-selection": .frameSelection, "mask": .mask, "union": .union, "subtract": .subtract, "intersect": .intersect,
        "exclude": .exclude, "flatten": .flatten, "outline-stroke": .outlineStroke,
        "libraries": .libraries, "variables": .variables, "version-history": .versionHistory, "export": .export, "find": .find,
        "eyedropper": .eyedropper, "present": .present, "last-plugin": .lastPlugin,
    ]
    private static let items = Dictionary(uniqueKeysWithValues: named.map { ($0.key, $0.value) })
    private static let names = Dictionary(uniqueKeysWithValues: named.map { ($0.value, $0.key) })

    /// Every item there is one of, in the order the Toolbar page sets them out.
    static let fixed = named.map(\.value)

    /// What `settings.json` carries: the name, or "divider-1", "spacer-2" and so on.
    var rawValue: String {
        switch self {
        case .divider(let number): "divider-\(number)"
        case .spacer(let number): "spacer-\(number)"
        default: Self.names[self] ?? ""
        }
    }

    init?(rawValue: String) {
        if let item = Self.items[rawValue] {
            self = item
        } else if let gap = rawValue.wholeMatch(of: /(divider|spacer)-(\d+)/), let number = Int(gap.2) {
            self = gap.1 == "divider" ? .divider(number) : .spacer(number)
        } else {
            return nil
        }
    }

    var id: Self { self }

    /// The kinds of item, as the Toolbar page sets them out.
    enum Kind: CaseIterable {
        case tool, view, navigation, selection, panel, gap
    }

    var kind: Kind {
        switch self {
        case .move, .hand, .scale, .frame, .section, .slice, .shape, .line, .arrow, .ellipse, .polygon, .star, .media,
             .pen, .pencil, .text, .textPath, .code, .spec, .comment, .sticky, .annotation, .measurement, .actions, .modes:
            return .tool
        case .rulers, .layoutGuides, .pixelGrid, .outlines, .pixelPreview, .cursors, .showComments, .minimizeUI:
            return .view
        case .zoomFit, .zoomSelection, .zoom100, .undo, .redo:
            return .navigation
        case .component, .autoLayout, .group, .ungroup, .frameSelection, .mask, .union, .subtract, .intersect, .exclude, .flatten, .outlineStroke:
            return .selection
        case .libraries, .variables, .versionHistory, .export, .find, .eyedropper, .present, .lastPlugin:
            return .panel
        case .divider, .spacer:
            return .gap
        }
    }

    /// A line between two items, the height of the toolbar.
    var isDivider: Bool {
        if case .divider = self { true } else { false }
    }

    /// A gap between two items, as wide as the one Figma leaves.
    var isSpacer: Bool {
        if case .spacer = self { true } else { false }
    }

    /// Figma's own arrangement: each group by its first tool, then Actions and the modes.
    static let stock: [FigmaToolbarItem] = [.move, .frame, .shape, .pen, .text, .code, .comment, .actions, .modes]

    /// Whether it is the first tool of a group, which Figma shows with a menu of the others.
    var hasMenu: Bool {
        switch self {
        case .move, .frame, .shape, .pen, .text, .code, .comment: return true
        default: return false
        }
    }
}

/// A mode of the toolbar's mode switcher, in Figma's order. The raw value is what
/// `settings.json` carries.
enum FigmaToolbarMode: String, CaseIterable, Identifiable {
    case draw, design, motion, dev

    var id: Self { self }
}

/// An AI feature of Figma's that can be hidden, wherever Figma offers it. The raw value is what
/// `settings.json` carries.
enum FigmaAIFeature: String, CaseIterable, Identifiable {
    case agents
    case canvasAgents = "canvas-agents"
    case suggestions
    case imageTools = "image-tools"
    case textTools = "text-tools"
    case renameLayers = "rename-layers"
    case addInteractions = "add-interactions"
    case visualSearch = "visual-search"
    case make
    case mcp
    case balance
    case homePrompt = "home-prompt"

    var id: Self { self }
}

/// Where the toolbar is in Figma's window: at the foot, where Figma has it, at the top, or down
/// a side of the canvas. The raw value is what `settings.json` carries.
enum FigmaToolbarPosition: String, CaseIterable, Identifiable {
    case bottom, top, left, right

    var id: Self { self }

    /// Whether the toolbar there stands, its tools one over another.
    var stands: Bool { self == .left || self == .right }
}

/// How the mod restyles Figma: the theme, the accent colour, the editor's toolbar, the size and
/// weight of its text, the cursors over its canvas, how a selection and the rulers' guides are
/// drawn on it, which of its AI features are hidden and which plugins are on.
///
/// Kept in `settings.json`, which the proxy reads on every request and the payload polls, so a
/// change here reaches a running Figma without a restart. The file is the only store.
@MainActor
final class InterfaceSettings: ObservableObject {
    nonisolated static let fileURL = URL.figmodSupport.appendingPathComponent("settings.json")

    /// Figma's own accent in dark mode.
    nonisolated static let figmaBlue = "#0c8ce9"

    /// `.custom` only while there is a `themeColor`.
    @Published var theme: FigmaTheme = .standard {
        didSet { if theme != oldValue { scheduleSave() } }
    }

    /// "#rrggbb" in lowercase: the colour of Figma's panels under the custom theme, or nil
    /// while none has been chosen. Kept under the other themes, for the custom one to come
    /// back to.
    @Published var themeColor: String? {
        didSet { if themeColor != oldValue { scheduleSave() } }
    }

    /// "#rrggbb" in lowercase, or nil for Figma's own blue.
    @Published var accent: String? {
        didSet { if accent != oldValue { scheduleSave() } }
    }

    @Published var cornerRadius: FigmaCornerRadius = .standard {
        didSet { if cornerRadius != oldValue { scheduleSave() } }
    }

    /// `.custom` only while there is a `menuColor`.
    @Published var menuTheme: FigmaMenuTheme = .match {
        didSet { if menuTheme != oldValue { scheduleSave() } }
    }

    /// "#rrggbb" in lowercase: the colour of Figma's menus under the custom choice, or nil
    /// while none has been chosen. Kept under the other choices, for the custom one to come
    /// back to.
    @Published var menuColor: String? {
        didSet { if menuColor != oldValue { scheduleSave() } }
    }

    /// Every change to how Figma looks, as it is made.
    let changes = PassthroughSubject<Void, Never>()

    /// The toolbar's items that are shown, in order. Figma keeps Move and the mode switcher
    /// apart from the rest: one is first when it is shown, the other last.
    @Published var toolbar: [FigmaToolbarItem] = FigmaToolbarItem.stock {
        didSet { if toolbar != oldValue { scheduleSave() } }
    }

    /// The groups that are shown as their first tool alone, without the menu of the others.
    @Published var toolbarWithoutMenus: Set<FigmaToolbarItem> = [] {
        didSet { if toolbarWithoutMenus != oldValue { scheduleSave() } }
    }

    /// The modes the mode switcher is shown without.
    @Published var toolbarWithoutModes: Set<FigmaToolbarMode> = [] {
        didSet { if toolbarWithoutModes != oldValue { scheduleSave() } }
    }

    /// The shortcuts the user has changed, by Figma's action: each has another shortcut, or none.
    @Published var shortcuts: [String: ShortcutChange] = [:] {
        didSet { if shortcuts != oldValue { scheduleSave() } }
    }

    /// Figma's keyboard layout, by Figma's name for it, or nil to leave Figma its own choice.
    @Published var keyboardLayout: String? {
        didSet { if keyboardLayout != oldValue { scheduleSave() } }
    }

    /// The size of the text of Figma's interface in points, one of `textSizes`, or nil for
    /// Figma's own.
    @Published var textSize: Int? {
        didSet { if textSize != oldValue { scheduleSave() } }
    }

    /// Whether the text of Figma's interface is heavier than Figma has it.
    @Published var isTextBold: Bool = false {
        didSet { if isTextBold != oldValue { scheduleSave() } }
    }

    /// How many times their own size the cursors over Figma's canvas are, one of `cursorSizes`,
    /// or nil for Figma's own.
    @Published var cursorSize: Double? {
        didSet { if cursorSize != oldValue { scheduleSave() } }
    }

    /// "#rrggbb" in lowercase: what those cursors have for Figma's black, or nil for black.
    @Published var cursorFill: String? {
        didSet { if cursorFill != oldValue { scheduleSave() } }
    }

    /// "#rrggbb" in lowercase: what they have for Figma's white, or nil for white.
    @Published var cursorOutline: String? {
        didSet { if cursorOutline != oldValue { scheduleSave() } }
    }

    /// Whether the system's own cursors are shown over the canvas in place of those Figma
    /// draws, wherever the system has one.
    @Published var usesSystemCursors: Bool = false {
        didSet { if usesSystemCursors != oldValue { scheduleSave() } }
    }

    /// Whether what is selected on the canvas has `selectionColor`, and not the accent.
    @Published var overridesSelectionColor: Bool = false {
        didSet { if overridesSelectionColor != oldValue { scheduleSave() } }
    }

    /// "#rrggbb" in lowercase: the colour of a selection on the canvas while it has one of its
    /// own. Kept while it has not, for when it has again.
    @Published var selectionColor: String = InterfaceSettings.figmaBlue {
        didSet { if selectionColor != oldValue { scheduleSave() } }
    }

    /// Whether a selection's outline, its handles and its size are not drawn.
    @Published var hidesSelection: Bool = false {
        didSet { if hidesSelection != oldValue { scheduleSave() } }
    }

    /// Whether the rulers' guides have `guideColor`, and not Figma's red.
    @Published var overridesGuideColor: Bool = false {
        didSet { if overridesGuideColor != oldValue { scheduleSave() } }
    }

    /// "#rrggbb" in lowercase: the colour of the rulers' guides while they have one of their
    /// own. Kept while they have not, for when they have again.
    @Published var guideColor: String = InterfaceSettings.figmaBlue {
        didSet { if guideColor != oldValue { scheduleSave() } }
    }

    /// The plugins the user has turned on or given options, by the plugin's id.
    @Published var plugins: [String: PluginState] = [:] {
        didSet { if plugins != oldValue { scheduleSave() } }
    }

    /// Whether every AI feature of Figma's is hidden.
    @Published var hidesAI: Bool = false {
        didSet { if hidesAI != oldValue { scheduleSave() } }
    }

    /// The AI features that are hidden while not all of them are. Kept while all are, for when
    /// they are not again.
    @Published var hiddenAIFeatures: Set<FigmaAIFeature> = [] {
        didSet { if hiddenAIFeatures != oldValue { scheduleSave() } }
    }

    /// How many times Figma's pages have been asked to load again. Each one with an engine
    /// does when it sees this move.
    private var reloads = 0 {
        didSet { scheduleSave() }
    }

    @Published var toolbarPosition: FigmaToolbarPosition = .bottom {
        didSet { if toolbarPosition != oldValue { scheduleSave() } }
    }

    /// Whether the toolbar is against the edge it is at, with square corners, and not clear of it.
    @Published var isToolbarDocked: Bool = false {
        didSet { if isToolbarDocked != oldValue { scheduleSave() } }
    }

    /// Whether the toolbar, docked, is as long as the edge it is against. Kept while it is not
    /// docked, for when it is again.
    @Published var toolbarSpansEdge: Bool = true {
        didSet { if toolbarSpansEdge != oldValue { scheduleSave() } }
    }

    /// Whether the toolbar keeps clear of Figma's rulers while they are shown, and is not over
    /// them: its distance from the edge, or none when it is docked, is from the ruler.
    @Published var toolbarRespectsRulers: Bool = true {
        didSet { if toolbarRespectsRulers != oldValue { scheduleSave() } }
    }

    /// Whether the toolbar is set in a card over `toolbarMessage`.
    @Published var showsToolbarMessage: Bool = false {
        didSet { if showsToolbarMessage != oldValue { scheduleSave() } }
    }

    /// One line, kept while it is not shown for when it is again.
    @Published var toolbarMessage: String = InterfaceSettings.defaultToolbarMessage {
        didSet { if toolbarMessage != oldValue { scheduleSave() } }
    }

    /// The side of the toolbar the message is on, or nil for the side that faces the edge the
    /// toolbar is at. A side the toolbar has no message on where it is now, the left of one
    /// that lies, is as good as nil: `shownToolbarMessageSide`.
    @Published var toolbarMessageSide: FigmaToolbarPosition? {
        didSet { if toolbarMessageSide != oldValue { scheduleSave() } }
    }

    /// Whether Figma shows no toolbar at all. What the toolbar would show, and where, is kept
    /// while it is hidden.
    @Published var hidesToolbar: Bool = false {
        didSet { if hidesToolbar != oldValue { scheduleSave() } }
    }

    /// The side of the toolbar the message is on, where the toolbar is now: over or under one
    /// that lies, left or right of one that stands.
    var shownToolbarMessageSide: FigmaToolbarPosition {
        guard let side = toolbarMessageSide, side.stands == toolbarPosition.stands else { return toolbarPosition }
        return side
    }

    /// As many items as the proxy lets through: past it, it takes the toolbar for Figma's own.
    nonisolated static let toolbarLimit = 64

    /// The size of the body text of Figma's interface, in points.
    nonisolated static let figmaTextSize = 11
    /// The sizes it can be given, which are as many as the proxy lets through. Past them
    /// Figma's rows cut their text short.
    nonisolated static let textSizes = 12...16

    /// The sizes the cursors can be given, which are those the proxy lets through: at the
    /// largest, a pixel of Figma's picture of a cursor is a pixel of a 2x display.
    nonisolated static let cursorSizes = [1.5, 2, 2.5, 3, 3.5, 4]

    nonisolated static let defaultToolbarMessage = "Modded by Figmod  /  figmod.dev"
    /// As many characters as the proxy lets through.
    nonisolated static let toolbarMessageLimit = 80

    private var pendingSave: Task<Void, Never>?

    /// When the file was last written. A change is written as it is made, and those that follow
    /// within `saveInterval` of it, as the changes of a drag do, together once that is over.
    private var lastSave = ContinuousClock.now - InterfaceSettings.saveInterval
    private static let saveInterval = Duration.milliseconds(100)

    /// While the settings are being read, from the file or from a setup, nothing is written
    /// and nobody is told: the reading sets every one of them.
    private var isTaking = false

    /// Whether changes are kept in the file. Not for settings read only to be looked at
    /// (`init(reading:)`).
    private let isKept: Bool

    /// The settings as the file has them. A missing or unreadable file means the defaults.
    init() {
        isKept = true
        let stored = (try? Data(contentsOf: Self.fileURL))
            .flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]
        read(stored ?? [:])
        loadedCanvasColor = canvasColor
    }

    /// Settings read from what a file would hold, to be looked at and never kept: what a setup
    /// would make of the settings, before it is taken.
    init(reading stored: [String: Any]) {
        isKept = false
        read(stored)
        loadedCanvasColor = canvasColor
    }

    /// Takes every setting from what a file would hold, and keeps them: a setup being imported,
    /// or the settings from before one being put back. It is one change, told once.
    func take(_ stored: [String: Any]) {
        read(stored)
        scheduleSave()
    }

    /// Sets every setting from what the file holds. A value that is missing or not valid means
    /// the default, and so does the custom theme without its colour. The one place that reads.
    private func read(_ stored: [String: Any]) {
        isTaking = true
        defer { isTaking = false }
        let color = { (key: String) in
            (stored[key] as? String)
                .flatMap { $0.wholeMatch(of: /#[0-9a-fA-F]{6}/) }
                .map { $0.output.lowercased() }
        }
        let named = (stored["theme"] as? String).flatMap(FigmaTheme.init) ?? .standard
        themeColor = color("themeColor")
        theme = named == .custom && themeColor == nil ? .standard : named
        accent = color("accent")
        cornerRadius = (stored["cornerRadius"] as? String).flatMap(FigmaCornerRadius.init) ?? .standard
        let menus = (stored["menuTheme"] as? String).flatMap(FigmaMenuTheme.init) ?? .match
        menuColor = color("menuColor")
        menuTheme = menus == .custom && menuColor == nil ? .match : menus

        // Each item once, and the two Figma pins where it pins them.
        var shown: [FigmaToolbarItem] = []
        for item in (stored["toolbar"] as? [String])?.compactMap(FigmaToolbarItem.init) ?? FigmaToolbarItem.stock
        where !shown.contains(item) && item != .move && item != .modes {
            shown.append(item)
        }
        let listed = stored["toolbar"] as? [String]
        if listed?.contains(FigmaToolbarItem.move.rawValue) ?? true { shown.insert(.move, at: 0) }
        if listed?.contains(FigmaToolbarItem.modes.rawValue) ?? true { shown.append(.modes) }
        toolbar = shown
        toolbarWithoutMenus = Set(
            ((stored["toolbarWithoutMenus"] as? [String]) ?? []).compactMap(FigmaToolbarItem.init).filter(\.hasMenu)
        )
        toolbarWithoutModes = Set(((stored["toolbarWithoutModes"] as? [String]) ?? []).compactMap(FigmaToolbarMode.init))
        shortcuts = ((stored["shortcuts"] as? [String: Any]) ?? [:]).compactMapValues { value in
            if value is NSNull { return .off }
            return (value as? String).flatMap(FigmaShortcut.init(text:)).map(ShortcutChange.to)
        }
        let layout = stored["keyboardLayout"] as? String
        keyboardLayout = FigmaShortcutCatalog.shared.layouts.contains { $0.id == layout } ? layout : nil
        textSize = (stored["textSize"] as? Int).flatMap { Self.textSizes.contains($0) ? $0 : nil }
        isTextBold = stored["boldText"] as? Bool ?? false
        cursorSize = (stored["cursorSize"] as? Double).flatMap { Self.cursorSizes.contains($0) ? $0 : nil }
        cursorFill = color("cursorFill")
        cursorOutline = color("cursorOutline")
        usesSystemCursors = stored["systemCursors"] as? Bool ?? false
        overridesSelectionColor = stored["overrideSelectionColor"] as? Bool ?? false
        selectionColor = color("selectionColor") ?? Self.figmaBlue
        hidesSelection = stored["hideSelection"] as? Bool ?? false
        overridesGuideColor = stored["overrideGuideColor"] as? Bool ?? false
        guideColor = color("guideColor") ?? Self.figmaBlue
        hidesAI = stored["hideAI"] as? Bool ?? false
        reloads = stored["reloads"] as? Int ?? 0
        hiddenAIFeatures = Set(((stored["withoutAI"] as? [String]) ?? []).compactMap(FigmaAIFeature.init))
        plugins = ((stored["plugins"] as? [String: Any]) ?? [:]).compactMapValues { $0 as? [String: Any] }.mapValues { state in
            PluginState(
                isEnabled: state["enabled"] as? Bool ?? false,
                options: ((state["options"] as? [String: Any]) ?? [:]).compactMapValues(PluginValue.init(json:))
            )
        }
        toolbarPosition = (stored["toolbarPosition"] as? String).flatMap(FigmaToolbarPosition.init) ?? .bottom
        isToolbarDocked = stored["toolbarDocked"] as? Bool ?? false
        toolbarSpansEdge = stored["toolbarSpansEdge"] as? Bool ?? true
        toolbarRespectsRulers = stored["toolbarRespectsRulers"] as? Bool ?? true
        showsToolbarMessage = stored["showToolbarMessage"] as? Bool ?? false
        toolbarMessage = stored["toolbarMessage"] as? String ?? Self.defaultToolbarMessage
        toolbarMessageSide = (stored["toolbarMessagePosition"] as? String).flatMap(FigmaToolbarPosition.init)
        hidesToolbar = stored["hideToolbar"] as? Bool ?? false
    }

    /// The colour panel reports every step of a drag. The first change schedules one write a
    /// moment later, which takes whatever the values are by then.
    /// The colour the canvas draws a selection in, where it is not Figma's own: the
    /// selection's while it has one, and the accent otherwise.
    private var canvasColor: String? {
        overridesSelectionColor ? selectionColor : accent
    }

    /// That colour as it was when Figma's files were last loaded. Figma's engine keeps a few
    /// of its colours from the first time it draws with them, so one changed since is in all
    /// of the canvas only once they load again.
    @Published private var loadedCanvasColor: String?

    var needsReload: Bool {
        canvasColor != loadedCanvasColor
    }

    /// Figma's files have loaded with the settings as they are.
    func figmaDidLoad() {
        loadedCanvasColor = canvasColor
    }

    /// Have Figma's open files load again.
    func reloadFigma() {
        reloads += 1
        figmaDidLoad()
    }

    private func scheduleSave() {
        guard isKept, !isTaking else { return }
        changes.send()
        guard pendingSave == nil else { return }
        let due = lastSave + Self.saveInterval
        pendingSave = Task { [weak self] in
            do { try await Task.sleep(until: due, clock: .continuous) } catch { return }
            self?.save()
        }
    }

    /// Write a change that is still waiting. On quit, which would otherwise lose it.
    func flush() {
        guard let pendingSave else { return }
        pendingSave.cancel()
        save()
    }

    /// What the file holds of the settings: every one of them, under the file's own names. The
    /// one place that writes, and what a setup is made of.
    var stored: [String: Any] {
        [
            "theme": theme.rawValue,
            "themeColor": themeColor ?? NSNull(),
            "accent": accent ?? NSNull(),
            "cornerRadius": cornerRadius.rawValue,
            "menuTheme": menuTheme.rawValue,
            "menuColor": menuColor ?? NSNull(),
            // Figma's own arrangement is none of ours.
            "toolbar": toolbar == FigmaToolbarItem.stock ? NSNull() : toolbar.map(\.rawValue),
            "toolbarWithoutMenus": FigmaToolbarItem.fixed.filter(toolbarWithoutMenus.contains).map(\.rawValue),
            "toolbarWithoutModes": FigmaToolbarMode.allCases.filter(toolbarWithoutModes.contains).map(\.rawValue),
            "shortcuts": shortcuts.mapValues { change -> Any in
                if case .to(let shortcut) = change { shortcut.text } else { NSNull() }
            },
            "keyboardLayout": keyboardLayout ?? NSNull(),
            "textSize": textSize ?? NSNull(),
            "boldText": isTextBold,
            "cursorSize": cursorSize ?? NSNull(),
            "cursorFill": cursorFill ?? NSNull(),
            "cursorOutline": cursorOutline ?? NSNull(),
            "systemCursors": usesSystemCursors,
            "overrideSelectionColor": overridesSelectionColor,
            "selectionColor": selectionColor,
            "hideSelection": hidesSelection,
            "overrideGuideColor": overridesGuideColor,
            "guideColor": guideColor,
            "hideAI": hidesAI,
            "reloads": reloads,
            "withoutAI": FigmaAIFeature.allCases.filter(hiddenAIFeatures.contains).map(\.rawValue),
            "plugins": plugins.mapValues { state -> Any in
                ["enabled": state.isEnabled, "options": state.options.mapValues(\.json)]
            },
            "toolbarPosition": toolbarPosition.rawValue,
            "toolbarDocked": isToolbarDocked,
            "toolbarSpansEdge": toolbarSpansEdge,
            "toolbarRespectsRulers": toolbarRespectsRulers,
            "showToolbarMessage": showsToolbarMessage,
            "toolbarMessage": toolbarMessage,
            "toolbarMessagePosition": toolbarMessageSide?.rawValue ?? NSNull(),
            "hideToolbar": hidesToolbar,
        ]
    }

    private func save() {
        pendingSave = nil
        lastSave = .now
        do {
            try JSONSerialization.data(withJSONObject: stored).write(to: Self.fileURL, options: .atomic)
        } catch {
            NSLog("Figmod: Saving settings failed: \(error)")
        }
    }
}

extension InterfaceSettings {
    /// Whether the Appearance page shows nothing but its defaults: Figma's own theme, blue and
    /// corners, and menus that follow the theme. The custom theme's colour and the menus',
    /// kept out of sight for later, do not count.
    var isAppearanceDefault: Bool {
        theme == .standard && accent == nil && cornerRadius == .standard && menuTheme == .match
    }

    /// Everything the Appearance page sets, back to what `init` takes for a file that has none.
    func resetAppearance() {
        theme = .standard
        themeColor = nil
        accent = nil
        cornerRadius = .standard
        menuTheme = .match
        menuColor = nil
    }
}
