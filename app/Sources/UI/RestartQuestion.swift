import AppKit

/// What the user is asked before Figma is restarted under them. It may be in the middle of
/// something that a restart ends, an agent's task for one.
enum RestartQuestion {
    case enable
    case disable
    case quit
    /// Figmod is to run another Figma. `restarting` are the ones that are open and restart.
    case switchFigma(to: FigmaApp, restarting: [FigmaApp])

    @MainActor
    var alert: NSAlert {
        let alert = NSAlert()
        switch self {
        case .enable:
            alert.messageText = "Enable Figmod?"
            alert.informativeText = "Figma will restart. Anything running in it, such as an agent’s task, will be interrupted."
            alert.addButton(withTitle: "Enable")
        case .disable:
            alert.messageText = "Disable Figmod?"
            alert.informativeText = "Figma will restart. Anything running in it, such as an agent’s task, will be interrupted."
            alert.addButton(withTitle: "Disable")
        case .quit:
            alert.messageText = "Quit Figmod?"
            alert.informativeText = "Quitting disables Figmod and restarts Figma. Anything running in Figma, such as an agent’s task, will be interrupted."
            alert.addButton(withTitle: "Quit")
        case let .switchFigma(app, restarting):
            alert.messageText = "Switch to \(app.name)?"
            alert.informativeText = "\(restarting.map(\.name).formatted(.list(type: .and))) will restart. Anything running in \(restarting.count == 1 ? "it" : "them"), such as an agent’s task, will be interrupted."
            alert.addButton(withTitle: "Switch")
        }
        alert.addButton(withTitle: "Cancel")
        return alert
    }
}
