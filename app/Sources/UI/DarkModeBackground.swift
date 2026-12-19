import SwiftUI

extension View {
    /// In dark mode, give this list or form `color` as its background in place of the system's.
    /// In light mode nothing changes.
    func darkModeBackground(_ color: Color) -> some View {
        modifier(DarkModeBackground(color: color))
    }
}

extension Color {
    /// The backgrounds the window takes in dark mode: a touch darker than the system's, which
    /// the user asked for. Measured from Raycast's settings window, where the page is #101010
    /// and the sidebar #1A1A1A; the system's are #1B1B1B and #242424.
    static let darkModePage = Color(white: 16 / 255)
    static let darkModeSidebar = Color(white: 26 / 255)
}

private struct DarkModeBackground: ViewModifier {
    let color: Color
    @Environment(\.colorScheme) private var colorScheme

    func body(content: Content) -> some View {
        // One path for both modes, so that switching appearance does not rebuild the view.
        content
            .scrollContentBackground(colorScheme == .dark ? .hidden : .automatic)
            .background(colorScheme == .dark ? color : .clear)
    }
}
