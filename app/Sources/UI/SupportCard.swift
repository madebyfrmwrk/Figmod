import SwiftUI

/// The card at the foot of the sidebar that asks for the project to be sponsored, and opens the
/// Supporters page: the sidebar has no row for that page, and the card is lit while it is the
/// one shown, as a row would be.
///
/// Drawn, not a system control, the way the home page's banner is: the owner's design, a flat
/// grey card with a faint heart running off its corner. The grey is its own in both
/// appearances, for the white on it.
struct SupportCard: View {
    private static let grey = Color(white: 0.22)
    private static let height: CGFloat = 60
    private static let shape = RoundedRectangle(cornerRadius: 12, style: .continuous)

    /// Whether the Supporters page is the one shown.
    let isSelected: Bool
    let open: () -> Void

    @State private var isHovered = false

    var body: some View {
        Button(action: open) {
            VStack(alignment: .leading, spacing: 3) {
                Text("Support this project")
                    .fontWeight(.semibold)
                    .foregroundStyle(.white)
                Text("See who supports Figmod")
                    .font(.subheadline)
                    .foregroundStyle(.white.opacity(0.75))
            }
            .lineLimit(1)
            .padding(.horizontal, 12)
            .frame(maxWidth: .infinity, minHeight: Self.height, alignment: .leading)
            .background { glass }
            .clipShape(Self.shape)
            .brightness(isSelected ? 0.09 : isHovered ? 0.04 : 0)
            .animation(.easeOut(duration: 0.15), value: isHovered)
            .contentShape(Self.shape)
        }
        .buttonStyle(.plain)
        .onHover { isHovered = $0 }
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    private var glass: some View {
        Self.grey
            .overlay(alignment: .trailing) {
                // Far larger than the card and pushed past its trailing and bottom edges, so
                // that only the two lobes and the dip between them show.
                Image(systemName: "heart.fill")
                    .font(.system(size: 120))
                    .foregroundStyle(.white.opacity(0.06))
                    .rotationEffect(.degrees(-12))
                    .offset(x: 34, y: 40)
            }
            .accessibilityHidden(true)
    }
}
