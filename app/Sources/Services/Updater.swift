import AppKit
import Sparkle

/// The app's updates, which Sparkle looks for at `SUFeedURL` and checks against `SUPublicEDKey`
/// (both in Info.plist). It looks by itself once a day, and when asked.
///
/// What Sparkle finds is kept, for the Figmod page to say beside the version: Sparkle tells
/// its delegate at every look, its own daily one and one the user asks for among them.
@MainActor
final class Updater: NSObject, ObservableObject, SPUUpdaterDelegate {
    static let shared = Updater()

    /// What the last look at the feed found.
    enum Finding: Equatable {
        /// Nothing yet, or a look that failed: there is nothing to say.
        case unknown
        case looking
        case upToDate
        /// A newer version, by the name the feed gives it ("0.2.0").
        case update(String)
    }

    @Published private(set) var finding = Finding.unknown

    /// Made once the object is, which is its delegate.
    private var controller: SPUStandardUpdaterController!
    private var hasLooked = false

    private override init() {
        super.init()
        controller = SPUStandardUpdaterController(startingUpdater: true, updaterDelegate: self, userDriverDelegate: nil)
    }

    /// Looks for an update and offers it, in Sparkle's own windows.
    func checkForUpdates() {
        controller.checkForUpdates(nil)
    }

    /// Looks at the feed to learn what is there, and offers nothing: once for a run of the
    /// app, where it looks by itself at all. After that Sparkle's daily look keeps it true.
    func look() {
        let updater = controller.updater
        guard !hasLooked, updater.automaticallyChecksForUpdates, !updater.sessionInProgress else { return }
        hasLooked = true
        finding = .looking
        updater.checkForUpdateInformation()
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

    // MARK: - SPUUpdaterDelegate

    func updater(_ updater: SPUUpdater, didFindValidUpdate item: SUAppcastItem) {
        finding = .update(item.displayVersionString)
    }

    /// Up to date only where the feed has a version and none newer. An update this Mac's
    /// system cannot have is not that, and nor is a feed with nothing in it, which Sparkle
    /// also calls up to date: the address answered with a page that was no feed, and the
    /// row said so (seen).
    func updaterDidNotFindUpdate(_ updater: SPUUpdater, error: any Error) {
        let found = (error as NSError).userInfo
        let reason = (found[SPUNoUpdateFoundReasonKey] as? NSNumber).flatMap { SPUNoUpdateFoundReason(rawValue: $0.int32Value) }
        let isLatest = reason == .onLatestVersion || reason == .onNewerThanLatestVersion
        finding = isLatest && found[SPULatestAppcastItemFoundKey] != nil ? .upToDate : .unknown
    }

    /// A look that ended with neither, as one with no network does.
    func updater(_ updater: SPUUpdater, didFinishUpdateCycleFor updateCheck: SPUUpdateCheck, error: (any Error)?) {
        if finding == .looking { finding = .unknown }
    }
}
