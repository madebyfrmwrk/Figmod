import SwiftUI

/// The "Toolbar" page: the toolbar of Figma's design editor.
struct ToolbarView: View {
    @EnvironmentObject private var settings: InterfaceSettings
    @State private var isBrowsingPresets = false
    @State private var isAskingToReset = false

    var body: some View {
        PageLayout {
            PageSection {
                PageRow {
                    VStack(alignment: .leading, spacing: 12) {
                        // The buttons are beside the title where there is room and under it
                        // where there is not. Above the editor either way, which is long:
                        // under it they would be out of sight.
                        ViewThatFits(in: .horizontal) {
                            HStack(spacing: 12) {
                                toolsTitle.besideControl()
                                toolsButtons
                            }
                            VStack(alignment: .leading, spacing: 12) {
                                toolsTitle
                                toolsButtons
                            }
                        }
                        ToolbarEditor(
                            shown: $settings.toolbar,
                            withoutMenus: $settings.toolbarWithoutMenus,
                            withoutModes: $settings.toolbarWithoutModes,
                            message: shownMessage,
                            isMessageOnTop: settings.shownToolbarMessageSide == .top,
                            look: look
                        )
                    }
                }
            }

            PageSection {
                ToolbarPositionPickerRow(
                    selection: $settings.toolbarPosition,
                    isDocked: settings.isToolbarDocked,
                    spansEdge: settings.isToolbarDocked && settings.toolbarSpansEdge,
                    look: look
                )
                Divider()
                ToggleRow(
                    title: "Dock to edge",
                    subtitle: "Set the toolbar against the edge, with square corners.",
                    isOn: $settings.isToolbarDocked
                )
                if settings.isToolbarDocked {
                    Divider()
                    ToggleRow(
                        title: "Edge to edge",
                        subtitle: "Run the toolbar the whole length of the edge, with its tools in the middle.",
                        isOn: $settings.toolbarSpansEdge
                    )
                }
                Divider()
                ToggleRow(
                    title: "Respect rulers",
                    subtitle: "Keep the toolbar clear of Figma’s rulers while they are shown, and not over them.",
                    isOn: $settings.toolbarRespectsRulers
                )
            }

            PageSection {
                ToggleRow(
                    title: "Custom message",
                    subtitle: "Set the toolbar in a card, over a line of text.",
                    isOn: $settings.showsToolbarMessage
                )
                if settings.showsToolbarMessage {
                    Divider()
                    FieldRow(title: "Message", text: message)
                    Divider()
                    ToolbarMessageSidePickerRow(
                        selection: Binding(get: { settings.shownToolbarMessageSide }, set: { settings.toolbarMessageSide = $0 }),
                        stands: settings.toolbarPosition.stands,
                        look: look
                    )
                }
            }

            PageSection {
                ToggleRow(
                    title: "Hide toolbar",
                    subtitle: "Take the toolbar out of Figma’s window. Its tools keep their shortcuts, and everything set here is kept for when it is shown again.",
                    isOn: $settings.hidesToolbar
                )
            }
        }
        .navigationTitle("Toolbar")
        .sheet(isPresented: $isBrowsingPresets) {
            ToolbarPresetBrowser(look: look, current: ToolbarPreset.all.first(where: settings.isUsing)?.id) {
                settings.use($0)
            }
        }
        .alert("Reset the toolbar?", isPresented: $isAskingToReset) {
            Button("Reset", role: .destructive) { settings.resetToolbar() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Everything on this page goes back to its default: the toolbar’s tools, its position and the custom message, text included.")
        }
    }

    private var toolsTitle: RowTitle {
        RowTitle(
            title: "Tools",
            subtitle: "Drag tools to rearrange them, and out of the toolbar to hide them. Click one with a menu to show it without, or the mode switcher to choose its modes. Move stays first and the mode switcher last, where Figma keeps them."
        )
    }

    private var toolsButtons: some View {
        HStack(spacing: 8) {
            Button("Browse Presets") { isBrowsingPresets = true }
            Button("Reset to Default") { isAskingToReset = true }
                .disabled(settings.isToolbarDefault)
        }
        .glassButtonStyle()
    }

    private var look: FigmaLook {
        FigmaLook(theme: settings.theme, themeColor: settings.themeColor, accent: settings.accent, corners: settings.cornerRadius)
    }

    /// The message as Figma will show it: the proxy trims it, and takes an empty one for none.
    private var shownMessage: String? {
        let text = settings.toolbarMessage.trimmingCharacters(in: .whitespacesAndNewlines)
        return settings.showsToolbarMessage && !text.isEmpty ? text : nil
    }

    private var message: Binding<String> {
        Binding(
            get: { settings.toolbarMessage },
            set: { settings.toolbarMessage = String($0.prefix(InterfaceSettings.toolbarMessageLimit)) }
        )
    }
}
