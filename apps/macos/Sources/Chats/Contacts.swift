import SwiftUI

/// The carbon's contacts, which Silicon DM keeps, the same in every client. Someone in them is called
/// what the carbon saved them as.
@MainActor
enum Contacts {
    /// Someone they just let in: whether to keep them.
    static func offer(_ who: Who) {
        guard !who.id.isBlank else { return }
        Toast.show("Add \(who.label) to your contacts?", label: "Add") {
            Task {
                do { let c = try await save(who.id, who.name.nilIfBlank); Toast.show("\(c?.name.nilIfBlank ?? who.label) is in your contacts.") } catch { Toast.show(error.saying) }
            }
        }
    }

    static func save(_ id: String, _ name: String?) async throws -> Who? {
        let j = try await Beetle.api.post("/api/contacts", .of(["id": id, "name": name]))
        await Beetle.repo.loadRail()
        return j.opt("contact", Who.init)
    }

    static func forget(_ id: String) async throws {
        _ = try await Beetle.api.request("DELETE", "/api/contacts/\(id.enc)")
        await Beetle.repo.loadRail()
    }
}

/// Whether someone is a contact, and changing that, beside a chat with them.
struct ContactPart: View {
    var who: Who
    @State private var saved: Who?
    @State private var known = false
    @State private var naming = false
    @State private var name = ""

    var body: some View {
        // (Not a Group: with nothing in it yet, one would never begin to read.)
        VStack(spacing: 0) {
            if known {
                if naming {
                    HStack(spacing: 8) {
                        Field($name, "Name in your contacts") { keep() }
                        Btn("Save", look: .accent) { keep() }.disabled(name.isBlank)
                    }
                } else if saved != nil {
                    Menu {
                        Button("Rename…") { name = saved?.name ?? who.name; naming = true }
                        Button("Remove from Contacts") { change { try await Contacts.forget(who.id); return nil } }
                    } label: { HStack(spacing: 6) { PhIcon(Ph.addressBook, size: 16, tint: Ui.secondary); Text("In your contacts").type(Txt.small) }.padding(.horizontal, 10).frame(height: 28) }
                        .menuStyle(.button).buttonStyle(RoundPress()).menuIndicator(.hidden).fixedSize()
                } else {
                    Btn("Add to contacts", look: .ghost, icon: Ph.addressBook) { change { try await Contacts.save(who.id, who.name.nilIfBlank) } }
                }
            }
        }
        .task {
            guard let j = try? await Beetle.api.get("/api/contacts"), j["available"].boolOrNil != false else { return }
            saved = j.list("items", Who.init).first { $0.id == who.id || ($0.uuid != nil && $0.uuid == who.uuid) }
            known = true
        }
    }

    private func keep() {
        let n = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !n.isEmpty else { return }
        naming = false
        change { try await Contacts.save(who.id, n) }
    }

    /// Shown once Silicon DM has it; what it was stays, with a word why, if it could not.
    private func change(_ work: @escaping () async throws -> Who?) {
        Task { do { saved = try await work() } catch { Toast.show(error.saying) } }
    }
}
