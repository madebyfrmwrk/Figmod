import Foundation
import UniformTypeIdentifiers

/// A part of a setup that is put in a file, and taken from one, whole: what one page of the
/// app sets. In the order the sidebar has the pages.
///
/// **Every setting is in one.** A setup is made of the settings file's own keys, and this is
/// where each is placed. A key the app writes that is in no section, and not among those that
/// are never shared, stops a debug build as it starts (`checkCoverage`): a setting cannot be
/// added and left out of a setup. A plugin and its options need no placing: they are in
/// `plugins` already.
enum SetupSection: String, CaseIterable, Identifiable {
    case appearance, toolbar, ai, accessibility, cursor, selection, guides, plugins, shortcuts

    var id: Self { self }

    /// The name of the page that sets it.
    var title: String {
        switch self {
        case .appearance: "Appearance"
        case .toolbar: "Toolbar"
        case .ai: "AI Features"
        case .accessibility: "Accessibility"
        case .cursor: "Cursor"
        case .selection: "Selection"
        case .guides: "Guides"
        case .plugins: "Plugins"
        case .shortcuts: "Shortcuts"
        }
    }

    /// The keys of `settings.json` it is.
    var keys: [String] {
        switch self {
        case .appearance: ["theme", "themeColor", "accent", "cornerRadius", "menuTheme", "menuColor"]
        case .toolbar: [
            "toolbar", "toolbarWithoutMenus", "toolbarWithoutModes", "toolbarPosition", "toolbarDocked", "toolbarSpansEdge",
            "toolbarRespectsRulers", "showToolbarMessage", "toolbarMessage", "toolbarMessagePosition", "hideToolbar",
        ]
        case .ai: ["hideAI", "withoutAI"]
        case .accessibility: ["textSize", "boldText"]
        case .cursor: ["cursorSize", "cursorFill", "cursorOutline", "systemCursors"]
        case .selection: ["overrideSelectionColor", "selectionColor", "hideSelection"]
        case .guides: ["overrideGuideColor", "guideColor"]
        case .plugins: ["plugins"]
        case .shortcuts: ["shortcuts", "keyboardLayout"]
        }
    }

    /// The app's own preferences that are part of how Figma is set up and go with it, by their
    /// key in `UserDefaults`: each is a switch. The settings file has no key for these, so the
    /// check cannot see one that is left out: a new one is added here by hand.
    var preferences: [String] {
        switch self {
        case .shortcuts: [UserSettings.tabNumbersSkipHomeKey]
        default: []
        }
    }

    /// What the settings file holds that is in no setup: a count of reloads asked for.
    static let unshared: Set<String> = ["reloads"]

    /// Stops a debug build where the settings file has a key that is in no section and is not
    /// unshared, or a section names one the file has not.
    static func checkCoverage(of keys: some Sequence<String>) {
        let placed = Set(allCases.flatMap(\.keys)), written = Set(keys).subtracting(unshared)
        assert(
            placed == written,
            "Settings in no section of a setup: \(written.subtracting(placed).sorted()). Sections naming none: \(placed.subtracting(written).sorted())."
        )
    }
}

/// A Figmod setup: settings, for some of the sections, as a `.figmod` file holds them.
///
/// The file is JSON: `{"figmod": 1, "version": "0.1.0", "settings": {…}, "app": {…}}`, where
/// `settings` has the settings file's own keys and `app` the preferences that go with a
/// section. A section is in a file with every key it has, so a file has a section if it has
/// any of them.
struct Setup: Identifiable {
    /// The file's form. A file of a later one is not read: what it means is not known.
    static let format = 1
    static let fileExtension = "figmod"
    /// The type the app declares for the file (`Info.plist`).
    static let type = UTType(exportedAs: "com.frmwrk.figmod.setup")
    /// More than a setup is: the settings file itself is a few thousand bytes.
    static let sizeLimit = 1 << 20

    enum Problem: LocalizedError {
        case unreadable, notASetup, newer

        var errorDescription: String? {
            switch self {
            case .unreadable: "The file could not be read."
            case .notASetup: "This is not a Figmod setup."
            case .newer: "This setup was made with a newer Figmod. Update Figmod to open it."
            }
        }
    }

    let id = UUID()
    /// What to call it: the file's name, without the extension.
    let name: String
    /// Settings, under the settings file's keys, for the sections it has.
    let settings: [String: Any]
    /// The preferences that go with them, under their keys in `UserDefaults`.
    let preferences: [String: Bool]
    /// Whether the file had something this app does not know: it was made with a later one.
    let hasUnknown: Bool

    /// The sections the file has.
    var sections: [SetupSection] {
        SetupSection.allCases.filter { section in
            section.keys.contains { settings[$0] != nil } || section.preferences.contains { preferences[$0] != nil }
        }
    }

    /// A setup of the sections chosen, from the settings as the file would hold them.
    init(name: String, sections: Set<SetupSection>, stored: [String: Any], defaults: UserDefaults = .standard) {
        self.name = name
        var settings: [String: Any] = [:], preferences: [String: Bool] = [:]
        for section in sections {
            for key in section.keys { settings[key] = stored[key] }
            for key in section.preferences { preferences[key] = defaults.bool(forKey: key) }
        }
        // The settings file can still name a plugin since renamed or taken out. That is not
        // put in a setup: whoever opened it would be told of a plugin their Figmod has not.
        self.settings = Self.withKnownPlugins(settings)
        self.preferences = preferences
        hasUnknown = false
    }

    /// The setup a file holds. Only what a section names is kept of it.
    init(contentsOf url: URL) throws {
        guard let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize, size <= Self.sizeLimit,
              let data = try? Data(contentsOf: url) else { throw Problem.unreadable }
        guard let file = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let format = file["figmod"] as? Int, format >= 1,
              let held = file["settings"] as? [String: Any] else { throw Problem.notASetup }
        guard format <= Self.format else { throw Problem.newer }
        let app = file["app"] as? [String: Any] ?? [:]
        let keys = Set(SetupSection.allCases.flatMap(\.keys)), switches = Set(SetupSection.allCases.flatMap(\.preferences))
        name = url.deletingPathExtension().lastPathComponent
        settings = held.filter { keys.contains($0.key) }
        preferences = app.filter { switches.contains($0.key) }.compactMapValues { $0 as? Bool }
        hasUnknown = held.keys.contains { !keys.contains($0) } || app.keys.contains { !switches.contains($0) }
    }

    /// The file's contents, set out to be read: a setup is also something to look into.
    var data: Data {
        let file: [String: Any] = [
            "figmod": Self.format,
            "version": Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "",
            "settings": settings,
            "app": preferences,
        ]
        return (try? JSONSerialization.data(withJSONObject: file, options: [.prettyPrinted, .sortedKeys])) ?? Data()
    }

    /// The plugins it names that this app was not built with, which are not taken.
    var unknownPlugins: [String] {
        let known = Set(Plugin.all.map(\.id))
        return ((settings["plugins"] as? [String: Any])?.keys.filter { !known.contains($0) } ?? []).sorted()
    }

    /// Settings, under the settings file's keys, with no plugin this app was not built with.
    static func withKnownPlugins(_ stored: [String: Any]) -> [String: Any] {
        guard let plugins = stored["plugins"] as? [String: Any] else { return stored }
        let known = Set(Plugin.all.map(\.id))
        var stored = stored
        stored["plugins"] = plugins.filter { known.contains($0.key) }
        return stored
    }

    /// The settings as they would be with the chosen sections of this taken: the settings as
    /// they are, under the file's keys, with those sections' keys in their place. A key the
    /// file has not, in a section it has, is as the file left it: not set.
    func merged(into stored: [String: Any], sections: Set<SetupSection>) -> [String: Any] {
        var merged = stored
        for section in sections {
            for key in section.keys { merged[key] = settings[key] }
        }
        return sections.contains(.plugins) ? Self.withKnownPlugins(merged) : merged
    }
}
