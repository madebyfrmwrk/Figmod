import SwiftUI

/// The "Guides" page: how the guides dragged out of Figma's rulers are drawn on its canvas.
struct GuidesView: View {
    @EnvironmentObject private var settings: InterfaceSettings

    /// The guides' colour for the swatches, which have nil for Figma's own blue.
    private var color: Binding<String?> {
        Binding {
            settings.guideColor == InterfaceSettings.figmaBlue ? nil : settings.guideColor
        } set: { color in
            settings.guideColor = color ?? InterfaceSettings.figmaBlue
        }
    }

    var body: some View {
        PageLayout {
            PageSection {
                ToggleRow(
                    title: "Override guide color",
                    subtitle: "Give the guides a color of their own. Without one they are Figma’s red.",
                    isOn: $settings.overridesGuideColor
                )
                if settings.overridesGuideColor {
                    Divider()
                    SwatchPickerRow(
                        title: "Guide color",
                        subtitle: "Figma draws a guide at half the strength of its color, and a selected one in the selection color.",
                        color: color
                    )
                }
            }
        }
        .navigationTitle("Guides")
    }
}
