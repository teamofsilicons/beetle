import SwiftUI
import Observation

/// One group's page: who is in it and who is there now, its link and who asks to come in, the last pictures shared,
/// and every change made from it. Read anew while it is on screen whenever Beetle says the group changed.
@MainActor
@Observable
final class GroupModel {
    let cid: String
    var key: String { "c:\(cid)" }
    private(set) var info: ChatInfo?
    private(set) var link: GroupLink?
    /// Who has it open now, and what a silicon among them is doing ("" when it says nothing).
    private(set) var here: [String: String] = [:]
    private(set) var recent: [Attachment] = []
    /// Why it can't be read, and whether that is because they are not in it.
    private(set) var problem: String?
    private(set) var out = false
    /// What is being changed now: its button says so.
    private(set) var busy: String?
    /// They left it, or ended it.
    @ObservationIgnored var onLeft: () -> Void = {}
    /// The group as it is now, for whoever shows it beside this page.
    @ObservationIgnored var onInfo: (ChatInfo) -> Void = { _ in }

    private var at: String { "/api/chats/\(cid.enc)" }

    init(cid: String, info: ChatInfo? = nil) { self.cid = cid; self.info = info }

    // ---------- reading ----------

    /// For as long as the page is on screen.
    func follow() async {
        await load()
        await readRecent()
        await withTaskGroup(of: Void.self) { g in
            g.addTask { @MainActor [self] in
                for await ev in Beetle.repo.events() where ev.type == "conversation" && ev.so("cid") == cid {
                    // Several come at once when several people change.
                    try? await Task.sleep(nanoseconds: 150_000_000)
                    if Task.isCancelled { return }
                    await load()
                }
            }
            g.addTask { @MainActor [self] in
                while !Task.isCancelled {
                    await look()
                    try? await Task.sleep(nanoseconds: 30_000_000_000)
                }
            }
        }
    }

    func load() async {
        do {
            took(ChatInfo(try await Beetle.api.get(at)))
        } catch let e as ApiError {
            let gone = e.status == 403 || e.status == 404
            // What is on screen still holds when Beetle is only out of reach.
            if gone || info == nil { out = gone; problem = gone ? "You’re not in this group." : e.saying; if gone { info = nil } }
        } catch {}
    }

    private func took(_ next: ChatInfo) {
        guard !next.id.isEmpty else { return }
        problem = nil; out = false
        if info != next { withAnimation(.snappy(duration: 0.25)) { info = next } }
        onInfo(next)
        if next.more.may?.invite == true { Task { if let j = try? await Beetle.api.get("\(at)/link") { withAnimation(.snappy(duration: 0.25)) { link = GroupLink(j) } } } } else { link = nil }
    }

    private func look() async {
        guard info?.more.may != nil, let j = try? await Beetle.api.get("\(at)/here") else { return }
        let now = Dictionary(j["items"].array.map { ($0.s("id"), $0.so("doing") ?? "") }, uniquingKeysWith: { a, _ in a })
        if now != here { withAnimation(.snappy(duration: 0.25)) { here = now } }
    }

    private func readRecent() async {
        guard Beetle.repo.features.shared, let j = try? await Beetle.api.get(FindPaths.shared(chatPath(key), .all)) else { return }
        let all = j["items"].array.flatMap { $0.list("attachments", Attachment.init) }.map(Access.shared.shown)
        let pictures = all.filter { $0.kind == "image" && !$0.url.isEmpty && $0.sticker == nil }
        withAnimation(.snappy(duration: 0.25)) { recent = Array(pictures.prefix(6)) }
    }

    // ---------- changing ----------

    /// One change at a time; the page is then drawn from Beetle's answer.
    @discardableResult
    private func change(_ what: String, ok: String? = nil, _ run: () async throws -> JSON) async -> Bool {
        guard busy == nil else { return false }
        busy = what
        defer { busy = nil }
        do {
            let j = try await run()
            if j.b("left") { onLeft(); await Beetle.repo.loadRail(); return true }
            busy = nil                      // first: a row that comes with the answer would stay as busy as it was born
            took(ChatInfo(j))
            Feel.success()
            if let ok { Toast.show(ok) }
            Task { await Beetle.repo.loadRail() }
            return true
        } catch is CancellationError { return false } catch { Feel.warn(); Toast.show(error.saying); return false }
    }

    func rename(_ title: String) async -> Bool { await change("name") { try await Beetle.api.patch(at, .of(["title": title])) } }
    func describe(_ words: String) async -> Bool { await change("description") { try await Beetle.api.patch(at, .of(["description": words])) } }
    func rule(_ r: GroupRule, owners: Bool) async {
        await change(r.rawValue) { try await Beetle.api.patch(at, .of(["permissions": JSON.of([r.rawValue: owners ? "owners" : "everyone"])])) }
    }

    func add(_ w: Who) async -> Bool { await change(w.id) { try await Beetle.api.post("\(at)/members", .of(["id": w.id])) } }
    func takeOut(_ w: Who) async { await change(w.id) { try await Beetle.api.delete("\(at)/members/\(w.id.enc)") } }
    func owner(_ w: Who, _ on: Bool) async {
        await change(w.id, ok: on ? "\(w.label) is an owner now" : "\(w.label) is no longer an owner") {
            try await Beetle.api.request(on ? "PUT" : "DELETE", "\(at)/owners/\(w.id.enc)")
        }
    }

    /// `next`: who owns it from then on, when they are its only owner.
    func leave(next: String? = nil) async {
        await change("leave") {
            // A Beetle from before this takes a member out by their own id alone.
            info?.more.may == nil ? try await Beetle.api.delete("\(at)/members/me") : try await Beetle.api.post("\(at)/leave", .of(["owner": next]))
        }
    }
    func end() async { await change("end") { try await Beetle.api.delete(at) } }

    func picture(_ data: Data, mime: String) async -> Bool {
        await change("picture", ok: "Picture changed") { try await Beetle.api.upload("\(at)/picture", mime: mime, name: "picture", data: data, method: "PUT") }
    }
    func picture(seed: String) async -> Bool { await change("picture", ok: "Picture changed") { try await Beetle.api.post("\(at)/picture", .of(["seed": seed])) } }
    func noPicture() async -> Bool { await change("picture", ok: "Picture removed") { try await Beetle.api.delete("\(at)/picture") } }

    // ---------- its link ----------

    @discardableResult
    private func relink(_ what: String, ok: String? = nil, _ run: () async throws -> JSON) async -> JSON? {
        guard busy == nil else { return nil }
        busy = what
        defer { busy = nil }
        do {
            let j = try await run()
            busy = nil                      // first, as in `change`
            withAnimation(.snappy(duration: 0.25)) { link = GroupLink(j) }
            if let ok { Toast.show(ok) }
            return j
        } catch is CancellationError { return nil } catch { Feel.warn(); Toast.show(error.saying); return nil }
    }

    func makeLink() async { await relink("link") { try await Beetle.api.post("\(at)/link") } }
    func newLink() async { await relink("link", ok: "New link made") { try await Beetle.api.post("\(at)/link", .of(["renew": true])) } }
    func noLink() async { await relink("link", ok: "The link is off") { try await Beetle.api.delete("\(at)/link") } }
    func askFirst(_ on: Bool) async { await relink("ask") { try await Beetle.api.post("\(at)/link", .of(["ask": on])) } }

    /// The link on the clipboard, made first when the group has none yet.
    func copyLink() async {
        if link?.link == nil { await makeLink() }
        guard let l = link?.link else { return }
        Board.copy(l); Feel.tap(); Toast.show("Link copied")
    }

    func answer(_ a: GroupLink.Ask, _ yes: Bool) async {
        guard let j = await relink(a.id, { try await Beetle.api.post("\(at)/requests/\(a.id.enc)/\(yes ? "accept" : "decline")") }) else { return }
        if yes { Feel.success(); Toast.show(j.b("joined") ? "\(a.who.label) is in the group" : "\(a.who.label) is invited") }
        await load()
    }

    /// The chat with one of them: the one there is, or a new one.
    static func write(to w: Who) async {
        if let had = Beetle.repo.items.first(where: { !$0.isGroup && ($0.accountId == w.id || $0.who.id == w.id) }) { Beetle.nav.openChat(had.key); return }
        do {
            guard let cid = try await Beetle.api.post("/api/chats", .of(["members": [w.id]])).so("id") else { return }
            await Beetle.repo.loadRail()
            Beetle.nav.openChat("c:\(cid)")
        } catch { Feel.warn(); Toast.show(error.saying) }
    }
}
