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
    @State private var figmaInstalled = FigmodController.isFigmaInstalled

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
                .font(.largeTitle)
                .fontWeight(.semibold)
                .padding(.top, 16)
            Text("An open-source UI and UX client mod for the Figma app.")
                .font(.title3)
                .foregroundStyle(.secondary)
                .padding(.top, 6)

            PageSection {
                PageRow {
                    HStack(spacing: 12) {
                        Label {
                            Text("Figma")
                        } icon: {
                            Image("FigmaLogo")
                                .resizable()
                                .scaledToFit()
                                .frame(height: 16)
                        }
                        Spacer(minLength: 0)
                        if !figmaInstalled {
                            Link("Download", destination: Self.figmaDownloadURL)
                        }
                        installedBadge
                    }
                }
            }
            .frame(maxWidth: 420)
            .padding(.top, 32)

            Button {
                completedVersion = OnboardingVersion.current
            } label: {
                Text("Get started")
                    .padding(.horizontal, 16)
            }
            .glassButtonStyle(prominent: true)
            .controlSize(.large)
            .keyboardShortcut(.defaultAction)
            .disabled(!figmaInstalled)
            .padding(.top, 24)
        }
        .padding(20)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        // Centred in the window, not in what the hidden toolbar leaves of it.
        .ignoresSafeArea()
        .darkModeBackground(.darkModePage)
        // Figma may be installed while this screen waits.
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            figmaInstalled = FigmodController.isFigmaInstalled
        }
    }

    /// A dot and a word in the state's colour: green for a Figma that is there, red for none.
    private var installedBadge: some View {
        HStack(spacing: 6) {
            Circle()
                .frame(width: 8, height: 8)
            Text(figmaInstalled ? "Installed" : "Not installed")
        }
        .foregroundStyle(figmaInstalled ? .green : .red)
    }
}
