import SwiftUI

/// The mark of what came with the release that is running: on a new plugin's card, and
/// beside Plugins in the sidebar. White with black words on a dark ground and black with
/// white ones on a light one, by the color scheme it is in.
struct NewBadge: View {
    /// On a plugin's picture, where it is larger than beside a word of the sidebar.
    var isLarge = false

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        Text("New")
            .font(.system(size: isLarge ? 11 : 10, weight: .semibold))
            .foregroundStyle(colorScheme == .dark ? .black : .white)
            .padding(.horizontal, isLarge ? 7 : 5)
            .padding(.vertical, isLarge ? 2 : 1)
            .background(colorScheme == .dark ? .white : .black, in: Capsule())
    }
}

/// How many of a thing there are, after its name at the head of its page: the New mark's
/// shape and size, in grey on a faint fill.
struct CountBadge: View {
    let count: Int

    var body: some View {
        Text(count, format: .number)
            .font(.system(size: 10, weight: .semibold))
            .foregroundStyle(.primary.opacity(0.7))
            .padding(.horizontal, 5)
            .padding(.vertical, 1)
            .background(.fill.secondary, in: Capsule())
    }
}
