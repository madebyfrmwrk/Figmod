import AppKit

/// A plugin: something more the mod does to Figma, which the user turns on. Each is a folder
/// of the repository's `plugins/`, written by whoever thought of it, reviewed, and bundled
/// with the app: a manifest, and the stylesheet or script the proxy puts into Figma's pages.
/// The app reads the manifest, for what to call the plugin and which options to offer, and
/// the picture of it beside the manifest.
struct Plugin: Identifiable {
    /// The project's own account on GitHub: a plugin with it among its authors is the
    /// project's, and is marked so.
    private static let project = "madebyfrmwrk"

    /// Who wrote a plugin, by their name and their GitHub login.
    struct Author: Decodable {
        let name: String
        let github: String

        var profile: URL? { URL(string: "https://github.com/\(github)") }
    }

    /// A setting of a plugin's own: a switch, a choice among a few, or a short text.
    struct Option: Decodable, Identifiable {
        struct Choice: Decodable, Identifiable {
            let value: String
            let title: String

            var id: String { value }
        }

        /// What an option is, with the value it has until the user gives it another.
        enum Kind {
            case boolean(default: Bool)
            case select(default: String, choices: [Choice])
            case text(default: String, placeholder: String?)
        }

        /// When an option is offered: while another, a choice before it, is one of these.
        struct Condition: Decodable {
            let option: String
            let values: [String]

            private enum CodingKeys: String, CodingKey {
                case option
                case values = "is"
            }
        }

        /// The most a text holds, which is what the proxy takes (`TEXT_LENGTH`).
        static let textLimit = 32

        let id: String
        let title: String
        let description: String?
        let kind: Kind
        let condition: Condition?

        private enum CodingKeys: String, CodingKey {
            case id, type, title, description, choices, placeholder
            case standard = "default"
            case condition = "when"
        }

        init(from decoder: Decoder) throws {
            let container = try decoder.container(keyedBy: CodingKeys.self)
            id = try container.decode(String.self, forKey: .id)
            title = try container.decode(String.self, forKey: .title)
            description = try container.decodeIfPresent(String.self, forKey: .description)
            condition = try container.decodeIfPresent(Condition.self, forKey: .condition)
            switch try container.decode(String.self, forKey: .type) {
            case "boolean":
                kind = .boolean(default: try container.decode(Bool.self, forKey: .standard))
            case "select":
                kind = .select(
                    default: try container.decode(String.self, forKey: .standard),
                    choices: try container.decode([Choice].self, forKey: .choices)
                )
            case "text":
                kind = .text(
                    default: try container.decode(String.self, forKey: .standard),
                    placeholder: try container.decodeIfPresent(String.self, forKey: .placeholder)
                )
            default:
                throw DecodingError.dataCorruptedError(forKey: .type, in: container, debugDescription: "Not a kind of option")
            }
        }
    }

    /// Where in Figma a plugin does its work, which the Plugins page filters by: what the
    /// website lists the plugins under, in its order. The last is every plugin whose manifest
    /// names none.
    enum Category: String, CaseIterable, Identifiable, Decodable {
        case layers, design, export, text, tabs, other

        var id: Self { self }

        var title: String {
            switch self {
            case .layers: "Layers and pages"
            case .design: "Design panel"
            case .export: "Export"
            case .text: "Text and fonts"
            case .tabs: "Tabs"
            case .other: "Everything else"
            }
        }
    }

    /// The version of the app that is running.
    static let release = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""

    /// The plugin's folder, which is what `settings.json` knows it by.
    let id: String
    let name: String
    let description: String
    let category: Category
    let authors: [Author]
    let options: [Option]
    /// The release of the app the plugin first came in. The plugins that were there before
    /// releases were noted have none.
    let since: String?
    /// What the plugin does, shown on a piece of Figma: `preview.png` in its folder, made by
    /// `scripts/plugin-preview.sh`. A plugin can be without one.
    let preview: NSImage?

    /// Whether the project itself wrote the plugin.
    var isVerified: Bool {
        authors.contains { $0.github.caseInsensitiveCompare(Self.project) == .orderedSame }
    }

    /// Whether the plugin is new: its release is the one running. A build made before the
    /// version is raised has the coming release's plugins as new too.
    var isNew: Bool {
        guard let since else { return false }
        return since.compare(Self.release, options: .numeric) != .orderedAscending
    }

    /// The plugins the app was built with, those of the latest release first and in the order
    /// of their ids within one: every folder of the bundle's `plugins` whose manifest reads.
    /// The proxy asks more of a manifest than its reading (`proxy/figmod-plugins.js`), and
    /// `scripts/check-plugins.js` holds every plugin in the repository to that.
    static let all: [Plugin] = {
        guard let folder = Bundle.main.resourceURL?.appendingPathComponent("plugins", isDirectory: true),
              let names = try? FileManager.default.contentsOfDirectory(atPath: folder.path) else { return [] }
        let plugins: [Plugin] = names.compactMap { name in
            let plugin = folder.appendingPathComponent(name, isDirectory: true)
            guard name.wholeMatch(of: /[a-z0-9]+(-[a-z0-9]+)*/) != nil,
                  let data = try? Data(contentsOf: plugin.appendingPathComponent("plugin.json")),
                  let manifest = try? JSONDecoder().decode(Manifest.self, from: data) else { return nil }
            return Plugin(
                id: name,
                name: manifest.name,
                description: manifest.description,
                category: manifest.category ?? .other,
                authors: manifest.authors,
                options: manifest.options ?? [],
                since: manifest.since,
                preview: NSImage(contentsOf: plugin.appendingPathComponent("preview.png"))
            )
        }
        return plugins.sorted { one, other in
            let order = (one.since ?? "").compare(other.since ?? "", options: .numeric)
            return order == .orderedDescending || order == .orderedSame && one.id < other.id
        }
    }()

    /// A plugin's `plugin.json`.
    private struct Manifest: Decodable {
        let name: String
        let description: String
        let category: Category?
        let authors: [Author]
        let options: [Option]?
        let since: String?
    }
}

/// What an option of a plugin's is set to: a switch, or a string, which is a choice's value
/// or a text.
enum PluginValue: Equatable {
    case boolean(Bool)
    case string(String)

    /// As `settings.json` has it. A string is asked for first: a number would pass for a switch.
    init?(json: Any) {
        if let string = json as? String {
            self = .string(string)
        } else if let isOn = json as? Bool {
            self = .boolean(isOn)
        } else {
            return nil
        }
    }

    var json: Any {
        switch self {
        case .boolean(let isOn): isOn
        case .string(let string): string
        }
    }
}

/// How the user has a plugin: on or off, and the options they have changed. The options are
/// kept while it is off.
struct PluginState: Equatable {
    var isEnabled = false
    var options: [String: PluginValue] = [:]
}
