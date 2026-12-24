import SwiftUI

/// What a version of Figmod changed, in the words of its release: `release-notes/<version>.md`,
/// the file `scripts/release.sh` gives the update feed, which shows it in Sparkle's window to
/// whoever is offered the update. The app is built with the same file, so that it can be read
/// again after the update, and with no network.
struct ReleaseNotes: Identifiable {
    let version: String
    /// What the release is, in a line: the notes' first line, where that is a heading. A
    /// release that has one is shown by itself after the update that brings it.
    let headline: String?
    /// The release's video on YouTube, by its id: a line of the notes that is a link to it
    /// and nothing else. The sheet has a button that opens it.
    let video: String?
    /// The notes themselves, a line a piece, without the two above.
    fileprivate let blocks: [Block]

    var id: String { version }

    /// Those of the version that is running, where the app was built with any.
    static let current: ReleaseNotes? = {
        guard let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String,
              let file = Bundle.main.url(forResource: version, withExtension: "md", subdirectory: "release-notes"),
              let text = try? String(contentsOf: file, encoding: .utf8) else { return nil }
        return ReleaseNotes(version: version, text: text)
    }()

    /// A piece of the notes, of the three kinds they are written in.
    fileprivate enum Block {
        case heading(String), item(String), paragraph(String)

        /// A line a piece: one that begins "- " an item of a list, one that begins "#" a
        /// heading, any other a paragraph.
        init(line: Substring) {
            if line.hasPrefix("- ") {
                self = .item(String(line.dropFirst(2)))
            } else if let heading = line.wholeMatch(of: /#+\s+(.+)/) {
                self = .heading(String(heading.1))
            } else {
                self = .paragraph(String(line))
            }
        }

        /// The video a paragraph links to, where the link is all of it.
        var video: String? {
            guard case let .paragraph(words) = self,
                  let link = words.wholeMatch(of: #/\[[^\]]+\]\(https://(?:youtu\.be/|www\.youtube\.com/watch\?v=)([\w-]{11})\)/#)
            else { return nil }
            return String(link.1)
        }
    }

    init(version: String, text: String) {
        var blocks = text.split(whereSeparator: \.isNewline).map(Block.init)
        if case let .heading(words) = blocks.first {
            headline = words
            blocks.removeFirst()
        } else {
            headline = nil
        }
        if let index = blocks.firstIndex(where: { $0.video != nil }) {
            video = blocks.remove(at: index).video
        } else {
            video = nil
        }
        self.version = version
        self.blocks = blocks
    }
}

/// A version's release notes, in a sheet: the release's hero, and under it what it changed.
/// The Figmod page opens it, and the window does by itself after an update.
struct ReleaseNotesSheet: View {
    let notes: ReleaseNotes

    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    private static let margin: CGFloat = 20
    private static let width: CGFloat = 560
    /// The most the notes take before they scroll.
    private static let maxHeight: CGFloat = 380

    var body: some View {
        VStack(spacing: 0) {
            ReleaseHero(notes: notes)
            VStack(alignment: .leading, spacing: Self.margin) {
                ScrollView {
                    VStack(alignment: .leading, spacing: 10) {
                        ForEach(Array(notes.blocks.enumerated()), id: \.offset) { _, block in
                            switch block {
                            case let .heading(words):
                                Text(Self.marked(words))
                                    .font(.headline)
                            case let .item(words):
                                HStack(alignment: .firstTextBaseline, spacing: 8) {
                                    Text("•")
                                        .foregroundStyle(.secondary)
                                    Text(Self.marked(words))
                                }
                            case let .paragraph(words):
                                Text(Self.marked(words))
                            }
                        }
                    }
                    .lineSpacing(2)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .frame(maxHeight: Self.maxHeight)
                .fixedSize(horizontal: false, vertical: true)
                HStack {
                    Spacer()
                    if let video = notes.video, let page = URL(string: "https://www.youtube.com/watch?v=\(video)") {
                        Button("Watch Video") { openURL(page) }
                    }
                    Button("Done") { dismiss() }
                        .keyboardShortcut(.defaultAction)
                }
            }
            .padding(Self.margin)
        }
        .frame(width: Self.width)
        .onExitCommand { dismiss() }
    }

    /// A line's words with what Markdown marks within a line: bold, italic, code and links.
    private static func marked(_ words: String) -> AttributedString {
        (try? AttributedString(markdown: words)) ?? AttributedString(words)
    }
}
