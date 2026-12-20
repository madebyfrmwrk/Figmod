import SwiftUI

extension View {
    /// The app's buttons: the system's bordered styles, flat, on every system. They were Liquid
    /// Glass on macOS 26 and later, and the owner chose the flat ones after a mock-up of a
    /// page was drawn with them (21 December 2026). The window's sidebar and toolbar are stock
    /// views, and are glass where the system is.
    ///
    /// Always a rounded rectangle. Left to itself the system makes a capsule of a large button
    /// and of one in a toolbar, and the app's buttons are to look alike wherever they are.
    func glassButtonStyle(prominent: Bool = false) -> some View {
        borderedStyle(prominent: prominent)
            .buttonBorderShape(.roundedRectangle)
    }

    @ViewBuilder
    private func borderedStyle(prominent: Bool) -> some View {
        if prominent {
            buttonStyle(.borderedProminent)
        } else {
            buttonStyle(.bordered)
        }
    }

    /// A button in the window's toolbar, drawn to look as the bordered buttons of the pages
    /// do. On macOS 26 and later the toolbar is glass, and the system draws a bordered button
    /// there with no border and no fill, as bare words; the owner wanted the flat grey one
    /// there too, over a glass one, so this one control is drawn by hand.
    func toolbarButtonStyle() -> some View {
        buttonStyle(FlatButtonStyle())
    }
}

/// The system's bordered button, as it is on a page, drawn by hand: its fill, its corners
/// and its size, with the dimming the system gives one that is pressed or cannot be.
private struct FlatButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    /// How much of the text's colour the fill is, over the toolbar: what brings it to the
    /// colour a bordered button has on a page's plate. Measured in the dark window, where a
    /// page’s button is #363636: this much gives the toolbar’s that colour, read back.
    private static let fill = 0.123

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .padding(.horizontal, 10)
            .frame(height: 24)
            .background(.primary.opacity(Self.fill), in: RoundedRectangle(cornerRadius: 6))
            .opacity(!isEnabled ? 0.4 : configuration.isPressed ? 0.7 : 1)
            .contentShape(RoundedRectangle(cornerRadius: 6))
    }
}
