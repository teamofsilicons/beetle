import SwiftUI
import ImageIO
import CryptoKit

/// Pictures from the network: Beetle's own with the sign-in (its cookie, for Beetle's host only),
/// anyone else's without. Kept in memory and on disk, decoded off the main thread at the size shown.
final class Pictures: @unchecked Sendable {
    static let shared = Pictures()

    private let memory = NSCache<NSString, NSImage>()
    private let lock = NSLock()
    private var running: [String: Task<NSImage?, Never>] = [:]
    /// Raised at each clearing: what was asked for before it is not kept.
    private var round = 0
    private let dir: URL

    init() {
        memory.totalCostLimit = 96 * 1024 * 1024
        dir = Config.caches.appendingPathComponent("pictures", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }

    private func name(_ url: String) -> String {
        SHA256.hash(data: Data(url.utf8)).prefix(16).map { String(format: "%02x", $0) }.joined()
    }

    func file(_ url: String) -> URL { dir.appendingPathComponent(name(url)) }

    func cached(_ url: String, pixels: CGFloat) -> NSImage? { memory.object(forKey: "\(url)#\(Int(pixels))" as NSString) }

    /// The picture's bytes: from disk when it was fetched before, else from the network.
    func bytes(_ url: String) async -> Data? {
        let f = file(url)
        if let d = try? Data(contentsOf: f, options: .mappedIfSafe), !d.isEmpty { return d }
        let asked = lock.withLock { round }
        guard let (data, res) = try? await Api.shared.data(url), let http = res as? HTTPURLResponse, (200..<300).contains(http.statusCode), !data.isEmpty else { return nil }
        lock.withLock { if asked == round { try? data.write(to: f, options: .atomic) } }
        return data
    }

    /// Signed out: the pictures of their chats go with them.
    func clear() {
        lock.withLock {
            round += 1
            memory.removeAllObjects()
            for f in (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? [] { try? FileManager.default.removeItem(at: f) }
        }
    }

    /// The picture, no larger than `pixels` on its long side (0 for as it is). Animated ones keep their frames.
    func image(_ url: String, pixels: CGFloat = 0) async -> NSImage? {
        let key = "\(url)#\(Int(pixels))"
        if let hit = memory.object(forKey: key as NSString) { return hit }
        lock.lock()
        if let t = running[key] { lock.unlock(); return await t.value }
        let task = Task.detached(priority: .userInitiated) { [self] () -> NSImage? in
            guard let data = await bytes(url) else { return nil }
            let img = Pictures.decode(data, pixels: pixels)
            if let img {
                let cost = Int(img.size.width * img.size.height * 4) * max(1, img.moving?.frames.count ?? 1)
                memory.setObject(img, forKey: key as NSString, cost: cost)
            } else {
                // Not a picture after all (an error page, say): don't keep it.
                try? FileManager.default.removeItem(at: file(url))
            }
            return img
        }
        running[key] = task
        lock.unlock()
        let out = await task.value
        lock.lock(); running[key] = nil; lock.unlock()
        return out
    }

    static func decode(_ data: Data, pixels: CGFloat) -> NSImage? {
        guard let src = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
        let count = CGImageSourceGetCount(src)
        guard count > 0 else { return nil }
        var opts: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceShouldCacheImmediately: true]
        opts[kCGImageSourceThumbnailMaxPixelSize] = pixels > 0 ? pixels : 4096
        func frame(_ i: Int) -> CGImage? { CGImageSourceCreateThumbnailAtIndex(src, i, opts as CFDictionary) }
        if count == 1 { return frame(0).map { NSImage(cg: $0) } }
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
        return frames.count == 1 ? NSImage(cg: frames[0]) : NSImage(moving: MovingImage(frames: frames, duration: total))
    }
}

/// A picture from an address, with what shows until it is there (and if it never comes).
struct RemoteImage<Placeholder: View>: View {
    var url: String
    var pixels: CGFloat
    var fit = false
    var onFail: () -> Void
    @ViewBuilder var placeholder: () -> Placeholder
    @State private var image: NSImage?

    init(_ url: String, pixels: CGFloat = 0, fit: Bool = false, onFail: @escaping () -> Void = {}, @ViewBuilder placeholder: @escaping () -> Placeholder) {
        self.url = url; self.pixels = pixels; self.fit = fit; self.onFail = onFail; self.placeholder = placeholder
        _image = State(initialValue: Pictures.shared.cached(Self.absolute(url), pixels: pixels))
    }

    private static func absolute(_ u: String) -> String { u.hasPrefix("http") || u.hasPrefix("file:") ? u : Api.shared.base + u }

    var body: some View {
        ZStack {
            if let image {
                if let moving = image.moving {
                    AnimatedPicture(image: moving, fit: fit)
                } else {
                    Image(nsImage: image).resizable().aspectRatio(contentMode: fit ? .fit : .fill)
                }
            } else {
                placeholder()
            }
        }
        .task(id: url) {
            let u = Self.absolute(url)
            if let hit = Pictures.shared.cached(u, pixels: pixels) { image = hit; return }
            let got = await Pictures.shared.image(u, pixels: pixels)
            if Task.isCancelled { return }
            if let got { withAnimation(.easeOut(duration: 0.18)) { image = got } } else { image = nil; onFail() }
        }
    }
}

/// A picture that moves (a GIF): its frames, held by the NSImage that shows the first of them.
/// (NSImage can't be subclassed with an initialiser of one's own in Swift.)
final class MovingImage: @unchecked Sendable {
    let frames: [CGImage]
    let duration: Double
    init(frames: [CGImage], duration: Double) { self.frames = frames; self.duration = duration }
}

private nonisolated(unsafe) var movingKey: UInt8 = 0

extension NSImage {
    /// As large as its pixels.
    convenience init(cg: CGImage) { self.init(cgImage: cg, size: NSSize(width: cg.width, height: cg.height)) }

    convenience init(moving m: MovingImage) {
        self.init(cg: m.frames[0])
        objc_setAssociatedObject(self, &movingKey, m, .OBJC_ASSOCIATION_RETAIN)
    }
    var moving: MovingImage? { objc_getAssociatedObject(self, &movingKey) as? MovingImage }

    var cg: CGImage? { cgImage(forProposedRect: nil, context: nil, hints: nil) }
}

/// Draws a moving picture on a layer of its own, which SwiftUI's Image would show still.
struct AnimatedPicture: NSViewRepresentable {
    var image: MovingImage
    var fit = false

    final class Screen: NSView {
        var shown: MovingImage?

        override init(frame: NSRect) { super.init(frame: frame); wantsLayer = true; layer = CALayer(); layer?.masksToBounds = true }
        required init?(coder: NSCoder) { nil }
        override var intrinsicContentSize: NSSize { NSSize(width: NSView.noIntrinsicMetric, height: NSView.noIntrinsicMetric) }

        func show(_ image: MovingImage, fit: Bool) {
            layer?.contentsGravity = fit ? .resizeAspect : .resizeAspectFill
            guard shown !== image else { return }
            shown = image
            layer?.contents = image.frames[0]
            if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion { return }
            let a = CAKeyframeAnimation(keyPath: "contents")
            a.values = image.frames
            a.calculationMode = .discrete
            a.duration = max(0.05, image.duration)
            a.repeatCount = .infinity
            a.isRemovedOnCompletion = false
            layer?.add(a, forKey: "frames")
        }
    }

    func makeNSView(context: Context) -> Screen { Screen(frame: .zero) }
    func updateNSView(_ v: Screen, context: Context) { v.show(image, fit: fit) }
}
