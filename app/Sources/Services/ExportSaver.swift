import AppKit
import UniformTypeIdentifiers

/// Where an export goes that Figma's own app cannot save: a picture in a format Figma has
/// none of, which the proxy made and has no place for. The proxy asks, and the user answers
/// in the system's own panel, as for an export of Figma's: a name for one file, a folder for
/// several or for any that is in a folder of its own.
@MainActor
enum ExportSaver {
    /// The folder last saved into, where the next panel begins.
    private static let folderKey = "exportFolder"

    /// Whether a place is being asked for from behind another app. The main window stays
    /// where it is meanwhile (`MainWindow`): the panel is all of Figmod that is to show.
    private(set) static var isPlacing = false

    /// The file to write, for one name with no folder in it, or the folder to write them all
    /// in; nil where the user turned it down. Figmod is made the active app for the panel,
    /// which takes no key otherwise, and the app that was in front has the front back after:
    /// handed it, as only the app in front can.
    static func place(for names: [String]) -> URL? {
        let front = NSWorkspace.shared.frontmostApplication.flatMap { $0 == .current ? nil : $0 }
        isPlacing = front != nil
        defer {
            if let front {
                NSApp.yieldActivation(to: front)
                front.activate(from: .current)
            }
            // Once the front is given up: until then a window that can be key is made key.
            DispatchQueue.main.async { isPlacing = false }
        }
        NSApp.activate(ignoringOtherApps: true)
        let last = UserDefaults.standard.url(forKey: folderKey)
        guard let place = names.count == 1 && !names[0].contains("/") ? file(named: names[0], in: last) : folder(for: names, startingIn: last) else { return nil }
        UserDefaults.standard.set(names.count == 1 && !names[0].contains("/") ? place.deletingLastPathComponent() : place, forKey: folderKey)
        return place
    }

    private static func file(named name: String, in folder: URL?) -> URL? {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = name
        panel.directoryURL = folder
        panel.canCreateDirectories = true
        if let type = UTType(filenameExtension: (name as NSString).pathExtension) { panel.allowedContentTypes = [type] }
        return panel.runModal() == .OK ? panel.url : nil
    }

    /// A folder for the files, asked again of any they would replace there.
    private static func folder(for names: [String], startingIn folder: URL?) -> URL? {
        let panel = NSOpenPanel()
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.canCreateDirectories = true
        panel.directoryURL = folder
        panel.prompt = "Export"
        panel.message = names.count == 1 ? "Choose where to export 1 file." : "Choose where to export \(names.count) files."
        guard panel.runModal() == .OK, let chosen = panel.url else { return nil }
        let replaced = names.filter { FileManager.default.fileExists(atPath: chosen.appendingPathComponent($0).path) }
        guard !replaced.isEmpty else { return chosen }
        let alert = NSAlert()
        alert.messageText = replaced.count == 1 ? "Replace “\(replaced[0])”?" : "Replace \(replaced.count) files?"
        alert.informativeText = "“\(chosen.lastPathComponent)” already has \(replaced.count == 1 ? "a file of that name" : "files of those names"). Replacing \(replaced.count == 1 ? "it" : "them") can’t be undone."
        alert.addButton(withTitle: "Replace")
        alert.addButton(withTitle: "Cancel")
        return alert.runModal() == .alertFirstButtonReturn ? chosen : nil
    }
}
