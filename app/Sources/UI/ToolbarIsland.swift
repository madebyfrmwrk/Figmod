import SwiftUI

/// Figma's sizes for its toolbar, measured from it (Figma 126), in points. Its corners are
/// not here: they are the look's (`FigmaLook.corners`), since a setting changes them.
enum ToolbarIslandMetrics {
    static let height: CGFloat = 48
    /// Round the row of tools, and round the mode switcher.
    static let padding: CGFloat = 8
    static let gap: CGFloat = 8
    static let tile: CGFloat = 32
    static let icon: CGFloat = 24
    /// The button that opens a group's menu, and the gap between it and the group's tool.
    static let chevron: CGFloat = 16
    static let chevronGap: CGFloat = 1
    static let segment: CGFloat = 28
    static let segmentGap: CGFloat = 2
}

/// One of Figma's own icons, from the asset catalog, in the colour it is drawn in.
struct FigmaIcon: View {
    let name: String

    var body: some View {
        Image("FigmaIcons/" + name)
            .resizable()
            .frame(width: ToolbarIslandMetrics.icon, height: ToolbarIslandMetrics.icon)
    }
}

/// A toolbar item as Figma draws it: a tool on its tile, with the chevron of its menu beside
/// it when it has one, or the mode switcher behind its divider.
struct ToolbarIslandItem: View {
    let item: FigmaToolbarItem
    var showsMenu = false
    /// The current tool, which Figma fills with the accent. In the picture it is Move.
    var isCurrent = false
    /// Under the pointer, where Figma lightens a tool's fill and the mode switcher's.
    var isHovered = false
    /// Off the toolbar, among the items it does not show or in hand: the mode switcher is
    /// without its divider, and a divider or a space is a sign for itself, to be seen and held.
    var isLoose = false
    /// The modes the mode switcher is drawn without.
    var withoutModes: Set<FigmaToolbarMode> = []
    let look: FigmaLook

    /// The fill comes and goes as the Support card's does.
    private static let hovering = Animation.easeOut(duration: 0.15)

    var body: some View {
        if item == .modes {
            modeSwitcher
        } else if item.kind == .gap {
            gap
        } else {
            HStack(spacing: ToolbarIslandMetrics.chevronGap) {
                FigmaIcon(name: item.rawValue)
                    .foregroundStyle(isCurrent ? look.onAccent : look.icon)
                    .frame(width: ToolbarIslandMetrics.tile, height: ToolbarIslandMetrics.tile)
                    .background(
                        isCurrent ? look.accent : isHovered ? look.hover : .clear,
                        in: RoundedRectangle(cornerRadius: look.corners.medium)
                    )
                    .animation(Self.hovering, value: isHovered)
                if showsMenu {
                    // The icon is wider than its button, as in Figma.
                    FigmaIcon(name: "chevron")
                        .foregroundStyle(look.icon)
                        .frame(width: ToolbarIslandMetrics.chevron, height: ToolbarIslandMetrics.tile)
                }
            }
        }
    }

    /// On the toolbar a divider is its line, through the row's padding, and a space is as wide
    /// as the gap between two items. Loose, each is a tile with its sign.
    @ViewBuilder
    private var gap: some View {
        if isLoose {
            HStack(spacing: item.isDivider ? 0 : ToolbarIslandMetrics.gap) {
                ForEach(0..<(item.isDivider ? 1 : 2), id: \.self) { _ in
                    Capsule()
                        .fill(item.isDivider ? look.icon : look.dimIcon)
                        .frame(width: 1, height: item.isDivider ? 20 : 12)
                }
            }
            .frame(width: ToolbarIslandMetrics.tile, height: ToolbarIslandMetrics.tile)
        } else if item.isDivider {
            Rectangle()
                .fill(look.divider)
                .frame(width: 1, height: ToolbarIslandMetrics.height)
                .padding(.vertical, -ToolbarIslandMetrics.padding)
        } else {
            Color.clear
                .frame(width: ToolbarIslandMetrics.gap, height: ToolbarIslandMetrics.tile)
        }
    }

    /// Draw, Design, Motion and Dev Mode, those of them it shows, with Design the one that is on.
    private var modeSwitcher: some View {
        HStack(spacing: 0) {
            if !isLoose {
                Rectangle()
                    .fill(look.divider)
                    .frame(width: 1, height: ToolbarIslandMetrics.height)
            }
            HStack(spacing: ToolbarIslandMetrics.segmentGap) {
                ForEach(FigmaToolbarMode.allCases.filter { !withoutModes.contains($0) }) { mode in
                    let isOn = mode == .design
                    FigmaIcon(name: "mode-" + mode.rawValue)
                        .foregroundStyle(isOn ? look.brandIcon : look.dimIcon)
                        .frame(width: ToolbarIslandMetrics.segment, height: ToolbarIslandMetrics.segment)
                        .background { if isOn { thumb } }
                }
            }
            .padding(ToolbarIslandMetrics.segmentGap)
            .background(isHovered ? look.raisedHover : .clear, in: RoundedRectangle(cornerRadius: look.corners.medium))
            .animation(Self.hovering, value: isHovered)
            .background(look.raised, in: RoundedRectangle(cornerRadius: look.corners.medium))
            .padding(isLoose ? 0 : ToolbarIslandMetrics.padding)
        }
    }

    private var thumb: some View {
        // Figma has the thumb 2 less round than the switcher it is in (measured: 3 in 5, 14 in 16).
        let shape = RoundedRectangle(cornerRadius: max(0, look.corners.medium - 2))
        return shape
            .fill(look.bar)
            .overlay(shape.strokeBorder(ToolbarIslandSurface.topLight, lineWidth: 0.5))
            .shadow(color: .black.opacity(0.4), radius: 1.5, y: 1)
    }
}

/// A whole toolbar as Figma draws it, to look at and not to arrange: its items in a row on the
/// toolbar's surface, with Move the current tool.
struct ToolbarIslandPicture: View {
    let items: [FigmaToolbarItem]
    var withoutMenus: Set<FigmaToolbarItem> = []
    var withoutModes: Set<FigmaToolbarMode> = []
    let look: FigmaLook

    var body: some View {
        HStack(spacing: 0) {
            HStack(spacing: ToolbarIslandMetrics.gap) {
                ForEach(items.filter { $0 != .modes }) { item in
                    ToolbarIslandItem(
                        item: item,
                        showsMenu: item.hasMenu && !withoutMenus.contains(item),
                        isCurrent: item == .move,
                        look: look
                    )
                }
            }
            .padding(ToolbarIslandMetrics.padding)
            if items.contains(.modes) {
                ToolbarIslandItem(item: .modes, withoutModes: withoutModes, look: look)
            }
        }
        .modifier(ToolbarIslandSurface(look: look))
    }
}

/// The surface of Figma's toolbar: its fill, the light along its top edge and the two shadows
/// under it (Figma's `--elevation-200`).
struct ToolbarIslandSurface: ViewModifier {
    let look: FigmaLook

    /// The light Figma's raised surfaces catch along their top edge, measured there at a tenth
    /// of white and gone by the sides.
    static let topLight = LinearGradient(
        colors: [.white.opacity(0.105), .white.opacity(0)],
        startPoint: .top,
        endPoint: .center
    )

    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: look.corners.large)
        content
            .frame(height: ToolbarIslandMetrics.height)
            .background(look.bar, in: shape)
            .overlay(shape.strokeBorder(Self.topLight, lineWidth: 0.5))
            .compositingGroup()
            .shadow(color: .black.opacity(0.5), radius: 1.5, y: 1)
            .shadow(color: .black.opacity(0.35), radius: 4, y: 3)
    }
}

/// The card the payload sets the toolbar in over a message (section 4 of its stylesheet): close
/// round the toolbar, with the line under it in capitals. The sizes and colours are the
/// stylesheet's: Figma's tertiary fill, which is the divider's grey, and its text colour, which
/// is the icons'.
struct ToolbarIslandCard: ViewModifier {
    let message: String
    /// Whether the line is over the toolbar, and not under it.
    var isMessageOnTop = false
    let look: FigmaLook

    static let edge: CGFloat = 2
    private static let foot: CGFloat = 28

    func body(content: Content) -> some View {
        content
            .padding(EdgeInsets(
                top: isMessageOnTop ? Self.foot : Self.edge,
                leading: Self.edge,
                bottom: isMessageOnTop ? Self.edge : Self.foot,
                trailing: Self.edge
            ))
            .background(look.divider, in: RoundedRectangle(cornerRadius: look.corners.large + Self.edge))
            .overlay(alignment: isMessageOnTop ? .top : .bottom) {
                Text(message)
                    .font(.system(size: 9, weight: .semibold))
                    .tracking(0.36)
                    .textCase(.uppercase)
                    .lineLimit(1)
                    .foregroundStyle(look.icon)
                    .padding(.horizontal, Self.edge)
                    .frame(height: Self.foot)
            }
    }
}

/// The label Figma shows over a tool under the pointer: its name, its shortcut, and a point
/// down at it.
struct FigmaTooltip: View {
    let title: String
    let shortcut: String?
    let fill: Color
    /// How far from the label's middle its point is, for a label moved aside from its tool.
    var pointerOffset: CGFloat = 0

    static let height: CGFloat = 24
    static let pointer = CGSize(width: 6, height: 3)

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Text(title)
                    .foregroundStyle(.white)
                if let shortcut {
                    Text(shortcut)
                        .foregroundStyle(.white.opacity(0.7))
                }
            }
            .font(.system(size: 11))
            .padding(.horizontal, 8)
            .frame(height: Self.height)
            .background(fill, in: RoundedRectangle(cornerRadius: 5))
            Pointer()
                .fill(fill)
                .frame(width: Self.pointer.width, height: Self.pointer.height)
                .offset(x: pointerOffset)
        }
        .compositingGroup()
        .shadow(color: .black.opacity(0.35), radius: 3, y: 1)
    }

    private struct Pointer: Shape {
        func path(in rect: CGRect) -> Path {
            Path { path in
                path.move(to: CGPoint(x: rect.minX, y: rect.minY))
                path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY))
                path.addLine(to: CGPoint(x: rect.midX, y: rect.maxY))
                path.closeSubpath()
            }
        }
    }
}
