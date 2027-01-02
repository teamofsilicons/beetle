import SwiftUI

// Letting somebody in, in an organization. First whether it is for all of it or for one silicon; who may do only one of the two
// isn't asked. Then, for one silicon, its guests: who waits to be let in, a name or an email, its link, and who is in. For all of
// it the form is OrgInvites'. It is up over whatever is open, once in the app (`OrgShareHost`).

@MainActor
@Observable
final class OrgShare {
    static let shared = OrgShare()
    enum Up: Hashable {
        /// For all of it or for one silicon; `silicon`: it was asked from that one.
        case question(silicon: String?)
        case which
        case people(team: String?)
        case guests(String)
        /// Who may let nobody in: who can.
        case ask
    }
    private(set) var up: Up?
    func show(_ u: Up) { up = u }
    func close() { up = nil }

    static func lets(_ s: SiliconSpec) -> Bool { s.can.guests && s.finished && s.org != nil }
    private static var silicons: [SiliconSpec] { Beetle.repo.silicons.filter { $0.org?.id == Beetle.repo.me?.org?.id && lets($0) } }

    /// From anywhere but a silicon.
    func invite() { up = Self.silicons.isEmpty ? .people(team: nil) : .question(silicon: nil) }
    /// From a silicon. `false`: it isn't an organization's, and is shared as it always was.
    func from(_ handle: String?, guests: Bool = false) -> Bool {
        guard let me = Beetle.repo.me, me.org != nil, let s = handle.flatMap({ Beetle.repo.silicon($0) }), s.org != nil else { return false }
        up = Self.from(s, mayInvite: me.can.invite, guests: guests)
        return true
    }
    nonisolated static func from(_ s: SiliconSpec, mayInvite: Bool, guests: Bool) -> Up {
        let one = s.can.guests && s.finished && s.org != nil
        if !one && !mayInvite { return .ask }
        return guests && one || !mayInvite ? .guests(s.handle) : !one ? .people(team: nil) : .question(silicon: s.handle)
    }
    fileprivate func one() { let all = Self.silicons; up = all.count == 1 ? .guests(all[0].handle) : .which }
    fileprivate var choices: [SiliconSpec] { Self.silicons }
}

struct OrgShareHost: ViewModifier {
    private var share = OrgShare.shared
    func body(content: Content) -> some View {
        content.background { Color.clear.sheet(isPresented: Binding { share.up != nil } set: { if !$0 { share.close() } }) { OrgShareSheet() } }
    }
}

private struct OrgShareSheet: View {
    private var share = OrgShare.shared
    private var repo: Repo { Beetle.repo }
    var body: some View {
        Group {
            switch share.up {
            case .question(let handle): LetQuestion(silicon: handle.flatMap { repo.silicon($0) })
            case .which: ChoosingSheet(.silicons("Which silicon?", share.choices, done: "Next", one: true) { got in Task { if let h = got.first { share.show(.guests(h)) } } }) {}
            case .people(let team): InviteSheet(team: team) { OrgBook.now.heard() }
            case .guests(let handle): if let s = repo.silicon(handle) { GuestsSheet(s: s) }
            case .ask: AskSomebody()
            case nil: Color.clear
            }
        }
        .overlay { ToastHost(says: false) }
    }
}

// ---------- the question ----------

private struct LetQuestion: View {
    var silicon: SiliconSpec?
    var body: some View {
        PageSheet("Who should be let in?", done: "Cancel") {
            if let org = Beetle.repo.me?.org {
                let all = way("All of \(org.name)", "They become a member, with an account of \(org.name). They get every silicon that is for everyone, and can write to everyone they know in \(org.name).") { OrgMark(id: org.id, name: org.name, logo: org.logo, size: 44) } go: { OrgShare.shared.show(.people(team: nil)) }
                let guest = "from their own account. They see nothing else of \(org.name)."
                VStack(spacing: 10) {
                    if let s = silicon {
                        way("Only \(s.name)", "They talk to \(s.name) \(guest)") { Avatar(s.who, size: 44) } go: { OrgShare.shared.show(.guests(s.handle)) }
                        all
                    } else {
                        all
                        way("Only one silicon", "They talk to it \(guest)") { if let f = OrgShare.shared.choices.first { Avatar(f.who, size: 44) } } go: { OrgShare.shared.one() }
                    }
                }
                .padding(16)
            }
        }
    }
    private func way<F: View>(_ title: String, _ text: String, @ViewBuilder _ face: () -> F, go: @escaping () -> Void) -> some View {
        Button { Feel.tap(); go() } label: {
            HStack(alignment: .top, spacing: 14) {
                face()
                VStack(alignment: .leading, spacing: 3) { Text(verbatim: title).type(Txt.label); Text(verbatim: text).type(Txt.small).fixedSize(horizontal: false, vertical: true).multilineTextAlignment(.leading) }
                Spacer(minLength: 0)
                PhIcon(Ph.caretRight, size: 14, tint: Ui.faint).padding(.top, 14)
            }
            .padding(14).contentShape(Rectangle())
        }
        .buttonStyle(RowPress(radius: 14)).background(Ui.raised, in: Shapes.container).overlay { Shapes.container.strokeBorder(Ui.border) }
    }
}

private struct AskSomebody: View {
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        PageSheet("Let someone in") {
            VStack(alignment: .leading, spacing: 14) {
                Text(verbatim: "Ask an owner or admin of \(Beetle.repo.me?.org?.name ?? "your organization") to let someone in.").type(Txt.body.color(Ui.secondary)).fixedSize(horizontal: false, vertical: true)
                OrgLive([OrgPath.members]) { page in
                    let run = page.book.members.filter(\.runs)
                    Card { ForEach(run) { m in ListRow(m.label, detail: m.role.word, divider: m.id != run.last?.id, leading: { Avatar(m.who, size: Fit.face) }, trailing: { Btn("Message", look: .secondary) { dismiss(); Task { await GroupModel.write(to: m.who) } }.accessibilityLabel("Message \(m.label)") }) } }
                }
            }
            .padding(16)
        }
    }
}

// ---------- the guests of one silicon ----------

private struct GuestsSheet: View {
    var s: SiliconSpec
    @State private var q = ""
    @State private var found: [Who] = []
    /// Who is in the organization and can't use it yet: they come first, and are no guests.
    @State private var few: [OrgMember] = []
    @State private var said: (text: String, good: Bool)?
    /// Beetle couldn't send the email: the way to do it oneself.
    @State private var mailto: (mail: URL?, link: String?)?
    @State private var terms: LinkTerms?
    @State private var changing: OrgLink?
    @State private var out: OrgGuest?
    @State private var sure: Sure?
    @State private var busy = false
    private struct Invite: Identifiable { var id: String; var kind: String; var to: String; var link: OrgLink; init(_ j: JSON) { id = j.s("id"); kind = j.s("kind"); to = j.s("to"); link = OrgLink(j) } }

    private var at: String { OrgPath.share(s.handle) }
    private var org: String { Beetle.repo.me?.org?.name ?? "" }

    var body: some View {
        PageSheet("Let people in to \(s.name)") {
            VStack(alignment: .leading, spacing: 0) {
                Text(verbatim: "They talk to \(s.name) from their own account. They see nothing else of \(org).").type(Txt.body.color(Ui.secondary)).fixedSize(horizontal: false, vertical: true)
                OrgLive([at]) { page in
                    let asked = page(at).list("asked", OrgAsked.init), guests = page(at).list("guests", OrgGuest.init), invites = page(at).list("invites", Invite.init)
                    if !asked.isEmpty {
                        HeadLine("Waiting to be let in")
                        Card { ForEach(asked) { a in AskedRow(who: a.who, about: AccountWords.bare(a.who.id), note: a.note, last: a.id == asked.last?.id) { yes in await page.run { page.set(at, try await GuestLet.answer(s, a, yes)) } } } }
                    }
                    HeadLine("Invite someone")
                    find(page, guests)
                    HeadLine("Or send a link")
                    link(page, invites.first { $0.kind == "link" }?.link)
                    HeadLine("Guests")
                    let mail = invites.filter { $0.kind == "email" }
                    if guests.isEmpty && mail.isEmpty { Under("Nobody from outside \(org) talks to \(s.name).") } else {
                        Card {
                            ForEach(Array(guests.enumerated()), id: \.element.id) { i, g in
                                ListRow(g.who.label, detail: [AccountWords.bare(g.who.id), g.by.map { "let in by \($0)" }].compactMap { $0 }.joined(separator: " · "), divider: i < guests.count + mail.count - 1, leading: { Avatar(g.who, size: Fit.face) }, trailing: { Btn("Take out", look: .ghost) { out = g }.changes().accessibilityLabel("Take \(g.who.label) out") })
                            }
                            ForEach(Array(mail.enumerated()), id: \.element.id) { i, m in
                                ListRow(m.to, detail: "Invited", icon: Ph.envelopeSimple, divider: i < mail.count - 1, trailing: { ActBtn("Take back", look: .ghost, name: "Take back the invitation for \(m.to)") { await page.run { page.set(at, try await page.book.api.delete("\(at)/invites/\(m.id.enc)")) } } })
                            }
                        }
                    }
                    Color.clear.frame(height: 0)
                        .takeOut($out, from: s.name) { g in await page.run { try await GuestLet.out(s, g); await page.again() } }
                        .sheet(item: $changing) { l in LinkChange(link: l) { body in try await post(page, body.merging(.of(["action": "link"]))) } }
                }
            }
            .padding(16)
        }
        .sure($sure)
        .task { await outsiders() }
        .task(id: q) {
            let now = q.trimmingCharacters(in: .whitespaces)
            guard !now.isEmpty else { found = []; return }
            try? await Task.sleep(for: .milliseconds(220))
            guard !Task.isCancelled else { return }
            let got = await FindPeople.search(now)
            if !Task.isCancelled { found = got.filter { $0.kind != "silicon" } }
        }
    }

    private func outsiders() async {
        guard s.can.who, let all = try? await OrgBook.now.read(OrgPath.members), let who = try? await Beetle.api.get(OrgPath.who(s.handle)), who["all"].boolOrNil != false else { return }
        let can = Set(who["people"].array.map { $0.s("uuid") })
        few = all.list("members", OrgMember.init).filter { !can.contains($0.uuid) }
    }
    @discardableResult private func post(_ page: OrgPage, _ body: JSON) async throws -> JSON { let got = try await page.book.api.post(at, body); page.set(at, page(at).merging(got)); return got }

    // ---------- by name ----------

    @ViewBuilder private func find(_ page: OrgPage, _ guests: [OrgGuest]) -> some View {
        let w = q.trimmingCharacters(in: .whitespaces).lowercased(), own = few.filter { w.isEmpty || $0.label.lowercased().contains(w) || $0.accountId.contains(w) }, mail = InviteLine.isWho(w) && w.contains("@")
        let others = found.filter { f in !few.contains { $0.accountId == f.id } && !guests.contains { $0.who.id == f.id } }
        VStack(alignment: .leading, spacing: 8) {
            Field($q, "Name, id or email", icon: Ph.userPlus, onSubmit: { if mail { invite(page, mail: q) } else if let m = own.first, !w.isEmpty { use(m) } else if let f = others.first { invite(page, f) } }).asTyped().accessibilityLabel("Name, id or email")
            if !w.isEmpty || !own.isEmpty {
                let mine = Array(own.prefix(w.isEmpty ? 4 : 6)), rest = w.isEmpty ? [] : Array(others.prefix(6))
                if !mine.isEmpty {
                    Text(verbatim: "In \(org), and can’t use \(s.name) yet").type(Txt.small).padding(.horizontal, 4).padding(.top, 4)
                    Card { ForEach(mine) { m in ListRow(m.label, detail: AccountWords.bare(m.accountId), divider: m.id != mine.last?.id, action: { use(m) }, leading: { Avatar(m.who, size: Fit.face) }, trailing: { PhIcon(Ph.plus, size: 15, tint: Ui.accentStrong) }) } }
                }
                if mail { Card { ListRow("Invite \(q)", icon: Ph.envelopeSimple, divider: false, action: { invite(page, mail: q) }) } }
                else if !rest.isEmpty { Card { ForEach(rest) { f in ListRow(f.label, detail: AccountWords.bare(f.id), divider: f.id != rest.last?.id, action: { invite(page, f) }, leading: { Avatar(f, size: Fit.face) }, trailing: { PhIcon(Ph.plus, size: 15, tint: Ui.accentStrong) }) } } }
            }
            if let said { Text(verbatim: said.text).type(Txt.small.color(said.good ? Ui.success : Ui.danger)).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 4) }
            if let m = mailto {
                NoteBox("Beetle couldn’t send the email.") { HStack(spacing: 8) { if let u = m.mail { Link(destination: u) { Text("Send it from your mail app").type(Txt.label) } }; if let l = m.link { Btn("Copy their link", look: .secondary) { Linked.copy(l) } } } }
            }
        }
        .disabled(busy).changes()
    }

    private func went(_ text: String) { said = (text, true); q = "" }
    private func run(_ what: @escaping () async throws -> Void) {
        said = nil; mailto = nil; busy = true
        Task { do { try await what() } catch { said = (error.saying, false) }; busy = false }
    }
    private func invite(_ page: OrgPage, _ w: Who) {
        run {
            let r = try await post(page, .of(["action": "invite", "carbon": w.id]))
            went(r.b("already") ? "\(w.label) can already talk to \(s.name)." : r.b("messaged") ? "\(w.label) can talk to \(s.name) now. They got a message with the link." : "\(w.label) can talk to \(s.name) now.")
        }
    }
    private func invite(_ page: OrgPage, mail: String) {
        let to = mail.trimmingCharacters(in: .whitespaces)
        run {
            let r = try await post(page, .of(["action": "invite", "email": to]))
            if r.b("sent") { went("Invite sent to \(to).") } else { q = ""; mailto = (r.so("mailto").flatMap(URL.init), r.so("link")) }
        }
    }
    /// Somebody of the organization uses it from there, and not as a guest.
    private func use(_ m: OrgMember) {
        sure = Sure(title: "Let \(m.label) use \(s.name)?", text: "\(m.label) is in \(org), so they use it from there and not as a guest.", action: "Let them use \(s.name)") {
            run { _ = try await Beetle.api.put("\(OrgPath.member(m.uuid))/silicons/\(s.handle.enc)", .object([:])); few.removeAll { $0.uuid == m.uuid }; went("\(m.label) can use \(s.name) now.") }
        }
    }

    // ---------- its link ----------

    @ViewBuilder private func link(_ page: OrgPage, _ l: OrgLink?) -> some View {
        if let terms {
            LinkTermsView(terms: terms)
            HStack(spacing: 8) {
                Spacer(minLength: 0)
                Btn("Cancel", look: .secondary) { self.terms = nil }
                ActBtn("Make link", look: .primary) {
                    guard let body = terms.json(teams: false) else { Toast.show("Something is missing."); return }
                    await page.run { try await post(page, body.merging(.of(["action": "link", "renew": l != nil ? true : nil]))); self.terms = nil }
                }
                .disabled(!terms.ok())
            }
            .padding(.top, 10)
        } else if let l, l.state == .on || l.state == .byHand {
            LinkMade(url: l.url, text: l.says(gives: false), name: s.name, title: "Talk to \(s.name) on Beetle")
            AtWidth(spacing: 4) {
                Btn("Change", look: .ghost) { changing = l }
                Btn("Renew", look: .ghost) { sure = Sure(title: "Renew the link?", text: "It gets a new address, and ends 7 days from now. The address it has now stops working. Who is in stays in.", action: "Renew") { await page.run { try await post(page, .of(["action": "link", "renew": true, "ends_at": When.iso(Date().addingTimeInterval(7 * 86400))])) } } }
                ActBtn("Switch off", look: .ghost) { await page.run("The link is off.") { try await post(page, .of(["action": "link", "off": true])) } }
            }
            .changes().padding(.top, 8)
        } else {
            if let l { Text(l.state == .off ? "The link is switched off." : "The last link doesn’t work any more.").type(Txt.small).padding(.horizontal, 4).padding(.bottom, 8) }
            Btn(l == nil ? "Make a link" : "Make a new link", look: .secondary, icon: Ph.linkSimple) { terms = LinkTerms() }.changes()
        }
    }
}
