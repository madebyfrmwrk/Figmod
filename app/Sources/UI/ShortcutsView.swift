import SwiftUI

/// The "Shortcuts" page: Figma's keyboard layout, and its shortcuts, each of which can be given
/// another key or none.
///
/// The rows are Figma's own list (`FigmaShortcutCatalog`). A row shows the shortcut its action
/// answers to now; clicked, it takes the next key press as the new one. A shortcut that another
/// listed action has is offered to be taken from it, and one that Figma has for something this
/// page does not list is refused: nothing here could give that back.
struct ShortcutsView: View {
    @EnvironmentObject private var settings: InterfaceSettings
    @StateObject private var recorder = ShortcutRecorder()
    @State private var search = ""
    @State private var conflict: Conflict?
    @State private var refused: FigmaShortcut?
    @State private var isAskingToReset = false

    private let catalog = FigmaShortcutCatalog.shared

    /// A shortcut the user pressed for one action that another has.
    private struct Conflict {
        let shortcut: FigmaShortcut
        let action: String
        let holder: FigmaShortcutCatalog.Row
    }

    var body: some View {
        let inUse = settings.shortcutsInUse
        let sections = shownSections(inUse: inUse)

        PageLayout {
            PageSection {
                PageRow {
                    HStack(spacing: 12) {
                        RowTitle(
                            title: "Keyboard layout",
                            subtitle: "The layout Figma reads its shortcuts by. A choice made here is Figma’s own, and kept with your Figma account."
                        )
                        Spacer(minLength: 0)
                        Picker("Keyboard layout", selection: $settings.keyboardLayout) {
                            Text("Figma’s choice").tag(String?.none)
                            Divider()
                            ForEach(catalog.layouts) { layout in
                                Text(layout.name).tag(String?.some(layout.id))
                            }
                        }
                        .labelsHidden()
                        .fixedSize()
                    }
                }
            }

            PageSection {
                PageRow {
                    VStack(alignment: .leading, spacing: 12) {
                        RowTitle(
                            title: "Shortcuts",
                            subtitle: "Click a shortcut, then press the keys it should have, or Esc to leave it as it was. The × leaves it with none. A shortcut you give takes the place of all of Figma’s own for it."
                        )
                        HStack(spacing: 8) {
                            TextField("Search", text: $search)
                                .textFieldStyle(.roundedBorder)
                            Button("Reset to Default") { isAskingToReset = true }
                                .glassButtonStyle()
                                .disabled(settings.shortcuts.isEmpty)
                        }
                    }
                }
            }

            ForEach(sections) { section in
                PageSection(section.name) {
                    ForEach(section.rows) { row in
                        if row.id != section.rows.first?.id { Divider() }
                        ShortcutRow(
                            name: row.name,
                            sought: search.trimmingCharacters(in: .whitespaces),
                            shown: inUse[row.action]?.first?.shown,
                            isChanged: settings.shortcuts[row.action] != nil,
                            held: recorder.action == row.action ? recorder.held : nil,
                            record: { record(for: row.action) },
                            clear: { settings.setShortcut(nil, for: row.action) },
                            reset: { settings.shortcuts[row.action] = nil }
                        )
                    }
                }
            }

            if sections.isEmpty {
                PageSection {
                    PageRow {
                        Text("No shortcut matches “\(search)”.")
                            .foregroundStyle(.secondary)
                    }
                }
            }
        }
        .navigationTitle("Shortcuts")
        .onDisappear { recorder.stop() }
        // Another app, or a sheet over this window: the keys are no longer this page's.
        .onReceive(NotificationCenter.default.publisher(for: NSWindow.didResignKeyNotification)) { _ in recorder.stop() }
        .alert(
            "\(conflict?.shortcut.display ?? "") is in use",
            isPresented: Binding(get: { conflict != nil }, set: { if !$0 { conflict = nil } }),
            presenting: conflict
        ) { conflict in
            Button("Replace") { replace(conflict) }
            Button("Cancel", role: .cancel) {}
        } message: { conflict in
            Text("It is the shortcut for “\(conflict.holder.name)”. Replacing takes it from there.")
        }
        .alert(
            "\(refused?.display ?? "") can’t be used",
            isPresented: Binding(get: { refused != nil }, set: { if !$0 { refused = nil } })
        ) {
            Button("OK") {}
        } message: {
            Text("Figma uses it for something that can’t be changed here.")
        }
        .alert("Reset the shortcuts?", isPresented: $isAskingToReset) {
            Button("Reset", role: .destructive) { settings.shortcuts = [:] }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Every shortcut goes back to Figma’s own. The keyboard layout is kept.")
        }
    }

    /// The sections with the rows the search leaves, by an action's name or its shortcut.
    private func shownSections(inUse: [String: [FigmaShortcutCatalog.Default]]) -> [FigmaShortcutCatalog.Section] {
        let wanted = search.trimmingCharacters(in: .whitespaces)
        guard !wanted.isEmpty else { return catalog.sections }
        return catalog.sections.compactMap { section in
            let rows = section.rows.filter { row in
                row.name.localizedCaseInsensitiveContains(wanted)
                    || inUse[row.action]?.first?.shown.localizedCaseInsensitiveContains(wanted) == true
            }
            return rows.isEmpty ? nil : .init(name: section.name, rows: rows)
        }
    }

    private func record(for action: String) {
        recorder.record(for: action) { shortcut in
            guard let shortcut else { return settings.setShortcut(nil, for: action) }
            // Every action Figma has a shortcut for, not only the listed ones.
            let holder = settings.shortcutsInUse.first { other, shortcuts in
                other != action && shortcuts.contains { $0.shortcut == shortcut }
            }?.key
            guard let holder else { return settings.setShortcut(shortcut, for: action) }
            if let row = catalog.sections.lazy.flatMap(\.rows).first(where: { $0.action == holder }) {
                conflict = Conflict(shortcut: shortcut, action: action, holder: row)
            } else {
                refused = shortcut
            }
        }
    }

    /// A shortcut the holder was given loses it altogether. One of its defaults is given up by
    /// being someone else's now, which `shortcutsInUse` and the page both go by.
    private func replace(_ conflict: Conflict) {
        if settings.shortcuts[conflict.holder.action] == .to(conflict.shortcut) {
            settings.shortcuts[conflict.holder.action] = .off
        }
        settings.setShortcut(conflict.shortcut, for: conflict.action)
    }
}

/// One of Figma's shortcuts: its action's name, its shortcut in a field to click and press anew,
/// with a button in the field that leaves the action with none, and a way back to Figma's own
/// when it has been changed.
///
/// The field is AnyPiP's shortcut field, by its sizes and fills: the shortcut in rounded type,
/// on a plate with a hairline round it that both darken while it is recording.
private struct ShortcutRow: View {
    let name: String
    /// What is being searched for, which is marked where the name has it.
    let sought: String
    /// The shortcut as Figma shows it, or nil for none.
    let shown: String?
    let isChanged: Bool
    /// While this row is recording: the modifiers held so far, as their signs.
    let held: String?
    let record: () -> Void
    let clear: () -> Void
    let reset: () -> Void

    @Environment(\.colorScheme) private var colorScheme
    @State private var isOverClear = false

    private var isRecording: Bool { held != nil }

    var body: some View {
        PageRow {
            HStack(spacing: 8) {
                Text(marked)
                Spacer(minLength: 0)
                if isChanged {
                    Button(action: reset) {
                        Image(systemName: "arrow.uturn.backward")
                    }
                    .buttonStyle(.borderless)
                    .help("Back to Figma’s own")
                    .accessibilityLabel("Reset \(name)")
                }
                field
            }
        }
    }

    /// The name, with every place it has what is searched for in the system's colour for a
    /// found word, as the search finds it: whatever its case or accents.
    private var marked: AttributedString {
        var marked = AttributedString(name)
        var rest = marked.startIndex..<marked.endIndex
        while !sought.isEmpty, let found = marked[rest].range(of: sought, options: [.caseInsensitive, .diacriticInsensitive]) {
            marked[found].backgroundColor = Color(nsColor: .findHighlightColor)
            marked[found].foregroundColor = .black
            rest = found.upperBound..<marked.endIndex
        }
        return marked
    }

    /// Two buttons side by side that fill the plate between them, so that a click anywhere on
    /// it is one or the other's.
    private var field: some View {
        let shape = RoundedRectangle(cornerRadius: ShortcutFieldMetrics.radius)
        let canClear = shown != nil && !isRecording
        return HStack(spacing: 0) {
            Button(action: record) {
                Text(label)
                    .font(.system(size: 12, design: .rounded))
                    .foregroundStyle(ink.opacity(labelOpacity))
                    .padding(.leading, ShortcutFieldMetrics.inset.width)
                    .padding(.trailing, canClear ? ShortcutFieldMetrics.gap / 2 : ShortcutFieldMetrics.inset.width)
                    .padding(.vertical, ShortcutFieldMetrics.inset.height)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel("\(name) shortcut")
            .accessibilityValue(isRecording ? "Recording" : shown ?? "None")
            if canClear {
                Button(action: clear) {
                    Image(systemName: "xmark.circle.fill")
                        .font(.system(size: 11))
                        .foregroundStyle(ink.opacity(isOverClear ? 0.7 : 0.35))
                        .padding(.leading, ShortcutFieldMetrics.gap / 2)
                        .padding(.trailing, ShortcutFieldMetrics.inset.width)
                        .padding(.vertical, ShortcutFieldMetrics.inset.height)
                        .contentShape(Rectangle())
                }
                .onHover { isOverClear = $0 }
                .help("No shortcut")
                .accessibilityLabel("Clear \(name) shortcut")
            }
        }
        .buttonStyle(.plain)
        .background(ink.opacity(isRecording ? 0.15 : colorScheme == .dark ? 0.1 : 0.06), in: shape)
        .overlay(shape.strokeBorder(ink.opacity(isRecording ? 0.25 : colorScheme == .dark ? 0.15 : 0.1), lineWidth: 1))
    }

    private var ink: Color { colorScheme == .dark ? .white : .black }

    private var label: String {
        guard let held else { return shown ?? "None" }
        return held.isEmpty ? "Press shortcut…" : held
    }

    private var labelOpacity: Double {
        guard let held else { return shown == nil ? 0.4 : 1 }
        return held.isEmpty ? 0.4 : 0.7
    }
}

private enum ShortcutFieldMetrics {
    static let radius: CGFloat = 6
    /// Between the plate's edge and what is on it.
    static let inset = CGSize(width: 10, height: 5)
    /// Between the shortcut and the button that clears it.
    static let gap: CGFloat = 6
}

/// Takes the next key press as a shortcut, for one row at a time.
///
/// It watches the app's own events while it records, ahead of the menus and the focused view:
/// the keys of a shortcut are often a menu's, and must not do what the menu does. The
/// modifiers held are shown as they go down. Esc ends it with nothing changed, Delete answers
/// "none", and a click anywhere ends it and goes on to what was clicked.
@MainActor
final class ShortcutRecorder: ObservableObject {
    /// The action whose shortcut is being recorded.
    @Published private(set) var action: String?
    /// The modifiers held now, as their signs.
    @Published private(set) var held = ""

    private var monitor: Any?
    private var answer: ((FigmaShortcut?) -> Void)?

    /// `answer` is given the shortcut pressed, or nil for none. It is not called when the
    /// recording is left.
    func record(for action: String, answer: @escaping (FigmaShortcut?) -> Void) {
        stop()
        self.action = action
        self.answer = answer
        monitor = NSEvent.addLocalMonitorForEvents(matching: [.keyDown, .flagsChanged, .leftMouseDown]) { [weak self] event in
            // Read here: the event itself is not to cross to the main actor's closure.
            let type = event.type
            let held = FigmaShortcut.signs(of: event.modifierFlags)
            let shortcut = type == .keyDown ? FigmaShortcut(event: event) : nil
            let isTaken = MainActor.assumeIsolated { () -> Bool in
                guard let self else { return false }
                if type == .flagsChanged {
                    self.held = held
                    return false
                }
                return self.take(isKey: type == .keyDown, shortcut: shortcut)
            }
            return isTaken ? nil : event
        }
    }

    func stop() {
        if let monitor { NSEvent.removeMonitor(monitor) }
        monitor = nil
        answer = nil
        action = nil
        held = ""
    }

    /// Whether the event was the recording's, and is to go no further. A key Figma has no name
    /// for, or one the system keeps, is refused and waited past.
    private func take(isKey: Bool, shortcut: FigmaShortcut?) -> Bool {
        guard isKey else {
            stop()
            return false
        }
        guard let shortcut, !shortcut.isSystems else {
            NSSound.beep()
            return true
        }
        let answer = answer
        stop()
        switch (shortcut.modifiers.isEmpty, shortcut.key) {
        case (true, "Escape"): break
        case (true, "Backspace"), (true, "Delete"): answer?(nil)
        default: answer?(shortcut)
        }
        return true
    }
}
