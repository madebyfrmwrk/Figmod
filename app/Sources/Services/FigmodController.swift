import AppKit

/// What Figmod is doing to Figma, for the UI. The work itself is `ProxyEngine`'s.
///
/// Once enabled, Figma is modded whenever it runs. It can go by itself (quit, a crash, a relaunch
/// after an update or a changed setting) and come back without the proxy, so the controller
/// waits for it to open again and relaunches it through the proxy.
@MainActor
final class FigmodController: ObservableObject {
    enum Status: Equatable {
        case starting
        case modded
        /// Enabled, with Figma closed.
        case waiting
        case restoring
        case stock
        case failed(String)

        /// Figma is being relaunched, one way or the other.
        var isBusy: Bool {
            self == .starting || self == .restoring
        }

        /// Enabled, or on the way there. On the way back it is disabled already.
        var isEnabled: Bool {
            switch self {
            case .starting, .modded, .waiting: return true
            case .restoring, .stock, .failed: return false
            }
        }
    }

    @Published private(set) var status: Status = .stock

    /// The Figma apps on this Mac.
    @Published private(set) var installedFigmas: [FigmaApp]
    /// The one Figmod runs: the user's choice where this Mac has it, and otherwise the first
    /// it has.
    @Published private(set) var figma: FigmaApp

    /// Whether this Mac has more than one Figma to choose among.
    var hasFigmaChoice: Bool {
        installedFigmas.count > 1
    }

    /// Asked before a Figma that is running is restarted under the user, and answers whether
    /// to go ahead. Whoever shows the app's windows sets it.
    var confirmRestart: ((RestartQuestion) async -> Bool)?

    private let engine = ProxyEngine()
    private var launchObserver: Any?
    private var activeObserver: Any?

    init() {
        let installed = FigmaApp.installed
        installedFigmas = installed
        figma = Self.chosenFigma(among: installed)

        engine.whenFigmaExits = { [weak self] in
            Task { @MainActor in self?.figmaExited() }
        }
        launchObserver = NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didLaunchApplicationNotification,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            let app = notification.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
            guard let launched = app?.bundleIdentifier.flatMap(FigmaApp.init(rawValue:)) else { return }
            Task { @MainActor in self?.figmaLaunched(launched) }
        }
        // A Figma may be installed, or removed, while the app runs.
        activeObserver = NotificationCenter.default.addObserver(
            forName: NSApplication.didBecomeActiveNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor in self?.findFigmas() }
        }
    }

    /// The Figma the user chose, where it is among those, and otherwise the first of them.
    /// With none on this Mac it is Figma, which is then not found.
    private static func chosenFigma(among installed: [FigmaApp]) -> FigmaApp {
        let chosen = UserDefaults.standard.string(forKey: UserSettings.figmaAppKey).flatMap(FigmaApp.init(rawValue:))
        return chosen.flatMap { installed.contains($0) ? $0 : nil } ?? installed.first ?? .figma
    }

    /// While Figmod is enabled the one it runs is kept: that one is running, or waited for.
    private func findFigmas() {
        let installed = FigmaApp.installed
        if installed != installedFigmas { installedFigmas = installed }
        guard !status.isEnabled, !isBusy else { return }
        let chosen = Self.chosenFigma(among: installed)
        if chosen != figma { figma = chosen }
    }

    var isBusy: Bool {
        status.isBusy
    }

    /// Start the proxy and relaunch Figma through it.
    func start() {
        guard !isBusy else { return }
        launch()
    }

    private func launch() {
        status = .starting
        engine.start(figma) { [weak self] failure in
            Task { @MainActor in
                // Figma may be gone again before this arrives; `figmaExited` has the last word.
                guard let self, self.status == .starting else { return }
                self.status = failure.map(Status.failed) ?? .modded
            }
        }
    }

    /// Stop the proxy and relaunch Figma as shipped.
    func stop() {
        guard !isBusy else { return }
        // With Figma closed there is nothing to put back.
        guard status != .waiting else {
            status = .stock
            return
        }
        status = .restoring
        engine.stop(figma) { [weak self] in
            Task { @MainActor in
                self?.status = .stock
            }
        }
    }

    /// Disable when enabled, enable otherwise. It is the user's doing, so they are asked
    /// first when it restarts a Figma that is running.
    func toggle() {
        guard !isBusy else { return }
        let enabling = !status.isEnabled
        guard let confirmRestart, status != .waiting, figma.isRunning else {
            if enabling { start() } else { stop() }
            return
        }
        Task {
            guard await confirmRestart(enabling ? .enable : .disable) else { return }
            if enabling { start() } else { stop() }
        }
    }

    /// Has Figmod run another of the Figma apps on this Mac. While it is enabled that
    /// disables it for the one it ran and enables it for the other, so the user is asked
    /// first where that restarts a Figma that is running: the one running through the proxy,
    /// and the other where it is open.
    func choose(_ app: FigmaApp) {
        guard !isBusy, app != figma else { return }
        let restarting = (status == .modded ? [figma] : []) + (status.isEnabled && app.isRunning ? [app] : [])
        guard let confirmRestart, !restarting.isEmpty else {
            switchTo(app)
            return
        }
        Task {
            guard await confirmRestart(.switchFigma(to: app, restarting: restarting)) else { return }
            switchTo(app)
        }
    }

    private func switchTo(_ app: FigmaApp) {
        guard !isBusy else { return }
        let ran = figma
        figma = app
        UserDefaults.standard.set(app.rawValue, forKey: UserSettings.figmaAppKey)
        switch status {
        case .modded:
            status = .restoring
            engine.stop(ran) { [weak self] in
                Task { @MainActor in self?.launch() }
            }
        // Open, it is one that was launched without the proxy. Closed, it is waited for.
        case .waiting where app.isRunning:
            launch()
        case .starting, .waiting, .restoring, .stock, .failed:
            break
        }
    }

    /// Whether quitting the app restarts Figma: when it is running through the proxy, which
    /// goes with the app.
    var quitRestartsFigma: Bool {
        status == .modded || status == .starting
    }

    /// On quit.
    func shutdown() {
        engine.shutdown(restoring: quitRestartsFigma ? figma : nil)
    }

    /// Has Figma show the tab of that number, counted from the first after Home, in the window
    /// with that frame.
    func showTab(_ number: Int, inWindow frame: CGRect) {
        guard status == .modded else { return }
        engine.showTab(number, inWindow: frame)
    }

    /// Figma has gone without being asked to, and the proxy with it.
    private func figmaExited() {
        guard status == .modded || status == .starting else { return }
        status = .waiting
    }

    /// A Figma has opened. While waiting for it, it is one that was launched without the
    /// proxy. The other Figma is none of Figmod's business.
    private func figmaLaunched(_ launched: FigmaApp) {
        guard status == .waiting, launched == figma else { return }
        start()
    }
}

/// Runs the injecting proxy, which launches Figma through itself: the proxy has to be Figma's
/// parent to reach its tab strip. Everything blocking runs on its own queue.
private final class ProxyEngine: @unchecked Sendable {
    /// Called when Figma, running through the proxy, has gone without `stop` asking it to.
    var whenFigmaExits: (@Sendable () -> Void)?

    private let queue = DispatchQueue(label: "com.frmwrk.figmod.proxy-engine")
    private var proxy: Process?
    /// The proxy's standard input, which it is told things down: nobody else can write to it.
    private var proxyInput: FileHandle?

    // MARK: - Locations

    private let support = URL.figmodSupport
    private var certURL: URL { support.appendingPathComponent("figmod-cert.pem") }
    private var keyURL: URL { support.appendingPathComponent("figmod-key.pem") }
    private var devProfile: URL { support.appendingPathComponent("figma-dev-profile") }
    /// The Node.js the app carries, so that it needs none installed.
    private var node: URL? { Bundle.main.url(forAuxiliaryExecutable: "node") }
    /// Starts Figma for the proxy as a program macOS holds responsible for itself.
    private var launcher: URL? { Bundle.main.url(forAuxiliaryExecutable: "figmod-launch") }
    private var proxyScript: URL? { Bundle.main.url(forResource: "figmod-proxy", withExtension: "js") }
    private var payloadDir: URL? { Bundle.main.resourceURL?.appendingPathComponent("payload", isDirectory: true) }
    private var pluginsDir: URL? { Bundle.main.resourceURL?.appendingPathComponent("plugins", isDirectory: true) }
    // MARK: - Tools

    private func firstExecutable(_ paths: [String]) -> String? {
        paths.first { FileManager.default.isExecutableFile(atPath: $0) }
    }
    private var openssl: String { firstExecutable(["/opt/homebrew/bin/openssl", "/usr/bin/openssl"]) ?? "/usr/bin/openssl" }

    @discardableResult
    private func run(
        _ tool: String,
        _ args: [String],
        env: [String: String]? = nil,
        wait: Bool = false,
        input: Pipe? = nil,
        whenDone: (@Sendable (Process) -> Void)? = nil
    ) -> Process? {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: tool)
        process.arguments = args
        process.terminationHandler = whenDone
        if let input { process.standardInput = input }
        if let env {
            var merged = ProcessInfo.processInfo.environment
            for (key, value) in env { merged[key] = value }
            process.environment = merged
        }
        do { try process.run() } catch {
            NSLog("[figmod] failed to run \(tool): \(error.localizedDescription)")
            return nil
        }
        if wait { process.waitUntilExit() }
        return process
    }

    /// Run a shell pipeline and capture trimmed stdout.
    private func shell(_ command: String) -> String {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/bin/zsh")
        process.arguments = ["-c", command]
        let pipe = Pipe()
        process.standardOutput = pipe
        try? process.run()
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        return String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    }

    // MARK: - Steps

    private func ensureCert() {
        guard !FileManager.default.fileExists(atPath: certURL.path) else { return }
        run(openssl, ["req", "-x509", "-newkey", "rsa:2048", "-nodes",
                      "-keyout", keyURL.path, "-out", certURL.path, "-days", "825",
                      "-subj", "/CN=Figmod Local",
                      "-addext", "subjectAltName=DNS:www.figma.com,DNS:figma.com"], wait: true)
    }

    /// Base64 SHA-256 of the cert's public key — pins only our cert for Figma to accept.
    private func spkiPin() -> String {
        shell("'\(openssl)' x509 -in '\(certURL.path)' -pubkey -noout | '\(openssl)' pkey -pubin -outform der | '\(openssl)' dgst -sha256 -binary | base64")
    }

    private func figmaRunning(_ figma: FigmaApp) -> Bool { !shell("pgrep -x '\(figma.name)'").isEmpty }

    private func figmaHasWindow(_ figma: FigmaApp) -> Bool {
        let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
            as? [[CFString: Any]] ?? []
        return windows.contains {
            $0[kCGWindowOwnerName] as? String == figma.name && $0[kCGWindowLayer] as? Int == 0
        }
    }

    /// Figma is some seconds from starting to putting its window up, and a relaunch is not
    /// over until it has: that window goes in front of every other, which the app's own
    /// window is waiting out.
    private func awaitFigmaWindow(_ figma: FigmaApp, while waiting: () -> Bool = { true }) {
        for _ in 0..<150 where waiting() && !figmaHasWindow(figma) { Thread.sleep(forTimeInterval: 0.1) }
    }

    private func quitFigma(_ figma: FigmaApp) {
        run("/usr/bin/osascript", ["-e", "tell application id \"\(figma.bundleID)\" to quit"], wait: true)
        for _ in 0..<24 where figmaRunning(figma) { Thread.sleep(forTimeInterval: 0.5) }
        if figmaRunning(figma) { run("/usr/bin/pkill", ["-x", figma.name], wait: true) }
        Thread.sleep(forTimeInterval: 1)
    }

    /// Returns why Figma could not be relaunched through the proxy, or nil once it is running
    /// through it. Figma is left as it is when there is nothing to run it through, and put back
    /// as shipped when the proxy lets it down.
    private func launchModded(_ figma: FigmaApp) -> String? {
        guard let node, let launcher, let proxyScript, let payloadDir, let pluginsDir else { return "The app bundle is incomplete" }
        guard let executable = figma.url.flatMap(Bundle.init(url:))?.executableURL else { return "Figma not found" }
        stopFigma(figma)
        try? FileManager.default.removeItem(at: devProfile)
        let input = Pipe()
        // A proxy that has gone leaves a pipe nobody reads, and writing to one ends the
        // writer unless it has said it would sooner be told.
        _ = fcntl(input.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1)
        // The proxy takes any free port and points Figma at it, so none can be taken already.
        proxy = run(node.path, [proxyScript.path,
                           "--ignore-certificate-errors-spki-list=\(spkiPin())",
                           "--user-data-dir=\(devProfile.path)",
                           "--disable-quic"], env: [
            "FIGMOD_PORT": "0",
            "FIGMOD_CERT": certURL.path,
            "FIGMOD_KEY": keyURL.path,
            "FIGMOD_PAYLOAD": payloadDir.path,
            "FIGMOD_PLUGINS": pluginsDir.path,
            "FIGMOD_SETTINGS": InterfaceSettings.fileURL.path,
            "FIGMOD_FIGMA": executable.path,
            "FIGMOD_LAUNCHER": launcher.path,
        ], input: input, whenDone: { [weak self] process in
            guard let self else { return }
            queue.async { self.proxyExited(process) }
        })
        proxyInput = proxy == nil ? nil : input.fileHandleForWriting
        if let proxy {
            // The proxy launches Figma once it listens, and exits if it cannot do either.
            for _ in 0..<100 where proxy.isRunning {
                if !shell("pgrep -P \(proxy.processIdentifier) -x '\(figma.name)'").isEmpty {
                    awaitFigmaWindow(figma) { proxy.isRunning }
                    return nil
                }
                Thread.sleep(forTimeInterval: 0.1)
            }
        }
        stopProxy()
        openFigma(figma)
        return "The proxy didn’t start"
    }

    /// Figma as shipped, opened without being brought to the front: whoever is there stays.
    private func openFigma(_ figma: FigmaApp) {
        run("/usr/bin/open", ["-g", "-b", figma.bundleID])
    }

    private func stopProxy() {
        proxy?.terminate()
        proxy = nil
        proxyInput = nil
    }

    /// Only the proxy in use counts: one that was told to stop is no longer `proxy`.
    private func proxyExited(_ process: Process) {
        guard process === proxy else { return }
        proxy = nil
        proxyInput = nil
        whenFigmaExits?()
    }

    /// Figma first: it dies with the proxy that launched it, and is to quit in its own time.
    private func stopFigma(_ figma: FigmaApp) {
        quitFigma(figma)
        stopProxy()
    }

    // MARK: - Entry points

    /// Calls back with the reason it failed, or nil when Figma is running through the proxy.
    func start(_ figma: FigmaApp, _ completion: @escaping @Sendable (String?) -> Void) {
        queue.async {
            self.ensureCert()
            completion(self.launchModded(figma))
        }
    }

    /// Calls back once that Figma, which was running through the proxy, is up as shipped.
    func stop(_ figma: FigmaApp, _ completion: @escaping @Sendable () -> Void) {
        queue.async {
            self.stopFigma(figma)
            self.openFigma(figma)
            self.awaitFigmaWindow(figma)
            completion()
        }
    }

    /// Tells the proxy to have Figma show a tab: a line of JSON, the tab's number and the
    /// frame of the window it is wanted in, as the system has it.
    func showTab(_ number: Int, inWindow frame: CGRect) {
        queue.async {
            let line = "{\"tab\":\(number),\"window\":[\(frame.minX),\(frame.minY),\(frame.width),\(frame.height)]}\n"
            try? self.proxyInput?.write(contentsOf: Data(line.utf8))
        }
    }

    /// Does not block termination. A Figma to restore is relaunched as shipped by a detached
    /// shell that outlives the app; the proxy is left to it, and exits when Figma has quit. The
    /// shell waits for that: opening Figma while it is still quitting opens nothing.
    func shutdown(restoring figma: FigmaApp?) {
        if let figma {
            run("/bin/zsh", ["-c", "osascript -e 'tell application id \"\(figma.bundleID)\" to quit'; for i in {1..50}; do pgrep -x '\(figma.name)' >/dev/null || break; sleep 0.2; done; open -b \(figma.bundleID)"])
        } else {
            stopProxy()
        }
    }
}

extension URL {
    /// ~/Library/Application Support/Figmod, where the app keeps its certificate and settings.
    static let figmodSupport: URL = {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let dir = base.appendingPathComponent("Figmod", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }()
}
