import SwiftUI

extension String {
    /// The text with every place it has what is searched for in the system's colour for a
    /// found word, as a search finds it: whatever its case or accents.
    func marked(_ sought: String) -> AttributedString {
        var marked = AttributedString(self)
        var rest = marked.startIndex..<marked.endIndex
        while !sought.isEmpty, let found = marked[rest].range(of: sought, options: [.caseInsensitive, .diacriticInsensitive]) {
            marked[found].backgroundColor = Color(nsColor: .findHighlightColor)
            marked[found].foregroundColor = .black
            rest = found.upperBound..<marked.endIndex
        }
        return marked
    }
}
