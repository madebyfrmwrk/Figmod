import AppKit
import SwiftUI

/// Shows Figma's label for a tool in a window of its own, over the window the tool is in.
///
/// Drawn in the page, the label was cut off wherever it left the page: under the sidebar, under
/// the title bar, at the window's edge. A window of its own is above all of them, as the
/// system's own help tags are, and may reach past the app's window. It keeps to the screen:
/// where the screen's edge is in its way it moves aside, and its point stays over the tool.
///
/// Placed in the `background` of the view whose space `target` is in.
struct FloatingTooltip: NSViewRepresentable {
    struct Label {
        let title: String
        let shortcut: String?
        let fill: Color
        /// The tool's frame, which the label is centred over.
        let target: CGRect
    }

    /// Nil shows nothing.
    var label: Label?

    func makeNSView(context: Context) -> NSView { Anchor() }

    func updateNSView(_ nsView: NSView, context: Context) {
        (nsView as? Anchor)?.show(label)
    }

    static func dismantleNSView(_ nsView: NSView, coordinator: ()) {
        (nsView as? Anchor)?.show(nil)
    }

    private final class Anchor: NSView {
        /// Round the label, for its shadow.
        private static let margin: CGFloat = 8
        /// Between the label's point and the tool.
        private static let gap: CGFloat = 1

        private var label: Label?
        private var scrollObserver: NSObjectProtocol?

        private let host = NSHostingView(rootView: AnyView(EmptyView()))
        private lazy var tip: NSWindow = {
            let tip = NSWindow(contentRect: .zero, styleMask: .borderless, backing: .buffered, defer: true)
            tip.isOpaque = false
            tip.backgroundColor = .clear
            tip.hasShadow = false
            tip.ignoresMouseEvents = true
            tip.isReleasedWhenClosed = false
            // The tool it is for says its own name to VoiceOver.
            tip.setAccessibilityElement(false)
            tip.contentView = host
            return tip
        }()

        /// SwiftUI's coordinates, down from the top: `target` needs no turning over.
        override var isFlipped: Bool { true }

        func show(_ label: Label?) {
            self.label = label
            place()
        }

        /// The page scrolls under a pointer that has not moved, and the label goes with its tool.
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            if let scrollObserver { NotificationCenter.default.removeObserver(scrollObserver) }
            scrollObserver = enclosingScrollView.map { scroll in
                scroll.contentView.postsBoundsChangedNotifications = true
                return NotificationCenter.default.addObserver(
                    forName: NSView.boundsDidChangeNotification,
                    object: scroll.contentView,
                    queue: .main
                ) { [weak self] _ in
                    MainActor.assumeIsolated { self?.place() }
                }
            }
            if window == nil { show(nil) }
        }

        private func place() {
            guard let label, let window, let screen = window.screen else {
                tip.parent?.removeChildWindow(tip)
                tip.orderOut(nil)
                return
            }
            let tooltip = { (pointerOffset: CGFloat) in
                AnyView(
                    FigmaTooltip(title: label.title, shortcut: label.shortcut, fill: label.fill, pointerOffset: pointerOffset)
                        .fixedSize()
                        .padding(Self.margin)
                        .accessibilityHidden(true)
                )
            }
            host.rootView = tooltip(0)
            let size = host.fittingSize
            let target = window.convertToScreen(convert(label.target, to: nil))
            // Centred over the tool, and aside by as much as the screen's edge asks.
            let centred = target.midX - size.width / 2
            let limits = screen.visibleFrame.insetBy(dx: -Self.margin, dy: 0)
            let x = min(max(centred, limits.minX), max(limits.minX, limits.maxX - size.width))
            if x != centred { host.rootView = tooltip(centred - x) }
            tip.setFrame(NSRect(x: x, y: target.maxY + Self.gap - Self.margin, width: size.width, height: size.height), display: true)
            if tip.parent == nil { window.addChildWindow(tip, ordered: .above) }
        }
    }
}
