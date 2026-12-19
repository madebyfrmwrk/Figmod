import AppKit
import SwiftUI

// A dark gradient over the welcome's display, rising in from the bottom as the welcome comes
// in, holding a moment, then rising on out past the top, leaving the welcome on the desktop.
// Decoration only: clicks pass through to whatever is below. Above other apps' windows, which a
// click passing through or the welcome closing brings forward, with the welcome raised above it.
final class WelcomeBackdropWindow: NSWindow {
    private static let riseInDuration: TimeInterval = 1
    private static let riseOutDuration: TimeInterval = 1.25
    private static let holdDuration: TimeInterval = 0.1

    private static var current: WelcomeBackdropWindow?
    private let hostingView: NSHostingView<WelcomeBackdropView>
    private var isLeaving = false
    private var raisedWindow: NSWindow?
    private var raisedWindowLevel = NSWindow.Level.normal

    /// Shows the backdrop across `window`'s display, with `window` raised above it.
    static func show(below window: NSWindow) {
        guard !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion,
              let screen = window.screen ?? NSScreen.main else { return }

        // One still leaving, for a welcome closed a moment ago, rises on out under this one.
        let backdrop = WelcomeBackdropWindow(screen: screen)
        backdrop.raisedWindow = window
        backdrop.raisedWindowLevel = window.level
        window.level = NSWindow.Level(rawValue: backdrop.level.rawValue + 1)
        backdrop.orderFrontRegardless()
        current = backdrop
        DispatchQueue.main.asyncAfter(deadline: .now() + riseInDuration + holdDuration) { @MainActor in
            backdrop.leave()
        }
    }

    /// Sends the backdrop on its way now, for a welcome closed before it went.
    static func dismiss() {
        current?.leave()
    }

    private init(screen: NSScreen) {
        hostingView = NSHostingView(rootView: WelcomeBackdropView(
            height: screen.frame.height,
            riseInDuration: Self.riseInDuration,
            riseOutDuration: Self.riseOutDuration,
            isLeaving: false
        ))
        super.init(
            contentRect: screen.frame,
            styleMask: .borderless,
            backing: .buffered,
            defer: false
        )
        level = .floating
        isOpaque = false
        backgroundColor = .clear
        ignoresMouseEvents = true
        hasShadow = false
        isReleasedWhenClosed = false
        collectionBehavior = [.transient, .ignoresCycle]
        contentView = hostingView
    }

    private func leave() {
        guard !isLeaving else { return }
        isLeaving = true
        hostingView.rootView = WelcomeBackdropView(
            height: hostingView.rootView.height,
            riseInDuration: Self.riseInDuration,
            riseOutDuration: Self.riseOutDuration,
            isLeaving: true
        )
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.riseOutDuration) { @MainActor in
            self.orderOut(nil)
            self.raisedWindow?.level = self.raisedWindowLevel
            self.raisedWindow = nil
            if Self.current === self { Self.current = nil }
        }
    }
}

/// Black from 35% at the top of the display to 55% at the bottom, revealed by an edge rising from
/// below the display, then erased by one rising after it. The gradient itself stays put, so the
/// display never gets darker than its own: moved, its darkest band would sweep up across it.
private struct WelcomeBackdropView: View {
    /// The mask, in thirds as tall as the display: an edge from clear to opaque, opaque, and the
    /// edge again back to clear. The edges follow an S-curve, so they have no line where they start
    /// or end. One gradient: pieces stacked would leave a seam where they meet, at the fractional
    /// positions they pass through as they rise.
    private static let maskStops: [Gradient.Stop] = {
        let edge = (0...16).map { step in
            let t = Double(step) / 16
            return (location: t / 3, opacity: t * t * (3 - 2 * t))
        }
        return edge.map { Gradient.Stop(color: .black.opacity($0.opacity), location: $0.location) }
            + edge.reversed().map { Gradient.Stop(color: .black.opacity($0.opacity), location: 1 - $0.location) }
    }()

    let height: CGFloat
    let riseInDuration: TimeInterval
    let riseOutDuration: TimeInterval
    /// Rising on, out past the top.
    let isLeaving: Bool

    @State private var isShown = false

    var body: some View {
        // From just below the display to just above it, edges and all.
        let travel = height * 2
        LinearGradient(colors: [.black.opacity(0.35), .black.opacity(0.55)], startPoint: .top, endPoint: .bottom)
            .mask {
                LinearGradient(stops: Self.maskStops, startPoint: .top, endPoint: .bottom)
                    .frame(height: height * 3)
                    // Centered on the display, the edges running past it.
                    .frame(height: height)
                    .offset(y: isLeaving ? -travel : isShown ? 0 : travel)
                    .animation(.easeOut(duration: riseInDuration), value: isShown)
                    // The rise in, mirrored: slow to start as it was slow to end.
                    .animation(.easeIn(duration: riseOutDuration), value: isLeaving)
            }
            .ignoresSafeArea()
            .task {
                // After the first frame: the rise needs a position below the display to rise from.
                isShown = true
            }
    }
}
