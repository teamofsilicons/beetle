import Accelerate
import Foundation

/// What a text means, as 256 numbers, worked out on this device: the model "bekko-embedding-v1-a25m" (MIT) as `tools/meaning.py`
/// packs it. Thirteen small layers over words' pieces, done with the system's own maths, so there is nothing to start up
/// and little to hold: its files are mapped, and a layer's numbers are spread out only while it is their turn.
final class Meaning: Embedder, @unchecked Sendable {
    let id = "bekko-a25m-1"
    let size = 256

    /// Nil where its files aren't with the app.
    static let shared: Meaning? = Bundle.main.url(forResource: "words", withExtension: "bin").flatMap { Meaning($0.deletingLastPathComponent()) }

    private static let wide = 384, heads = 6, head = 64, inner = 1152, layers = 13
    /// Pieces of a text that are read, about 250 words.
    private static let most = 384

    private let words: Words
    private let table: Data
    private let numbers: Data
    private let queue = DispatchQueue(label: "com.teamofsilicons.beetle.meaning", qos: .utility)
    private let asked = DispatchQueue(label: "com.teamofsilicons.beetle.meaning.asked", qos: .userInitiated)

    init?(_ folder: URL) {
        func file(_ n: String) -> Data? { try? Data(contentsOf: folder.appendingPathComponent(n), options: .alwaysMapped) }
        guard let w = file("words.bin").flatMap(Words.init), let t = file("table.bin"), let l = file("layers.bin"), t.count == w.count * (12 + Self.wide / 2) else { return nil }
        words = w; table = t; numbers = l
    }

    func passages(_ texts: [String]) async throws -> [[Float]] { await on(queue, texts) }
    func query(_ text: String) async throws -> [Float] { await on(asked, [text]).first ?? [] }

    private func on(_ q: DispatchQueue, _ texts: [String]) async -> [[Float]] {
        await withCheckedContinuation { done in q.async { done.resume(returning: autoreleasepool { self.read(texts) }) } }
    }

    /// The pieces a text is cut into, as the model wants them.
    func pieces(_ text: String) -> [Int32] { [2] + words.cut(text).prefix(Self.most - 2) + [1] }

    // ---------- the layers ----------

    /// All texts at once, one under the other: the large products are shared and only looking at each other is done text by text.
    private func read(_ texts: [String]) -> [[Float]] {
        let wide = Self.wide, inner = Self.inner
        let ids = texts.map(pieces), long = ids.map(\.count), all = long.reduce(0, +)
        guard all > 0 else { return [] }
        var x = [Float](repeating: 0, count: all * wide), y = x
        var qkv = [Float](repeating: 0, count: all * wide * 3), gate = [Float](repeating: 0, count: all * inner * 2), kept = [Float](repeating: 0, count: all * inner)
        var weights = [Float](repeating: 0, count: inner * 2 * wide)
        look(ids.flatMap { $0 }, &x)
        let turns = Turns(long.max() ?? 1)

        numbers.withUnsafeBytes { raw in
            var at = 0
            func norm(_ from: [Float], _ to: inout [Float]) {
                let g = raw.baseAddress!.advanced(by: at).assumingMemoryBound(to: Float.self)
                at += wide * 4
                from.withUnsafeBufferPointer { f in to.withUnsafeMutableBufferPointer { t in
                    for i in 0..<all {
                        let a = f.baseAddress! + i * wide, b = t.baseAddress! + i * wide
                        var mean: Float = 0, square: Float = 0
                        vDSP_meanv(a, 1, &mean, vDSP_Length(wide))
                        var less = -mean
                        vDSP_vsadd(a, 1, &less, b, 1, vDSP_Length(wide))
                        vDSP_measqv(b, 1, &square, vDSP_Length(wide))
                        var by = 1 / (square + 1e-5).squareRoot()
                        vDSP_vsmul(b, 1, &by, b, 1, vDSP_Length(wide))
                        vDSP_vmul(b, 1, g, 1, b, 1, vDSP_Length(wide))
                    }
                } }
            }
            /// to = from × the next matrix, which has `rows` rows of `cols`.
            func times(_ from: [Float], _ rows: Int, _ cols: Int, _ to: inout [Float]) {
                let s = raw.baseAddress!.advanced(by: at).assumingMemoryBound(to: Float.self)
                let q = raw.baseAddress!.advanced(by: at + rows * 4).assumingMemoryBound(to: Int8.self)
                at += rows * 4 + rows * cols
                weights.withUnsafeMutableBufferPointer { w in
                    vDSP_vflt8(q, 1, w.baseAddress!, 1, vDSP_Length(rows * cols))
                    for r in 0..<rows { let p = w.baseAddress! + r * cols; vDSP_vsmul(p, 1, s + r, p, 1, vDSP_Length(cols)) }
                    cblas_sgemm(CblasRowMajor, CblasNoTrans, CblasTrans, Int32(all), Int32(rows), Int32(cols), 1, from, Int32(cols), w.baseAddress!, Int32(cols), 0, &to, Int32(rows))
                }
            }
            norm(x, &y)
            swap(&x, &y)
            for i in 0..<Self.layers {
                if i == 0 { times(x, wide * 3, wide, &qkv) } else { norm(x, &y); times(y, wide * 3, wide, &qkv) }
                attend(&qkv, long, near: i % 3 == 0 ? nil : 64, turns, &y)
                times(y, wide, wide, &kept)
                vDSP_vadd(x, 1, kept, 1, &x, 1, vDSP_Length(all * wide))
                norm(x, &y)
                times(y, inner * 2, wide, &gate)
                Self.gated(gate, all, inner, &kept)
                times(kept, wide, inner, &y)
                vDSP_vadd(x, 1, y, 1, &x, 1, vDSP_Length(all * wide))
            }
            norm(x, &y)
        }

        var out: [[Float]] = [], from = 0
        for n in long {
            var v = [Float](repeating: 0, count: size)
            y.withUnsafeBufferPointer { p in for i in from..<from + n { vDSP_vadd(v, 1, p.baseAddress! + i * wide, 1, &v, 1, vDSP_Length(size)) } }
            var sum: Float = 0
            vDSP_svesq(v, 1, &sum, vDSP_Length(size))
            var by = 1 / max(sum.squareRoot(), 1e-9)
            vDSP_vsmul(v, 1, &by, &v, 1, vDSP_Length(size))
            out.append(v)
            from += n
        }
        return out
    }

    /// The numbers each piece starts from: four bits each, in six groups with a scale of their own.
    private func look(_ ids: [Int32], _ x: inout [Float]) {
        let wide = Self.wide, each = wide / 2, packed = words.count * 12
        table.withUnsafeBytes { raw in
            for (i, id) in ids.enumerated() {
                let s = raw.baseAddress!.advanced(by: Int(id) * 12), q = raw.baseAddress!.advanced(by: packed + Int(id) * each).assumingMemoryBound(to: UInt8.self)
                for g in 0..<6 {
                    let by = Self.half(s.loadUnaligned(fromByteOffset: g * 2, as: UInt16.self))
                    for j in g * 32..<(g + 1) * 32 {
                        x[i * wide + j * 2] = Float(Int(q[j] & 15) - 8) * by
                        x[i * wide + j * 2 + 1] = Float(Int(q[j] >> 4) - 8) * by
                    }
                }
            }
        }
    }

    /// A number of 16 bits. (An Intel Mac's Swift has no type for it.)
    static func half(_ h: UInt16) -> Float {
        let e = Int(h >> 10 & 31), m = Float(h & 1023) / 1024
        let v = e == 0 ? m * 0x1p-14 : (1 + m) * Float(sign: .plus, exponent: e - 15, significand: 1)
        return h >> 15 == 1 ? -v : v
    }

    /// Each piece takes from the others of its text what it has use for; in most layers only from those close by.
    private func attend(_ qkv: inout [Float], _ long: [Int], near: Int?, _ turns: Turns, _ out: inout [Float]) {
        let head = Self.head, wide = Self.wide, row = wide * 3
        qkv.withUnsafeMutableBufferPointer { p in out.withUnsafeMutableBufferPointer { o in
            var from = 0
            for n in long {
                var score = [Float](repeating: 0, count: n * n)
                for h in 0..<Self.heads {
                    let q = p.baseAddress! + from * row + h * head, k = q + wide, v = k + wide
                    for i in 0..<n { turns.turn(q + i * row, i); turns.turn(k + i * row, i) }
                    cblas_sgemm(CblasRowMajor, CblasNoTrans, CblasTrans, Int32(n), Int32(n), Int32(head), 1 / Float(head).squareRoot(), q, Int32(row), k, Int32(row), 0, &score, Int32(n))
                    score.withUnsafeMutableBufferPointer { s in
                        for i in 0..<n {
                            let a = s.baseAddress! + i * n
                            if let near { for j in 0..<max(0, i - near) { a[j] = -.infinity }; if i + near + 1 < n { for j in i + near + 1..<n { a[j] = -.infinity } } }
                            var top: Float = 0, sum: Float = 0, count = Int32(n)
                            vDSP_maxv(a, 1, &top, vDSP_Length(n))
                            var less = -top
                            vDSP_vsadd(a, 1, &less, a, 1, vDSP_Length(n))
                            vvexpf(a, a, &count)
                            vDSP_sve(a, 1, &sum, vDSP_Length(n))
                            vDSP_vsdiv(a, 1, &sum, a, 1, vDSP_Length(n))
                        }
                        cblas_sgemm(CblasRowMajor, CblasNoTrans, CblasNoTrans, Int32(n), Int32(head), Int32(n), 1, s.baseAddress!, Int32(n), v, Int32(row), 0, o.baseAddress! + from * wide + h * head, Int32(wide))
                    }
                }
                from += n
            }
        } }
    }

    /// Where a piece stands, as turns of the numbers it is looked up by.
    private struct Turns {
        private var c: [Float] = [], s: [Float] = []
        init(_ n: Int) {
            for i in 0..<n { for j in 0..<32 { let a = Double(i) / pow(160_000, Double(j) / 32); c.append(Float(cos(a))); s.append(Float(sin(a))) } }
        }
        @inline(__always) func turn(_ p: UnsafeMutablePointer<Float>, _ i: Int) {
            for j in 0..<32 { let a = p[j], b = p[j + 32], co = c[i * 32 + j], si = s[i * 32 + j]; p[j] = a * co - b * si; p[j + 32] = b * co + a * si }
        }
    }

    /// gelu(the first half of each row) × the second half.
    private static func gated(_ x: [Float], _ rows: Int, _ inner: Int, _ out: inout [Float]) {
        typealias V = SIMD16<Float>
        x.withUnsafeBytes { a in out.withUnsafeMutableBytes { o in
            var e = [Float](repeating: 0, count: inner), count = Int32(inner)
            for r in 0..<rows {
                let p = a.baseAddress!.advanced(by: r * inner * 8), to = o.baseAddress!.advanced(by: r * inner * 4)
                e.withUnsafeMutableBytes { b in
                    for j in stride(from: 0, to: inner * 4, by: 64) { let v = p.loadUnaligned(fromByteOffset: j, as: V.self); b.storeBytes(of: v * v * -0.5, toByteOffset: j, as: V.self) }
                }
                vvexpf(&e, e, &count)
                e.withUnsafeBytes { b in
                    for j in stride(from: 0, to: inner * 4, by: 64) {
                        let v = p.loadUnaligned(fromByteOffset: j, as: V.self), by = p.loadUnaligned(fromByteOffset: inner * 4 + j, as: V.self)
                        let m = v.replacing(with: -v, where: v .< 0) * 0.70710678
                        let t = 1 / (1 + 0.3275911 * m)
                        // How much of the bell curve lies beyond it (Abramowitz and Stegun, 7.1.26).
                        let c1 = t * 1.061405429 - 1.453152027, c2 = c1 * t + 1.421413741, c3 = c2 * t - 0.284496736, c4 = c3 * t + 0.254829592
                        let beyond = c4 * t * b.loadUnaligned(fromByteOffset: j, as: V.self) * 0.5
                        to.storeBytes(of: v * (1 - beyond).replacing(with: beyond, where: v .< 0) * by, toByteOffset: j, as: V.self)
                    }
                }
            }
        } }
    }
}

/// The pieces words are cut into: letters first, then the two neighbours that make the most common piece become one, again and again.
private struct Words {
    let count: Int
    private let data: Data
    private let bits: Int
    private let slots: Int
    private let letters: Int

    init?(_ d: Data) {
        guard d.count > 8 else { return nil }
        let n = d.withUnsafeBytes { Int($0.loadUnaligned(as: UInt32.self)) }, b = d.withUnsafeBytes { Int($0.loadUnaligned(fromByteOffset: 4, as: UInt32.self)) }
        guard b < 24, d.count > 8 + (n + 1) * 4 + (1 << b) * 4 else { return nil }
        data = d; count = n; bits = b; slots = 8 + (n + 1) * 4; letters = slots + (1 << b) * 4
    }

    func cut(_ text: String) -> [Int32] {
        var out: [Int32] = []
        data.withUnsafeBytes { raw in
            for w in text.split(whereSeparator: \.isWhitespace) {
                cut(Array("▁\(w)".utf8), raw, &out)
                if out.count > 2000 { return }
            }
        }
        return out
    }

    private func find(_ b: ArraySlice<UInt8>, _ raw: UnsafeRawBufferPointer) -> Int32? {
        var h: UInt32 = 2_166_136_261
        for x in b { h = (h ^ UInt32(x)) &* 16_777_619 }
        let mask = 1 << bits - 1
        var at = Int(h ^ (h >> UInt32(bits))) & mask
        while true {
            let i = raw.loadUnaligned(fromByteOffset: slots + at * 4, as: UInt32.self)
            if i == .max { return nil }
            let from = Int(raw.loadUnaligned(fromByteOffset: 8 + Int(i) * 4, as: UInt32.self)), to = Int(raw.loadUnaligned(fromByteOffset: 12 + Int(i) * 4, as: UInt32.self))
            if to - from == b.count, b.withUnsafeBytes({ memcmp($0.baseAddress!, raw.baseAddress! + letters + from, b.count) }) == 0 { return Int32(i) }
            at = (at + 1) & mask
        }
    }

    private func cut(_ w: [UInt8], _ raw: UnsafeRawBufferPointer, _ out: inout [Int32]) {
        // Where each piece starts, which one it is, and the one it would be together with the next.
        var start: [Int] = [], piece: [Int32] = [], both: [Int32] = []
        var i = 0
        while i < w.count {
            let n = w[i] < 0x80 ? 1 : w[i] < 0xE0 ? 2 : w[i] < 0xF0 ? 3 : 4, end = min(w.count, i + n)
            // A letter it has never seen is spelled out in bytes.
            if let id = find(w[i..<end], raw) { start.append(i); piece.append(id) } else { for j in i..<end { start.append(j); piece.append(217 + Int32(w[j])) } }
            i = end
        }
        start.append(w.count)
        func pair(_ k: Int) -> Int32 { k + 1 < piece.count ? find(w[start[k]..<start[k + 2]], raw) ?? .max : .max }
        both = piece.indices.map(pair)
        while let (k, id) = both.enumerated().min(by: { $0.element < $1.element }).map({ ($0.offset, $0.element) }), id != .max {
            piece[k] = id
            piece.remove(at: k + 1); start.remove(at: k + 1); both.remove(at: k + 1)
            both[k] = pair(k)
            if k > 0 { both[k - 1] = pair(k - 1) }
        }
        out += piece
    }
}
