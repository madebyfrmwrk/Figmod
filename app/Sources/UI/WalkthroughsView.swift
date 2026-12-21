import SwiftUI
import WebKit

/// The "Walkthroughs" page: a card for each thing Figmod does, in the Plugins page's grid,
/// with its video's picture, a few words and a way to its page. A picture opens the video
/// in a sheet.
struct WalkthroughsView: View {
    /// Shows a page of the window.
    let open: (MainWindowView.Page) -> Void

    /// The tutorial whose video is open.
    @State private var watching: Tutorial?

    var body: some View {
        PageLayout {
            CardGrid(data: Tutorial.all) { tutorial in
                TutorialCard(tutorial: tutorial, play: { watching = tutorial }, open: open)
            }
        }
        .navigationTitle("Walkthroughs")
        .sheet(item: $watching) { tutorial in
            WalkthroughSheet(tutorial: tutorial, open: open)
        }
    }
}

/// One thing to learn: what it is called, what is said of it, the video that shows it and
/// the page it is done on.
struct Tutorial: Identifiable {
    let page: MainWindowView.Page
    let title: String
    let text: String
    /// The video's id on YouTube ("dQw4w9WgXcQ"), or nil until there is one.
    let video: String?

    var id: MainWindowView.Page { page }

    static let all: [Tutorial] = [
        Tutorial(
            page: .home,
            title: "Enable Figmod",
            text: "Turn Figmod on from the Figmod page. Figma restarts through it, and from then on every change you make here shows in Figma within a second.",
            video: "mh8ezewqIfI"
        ),
        Tutorial(
            page: .interface,
            title: "Themes and accent color",
            text: "Pick a darker theme or a color of your own for Figma’s panels, and replace Figma’s blue with an accent color.",
            video: "efERE211OoM"
        ),
        Tutorial(
            page: .toolbar,
            title: "Arrange the toolbar",
            text: "Drag tools and actions in and out of the toolbar, give a tool a button of its own, and move the toolbar to the top or a side of the canvas.",
            video: "tgJFM84hhHg"
        ),
        Tutorial(
            page: .shortcuts,
            title: "Change keyboard shortcuts",
            text: "Give any of Figma’s actions the keys you want, and choose the keyboard layout Figma uses.",
            video: "YHhSx13zIL8"
        ),
        Tutorial(
            page: .cursor,
            title: "Size and color the cursor",
            text: "Make Figma’s cursors larger, give them a fill and an outline color, or use the Mac’s own cursors.",
            video: "HPSPPe9J6t0"
        ),
        Tutorial(
            page: .selection,
            title: "Selection color",
            text: "Give what is selected on the canvas a color of its own, or hide the selection outline while you look at your design.",
            video: "KGDY0g9SGmA"
        ),
        Tutorial(
            page: .guides,
            title: "Guide color",
            text: "Give the guides you drag out of the rulers a color that stands out on your design.",
            video: "4cs90Kh2V6c"
        ),
        Tutorial(
            page: .ai,
            title: "Hide AI features",
            text: "Hide all of Figma’s AI features at once, or only the ones you do not use.",
            video: "XIx3-XByYpA"
        ),
        Tutorial(
            page: .accessibility,
            title: "Larger and bolder text",
            text: "Make the text in Figma’s panels and menus larger or bolder without scaling the canvas.",
            video: "JAO4qqj-jFY"
        ),
        Tutorial(
            page: .plugins,
            title: "Add plugins",
            text: "Turn on small additions to Figma written by the community, and set each one’s options.",
            video: "kKuQZqPv7QY"
        ),
    ]
}

/// A tutorial's card, set out as a plugin's is: its video's picture to the card's edges,
/// and under it its name, what is said of it in two lines, and a button to its page.
private struct TutorialCard: View {
    let tutorial: Tutorial
    let play: () -> Void
    let open: (MainWindowView.Page) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            TutorialVideo(tutorial: tutorial, isPlaying: false, play: play, cornerRadius: 0)
            VStack(alignment: .leading, spacing: 8) {
                Text(tutorial.title)
                    .font(.headline)
                    .lineLimit(1)
                // Two lines in every card, so that the cards of a row are one height. All of
                // a longer one is in its tooltip.
                Text(tutorial.text)
                    .font(.rowSubtitle)
                    .foregroundStyle(.secondary)
                    .lineLimit(2, reservesSpace: true)
                    .help(tutorial.text)
                Button("Open \(tutorial.page.rawValue)") { open(tutorial.page) }
                    .glassButtonStyle()
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(CardGridMetrics.cardPadding)
        }
        .gridCard()
    }
}

/// A tutorial's video, playing: the sheet a card's picture opens. Under the video, what
/// is playing, a way to its page and a way out.
struct WalkthroughSheet: View {
    let tutorial: Tutorial
    /// Shows a page of the window.
    let open: (MainWindowView.Page) -> Void

    @Environment(\.dismiss) private var dismiss

    private static let width: CGFloat = 800
    private static let margin: CGFloat = 12

    var body: some View {
        VStack(spacing: Self.margin) {
            if let video = tutorial.video {
                YouTubePlayer(video: video)
                    .aspectRatio(16 / 9, contentMode: .fit)
                    .clipShape(RoundedRectangle(cornerRadius: 8))
            }
            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(tutorial.title)
                        .font(.headline)
                    Text(tutorial.text)
                        .font(.rowSubtitle)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                        .help(tutorial.text)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Button("Open \(tutorial.page.rawValue)") {
                    dismiss()
                    open(tutorial.page)
                }
                Button("Done") { dismiss() }
                    .keyboardShortcut(.defaultAction)
            }
        }
        .padding(Self.margin)
        .frame(width: Self.width)
        .onExitCommand { dismiss() }
    }
}

/// A tutorial's video, in a frame of a video's shape: playing once it is asked for, its
/// picture with a play button before that, and a note in its place while there is no video.
struct TutorialVideo: View {
    let tutorial: Tutorial
    let isPlaying: Bool
    let play: () -> Void
    /// The play button's size, for a frame smaller than a card of the Walkthroughs page.
    var playSize: CGFloat = 52
    /// Its corners: none where it is a card's head, which the card rounds.
    var cornerRadius: CGFloat = 8

    var body: some View {
        video
            .aspectRatio(16 / 9, contentMode: .fit)
            .frame(maxWidth: .infinity)
            .background(.black)
            .clipShape(RoundedRectangle(cornerRadius: cornerRadius))
    }

    @ViewBuilder
    private var video: some View {
        if let id = tutorial.video {
            if isPlaying {
                YouTubePlayer(video: id)
            } else {
                Button(action: play) {
                    AsyncImage(url: URL(string: "https://i.ytimg.com/vi/\(id)/hqdefault.jpg")) { image in
                        image.resizable().scaledToFill()
                    } placeholder: {
                        Color.black
                    }
                    // From nothing up, so that the picture, which is 4:3, is cut to the
                    // area and does not make the area its own shape.
                    .frame(minWidth: 0, maxWidth: .infinity, minHeight: 0, maxHeight: .infinity)
                    .clipped()
                    .overlay {
                        Image(systemName: "play.circle.fill")
                            .font(.system(size: playSize))
                            .symbolRenderingMode(.palette)
                            .foregroundStyle(.white, .black.opacity(0.55))
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Play the video: \(tutorial.title)")
            }
        } else {
            VStack(spacing: 8) {
                Image(systemName: "play.slash")
                    .font(.system(size: playSize * 0.54))
                Text("Video coming soon")
                    .font(.rowSubtitle)
            }
            // On black in either appearance.
            .foregroundStyle(.white.opacity(0.45))
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}

/// A YouTube video, playing. A web view made only when its card is asked to play: until then
/// the page asks YouTube for the videos' pictures and no more.
struct YouTubePlayer: NSViewRepresentable {
    let video: String

    /// How loud a video starts, out of 100. The player takes no parameter for it, so it is
    /// set through YouTube's player API once the player is ready.
    private static let volume = 50

    func makeNSView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.preferences.isElementFullscreenEnabled = true
        let view = WKWebView(frame: .zero, configuration: configuration)
        // YouTube refuses a player with no page behind it, so the frame is given one.
        let page = """
        <html><body style="margin:0;background:#000"><iframe id="player" width="100%" height="100%" frameborder="0" \
        allow="autoplay; fullscreen; encrypted-media" allowfullscreen \
        src="https://www.youtube-nocookie.com/embed/\(video)?autoplay=1&rel=0&enablejsapi=1&origin=https://figmod.dev"></iframe>
        <script src="https://www.youtube.com/iframe_api"></script>
        <script>
        function onYouTubeIframeAPIReady() {
          new YT.Player("player", { events: { onReady: function (event) { event.target.setVolume(\(Self.volume)); } } });
        }
        </script></body></html>
        """
        view.loadHTMLString(page, baseURL: URL(string: "https://figmod.dev"))
        return view
    }

    func updateNSView(_ view: WKWebView, context: Context) {}
}
