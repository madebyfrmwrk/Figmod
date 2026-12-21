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
        // The two named themes are the custom one for their colours.
        let surface: String? = switch theme {
        case .standard: nil
        case .darker: "#1b1b1b"
        case .oled: "#000000"
        case .custom: themeColor
        }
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

/// The payload's colour maths (`payload/figmod-apply.js`, which the app bundles to inject), run
/// here as it runs in the page.
@MainActor
private enum PayloadColors {
    struct Theme {
        let variables: [String: String]
        let isLight: Bool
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
    private static var accents: [String: Accent] = [:]

    static func theme(_ hex: String) -> Theme? {
        if let known = themes[hex] { return known }
        guard let result = apply?.invokeMethod("theme", withArguments: [hex]),
              let variables = result.objectForKeyedSubscript("vars")?.toDictionary() as? [String: String] else { return nil }
        let theme = Theme(variables: variables, isLight: result.objectForKeyedSubscript("surface")?.toString() == "light")
        themes[hex] = theme
        return theme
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
