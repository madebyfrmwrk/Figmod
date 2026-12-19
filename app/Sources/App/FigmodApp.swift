import SwiftUI

@main
struct FigmodApp: App {
    @NSApplicationDelegateAdaptor(FigmodAppDelegate.self) var appDelegate

    var body: some Scene {
        // The app's only real window is the main window, created by the delegate. This scene
        // exists so the standard menu commands resolve; its blank window is closed at launch.
        // Only Check for Updates, Quit, Close and the Edit menu are kept.
        Settings { EmptyView() }
            .commandsRemoved()
            .commands {
                CommandGroup(replacing: .appInfo) {
                    Button("Check for Updates…") { Updater.shared.checkForUpdates() }
                }
                CommandGroup(replacing: .appTermination) {
                    Button("Quit Figmod") { NSApp.terminate(nil) }
                        .keyboardShortcut("q")
                }
                CommandGroup(replacing: .newItem) {
                    Button("Close") { NSApp.keyWindow?.performClose(nil) }
                        .keyboardShortcut("w")
                }
                EditCommands()
            }
    }
}

/// The Edit menu. A text field has its cut, copy, paste, select all and undo from this menu's
/// key equivalents and from nowhere else: without the menu, ⌘V in a field does nothing. Each
/// goes down the responder chain, as the standard items do, to whatever is being edited.
private struct EditCommands: Commands {
    var body: some Commands {
        CommandGroup(replacing: .undoRedo) {
            Button("Undo") { send(Selector(("undo:"))) }
                .keyboardShortcut("z")
            Button("Redo") { send(Selector(("redo:"))) }
                .keyboardShortcut("z", modifiers: [.command, .shift])
        }
        CommandGroup(replacing: .pasteboard) {
            Button("Cut") { send(#selector(NSText.cut(_:))) }
                .keyboardShortcut("x")
            Button("Copy") { send(#selector(NSText.copy(_:))) }
                .keyboardShortcut("c")
            Button("Paste") { send(#selector(NSText.paste(_:))) }
                .keyboardShortcut("v")
            Button("Select All") { send(#selector(NSText.selectAll(_:))) }
                .keyboardShortcut("a")
        }
    }

    private func send(_ action: Selector) {
        NSApp.sendAction(action, to: nil, from: nil)
    }
}
