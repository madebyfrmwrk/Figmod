import SwiftUI

/// The "Import & Export" page: the settings out to a `.figmod` file, a setup, in from one,
/// and back to Figma's own. A card for each. The export's reads from its head to its foot: what a setup is, the list of
/// what is to go in the file, and then how many are chosen and the button that exports them.
/// The choice was in a sheet, and the owner asked for it up front, and for the button after it.
struct ImportExportView: View {
    @EnvironmentObject private var exchange: SetupExchange
    /// The sections an exported setup is to have, kept from one time to the next: somebody who
    /// shares their plugins alone does every time. All of them until some are chosen.
    @AppStorage(UserSettings.exportedSectionsKey) private var kept: String?
    @State private var isAskingToReset = false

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
            }

            PageSection("Export") {
                PageRow {
                    RowTitle(
                        title: "Export your setup",
                        subtitle: "A setup is a file that ends in .figmod. Send it to someone, or open it on another Mac."
                    )
                }
                SetupSectionList(chosen: choice)
                PageRow {
                    HStack(spacing: 12) {
                        Text("\(chosen.count) of \(SetupSection.allCases.count) settings selected")
                            .font(.rowSubtitle)
                            .foregroundStyle(.secondary)
                        Spacer(minLength: 0)
                        Button("Export…") { exchange.export(chosen) }
                            .glassButtonStyle(prominent: true)
                            .disabled(chosen.isEmpty)
                    }
                }
            }

            // Set out as the notice that Figma is to be reloaded is, in the colours of an error
            // card the owner sent a picture of, sampled: a dark red plate and a red sign.
            PageSection("Reset", tint: Color(red: 0x30 / 255, green: 0x1F / 255, blue: 0x22 / 255)) {
                PageRow {
                    HStack(spacing: 12) {
                        Image(systemName: "exclamationmark.octagon.fill")
                            .resizable()
                            .scaledToFit()
                            .frame(width: 20, height: 20)
                            .foregroundStyle(Color(red: 0xE9 / 255, green: 0x46 / 255, blue: 0x40 / 255))
                            .frame(width: 28, height: 28)
                            .accessibilityHidden(true)
                        RowTitle(
                            title: "Reset all settings",
                            subtitle: "Everything Figmod changes in Figma goes back to Figma’s own. Your settings are kept first, and can be restored here."
                        )
                        Spacer(minLength: 0)
                        Button("Reset…") { isAskingToReset = true }
                            .glassButtonStyle()
                    }
                }
            }
            if let kept = exchange.kept {
                PageSection {
                    PageRow {
                        HStack(spacing: 12) {
                            RowTitle(
                                title: "Your settings before the last import or reset",
                                subtitle: "Kept \(kept.formatted(date: .abbreviated, time: .shortened)). Restoring them undoes it, and what you changed after it."
                            )
                            Spacer(minLength: 0)
                            Button("Restore") { exchange.restore() }
                                .glassButtonStyle()
                        }
                    }
                }
            }
        }
        .navigationTitle("Import & Export")
        .alert("Reset all settings?", isPresented: $isAskingToReset) {
            Button("Reset", role: .destructive) { exchange.reset() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Appearance, Toolbar, AI Features, Accessibility, Cursor, Selection, Guides, Plugins and Shortcuts go back to Figma’s own. Figma’s keyboard layout stays as it is.")
        }
    }

    private var chosen: Set<SetupSection> {
        guard let kept else { return Set(SetupSection.allCases) }
        return Set(kept.split(separator: ",").compactMap { SetupSection(rawValue: String($0)) })
    }

    private var choice: Binding<Set<SetupSection>> {
        Binding {
            chosen
        } set: { sections in
            kept = SetupSection.allCases.filter(sections.contains).map(\.rawValue).joined(separator: ",")
        }
    }
}

/// The sections to choose from, as a list in a well, set out as the Installer's list of what
/// to install is: a checkbox, the page's icon and name, and what the section holds now at the
/// far end. The checkbox in its heading is for all of them, and is mixed while some are chosen.
private struct SetupSectionList: View {
    @Binding var chosen: Set<SetupSection>

    @EnvironmentObject private var settings: InterfaceSettings
    @AppStorage(UserSettings.tabNumbersSkipHomeKey) private var tabNumbersSkipHome = false

    private static let shape = RoundedRectangle(cornerRadius: 8)
    private static let rowHeight: CGFloat = 30
    private static let iconSize: CGFloat = 18
    /// Between a checkbox and what it is for, over the system's own gap.
    private static let labelInset: CGFloat = 6

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                Toggle(sources: SetupSection.allCases.map(isChosen), isOn: \.self) {
                    Text("Setting")
                        .padding(.leading, Self.labelInset)
                }
                Spacer(minLength: 0)
                Text("Yours now")
            }
            .font(.callout.weight(.semibold))
            .foregroundStyle(.secondary)
            .frame(height: Self.rowHeight)
            .padding(.horizontal, 10)
            Divider()
            VStack(spacing: 0) {
                rows
            }
            .padding(.vertical, 4)
        }
        .toggleStyle(.checkbox)
        .background(.background.opacity(0.35))
        .clipShape(Self.shape)
        .overlay(Self.shape.strokeBorder(.separator))
    }

    private var rows: some View {
        ForEach(Array(SetupSection.allCases.enumerated()), id: \.element) { index, section in
            HStack(spacing: 10) {
                Toggle(isOn: isChosen(section)) {
                    HStack(spacing: 8) {
                        // The sidebar's tile, smaller: beside a checkbox it was the larger of the two.
                        SidebarIcon(image: section.page.icon)
                            .scaleEffect(Self.iconSize / 22)
                            .frame(width: Self.iconSize, height: Self.iconSize)
                        Text(section.title)
                    }
                    .padding(.leading, Self.labelInset)
                }
                Spacer(minLength: 0)
                Text(section.summary(of: settings, tabNumbersSkipHome: tabNumbersSkipHome))
                    .font(.rowSubtitle)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            .frame(height: Self.rowHeight)
            .padding(.horizontal, 10)
            .background(index.isMultiple(of: 2) ? AnyShapeStyle(.clear) : AnyShapeStyle(.fill.quaternary))
        }
    }

    private func isChosen(_ section: SetupSection) -> Binding<Bool> {
        Binding {
            chosen.contains(section)
        } set: { isOn in
            if isOn { chosen.insert(section) } else { chosen.remove(section) }
        }
    }
}

private extension SetupSection {
    /// The page that sets it, whose icon it has in the list.
    var page: MainWindowView.Page {
        switch self {
        case .appearance: .interface
        case .toolbar: .toolbar
        case .ai: .ai
        case .accessibility: .accessibility
        case .cursor: .cursor
        case .selection: .selection
        case .guides: .guides
        case .plugins: .plugins
        case .shortcuts: .shortcuts
        }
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

/// The sheet a setup is taken in.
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
                settings.cornerRadius == .standard ? nil : "\(settings.cornerRadius.title.lowercased()) corners",
                settings.menuTheme.summary(custom: settings.menuColor),
            ]
        case .toolbar:
            guard !settings.isToolbarDefault else { return "Figma’s own" }
            let count = settings.toolbar.count { !$0.isDivider && !$0.isSpacer }
            parts = [
                count == 1 ? "1 item" : "\(count) items",
                settings.toolbarPosition == .bottom ? nil : "at the \(settings.toolbarPosition.rawValue)",
                settings.isToolbarDocked ? "docked" : nil,
                settings.showsToolbarMessage ? "with a message" : nil,
                settings.hidesToolbar ? "hidden" : nil,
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
            // Of the plugins this app has: the settings file can name one it no longer does.
            let on = Plugin.all.count { settings.plugins[$0.id]?.isEnabled == true }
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

    /// Whether the section is the same in two readings of the settings file. A plugin this
    /// app has not is no difference: it is in no setup, and does nothing.
    func isSame(in stored: [String: Any], and other: [String: Any]) -> Bool {
        let stored = Setup.withKnownPlugins(stored), other = Setup.withKnownPlugins(other)
        return keys.allSatisfy { (stored[$0] as? NSObject) == (other[$0] as? NSObject) }
    }
}
