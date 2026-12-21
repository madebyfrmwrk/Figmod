import SwiftUI

/// The "Plugins" page: the plugins the app was built with, a card each, with a picture of what
/// the plugin does, who wrote it and a switch to turn it on. A plugin's options open in a
/// sheet from its card.
struct PluginsView: View {
    @EnvironmentObject private var settings: InterfaceSettings

    @State private var search = ""
    /// How many cards are across.
    @State private var columns = 3
    /// The plugin whose options are open.
    @State private var configuring: Plugin?

    /// What is searched for.
    private var sought: String { search.trimmingCharacters(in: .whitespaces) }

    /// The plugins the search leaves, by a plugin's name, what it does or who wrote it: all of
    /// them while nothing is searched for.
    private var shown: [Plugin] {
        guard !sought.isEmpty else { return Plugin.all }
        return Plugin.all.filter { plugin in
            ([plugin.name, plugin.description] + plugin.authors.map(\.name)).contains { $0.localizedCaseInsensitiveContains(sought) }
        }
    }

    var body: some View {
        PageLayout {
            PageSection {
                PageRow {
                    VStack(alignment: .leading, spacing: 12) {
                        RowTitle(
                            title: "Plugins",
                            subtitle: "Small additions to Figma, each written by someone who wanted it and read by us before it shipped. Turn on the ones you want."
                        )
                        TextField("Search", text: $search)
                            .textFieldStyle(.roundedBorder)
                    }
                }
            }

            if shown.isEmpty {
                Text("No plugin matches “\(search)”.")
                    .foregroundStyle(.secondary)
            } else {
                LazyVGrid(
                    columns: Array(repeating: GridItem(.flexible(), spacing: PluginMetrics.gap, alignment: .top), count: columns),
                    spacing: PluginMetrics.gap
                ) {
                    ForEach(shown) { plugin in
                        PluginCard(plugin: plugin, sought: sought, isOn: isEnabled(plugin)) { configuring = plugin }
                    }
                }
                // As many across as fit at a card's least width, and no more than the most:
                // from the grid's own width, which the count does not change.
                .onGeometryChange(for: Int.self) { geometry in
                    let fitting = Int((geometry.size.width + PluginMetrics.gap) / (PluginMetrics.cardWidth + PluginMetrics.gap))
                    return min(PluginMetrics.mostAcross, max(1, fitting))
                } action: { columns = $0 }
            }
        }
        .navigationTitle("Plugins")
        .sheet(item: $configuring) { plugin in
            PluginOptionsSheet(plugin: plugin)
        }
    }

    private func isEnabled(_ plugin: Plugin) -> Binding<Bool> {
        Binding {
            settings.plugins[plugin.id]?.isEnabled == true
        } set: { isEnabled in
            settings.plugins[plugin.id, default: PluginState()].isEnabled = isEnabled
        }
    }
}

/// A plugin's card: its picture over its name, what it does and who wrote it, with its switch
/// and, where it has options, the button that opens them.
private struct PluginCard: View {
    let plugin: Plugin
    /// What is being searched for, which is marked where the card's words have it.
    let sought: String
    @Binding var isOn: Bool
    let configure: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            picture
                .aspectRatio(16 / 9, contentMode: .fit)
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 8) {
                    HStack(spacing: 4) {
                        Text(plugin.name.marked(sought))
                            .font(.headline)
                            .lineLimit(1)
                        if plugin.isVerified {
                            Image(systemName: "checkmark.seal.fill")
                                .foregroundStyle(.blue)
                                .help("Made by Frmwrk")
                                .accessibilityLabel("Verified: made by Frmwrk")
                        }
                    }
                    Spacer(minLength: 0)
                    if !plugin.options.isEmpty {
                        Button(action: configure) {
                            Image(systemName: "gearshape")
                        }
                        .buttonStyle(.borderless)
                        .help("Options")
                        .accessibilityLabel("Options for \(plugin.name)")
                    }
                    Toggle(plugin.name, isOn: $isOn)
                        .labelsHidden()
                        .toggleStyle(.switch)
                        .controlSize(.mini) // the size a form gives its switches
                }
                // Two lines in every card, so that the cards of a row are one height. All of
                // a longer one is in its tooltip.
                Text(plugin.description.marked(sought))
                    .font(.rowSubtitle)
                    .foregroundStyle(.secondary)
                    .lineLimit(2, reservesSpace: true)
                    .help(plugin.description)
                HStack(spacing: 4) {
                    Text("By")
                        .foregroundStyle(.secondary)
                    ForEach(Array(plugin.authors.enumerated()), id: \.offset) { index, author in
                        if let profile = author.profile {
                            Link(destination: profile) {
                                Text((author.name + (index < plugin.authors.count - 1 ? "," : "")).marked(sought))
                            }
                        }
                    }
                }
                .font(.rowSubtitle)
            }
            .padding(PluginMetrics.cardPadding)
        }
        .background(.fill.quaternary)
        .clipShape(RoundedRectangle(cornerRadius: PluginMetrics.cardRadius))
    }

    /// The plugin's picture, or the page's own mark where it has none.
    @ViewBuilder
    private var picture: some View {
        if let preview = plugin.preview {
            Image(nsImage: preview)
                .resizable()
                .accessibilityHidden(true)
        } else {
            Rectangle()
                .fill(.fill.tertiary)
                .overlay {
                    Image(systemName: "puzzlepiece.extension.fill")
                        .font(.system(size: 28))
                        .foregroundStyle(.tertiary)
                }
                .accessibilityHidden(true)
        }
    }
}

/// The sheet a plugin's options are set in: what the plugin is, and a row for each option, a
/// switch or a menu of its choices. They can be set while the plugin is off, and are kept.
private struct PluginOptionsSheet: View {
    let plugin: Plugin

    @EnvironmentObject private var settings: InterfaceSettings
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: PluginMetrics.sheetMargin) {
            VStack(alignment: .leading, spacing: 6) {
                Text(plugin.name)
                    .font(.headline)
                Text(plugin.description)
                    .lineSpacing(2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            PageSection {
                let offered = plugin.options.filter(isOffered)
                ForEach(offered) { option in
                    if option.id != offered.first?.id {
                        Divider()
                    }
                    row(for: option)
                }
            }
            HStack {
                Spacer()
                Button("Done") { dismiss() }
                    .keyboardShortcut(.defaultAction)
            }
        }
        .padding(PluginMetrics.sheetMargin)
        .frame(width: PluginMetrics.sheetWidth)
        .onExitCommand { dismiss() }
    }

    @ViewBuilder
    private func row(for option: Plugin.Option) -> some View {
        switch option.kind {
        case .boolean(let standard):
            ToggleRow(title: option.title, subtitle: option.description, isOn: Binding {
                if case .boolean(let isOn) = value(of: option) { isOn } else { standard }
            } set: { isOn in
                settings.plugins[plugin.id, default: PluginState()].options[option.id] = .boolean(isOn)
            })
        case .select(let standard, let choices):
            PageRow {
                HStack(spacing: 12) {
                    RowTitle(title: option.title, subtitle: option.description)
                    Spacer(minLength: 0)
                    Picker(option.title, selection: Binding {
                        // A choice the plugin no longer offers is the one it starts with.
                        chosen(of: option, among: choices, standard: standard)
                    } set: { choice in
                        settings.plugins[plugin.id, default: PluginState()].options[option.id] = .string(choice)
                    }) {
                        ForEach(choices) { choice in
                            Text(choice.title).tag(choice.value)
                        }
                    }
                    .labelsHidden()
                    .fixedSize()
                }
            }
        case .text(let standard, let placeholder):
            PageRow {
                HStack(spacing: 12) {
                    RowTitle(title: option.title, subtitle: option.description)
                    Spacer(minLength: 0)
                    TextField(placeholder ?? "", text: Binding {
                        if case .string(let text) = value(of: option) { text } else { standard }
                    } set: { text in
                        settings.plugins[plugin.id, default: PluginState()].options[option.id] =
                            .string(String(text.prefix(Plugin.Option.textLimit)))
                    })
                    .textFieldStyle(.roundedBorder)
                    .multilineTextAlignment(.trailing)
                    .frame(width: 80)
                    .accessibilityLabel(option.title)
                }
            }
        }
    }

    /// What a choice is set to. One the plugin no longer offers is the one it starts with.
    private func chosen(of option: Plugin.Option, among choices: [Plugin.Option.Choice], standard: String) -> String {
        if case .string(let choice) = value(of: option), choices.contains(where: { $0.value == choice }) {
            choice
        } else {
            standard
        }
    }

    /// Whether an option is offered now: one with a condition, only while the choice it
    /// names is one of the condition's values.
    private func isOffered(_ option: Plugin.Option) -> Bool {
        guard let condition = option.condition,
              let other = plugin.options.first(where: { $0.id == condition.option }),
              case .select(let standard, let choices) = other.kind else { return true }
        return condition.values.contains(chosen(of: other, among: choices, standard: standard))
    }

    /// What the user set an option to, if they have.
    private func value(of option: Plugin.Option) -> PluginValue? {
        settings.plugins[plugin.id]?.options[option.id]
    }
}

private enum PluginMetrics {
    /// The narrowest a card is: the grid has as many across as fit at that. Two in a window
    /// of the default size and four in one as wide as a 1728-point display, whatever the
    /// sidebar's width: the owner's choice, after three and five (at 240) and two and three.
    static let cardWidth: CGFloat = 300
    /// The most across, however wide the window.
    static let mostAcross = 4
    static let gap: CGFloat = 12
    static let cardPadding: CGFloat = 12
    /// A section's plate has this radius.
    static let cardRadius: CGFloat = 12.5
    static let sheetMargin: CGFloat = 20
    static let sheetWidth: CGFloat = 470
}
