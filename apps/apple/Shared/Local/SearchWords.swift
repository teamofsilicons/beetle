import Foundation

/// What the search makes of words: how they are kept to be found, how what is typed is asked for, and what of a message
/// is turned into numbers.
enum SearchWords {
    // ---------- by words ----------

    /// Written without spaces between the words (Chinese, Japanese, Thai…), or with what belongs to a word grown onto it
    /// (Korean): there, each letter is found by itself and a word is letters in a row.
    private static func alone(_ u: Unicode.Scalar) -> Bool {
        switch u.value {
        case ..<0x0E00: return false
        case 0x0E00...0x0EFF, 0x1000...0x109F, 0x1780...0x17FF, 0x3005...0x3007, 0x3040...0x30FF, 0x31F0...0x31FF, 0x3400...0x4DBF,
             0x4E00...0x9FFF, 0xAC00...0xD7AF, 0xF900...0xFAFF, 0xFF66...0xFF9F, 0x20000...0x3FFFF: return true
        default: return false
        }
    }
    private static func marks(_ u: Unicode.Scalar) -> Bool {
        switch u.properties.generalCategory { case .nonspacingMark, .spacingMark, .enclosingMark: return true; default: return false }
    }
    private static func says(_ u: Unicode.Scalar) -> Bool {
        switch u.properties.generalCategory {
        case .uppercaseLetter, .lowercaseLetter, .titlecaseLetter, .modifierLetter, .otherLetter, .decimalNumber, .letterNumber, .otherNumber: return true
        default: return false
        }
    }

    /// Words as they are kept and as they are asked for: with a space around each letter that stands alone.
    static func spaced(_ text: String) -> String {
        var out = String.UnicodeScalarView(), last = false
        for u in text.precomposedStringWithCanonicalMapping.unicodeScalars {
            // What only says how an emoji is drawn would else be a word of its own.
            if u.value == 0 || (0xFE00...0xFE0F).contains(u.value) { continue }
            if u.value < 0x300 { if last { out.append(" "); last = false }; out.append(u); continue }
            let one = alone(u)
            if (one || last) && !marks(u) { out.append(" ") }
            out.append(u)
            last = one || (last && marks(u))
        }
        return String(out)
    }

    /// What was typed, word by word: only what has a letter or a number in it can be found.
    static func typed(_ q: String) -> [String] {
        q.split { $0.isWhitespace || $0 == "\0" }.map(String.init).filter { $0.unicodeScalars.contains(where: says) }
    }

    /// The same for SQLite: all of it in a row, and each word anywhere. Every word is put in quotes, so that nothing
    /// typed is taken for a sign of its language; the last one may still be being typed.
    static func asked(_ q: String) -> (row: String, all: String)? {
        let words = typed(q).map { spaced($0).replacingOccurrences(of: "\"", with: " ") }
        guard !words.isEmpty else { return nil }
        return ("\"" + words.joined(separator: " ") + "\"*", words.map { "\"\($0)\"" }.joined(separator: " AND ") + "*")
    }

    /// What of the words to show in a text: all of them when it has them all. In one that only means much the same,
    /// not the short ones ("is", "the"), which say nothing of why it was found.
    static func telling(_ q: String, in text: String) -> String {
        let words = typed(q)
        if words.allSatisfy({ !places($0, in: text).isEmpty }) { return q }
        return words.filter { $0.count > 3 || $0.unicodeScalars.contains(where: alone) }.joined(separator: " ")
    }

    /// Where in a text the words are, from its start, none over another.
    static func places(_ q: String, in text: String) -> [Range<String.Index>] {
        let words = typed(q), last = words.count - 1
        func plain(_ s: String) -> String { s.replacingOccurrences(of: "’", with: "'") }
        let t = plain(text)
        var out: [Range<Int>] = []
        for (n, word) in words.enumerated() {
            let w = plain(word).trimmingCharacters(in: .punctuationCharacters)
            guard let a = w.unicodeScalars.first, let z = w.unicodeScalars.last else { continue }
            var from = t.startIndex
            while from < t.endIndex, let r = t.range(of: w, options: [.caseInsensitive, .diacriticInsensitive], range: from..<t.endIndex) {
                from = r.upperBound > from ? r.upperBound : t.index(after: from)
                // A word of its own, or the start of one when it is the last.
                if !alone(a), r.lowerBound > t.startIndex, let u = t[t.index(before: r.lowerBound)].unicodeScalars.first, says(u), !alone(u) { continue }
                if n != last, !alone(z), r.upperBound < t.endIndex, let u = t[r.upperBound].unicodeScalars.first, says(u), !alone(u) { continue }
                out.append(r.lowerBound.utf16Offset(in: t)..<r.upperBound.utf16Offset(in: t))
                if out.count > 60 { break }
            }
        }
        var end = 0
        return out.sorted { $0.lowerBound != $1.lowerBound ? $0.lowerBound < $1.lowerBound : $0.upperBound > $1.upperBound }.compactMap { r in
            guard r.lowerBound >= end else { return nil }
            end = r.upperBound
            return String.Index(utf16Offset: r.lowerBound, in: text)..<String.Index(utf16Offset: r.upperBound, in: text)
        }
    }

    // ---------- by meaning ----------

    private static let fence = ChatRx("```[^`\\n]*\\n([\\s\\S]*?)(?:```|\\z)")
    private static let link = ChatRx("(?:https?://|www\\.)([^\\s/?#<>)]+)[^\\s<>)]*", [.caseInsensitive])
    /// Words in a passage, at most; letters of a long message that are looked at; letters of a block of code.
    private static let most = 200, long = 40_000, code = 240

    /// How many words there are; a letter that stands alone counts as one.
    private static func count(_ s: some StringProtocol) -> Int {
        var n = 0, inside = false
        for u in s.unicodeScalars {
            if u.value >= 0x0E00, alone(u) { if !marks(u) { n += 1 }; inside = false } else if u.properties.isWhitespace { inside = false } else if !inside { n += 1; inside = true }
        }
        return n
    }

    /// Whether it says enough to have a meaning: not "ok", an emoji, or a link and nothing else.
    static func means(_ text: String) -> Bool {
        let t = link.replace(text) { _ in "" }
        let said = t.unicodeScalars.filter(says)
        return said.count(where: alone) > 3 || (said.count > 7 && count(t) > 1)
    }

    /// A message cut into what is turned into numbers, each up to about 200 words, at the ends of paragraphs where
    /// they allow it. Nothing for what says too little.
    static func passages(_ message: String) -> [String] {
        guard means(message) else { return [] }
        var text = fence.replace(String(message.prefix(long))) { m in m[1].count > code ? String(m[1].prefix(code)) + "…\n" : m[1] }
        text = link.replace(ChatWords.unmark(text)) { $0[1] }
        var out: [String] = [], now = "", n = 0
        func put(_ s: some StringProtocol, _ c: Int, _ between: String) {
            if n > 0, n + c > most { out.append(now); now = ""; n = 0 }
            now += (now.isEmpty ? "" : between) + s
            n += c
        }
        for p in text.split(whereSeparator: \.isNewline) {
            let c = count(p)
            if c <= most { if c > 0 { put(p, c, "\n") }; continue }
            p.enumerateSubstrings(in: p.startIndex..., options: [.bySentences, .substringNotRequired]) { _, r, _, _ in
                let s = p[r], c = count(s)
                if c <= most { put(s, c, ""); return }
                // A sentence without an end: by its words, or its letters where there are none.
                for w in s.split(separator: " ") {
                    var w = w
                    while count(w) > most { put(w.prefix(most), most, " "); w = w.dropFirst(most) }
                    put(w, count(w), " ")
                }
            }
        }
        if n > 0 { out.append(now) }
        return out.filter(means)
    }
}

extension FoundWords {
    init(_ e: Entry, _ q: String) {
        var said = ChatActs.marked(e) ? ChatWords.unmark(e.text) : e.text
        var q = q, places = SearchWords.places(q, in: said)
        if places.isEmpty, let spoken = e.attachments.first(where: { !SearchWords.places(q, in: $0.transcript).isEmpty })?.transcript {
            said = spoken
            places = SearchWords.places(q, in: said)
        }
        q = SearchWords.telling(q, in: said)
        places = SearchWords.places(q, in: said)
        if said.isBlank { said = e.attachments.first?.name.nilIfBlank ?? e.label }
        // From a little before the first of them, at a word's start.
        var start = said.startIndex
        if let first = places.first?.lowerBound, said.distance(from: start, to: first) >= 48 {
            start = said.index(first, offsetBy: -36)
            if let space = said[start..<first].firstIndex(where: \.isWhitespace) { start = said.index(after: space) }
        }
        let cut = said[start...].prefix(200)
        text = (start > said.startIndex ? "…" : "") + cut.map { $0.isNewline || $0 == "\t" ? " " : String($0) }.joined()
        at = SearchWords.places(q, in: text).map { $0.lowerBound.utf16Offset(in: text)..<$0.upperBound.utf16Offset(in: text) }
    }
}
