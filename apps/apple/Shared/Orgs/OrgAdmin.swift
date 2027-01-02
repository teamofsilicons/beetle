import SwiftUI

// What an organization is run with: its profile, invitations and links, guests, who is signed in, its owners, and the way out.

// ---------- profile ----------

struct OrgProfile: View {
    @State private var name = ""
    @FocusState private var on: Bool

    var body: some View {
        if let me = Beetle.repo.me, me.org != nil {
            OrgLive([OrgPath.org]) { page in
                let org = page(OrgPath.org)["org"], id = org.s("org_id"), now = org.s("name"), logo = org.so("logo_url")?.nilIfBlank
                HStack(alignment: .center, spacing: 18) {
                    if me.can.settings {
                        LogoPicker(id: id, name: now, logo: logo, size: 72) { got, _ in await save(page, .of(["logo_id": got])) }.changes()
                        Named("Name") {
                            Field($name, "Name", onSubmit: { keep(page, now) }).focused($on).changes()
                                .onChange(of: on) { if !on { keep(page, now) } }
                        }
                    } else { OrgMark(id: id, name: now, logo: logo, size: 72); Text(verbatim: now).type(Txt.title); Spacer(minLength: 0) }
                }
                .padding(.top, 20).padding(.bottom, 14)
                .onChange(of: now, initial: true) { if !on { name = now } }
                if me.can.settings, logo != nil { ActBtn("Take the photo away", look: .ghost) { _ = await save(page, .object(["logo_id": .null])) }.padding(.bottom, 12) }
                Card {
                    ListRow("Organization id", detail: "It can’t be changed.", divider: org.so("made_at") != nil, trailing: {
                        Text(verbatim: id).type(Txt.mono).textSelection(.enabled)
                        IconBtn(Ph.copy, "Copy the id", tint: Ui.secondary, size: Fit.clear) { Board.copy(id); Feel.tap(); Toast.show("Copied") }
                    })
                    if let made = org.so("made_at") { ListRow("Made on", divider: false, trailing: { RowEnd(OrgWhen.day(made)) }) }
                }
                if !me.can.settings { Under("Owners and admins can change the name and the photo.") }
            }
        }
    }

    /// When the field is left, or with Return.
    private func keep(_ page: OrgPage, _ was: String) {
        let next = String(name.trimmingCharacters(in: .whitespaces).prefix(100))
        guard !next.isEmpty, next != was else { name = was; return }
        Task { if await !save(page, .of(["name": next])) { name = was } }
    }
    @discardableResult private func save(_ page: OrgPage, _ body: JSON) async -> Bool {
        await page.run("Saved.") { page.set(OrgPath.org, page(OrgPath.org).merging(try await page.book.api.patch(OrgPath.org, body))); await Beetle.repo.loadMe() }
    }
}

// ---------- invitations and links ----------

struct OrgInvitesPage: View {
    @State private var sure: Sure?
    @State private var over = false
    @State private var showing: OrgLink?
    @State private var changing: OrgLink?
    private static let ended = ["off": "Switched off", "ended": "Ended", "used_up": "Used by as many as it was for", "maker": "Off: who made it can’t invite any more"]

    var body: some View {
        if let me = Beetle.repo.me, let org = me.org {
            OrgLive([OrgPath.invites, OrgPath.teams]) { page in
                let j = page(OrgPath.invites), asked = j.list("asked", OrgAsked.init), sent = j.list("invites", OrgSent.init).filter { !["cancelled", "accepted"].contains($0.status) }, links = j.list("links", OrgLink.init)
                let live = links.filter { $0.state == .on || $0.state == .byHand }, old = links.filter { $0.state != .on && $0.state != .byHand }
                let teams = page.book.teams.filter { !$0.adminTeam && (me.can.allMembers || me.can.teamAdmin.contains($0.id)) }
                Btn("Invite people", icon: Ph.userPlus) { OrgShare.shared.invite() }.padding(.top, 16)
                if !asked.isEmpty {
                    HeadLine("Waiting to be let in")
                    Card { ForEach(asked) { a in
                        AskedRow(who: a.who, about: ["wants to be \(a.handle).\(org.id)", a.teams.isEmpty ? nil : a.teams.listed].compactMap { $0 }.joined(separator: " · "), note: a.note, last: a.id == asked.last?.id) { yes in
                            await page.run {
                                let got = try await page.book.api.post("/api/org/asked/\(a.id.enc)", .of(["answer": yes ? "yes" : "no"]))
                                Toast.show(!yes ? "\(a.who.label) wasn’t let in." : got.b("joined") ? "\(a.who.label) is in \(org.name)." : "\(a.who.label) isn’t signed in right now. An invitation waits for them.")
                                await page.again()
                            }
                        }
                    } }
                }
                HeadLine("Invitations")
                if sent.isEmpty { Under("Nobody is invited right now.") } else { Card { ForEach(sent) { i in invitation(i, page, org, last: i.id == sent.last?.id) } } }
                HeadLine("Links")
                if live.isEmpty { Under("No link lets anybody in right now.") } else { Card { ForEach(live) { l in link(l, page, me, org, last: l.id == live.last?.id) } } }
                ForEach(live.filter { $0.state == .byHand }) { l in Under("\(l.by ?? "Who made it") is signed out. People who open the link to \(gives(l, org)) have to be let in by hand.") }
                if !old.isEmpty {
                    Btn("\(OrgWords.count(old.count, "link")) that \(old.count == 1 ? "doesn’t" : "don’t") work any more", look: .ghost, icon: over ? Ph.caretDown : Ph.caretRight) { withAnimation(.snappy(duration: 0.2)) { over.toggle() } }.padding(.vertical, 8)
                    if over { Card { ForEach(old) { l in link(l, page, me, org, last: l.id == old.last?.id) } } }
                }
                Color.clear.frame(height: 0)
                    .sheet(item: $changing) { l in LinkChange(link: l, teams: teams, needsTeam: !me.can.allMembers, org: org.name) { body in _ = try await page.book.api.patch("\(OrgPath.links)/\(l.id.enc)", body); Toast.show("Saved."); await page.again() } }
            }
            .sure($sure)
            .beetleSheet(item: $showing) { l in
                VStack(alignment: .leading, spacing: 14) {
                    Text(verbatim: "The link to \(org.name)").type(Txt.title)
                    LinkMade(url: l.url, text: l.says(), name: org.name, title: "Join \(org.name) on Beetle")
                    HStack { Spacer(); Btn("Done") { showing = nil }.keyboardShortcut(.defaultAction) }
                }
                .padding(.horizontal, 20)
            }
        }
    }

    private func gives(_ l: OrgLink, _ org: MyOrg) -> String { l.teams.isEmpty ? org.name : "\(org.name), \(l.teams.map(\.name).listed)" }
    private func more(_ name: String, _ lines: @escaping @MainActor () -> [[MenuLine]]) -> some View {
        ChoiceMenu(name, lines) { PhIcon(Ph.dotsThree, size: Fit.glyph, tint: Ui.secondary).frame(width: Fit.press, height: Fit.press).contentShape(Rectangle()).aloneInMenu() }.changes()
    }

    private func invitation(_ i: OrgSent, _ page: OrgPage, _ org: MyOrg, last: Bool) -> some View {
        let waits = i.status == "pending", status = i.status == "expired" ? "It ended." : i.status == "declined" ? "They said no." : i.by.map { "by \($0)" }
        let to = AccountWords.bare(i.to)
        let again: () async -> Void = { await page.run("Sent to \(to) again.") { _ = try await page.book.api.post("\(OrgPath.invites)/\(i.id.enc)/again", .object([:])); await page.again() } }
        return ListRow(to, detail: ["\(i.handle).\(org.id)", i.teams.isEmpty ? nil : i.teams.listed, i.admin ? "as an admin" : nil, status, waits ? i.ends.map { "until \(OrgWhen.short($0))" } : nil].compactMap { $0 }.joined(separator: " · "), icon: Ph.envelopeSimple, divider: !last, trailing: {
            if !waits { ActBtn("Send again", name: "Send the invitation to \(to) again", run: again) }
            more("More about the invitation for \(to)") {
                [waits ? (i.url.map { u in [MenuLine("Copy link", icon: Ph.copy) { Linked.copy(u) }] } ?? []) + [MenuLine("Send again", icon: Ph.paperPlaneTilt) { Task { await again() } }] : [],
                 [MenuLine(waits ? "Take back" : "Take off the list", icon: Ph.x, danger: waits) { Task { await page.run("The invitation for \(to) is taken back.") { _ = try await page.book.api.delete("\(OrgPath.invites)/\(i.id.enc)"); await page.again() } } }]].filter { !$0.isEmpty }
            }
        })
    }

    private func link(_ l: OrgLink, _ page: OrgPage, _ me: Me, _ org: MyOrg, last: Bool) -> some View {
        let on = l.state == .on || l.state == .byHand, may = l.byUuid == me.account?.uuid || me.can.settings, by = l.by.map { "by \($0)" }
        let renew = { sure = Sure(title: "Renew the link?", text: "It gets a new address, and ends 7 days from now. The address it has now stops working.", action: "Renew") {
            await page.run { let got = OrgLink(try await page.book.api.patch("\(OrgPath.links)/\(l.id.enc)", .of(["renew": true]))); await page.again(); showing = got }
        } }
        return ListRow(gives(l, org), detail: [on ? l.says(gives: false) : Self.ended[l.why ?? ""] ?? "Over", by].compactMap { $0 }.joined(separator: " · "), icon: Ph.linkSimple, divider: !last, trailing: {
            if on { Btn("Copy", look: .secondary) { Linked.copy(l.url) }.accessibilityLabel("Copy the link to \(gives(l, org))") } else if may { Btn("Renew", look: .secondary, action: renew).changes() }
            if on {
                more("More about the link to \(gives(l, org))") {
                    [[MenuLine("Show with QR code", icon: Ph.qrCode) { showing = l }] + (may ? [MenuLine("Change", icon: Ph.pencilSimple) { changing = l }, MenuLine("Renew", icon: Ph.arrowsClockwise, run: renew)] : []),
                     may ? [MenuLine("Switch off", icon: Ph.prohibit, danger: true) { Task { await page.run("The link is off.") { _ = try await page.book.api.patch("\(OrgPath.links)/\(l.id.enc)", .of(["off": true])); await page.again() } } }] : []].filter { !$0.isEmpty }
                }
            }
        })
    }
}

/// What a link gives and how long, changed.
struct LinkChange: View {
    var teams: [OrgTeam]?
    var needsTeam = false
    var org = ""
    var save: (JSON) async throws -> Void
    @State private var terms: LinkTerms
    @State private var busy = false
    @Environment(\.dismiss) private var dismiss
    init(link: OrgLink, teams: [OrgTeam]? = nil, needsTeam: Bool = false, org: String = "", save: @escaping (JSON) async throws -> Void) { self.teams = teams; self.needsTeam = needsTeam; self.org = org; self.save = save; _terms = State(initialValue: LinkTerms(of: link)) }

    var body: some View {
        PageSheet("Change the link", done: "Save", ready: terms.ok(team: needsTeam), busy: busy, onDone: {
            guard let body = terms.json(teams: teams != nil) else { return }
            busy = true
            Task { do { try await save(body); dismiss() } catch { Toast.show(error.saying) }; busy = false }
        }) { LinkTermsView(terms: terms, teams: teams, needsTeam: needsTeam, org: org).padding(16) }
    }
}

// ---------- guests ----------

struct OrgGuests: View {
    @State private var out: OrgGuest?

    var body: some View {
        if let org = Beetle.repo.me?.org {
            OrgLive([OrgPath.guests, OrgPath.org]) { page in
                let all = page(OrgPath.guests).list("guests", OrgGuest.init), who = page(OrgPath.org)["settings"].so("guests") ?? "admins"
                Card {
                    ListRow("Who can let guests in", detail: "A guest talks to one silicon from their own account. They aren’t in \(org.name), and see only its name and that silicon.", divider: false)
                    HStack {
                        Pick("Who can let guests in", [("admins", "Owners and admins"), ("managers", "Who looks after it"), ("everyone", "Everyone who can use it")], Binding { who } set: { to in
                            let was = page(OrgPath.org)
                            Task { await page.trying(OrgPath.org, was.setting("settings", "guests", .string(to))) { was.setting("settings", try await page.book.api.patch(OrgPath.settings, .of(["guests": to]))["settings"]) } }
                        }).changes()
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 14).padding(.bottom, 14)
                }
                .padding(.top, 16)
                let silicons = all.compactMap(\.silicon).reduce(into: [SiliconSpec]()) { a, s in if !a.contains(where: { $0.handle == s.handle }) { a.append(s) } }
                if all.isEmpty { HeadLine("Guests"); Under("Nobody from outside \(org.name) talks to its silicons. You let somebody in from the silicon itself, under “Who can use it”.") }
                ForEach(silicons, id: \.handle) { s in
                    let its = all.filter { $0.silicon?.handle == s.handle }
                    HeadLine(s.title)
                    Card { ForEach(its) { g in
                        ListRow(g.who.label, detail: [AccountWords.bare(g.who.id), g.by.map { "let in by \($0)" }, g.since.map(OrgWhen.short)].compactMap { $0 }.joined(separator: " · "), divider: g.id != its.last?.id, leading: { Avatar(g.who, size: Fit.face) }, trailing: { Btn("Take out", look: .ghost) { out = g }.changes().accessibilityLabel("Take \(g.who.label) out") })
                    } }
                }
                Color.clear.frame(height: 0).takeOut($out, from: "it") { g in await page.run { if let s = g.silicon { try await GuestLet.out(s, g) }; await page.again() } }
            }
        }
    }
}
extension SiliconSpec { /** Its name as an organization's pages say it. */ var title: String { raw.so("name")?.nilIfBlank ?? name } }

// ---------- security ----------

struct OrgSecurity: View {
    @State private var sure: Sure?
    private struct One: Identifiable { var who: Who; var uuid: String; var role: OrgRole; var may: Bool; var items: [OrgSignIn]; var id: String { uuid }
        init(_ j: JSON) { uuid = j.s("uuid"); who = Who(id: j.s("id"), name: j.s("name"), pfp: j.so("pfp"), kind: "carbon", uuid: j.so("uuid")); role = OrgRole(rawValue: j.s("role")) ?? .member; may = j.b("may_sign_out"); items = j.list("items", OrgSignIn.init) } }

    var body: some View {
        if let me = Beetle.repo.me, let org = me.org {
            OrgLive([OrgPath.signIns, OrgPath.org]) { page in
                let people = page(OrgPath.signIns).list("people", One.init)
                Text(verbatim: "Where people are signed in to Beetle as somebody from \(org.name).").type(Txt.small).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 4).padding(.top, 20)
                LazyVStack(alignment: .leading, spacing: 0) {
                    ForEach(people) { p in
                        let mine = p.uuid == me.account?.uuid
                        HStack(spacing: 10) {
                            Button { Beetle.nav.org(OrgRoute(.members, p.uuid)) } label: { HStack(spacing: 8) { Avatar(p.who, size: 24); Text(verbatim: p.who.label).type(Txt.label).lineLimit(1); if p.role != .member { Text(p.role.word).type(Txt.small) } }.contentShape(Rectangle()) }.buttonStyle(PlainPress())
                            Spacer(minLength: 0)
                            if p.may, p.items.count > 1, !mine { Btn("Sign out everywhere", look: .ghost) { sure = SignThemOut.all(page, p.uuid, p.who.label, org.name) }.changes().accessibilityLabel("Sign \(p.who.label) out everywhere") }
                        }
                        .frame(minHeight: Fit.press).padding(.leading, 4).padding(.top, 16).padding(.bottom, 4)
                        Card { ForEach(p.items) { i in SignInRow(item: i, last: i.id == p.items.last?.id, end: p.may ? { await SignThemOut.one(page, p.uuid, mine ? nil : p.who.label, i) } : nil, name: mine ? "yourself" : p.who.label) } }
                    }
                }
                if me.can.owners, people.count > 1 {
                    Card { ListRow("Sign everyone out…", icon: Ph.signOut, danger: true, chevron: true, divider: false, action: {
                        sure = Sure(title: "Sign everyone out of \(org.name)?", text: "Everybody but you has to sign in again. What they wrote but didn’t send may be lost.", action: "Sign everyone out", danger: true) { await page.run("Everybody else is signed out.") { _ = try await page.book.api.delete(OrgPath.signIns); await page.again() } }
                    }) }.changes().padding(.top, 24)
                }
                if let at = page(OrgPath.org).so("apps_url").flatMap(URL.init) {
                    HeadLine("Apps")
                    Link(destination: at) { Card { ListRow("Which apps people may use", detail: "Opens Silicon Organizations.", icon: Ph.squaresFour, divider: false, trailing: { PhIcon(Ph.arrowSquareOut, size: 16, tint: Ui.faint) }) }.contentShape(Rectangle()) }.buttonStyle(.plain)
                } else { Under("Which apps people may use is set at Silicon Organizations.") }
            }
            .sure($sure)
            CountedTeam()
        }
    }
}

// ---------- ownership ----------

struct OrgOwners: View {
    @State private var sure: Sure?
    @State private var choosing: Choosing?
    @State private var voting: OrgMember?

    struct Offer: Identifiable { var id: String; var to: OrgMember; var by: OrgMember; var at: String?; var mine: Bool; init(_ j: JSON) { id = j.s("id"); to = OrgMember(j["to"]); by = OrgMember(j["by"]); at = j.so("at"); mine = j.b("mine") } }
    struct Vote: Identifiable { var id: String; var about: OrgMember; var by: OrgMember; var yes: [String]; var no: [String]; var needed: Int; var of: Int; var also: Bool; var ends: String?; var mine: Bool
        init(_ j: JSON) { id = j.s("id"); about = OrgMember(j["about"]); by = OrgMember(j["by"]); yes = j.strings("yes"); no = j.strings("no"); needed = j.i("needed"); of = j.i("of"); also = j.b("also_remove"); ends = j.so("ends_at"); mine = j.b("mine") } }

    @discardableResult private func does(_ page: OrgPage, _ said: String, _ body: JSON) async -> Bool { await page.run(said) { page.set(OrgPath.owners, try await page.book.api.post(OrgPath.owners, body)) } }

    var body: some View {
        if let me = Beetle.repo.me, let org = me.org {
            OrgLive([OrgPath.owners] + (me.can.owners ? [OrgPath.members] : [])) { page in
                let j = page(OrgPath.owners), owners = j.list("owners", OrgMember.init), offers = j.list("offers", Offer.init), votes = j.list("votes", Vote.init), mine = me.account?.uuid ?? ""
                VStack(spacing: 10) {
                    ForEach(offers.filter(\.mine)) { o in
                        NoteBox(Text(verbatim: "\(o.by.label) offers you ownership of \(org.name). ").fontWeight(.semibold) + Text(verbatim: "An owner can do everything in \(org.name), and can’t be taken out without a vote of the owners.")) {
                            HStack(spacing: 8) {
                                ActBtn("Decline") { if await does(page, "You said no.", .of(["do": "decline", "id": o.id])), !me.can.owners { Beetle.nav.orgBack(to: OrgRoute(.overview)) } }
                                ActBtn("Become an owner", look: .primary) { await does(page, "You’re an owner of \(org.name) now.", .of(["do": "accept", "id": o.id])); await Beetle.repo.loadMe() }
                            }
                        }
                    }
                    ForEach(votes) { v in vote(v, page, org, mine) }
                }
                .padding(.top, offers.contains(where: \.mine) || !votes.isEmpty ? 16 : 0)
                if me.can.owners {
                    HeadLine(OrgWords.count(owners.count, "owner")) { Btn("Offer ownership", look: .secondary, icon: Ph.plus) { offer(page, org, offers) }.changes() }
                    Card { ForEach(owners) { o in
                        ListRow(o.label + (o.uuid == mine ? " (you)" : ""), detail: AccountWords.bare(o.accountId), divider: o.id != owners.last?.id, leading: { Avatar(o.who, size: Fit.face) }, trailing: {
                            if o.uuid == mine {
                                if owners.count > 1 { Btn("Step down", look: .secondary) {
                                    sure = Sure(title: "Step down as an owner of \(org.name)?", text: "You stay in it. Only another owner can make you an owner again.", action: "Step down", danger: true) { if await does(page, "You’re not an owner of \(org.name) any more.", .of(["do": "step_down"])) { await Beetle.repo.loadMe(); Beetle.nav.orgBack(to: OrgRoute(.overview)) } }
                                }.changes() }
                            } else if votes.contains(where: { $0.about.uuid == o.uuid }) { RowEnd("A vote is on") } else { Btn("Ask to remove", look: .secondary) { voting = o }.changes().accessibilityLabel("Ask to remove \(o.label)") }
                        })
                    } }
                    let theirs = offers.filter { !$0.mine }
                    if !theirs.isEmpty {
                        HeadLine("Offered")
                        Card { ForEach(theirs) { o in ListRow(o.to.label, detail: "\(o.by.label) asked \(OrgWhen.short(o.at)). Nothing changes until they say yes.", divider: o.id != theirs.last?.id, leading: { Avatar(o.to.who, size: Fit.face) }) } }
                    }
                    Under(owners.count == 1 ? "\(org.name) always needs an owner. With a second one, nobody is stuck when you’re away." : "An owner is taken out only by a vote: three out of four of the others have to say yes.")
                } else if !offers.contains(where: \.mine) { Under("Nothing waits for you here any more.") }
                Color.clear.frame(height: 0).beetleSheet(item: $voting) { o in AskToRemove(who: o, org: org.name, others: owners.filter { $0.uuid != mine }.count, cancel: { voting = nil }) { also in
                    await page.run {
                        let got = try await page.book.api.post(OrgPath.owners, .of(["do": "vote", "person": o.uuid, "also_remove": also]))
                        page.set(OrgPath.owners, got); voting = nil
                        Toast.show(got.list("votes", Vote.init).contains { $0.about.uuid == o.uuid } ? "The owners were asked." : "\(o.label) isn’t an owner any more.")
                    }
                } }
            }
            .sure($sure).choosing($choosing)
        }
    }

    private func offer(_ page: OrgPage, _ org: MyOrg, _ offers: [Offer]) {
        let people = page.book.members.filter { m in m.role != .owner && !offers.contains { $0.to.uuid == m.uuid } }
        choosing = .who("Who else should own \(org.name)?", text: "They can do everything you can, and can’t be taken out without a vote. Nothing changes until they say yes in Beetle.", teams: nil, people: people, done: "Offer ownership", one: true) { got in
            guard let who = people.first(where: { $0.uuid == got.people.first }) else { return }
            Task { await does(page, "\(who.label) was asked.", .of(["do": "offer", "person": who.uuid])) }
        }
    }

    private func vote(_ v: Vote, _ page: OrgPage, _ org: MyOrg, _ mine: String) -> some View {
        let me = v.about.uuid == mine, said = v.yes.contains(mine) ? "yes" : v.no.contains(mine) ? "no" : nil, ends = OrgWhen.long(When.parse(v.ends))
        let text = me ? "\(v.by.label) asked the owners to end your ownership of \(org.name). They vote until \(ends). Until then nothing changes."
            : "\(v.mine ? "You" : v.by.label) asked to remove \(v.about.label) as an owner\(v.also ? ", and from \(org.name)" : ""). \(v.yes.count) of \(v.of) said yes, \(v.needed) have to. It ends on \(ends).\(said != nil && !v.mine ? " You said \(said!)." : "")"
        return NoteBox(Text(verbatim: me ? "A vote about your ownership. " : "A vote about \(v.about.label). ").fontWeight(.semibold) + Text(verbatim: text)) {
            HStack(spacing: 8) {
                if !me, said == nil {
                    ActBtn("No") { await does(page, "You said no.", .of(["do": "no", "id": v.id])) }
                    ActBtn("Yes, remove") { await does(page, "You said yes.", .of(["do": "yes", "id": v.id])) }
                }
                if v.mine { ActBtn("Stop the vote") { await does(page, "The vote is over. Nothing changed.", .of(["do": "cancel", "id": v.id])) } }
            }
        }
    }
}

private struct AskToRemove: View {
    var who: OrgMember
    var org: String
    var others: Int
    var cancel: () -> Void
    var run: (Bool) async -> Void
    @State private var also = false
    @State private var busy = false
    var body: some View {
        // With two owners there is nobody else to ask: the one yes is enough.
        let alone = others == 1, needed = Int((Double(others) * 0.75).rounded(.up))
        VStack(alignment: .leading, spacing: 14) {
            Text(verbatim: alone ? "Remove \(who.label) as an owner?" : "Ask the owners to remove \(who.label) as an owner?").type(Txt.title).fixedSize(horizontal: false, vertical: true)
            Text(verbatim: alone ? "You’re the only other owner, so your yes is enough. \(who.label) stops being an owner at once." : "They vote until \(OrgWhen.long(Date().addingTimeInterval(7 * 86400))), and \(needed) of \(others) have to say yes, you among them. Nothing changes before that.").type(Txt.body.color(Ui.secondary)).fixedSize(horizontal: false, vertical: true)
            Card { ListRow("Remove \(who.label) from \(org) as well", divider: false, trailing: { Toggler("Remove \(who.label) from \(org) as well", on: $also) }) }
            HStack(spacing: 8) { Spacer(minLength: 0); Btn("Cancel", look: .secondary, action: cancel); Btn(alone ? "Remove as an owner" : "Ask them", look: .danger, busy: busy) { busy = true; Task { await run(also); busy = false } } }
        }
        .padding(.horizontal, 20)
    }
}

// ---------- leaving ----------

struct OrgLeave: View {
    @State private var typed = ""

    var body: some View {
        if let me = Beetle.repo.me, let org = me.org, let id = me.account?.id {
            let mine = AccountWords.bare(id), what = OrgId.bare(typed.trimmingCharacters(in: .whitespaces).lowercased())
            OrgLive([OrgPath.org] + (me.can.owners ? [OrgPath.owners] : [])) { page in
                VStack(alignment: .leading, spacing: 16) {
                    if me.can.owners, page(OrgPath.owners)["owners"].array.count == 1 {
                        Text(verbatim: "\(org.name) needs an owner").type(Txt.title)
                        Text("Hand it on first, then you can leave.").type(Txt.body.color(Ui.secondary))
                        Btn("Offer ownership") { Beetle.nav.org(OrgRoute(.owners)) }
                    } else {
                        Text(verbatim: "Leave \(org.name)?").type(Txt.title)
                        Text(verbatim: "You lose \(org.name)’s chats and silicons, and the silicons you made stay with \(org.name). \(mine) can’t come back: if you join again, you get a new id. Your individual account stays as it is.").type(Txt.body.color(Ui.secondary)).fixedSize(horizontal: false, vertical: true)
                        Named("Type \(mine) to leave") { TailField($typed, hint: mine) }.frame(maxWidth: 420)
                        HStack(spacing: 8) {
                            Btn("Stay", look: .secondary) { Beetle.nav.orgBack(to: OrgRoute(.overview)) }
                            ActBtn("Leave \(org.name)", look: .danger) {
                                guard let who = Accounts.shared.now else { return }
                                do { try await Accounts.shared.leaveOrg(who, typed: what); Toast.show("You’ve left \(org.name).") } catch { Toast.show(error.saying) }
                            }
                            .disabled(what != mine && what != String(mine.split(separator: ".").first ?? ""))
                        }
                    }
                }
                .padding(.top, 20)
            }
        }
    }
}
