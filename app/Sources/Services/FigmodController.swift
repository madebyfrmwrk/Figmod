import AppKit

/// What Figmod is doing to Figma, for the UI. The work itself is `ProxyEngine`'s.
///
/// Once enabled, Figma is modded whenever it runs. It can go by itself (quit, a crash, a relaunch
/// after an update or a changed setting) and come back without the proxy, so the controller
/// waits for it to open again and relaunches it through the proxy.
///
/// A Mac can have two Figmas, Figma and its beta, which run at the same time. Each has a proxy
/// of its own and is waited for by itself; the status the UI shows is one for them all.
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

    /// What it is doing, over every Figma it runs (`summary`).
    @Published private(set) var status: Status = .stock

    /// The Figma apps on this Mac.
    @Published private(set) var installedFigmas: [FigmaApp]
    /// Which of them Figmod runs: all of them, until the user chooses one.
    @Published private(set) var choice: FigmaChoice

    /// Whether this Mac has more than one Figma to choose among.
    var hasFigmaChoice: Bool {
        installedFigmas.count > 1
    }

    /// Asked before a Figma that is running is restarted under the user, and answers whether
    /// to go ahead. Whoever shows the app's windows sets it.
    var confirmRestart: ((RestartQuestion) async -> Bool)?

    /// A proxy for each Figma there is: one proxy launches one Figma, and is its parent.
    private let engines = Dictionary(uniqueKeysWithValues: FigmaApp.allCases.map { ($0, ProxyEngine(figma: $0)) })
    /// What it is doing to each Figma. One it does not run is as shipped.
    private var states: [FigmaApp: Status] = [:] {
        didSet {
            let summary = Self.summary(of: FigmaApp.allCases.compactMap { states[$0] })
            if summary != status { status = summary }
        }
    }
    private var launchObserver: Any?
    private var activeObserver: Any?

    init() {
        let installed = FigmaApp.installed
        installedFigmas = installed
        choice = Self.storedChoice(among: installed)

        for (figma, engine) in engines {
            engine.whenFigmaExits = { [weak self] in
                Task { @MainActor in self?.figmaExited(figma) }
            }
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

    /// One status for them all, by what most wants telling: a Figma on its way to Figmod, one
    /// on its way back, one running through it, one that failed, and one waited for. A
    /// failure is told before a wait, or it would never be told: nothing follows a wait.
    private static func summary(of states: [Status]) -> Status {
        for status in [Status.starting, .restoring, .modded] where states.contains(status) {
            return status
        }
        let failure = states.first { if case .failed = $0 { true } else { false } }
        return failure ?? (states.contains(.waiting) ? .waiting : .stock)
    }

    /// The user's choice, which is one Figma only where this Mac still has that one.
    private static func storedChoice(among installed: [FigmaApp]) -> FigmaChoice {
        let stored = UserDefaults.standard.string(forKey: UserSettings.figmaAppKey).flatMap(FigmaApp.init(rawValue:))
        return stored.flatMap { installed.contains($0) ? .only($0) : nil } ?? .all
    }

    /// The Figma apps a choice has Figmod run. With none on this Mac it is Figma, which is
    /// then not found.
    private func figmas(for choice: FigmaChoice) -> [FigmaApp] {
        switch choice {
        case .all: installedFigmas.isEmpty ? [.figma] : installedFigmas
        case .only(let figma): [figma]
        }
    }

    /// The Figma apps Figmod runs.
    private var figmas: [FigmaApp] {
        figmas(for: choice)
    }

    /// The ones running through a proxy now.
    var moddedFigmas: [FigmaApp] {
        FigmaApp.allCases.filter { states[$0] == .modded }
    }

    /// Looks for the Figmas on this Mac again, and for the choice among them. While Figmod is
    /// enabled the choice is kept: those it runs are running, or waited for.
    private func findFigmas() {
        let installed = FigmaApp.installed
        if installed != installedFigmas { installedFigmas = installed }
        guard !status.isEnabled, !isBusy else { return }
        let chosen = Self.storedChoice(among: installed)
        if chosen != choice { choice = chosen }
    }

    var isBusy: Bool {
        status.isBusy
    }

    /// Start a proxy for each Figma it runs and relaunch that Figma through it. With one to
    /// run, that one is opened if it was closed. With more, one that is closed is left closed
    /// and waited for: enabling is not to open an app nobody had open (the owner's choice).
    func start() {
        guard !isBusy else { return }
        // The one chosen may have left this Mac since the choice was last looked at.
        findFigmas()
        let opensClosed = figmas.count == 1
        for figma in figmas {
            enable(figma, opening: opensClosed)
        }
    }

    private func enable(_ figma: FigmaApp, opening opensClosed: Bool) {
        guard opensClosed || figma.isRunning else {
            states[figma] = .waiting
            return
        }
        states[figma] = .starting
        engines[figma]?.start { [weak self] failure in
            Task { @MainActor in
                // Figma may be gone again before this arrives; `figmaExited` has the last word.
                guard let self, self.states[figma] == .starting else { return }
                self.states[figma] = failure.map(Status.failed) ?? .modded
            }
        }
    }

    /// Stop every proxy and relaunch its Figma as shipped.
    func stop() {
        guard !isBusy else { return }
        for figma in FigmaApp.allCases {
            disable(figma)
        }
    }

    private func disable(_ figma: FigmaApp) {
        // Only one running through its proxy has anything to put back.
        guard states[figma] == .modded else {
            states[figma] = .stock
            return
        }
        states[figma] = .restoring
        engines[figma]?.stop { [weak self] in
            Task { @MainActor in
                self?.states[figma] = .stock
            }
        }
    }

    /// Disable when enabled, enable otherwise. It is the user's doing, so they are asked
    /// first when it restarts a Figma that is running: enabling, those that are open, and
    /// disabling, those running through a proxy.
    func toggle() {
        guard !isBusy else { return }
        let enabling = !status.isEnabled
        let restarting = enabling ? figmas.filter(\.isRunning) : moddedFigmas
        guard let confirmRestart, !restarting.isEmpty else {
            if enabling { start() } else { stop() }
            return
        }
        Task {
            guard await confirmRestart(enabling ? .enable(restarting) : .disable(restarting)) else { return }
            if enabling { start() } else { stop() }
        }
    }

    /// Has Figmod run other Figma apps than it did. While it is enabled that disables it for
    /// those it is no longer to run and enables it for those it now is, so the user is asked
    /// first where that restarts a Figma that is running: one running through a proxy, and
    /// one that is open and to be run. One that is closed is waited for, and not opened.
    func choose(_ chosen: FigmaChoice) {
        guard !isBusy, chosen != choice else { return }
        let run = figmas(for: chosen)
        let restarting = status.isEnabled
            ? moddedFigmas.filter { !run.contains($0) } + run.filter { !figmas.contains($0) && $0.isRunning }
            : []
        guard let confirmRestart, !restarting.isEmpty else {
            switchTo(chosen)
            return
        }
        Task {
            guard await confirmRestart(.switchFigma(to: chosen, restarting: restarting)) else { return }
            switchTo(chosen)
        }
    }

    private func switchTo(_ chosen: FigmaChoice) {
        guard !isBusy else { return }
        let ran = figmas
        choice = chosen
        if case .only(let figma) = chosen {
            UserDefaults.standard.set(figma.rawValue, forKey: UserSettings.figmaAppKey)
        } else {
            UserDefaults.standard.removeObject(forKey: UserSettings.figmaAppKey)
        }
        guard status.isEnabled else { return }
        for figma in ran where !figmas.contains(figma) {
            disable(figma)
        }
        for figma in figmas where !ran.contains(figma) {
            enable(figma, opening: false)
        }
    }

    /// The Figmas that quitting the app restarts: those running through a proxy, or being
    /// started through one, which goes with the app.
    var figmasQuitRestarts: [FigmaApp] {
        FigmaApp.allCases.filter { states[$0] == .modded || states[$0] == .starting }
    }

    /// On quit.
    func shutdown() {
        let restored = figmasQuitRestarts
        for (figma, engine) in engines {
            engine.shutdown(restoreFigma: restored.contains(figma))
        }
    }

    /// Has a Figma show the tab of that number, counted from the first after Home, in the
    /// window with that frame.
    func showTab(_ number: Int, of figma: FigmaApp, inWindow frame: CGRect) {
        guard states[figma] == .modded else { return }
        engines[figma]?.showTab(number, inWindow: frame)
    }

    /// A Figma has gone without being asked to, and its proxy with it.
    private func figmaExited(_ figma: FigmaApp) {
        guard states[figma] == .modded || states[figma] == .starting else { return }
        states[figma] = .waiting
    }

    /// A Figma has opened. Where it is one Figmod runs and was not started by it, it was
    /// launched without the proxy, and is relaunched through it: one that was waited for,
    /// and, while another is run or waited for, one that has come to this Mac since. It goes
    /// by that Figma's own state, whatever the other is doing meanwhile: the two are opened
    /// seconds apart at login, and one is opened as the other is put back after a switch.
    /// One that Figmod does not run is none of its business. Nor is one that failed: after
    /// a failure Figma is opened as shipped by Figmod itself, and taking that launch for the
    /// user's would try again, and fail again, without end.
    private func figmaLaunched(_ launched: FigmaApp) {
        if !installedFigmas.contains(launched) { installedFigmas = FigmaApp.installed }
        guard figmas.contains(launched) else { return }
        switch states[launched] ?? .stock {
        case .waiting:
            enable(launched, opening: true)
        case .stock:
            if states.values.contains(where: \.isEnabled) { enable(launched, opening: true) }
        case .starting, .modded, .restoring, .failed:
            break
        }
    }
}

/// Runs the injecting proxy, which launches Figma through itself: the proxy has to be Figma's
/// parent to reach its tab strip. Everything blocking runs on its own queue.
private final class ProxyEngine: @unchecked Sendable {
    /// Called when Figma, running through the proxy, has gone without `stop` asking it to.
    var whenFigmaExits: (@Sendable () -> Void)?

    /// The Figma this one runs.
    private let figma: FigmaApp
    /// The certificate is every engine's, and is made once.
    private static let certLock = NSLock()

    init(figma: FigmaApp) {
        self.figma = figma
    }

    private let queue = DispatchQueue(label: "com.frmwrk.figmod.proxy-engine")
    private var proxy: Process?
    /// The proxy's standard input, which it is told things down: nobody else can write to it.
    private var proxyInput: FileHandle?
    /// What the proxy has said that does not yet end in a line's end.
    private var proxyOutput = Data()

    // MARK: - Locations

    private let support = URL.figmodSupport
    private var certURL: URL { support.appendingPathComponent("figmod-cert.pem") }
    private var keyURL: URL { support.appendingPathComponent("figmod-key.pem") }
    private var devProfile: URL { support.appendingPathComponent(figma == .figma ? "figma-dev-profile" : "figma-beta-dev-profile") }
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
        output: Pipe? = nil,
        whenDone: (@Sendable (Process) -> Void)? = nil
    ) -> Process? {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: tool)
        process.arguments = args
        process.terminationHandler = whenDone
        if let input { process.standardInput = input }
        if let output { process.standardOutput = output }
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
        Self.certLock.lock()
        defer { Self.certLock.unlock() }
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

    private func figmaRunning() -> Bool { !shell("pgrep -x '\(figma.name)'").isEmpty }

    private func figmaHasWindow() -> Bool {
        let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
            as? [[CFString: Any]] ?? []
        return windows.contains {
            $0[kCGWindowOwnerName] as? String == figma.name && $0[kCGWindowLayer] as? Int == 0
        }
    }

    /// Figma is some seconds from starting to putting its window up, and a relaunch is not
    /// over until it has: that window goes in front of every other, which the app's own
    /// window is waiting out.
    private func awaitFigmaWindow(while waiting: () -> Bool = { true }) {
        for _ in 0..<150 where waiting() && !figmaHasWindow() { Thread.sleep(forTimeInterval: 0.1) }
    }

    private func quitFigma() {
        run("/usr/bin/osascript", ["-e", "tell application id \"\(figma.bundleID)\" to quit"], wait: true)
        for _ in 0..<24 where figmaRunning() { Thread.sleep(forTimeInterval: 0.5) }
        if figmaRunning() { run("/usr/bin/pkill", ["-x", figma.name], wait: true) }
        Thread.sleep(forTimeInterval: 1)
    }

    /// Returns why Figma could not be relaunched through the proxy, or nil once it is running
    /// through it. Figma is left as it is when there is nothing to run it through, and put back
    /// as shipped when the proxy lets it down.
    private func launchModded() -> String? {
        guard let node, let launcher, let proxyScript, let payloadDir, let pluginsDir else { return "The app bundle is incomplete" }
        guard let executable = figma.url.flatMap(Bundle.init(url:))?.executableURL else { return "Figma not found" }
        stopFigma()
        try? FileManager.default.removeItem(at: devProfile)
        let input = Pipe()
        // A proxy that has gone leaves a pipe nobody reads, and writing to one ends the
        // writer unless it has said it would sooner be told.
        _ = fcntl(input.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1)
        // What the proxy says is its log, but for the lines that ask where an export goes.
        let output = Pipe()
        proxyOutput = Data()
        output.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let said = handle.availableData
            guard !said.isEmpty else { return handle.readabilityHandler = nil }
            self?.queue.async { self?.hear(said) }
        }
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
            "FIGMOD_APP": "1",
        ], input: input, output: output, whenDone: { [weak self] process in
            guard let self else { return }
            queue.async { self.proxyExited(process) }
        })
        proxyInput = proxy == nil ? nil : input.fileHandleForWriting
        if let proxy {
            // The proxy launches Figma once it listens, and exits if it cannot do either.
            for _ in 0..<100 where proxy.isRunning {
                if !shell("pgrep -P \(proxy.processIdentifier) -x '\(figma.name)'").isEmpty {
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

    /// Calls back once Figma, which was running through the proxy, is up as shipped.
    func stop(_ completion: @escaping @Sendable () -> Void) {
        queue.async {
            self.stopFigma()
            self.openFigma()
            self.awaitFigmaWindow()
            completion()
        }
    }

    /// What the proxy said, a line at a time: a line that asks where an export goes is
    /// answered, and any other is the proxy's log, passed on as it was.
    private func hear(_ said: Data) {
        proxyOutput.append(said)
        while let end = proxyOutput.firstIndex(of: 0x0A) {
            let line = proxyOutput[proxyOutput.startIndex..<end]
            proxyOutput.removeSubrange(proxyOutput.startIndex...end)
            if let asked = try? JSONDecoder().decode(ExportAsked.self, from: line) {
                place(asked.save)
            } else {
                FileHandle.standardOutput.write(line + [0x0A])
            }
        }
    }

    /// Has the user say where an export goes, and tells the proxy: the place, or none.
    private func place(_ asked: ExportAsked.Save) {
        DispatchQueue.main.async {
            let place = ExportSaver.place(for: asked.names)
            self.queue.async {
                guard let answer = try? JSONSerialization.data(withJSONObject: ["saved": asked.id, "path": place?.path as Any? ?? NSNull()]) else { return }
                try? self.proxyInput?.write(contentsOf: answer + [0x0A])
            }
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
            run("/bin/zsh", ["-c", "osascript -e 'tell application id \"\(figma.bundleID)\" to quit'; for i in {1..50}; do pgrep -x '\(figma.name)' >/dev/null || break; sleep 0.2; done; open -b \(figma.bundleID)"])
        } else {
            stopProxy()
        }
    }
}

/// What the proxy asks when it has an export to save: the files' names, and a number to
/// answer by.
private struct ExportAsked: Decodable {
    struct Save: Decodable {
        let id: Int
        let names: [String]
    }

    let save: Save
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
