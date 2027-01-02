import SwiftUI
import Observation

/// The carbon's contacts on Silicon DM (GET /api/contacts), the same in every client.
@MainActor
@Observable
final class Contacts {
    private static let each = Each { Contacts() }
    static var shared: Contacts { each.now }
    @ObservationIgnored private let api = Beetle.api
    @ObservationIgnored private let repo = Beetle.repo

    private(set) var list: [Who] = []
    /// Read once at least: until then nobody is said not to be one.
    private(set) var read = false

    func saved(_ who: Who) -> Who? { Self.saved(who, in: list) }

    /// By the account itself where both sides know it, else by its id.
    nonisolated static func saved(_ who: Who, in list: [Who]) -> Who? {
        list.first { c in (c.uuid != nil && c.uuid == who.uuid) || (!c.id.isEmpty && c.id == who.id) }
    }

    func load() async {
        guard repo.features.contacts, let j = try? await api.get("/api/contacts"), j["available"].boolOrNil != false else { return }
        list = j.list("items", Who.init)
        read = true
    }

    /// Saved under `name` at once; put back with a word why if Silicon DM could not.
    func save(_ who: Who, as name: String) {
        let was = list
        var next = who
        next.name = name.trimmingCharacters(in: .whitespacesAndNewlines).nilIfBlank ?? who.label
        let known = saved(who) != nil
        withAnimation(.snappy(duration: 0.2)) { list = list.filter { $0.id != who.id } + [next] }
        Task {
            do {
                let got = try await api.post("/api/contacts", .of(["id": who.id, "name": next.name]))
                if let c = got.opt("contact", Who.init) { list = list.filter { $0.id != who.id } + [c] }
                if !known { Toast.show("\(next.name) is in your contacts.") }
                Mentions.shared.learn([next])
                await repo.loadRail()
            } catch {
                withAnimation(.snappy(duration: 0.2)) { list = was }
                Feel.warn()
                Toast.show(error.saying, again: { self.save(who, as: next.name) })
            }
        }
    }

    func forget(_ who: Who) {
        let was = list
        withAnimation(.snappy(duration: 0.2)) { list.removeAll { $0.id == who.id } }
        Task {
            do { try await api.request("DELETE", "/api/contacts/\(who.id.enc)", .of([:])); await repo.loadRail() } catch {
                withAnimation(.snappy(duration: 0.2)) { list = was }
                Feel.warn()
                Toast.show(error.saying, again: { self.forget(who) })
            }
        }
    }

    /// A request was accepted from someone who isn't one yet.
    func offer(_ who: Who) { Toast.show("Add \(who.label) to your contacts?", label: "Add") { self.save(who, as: who.name) } }

    func clear() { list = []; read = false }
}
