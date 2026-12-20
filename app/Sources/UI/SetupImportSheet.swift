import SwiftUI

/// The sheet a setup is taken in: a switch for each section the file has, with what it holds,
/// and nothing changed until Import is pressed. It is laid out as a plugin's options are.
struct SetupImportSheet: View {
    let setup: Setup

    @EnvironmentObject private var exchange: SetupExchange
    @Environment(\.dismiss) private var dismiss
    /// The sections to take: all the file has, to begin with.
    @State private var chosen: Set<SetupSection>

    init(setup: Setup) {
        self.setup = setup
        _chosen = State(initialValue: Set(setup.sections))
    }

    var body: some View {
        // The settings as the whole of the setup would have them, read as the file is read, so
        // that what is said of a section is what taking it gives.
        let all = Set(setup.sections), taken = exchange.settings(taking: all, of: setup)
        VStack(alignment: .leading, spacing: SetupSheetMetrics.margin) {
            VStack(alignment: .leading, spacing: 6) {
                Text("Import “\(setup.name)”")
                    .font(.headline)
                Text("Choose what to take from this setup. It replaces those settings of yours, and the rest stay as they are.")
                    .lineSpacing(2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            PageSection(footer: note) {
                ToggleRow(title: "Select all", isOn: $chosen.isAll(of: setup.sections))
                ForEach(setup.sections) { section in
                    Divider()
                    ToggleRow(title: section.title, subtitle: says(section, in: taken), isOn: isChosen(section))
                }
            }
            HStack {
                Spacer()
                Button("Cancel") { dismiss() }
                    .keyboardShortcut(.cancelAction)
                Button("Import") {
                    exchange.take(chosen, of: setup)
                    dismiss()
                }
                .keyboardShortcut(.defaultAction)
                .disabled(chosen.isEmpty)
            }
        }
        .padding(SetupSheetMetrics.margin)
        .frame(width: SetupSheetMetrics.width)
    }

    /// What the setup has for a section, and that it is what the user has already where it is.
    private func says(_ section: SetupSection, in taken: InterfaceSettings) -> String {
        let key = UserSettings.tabNumbersSkipHomeKey
        let skipsHome = setup.preferences[key] ?? exchange.preference(key)
        let summary = section.summary(of: taken, tabNumbersSkipHome: skipsHome)
        let isSame = section.isSame(in: taken.stored, and: exchange.stored)
            && section.preferences.allSatisfy { setup.preferences[$0] == nil || setup.preferences[$0] == exchange.preference($0) }
        return isSame ? "\(summary). Same as yours." : summary
    }

    /// What of the file is not taken, where there is any.
    private var note: String? {
        let plugins = setup.unknownPlugins.count
        let notes = [
            plugins == 0 ? nil : plugins == 1 ? "It names a plugin this Figmod does not have, which is left out." : "It names \(plugins) plugins this Figmod does not have, which are left out.",
            setup.hasUnknown ? "It was made with a newer Figmod, and has settings this one does not know." : nil,
        ].compactMap(\.self)
        return notes.isEmpty ? nil : notes.joined(separator: " ")
    }

    private func isChosen(_ section: SetupSection) -> Binding<Bool> {
        Binding {
            chosen.contains(section)
        } set: { isOn in
            if isOn { chosen.insert(section) } else { chosen.remove(section) }
        }
    }
}
