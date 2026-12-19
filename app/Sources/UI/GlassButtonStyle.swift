import SwiftUI

extension View {
    /// Liquid Glass buttons on macOS 26 and later, the bordered styles before it. The window's
    /// sidebar and toolbar need no such split: stock views, they are glass where the system is.
    ///
    /// Always a rounded rectangle. Left to itself the system makes a capsule of a large button
    /// and of one in a toolbar, and the app's buttons are to look alike wherever they are.
    func glassButtonStyle(prominent: Bool = false) -> some View {
        glassStyle(prominent: prominent)
            .buttonBorderShape(.roundedRectangle)
    }

    @ViewBuilder
    private func glassStyle(prominent: Bool) -> some View {
        if #available(macOS 26.0, *) {
            if prominent {
                buttonStyle(.glassProminent)
            } else {
                buttonStyle(.glass)
            }
        } else if prominent {
            buttonStyle(.borderedProminent)
        } else {
            buttonStyle(.bordered)
        }
    }
}
