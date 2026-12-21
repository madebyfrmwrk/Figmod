import SwiftUI

/// A few plain controls in Figma's colours, on the colour the theme gives Figma's panels, in the theme, the
/// accent and the corners the settings give: a field, a menu's button and two buttons, 32
/// points tall and 8 apart as the toolbar's tools are. They answer the pointer and the
/// field takes the focus, and none of them does anything.
struct AppearancePreview: View {
    let look: FigmaLook

    var body: some View {
        // As many of the controls as there is room for.
        ViewThatFits(in: .horizontal) {
            ForEach(AppearancePreviewMetrics.arrangements, id: \.self) { controls in
                HStack(spacing: ToolbarIslandMetrics.gap) {
                    ForEach(controls, id: \.self) { control in
                        AppearancePreviewControl(control: control, look: look)
                    }
                }
                .padding(.horizontal, AppearancePreviewMetrics.sideMargin)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, AppearancePreviewMetrics.margin)
        .background(look.bar, in: RoundedRectangle(cornerRadius: AppearancePreviewMetrics.radius))
    }
}

/// One of the preview's controls, in the order they are set out.
private enum AppearanceControl: Hashable {
    case field, menu, secondary, primary
}

private struct AppearancePreviewControl: View {
    let control: AppearanceControl
    let look: FigmaLook

    @State private var isHovered = false
    @State private var text = ""
    @FocusState private var isFocused: Bool

    private var shape: RoundedRectangle {
        RoundedRectangle(cornerRadius: look.corners.medium)
    }

    var body: some View {
        content
            .font(.system(size: AppearancePreviewMetrics.text))
            .lineLimit(1)
            .frame(height: ToolbarIslandMetrics.tile)
            .onHover { isHovered = $0 }
    }

    @ViewBuilder
    private var content: some View {
        switch control {
        case .field:
            HStack(spacing: 0) {
                FigmaIcon(name: "find")
                    .foregroundStyle(look.icon)
                TextField("", text: $text, prompt: Text("Search").foregroundStyle(look.dimIcon))
                    .textFieldStyle(.plain)
                    // The same 11 points as a text style: at a bare size the field is a
                    // point shorter than its editor, and the text rises as it is focused.
                    .font(.subheadline)
                    .foregroundStyle(look.icon)
                    .tint(look.accent)
                    .focused($isFocused)
            }
            .padding(.horizontal, AppearancePreviewMetrics.iconInset)
            .frame(width: AppearancePreviewMetrics.field, height: ToolbarIslandMetrics.tile)
            .background(look.hover, in: shape)
            // Figma's outline for a field that has the focus.
            .overlay(shape.strokeBorder(look.accent, lineWidth: 1).opacity(isFocused ? 1 : 0))
            .contentShape(shape)
            .onTapGesture { isFocused = true }
        case .menu:
            button(fill: look.hover) {
                HStack(spacing: 0) {
                    Text("Regular")
                    // The icon is wider than its place, as on the toolbar.
                    FigmaIcon(name: "chevron")
                        .frame(width: ToolbarIslandMetrics.chevron)
                }
                .foregroundStyle(look.icon)
                .padding(.leading, AppearancePreviewMetrics.wordInset)
                .padding(.trailing, AppearancePreviewMetrics.iconInset)
            }
        case .secondary:
            button(border: look.divider) {
                Text("Copy link")
                    .foregroundStyle(look.icon)
                    .padding(.horizontal, AppearancePreviewMetrics.wordInset)
            }
        case .primary:
            button(fill: look.accent) {
                Text("Share")
                    .foregroundStyle(look.onAccent)
                    .padding(.horizontal, AppearancePreviewMetrics.wordInset)
            }
        }
    }

    /// A button that does nothing but look pressed.
    private func button(fill: Color = .clear, border: Color = .clear, @ViewBuilder label: () -> some View) -> some View {
        Button(action: {}, label: label)
            .buttonStyle(AppearancePreviewButtonStyle(look: look, fill: fill, border: border, isHovered: isHovered))
    }
}

/// A button of the preview: a step lighter under the pointer on a dark theme, darker on a
/// light one, and a step more while pressed.
private struct AppearancePreviewButtonStyle: ButtonStyle {
    let look: FigmaLook
    let fill: Color
    let border: Color
    let isHovered: Bool

    func makeBody(configuration: Configuration) -> some View {
        let shape = RoundedRectangle(cornerRadius: look.corners.medium)
        configuration.label
            .frame(height: ToolbarIslandMetrics.tile)
            .background(fill, in: shape)
            .overlay(shape.fill(look.raisedHover).opacity(isHovered || configuration.isPressed ? 1 : 0))
            .overlay(shape.fill(look.raisedHover).opacity(configuration.isPressed ? 1 : 0))
            .overlay(shape.strokeBorder(border, lineWidth: 1))
            .contentShape(shape)
    }
}

private enum AppearancePreviewMetrics {
    /// What is shown, the most of it first: in a narrow window the menu goes, then the
    /// second button.
    static let arrangements: [[AppearanceControl]] = [
        [.field, .menu, .secondary, .primary],
        [.field, .secondary, .primary],
        [.field, .primary],
    ]
    /// Above and below the controls, which has the preview as tall as the Toolbar page's
    /// canvas (120 points), and its corners, which are that canvas's.
    static let margin: CGFloat = 44
    static let sideMargin: CGFloat = 24
    static let radius: CGFloat = 10
    static let field: CGFloat = 200
    static let text: CGFloat = 11
    /// Between a control's edge and its words, and its edge and an icon.
    static let wordInset: CGFloat = 12
    static let iconInset: CGFloat = 4
}
