import SwiftUI
import ImageIO
import CryptoKit

extension Owner {
    var localKey: String { Self.digest(base + "|" + accountId) }
    static func digest(_ s: String) -> String {
        SHA256.hash(data: Data(s.utf8)).prefix(16).map { String(format: "%02x", $0) }.joined()
    }
}

// Shared with the extensions. Only downloads live here, never files waiting to go out.
actor MediaDisk {
    static let shared = MediaDisk()
    private var round = 0
    private var downloads = [URL:Task<URL,Error>]()
    static func folder(_ dir: URL) throws {
        var dir = dir
        var attributes: [FileAttributeKey: Any] = [.posixPermissions: 0o700]
        #if os(iOS)
        attributes[.protectionKey] = FileProtectionType.completeUntilFirstUserAuthentication
        #endif
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true, attributes: attributes)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try dir.setResourceValues(values)
    }

    static func dir(_ owner: Owner) -> URL { Config.pictures.appendingPathComponent(owner.localKey) }
    static func file(_ url: String, owner: Owner) -> URL { dir(owner).appendingPathComponent(Owner.digest(url)) }

    static func bytes(_ dir: URL, before cutoff: Date? = nil) -> Int64 {
        let fm = FileManager.default
        let keys: Set<URLResourceKey> = [.fileSizeKey,.contentModificationDateKey,.isRegularFileKey]
        guard let files = fm.enumerator(at: dir, includingPropertiesForKeys: Array(keys)) else { return 0 }
        var total: Int64 = 0
        for case let file as URL in files {
            guard let v = try? file.resourceValues(forKeys: keys), v.isRegularFile == true else { continue }
            if let cutoff, let date = v.contentModificationDate, date < cutoff {
                try? fm.removeItem(at: file)
            } else { total += Int64(v.fileSize ?? 0) }
        }
        return total
    }

    static func touch(_ file: URL, now: Date = Date()) {
        // URL resource values can still report the date from before the last touch.
        let fm = FileManager.default
        guard let date = (try? fm.attributesOfItem(atPath: file.path))?[.modificationDate] as? Date,
              now.timeIntervalSince(date) >= 86_400 else { return }
        try? fm.setAttributes([.modificationDate: now], ofItemAtPath: file.path)
    }

    func size() -> Int64 { SessionStore.shared.owner.map { Self.bytes(Self.dir($0)) } ?? 0 }
    func sweep(_ days: Int) {
        guard days > 0, let owner = SessionStore.shared.owner else { return }
        _ = Self.bytes(Self.dir(owner), before: Date().addingTimeInterval(-Double(days) * 86_400))
    }
    func clear(_ owner: Owner) {
        round += 1
        for task in downloads.values { task.cancel() }
        downloads = [:]
        try? FileManager.default.removeItem(at: Self.dir(owner))
    }
    func seen(_ url: String, owner: Owner) { Self.touch(Self.file(url,owner: owner)) }

    func bytes(_ url: String, owner: Owner?) async -> Data? {
        let file = owner.map { Self.file(url, owner: $0) }
        if let file, let data = try? Data(contentsOf: file, options: .mappedIfSafe), !data.isEmpty {
            Self.touch(file)
            return data
        }
        let asked = round
        guard owner == SessionStore.shared.owner,
              let (data, res) = try? await Api.shared.data(url), let http = res as? HTTPURLResponse else { return nil }
        if http.statusCode >= 400, let why = FileRefusal(data, status: http.statusCode) { FileShut.heard(url, why) }
        guard (200..<300).contains(http.statusCode), !data.isEmpty, asked == round, owner == SessionStore.shared.owner else { return nil }
        if let file {
            try? Self.folder(file.deletingLastPathComponent())
            try? data.write(to: file, options: Config.writing)
        }
        return data
    }

    func local(_ url: String, name: String, owner: Owner, download: Bool, fetch: @escaping @Sendable (URL) async throws -> URL) async throws -> URL {
        guard owner == SessionStore.shared.owner else { throw CancellationError() }
        let dir = Self.dir(owner).appendingPathComponent(Owner.digest(url) + ".files")
        let file = dir.appendingPathComponent(name)
        let asked = round
        if let task = downloads[file] {
            let saved = try await task.value
            guard asked == round, owner == SessionStore.shared.owner else { throw CancellationError() }
            return saved
        }
        if FileManager.default.fileExists(atPath: file.path) { Self.touch(file); return file }
        guard download else { throw CocoaError(.fileReadNoSuchFile) }
        try Self.folder(dir)
        let task = Task { try await fetch(file) }
        downloads[file] = task
        defer { if asked == round { downloads[file] = nil } }
        let saved = try await task.value
        guard asked == round, owner == SessionStore.shared.owner else { throw CancellationError() }
        #if os(iOS)
        try FileManager.default.setAttributes([.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication], ofItemAtPath: file.path)
        #endif
        return saved
    }
}

/// Pictures from the network: Beetle's own with the sign-in (its cookie, for Beetle's host only),
/// anyone else's without. Kept in memory and on disk, decoded off the main thread at the size shown.
final class Pictures: @unchecked Sendable {
    static let shared = Pictures()

    private let memory = NSCache<NSString, NativeImage>()
    private let lock = NSLock()
    private var running: [String: Task<NativeImage?, Never>] = [:]
    /// Raised at each clearing: what was asked for before it is not kept.
    private var round = 0

    init() {
        memory.totalCostLimit = 96 * 1024 * 1024
    }

    func file(_ url: String) -> URL {
        guard let owner = SessionStore.shared.owner else { return Config.pictures.appendingPathComponent("none") }
        return MediaDisk.file(url,owner: owner)
    }

    private func key(_ url: String, _ pixels: CGFloat, _ owner: Owner?) -> String {
        "\(owner?.base ?? "")|\(owner?.accountId ?? "")|\(url)#\(Int(pixels))"
    }
    func cached(_ url: String, pixels: CGFloat) -> NativeImage? {
        memory.object(forKey: key(url,pixels,SessionStore.shared.owner) as NSString)
    }

    /// The picture's bytes: from disk when it was fetched before, else from the network.
    func bytes(_ url: String) async -> Data? {
        let owner = SessionStore.shared.owner
        let data = await MediaDisk.shared.bytes(url,owner: owner)
        return owner == SessionStore.shared.owner ? data : nil
    }

    /// Signed out: the pictures of their chats go with them.
    func clear() {
        lock.withLock {
            round += 1
            memory.removeAllObjects()
            running.removeAll()
        }
    }

    /// The picture, no larger than `pixels` on its long side (0 for as it is). Animated ones keep their frames.
    func image(_ url: String, pixels: CGFloat = 0) async -> NativeImage? {
        let owner = SessionStore.shared.owner
        let key = key(url,pixels,owner)
        if let hit = memory.object(forKey: key as NSString) {
            if let owner, !url.hasPrefix("data:") { await MediaDisk.shared.seen(url,owner: owner) }
            return owner == SessionStore.shared.owner ? hit : nil
        }
        let task = request(url,pixels,owner,key)
        let out = await task.value
        return owner == SessionStore.shared.owner ? out : nil
    }

    private func request(_ url: String, _ pixels: CGFloat, _ owner: Owner?, _ key: String) -> Task<NativeImage?,Never> {
        lock.lock()
        defer { lock.unlock() }
        let asked = round
        if let t = running[key] { return t }
        let task = Task.detached(priority: .userInitiated) { [self] () -> NativeImage? in
            defer { lock.withLock { if round == asked { running[key] = nil } } }
            let img: NativeImage?
            if url.hasPrefix("data:") {
                img = Pictures.written(url, pixels: pixels)
            } else {
                guard let data = await MediaDisk.shared.bytes(url,owner: owner) else { return nil }
                img = Pictures.decode(data, pixels: pixels)
                if img == nil, let owner { try? FileManager.default.removeItem(at: MediaDisk.file(url,owner: owner)) }
            }
            guard let img, owner == SessionStore.shared.owner else { return nil }
            let cost = Int(img.size.width * img.size.height * 4) * img.frameCount
            return lock.withLock {
                guard round == asked else { return nil }
                memory.setObject(img, forKey: key as NSString, cost: cost)
                return img
            }
        }
        running[key] = task
        return task
    }

    /// A picture written into its own address (`data:…;base64,…`), as the store has for some apps. Those are
    /// drawings (SVG), which a Mac can read and an iPhone can't: there, what stands in for the picture stays.
    static func written(_ url: String, pixels: CGFloat) -> NativeImage? {
        guard url.utf8.count < 400_000, let comma = url.firstIndex(of: ","), url[..<comma].hasSuffix(";base64"),
              let data = Data(base64Encoded: String(url[url.index(after: comma)...])) else { return nil }
        if let img = decode(data, pixels: pixels) { return img }
        #if os(macOS)
        guard url.hasPrefix("data:image/svg"), let drawing = NSImage(data: data), drawing.size.width > 0, drawing.size.height > 0 else { return nil }
        let scale = (pixels > 0 ? pixels : 512) / max(drawing.size.width, drawing.size.height)
        let w = max(1, Int(drawing.size.width * scale)), h = max(1, Int(drawing.size.height * scale))
        guard let to = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(cgContext: to, flipped: false)
        drawing.draw(in: NSRect(x: 0, y: 0, width: w, height: h))
        NSGraphicsContext.restoreGraphicsState()
        return to.makeImage().map(NativeImage.of)
        #else
        return nil
        #endif
    }

    static func decode(_ data: Data, pixels: CGFloat) -> NativeImage? {
        guard let src = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
        let count = CGImageSourceGetCount(src)
        guard count > 0 else { return nil }
        var opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceShouldCacheImmediately: true]
        opts[kCGImageSourceThumbnailMaxPixelSize] = pixels > 0 ? pixels : 4096
        func frame(_ i: Int) -> CGImage? { CGImageSourceCreateThumbnailAtIndex(src, i, opts as CFDictionary) }
        if count == 1 { return frame(0).map(NativeImage.of) }
        // A GIF (or animated WebP, APNG): its frames, each for as long as it asks.
        var frames: [CGImage] = []
        var total = 0.0
        let step = max(1, count / 120)
        for i in stride(from: 0, to: count, by: step) {
            guard let f = frame(i) else { continue }
            let props = CGImageSourceCopyPropertiesAtIndex(src, i, nil) as? [CFString: Any]
            let gif = (props?[kCGImagePropertyGIFDictionary] ?? props?[kCGImagePropertyWebPDictionary] ?? props?[kCGImagePropertyPNGDictionary]) as? [CFString: Any]
            let d = (gif?[kCGImagePropertyGIFUnclampedDelayTime] as? Double) ?? (gif?[kCGImagePropertyGIFDelayTime] as? Double) ?? 0.1
            total += (d < 0.02 ? 0.1 : d) * Double(step)
            frames.append(f)
        }
        guard !frames.isEmpty else { return nil }
        return frames.count == 1 ? .of(frames[0]) : .moving(frames, for: total)
    }
}

/// A picture from an address, with what shows until it is there (and if it never comes).
struct RemoteImage<Placeholder: View>: View {
    var url: String
    var pixels: CGFloat
    var fit = false
    var onFail: () -> Void
    @ViewBuilder var placeholder: () -> Placeholder
    @State private var image: NativeImage?

    init(_ url: String, pixels: CGFloat = 0, fit: Bool = false, onFail: @escaping () -> Void = {}, @ViewBuilder placeholder: @escaping () -> Placeholder) {
        self.url = url; self.pixels = pixels; self.fit = fit; self.onFail = onFail; self.placeholder = placeholder
        _image = State(initialValue: Pictures.shared.cached(Self.absolute(url), pixels: pixels))
    }

    private static func absolute(_ u: String) -> String { u.hasPrefix("http") || u.hasPrefix("file:") || u.hasPrefix("data:") ? u : Api.shared.base + u }

    var body: some View {
        ZStack {
            if let image {
                if image.moves {
                    AnimatedPicture(image: image, fit: fit)
                } else {
                    Image(native: image).resizable().aspectRatio(contentMode: fit ? .fit : .fill)
                }
            } else {
                placeholder()
            }
        }
        .task(id: url) {
            let u = Self.absolute(url)
            let owner = SessionStore.shared.owner
            if let hit = Pictures.shared.cached(u, pixels: pixels) {
                image = hit
                if let owner, !u.hasPrefix("data:") { await MediaDisk.shared.seen(u,owner: owner) }
                return
            }
            image = nil
            let got = await Pictures.shared.image(u, pixels: pixels)
            if Task.isCancelled || owner != SessionStore.shared.owner { return }
            if let got { withAnimation(.easeOut(duration: 0.18)) { image = got } } else { image = nil; onFail() }
        }
    }
}
