import AppKit
import Sparkle

/// The app's updates, which Sparkle looks for at `SUFeedURL` and checks against `SUPublicEDKey`
/// (both in Info.plist). It looks by itself once a day, and when asked.
///
/// What Sparkle finds is kept, for the Figmod page to say beside the version: Sparkle tells
/// its delegate at every look, its own daily one and one the user asks for among them.
///
/// An update Sparkle finds by itself is offered when the user is in Figmod or next comes to
/// it, and never by taking the front from the app they are in, until it has gone a week
/// without being installed: see the user driver's delegate, below. Sparkle calls that
/// delegate on the main thread, as it does this one, and its protocol does not say so.
@MainActor
final class Updater: NSObject, ObservableObject, SPUUpdaterDelegate, @preconcurrency SPUStandardUserDriverDelegate {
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

    /// How long an update can go without being installed before Figmod comes forward with it.
    private static let patience: TimeInterval = 7 * 24 * 60 * 60

    /// An update Sparkle found by itself and has for the user: held until it is shown, and
    /// shown until the user answers it.
    private enum Offer { case none, held, shown }

    private var offer = Offer.none {
        didSet {
            guard offer != .held else { return }
            wait?.cancel()
            wait = nil
        }
    }

    /// Ends when a held update has waited `patience`.
    private var wait: Task<Void, Never>?

    private override init() {
        super.init()
        controller = SPUStandardUpdaterController(startingUpdater: true, updaterDelegate: self, userDriverDelegate: self)
    }

    /// Looks for an update and offers it, in Sparkle's own windows.
    func checkForUpdates() {
        controller.checkForUpdates(nil)
    }

    /// Looks at the feed as Sparkle's daily look does, for the Figmod page to have what is
    /// there to say: once for a run of the app, where it looks by itself at all. After that
    /// Sparkle's daily look keeps it true. An update it finds is offered, as one the daily
    /// look finds is. A look that offers nothing (`checkForUpdateInformation`) counts with
    /// Sparkle as the day's look all the same, so the look that offers was put off a day at
    /// every run of the app, and one opened each morning was never offered an update.
    func look() {
        let updater = controller.updater
        guard !hasLooked, updater.automaticallyChecksForUpdates, !updater.sessionInProgress else { return }
        hasLooked = true
        finding = .looking
        updater.checkForUpdatesInBackground()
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
        if updateFound == nil {
            UserDefaults.standard.set([Plugin.release: Date()], forKey: UserSettings.updateFoundKey)
        }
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
        UserDefaults.standard.removeObject(forKey: UserSettings.updateFoundKey)
    }

    /// A look that ended with neither, as one with no network does.
    func updater(_ updater: SPUUpdater, didFinishUpdateCycleFor updateCheck: SPUUpdateCheck, error: (any Error)?) {
        if finding == .looking { finding = .unknown }
    }

    func updater(_ updater: SPUUpdater, userDidMake choice: SPUUserUpdateChoice, forUpdate updateItem: SUAppcastItem, state: SPUUserUpdateState) {
        offer = .none
    }

    // MARK: - SPUStandardUserDriverDelegate

    /// An update Sparkle finds by itself is Figmod's to show, by Sparkle's own means for it
    /// (its "gentle reminders"). Left to show it, Sparkle takes the front from whatever app
    /// the user is in where Figmod has just been opened, as at login, and otherwise shows it
    /// behind every other app while Figmod is in the menu bar alone, where it is not seen:
    /// behind Figmod's own window too, once that is opened.
    var supportsGentleScheduledUpdateReminders: Bool { true }

    func standardUserDriverShouldHandleShowingScheduledUpdate(_ update: SUAppcastItem, andInImmediateFocus immediateFocus: Bool) -> Bool {
        false
    }

    /// Shown at once where the user is in Figmod, and otherwise held until they next come to
    /// its window (`MainWindowController`), as Sparkle has it for an app in the Dock. One that
    /// has waited `patience` is not held: Figmod comes forward with it, now or when the wait
    /// ends.
    func standardUserDriverWillHandleShowingUpdate(_ handleShowingUpdate: Bool, forUpdate update: SUAppcastItem, state: SPUUserUpdateState) {
        guard !handleShowingUpdate else { return }
        offer = .held
        let waited = updateFound.map { Date().timeIntervalSince($0) } ?? 0
        if NSApp.isActive || waited >= Self.patience {
            showOffer()
        } else {
            wait = Task { [weak self] in
                // By the clock that goes on while the Mac sleeps.
                try? await Task.sleep(for: .seconds(Self.patience - waited))
                guard !Task.isCancelled else { return }
                self?.showOffer()
            }
        }
    }

    func standardUserDriverDidReceiveUserAttention(forUpdate update: SUAppcastItem) {
        offer = .shown
    }

    func standardUserDriverWillFinishUpdateSession() {
        offer = .none
    }

    /// Shows an update that is held, where there is one: for when the user comes to Figmod.
    func showHeldUpdate() {
        guard offer == .held else { return }
        showOffer()
    }

    /// Shows an update that is held, and brings one that is shown forward again: for when
    /// Figmod's window is brought forward, which puts it over the update.
    func showOfferedUpdate() {
        guard offer != .none else { return }
        showOffer()
    }

    /// Has Sparkle show the update it has: asked to look while it has one, it shows that
    /// one, and brings Figmod forward for it where Figmod is not in front. Not while a place
    /// is asked for an export, where Figmod is in front for its panel alone.
    private func showOffer() {
        guard !ExportSaver.isPlacing else { return }
        controller.updater.checkForUpdates()
    }

    /// When the running version first found a newer one. Kept by the version, so that one
    /// that has been updated begins again with the next.
    private var updateFound: Date? {
        UserDefaults.standard.dictionary(forKey: UserSettings.updateFoundKey)?[Plugin.release] as? Date
    }
}
