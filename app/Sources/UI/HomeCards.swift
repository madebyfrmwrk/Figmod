import SwiftUI

/// "Walkthroughs" on the Figmod page: the first few of the Walkthroughs page, a video's
/// picture each, which opens the video in a sheet with nothing else in it. It played in its
/// card at first, where YouTube's player had no room for its own controls, and the owner
/// asked for the sheet.
struct HomeWalkthroughs: View {
    /// The tutorial whose video is open.
    @State private var watching: Tutorial?

    var body: some View {
        CardSection("Getting Started") {
            LazyVGrid(columns: HomeCardMetrics.columns, spacing: CardSection<EmptyView>.gap) {
                ForEach(Tutorial.all.prefix(HomeCardMetrics.across)) { tutorial in
                    VStack(alignment: .leading, spacing: 10) {
                        TutorialVideo(tutorial: tutorial, isPlaying: false, play: { watching = tutorial }, playSize: 36)
                        Text(tutorial.title)
                            .font(.headline)
                            .lineLimit(1)
                    }
                    .homeCard()
                }
            }
        }
        .sheet(item: $watching) { tutorial in
            WalkthroughSheet(tutorial: tutorial)
        }
    }
}

/// A tutorial's video, playing, and a way out of it.
private struct WalkthroughSheet: View {
    let tutorial: Tutorial

    @Environment(\.dismiss) private var dismiss

    private static let width: CGFloat = 800
    private static let margin: CGFloat = 12

    var body: some View {
        VStack(alignment: .trailing, spacing: Self.margin) {
            if let video = tutorial.video {
                YouTubePlayer(video: video)
                    .aspectRatio(16 / 9, contentMode: .fit)
                    .clipShape(RoundedRectangle(cornerRadius: 8))
            }
            Button("Done") { dismiss() }
                .keyboardShortcut(.defaultAction)
        }
        .padding(Self.margin)
        .frame(width: Self.width)
        .onExitCommand { dismiss() }
    }
}

private enum HomeCardMetrics {
    /// The cards across, whatever the window's width.
    static let across = 3
    static let columns = Array(repeating: GridItem(.flexible(), spacing: CardSection<EmptyView>.gap, alignment: .top), count: across)
    static let padding: CGFloat = 12
}

private extension View {
    /// A card of the Figmod page: a plate of its own, as wide as its place in the grid.
    func homeCard() -> some View {
        let shape = RoundedRectangle(cornerRadius: CardSection<EmptyView>.radius)
        return frame(maxWidth: .infinity, alignment: .leading)
            .padding(HomeCardMetrics.padding)
            .background(.fill.quaternary, in: shape)
            .contentShape(shape)
    }
}
