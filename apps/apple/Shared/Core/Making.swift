import Foundation

// Making a silicon takes two requests, and each can take minutes: its account and files, then its deploy. Beetle goes on
// with them when the line drops or an app stops waiting. So the app waits as long as they take, and when no answer comes
// it looks at what there is by then and asks again, which joins what runs (server/making.js): never one from the start.
// Windows' Making.cs, Android's Making.kt and web/making.js do the same.

@MainActor
final class Making {
    typealias Ask = @MainActor (_ method: String, _ path: String, _ body: JSON?, _ slow: Bool) async throws -> JSON

    /// Said beside the step while Beetle can't be reached.
    static let trying = "No connection. Trying again…"
    /// How long until it looks again, how long it goes on with no answer at all, and how long it waits altogether.
    static let every = 2.5, alone = 60.0, most = 15 * 60.0

    private let ask: Ask
    private let said: (String) -> Void
    private let wait: @MainActor (Double) async -> Void
    private let now: () -> Double
    /// What was asked for and never answered: it may be done all the same.
    private var open: Set<String> = []

    init(ask: @escaping Ask, said: @escaping (String) -> Void = { _ in },
         wait: @escaping @MainActor (Double) async -> Void = { try? await Task.sleep(nanoseconds: UInt64($0 * 1_000_000_000)) },
         now: @escaping () -> Double = { ProcessInfo.processInfo.systemUptime }) {
        self.ask = ask; self.said = said; self.wait = wait; self.now = now
    }

    /// Nothing was refused, no answer came: asked again, it goes on from where it stopped.
    static func unfinished(_ e: Error) -> Bool { ["lost", "slow"].contains((e as? ApiError)?.code) }

    /// The silicon, once its account is there.
    func account(_ handle: String, _ form: JSON) async throws -> JSON {
        try await until("make \(handle)", look: {
            do {
                let s = try await self.ask("GET", "/api/silicons/\(handle.enc)", nil, false)
                return s.so("stage") == "setup" && s.so("role") == "custodian" ? s : nil
            } catch let e as ApiError where e.status == 404 { return nil }
        }, ask: { try await self.ask("POST", "/api/silicons", form, true) })
    }

    /// The answer of its deploy. `was` is when it was deployed before, if it ever was.
    func deploy(_ handle: String, was: String?) async throws -> JSON {
        let base = "/api/silicons/\(handle.enc)"
        return try await until("deploy \(handle)", look: {
            let s = try await self.ask("GET", base, nil, false)
            return s.so("stage") == "deployed" && s.so("deployedAt") != was ? .of(["ok": true, "silicon": s]) : nil
        }, ask: { try await self.ask("POST", "\(base)/deploy", .object([:]), true) })
    }

    private func until(_ what: String, look: () async throws -> JSON?, ask: () async throws -> JSON) async throws -> JSON {
        let began = now()
        var silent: Double?                                      // since when nothing answers
        while true {
            do {
                if open.contains(what) {
                    let there = try await look()
                    silent = nil
                    said("")
                    if let there { open.remove(what); return there }
                }
                let answer = try await ask()
                open.remove(what)
                said("")
                return answer
            } catch let e as ApiError where Self.noAnswer(e) || e.code == "busy" {
                open.insert(what)
                let t = now()
                if e.code == "busy" { silent = nil; said("") } else { silent = silent ?? t; said(Self.trying) }
                if let since = silent, t - since >= Self.alone {
                    said("")
                    throw ApiError(status: 0, code: "lost", message: "Can’t reach Beetle right now.", hint: "Check your connection, then try again. It goes on from where it stopped.")
                }
                if t - began >= Self.most {
                    throw ApiError(status: 0, code: "slow", message: "This is taking longer than usual.", hint: "Try again in a while. It goes on from where it stopped.")
                }
                await wait(Self.every)
            }
        }
    }

    /// The line dropped, or something between here and Beetle gave up waiting for it (its own answers have words).
    private static func noAnswer(_ e: ApiError) -> Bool { e.offline || e.status >= 502 && e.code == "http_\(e.status)" }
}
