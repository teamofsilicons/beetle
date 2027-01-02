import Foundation

/// Finds an emoji by its name, its tags and what it means, on this device and within a millisecond. What it
/// knows is in emoji.find (web/vendor/emoji/build.py says how that is made and laid out): every word that leads
/// to an emoji, and 64 numbers for what each word and each emoji means. Nothing typed leaves the device, and no
/// model runs on it: a phrase means the sum of its words.
///
/// It is web/emoji-find.js in Swift, as Windows and Android have it in their languages: all of them change
/// together, and are held to the same finds (test/standins/emoji-finds.json).
final class EmojiFinder: @unchecked Sendable {       // nothing of it changes once it is read
    private let d: Int, e: Int, v: Int
    private let starts: [UInt32], posts: [UInt32]
    private let rare: [UInt16], to: [UInt16]
    private let strong: [UInt8]
    private let like: [Int8], emoji: [Int8], words: [Int8]
    private let text: [UInt8]
    /// How long each emoji's row of numbers is.
    private let long: [Float]

    init?(_ data: Data) {
        guard data.count > 20, data.prefix(4).elementsEqual("BEF1".utf8) else { return nil }
        func number<T: FixedWidthInteger>(_ at: Int, _: T.Type) -> Int {
            data.withUnsafeBytes { Int(T(littleEndian: $0.loadUnaligned(fromByteOffset: at, as: T.self))) }
        }
        d = number(4, UInt16.self); e = number(6, UInt16.self); v = number(8, UInt32.self)
        let p = number(12, UInt32.self), t = number(16, UInt32.self)
        guard data.count == 20 + 8 * (v + 1) + 2 * v + 3 * p + e + e * d + v * d + t else { return nil }
        var at = 20
        func take<T: FixedWidthInteger>(_ n: Int, _: T.Type) -> [T] {
            let size = n * MemoryLayout<T>.size
            defer { at += size }
            return [T](unsafeUninitializedCapacity: n) { buf, made in
                _ = data.copyBytes(to: UnsafeMutableRawBufferPointer(buf), from: at..<(at + size))
                made = n
            }
        }
        starts = take(v + 1, UInt32.self)
        posts = take(v + 1, UInt32.self)
        rare = take(v, UInt16.self)
        to = take(p, UInt16.self)
        strong = take(p, UInt8.self)
        like = take(e, Int8.self)
        emoji = take(e * d, Int8.self)
        words = take(v * d, Int8.self)
        text = take(t, UInt8.self)
        let rows = emoji, wide = d
        long = (0..<e).map { i in
            var n = 0
            for k in 0..<wide { let x = Int(rows[i * wide + k]); n += x * x }
            return Float(Double(n).squareRoot())
        }
    }

    /// Letters, digits and + alone: "ship it", "Ship_it" and "shipit" are one. -1 is a name of its own.
    static func key(_ s: some StringProtocol) -> String {
        let plain = String(String.UnicodeScalarView(String(s).decomposedStringWithCanonicalMapping.unicodeScalars.filter {
            ![.nonspacingMark, .spacingMark, .enclosingMark].contains($0.properties.generalCategory)
        })).lowercased()
        if plain.trimmingCharacters(in: .whitespacesAndNewlines) == "-1" { return "-1" }
        return String(plain.unicodeScalars.filter { ("a"..."z").contains($0) || ("0"..."9").contains($0) || $0 == "+" }.map(Character.init))
    }
    private static func parts(_ q: String) -> [String] {
        q.split { $0.isWhitespace || $0 == "_" || $0 == "-" }.map { key($0) }.filter { !$0.isEmpty }
    }

    /// The words that begin with `k`. They are sorted.
    private func range(_ k: String) -> Range<Int> {
        let k = Array(k.utf8)
        func first(past: Bool) -> Int {
            var lo = 0, hi = v
            while lo < hi {
                let mid = (lo + hi) / 2
                let from = Int(starts[mid]), size = min(Int(starts[mid + 1]) - from, k.count)
                // Less than `k`, the same as far as it goes, or more.
                var order = 0
                for i in 0..<size where text[from + i] != k[i] { order = text[from + i] < k[i] ? -1 : 1; break }
                if order == 0, size < k.count { order = -1 }
                if order < 0 || (past && order == 0) { lo = mid + 1 } else { hi = mid }
            }
            return lo
        }
        let from = first(past: false)
        return from..<max(from, first(past: true))
    }
    private func size(_ i: Int) -> Int { Int(starts[i + 1] - starts[i]) }

    /// Whether several words, so far, may be a name or a phrase known here: ":ship i" goes on, ":done see you" is a sentence.
    func begins(_ q: String) -> Bool {
        let k = Self.key(q)
        return !k.isEmpty && range(k).contains { rare[$0] >= 32768 }
    }

    /// What the words mean, as one row of numbers; nil when none is known. One still being typed counts as the
    /// three most used that begin with it.
    private func meaning(_ q: String) -> [Double]? {
        var sum = [Double](repeating: 0, count: d)
        var any = false
        func put(_ i: Int, _ much: Double) {
            var n = 0
            for k in 0..<d { let x = Int(words[i * d + k]); n += x * x }
            if n == 0 { return }
            let by = much / Double(n).squareRoot()
            for k in 0..<d { sum[k] += Double(words[i * d + k]) * by }
            any = true
        }
        func look(_ k: String, open: Bool) {
            let r = range(k)
            if r.isEmpty { return }
            if size(r.lowerBound) == k.utf8.count { put(r.lowerBound, 1); return }
            guard open, k.utf8.count >= 2 else { return }
            var best: [(rare: Int, at: Int)] = []
            for i in r {
                let n = Int(rare[i] & 32767)
                let at = best.firstIndex { n < $0.rare } ?? best.count
                if at < 3 { best.insert((n, i), at: at); if best.count > 3 { best.removeLast() } }
            }
            for (n, b) in best.enumerated() { put(b.at, 1 / Double(n + 1)) }
        }
        let whole = Self.key(q), all = Self.parts(q)
        if all.count < 2 || !range(whole).isEmpty { look(whole, open: true) } else {
            for (n, w) in all.enumerated() { look(w, open: n == all.count - 1) }
        }
        return any ? sum : nil
    }

    /// The places (in emoji.json) of those that fit, best first: its name, then its tags and what people mean by the
    /// word, then what means nearly the same.
    func find(_ q: String, most: Int = 40) -> [Int] {
        let k = Self.key(q)
        if k.isEmpty { return [] }
        var score = [Float](repeating: 0, count: e)
        func byWord(_ key: String, _ much: Double) {
            let typed = key.utf8.count
            for i in range(key) {
                let whole = size(i) == typed, done = Double(typed) / Double(size(i))
                for p in Int(posts[i])..<Int(posts[i + 1]) {
                    // A name, or what people mean by it, typed in full: that first, in its order. Else a begun name before a begun tag.
                    let n = Double(strong[p])
                    let s = much * (whole ? (n == 255 ? 3 : n >= 180 ? 1 + (n - 180) / 75 : n / 255) : (0.3 + 0.35 * done) * (n / 255) + (n == 255 ? 0.1 : 0))
                    if s > Double(score[Int(to[p])]) { score[Int(to[p])] = Float(s) }
                }
            }
        }
        byWord(k, 1)
        let all = Self.parts(q)
        if all.count > 1 { for w in all where w.utf8.count > 2 { byWord(w, 0.5) } }
        let v = meaning(q)
        let far = (v ?? []).reduce(0) { $0 + $1 * $1 }.squareRoot()
        var found: [(score: Double, at: Int)] = []
        for i in 0..<e {
            var s = Double(score[i])
            if let v, long[i] > 0 {
                var dot = 0.0
                for n in 0..<d { dot += v[n] * Double(emoji[i * d + n]) }
                let near = dot / (far * Double(long[i]))
                if near > 0.4 { s += (near - 0.4) * 0.9 }
            }
            if s > 0 { found.append((s + Double(like[i]) / 1000, i)) }
        }
        found.sort { ($1.score, $0.at) < ($0.score, $1.at) }
        return found.prefix(most).map(\.at)
    }
}
