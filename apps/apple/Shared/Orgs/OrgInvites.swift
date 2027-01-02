import SwiftUI

// Inviting people into an organization: by email or id, line by line, or with a link (docs/organizations.md, 4.6). The same form
// stands on the page after an organization was made, under Invitations and links, and in a sheet anywhere else. What a link gives
// and for how long is chosen in `LinkTerms`, which a link to one silicon has too.

/// One person who is to be invited.
@MainActor
@Observable
final class InviteLine: Identifiable {
    enum Spot: Hashable { case to, handle, team }
    nonisolated let id = UUID()
    var to = ""
    var handle = ""
    /// Changed by hand: it isn't made from the address any more.
    var typed = false
    var team: String?
    var admin = false
    /// It went out; with the link to send it oneself, where Beetle has one.
    var sent: (handle: String, url: String?)?
    var problem: String?
    var at: Spot?

    init(_ to: String = "", team: String? = nil) { self.to = to; self.team = team; if !to.isEmpty { handle = Self.handle(from: to) } }

    /// The handle somebody gets unless another is typed: what stands before the @, or their own id.
    static func handle(from to: String) -> String {
        let bare = OrgId.bare(to.trimmingCharacters(in: .whitespaces).lowercased())
        return OrgId.slug(String(bare.split(separator: "@", maxSplits: 1).first.map(String.init)?.split(separator: ".").first ?? ""))
    }
    /// An email address, or somebody's id.
    static func isWho(_ s: String) -> Bool { s.wholeMatch(of: /[^@\s]+@[^@\s]+\.[^@\s]+/) != nil || s.lowercased().wholeMatch(of: /(c:)?[a-z0-9][\w.\-]{1,78}/) != nil }
    /// A list that was pasted, as the people in it.
    static func several(_ s: String) -> [String] {
        let all = s.split(whereSeparator: { $0.isWhitespace || ",;<>".contains($0) }).map(String.init).filter(isWho)
        return all.count > 1 ? all : []
    }

    var who: String { to.trimmingCharacters(in: .whitespacesAndNewlines) }
    /// What is missing on it, if anything.
    func lacks(team needed: Bool) -> (Spot, String)? {
        if !Self.isWho(who) { return (.to, "Type an email address, or an id like c:bea.") }
        if !OrgId.fits(handle) { return (.handle, "\(handle.isEmpty ? "Type a handle for them:" : "Their handle needs") 3 to 30 of a-z, 0-9, - and _.") }
        return needed && team == nil ? (.team, "Choose a team.") : nil
    }
    /// True: nothing is missing. Else it is said.
    func look(team needed: Bool) -> Bool { let no = lacks(team: needed); at = no?.0; problem = no?.1; return no == nil }
    func clear() { if problem != nil { problem = nil; at = nil } }
    var json: JSON { .of(["to": who, "handle": handle, "teams": team.map { [$0] }, "admin": admin ? true : nil]) }
}

@MainActor
@Observable
final class InviteModel {
    static let most = 20
    enum Way: Hashable { case mail, link }
    var way: Way
    private(set) var lines: [InviteLine] = []
    private(set) var teams: [OrgTeam] = []
    private(set) var busy = false
    private(set) var problem: Failure?
    /// How many were invited, or links made, since it was opened.
    private(set) var sent = 0
    /// The link that was just made.
    private(set) var link: OrgLink?
    private(set) var terms = LinkTerms()
    let org: MyOrg?
    /// Who lets in only to the teams they look after has to choose one.
    let needsTeam: Bool
    let mayAdmin: Bool
    @ObservationIgnored private let team: String?
    @ObservationIgnored private let api: Api
    @ObservationIgnored private let mine: Can
    @ObservationIgnored private var key = InviteModel.newKey()
    private static func newKey() -> String { "invite-\(UUID().uuidString.lowercased())" }

    /// `team`: the team it was opened from.
    init(_ way: Way = .mail, team: String? = nil) {
        self.way = way; self.team = team
        let me = Beetle.repo.me
        org = me?.org; mine = me?.can ?? Can(); api = Beetle.api
        needsTeam = !mine.allMembers
        mayAdmin = org?.role == .owner || org?.role == .admin && org?.manageAdmins == true
        lines = [InviteLine(team: team)]
        terms = LinkTerms(teams: team.map { [$0] } ?? [])
    }

    /// The teams there are. Until they are known the form is there without them.
    func load() async {
        guard let j = try? await api.get("/api/org/teams") else { return }
        teams = j.list("teams", OrgTeam.init).filter { !$0.adminTeam && (mine.allMembers || mine.teamAdmin.contains($0.id)) }
        if needsTeam, teams.count == 1 { only(teams[0].id) }
    }
    private func only(_ t: String) { for l in lines where l.team == nil { l.team = t }; if terms.teams.isEmpty { terms.teams = [t] } }

    var open: [InviteLine] { lines.filter { $0.sent == nil } }
    var ready: [InviteLine] { open.filter { !$0.who.isEmpty } }
    var full: Bool { lines.count >= Self.most }
    @discardableResult func add(_ to: String = "") -> InviteLine {
        let l = InviteLine(to, team: team ?? (needsTeam && teams.count == 1 ? teams[0].id : nil))
        lines.append(l)
        return l
    }
    func drop(_ l: InviteLine) { lines.removeAll { $0.id == l.id } }

    /// What is typed on a line changed. A list pasted into it becomes a line for each.
    func typed(_ l: InviteLine) {
        l.clear()
        let some = InviteLine.several(l.to)
        if some.count > 1 {
            l.to = some[0]
            for one in some.dropFirst().prefix(Self.most - lines.count) { _ = add(one).look(team: false) }
        }
        if !l.typed { l.handle = InviteLine.handle(from: l.to) }
    }

    /// Answers the line something is missing on, when nothing was sent for it.
    func send() async -> InviteLine? {
        let some = ready
        guard !busy, !some.isEmpty else { return nil }
        let short = some.filter { !$0.look(team: needsTeam) }
        if let first = short.first { return first }
        busy = true
        problem = nil
        do {
            let j = try await api.post("/api/org/invites", .of(["key": key, "people": JSON.array(some.map(\.json))]))
            key = Self.newKey()
            let results = j["results"].array
            var n = 0
            for (i, l) in some.enumerated() {
                let r = results.indices.contains(i) ? results[i] : .null
                if r.b("ok") { l.sent = (l.handle, r["invite"].so("url")); n += 1 } else { l.problem = r["error"].so("message") ?? "It wasn’t sent."; l.at = .to }
            }
            sent += n
            if n > 0 { Feel.success(); if open.isEmpty { add() } }
        } catch { problem = Failure(error) }
        busy = false
        return nil
    }

    func make() async {
        guard !busy, let body = terms.json(teams: true) else { return }
        busy = true
        problem = nil
        do { link = OrgLink(try await api.post("/api/org/links", body)); sent += 1; Feel.success() } catch { problem = Failure(error) }
        busy = false
    }
    func another() { link = nil; terms = LinkTerms(teams: team.map { [$0] } ?? (needsTeam && teams.count == 1 ? [teams[0].id] : [])) }
}

// ---------- the form ----------

struct InviteBox: View {
    @Bindable var m: InviteModel
    @State private var width: CGFloat = 0
    @FocusState private var at: Spot?
    private struct Spot: Hashable { var line: UUID; var at: InviteLine.Spot }
    private var org: String { m.org?.id ?? "" }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Segments([(.mail, "By email or id"), (.link, "With a link")], $m.way, fill: Fit.wideChoices).accessibilityLabel("How to invite")
            if m.way == .mail { mail } else if let l = m.link { made(l) } else { link }
            if let p = m.problem { FailedBox(p) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        .task { await m.load() }
    }

    private var mail: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(m.lines) { l in
                if let sent = l.sent { went(l, sent) } else { line(l) }
            }
            HStack(spacing: 10) {
                if !m.full { Btn("Add another", look: .ghost, icon: Ph.plus) { focus(m.add()) } }
                Spacer(minLength: 0)
                Btn(m.ready.count > 1 ? "Send \(m.ready.count) invitations" : "Send", busy: m.busy, action: send).disabled(m.ready.isEmpty).keyboardShortcut(.return, modifiers: .command)
            }
            Text("Silicon Organizations sends the email. You can also copy the link and send it yourself.").type(Txt.small).fixedSize(horizontal: false, vertical: true)
        }
    }

    private func focus(_ l: InviteLine, _ s: InviteLine.Spot = .to) { DispatchQueue.main.async { at = Spot(line: l.id, at: s) } }
    private func send() { Task { if let short = await m.send() { focus(short, short.at ?? .to) } } }
    /// Return: on to the next line, or off with them where there are several.
    private func entered(_ l: InviteLine) {
        if m.lines.count > 1 { send() } else if l.look(team: m.needsTeam), !m.full { focus(m.add()) }
    }

    private func line(_ l: InviteLine) -> some View {
        @Bindable var l = l
        let to = TailField($l.to, hint: "Email or c:id", bad: l.at == .to, onSubmit: { entered(l) }).focused($at, equals: Spot(line: l.id, at: .to)).mail()
            .accessibilityLabel("Email or id").onChange(of: l.to) { m.typed(l) }
        let handle = TailField($l.handle, hint: "handle", tail: ".\(org)", bad: l.at == .handle, onSubmit: { entered(l) }).focused($at, equals: Spot(line: l.id, at: .handle))
            .accessibilityLabel("Their handle in \(m.org?.name ?? org)")
            .onChange(of: l.handle) { let c = OrgId.clean(l.handle); if c != l.handle { l.handle = c }; if at?.at == .handle { l.typed = true; l.clear() } }
        let picks = Group {
            if !m.teams.isEmpty {
                Pick("Team", (m.needsTeam ? [] : [(String?.none, "No team")]) + m.teams.map { (Optional($0.id), $0.name) }, Binding { l.team } set: { l.team = $0; l.clear() }, none: m.needsTeam ? "Team" : "No team", bad: l.at == .team)
            }
            if m.mayAdmin { Pick("Role", [(false, "Member"), (true, "Admin")], $l.admin) }
        }
        let away = Group { if m.open.count > 1 { IconBtn(Ph.x, "Take this line away", tint: Ui.textMuted, size: Fit.side) { m.drop(l) } } }
        return VStack(alignment: .leading, spacing: 6) {
            if width >= 560 {
                HStack(spacing: 8) { to.frame(maxWidth: .infinity); handle.frame(maxWidth: 210); picks; away }
            } else {
                HStack(spacing: 8) { to; away }
                HStack(spacing: 8) { handle; picks }
            }
            if let p = l.problem { Text(verbatim: p).type(Txt.small.color(Ui.danger)).fixedSize(horizontal: false, vertical: true) }
        }
        .padding(.bottom, width >= 560 ? 0 : 6)
        .onChange(of: at) { was, now in
            // Said once the line was left, not while it is typed.
            if was?.line == l.id, now?.line != l.id, !l.who.isEmpty, l.sent == nil, l.lacks(team: false) != nil { _ = l.look(team: false) }
        }
    }

    /// It went out: to whom, and the link to send it oneself.
    private func went(_ l: InviteLine, _ sent: (handle: String, url: String?)) -> some View {
        HStack(spacing: 10) {
            PhIcon(Ph.checkCircle, size: 20, tint: Ui.success, fill: true).accessibilityLabel("Sent")
            VStack(alignment: .leading, spacing: 0) {
                Text(verbatim: l.who).type(Txt.label).lineLimit(1).truncationMode(.middle)
                Text(verbatim: "\(sent.handle).\(org)").type(Txt.small).lineLimit(1).truncationMode(.middle)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if let url = sent.url { Btn("Copy link", look: .secondary) { Linked.copy(url) }.accessibilityLabel("Copy the link for \(l.who)") } else { Text("Sent").type(Txt.small) }
        }
        .frame(minHeight: Fit.control)
    }

    private var link: some View {
        VStack(alignment: .leading, spacing: 16) {
            LinkTermsView(terms: m.terms, teams: m.teams, needsTeam: m.needsTeam, org: m.org?.name ?? org)
            HStack { Spacer(minLength: 0); Btn("Make link", busy: m.busy) { Task { await m.make() } }.disabled(!m.terms.ok(team: m.needsTeam)) }
        }
    }
    private func made(_ l: OrgLink) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            LinkMade(url: l.url, text: l.says(), name: m.org?.name ?? org, title: "Join \(m.org?.name ?? org) on Beetle")
            Btn("Make another", look: .ghost, icon: Ph.plus) { m.another() }
        }
    }
}

/// The same over whatever is open.
struct InviteSheet: View {
    @State private var m: InviteModel
    var done: () -> Void = {}
    init(_ way: InviteModel.Way = .mail, team: String? = nil, done: @escaping () -> Void = {}) { _m = State(initialValue: InviteModel(way, team: team)); self.done = done }
    var body: some View {
        PageSheet("Invite people to \(m.org?.name ?? "it")", wide: true) { InviteBox(m: m).padding(.horizontal, 16).padding(.vertical, 14) }
            .onDisappear { if m.sent > 0 { done() } }
    }
}

// ---------- what a link gives, and for how long ----------

@MainActor
@Observable
final class LinkTerms {
    enum Ends: Hashable { case keep, days(Int), date }
    var teams: Set<String>
    var ends: Ends
    var date = Date().addingTimeInterval(14 * 86400)
    var limited: Bool
    var most: String
    var ask: Bool
    /// When the one that is being changed ends; nil where it is a new one.
    let was: OrgLink?

    init(teams: [String] = [], of link: OrgLink? = nil) {
        was = link
        self.teams = Set(link?.teams.map(\.id) ?? teams)
        ends = link == nil ? .days(7) : .keep
        limited = link?.max != nil
        most = "\(link?.max ?? 10)"
        ask = link?.ask ?? false
    }
    private var number: Int? { Int(most.trimmingCharacters(in: .whitespaces)).flatMap { (1...10_000).contains($0) ? $0 : nil } }
    func ok(team needed: Bool = false) -> Bool { !(needed && teams.isEmpty) && (!limited || number != nil) }
    /// `teams`: the link gives a place in the organization, so in its teams too. nil: something is missing.
    func json(teams gives: Bool, now: Date = Date()) -> JSON? {
        guard ok() else { return nil }
        var o: [String: JSON] = ["ask": .bool(ask), "max": limited ? number.map { .number(Double($0)) } ?? .null : .null]
        if gives { o["teams"] = .array(teams.sorted().map(JSON.string)) }
        switch ends {
        case .keep: break
        case .days(let n): o["ends_at"] = .string(When.iso(now.addingTimeInterval(Double(n) * 86400)))
        // (To the end of that day.)
        case .date: o["ends_at"] = .string(When.iso(Calendar.current.date(bySettingHour: 23, minute: 59, second: 0, of: date) ?? date))
        }
        return .object(o)
    }
}

struct LinkTermsView: View {
    @Bindable var terms: LinkTerms
    /// nil where the link is to one silicon: that gives no teams.
    var teams: [OrgTeam]?
    var needsTeam = false
    var org = ""

    private var ends: [(LinkTerms.Ends, String)] {
        (terms.was.map { w in [(.keep, w.ends.flatMap(When.parse)?.formatted(.dateTime.day().month(.wide)) ?? "Never")] } ?? []) + [(.days(1), "1 day"), (.days(7), "7 days"), (.days(30), "30 days"), (.date, "On a date…")]
    }

    var body: some View {
        Card {
            if let teams {
                VStack(alignment: .leading, spacing: 10) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text("What it gives").type(Txt.body)
                        Text(needsTeam ? "A place in one of your teams, always as a member." : "\(org), always as a member.\(teams.isEmpty ? "" : " You can add teams.")").type(Txt.small).fixedSize(horizontal: false, vertical: true)
                    }
                    if !teams.isEmpty { TeamChips(teams: teams, chosen: $terms.teams) }
                }
                .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 14).padding(.vertical, 11)
                Ui.borderSubtle.frame(height: 1).padding(.leading, 14)
            }
            row("It ends") {
                if terms.ends == .date { DatePicker("The day it ends", selection: $terms.date, in: Date().addingTimeInterval(86400)...Date().addingTimeInterval(90 * 86400), displayedComponents: .date).labelsHidden().tint(Ui.accent) }
                Pick("It ends", ends, $terms.ends)
            }
            row("How many people") {
                if terms.limited { TailField($terms.most, hint: "10", bad: !terms.ok()).numbers(true).frame(width: 72).accessibilityLabel("How many people") }
                Pick("How many people", [(false, "Any number"), (true, "Only…")], $terms.limited)
            }
            ListRow("Ask me first", detail: "You let in each person yourself.", divider: false, trailing: { Toggler("Ask me first", on: $terms.ask) })
        }
    }
    private func row<End: View>(_ title: String, @ViewBuilder _ end: @escaping () -> End) -> some View { ListRow(title, trailing: { HStack(spacing: 8) { end() } }) }
}

/// The teams somebody is put in.
struct TeamChips: View {
    var teams: [OrgTeam]
    @Binding var chosen: Set<String>
    var body: some View {
        AtWidth(spacing: 6) {
            ForEach(teams) { t in
                let on = chosen.contains(t.id)
                Button { Feel.tick(); if on { chosen.remove(t.id) } else { chosen.insert(t.id) } } label: {
                    HStack(spacing: 5) {
                        if on { PhIcon(Ph.check, size: 12, tint: Ui.accentStrong) }
                        Text(verbatim: t.name).type(Txt.small.weight(550).color(on ? Ui.accentStrong : Ui.secondary))
                    }
                    .padding(.horizontal, 12).frame(height: Fit.pill).background(on ? Ui.accentSubtle : Ui.muted, in: Shapes.avatar).contentShape(Rectangle())
                }
                .buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
            }
        }
    }
}

// ---------- a link that is there ----------

enum Linked {
    @MainActor static func copy(_ url: String) { Board.copy(url); Feel.tap(); Toast.show("Link copied") }
}

/// The link itself: to copy, to share, and as a code another phone reads.
struct LinkMade: View {
    var url: String
    var text = ""
    /// What it leads to.
    var name = ""
    var title = ""
    @State private var code: CGImage?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Text(verbatim: url).type(Txt.mono).textSelection(.enabled).lineLimit(1).truncationMode(.middle)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 10).frame(height: Fit.press).background(Ui.muted, in: Shapes.control)
                Btn("Copy", icon: Ph.copy) { Linked.copy(url) }
            }
            if !text.isEmpty { Text(verbatim: text).type(Txt.small).fixedSize(horizontal: false, vertical: true) }
            HStack(spacing: 8) {
                if let u = URL(string: url) {
                    ShareLink(item: u, subject: Text(verbatim: title)) { HStack(spacing: 8) { PhIcon(Ph.shareNetwork, size: Fit.glyph); Text("Share").type(Txt.label) }.padding(.horizontal, Fit.pointer ? 13 : 16).frame(minHeight: Fit.press) }
                        .buttonStyle(BtnStyle(look: .secondary))
                }
                Btn("QR code", look: .secondary, icon: Ph.qrCode) { withAnimation(.snappy(duration: 0.2)) { code = code == nil ? QRCode.of(url) : nil } }
                    .accessibilityValue(code == nil ? "" : "Shown")
            }
            if let code {
                Image(decorative: code, scale: 1).interpolation(.none).resizable().scaledToFit().frame(width: 180, height: 180)
                    .padding(12).background(.white, in: Shapes.container).overlay { Shapes.container.strokeBorder(Ui.border) }
                    .accessibilityElement().accessibilityLabel("QR code of the link to \(name)")
            }
        }
    }
}

// ---------- what these are made of ----------

/// A line to type on, maybe with words after it that are part of what is typed ("bea" ".acme").
struct TailField: View {
    @Binding var text: String
    var hint: String
    var tail = ""
    var bad = false
    var onSubmit: () -> Void = {}
    @FocusState private var on: Bool
    init(_ text: Binding<String>, hint: String, tail: String = "", bad: Bool = false, onSubmit: @escaping () -> Void = {}) { _text = text; self.hint = hint; self.tail = tail; self.bad = bad; self.onSubmit = onSubmit }

    var body: some View {
        HStack(spacing: 0) {
            TextField("", text: $text, prompt: Text(verbatim: hint).foregroundStyle(Ui.faint))
                .textFieldStyle(.plain).type(Txt.body).tint(Ui.accent).asTyped().autocorrectionDisabled().focused($on).onSubmit(onSubmit)
                .fixedSize(horizontal: !tail.isEmpty && !text.isEmpty, vertical: false)
            if !tail.isEmpty { Text(verbatim: tail).type(Txt.body.color(Ui.textMuted)).lineLimit(1).truncationMode(.middle).accessibilityHidden(true) }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, Fit.pointer ? 10 : 12).frame(minHeight: Fit.control)
        .background(Ui.muted, in: Shapes.control)
        .overlay { Shapes.control.strokeBorder(bad ? Ui.danger.opacity(0.6) : on ? Ui.accent.opacity(0.55) : .clear, lineWidth: 1.5) }
        .contentShape(Rectangle()).onTapGesture { on = true }
    }
}

/// One of a few, behind a button that says which.
struct Pick<Value: Hashable>: View {
    var name: String
    var options: [(Value, String)]
    @Binding var chosen: Value
    /// What it says while none of them is chosen.
    var none = ""
    var bad = false
    init(_ name: String, _ options: [(Value, String)], _ chosen: Binding<Value>, none: String = "", bad: Bool = false) { self.name = name; self.options = options; _chosen = chosen; self.none = none; self.bad = bad }

    private var says: String { options.first { $0.0 == chosen }?.1 ?? none }
    var body: some View {
        ChoiceMenu("\(name): \(says)") { [options.map { o in MenuLine(o.1, on: o.0 == chosen) { chosen = o.0 } }] } label: { ChoiceLabel(text: says, bad: bad) }.fixedSize()
    }
}

struct ChoiceLabel: View {
    var text: String
    var bad = false
    var body: some View {
        HStack(spacing: 6) {
            Text(verbatim: text).type(Txt.body).lineLimit(1)
            PhIcon(Ph.caretDown, size: 12, tint: Ui.textMuted)
        }
        .frame(maxWidth: 190, alignment: .leading).fixedSize()
        .padding(.horizontal, Fit.pointer ? 10 : 12).frame(height: Fit.control).background(Ui.muted, in: Shapes.control)
        .overlay { if bad { Shapes.control.strokeBorder(Ui.danger.opacity(0.6), lineWidth: 1.5) } }
        .contentShape(Rectangle())
    }
}
