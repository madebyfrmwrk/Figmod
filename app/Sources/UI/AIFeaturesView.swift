import SwiftUI

/// The "AI Features" page: which of Figma's AI features are shown. One switch hides all of
/// them, and under it each has its own.
struct AIFeaturesView: View {
    @EnvironmentObject private var settings: InterfaceSettings

    var body: some View {
        PageLayout {
            PageSection {
                ToggleRow(
                    title: "Hide all AI features",
                    subtitle: "Hide every feature below, each where its row says.",
                    isOn: $settings.hidesAI
                )
            }

            PageSection("Features", footer: "A feature that is hidden is not shown where its row says. It is not turned off for your Figma account.") {
                ForEach(FigmaAIFeature.allCases) { feature in
                    if feature != FigmaAIFeature.allCases.first {
                        Divider()
                    }
                    ToggleRow(title: feature.title, subtitle: feature.subtitle, isOn: isShown(feature))
                }
            }
        }
        .navigationTitle("AI Features")
    }

    /// Whether a feature is shown, which none is while all are hidden. Showing one of them
    /// then ends that: the rest stay hidden, each by itself.
    private func isShown(_ feature: FigmaAIFeature) -> Binding<Bool> {
        Binding {
            !settings.hidesAI && !settings.hiddenAIFeatures.contains(feature)
        } set: { isShown in
            if settings.hidesAI {
                settings.hiddenAIFeatures = Set(FigmaAIFeature.allCases)
                settings.hidesAI = false
            }
            if isShown {
                settings.hiddenAIFeatures.remove(feature)
            } else {
                settings.hiddenAIFeatures.insert(feature)
            }
        }
    }
}

private extension FigmaAIFeature {
    var title: String {
        switch self {
        case .agents: return "Agents"
        case .canvasAgents: return "Agents on canvas"
        case .suggestions: return "Tool suggestions"
        case .imageTools: return "Image tools"
        case .textTools: return "Text tools"
        case .renameLayers: return "Rename layers"
        case .addInteractions: return "Add interactions"
        case .visualSearch: return "Visual search"
        case .make: return "Figma Make"
        case .mcp: return "Figma MCP"
        case .balance: return "AI balance"
        case .homePrompt: return "Prompt on Home"
        }
    }

    /// Where the feature is hidden.
    var subtitle: String {
        switch self {
        case .agents:
            return "The Agents button in the left sidebar and the panel it opens, the agent in the Actions panel, and its sound switch in Figma’s Preferences."
        case .canvasAgents:
            return "The agent’s mark beside what is selected on the canvas. Figmod turns Figma’s own preference for it off, and back on."
        case .suggestions:
            return "Figma’s suggestions of an AI tool for what you are working on. Figmod turns Figma’s own preference for them off, and back on."
        case .imageTools:
            return "Make an image, Remove background and the other image tools, in the Actions panel and over the toolbar when an image is selected."
        case .textTools:
            return "Rewrite, Shorten, Translate and Replace content in the Actions panel."
        case .renameLayers:
            return "In the Actions panel and in a layer’s menu."
        case .addInteractions:
            return "In the Actions panel, and Prototype with Agent in the Prototype tab."
        case .visualSearch:
            return "Finding more like a layer or an image, in the Actions panel, a layer’s menu and the image tools’ More menu."
        case .make:
            return "Send to Figma Make and Build this with code, in the Actions panel, a layer’s menu and the Object menu."
        case .mcp:
            return "The MCP section of the Design panel."
        case .balance:
            return "The credits you have left, in Figma’s main menu."
        case .homePrompt:
            return "The box at the top of Home that asks you to describe what you want to build."
        }
    }
}
