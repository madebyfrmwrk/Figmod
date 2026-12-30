import Foundation

/// A toolbar made ready for a kind of work: the items it shows, the groups among them that go
/// without their menus and the modes its switcher goes without.
///
/// There are six, as a drawing app has about six workspaces: Figmod's own and one each for the
/// kinds of work Figma is most used for. Each is short enough to take in at a look.
struct ToolbarPreset: Identifiable {
    let name: String
    /// What it is for, in a line.
    let summary: String
    let toolbar: [FigmaToolbarItem]
    var withoutMenus: Set<FigmaToolbarItem> = []
    var withoutModes: Set<FigmaToolbarMode> = []

    var id: String { name }

    static let all: [ToolbarPreset] = [
        ToolbarPreset(
            name: "Figmod Signature",
            summary: "Figmod’s own: every boolean and Mask a click away, with notes, history and Present.",
            toolbar: [
                .move, .divider(1), .union, .subtract, .intersect, .exclude, .mask, .divider(2),
                .sticky, .versionHistory, .actions, .divider(3), .libraries, .variables, .divider(4), .present,
            ],
            withoutMenus: [.move],
            withoutModes: [.draw, .motion]
        ),
        ToolbarPreset(
            name: "Interface Design",
            summary: "Frames, shapes, pen and text, then auto layout and components to build screens with.",
            toolbar: [
                .move, .frame, .shape, .pen, .text, .divider(1), .autoLayout, .component, .frameSelection,
                .divider(2), .comment, .actions, .modes,
            ]
        ),
        ToolbarPreset(
            name: "Icons & Vectors",
            summary: "Pen and shapes beside every boolean, Flatten and Outline stroke, with outline and pixel views.",
            toolbar: [
                .move, .pen, .shape, .divider(1), .union, .subtract, .intersect, .exclude, .flatten, .outlineStroke,
                .divider(2), .outlines, .pixelPreview, .actions, .modes,
            ],
            withoutModes: [.motion, .dev]
        ),
        ToolbarPreset(
            name: "Design Systems",
            summary: "Components, auto layout, variables and libraries up front, with Find and version history.",
            toolbar: [
                .move, .frame, .text, .divider(1), .component, .autoLayout, .variables, .libraries, .divider(2),
                .find, .versionHistory, .actions, .modes,
            ],
            withoutModes: [.draw, .motion]
        ),
        ToolbarPreset(
            name: "Wireframing",
            summary: "Sections, boxes, lines and arrows as buttons of their own, and sticky notes for the thinking.",
            toolbar: [
                .move, .section, .frame, .shape, .ellipse, .line, .arrow, .text, .divider(1), .sticky, .comment,
                .divider(2), .actions,
            ],
            withoutMenus: [.frame, .shape, .text, .comment]
        ),
        ToolbarPreset(
            name: "Review & Handoff",
            summary: "Comment, annotate and measure, then export, present or step into Dev Mode.",
            toolbar: [
                .move, .hand, .divider(1), .comment, .annotation, .measurement, .showComments, .divider(2),
                .export, .versionHistory, .present, .modes,
            ],
            withoutMenus: [.move, .comment],
            withoutModes: [.draw, .motion]
        ),
    ]
}

extension InterfaceSettings {
    /// Whether the Toolbar page shows nothing but its defaults: the toolbar as Figma has it (its
    /// arrangement, every group with its menu and every mode), at the foot and clear of the
    /// edge, keeping clear of the rulers, with no message, and not hidden. What is kept out of
    /// sight for later does not count: whether it spans the edge, the message and its side.
    var isToolbarDefault: Bool {
        toolbar == FigmaToolbarItem.stock && toolbarWithoutMenus.isDisjoint(with: toolbar) && toolbarWithoutModes.isEmpty
            && toolbarPosition == .bottom && !isToolbarDocked && toolbarRespectsRulers && !showsToolbarMessage
            && !hidesToolbar
    }

    /// Everything the Toolbar page sets, back to what `init` takes for a file that has none.
    func resetToolbar() {
        toolbar = FigmaToolbarItem.stock
        toolbarWithoutMenus = []
        toolbarWithoutModes = []
        toolbarPosition = .bottom
        isToolbarDocked = false
        toolbarSpansEdge = true
        toolbarRespectsRulers = true
        showsToolbarMessage = false
        toolbarMessage = Self.defaultToolbarMessage
        toolbarMessageSide = nil
        hidesToolbar = false
    }

    func use(_ preset: ToolbarPreset) {
        toolbar = preset.toolbar
        toolbarWithoutMenus = preset.withoutMenus
        toolbarWithoutModes = preset.withoutModes
    }

    /// Whether the toolbar is the preset's, as Figma would show the two: a divider is a divider
    /// whatever its number, and a menu or a mode counts only on a toolbar that shows it.
    func isUsing(_ preset: ToolbarPreset) -> Bool {
        toolbar.withGapsNumbered == preset.toolbar.withGapsNumbered
            && toolbarWithoutMenus.intersection(toolbar) == preset.withoutMenus.intersection(preset.toolbar)
            && (!toolbar.contains(.modes) || toolbarWithoutModes == preset.withoutModes)
    }
}

private extension [FigmaToolbarItem] {
    /// With the dividers and the spaces numbered from one, in the order they come.
    var withGapsNumbered: [FigmaToolbarItem] {
        var dividers = 0, spacers = 0
        return map { item in
            switch item {
            case .divider:
                dividers += 1
                return .divider(dividers)
            case .spacer:
                spacers += 1
                return .spacer(spacers)
            default:
                return item
            }
        }
    }
}
