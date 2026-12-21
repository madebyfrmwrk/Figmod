import SwiftUI

/// The "Figmod" page: what the app is, and app settings.
struct FigmodHomeView: View {
    /// Whether enabling Figmod is still offered at the foot of the page.
    @Binding var offersEnabling: Bool
    /// Shows a page of the window.
    let open: (MainWindowView.Page) -> Void

    @EnvironmentObject private var controller: FigmodController
    @ObservedObject private var updater = Updater.shared
    @State private var showsReleaseNotes = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @EnvironmentObject private var userSettings: UserSettings
    @AppStorage("showInMenuBar") private var showInMenuBar = true
    @AppStorage(UserSettings.enableAtLaunchKey) private var enableAtLaunch = false

    private static let repositoryURL = URL(string: "https://github.com/madebyfrmwrk/Figmod")!

    // The icon compiled into the bundle. `applicationIconImage` is served from the system's
    // icon cache, which can lag behind a changed icon.
    private let appIcon: NSImage = Bundle.main.image(forResource: "AppIcon") ?? NSApp.applicationIconImage

    private var versionString: String {
        let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0.1"
        return "Version \(version)"
    }

    /// What is said under the version of what the update feed has, where anything is known.
    private var finding: String? {
        switch updater.finding {
        case .unknown: nil
        case .looking: "Checking…"
        case .upToDate: "Up to date"
        case let .update(version): "Update available: \(version)"
        }
    }

    private var hasUpdate: Bool {
        if case .update = updater.finding { true } else { false }
    }

    var body: some View {
        PageLayout {
            HomeAnnouncements(open: open)

            PageSection {
                PageRow {
                    HStack(spacing: 12) {
                        Image(nsImage: appIcon)
                            .resizable()
                            .frame(width: 48, height: 48)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Figmod")
                                .font(.headline)
                            Text("An open-source UI and UX client mod for the Figma app.")
                                .foregroundStyle(.secondary)
                        }
                        Spacer(minLength: 12)
                        VStack(alignment: .trailing, spacing: 2) {
                            Text(versionString)
                            if let finding {
                                Text(finding)
                                    .font(.rowSubtitle)
                            }
                        }
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                        // Sparkle's own windows either way: the update where there is one.
                        Button(hasUpdate ? "Update…" : "Check for Updates…") { updater.checkForUpdates() }
                            .glassButtonStyle(prominent: hasUpdate)
                    }
                }
                if let notes = ReleaseNotes.current {
                    Divider()
                    LabeledRow("What’s new in \(notes.version)") {
                        Button("Release Notes…") { showsReleaseNotes = true }
                            .glassButtonStyle()
                    }
                    .sheet(isPresented: $showsReleaseNotes) {
                        ReleaseNotesSheet(notes: notes)
                    }
                }
                Divider()
                LabeledRow("Source code") {
                    Link(destination: Self.repositoryURL) {
                        HStack(spacing: 4) {
                            Text("GitHub")
                            Image(systemName: "arrow.up.right")
                                .imageScale(.small)
                        }
                    }
                }
                Divider()
                ToggleRow(
                    title: "Launch at login",
                    subtitle: "Start Figmod when you log in.",
                    isOn: Binding(
                        get: { userSettings.launchAtLogin },
                        set: { userSettings.launchAtLogin = $0 }
                    )
                )
                Divider()
                ToggleRow(
                    title: "Enable at launch",
                    subtitle: "Enable Figmod when the app opens. Figma is relaunched if it is running.",
                    isOn: $enableAtLaunch
                )
                Divider()
                ToggleRow(
                    title: "Show in menu bar",
                    subtitle: "Keep the Figmod icon in the menu bar.",
                    isOn: $showInMenuBar
                )
            }

            HomeWalkthroughs()
        }
        .navigationTitle("Figmod")
        .task { updater.look() }
        .overlay(alignment: .bottom) {
            let isOffered = offersEnabling && controller.status == .stock
            // In a stack of its own, so that what is animated is the offer's coming and going
            // and nothing else of the page.
            ZStack {
                if isOffered {
                    EnableOffer(enable: controller.toggle) { offersEnabling = false }
                        .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
                }
            }
            .animation(.easeOut(duration: 0.25), value: isOffered)
            .padding(.bottom, EnableOffer.clearance)
        }
    }
}

/// The offer to enable Figmod, afloat at the foot of the Figmod page while Figmod is not
/// enabled. The button that enables it is at the far end of the window's toolbar, and the
/// owner's fear was that somebody new would not see it there.
private struct EnableOffer: View {
    let enable: () -> Void
    let decline: () -> Void

    /// Between the offer and the foot of the page: a page's margin.
    static let clearance: CGFloat = 20
    /// Round the buttons, whose corners these follow: a button's radius and the room round it.
    private static let inset: CGFloat = 8
    private static let shape = RoundedRectangle(cornerRadius: FlatButtonMetrics.radius + inset, style: .continuous)

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "info.circle")
                .font(.system(size: 15, weight: .medium))
                .foregroundStyle(.secondary)
            Text("Figmod is not enabled")
                .fontWeight(.medium)
                .padding(.trailing, 8)
            Button("Not now", action: decline)
                .glassButtonStyle()
            Button("Enable Figmod", action: enable)
                .glassButtonStyle(prominent: true)
        }
        .padding(.leading, 14)
        .padding(.trailing, Self.inset)
        .frame(height: FlatButtonMetrics.height + Self.inset * 2)
        // A window's own colour, which is lighter than the page in a dark window. Not a
        // material: on one the system draws a bordered button as a dark hollow, and "Not now"
        // read as bare words.
        .background(Color(nsColor: .windowBackgroundColor), in: Self.shape)
        .overlay(Self.shape.strokeBorder(.separator))
        .shadow(color: .black.opacity(0.3), radius: 12, y: 4)
    }
}
