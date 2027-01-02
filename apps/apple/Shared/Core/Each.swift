import Foundation

/// One of something for each account signed in on this device: its list, its Home, the pages it has open. Two accounts never
/// share one, so what was asked for as one account can't turn up in another, and going back to one shows it as it was left.
@MainActor
final class Each<T: AnyObject> {
    private let make: @MainActor () -> T
    private var all: [Owner?: T] = [:]
    private var last: (who: Owner?, it: T)?

    init(_ make: @escaping @MainActor () -> T) {
        self.make = make
        AllOfEach.forget.append { [weak self] who in self?.drop(who) }
    }

    /// Of the account in use, or of whom something is done for (`Acting`).
    var now: T {
        let who = SessionStore.shared.owner
        if let last, last.who == who { return last.it }
        let t = of(who)
        last = (who, t)
        return t
    }

    func of(_ who: Owner?) -> T {
        if let t = all[who] { return t }
        // Made as that account: what it keeps of it (its `Api`, say) is that one's for good.
        let t = Acting.on(who) { make() }
        all[who] = t
        return t
    }

    /// Whether there is one yet, without making it.
    func made(_ who: Owner?) -> T? { all[who] }

    private func drop(_ who: Owner) {
        all[who] = nil
        if last?.who == who { last = nil }
    }
}

@MainActor
enum AllOfEach {
    fileprivate static var forget: [(Owner) -> Void] = []
    /// That account has signed out: nothing of it stays in memory.
    static func drop(_ who: Owner) { for f in forget { f(who) } }
}
