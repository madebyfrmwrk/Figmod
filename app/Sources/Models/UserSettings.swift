import AppKit
import ServiceManagement
import SwiftUI

/// App-level preferences, persisted in `UserDefaults`.
@MainActor
final class UserSettings: ObservableObject {
    /// Read from the system, which the user can also change in Login Items.
    var launchAtLogin: Bool {
        get { SMAppService.mainApp.status == .enabled }
        set {
            objectWillChange.send()
            do {
                if newValue {
                    try SMAppService.mainApp.register()
                } else {
                    try SMAppService.mainApp.unregister()
                }
            } catch {
                NSLog("Figmod: Launch at login failed: \(error)")
            }
        }
    }

    @AppStorage("showInMenuBar") var showInMenuBar: Bool = true

    /// Whether opening the app enables Figmod, which relaunches Figma.
    static let enableAtLaunchKey = "enableAtLaunch"

    /// The one Figma app Figmod runs, by its bundle id (`FigmaApp`), where the user chose
    /// one. With none kept it runs every Figma on this Mac.
    static let figmaAppKey = "figmaApp"

    /// Whether ⌘1 to ⌘8 in Figma count its tabs from the first after Home (`TabHotkeys`).
    nonisolated static let tabNumbersSkipHomeKey = "tabNumbersSkipHome"

    /// The version of the app whose new plugins the user has seen, or begun with.
    static let seenPluginsVersionKey = "seenPluginsVersion"

    /// The version of the app whose release notes the user has been shown, or begun with.
    static let seenReleaseNotesVersionKey = "seenReleaseNotesVersion"

    /// The sections last chosen to go in an exported setup, their names with commas between.
    static let exportedSectionsKey = "exportedSections"

    /// When the running version first found a newer one, by that version (`Updater`).
    static let updateFoundKey = "updateFound"
}
