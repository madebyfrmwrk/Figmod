import SwiftUI

/// Sizes measured from the picker these are modelled on: "Appearance" in System Settings.
enum ThumbnailPickerMetrics {
    static let thumbnail = CGSize(width: 67, height: 44)
    static let thumbnailRadius: CGFloat = 3.5
    /// The selection ring stands half a point clear of the thumbnail.
    static let ringWidth: CGFloat = 3
    static let ringInset: CGFloat = 3.5
    static let optionGap: CGFloat = 8
    static let labelGap: CGFloat = 1
    static let titleGap: CGFloat = 12
    static let stackedGap: CGFloat = 8

    /// An option without its label: the thumbnail and the room its ring takes.
    static let optionSize = CGSize(width: thumbnail.width + 2 * ringInset, height: thumbnail.height + 2 * ringInset)
}

/// A choice of one among a few, each a thumbnail with its name underneath, in one row or more.
/// The selected one is ringed in the accent colour.
struct ThumbnailPicker<Option: Hashable & Identifiable, Thumbnail: View>: View {
    /// What VoiceOver calls the choice.
    let name: String
    let options: [Option]
    let selection: Option
    let rows: Int
    let title: (Option) -> String
    let help: (Option) -> String
    /// Whether an arrow key may choose the option.
    var isChosenByArrow: (Option) -> Bool = { _ in true }
    let choose: (Option) -> Void
    @ViewBuilder let thumbnail: (Option) -> Thumbnail
    @Environment(\.layoutDirection) private var layoutDirection

    var body: some View {
        VStack(alignment: .leading, spacing: ThumbnailPickerMetrics.optionGap) {
            ForEach(0..<rows, id: \.self) { row in
                HStack(alignment: .top, spacing: ThumbnailPickerMetrics.optionGap) {
                    ForEach(options.dropFirst(row * columns).prefix(columns)) { option in
                        ThumbnailOption(title: title(option), help: help(option), isSelected: option == selection) {
                            choose(option)
                        } thumbnail: {
                            thumbnail(option)
                        }
                    }
                }
            }
        }
        // One focus stop for all the options, and only with Keyboard Navigation on, as for
        // the system's own controls. The focus ring is the system's, drawn round the selected
        // one.
        .focusable(interactions: .activate)
        .contentShape(.focusEffect, SelectedOptionShape(index: selectedIndex, columns: columns, rows: rows))
        .onMoveCommand(perform: move)
        // To VoiceOver this is the stock single-choice control: a radio group. Choosing in it
        // is a click on the option.
        .accessibilityRepresentation {
            Picker(name, selection: Binding(get: { selection }, set: { choose($0) })) {
                ForEach(options) { option in
                    Text(title(option)).tag(option)
                }
            }
            .pickerStyle(.radioGroup)
        }
    }

    private var columns: Int {
        (options.count + rows - 1) / rows
    }

    private var selectedIndex: Int {
        options.firstIndex(of: selection) ?? 0
    }

    private func move(_ direction: MoveCommandDirection) {
        let towardsEnd: Bool
        switch direction {
        case .left: towardsEnd = layoutDirection == .rightToLeft
        case .right: towardsEnd = layoutDirection == .leftToRight
        case .up: towardsEnd = false
        case .down: towardsEnd = true
        @unknown default: return
        }
        // Stops at either end, as a segmented control does.
        let option = options[min(max(selectedIndex + (towardsEnd ? 1 : -1), 0), options.count - 1)]
        guard option != selection, isChosenByArrow(option) else { return }
        choose(option)
    }
}

/// One option: its thumbnail, ringed in the accent colour when it is the selected one, and its
/// name underneath, which the selected one has in bold.
private struct ThumbnailOption<Thumbnail: View>: View {
    let title: String
    let help: String
    let isSelected: Bool
    let action: () -> Void
    @ViewBuilder let thumbnail: Thumbnail
    @Environment(\.displayScale) private var displayScale

    var body: some View {
        VStack(spacing: ThumbnailPickerMetrics.labelGap) {
            thumbnail
                .frame(width: ThumbnailPickerMetrics.thumbnail.width, height: ThumbnailPickerMetrics.thumbnail.height)
                .clipShape(thumbnailShape)
                // Not on the system's thumbnails, which are bright pictures. A Figma page is as
                // dark as the plate behind the thumbnail, and then the thumbnail has no edge.
                .overlay(thumbnailShape.strokeBorder(.separator, lineWidth: 1 / displayScale))
                .padding(ThumbnailPickerMetrics.ringInset)
                .overlay {
                    if isSelected {
                        RoundedRectangle(cornerRadius: ThumbnailPickerMetrics.thumbnailRadius + ThumbnailPickerMetrics.ringInset)
                            .strokeBorder(Color.accentColor, lineWidth: ThumbnailPickerMetrics.ringWidth)
                    }
                }
            Text(title)
                .font(.subheadline)
                .fontWeight(isSelected ? .bold : .regular)
                .foregroundStyle(isSelected ? .primary : .secondary)
        }
        .contentShape(Rectangle())
        .onTapGesture(perform: action)
        .help(help)
    }

    private var thumbnailShape: RoundedRectangle {
        RoundedRectangle(cornerRadius: ThumbnailPickerMetrics.thumbnailRadius)
    }
}

/// The selected option's ring within the rows of options, for the focus ring.
private struct SelectedOptionShape: Shape {
    let index: Int
    let columns: Int
    let rows: Int

    func path(in rect: CGRect) -> Path {
        let size = ThumbnailPickerMetrics.optionSize
        let option = CGRect(
            x: rect.minX + CGFloat(index % columns) * (size.width + ThumbnailPickerMetrics.optionGap),
            // The rows are equally tall, names included, and a gap apart.
            y: rect.minY + CGFloat(index / columns) * (rect.height + ThumbnailPickerMetrics.optionGap) / CGFloat(rows),
            width: size.width,
            height: size.height
        )
        return Path(roundedRect: option, cornerRadius: ThumbnailPickerMetrics.thumbnailRadius + ThumbnailPickerMetrics.ringInset)
    }
}
