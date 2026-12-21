import SwiftUI

/// What a version of Figmod changed, in the words of its release: `release-notes/<version>.md`,
/// the file `scripts/release.sh` gives the update feed, which shows it in Sparkle's window to
/// whoever is offered the update. The app is built with the same file, so that it can be read
/// again after the update, and with no network.
struct ReleaseNotes {
    let version: String
    let text: String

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
    }

    /// A line a piece: one that begins "- " an item of a list, one that begins "#" a heading,
    /// any other a paragraph.
    fileprivate var blocks: [Block] {
        text.split(whereSeparator: \.isNewline).map { line in
            if line.hasPrefix("- ") {
                .item(String(line.dropFirst(2)))
            } else if let heading = line.wholeMatch(of: /#+\s+(.+)/) {
                .heading(String(heading.1))
            } else {
                .paragraph(String(line))
            }
        }
    }
}

/// A version's release notes, in a sheet.
struct ReleaseNotesSheet: View {
    let notes: ReleaseNotes

    @Environment(\.dismiss) private var dismiss

    private static let margin: CGFloat = 20
    private static let width: CGFloat = 470
    /// The most the notes take before they scroll.
    private static let maxHeight: CGFloat = 380

    var body: some View {
        VStack(alignment: .leading, spacing: Self.margin) {
            Text("What’s new in Figmod \(notes.version)")
                .font(.headline)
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
                Button("Done") { dismiss() }
                    .keyboardShortcut(.defaultAction)
            }
        }
        .padding(Self.margin)
        .frame(width: Self.width)
        .onExitCommand { dismiss() }
    }

    /// A line's words with what Markdown marks within a line: bold, italic, code and links.
    private static func marked(_ words: String) -> AttributedString {
        (try? AttributedString(markdown: words)) ?? AttributedString(words)
    }
}
