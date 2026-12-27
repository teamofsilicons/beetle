// The iPhone's (apps/ios/Beetle/Features/Open/OpenLinks.swift), kept word for word.

import Foundation

// What Beetle opens itself (docs/open-natively.md in the server's folder, "For the phone apps"):
// which links are worth asking about, what Beetle says of one (its card), the viewer page's
// address, and what that page tells the sheet that holds it. Nothing here draws or asks anything.

/// What Beetle says of a link (`GET /api/open/card?u=`).
struct OpenCard: Hashable, Sendable {
    /// briefcase, write, calc, ring, dm, beetle, file, page.
    var kind = "page"
    var what = ""
    /// viewer, window, chat, call, web.
    var how = "web"
    var web = ""
    var site = ""
    /// A Phosphor icon's name.
    var icon = "link"
    var title = ""
    var sub = ""
    /// A picture of it, as a path on this Beetle.
    var thumb: String?
    /// A Silicon DM chat or person, or a Ring call.
    var id: String?
    /// A chat of this Beetle: "#/c/<id>" or "#/s/<handle>".
    var hash: String?
    /// A file (Briefcase's, or one on the web): what kind it is in one word (`image`, `pdf`, `text`, …;
    /// nil when the card is not a file's or nothing is known of it), the name to save it under, and
    /// where on this Beetle one GET downloads it.
    var fileKind: String?
    var fileName: String?
    var download: String?
    /// Bytes, when known.
    var size: Int?
    /// How a file made of text begins (`/api/open/peek?…`), as a path on this Beetle.
    var peek: String?
    /// Where one GET reads the file's bytes (`/api/open/file?u=…`), as a path on this Beetle.
    var src: String?
    /// When the file last changed, as Briefcase says it (any text: only ever compared).
    var updated: String?
    /// More would show had the sign-in a token for that service (`briefcase_sign_in`, `suite_sign_in`).
    var needs: String?
    /// The file is not there, or not shared with this carbon.
    var missing = false
    /// The app it lives in can't be used by this sign-in: not_asked, denied or unavailable.
    var access: String?

    /// It is drawn as a file: a small preview where the icon is, its kind and size, a download button.
    var isFile: Bool { fileKind != nil }

    init() {}
    init(_ j: JSON) {
        kind = j.so("kind") ?? "page"; what = j.s("what"); how = j.so("how") ?? "web"; web = j.s("web"); site = j.s("site")
        icon = j.so("icon") ?? "link"; title = j.s("title"); sub = j.s("sub")
        thumb = j.so("thumb").flatMap { $0.isEmpty ? nil : $0 }
        id = j.so("id").flatMap { $0.isEmpty ? nil : $0 }
        hash = j.so("hash").flatMap { $0.isEmpty ? nil : $0 }
        if j["file"].isObject {
            fileKind = j["file"].so("kind").flatMap { $0.isEmpty ? nil : $0 }
            fileName = j["file"].so("name").flatMap { $0.isEmpty ? nil : $0 }
        }
        // Only ever a path on this Beetle: anything else is not asked for.
        func here(_ k: String) -> String? { j.so(k).flatMap { $0.hasPrefix("/api/open/") ? $0 : nil } }
        download = here("download"); peek = here("peek")
        src = j["file"].so("src").flatMap { $0.hasPrefix("/api/open/") ? $0 : nil }
        updated = j["entry"]["updated"].string ?? j["entry"]["updated"].int.map(String.init)
        needs = j.so("needs").flatMap { $0.isEmpty ? nil : $0 }
        missing = j.b("missing")
        access = j.so("access").flatMap { $0.isEmpty || $0 == "allowed" ? nil : $0 }
        size = j["size"].int ?? j["file"]["size"].int
        if let t = thumb, !t.hasPrefix("/") { thumb = nil }
    }

    /// Worth a card of its own: Beetle opens it itself and knows what to call it (the web's rule,
    /// web/tab/tab.js carded). Anything else stays the plain tag of its address.
    /// One in an app this sign-in can't use is a plain link too: what is there can't be told.
    var drawn: Bool { how != "web" && !title.isBlank && needs == nil && access == nil }
    /// It opens in the sheet.
    var sheet: Bool { how == "viewer" || how == "window" }
}

/// Where a card that is a chat leads in this app.
enum OpenChat: Equatable {
    /// A chat in the list, by its key.
    case chat(String)
    /// Nothing here: the link goes to the browser.
    case none
}

enum OpenLinks {
    private static let services: Set<String> = ["briefcase", "api.briefcase", "backend.briefcase", "write", "backend.write", "calc", "backend.calc", "dm", "backend.dm", "ring", "backend.ring"]
    private static let pages: Set<String> = ["html", "htm", "php", "asp", "aspx", "jsp", "cgi"]
    private static let fileEnd = ChatRx("\\.([a-z0-9]{1,8})$", [.caseInsensitive])

    private static func service(_ host: String) -> String? {
        let h = host.lowercased()
        guard h.hasSuffix(".teamofsilicons.com") else { return nil }
        let name = String(h.dropLast(".teamofsilicons.com".count))
        return services.contains(name) ? name : nil
    }

    /// Which of the carbon's apps a link leads into (access.js), or nil for any other link.
    static func app(_ url: URL) -> String? {
        guard let host = url.host, let s = service(host) else { return nil }
        if s == "api.briefcase" || s == "backend.briefcase" { return "briefcase" }
        return s.replacingOccurrences(of: "backend.", with: "")
    }

    /// The scheme, host and port of an address, as one comparable piece.
    static func origin(_ url: URL?) -> String? {
        guard let url, let scheme = url.scheme?.lowercased(), let host = url.host?.lowercased() else { return nil }
        let usual = scheme == "https" ? 443 : scheme == "http" ? 80 : -1
        let port = url.port ?? usual
        return "\(scheme)://\(host)\(port == usual ? "" : ":\(port)")"
    }

    static func sameOrigin(_ url: URL?, base: String) -> Bool {
        guard let a = origin(url), let b = origin(URL(string: base)) else { return false }
        return a == b
    }

    /// A link Beetle may open itself, so worth asking Beetle about: one of the Silicon services, a
    /// chat of this Beetle, or a file on the web (an address ending in a file's extension that is
    /// not a page's). The card then says how.
    static func wants(_ url: URL, base: String) -> Bool {
        guard let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https", let host = url.host else { return false }
        if service(host) != nil { return scheme == "https" && url.path.count > 1 }
        if sameOrigin(url, base: base) {
            let f = url.fragment ?? ""
            return f.hasPrefix("/c/") || f.hasPrefix("/s/") || f.hasPrefix("/invite/")
        }
        guard let m = fileEnd.first(url.path), let r = Range(m.range(at: 1), in: url.path) else { return false }
        return !pages.contains(url.path[r].lowercased())
    }

    /// A link into Briefcase: these are cards even among other words.
    static func briefcase(_ url: URL) -> Bool {
        guard url.scheme?.lowercased() == "https", let host = url.host, let s = service(host) else { return false }
        return (s == "briefcase" || s == "api.briefcase" || s == "backend.briefcase") && url.path.count > 1
    }

    /// DM can supply a public-only media URL alongside a private Briefcase link. Use the link
    /// for both the card and the signed-in file route, even when DM calls it an ordinary file.
    static func briefcaseFile(_ a: Attachment) -> URL? {
        let raw = (a.link ?? a.url).trimmingCharacters(in: .whitespacesAndNewlines)
        guard let url = URL(string: raw), briefcase(url), url.user == nil, url.password == nil,
              url.port == nil || url.port == 443 else { return nil }
        if ["api.briefcase.teamofsilicons.com", "backend.briefcase.teamofsilicons.com"].contains(url.host?.lowercased()),
           !url.path.hasPrefix("/api/v1/paths/"), !url.path.hasPrefix("/api/v1/public/") { return nil }
        return url
    }

    /// A Briefcase file for a sign-in that can't use Briefcase: as Silicon DM alone has it, or, when
    /// DM has no copy of its own, a plain link to it. Nothing of it is asked of Briefcase.
    static func withoutBriefcase(_ a: Attachment) -> Attachment {
        guard let url = briefcaseFile(a) else { return a }
        var b = a
        b.link = nil
        if a.kind != "link", !a.url.isEmpty, briefcaseFile(b) == nil { return b }
        b.kind = "link"
        b.link = url.absoluteString
        return b
    }

    static func attachmentPath(_ a: Attachment, preview: Bool = false) -> String {
        if let url = briefcaseFile(a) { return "/api/open/file?u=\(url.absoluteString.enc)" }
        return preview ? (a.preview ?? a.url) : a.url
    }

    private static let address = ChatRx("https://[^\\s<>\"`|\\\\^{}\\[\\]]+", [.caseInsensitive])

    /// The Briefcase links written among a message's words, in order, each once (three at most).
    static func briefcaseLinks(in text: String) -> [URL] {
        guard text.range(of: "briefcase.teamofsilicons.com", options: .caseInsensitive) != nil else { return [] }
        var out: [URL] = []
        let ns = text as NSString
        for m in address.all(text) {
            let raw = ChatLinks.trim(ns.substring(with: m.range))
            guard let link = ChatLinks.web(raw), briefcase(link.url), !out.contains(link.url) else { continue }
            out.append(link.url)
            if out.count == 3 { break }
        }
        return out
    }

    /// A link going into words being written: apart from what is before it, with room to go on after.
    static func spaced(_ link: String, after before: String) -> String {
        (before.isEmpty || before.last?.isWhitespace == true ? "" : " ") + link + " "
    }

    /// Where a card that says `chat` leads: a chat of this Beetle by its hash, or the Silicon DM
    /// chat or person, when it is in the list (web/dock.js open).
    static func chat(_ card: OpenCard, items: [RailItem]) -> OpenChat {
        guard card.how == "chat" else { return .none }
        if card.kind == "beetle", let hash = card.hash {
            if hash.hasPrefix("#/s/"), let handle = String(hash.dropFirst(4)).removingPercentEncoding, !handle.isEmpty {
                return items.contains { $0.key == "s:\(handle)" } ? .chat("s:\(handle)") : .none
            }
            if hash.hasPrefix("#/c/"), let cid = String(hash.dropFirst(4)).removingPercentEncoding, !cid.isEmpty {
                return items.first { $0.cid == cid }.map { .chat($0.key) } ?? .none
            }
            return .none
        }
        guard card.kind == "dm", let id = card.id else { return .none }
        if card.what == "chat", let it = items.first(where: { $0.cid == id }) { return .chat(it.key) }
        if card.what == "person", let it = items.first(where: { !$0.isGroup && ($0.accountId == id || $0.uuid == id) }) { return .chat(it.key) }
        return .none
    }
}

/// What the sheet shows: the part of the viewer page's address after "#".
enum OpenWhat: Hashable, Sendable {
    /// Any link its card called `viewer` or `window`.
    case link(String)
    /// A file sent in a chat: the `u` of its `/api/media?u=` address as it is, its name, kind and size.
    case media(ref: String, name: String, mime: String, size: Int?)
    /// Briefcase from the top; `pick`: choosing a file to send.
    case browse(pick: Bool)
    /// The carbon's Home: Beetle's own page of it (`/home.html`), not the viewer.
    case home

    private static func enc(_ s: String) -> String { s.addingPercentEncoding(withAllowedCharacters: .beetleUnreserved) ?? s }

    /// The viewer's parameters, with no bar of the page's own.
    var hash: String {
        switch self {
        case .link(let u): return "u=\(Self.enc(u))&bare=1"
        case .media(let ref, let name, let mime, let size):
            return "m=\(ref)&n=\(Self.enc(String(name.prefix(200))))&t=\(Self.enc(String(mime.prefix(100))))&s=\(size.map(String.init) ?? "")&bare=1"
        case .browse(let pick): return "browse=1\(pick ? "&pick=1" : "")&bare=1"
        case .home: return ""
        }
    }

    private static let mediaRef = ChatRx("^/api/media\\?u=([\\w.%~-]+)$")

    /// A file sent in a chat, when it came through Beetle (its address is `/api/media?u=<ref>`,
    /// alone or after this Beetle's own address); nil for anything else.
    static func media(_ a: Attachment, base: String) -> OpenWhat? {
        if let file = OpenLinks.briefcaseFile(a) { return .link(file.absoluteString) }
        var address = a.url
        if address.hasPrefix(base + "/") { address = String(address.dropFirst(base.count)) }
        guard let m = mediaRef.first(address) else { return nil }
        let ref = (address as NSString).substring(with: m.range(at: 1))
        return .media(ref: ref, name: a.name.isBlank ? "File" : a.name, mime: a.mime ?? "", size: a.size)
    }

    /// What to open once the carbon has signed in again: the document that was in front, by its own
    /// address (it may have been opened from inside something else), else what the sheet came up with.
    /// Choosing a file to send stays that.
    func again(showing web: String) -> OpenWhat {
        if case .browse(pick: true) = self { return self }
        guard let url = URL(string: web), OpenLinks.app(url) != nil, url.path.count > 1 else { return self }
        return .link(web)
    }

    /// What the bar says before the page has told its own.
    var title: String {
        switch self {
        case .link: return ""
        case .media(_, let name, _, _): return name
        case .browse(let pick): return pick ? "Choose from Briefcase" : "Briefcase"
        case .home: return "Home"
        }
    }
}

/// What the viewer page tells its holder (`{ beetleOpen: 1, type, … }`).
enum OpenMessage: Equatable {
    struct Bar: Equatable {
        var title = ""
        var sub = ""
        var icon = "file"
        var kind = ""
        /// Its address on its own site ("Open in <site>"), when it has one.
        var web = ""
        var site = ""
        /// Where its bytes are, when it can be downloaded.
        var download = ""
        /// How many things are open one inside another: more than one, and there is a way back.
        var depth = 1
        /// What else the page offers for it, in the order to show.
        var actions: [OpenAct] = []

        /// Edit, when the page offers it: the bar's pencil.
        var edit: OpenAct? { words.isEmpty ? actions.first { $0.id == "edit" } : nil }
        /// The page is in the middle of something (editing): its answers, shown as words.
        var words: [OpenAct] { actions.filter(\.word) }
        /// The rest, for the bar's "…" menu.
        var more: [OpenAct] { words.isEmpty ? actions.filter { $0.id != "edit" } : [] }
    }

    /// What is shown, or what it is called, changed (`ready`, `title`).
    case bar(Bar)
    case save(url: String, name: String)
    case external(String)
    case share(link: String, title: String)
    case picked(link: String, name: String)
    case copy(String)
    case link(String)
    /// Something of the Home changed (an account connected, signed in again, renamed, removed).
    case changed
    /// "Sign in again" was pressed: this sign-in never asked for that app (write, calc, …).
    case signin(app: String)
    case close

    /// nil for anything that is not the page's own message, or a kind this app does not know.
    init?(_ body: Any?) {
        guard let d = body as? [String: Any], (d["beetleOpen"] as? NSNumber)?.intValue == 1, let type = d["type"] as? String else { return nil }
        func s(_ k: String) -> String { d[k] as? String ?? "" }
        switch type {
        case "ready", "title":
            self = .bar(Bar(title: s("title"), sub: s("sub"), icon: s("icon").isEmpty ? "file" : s("icon"), kind: s("kind"), web: s("web"), site: s("site"),
                            download: s("download"), depth: max(1, (d["depth"] as? NSNumber)?.intValue ?? 1), actions: OpenAct.list(d["actions"])))
        case "save":
            guard !s("url").isEmpty else { return nil }
            self = .save(url: s("url"), name: s("name"))
        case "external":
            guard !s("url").isEmpty else { return nil }
            self = .external(s("url"))
        case "share":
            guard !s("link").isEmpty else { return nil }
            self = .share(link: s("link"), title: s("title"))
        case "picked":
            guard !s("link").isEmpty else { return nil }
            self = .picked(link: s("link"), name: s("name"))
        case "copy": self = .copy(s("text"))
        case "link":
            guard !s("href").isEmpty else { return nil }
            self = .link(s("href"))
        case "changed": self = .changed
        case "signin": self = .signin(app: s("app"))
        case "close": self = .close
        default: return nil
        }
    }
}

/// One thing the page's own bar would offer beyond download, share, "open in", back and close
/// (`actions` of `ready` and `title`): Edit, Cancel and Save while editing, "Download as PDF",
/// "Who can open this". The sheet shows it and presses it with `act('do:<id>')`.
struct OpenAct: Hashable, Sendable {
    /// A short word that stays the same: `edit`, `cancel`, `save`, `export-pdf`, `access`.
    var id = ""
    var label = ""
    /// Its Phosphor icon's name.
    var icon = ""
    /// The one to stress.
    var primary = false
    /// Not to be pressed just now (Save, while it is saving).
    var disabled = false

    /// What the page takes to press it.
    var press: String { "do:" + id }
    /// An answer to what the page is in the middle of (editing): shown as a word, in place of the bar's other buttons.
    var word: Bool { id == "cancel" || id == "save" || id == "done" }

    private static let plain = ChatRx("^[\\w-]{1,40}$")

    /// The page's list, in its order; what is not an action (no id the page would take, no words) is left out.
    static func list(_ got: Any?) -> [OpenAct] {
        guard let list = got as? [Any] else { return [] }
        var out: [OpenAct] = []
        for case let d as [String: Any] in list.prefix(24) {
            let id = d["id"] as? String ?? ""
            let label = (d["label"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if plain.first(id) == nil || label.isEmpty || out.contains(where: { $0.id == id }) { continue }
            out.append(OpenAct(id: id, label: String(label.prefix(60)), icon: d["icon"] as? String ?? "",
                               primary: (d["primary"] as? NSNumber)?.boolValue ?? false, disabled: (d["disabled"] as? NSNumber)?.boolValue ?? false))
        }
        return out
    }
}

/// What the web view may load, and what leaves for the browser.
enum OpenGate: Equatable {
    case allow
    /// Not for the web view: the phone's browser shows it.
    case outside
    /// Not for anything.
    case refuse

    /// The page itself is only ever the viewer (reached through the sign-in ticket); its frames
    /// hold this Beetle's own pages or what the page made (`blob:`, `data:`, `about:`).
    static func of(_ url: URL?, main: Bool, base: String) -> OpenGate {
        guard let url, let scheme = url.scheme?.lowercased() else { return .refuse }
        if scheme == "about" { return .allow }
        if !main && (scheme == "blob" || scheme == "data") { return .allow }
        if scheme == "http" || scheme == "https" {
            if OpenLinks.sameOrigin(url, base: base) {
                if !main { return .allow }
                return url.path == "/open/" || url.path == "/open" || url.path == "/open/index.html" || url.path == "/auth/open" || url.path == "/home.html" ? .allow : .outside
            }
            return main ? .outside : .refuse
        }
        if main && (scheme == "mailto" || scheme == "tel") { return .outside }
        return .refuse
    }

    /// A file the page asks to have saved by clicking a link of its own: this Beetle's, or one the page
    /// made (`blob:`, which names the page it is of). Never one of the frame a person's file is drawn in.
    static func saves(_ url: URL?, base: String) -> Bool {
        guard let url, let scheme = url.scheme?.lowercased() else { return false }
        if scheme == "blob" { return OpenLinks.sameOrigin(URL(string: String(url.absoluteString.dropFirst(5))), base: base) }
        return OpenLinks.sameOrigin(url, base: base) && url.path.hasPrefix("/api/")
    }

    /// A window of its own that one of the suite's front ends asked for:
    /// the same place on the app's own site, since the browser has no sign-in to this Beetle.
    static func window(_ url: URL, web: String, base: String) -> URL {
        guard OpenLinks.sameOrigin(url, base: base), url.path.hasPrefix("/open/suite/"),
              let path = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "path" })?.value,
              path.hasPrefix("/"), !path.hasPrefix("//"),
              let site = URL(string: web), OpenLinks.app(site) != nil, let origin = OpenLinks.origin(site), let there = URL(string: origin + path) else { return url }
        return there
    }

    /// The viewer says the ticket was spent or too old: `/open/#expired=1`.
    static func expired(_ url: URL?) -> Bool {
        guard let f = url?.fragment else { return false }
        return f.split(separator: "&").contains("expired=1")
    }
}

/// How a file made of text begins (`GET /api/open/peek`): a few lines, or for a table a few rows.
struct OpenPeek: Hashable, Sendable {
    var lines: [String] = []
    var rows: [[String]] = []
    /// The file goes on after what is here.
    var cut = false

    /// nil when Beetle's answer holds nothing to draw.
    init?(_ j: JSON) {
        lines = j["lines"].array.prefix(12).compactMap { $0.string }.map { String($0.prefix(160)) }
        if j.so("kind") == "table" {
            rows = j["rows"].array.prefix(8).map { $0.array.prefix(6).map { String(($0.string ?? "").prefix(40)) } }.filter { !$0.isEmpty }
        }
        cut = j.b("cut")
        if lines.isEmpty && rows.isEmpty { return nil }
    }
}
