import Foundation

/// An answer iOS may never give (it happens with the sensors, and with widgets just after a restart):
/// nil once `seconds` are over, so nothing waits for it for good.
func answered<T>(within seconds: Double = 2, _ ask: (@escaping @Sendable (T?) -> Void) -> Void) async -> T? {
    let gate = Once<T>()
    return await withCheckedContinuation { (c: CheckedContinuation<Once<T>.Got, Never>) in
        gate.take(c)
        ask { gate.give($0) }
        DispatchQueue.global().asyncAfter(deadline: .now() + seconds) { gate.give(nil) }
    }.value
}

/// The first answer counts; the rest (or the wait running out) are dropped.
private final class Once<T>: @unchecked Sendable {
    struct Got: @unchecked Sendable { let value: T? }
    private let lock = NSLock()
    private var c: CheckedContinuation<Got, Never>?
    func take(_ c: CheckedContinuation<Got, Never>) { lock.withLock { self.c = c } }
    func give(_ v: T?) {
        let was = lock.withLock { () -> CheckedContinuation<Got, Never>? in defer { c = nil }; return c }
        was?.resume(returning: Got(value: v))
    }
}
