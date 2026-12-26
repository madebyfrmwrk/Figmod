import AppKit
import Combine
import SwiftUI

/// The app's one window: a normal titled, resizable window that follows the system appearance.
/// Closing it hides it; the app stays in the menu bar and "Open Figmod…" brings it back.
@MainActor
final class MainWindowController: NSWindowController, NSWindowDelegate {
    private static let frameName = "FigmodMainWindow"
    /// The size the window opens at the first time. After that it reopens where it was left.
    private static let defaultSize = NSSize(width: 1080, height: 680)

    private var controller: FigmodController?
    private var welcomeObserver: Any?
    private var relaunchObserver: AnyCancellable?
    private var isRelaunchingFigma = false
    private var activeObserver: Any?
    private var resignObserver: Any?
    private var revealObserver: Any?

    convenience init(userSettings: UserSettings, interfaceSettings: InterfaceSettings, controller: FigmodController, exchange: SetupExchange) {
        let window = MainWindow(
            contentRect: NSRect(origin: .zero, size: Self.defaultSize),
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.title = "Figmod"
        window.isReleasedWhenClosed = false

        self.init(window: window)
        self.controller = controller
        window.delegate = self

        // An `NSHostingController` as the content view controller, with the toolbar and title
        // bridged: that is what lets SwiftUI own the window chrome, so `NavigationSplitView`
        // draws the native sidebar and unified toolbar a SwiftUI-scene window gets. The minimum
        // size lives on the content (`MainWindowView`) and `[.minSize]` carries it to the window.
        let host = NSHostingController(
            rootView: MainWindowView()
                .environmentObject(userSettings)
                .environmentObject(interfaceSettings)
                .environmentObject(controller)
                .environmentObject(exchange)
        )
        host.sceneBridgingOptions = [.toolbars, .title]
        host.sizingOptions = [.minSize]
        window.contentViewController = host

        // After the content view controller is set, which resizes the window to the content's
        // minimum: restore the saved frame, or centre at the default size on first launch.
        if !window.setFrameUsingName(Self.frameName) {
            // As much of the default size as the screen has room for.
            var size = Self.defaultSize
            if let visible = (window.screen ?? NSScreen.main)?.visibleFrame.size {
                size.width = min(size.width, visible.width)
                size.height = min(size.height, visible.height)
            }
            window.setContentSize(size)
            window.center()
        }
        window.setFrameAutosaveName(Self.frameName)

        if !OnboardingVersion.isComplete {
            showWelcomeChrome()
        }

        // A turn later: a published value is sent before it is stored, and a window ordered
        // about in between has SwiftUI draw it with the old one and nothing to redraw it for.
        relaunchObserver = controller.$status.receive(on: DispatchQueue.main).sink { [weak self] status in
            self?.isRelaunchingFigma = status.isBusy
            self?.holdAboveFigma()
        }
        // A relaunch can begin before the app is the active one: at launch, when it is asked
        // to enable as it opens, and when the user comes to it from another app meanwhile.
        activeObserver = NotificationCenter.default.addObserver(
            forName: NSApplication.didBecomeActiveNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated { self?.holdAboveFigma() }
        }
        resignObserver = NotificationCenter.default.addObserver(
            forName: NSApplication.didResignActiveNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self, self.revealObserver == nil else { return }
                self.window?.level = .normal
            }
        }
    }

    /// Figma puts its window in front of every other as it opens, whether or not it is the
    /// active app. While Figmod relaunches it the window is held a level above, so that Figma
    /// opens behind it, and comes back down in front of Figma's once that is up. Only while
    /// Figmod is the active app: in front of another one, Figma is that app's business.
    private func holdAboveFigma() {
        guard let window, revealObserver == nil else { return }
        if isRelaunchingFigma, NSApp.isActive {
            window.level = .floating
        } else if window.level == .floating {
            window.level = .normal
            // Closed meanwhile, it stays closed.
            if window.isVisible { window.orderFront(nil) }
        }
    }

    /// Bring Figma's window up to just behind this one, for a change made here to be seen in:
    /// of the Figmas running through Figmod, the one whose window is nearest the front.
    /// Only the app in front can put another's window there, and only by handing it the
    /// front: Figma is made the active app with this window held above it, and the front is
    /// taken back as soon as it has it. Nothing happens when Figma is behind already.
    func revealFigma() {
        // Not while the user is typing: for the moment Figma has the front, a key would go to it.
        guard let window, let controller, NSApp.isActive, revealObserver == nil, !(NSApp.keyWindow?.firstResponder is NSText),
              let figma = nearestTheFront(controller.moddedFigmas), !isNextWindow(of: figma) else { return }

        window.level = .floating
        revealObserver = NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didActivateApplicationNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated { self?.endReveal() }
        }
        NSApp.yieldActivation(to: figma)
        if !figma.activate(from: .current) { endReveal() }
    }

    private func endReveal() {
        guard let revealObserver else { return }
        NSWorkspace.shared.notificationCenter.removeObserver(revealObserver)
        self.revealObserver = nil
        NSApp.activate(ignoringOtherApps: true)
        window?.makeKeyAndOrderFront(nil)
        window?.level = .normal
    }

    /// Of those Figmas, the running one whose window is nearest the front.
    private func nearestTheFront(_ figmas: [FigmaApp]) -> NSRunningApplication? {
        let running = figmas.compactMap { NSRunningApplication.runningApplications(withBundleIdentifier: $0.bundleID).first }
        let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
            as? [[CFString: Any]] ?? []
        let owners = windows.filter { $0[kCGWindowLayer] as? Int == 0 }.compactMap { $0[kCGWindowOwnerPID] as? pid_t }
        return owners.lazy.compactMap { owner in running.first { $0.processIdentifier == owner } }.first ?? running.first
    }

    /// Whether the first window behind this app's is one of the given app's.
    private func isNextWindow(of app: NSRunningApplication) -> Bool {
        let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
            as? [[CFString: Any]] ?? []
        let next = windows.first {
            $0[kCGWindowLayer] as? Int == 0 && $0[kCGWindowOwnerPID] as? pid_t != ProcessInfo.processInfo.processIdentifier
        }
        return next?[kCGWindowOwnerPID] as? pid_t == app.processIdentifier
    }

    /// Above the welcome screen the window shows its traffic lights and nothing else: no title
    /// and no bar. The toolbar is empty, and there for AppKit to give the window the shape and
    /// the traffic-light inset it has around the pages' toolbar.
    private func showWelcomeChrome() {
        window?.titleVisibility = .hidden
        window?.titlebarAppearsTransparent = true
        window?.toolbar = NSToolbar()
        window?.toolbarStyle = .unified
        welcomeObserver = NotificationCenter.default.addObserver(
            forName: UserDefaults.didChangeNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            // Now, not a turn later: the window is to be as it was made before SwiftUI builds
            // the pages' toolbar into it.
            MainActor.assumeIsolated { self?.endWelcomeChromeIfComplete() }
        }
    }

    private func endWelcomeChromeIfComplete() {
        guard OnboardingVersion.isComplete, let welcomeObserver else { return }
        NotificationCenter.default.removeObserver(welcomeObserver)
        self.welcomeObserver = nil
        window?.toolbar = nil
        window?.toolbarStyle = .automatic
        window?.titlebarAppearsTransparent = false
        window?.titleVisibility = .visible
    }

    /// Show the window in front of the app the user is in. The Dock icon comes back with it:
    /// the app sits in the menu bar as `.accessory` while the window is closed.
    func showAndFocus() {
        if NSApp.activationPolicy() != .regular {
            NSApp.setActivationPolicy(.regular)
        }
        showWindow(nil)
        window?.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        // An update Sparkle has for the user is over the window, not under it.
        Updater.shared.showOfferedUpdate()
    }

    /// The user has come to Figmod: an update held for that is shown. Where they came by
    /// the Dock, the window is brought forward after this (`showAndFocus`), over the update,
    /// which is why that brings the update forward again (seen: it was left under the window).
    func windowDidBecomeKey(_ notification: Notification) {
        Updater.shared.showHeldUpdate()
    }

    func windowWillClose(_ notification: Notification) {
        // The welcome's, if it is still up.
        WelcomeBackdropWindow.dismiss()
        // Back to the menu bar. Deferred a turn: the window still reads as visible here, and
        // changing the policy under a visible window is unreliable.
        DispatchQueue.main.async {
            NSApp.setActivationPolicy(.accessory)
        }
    }
}

/// The main window. A click anywhere outside the text field that is being edited ends the
/// editing, as one does on the web and in Figma. AppKit by itself leaves a field focused until
/// something else takes the focus, and little in this window does. A field left focused also
/// keeps Figma from being brought up behind the window (`revealFigma`).
private final class MainWindow: NSWindow {
    /// Not while an export's place is asked for from behind another app (`ExportSaver`). As
    /// its panel goes, AppKit makes key whatever window of the app can be, and a window made
    /// key comes to the front: this one came up over Figma for a moment after every save,
    /// which the owner saw. Measured in a throwaway app: able to be key, the window is in
    /// front of the other app's as the panel ends; unable, it does not move.
    override var canBecomeKey: Bool { !ExportSaver.isPlacing && super.canBecomeKey }
    override var canBecomeMain: Bool { !ExportSaver.isPlacing && super.canBecomeMain }

    /// ⌃⌘F, the key full screen had before 🌐F. The menu's Enter Full Screen is AppKit's own,
    /// which SwiftUI has it put in the View menu, and answers to 🌐F alone. Where an app's
    /// main menu declares the item with ⌃⌘F, AppKit keeps that key beside 🌐F as a hidden
    /// item of the menu; one declared here is gone the first time SwiftUI makes the View
    /// menu again, which is when it is opened. So the window takes the key, as a window is
    /// asked to before the menu is, and does what the menu's item does.
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if super.performKeyEquivalent(with: event) { return true }
        guard event.modifierFlags.intersection(.deviceIndependentFlagsMask) == [.control, .command],
              event.charactersIgnoringModifiers?.lowercased() == "f" else { return false }
        toggleFullScreen(nil)
        return true
    }

    override func sendEvent(_ event: NSEvent) {
        if event.type == .leftMouseDown, let editor = firstResponder as? NSText {
            // The field editor stands in for the field it edits, which is its delegate.
            let field = editor.delegate as? NSView ?? editor
            if !field.convert(field.bounds, to: nil).contains(event.locationInWindow) {
                makeFirstResponder(nil)
            }
        }
        super.sendEvent(event)
    }
}
