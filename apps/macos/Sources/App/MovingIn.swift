import AppKit
import Observation
import SwiftUI

/// Beetle opened from its disk image or from Downloads: it asks once, and kindly, whether it shall move into Applications,
/// does it, opens there and puts the disk away. What it says is decided in Core/Place.swift.
///
/// A debug build asks only with `-beetle_move 1` (with `-beetle_move go` it says yes by itself), and takes
/// `-beetle_applications DIR` for Applications, so that trying it never touches the Beetle somebody uses.
@MainActor @Observable
final class MovingIn {
    static let shared = MovingIn()
    enum Stage: Equatable { case asking, going, failed(String) }

    private(set) var say = Place.Say.nothing
    private(set) var from = Place.From.settled
    private(set) var stage = Stage.asking
    /// When it set out and when it was there: how far along the picture is.
    private(set) var began: Date?
    private(set) var arrived: Date?
    @ObservationIgnored private var window: NSWindow?
    @ObservationIgnored private var then: (() -> Void)?

    /// Called once as Beetle opens: `then` starts it, at once or when it stays where it is.
    func first(_ then: @escaping () -> Void) {
        let app = Origin.of(Bundle.main.bundleURL), prefs = Beetle.prefs.d
        #if DEBUG
        guard let move = UserDefaults.standard.string(forKey: "beetle_move") else { Self.putDiskAway(); then(); return }
        if move == "go" { prefs.set(nil as String?, forKey: "move_asked") }
        #endif
        from = Place.from(app, home: FileManager.default.homeDirectoryForCurrentUser, readOnly: Self.readOnly(app))
        say = Place.say(from, mine: .here, there: Self.version(at: Self.target), asked: prefs.string(forKey: "move_asked"))
        // Something else of that name lies there: it is not Beetle's to replace.
        if say == .moveIn, FileManager.default.fileExists(atPath: Self.target.path) { say = .nothing }
        guard say != .nothing else { Self.putDiskAway(); then(); return }
        prefs.set(Place.mark(.here), forKey: "move_asked")
        self.then = then
        let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 440, height: 356), styleMask: [.titled, .fullSizeContentView], backing: .buffered, defer: false)
        w.titlebarAppearsTransparent = true; w.titleVisibility = .hidden; w.title = "Beetle"
        w.isReleasedWhenClosed = false; w.isMovableByWindowBackground = true
        w.backgroundColor = NSColor(Ui.background)
        let inside = NSHostingView(rootView: MovingInView().ignoresSafeArea().tint(Ui.accent))
        inside.sizingOptions = []       // As large as the window: it would add the room of a bar that isn't there.
        w.contentView = inside
        w.center()
        NSApp.activate()
        w.makeKeyAndOrderFront(nil)
        window = w
        #if DEBUG
        if move == "go" { go() }
        #endif
    }

    func stay() {
        window?.close(); window = nil
        let go = then; then = nil
        go?()
    }

    func go() {
        guard stage != .going else { return }
        stage = .going; began = Date(); arrived = nil
        Task {
            do {
                if say != .openThat {
                    try await Self.close(Self.target)
                    let here = Bundle.main.bundleURL, to = Self.target
                    async let shown: Void = Task.sleep(nanoseconds: 1_800_000_000)      // The beetle gets there on its own feet.
                    try await Task.detached(priority: .userInitiated) { try Self.put(here, to) }.value
                    try await shown
                    arrived = Date()
                    try await Task.sleep(nanoseconds: 700_000_000)
                }
                try await leave()
            } catch { stage = .failed(error is Left ? "The Beetle that is open didn’t close. Quit it, then try again." : "It didn’t fit in: \(error.localizedDescription)") }
        }
    }

    /// The one in Applications opens, and this one goes. It ends the disk's part once this one has left it.
    private func leave() async throws {
        let c = NSWorkspace.OpenConfiguration(), origin = Origin.of(Bundle.main.bundleURL)
        c.createsNewApplicationInstance = true
        #if DEBUG
        for name in ["beetle_url", "beetle_sid", "beetle_welcome"] { if let v = UserDefaults.standard.string(forKey: name) { c.arguments += ["-" + name, v] } }
        #endif
        if from == .disk { c.arguments += ["-beetle_from", origin.deletingLastPathComponent().path] }
        _ = try await NSWorkspace.shared.openApplication(at: Self.target, configuration: c)
        // It moved: what it came as goes to the Trash, and can be had back from there.
        if from == .downloads, say != .openThat, origin.path != Self.target.path { try? FileManager.default.trashItem(at: origin, resultingItemURL: nil) }
        window?.close()
        NSApp.terminate(nil)
    }

    // MARK: the work itself

    struct Left: Error {}

    /// Where it moves to: Applications, or the person's own if that is for administrators.
    private static let target: URL = {
        #if DEBUG
        if let d = UserDefaults.standard.string(forKey: "beetle_applications"), !d.isEmpty { return URL(fileURLWithPath: d).appendingPathComponent("Beetle.app") }
        #endif
        let all = URL(fileURLWithPath: "/Applications", isDirectory: true)
        let folder = FileManager.default.isWritableFile(atPath: all.path) ? all : FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Applications", isDirectory: true)
        return folder.appendingPathComponent("Beetle.app")
    }()

    private static func readOnly(_ app: URL) -> Bool { (try? app.resourceValues(forKeys: [.volumeIsReadOnlyKey]))?.volumeIsReadOnly ?? false }

    /// The Beetle that lies there, if it is one.
    private static func version(at app: URL) -> AppVersion? {
        guard let info = NSDictionary(contentsOf: app.appendingPathComponent("Contents/Info.plist")), info["CFBundleIdentifier"] as? String == Bundle.main.bundleIdentifier else { return nil }
        return AppVersion(info["CFBundleShortVersionString"] as? String, (info["CFBundleVersion"] as? String).flatMap { Int($0) })
    }

    /// The one that is open there closes as if its person had quit it: it asks them if something runs.
    private static func close(_ app: URL) async throws {
        let open = NSRunningApplication.runningApplications(withBundleIdentifier: Bundle.main.bundleIdentifier ?? "").filter { $0 != .current && $0.bundleURL?.standardizedFileURL == app.standardizedFileURL }
        guard !open.isEmpty else { return }
        open.forEach { $0.terminate() }
        for _ in 0..<80 {
            if open.allSatisfy(\.isTerminated) { return }
            try await Task.sleep(nanoseconds: 250_000_000)
        }
        throw Left()
    }

    /// A whole copy beside the place first, then in one step into it: at no moment is there half a Beetle.
    private nonisolated static func put(_ app: URL, _ to: URL) throws {
        let fm = FileManager.default, folder = to.deletingLastPathComponent(), beside = folder.appendingPathComponent(".Beetle-\(UUID().uuidString.prefix(8)).app")
        try fm.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? fm.removeItem(at: beside) }
        try fm.copyItem(at: app, to: beside)
        // macOS has asked about this download already, as it was opened: without its mark the copy is not asked about, or hidden away, again.
        let all = fm.enumerator(at: beside, includingPropertiesForKeys: nil)?.compactMap { $0 as? URL } ?? []
        for f in [beside] + all { removexattr(f.path, "com.apple.quarantine", XATTR_NOFOLLOW) }
        if fm.fileExists(atPath: to.path) { _ = try fm.replaceItemAt(to, withItemAt: beside) } else { try fm.moveItem(at: beside, to: to) }
    }

    /// The disk Beetle came on, once it runs from Applications: also when it was dragged there by hand. Once for each
    /// version, so a disk that is opened again later stays open.
    private static func putDiskAway() {
        let named = UserDefaults.standard.string(forKey: "beetle_from"), prefs = Beetle.prefs.d
        #if DEBUG
        guard named != nil else { return }
        #else
        let home = FileManager.default.homeDirectoryForCurrentUser.path, app = Bundle.main.bundleURL.path
        guard app.hasPrefix("/Applications/") || app.hasPrefix(home + "/Applications/") else { return }
        guard named != nil || prefs.string(forKey: "disk_away") != Place.mark(.here) else { return }
        #endif
        prefs.set(Place.mark(.here), forKey: "disk_away")
        let keys: [URLResourceKey] = [.volumeNameKey, .volumeIsReadOnlyKey]
        let disks = (FileManager.default.mountedVolumeURLs(includingResourceValuesForKeys: keys, options: []) ?? []).filter { v in
            guard let r = try? v.resourceValues(forKeys: Set(keys)) else { return false }
            return Place.finished(disk: r.volumeName, readOnly: r.volumeIsReadOnly ?? false, path: v.path) && (named == nil || named == v.path)
        }
        Task.detached(priority: .utility) {
            for d in disks {
                // The Beetle that was opened from it may still be on its way out.
                for _ in 0..<12 {
                    if (try? NSWorkspace.shared.unmountAndEjectDevice(at: d)) != nil { break }
                    try? await Task.sleep(nanoseconds: 1_000_000_000)
                }
            }
        }
    }
}

/// macOS runs a downloaded app from a hidden place until somebody moves it: this is where it really lies.
private enum Origin {
    static func of(_ app: URL) -> URL {
        typealias Make = @convention(c) (CFURL, UnsafeMutablePointer<Unmanaged<CFError>?>?) -> Unmanaged<CFURL>?
        guard app.path.contains("/AppTranslocation/"), let lib = dlopen("/System/Library/Frameworks/Security.framework/Security", RTLD_LAZY),
              let f = dlsym(lib, "SecTranslocateCreateOriginalPathForURL") else { return app }
        return unsafeBitCast(f, to: Make.self)(app as CFURL, nil)?.takeRetainedValue() as URL? ?? app
    }
}

private struct MovingInView: View {
    private let moving = MovingIn.shared
    @Environment(\.accessibilityReduceMotion) private var still
    private let beetle = PrintedBeetle.mark
    private let opened = Date()

    var body: some View {
        VStack(spacing: 0) {
            PressView(cell: 5, moves: !still) { f, at in Scenes.Moving.paint(f, way: way(at), now: at.timeIntervalSince(opened), beetle, moving: !still) }
                .frame(height: 180)
            VStack(spacing: 6) {
                Text(title).type(Txt.heading).multilineTextAlignment(.center)
                Text(detail).type(Txt.body.color(failed ? Ui.danger : Ui.secondary)).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
            }
            .padding(.horizontal, 32).padding(.top, 20)
            Spacer(minLength: 0)
            HStack(spacing: 10) {
                if moving.stage == .going { Dots().frame(height: 32) } else {
                    Btn(failed || moving.say != .openThat ? (failed ? "Open it here" : "Not now") : "Use this one", look: .secondary, big: true, stretch: true) { moving.stay() }
                        .keyboardShortcut(.cancelAction)
                    Btn(yes, look: .primary, big: true, stretch: true) { moving.go() }.keyboardShortcut(.defaultAction)
                }
            }
            .padding(.horizontal, 32).padding(.bottom, 24)
        }
        .frame(width: 440, height: 356)
        .background(Ui.background)
    }

    private var failed: Bool { if case .failed = moving.stage { return true }; return false }

    /// Most of the way while it is copied, and in when it is there.
    private func way(_ at: Date) -> Double {
        guard let began = moving.began, moving.stage == .going else { return 0 }
        let on = 0.72 * (1 - exp(-at.timeIntervalSince(began) * 1.1))
        guard let there = moving.arrived else { return on }
        return Press.mix(0.72, 1, Press.smooth(at.timeIntervalSince(there), 0, 0.55))
    }

    private var title: String {
        if moving.stage == .going { return moving.say == .openThat ? "Opening it…" : "Moving in…" }
        switch moving.say {
        case .replace(let old): return "Put this Beetle in place of \(old)?"
        case .openThat: return "Beetle is in Applications already"
        default: return "Move Beetle into Applications?"
        }
    }

    private var detail: String {
        if case .failed(let why) = moving.stage { return why }
        if moving.stage == .going { return moving.from == .disk ? "It opens there in a moment, and the disk it came on is put away." : "It opens there in a moment." }
        switch moving.say {
        case .replace: return "This one is \(Config.version). Your chats and settings stay as they are."
        case .openThat: return "You can open that one. This copy isn’t needed."
        default: return moving.from == .disk ? "Now it runs from the disk it came on, and is gone when that is put away." : "Now it lies in your Downloads. In Applications you find it again, and so do its updates."
        }
    }

    private var yes: String {
        if failed { return "Try again" }
        switch moving.say {
        case .replace: return "Replace it"
        case .openThat: return "Open that one"
        default: return "Move it there"
        }
    }
}

extension PrintedBeetle {
    /// The beetle of the app's own pictures.
    @MainActor static let mark: PrintedBeetle? = NSImage(named: "BeetleMark")?.cg.map(PrintedBeetle.init)
}
