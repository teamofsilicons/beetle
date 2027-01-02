import SwiftUI

/// Who else talks to a silicon: its link, the people invited, and the ones who joined.
@MainActor
@Observable
final class SiliconShare {
    @ObservationIgnored private let api = Beetle.api
    struct Guest: Identifiable, Hashable {
        var who: Who
        var since: String?
        var id: String { who.id }
        init(_ j: JSON) { who = Who(id: j.s("id"), name: j.so("name") ?? j.s("id"), pfp: j.so("pfp"), kind: "carbon"); since = j.so("since") }
    }
    struct Invite: Identifiable, Hashable {
        var id = ""
        var to = ""
        init(_ j: JSON) { id = j.s("id"); to = j.s("to") }
    }

    private(set) var link: String?
    private(set) var guests: [Guest] = []
    /// Who was invited by name; the link that anyone can use is kept with them, and shown by itself.
    private(set) var invites: [Invite] = []
    private(set) var problem: String?
    private(set) var busy = false
    private let at: String

    init(_ handle: String) { at = "/api/silicons/\(handle.enc)/share" }

    private func took(_ j: JSON) {
        link = j.so("link") ?? link
        if j["guests"].arrayOrNil != nil { guests = j.list("guests", Guest.init) }
        if j["invites"].arrayOrNil != nil { invites = j["invites"].array.filter { $0.s("kind") != "link" }.map(Invite.init) }
        problem = nil
    }

    func load() async {
        do {
            took(try await api.get(at))
            if link == nil { took(try await api.post(at, .of(["action": "link"]))) }
            if link == nil { problem = "Beetle gave no link. Try again." }
        } catch { problem = error.saying }
    }

    @discardableResult
    private func ask(_ run: () async throws -> JSON) async -> JSON? {
        guard !busy else { return nil }
        busy = true
        defer { busy = false }
        do { let j = try await run(); took(j); return j } catch { Toast.show(error.saying); return nil }
    }

    func renew() async { if await ask({ try await api.post(at, .of(["action": "link", "renew": true])) }) != nil { Toast.show("Made a new link.") } }
    func remove(_ g: Guest) async { await ask { try await api.delete("\(at)/guests/\(g.id.enc)") } }
    func cancel(_ i: Invite) async { await ask { try await api.delete("\(at)/invites/\(i.id.enc)") } }

    /// By email, or by their Beetle id. True once Beetle has it; `write` opens a mail to them when Beetle can't send one.
    func invite(_ to: String, write: (URL) -> Void) async -> Bool {
        let mail = to.contains("@") && to.contains(".")
        guard let j = await ask({ try await api.post(at, .of(["action": "invite", mail ? "email" : "carbon": to])) }) else { return false }
        if j["already"].boolOrNil == true { Toast.show("They already have access.") }
        else if mail, j["sent"].boolOrNil != true, let m = j.so("mailto"), let u = URL(string: m) { write(u) }
        else { Toast.show("Invited.") }
        return true
    }
}

struct ShareSilicon: View {
    var handle: String
    var name: String
    @State private var m: SiliconShare
    @State private var to = ""
    @State private var renewing = false
    @State private var removing: SiliconShare.Guest?
    @Environment(\.openURL) private var openURL

    init(handle: String, name: String) { self.handle = handle; self.name = name; _m = State(initialValue: SiliconShare(handle)) }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Share \(name)").type(Txt.title)
            Text(verbatim: "Anyone with this link can talk to \(name). They get a chat of their own.").type(Txt.small)
            if let link = m.link {
                HStack(spacing: 8) {
                    Text(verbatim: link).type(Txt.mono).textSelection(.enabled).lineLimit(1).truncationMode(.middle)
                        .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 10).frame(height: Fit.press).background(Ui.muted, in: Shapes.control)
                    Btn("Copy", look: .accent, icon: Ph.copy) { Board.copy(link); Feel.tap(); Toast.show("Link copied") }
                    ShareLink(item: "Talk to \(name) on Beetle: \(link)") { PhIcon(Ph.shareNetwork, size: Fit.glyph + 1, tint: Ui.secondary).frame(width: Fit.press, height: Fit.press) }
                        .buttonStyle(RoundPress(background: Ui.muted)).tip("Share the link")
                }
                HStack(spacing: 8) {
                    Field($to, "Email or Beetle id", icon: Ph.userPlus, onSubmit: invite).asTyped()
                    Btn("Invite", look: .secondary, busy: m.busy, action: invite).disabled(to.isBlank)
                }
                if !m.guests.isEmpty || !m.invites.isEmpty { people }
                HStack {
                    Button("Make a new link…") { renewing = true }.buttonStyle(PlainPress()).font(Txt.small.font).foregroundStyle(Ui.secondary)
                    Spacer()
                }
            } else if let problem = m.problem {
                Text(verbatim: problem).type(Txt.small.color(Ui.danger))
                Btn("Try again", look: .secondary) { Task { await m.load() } }
            } else { Dots().frame(maxWidth: .infinity, minHeight: 60) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 20)
        .task { await m.load() }
        .alert("Make a new link?", isPresented: $renewing) {
            Button("Make a New Link") { Task { await m.renew() } }
            Button("Cancel", role: .cancel) {}
        } message: { Text("The old link stops working. People who already have access keep it.") }
        .alert("Remove \(removing?.who.label ?? "")?", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), presenting: removing) { g in
            Button("Remove", role: .destructive) { Task { await m.remove(g) } }
            Button("Cancel", role: .cancel) {}
        } message: { _ in Text("They will no longer see \(name) in Beetle.") }
    }

    private func invite() {
        let who = to.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !who.isEmpty else { return }
        Task { if await m.invite(who, write: { openURL($0) }) { to = "" } }
    }

    private var people: some View {
        ScrollView {
            VStack(spacing: 0) {
                ForEach(m.guests) { g in
                    HStack(spacing: 10) {
                        Avatar(g.who, size: 28)
                        Text(verbatim: g.who.label).type(Txt.label).lineLimit(1)
                        Spacer(minLength: 0)
                        IconBtn(Ph.x, "Remove \(g.who.label)", tint: Ui.textMuted, size: Fit.clear) { removing = g }
                    }
                    .frame(height: 40)
                }
                ForEach(m.invites) { i in
                    HStack(spacing: 10) {
                        PhIcon(Ph.envelopeSimple, size: 15, tint: Ui.textMuted).frame(width: 28, height: 28).background(Ui.muted, in: Shapes.avatar)
                        Text(verbatim: i.to).type(Txt.label).lineLimit(1)
                        Badge("Invited", tone: Ui.amber)
                        Spacer(minLength: 0)
                        IconBtn(Ph.x, "Cancel the invite", tint: Ui.textMuted, size: Fit.clear) { Task { await m.cancel(i) } }
                    }
                    .frame(height: 40)
                }
            }
        }
        .frame(maxHeight: 220).fixedSize(horizontal: false, vertical: true)
    }
}
