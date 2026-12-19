import AppKit

/// What the user is asked before Figma is restarted under them. It may be in the middle of
/// something that a restart ends, an agent's task for one.
enum RestartQuestion {
    case enable
    case disable
    case quit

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
        }
        alert.addButton(withTitle: "Cancel")
        return alert
    }
}
