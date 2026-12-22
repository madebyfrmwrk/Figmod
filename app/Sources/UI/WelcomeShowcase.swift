import AppKit
import SwiftUI

/// The features the welcome shows off, in the order it shows them.
private enum WelcomeFeature: Int, CaseIterable, Identifiable {
    case themes, toolbar, plugins, shortcuts

    var id: Self { self }

    var title: String {
        switch self {
        case .themes: "Themes"
        case .toolbar: "Toolbar"
        case .shortcuts: "Shortcuts"
        case .plugins: "Plugins"
        }
    }

    /// A line on it, in the website's words for it.
    var text: String {
        switch self {
        case .themes: "Darker, OLED or a color of your own, and an accent in place of Figma’s blue."
        case .toolbar: "Choose its tools and their order, and put it on any edge."
        case .shortcuts: "Change Figma’s shortcuts to keys of your own."
        case .plugins: "Small additions to Figma that anyone can write, each with a switch of its own."
        }
    }

    /// Its picture, in the asset catalog. Themes' and the toolbar's are the scenes the
    /// website's cards for them have; plugins' is the plugins' own pictures as cards, and
    /// shortcuts' a list of tools with their keys, both made for this. Each is square and has no ground of its
    /// own, so the card's shows through and stays as the pictures change.
    var picture: String {
        switch self {
        case .themes: "WelcomeThemes"
        case .toolbar: "WelcomeToolbar"
        case .plugins: "WelcomePlugins"
        case .shortcuts: "WelcomeShortcuts"
        }
    }
}

/// The left half of the welcome: four of Figmod's features, a picture each, on a card, with
/// the feature's name and a line on it under the picture. Along the foot is a bar for each:
/// the one that is showing fills for as long as it stays, the next comes by itself, and a
/// press on a bar shows its feature. After the sign-in page of Higgsfield's, which the owner
/// sent a picture of.
///
/// The pictures are still. Scenes that played by themselves were built first, at the owner's
/// word, and he chose pictures on seeing them. Nothing is counted while the window is not to
/// be seen, or under Reduce Motion, where the bars are only buttons.
struct WelcomeShowcase: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var feature = WelcomeFeature.themes
    @State private var isOnScreen = false

    /// How long a feature stays, in seconds.
    static let stay: TimeInterval = 15
    /// How long one feature takes to give way to the next.
    private static let change: TimeInterval = 0.35
    private static let radius: CGFloat = 14
    private static let margin: CGFloat = 20
    /// The card's own colour, the website's for its cards, which the pictures are over.
    private static let ground = Color(hex: "#151515")
    /// How much of a picture's foot fades into the card, where the card is too short for all
    /// of it. Figma's window, which runs off the foot of its picture, fades in the picture.
    private static let fade: CGFloat = 24

    /// The feature whose time is running, or nil while none is.
    private var counted: WelcomeFeature? {
        isOnScreen && !reduceMotion ? feature : nil
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            picture
            caption
            bars
        }
        .background(Self.ground)
        .clipShape(RoundedRectangle(cornerRadius: Self.radius))
        // The card is dark in either appearance, as its pictures are.
        .environment(\.colorScheme, .dark)
        .background(WindowVisibility(isVisible: $isOnScreen))
        .task(id: counted) {
            guard counted != nil, (try? await Task.sleep(for: .seconds(Self.stay))) != nil else { return }
            show(WelcomeFeature(rawValue: feature.rawValue + 1) ?? .themes)
        }
    }

    /// The feature's picture, as wide as the card and from its top: what the card has no
    /// height for is cut off at the picture's foot, under the fade.
    private var picture: some View {
        GeometryReader { place in
            Image(feature.picture)
                .resizable()
                .frame(width: place.size.width, height: place.size.width)
        }
        .overlay(alignment: .bottom) {
            LinearGradient(colors: [Self.ground.opacity(0), Self.ground], startPoint: .top, endPoint: .bottom)
                .frame(height: Self.fade)
        }
        .clipped()
        // Another view for another feature, so one fades as the next comes.
        .id(feature)
        .transition(.opacity)
        .accessibilityHidden(true)
    }

    private var caption: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(feature.title)
                .font(.title2)
                .fontWeight(.semibold)
            // Two lines for every feature, so that nothing moves as they change.
            Text(feature.text)
                .foregroundStyle(.secondary)
                .lineLimit(2, reservesSpace: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Self.margin)
        .id(feature)
        .transition(.opacity)
    }

    private var bars: some View {
        HStack(spacing: 6) {
            ForEach(WelcomeFeature.allCases) { each in
                Button {
                    show(each)
                } label: {
                    VStack(alignment: .leading, spacing: 8) {
                        ShowcaseBar(run: counted == each ? each.rawValue : nil, isFull: reduceMotion && each == feature)
                            .frame(height: ShowcaseBarView.height)
                            .allowsHitTesting(false)
                        Text(each.title)
                            .font(.callout)
                            .foregroundStyle(each == feature ? .primary : .secondary)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, Self.margin)
        .padding(.top, 16)
        .padding(.bottom, 18)
    }

    private func show(_ next: WelcomeFeature) {
        guard next != feature else { return }
        withAnimation(reduceMotion ? nil : .easeInOut(duration: Self.change)) {
            feature = next
        }
    }
}

/// A feature's bar: a track, and over it the line that fills for as long as the feature
/// stays. In Core Animation, which animates outside the app, as the announcements' countdown
/// is. `run` names what is counted, and the line begins again when it changes; with none
/// there is no line, unless it is to be full.
private struct ShowcaseBar: NSViewRepresentable {
    let run: Int?
    let isFull: Bool

    func makeNSView(context: Context) -> ShowcaseBarView { ShowcaseBarView() }

    func updateNSView(_ view: ShowcaseBarView, context: Context) {
        view.count(run, for: WelcomeShowcase.stay, isFull: isFull)
    }
}

private final class ShowcaseBarView: NSView {
    static let height: CGFloat = 2
    private static let animationKey = "fill"

    private let fill = CALayer()
    private var run: Int?

    init() {
        super.init(frame: .zero)
        wantsLayer = true
        // The card is dark in either appearance, so the bar is white.
        layer?.backgroundColor = NSColor.white.withAlphaComponent(0.2).cgColor
        layer?.cornerRadius = Self.height / 2
        layer?.masksToBounds = true
        fill.backgroundColor = NSColor.white.cgColor
        // It grows from its leading end.
        fill.anchorPoint = CGPoint(x: 0, y: 0.5)
        fill.transform = CATransform3DMakeScale(0, 1, 1)
        layer?.addSublayer(fill)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override func layout() {
        super.layout()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        fill.bounds = bounds
        fill.position = CGPoint(x: bounds.minX, y: bounds.midY)
        CATransaction.commit()
    }

    func count(_ run: Int?, for duration: TimeInterval, isFull: Bool) {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        fill.transform = CATransform3DMakeScale(isFull ? 1 : 0, 1, 1)
        CATransaction.commit()
        guard run != self.run else { return }
        self.run = run
        fill.removeAnimation(forKey: Self.animationKey)
        guard run != nil else { return }
        let grow = CABasicAnimation(keyPath: "transform.scale.x")
        grow.fromValue = 0
        grow.toValue = 1
        grow.duration = duration
        // Full until the next feature comes, which is a moment after it is.
        grow.fillMode = .forwards
        grow.isRemovedOnCompletion = false
        fill.add(grow, forKey: Self.animationKey)
    }
}
