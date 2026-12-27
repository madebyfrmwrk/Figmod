import SwiftUI

/// The "Appearance" page: how the mod restyles Figma. A card that says what the page is for,
/// over a picture of three of its settings together, and under it the settings.
struct InterfaceView: View {
    @EnvironmentObject private var settings: InterfaceSettings
    @State private var isAskingToReset = false

    var body: some View {
        PageLayout {
            PageSection {
                PageRow {
                    VStack(alignment: .leading, spacing: 12) {
                        // The button is beside the title where there is room and under it
                        // where there is not, as the Toolbar page's are.
                        ViewThatFits(in: .horizontal) {
                            HStack(spacing: 12) {
                                title.besideControl()
                                resetButton
                            }
                            VStack(alignment: .leading, spacing: 12) {
                                title
                                resetButton
                            }
                        }
                        AppearancePreview(look: look)
                    }
                }
            }

            PageSection {
                ThemePickerRow(selection: $settings.theme, themeColor: $settings.themeColor)
                Divider()
                SwatchPickerRow(
                    title: "Accent color",
                    subtitle: "Replaces Figma’s blue in the design editor and on its canvas. FigJam and Dev Mode keep their own colors.",
                    color: $settings.accent
                )
                Divider()
                CornerRadiusPickerRow(selection: $settings.cornerRadius)
                Divider()
                MenuThemePickerRow(
                    selection: $settings.menuTheme,
                    menuColor: $settings.menuColor,
                    themed: FigmaMenuLook(theme: settings.theme, themeColor: settings.themeColor)
                )
            }

            // Under the settings, so that none of them moves as it comes.
            ReloadNotice()
        }
        .navigationTitle("Appearance")
        .alert("Reset the appearance?", isPresented: $isAskingToReset) {
            Button("Reset", role: .destructive) { settings.resetAppearance() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Everything on this page goes back to its default: the theme, the accent color, the corner radius and the menus, the custom theme’s color and the menus’ own included.")
        }
    }

    private var title: RowTitle {
        RowTitle(
            title: "Appearance",
            subtitle: "Give Figma’s panels a theme, replace its blue with an accent color, choose how round its corners are, and color its menus. The preview shows the first three together."
        )
    }

    private var resetButton: some View {
        Button("Reset to Default") { isAskingToReset = true }
            .disabled(settings.isAppearanceDefault)
            .glassButtonStyle()
    }

    private var look: FigmaLook {
        FigmaLook(theme: settings.theme, themeColor: settings.themeColor, accent: settings.accent, corners: settings.cornerRadius)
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
