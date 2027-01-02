import Accelerate
import Foundation

/// The numbers of every passage, one after the other in a file that is mapped into memory: the system reads what is
/// looked through and lets go of it when it needs the room. One of these is for one length of the file; a longer one
/// is mapped anew, and whoever still looks through the old one keeps it until done.
final class SearchNumbers: @unchecked Sendable {
    /// How many numbers a passage has, and how many passages there is room for.
    let size: Int, room: Int
    private let file: Int32
    private let at: UnsafeMutableRawPointer

    init(_ url: URL, size: Int, room: Int) throws {
        let f = open(url.path, O_RDWR | O_CREAT, 0o600)
        guard f >= 0 else { throw SearchTrouble(code: errno) }
        var s = stat()
        fstat(f, &s)
        // Never made shorter: what is mapped of it elsewhere would be gone under it.
        let long = max(room * size, Int(s.st_size))
        guard long > 0, ftruncate(f, off_t(long)) == 0, let p = mmap(nil, long, PROT_READ, MAP_SHARED, f, 0), p != MAP_FAILED else { close(f); throw SearchTrouble(code: errno) }
        file = f; at = p; self.size = size; self.room = long / size; bytes = long
    }
    private let bytes: Int

    deinit { munmap(at, bytes); close(file) }

    /// Puts a passage's numbers in their place and answers what to multiply them by: each is kept in one byte, so that
    /// its largest number takes all of it. nil for what can't be compared with anything.
    func put(_ v: [Float], at slot: Int) throws -> Float? {
        let most = vDSP.maximumMagnitude(v)
        guard v.count == size, most.isFinite, most > 0, v.allSatisfy(\.isFinite) else { return nil }
        let small = vDSP.multiply(127 / most, v).map { Int8($0.rounded()) }
        guard pwrite(file, small, size, off_t(slot * size)) == size else { throw SearchTrouble(code: errno) }
        return most / 127
    }

    var base: UnsafePointer<Int8> { UnsafePointer(at.assumingMemoryBound(to: Int8.self)) }
}

/// Every passage as it is looked through: whose it is, and its numbers.
struct SearchSlots: Sendable {
    /// What made the numbers (`SearchIndex.maker`).
    var maker = ""
    var numbers: SearchNumbers?
    var ids: [Int64] = []
    var chats: [Int32] = []
    /// 0 for a place nobody has: then nothing is close to it.
    var scales: [Float] = []

    /// The messages closest in meaning, closest first. It goes through all of them, on a few cores at once.
    func nearest(_ q: [Float], chat: Int32?, _ times: ClosedRange<Int64>, floor: Float, limit: Int) -> [(id: Int64, score: Float)] {
        guard let numbers, q.count == numbers.size, limit > 0, !Task.isCancelled else { return [] }
        let part = 8192, parts = (scales.count + part - 1) / part
        var found: [(id: Int64, score: Float)] = []
        let lock = NSLock()
        DispatchQueue.concurrentPerform(iterations: parts) { n in
            let some = look(numbers, q, n * part..<min((n + 1) * part, scales.count), chat, times, floor, limit)
            lock.withLock { found += some }
        }
        return Task.isCancelled ? [] : Self.best(found, limit)
    }

    /// Each message once, by the closest of its passages.
    private static func best(_ found: [(id: Int64, score: Float)], _ limit: Int) -> [(id: Int64, score: Float)] {
        var seen = Set<Int64>()
        return Array(found.sorted { $0.score != $1.score ? $0.score > $1.score : $0.id > $1.id }.filter { seen.insert($0.id).inserted }.prefix(limit))
    }

    private func look(_ numbers: SearchNumbers, _ q: [Float], _ places: Range<Int>, _ chat: Int32?, _ times: ClosedRange<Int64>, _ floor: Float, _ limit: Int) -> [(id: Int64, score: Float)] {
        let size = numbers.size, step = 256
        var floats = [Float](repeating: 0, count: step * size), scores = [Float](repeating: 0, count: step)
        var found: [(id: Int64, score: Float)] = [], need = floor
        for from in stride(from: places.lowerBound, to: places.upperBound, by: step) {
            let n = min(step, places.upperBound - from)
            var top: Float = 0
            vDSP_vflt8(numbers.base + from * size, 1, &floats, 1, vDSP_Length(n * size))
            vDSP_mmul(floats, 1, q, 1, &scores, 1, vDSP_Length(n), 1, vDSP_Length(size))
            scales.withUnsafeBufferPointer { vDSP_vmul(scores, 1, $0.baseAddress! + from, 1, &scores, 1, vDSP_Length(n)) }
            vDSP_maxv(scores, 1, &top, vDSP_Length(n))
            guard top >= need else { continue }
            for i in 0..<n where scores[i] >= need {
                let id = ids[from + i]
                if times.contains(id), chat == nil || chats[from + i] == chat { found.append((id, scores[i])) }
            }
            if found.count > limit * 4 {
                found = Self.best(found, limit)
                if found.count == limit, let last = found.last { need = max(floor, last.score) }
            }
        }
        return Self.best(found, limit)
    }
}
