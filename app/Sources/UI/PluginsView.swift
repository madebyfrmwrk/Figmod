import SwiftUI

/// The "Plugins" page: the plugins the app was built with, a card each, with a picture of what
/// the plugin does, who wrote it and a button to enable it. A plugin's options open in a
/// sheet from its card. A search and a filter by category leave some of them.
struct PluginsView: View {
    @EnvironmentObject private var settings: InterfaceSettings

    @State private var search = ""
    /// The category whose plugins are shown: every plugin with none.
    @State private var category: Plugin.Category?
    /// The plugin whose options are open.
    @State private var configuring: Plugin?

    /// What is searched for.
    private var sought: String { search.trimmingCharacters(in: .whitespaces) }

    /// The plugins the filter and the search leave: those of the category chosen, and of
    /// them those with what is searched for in their name, what they do or who wrote them.
    private var shown: [Plugin] {
        Plugin.all.filter { plugin in
            (category == nil || plugin.category == category) && (sought.isEmpty ||
                ([plugin.name, plugin.description] + plugin.authors.map(\.name)).contains { $0.localizedCaseInsensitiveContains(sought) })
        }
    }

    var body: some View {
        PageLayout {
            PageSection {
                PageRow {
                    VStack(alignment: .leading, spacing: 12) {
                        RowTitle(
                            title: "Plugins",
                            subtitle: "Small additions to Figma, each written by someone who wanted it and read by us before it shipped. Turn on the ones you want.",
                            count: Plugin.all.count
                        )
                        TextField("Search", text: $search)
                            .textFieldStyle(.roundedBorder)
                        CategoryFilter(selection: $category)
                    }
                }
            }

            if shown.isEmpty {
                Text(category.map { "No plugin under “\($0.title)” matches “\(search)”." } ?? "No plugin matches “\(search)”.")
                    .foregroundStyle(.secondary)
            } else {
                CardGrid(data: shown) { plugin in
                    PluginCard(plugin: plugin, sought: sought, isOn: isEnabled(plugin)) { configuring = plugin }
                }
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

/// The page's filter: every plugin, or those of one category, as a row of pills with the one
/// chosen lit. A row too long for the window scrolls sideways, and fades out towards the
/// pills there are more of, as the Toolbar page's tools do.
private struct CategoryFilter: View {
    @Binding var selection: Plugin.Category?

    /// Where the pills are in what scrolls them, and how wide that is.
    @State private var pills = CGRect.zero
    @State private var room: CGFloat = 0

    private static let space = "categories"
    /// How far the pills fade out towards an end that has more of them to scroll to.
    private static let fade: CGFloat = 32

    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 6) {
                pill("All", for: nil)
                ForEach(Plugin.Category.allCases) { category in
                    pill(category.title, for: category)
                }
            }
            .onGeometryChange(for: CGRect.self) { $0.frame(in: .named(Self.space)) } action: { pills = $0 }
        }
        .scrollIndicators(.never)
        .scrollBounceBehavior(.basedOnSize, axes: .horizontal)
        .coordinateSpace(.named(Self.space))
        .mask(fade)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { room = $0 }
    }

    /// Solid over the pills, and clear at an end they can still be scrolled towards.
    private var fade: some View {
        let hasMoreBefore = pills.minX < -0.5, hasMoreAfter = pills.maxX > room + 0.5
        return HStack(spacing: 0) {
            LinearGradient(colors: [.clear, .black], startPoint: .leading, endPoint: .trailing)
                .frame(width: hasMoreBefore ? Self.fade : 0)
            Color.black
            LinearGradient(colors: [.black, .clear], startPoint: .leading, endPoint: .trailing)
                .frame(width: hasMoreAfter ? Self.fade : 0)
        }
        .animation(.easeOut(duration: 0.15), value: hasMoreBefore)
        .animation(.easeOut(duration: 0.15), value: hasMoreAfter)
    }

    /// A pill. The one chosen, pressed again, is let go, and every plugin is shown.
    private func pill(_ title: String, for category: Plugin.Category?) -> some View {
        Button(title) { selection = selection == category ? nil : category }
            .buttonStyle(PillButtonStyle(isChosen: selection == category))
            .accessibilityAddTraits(selection == category ? .isSelected : [])
    }
}

/// A pill of the filter, as tall as the page's buttons and on their fill. The one chosen is
/// white with black words on a dark ground, as the mark of a new plugin is, and a dark gray
/// with white ones on a light one: black there the owner found too dark.
private struct PillButtonStyle: ButtonStyle {
    let isChosen: Bool

    @Environment(\.colorScheme) private var colorScheme

    func makeBody(configuration: Configuration) -> some View {
        let lit = colorScheme == .dark ? Color.white : Color(white: 0.2)
        configuration.label
            .padding(.horizontal, 12)
            .frame(height: FlatButtonMetrics.height)
            .foregroundStyle(isChosen ? AnyShapeStyle(colorScheme == .dark ? .black : .white) : AnyShapeStyle(.primary))
            .background(isChosen ? AnyShapeStyle(lit) : AnyShapeStyle(.fill.secondary), in: Capsule())
            .opacity(configuration.isPressed ? 0.7 : 1)
            .contentShape(Capsule())
    }
}

/// A plugin's card: its picture over its name, what it does and who wrote it, and under
/// them the button that enables it and, where it has options, the one that opens them.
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
                .overlay(alignment: .topTrailing) {
                    if plugin.isNew {
                        // A plugin's picture is dark in a light window too.
                        NewBadge(isLarge: true)
                            .environment(\.colorScheme, .dark)
                            .padding(8)
                    }
                }
            VStack(alignment: .leading, spacing: 8) {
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
                // The one a card is for while its plugin is off, and a plain one once it is on.
                HStack(spacing: 6) {
                    Button { isOn.toggle() } label: {
                        Text(isOn ? "Disable" : "Enable")
                            .frame(maxWidth: .infinity)
                    }
                    .glassButtonStyle(prominent: !isOn)
                    .accessibilityLabel("\(isOn ? "Disable" : "Enable") \(plugin.name)")
                    if !plugin.options.isEmpty {
                        Button(action: configure) {
                            Image(systemName: "gearshape")
                        }
                        .squareButtonStyle()
                        .help("Options")
                        .accessibilityLabel("Options for \(plugin.name)")
                    }
                }
            }
            .padding(CardGridMetrics.cardPadding)
        }
        .gridCard()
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
    static let sheetMargin: CGFloat = 20
    static let sheetWidth: CGFloat = 470
}
