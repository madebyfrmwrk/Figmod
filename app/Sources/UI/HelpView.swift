import SwiftUI

/// The "Help & Feedback" page: what to do when something is not as expected, what Figmod
/// cannot do, and which version this is.
struct HelpView: View {
    private static let websiteURL = URL(string: "https://figmod.dev")!
    private static let repositoryURL = URL(string: "https://github.com/madebyfrmwrk/Figmod")!

    private var version: String {
        Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0.1"
    }

    /// A new issue on GitHub, with the versions a report is asked for first already in it.
    private var issueURL: URL {
        let system = ProcessInfo.processInfo.operatingSystemVersionString
        let body = "\n\n---\nFigmod \(version)\nmacOS \(system)"
        return Self.repositoryURL
            .appending(path: "issues/new")
            .appending(queryItems: [URLQueryItem(name: "body", value: body)])
    }

    var body: some View {
        PageLayout {
            PageSection {
                PageRow {
                    HStack(spacing: 12) {
                        RowTitle(
                            title: "Found a problem, or want something added?",
                            subtitle: "Open an issue on GitHub. Your Figmod and macOS versions are filled in for you."
                        )
                        Spacer(minLength: 0)
                        Link("Create an Issue", destination: issueURL)
                            .glassButtonStyle(prominent: true)
                    }
                }
            }

            PageSection("Troubleshooting") {
                rows(Self.troubleshooting)
            }

            PageSection("Known limits") {
                rows(Self.limits)
            }

            PageSection("About") {
                PageRow {
                    HStack {
                        Text("Version")
                        Spacer(minLength: 0)
                        Text(version)
                            .foregroundStyle(.secondary)
                            .textSelection(.enabled)
                        Button("Check for Updates…") { Updater.shared.checkForUpdates() }
                    }
                }
                Divider()
                link("Website", "figmod.dev", Self.websiteURL)
                Divider()
                link("Source code", "GitHub", Self.repositoryURL)
            }
        }
        .navigationTitle("Help & Feedback")
    }

    private func rows(_ topics: [Topic]) -> some View {
        ForEach(topics) { topic in
            if topic.id != topics.first?.id {
                Divider()
            }
            PageRow {
                RowTitle(title: topic.title, subtitle: topic.text)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }

    private func link(_ title: String, _ name: String, _ url: URL) -> some View {
        PageRow {
            HStack {
                Text(title)
                Spacer(minLength: 0)
                Link(name, destination: url)
            }
        }
    }

    /// A question and its answer.
    private struct Topic: Identifiable {
        let title: String
        let text: String

        var id: String { title }
    }

    private static let troubleshooting = [
        Topic(
            title: "Figma did not come back after I enabled Figmod",
            text: "Open Figma yourself. While Figmod says “Waiting for Figma”, it restarts Figma through itself as soon as Figma opens."
        ),
        Topic(
            title: "My changes do not show in Figma",
            text: "Check that the top of this window says “Running with Figmod”."
        ),
        Topic(
            title: "A theme does nothing",
            text: "Themes are for Figma’s dark mode, in the design editor. Choosing a theme switches Figma to dark mode once a file is open. If you have set Figma to light since, set it back to dark."
        ),
        Topic(
            title: "The round handles on a shape kept their old color",
            text: "Figma takes their color once. After you change the accent or selection color, press Reload on the notice that appears on that page."
        ),
        Topic(
            title: "I want Figma as it was",
            text: "Press Disable Figmod at the top of this window. Figma restarts without the mod, and nothing in the Figma app itself was ever changed."
        ),
    ]

    private static let limits = [
        Topic(
            title: "Design editor only",
            text: "Themes, the accent color and the toolbar are for Figma Design. FigJam, Slides and Dev Mode keep Figma’s own look."
        ),
        Topic(
            title: "Text size stops at 16",
            text: "Only the text grows. Figma’s rows and fields keep their sizes, and larger text would be cut off in them."
        ),
        Topic(
            title: "Guides cannot be thicker",
            text: "Figma draws a guide one pixel wide, at half the strength of its color. A brighter color is what makes it stand out."
        ),
        Topic(
            title: "Hidden AI features are not turned off",
            text: "They are not shown in the places their rows name. They stay available on your Figma account, and their keyboard shortcuts still work."
        ),
        Topic(
            title: "What a setup does not carry",
            text: "A .figmod file has your settings for Figma. It does not have your favorite fonts, which Figma keeps, or how Figmod runs on this Mac: opening at login, the menu bar icon and enabling at launch."
        ),
        Topic(
            title: "Large cursors near the window’s edge",
            text: "A cursor larger than 32 points is replaced by the system’s arrow where it would reach past the edge of Figma’s window."
        ),
    ]
}
