import AppKit
import Carbon.HIToolbox

/// A shortcut as Figma writes one: its modifiers and a key, "Alt+Shift+9". The key is the
/// character on it, or Figma's name for it ("Enter", "Page Up", "Num 4").
struct FigmaShortcut: Hashable {
    struct Modifiers: OptionSet, Hashable {
        let rawValue: Int

        static let control = Modifiers(rawValue: 1 << 0)
        static let option = Modifiers(rawValue: 1 << 1)
        static let shift = Modifiers(rawValue: 1 << 2)
        static let command = Modifiers(rawValue: 1 << 3)
    }

    let modifiers: Modifiers
    let key: String

    /// Figma's names for the modifiers, in the order it writes them, and the Mac's signs for
    /// them in the order the Mac does.
    private static let written: [(name: String, modifier: Modifiers)] = [
        ("Meta", .command), ("Control", .control), ("Alt", .option), ("Shift", .shift),
    ]
    private static let signs: [(sign: String, modifier: Modifiers, flag: NSEvent.ModifierFlags)] = [
        ("⌃", .control, .control), ("⌥", .option, .option), ("⇧", .shift, .shift), ("⌘", .command, .command),
    ]

    private init(modifiers: Modifiers, key: String) {
        self.modifiers = modifiers
        // A letter is the same key in either case. Not every character has a capital of one
        // character ("ß"), and those are kept as they are.
        let capital = key.uppercased()
        self.key = key.count == 1 && capital.count == 1 ? capital : key
    }

    /// From Figma's text for one, its modifiers in any order. Nil if it is not a shortcut.
    init?(text: String) {
        var modifiers: Modifiers = []
        var rest = text[...]
        while let next = Self.written.first(where: { rest.hasPrefix($0.name + "+") && rest.count > $0.name.count + 1 }) {
            guard !modifiers.contains(next.modifier) else { return nil }
            modifiers.insert(next.modifier)
            rest = rest.dropFirst(next.name.count + 1)
        }
        guard !rest.isEmpty else { return nil }
        self.init(modifiers: modifiers, key: String(rest))
    }

    /// From a key press. Nil for a key Figma has no name for.
    init?(event: NSEvent) {
        let key: String
        if let name = Self.named[Int(event.keyCode)] {
            key = name
        } else if let character = event.characters(byApplyingModifiers: [])?.first, !character.isWhitespace {
            // The sharp s has a capital, which Figma names the key by and Swift does not give.
            key = character == "ß" ? "ẞ" : String(character)
        } else {
            return nil
        }
        let held = Self.signs.filter { event.modifierFlags.contains($0.flag) }.map(\.modifier)
        self.init(modifiers: Modifiers(held), key: key)
    }

    /// As Figma writes it, which is how `settings.json` carries it.
    var text: String {
        (Self.written.filter { modifiers.contains($0.modifier) }.map(\.name) + [key]).joined(separator: "+")
    }

    /// As the Mac shows one, and Figma on a Mac: "⌥⇧9".
    var display: String {
        Self.signs.filter { modifiers.contains($0.modifier) }.map(\.sign).joined() + (Self.shown[key] ?? key)
    }

    /// The signs of the modifiers among a key event's flags.
    static func signs(of flags: NSEvent.ModifierFlags) -> String {
        Self.signs.filter { flags.contains($0.flag) }.map(\.sign).joined()
    }

    /// The shortcuts the system keeps for itself, which never reach Figma.
    var isSystems: Bool {
        modifiers == .command && ["Q", "W", "H", "M", "Tab", "Space", "`"].contains(key)
    }

    /// The keys Figma has a name for, by the Mac's code for the key.
    private static let named: [Int: String] = [
        kVK_Return: "Enter", kVK_ANSI_KeypadEnter: "Enter", kVK_Tab: "Tab", kVK_Space: "Space",
        kVK_Delete: "Backspace", kVK_ForwardDelete: "Delete", kVK_Escape: "Escape",
        kVK_LeftArrow: "Left", kVK_RightArrow: "Right", kVK_UpArrow: "Up", kVK_DownArrow: "Down",
        kVK_Home: "Home", kVK_End: "End", kVK_PageUp: "Page Up", kVK_PageDown: "Page Down",
        kVK_F1: "F1", kVK_F2: "F2", kVK_F3: "F3", kVK_F4: "F4", kVK_F5: "F5", kVK_F6: "F6",
        kVK_F7: "F7", kVK_F8: "F8", kVK_F9: "F9", kVK_F10: "F10", kVK_F11: "F11", kVK_F12: "F12",
        kVK_ANSI_Keypad0: "Num 0", kVK_ANSI_Keypad1: "Num 1", kVK_ANSI_Keypad2: "Num 2", kVK_ANSI_Keypad3: "Num 3",
        kVK_ANSI_Keypad4: "Num 4", kVK_ANSI_Keypad5: "Num 5", kVK_ANSI_Keypad6: "Num 6", kVK_ANSI_Keypad7: "Num 7",
        kVK_ANSI_Keypad8: "Num 8", kVK_ANSI_Keypad9: "Num 9", kVK_ANSI_KeypadPlus: "Num +", kVK_ANSI_KeypadMinus: "Num -",
    ]

    /// The keys Figma shows by a sign, not by their name.
    private static let shown: [String: String] = [
        "Enter": "↩", "Tab": "⇥", "Backspace": "⌫", "Delete": "⌦", "Escape": "⎋",
        "Left": "←", "Right": "→", "Up": "↑", "Down": "↓", "'": "′", "-": "–",
    ]
}

/// What the user has made of one of Figma's shortcuts: another shortcut, or none.
enum ShortcutChange: Equatable {
    case to(FigmaShortcut)
    case off
}

/// Figma's own shortcuts, as its panel lists them (Help ▸ Keyboard shortcuts), with every
/// action's defaults under each of its keyboard layouts.
///
/// It is a file the app bundles, written from two things read in Figma's page: the panel's
/// rows, and the table Figma keeps of its actions and their shortcuts, once for each layout.
/// The rows are the actions a key press alone runs. What the panel lists besides (a key held
/// while dragging, Space to pan, Copy and Paste) is not Figma's to remap and is left out.
struct FigmaShortcutCatalog: Decodable {
    struct Section: Decodable, Identifiable {
        let name: String
        let rows: [Row]

        var id: String { name }
    }

    struct Row: Decodable, Identifiable {
        let action: String
        let name: String

        var id: String { action }
    }

    struct Layout: Decodable, Identifiable {
        /// Figma's own name for it, which `settings.json` carries.
        let id: String
        let name: String
    }

    /// A default: the shortcut, and how Figma shows it.
    struct Default {
        let shortcut: FigmaShortcut
        let shown: String
    }

    private struct InputSource: Decodable {
        let prefix: String
        let layout: String
    }

    static let usLayout = "US_QWERTY"

    static let shared: FigmaShortcutCatalog = {
        guard let url = Bundle.main.url(forResource: "FigmaShortcuts", withExtension: "json"),
              let catalog = try? JSONDecoder().decode(FigmaShortcutCatalog.self, from: Data(contentsOf: url))
        else { fatalError("FigmaShortcuts.json is not in the bundle, or is not the catalog") }
        return catalog
    }()

    let sections: [Section]
    let layouts: [Layout]
    /// Each default as Figma writes it and as it shows it. U.S. QWERTY has every action; another
    /// layout has the actions it differs in, with nil for one it gives no shortcut.
    private let defaults: [String: [String: [[String]]?]]
    private let inputSources: [InputSource]

    /// Every action's defaults under a layout.
    func defaults(layout: String) -> [String: [Default]] {
        var all = defaults[Self.usLayout] ?? [:]
        if layout != Self.usLayout { all.merge(defaults[layout] ?? [:]) { $1 } }
        return all.compactMapValues { pairs in
            pairs?.compactMap { pair in
                guard pair.count == 2, let shortcut = FigmaShortcut(text: pair[0]) else { return nil }
                return Default(shortcut: shortcut, shown: pair[1])
            }
        }
    }

    /// The name of an action the panel lists.
    func name(of action: String) -> String? {
        sections.lazy.flatMap(\.rows).first { $0.action == action }?.name
    }

    /// The layout Figma takes for the Mac's keyboard as it is set now, by Figma's own table of
    /// input sources. Nil for one it does not know, which it treats as U.S. QWERTY.
    var detectedLayout: String? {
        guard let source = TISCopyCurrentKeyboardInputSource()?.takeRetainedValue(),
              let property = TISGetInputSourceProperty(source, kTISPropertyInputSourceID)
        else { return nil }
        let id = Unmanaged<CFString>.fromOpaque(property).takeUnretainedValue() as String
        return inputSources.first { id.hasPrefix($0.prefix) }?.layout
    }
}

extension InterfaceSettings {
    /// The layout whose defaults are Figma's now: the one chosen here, or the one Figma takes
    /// for this keyboard.
    var shortcutLayout: String {
        keyboardLayout ?? FigmaShortcutCatalog.shared.detectedLayout ?? FigmaShortcutCatalog.usLayout
    }

    /// The shortcuts every action answers to now, as the page will have them: the user's in
    /// place of all of an action's own, and no default the user has given to another action.
    var shortcutsInUse: [String: [FigmaShortcutCatalog.Default]] {
        let taken = Set(shortcuts.values.compactMap { change -> FigmaShortcut? in
            if case .to(let shortcut) = change { shortcut } else { nil }
        })
        var inUse = FigmaShortcutCatalog.shared.defaults(layout: shortcutLayout).mapValues { defaults in
            defaults.filter { !taken.contains($0.shortcut) }
        }
        for (action, change) in shortcuts where inUse[action] != nil {
            switch change {
            case .to(let shortcut): inUse[action] = [.init(shortcut: shortcut, shown: shortcut.display)]
            case .off: inUse[action] = []
            }
        }
        return inUse
    }

    /// Give an action a shortcut, or none. Its own first default is no change at all.
    func setShortcut(_ shortcut: FigmaShortcut?, for action: String) {
        let own = FigmaShortcutCatalog.shared.defaults(layout: shortcutLayout)[action]?.first?.shortcut
        if let shortcut {
            shortcuts[action] = shortcut == own ? nil : .to(shortcut)
        } else {
            shortcuts[action] = .off
        }
    }
}
