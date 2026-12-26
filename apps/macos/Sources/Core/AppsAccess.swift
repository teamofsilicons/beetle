import Foundation

/// What this sign-in may use of one of the carbon's other apps.
enum AppState: String, Sendable {
    case allowed
    /// Beetle began to ask for it after this sign-in was made: signing in again adds it.
    case notAsked = "not_asked"
    /// They were asked and said no: the app is not offered here, and its links open its own website.
    case denied
    /// It does not answer now.
    case unavailable
}

/// `GET /api/access`: Briefcase, Write, Calc, DM and Ring, as far as this sign-in goes.
/// An app nothing is known of (an older Beetle has no such answer) counts as allowed: whatever is
/// wrong is then said where it is used, as before.
struct AppsAccess: Equatable, Sendable {
    struct App: Equatable, Sendable { var state: AppState; var name: String }
    var apps: [String: App] = [:]

    init() {}
    init(_ j: JSON) {
        for (id, v) in j["apps"].object ?? [:] {
            // Only what Beetle opens or uses itself; any other's links are the browser's.
            guard AppsAccess.names[id] != nil, let s = AppState(rawValue: v.s("state")) else { continue }
            apps[id] = App(state: s, name: v.so("name") ?? AppsAccess.names[id] ?? id)
        }
    }

    static let names = ["briefcase": "Silicon Briefcase", "write": "Silicon Write", "calc": "Silicon Calc", "dm": "Silicon DM", "ring": "Silicon Ring"]

    func state(_ app: String?) -> AppState { app.flatMap { apps[$0]?.state } ?? .allowed }
    /// "Briefcase", as it is called in Beetle.
    func name(_ app: String) -> String { (apps[app]?.name ?? AppsAccess.names[app] ?? app).replacingOccurrences(of: "Silicon ", with: "") }
    /// The ones signing in again would add.
    var askable: [String] { apps.filter { $0.value.state == .notAsked }.keys.sorted() }
}

/// Whose sign-in: signing in again as the same carbon is still them, though the session is another.
struct Owner: Hashable, Sendable {
    var base: String
    var accountId: String

    /// What is kept on this device for them has this in its name; the second as it was with Beetle's address before.
    var keys: [String] { [base + "|" + accountId] + (base == Endpoints.live ? [Endpoints.before + "|" + accountId] : []) }
}

extension SignIn { var owner: Owner { Owner(base: base, accountId: accountId) } }
extension SessionStore { var owner: Owner? { current?.owner } }
