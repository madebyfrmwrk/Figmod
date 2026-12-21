import SwiftUI

/// The "Interface" page: how the mod restyles Figma.
struct InterfaceView: View {
    @EnvironmentObject private var settings: InterfaceSettings

    var body: some View {
        PageLayout {
            PageSection {
                ThemePickerRow(selection: $settings.theme, themeColor: $settings.themeColor)
            }

            PageSection {
                SwatchPickerRow(
                    title: "Accent color",
                    subtitle: "Replaces Figma’s blue in the design editor and on its canvas. FigJam and Dev Mode keep their own colors.",
                    color: $settings.accent
                )
            }

            ReloadNotice()

            PageSection {
                CornerRadiusPickerRow(selection: $settings.cornerRadius)
            }
        }
        .navigationTitle("Appearance")
    }
}

extension Color {
    /// From "#rrggbb", in sRGB.
    init(hex: String) {
        let value = UInt32(hex.dropFirst(), radix: 16) ?? 0
        self.init(
            .sRGB,
            red: Double(value >> 16 & 0xFF) / 255,
            green: Double(value >> 8 & 0xFF) / 255,
            blue: Double(value & 0xFF) / 255
        )
    }

    /// As "#rrggbb" in sRGB, whatever colour space the colour was picked in.
    var hex: String {
        guard let color = NSColor(self).usingColorSpace(.sRGB) else { return InterfaceSettings.figmaBlue }
        let channels = [color.redComponent, color.greenComponent, color.blueComponent]
        return channels.reduce(into: "#") { hex, channel in
            hex += String(format: "%02x", Int((min(max(channel, 0), 1) * 255).rounded()))
        }
    }
}
