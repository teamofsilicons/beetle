import SwiftUI
import Observation

/// The calls of one chat, as far back as its messages are shown. What is kept on this device (`ChatArchive`) shows at
/// once; Beetle is asked once the messages are there, and never waited for: Silicon Ring may be slow or away.
@MainActor
@Observable
final class ChatCalls {
    /// Oldest first.
    private(set) var list: [ChatCall] = []
    private let key: String
    private let base: String
    /// Beetle said which there are from this time on ("": all of them). Nil: not asked yet.
    @ObservationIgnored private var have: String?
    @ObservationIgnored private var want: String?
    /// The ones kept here are in `list` from this time on.
    @ObservationIgnored private var kept: String?
    @ObservationIgnored private var asking: Task<Void, Never>?
    /// The messages were read afresh: what is asked for now may be old.
    @ObservationIgnored private var turn = 0
    /// What the feed said while Beetle was asked: newer than its answer.
    @ObservationIgnored private var heard: [ChatCall] = []

    @ObservationIgnored private let owner: Owner?
    @ObservationIgnored private let api: Api
    @ObservationIgnored private let repo: Repo

    init(key: String, base: String, of repo: Repo) { self.key = key; self.base = base; self.repo = repo; owner = repo.owner; api = repo.api }

    /// The ones to show among messages that go back to `from`, with more of the chat before them or not.
    func shown(from: String?, whole: Bool) -> [ChatCall] {
        if whole { return list }
        guard let from else { return [] }
        return list.filter { $0.at >= from }
    }

    /// The messages shown go back to `from` ("": the chat begins there). `fresh`: they were read again, and a call may
    /// have gone unheard meanwhile. Without `ask` only what is kept here is looked up.
    func reach(_ from: String, fresh: Bool = false, ask: Bool = true) {
        recall(from)
        guard ask else { return }
        if fresh { turn += 1; have = nil; want = from } else { want = min(want ?? from, from) }
        if asking == nil { asking = Task { await read(); asking = nil } }
    }

    func stop() { asking?.cancel(); asking = nil }

    /// `call.log` of the feed: one was placed, goes on with others, or is over. (The device keeps it from there: `Repo`.)
    func told(_ j: JSON) {
        let c = ChatCall(j)
        guard !c.ringid.isEmpty, !c.at.isEmpty else { return }
        if asking != nil { heard.append(c) }
        show(CallLog.with([c], in: list))
    }

    private func show(_ next: [ChatCall]) { if next != list { list = next } }

    private func recall(_ from: String) {
        guard let owner, kept == nil || from < kept! else { return }
        kept = from
        Task {
            // (One that went on when it was last heard of is over by now, or Beetle says so itself.)
            let old = await ChatArchive.shared.calls(key, from: from, owner: owner).filter(\.over)
            guard SessionStore.shared.has(owner), !old.isEmpty else { return }
            let there = Set(list.map(\.ringid))
            show(CallLog.with(old.filter { c in !there.contains(c.ringid) && (have.map { c.at < $0 } ?? true) }, in: list))
        }
    }

    private func read() async {
        // What this Beetle can do may still be on its way when a chat is the first thing opened.
        for _ in 0..<50 where !repo.featuresKnown { try? await Task.sleep(for: .milliseconds(100)) }
        var wait = 0
        while !Task.isCancelled, repo.features.callLog, let owner, let from = want, have == nil || from < have! {
            let until = have, asked = turn
            heard = []
            do {
                let j = try await api.get("\(base)/calls?since=\(from.enc)" + (until.map { "&until=\($0.enc)" } ?? ""))
                guard !Task.isCancelled, SessionStore.shared.has(owner) else { return }
                let got = CallLog.with(heard, in: j.list("calls", ChatCall.init))
                show(CallLog.with(got, from: from, until: until, in: list))
                ChatWrites.send { [key] in await ChatArchive.shared.calls(key, are: got, from: from, until: until, owner: owner) }
                if asked == turn { have = from }
                wait = 0
            } catch {
                if Task.isCancelled || error is CancellationError { return }
                // Not this person's to read, or a Beetle without it: no later try would say otherwise.
                if let e = error as? ApiError, (400..<500).contains(e.status), e.status != 429 { return }
                wait = min(60, max(4, wait * 2))
                try? await Task.sleep(for: .seconds(wait))
            }
        }
    }
}

extension ChatModel {
    /// Nothing of the chat comes before the messages held.
    private var whole: Bool { topKnown && older == nil }
    /// The calls among the messages held.
    var callsShown: [ChatCall] { calls.list.isEmpty ? [] : calls.shown(from: entries.first?.at, whole: whole) }

    /// The messages held changed: the calls of the same time are looked for.
    func reachCalls(fresh: Bool = false, ask: Bool = true) {
        if whole { calls.reach("", fresh: fresh, ask: ask) } else if let from = entries.first?.at { calls.reach(from, fresh: fresh, ask: ask) }
    }
}
