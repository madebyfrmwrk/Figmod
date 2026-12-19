import AppKit
import Sparkle

/// The app's updates, which Sparkle looks for at `SUFeedURL` and checks against `SUPublicEDKey`
/// (both in Info.plist). It looks by itself once a day, and when asked.
@MainActor
final class Updater {
    static let shared = Updater()

    private let controller = SPUStandardUpdaterController(
        startingUpdater: true,
        updaterDelegate: nil,
        userDriverDelegate: nil
    )

    private init() {}

    func checkForUpdates() {
        controller.checkForUpdates(nil)
    }

    /// "Check for Updates…" for a menu, which Sparkle itself answers and disables while it is busy.
    func makeMenuItem() -> NSMenuItem {
        let item = NSMenuItem(
            title: "Check for Updates…",
            action: #selector(SPUStandardUpdaterController.checkForUpdates(_:)),
            keyEquivalent: ""
        )
        item.target = controller
        return item
    }
}
