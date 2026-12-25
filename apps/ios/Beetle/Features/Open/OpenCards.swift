import SwiftUI
import UIKit

/// What Beetle said of the links seen so far (`GET /api/open/card`), each asked about once.
@MainActor
@Observable
final class OpenCards {
    static let shared = OpenCards()

    private var known: [String: OpenCard] = [:]
    @ObservationIgnored private var asking: [String: Task<OpenCard?, Never>] = [:]

    func card(_ url: URL) -> OpenCard? { known[url.absoluteString] }

    /// The link's card, from Beetle the first time; nil when Beetle could not say.
    func ask(_ url: URL) async -> OpenCard? {
        let key = url.absoluteString
        if let c = known[key] { return c }
        if let t = asking[key] { return await t.value }
        let t = Task { () -> OpenCard? in
            guard let j = try? await Beetle.api.get("/api/open/card?u=\(key.enc)"), j.isObject, j["error"].isObject == false else { return nil }
            return OpenCard(j)
        }
        asking[key] = t
        let c = await t.value
        asking[key] = nil
        if let c {
            if known.count > 400 { known.removeAll() }
            known[key] = c
        }
        return c
    }

    func forget() { known.removeAll() }
}

/// Opening things: a link goes where its card says, and what Beetle shows itself comes up in the sheet.
@MainActor
enum Open {
    /// The page in front, whatever is presented over the app.
    static func top() -> UIViewController? {
        guard var top = Windows.keyWindow?.rootViewController else { return nil }
        while let next = top.presentedViewController, !next.isBeingDismissed { top = next }
        return top
    }

    /// A link was tapped. One Beetle may open itself is asked about first (it is quick, and kept);
    /// anything else goes to the browser sheet as before.
    static func link(_ url: URL) {
        // In an app this sign-in can't use: its own website.
        guard Access.shared.opens(url) else { Access.shared.link(url); return }
        guard OpenLinks.wants(url, base: Beetle.api.base) else { ChatText.browser(url); return }
        if let c = OpenCards.shared.card(url) { follow(c, url); return }
        Task {
            if let c = await OpenCards.shared.ask(url) { follow(c, url) } else { ChatText.browser(url) }
        }
    }

    /// Where a card leads: the sheet, a chat here, or out to the browser.
    static func follow(_ c: OpenCard, _ url: URL) {
        if c.access != nil || c.needs != nil {
            // Beetle knows better than what was last read of the sign-in's apps.
            Task { await Access.shared.load(now: true); Access.shared.link(url) }
            return
        }
        switch c.how {
        case "viewer", "window":
            OpenSheet.show(.link(c.web.isEmpty ? url.absoluteString : c.web))
        case "chat":
            if case .chat(let key) = OpenLinks.chat(c, items: Beetle.repo.items) { chat(key) } else { ChatText.browser(url) }
        case "call":
            // A Ring call by its link is Ring's own page to join: Beetle places and answers calls
            // with the people in its list, and has no way into a call it only knows the id of.
            UIApplication.shared.open(url)
        default:
            ChatText.browser(url)
        }
    }

    /// That chat, with every sheet over the app put away first.
    static func chat(_ key: String) {
        if let root = Windows.keyWindow?.rootViewController, root.presentedViewController != nil { root.dismiss(animated: true) }
        if let item = Beetle.repo.item(key), item.unfinished { Beetle.nav.openSilicon(key, unfinished: true) } else { Beetle.nav.openChat(key) }
        Windows.bring()
    }
}

/// A link as its card: what it is called, its kind and size and whose it is, and a deck's first
/// slide (web/tab/tab.js carded). Until Beetle has said, and when it has nothing to say, `plain`.
struct OpenCardView<Plain: View>: View {
    var url: URL
    var wide: CGFloat = 320
    @ViewBuilder var plain: () -> Plain

    var body: some View {
        Group {
            if let c = OpenCards.shared.card(url), c.drawn { OpenCardFace(card: c, wide: wide) { Open.follow(c, url) } } else { plain() }
        }
        .task(id: url) {
            if Access.shared.opens(url), OpenLinks.wants(url, base: Beetle.api.base) { _ = await OpenCards.shared.ask(url) }
        }
    }
}

struct OpenCardFace: View {
    var card: OpenCard
    var wide: CGFloat
    var tap: () -> Void

    var body: some View {
        Group {
            if card.isFile { file } else { link }
        }
        .frame(minWidth: 200, maxWidth: min(wide, 320), alignment: .leading)
        .background(Ui.background)
        .clipShape(Shapes.container)
        .overlay { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) }
        .contentShape(Shapes.container)
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(verbatim: String(card.title.prefix(160))).type(Txt.label).lineLimit(1).truncationMode(.middle)
            if !card.sub.isBlank { Text(verbatim: String(card.sub.prefix(120))).type(Txt.tiny).lineLimit(1) }
        }
    }

    /// A file: a small preview where the icon is, "PDF · 1.5 MB" under its name, and a download button.
    private var file: some View {
        HStack(spacing: 0) {
            Button(action: tap) {
                HStack(spacing: 10) {
                    OpenPreview(card: card)
                    words
                    Spacer(minLength: 0)
                }
                .padding(.leading, 10).padding(.vertical, 8)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityElement(children: .ignore)
            .accessibilityAddTraits(.isButton)
            .accessibilityLabel("\(card.title)\(card.sub.isBlank ? "" : ", \(card.sub)")")
            .accessibilityHint("Opens it")
            if let address = card.download { OpenDownloadButton(card: card, address: address).padding(.horizontal, 4) } else { Color.clear.frame(width: 12) }
        }
    }

    private var link: some View {
        Button(action: tap) {
            VStack(alignment: .leading, spacing: 0) {
                if let thumb = card.thumb {
                    // Its place is kept while it loads: a slide is as wide as it is, sixteen to nine.
                    RemoteImage(thumb, pixels: 900) { Ui.muted }
                        .frame(maxWidth: .infinity).aspectRatio(16 / 9, contentMode: .fit)
                        .clipped()
                    Rectangle().fill(Ui.border).frame(height: 1)
                }
                HStack(spacing: 10) {
                    PhIcon(Ph.named(card.icon) ?? Ph.link, size: 20, tint: Ui.secondary).frame(width: 36, height: 36).background(Ui.muted, in: Shapes.control)
                    words
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 12).padding(.vertical, 8)
            }
            .frame(width: card.thumb == nil ? nil : min(wide, 300))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityAddTraits(.isButton)
        .accessibilityLabel("\(card.title)\(card.sub.isBlank ? "" : ", \(card.sub)")")
        .accessibilityHint("Opens it")
    }
}

/// Previews Beetle was asked for, each address once: kept for as long as the app runs (the
/// address changes when the file does), and one Beetle had none for is not asked about again.
@MainActor
@Observable
final class OpenPreviews {
    static let shared = OpenPreviews()

    private var peeks: [String: OpenPeek] = [:]
    @ObservationIgnored private var none: Set<String> = []
    @ObservationIgnored private var asking: Set<String> = []

    func peek(_ address: String) -> OpenPeek? { peeks[address] }
    func has(none address: String) -> Bool { none.contains(address) }
    func noPreview(_ address: String) { none.insert(address) }

    /// How the file begins, asked for once.
    func ask(_ address: String) async {
        guard peeks[address] == nil, !none.contains(address), !asking.contains(address) else { return }
        asking.insert(address)
        defer { asking.remove(address) }
        do {
            let j = try await Beetle.api.get(address)
            if let p = OpenPeek(j) {
                if peeks.count > 300 { peeks.removeAll() }
                peeks[address] = p
            } else { none.insert(address) }
        } catch {
            // "No preview" stands; anything else (offline, busy) may be asked again another time.
            if let e = error as? ApiError, (400..<500).contains(e.status) { none.insert(address) }
        }
    }

    func forget() { peeks.removeAll(); none.removeAll() }
}

/// Where a file card's icon is: its small picture, or how its text begins, once Beetle has given
/// it; the kind's icon until then, and when there is none. Asked for only as the card comes on screen.
struct OpenPreview: View {
    var card: OpenCard
    private let side: CGFloat = 44
    @State private var failed = false

    var body: some View {
        let previews = OpenPreviews.shared
        ZStack {
            Shapes.control.fill(Ui.muted)
            if let thumb = card.thumb, !failed, !previews.has(none: thumb) {
                RemoteImage(thumb, pixels: 160, onFail: { failed = true; previews.noPreview(thumb) }) { icon }
                    .frame(width: side, height: side)
                    .clipShape(Shapes.control)
            } else if let page = OpenPdfPages.shared.page(card) {
                // A PDF's first page: as wide as the square, from the top of the page.
                Image(uiImage: page).resizable().aspectRatio(contentMode: .fill)
                    .frame(width: side, height: side, alignment: .top)
                    .clipShape(Shapes.control)
                    .overlay { Shapes.control.strokeBorder(Ui.border, lineWidth: 1) }
                    .transition(.opacity)
            } else if let address = card.peek, let p = previews.peek(address) {
                OpenPeekPage(peek: p).frame(width: side, height: side).clipShape(Shapes.control)
                    .overlay { Shapes.control.strokeBorder(Ui.border, lineWidth: 1) }
                    .transition(.opacity)
            } else {
                icon
            }
        }
        .frame(width: side, height: side)
        .task(id: card.peek) {
            if card.thumb == nil, let address = card.peek { await previews.ask(address) }
        }
        // Only as the card comes on screen: the file itself is fetched for it.
        .task(id: OpenPdfPages.key(card)) {
            if card.thumb == nil { await OpenPdfPages.shared.ask(card) }
        }
        .accessibilityHidden(true)
    }

    private var icon: some View { PhIcon(Ph.named(card.icon) ?? Ph.file, size: 22, tint: Ui.secondary) }
}

/// A text file's first lines drawn tiny, as a page; a table's first rows as a small grid.
struct OpenPeekPage: View {
    var peek: OpenPeek

    var body: some View {
        // Drawn over the square, never sizing it: a long first line would otherwise widen the page
        // and show its middle.
        Ui.background.overlay(alignment: .topLeading) {
            if !peek.rows.isEmpty {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(peek.rows.enumerated()), id: \.offset) { i, row in
                        HStack(spacing: 0) {
                            ForEach(Array(row.prefix(4).enumerated()), id: \.offset) { _, cell in
                                Text(verbatim: cell).font(.system(size: 3.2, weight: i == 0 ? .semibold : .regular)).foregroundStyle(Ui.secondary).lineLimit(1)
                                    .frame(width: 13, height: 6, alignment: .leading).padding(.leading, 1.5)
                                    .overlay(alignment: .trailing) { Ui.border.frame(width: 0.5) }
                            }
                        }
                        .overlay(alignment: .bottom) { Ui.border.frame(height: 0.5) }
                    }
                }
                .padding(.top, 2)
            } else {
                Text(verbatim: peek.lines.joined(separator: "\n"))
                    .font(.system(size: 3.4, design: .monospaced)).foregroundStyle(Ui.secondary)
                    .lineSpacing(0.6)
                    .fixedSize(horizontal: true, vertical: true)
                    .padding(4)
            }
        }
        .clipped()
    }
}

/// Cards, the viewer, and chat attachments all fetch with the same app session. A fresh
/// destination for every save lets two files with the same name coexist in the share sheet.
enum OpenFile {
    static func fetch(_ address: String, name: String, cache: URL? = nil, watch: DownloadWatch? = nil) async throws -> URL {
        let api = Api.shared
        let owner = api.store.current
        let url = api.url(address)
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 600)
        request.httpShouldHandleCookies = false
        if OpenLinks.sameOrigin(url, base: api.base) { api.dress(&request) }
        let (tmp, res) = try await URLSession.shared.download(for: request, delegate: watch)
        defer { try? FileManager.default.removeItem(at: tmp) }
        try Task.checkCancellation()
        guard owner == api.store.current else { throw CancellationError() }
        guard let http = res as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let said = (try? Data(contentsOf: tmp, options: .mappedIfSafe)).flatMap { JSON.parse($0) }?["error"].so("message")
            throw ApiError(status: (res as? HTTPURLResponse)?.statusCode ?? 0, code: "file_unavailable",
                           message: said ?? "That file can’t be downloaded right now.")
        }
        let to = cache ?? ChatFiles.place(named: OpenSheetModel.fileName(name, suggested: http.suggestedFilename))
        do { try FileManager.default.moveItem(at: tmp, to: to) } catch {
            // Another request for the same cached attachment may have finished first.
            guard cache != nil, FileManager.default.fileExists(atPath: to.path) else { throw error }
        }
        return to
    }
}

/// Files on their way down from a card's download button, and how far each has come.
@MainActor
@Observable
final class OpenDownloads {
    static let shared = OpenDownloads()

    /// By address: 0…1, or -1 while its size is not known.
    private(set) var going: [String: Double] = [:]
    @ObservationIgnored private var tasks: [String: Task<Void, Never>] = [:]

    /// The file comes down (straight to a file of the app's, with the app's sign-in), then the
    /// phone's share sheet has it: Save to Files, AirDrop, another app. Pressed again while it is
    /// on its way, it stops.
    func press(_ card: OpenCard, _ address: String) {
        if let t = tasks[address] { t.cancel(); return }
        going[address] = -1
        tasks[address] = Task {
            defer { tasks[address] = nil; going[address] = nil }
            do {
                let watch = DownloadWatch { [weak self] p in Task { @MainActor in if self?.going[address] != nil { self?.going[address] = p ?? -1 } } }
                let to = try await OpenFile.fetch(address, name: card.fileName ?? card.title, watch: watch)
                guard !Task.isCancelled, let top = Open.top() else { return }
                Feel.success()
                let share = UIActivityViewController(activityItems: [to], applicationActivities: nil)
                if let p = share.popoverPresentationController {
                    p.sourceView = top.view
                    p.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.midY, width: 1, height: 1)
                }
                top.present(share, animated: true)
            } catch {
                if error is CancellationError || (error as? URLError)?.code == .cancelled { return }
                Feel.warn()
                Toast.show((error as? ApiError)?.saying ?? "That file can’t be downloaded right now.")
            }
        }
    }
}

/// A card's small download button: an arrow; a ring that fills while the file comes down.
struct OpenDownloadButton: View {
    var card: OpenCard
    var address: String

    var body: some View {
        let part = OpenDownloads.shared.going[address]
        Button { Feel.tap(); OpenDownloads.shared.press(card, address) } label: {
            ZStack {
                if let part {
                    if part < 0 { Dots() } else { ProgressRing(part: part).frame(width: 22, height: 22) }
                } else {
                    PhIcon(Ph.downloadSimple, size: 20, tint: Ui.ink)
                }
            }
            .frame(width: 40, height: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(RoundPress())
        .accessibilityLabel(part == nil ? "Download \(card.title)" : "Downloading \(card.title)")
        .accessibilityHint(part == nil ? "" : "Stops it")
    }
}
