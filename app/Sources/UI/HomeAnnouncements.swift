import SwiftUI

/// The card at the top of the Home page: what is new in Figmod, an announcement at a time,
/// after the card over Figma's own files. Its words are over buttons to the one before, the
/// next and to hold it, and one to its page, on a colour of its own, which fades to the
/// next one's as the words change.
///
/// The next takes its place by itself, and the line round the pause button is how long that
/// is off. Not while it is paused, nor while the window does not show.
///
/// It had a picture beside the words, and was as tall as the banner it took the place of:
/// the owner asked for the colour alone, and for the card to be as tall as what is in it.
struct HomeAnnouncements: View {
    /// Shows a page of the window.
    let open: (MainWindowView.Page) -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var index = 0
    @State private var isPaused = false
    @State private var isOnScreen = false

    /// A section's plate has this radius.
    private static let radius: CGFloat = 12.5
    private static let sheen = LinearGradient(colors: [.white.opacity(0.07), .clear], startPoint: .topLeading, endPoint: .bottomTrailing)
    /// Round the words and the buttons: what a plate has round its rows.
    private static let margin: CGFloat = 10
    /// How long an announcement is shown before the next takes its place, in seconds.
    private static let stay: TimeInterval = 30
    /// How long one takes to give way to another.
    private static let change: TimeInterval = 0.5

    private var announcement: Announcement { Announcement.all[index] }

    /// The announcement being counted down, or nil while none is.
    private var counted: Int? {
        isPaused || !isOnScreen || Announcement.all.count < 2 ? nil : index
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            // Every announcement's words are here, and one shows: the card is as tall as the
            // tallest needs, so it keeps its height as they change, and they change in place.
            ZStack(alignment: .topLeading) {
                ForEach(Announcement.all) { other in
                    words(of: other)
                        .opacity(other.id == announcement.id ? 1 : 0)
                        .accessibilityHidden(other.id != announcement.id)
                }
            }
            controls
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(Self.margin)
        // A little light from the leading top corner over the colour, which is still what
        // changes from one announcement to the next.
        .background(Self.sheen, in: RoundedRectangle(cornerRadius: Self.radius))
        .background(announcement.color, in: RoundedRectangle(cornerRadius: Self.radius))
        // The colours are dark ones, in a light window too: what is on them is as in a dark one.
        .environment(\.colorScheme, .dark)
        .background(WindowVisibility(isVisible: $isOnScreen))
        .task(id: counted) {
            guard counted != nil, (try? await Task.sleep(for: .seconds(Self.stay))) != nil else { return }
            show(index + 1)
        }
    }

    /// An announcement's words, set as a row's title and the line under it are.
    private func words(of announcement: Announcement) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(announcement.title)
                .font(.headline)
                .lineLimit(1)
            Text(announcement.text)
                .font(.rowSubtitle)
                .foregroundStyle(.secondary)
                .lineLimit(2)
        }
        .accessibilityElement(children: .combine)
    }

    /// The buttons that move between the announcements, which keep their place, and after
    /// them the one to the announcement's page, which is as wide as the page's name.
    private var controls: some View {
        HStack(spacing: 6) {
            if Announcement.all.count > 1 {
                Group {
                    Button { show(index - 1) } label: {
                        Image(systemName: "arrow.left")
                    }
                    .help("Previous")
                    .accessibilityLabel("Previous announcement")
                    Button { show(index + 1) } label: {
                        Image(systemName: "arrow.right")
                    }
                    .help("Next")
                    .accessibilityLabel("Next announcement")
                    Button { isPaused.toggle() } label: {
                        // Heavier than the arrows are set, to look their weight: the sign's
                        // two bars are thinner than an arrow's line at one weight.
                        Image(systemName: isPaused ? "play" : "pause")
                            .fontWeight(.medium)
                    }
                    .overlay {
                        Countdown(run: counted, duration: Self.stay)
                            .allowsHitTesting(false)
                    }
                    .help(isPaused ? "Play" : "Pause")
                    .accessibilityLabel(isPaused ? "Play announcements" : "Pause announcements")
                }
                .squareButtonStyle()
            }
            Button("Open \(announcement.page.rawValue)") { open(announcement.page) }
                .glassButtonStyle()
        }
    }

    /// Shows the announcement at a place in the list, which goes round at both ends.
    private func show(_ place: Int) {
        let count = Announcement.all.count
        withAnimation(reduceMotion ? nil : .easeInOut(duration: Self.change)) {
            index = (place % count + count) % count
        }
    }
}

/// Something new in Figmod: what it is called, a line on it, the page it is on and the
/// colour its card has.
private struct Announcement: Identifiable {
    let id: String
    let title: String
    let text: String
    /// The page its button opens.
    let page: MainWindowView.Page
    /// A dark one: the words on it are white.
    let color: Color

    /// The announcements, the first shown first. They come with the app: nothing is fetched.
    /// The colours are two of those Figma's own cards have, measured.
    static let all: [Announcement] = [
        Announcement(
            id: "plugins",
            title: "Extend Figmod with plugins",
            text: "Favorite fonts, indent guides, a memory meter on your tabs and more. Turn on the ones you want.",
            page: .plugins,
            color: Color(red: 0x2A / 255, green: 0x29 / 255, blue: 0x25 / 255)
        ),
        Announcement(
            id: "setups",
            title: "Share your setup",
            text: "Save your theme, toolbar, shortcuts and plugins to a .figmod file. Open one to use someone else’s.",
            page: .importExport,
            color: Color(red: 0x30 / 255, green: 0x37 / 255, blue: 0x32 / 255)
        ),
    ]
}

/// How long until the next announcement, as a line drawn round the pause button from the
/// middle of its top: in Core Animation, which animates outside the app, as the status's
/// pulse is. `run` names what is counted down, and the line begins again when it changes.
/// With none there is no line.
private struct Countdown: NSViewRepresentable {
    let run: Int?
    let duration: TimeInterval

    func makeNSView(context: Context) -> CountdownView { CountdownView() }

    func updateNSView(_ view: CountdownView, context: Context) {
        view.count(run, for: duration)
    }
}

private final class CountdownView: NSView {
    private static let animationKey = "countdown"
    private static let lineWidth: CGFloat = 2

    private let line = CAShapeLayer()
    private var run: Int?

    init() {
        super.init(frame: .zero)
        wantsLayer = true
        line.fillColor = nil
        // The card is dark in either appearance, so the line is white.
        line.strokeColor = NSColor.white.withAlphaComponent(0.7).cgColor
        line.lineWidth = Self.lineWidth
        line.lineCap = .round
        line.strokeEnd = 0
        layer?.addSublayer(line)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    /// The button's outline, just inside its edge, clockwise from the middle of its top.
    override func layout() {
        super.layout()
        let box = bounds.insetBy(dx: Self.lineWidth / 2, dy: Self.lineWidth / 2)
        let radius = FlatButtonMetrics.radius - Self.lineWidth / 2
        let path = CGMutablePath()
        path.move(to: CGPoint(x: box.midX, y: box.maxY))
        path.addArc(tangent1End: CGPoint(x: box.maxX, y: box.maxY), tangent2End: CGPoint(x: box.maxX, y: box.minY), radius: radius)
        path.addArc(tangent1End: CGPoint(x: box.maxX, y: box.minY), tangent2End: CGPoint(x: box.minX, y: box.minY), radius: radius)
        path.addArc(tangent1End: CGPoint(x: box.minX, y: box.minY), tangent2End: CGPoint(x: box.minX, y: box.maxY), radius: radius)
        path.addArc(tangent1End: CGPoint(x: box.minX, y: box.maxY), tangent2End: CGPoint(x: box.midX, y: box.maxY), radius: radius)
        path.closeSubpath()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        line.frame = bounds
        line.path = path
        CATransaction.commit()
    }

    func count(_ run: Int?, for duration: TimeInterval) {
        guard run != self.run else { return }
        self.run = run
        line.removeAnimation(forKey: Self.animationKey)
        guard run != nil else { return }
        let draw = CABasicAnimation(keyPath: "strokeEnd")
        draw.fromValue = 0
        draw.toValue = 1
        draw.duration = duration
        line.add(draw, forKey: Self.animationKey)
    }
}
