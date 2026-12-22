import AppKit
import Combine
import SwiftUI

/// The main window and the menu-bar item both show what Figmod is doing to Figma and offer to
/// enable or disable it. Launching the app changes nothing in Figma unless the user has asked
/// it to enable at launch. The first launch shows the welcome screen over a backdrop.
@MainActor
final class FigmodAppDelegate: NSObject, NSApplicationDelegate {
    private let userSettings = UserSettings()
    private let controller = FigmodController()
    private var tabHotkeys: TabHotkeys?
    private var statusItem: NSStatusItem?
    private var statusObserver: AnyCancellable?
    private let interfaceSettings = InterfaceSettings()
    private lazy var exchange = SetupExchange(settings: interfaceSettings)
    private lazy var mainWindow = MainWindowController(
        userSettings: userSettings,
        interfaceSettings: interfaceSettings,
        controller: controller,
        exchange: exchange
    )
    private var hasLaunched = false
    private var defaultsObserver: Any?
    private var changeObserver: AnyCancellable?
    private var loadObserver: AnyCancellable?
    /// Whether a Figma was running through Figmod when its status last changed.
    private var wasModded = false
    private var isAsking = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        // One Figmod at a time. The system keeps to one of an app only by where it is, so a
        // copy opened from somewhere else (a disk image, Downloads, a build) runs beside one
        // that is running: and two each relaunch Figma through a proxy of their own, each
        // taking the other's Figma for one launched without it, over and over. The owner had
        // Figma start again every few seconds that way (22 December 2026). So this one goes,
        // before it has touched anything, and the one that is running is opened as a click
        // on its icon opens it, which shows its window.
        let running = NSRunningApplication.runningApplications(withBundleIdentifier: Bundle.main.bundleIdentifier ?? "")
            .first { $0.processIdentifier != ProcessInfo.processInfo.processIdentifier && !$0.isTerminated }
        if let running {
            // By `open`, and waited for: asked of the workspace from here, the one opened
            // was not shown (tried), and this one is gone the moment it has asked.
            if let url = running.bundleURL {
                let open = Process()
                open.executableURL = URL(fileURLWithPath: "/usr/bin/open")
                open.arguments = [url.path]
                try? open.run()
                open.waitUntilExit()
            }
            exit(0)
        }

        // Close the blank window the Settings scene opens at launch.
        NSApp.windows.forEach { $0.orderOut(nil) }

        // Starts Sparkle, which looks for an update on its own schedule from here on.
        _ = Updater.shared

        tabHotkeys = TabHotkeys(controller: controller)

        if showInMenuBar {
            setupStatusItem()
        }

        // The menu-bar visibility preference is an @AppStorage flag in the UI; watch defaults
        // so toggling it there adds or removes the status item.
        defaultsObserver = NotificationCenter.default.addObserver(
            forName: UserDefaults.didChangeNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor in self?.updateStatusItemVisibility() }
        }

        // A change is made to be seen: in Figma, which is brought up behind the window, or not
        // at all while Figmod is disabled, which the user is told.
        changeObserver = interfaceSettings.changes.sink { [weak self] in
            guard let self else { return }
            switch controller.status {
            case .modded: mainWindow.revealFigma()
            case .stock, .failed: ToastWindow.show(message: "Enable Figmod to see your changes", icon: "info.circle")
            case .starting, .waiting, .restoring: break
            }
        }

        // Figma started through Figmod has loaded its files with the settings as they are.
        // The first of them to: with one running already, another's start says nothing of
        // what the first loaded with.
        loadObserver = controller.$status.sink { [weak self] _ in
            guard let self else { return }
            let isModded = !controller.moddedFigmas.isEmpty
            if isModded, !wasModded { interfaceSettings.figmaDidLoad() }
            wasModded = isModded
        }

        controller.confirmRestart = { [weak self] question in
            await self?.ask(question) ?? false
        }

        hasLaunched = true
        // Begun before the window shows, so that the window never shows Figmod as not
        // enabled for a moment: the Figmod page's offer to enable it started to come in
        // and went again, which the owner saw.
        if OnboardingVersion.isComplete, UserDefaults.standard.bool(forKey: UserSettings.enableAtLaunchKey) {
            controller.start()
        }
        openMainWindow()
        if !OnboardingVersion.isComplete, let window = mainWindow.window {
            WelcomeBackdropWindow.show(below: window)
        }
    }

    /// A `.figmod` file opened from Finder, which starts the app where it is not running: its
    /// setup is held for the window to ask about. A file that starts the app comes before the
    /// app has finished launching, which is when the window is first shown.
    func application(_ application: NSApplication, open urls: [URL]) {
        guard let url = urls.first(where: { $0.pathExtension.lowercased() == Setup.fileExtension }) else { return }
        exchange.open(url)
        if hasLaunched { openMainWindow() }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        openMainWindow()
        return false
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        let restarting = controller.figmasQuitRestarts
        guard !restarting.isEmpty, !isSystemQuit else { return .terminateNow }
        guard !isAsking else { return .terminateCancel }
        Task {
            NSApp.reply(toApplicationShouldTerminate: await ask(.quit(restarting)))
        }
        return .terminateLater
    }

    /// Logging out, restarting and shutting down quit every app, Figma among them: there is
    /// nothing to ask, and asking would hold them up.
    private var isSystemQuit: Bool {
        NSAppleEventManager.shared().currentAppleEvent?.attributeDescriptor(forKeyword: kAEQuitReason) != nil
    }

    /// Put the question on the main window when it is showing, and by itself when it is not.
    /// One at a time: while one is up, another is answered no.
    private func ask(_ question: RestartQuestion) async -> Bool {
        guard !isAsking else { return false }
        isAsking = true
        defer { isAsking = false }

        let alert = question.alert
        NSApp.activate(ignoringOtherApps: true)
        guard let window = mainWindow.window, window.isVisible else {
            return alert.runModal() == .alertFirstButtonReturn
        }
        window.makeKeyAndOrderFront(nil)
        return await alert.beginSheetModal(for: window) == .alertFirstButtonReturn
    }

    func applicationWillTerminate(_ notification: Notification) {
        interfaceSettings.flush()
        controller.shutdown()
    }

    private var showInMenuBar: Bool {
        UserDefaults.standard.object(forKey: "showInMenuBar") as? Bool ?? true
    }

    // MARK: - Status item

    private func setupStatusItem() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        let icon = NSImage(named: "MenuBarIcon")
        icon?.size = NSSize(width: 15, height: 15)
        icon?.isTemplate = true
        icon?.accessibilityDescription = "Figmod"
        item.button?.image = icon
        // Dimmed while Figmod is disabled, the way the system dims an item that is off: it
        // still opens its menu. The status is reported as it is now and then as it changes.
        statusObserver = controller.$status.sink { [weak item] status in
            item?.button?.appearsDisabled = !status.isEnabled
        }

        let menu = NSMenu()
        menu.delegate = self
        item.menu = menu
        statusItem = item
    }

    private func updateStatusItemVisibility() {
        if showInMenuBar {
            if statusItem == nil { setupStatusItem() }
        } else if let item = statusItem {
            NSStatusBar.system.removeStatusItem(item)
            statusItem = nil
            statusObserver = nil
        }
    }

    // MARK: - Actions

    @objc private func openMainWindow() {
        mainWindow.showAndFocus()
    }

    @objc private func toggleFigmod() {
        controller.toggle()
    }

    @objc private func quit() {
        NSApp.terminate(nil)
    }
}

extension FigmodAppDelegate: NSMenuDelegate {
    func menuWillOpen(_ menu: NSMenu) {
        menu.removeAllItems()

        let status = NSMenuItem(title: controller.status.text, action: nil, keyEquivalent: "")
        status.isEnabled = false
        menu.addItem(status)
        menu.addItem(.separator())
        menu.addItem(NSMenuItem(title: "Open Figmod…", action: #selector(openMainWindow), keyEquivalent: ""))
        menu.addItem(.separator())
        let toggle = NSMenuItem(title: controller.status.actionTitle, action: #selector(toggleFigmod), keyEquivalent: "")
        menu.addItem(toggle)
        menu.addItem(.separator())
        menu.addItem(Updater.shared.makeMenuItem())
        menu.addItem(NSMenuItem(title: "Quit Figmod", action: #selector(quit), keyEquivalent: "q"))
        menu.items.forEach { $0.target = self }

        // After the targets are set, which is what enables an item.
        menu.autoenablesItems = false
        toggle.isEnabled = !controller.isBusy
    }
}
