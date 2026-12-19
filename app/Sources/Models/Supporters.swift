import Foundation

/// Someone who sponsors the project on GitHub and lets it be known: a person or an
/// organization, by their GitHub name.
struct Supporter: Identifiable, Hashable, Codable {
    let login: String
    let avatar: URL

    var id: String { login }

    var profile: URL {
        URL(string: "https://github.com/\(login)") ?? Supporters.sponsorsURL
    }
}

/// The project's supporters, as its GitHub Sponsors page lists them: those sponsoring now and
/// those who did before.
///
/// GitHub has no public API for them, so they are read from the list its own page loads, a
/// piece of HTML at a time: a link and a picture for each, and where there are more, the
/// address of the next piece. Only sponsors who chose to be shown are in it. The last list
/// read is kept on disk, for the page to open with and for when GitHub cannot be reached.
@MainActor
final class Supporters: ObservableObject {
    nonisolated static let sponsorsURL = URL(string: "https://github.com/sponsors/madebyfrmwrk")!

    @Published private(set) var current: [Supporter] = []
    @Published private(set) var past: [Supporter] = []
    @Published private(set) var isLoading = false
    /// Whether the last reading failed. What was read before it is still shown.
    @Published private(set) var hasFailed = false

    /// When the lists were last read. The app's, not this object's: the page that owns one of
    /// these is made again each time it is shown.
    private static var lastRead: Date?

    /// The least time between two readings, so that going back and forth between pages does
    /// not ask GitHub each time.
    private static let interval: TimeInterval = 600

    init() {
        guard let data = try? Data(contentsOf: Self.fileURL),
              let lists = try? JSONDecoder().decode(Lists.self, from: data) else { return }
        current = lists.current
        past = lists.past
    }

    /// Read the lists again, unless they were read a moment ago.
    func refresh() async {
        guard !isLoading else { return }
        if let lastRead = Self.lastRead, Date().timeIntervalSince(lastRead) < Self.interval { return }
        isLoading = true
        defer { isLoading = false }
        do {
            async let active = Self.read(filter: "active")
            async let inactive = Self.read(filter: "inactive")
            let lists = Lists(current: try await active, past: try await inactive)
            current = lists.current
            past = lists.past
            hasFailed = false
            Self.lastRead = Date()
            try? JSONEncoder().encode(lists).write(to: Self.fileURL, options: .atomic)
        } catch {
            hasFailed = true
        }
    }

    private struct Lists: Codable {
        let current: [Supporter]
        let past: [Supporter]
    }

    private static let fileURL = URL.applicationSupportDirectory
        .appending(path: "Figmod", directoryHint: .isDirectory)
        .appending(path: "supporters.json")

    // MARK: - Reading GitHub's list

    /// How large a picture is asked for, in pixels: twice the page's 48pt, for a Retina display.
    private nonisolated static let avatarPixels = 96

    /// The most pieces of one list that are read: 54 sponsors a piece of the current list, 18
    /// of the past one.
    private nonisolated static let pageLimit = 200

    /// One of the page's two lists, "active" or "inactive", every piece of it.
    private nonisolated static func read(filter: String) async throws -> [Supporter] {
        let first = sponsorsURL
            .appending(path: "sponsors_partial")
            .appending(queryItems: [URLQueryItem(name: "filter", value: filter)])
        var list: [Supporter] = []
        var seen: Set<String> = []
        var next: URL? = first
        var read: Set<URL> = []
        while let url = next, read.count < pageLimit, read.insert(url).inserted {
            var request = URLRequest(url: url)
            // GitHub's own page asks for the list this way.
            request.setValue("XMLHttpRequest", forHTTPHeaderField: "X-Requested-With")
            let (data, response) = try await URLSession.shared.data(for: request)
            guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
            let html = String(decoding: data, as: UTF8.self)
            // A list with nobody in it is an empty answer. Anything else that is not a piece
            // of the list (a sign-in page, a list GitHub has changed the form of) is a failed
            // reading, so that it does not pass for "no supporters" and take the place of the
            // lists kept on disk. Every piece has this mark on its first sponsor.
            guard html.isEmpty || html.contains("data-pagination-src=") else { throw URLError(.cannotParseResponse) }
            for supporter in supporters(in: html) where seen.insert(supporter.login).inserted {
                list.append(supporter)
            }
            // An address already read ends it: a list that pointed back at itself would
            // otherwise be read until the limit.
            next = nextPiece(in: html, after: first)
        }
        return list
    }

    /// Each sponsor in a piece of the list: `<a href="/name"><img class="avatar" src="…"
    /// alt="@name">`.
    nonisolated static func supporters(in html: String) -> [Supporter] {
        html.matches(of: /<img class="avatar[^"]*" src="([^"]+)"[^>]*alt="@([A-Za-z0-9-]+)"/).compactMap { match in
            // The list's pictures are 60px, for GitHub's 30pt. Asked for larger, for the page's.
            let address = unescaped(match.1).replacing(/([?&]s=)\d+/) { "\($0.1)\(avatarPixels)" }
            guard let avatar = URL(string: address), avatar.host() == "avatars.githubusercontent.com" else { return nil }
            return Supporter(login: String(match.2), avatar: avatar)
        }
    }

    /// Where the next piece of the list is, which the first sponsor of a piece is marked with:
    /// `data-pagination-src=/sponsors/…/sponsors_partial?filter=active&amp;page=2`, and empty
    /// on the last. Followed only while it is the same list on GitHub.
    nonisolated static func nextPiece(in html: String, after first: URL) -> URL? {
        guard let match = html.firstMatch(of: /data-pagination-src=["']?([^\s"'>]+)/),
              let url = URL(string: unescaped(match.1), relativeTo: first)?.absoluteURL,
              url.scheme == "https", url.host() == first.host(), url.path() == first.path() else { return nil }
        return url
    }

    private nonisolated static func unescaped(_ text: Substring) -> String {
        text.replacingOccurrences(of: "&amp;", with: "&")
    }
}
