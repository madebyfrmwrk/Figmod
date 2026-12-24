import SwiftUI

enum OnboardingVersion {
    static let current = 1
    static let userDefaultsKey = "figmod.onboarding.completedVersion"

    /// Whether the user has been through the welcome screen at `current`.
    static var isComplete: Bool {
        UserDefaults.standard.integer(forKey: userDefaultsKey) >= current
    }
}

/// The first-run screen, shown in the main window in place of its pages: what Figmod needs,
/// and the way on to the app, with four of its features pictured beside them
/// (`WelcomeShowcase`). Figmod is enabled from there, not from here.
struct WelcomeView: View {
    @AppStorage(OnboardingVersion.userDefaultsKey) private var completedVersion = 0
    @AppStorage(UserSettings.seenPluginsVersionKey) private var seenPluginsVersion = ""
    @AppStorage(UserSettings.seenReleaseNotesVersionKey) private var seenReleaseNotesVersion = ""
    @State private var installedFigmas = FigmaApp.installed

    private static let figmaDownloadURL = URL(string: "https://www.figma.com/downloads/")!

    // The icon compiled into the bundle. `applicationIconImage` is served from the system's
    // icon cache, which can lag behind a changed icon.
    private let appIcon: NSImage = Bundle.main.image(forResource: "AppIcon") ?? NSApp.applicationIconImage

    /// The least each half is wide, the showcase's and the words'. A window with no room for
    /// both has the words alone, in its middle.
    private static let showcaseWidth: CGFloat = 400
    private static let wordsWidth: CGFloat = 500
    /// The most the list of Figma apps is wide, and the words with it.
    private static let listWidth: CGFloat = 420
    /// Between the showcase and the window's edges.
    private static let showcaseInset: CGFloat = 12

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 0) {
                WelcomeShowcase()
                    .padding([.leading, .vertical], Self.showcaseInset)
                    .frame(minWidth: Self.showcaseWidth, idealWidth: Self.showcaseWidth, maxWidth: .infinity)
                words
                    .frame(minWidth: Self.wordsWidth, idealWidth: Self.wordsWidth, maxWidth: .infinity)
            }
            words
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        // In the window, not in what the hidden toolbar leaves of it.
        .ignoresSafeArea()
        .darkModeBackground(.darkModePage)
        // Figma may be installed while this screen waits.
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            installedFigmas = FigmaApp.installed
        }
    }

    /// Set from its leading edge, as wide as the list of Figma apps is.
    private var words: some View {
        VStack(alignment: .leading, spacing: 0) {
            Image(nsImage: appIcon)
                .resizable()
                .frame(width: 56, height: 56)
            Text("Welcome to Figmod")
                // Well under the large title's 26 points.
                .font(.system(size: 20, weight: .semibold))
                .padding(.top, 12)
            // A sentence a line.
            Text("An open-source client mod for the Figma app on your Mac.\nCustom themes, toolbars, and community plugins.")
                .font(.title3)
                .foregroundStyle(.secondary)
                .padding(.top, 6)

            PageSection {
                ForEach(figmas) { figma in
                    if figma != figmas.first {
                        Divider()
                    }
                    PageRow {
                        HStack(spacing: 12) {
                            Label {
                                Text(figma.name)
                            } icon: {
                                icon(of: figma)
                            }
                            Spacer(minLength: 0)
                            if !isFigmaInstalled {
                                Link("Download", destination: Self.figmaDownloadURL)
                            }
                            installedBadge
                        }
                        // A little taller than a page's rows.
                        .padding(.vertical, 3)
                    }
                }
            }
            .padding(.top, 20)

            Button {
                completedVersion = OnboardingVersion.current
                // Someone new has no update behind them: the sidebar marks nothing as new,
                // and no release is told of.
                seenPluginsVersion = Plugin.release
                seenReleaseNotesVersion = Plugin.release
            } label: {
                Text("Get started")
                    .padding(.horizontal, 60)
                    .padding(.vertical, 3)
            }
            .glassButtonStyle(prominent: true)
            .controlSize(.large)
            .keyboardShortcut(.defaultAction)
            .disabled(!isFigmaInstalled)
            .padding(.top, 24)
        }
        .frame(maxWidth: Self.listWidth, alignment: .leading)
        .padding(20)
        .frame(maxHeight: .infinity)
    }

    private var isFigmaInstalled: Bool {
        !installedFigmas.isEmpty
    }

    /// A row for each Figma on this Mac, and with none, one for Figma, which is to be had.
    private var figmas: [FigmaApp] {
        isFigmaInstalled ? installedFigmas : [.figma]
    }

    /// The app's own icon, as it is on this Mac, and Figma's logo for one that is not here.
    @ViewBuilder
    private func icon(of figma: FigmaApp) -> some View {
        if let url = figma.url {
            Image(nsImage: NSWorkspace.shared.icon(forFile: url.path))
                .resizable()
                .frame(width: 20, height: 20)
        } else {
            Image("FigmaLogo")
                .resizable()
                .scaledToFit()
                .frame(height: 16)
        }
    }

    /// A dot and a word in the state's colour: green for a Figma that is there, red for none.
    private var installedBadge: some View {
        HStack(spacing: 6) {
            Circle()
                .frame(width: 8, height: 8)
            Text(isFigmaInstalled ? "Ready" : "Not installed")
        }
        .foregroundStyle(isFigmaInstalled ? .green : .red)
    }
}
