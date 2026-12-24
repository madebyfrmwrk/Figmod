import SwiftUI

/// The head of a release's notes: the version, what the release is in a line, and Figma's
/// window in outline rising under them, on a ground with a little light: nearly black in a
/// dark window, and in a light one a grey that the sheet's white ends against. It is drawn
/// here and is no picture, so a release brings no file with it and writes only its words.
struct ReleaseHero: View {
    let notes: ReleaseNotes

    @Environment(\.colorScheme) private var colorScheme

    private static let height: CGFloat = 260
    /// Where the window's top is: under the badge and two lines of headline.
    private static let windowTop: CGFloat = 142
    private static let windowWidth: CGFloat = 440

    private var headline: String { notes.headline ?? "What’s new" }

    var body: some View {
        artwork
            .frame(maxWidth: .infinity)
            .frame(height: Self.height)
    }

    private var artwork: some View {
        ground
            .overlay(alignment: .top) {
                FigmaOutline()
                    .frame(width: Self.windowWidth, height: Self.height - Self.windowTop, alignment: .top)
                    // The window goes on past the head's foot, and fades out towards it.
                    .mask {
                        VStack(spacing: 0) {
                            Color.black
                            LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom)
                                .frame(height: 56)
                        }
                    }
                    .padding(.top, Self.windowTop)
                    .accessibilityHidden(true)
            }
            .overlay(alignment: .top) { words }
            .clipped()
    }

    /// The ground, under grain, with three lights on it: one in the top corner, one down the
    /// far edge, and the brightest behind the window, along its top edge.
    private var ground: some View {
        Color(white: colorScheme == .dark ? 0.025 : 0.93)
            .overlay(alignment: .topLeading) {
                Light(opacity: 0.2, width: 120, height: 90, blur: 56)
                    .offset(x: -10, y: -20)
            }
            .overlay(alignment: .bottomTrailing) {
                Light(opacity: 0.17, width: 70, height: 300, blur: 46)
                    .offset(x: 40, y: 119)
            }
            // A line of light on the window's top edge and what it throws, the lower half of
            // it behind the window: brightest against the edge and soon dark, with a little
            // of it reaching the headline.
            .overlay(alignment: .top) {
                ZStack {
                    Light(opacity: 0.3, width: 320, height: 50, blur: 34)
                    Light(opacity: 0.6, width: 240, height: 12, blur: 16)
                    Light(opacity: 0.6, width: 180, height: 6, blur: 7)
                }
                .frame(height: 0)
                .offset(y: Self.windowTop)
            }
            .colorEffect(ShaderLibrary.releaseGrain(.float(0.05)))
    }

    private var words: some View {
        VStack(spacing: 18) {
            Text("FIGMOD \(notes.version)")
                .font(.system(size: 10, weight: .medium))
                .tracking(1.6)
                .foregroundStyle(colorScheme.ink.opacity(0.85))
                .padding(.horizontal, 10)
                .frame(height: 22)
                .background(colorScheme.ink.opacity(0.09), in: Capsule())
            // The room of two lines whatever the headline takes, so the window keeps its place.
            Text(headline)
                .font(.system(size: 22, weight: .medium))
                .multilineTextAlignment(.center)
                .lineLimit(2)
                .foregroundStyle(colorScheme.ink)
                .frame(width: 380, height: 58)
                .accessibilityAddTraits(.isHeader)
        }
        .padding(.top, 22)
    }
}

private extension ColorScheme {
    /// What the hero is drawn in: white on its dark ground, black on its light one.
    var ink: Color { self == .dark ? .white : .black }
}

/// A light on the hero: white, with no edge to it.
private struct Light: View {
    let opacity: Double
    let width: CGFloat
    let height: CGFloat
    let blur: CGFloat

    var body: some View {
        Ellipse()
            .fill(.white.opacity(opacity))
            .frame(width: width, height: height)
            .blur(radius: blur)
    }
}

/// Figma's window in outline: the tab strip, the layers, a frame selected on the canvas and
/// the right panel's fields, as bars and boxes with no words in them.
private struct FigmaOutline: View {
    @Environment(\.colorScheme) private var colorScheme

    private static let shape = UnevenRoundedRectangle(topLeadingRadius: 10, topTrailingRadius: 10)
    private static let panelWidth: CGFloat = 112
    private static let scale: CGFloat = 0.75

    /// The layers' rows: how deep each is, and how long its name.
    private static let layers: [(level: Int, name: CGFloat)] = [
        (0, 34), (1, 46), (2, 30), (2, 40), (1, 28), (0, 42), (1, 34), (1, 48), (2, 26), (0, 32), (1, 44), (1, 30),
    ]
    private static let selectedLayer = 1

    private var ink: Color { colorScheme.ink }
    private var fill: Color { Color(white: colorScheme == .dark ? 0.055 : 1) }
    private var line: Color { ink.opacity(0.09) }

    var body: some View {
        // What is in the window is drawn smaller than it is set out, the window itself not.
        GeometryReader { proxy in
            VStack(spacing: 0) {
                tabStrip
                line.frame(height: 1)
                HStack(alignment: .top, spacing: 0) {
                    layers.frame(width: Self.panelWidth)
                    line.frame(width: 1)
                    canvas
                    line.frame(width: 1)
                    properties.frame(width: Self.panelWidth)
                }
            }
            .frame(width: proxy.size.width / Self.scale, height: proxy.size.height / Self.scale, alignment: .top)
            .scaleEffect(Self.scale, anchor: .topLeading)
        }
        .background {
            // The light behind the window shows through the head of it.
            fill.overlay(alignment: .top) {
                Light(opacity: 0.2, width: 220, height: 24, blur: 10)
                    .offset(y: -12)
            }
        }
        .clipShape(Self.shape)
        // Its edge is lit from the top, and most where the light is.
        .overlay {
            Self.shape.strokeBorder(
                LinearGradient(
                    colors: [ink.opacity(0.28), ink.opacity(0.14)],
                    startPoint: .top,
                    endPoint: UnitPoint(x: 0.5, y: 0.4)
                )
            )
            // And fainter by the far side.
            .mask {
                LinearGradient(
                    stops: [.init(color: .black, location: 0.6), .init(color: .black.opacity(0.4), location: 1)],
                    startPoint: .leading,
                    endPoint: .trailing
                )
            }
        }
        // In the dark the light catches the top edge. A light window keeps its own line
        // there: a white one would be lost against the light.
        .overlay(alignment: .top) {
            if colorScheme == .dark {
                LinearGradient(
                    stops: [
                        .init(color: .clear, location: 0),
                        .init(color: .white, location: 0.35),
                        .init(color: .white, location: 0.65),
                        .init(color: .clear, location: 1),
                    ],
                    startPoint: .leading,
                    endPoint: .trailing
                )
                .frame(height: 1)
                .padding(.horizontal, 10)
            }
        }
    }

    private func bar(_ width: CGFloat, _ opacity: Double = 0.16) -> some View {
        Capsule()
            .fill(ink.opacity(opacity))
            .frame(width: width, height: 4)
    }

    private var tabStrip: some View {
        HStack(spacing: 6) {
            HStack(spacing: 5) {
                ForEach(0..<3, id: \.self) { _ in
                    Circle().fill(ink.opacity(0.16)).frame(width: 7, height: 7)
                }
            }
            .padding(.trailing, 6)
            RoundedRectangle(cornerRadius: 3)
                .fill(ink.opacity(0.14))
                .frame(width: 12, height: 12)
            tab(44).background(ink.opacity(0.07), in: RoundedRectangle(cornerRadius: 5))
            tab(36).opacity(0.6)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 10)
        .frame(height: 26)
    }

    private func tab(_ name: CGFloat) -> some View {
        HStack(spacing: 5) {
            RoundedRectangle(cornerRadius: 2).fill(ink.opacity(0.3)).frame(width: 8, height: 8)
            bar(name)
        }
        .padding(.horizontal, 7)
        .frame(height: 18)
    }

    private var layers: some View {
        VStack(alignment: .leading, spacing: 0) {
            bar(28, 0.3)
                .padding(.leading, 10)
                .frame(height: 24)
            ForEach(Array(Self.layers.enumerated()), id: \.offset) { index, layer in
                HStack(spacing: 5) {
                    RoundedRectangle(cornerRadius: 1.5).fill(ink.opacity(0.2)).frame(width: 6, height: 6)
                    bar(layer.name)
                }
                .padding(.leading, 10 + CGFloat(layer.level) * 10)
                .frame(maxWidth: .infinity, minHeight: 16, alignment: .leading)
                .background {
                    if index == Self.selectedLayer {
                        RoundedRectangle(cornerRadius: 3).fill(ink.opacity(0.08)).padding(.horizontal, 4)
                    }
                }
            }
        }
    }

    /// A frame on the canvas with what is in it, selected: its outline, its handles and its
    /// name over its corner.
    private var canvas: some View {
        ink.opacity(0.025)
            .overlay(alignment: .top) {
                VStack(alignment: .leading, spacing: 8) {
                    RoundedRectangle(cornerRadius: 3).fill(ink.opacity(0.07)).frame(height: 40)
                    bar(100, 0.22)
                    bar(150)
                    bar(124)
                    Spacer(minLength: 0)
                }
                .padding(10)
                .frame(width: 260, height: 150)
                .overlay { Rectangle().strokeBorder(ink.opacity(0.85)) }
                .overlay(alignment: .topLeading) { handle }
                .overlay(alignment: .topTrailing) { handle.offset(x: 5) }
                .overlay(alignment: .topLeading) { bar(26, 0.5).offset(y: -9) }
                .padding(.top, 28)
            }
    }

    private var handle: some View {
        Rectangle()
            .fill(fill)
            .overlay { Rectangle().strokeBorder(ink.opacity(0.85)) }
            .frame(width: 5, height: 5)
            .offset(x: -2.5, y: -2.5)
    }

    private var properties: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach([34, 26, 40, 30] as [CGFloat], id: \.self) { name in
                VStack(alignment: .leading, spacing: 0) {
                    bar(name, 0.3).frame(height: 24)
                    HStack(spacing: 6) {
                        field
                        field
                    }
                    .padding(.bottom, 10)
                }
                .padding(.horizontal, 10)
                line.frame(height: 1)
            }
        }
    }

    private var field: some View {
        RoundedRectangle(cornerRadius: 4)
            .fill(ink.opacity(0.06))
            .frame(height: 14)
    }
}
