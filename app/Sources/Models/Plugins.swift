import Foundation

/// A plugin: something more the mod does to Figma, which the user turns on. Each is a folder
/// of the repository's `plugins/`, written by whoever thought of it, reviewed, and bundled
/// with the app: a manifest, and the stylesheet or script the proxy puts into Figma's pages.
/// The app reads the manifest alone, for what to call the plugin and which options to offer.
struct Plugin: Identifiable {
    /// Who wrote a plugin, by their name and their GitHub login.
    struct Author: Decodable {
        let name: String
        let github: String

        var profile: URL? { URL(string: "https://github.com/\(github)") }
    }

    /// A setting of a plugin's own: a switch, or a choice among a few.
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
        }

        let id: String
        let title: String
        let description: String?
        let kind: Kind

        private enum CodingKeys: String, CodingKey {
            case id, type, title, description, choices
            case standard = "default"
        }

        init(from decoder: Decoder) throws {
            let container = try decoder.container(keyedBy: CodingKeys.self)
            id = try container.decode(String.self, forKey: .id)
            title = try container.decode(String.self, forKey: .title)
            description = try container.decodeIfPresent(String.self, forKey: .description)
            switch try container.decode(String.self, forKey: .type) {
            case "boolean":
                kind = .boolean(default: try container.decode(Bool.self, forKey: .standard))
            case "select":
                kind = .select(
                    default: try container.decode(String.self, forKey: .standard),
                    choices: try container.decode([Choice].self, forKey: .choices)
                )
            default:
                throw DecodingError.dataCorruptedError(forKey: .type, in: container, debugDescription: "Not a kind of option")
            }
        }
    }

    /// The plugin's folder, which is what `settings.json` knows it by.
    let id: String
    let name: String
    let description: String
    let authors: [Author]
    let options: [Option]

    /// The plugins the app was built with, in the order of their ids: every folder of the
    /// bundle's `plugins` whose manifest reads. The proxy asks more of a manifest than its
    /// reading (`proxy/figmod-plugins.js`), and `scripts/check-plugins.js` holds every plugin
    /// in the repository to that.
    static let all: [Plugin] = {
        guard let folder = Bundle.main.resourceURL?.appendingPathComponent("plugins", isDirectory: true),
              let names = try? FileManager.default.contentsOfDirectory(atPath: folder.path) else { return [] }
        return names.sorted().compactMap { name in
            guard name.wholeMatch(of: /[a-z0-9]+(-[a-z0-9]+)*/) != nil,
                  let data = try? Data(contentsOf: folder.appendingPathComponent(name).appendingPathComponent("plugin.json")),
                  let manifest = try? JSONDecoder().decode(Manifest.self, from: data) else { return nil }
            return Plugin(id: name, name: manifest.name, description: manifest.description, authors: manifest.authors, options: manifest.options ?? [])
        }
    }()

    /// A plugin's `plugin.json`.
    private struct Manifest: Decodable {
        let name: String
        let description: String
        let authors: [Author]
        let options: [Option]?
    }
}

/// What an option of a plugin's is set to.
enum PluginValue: Equatable {
    case boolean(Bool)
    case choice(String)

    /// As `settings.json` has it. A string is asked for first: a number would pass for a switch.
    init?(json: Any) {
        if let choice = json as? String {
            self = .choice(choice)
        } else if let isOn = json as? Bool {
            self = .boolean(isOn)
        } else {
            return nil
        }
    }

    var json: Any {
        switch self {
        case .boolean(let isOn): isOn
        case .choice(let choice): choice
        }
    }
}

/// How the user has a plugin: on or off, and the options they have changed. The options are
/// kept while it is off.
struct PluginState: Equatable {
    var isEnabled = false
    var options: [String: PluginValue] = [:]
}
