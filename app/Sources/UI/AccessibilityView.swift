import SwiftUI

/// The "Accessibility" page: what makes Figma's interface easier to read.
struct AccessibilityView: View {
    @EnvironmentObject private var settings: InterfaceSettings
    @State private var isSettingTextSize = false

    var body: some View {
        PageLayout {
            PageSection {
                PageRow {
                    HStack(spacing: 12) {
                        RowTitle(
                            title: "Text size",
                            subtitle: "Make the text in Figma’s panels, menus and tooltips larger. The canvas stays as it is."
                        )
                        Spacer(minLength: 0)
                        Button { isSettingTextSize = true } label: {
                            HStack(spacing: 6) {
                                Text(TextSize.name(of: settings.textSize))
                                    .foregroundStyle(.secondary)
                                Image(systemName: "chevron.right")
                                    .font(.footnote.weight(.semibold))
                                    .foregroundStyle(.tertiary)
                            }
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Text size")
                        .accessibilityValue(TextSize.name(of: settings.textSize))
                    }
                    // The row opens the sheet wherever it is clicked, as the system's do.
                    .contentShape(Rectangle())
                    .onTapGesture { isSettingTextSize = true }
                }
                Divider()
                ToggleRow(
                    title: "Bold text",
                    subtitle: "Make the text in Figma’s interface heavier.",
                    isOn: $settings.isTextBold
                )
            }
        }
        .navigationTitle("Accessibility")
        .sheet(isPresented: $isSettingTextSize) {
            TextSizeSheet(size: $settings.textSize)
        }
    }
}

/// How a text size is told: "Default" for Figma's own, and otherwise its points.
private enum TextSize {
    static func name(of size: Int?) -> String {
        size.map { "\($0) pt" } ?? "Default"
    }
}

/// The sheet the text size is set in: a slider from Figma's own size to the largest, over a
/// line of text at the size it is on. It is laid out as the system's Text Size sheet is
/// (Accessibility, Display), without the list of apps.
private struct TextSizeSheet: View {
    /// Nil for Figma's own.
    @Binding var size: Int?

    @Environment(\.dismiss) private var dismiss

    /// The slider's stops: Figma's own size, then each it can be given.
    private var stop: Binding<Double> {
        Binding {
            Double(size ?? InterfaceSettings.figmaTextSize)
        } set: { stop in
            let stop = Int(stop.rounded())
            size = stop == InterfaceSettings.figmaTextSize ? nil : stop
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: TextSizeMetrics.margin) {
            VStack(alignment: .leading, spacing: 6) {
                Text("Text Size")
                    .font(.headline)
                Text("Use the slider to set the size of the text in Figma’s interface. Figma shows each size as you choose it.")
                    .lineSpacing(2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            VStack(spacing: TextSizeMetrics.exampleGap) {
                HStack(alignment: .sliderCentre, spacing: 10) {
                    Text("A")
                        .font(.system(size: TextSizeMetrics.smallLetter, weight: .medium))
                    VStack(alignment: .leading, spacing: 2) {
                        Slider(
                            value: stop,
                            in: Double(InterfaceSettings.figmaTextSize)...Double(InterfaceSettings.textSizes.upperBound),
                            step: 1
                        ) {
                            Text("Text size")
                        }
                        .labelsHidden()
                        .accessibilityValue(TextSize.name(of: size))
                        .alignmentGuide(.sliderCentre) { $0[VerticalAlignment.center] }
                        // Under the first stop, which is Figma's own size.
                        Text("Default")
                            .font(.subheadline)
                    }
                    Text("A")
                        .font(.system(size: TextSizeMetrics.largeLetter, weight: .medium))
                }
                .foregroundStyle(.secondary)
                Text("Example \(size ?? InterfaceSettings.figmaTextSize) pt")
                    .font(.system(size: CGFloat(size ?? InterfaceSettings.figmaTextSize)))
                    // The tallest of them, so that the sheet does not move as the size does.
                    .frame(height: TextSizeMetrics.exampleHeight)
            }
            .padding(TextSizeMetrics.margin)
            .frame(maxWidth: .infinity)
            .background(.fill.quaternary, in: RoundedRectangle(cornerRadius: TextSizeMetrics.plateRadius))
            HStack {
                Spacer()
                Button("Done") { dismiss() }
                    .keyboardShortcut(.defaultAction)
            }
        }
        .padding(TextSizeMetrics.margin)
        .frame(width: TextSizeMetrics.width)
        .onExitCommand { dismiss() }
    }
}

private enum TextSizeMetrics {
    static let width: CGFloat = 470
    static let margin: CGFloat = 20
    static let plateRadius: CGFloat = 12.5
    /// The letters at the slider's ends.
    static let smallLetter: CGFloat = 11
    static let largeLetter: CGFloat = 24
    /// Between the slider and the example.
    static let exampleGap: CGFloat = 14
    static let exampleHeight: CGFloat = 22
}
