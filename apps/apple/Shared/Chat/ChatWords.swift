import Foundation

/// A regular expression over a string's UTF-16, as the web and Android read the same patterns.
struct ChatRx: @unchecked Sendable {
    let re: NSRegularExpression

    init(_ pattern: String, _ options: NSRegularExpression.Options = []) {
        // Every pattern here is a constant of the app: one that does not compile is a bug found at once.
        re = try! NSRegularExpression(pattern: pattern, options: options)
    }

    func all(_ s: String) -> [NSTextCheckingResult] { re.matches(in: s, range: NSRange(location: 0, length: (s as NSString).length)) }
    func first(_ s: String) -> NSTextCheckingResult? { re.firstMatch(in: s, range: NSRange(location: 0, length: (s as NSString).length)) }
    func test(_ s: String) -> Bool { first(s) != nil }

    /// Each match replaced by what `with` makes of it.
    func replace(_ s: String, _ with: (ChatMatch) -> String) -> String {
        let ns = s as NSString
        var out = ""
        var at = 0
        for m in all(s) {
            out += ns.substring(with: NSRange(location: at, length: m.range.location - at))
            out += with(ChatMatch(m: m, s: ns))
            at = m.range.location + m.range.length
        }
        out += ns.substring(from: at)
        return out
    }

    func replaceFirst(_ s: String, _ with: (ChatMatch) -> String) -> String {
        guard let m = first(s) else { return s }
        let ns = s as NSString
        return ns.substring(to: m.range.location) + with(ChatMatch(m: m, s: ns)) + ns.substring(from: m.range.location + m.range.length)
    }
}

/// One match, with its groups as words ("" for a group that took no part).
struct ChatMatch {
    let m: NSTextCheckingResult
    let s: NSString

    subscript(_ i: Int) -> String {
        guard i < m.numberOfRanges else { return "" }
        let r = m.range(at: i)
        return r.location == NSNotFound ? "" : s.substring(with: r)
    }

    func has(_ i: Int) -> Bool { i < m.numberOfRanges && m.range(at: i).location != NSNotFound }
    func range(_ i: Int = 0) -> NSRange { m.range(at: i) }
}

/// What a silicon wrote, as it reads without the Markdown it is drawn with: what Copy puts on the
/// clipboard (`copy`: a link keeps its address), so it reads the same pasted into any chat. The
/// same function as Beetle's own (server/util.js unmark, and its copy in web/tab/tab.js): it takes
/// out only what the chat does not show (the marks of a heading, a quote, emphasis, a code fence,
/// a table's rule). A list's numbers are never counted again ("8)" stays "8)"), code and addresses
/// are left alone, and a mark that is no mark ("2 * 3 * 4", snake_case, "a | b") is kept. A
/// bullet's mark becomes "•", as the chat draws it.
enum ChatWords {
    private static let fence = ChatRx("^[ \\t]*```[^`\\n]*(?:\\n([\\s\\S]*?))?(?:\\n[ \\t]*```[ \\t]*$|(?![\\s\\S]))", [.anchorsMatchLines])
    private static let code = ChatRx("`([^`\\n]+)`")
    private static let escaped = ChatRx("\\\\([*_`~#|>\\[\\]])")
    private static let mdLink = ChatRx("\\[([^\\[\\]\\n]+)]\\((https?://(?:[^\\s()<]|\\([^\\s()<]*\\))+)(?:\\s+\"[^\"\\n]*\")?\\)", [.caseInsensitive])
    private static let addressy = ChatRx("://|^\\s*www\\.", [.caseInsensitive])
    private static let angled = ChatRx("<(https?://[^\\s<>]+)>", [.caseInsensitive])
    private static let bare = ChatRx("(^|[\\s(\\[\"'*_~>])((?:https?://|www\\.)[^\\s<]+)", [.caseInsensitive])
    private static let heading = ChatRx("^#{1,4}\\s+")
    private static let rule = ChatRx("^\\s*([-*_])\\s*\\1\\s*\\1[\\s\\-*_]*$")
    private static let quote = ChatRx("^\\s*>\\s?")
    private static let row = ChatRx("^\\s*\\|.*\\|\\s*$")
    private static let tableRule = ChatRx("^\\s*\\|[\\s:|-]+\\|\\s*$")
    private static let bullet = ChatRx("^(\\s*)[-*+]\\s+")
    private static let cellEdge = ChatRx("(?<!\\\\)\\|")
    private static let bold = ChatRx("\\*\\*(?!\\s)([^*\\n]+?)(?<!\\s)\\*\\*")
    private static let star = ChatRx("(^|[^\\w*])\\*(?!\\s)([^*\\n]+?)(?<!\\s)\\*(?!\\w)")
    private static let under = ChatRx("(^|[^\\w_])_(?!\\s)([^_\\n]+?)(?<!\\s)_(?!\\w)")
    private static let strike = ChatRx("~~(?!\\s)([^~\\n]+?)(?<!\\s)~~")
    private static let kept = ChatRx("\u{0000}(\\d+)\u{0000}")

    static func unmark(_ text: String, copy: Bool = false) -> String {
        var keep: [String] = []
        func put(_ s: String) -> String { keep.append(s); return "\u{0000}\(keep.count - 1)\u{0000}" }
        func cells(_ l: String) -> String {
            var t = l.trimmingCharacters(in: .whitespaces)
            if t.hasPrefix("|") { t.removeFirst() }
            if t.hasSuffix("|") { t.removeLast() }
            // Split at each bar that is not written as "\|".
            var parts: [String] = []
            let ns = t as NSString
            var at = 0
            for m in cellEdge.all(t) {
                parts.append(ns.substring(with: NSRange(location: at, length: m.range.location - at)))
                at = m.range.location + m.range.length
            }
            parts.append(ns.substring(from: at))
            return parts.map { $0.trimmingCharacters(in: .whitespaces) }.joined(separator: copy ? "\t" : " ")
        }
        var s = text.replacingOccurrences(of: "\u{0000}", with: "").replacingOccurrences(of: "\r", with: "")
        s = fence.replace(s) { put($0[1]) }
        s = code.replace(s) { put($0[1]) }
        s = escaped.replace(s) { put($0[1]) }
        s = mdLink.replace(s) { m in
            let words = m[1], url = m[2]
            if addressy.test(words) { return put(url) }
            return words + (copy ? put(" (\(url))") : "")
        }
        s = angled.replace(s) { put($0[1]) }
        s = bare.replace(s) { $0[1] + put($0[2]) }
        let lines = s.components(separatedBy: "\n")
        var out: [String] = []
        var i = 0
        func line(_ n: Int) -> String { n < lines.count ? lines[n] : "" }
        while i < lines.count {
            let l = lines[i]
            if heading.test(l) {
                out.append(heading.replaceFirst(l) { _ in "" })
            } else if rule.test(l) {
                // a rule is not words
            } else if quote.test(l) {
                out.append(quote.replaceFirst(l) { _ in "" })
            } else if row.test(l) && tableRule.test(line(i + 1)) {
                out.append(cells(l))
                i += 1
                while row.test(line(i + 1)) { i += 1; out.append(cells(lines[i])) }
            } else {
                out.append(bullet.replaceFirst(l) { $0[1] + "• " })
            }
            i += 1
        }
        s = out.joined(separator: "\n")
        s = bold.replace(s) { $0[1] }
        s = star.replace(s) { $0[1] + $0[2] }
        s = under.replace(s) { $0[1] + $0[2] }
        s = strike.replace(s) { $0[1] }
        return kept.replace(s) { m in Int(m[1]).flatMap { $0 < keep.count ? keep[$0] : nil } ?? "" }
    }
}
