import SwiftUI

extension FigmaToolbarItem {
    /// Figma's name for it.
    var title: String {
        switch self {
        case .move: return "Move"
        case .hand: return "Hand tool"
        case .scale: return "Scale"
        case .frame: return "Frame"
        case .section: return "Section"
        case .slice: return "Slice"
        case .shape: return "Rectangle"
        case .line: return "Line"
        case .arrow: return "Arrow"
        case .ellipse: return "Ellipse"
        case .polygon: return "Polygon"
        case .star: return "Star"
        case .media: return "Image/video…"
        case .pen: return "Pen"
        case .pencil: return "Pencil"
        case .text: return "Text"
        case .textPath: return "Text on path"
        case .code: return "Code"
        case .spec: return "Spec"
        case .comment: return "Comment"
        case .sticky: return "Sticky note"
        case .annotation: return "Annotation"
        case .measurement: return "Measurement"
        case .actions: return "Actions"
        case .modes: return "Mode switcher"
        case .rulers: return "Rulers"
        case .layoutGuides: return "Layout guides"
        case .pixelGrid: return "Pixel grid"
        case .outlines: return "Outlines"
        case .pixelPreview: return "Pixel preview"
        case .cursors: return "Multiplayer cursors"
        case .showComments: return "Comments"
        case .minimizeUI: return "Minimize UI"
        case .zoomFit: return "Zoom to fit"
        case .zoomSelection: return "Zoom to selection"
        case .zoom100: return "Zoom to 100%"
        case .undo: return "Undo"
        case .redo: return "Redo"
        case .component: return "Create component"
        case .autoLayout: return "Add auto layout"
        case .group: return "Group selection"
        case .ungroup: return "Ungroup selection"
        case .frameSelection: return "Frame selection"
        case .mask: return "Use as mask"
        case .union: return "Union"
        case .subtract: return "Subtract"
        case .intersect: return "Intersect"
        case .exclude: return "Exclude"
        case .flatten: return "Flatten"
        case .outlineStroke: return "Outline stroke"
        case .libraries: return "Libraries"
        case .variables: return "Local variables"
        case .versionHistory: return "Version history"
        case .export: return "Export…"
        case .find: return "Find…"
        case .eyedropper: return "Pick color"
        case .present: return "Present"
        case .lastPlugin: return "Run last plugin"
        case .divider: return "Divider"
        case .spacer: return "Space"
        }
    }

    /// Figma's shortcut for it, as its tooltip shows it.
    fileprivate var shortcut: String? {
        switch self {
        case .move: return "V"
        case .hand: return "H"
        case .scale: return "K"
        case .frame: return "F"
        case .section: return "⇧S"
        case .slice: return "⌃⇧S"
        case .shape: return "R"
        case .line: return "L"
        case .arrow: return "⇧L"
        case .ellipse: return "O"
        case .media: return "⇧⌘K"
        case .pen: return "P"
        case .pencil: return "⇧P"
        case .text: return "T"
        case .code: return "B"
        case .spec: return "D"
        case .comment: return "C"
        case .sticky: return "S"
        case .annotation: return "Y"
        case .measurement: return "⇧M"
        case .actions: return "⌘K"
        case .rulers: return "⇧R"
        case .layoutGuides: return "⇧G"
        case .pixelGrid: return "⇧′"
        case .outlines: return "⇧⌘O"
        case .pixelPreview: return "⇧⌘P"
        case .cursors: return "⌥⌘\\"
        case .showComments: return "⇧C"
        case .minimizeUI: return "⇧⌘\\"
        case .zoomFit: return "⇧1"
        case .zoomSelection: return "⇧2"
        case .zoom100: return "⌘0"
        case .undo: return "⌘Z"
        case .redo: return "⇧⌘Z"
        case .component: return "⌥⌘K"
        case .autoLayout: return "⇧A"
        case .group: return "⌘G"
        case .ungroup: return "⌘⌫"
        case .frameSelection: return "⌥⌘G"
        case .mask: return "⌃⌘M"
        case .union: return "⌥⇧U"
        case .subtract: return "⌥⇧S"
        case .intersect: return "⌥⇧I"
        case .exclude: return "⌥⇧E"
        case .flatten: return "⌥⇧F"
        case .outlineStroke: return "⌥⌘O"
        case .libraries: return "⌥3"
        case .export: return "⇧⌘E"
        case .find: return "⌘F"
        case .eyedropper: return "⌃C"
        case .present: return "⌥⌘↩"
        case .lastPlugin: return "⌥⌘P"
        case .polygon, .star, .textPath, .modes, .variables, .versionHistory, .divider, .spacer:
            return nil
        }
    }
}

private extension FigmaToolbarMode {
    /// Figma's name for it.
    var title: String {
        switch self {
        case .draw: "Draw"
        case .design: "Design"
        case .motion: "Motion"
        case .dev: "Dev Mode"
        }
    }
}

private extension FigmaToolbarItem.Kind {
    /// The heading of its items among the ones the toolbar does not show.
    var title: String {
        switch self {
        case .tool: return "Tools"
        case .view: return "View"
        case .navigation: return "Zoom and history"
        case .selection: return "Selection"
        case .panel: return "Panels"
        case .gap: return "Layout"
        }
    }
}

/// The toolbar's arrangement, as Figma allows it: Move is first when it is shown and the mode
/// switcher last, and the other items go between them in any order.
private extension [FigmaToolbarItem] {
    /// With the item at the place nearest the one asked for that it may have.
    func placing(_ item: FigmaToolbarItem, at index: Int) -> [FigmaToolbarItem] {
        var items = filter { $0 != item }
        guard items.count < InterfaceSettings.toolbarLimit else { return self }
        switch item {
        case .move:
            items.insert(item, at: 0)
        case .modes:
            items.append(item)
        default:
            let first = items.first == .move ? 1 : 0
            let last = items.last == .modes ? items.count - 1 : items.count
            items.insert(item, at: Swift.min(Swift.max(index, first), last))
        }
        return items
    }

    /// With the item at the end, before the mode switcher.
    func showing(_ item: FigmaToolbarItem) -> [FigmaToolbarItem] {
        placing(item, at: count)
    }

    /// Whether the item can go a place towards the start or the end.
    func canMove(_ item: FigmaToolbarItem, by step: Int) -> Bool {
        guard let index = firstIndex(of: item) else { return false }
        return placing(item, at: index + step) != self
    }
}

private enum ToolbarEditorMetrics {
    static let wellPadding: CGFloat = 12
    static let wellRadius: CGFloat = 10
    /// The least width an item is taken hold of by: a divider is a point wide.
    static let grip: CGFloat = 14
    /// Above and below the toolbar, on its canvas.
    static let canvasMargin: CGFloat = 36
    /// How far outside the toolbar a dragged item still counts as over it.
    static let reach: CGFloat = 16
    /// Left clear on the canvas either side of the toolbar.
    static let sideMargin: CGFloat = 24
    /// The smallest the toolbar is drawn to fit its canvas. Past that its tools scroll.
    static let leastScale: CGFloat = 0.75
    /// How far the tools fade out towards an end that has more of them to scroll to: two
    /// tools' worth, as in Figma.
    static let fade: CGFloat = 64
    /// The coordinate space the editor measures itself in.
    static let space = "ToolbarEditor"
    /// The one the toolbar's tools are measured in, to know how far they are scrolled.
    static let scrollSpace = "ToolbarEditorTools"
}

/// Arranges the toolbar by dragging, the way the system's Customize Toolbar does: the toolbar
/// above, drawn as Figma draws it, and under it everything it does not show. An item is dragged
/// along the toolbar to another place in it, out of it to hide it, and up from below to show
/// it. A click on a tool that has a menu offers to show it without.
///
/// One gesture on the whole editor does the dragging, and not one on each item: an item
/// changes parents as it crosses between the two, and a gesture of its own would end there.
/// The arrangement is the binding's until a drag begins and the drag's own until it ends, so
/// Figma is told once, when the item is let go.
struct ToolbarEditor: View {
    @Binding var shown: [FigmaToolbarItem]
    @Binding var withoutMenus: Set<FigmaToolbarItem>
    @Binding var withoutModes: Set<FigmaToolbarMode>
    /// The line under the toolbar, when it is set in a card over one.
    var message: String?
    /// Whether the message is over the toolbar, and not under it.
    var isMessageOnTop = false
    let look: FigmaLook

    @State private var drag: Drag?
    /// Where each item is drawn, in the editor's space.
    @State private var slots: [FigmaToolbarItem: CGRect] = [:]
    @State private var toolbar: CGRect = .zero
    /// The toolbar in its card as it is laid out, before it is scaled, and the width of the
    /// canvas it is on.
    @State private var cardSize: CGSize = .zero
    @State private var canvasWidth: CGFloat = 0
    /// The row of tools that scrolls, in the box it scrolls in: as wide as all of them, and as
    /// far to the left as it is scrolled.
    @State private var tools: CGRect = .zero
    /// Where that box is in the editor.
    @State private var toolsWindow: CGRect = .zero
    /// The widths of the two items at the toolbar's ends that do not scroll, as they are laid
    /// out.
    @State private var moveWidth: CGFloat = 0
    @State private var modesWidth: CGFloat = 0
    /// Where the pointer is over the editor, in the editor's space.
    @State private var pointer: CGPoint?
    /// The item of the toolbar whose settings are being asked about.
    @State private var asked: FigmaToolbarItem?

    private struct Drag {
        let item: FigmaToolbarItem
        /// From the item's centre to where it was taken hold of.
        let grip: CGSize
        var location: CGPoint
        var arrangement: [FigmaToolbarItem]
    }

    private var arrangement: [FigmaToolbarItem] { drag?.arrangement ?? shown }

    /// What the toolbar does not show, by kind, and one divider and one space to take: there
    /// is always another, under the first number the toolbar has not used.
    private var hidden: [(kind: FigmaToolbarItem.Kind, items: [FigmaToolbarItem])] {
        let next = { (gap: (Int) -> FigmaToolbarItem) in
            var number = 1
            while arrangement.contains(gap(number)) { number += 1 }
            return gap(number)
        }
        let items = FigmaToolbarItem.fixed.filter { !arrangement.contains($0) } + [next(FigmaToolbarItem.divider), next(FigmaToolbarItem.spacer)]
        return FigmaToolbarItem.Kind.allCases.compactMap { kind in
            let ofKind = items.filter { $0.kind == kind }
            return ofKind.isEmpty ? nil : (kind, ofKind)
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            canvas
            pool
        }
        .animation(.snappy(duration: 0.2), value: arrangement)
        .coordinateSpace(.named(ToolbarEditorMetrics.space))
        .background(FloatingTooltip(label: tooltip))
        .overlay(alignment: .topLeading) { lifted }
        .gesture(dragging)
        .simultaneousGesture(
            SpatialTapGesture(coordinateSpace: .named(ToolbarEditorMetrics.space)).onEnded { clicked(at: $0.location) }
        )
        .onContinuousHover(coordinateSpace: .named(ToolbarEditorMetrics.space)) { phase in
            switch phase {
            case .active(let location): pointer = location
            case .ended: pointer = nil
            }
        }
        .popover(item: $asked, attachmentAnchor: .rect(.rect(asked.flatMap { slots[$0] } ?? .zero)), arrowEdge: .bottom) { item in
            VStack(alignment: .leading, spacing: 8) {
                if item == .modes {
                    ForEach(FigmaToolbarMode.allCases) { mode in
                        Toggle(mode.title, isOn: Binding(
                            get: { !withoutModes.contains(mode) },
                            set: { if $0 { withoutModes.remove(mode) } else { withoutModes.insert(mode) } }
                        ))
                        // The last mode stays: a switcher without one is taken off the toolbar.
                        .disabled(isOnlyMode(mode))
                    }
                } else if item.hasMenu {
                    Toggle("Hide subtools", isOn: Binding(
                        get: { withoutMenus.contains(item) },
                        set: { if $0 { withoutMenus.insert(item) } else { withoutMenus.remove(item) } }
                    ))
                } else {
                    Text("No additional settings")
                        .foregroundStyle(.secondary)
                }
            }
            .toggleStyle(.checkbox)
            .padding(12)
        }
    }

    // MARK: - The toolbar

    /// The room the canvas has for the toolbar, between its margins.
    private var room: CGFloat { canvasWidth - 2 * ToolbarEditorMetrics.sideMargin }

    /// Whether Move is apart from the other tools, as Figma has its own button for Move: at
    /// the toolbar's start, where it stays while they scroll. The button Figmod gives Move
    /// without its menu is among them.
    private var pinsMove: Bool { arrangement.first == .move && !withoutMenus.contains(.move) }

    /// The tools that scroll where the toolbar has no room for them all: every item but the
    /// two at its ends that Figma keeps apart, Move and the mode switcher.
    private var scrollingTools: [FigmaToolbarItem] {
        arrangement.filter { $0 != .modes && !(pinsMove && $0 == .move) }
    }

    /// How wide the card is with all its tools showing: the sum of its parts as each is by
    /// itself, and nothing of how the card is laid out now. That depends on this.
    private var fullWidth: CGFloat {
        (pinsMove ? moveWidth : 0)
            + (scrollingTools.isEmpty ? 0 : tools.width)
            + (arrangement.contains(.modes) ? modesWidth : 0)
            + (message == nil ? 0 : 2 * ToolbarIslandCard.edge)
    }

    /// How large the toolbar is drawn: as Figma draws it while it fits the canvas, and smaller
    /// to fit, but no smaller than can be read.
    private var scale: CGFloat {
        guard room > 0, fullWidth > room else { return 1 }
        return max(room / fullWidth, ToolbarEditorMetrics.leastScale)
    }

    /// The width the tools are given to scroll in: all of theirs, less what the toolbar at
    /// its smallest is still wider by than the canvas has room for. Nil until they are measured.
    private var toolsRoom: CGFloat? {
        guard room > 0, tools.width > 0 else { return nil }
        return max(0, tools.width - max(0, fullWidth - room / scale))
    }

    /// The toolbar on Figma's canvas, in the middle of it and clear of its sides. A toolbar
    /// wider than that is drawn smaller; one too wide even so stays that wide, and its tools
    /// scroll in it, as they do in Figma.
    private var canvas: some View {
        card
            .fixedSize()
            .onGeometryChange(for: CGSize.self) { $0.size } action: { cardSize = $0 }
            .scaleEffect(scale)
            // Until it has been measured it is as large as it is.
            .frame(
                width: cardSize == .zero ? nil : cardSize.width * scale,
                height: cardSize == .zero ? nil : cardSize.height * scale
            )
            .frame(maxWidth: .infinity)
            .padding(.vertical, ToolbarEditorMetrics.canvasMargin)
            .background(FigmaLook.canvas, in: RoundedRectangle(cornerRadius: ToolbarEditorMetrics.wellRadius))
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { canvasWidth = $0 }
    }

    /// The toolbar, in the card Figma will show it in when there is a message.
    @ViewBuilder
    private var card: some View {
        if let message, !arrangement.isEmpty {
            island.modifier(ToolbarIslandCard(message: message, isMessageOnTop: isMessageOnTop, look: look))
        } else {
            island
        }
    }

    @ViewBuilder
    private var island: some View {
        if arrangement.isEmpty {
            placeholder("Drag tools here to show them")
                .frame(height: ToolbarIslandMetrics.height)
                .onGeometryChange(for: CGRect.self) { $0.frame(in: .named(ToolbarEditorMetrics.space)) } action: { toolbar = $0 }
        } else {
            HStack(spacing: 0) {
                if pinsMove {
                    shownSlot(.move)
                        .padding([.leading, .vertical], ToolbarIslandMetrics.padding)
                        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { moveWidth = $0 }
                }
                if !scrollingTools.isEmpty {
                    scrollingRow
                }
                if arrangement.contains(.modes) {
                    slot(.modes) { ToolbarIslandItem(item: .modes, isHovered: isPointed(.modes), withoutModes: withoutModes, look: look) }
                        .accessibilityValue("Shown")
                        .accessibilityActions { shownActions(.modes) }
                        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { modesWidth = $0 }
                }
            }
            .modifier(ToolbarIslandSurface(look: look))
            .onGeometryChange(for: CGRect.self) { $0.frame(in: .named(ToolbarEditorMetrics.space)) } action: { toolbar = $0 }
        }
    }

    /// The tools between the toolbar's ends, in a box as wide as the toolbar has room for. Where
    /// that is not all of them they scroll, and fade out towards the ones there are more of.
    private var scrollingRow: some View {
        ScrollView(.horizontal) {
            HStack(spacing: ToolbarIslandMetrics.gap) {
                ForEach(scrollingTools) { shownSlot($0) }
            }
            .padding(ToolbarIslandMetrics.padding)
            .onGeometryChange(for: CGRect.self) { $0.frame(in: .named(ToolbarEditorMetrics.scrollSpace)) } action: { tools = $0 }
        }
        .scrollIndicators(.never)
        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
        .coordinateSpace(.named(ToolbarEditorMetrics.scrollSpace))
        .frame(width: toolsRoom)
        .mask(fade)
        .onGeometryChange(for: CGRect.self) { $0.frame(in: .named(ToolbarEditorMetrics.space)) } action: { toolsWindow = $0 }
    }

    /// Solid over the tools, and clear at an end they can still be scrolled towards.
    private var fade: some View {
        let hasMoreBefore = tools.minX < -0.5, hasMoreAfter = tools.maxX > (toolsRoom ?? tools.width) + 0.5
        return HStack(spacing: 0) {
            LinearGradient(colors: [.clear, .black], startPoint: .leading, endPoint: .trailing)
                .frame(width: hasMoreBefore ? ToolbarEditorMetrics.fade : 0)
            Color.black
            LinearGradient(colors: [.black, .clear], startPoint: .leading, endPoint: .trailing)
                .frame(width: hasMoreAfter ? ToolbarEditorMetrics.fade : 0)
        }
        .animation(.easeOut(duration: 0.15), value: hasMoreBefore)
        .animation(.easeOut(duration: 0.15), value: hasMoreAfter)
    }

    /// A tool of the toolbar where it is drawn in it.
    private func shownSlot(_ item: FigmaToolbarItem) -> some View {
        slot(item) {
            ToolbarIslandItem(
                item: item,
                showsMenu: item.hasMenu && !withoutMenus.contains(item),
                isCurrent: item == .move,
                isHovered: isPointed(item),
                look: look
            )
        }
        .accessibilityValue("Shown")
        .accessibilityActions { shownActions(item) }
    }

    // MARK: - What it does not show

    /// The rest, as the buttons they would be, on the toolbar's own surface: the icons are in
    /// the colour Figma draws them on it.
    private var pool: some View {
        VStack(alignment: .leading, spacing: 14) {
            ForEach(hidden, id: \.kind) { group in
                VStack(alignment: .leading, spacing: 6) {
                    Text(group.kind.title)
                        .font(.caption)
                        .foregroundStyle(look.dimIcon)
                    ItemFlow(spacing: ToolbarIslandMetrics.gap) {
                        ForEach(group.items) { item in
                            slot(item) {
                                ToolbarIslandItem(
                                    item: item,
                                    showsMenu: item.hasMenu && !withoutMenus.contains(item),
                                    isHovered: isPointed(item),
                                    isLoose: true,
                                    withoutModes: withoutModes,
                                    look: look
                                )
                            }
                            .accessibilityValue("Hidden")
                            .accessibilityAction(named: "Show in Toolbar") { shown = shown.showing(item) }
                        }
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(ToolbarEditorMetrics.wellPadding)
        .background(look.bar, in: RoundedRectangle(cornerRadius: ToolbarEditorMetrics.wellRadius))
    }

    private func placeholder(_ text: String) -> some View {
        Text(text)
            .font(.subheadline)
            .foregroundStyle(.tertiary)
    }

    /// An item where it is drawn. The one being dragged leaves its place faint: that is where
    /// it lands.
    private func slot(_ item: FigmaToolbarItem, @ViewBuilder content: () -> some View) -> some View {
        content()
            .contentShape(Rectangle())
            .opacity(drag?.item == item ? 0.3 : 1)
            .onGeometryChange(for: CGRect.self) { $0.frame(in: .named(ToolbarEditorMetrics.space)) } action: { slots[item] = $0 }
            .accessibilityElement()
            .accessibilityLabel(item.title)
    }

    /// The item under a point. A narrow one is given some width to be found by, and a tool
    /// scrolled out of the toolbar is under nothing: it is drawn nowhere.
    private func item(at location: CGPoint) -> FigmaToolbarItem? {
        let scrolling = scrollingTools, isInTools = toolsWindow.contains(location)
        return slots.first { item, slot in
            guard isInTools || !scrolling.contains(item) else { return false }
            let short = Swift.max(0, ToolbarEditorMetrics.grip - slot.width)
            return slot.insetBy(dx: -short / 2, dy: 0).contains(location)
        }?.key
    }

    // MARK: - Pointing, clicking and dragging

    /// The item under the pointer. It is asked for where the pointer is, and not kept from when
    /// the pointer last moved: the toolbar's tools scroll under a pointer that is still, and
    /// the one that was under it is then somewhere else, or nowhere.
    private var hovered: FigmaToolbarItem? {
        pointer.flatMap(item(at:))
    }

    /// Figma's own label for the tool under the pointer, over it: over what shows of it, for a
    /// tool that is part scrolled out of the toolbar.
    private var tooltip: FloatingTooltip.Label? {
        guard drag == nil, asked == nil, let hovered, let slot = slots[hovered] else { return nil }
        let target = scrollingTools.contains(hovered) ? slot.intersection(toolsWindow) : slot
        return FloatingTooltip.Label(title: hovered.title, shortcut: hovered.shortcut, fill: look.tooltip, target: target)
    }

    /// An item of the toolbar is asked about its settings, which it may not have.
    private func clicked(at location: CGPoint) {
        guard let item = item(at: location), shown.contains(item) else { return }
        asked = item
    }

    /// Whether the pointer is over the item, with nothing in hand, or the item is the one
    /// being asked about: it keeps the fill for as long as its popover is up.
    private func isPointed(_ item: FigmaToolbarItem) -> Bool {
        asked == item || drag == nil && hovered == item
    }

    /// Whether the mode switcher shows this mode and no other.
    private func isOnlyMode(_ mode: FigmaToolbarMode) -> Bool {
        withoutModes.union([mode]).count == FigmaToolbarMode.allCases.count && !withoutModes.contains(mode)
    }

    /// The item in hand, over everything, under the pointer where it was taken hold of.
    @ViewBuilder
    private var lifted: some View {
        if let drag {
            ToolbarIslandItem(item: drag.item, isLoose: true, withoutModes: withoutModes, look: look)
                .padding(4)
                .background(look.bar, in: RoundedRectangle(cornerRadius: ToolbarIslandMetrics.tileRadius + 4))
                .compositingGroup()
                .shadow(color: .black.opacity(0.4), radius: 6, y: 3)
                .fixedSize()
                .scaleEffect(scale)
                .position(x: drag.location.x - drag.grip.width, y: drag.location.y - drag.grip.height)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
        }
    }

    private var dragging: some Gesture {
        DragGesture(minimumDistance: 4, coordinateSpace: .named(ToolbarEditorMetrics.space))
            .onChanged { value in
                if drag == nil {
                    guard let item = item(at: value.startLocation), let slot = slots[item] else { return }
                    asked = nil
                    drag = Drag(
                        item: item,
                        grip: CGSize(width: value.startLocation.x - slot.midX, height: value.startLocation.y - slot.midY),
                        location: value.location,
                        arrangement: shown
                    )
                }
                drag?.location = value.location
                if let drag { self.drag?.arrangement = arrangement(dragging: drag.item, to: value.location, from: drag.arrangement) }
            }
            .onEnded { _ in
                if let drag { shown = drag.arrangement }
                drag = nil
            }
    }

    /// Over the toolbar the item goes after the items whose middles the pointer has passed;
    /// away from it, it is not shown.
    private func arrangement(dragging item: FigmaToolbarItem, to location: CGPoint, from current: [FigmaToolbarItem]) -> [FigmaToolbarItem] {
        let others = current.filter { $0 != item }
        let reach = ToolbarEditorMetrics.reach
        guard toolbar.insetBy(dx: -reach, dy: -reach).contains(location) else { return others }
        return others.placing(item, at: others.count { (slots[$0]?.midX ?? .infinity) < location.x })
    }

    /// What dragging and clicking do, for those who do neither.
    @ViewBuilder
    private func shownActions(_ item: FigmaToolbarItem) -> some View {
        if let index = shown.firstIndex(of: item) {
            if shown.canMove(item, by: -1) {
                Button("Move Left") { shown = shown.placing(item, at: index - 1) }
            }
            if shown.canMove(item, by: 1) {
                Button("Move Right") { shown = shown.placing(item, at: index + 1) }
            }
        }
        if item.hasMenu {
            if withoutMenus.contains(item) {
                Button("Show Subtools") { withoutMenus.remove(item) }
            } else {
                Button("Hide Subtools") { withoutMenus.insert(item) }
            }
        }
        if item == .modes {
            ForEach(FigmaToolbarMode.allCases) { mode in
                if withoutModes.contains(mode) {
                    Button("Show \(mode.title)") { withoutModes.remove(mode) }
                } else if !isOnlyMode(mode) {
                    Button("Hide \(mode.title)") { withoutModes.insert(mode) }
                }
            }
        }
        Button("Hide") { shown = shown.filter { $0 != item } }
    }
}

/// Lays items out in rows, starting a new one where the next does not fit.
private struct ItemFlow: Layout {
    var spacing: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        let frames = frames(in: width, subviews: subviews)
        return CGSize(width: frames.map(\.maxX).max() ?? 0, height: frames.map(\.maxY).max() ?? 0)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for (subview, frame) in zip(subviews, frames(in: bounds.width, subviews: subviews)) {
            subview.place(at: CGPoint(x: bounds.minX + frame.minX, y: bounds.minY + frame.minY), proposal: .unspecified)
        }
    }

    private func frames(in width: CGFloat, subviews: Subviews) -> [CGRect] {
        var frames: [CGRect] = []
        var origin = CGPoint.zero
        var rowHeight: CGFloat = 0
        for subview in subviews {
            let size = subview.sizeThatFits(.unspecified)
            if origin.x > 0, origin.x + size.width > width {
                origin = CGPoint(x: 0, y: origin.y + rowHeight + spacing)
                rowHeight = 0
            }
            frames.append(CGRect(origin: origin, size: size))
            origin.x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }
        return frames
    }
}
