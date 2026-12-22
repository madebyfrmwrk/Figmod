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
/// and the way on to the app. Figmod is enabled from there, not from here.
struct WelcomeView: View {
    @AppStorage(OnboardingVersion.userDefaultsKey) private var completedVersion = 0
    @State private var installedFigmas = FigmaApp.installed

    private static let figmaDownloadURL = URL(string: "https://www.figma.com/downloads/")!

    // The icon compiled into the bundle. `applicationIconImage` is served from the system's
    // icon cache, which can lag behind a changed icon.
    private let appIcon: NSImage = Bundle.main.image(forResource: "AppIcon") ?? NSApp.applicationIconImage

    var body: some View {
        VStack(spacing: 0) {
            Image(nsImage: appIcon)
                .resizable()
                .frame(width: 64, height: 64)
            Text("Welcome to Figmod")
                // A little under the large title's 26 points.
                .font(.system(size: 24, weight: .semibold))
                .padding(.top, 12)
            // A sentence a line.
            Text("An open-source client mod for the Figma app on your Mac.\nCustom themes, toolbars, and community plugins.")
                .font(.title3)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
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
                    }
                }
            }
            .frame(maxWidth: 420)
            .padding(.top, 32)

            Button {
                completedVersion = OnboardingVersion.current
            } label: {
                Text("Get started")
                    .padding(.horizontal, 48)
            }
            .glassButtonStyle(prominent: true)
            .controlSize(.large)
            .keyboardShortcut(.defaultAction)
            .disabled(!isFigmaInstalled)
            .padding(.top, 24)
        }
        .padding(20)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        // Centred in the window, not in what the hidden toolbar leaves of it.
        .ignoresSafeArea()
        .darkModeBackground(.darkModePage)
        // Figma may be installed while this screen waits.
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            installedFigmas = FigmaApp.installed
        }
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
            Text(isFigmaInstalled ? "Installed" : "Not installed")
        }
        .foregroundStyle(isFigmaInstalled ? .green : .red)
    }
}
