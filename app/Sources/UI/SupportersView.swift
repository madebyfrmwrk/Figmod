import SwiftUI

/// The "Supporters" page: the people and organizations who sponsor the project on GitHub, as
/// its Sponsors page shows them, and a way to become one.
struct SupportersView: View {
    @StateObject private var supporters = Supporters()

    var body: some View {
        PageLayout {
            PageSection {
                PageRow {
                    HStack(spacing: 12) {
                        RowTitle(
                            title: "Figmod is free, and its supporters keep it going",
                            subtitle: "Sponsor the project on GitHub and your picture joins the ones here."
                        )
                        Spacer(minLength: 0)
                        Link("Become a Supporter", destination: Supporters.sponsorsURL)
                            .glassButtonStyle(prominent: true)
                            .tint(.pink)
                    }
                }
            }

            SupporterList(title: "Current supporters", supporters: supporters.current, note: note)
            if !supporters.past.isEmpty {
                SupporterList(title: "Past supporters", supporters: supporters.past, note: nil)
            }
        }
        .navigationTitle("Supporters")
        .task { await supporters.refresh() }
    }

    /// What stands in for the current supporters while there are none to show, or under them
    /// when the list could not be read again.
    private var note: String? {
        if supporters.hasFailed {
            return supporters.current.isEmpty ? "GitHub could not be reached." : "GitHub could not be reached. This is the list as it was last read."
        }
        guard supporters.current.isEmpty else { return nil }
        return supporters.isLoading ? "Loading…" : "No supporters yet. Be the first."
    }
}

/// One of the page's lists: its title, and the pictures on the page itself, as GitHub has
/// them. A long list shows its first rows and a button for the rest.
private struct SupporterList: View {
    let title: String
    let supporters: [Supporter]
    let note: String?
    @State private var showsAll = false

    /// How many are shown before the rest are asked for: one piece of GitHub's own list.
    private static let limit = 54

    var body: some View {
        PlainSection(title) {
            if !supporters.isEmpty {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: SupporterAvatar.size), spacing: 8)], alignment: .leading, spacing: 8) {
                    ForEach(showsAll ? supporters : Array(supporters.prefix(Self.limit))) { supporter in
                        SupporterAvatar(supporter: supporter)
                    }
                }
                if supporters.count > Self.limit, !showsAll {
                    Button("Show All \(supporters.count)") { showsAll = true }
                        .glassButtonStyle()
                }
            }
            if let note {
                Text(note)
                    .font(.rowSubtitle)
                    .foregroundStyle(.secondary)
            }
        }
    }
}

/// A supporter's picture, round as GitHub shows it, which opens their GitHub page.
private struct SupporterAvatar: View {
    static let size: CGFloat = 48

    let supporter: Supporter

    var body: some View {
        Link(destination: supporter.profile) {
            AsyncImage(url: supporter.avatar) { image in
                image.resizable().scaledToFill()
            } placeholder: {
                Color.primary.opacity(0.08)
            }
            .frame(width: Self.size, height: Self.size)
            .clipShape(Circle())
            .overlay(Circle().strokeBorder(.primary.opacity(0.12), lineWidth: 1))
            .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .help(supporter.login)
        .accessibilityLabel(supporter.login)
    }
}
