import AppKit
import Combine

/// Setups going out to `.figmod` files and coming in from them: the Import & Export page's
/// doing, and what a file opened from Finder is handed to.
///
/// Nothing is taken from a file until the user has said what: an opened file is held as
/// `incoming`, which the window shows a sheet for. Before any of it is taken the settings as
/// they are are kept, in a file beside the settings', so that they can be put back, once.
@MainActor
final class SetupExchange: ObservableObject {
    /// The setup a file held, while the user is asked what to take of it.
    @Published var incoming: Setup?
    /// What was wrong with a file, while the user is told.
    @Published var problem: String?
    /// When the settings an import or a reset replaced were kept, while they can still be put back.
    @Published private(set) var kept: Date?

    private let settings: InterfaceSettings
    private let defaults = UserDefaults.standard
    private static let keptURL = URL.figmodSupport.appendingPathComponent("settings.before-import.json")

    init(settings: InterfaceSettings) {
        self.settings = settings
        kept = try? Self.keptURL.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
        SetupSection.checkCoverage(of: settings.stored.keys)
    }

    /// The settings as they are, under the file's keys: what a setup is made of and compared with.
    var stored: [String: Any] { settings.stored }

    /// Whether the app's preference is on.
    func preference(_ key: String) -> Bool { defaults.bool(forKey: key) }

    // MARK: - Out

    /// Asks where, and writes a setup of the chosen sections there.
    func export(_ sections: Set<SetupSection>) {
        let panel = NSSavePanel()
        panel.allowedContentTypes = [Setup.type]
        panel.nameFieldStringValue = "Figmod Setup"
        panel.canCreateDirectories = true
        present(panel) { [self] url in
            let setup = Setup(name: url.deletingPathExtension().lastPathComponent, sections: sections, stored: stored)
            do {
                try setup.data.write(to: url, options: .atomic)
            } catch {
                problem = "The setup could not be saved. \(error.localizedDescription)"
            }
        }
    }

    // MARK: - In

    /// Asks for a file, and opens it.
    func choose() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [Setup.type]
        panel.allowsMultipleSelection = false
        present(panel) { [self] url in open(url) }
    }

    /// Reads a file, and holds its setup for the user to say what to take of it.
    func open(_ url: URL) {
        do {
            incoming = try Setup(contentsOf: url)
        } catch {
            problem = error.localizedDescription
        }
    }

    /// The settings as they would be with the chosen sections of a setup taken: to be looked
    /// at, and never kept.
    func settings(taking sections: Set<SetupSection>, of setup: Setup) -> InterfaceSettings {
        InterfaceSettings(reading: setup.merged(into: stored, sections: sections))
    }

    /// Takes the chosen sections of a setup, with the settings as they were kept first.
    func take(_ sections: Set<SetupSection>, of setup: Setup) {
        keep()
        settings.take(setup.merged(into: stored, sections: sections))
        for key in sections.flatMap(\.preferences) {
            if let isOn = setup.preferences[key] { defaults.set(isOn, forKey: key) }
        }
    }

    // MARK: - Reset

    /// Puts every section back to Figma's own, with the settings as they were kept first. Two
    /// things stay: Figma's keyboard layout, which Figma keeps on the user's account, and what
    /// the settings file holds that is in no setup.
    func reset() {
        keep()
        settings.take(stored.filter { $0.key == "keyboardLayout" || SetupSection.unshared.contains($0.key) })
        for key in SetupSection.allCases.flatMap(\.preferences) { defaults.removeObject(forKey: key) }
    }

    // MARK: - Back

    /// Keeps every setting as it is: all the sections, and what the file holds besides.
    private func keep() {
        let all = Setup(name: "", sections: Set(SetupSection.allCases), stored: stored)
        let file: [String: Any] = ["settings": stored, "app": all.preferences]
        guard let data = try? JSONSerialization.data(withJSONObject: file),
              (try? data.write(to: Self.keptURL, options: .atomic)) != nil else { return }
        kept = Date()
    }

    /// Puts back the settings an import or a reset replaced, and keeps them no longer.
    func restore() {
        guard let data = try? Data(contentsOf: Self.keptURL),
              let file = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let held = file["settings"] as? [String: Any] else { return }
        settings.take(held)
        for (key, isOn) in (file["app"] as? [String: Bool]) ?? [:] { defaults.set(isOn, forKey: key) }
        try? FileManager.default.removeItem(at: Self.keptURL)
        kept = nil
    }

    // MARK: - Panels

    /// Shows a panel on the window, where there is one, and hands on the file chosen. On the
    /// window and not on a sheet of it: asked for from a sheet that is closing, the sheet is
    /// the key window still, and a panel put on that is never seen. The window shows the
    /// panel once its sheet has gone.
    private func present(_ panel: NSSavePanel, then use: @escaping @MainActor (URL) -> Void) {
        Task {
            let key = NSApp.keyWindow ?? NSApp.mainWindow
            let window = key?.sheetParent ?? key
            let response = if let window { await panel.beginSheetModal(for: window) } else { panel.runModal() }
            if response == .OK, let url = panel.url { use(url) }
        }
    }
}
