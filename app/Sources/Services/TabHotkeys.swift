import AppKit
import Carbon.HIToolbox
import Combine

/// Has ⌘1 to ⌘8 in Figma count its tabs from the first after Home.
///
/// Figma's main process takes those keys before any of its pages has them, and has ⌘1 be Home
/// and ⌘2 the first tab. Nothing in Figma can change that, so the keys are taken before Figma
/// gets them: as system hot keys, which need no permission of the user, and which are only
/// registered while they are wanted. That is while the user has asked for it, Figma is
/// running through Figmod, and Figma is the app in front: at any other time the keys are
/// whoever's they were. ⌘9, Figma's last tab, is left to Figma.
///
/// A press is passed to the proxy, which has Figma's tab strip show the tab by the call a
/// click on it makes (`showTab` in `figmod-proxy.js`). With it goes the frame of Figma's
/// window in front, for the proxy to tell that window's strip by where there are several.
@MainActor
final class TabHotkeys {
    /// The keys by where they are on the keyboard, as Figma reads them: 1 to 8.
    private static let keyCodes = [kVK_ANSI_1, kVK_ANSI_2, kVK_ANSI_3, kVK_ANSI_4, kVK_ANSI_5, kVK_ANSI_6, kVK_ANSI_7, kVK_ANSI_8]
    /// "FGMD", by which the system tells these hot keys from another's.
    private static let signature: OSType = 0x4647_4D44

    private let controller: FigmodController
    private var hotKeys: [EventHotKeyRef] = []
    private var handler: EventHandlerRef?
    private var observers: [Any] = []
    private var statusObserver: AnyCancellable?

    init(controller: FigmodController) {
        self.controller = controller

        var pressed = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, event, userData in
            var id = EventHotKeyID()
            GetEventParameter(event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil,
                              MemoryLayout<EventHotKeyID>.size, nil, &id)
            guard id.signature == TabHotkeys.signature, let userData else { return OSStatus(eventNotHandledErr) }
            let number = Int(id.id)
            // Hot keys come on the main thread, in the app's own run of events.
            MainActor.assumeIsolated {
                Unmanaged<TabHotkeys>.fromOpaque(userData).takeUnretainedValue().show(number)
            }
            return noErr
        }, 1, &pressed, Unmanaged.passUnretained(self).toOpaque(), &handler)

        let changed: @Sendable (Notification) -> Void = { [weak self] _ in
            Task { @MainActor in self?.update() }
        }
        observers = [
            NSWorkspace.shared.notificationCenter.addObserver(
                forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main, using: changed),
            NotificationCenter.default.addObserver(
                forName: UserDefaults.didChangeNotification, object: nil, queue: .main, using: changed),
        ]
        statusObserver = controller.$status.sink { [weak self] _ in
            // The status is published as it is about to change.
            Task { @MainActor in self?.update() }
        }
        update()
    }

    /// Whether the keys are to be taken now.
    private var isWanted: Bool {
        UserDefaults.standard.bool(forKey: UserSettings.tabNumbersSkipHomeKey)
            && controller.status == .modded
            && figmaInFront != nil
    }

    /// The app in front, where it is a Figma running through Figmod.
    private var figmaInFront: (figma: FigmaApp, app: NSRunningApplication)? {
        guard let app = NSWorkspace.shared.frontmostApplication,
              let figma = app.bundleIdentifier.flatMap(FigmaApp.init(rawValue:)),
              controller.moddedFigmas.contains(figma) else { return nil }
        return (figma, app)
    }

    private func update() {
        guard isWanted != !hotKeys.isEmpty else { return }
        if hotKeys.isEmpty {
            for (index, keyCode) in Self.keyCodes.enumerated() {
                var hotKey: EventHotKeyRef?
                let id = EventHotKeyID(signature: Self.signature, id: UInt32(index + 1))
                // A key another app holds is not to be had, and stays Figma's.
                if RegisterEventHotKey(UInt32(keyCode), UInt32(cmdKey), id, GetApplicationEventTarget(), 0, &hotKey) == noErr,
                   let hotKey {
                    hotKeys.append(hotKey)
                }
            }
        } else {
            hotKeys.forEach { UnregisterEventHotKey($0) }
            hotKeys = []
        }
    }

    private func show(_ number: Int) {
        guard let front = figmaInFront else { return }
        controller.showTab(number, of: front.figma, inWindow: Self.windowFrame(of: front.app) ?? .zero)
    }

    /// The frame of an app's window in front. The system lists windows from the front back.
    private static func windowFrame(of figma: NSRunningApplication) -> CGRect? {
        let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
            as? [[CFString: Any]] ?? []
        let front = windows.first {
            $0[kCGWindowOwnerPID] as? pid_t == figma.processIdentifier && $0[kCGWindowLayer] as? Int == 0
        }
        return (front?[kCGWindowBounds] as? NSDictionary).flatMap { CGRect(dictionaryRepresentation: $0) }
    }
}
