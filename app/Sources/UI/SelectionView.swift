import SwiftUI

/// The "Selection" page: how what is selected on Figma's canvas is drawn. A colour of its own
/// in place of the accent's, and whether it is drawn at all.
struct SelectionView: View {
    @EnvironmentObject private var settings: InterfaceSettings

    /// The selection colour for the swatches, which have nil for Figma's own blue.
    private var color: Binding<String?> {
        Binding {
            settings.selectionColor == InterfaceSettings.figmaBlue ? nil : settings.selectionColor
        } set: { color in
            settings.selectionColor = color ?? InterfaceSettings.figmaBlue
        }
    }

    /// Figma's colours with the selection's in the accent's place. A selection is the accent's
    /// colour until it has one of its own, and what is drawn on the colour, its size and the
    /// fill of its handles, is black on a pale one either way.
    private var look: FigmaLook {
        FigmaLook(
            theme: settings.theme,
            themeColor: settings.themeColor,
            accent: settings.overridesSelectionColor ? settings.selectionColor : settings.accent
        )
    }

    var body: some View {
        PageLayout {
            PageSection {
                PageRow {
                    SelectionPreview(color: look.accent, onColor: look.onAccent, isHidden: settings.hidesSelection)
                }
                Divider()
                ToggleRow(
                    title: "Override selection color",
                    subtitle: "Give what is selected on the canvas a color of its own. Without one it has the accent color.",
                    isOn: $settings.overridesSelectionColor
                )
                if settings.overridesSelectionColor {
                    Divider()
                    SwatchPickerRow(
                        title: "Selection color",
                        subtitle: "For the outline of a selection, its handles and its size, and what else the canvas draws in that color.",
                        color: color
                    )
                }
            }

            ReloadNotice()

            PageSection {
                ToggleRow(
                    title: "Hide selection",
                    subtitle: "Do not draw the outline of what is selected, its handles or its size. It is still selected, and can be moved and resized.",
                    isOn: $settings.hidesSelection
                )
            }
        }
        .navigationTitle("Selection")
    }
}

/// A layer selected on Figma's canvas, with the pointer at its corner: its outline, its handles
/// and its size under it, in the colour a selection has, or the layer alone where a selection
/// is not drawn. The sizes are Figma's, measured.
private struct SelectionPreview: View {
    @EnvironmentObject private var settings: InterfaceSettings
    let color: Color
    /// What is drawn on the colour: the size, and the fill of the handles.
    let onColor: Color
    let isHidden: Bool

    var body: some View {
        VStack(spacing: SelectionPreviewMetrics.sizeGap) {
            Rectangle()
                .fill(SelectionPreviewMetrics.layerFill)
                .frame(width: SelectionPreviewMetrics.layer.width, height: SelectionPreviewMetrics.layer.height)
                .overlay {
                    if !isHidden {
                        Rectangle()
                            .strokeBorder(color, lineWidth: SelectionPreviewMetrics.outline)
                            // Figma's outline is half on the layer and half off it.
                            .padding(-SelectionPreviewMetrics.outline / 2)
                    }
                }
                .overlay {
                    if !isHidden {
                        ForEach(0..<SelectionPreviewMetrics.corners.count, id: \.self) { corner in
                            Rectangle()
                                .fill(onColor)
                                .strokeBorder(color, lineWidth: SelectionPreviewMetrics.handleEdge)
                                .frame(width: SelectionPreviewMetrics.handle, height: SelectionPreviewMetrics.handle)
                                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: SelectionPreviewMetrics.corners[corner])
                                .padding(-SelectionPreviewMetrics.handle / 2)
                        }
                    }
                }
                // The pointer, as the Cursor page has it, with its point on the layer.
                .overlay(alignment: .bottomTrailing) {
                    CursorPicture(
                        name: "black-ui3",
                        size: settings.cursorSize ?? 1,
                        fill: settings.cursorFill,
                        outline: settings.cursorOutline,
                        usesSystemCursors: settings.usesSystemCursors
                    )
                    .alignmentGuide(.trailing) { $0[.leading] + SelectionPreviewMetrics.pointer.width }
                    .alignmentGuide(.bottom) { $0[.top] + SelectionPreviewMetrics.pointer.height }
                }
            Text("\(Int(SelectionPreviewMetrics.layer.width)) × \(Int(SelectionPreviewMetrics.layer.height))")
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(onColor)
                .padding(.horizontal, SelectionPreviewMetrics.sizePadding)
                .frame(height: SelectionPreviewMetrics.sizeHeight)
                .background(color, in: RoundedRectangle(cornerRadius: SelectionPreviewMetrics.sizeRadius))
                .opacity(isHidden ? 0 : 1)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, SelectionPreviewMetrics.margin)
        .background(FigmaLook.canvas, in: RoundedRectangle(cornerRadius: SelectionPreviewMetrics.radius))
        .clipShape(RoundedRectangle(cornerRadius: SelectionPreviewMetrics.radius))
        .accessibilityElement()
        .accessibilityLabel("Selection preview")
    }
}

private enum SelectionPreviewMetrics {
    static let layer = CGSize(width: 160, height: 96)
    /// The fill Figma gives a new shape.
    static let layerFill = Color(hex: "#d9d9d9")
    static let outline: CGFloat = 2
    static let handle: CGFloat = 8
    static let corners: [Alignment] = [.topLeading, .topTrailing, .bottomLeading, .bottomTrailing]
    static let handleEdge: CGFloat = 1
    /// Between the layer and its size, and the plate the size is on.
    static let sizeGap: CGFloat = 6
    static let sizeHeight: CGFloat = 17
    static let sizePadding: CGFloat = 5
    static let sizeRadius: CGFloat = 3
    /// How far in from the layer's corner the pointer's point is.
    static let pointer = CGSize(width: 28, height: 22)
    static let margin: CGFloat = 28
    static let radius: CGFloat = 10
}
