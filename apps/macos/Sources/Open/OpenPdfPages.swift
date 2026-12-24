import SwiftUI
import PDFKit
import CryptoKit

/// The first page of a PDF behind a file card, drawn small for where the card's icon is. Beetle
/// gives no ready picture for a PDF (the web app draws the page itself, web/preview.js), so the
/// Mac does the same: the file's bytes, page one through PDFKit off the main thread, and the
/// small picture kept on disk so it is made once. Only for files of a known size up to 12 MB, and
/// never for a card that needs a sign-in or whose file is missing.
@MainActor
@Observable
final class OpenPdfPages {
    static let shared = OpenPdfPages()

    /// The largest file fetched for its first page (the web's own limit).
    nonisolated static let most = 12_000_000
    /// How wide the kept picture is, in pixels: the square it shows in is 44 points.
    nonisolated static let width: CGFloat = 220

    private var pages: [String: NSImage] = [:]
    @ObservationIgnored private var none: Set<String> = []
    @ObservationIgnored private var asking: Set<String> = []
    @ObservationIgnored private var busy = false
    @ObservationIgnored private var waiting: [CheckedContinuation<Void, Never>] = []

    init() { Task.detached(priority: .background) { Self.tidy() } }

    // ---------- which cards, and under what name ----------

    /// Whether this card gets a first page: a PDF Beetle knows the size of, small enough to fetch,
    /// with an address on this Beetle to fetch it from.
    nonisolated static func wanted(_ card: OpenCard) -> Bool {
        guard card.fileKind == "pdf", card.needs == nil, !card.missing, address(card) != nil else { return false }
        guard let size = card.size, size > 0, size <= most else { return false }
        return true
    }

    /// Where its bytes are.
    nonisolated static func address(_ card: OpenCard) -> String? { card.src ?? card.download }

    /// What its picture is kept under: the link, the file's size and when it last changed, so a
    /// file that changes gets a new picture.
    nonisolated static func key(_ card: OpenCard) -> String? {
        guard wanted(card) else { return nil }
        let link = card.web.isEmpty ? (address(card) ?? "") : card.web
        let text = "\(link)|\(card.size ?? 0)|\(card.updated ?? "")"
        return SHA256.hash(data: Data(text.utf8)).prefix(16).map { String(format: "%02x", $0) }.joined()
    }

    private nonisolated static var dir: URL {
        Config.caches.appendingPathComponent("open-pdf", isDirectory: true)
    }

    private nonisolated static func file(_ key: String) -> URL { dir.appendingPathComponent("\(key).jpg") }

    // ---------- the picture ----------

    func page(_ card: OpenCard) -> NSImage? { Self.key(card).flatMap { pages[$0] } }

    /// Makes the card's first page, once: from disk when it was drawn before, else from the file.
    func ask(_ card: OpenCard) async {
        guard let key = Self.key(card), let address = Self.address(card) else { return }
        guard pages[key] == nil, !none.contains(key), !asking.contains(key) else { return }
        asking.insert(key)
        defer { asking.remove(key) }
        let file = Self.file(key)
        if let kept = await Task.detached(priority: .utility, operation: { try? Data(contentsOf: file) }).value, let img = NSImage(data: kept) {
            show(key, img)
            return
        }
        // One file at a time: several megabytes each, and a thread full of PDFs is common.
        await enter()
        defer { leave() }
        if Task.isCancelled { return }
        do {
            let (data, res) = try await Api.shared.data(address)
            let status = (res as? HTTPURLResponse)?.statusCode ?? 0
            guard (200..<300).contains(status) else {
                // Refused or gone: not asked again. Busy or failing on Beetle's side: another time.
                if (400..<500).contains(status) { none.insert(key) }
                return
            }
            guard data.count <= Self.most + 4096 else { none.insert(key); return }
            let small = await Task.detached(priority: .utility) { () -> Data? in
                guard let jpeg = Self.draw(data) else { return nil }
                try? FileManager.default.createDirectory(at: Self.dir, withIntermediateDirectories: true)
                try? jpeg.write(to: file, options: .atomic)
                return jpeg
            }.value
            if let small, let img = NSImage(data: small) { show(key, img) } else { none.insert(key) }
        } catch {
            // Offline, or the card left the screen: asked again when it next shows.
        }
    }

    private func show(_ key: String, _ img: NSImage) {
        if pages.count > 200 { pages.removeAll() }
        withAnimation(.easeOut(duration: 0.2)) { pages[key] = img }
    }

    private func enter() async {
        if busy { await withCheckedContinuation { waiting.append($0) } } else { busy = true }
    }

    private func leave() {
        if waiting.isEmpty { busy = false } else { waiting.removeFirst().resume() }
    }

    /// Page one of a PDF as a small JPEG, `width` pixels wide and no taller than twice that (the
    /// top of a long page). Nil when it is not a PDF, is locked, or has no page.
    nonisolated static func draw(_ data: Data) -> Data? {
        guard let doc = PDFDocument(data: data), !doc.isLocked, let page = doc.page(at: 0) else { return nil }
        let box = page.bounds(for: .cropBox)
        let turned = page.rotation % 180 != 0
        let w = turned ? box.height : box.width
        let h = turned ? box.width : box.height
        guard w > 1, h > 1 else { return nil }
        let scale = width / w
        let size = CGSize(width: width, height: min((h * scale).rounded(), width * 2))
        guard let g = CGContext(data: nil, width: Int(size.width), height: Int(size.height), bitsPerComponent: 8, bytesPerRow: 0,
                                space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        g.setFillColor(CGColor(gray: 1, alpha: 1))
        g.fill(CGRect(origin: .zero, size: size))
        // The top of the page goes to the top of the picture.
        g.translateBy(x: 0, y: size.height - h * scale)
        g.scaleBy(x: scale, y: scale)
        page.draw(with: .cropBox, to: g)
        guard let img = g.makeImage() else { return nil }
        return NSBitmapImageRep(cgImage: img).representation(using: .jpeg, properties: [.compressionFactor: 0.82])
    }

    /// The sign-in ended: nothing drawn from its files stays, in memory or on disk.
    func forget() {
        pages.removeAll()
        none.removeAll()
        let dir = Self.dir
        Task.detached(priority: .utility) { try? FileManager.default.removeItem(at: dir) }
    }

    /// Kept pictures are small (a few KB each); past 400 of them the oldest half goes.
    private nonisolated static func tidy() {
        let fm = FileManager.default
        guard let all = try? fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.contentModificationDateKey]), all.count > 400 else { return }
        let byAge = all.sorted { a, b in
            let x = (try? a.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
            let y = (try? b.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
            return x < y
        }
        for f in byAge.prefix(all.count / 2) { try? fm.removeItem(at: f) }
    }
}
