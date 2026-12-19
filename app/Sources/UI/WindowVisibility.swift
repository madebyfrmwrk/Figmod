import AppKit
import SwiftUI

/// Tells whether the window a view is in can be seen at all: it is not closed, minimised,
/// covered whole or on another Space.
///
/// A view appears, to SwiftUI, when it is made, which can be long before anybody sees it: the
/// window may be closed then. What should happen as a view comes into sight goes by this.
/// Placed in the view's `background`.
struct WindowVisibility: NSViewRepresentable {
    @Binding var isVisible: Bool

    func makeNSView(context: Context) -> NSView { Probe() }

    func updateNSView(_ nsView: NSView, context: Context) {
        (nsView as? Probe)?.report = { isVisible = $0 }
    }

    private final class Probe: NSView {
        var report: ((Bool) -> Void)?
        private var observer: NSObjectProtocol?

        override func viewWillMove(toWindow newWindow: NSWindow?) {
            super.viewWillMove(toWindow: newWindow)
            if let observer { NotificationCenter.default.removeObserver(observer) }
            observer = nil
        }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            if let window {
                observer = NotificationCenter.default.addObserver(
                    forName: NSWindow.didChangeOcclusionStateNotification,
                    object: window,
                    queue: .main
                ) { [weak self] _ in
                    MainActor.assumeIsolated { self?.update() }
                }
            }
            // After this pass: SwiftUI is in the middle of laying the view out.
            DispatchQueue.main.async { [weak self] in self?.update() }
        }

        private func update() {
            report?(window?.occlusionState.contains(.visible) ?? false)
        }
    }
}
