import Foundation

// ---------- links: chips that always say where they go (web/tab/tab.js) ----------

/// An http(s) address with a host people write, and no user or password in it.
struct ChatLink: Hashable, Sendable {
    var url: URL
    var host: String
    var port: Int?
    var path: String
    var query: String?
    var fragment: String?
}

enum ChatLinks {
    private static let hostname = ChatRx("^(?:[a-z0-9_-]+\\.)*[a-z0-9_-]+\\.?$|^\\[[0-9a-f:.]+]$", [.caseInsensitive])

    /// An http(s) address with a host people write, without user or password; nil for anything else.
    static func web(_ raw: String) -> ChatLink? {
        // Read leniently (as a browser would), then written back without any user or password:
        // "https://bank.com@evil.example" goes to evil.example, and its chip says so.
        guard var c = URLComponents(string: raw.trimmingCharacters(in: .whitespacesAndNewlines)) else { return nil }
        guard let scheme = c.scheme?.lowercased(), scheme == "http" || scheme == "https" else { return nil }
        guard let host = c.host?.lowercased(), !host.isEmpty else { return nil }
        guard hostname.test(host), host.contains(where: { $0.isLetter || $0.isNumber }) else { return nil }
        c.scheme = scheme
        c.user = nil
        c.password = nil
        c.host = host
        guard let url = c.url else { return nil }
        return ChatLink(url: url, host: host, port: c.port, path: c.path, query: c.query, fragment: c.fragment)
    }

    private static let brands: [String: String] = [
        "github.com": "github-logo", "github.io": "github-logo", "gitlab.com": "gitlab-logo", "youtube.com": "youtube-logo", "youtu.be": "youtube-logo",
        "x.com": "x-logo", "twitter.com": "x-logo", "t.co": "x-logo", "figma.com": "figma-logo", "notion.so": "notion-logo", "notion.site": "notion-logo", "notion.com": "notion-logo",
        "google.com": "google-logo", "drive.google.com": "google-drive-logo", "docs.google.com": "google-drive-logo", "photos.google.com": "google-photos-logo", "play.google.com": "google-play-logo",
        "meet.google.com": "video-camera", "zoom.us": "video-camera", "linkedin.com": "linkedin-logo", "lnkd.in": "linkedin-logo", "slack.com": "slack-logo", "discord.com": "discord-logo", "discord.gg": "discord-logo",
        "spotify.com": "spotify-logo", "spotify.link": "spotify-logo", "apple.com": "apple-logo", "apps.apple.com": "app-store-logo", "podcasts.apple.com": "apple-podcasts-logo",
        "instagram.com": "instagram-logo", "reddit.com": "reddit-logo", "redd.it": "reddit-logo", "facebook.com": "facebook-logo", "fb.com": "facebook-logo", "medium.com": "medium-logo",
        "stackoverflow.com": "stack-overflow-logo", "stackexchange.com": "stack-overflow-logo", "dribbble.com": "dribbble-logo", "behance.net": "behance-logo", "dropbox.com": "dropbox-logo",
        "tiktok.com": "tiktok-logo", "twitch.tv": "twitch-logo", "pinterest.com": "pinterest-logo", "whatsapp.com": "whatsapp-logo", "wa.me": "whatsapp-logo", "t.me": "telegram-logo", "telegram.org": "telegram-logo",
        "threads.net": "threads-logo", "mastodon.social": "mastodon-logo", "codepen.io": "codepen-logo", "codesandbox.io": "codesandbox-logo", "replit.com": "replit-logo", "dev.to": "dev-to-logo",
        "stripe.com": "stripe-logo", "paypal.com": "paypal-logo", "paypal.me": "paypal-logo", "openai.com": "open-ai-logo", "chatgpt.com": "open-ai-logo", "amazon.com": "amazon-logo",
        "soundcloud.com": "soundcloud-logo", "patreon.com": "patreon-logo", "linktr.ee": "linktree-logo", "framer.com": "framer-logo", "coda.io": "coda-logo", "tumblr.com": "tumblr-logo",
    ]
    private static let siliconApps: [String: String] = [
        "briefcase": "briefcase", "dm": "chat-circle", "ring": "phone", "accounts": "user-circle", "apps": "squares-four", "write": "pencil-simple-line", "present": "presentation-chart",
        "stream": "broadcast", "ting": "bell", "beetle": "bug-beetle", "beetles": "bug-beetle", "docs": "book-open", "developers": "code", "ui": "palette",
    ]

    /// The Phosphor icon's name for a host: its brand's, a Silicon app's, or a plain link.
    static func iconName(_ host: String) -> String {
        let names = host.lowercased().split(separator: ".").map(String.init)
        if names.count > 2 && names.suffix(2).joined(separator: ".") == "teamofsilicons.com" {
            for n in names.dropLast(2).reversed() { if let i = siliconApps[n] { return i } }
        }
        if names.count > 1 {
            for i in 0..<(names.count - 1) { if let b = brands[names.dropFirst(i).joined(separator: ".")] { return b } }
        }
        return "link"
    }

    private static func printable(_ s: String) -> String {
        String(String.UnicodeScalarView(s.unicodeScalars.filter { u in
            let c = u.properties.generalCategory
            return c != .control && c != .format && u != " " && u != "\u{00A0}"
        }))
    }

    private static func cut(_ s: String, _ n: Int) -> String { s.unicodeScalars.count > n ? String(s.prefix(n - 1)) + "…" : s }

    private static func middle(_ s: String, _ n: Int) -> String {
        if s.count <= n { return s }
        let head = max(2, Int((Double(n - 1) * 0.45).rounded()))
        return String(s.prefix(head)) + "…" + String(s.suffix(max(0, n - 1 - head)))
    }

    private static func squeeze(_ path: String, _ room: Int) -> String {
        if path.count <= room { return path }
        let names = path.split(separator: "/").map(String.init).filter { !$0.isEmpty }
        var best = ""
        if names.count > 2 {
            var k = names.count - 1
            while k >= 1 {
                let t = "/\(names[0])/…/\(names.dropFirst(k).joined(separator: "/"))"
                if t.count > room { break }
                best = t
                k -= 1
            }
        }
        if !best.isEmpty { return best }
        if names.count < 2 { return middle(path, room) }
        let last = names[names.count - 1]
        return "/…/\(last)".count <= room ? "/…/\(last)" : "/…/\(middle(last, room - 3))"
    }

    private static func noWww(_ host: String) -> String { host.hasPrefix("www.") ? String(host.dropFirst(4)) : host }

    /// What a chip shows: the host without "www.", then the path, cut to fit (web shown()).
    static func shown(_ u: ChatLink, max: Int) -> (host: String, path: String) {
        let host = noWww(u.host) + ((u.port ?? 0) > 0 ? ":\(u.port!)" : "")
        let q = (u.query ?? "").isEmpty ? "" : cut("?" + printable(u.query!), 18)
        let f = (u.fragment ?? "").isEmpty ? "" : cut("#" + printable(u.fragment!), 14)
        let tail = q + f
        var path = printable(u.path)
        while path.hasSuffix("/") { path.removeLast() }
        if path.isEmpty { path = tail.isEmpty ? "" : "/" }
        return (host, squeeze(path, Swift.max(14, max - host.count - tail.count)) + tail)
    }

    private static let schemeFirst = ChatRx("^[a-z][\\w+.-]*://")
    private static let looksLikeAddress = ChatRx("://|^www\\.", [.caseInsensitive])

    /// A Markdown link's words, unless they only repeat an address (its own, or one pretending).
    static func label(_ words: String, _ u: ChatLink) -> String {
        func bare(_ s: String) -> String {
            var t = schemeFirst.replace(s.lowercased()) { _ in "" }
            t = noWww(t)
            while t.hasSuffix("/") { t.removeLast() }
            return t
        }
        let w = words.trimmingCharacters(in: .whitespaces)
        let host = noWww(u.host)
        if w.isEmpty || looksLikeAddress.test(w) || bare(w) == host || bare(w) == bare(host + u.path) { return "" }
        return w
    }

    /// Trailing punctuation is not part of an address; a closing bracket is when it closes its own.
    static func trim(_ raw: String) -> String {
        var chars = Array(raw)
        func count(_ c: Character) -> Int { chars.filter { $0 == c }.count }
        let opens: [Character: Int] = [")": count("("), "]": count("["), "}": count("{")]
        var closes: [Character: Int] = [")": count(")"), "]": count("]"), "}": count("}")]
        while let c = chars.last {
            if ".,:;!?'\"*_~>".contains(c) { chars.removeLast() }
            else if (closes[c] ?? 0) > (opens[c] ?? 0) { closes[c] = (closes[c] ?? 0) - 1; chars.removeLast() }
            else { break }
        }
        return String(chars)
    }

    private static let startsHttp = ChatRx("^https?://", [.caseInsensitive])

    /// The message is a single address and nothing else: it is shown as a tag of its own.
    static func only(_ text: String) -> ChatLink? {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if t.isEmpty || t.contains(where: { $0.isWhitespace }) { return nil }
        return startsHttp.test(t) && trim(t) == t ? web(t) : nil
    }
}

// ---------- blocks of a silicon's Markdown ----------

enum ChatBlock: Hashable {
    /// A row of a list, with the mark it was written with ("8)", "3.", or a dot for -, * and +) and how far in it sits.
    struct Item: Hashable {
        var mark: String
        var text: String
        var depth: Int
    }

    case para(String)
    case heading(Int, String)
    case items([Item])
    case quote(String)
    case code(lang: String, text: String)
    case rule
}

enum ChatMarkdown {
    private static let row = ChatRx("^(\\s*)([-*+]|\\d{1,9}[.)])\\s+(.*)$")
    private static let fence = ChatRx("^\\s*(```|~~~)\\s*([\\w+-]*)")
    private static let heading = ChatRx("^\\s{0,3}(#{1,6})\\s+(.*)$")
    private static let rule = ChatRx("^\\s{0,3}([-*_])(\\s*\\1){2,}\\s*$")

    private static func trimStart(_ s: String) -> Substring { s.drop(while: { $0 == " " || $0 == "\t" }) }

    static func blocks(_ md: String) -> [ChatBlock] {
        var out: [ChatBlock] = []
        let lines = md.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n")
        var i = 0
        var para = ""
        func flush() {
            if !para.isBlank {
                var p = para
                while let c = p.last, c.isWhitespace { p.removeLast() }
                out.append(.para(p))
            }
            para = ""
        }
        while i < lines.count {
            let line = lines[i]
            if let f = fence.first(line) {
                flush()
                let m = ChatMatch(m: f, s: line as NSString)
                let mark = m[1]
                var body: [String] = []
                i += 1
                while i < lines.count && !trimStart(lines[i]).hasPrefix(mark) { body.append(lines[i]); i += 1 }
                var text = body.joined(separator: "\n")
                while text.hasSuffix("\n") { text.removeLast() }
                out.append(.code(lang: m[2], text: text))
            } else if let h = heading.first(line) {
                flush()
                let m = ChatMatch(m: h, s: line as NSString)
                var words = m[2]
                while let c = words.last, c == "#" || c == " " { words.removeLast() }
                out.append(.heading(m[1].count, words))
            } else if rule.test(line) {
                flush()
                out.append(.rule)
            } else if trimStart(line).hasPrefix(">") {
                flush()
                var q: [String] = []
                while i < lines.count && trimStart(lines[i]).hasPrefix(">") {
                    var l = String(trimStart(lines[i]).dropFirst())
                    if l.hasPrefix(" ") { l.removeFirst() }
                    q.append(l)
                    i += 1
                }
                var text = q.joined(separator: "\n")
                while let c = text.last, c.isWhitespace { text.removeLast() }
                out.append(.quote(text))
                continue
            } else if row.test(line) {
                // A list keeps every mark as it was written: "8)" stays "8)" on the first row, a list
                // that starts at 3 starts at 3. Nothing is counted again (web/tab/tab.js md()).
                flush()
                var items: [ChatBlock.Item] = []
                var open: [Int] = []                    // how far in the rows above this one were written
                while i < lines.count {
                    let l = lines[i]
                    if let r = row.first(l) {
                        let m = ChatMatch(m: r, s: l as NSString)
                        let indent = m[1].replacingOccurrences(of: "\t", with: "    ").count
                        while let last = open.last, last > indent { open.removeLast() }
                        if open.isEmpty || open.last! < indent { open.append(indent) }
                        let mark = m[2]
                        items.append(.init(mark: mark.first?.isNumber == true ? mark : "•", text: m[3], depth: min(open.count - 1, 6)))
                    } else if !l.isBlank && l.hasPrefix("  ") && !items.isEmpty {
                        items[items.count - 1].text += "\n" + l.trimmingCharacters(in: .whitespaces)
                    } else {
                        break
                    }
                    i += 1
                }
                out.append(.items(items))
                continue
            } else if line.isBlank {
                flush()
            } else {
                if !para.isEmpty { para += "\n" }
                para += line
            }
            i += 1
        }
        flush()
        return out
    }
}

// ---------- inline: emphasis, code, links and mentions ----------

/// A tag inside a line: an address (its icon, then its host and path, or its words, then its host), or someone named.
struct ChatChip: Hashable {
    var kind: String
    var url: URL?
    var host = ""
    var path = ""
    var label = ""
    var icon = "link"
    var who: Who?
}

/// Words with one way of being written: heavier, slanted, struck through.
struct ChatSpan: Hashable {
    var text: String
    var bold = false
    var italic = false
    var strike = false
}

enum ChatPiece: Hashable {
    case words([ChatSpan])
    case chip(ChatChip)
    case code(String)
}

enum ChatInline {
    private static let escaped = ChatRx("\\\\([*_`~#|>\\[\\]])")
    private static let mention = ChatRx("(^|[\\s(>])@((?:c|si):[a-z0-9](?:[a-z0-9_.-]*[a-z0-9_])?)(?![\\p{L}\\p{N}_])")
    private static let bare = ChatRx("(^|[\\s(<\"'*_>])(https?://[^\\s<>\"]+)", [.caseInsensitive])
    private static let mdLink = ChatRx("\\[([^\\]\\n]{1,300})]\\((https?://[^\\s)]+(?:\\([^\\s)]*\\))?[^\\s)]*)\\)", [.caseInsensitive])
    private static let code = ChatRx("`([^`\\n]+)`")
    private static let marksInLabel = ChatRx("[*_`~]")
    /// **bold**, *italic*, _italic_ and ~~strike~~ (no links or code in here), read as the web reads
    /// them: a mark opens only right before a word and closes only right after one, so "2 * 3 * 4"
    /// keeps its stars and "__init__" its underscores.
    private static let emphasis = ChatRx(
        "\\*\\*(?!\\s)([^*\\n]+?)(?<!\\s)\\*\\*" +
            "|(?<![\\w*])\\*(?!\\s)([^*\\n]+?)(?<!\\s)\\*(?!\\w)" +
            "|(?<![\\w_])_(?!\\s)([^_\\n]+?)(?<!\\s)_(?!\\w)" +
            "|~~(?!\\s)([^~\\n]+?)(?<!\\s)~~"
    )

    private struct Part {
        var start: Int
        var end: Int
        var chip: ChatChip?
        var code: String?
        var mark: String?
    }

    /// A line of text in its pieces. `markdown` reads **bold**, *italic*, `code`, ~~strike~~ and
    /// [words](address) as a silicon writes them; a person's words are shown as written, with only
    /// their addresses and mentions made chips.
    static func pieces(_ text: String, markdown: Bool, names: (String) -> Who?) -> [ChatPiece] {
        let ns = text as NSString
        // First the parts that are chips or code: everything else is styled around them.
        var parts: [Part] = []
        func free(_ s: Int, _ e: Int) -> Bool { !parts.contains { s < $0.end && e > $0.start } }
        if markdown {
            for m in code.all(text) {
                parts.append(Part(start: m.range.location, end: m.range.location + m.range.length, code: ns.substring(with: m.range(at: 1))))
            }
            // A backslash before one of Markdown's own marks means "this is not a mark": the mark is shown, the backslash is not.
            for m in escaped.all(text) where free(m.range.location, m.range.location + m.range.length) {
                parts.append(Part(start: m.range.location, end: m.range.location + m.range.length, mark: ns.substring(with: m.range(at: 1))))
            }
            for m in mdLink.all(text) where free(m.range.location, m.range.location + m.range.length) {
                guard let u = ChatLinks.web(ns.substring(with: m.range(at: 2))) else { continue }
                let shown = ChatLinks.shown(u, max: 44)
                let label = ChatLinks.label(marksInLabel.replace(ns.substring(with: m.range(at: 1))) { _ in "" }, u)
                let chip = ChatChip(kind: "link", url: u.url, host: shown.host, path: label.isEmpty ? shown.path : "", label: label, icon: ChatLinks.iconName(u.host))
                parts.append(Part(start: m.range.location, end: m.range.location + m.range.length, chip: chip))
            }
        }
        for m in bare.all(text) {
            let g = m.range(at: 2)
            let raw = ChatLinks.trim(ns.substring(with: g))
            let start = g.location
            let end = start + (raw as NSString).length
            guard free(start, end), let u = ChatLinks.web(raw) else { continue }
            let shown = ChatLinks.shown(u, max: 44)
            parts.append(Part(start: start, end: end, chip: ChatChip(kind: "link", url: u.url, host: shown.host, path: shown.path, icon: ChatLinks.iconName(u.host))))
        }
        for m in mention.all(text) {
            let g = m.range(at: 2)
            let start = g.location - 1
            let end = g.location + g.length
            guard free(start, end) else { continue }
            let id = ns.substring(with: g)
            let who = names(id) ?? Who(id: id, name: String(id.split(separator: ":", maxSplits: 1).last ?? Substring(id)))
            parts.append(Part(start: start, end: end, chip: ChatChip(kind: "mention", label: "@" + who.label, who: who)))
        }
        parts.sort { $0.start < $1.start }

        var out: [ChatPiece] = []
        var run: [ChatSpan] = []
        func flush() { if !run.isEmpty { out.append(.words(run)); run = [] } }
        func styled(_ s: String) {
            if s.isEmpty { return }
            if markdown { emphasised(s, ChatSpan(text: ""), into: &run) } else { run.append(ChatSpan(text: s)) }
        }
        var at = 0
        for p in parts {
            if p.start > at { styled(ns.substring(with: NSRange(location: at, length: p.start - at))) }
            if let chip = p.chip { flush(); out.append(.chip(chip)) }
            else if let mark = p.mark { run.append(ChatSpan(text: mark)) }
            else if let c = p.code { flush(); out.append(.code(c)) }
            at = p.end
        }
        if at < ns.length { styled(ns.substring(from: at)) }
        flush()
        return out
    }

    private static func emphasised(_ s: String, _ style: ChatSpan, into out: inout [ChatSpan]) {
        let ns = s as NSString
        var at = 0
        func plain(_ t: String) {
            if t.isEmpty { return }
            var span = style
            span.text = t
            out.append(span)
        }
        for m in emphasis.all(s) {
            if m.range.location > at { plain(ns.substring(with: NSRange(location: at, length: m.range.location - at))) }
            var inner = style
            var words = ""
            if m.range(at: 1).location != NSNotFound { inner.bold = true; words = ns.substring(with: m.range(at: 1)) }
            else if m.range(at: 2).location != NSNotFound { inner.italic = true; words = ns.substring(with: m.range(at: 2)) }
            else if m.range(at: 3).location != NSNotFound { inner.italic = true; words = ns.substring(with: m.range(at: 3)) }
            else if m.range(at: 4).location != NSNotFound { inner.strike = true; words = ns.substring(with: m.range(at: 4)) }
            emphasised(words, inner, into: &out)
            at = m.range.location + m.range.length
        }
        if at < ns.length { plain(ns.substring(from: at)) }
    }

    /// A few emoji alone are shown large, without a bubble.
    static func emojiOnly(_ text: String) -> Bool {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if t.isEmpty || t.utf16.count > 24 { return false }
        var count = 0
        for ch in t {
            if ch.isWhitespace { continue }
            guard let cp = ch.unicodeScalars.first?.value else { return false }
            let emoji = cp >= 0x1F000 || (0x2600...0x27BF).contains(cp) || (0x2B00...0x2BFF).contains(cp) || (0x2190...0x21FF).contains(cp)
                || cp == 0x00A9 || cp == 0x00AE || (0x2300...0x23FF).contains(cp)
            if !emoji { return false }
            count += 1
        }
        return (1...3).contains(count)
    }
}
