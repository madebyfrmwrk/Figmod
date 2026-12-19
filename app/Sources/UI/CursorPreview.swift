import AppKit
import JavaScriptCore
import SwiftUI

/// Some of the cursors Figma draws over its canvas, on that canvas, at the size and in the
/// colours the settings give them: what the pointer will be in Figma, which is behind this
/// window while the settings are changed. As many as fit in a row, the arrow first.
///
/// They are drawn from Figma's own shapes (`payload/figmod-cursors.js`, which the app bundles
/// to inject) by the rule the payload draws them by, so that what is drawn here is what the
/// page will show.
struct CursorPreview: View {
    /// How many times their own size the cursors are.
    let size: Double
    /// "#rrggbb", or nil for Figma's own.
    let fill: String?
    let outline: String?
    /// Whether those the system has its own of are shown as the system's.
    let usesSystemCursors: Bool

    var body: some View {
        // As many of them as there is room for in a row, at the size they are.
        ViewThatFits(in: .horizontal) {
            ForEach([8, 6, 5, 4, 3, 2], id: \.self) { count in
                HStack(spacing: CursorPreviewMetrics.gap * size) {
                    ForEach(CursorPreviewMetrics.cursors.prefix(count), id: \.self) { name in
                        CursorPicture(name: name, size: size, fill: fill, outline: outline, usesSystemCursors: usesSystemCursors)
                    }
                }
                .padding(.horizontal, CursorPreviewMetrics.margin)
            }
        }
        .frame(maxWidth: .infinity)
        // As tall as the largest, so that the page does not move with the slider.
        .frame(height: CursorPreviewMetrics.cursor * CursorPreviewMetrics.largest + 2 * CursorPreviewMetrics.margin)
        .background(FigmaLook.canvas, in: RoundedRectangle(cornerRadius: CursorPreviewMetrics.radius))
        .clipShape(RoundedRectangle(cornerRadius: CursorPreviewMetrics.radius))
        .accessibilityElement()
        .accessibilityLabel("Cursor preview")
    }
}

/// One of Figma's cursors, by Figma's name for it, at a size and in the two colours: drawn from
/// its shapes, or the system's own picture where the system's cursors stand for Figma's and it
/// has one for this.
struct CursorPicture: View {
    let name: String
    /// How many times its own size it is.
    let size: Double
    /// "#rrggbb", or nil for Figma's own.
    let fill: String?
    let outline: String?
    let usesSystemCursors: Bool

    var body: some View {
        if let cursor = FigmaCursor.named(name) {
            if usesSystemCursors, let system = cursor.system {
                Image(nsImage: system)
            } else {
                Canvas { context, _ in
                    context.scaleBy(x: size, y: size)
                    context.translateBy(x: -cursor.bounds.minX, y: -cursor.bounds.minY)
                    cursor.draw(in: &context, fill: fill.map(Color.init(hex:)), outline: outline.map(Color.init(hex:)))
                }
                .frame(width: cursor.bounds.width * size, height: cursor.bounds.height * size)
                // Figma's shadow under a cursor, measured: 1px down, blurred by 1px, half black.
                .shadow(color: .black.opacity(0.5), radius: size, y: size)
            }
        }
    }
}

private enum CursorPreviewMetrics {
    /// Figma's names for the cursors shown, in the order they are given up for want of room.
    static let cursors = [
        "black-ui3", "hand-new-ui3", "crosshair-ui3", "pen-ui3", "resize-ui3",
        "comments-next-pin-ui3", "zoom-in-ui3", "rotate-ui3",
    ]
    /// The tallest of them at its own size, and the most times that it can be.
    static let cursor: CGFloat = 24
    static let largest: CGFloat = 4
    /// Between two cursors at their own size.
    static let gap: CGFloat = 12
    static let margin: CGFloat = 16
    static let radius: CGFloat = 10
}

/// One of Figma's cursors, as its engine holds it: shapes, in px.
@MainActor
private struct FigmaCursor {
    /// A black shape that stands by itself, with what is drawn within it.
    struct Shape {
        /// Whether more of what is within the outline is white than black: a hand, a pen.
        let isHollow: Bool
        let outline: Path
        /// Of a hollow shape, what its line leaves open.
        let inside: Path
        let paints: [(isBlack: Bool, path: Path)]
    }

    /// The system's own cursor for it, where the system has one that AppKit can name: its
    /// picture, cut down to its ink. Whole, it has the cursor in a part of it, a corner for
    /// the arrow, and they do not stand in a line.
    let system: NSImage?
    /// The white Figma has under all of it, 1px round every black shape.
    let rim: Path
    let shapes: [Shape]
    let bounds: CGRect

    /// Draws it in the two colours, or with neither as Figma draws it. What `drawCursor` does
    /// in `payload/figmod.js`: the fill is the inside of every shape and the outline the 1px
    /// round it. A shape that is black through has its black as the fill, its white as the
    /// outline and 1px of the outline round it. A hollow one has what its line leaves open
    /// and its white as the fill, and its black, the line, as the outline.
    func draw(in context: inout GraphicsContext, fill: Color?, outline: Color?) {
        guard fill != nil || outline != nil else {
            context.fill(rim, with: .color(.white))
            for paint in shapes.flatMap(\.paints) {
                context.fill(paint.path, with: .color(paint.isBlack ? .black : .white))
            }
            return
        }
        let fill = fill ?? .black, outline = outline ?? .white
        for shape in shapes {
            // Its outline in the outline's colour first, so that its outer edge is of that
            // colour alone.
            context.fill(shape.outline, with: .color(outline))
            if shape.isHollow {
                context.fill(shape.inside, with: .color(fill))
            } else {
                context.stroke(shape.outline, with: .color(outline), style: StrokeStyle(lineWidth: 2, lineJoin: .round))
            }
            for paint in shape.paints {
                context.fill(paint.path, with: .color(paint.isBlack == shape.isHollow ? outline : fill))
            }
        }
    }

    /// The payload's cursors, read as the page reads them.
    private static let all: JSValue? = {
        guard let url = Bundle.main.url(forResource: "figmod-cursors", withExtension: "js", subdirectory: "payload"),
              let source = try? String(contentsOf: url, encoding: .utf8),
              let context = JSContext() else { return nil }
        context.evaluateScript("var window = {};")
        context.evaluateScript(source)
        return context.objectForKeyedSubscript("window")?.objectForKeyedSubscript("__figmodCursors")
    }()

    private static var read: [String: FigmaCursor] = [:]

    /// A picture without the clear margin round what is drawn in it.
    private static func trimmed(_ image: NSImage) -> NSImage {
        guard let whole = image.cgImage(forProposedRect: nil, context: nil, hints: nil),
              let context = CGContext(
                  data: nil, width: whole.width, height: whole.height, bitsPerComponent: 8, bytesPerRow: 0,
                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
              )
        else { return image }
        context.draw(whole, in: CGRect(x: 0, y: 0, width: whole.width, height: whole.height))
        guard let data = context.data else { return image }
        let pixels = data.bindMemory(to: UInt8.self, capacity: context.bytesPerRow * whole.height)
        var ink = CGRect.null
        for y in 0..<whole.height {
            for x in 0..<whole.width where pixels[y * context.bytesPerRow + x * 4 + 3] > 0 {
                ink = ink.union(CGRect(x: x, y: y, width: 1, height: 1))
            }
        }
        // The context's rows run from the top, as a picture's own do when it is cut.
        guard !ink.isNull, let cut = context.makeImage()?.cropping(to: ink) else { return image }
        let scale = CGFloat(whole.width) / image.size.width
        return NSImage(cgImage: cut, size: CGSize(width: ink.width / scale, height: ink.height / scale))
    }

    /// AppKit's cursor for one CSS names, as the payload's file names them. The page has a few
    /// more than AppKit gives a name to (move, and before macOS 15 the two for zooming).
    private static func systemCursor(_ name: String) -> NSCursor? {
        switch name {
        case "default": return .arrow
        case "grab": return .openHand
        case "grabbing": return .closedHand
        case "crosshair": return .crosshair
        case "pointer": return .pointingHand
        // The double arrow a window's edge has, which is what the page shows. AppKit's
        // older name for resizing across is a bar between two arrowheads, and is not it.
        case "ew-resize":
            if #available(macOS 15.0, *) { return .frameResize(position: .right, directions: .all) } else { return nil }
        case "not-allowed": return .operationNotAllowed
        case "copy": return .dragCopy
        case "zoom-in": if #available(macOS 15.0, *) { return .zoomIn } else { return nil }
        case "zoom-out": if #available(macOS 15.0, *) { return .zoomOut } else { return nil }
        default: return nil
        }
    }

    static func named(_ name: String) -> FigmaCursor? {
        if let known = read[name] { return known }
        guard let held = all?.objectForKeyedSubscript(name)?.toDictionary(),
              let rim = held["rim"] as? String,
              let shapes = held["shapes"] as? [[String: Any]] else { return nil }
        let rimPath = Path(cursorData: rim)
        let cursor = FigmaCursor(
            system: (held["system"] as? String).flatMap(systemCursor).map { trimmed($0.image) },
            rim: rimPath,
            shapes: shapes.map { shape in
                Shape(
                    isHollow: shape["hollow"] as? Bool ?? false,
                    outline: Path(cursorData: shape["outline"] as? String ?? ""),
                    inside: Path(cursorData: shape["inside"] as? String ?? ""),
                    paints: (shape["paints"] as? [[String]] ?? []).compactMap { paint in
                        paint.count == 2 ? (paint[0] == "k", Path(cursorData: paint[1])) : nil
                    }
                )
            },
            bounds: rimPath.boundingRect
        )
        read[name] = cursor
        return cursor
    }
}

private extension Path {
    /// From path data as the payload holds it: M, L, C and Z, each letter against the first of
    /// its numbers.
    init(cursorData: String) {
        self.init()
        var command: Character = "M", numbers: [CGFloat] = []
        for word in cursorData.split(separator: " ") {
            var number = word
            if let first = word.first, first.isLetter {
                command = first
                number = word.dropFirst()
                numbers = []
                if command == "Z" { closeSubpath() }
            }
            guard let value = Double(number) else { continue }
            numbers.append(value)
            switch (command, numbers.count) {
            case ("M", 2): move(to: CGPoint(x: numbers[0], y: numbers[1]))
            case ("L", 2): addLine(to: CGPoint(x: numbers[0], y: numbers[1]))
            case ("C", 6):
                addCurve(
                    to: CGPoint(x: numbers[4], y: numbers[5]),
                    control1: CGPoint(x: numbers[0], y: numbers[1]),
                    control2: CGPoint(x: numbers[2], y: numbers[3])
                )
            default: break
            }
        }
    }
}
