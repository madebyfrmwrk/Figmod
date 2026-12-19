import AppKit

/// A short message in a pill at the foot of the screen, over everything, that goes by itself.
/// AnyPiP's small toast.
///
/// Deliberately `NSWindow`, not `NSPanel`: a non-activating panel was observed to make
/// VoiceOver announce a "System dialogue" beside the announcement posted here. A borderless
/// window cannot become key either. Do not change it without testing VoiceOver again.
final class ToastWindow: NSWindow {
    private static var current: ToastWindow?

    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }

    /// Does nothing while a toast with the same message is up, so that a change reported at
    /// every step of a drag shows one.
    static func show(message: String, icon: String, duration: TimeInterval = 2.5) {
        guard current?.message != message, let screen = preferredScreen() else { return }
        announce(message)
        current?.orderOut(nil)
        present(ToastWindow(message: message, icon: icon, screen: screen), duration: duration)
    }

    private static func present(_ toast: ToastWindow, duration: TimeInterval) {
        let reduceMotion = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion

        toast.alphaValue = reduceMotion ? 1 : 0
        toast.orderFrontRegardless()
        current = toast

        if !reduceMotion {
            NSAnimationContext.runAnimationGroup { context in
                context.duration = 0.15
                toast.animator().alphaValue = 1
            }
        }

        DispatchQueue.main.asyncAfter(deadline: .now() + duration) {
            if reduceMotion {
                close(toast)
            } else {
                NSAnimationContext.runAnimationGroup { context in
                    context.duration = 0.4
                    toast.animator().alphaValue = 0
                } completionHandler: {
                    Task { @MainActor in close(toast) }
                }
            }
        }
    }

    private static func close(_ toast: ToastWindow) {
        toast.orderOut(nil)
        if current === toast { current = nil }
    }

    private let message: String

    private init(message: String, icon: String, screen: NSScreen) {
        self.message = message
        let height: CGFloat = 40
        let iconSize: CGFloat = 18
        let spacing: CGFloat = 8
        let padding: CGFloat = 16

        let iconView = NSImageView()
        iconView.image = NSImage(systemSymbolName: icon, accessibilityDescription: nil)?
            .withSymbolConfiguration(NSImage.SymbolConfiguration(pointSize: iconSize, weight: .medium))
        iconView.contentTintColor = .labelColor
        iconView.translatesAutoresizingMaskIntoConstraints = false
        iconView.setContentHuggingPriority(.required, for: .horizontal)
        iconView.setContentCompressionResistancePriority(.required, for: .horizontal)
        NSLayoutConstraint.activate([
            iconView.widthAnchor.constraint(equalToConstant: iconSize),
            iconView.heightAnchor.constraint(equalToConstant: iconSize),
        ])

        let label = NSTextField(labelWithString: message)
        label.font = .systemFont(ofSize: 14, weight: .medium)
        label.textColor = .labelColor
        label.lineBreakMode = .byTruncatingTail
        label.maximumNumberOfLines = 1
        label.translatesAutoresizingMaskIntoConstraints = false
        label.setContentHuggingPriority(.defaultLow, for: .horizontal)

        // From the label's own size, not the stack's fitting size, which lays the stack out
        // and can trip AppKit's layout-recursion guard when a toast is shown from a layout pass.
        let fitting = ceil(label.intrinsicContentSize.width) + iconSize + spacing + padding * 2
        let size = CGSize(width: min(max(120, screen.frame.width - 80), fitting), height: height)

        // A small fixed margin above the Dock, which the visible frame leaves out.
        let area = screen.visibleFrame
        super.init(
            contentRect: CGRect(x: area.midX - size.width / 2, y: area.minY + 24, width: size.width, height: size.height),
            styleMask: .borderless,
            backing: .buffered,
            defer: false
        )
        level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.maximumWindow)) + 1)
        isOpaque = false
        backgroundColor = .clear
        ignoresMouseEvents = true
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary]
        hasShadow = true
        isReleasedWhenClosed = false

        let container = NSView(frame: CGRect(origin: .zero, size: size))
        container.wantsLayer = true

        let background = NSVisualEffectView(frame: container.bounds)
        background.material = .hudWindow
        background.state = .active
        background.wantsLayer = true
        background.layer?.cornerRadius = height / 2
        background.layer?.cornerCurve = .continuous
        background.layer?.masksToBounds = true
        background.autoresizingMask = [.width, .height]
        container.addSubview(background)

        let stack = NSStackView(views: [iconView, label])
        stack.orientation = .horizontal
        stack.spacing = spacing
        stack.alignment = .centerY
        stack.edgeInsets = NSEdgeInsets(top: 0, left: padding, bottom: 0, right: padding)
        stack.translatesAutoresizingMaskIntoConstraints = false
        container.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            stack.topAnchor.constraint(equalTo: container.topAnchor),
            stack.bottomAnchor.constraint(equalTo: container.bottomAnchor),
        ])

        contentView = container
    }

    /// The screen the pointer is on.
    private static func preferredScreen() -> NSScreen? {
        let mouse = NSEvent.mouseLocation
        return NSScreen.screens.first { NSMouseInRect(mouse, $0.frame, false) } ?? NSScreen.main
    }

    private static func announce(_ message: String) {
        NSAccessibility.post(
            element: NSApp as Any,
            notification: .announcementRequested,
            userInfo: [
                .announcement: message,
                .priority: NSAccessibilityPriorityLevel.medium.rawValue,
            ]
        )
    }
}
