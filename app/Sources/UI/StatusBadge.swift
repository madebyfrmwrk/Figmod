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
        case .starting, .waiting, .restoring, .stock: return .secondary
        case .modded: return .green
        case .failed: return .red
        }
    }
}

/// The status dot. While Figma runs with Figmod a ring pulses out of it.
private struct StatusDot: View {
    let status: FigmodController.Status
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Circle()
            .fill(status.color)
            .frame(width: 8, height: 8)
            // Behind the dot and larger than it, so the status takes the room it did.
            .background {
                if status == .modded && !reduceMotion {
                    StatusPulse()
                        .allowsHitTesting(false)
                }
            }
    }
}

/// The ring that pulses out of the status dot, as AnyPip's does: in Core Animation, which
/// animates outside the app. A repeating SwiftUI animation has its view drawn again on every
/// frame of the display.
private struct StatusPulse: NSViewRepresentable {
    func makeNSView(context: Context) -> StatusPulseView { StatusPulseView() }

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

    init() {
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

    /// The system's green is one colour in light mode and another in dark.
    override func updateLayer() {
        ring.backgroundColor = NSColor.systemGreen.withAlphaComponent(0.5).cgColor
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
            Text(status.text)
                .foregroundStyle(.secondary)
        }
    }
}

/// The status beside the button that enables and disables Figmod. In the window's toolbar,
/// which every page has.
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
            Button(controller.status.actionTitle) { controller.toggle() }
                .glassButtonStyle()
                // The toolbar's own size for a control is a large one.
                .controlSize(.regular)
                .disabled(controller.isBusy)
        }
        // A toolbar item keeps the width it was first given. As a different view it is measured
        // again.
        .id(isCompact)
    }
}
