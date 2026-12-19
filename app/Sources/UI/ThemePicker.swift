import SwiftUI

extension FigmaTheme {
    var title: String {
        switch self {
        case .standard: return "Default"
        case .darker: return "Darker"
        case .oled: return "OLED"
        case .custom: return "Custom"
        }
    }

    var help: String {
        switch self {
        case .standard: return "Figma’s own colors"
        case .darker: return "A darker interface"
        case .oled: return "A black interface, for OLED displays"
        case .custom: return "A color of your own"
        }
    }

    /// The theme's surfaces as the payload sets them. The stock ones are measured from Figma;
    /// the custom theme's are made from its colour, and until it has one it has none.
    fileprivate func palette(custom color: String?) -> ThemePalette? {
        switch self {
        case .standard: return ThemePalette(panel: "#2c2c2c", border: "#444444")
        case .darker: return ThemePalette(panel: "#1b1b1b", border: "#323232")
        case .oled: return ThemePalette(panel: "#000000", border: "#1d1d1d")
        case .custom: return color.map(ThemePalette.init(custom:))
        }
    }
}

/// The colours of a theme that a thumbnail draws with.
private struct ThemePalette {
    /// The page behind the document, which the payload keeps at Figma's own in every theme.
    static let canvas = Color(hex: "#1e1e1e")

    let panel: Color
    let border: Color

    init(panel: String, border: String) {
        self.panel = Color(hex: panel)
        self.border = Color(hex: border)
    }

    /// The custom theme's, from its one colour. The outline is that colour a little towards
    /// white, or towards black when it is a light one: about as far as a stock theme's outline
    /// is from its panels.
    init(custom hex: String) {
        panel = Color(hex: hex)
        let color = panel.resolve(in: EnvironmentValues())
        let isDark = 0.2126 * color.red + 0.7152 * color.green + 0.0722 * color.blue < 0.5
        func outline(_ channel: Float) -> Double { Double(channel + ((isDark ? 1 : 0) - channel) * 0.11) }
        border = Color(.sRGB, red: outline(color.red), green: outline(color.green), blue: outline(color.blue))
    }
}

/// The row that chooses the theme: its title, and a thumbnail per theme, the last of them for
/// a colour of the user's own from the colour panel. The thumbnails sit at the row's trailing
/// edge where there is room and under the title where there is not, in two rows where one is
/// too wide.
struct ThemePickerRow: View {
    @Binding var selection: FigmaTheme
    /// "#rrggbb", or nil while the custom theme has no colour.
    @Binding var themeColor: String?
    @State private var colorPanel = ColorPanel()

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
        RowTitle(title: "Theme", subtitle: "Themes are for Figma’s dark mode. Choosing one switches Figma to it.")
    }

    private func options(rows: Int) -> some View {
        ThemeOptions(selection: $selection, themeColor: $themeColor, colorPanel: colorPanel, rows: rows)
            // Offered less than they need, the names would wrap under thumbnails that do not
            // shrink.
            .fixedSize()
    }
}

private struct ThemeOptions: View {
    @Binding var selection: FigmaTheme
    @Binding var themeColor: String?
    let colorPanel: ColorPanel
    let rows: Int

    var body: some View {
        ThumbnailPicker(
            name: "Theme",
            options: FigmaTheme.allCases,
            selection: selection,
            rows: rows,
            title: \.title,
            help: \.help,
            // Not Custom while it has no colour, which an arrow key is not to open the colour
            // panel for.
            isChosenByArrow: { $0 != .custom || themeColor != nil },
            choose: choose
        ) { theme in
            ThemeThumbnail(palette: theme.palette(custom: themeColor))
        }
    }

    /// A click on an option selects its theme. Custom also opens the colour panel, where every
    /// colour picked becomes the custom theme's, and before it has a colour is not selected
    /// until one is picked.
    private func choose(_ theme: FigmaTheme) {
        guard theme == .custom else {
            selection = theme
            return
        }
        if themeColor != nil { selection = .custom }
        // The panel opens on the custom colour, or before there is one on the colour of the
        // selected theme's panels.
        let seed = themeColor.map(Color.init(hex:)) ?? selection.palette(custom: themeColor)?.panel
        guard let seed else { return }
        colorPanel.pick(from: seed) { color in
            themeColor = color.hex
            selection = .custom
        }
    }
}

/// Figma in a theme, reduced to the corner of a window on the page, the way the system's
/// thumbnails reduce the desktop. At their 67 x 44.
private struct ThemeThumbnail: View {
    /// Nil for the custom theme before it has a colour, which is drawn in all of them.
    let palette: ThemePalette?

    private static let trafficLights = [Color(hex: "#e76157"), Color(hex: "#dfb201"), Color(hex: "#0fb425")]

    var body: some View {
        Canvas { context, size in
            func surface(_ rect: CGRect, radius: CGFloat) {
                let path = Path(roundedRect: rect, cornerRadius: radius)
                guard let palette else {
                    context.fill(path, with: .style(AngularGradient.spectrum))
                    return
                }
                context.fill(path, with: .color(palette.panel))
                context.stroke(path, with: .color(palette.border), lineWidth: 0.5)
            }

            context.fill(Path(CGRect(origin: .zero, size: size)), with: .color(ThemePalette.canvas))

            // Running off the thumbnail's trailing and bottom edges.
            surface(CGRect(x: 9.5, y: 9.5, width: 70, height: 50), radius: 6)
            for (index, light) in Self.trafficLights.enumerated() {
                let dot = CGRect(x: 16.5 + CGFloat(index) * 7.5, y: 16.5, width: 4.5, height: 4.5)
                context.fill(Path(ellipseIn: dot), with: .color(light))
            }
        }
        .accessibilityHidden(true)
    }
}
