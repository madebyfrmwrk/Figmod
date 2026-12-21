import SwiftUI

/// A page's grid of picture cards, which the Plugins and the Walkthroughs pages share so that
/// they are set out alike: as many across as fit at a card's least width, and no more than
/// the most.
struct CardGrid<Data: RandomAccessCollection, Card: View>: View where Data.Element: Identifiable {
    let data: Data
    @ViewBuilder let card: (Data.Element) -> Card

    /// How many cards are across.
    @State private var columns = 2

    var body: some View {
        LazyVGrid(
            columns: Array(repeating: GridItem(.flexible(), spacing: CardGridMetrics.gap, alignment: .top), count: columns),
            spacing: CardGridMetrics.gap
        ) {
            ForEach(data) { card($0) }
        }
        // From the grid's own width, which the count does not change.
        .onGeometryChange(for: Int.self) { geometry in
            let fitting = Int((geometry.size.width + CardGridMetrics.gap) / (CardGridMetrics.cardWidth + CardGridMetrics.gap))
            return min(CardGridMetrics.mostAcross, max(1, fitting))
        } action: { columns = $0 }
    }
}

enum CardGridMetrics {
    /// The narrowest a card is. Two in a window of the default size and four in one as wide
    /// as a 1728-point display, whatever the sidebar's width: the owner's choice, after three
    /// and five (at 240) and two and three.
    static let cardWidth: CGFloat = 300
    /// The most across, however wide the window.
    static let mostAcross = 4
    static let gap: CGFloat = 12
    /// Round a card's words, under its picture.
    static let cardPadding: CGFloat = 12
    /// A section's plate has this radius.
    static let cardRadius: CGFloat = 12.5
}

extension View {
    /// A card of the grid: a plate with its picture to its edges.
    func gridCard() -> some View {
        background(.fill.quaternary)
            .clipShape(RoundedRectangle(cornerRadius: CardGridMetrics.cardRadius))
    }
}
