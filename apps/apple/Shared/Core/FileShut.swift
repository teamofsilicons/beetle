import Foundation
import Observation

/// The files Beetle would not give, and why, by the address they were asked for at: a bubble then says so in place of
/// a picture that never comes. Pressed, or seen again a while later, it is asked for once more.
@MainActor
@Observable
final class FileShut {
    static let shared = FileShut()
    private static let rest: TimeInterval = 30

    private struct Said { var why: FileRefusal; var at: Date }
    private var said: [String: Said] = [:]
    /// How often it was asked for again: what shows the file begins anew with each.
    private(set) var tries: [String: Int] = [:]

    func why(_ address: String) -> FileRefusal? { said[address]?.why }

    nonisolated static func heard(_ address: String, _ why: FileRefusal?) {
        Task { @MainActor in
            if let why { shared.said[address] = Said(why: why, at: Date()) } else if shared.said[address] != nil { shared.said[address] = nil }
        }
    }

    /// Asked for once more. False for a file nothing was wrong with, and true for one that is gone for good: there is
    /// nothing to open either way.
    @discardableResult
    func again(_ address: String) -> Bool {
        guard let s = said[address] else { return false }
        if !s.why.over { said[address] = nil; tries[address, default: 0] += 1 }
        return true
    }

    /// It is on screen again: what was refused a while ago may open now.
    func seen(_ address: String) {
        if let s = said[address], !s.why.over, Date().timeIntervalSince(s.at) > Self.rest { again(address) }
    }
}
