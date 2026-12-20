import AppKit

let figmaBundleID = "com.figma.Desktop"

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

    /// Whether the Figma desktop app is on this Mac.
    static var isFigmaInstalled: Bool {
        NSWorkspace.shared.urlForApplication(withBundleIdentifier: figmaBundleID) != nil
    }

    @Published private(set) var status: Status = .stock

    /// Asked before `toggle` restarts a Figma that is running, with whether it is to enable,
    /// and answers whether to go ahead. Whoever shows the app's windows sets it.
    var confirmRestart: ((_ enabling: Bool) async -> Bool)?

    private let engine = ProxyEngine()
    private var launchObserver: Any?

    init() {
        engine.whenFigmaExits = { [weak self] in
            Task { @MainActor in self?.figmaExited() }
        }
        launchObserver = NSWorkspace.shared.notificationCenter.addObserver(
            forName: NSWorkspace.didLaunchApplicationNotification,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            let app = notification.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication
            guard app?.bundleIdentifier == figmaBundleID else { return }
            Task { @MainActor in self?.figmaLaunched() }
        }
    }

    var isBusy: Bool {
        status.isBusy
    }

    /// Start the proxy and relaunch Figma through it.
    func start() {
        guard !isBusy else { return }
        status = .starting
        engine.start { [weak self] failure in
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
        engine.stop { [weak self] in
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
        guard let confirmRestart, status != .waiting, isFigmaRunning else {
            if enabling { start() } else { stop() }
            return
        }
        Task {
            guard await confirmRestart(enabling) else { return }
            if enabling { start() } else { stop() }
        }
    }

    private var isFigmaRunning: Bool {
        !NSRunningApplication.runningApplications(withBundleIdentifier: figmaBundleID).isEmpty
    }

    /// Whether quitting the app restarts Figma: when it is running through the proxy, which
    /// goes with the app.
    var quitRestartsFigma: Bool {
        status == .modded || status == .starting
    }

    /// On quit.
    func shutdown() {
        engine.shutdown(restoreFigma: quitRestartsFigma)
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

    /// A Figma has opened. While waiting, it is one that was launched without the proxy.
    private func figmaLaunched() {
        guard status == .waiting else { return }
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
    private var figma: URL? {
        NSWorkspace.shared.urlForApplication(withBundleIdentifier: figmaBundleID)
            .flatMap(Bundle.init(url:))?.executableURL
    }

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

    private func figmaRunning() -> Bool { !shell("pgrep -x Figma").isEmpty }

    private func figmaHasWindow() -> Bool {
        let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
            as? [[CFString: Any]] ?? []
        return windows.contains {
            $0[kCGWindowOwnerName] as? String == "Figma" && $0[kCGWindowLayer] as? Int == 0
        }
    }

    /// Figma is some seconds from starting to putting its window up, and a relaunch is not
    /// over until it has: that window goes in front of every other, which the app's own
    /// window is waiting out.
    private func awaitFigmaWindow(while waiting: () -> Bool = { true }) {
        for _ in 0..<150 where waiting() && !figmaHasWindow() { Thread.sleep(forTimeInterval: 0.1) }
    }

    private func quitFigma() {
        run("/usr/bin/osascript", ["-e", "tell application \"Figma\" to quit"], wait: true)
        for _ in 0..<24 where figmaRunning() { Thread.sleep(forTimeInterval: 0.5) }
        if figmaRunning() { run("/usr/bin/pkill", ["-x", "Figma"], wait: true) }
        Thread.sleep(forTimeInterval: 1)
    }

    /// Returns why Figma could not be relaunched through the proxy, or nil once it is running
    /// through it. Figma is left as it is when there is nothing to run it through, and put back
    /// as shipped when the proxy lets it down.
    private func launchModded() -> String? {
        guard let node, let launcher, let proxyScript, let payloadDir, let pluginsDir else { return "The app bundle is incomplete" }
        guard let figma else { return "Figma not found" }
        stopFigma()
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
            "FIGMOD_FIGMA": figma.path,
            "FIGMOD_LAUNCHER": launcher.path,
        ], input: input, whenDone: { [weak self] process in
            guard let self else { return }
            queue.async { self.proxyExited(process) }
        })
        proxyInput = proxy == nil ? nil : input.fileHandleForWriting
        if let proxy {
            // The proxy launches Figma once it listens, and exits if it cannot do either.
            for _ in 0..<100 where proxy.isRunning {
                if !shell("pgrep -P \(proxy.processIdentifier) -x Figma").isEmpty {
                    awaitFigmaWindow { proxy.isRunning }
                    return nil
                }
                Thread.sleep(forTimeInterval: 0.1)
            }
        }
        stopProxy()
        openFigma()
        return "The proxy didn’t start"
    }

    /// Figma as shipped, opened without being brought to the front: whoever is there stays.
    private func openFigma() {
        run("/usr/bin/open", ["-g", "-a", "Figma"])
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
    private func stopFigma() {
        quitFigma()
        stopProxy()
    }

    // MARK: - Entry points

    /// Calls back with the reason it failed, or nil when Figma is running through the proxy.
    func start(_ completion: @escaping @Sendable (String?) -> Void) {
        queue.async {
            self.ensureCert()
            completion(self.launchModded())
        }
    }

    func stop(_ completion: @escaping @Sendable () -> Void) {
        queue.async {
            self.stopFigma()
            self.openFigma()
            self.awaitFigmaWindow()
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

    /// Does not block termination. Figma, when asked for, is relaunched as shipped by a detached
    /// shell that outlives the app; the proxy is left to it, and exits when Figma has quit. The
    /// shell waits for that: opening Figma while it is still quitting opens nothing.
    func shutdown(restoreFigma: Bool) {
        if restoreFigma {
            run("/bin/zsh", ["-c", "osascript -e 'tell application \"Figma\" to quit'; for i in {1..50}; do pgrep -x Figma >/dev/null || break; sleep 0.2; done; open -a Figma"])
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
