import SwiftUI

/// A sidebar page icon: a white glyph on a small dark tile.
///
/// The style the user asked for, measured from Raycast's settings sidebar: a 22pt rounded
/// square filled with a cool grey gradient, a hairline border that is lighter at the top, and a
/// glyph that fades from white to light grey and fits a 14pt box, which leaves it 4pt clear of
/// the tile's edge.
struct SidebarIcon: View {
    /// A symbol, or a template image of the app's own.
    let image: Image

    private static let shape = RoundedRectangle(cornerRadius: 6, style: .continuous)
    private static let fill = LinearGradient(
        colors: [Color(red: 0.298, green: 0.306, blue: 0.318), Color(red: 0.188, green: 0.196, blue: 0.212)],
        startPoint: .top,
        endPoint: .bottom
    )
    private static let border = LinearGradient(
        colors: [.white.opacity(0.28), .white.opacity(0.06)],
        startPoint: .top,
        endPoint: .bottom
    )
    private static let glyph = LinearGradient(
        colors: [Color(white: 0.97), Color(white: 0.81)],
        startPoint: .top,
        endPoint: .bottom
    )

    var body: some View {
        // Fitted to a box, not set by font size: symbols differ in width, and a wide one at a
        // size that suits a narrow one runs to the tile's edges.
        image
            .resizable()
            .scaledToFit()
            .fontWeight(.semibold)
            .foregroundStyle(Self.glyph)
            .frame(width: 14, height: 14)
            .frame(width: 22, height: 22)
            .background(Self.shape.fill(Self.fill))
            .overlay(Self.shape.strokeBorder(Self.border, lineWidth: 0.5))
    }
}
