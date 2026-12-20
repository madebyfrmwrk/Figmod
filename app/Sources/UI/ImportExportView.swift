import SwiftUI

/// The "Import & Export" page: the settings out to a `.figmod` file, a setup, and in from one.
/// A card for each. The export's is one row: what is to go in the file is its second line,
/// and beside the button that exports is one to a sheet that changes it.
struct ImportExportView: View {
    @EnvironmentObject private var exchange: SetupExchange
    /// The sections an exported setup is to have: all of them, to begin with.
    @State private var chosen = Set(SetupSection.allCases)
    @State private var isChoosing = false

    var body: some View {
        PageLayout {
            PageSection("Import") {
                PageRow {
                    HStack(spacing: 12) {
                        RowTitle(
                            title: "Import a setup",
                            subtitle: "Open a .figmod file, or double-click one in Finder. You choose which parts to take, and the rest of your settings stay as they are."
                        )
                        Spacer(minLength: 0)
                        Button("Choose File…") { exchange.choose() }
                            .glassButtonStyle(prominent: true)
                    }
                }
                if let kept = exchange.kept {
                    Divider()
                    PageRow {
                        HStack(spacing: 12) {
                            RowTitle(
                                title: "Your settings before the last import",
                                subtitle: "Kept \(kept.formatted(date: .abbreviated, time: .shortened)). Restoring them undoes the import, and what you changed after it."
                            )
                            Spacer(minLength: 0)
                            Button("Restore") { exchange.restore() }
                                .glassButtonStyle()
                        }
                    }
                }
            }

            PageSection("Export", footer: "A setup is a file that ends in .figmod. Send it to someone, or open it on another Mac.") {
                PageRow {
                    HStack(spacing: 12) {
                        RowTitle(title: "Export your setup", subtitle: included)
                        Spacer(minLength: 0)
                        Button("Modify Selection…") { isChoosing = true }
                            .glassButtonStyle()
                        Button("Export…") { exchange.export(chosen) }
                            .glassButtonStyle(prominent: true)
                            .disabled(chosen.isEmpty)
                    }
                }
            }
        }
        .navigationTitle("Import & Export")
        .sheet(isPresented: $isChoosing) {
            SetupSelectionSheet(chosen: $chosen)
        }
    }

    /// How many of the sections are chosen, and which, in the order the sidebar has them.
    private var included: String {
        let all = SetupSection.allCases
        if chosen.isEmpty { return "No settings selected" }
        if chosen.count == all.count { return "All \(all.count) settings" }
        return "\(chosen.count) of \(all.count) settings: " + all.filter(chosen.contains).map(\.title).joined(separator: ", ")
    }
}

/// The sheet that says what an exported setup is to have: a switch for each section, each
/// with what it holds now, under one for all of them. Set out as the sheet a setup is taken
/// in is.
private struct SetupSelectionSheet: View {
    @Binding var chosen: Set<SetupSection>

    @EnvironmentObject private var settings: InterfaceSettings
    @Environment(\.dismiss) private var dismiss
    @AppStorage(UserSettings.tabNumbersSkipHomeKey) private var tabNumbersSkipHome = false

    var body: some View {
        VStack(alignment: .leading, spacing: SetupSheetMetrics.margin) {
            VStack(alignment: .leading, spacing: 6) {
                Text("Settings to Export")
                    .font(.headline)
                Text("Choose what goes in the file.")
            }
            PageSection {
                ToggleRow(title: "Select all", isOn: $chosen.isAll(of: SetupSection.allCases))
                ForEach(SetupSection.allCases) { section in
                    Divider()
                    ToggleRow(
                        title: section.title,
                        subtitle: section.summary(of: settings, tabNumbersSkipHome: tabNumbersSkipHome),
                        isOn: Binding {
                            chosen.contains(section)
                        } set: { isOn in
                            if isOn { chosen.insert(section) } else { chosen.remove(section) }
                        }
                    )
                }
            }
            HStack {
                Spacer()
                Button("Done") { dismiss() }
                    .keyboardShortcut(.defaultAction)
            }
        }
        .padding(SetupSheetMetrics.margin)
        .frame(width: SetupSheetMetrics.width)
        .onExitCommand { dismiss() }
    }
}

extension Binding where Value == Set<SetupSection> {
    /// One switch for a list of them: on while every section of the list is chosen, and it
    /// chooses them all, or none.
    func isAll(of sections: [SetupSection]) -> Binding<Bool> {
        Binding<Bool> {
            wrappedValue.isSuperset(of: sections)
        } set: { isOn in
            wrappedValue = isOn ? Set(sections) : []
        }
    }
}

/// The two sheets of a setup, which are one size.
enum SetupSheetMetrics {
    static let margin: CGFloat = 20
    static let width: CGFloat = 470
}

extension SetupSection {
    /// What the section holds, in a few words: of the settings as they are, or as a setup
    /// would have them.
    @MainActor
    func summary(of settings: InterfaceSettings, tabNumbersSkipHome: Bool) -> String {
        let parts: [String?]
        switch self {
        case .appearance:
            parts = [
                settings.theme == .custom ? settings.themeColor.map { "Custom theme \($0.uppercased())" } : "\(settings.theme.title) theme",
                settings.accent.map { "accent \($0.uppercased())" },
            ]
        case .toolbar:
            guard !settings.isToolbarDefault else { return "Figma’s own" }
            let count = settings.toolbar.count { !$0.isDivider && !$0.isSpacer }
            parts = [
                count == 1 ? "1 item" : "\(count) items",
                settings.toolbarPosition == .bottom ? nil : "at the \(settings.toolbarPosition.rawValue)",
                settings.isToolbarDocked ? "docked" : nil,
                settings.showsToolbarMessage ? "with a message" : nil,
            ]
        case .ai:
            let hidden = settings.hidesAI ? FigmaAIFeature.allCases.count : settings.hiddenAIFeatures.count
            return hidden == 0 ? "All shown" : hidden == FigmaAIFeature.allCases.count ? "All hidden" : "\(hidden) hidden"
        case .accessibility:
            parts = [settings.textSize.map { "Text \($0) pt" }, settings.isTextBold ? "bold text" : nil]
        case .cursor:
            parts = [
                settings.cursorSize.map { "\($0.formatted())× size" },
                settings.cursorFill != nil || settings.cursorOutline != nil ? "your colors" : nil,
                settings.usesSystemCursors ? "system cursors" : nil,
            ]
        case .selection:
            parts = [
                settings.overridesSelectionColor ? "Color \(settings.selectionColor.uppercased())" : nil,
                settings.hidesSelection ? "hidden" : nil,
            ]
        case .guides:
            parts = [settings.overridesGuideColor ? "Color \(settings.guideColor.uppercased())" : nil]
        case .plugins:
            let on = settings.plugins.count { $0.value.isEnabled }
            return on == 0 ? "None on" : "\(on) on"
        case .shortcuts:
            let layout = FigmaShortcutCatalog.shared.layouts.first { $0.id == settings.keyboardLayout }
            parts = [
                settings.shortcuts.isEmpty ? nil : "\(settings.shortcuts.count) changed",
                layout.map { "\($0.name) keyboard layout" },
                tabNumbersSkipHome ? "number keys skip Home" : nil,
            ]
        }
        let said = parts.compactMap(\.self)
        guard let first = said.first else { return "Figma’s own" }
        // A sentence's capital on what comes first, whichever part that is.
        return ([first.prefix(1).uppercased() + first.dropFirst()] + said.dropFirst()).joined(separator: ", ")
    }

    /// Whether the section is the same in two readings of the settings file.
    func isSame(in stored: [String: Any], and other: [String: Any]) -> Bool {
        keys.allSatisfy { (stored[$0] as? NSObject) == (other[$0] as? NSObject) }
    }
}
