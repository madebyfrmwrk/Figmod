import JavaScriptCore
import SwiftUI

/// The colours Figma draws its toolbar in under the user's theme and accent, for the Toolbar
/// page to draw it the same.
///
/// Figma's own are measured from it (Figma 126). A theme's and an accent's are worked out by
/// the payload's own code, so that what is drawn here is what the page will show.
struct FigmaLook: Equatable {
    /// The page behind the document, which every theme leaves at Figma's own.
    static let canvas = Color(hex: "#1e1e1e")

    var bar: Color
    /// The mode switcher's fill.
    var raised: Color
    var divider: Color
    /// A tool's fill under the pointer.
    var hover: Color
    /// Over the mode switcher's fill under the pointer: a step lighter on a dark toolbar and
    /// darker on a light one.
    var raisedHover: Color
    var icon: Color
    /// A mode's icon when it is not the selected one.
    var dimIcon: Color
    /// The current tool's fill, and the icon on it.
    var accent: Color
    var onAccent: Color
    /// The selected mode's icon.
    var brandIcon: Color
    var tooltip: Color
    /// How round its corners are, which is no colour but is of the look: the toolbar's are
    /// `large` and a tool's `medium`.
    var corners: FigmaCornerRadius

    @MainActor
    init(theme: FigmaTheme, themeColor: String?, accent: String?, corners: FigmaCornerRadius = .standard) {
        self.corners = corners
        let surface = theme.surface(custom: themeColor)
        let neutrals = surface.flatMap(PayloadColors.theme)
        let isLight = neutrals?.isLight ?? false
        let neutral = { (name: String, stock: String) in Color(payloadHex: neutrals?.variables["--figmod-" + name] ?? stock) }

        bar = Color(payloadHex: surface ?? "#2c2c2c")
        if isLight {
            raised = neutral("l-grey-100", "#f5f5f5")
            divider = neutral("l-grey-200", "#e6e6e6")
            hover = raised
            raisedHover = .black.opacity(0.06)
            icon = neutral("l-black-800", "#000000e5")
            dimIcon = neutral("l-black-500", "#00000080")
            tooltip = Color(hex: "#1e1e1e")
        } else {
            raised = neutral("grey-600", "#444444")
            divider = raised
            hover = neutral("grey-700", "#383838")
            raisedHover = .white.opacity(0.08)
            icon = .white
            dimIcon = neutral("white-500", "#ffffffb2")
            tooltip = neutral("grey-900", "#1e1e1e")
        }

        let ramp = accent.flatMap(PayloadColors.accent)
        // Figma's own blue is one colour in dark mode and another in light.
        self.accent = Color(payloadHex: accent ?? (isLight ? "#0d99ff" : "#0c8ce9"))
        onAccent = ramp?.isOnAccentBlack == true ? .black : .white
        brandIcon = isLight
            ? Color(payloadHex: ramp?.variables["--figmod-l-blue-600"] ?? "#007be5")
            : Color(payloadHex: ramp?.variables["--figmod-d-blue-400"] ?? "#7cc4f8")
    }
}

private extension FigmaTheme {
    /// The colour of Figma's panels under the theme, "#rrggbb", or nil for Figma's own. The
    /// two named themes are the custom one for their colours.
    func surface(custom color: String?) -> String? {
        switch self {
        case .standard: nil
        case .darker: "#1b1b1b"
        case .oled: "#000000"
        case .custom: color
        }
    }
}

/// The colours Figma draws a menu in, for the Appearance page to draw one: as a theme gives
/// them, or of a colour of the menus' own. Worked out as `FigmaLook`'s are.
struct FigmaMenuLook: Equatable {
    /// What the menu sits on.
    var ground: Color
    /// The lines that part its rows.
    var line: Color
    var text: Color

    /// A menu under a theme: of the colour the theme has for its menus, where it has one, and
    /// otherwise on the grey a stop below its panels, as Figma has menus.
    @MainActor
    init(theme: FigmaTheme, themeColor: String?) {
        let neutrals = theme.surface(custom: themeColor).flatMap(PayloadColors.theme)
        if let own = neutrals?.menu {
            self.init(color: own)
        } else {
            let neutral = { (name: String, stock: String) in Color(payloadHex: neutrals?.variables["--figmod-" + name] ?? stock) }
            self.init(
                ground: neutral("grey-900", "#1e1e1e"),
                // A menu on black has its lines a stop lighter, as section 1 of the stylesheet has them.
                line: neutrals?.isFloor == true ? neutral("grey-600", "#444444") : neutral("grey-700", "#383838"),
                text: .white
            )
        }
    }

    /// A menu of a colour that is said outright, "#rrggbb", the user's own or a theme's, as
    /// section 10 of the stylesheet has one.
    @MainActor
    init(color: String) {
        let own = PayloadColors.menu(color)
        let stop = { (name: String, stock: String) in Color(payloadHex: own?.variables["--figmod-menu-" + name] ?? stock) }
        let isLight = own?.isLight == true
        self.init(
            ground: Color(payloadHex: color),
            line: isLight ? stop("l-grey-200", "#e6e6e6") : stop("grey-700", "#383838"),
            text: isLight ? stop("l-black-800", "#000000e5") : .white
        )
    }

    private init(ground: Color, line: Color, text: Color) {
        self.ground = ground
        self.line = line
        self.text = text
    }
}

/// The payload's colour maths (`payload/figmod-apply.js`, which the app bundles to inject), run
/// here as it runs in the page.
@MainActor
private enum PayloadColors {
    struct Theme {
        let variables: [String: String]
        let isLight: Bool
        /// Whether the colour is next to black.
        let isFloor: Bool
        /// "#rrggbb": what a theme of the colour has its menus be, where that is not the grey
        /// a stop below its panels.
        let menu: String?
    }

    struct Accent {
        let variables: [String: String]
        let isOnAccentBlack: Bool
    }

    private static let apply: JSValue? = {
        guard let url = Bundle.main.url(forResource: "figmod-apply", withExtension: "js", subdirectory: "payload"),
              let source = try? String(contentsOf: url, encoding: .utf8),
              let context = JSContext() else { return nil }
        // The script hangs its one function on `window`, and touches the page only when called.
        context.evaluateScript("var window = {};")
        context.evaluateScript(source)
        return context.objectForKeyedSubscript("window")?.objectForKeyedSubscript("__figmodApply")
    }()

    // The same few colours are asked for at every redraw.
    private static var themes: [String: Theme] = [:]
    private static var menus: [String: Theme] = [:]
    private static var accents: [String: Accent] = [:]

    static func theme(_ hex: String) -> Theme? {
        if let known = themes[hex] { return known }
        guard let theme = neutrals("theme", of: hex) else { return nil }
        themes[hex] = theme
        return theme
    }

    /// The same for a colour of the menus' own, whose variables have the menus' names.
    static func menu(_ hex: String) -> Theme? {
        if let known = menus[hex] { return known }
        guard let menu = neutrals("menu", of: hex) else { return nil }
        menus[hex] = menu
        return menu
    }

    private static func neutrals(_ method: String, of hex: String) -> Theme? {
        guard let result = apply?.invokeMethod(method, withArguments: [hex]),
              let variables = result.objectForKeyedSubscript("vars")?.toDictionary() as? [String: String] else { return nil }
        return Theme(
            variables: variables,
            isLight: result.objectForKeyedSubscript("surface")?.toString() == "light",
            isFloor: result.objectForKeyedSubscript("floor")?.toBool() == true,
            menu: result.objectForKeyedSubscript("menu").flatMap { $0.isString ? $0.toString() : nil }
        )
    }

    static func accent(_ hex: String) -> Accent? {
        if let known = accents[hex] { return known }
        guard let result = apply?.invokeMethod("accent", withArguments: [hex]),
              let variables = result.objectForKeyedSubscript("vars")?.toDictionary() as? [String: String] else { return nil }
        let accent = Accent(variables: variables, isOnAccentBlack: result.objectForKeyedSubscript("onAccent")?.toString() == "black")
        accents[hex] = accent
        return accent
    }
}

private extension Color {
    /// From "#rrggbb" or "#rrggbbaa", as the payload writes its colours.
    init(payloadHex hex: String) {
        let digits = hex.dropFirst()
        let value = UInt64(digits, radix: 16) ?? 0
        let (rgb, alpha) = digits.count == 8 ? (value >> 8, Double(value & 0xFF) / 255) : (value, 1)
        self.init(
            .sRGB,
            red: Double(rgb >> 16 & 0xFF) / 255,
            green: Double(rgb >> 8 & 0xFF) / 255,
            blue: Double(rgb & 0xFF) / 255,
            opacity: alpha
        )
    }
}
