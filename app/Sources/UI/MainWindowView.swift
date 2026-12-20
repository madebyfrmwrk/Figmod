import SwiftUI

/// The main window: a sidebar with the pages, beside the selected page. On the first run the
/// welcome screen takes their place, until the user moves on from it.
///
/// A stock `NavigationSplitView`, so the chrome is the system's own: a Liquid Glass sidebar and
/// toolbar on macOS 26 and later, the classic sidebar before it.
struct MainWindowView: View {
    @EnvironmentObject private var controller: FigmodController
    @AppStorage(OnboardingVersion.userDefaultsKey) private var completedVersion = 0
    @State private var selection: Page? = .home
    @State private var columnVisibility: NavigationSplitViewVisibility = .all
    /// A toolbar that cannot hold an item moves it into an overflow menu. The status gives up
    /// its words before that.
    @State private var isToolbarTight = false

    enum Page: String, CaseIterable, Identifiable {
        case home = "Home"
        case plugins = "Plugins"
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

    /// What the sidebar puts the pages under. Home and Plugins come before them all, under
    /// none, and Supporters has no row: the card at the sidebar's foot opens it.
    enum PageGroup: String, CaseIterable, Identifiable {
        case interface = "Interface"
        case canvas = "Canvas"
        case input = "Input"
        case help = "Help"

        var id: Self { self }

        var pages: [Page] {
            switch self {
            case .interface: return [.interface, .toolbar, .ai, .accessibility]
            case .canvas: return [.cursor, .selection, .guides]
            case .input: return [.shortcuts]
            case .help: return [.walkthroughs, .help]
            }
        }
    }

    var body: some View {
        if completedVersion >= OnboardingVersion.current {
            pages
        } else {
            WelcomeView()
        }
    }

    private func row(_ page: Page) -> some View {
        Label {
            // The system sets the selected row in bold, which changes the label's width as
            // the selection moves. An explicit weight stops it.
            Text(page.rawValue)
                .fontWeight(.regular)
        } icon: {
            SidebarIcon(image: page.icon)
        }
        .tag(page)
    }

    private var pages: some View {
        NavigationSplitView(columnVisibility: $columnVisibility) {
            List(selection: $selection) {
                row(.home)
                row(.plugins)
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
            .darkModeBackground(.darkModeSidebar)
            // Replaced by the button below. In a window hosted this way the system's own toggle
            // is pushed into the toolbar's overflow menu for the length of the collapse
            // animation, which flashes a ">>" button at the far end of the toolbar.
            .toolbar(removing: .sidebarToggle)
            // Outermost on the column: applied inside `toolbar(removing:)` it is ignored.
            .navigationSplitViewColumnWidth(min: 200, ideal: 220, max: 300)
        } detail: {
            Group {
                switch selection ?? .home {
                case .home:
                    FigmodHomeView()
                case .plugins:
                    PluginsView()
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
            .toolbar {
                ToolbarItem(placement: .navigation) {
                    Button(action: toggleSidebar) {
                        Label("Toggle Sidebar", systemImage: "sidebar.leading")
                    }
                    .help("Hide or show the sidebar")
                }
                statusItem
            }
        }
    }

    /// The status and its button, straight on the toolbar: on macOS 26 and later an item is
    /// otherwise set on a glass plate of its own, and the button is glass already.
    @ToolbarContentBuilder
    private var statusItem: some ToolbarContent {
        if #available(macOS 26.0, *) {
            ToolbarItem(placement: .primaryAction) {
                StatusControl(controller: controller, isCompact: isToolbarTight)
            }
            .sharedBackgroundVisibility(.hidden)
        } else {
            ToolbarItem(placement: .primaryAction) {
                StatusControl(controller: controller, isCompact: isToolbarTight)
            }
        }
    }

    private func toggleSidebar() {
        withAnimation {
            columnVisibility = columnVisibility == .detailOnly ? .all : .detailOnly
        }
    }
}
