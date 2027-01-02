import SwiftUI

// Who something in an organization is for: teams and people together, in one choice. The same for who can use a silicon, who may see
// the Home and who is in a team. And the part "Who can use it" of a silicon's settings, with the same question where one is made
// (docs/organizations.md, 4.14).

/// Teams and people that were chosen.
struct Chosen: Hashable {
    var teams: [String] = []
    var people: [String] = []
    var isEmpty: Bool { teams.isEmpty && people.isEmpty }
}

/// Something out of a list, over the page. What it is made of, and what becomes of the answer.
struct Choosing: Identifiable {
    enum Face { case team, who(Who) }
    struct Row: Identifiable { var id: String; var face: Face; var name: String; var about = ""; /** Why it is in it whatever is chosen. */ var fixed = ""; var words = "" }
    struct Part: Identifiable { var id: String; var title: String; var rows: [Row] }
    let id = UUID()
    var title: String
    var text = ""
    var find = "Find"
    var none = "Nothing by that name."
    var parts: [Part]
    /// By the part's id.
    var chosen: [String: Set<String>]
    var done = "Done"
    var least = 0
    /// A single thing is chosen.
    var one = false
    var use: ([String: [String]]) -> Void

    /// Teams and people. `always`: why somebody is in it whatever is chosen. `teams: nil` leaves them out.
    @MainActor static func who(_ title: String, text: String = "", teams: [OrgTeam]?, people: [OrgMember], chosen: Chosen = Chosen(), always: @escaping (OrgMember) -> String = { _ in "" }, done: String = "Done", least: Int = 0, one: Bool = false, use: @escaping (Chosen) -> Void) -> Choosing {
        let t = (teams ?? []).filter { !$0.adminTeam }.map { Row(id: $0.id, face: .team, name: $0.name, about: OrgWords.count($0.members.count, "person", "people")) }
        let p = people.map { m in Row(id: m.uuid, face: .who(m.who), name: m.label, about: always(m).nilIfBlank ?? m.teams.map(\.name).joined(separator: ", "), fixed: always(m), words: "\(m.handle) \(m.teams.map(\.name).joined(separator: " "))") }
            .sorted { ($0.fixed.isEmpty ? 1 : 0, $0.name.lowercased()) < ($1.fixed.isEmpty ? 1 : 0, $1.name.lowercased()) }
        return Choosing(title: title, text: text, find: t.isEmpty ? "Find a person" : p.isEmpty ? "Find a team" : "Find a team or person", none: p.isEmpty ? "No team by that name." : "Nobody by that name.",
                        parts: [Part(id: "teams", title: p.isEmpty ? "" : "Teams", rows: t), Part(id: "people", title: t.isEmpty ? "" : "People", rows: p)].filter { !$0.rows.isEmpty },
                        chosen: ["teams": Set(chosen.teams), "people": Set(chosen.people)], done: done, least: least, one: one) { use(Chosen(teams: $0["teams"] ?? [], people: $0["people"] ?? [])) }
    }
    /// Silicons, by their handles.
    @MainActor static func silicons(_ title: String, _ all: [SiliconSpec], chosen: [String] = [], fixed: @escaping (SiliconSpec) -> String = { _ in "" }, done: String = "Done", least: Int = 0, one: Bool = false, use: @escaping ([String]) -> Void) -> Choosing {
        Choosing(title: title, find: "Find a silicon", none: "No silicon by that name.", parts: [Part(id: "silicons", title: "", rows: all.map { Row(id: $0.handle, face: .who($0.who), name: $0.name, about: fixed($0).nilIfBlank ?? $0.description ?? "", fixed: fixed($0), words: $0.handle) })],
                 chosen: ["silicons": Set(chosen)], done: done, least: least, one: one) { use($0["silicons"] ?? []) }
    }
    var many: Bool { parts.reduce(0) { $0 + $1.rows.count } > 7 }
}

struct ChoosingSheet: View {
    var what: Choosing
    var close: () -> Void
    @State private var chosen: [String: Set<String>]
    @State private var q = ""
    init(_ what: Choosing, close: @escaping () -> Void) { self.what = what; self.close = close; _chosen = State(initialValue: what.chosen) }

    private var shown: [Choosing.Part] {
        let q = q.trimmingCharacters(in: .whitespaces).lowercased()
        guard !q.isEmpty else { return what.parts }
        return what.parts.map { p in var p = p; p.rows = p.rows.filter { "\($0.name) \($0.words)".lowercased().contains(q) }; return p }.filter { !$0.rows.isEmpty }
    }
    private var count: Int { chosen.values.reduce(0) { $0 + $1.count } }

    var body: some View {
        PageSheet(what.title, done: what.done, ready: count >= (what.one ? 1 : what.least), onDone: { what.use(chosen.mapValues { $0.sorted() }); close() }) {
            LazyVStack(alignment: .leading, spacing: 0) {
                if !what.text.isEmpty { Text(verbatim: what.text).type(Txt.body.color(Ui.secondary)).fixedSize(horizontal: false, vertical: true).padding(.bottom, 12) }
                if what.many { Field($q, what.find, icon: Ph.magnifyingGlass, onSubmit: first).asTyped().accessibilityLabel(what.find).padding(.bottom, 8) }
                ForEach(shown) { part in
                    if !part.title.isEmpty { Text(verbatim: part.title).type(Txt.small).padding(.top, 12).padding(.bottom, 4).accessibilityAddTraits(.isHeader) }
                    ForEach(part.rows) { r in row(r, in: part.id) }
                }
                if shown.isEmpty { Text(verbatim: what.none).type(Txt.small).frame(maxWidth: .infinity).padding(.vertical, 28) }
            }
            .padding(.horizontal, 16).padding(.vertical, 14)
        }
    }

    private func press(_ id: String, in part: String) {
        Feel.tick()
        let was = chosen[part]?.contains(id) == true
        if what.one { chosen = chosen.mapValues { _ in [] } }
        if was, !what.one { chosen[part]?.remove(id) } else { chosen[part, default: []].insert(id) }
    }
    /// Return in the search takes the first that is found.
    private func first() { if !q.isBlank, let p = shown.first, let r = p.rows.first(where: { $0.fixed.isEmpty }) { press(r.id, in: p.id); q = "" } }

    private func row(_ r: Choosing.Row, in part: String) -> some View {
        let on = !r.fixed.isEmpty || chosen[part]?.contains(r.id) == true
        return Button { press(r.id, in: part) } label: {
            HStack(spacing: 12) {
                switch r.face { case .team: TeamFace(); case .who(let w): Avatar(w, size: Fit.face) }
                VStack(alignment: .leading, spacing: 0) {
                    Text(verbatim: r.name).type(Txt.body).lineLimit(1)
                    if !r.about.isEmpty { Text(verbatim: r.about).type(Txt.small).lineLimit(1) }
                }
                Spacer(minLength: 8)
                ZStack { Circle().strokeBorder(on ? .clear : Ui.borderStrong, lineWidth: 1.5); if on { Circle().fill(r.fixed.isEmpty ? Ui.accentFill : Ui.faint); PhIcon(Ph.check, size: 12, tint: .white) } }.frame(width: 21, height: 21)
            }
            .padding(.horizontal, 8).padding(.vertical, 6).frame(minHeight: Fit.control).contentShape(Rectangle())
        }
        .buttonStyle(RowPress(radius: 10)).disabled(!r.fixed.isEmpty).accessibilityAddTraits(on ? .isSelected : [])
    }
}

extension View {
    /// Something to choose, over this page.
    func choosing(_ what: Binding<Choosing?>) -> some View { sheet(item: what) { c in ChoosingSheet(c) { what.wrappedValue = nil } } }
}

struct TeamFace: View {
    var size: CGFloat = Fit.face
    var body: some View { PhIcon(Ph.usersThree, size: size * 0.55, tint: Ui.violet.ink, fill: true).frame(width: size, height: size).background(Ui.violet.tint, in: Circle()).accessibilityHidden(true) }
}

/// What is chosen, each to be taken away by itself, and the button that opens the choice.
struct ChosenChips: View {
    var chosen: Chosen
    var teams: [OrgTeam]
    var people: [OrgMember]
    var add = "Add"
    var choose: () -> Void
    var change: (Chosen) -> Void

    var body: some View {
        AtWidth(spacing: 6) {
            ForEach(chosen.teams.compactMap { id in teams.first { $0.id == id } }) { t in
                chip(t.name) { TeamFace(size: 18) } off: { var c = chosen; c.teams.removeAll { $0 == t.id }; change(c) }
            }
            ForEach(chosen.people.compactMap { id in people.first { $0.uuid == id } }) { p in
                chip(p.label) { Avatar(p.who, size: 18) } off: { var c = chosen; c.people.removeAll { $0 == p.uuid }; change(c) }
            }
            Button(action: choose) {
                HStack(spacing: 5) { PhIcon(Ph.plus, size: 12, tint: Ui.accentStrong); Text(verbatim: add).type(Txt.small.weight(550).color(Ui.accentStrong)) }
                    .padding(.horizontal, 11).frame(height: Fit.pill).background(Ui.accentSubtle, in: Shapes.avatar).contentShape(Rectangle())
            }
            .buttonStyle(.plain).changes()
        }
    }
    private func chip<F: View>(_ name: String, @ViewBuilder face: () -> F, off: @escaping () -> Void) -> some View {
        HStack(spacing: 6) {
            face()
            Text(verbatim: name).type(Txt.small.color(Ui.ink)).lineLimit(1)
            Button(action: off) { PhIcon(Ph.x, size: 11, tint: Ui.textMuted).frame(width: 22, height: Fit.pill).contentShape(Rectangle()) }.buttonStyle(.plain).changes().tip("Take \(name) away")
        }
        .padding(.leading, 6).padding(.trailing, 2).frame(height: Fit.pill).background(Ui.muted, in: Shapes.avatar)
    }
}

// ---------- who can use a silicon ----------

enum UseWords {
    static func only(_ silicon: String, _ org: String) -> String { "Only these people can talk to \(silicon). \(org)’s other silicons can still read its files, so don’t keep secrets in it." }
    struct Maker: Hashable { var uuid: String; var name: String; var me: Bool }
    /// Who made it, where that one isn't an owner or admin, who always can.
    static func maker(_ uuid: String?, _ people: [OrgMember], me: String?) -> Maker? {
        guard let uuid, let p = people.first(where: { $0.uuid == uuid }), !p.runs else { return nil }
        return Maker(uuid: p.uuid, name: p.label, me: p.uuid == me)
    }
    static func always(_ maker: Maker?) -> String {
        guard let maker else { return "Owners and admins can always use it." }
        return maker.me ? "You, owners and admins can always use it." : "Owners, admins and \(maker.name), who made it, can always use it."
    }
    static func always(_ maker: Maker?, _ m: OrgMember) -> String { m.runs ? "\(m.role.word), always" : m.uuid == maker?.uuid ? "\(maker?.me == true ? "You" : "Made it"), always" : "" }
    static func nobody(_ maker: Maker?) -> String { maker.map { "Nobody yet, so only \($0.me ? "you" : $0.name), owners and admins can use it." } ?? "Nobody yet, so only owners and admins can use it." }
    static func why(_ why: String, _ teams: [OrgTeam], _ org: String) -> String {
        switch why {
        case "everyone": return "Everyone in \(org)"
        case "owner": return "Owner"
        case "admin": return "Admin"
        case "maker": return "Made it"
        case "person": return "Chosen"
        default: return why.hasPrefix("team:") ? teams.first { "team:\($0.id)" == why }?.name ?? "In a team" : ""
        }
    }
    static func lost(_ names: [String], _ silicon: String) -> String? {
        names.isEmpty ? nil : "\(names.count > 2 ? "\(names[0]) and \(names.count - 1) others" : names.listed) can’t use \(silicon) any more."
    }
}
extension OrgMember { var runs: Bool { role == .owner || role == .admin } }

/// Three ways, as one question.
struct UseWays: View {
    var org: String
    var name: String
    var use: OrgUse
    /// What the organization decides for all of them, where that is known.
    var standard: OrgUse.Who?
    var teams: [OrgTeam]
    var people: [OrgMember]
    var maker: UseWords.Maker?
    var set: (OrgUse) -> Void
    @State private var choosing: Choosing?

    private func choose() {
        choosing = .who("Who can use \(name.nilIfBlank ?? "it")?", teams: teams, people: people, chosen: Chosen(teams: use.teams, people: use.people), always: { UseWords.always(maker, $0) }) { set(OrgUse(.chosen, teams: $0.teams, people: $0.people)) }
    }

    var body: some View {
        Card {
            way(.like, "Like the rest of \(org)", standard.map { "Now: \($0 == .everyone ? "everyone" : "only who is chosen")." } ?? "As its owners and admins decide for new silicons.") { set(OrgUse()) }
            line
            way(.everyone, "Everyone in \(org)", nil) { set(OrgUse(.everyone)) }
            line
            way(.chosen, "Only who I choose", nil, press: choose)
            if use.who == .chosen {
                VStack(alignment: .leading, spacing: 10) {
                    if use.teams.isEmpty && use.people.isEmpty { Text(verbatim: UseWords.nobody(maker)).type(Txt.small).fixedSize(horizontal: false, vertical: true) }
                    ChosenChips(chosen: Chosen(teams: use.teams, people: use.people), teams: teams, people: people, add: "Add teams or people", choose: choose) { set(OrgUse(.chosen, teams: $0.teams, people: $0.people)) }
                    Text(verbatim: UseWords.only(name.nilIfBlank ?? "it", org)).type(Txt.small).fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading).padding(.leading, 46).padding(.trailing, 14).padding(.bottom, 14)
            }
        }
        .accessibilityElement(children: .contain).accessibilityLabel("Who can use it")
        .choosing($choosing)
    }
    private var line: some View { Ui.borderSubtle.frame(height: 1).padding(.leading, 14) }
    private func way(_ w: OrgUse.Who, _ title: String, _ about: String?, press: @escaping () -> Void) -> some View {
        Button { Feel.tick(); press() } label: {
            HStack(spacing: 12) {
                Radio(on: use.who == w)
                VStack(alignment: .leading, spacing: 1) {
                    Text(verbatim: title).type(Txt.body)
                    if let about { Text(verbatim: about).type(Txt.small).fixedSize(horizontal: false, vertical: true) }
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 14).padding(.vertical, 8).frame(minHeight: Fit.pointer ? 42 : 50).contentShape(Rectangle())
        }
        .buttonStyle(RowPress()).changes().accessibilityAddTraits(use.who == w ? .isSelected : [])
    }
}

struct Radio: View {
    var on: Bool
    var body: some View { Circle().strokeBorder(on ? Ui.accentFill : Ui.borderStrong, lineWidth: on ? 6 : 1.5).frame(width: 20, height: 20).accessibilityHidden(true) }
}

/// Where a silicon is made: who it will be for. Teams and people are read as the page opens.
struct UseField: View {
    var name: String
    @Binding var use: OrgUse
    @State private var book = OrgBook.now
    private var me: Me? { Beetle.repo.me }

    var body: some View {
        if let org = me?.org {
            let maker = UseWords.maker(me?.account?.uuid, book.members, me: me?.account?.uuid)
            VStack(alignment: .leading, spacing: 8) {
                Text("Who can use it?").type(Txt.label)
                OrgLive([OrgPath.org, OrgPath.teams, OrgPath.members]) { _ in
                    UseWays(org: org.name, name: name.trimmingCharacters(in: .whitespaces), use: use, standard: book.use, teams: book.teams, people: book.members, maker: maker) { use = $0 }
                }
                Text(verbatim: "\(UseWords.always(maker)) \(OrgWords.oneHome(org.name)) \(OrgWords.tellOnly)").type(Txt.small).fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

/// Somebody who waits to be let in, with what they wrote.
struct AskedRow: View {
    var who: Who
    var about: String
    var note: String?
    var last = true
    var answer: (Bool) async -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) { face; Spacer(minLength: 8); keys }
                VStack(alignment: .leading, spacing: 10) { face; keys }
            }
            if let note { Text(verbatim: "“\(note)”").type(Txt.body.color(Ui.secondary)).fixedSize(horizontal: false, vertical: true) }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 14).padding(.vertical, 11)
        if !last { Ui.borderSubtle.frame(height: 1).padding(.leading, 14) }
    }
    private var face: some View {
        HStack(spacing: 12) {
            Avatar(who, size: Fit.face)
            VStack(alignment: .leading, spacing: 0) { Text(verbatim: who.label).type(Txt.label).lineLimit(1); if !about.isEmpty { Text(verbatim: about).type(Txt.small).lineLimit(2) } }
        }
    }
    private var keys: some View {
        HStack(spacing: 8) {
            ActBtn("Say no", name: "Say no to \(who.label)") { await answer(false) }
            ActBtn("Let in", look: .primary, name: "Let in \(who.label)") { await answer(true) }
        }
        .fixedSize()
    }
}

// ---------- the part "Who can use it" of a silicon's settings ----------

/// Somebody from outside who talks to one of its silicons.
struct OrgGuest: Identifiable, Hashable {
    var who: Who
    var by: String?
    var since: String?
    /// The silicon, where several of them are listed.
    var silicon: SiliconSpec?
    var id: String { "\(who.id) \(silicon?.handle ?? "")" }
    init(_ j: JSON) { who = Who(id: j.s("id"), name: j.s("name"), pfp: j.so("pfp"), kind: j.so("kind") ?? "carbon"); by = j["by"].so("name")?.nilIfBlank; since = j.so("since"); silicon = j.opt("silicon", SiliconSpec.init) }
}

struct WhoCanUse: View {
    var spec: SiliconSpec
    /// Lets guests in to it.
    var invite: () -> Void
    @State private var all = false
    @State private var out: OrgGuest?
    private var me: Me? { Beetle.repo.me }

    private struct Person: Identifiable { var who: Who; var uuid: String; var why: String; var id: String { uuid }; init(_ j: JSON) { uuid = j.s("uuid"); who = Who(id: j.s("id"), name: j.s("name"), pfp: j.so("pfp"), kind: "carbon", uuid: j.so("uuid")); why = j.s("why") } }

    var body: some View {
        let at = OrgPath.who(spec.handle), share = OrgPath.share(spec.handle), org = spec.org?.name ?? me?.org?.name ?? ""
        OrgLive([at, OrgPath.teams, OrgPath.members] + (spec.can.guests ? [share] : [])) { page in
            let who = page(at), teams = page.book.teams, members = page.book.members, use = OrgUse(who["use"]), people = who.list("people", Person.init), guests = who.list("guests", OrgGuest.init)
            let maker = UseWords.maker(people.first { $0.why == "maker" }?.uuid, members, me: me?.account?.uuid), open = who.b("open"), some = who["all"].boolOrNil == false
            UseWays(org: org, name: spec.name, use: use, standard: who.s("org_use") == "chosen" ? .chosen : .everyone, teams: teams, people: members, maker: maker) { next in save(page, ["use": next.json], back: ["use": use.json]) }
            Under(UseWords.always(maker))
            HeadLine("Who that is now\(some ? "" : " · \(OrgWords.count(people.count, "person", "people"))")")
            Card {
                let shown = all ? people : Array(people.prefix(6))
                ForEach(shown) { p in
                    ListRow(p.who.label, divider: p.id != shown.last?.id || people.count > shown.count, leading: { Avatar(p.who, size: Fit.face) }, trailing: { Text(verbatim: UseWords.why(p.why, teams, org)).type(Txt.small).lineLimit(1) })
                }
                if people.count > shown.count { ListRow("All \(people.count)", icon: Ph.caretDown, divider: false, action: { all = true }) }
            }
            if some { Under("Others you don’t see may be able to use it too.") }
            HeadLine("Guests") { if spec.can.guests { Btn("Invite", look: .ghost, icon: Ph.userPlus, action: invite) } }
            let asked = page(share).list("asked", OrgAsked.init)
            if !asked.isEmpty {
                Card { ForEach(asked) { a in AskedRow(who: a.who, about: "asks to talk to \(spec.name)", note: a.note, last: a.id == asked.last?.id) { yes in
                    await page.run { page.set(share, try await GuestLet.answer(spec, a, yes)); await page.again() }
                } } }
                .padding(.bottom, 12)
            }
            if guests.isEmpty { Under("Nobody from outside \(org) talks to \(spec.name).") } else {
                Card { ForEach(guests) { g in
                    ListRow(g.who.label, detail: [AccountWords.bare(g.who.id), g.by.map { "let in by \($0)" }].compactMap { $0 }.joined(separator: ", "), divider: g.id != guests.last?.id, leading: { Avatar(g.who, size: Fit.face) }, trailing: {
                        if spec.can.guests { Btn("Take out", look: .ghost) { out = g }.changes().accessibilityLabel("Take \(g.who.label) out") }
                    })
                } }
            }
            HeadLine("Who can write to it")
            Card {
                ListRow("Anyone", detail: open ? "Everybody with a Silicon Account can write to \(spec.name)." : "Off: only who can use it, its guests and \(org)’s other silicons. Anyone else is told so.", divider: false, trailing: {
                    Toggler("Anyone can write to it", on: Binding { open } set: { save(page, ["open": .bool($0)], back: ["open": .bool(!$0)]) }).changes()
                })
            }
            Under(OrgWords.oneHome(org))
                .takeOut($out, from: spec.name) { g in await page.run { try await GuestLet.out(spec, g); await page.again() } }
        }
    }

    /// At once, and for a while the way back.
    private func save(_ page: OrgPage, _ body: [String: JSON], back: [String: JSON]?) {
        let at = OrgPath.who(spec.handle), was = page(at)
        page.set(at, was.merging(.object(body)))
        Task {
            do {
                let got = try await page.book.api.put(at, .object(body))
                page.set(at, got)
                let words = UseWords.lost(got.strings("lost"), spec.name) ?? "Saved."
                if let back { Toast.show(words, label: "Undo", again: { save(page, back, back: nil) }) } else { Toast.show(words) }
                await Beetle.repo.loadSilicons()
            } catch { page.set(at, was); Toast.show(error.saying) }
        }
    }
}

enum GuestLet {
    /// Lets a person in to a silicon, or says no. Answers its guests as they are then.
    @MainActor static func answer(_ s: SiliconSpec, _ a: OrgAsked, _ yes: Bool) async throws -> JSON {
        let got = try await Beetle.api.post("\(OrgPath.share(s.handle))/asked/\(a.id.enc)", .of(["answer": yes ? "yes" : "no"]))
        Toast.show(yes ? "\(a.who.label) can talk to \(s.name) now." : "\(a.who.label) wasn’t let in.")
        return got
    }
    @MainActor static func out(_ s: SiliconSpec, _ g: OrgGuest) async throws {
        _ = try await Beetle.api.delete("\(OrgPath.share(s.handle))/guests/\(g.who.id.enc)")
        Toast.show("\(g.who.label) can’t talk to \(s.name) any more.")
    }
}

extension View {
    /// A guest can't be put back with a press: they would have to be asked again. So it is asked first.
    func takeOut(_ guest: Binding<OrgGuest?>, from silicon: String, _ run: @escaping (OrgGuest) async -> Void) -> some View {
        alert("Take \(guest.wrappedValue?.who.label ?? "") out?", isPresented: Binding { guest.wrappedValue != nil } set: { if !$0 { guest.wrappedValue = nil } }, presenting: guest.wrappedValue) { g in
            Button("Take out", role: .destructive) { Task { await run(g) } }
            Button("Cancel", role: .cancel) {}
        } message: { g in Text("\(g.who.label) can’t talk to \(g.silicon?.name ?? silicon) any more. To come back, \(g.who.label) needs a new invitation.") }
    }
}

// ---------- its work log ----------

/// Before the work log of an organization's silicon opens: whose words can be in it, and that it is noted who opened it. Nothing of
/// the log is read before the yes.
struct LogGate<Content: View>: View {
    var handle: String
    var back: () -> Void
    @ViewBuilder var content: () -> Content
    @State private var yes = false
    var body: some View {
        let s = Beetle.repo.silicon(handle)
        if yes || Beetle.repo.me?.org == nil || s != nil && s?.org == nil { content() } else {
            VStack(spacing: 18) {
                PhIcon(Ph.terminalWindow, size: 32, tint: Ui.textMuted)
                Text(verbatim: "What people wrote to \(s?.name ?? "it") can be in here. That you opened it is noted in \(Beetle.repo.me?.org?.name ?? "the organization")’s activity.").type(Txt.body).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 8) { Btn("Go back", look: .secondary, action: back); Btn("Open the log") { yes = true } }
            }
            .frame(maxWidth: 400).padding(24).frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}
