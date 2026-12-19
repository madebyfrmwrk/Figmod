import SwiftUI

extension FigmaToolbarPosition {
    var title: String {
        switch self {
        case .bottom: return "Bottom"
        case .top: return "Top"
        case .left: return "Left"
        case .right: return "Right"
        }
    }

    var help: String {
        switch self {
        case .bottom: return "Along the bottom of the window, where Figma has it"
        case .top: return "Along the top of the window"
        case .left: return "Down the left of the canvas"
        case .right: return "Down the right of the canvas"
        }
    }
}

/// The row that chooses where the toolbar is: its title, and a thumbnail per position. The
/// thumbnails sit at the row's trailing edge where there is room and under the title where
/// there is not, in two rows where one is too wide.
struct ToolbarPositionPickerRow: View {
    @Binding var selection: FigmaToolbarPosition
    /// Whether the thumbnails have the toolbar against its edge.
    let isDocked: Bool
    /// Whether they have it the whole length of that edge.
    let spansEdge: Bool
    let look: FigmaLook

    var body: some View {
        PageRow {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: ThumbnailPickerMetrics.titleGap) {
                    title.besideControl()
                    options(rows: 1)
                }
                VStack(alignment: .leading, spacing: ThumbnailPickerMetrics.stackedGap) {
                    title
                    options(rows: 1)
                }
                VStack(alignment: .leading, spacing: ThumbnailPickerMetrics.stackedGap) {
                    title
                    options(rows: 2)
                }
            }
        }
    }

    private var title: RowTitle {
        RowTitle(title: "Position", subtitle: "Where the toolbar sits in Figma’s window.")
    }

    private func options(rows: Int) -> some View {
        ThumbnailPicker(
            name: "Position",
            options: FigmaToolbarPosition.allCases,
            selection: selection,
            rows: rows,
            title: \.title,
            help: \.help,
            choose: { selection = $0 }
        ) { position in
            ToolbarPositionThumbnail(position: position, isDocked: isDocked, spansEdge: spansEdge, look: look)
        }
        // Offered less than they need, the names would wrap under thumbnails that do not
        // shrink.
        .fixedSize()
    }
}

/// Figma's window with the toolbar at a position: the canvas between the two panels, and the
/// toolbar as a bar of tools, the first of them the current one. At the thumbnails' 67 x 44,
/// where the toolbar and its distance from the edge are drawn larger than they are, to be seen.
private struct ToolbarPositionThumbnail: View {
    let position: FigmaToolbarPosition
    let isDocked: Bool
    let spansEdge: Bool
    let look: FigmaLook

    /// The panels' share of the window, at Figma's widths for them in a window of 1728.
    private static let leftPanel: CGFloat = 13
    private static let rightPanel: CGFloat = 11.5
    private static let bar = CGSize(width: 24, height: 6)
    private static let gap: CGFloat = 2.5
    private static let radius: CGFloat = 2
    private static let tools = 5

    var body: some View {
        Canvas { context, size in
            context.fill(Path(CGRect(origin: .zero, size: size)), with: .color(FigmaLook.canvas))
            let canvas = CGRect(x: Self.leftPanel, y: 0, width: size.width - Self.leftPanel - Self.rightPanel, height: size.height)
            for panel in [CGRect(x: 0, y: 0, width: canvas.minX, height: size.height), CGRect(x: canvas.maxX, y: 0, width: Self.rightPanel, height: size.height)] {
                context.fill(Path(panel), with: .color(look.bar))
            }
            for edge in [canvas.minX, canvas.maxX] {
                context.fill(Path(CGRect(x: edge - 0.25, y: 0, width: 0.5, height: size.height)), with: .color(look.divider))
            }

            let gap = isDocked ? 0 : Self.gap
            let stands = position == .left || position == .right
            let bar = stands ? CGSize(width: Self.bar.height, height: Self.bar.width) : Self.bar
            let origin: CGPoint
            switch position {
            case .bottom: origin = CGPoint(x: (spansEdge ? canvas.midX : size.width / 2) - bar.width / 2, y: size.height - gap - bar.height)
            case .top: origin = CGPoint(x: (spansEdge ? canvas.midX : size.width / 2) - bar.width / 2, y: gap)
            case .left: origin = CGPoint(x: canvas.minX + gap, y: (size.height - bar.height) / 2)
            case .right: origin = CGPoint(x: canvas.maxX - gap - bar.width, y: (size.height - bar.height) / 2)
            }
            let frame = CGRect(origin: origin, size: bar)
            // The length of the canvas's edge when it spans it, with the tools where they were.
            let surface = !spansEdge ? frame
                : stands ? CGRect(x: frame.minX, y: 0, width: frame.width, height: size.height)
                : CGRect(x: canvas.minX, y: frame.minY, width: canvas.width, height: frame.height)
            let shape = Path(roundedRect: surface, cornerRadius: isDocked ? 0 : Self.radius)
            context.fill(shape, with: .color(look.bar))
            context.stroke(shape, with: .color(look.divider), lineWidth: 0.5)

            // The tools, spaced evenly along the bar.
            let step = (stands ? bar.height : bar.width) / CGFloat(Self.tools)
            for tool in 0..<Self.tools {
                let along = (CGFloat(tool) + 0.5) * step
                let centre = stands ? CGPoint(x: frame.midX, y: frame.minY + along) : CGPoint(x: frame.minX + along, y: frame.midY)
                let dot = CGRect(x: centre.x - 1, y: centre.y - 1, width: 2, height: 2)
                context.fill(Path(ellipseIn: dot), with: .color(tool == 0 ? look.accent : look.dimIcon))
            }
        }
        .accessibilityHidden(true)
    }
}

/// The row that chooses the side of the toolbar its message is on: over or under a toolbar that
/// lies, left or right of one that stands. Laid out as the row for the toolbar's own position.
struct ToolbarMessageSidePickerRow: View {
    @Binding var selection: FigmaToolbarPosition
    /// Whether the toolbar stands, and the sides to choose from are its left and its right.
    let stands: Bool
    let look: FigmaLook

    var body: some View {
        PageRow {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: ThumbnailPickerMetrics.titleGap) {
                    title.besideControl()
                    options
                }
                VStack(alignment: .leading, spacing: ThumbnailPickerMetrics.stackedGap) {
                    title
                    options
                }
            }
        }
    }

    private var title: RowTitle {
        RowTitle(title: "Message position", subtitle: "The side of the toolbar the message is on.")
    }

    private var options: some View {
        ThumbnailPicker(
            name: "Message position",
            options: stands ? [.left, .right] : [.top, .bottom],
            selection: selection,
            rows: 1,
            title: \.title,
            help: \.messageHelp,
            choose: { selection = $0 }
        ) { side in
            ToolbarMessageSideThumbnail(side: side, look: look)
        }
        // Offered less than they need, the names would wrap under thumbnails that do not
        // shrink.
        .fixedSize()
    }
}

private extension FigmaToolbarPosition {
    var messageHelp: String {
        switch self {
        case .bottom: return "Under the toolbar"
        case .top: return "Over the toolbar"
        case .left: return "Down the left of the toolbar"
        case .right: return "Down the right of the toolbar"
        }
    }
}

/// The toolbar in its card, close up, with the message as a line on one side of it. At the
/// thumbnails' 67 x 44.
private struct ToolbarMessageSideThumbnail: View {
    let side: FigmaToolbarPosition
    let look: FigmaLook

    private static let bar = CGSize(width: 44, height: 12)
    private static let edge: CGFloat = 1
    private static let foot: CGFloat = 9
    private static let radius: CGFloat = 3
    private static let tools = 5
    /// The message, as long as this of the bar.
    private static let line: CGFloat = 0.5

    var body: some View {
        Canvas { context, size in
            context.fill(Path(CGRect(origin: .zero, size: size)), with: .color(FigmaLook.canvas))

            let stands = side.stands
            let bar = stands ? CGSize(width: Self.bar.height, height: Self.bar.width - 8) : Self.bar
            let card = CGSize(
                width: bar.width + 2 * Self.edge + (stands ? Self.foot - Self.edge : 0),
                height: bar.height + 2 * Self.edge + (stands ? 0 : Self.foot - Self.edge)
            )
            let origin = CGPoint(x: (size.width - card.width) / 2, y: (size.height - card.height) / 2)
            context.fill(
                Path(roundedRect: CGRect(origin: origin, size: card), cornerRadius: Self.radius + Self.edge),
                with: .color(look.divider)
            )
            // The toolbar is against the card's edge on every side but the message's.
            let frame = CGRect(
                x: origin.x + (side == .left ? Self.foot : Self.edge),
                y: origin.y + (side == .top ? Self.foot : Self.edge),
                width: bar.width,
                height: bar.height
            )
            context.fill(Path(roundedRect: frame, cornerRadius: Self.radius), with: .color(look.bar))

            let step = (stands ? bar.height : bar.width) / CGFloat(Self.tools)
            for tool in 0..<Self.tools {
                let along = (CGFloat(tool) + 0.5) * step
                let centre = stands ? CGPoint(x: frame.midX, y: frame.minY + along) : CGPoint(x: frame.minX + along, y: frame.midY)
                let dot = CGRect(x: centre.x - 1.25, y: centre.y - 1.25, width: 2.5, height: 2.5)
                context.fill(Path(ellipseIn: dot), with: .color(tool == 0 ? look.accent : look.dimIcon))
            }

            // The message: a line in the middle of the card's foot.
            let middle: CGFloat
            switch side {
            case .top: middle = origin.y + Self.foot / 2
            case .bottom: middle = origin.y + card.height - Self.foot / 2
            case .left: middle = origin.x + Self.foot / 2
            case .right: middle = origin.x + card.width - Self.foot / 2
            }
            let length = (stands ? bar.height : bar.width) * Self.line
            let line = stands
                ? CGRect(x: middle - 0.75, y: frame.midY - length / 2, width: 1.5, height: length)
                : CGRect(x: frame.midX - length / 2, y: middle - 0.75, width: length, height: 1.5)
            context.fill(Path(roundedRect: line, cornerRadius: 0.75), with: .color(look.icon))
        }
        .accessibilityHidden(true)
    }
}
