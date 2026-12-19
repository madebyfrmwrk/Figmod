import SwiftUI

/// The "Figmod" page: what the app is, and app settings.
struct FigmodHomeView: View {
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

    var body: some View {
        PageLayout {
            HomeBanner()

            PageSection {
                PageRow {
                    HStack(spacing: 12) {
                        Image(nsImage: appIcon)
                            .resizable()
                            .frame(width: 48, height: 48)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Figmod")
                                .font(.headline)
                            Text("A UI and UX client mod for the Figma app.")
                                .foregroundStyle(.secondary)
                        }
                        Spacer(minLength: 12)
                        Text(versionString)
                            .foregroundStyle(.secondary)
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
            }

            PageSection {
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
        }
        .navigationTitle("Home")
    }
}
