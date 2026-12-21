import SwiftUI

extension FigmaCornerRadius {
    var title: String {
        switch self {
        case .sharp: return "Sharp"
        case .standard: return "Default"
        case .rounded: return "Rounded"
        }
    }

    var help: String {
        switch self {
        case .sharp: return "Square corners"
        case .standard: return "Figma’s own corners"
        case .rounded: return "Fields and buttons as pills"
        }
    }
}

/// The row that chooses how round Figma's corners are: its title, and a thumbnail per choice.
/// The thumbnails sit at the row's trailing edge where there is room and under the title where
/// there is not, as the theme's do.
struct CornerRadiusPickerRow: View {
    @Binding var selection: FigmaCornerRadius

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
        RowTitle(
            title: "Corner radius",
            subtitle: "How round Figma’s fields, buttons, menus and dialogs are. What is a circle stays one."
        )
    }

    private var options: some View {
        ThumbnailPicker(
            name: "Corner radius",
            options: FigmaCornerRadius.allCases,
            selection: selection,
            rows: 1,
            title: \.title,
            help: \.help,
            choose: { selection = $0 }
        ) { corners in
            CornerRadiusThumbnail(corners: corners)
        }
        // Offered less than they need, the names would wrap under thumbnails that do not
        // shrink.
        .fixedSize()
    }
}

/// A field over a button on Figma's panel, with a choice's corners: in Figma's own dark
/// colours, as the picture is of the shape, and at half Figma's sizes, which is what fits two
/// of its controls in the thumbnails' 67 x 44.
private struct CornerRadiusThumbnail: View {
    let corners: FigmaCornerRadius

    private static let panel = Color(hex: "#2c2c2c")
    private static let field = Color(hex: "#383838")
    private static let button = Color(hex: "#0c8ce9")
    private static let control = CGSize(width: 47, height: 12)
    private static let scale: CGFloat = 0.5

    var body: some View {
        Canvas { context, size in
            context.fill(Path(CGRect(origin: .zero, size: size)), with: .color(Self.panel))
            let x = (size.width - Self.control.width) / 2
            let gap = (size.height - 2 * Self.control.height) / 3
            // A control here is 12 tall where Figma's is 24, and its corners by as much.
            let radius = min(corners.medium * Self.scale, Self.control.height / 2)
            for (row, color) in [Self.field, Self.button].enumerated() {
                let frame = CGRect(
                    x: x,
                    y: gap + CGFloat(row) * (Self.control.height + gap),
                    width: Self.control.width,
                    height: Self.control.height
                )
                context.fill(Path(roundedRect: frame, cornerRadius: radius), with: .color(color))
            }
        }
        .accessibilityHidden(true)
    }
}
