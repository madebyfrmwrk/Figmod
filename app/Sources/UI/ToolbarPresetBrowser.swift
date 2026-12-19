import SwiftUI

/// The sheet of ready-made toolbars: a card for each, with the toolbar drawn as Figma will draw
/// it under the user's theme. A card is chosen, and "Use Preset" puts its toolbar in place of
/// the user's own.
struct ToolbarPresetBrowser: View {
    let look: FigmaLook
    /// The preset the toolbar is now, when it is one of them.
    let current: ToolbarPreset.ID?
    let use: (ToolbarPreset) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var selection: ToolbarPreset.ID?
    /// The width of the widest toolbar, at Figma's size. A card is as wide as the sheet, which
    /// has room for it at that size; were one wider, all would be drawn at the one scale that
    /// fits it, so that a tool is the same size on every card.
    @State private var widest: CGFloat = 0

    var body: some View {
        VStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Toolbar Presets")
                    .font(.title2.weight(.semibold))
                Text("Toolbars made ready for a kind of work. Using one replaces your arrangement; your custom message is kept.")
                    .font(.callout)
                    .foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding([.horizontal, .top], PresetBrowserMetrics.margin)
            .padding(.bottom, PresetBrowserMetrics.gap)

            ScrollView {
                VStack(spacing: PresetBrowserMetrics.gap) {
                    ForEach(ToolbarPreset.all) { preset in
                        PresetCard(
                            preset: preset,
                            look: look,
                            scale: widest > 0 ? min(1, PresetBrowserMetrics.picture.width / widest) : 1,
                            isSelected: preset.id == selection,
                            isCurrent: preset.id == current,
                            measured: { widest = max(widest, $0) },
                            action: { selection = preset.id }
                        )
                    }
                }
                .padding(.horizontal, PresetBrowserMetrics.margin)
                .padding(.bottom, PresetBrowserMetrics.margin)
            }

            Divider()
            HStack {
                Spacer()
                Button("Cancel", role: .cancel) { dismiss() }
                    .keyboardShortcut(.cancelAction)
                Button("Use Preset") {
                    if let preset = ToolbarPreset.all.first(where: { $0.id == selection }) { use(preset) }
                    dismiss()
                }
                .keyboardShortcut(.defaultAction)
                .disabled(selection == nil || selection == current)
            }
            .padding(PresetBrowserMetrics.margin)
        }
        .frame(width: PresetBrowserMetrics.size.width, height: PresetBrowserMetrics.size.height)
        .onAppear { selection = current }
    }
}

private enum PresetBrowserMetrics {
    static let size = CGSize(width: 820, height: 640)
    static let margin: CGFloat = 20
    static let gap: CGFloat = 12
    static let cardPadding: CGFloat = 12
    static let cardRadius: CGFloat = 12
    static let ringWidth: CGFloat = 2
    /// The room a toolbar has on its card: the card's width less its padding and a margin
    /// round the toolbar, and the height of the canvas it is drawn on.
    static let picture = CGSize(width: size.width - 2 * margin - 2 * cardPadding - 24, height: 76)
    static let pictureRadius: CGFloat = 8
}

/// One preset: its toolbar on Figma's canvas, its name and what it is for. Ringed in the accent
/// colour when it is the chosen one, as a theme's thumbnail is.
private struct PresetCard: View {
    let preset: ToolbarPreset
    let look: FigmaLook
    let scale: CGFloat
    let isSelected: Bool
    let isCurrent: Bool
    let measured: (CGFloat) -> Void
    let action: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(preset.name)
                        .font(.headline)
                    if isCurrent {
                        Text("In use")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
                Text(preset.summary)
                    .font(.callout)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            FigmaLook.canvas
                .frame(height: PresetBrowserMetrics.picture.height)
                .clipShape(RoundedRectangle(cornerRadius: PresetBrowserMetrics.pictureRadius))
                .overlay {
                    ToolbarIslandPicture(
                        items: preset.toolbar,
                        withoutMenus: preset.withoutMenus,
                        withoutModes: preset.withoutModes,
                        look: look
                    )
                    .fixedSize()
                    .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { measured($0) }
                    .scaleEffect(scale)
                }
        }
        .padding(PresetBrowserMetrics.cardPadding)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.fill.quaternary, in: RoundedRectangle(cornerRadius: PresetBrowserMetrics.cardRadius))
        .overlay {
            if isSelected {
                RoundedRectangle(cornerRadius: PresetBrowserMetrics.cardRadius)
                    .strokeBorder(Color.accentColor, lineWidth: PresetBrowserMetrics.ringWidth)
            }
        }
        .contentShape(Rectangle())
        .onTapGesture(perform: action)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(preset.name)
        .accessibilityValue(isCurrent ? "In use. \(preset.summary)" : preset.summary)
        .accessibilityAddTraits(isSelected ? [.isButton, .isSelected] : .isButton)
        .accessibilityAction { action() }
    }
}
