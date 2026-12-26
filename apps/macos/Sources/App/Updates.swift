import SwiftUI
import CryptoKit
import Observation

/// A newer Beetle for Mac, as `GET /api/get` says it.
struct MacRelease: Hashable, Sendable {
    var name: String
    var code: Int
    var url: String
    var sha256: String?
    var minOS: String?

    init?(_ j: JSON) {
        guard let code = j.io("versionCode"), let url = j.so("url") else { return nil }
        self.code = code; self.url = url
        name = j.so("versionName") ?? "\(code)"; sha256 = j.so("sha256")?.lowercased(); minOS = j.so("minOS")
    }

    /// Whether it is newer than this Beetle and this Mac can run it.
    func fits(build: Int, os: OperatingSystemVersion) -> Bool {
        guard code > build else { return false }
        guard let minOS else { return true }
        let want = minOS.split(separator: ".").map { Int($0) ?? 0 } + [0, 0, 0]
        return (os.majorVersion, os.minorVersion, os.patchVersion) >= (want[0], want[1], want[2])
    }
}

/// Looks for a newer Beetle now and then, and gets it when asked: the file is checked against what
/// Beetle says it is, then opened in Finder. Nothing is installed by itself.
@MainActor @Observable
final class Updates {
    enum Stage: Equatable { case idle, getting(Double), ready(URL), failed(String) }

    private(set) var release: MacRelease?
    private(set) var stage: Stage = .idle
    @ObservationIgnored private var timer: Task<Void, Never>?
    private var later: Int { get { Int(Beetle.prefs.d.double(forKey: "update_later")) } set { Beetle.prefs.d.set(newValue, forKey: "update_later") } }

    /// The one that is worth a banner: newer, and not put off.
    private(set) var offered: MacRelease?

    func start() {
        timer = Task { [weak self] in
            while !Task.isCancelled {
                await self?.look()
                try? await Task.sleep(nanoseconds: 6 * 3600 * 1_000_000_000)
            }
        }
        NotificationCenter.default.addObserver(forName: Api.rebuilt, object: nil, queue: .main) { [weak self] _ in Task { @MainActor in await self?.look() } }
    }

    func check(told: Bool) {
        Task {
            await look()
            guard told else { return }
            if release == nil {
                let a = NSAlert()
                a.messageText = "Beetle is up to date"
                a.informativeText = "This is \(Config.version) (\(Config.build))."
                a.runModal()
            } else { offered = release; Windows.main() }
        }
    }

    /// Beetle says at each start and sign-in that a newer one is out (`/api/me`): the banner needn't wait for the next look.
    func told(of name: String) { if release?.name != name { Task { await look() } } }

    private func look() async {
        // An older Beetle has no word for the Mac app, or none has been published: nothing is offered.
        guard let j = try? await Api.shared.get("/api/get") else { return }
        let r = MacRelease(j["macos"])
        release = r.flatMap { $0.fits(build: Config.build, os: ProcessInfo.processInfo.operatingSystemVersion) ? $0 : nil }
        offered = release.flatMap { $0.code > later ? $0 : nil }
    }

    func putOff() { if let release { later = release.code }; offered = nil }

    func get() {
        guard let release, let url = URL(string: release.url.hasPrefix("http") ? release.url : Endpoints.backend + release.url) else { return }
        if case .getting = stage { return }
        // Without a checksum there is nothing to check the file against: the browser gets it then.
        guard let want = release.sha256, url.scheme == "https" || url.host == "localhost" else { NSWorkspace.shared.open(url); return }
        stage = .getting(0)
        Task {
            do {
                let file = try await Download.file(url) { p in Task { @MainActor in if case .getting = self.stage { self.stage = .getting(p) } } }
                guard Self.sum(file) == want else {
                    try? FileManager.default.removeItem(at: file)
                    stage = .failed("The download didn’t match. Try again.")
                    return
                }
                let folder = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory
                let to = Download.free(folder.appendingPathComponent("Beetle-\(release.name).\(url.pathExtension.nilIfBlank ?? "dmg")"))
                try FileManager.default.moveItem(at: file, to: to)
                stage = .ready(to)
                NSWorkspace.shared.open(to)
            } catch { stage = .failed(error.saying) }
        }
    }

    static func sum(_ file: URL) -> String? {
        guard let h = try? FileHandle(forReadingFrom: file) else { return nil }
        defer { try? h.close() }
        var sha = SHA256()
        while let d = try? h.read(upToCount: 1 << 20), !d.isEmpty { sha.update(data: d) }
        return sha.finalize().map { String(format: "%02x", $0) }.joined()
    }
}

/// The one banner that says a newer Beetle is there.
struct UpdateBanner: View {
    private var up: Updates { Beetle.updates }

    var body: some View {
        if let r = up.offered {
            HStack(spacing: 10) {
                PhIcon(Ph.arrowCircleDown, size: 20, tint: Ui.accent)
                VStack(alignment: .leading, spacing: 1) {
                    Text(title(r)).type(Txt.label).lineLimit(1)
                    Text(detail(r)).type(Txt.small).lineLimit(2)
                }
                Spacer(minLength: 0)
                button
                if !working { IconBtn(Ph.x, "Later", tint: Ui.textMuted, size: 24) { withAnimation { up.putOff() } } }
            }
            .padding(10)
            .background(Ui.raised, in: Shapes.control)
            .overlay { Shapes.control.strokeBorder(Ui.border, lineWidth: 1) }
            .transition(.opacity)
        }
    }

    private var working: Bool { if case .getting = up.stage { return true }; return false }
    private func title(_ r: MacRelease) -> String { if case .ready = up.stage { return "Beetle \(r.name) is downloaded" }; return "Beetle \(r.name) is ready" }
    private func detail(_ r: MacRelease) -> String {
        switch up.stage {
        case .idle: return "You have \(Config.version)"
        case .getting(let p): return "\(Int(p * 100))%"
        case .ready: return "Quit Beetle, then drag it into Applications"
        case .failed(let why): return why
        }
    }

    @ViewBuilder private var button: some View {
        switch up.stage {
        case .getting: Dots()
        case .ready(let f): Btn("Show", look: .accent) { NSWorkspace.shared.open(f) }
        case .failed: Btn("Try again", look: .accent) { up.get() }
        case .idle: Btn("Update", look: .accent) { up.get() }
        }
    }
}

/// A file from an address, with how far it is.
enum Download {
    private final class Watch: NSObject, URLSessionDownloadDelegate {
        let told: @Sendable (Double) -> Void
        init(_ told: @escaping @Sendable (Double) -> Void) { self.told = told }
        func urlSession(_ s: URLSession, downloadTask: URLSessionDownloadTask, didWriteData: Int64, totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64) {
            if totalBytesExpectedToWrite > 0 { told(Double(totalBytesWritten) / Double(totalBytesExpectedToWrite)) }
        }
        func urlSession(_ s: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {}
    }

    static func file(_ url: URL, _ told: @escaping @Sendable (Double) -> Void) async throws -> URL {
        let (at, res) = try await URLSession.shared.download(from: url, delegate: Watch(told))
        guard let http = res as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw ApiError(status: (res as? HTTPURLResponse)?.statusCode ?? 0, code: "download", message: "The download didn’t work. Try again.")
        }
        let keep = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.moveItem(at: at, to: keep)
        return keep
    }

    /// A name nothing has yet: "Beetle 2.dmg" when "Beetle.dmg" is there.
    static func free(_ want: URL) -> URL {
        var n = 2, at = want
        let base = want.deletingPathExtension().lastPathComponent, ext = want.pathExtension
        while FileManager.default.fileExists(atPath: at.path) {
            at = want.deletingLastPathComponent().appendingPathComponent("\(base) \(n)" + (ext.isEmpty ? "" : ".\(ext)"))
            n += 1
        }
        return at
    }
}
