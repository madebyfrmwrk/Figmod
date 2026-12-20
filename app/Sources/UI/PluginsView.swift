import SwiftUI

/// The "Plugins" page: what the plugins the app was built with are, who wrote each, and a
/// switch to turn each on. A plugin that is on shows its options under it.
struct PluginsView: View {
    @EnvironmentObject private var settings: InterfaceSettings

    var body: some View {
        PageLayout {
            ForEach(Plugin.all) { plugin in
                PageSection {
                    PluginRow(plugin: plugin, isOn: isEnabled(plugin))
                    if isEnabled(plugin).wrappedValue {
                        ForEach(plugin.options) { option in
                            Divider()
                            row(for: option, of: plugin)
                        }
                    }
                }
            }
        }
        .navigationTitle("Plugins")
    }

    private func isEnabled(_ plugin: Plugin) -> Binding<Bool> {
        Binding {
            settings.plugins[plugin.id]?.isEnabled == true
        } set: { isEnabled in
            settings.plugins[plugin.id, default: PluginState()].isEnabled = isEnabled
        }
    }

    /// An option's row: a switch, or a menu of its choices.
    @ViewBuilder
    private func row(for option: Plugin.Option, of plugin: Plugin) -> some View {
        switch option.kind {
        case .boolean(let standard):
            ToggleRow(title: option.title, subtitle: option.description, isOn: Binding {
                if case .boolean(let isOn) = value(of: option, in: plugin) { isOn } else { standard }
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
                        if case .choice(let choice) = value(of: option, in: plugin), choices.contains(where: { $0.value == choice }) {
                            choice
                        } else {
                            standard
                        }
                    } set: { choice in
                        settings.plugins[plugin.id, default: PluginState()].options[option.id] = .choice(choice)
                    }) {
                        ForEach(choices) { choice in
                            Text(choice.title).tag(choice.value)
                        }
                    }
                    .labelsHidden()
                    .fixedSize()
                }
            }
        }
    }

    /// What the user set an option to, if they have.
    private func value(of option: Plugin.Option, in plugin: Plugin) -> PluginValue? {
        settings.plugins[plugin.id]?.options[option.id]
    }
}

/// A plugin's own row: its name over what it does and who wrote it, and its switch.
private struct PluginRow: View {
    let plugin: Plugin
    @Binding var isOn: Bool

    var body: some View {
        PageRow {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    RowTitle(title: plugin.name, subtitle: plugin.description)
                    HStack(spacing: 4) {
                        Text("By")
                            .foregroundStyle(.secondary)
                        ForEach(Array(plugin.authors.enumerated()), id: \.offset) { index, author in
                            if let profile = author.profile {
                                Link(author.name + (index < plugin.authors.count - 1 ? "," : ""), destination: profile)
                            }
                        }
                    }
                    .font(.rowSubtitle)
                }
                Spacer(minLength: 0)
                Toggle(plugin.name, isOn: $isOn)
                    .labelsHidden()
                    .toggleStyle(.switch)
                    .controlSize(.mini) // the size a form gives its switches
            }
        }
    }
}
