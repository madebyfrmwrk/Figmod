import SwiftUI

/// The "Cursor" page: the cursors over Figma's canvas, which Figma draws itself. Their size,
/// their two colours, and whether those the system has its own of are the system's.
///
/// Set out as the system's Pointer settings are (Accessibility ▸ Display).
struct CursorView: View {
    @EnvironmentObject private var settings: InterfaceSettings
    @State private var colorPanel = ColorPanel()

    /// The slider's stops: Figma's own size, then each the cursors can be given.
    private var size: Binding<Double> {
        Binding {
            settings.cursorSize ?? CursorMetrics.figmaSize
        } set: { size in
            settings.cursorSize = size == CursorMetrics.figmaSize ? nil : size
        }
    }

    var body: some View {
        PageLayout {
            PageSection {
                PageRow {
                    CursorPreview(
                        size: settings.cursorSize ?? CursorMetrics.figmaSize,
                        fill: settings.cursorFill,
                        outline: settings.cursorOutline,
                        usesSystemCursors: settings.usesSystemCursors
                    )
                }
                Divider()
                PageRow {
                    ViewThatFits(in: .horizontal) {
                        HStack(alignment: .sliderCentre, spacing: 12) {
                            sizeTitle.besideControl()
                            sizeSlider
                        }
                        VStack(alignment: .leading, spacing: 8) {
                            sizeTitle
                            sizeSlider
                        }
                    }
                }
            }

            PageSection {
                ColorRow(title: "Outline color", hex: $settings.cursorOutline, figma: CursorMetrics.figmaOutline, panel: colorPanel)
                Divider()
                ColorRow(title: "Fill color", hex: $settings.cursorFill, figma: CursorMetrics.figmaFill, panel: colorPanel)
                Divider()
                PageRow {
                    HStack {
                        Spacer(minLength: 0)
                        Button("Reset Colors") {
                            settings.cursorOutline = nil
                            settings.cursorFill = nil
                        }
                        .glassButtonStyle()
                        .disabled(settings.cursorOutline == nil && settings.cursorFill == nil)
                    }
                }
            }

            PageSection {
                ToggleRow(
                    title: "System cursors",
                    subtitle: "Show your Mac’s own cursors over the canvas wherever it has one: the arrow, the hands, the crosshair, resizing and a few more. They follow your Mac’s pointer settings, not the ones here.",
                    isOn: $settings.usesSystemCursors
                )
            }
        }
        .navigationTitle("Cursor")
    }

    private var sizeTitle: RowTitle {
        RowTitle(
            title: "Cursor size",
            subtitle: "For the cursors Figma draws over its canvas. Over its panels the pointer is your Mac’s own."
        )
    }

    private var sizeSlider: some View {
        VStack(spacing: 2) {
            Slider(
                value: size,
                in: CursorMetrics.figmaSize...(InterfaceSettings.cursorSizes.last ?? CursorMetrics.figmaSize),
                step: 0.5
            ) {
                Text("Cursor size")
            }
            .labelsHidden()
            .alignmentGuide(.sliderCentre) { $0[VerticalAlignment.center] }
            HStack {
                Text("Normal")
                Spacer()
                Text("Large")
            }
            .font(.subheadline)
            .foregroundStyle(.secondary)
        }
        .frame(width: CursorMetrics.slider)
    }

}

/// A row with a title and a well that shows one of the cursors' two colours and opens the
/// colour panel for another. The settings hold the colour only while it is not Figma's own.
///
/// Not the system's `ColorPicker`: shown, it was given the panel's colour unasked, and the
/// outline was black from the app's launch.
private struct ColorRow: View {
    let title: String
    /// "#rrggbb", or nil for Figma's.
    @Binding var hex: String?
    let figma: String
    let panel: ColorPanel

    var body: some View {
        PageRow {
            HStack(spacing: 12) {
                Text(title)
                Spacer(minLength: 0)
                Button {
                    panel.pick(from: Color(hex: hex ?? figma)) { color in
                        let picked = color.hex
                        hex = picked == figma ? nil : picked
                    }
                } label: {
                    Capsule()
                        .fill(Color(hex: hex ?? figma))
                        .padding(CursorMetrics.wellRim)
                        .frame(width: CursorMetrics.well.width, height: CursorMetrics.well.height)
                        .background(.fill.secondary, in: Capsule())
                        .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(title)
            }
        }
    }
}

private enum CursorMetrics {
    /// The width of the system's Pointer size slider.
    static let slider: CGFloat = 245
    /// The system's colour well, and the rim round its colour.
    static let well = CGSize(width: 47, height: 24)
    static let wellRim: CGFloat = 3
    /// Figma's own: its cursors at their size, black with a white outline.
    static let figmaSize = 1.0
    static let figmaFill = "#000000"
    static let figmaOutline = "#ffffff"
}
