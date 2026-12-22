import AppKit

/// What the user is asked before Figma is restarted under them. It may be in the middle of
/// something that a restart ends, an agent's task for one.
enum RestartQuestion {
    // Each with the Figmas that are open and restart.
    case enable([FigmaApp])
    case disable([FigmaApp])
    case quit([FigmaApp])
    /// Figmod is to run other Figma apps than it did.
    case switchFigma(to: FigmaChoice, restarting: [FigmaApp])

    @MainActor
    var alert: NSAlert {
        let alert = NSAlert()
        switch self {
        case .enable(let restarting):
            alert.messageText = "Enable Figmod?"
            alert.informativeText = Self.warning(restarting)
            alert.addButton(withTitle: "Enable")
        case .disable(let restarting):
            alert.messageText = "Disable Figmod?"
            alert.informativeText = Self.warning(restarting)
            alert.addButton(withTitle: "Disable")
        case .quit(let restarting):
            let names = Self.names(restarting)
            alert.messageText = "Quit Figmod?"
            alert.informativeText = "Quitting disables Figmod and restarts \(names). Anything running in \(restarting.count == 1 ? names : "them"), such as an agent’s task, will be interrupted."
            alert.addButton(withTitle: "Quit")
        case let .switchFigma(choice, restarting):
            alert.messageText = "Switch to \(choice.title)?"
            alert.informativeText = Self.warning(restarting)
            alert.addButton(withTitle: "Switch")
        }
        alert.addButton(withTitle: "Cancel")
        return alert
    }

    private static func names(_ figmas: [FigmaApp]) -> String {
        figmas.map(\.name).formatted(.list(type: .and))
    }

    private static func warning(_ restarting: [FigmaApp]) -> String {
        "\(names(restarting)) will restart. Anything running in \(restarting.count == 1 ? "it" : "them"), such as an agent’s task, will be interrupted."
    }
}
