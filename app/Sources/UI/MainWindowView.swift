import SwiftUI

/// The main window: a sidebar with the pages, beside the selected page. On the first run the
/// welcome screen takes their place, until the user moves on from it.
///
/// A stock `NavigationSplitView`, so the chrome is the system's own: a Liquid Glass sidebar and
/// toolbar on macOS 26 and later, the classic sidebar before it.
struct MainWindowView: View {
    @EnvironmentObject private var controller: FigmodController
    @EnvironmentObject private var exchange: SetupExchange
    @AppStorage(OnboardingVersion.userDefaultsKey) private var completedVersion = 0
    /// The version whose new plugins have been seen: the sidebar marks Plugins as new after
    /// an update that brought some, until the page is opened.
    @AppStorage(UserSettings.seenPluginsVersionKey) private var seenPluginsVersion = ""
    /// The version whose release notes have been shown: after an update the window shows
    /// those of the release that came, once, where they have a headline.
    @AppStorage(UserSettings.seenReleaseNotesVersionKey) private var seenReleaseNotesVersion = ""
    /// The release notes being shown: after an update, or asked for on the Figmod page.
    @State private var releaseNotes: ReleaseNotes?
    @State private var isOnScreen = false
    @State private var selection: Page? = .home
    /// Whether the Figmod page still offers to enable Figmod while it is not: until the offer
    /// is turned down, and again the next time the app is opened. Kept here, so that coming
    /// back to the page does not bring the offer back.
    @State private var offersEnabling = true
    /// A toolbar that cannot hold an item moves it into an overflow menu. The status gives up
    /// its words before that: under one width of the page, and under a greater one where
    /// the Figma to choose is in the toolbar too.
    @State private var isToolbarTight = false
    @State private var isToolbarTightWithChoice = false

    enum Page: String, CaseIterable, Identifiable {
        case home = "Figmod"
        case plugins = "Plugins"
        case importExport = "Import & Export"
        case walkthroughs = "Walkthroughs"
        case help = "Help & Feedback"
        case supporters = "Supporters"
        case interface = "Appearance"
        case toolbar = "Toolbar"
        case cursor = "Cursor"
        case selection = "Selection"
        case guides = "Guides"
        case ai = "AI Features"
        case shortcuts = "Shortcuts"
        case accessibility = "Accessibility"

        var id: Self { self }

        var icon: Image {
            switch self {
            case .home: return Image("FigmodMark")
            case .plugins: return Image(systemName: "puzzlepiece.extension.fill")
            case .importExport: return Image(systemName: "arrow.up.arrow.down")
            case .walkthroughs: return Image(systemName: "play.rectangle.fill")
            case .help: return Image(systemName: "questionmark.circle.fill")
            case .supporters: return Image(systemName: "heart.fill")
            case .interface: return Image(systemName: "circle.lefthalf.filled")
            case .toolbar: return Image(systemName: "dock.rectangle")
            case .cursor: return Image("FigmaCursor")
            case .selection: return Image(systemName: "rectangle.dashed")
            case .guides: return Image(systemName: "ruler")
            case .ai: return Image(systemName: "sparkles")
            case .shortcuts: return Image(systemName: "keyboard.fill")
            case .accessibility: return Image(systemName: "accessibility")
            }
        }
    }

    /// What the sidebar puts the pages under. Home comes before them all, under none, and
    /// Supporters has no row: the card at the sidebar's foot opens it.
    enum PageGroup: String, CaseIterable, Identifiable {
        case interface = "Interface"
        case canvas = "Canvas"
        case advanced = "Advanced"
        case help = "Help"

        var id: Self { self }

        var pages: [Page] {
            switch self {
            case .interface: return [.interface, .toolbar, .ai, .accessibility]
            case .canvas: return [.cursor, .selection, .guides]
            case .advanced: return [.plugins, .shortcuts, .importExport]
            case .help: return [.walkthroughs, .help]
            }
        }
    }

    var body: some View {
        Group {
            if completedVersion >= OnboardingVersion.current {
                pages
                    // A window can be made long before it is seen: Figmod opened at login.
                    .background(WindowVisibility(isVisible: $isOnScreen))
                    .onChange(of: isOnScreen) { showNotesOfUpdate() }
            } else {
                WelcomeView()
            }
        }
        // The least the window can be: the toolbar still holds the status's dot and its
        // button, and the Figma to choose where there is one. Measured, on macOS 27: at 620
        // points the three are moved into the overflow menu, and at 660 they are held with
        // the longest choice.
        .frame(minWidth: controller.hasFigmaChoice ? 660 : 620, minHeight: 420)
        // A setup opened from a file, from the Import & Export page or from Finder: the sheet
        // is on the window itself, so it shows whatever page is up.
        .sheet(item: $exchange.incoming) { setup in
            SetupImportSheet(setup: setup)
        }
        .sheet(item: $releaseNotes) { notes in
            ReleaseNotesSheet(notes: notes)
        }
        .alert("Figmod Setup", isPresented: isTellingProblem, presenting: exchange.problem) { _ in
            Button("OK") {}
        } message: { problem in
            Text(problem)
        }
    }

    private var isTellingProblem: Binding<Bool> {
        Binding { exchange.problem != nil } set: { if !$0 { exchange.problem = nil } }
    }

    /// Shows what the running release changed, the first time the window is seen with it.
    private func showNotesOfUpdate() {
        guard isOnScreen, let notes = ReleaseNotes.current, notes.headline != nil,
              seenReleaseNotesVersion != notes.version else { return }
        seenReleaseNotesVersion = notes.version
        releaseNotes = notes
    }

    private var hasUnseenPlugins: Bool {
        seenPluginsVersion != Plugin.release && Plugin.all.contains(where: \.isNew)
    }

    private func row(_ page: Page) -> some View {
        Label {
            // The system sets the selected row in bold, which changes the label's width as
            // the selection moves. An explicit weight stops it.
            Text(page.rawValue)
                .fontWeight(.regular)
                // After the word and taking no room, hung from a point at the word's end:
                // beside it in a stack, the word sat half a point lower.
                .overlay(alignment: .trailing) {
                    if page == .plugins, hasUnseenPlugins {
                        Color.clear
                            .frame(width: 0, height: 0)
                            .overlay(alignment: .leading) {
                                NewBadge()
                                    .fixedSize()
                                    .padding(.leading, 6)
                            }
                    }
                }
        } icon: {
            SidebarIcon(image: page.icon)
        }
        .tag(page)
    }

    private var pages: some View {
        // The sidebar is always there: it is how the pages are reached, and the owner wanted
        // no way to fold it. Its visibility is given and never taken, so a drag of its edge
        // past its least width leaves it where it was, and no button offers to hide it.
        NavigationSplitView(columnVisibility: .constant(.all)) {
            List(selection: $selection) {
                row(.home)
                ForEach(PageGroup.allCases) { group in
                    Section {
                        ForEach(group.pages) { page in row(page) }
                    } header: {
                        // Lighter than the system has a sidebar's titles, which on this
                        // sidebar's dark fill were hard to read.
                        Text(group.rawValue)
                            .foregroundStyle(.secondary)
                    }
                }
            }
            .safeAreaInset(edge: .bottom) {
                // Inset as the rows are.
                SupportCard(isSelected: selection == .supporters) { selection = .supporters }
                    .padding(10)
            }
            .background(SidebarFocusRefusal())
            .onChange(of: selection) {
                if selection == .plugins { seenPluginsVersion = Plugin.release }
            }
            .darkModeBackground(.darkModeSidebar)
            .toolbar(removing: .sidebarToggle)
            // Outermost on the column: applied inside `toolbar(removing:)` it is ignored.
            .navigationSplitViewColumnWidth(min: 200, ideal: 220, max: 300)
        } detail: {
            Group {
                switch selection ?? .home {
                case .home:
                    FigmodHomeView(offersEnabling: $offersEnabling, releaseNotes: $releaseNotes) { selection = $0 }
                case .plugins:
                    PluginsView()
                case .importExport:
                    ImportExportView()
                case .walkthroughs:
                    WalkthroughsView { selection = $0 }
                case .help:
                    HelpView()
                case .supporters:
                    SupportersView()
                case .interface:
                    InterfaceView()
                case .toolbar:
                    ToolbarView()
                case .cursor:
                    CursorView()
                case .selection:
                    SelectionView()
                case .guides:
                    GuidesView()
                case .ai:
                    AIFeaturesView()
                case .shortcuts:
                    ShortcutsView()
                case .accessibility:
                    AccessibilityView()
                }
            }
            .darkModeBackground(.darkModePage)
            .onGeometryChange(for: Bool.self) { $0.size.width < 520 } action: { isToolbarTight = $0 }
            // Wider by the room the pop-up takes with its longer name in it.
            .onGeometryChange(for: Bool.self) { $0.size.width < 635 } action: { isToolbarTightWithChoice = $0 }
            .toolbar {
                statusItem
            }
        }
    }

    private var isStatusCompact: Bool {
        controller.hasFigmaChoice ? isToolbarTightWithChoice : isToolbarTight
    }

    /// The status and its button, straight on the toolbar: on macOS 26 and later an item is
    /// otherwise set on a glass plate of its own, and the button has a fill of its own.
    @ToolbarContentBuilder
    private var statusItem: some ToolbarContent {
        if #available(macOS 26.0, *) {
            ToolbarItem(placement: .primaryAction) {
                StatusControl(controller: controller, isCompact: isStatusCompact)
            }
            .sharedBackgroundVisibility(.hidden)
        } else {
            ToolbarItem(placement: .primaryAction) {
                StatusControl(controller: controller, isCompact: isStatusCompact)
            }
        }
    }
}
