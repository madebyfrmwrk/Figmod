import SwiftUI

/// A page of the main window: sections of rows, stacked in a scroll view and as wide as the
/// window allows.
///
/// This is the look of a grouped `Form`, laid out by hand for one reason. A grouped form caps
/// its width (at 704pt on macOS 27) and centres itself in a wider window, with no way to opt
/// out, and the user wants the pages to fill the window. The sizes here are measured from the
/// system's form and the fills are the system's own, so at a width the form does not cap, the
/// two draw alike.
struct PageLayout<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            SectionStack {
                content
            }
            .padding(PageMetrics.margin)
        }
    }
}

/// A plate of rows, with an optional title above it and a note as its last row: on the plate,
/// since the owner did not want words adrift under one. Rows are separated by a `Divider`
/// placed between them. A head, where it has one, is the plate's own top: from edge
/// to edge of it, over the rows.
struct PageSection<Head: View, Rows: View>: View {
    private let title: String?
    private let footer: String?
    /// The plate's fill, where it is not the plain one: red for what cannot be taken lightly,
    /// as the reload notice's is amber.
    private let tint: Color?
    private let head: Head
    private let rows: Rows

    init(_ title: String? = nil, footer: String? = nil, tint: Color? = nil, @ViewBuilder head: () -> Head, @ViewBuilder rows: () -> Rows) {
        self.title = title
        self.footer = footer
        self.tint = tint
        self.head = head()
        self.rows = rows()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: PageMetrics.gap) {
            if let title {
                Text(title)
                    .fontWeight(.semibold)
                    .padding(.horizontal, PageMetrics.rowInset)
            }
            VStack(spacing: 0) {
                head
                VStack(spacing: 0) {
                    rows
                    if let footer {
                        Divider()
                        PageRow {
                            Text(footer)
                                .font(.rowSubtitle)
                                .lineSpacing(2)
                                .foregroundStyle(.secondary)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
                .padding(.horizontal, PageMetrics.rowInset)
            }
            .background(tint.map { AnyShapeStyle($0) } ?? AnyShapeStyle(.fill.quaternary))
            .clipShape(RoundedRectangle(cornerRadius: PageMetrics.plateRadius))
        }
        .layoutValue(key: GapAbove.self, value: title == nil ? PageMetrics.gap : PageMetrics.gapAboveTitle)
    }
}

extension PageSection where Head == EmptyView {
    init(_ title: String? = nil, footer: String? = nil, tint: Color? = nil, @ViewBuilder rows: () -> Rows) {
        self.init(title, footer: footer, tint: tint, head: { EmptyView() }, rows: rows)
    }
}

/// A row of a section, for content that lays itself out.
struct PageRow<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        content
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, PageMetrics.rowPadding)
    }
}

/// A row with a title at the leading edge and a value or control at the trailing one.
struct LabeledRow<Value: View>: View {
    private let title: String
    private let value: Value

    init(_ title: String, @ViewBuilder value: () -> Value) {
        self.title = title
        self.value = value()
    }

    var body: some View {
        PageRow {
            HStack(alignment: .firstTextBaseline, spacing: PageMetrics.rowSpacing) {
                Text(title)
                Spacer(minLength: 0)
                value
            }
        }
    }
}

/// A row's title over the line that explains it.
struct RowTitle: View {
    let title: String
    var subtitle: String?
    /// How many of what the title names there are, shown after it.
    var count: Int?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title)
                // After the word and taking no room, so the title is as tall with it as
                // without.
                .overlay(alignment: .trailing) {
                    if let count {
                        Color.clear
                            .frame(width: 0, height: 0)
                            .overlay(alignment: .leading) {
                                CountBadge(count: count)
                                    .fixedSize()
                                    .padding(.leading, 6)
                            }
                    }
                }
            if let subtitle {
                RowSubtitle(title: title, text: subtitle)
            }
        }
    }
}

/// The line that explains a row, two lines of it at most. Where that is not all of it, the
/// second line ends early in an ellipsis and "Learn more", which opens the whole in a sheet.
///
/// Whether it is all of it is told by its height against the height it would have with every
/// line, at the same width: the button is laid over the text and takes no room from it, so
/// showing it cannot change the answer.
private struct RowSubtitle: View {
    /// The row's, which heads the sheet.
    let title: String
    let text: String

    @State private var shownHeight: CGFloat = 0
    @State private var fullHeight: CGFloat = 0
    @State private var buttonSize = CGSize.zero
    @State private var isReading = false

    private var isCut: Bool { fullHeight > shownHeight }

    var body: some View {
        line
            .lineLimit(RowSubtitleMetrics.lines)
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { shownHeight = $0 }
            .background {
                line
                    .fixedSize(horizontal: false, vertical: true)
                    .hidden()
                    .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { fullHeight = $0 }
            }
            .mask {
                // All of it, but for the end of the last line where the button is.
                VStack(spacing: 0) {
                    Rectangle()
                    if isCut {
                        HStack(spacing: 0) {
                            Rectangle()
                            LinearGradient(colors: [.black, .clear], startPoint: .leading, endPoint: .trailing)
                                .frame(width: RowSubtitleMetrics.fade)
                            Color.clear
                                .frame(width: buttonSize.width)
                        }
                        .frame(height: buttonSize.height)
                    }
                }
            }
            .overlay(alignment: .bottomTrailing) {
                if isCut {
                    Button { isReading = true } label: {
                        // The ellipsis is the text's, and the words are the button's.
                        (Text("… ").foregroundStyle(.secondary) + Text("Learn more").foregroundStyle(.primary))
                            .font(.rowSubtitle)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Learn more")
                    .onGeometryChange(for: CGSize.self) { $0.size } action: { buttonSize = $0 }
                }
            }
            .sheet(isPresented: $isReading) {
                RowExplanation(title: title, text: text)
            }
    }

    private var line: some View {
        Text(text)
            .font(.rowSubtitle)
            .lineSpacing(2)
            .foregroundStyle(.secondary)
    }
}

private enum RowSubtitleMetrics {
    static let lines = 2
    /// The length of text that fades out before the ellipsis, so that no letter is cut through.
    static let fade: CGFloat = 8
}

/// A row's explanation in full, in a sheet.
private struct RowExplanation: View {
    let title: String
    let text: String

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: RowExplanationMetrics.margin) {
            VStack(alignment: .leading, spacing: 6) {
                Text(title)
                    .font(.headline)
                Text(text)
                    .lineSpacing(2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            HStack {
                Spacer()
                Button("Done") { dismiss() }
                    .keyboardShortcut(.defaultAction)
            }
        }
        .padding(RowExplanationMetrics.margin)
        .frame(width: RowExplanationMetrics.width)
        .onExitCommand { dismiss() }
    }
}

private enum RowExplanationMetrics {
    static let width: CGFloat = 420
    static let margin: CGFloat = 20
}

/// A `RowTitle` beside a control that keeps its width, a picker or a pair of buttons: it takes
/// the room that is left and wraps in it. `ViewThatFits` asks for this much before it puts the
/// title above instead.
extension RowTitle {
    func besideControl() -> some View {
        frame(minWidth: 180, idealWidth: 180, maxWidth: .infinity, alignment: .leading)
    }
}

/// A row with a switch, centred on the row however many lines its label takes.
struct ToggleRow: View {
    let title: String
    var subtitle: String?
    @Binding var isOn: Bool

    var body: some View {
        PageRow {
            HStack(spacing: PageMetrics.rowSpacing) {
                RowTitle(title: title, subtitle: subtitle)
                Spacer(minLength: 0)
                Toggle(title, isOn: $isOn)
                    .labelsHidden()
                    .toggleStyle(.switch)
                    .controlSize(.mini) // the size a form gives its switches
            }
        }
    }
}

/// A titled part of a page with no plate under it: what is in it stands on the page itself,
/// its edges where a plate's rows have theirs.
struct PlainSection<Content: View>: View {
    private let title: String
    private let content: Content

    init(_ title: String, @ViewBuilder content: () -> Content) {
        self.title = title
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: PageMetrics.gap) {
            Text(title)
                .fontWeight(.semibold)
            content
        }
        .padding(.horizontal, PageMetrics.rowInset)
        .layoutValue(key: GapAbove.self, value: PageMetrics.gapAboveTitle)
    }
}

/// A plate of its own that offers to reload Figma, there while a colour of the canvas's has
/// changed since its files loaded and Figma is running with Figmod. The colour is in Figma
/// already; this is for the few things its engine draws in the colour it first had.
///
/// A warning, and drawn as one the owner chose from several: a flat plate of amber, and before
/// the words the warning sign in white on a rounded square of the system's orange. The button
/// is the system's own.
struct ReloadNotice: View {
    @EnvironmentObject private var settings: InterfaceSettings
    @EnvironmentObject private var controller: FigmodController

    var body: some View {
        if settings.needsReload, !controller.moddedFigmas.isEmpty {
            HStack(spacing: PageMetrics.rowSpacing) {
                NoticeTile(color: .orange)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Reload Figma for the new color to take full effect")
                    Text("Reloading clears the open files’ undo history and interrupts anything running in them.")
                        .font(.rowSubtitle)
                        .foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
                Button("Reload") { settings.reloadFigma() }
            }
            .padding(PageMetrics.rowInset)
            .background(.orange.opacity(0.14), in: RoundedRectangle(cornerRadius: PageMetrics.plateRadius))
        }
    }
}

/// The warning sign in white on a rounded square of a notice's colour, which begins its row:
/// amber where Figma is to be reloaded, red where the settings are to be reset.
struct NoticeTile: View {
    let color: Color

    private static let size: CGFloat = 28
    private static let radius: CGFloat = 7
    private static let glyph: CGFloat = 15

    var body: some View {
        Image(systemName: "exclamationmark.triangle.fill")
            .resizable()
            .scaledToFit()
            .frame(width: Self.glyph, height: Self.glyph)
            .foregroundStyle(.white)
            .frame(width: Self.size, height: Self.size)
            .background(color, in: RoundedRectangle(cornerRadius: Self.radius, style: .continuous))
            .accessibilityHidden(true)
    }
}

/// A row with a title and, filling the rest of it, a text field set against the trailing edge.
struct FieldRow: View {
    let title: String
    @Binding var text: String

    var body: some View {
        PageRow {
            HStack(alignment: .firstTextBaseline, spacing: PageMetrics.rowSpacing) {
                Text(title)
                    .layoutPriority(1)
                // An empty prompt, not none: a field with a hidden label and no prompt shows
                // the label in the prompt's place.
                TextField(title, text: $text, prompt: Text(""))
                    .labelsHidden()
                    .textFieldStyle(.plain)
                    .multilineTextAlignment(.trailing)
            }
        }
    }
}

extension VerticalAlignment {
    /// The middle of a slider that has labels under it. What is beside it in a row is level
    /// with the slider, and not with the slider and its labels together.
    private enum SliderCentre: AlignmentID {
        static func defaultValue(in dimensions: ViewDimensions) -> CGFloat {
            dimensions[VerticalAlignment.center]
        }
    }

    static let sliderCentre = VerticalAlignment(SliderCentre.self)
}

extension Font {
    /// A row's subtitle and a section's note: half a point over the system's small text, which
    /// the user finds a little small to read.
    static let rowSubtitle = Font.system(size: NSFont.smallSystemFontSize + 0.5)
}

/// The sizes of a grouped form, measured on macOS 27.
private enum PageMetrics {
    /// Between the page's edge and its sections.
    static let margin: CGFloat = 20
    /// Between two sections, and between a plate and its title or note.
    static let gap: CGFloat = 10
    /// Above a section that has a title.
    static let gapAboveTitle: CGFloat = 30
    /// Between a plate's edge and its rows, on either side.
    static let rowInset: CGFloat = 10
    /// Above and below a row's content.
    static let rowPadding: CGFloat = 10
    /// The least space between a row's title and its value.
    static let rowSpacing: CGFloat = 12
    static let plateRadius: CGFloat = 12.5
}

/// The gap a section asks for above itself.
private struct GapAbove: LayoutValueKey {
    static let defaultValue = PageMetrics.gap
}

/// Stacks a page's sections top to bottom at full width. Each section states the gap it wants
/// above it, because a grouped form sets a titled section further from its neighbour than an
/// untitled one. The first section gets no gap.
private struct SectionStack: Layout {
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.replacingUnspecifiedDimensions().width
        var height: CGFloat = 0
        for (index, subview) in subviews.enumerated() {
            if index > 0 { height += subview[GapAbove.self] }
            height += subview.sizeThatFits(ProposedViewSize(width: width, height: nil)).height
        }
        return CGSize(width: width, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for (index, subview) in subviews.enumerated() {
            if index > 0 { y += subview[GapAbove.self] }
            let height = subview.sizeThatFits(ProposedViewSize(width: bounds.width, height: nil)).height
            subview.place(
                at: CGPoint(x: bounds.minX, y: y),
                proposal: ProposedViewSize(width: bounds.width, height: height)
            )
            y += height
        }
    }
}
