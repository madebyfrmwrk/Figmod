import AppKit
import SwiftUI

extension FigmodController.Status {
    /// A one-line status for the UI.
    var text: String {
        switch self {
        case .starting: return "Starting…"
        case .modded: return "Running with Figmod"
        case .waiting: return "Waiting for Figma"
        case .restoring: return "Restoring…"
        case .stock: return "Not modded"
        case let .failed(message): return message
        }
    }

    /// The one action on offer. While Figma is being relaunched it names the change under way.
    var actionTitle: String {
        switch self {
        case .stock, .failed, .starting: return "Enable Figmod"
        case .modded, .waiting, .restoring: return "Disable Figmod"
        }
    }

    /// The status dot colour.
    var color: Color {
        switch self {
        case .starting, .waiting, .restoring: return .secondary
        case .modded: return .green
        case .stock, .failed: return .red
        }
    }
}

extension FigmodController.Status {
    /// The light that passes over the status's words: its colour, and whether it goes on
    /// passing for as long as the status is shown or passes once as the status comes. The
    /// text's own colour for all of them, white in a dark window: once for the two that last,
    /// and over and over for the two that are on the way to one of them. The two that last
    /// had green and red at first, and the owner asked for white everywhere.
    fileprivate var shine: (color: Color, isLasting: Bool)? {
        switch self {
        case .modded, .stock: (.primary, false)
        case .starting, .restoring: (.primary, true)
        case .waiting, .failed: nil
        }
    }
}

/// The status's words, with a soft light passing over them from their start to their end
/// where the status has one (`shine`). The view is another for other words, so the light
/// sets out as a status comes.
///
/// The light is the words again in its colour, shown through a gradient as wide as they
/// are, which is placed by the time since the words came (`TimelineView`) and by no
/// animation. An animation was tried twice, and each time it also moved what it was on: a
/// toolbar's item is set in its place a moment after it is made, the animation took that
/// move for its own, and the light slid into place again with every pass, cut off part of
/// the way up the letters meanwhile. The owner saw it both times.
///
/// It is drawn every frame while it passes: 1.8 s for a light that passes once, and for the
/// seconds Figma takes to start or to be restored for one that goes on. Never at rest.
private struct StatusWords: View {
    let status: FigmodController.Status
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// When the words came.
    @State private var came = Date()
    /// Whether a light that passes once has passed.
    @State private var hasPassed = false

    /// How long the light takes over the words, in seconds.
    private static let pass: TimeInterval = 1.8
    /// Half the light's width, as a share of the words'.
    private static let reach: CGFloat = 0.5

    var body: some View {
        Text(status.text)
            .foregroundStyle(.secondary)
            .overlay {
                if let shine = status.shine, !reduceMotion, !hasPassed {
                    TimelineView(.animation) { timeline in
                        let passes = timeline.date.timeIntervalSince(came) / Self.pass
                        Text(status.text)
                            .foregroundStyle(shine.color)
                            .mask {
                                // Evenly and round again for a light that goes on, and
                                // gently out and in for one that passes once.
                                Self.light(at: shine.isLasting
                                    ? passes.truncatingRemainder(dividingBy: 1)
                                    : UnitCurve.easeInOut.value(at: min(1, passes)))
                            }
                    }
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
                    .task {
                        guard !shine.isLasting else { return }
                        try? await Task.sleep(for: .seconds(Self.pass))
                        hasPassed = true
                    }
                }
            }
    }

    /// What the light shows of the words at a place in its passage, from 0, wholly before
    /// them, to 1, wholly past: nothing at its ends and all at its middle.
    private static func light(at passage: CGFloat) -> LinearGradient {
        let middle = -reach + (1 + 2 * reach) * passage
        return LinearGradient(
            colors: [.clear, .black, .clear],
            startPoint: UnitPoint(x: middle - reach, y: 0.5),
            endPoint: UnitPoint(x: middle + reach, y: 0.5)
        )
    }
}

/// The status dot. A ring pulses out of it while the status is one that lasts: green while
/// Figma runs with Figmod, and red while it is not modded, which the owner asked for.
private struct StatusDot: View {
    let status: FigmodController.Status
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    /// The colour of the ring, for a status that has one.
    private var pulse: NSColor? {
        switch status {
        case .modded: .systemGreen
        case .stock: .systemRed
        default: nil
        }
    }

    var body: some View {
        Circle()
            .fill(status.color)
            .frame(width: 8, height: 8)
            // Behind the dot and larger than it, so the status takes the room it did.
            .background {
                if let pulse, !reduceMotion {
                    StatusPulse(color: pulse)
                        .allowsHitTesting(false)
                        // A ring of another colour is another view: the layer is told its
                        // colour once.
                        .id(pulse)
                }
            }
    }
}

/// The ring that pulses out of the status dot, as AnyPip's does: in Core Animation, which
/// animates outside the app. A repeating SwiftUI animation has its view drawn again on every
/// frame of the display.
private struct StatusPulse: NSViewRepresentable {
    let color: NSColor

    func makeNSView(context: Context) -> StatusPulseView { StatusPulseView(color: color) }

    func updateNSView(_ nsView: StatusPulseView, context: Context) {}

    func sizeThatFits(_ proposal: ProposedViewSize, nsView: StatusPulseView, context: Context) -> CGSize? {
        CGSize(width: StatusPulseView.size, height: StatusPulseView.size)
    }
}

private final class StatusPulseView: NSView {
    /// The ring at its largest. It ends just short of the status text, as AnyPip's does.
    static let size: CGFloat = 18
    private static let animationKey = "pulse"

    private let ring = CALayer()
    private let color: NSColor

    init(color: NSColor) {
        self.color = color
        super.init(frame: NSRect(x: 0, y: 0, width: Self.size, height: Self.size))
        wantsLayer = true
        ring.cornerRadius = Self.size / 2
        ring.opacity = 0
        layer?.addSublayer(ring)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override var wantsUpdateLayer: Bool { true }

    /// A colour of the system's is one colour in light mode and another in dark.
    override func updateLayer() {
        ring.backgroundColor = color.withAlphaComponent(0.5).cgColor
    }

    override func layout() {
        super.layout()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        ring.frame = CGRect(x: bounds.midX - Self.size / 2, y: bounds.midY - Self.size / 2, width: Self.size, height: Self.size)
        CATransaction.commit()
    }

    /// A layer's animations go with the window it leaves, so the pulse is begun in each.
    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        guard window != nil, ring.animation(forKey: Self.animationKey) == nil else { return }
        // From just inside the dot.
        let scale = CABasicAnimation(keyPath: "transform.scale")
        scale.fromValue = 0.4
        scale.toValue = 1
        let opacity = CABasicAnimation(keyPath: "opacity")
        opacity.fromValue = 0.8
        opacity.toValue = 0
        let pulse = CAAnimationGroup()
        pulse.animations = [scale, opacity]
        pulse.duration = 1.8
        pulse.timingFunction = CAMediaTimingFunction(name: .easeOut)
        pulse.repeatCount = .infinity
        pulse.isRemovedOnCompletion = false
        ring.add(pulse, forKey: Self.animationKey)
    }
}

/// A coloured dot plus the status text.
struct StatusBadge: View {
    let status: FigmodController.Status

    var body: some View {
        HStack(spacing: 6) {
            StatusDot(status: status)
            StatusWords(status: status)
                .id(status.text)
        }
    }
}

/// The Figmas that Figmod runs, for a Mac that has more than one: all of them, or one. A
/// pop-up drawn as the button beside it is: in the toolbar the system draws its own as bare
/// words, as it does a bordered button. The menu is the system's, put up by hand under the middle of the pop-up, which
/// the owner asked for: one that SwiftUI puts up begins at the pop-up's leading edge.
private struct FigmaMenu: View {
    @ObservedObject var controller: FigmodController
    @StateObject private var menu = FigmaMenuPresenter()

    var body: some View {
        Button {
            menu.show([.all] + controller.installedFigmas.map(FigmaChoice.only), chosen: controller.choice) { controller.choose($0) }
        } label: {
            HStack(spacing: 5) {
                Text(controller.choice.title)
                Image(systemName: "chevron.up.chevron.down")
                    .imageScale(.small)
                    .fontWeight(.semibold)
                    .foregroundStyle(.secondary)
                    .accessibilityHidden(true)
            }
        }
        .toolbarButtonStyle()
        .background { FigmaMenuAnchor(menu: menu) }
        .accessibilityLabel("Figma app")
        .accessibilityValue(controller.choice.title)
    }
}

/// Puts the menu of Figma apps up under the view it is given, in the middle: every one of
/// them first, and under a line each by itself.
@MainActor
private final class FigmaMenuPresenter: NSObject, ObservableObject {
    weak var anchor: NSView?
    private var choices: [FigmaChoice] = []
    private var choose: ((FigmaChoice) -> Void)?

    /// How far under the pop-up the menu is asked for, which has it 8 points under: where
    /// the system hangs a menu from a pop-up (both measured, on macOS 27).
    private static let gap: CGFloat = 13

    func show(_ choices: [FigmaChoice], chosen: FigmaChoice, choose: @escaping (FigmaChoice) -> Void) {
        guard let anchor else { return }
        self.choices = choices
        self.choose = choose
        let menu = NSMenu()
        for (index, choice) in choices.enumerated() {
            if index == 1 { menu.addItem(.separator()) }
            let item = NSMenuItem(title: choice.title, action: #selector(pick), keyEquivalent: "")
            item.target = self
            item.tag = index
            item.state = choice == chosen ? .on : .off
            menu.addItem(item)
        }
        // The menu's top leading corner, in a view whose y runs upward.
        let corner = NSPoint(x: anchor.bounds.midX - menu.size.width / 2, y: anchor.bounds.minY - Self.gap)
        menu.popUp(positioning: nil, at: corner, in: anchor)
    }

    @objc private func pick(_ item: NSMenuItem) {
        guard choices.indices.contains(item.tag) else { return }
        choose?(choices[item.tag])
    }
}

/// The view the menu is hung from: as large as the pop-up, behind it.
private struct FigmaMenuAnchor: NSViewRepresentable {
    let menu: FigmaMenuPresenter

    func makeNSView(context: Context) -> NSView {
        let view = NSView()
        menu.anchor = view
        return view
    }

    func updateNSView(_ nsView: NSView, context: Context) {}
}

/// The status beside the button that enables and disables Figmod, with the Figma it is for
/// between them where there is one to choose. In the window's toolbar, which every page has.
struct StatusControl: View {
    @ObservedObject var controller: FigmodController
    /// Just the dot for a status, where the toolbar has no room for its words.
    var isCompact = false

    var body: some View {
        HStack(spacing: 10) {
            if isCompact {
                StatusDot(status: controller.status)
                    .help(controller.status.text)
            } else {
                StatusBadge(status: controller.status)
                    .lineLimit(1)
            }
            // The two controls closer to each other than to the status.
            HStack(spacing: 6) {
                if controller.hasFigmaChoice {
                    FigmaMenu(controller: controller)
                }
                Button(controller.status.actionTitle) { controller.toggle() }
                    // Blue while it is the one to press, as the offer on the Figmod page has it.
                    .toolbarButtonStyle(prominent: !controller.status.isEnabled)
            }
            // The toolbar's own size for a control is a large one.
            .controlSize(.regular)
            .disabled(controller.isBusy)
        }
        // The toolbar sets its last item 8 points from the window's edge, and a page's cards
        // end 20 points from it (both measured, on macOS 27): the button ends where they do.
        .padding(.trailing, 12)
        // A toolbar item keeps the width it was first given, and what is wider or narrower than
        // that is set over it off its place: the button moved 9 points sideways between
        // "Starting…" and "Running with Figmod" (measured). As a different view it is measured
        // again, so it is one for whatever changes its width: whether it has its words, what
        // they are, what the button says, and the Figma chosen where there is a choice.
        .id("\(isCompact) \(controller.status.text) \(controller.status.actionTitle) \(controller.hasFigmaChoice ? controller.choice.title : "")")
    }
}
