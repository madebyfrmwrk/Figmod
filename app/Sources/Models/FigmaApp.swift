import AppKit

/// A Figma desktop app that Figmod can run through itself: Figma, or its beta. The beta is
/// the same shell under another name and bundle id, with a profile of its own, so the two
/// can be open at once (both read on one Mac, 22 December 2026).
enum FigmaApp: String, CaseIterable, Identifiable {
    case figma = "com.figma.Desktop"
    case beta = "com.figma.DesktopBeta"

    var id: String { rawValue }
    var bundleID: String { rawValue }

    /// Its name: the user's for it, its process's and its windows' owner's.
    var name: String {
        switch self {
        case .figma: "Figma"
        case .beta: "Figma Beta"
        }
    }

    /// Where it is on this Mac, or nil.
    var url: URL? {
        NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundleID)
    }

    var isRunning: Bool {
        !NSRunningApplication.runningApplications(withBundleIdentifier: bundleID).isEmpty
    }

    /// The ones on this Mac, Figma first.
    static var installed: [FigmaApp] {
        allCases.filter { $0.url != nil }
    }
}

/// Which of the Figma apps on this Mac Figmod runs: every one of them, or one alone.
enum FigmaChoice: Hashable {
    case all
    case only(FigmaApp)

    /// What the choice is called where it is made.
    var title: String {
        switch self {
        case .all: "All versions"
        case .only(let figma): figma.name
        }
    }
}
