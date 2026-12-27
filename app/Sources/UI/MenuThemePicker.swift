import SwiftUI

extension FigmaMenuTheme {
    var title: String {
        switch self {
        case .match: return "Match theme"
        case .oled: return "OLED"
        case .white: return "White"
        case .custom: return "Custom"
        }
    }

    var help: String {
        switch self {
        case .match: return "The color the theme gives menus"
        case .oled: return "Black menus, for OLED displays"
        case .white: return "White menus"
        case .custom: return "A color of your own"
        }
    }

    /// The colour it gives menus, "#rrggbb", as the proxy has the two named ones: nil where
    /// the theme does, and for the custom one before it has a colour.
    func color(custom: String?) -> String? {
        switch self {
        case .match: nil
        case .oled: "#000000"
        case .white: "#ffffff"
        case .custom: custom
        }
    }

    /// What it is in a few words, for a setup's list: nothing where the menus match the theme.
    func summary(custom: String?) -> String? {
        switch self {
        case .match: nil
        case .oled: "OLED menus"
        case .white: "white menus"
        case .custom: custom.map { "menus \($0.uppercased())" }
        }
    }
}

/// The row that chooses the colour of Figma's menus: its title, and a thumbnail per choice,
/// the last of them for a colour of the user's own from the colour panel. Set out as the
/// theme's row is.
struct MenuThemePickerRow: View {
    @Binding var selection: FigmaMenuTheme
    /// "#rrggbb", or nil while the custom choice has no colour.
    @Binding var menuColor: String?
    /// A menu as the theme chosen has it.
    let themed: FigmaMenuLook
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
        RowTitle(
            title: "Menus",
            subtitle: "Right-click menus, dropdowns and the main menu. They match the theme unless you make them black, white or a color of your own."
        )
    }

    /// A menu under each choice: the theme's own, and one of the choice's colour. Nil for the
    /// custom one before it has a colour.
    private var looks: [FigmaMenuTheme: FigmaMenuLook] {
        var looks = [FigmaMenuTheme.match: themed]
        for menus in FigmaMenuTheme.allCases {
            if let color = menus.color(custom: menuColor) { looks[menus] = FigmaMenuLook(color: color) }
        }
        return looks
    }

    private func options(rows: Int) -> some View {
        let shown = looks
        return ThumbnailPicker(
            name: "Menus",
            options: FigmaMenuTheme.allCases,
            selection: selection,
            rows: rows,
            title: \.title,
            help: \.help,
            // Not Custom while it has no colour, which an arrow key is not to open the colour
            // panel for.
            isChosenByArrow: { $0 != .custom || menuColor != nil },
            choose: { choose($0, from: shown[selection] ?? themed) }
        ) { menus in
            MenuThumbnail(look: shown[menus])
        }
        // Offered less than they need, the names would wrap under thumbnails that do not
        // shrink.
        .fixedSize()
    }

    /// A click on a choice selects it. Custom also opens the colour panel, where every colour
    /// picked becomes the menus', and before it has a colour is not selected until one is
    /// picked.
    private func choose(_ menus: FigmaMenuTheme, from current: FigmaMenuLook) {
        guard menus == .custom else {
            selection = menus
            return
        }
        if menuColor != nil { selection = .custom }
        // The panel opens on the custom colour, or before there is one on the colour the
        // menus have now.
        colorPanel.pick(from: menuColor.map(Color.init(hex:)) ?? current.ground) { color in
            menuColor = color.hex
            selection = .custom
        }
    }
}

/// A menu of Figma's on its canvas, reduced as the theme's thumbnails reduce a window: its
/// ground, a few rows and the line between two of them. At their 67 x 44.
private struct MenuThumbnail: View {
    /// Nil for the custom choice before it has a colour, which is drawn in all of them.
    let look: FigmaMenuLook?

    /// Each row's words and, at the row's far end, its shortcut: how far down the row is and
    /// how long each of the two. The line is between the first row and the second.
    private static let rows: [(y: CGFloat, name: CGFloat, shortcut: CGFloat)] = [(17.5, 20, 0), (28.5, 22, 7), (35.5, 15, 5)]
    private static let lineY: CGFloat = 23.5
    /// Between the menu's edge and its rows, and its edge and the line.
    private static let rowInset: CGFloat = 6
    private static let lineInset: CGFloat = 3.5

    var body: some View {
        Canvas { context, size in
            context.fill(Path(CGRect(origin: .zero, size: size)), with: .color(FigmaLook.canvas))

            // Running off the thumbnail's bottom edge.
            let menu = CGRect(x: 9.5, y: 9.5, width: 48, height: 50)
            let box = Path(roundedRect: menu, cornerRadius: 6)
            guard let look else {
                context.fill(box, with: .style(AngularGradient.spectrum))
                return
            }
            context.fill(box, with: .color(look.ground))
            // The light Figma's shadow has along a menu's edge, without which a menu of the
            // canvas's own colour has none.
            context.stroke(box, with: .color(.white.opacity(0.2)), lineWidth: 0.5)

            for row in Self.rows {
                let name = CGRect(x: menu.minX + Self.rowInset, y: row.y, width: row.name, height: 2.5)
                context.fill(Path(roundedRect: name, cornerRadius: 1.25), with: .color(look.text.opacity(0.9)))
                guard row.shortcut > 0 else { continue }
                let shortcut = CGRect(x: menu.maxX - Self.rowInset - row.shortcut, y: row.y, width: row.shortcut, height: 2.5)
                context.fill(Path(roundedRect: shortcut, cornerRadius: 1.25), with: .color(look.text.opacity(0.45)))
            }
            let line = CGRect(x: menu.minX + Self.lineInset, y: Self.lineY, width: menu.width - 2 * Self.lineInset, height: 0.5)
            context.fill(Path(line), with: .color(look.line))
        }
        .accessibilityHidden(true)
    }
}
