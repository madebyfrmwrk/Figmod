import SwiftUI

/// A colour on offer. The named ones are the system's own accents, from "Color" in System Settings.
private struct AccentOption: Identifiable {
    let name: String
    /// "#rrggbb", or nil for Figma's own blue.
    let hex: String?

    var id: String { name }

    static let presets = [
        AccentOption(name: "Blue", hex: nil),
        AccentOption(name: "Purple", hex: "#a550a7"),
        AccentOption(name: "Pink", hex: "#f74f9e"),
        AccentOption(name: "Red", hex: "#ff5257"),
        AccentOption(name: "Orange", hex: "#f7821b"),
        AccentOption(name: "Yellow", hex: "#ffc600"),
        AccentOption(name: "Green", hex: "#62ba46"),
        AccentOption(name: "Graphite", hex: "#8c8c8c"),
    ]
}

/// Sizes measured from the picker this one is modelled on: "Color" in System Settings.
private enum AccentPickerMetrics {
    static let swatch: CGFloat = 24
    /// The selection ring stands a point clear of the swatch.
    static let ringWidth: CGFloat = 3
    static let ringGap: CGFloat = 1
    /// How far past its swatch the ring reaches.
    static let ringReach = ringGap + ringWidth
    static let swatchGap: CGFloat = 12
    static let narrowSwatchGap: CGFloat = 4
    static let labelGap: CGFloat = 4
    static let labelHeight: CGFloat = 14
    static let titleGap: CGFloat = 12
    static let stackedGap: CGFloat = 8
}

/// A row that chooses a colour as the accent is chosen: its title, a swatch per named colour,
/// and a last, many-coloured one that opens the colour panel for any other. The selected
/// swatch is ringed and has its name under it.
struct SwatchPickerRow: View {
    let title: String
    let subtitle: String
    /// "#rrggbb", or nil for Figma's own blue.
    @Binding var color: String?
    @State private var colorPanel = ColorPanel()

    var body: some View {
        PageRow {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: AccentPickerMetrics.titleGap) {
                    titled.besideControl()
                    swatches(gap: AccentPickerMetrics.swatchGap)
                }
                VStack(alignment: .leading, spacing: AccentPickerMetrics.stackedGap) {
                    titled
                    swatches(gap: AccentPickerMetrics.swatchGap)
                }
                VStack(alignment: .leading, spacing: AccentPickerMetrics.stackedGap) {
                    titled
                    swatches(gap: AccentPickerMetrics.narrowSwatchGap)
                }
            }
        }
    }

    private var titled: RowTitle {
        RowTitle(title: title, subtitle: subtitle)
    }

    /// A colour that is none of the named ones is a custom one.
    private var isCustom: Bool {
        !AccentOption.presets.contains { $0.hex == color }
    }

    private func swatches(gap: CGFloat) -> some View {
        HStack(alignment: .top, spacing: gap) {
            ForEach(AccentOption.presets) { option in
                AccentSwatch(
                    name: option.name,
                    fill: Color(hex: option.hex ?? InterfaceSettings.figmaBlue),
                    isSelected: option.hex == color
                ) {
                    color = option.hex
                }
            }
            // The last one's name, wider than its swatch, ends where its ring does and
            // not past the row's end.
            AccentSwatch(name: "Custom", fill: AngularGradient.spectrum, isSelected: isCustom, nameAlignment: .trailing) {
                colorPanel.pick(from: Color(hex: color ?? InterfaceSettings.figmaBlue)) { color = $0.hex }
            }
        }
        // Room for the ring at either end, so that it ends where the row does, as a
        // thumbnail's ring does. Without it the ring and the name ran into the plate's
        // margin, which the owner saw.
        .padding(.horizontal, AccentPickerMetrics.ringReach)
    }
}

/// One accent: a round swatch, ringed in the accent colour when it is the selected one, with
/// its name underneath then. The name is wider than the swatch and takes no room in the row.
private struct AccentSwatch<Fill: ShapeStyle>: View {
    let name: String
    let fill: Fill
    let isSelected: Bool
    /// Where the name is under the swatch: its middle, or at an end the ring's edge.
    var nameAlignment: Alignment = .center
    let action: () -> Void

    var body: some View {
        VStack(spacing: AccentPickerMetrics.labelGap) {
            Button(action: action) {
                Circle()
                    .fill(fill)
                    .frame(width: AccentPickerMetrics.swatch, height: AccentPickerMetrics.swatch)
                    .overlay {
                        if isSelected {
                            Circle()
                                .strokeBorder(Color.accentColor, lineWidth: AccentPickerMetrics.ringWidth)
                                .padding(-(AccentPickerMetrics.ringGap + AccentPickerMetrics.ringWidth))
                        }
                    }
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(name)
            .accessibilityAddTraits(isSelected ? .isSelected : [])
            .help(name)

            // As wide as the swatch and its ring for the name to be placed in, and as wide as
            // the swatch in the row.
            Color.clear
                .frame(width: AccentPickerMetrics.swatch + 2 * AccentPickerMetrics.ringReach, height: AccentPickerMetrics.labelHeight)
                .overlay(alignment: nameAlignment) {
                    if isSelected {
                        Text(name)
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .fixedSize()
                            .accessibilityHidden(true)
                    }
                }
                .padding(.horizontal, -AccentPickerMetrics.ringReach)
        }
    }
}
