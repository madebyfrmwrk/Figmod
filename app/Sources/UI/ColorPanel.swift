import AppKit
import SwiftUI

/// The system's colour panel, opened for one colour and reporting every colour picked in it.
@MainActor
final class ColorPanel: NSObject {
    private var onPick: ((Color) -> Void)?

    func pick(from color: Color, onPick: @escaping (Color) -> Void) {
        let panel = NSColorPanel.shared
        // Before the target is set: setting the colour is reported like a pick.
        panel.setTarget(nil)
        panel.showsAlpha = false
        panel.color = NSColor(color)
        self.onPick = onPick
        panel.setTarget(self)
        panel.setAction(#selector(colorPicked(_:)))
        panel.orderFront(nil)
    }

    @objc private func colorPicked(_ panel: NSColorPanel) {
        onPick?(Color(nsColor: panel.color))
    }
}

extension AngularGradient {
    /// What stands for any colour, on an option that opens the panel: the colours of the
    /// system's "Multicolor" swatch, clockwise from the top.
    static let spectrum = AngularGradient(
        colors: ["#9f35db", "#cc33b8", "#fe338d", "#fe193b", "#ff6c0a", "#feac04",
                 "#a7b714", "#50b874", "#01b8d3", "#1c91de", "#405fe8", "#6b4ae2", "#9f35db"].map(Color.init(hex:)),
        center: .center,
        startAngle: .degrees(-90),
        endAngle: .degrees(270)
    )
}
