import AppKit
import SwiftUI

/// Keeps the sidebar's list from taking key focus, so its selection is always the system's
/// grey one.
///
/// A list that holds key focus draws its selected row in the accent colour; one that does not
/// draws it grey. The user wants the grey. `refusesFirstResponder` gets it by construction: the
/// table can never hold focus, so no click turns the row blue. Selecting by click is untouched.
/// Walking the rows with the arrow keys goes with the focus.
///
/// Placed in the list's `background`, from where it finds the table SwiftUI built.
struct SidebarFocusRefusal: NSViewRepresentable {
    func makeNSView(context: Context) -> NSView { Finder() }
    func updateNSView(_ nsView: NSView, context: Context) {}

    private final class Finder: NSView {
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            // Runs again on every attach, which covers a table rebuilt when the sidebar is
            // collapsed and shown again.
            if window != nil { apply() }
        }

        /// A background view sits beside the list, not inside it, and the table may not exist
        /// yet when this view is attached: hence the search outwards, and the bounded retry a
        /// turn of the run loop apart.
        private func apply(attempt: Int = 0) {
            guard let table = nearestTable() else {
                guard attempt < 20 else { return }
                DispatchQueue.main.async { [weak self] in self?.apply(attempt: attempt + 1) }
                return
            }
            table.refusesFirstResponder = true
            // If the list took focus before this ran, take it away once. From here the refusal
            // holds by itself.
            if table.window?.firstResponder === table {
                table.window?.makeFirstResponder(nil)
            }
        }

        private func nearestTable() -> NSTableView? {
            var ancestor = superview
            while let root = ancestor {
                if let table = Self.descendantTable(of: root) { return table }
                ancestor = root.superview
            }
            return nil
        }

        private static func descendantTable(of view: NSView) -> NSTableView? {
            if let table = view as? NSTableView { return table }
            for subview in view.subviews {
                if let table = descendantTable(of: subview) { return table }
            }
            return nil
        }
    }
}
