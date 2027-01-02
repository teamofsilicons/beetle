import SwiftUI

// Coming into an organization: by a link somebody sent and by an invitation (docs/organizations.md, 4.7). Both are for a person's
// individual account, whichever account is open, and both say what the organization can see before anything is agreed to. Joining
// makes an account in it, and one tap at Silicon Accounts opens that.

/// What an organization that one may join looks like on these pages.
struct JoinOrg: Hashable {
    var id: String
    var name: String
    var logo: String?
    var by: Who?
    var teams: [String]
    init(_ j: JSON) {
        let o = j["org"].isObject ? j["org"] : j
        id = o.s("org_id"); name = (o.so("name") ?? o.so("org_name"))?.nilIfBlank ?? id; logo = o.so("logo_url")?.nilIfBlank
        by = j.opt("by") { Who(id: $0.s("id"), name: $0.s("name"), pfp: $0.so("pfp"), kind: "carbon") }.flatMap { $0.name.isBlank ? nil : $0 }
        teams = j["teams"].array.compactMap { $0.string ?? $0.so("name") }
    }
    /// "Dev invited you to Design", "To Design", or nothing.
    var from: String {
        [by.map { "\($0.name) invited you" }, teams.isEmpty ? nil : "\(by == nil ? "To" : "to") \(teams.listed)"].compactMap { $0 }.joined(separator: " ")
    }
}

/// What joining came to, and what one can be told in place of it.
enum JoinPart {
    case loading
    case failed(Failure)
    /// It ended, for whatever reason: one text for all of them.
    case over
    case otherAccount
    /// It is for an individual account, and there is none on this device.
    case needsOwn(String)
    case joined(JoinOrg, account: String)
}

/// The pages both ways in have.
struct JoinOther: View {
    var part: JoinPart
    var title: String
    /// What this page was opened with, for after a sign-in.
    var page: BeginPage
    var again: () -> Void
    private var begin = Begin.shared
    private var flow = SignInFlow.shared
    init(_ part: JoinPart, title: String, page: BeginPage, again: @escaping () -> Void) { self.part = part; self.title = title; self.page = page; self.again = again }

    var body: some View {
        switch part {
        case .loading: BeginFrame(title) { Dots().padding(.vertical, 12).padding(.leading, 4) }
        case .failed(let f):
            BeginFrame("That didn’t open") { FailedBox(f, who: Accounts.shared.individual?.owner, again: again) } foot: { Spacer(minLength: 0); Btn("Not now", look: .secondary, big: true) { begin.close() } }
        case .over:
            BeginFrame("This link doesn’t work any more", lead: Text("Ask whoever sent it for a new one.")) {} foot: { Spacer(minLength: 0); Btn("OK", big: true) { begin.close() }.keyboardShortcut(.defaultAction) }
        case .otherAccount:
            BeginFrame("This invitation is for another account", lead: Text("Sign in with the account it was sent to.")) {} foot: {
                Spacer(minLength: 0)
                Btn("Not now", look: .ghost, big: true) { begin.close() }
                Btn("Use another account", busy: flow.busy, big: true) { signIn() }.keyboardShortcut(.defaultAction)
            }
        case .needsOwn(let name):
            BeginFrame("Join \(name) on Beetle", lead: Text("Links are for your individual account. Choose it on the next page: it has no organization after its name.")) {} foot: {
                Spacer(minLength: 0)
                Btn("Not now", look: .ghost, big: true) { begin.close() }
                Btn("Continue", busy: flow.busy, big: true) { signIn() }.keyboardShortcut(.defaultAction)
            }
        case .joined(let org, let account):
            BeginFrame("You’re in \(org.name)", lead: Text("Choose ") + Text(verbatim: AccountWords.bare(account)).fontWeight(.semibold).foregroundColor(Ui.ink) + Text(" on the next page to open it."), held: true) {
                OrgMark(id: org.id, name: org.name, logo: org.logo, size: 64)
                if let p = flow.problem { FailedBox(Failure(p)).padding(.top, 18) }
            } foot: {
                Spacer(minLength: 0)
                // (They are in, whatever becomes of this: it waits among "Your organizations" too.)
                Btn("Later", look: .ghost, big: true) { begin.close() }
                Btn("Continue", busy: flow.busy, big: true) { flow.start(add: true, want: account) { ok in if ok { begin.close(); OrgIn.shared.came(account) } } }.keyboardShortcut(.defaultAction)
            }
        }
    }
    private func signIn() { let page = page; flow.start(add: true) { ok in if ok { begin.open(page) } } }

    /// An error with a page of its own, or the usual line.
    static func told(_ e: Error) -> JoinPart {
        guard let a = e as? ApiError else { return .failed(Failure(e)) }
        if a.code == "link_over" || a.status == 404 { return .over }
        return a.code == "other_account" ? .otherAccount : .failed(Failure(e))
    }
}

/// Who it comes from, over what is decided.
private struct JoinHead: View {
    var org: JoinOrg
    var body: some View {
        HStack(spacing: 14) {
            OrgMark(id: org.id, name: org.name, logo: org.logo, size: 64)
            if !org.from.isEmpty {
                HStack(spacing: 8) {
                    if let by = org.by, by.pfp != nil { Avatar(by, size: 22) }
                    Text(verbatim: org.from).type(Txt.body.color(Ui.secondary)).fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .padding(.bottom, 20)
    }
}
private func youWill(_ id: String) -> some View { (Text("You’ll be ") + Text(verbatim: id).fontWeight(.semibold).foregroundColor(Ui.ink) + Text(".")).type(Txt.body.color(Ui.secondary)) }

// ---------- a link ----------

struct JoinPage: View {
    var token: String
    @State private var other: JoinPart? = .loading
    @State private var org: JoinOrg?
    @State private var asks = false
    @State private var state = ""
    @State private var handle = IdCheck()
    @State private var note = ""
    /// This sign-in is from before organizations.
    @State private var once = false
    @State private var busy = false
    @State private var problem: Failure?
    private var accounts = Accounts.shared
    private var begin = Begin.shared
    init(token: String) { self.token = token }

    private var api: Api { accounts.individual.map { Api.of($0.owner) } ?? Beetle.api }
    private var url: String { "/api/org-links/\(token.enc)" }

    var body: some View {
        Group {
            if let other { JoinOther(other, title: "Opening the link…", page: .join(token)) { Task { await load() } } }
            else if let org {
                switch state {
                case "member": member(org)
                case "asked": asked(org)
                case "no": no(org)
                default: form(org)
                }
            }
        }
        .task(id: accounts.individual?.owner) { await load() }
        .onChange(of: accounts.heard) { if state == "asked", other == nil { Task { await answered() } } }
    }

    /// Somebody may have said yes or no to what they asked. (It stays as it is when that can't be read now.)
    private func answered() async {
        guard let d = try? await api.get(url), state == "asked", !busy, let now = d["me"].so("state"), now != "asked" else { return }
        state = now
    }

    private func load() async {
        other = .loading
        problem = nil
        if accounts.individual == nil, accounts.now != nil { await accounts.looked() }
        do {
            let d = try await api.get(url), o = JoinOrg(d), me = d["me"]
            org = o; asks = d.b("ask"); state = me.s("state"); once = me.so("sign_in") != nil
            guard me.isObject, accounts.individual != nil || state == "member" else { other = .needsOwn(o.name); return }
            let api = api, url = url
            let check = IdCheck(me.s("handle"), ask: { v in try await api.get("\(url)/handle?handle=\(v.enc)") })
            handle = check
            other = nil
        } catch { if !(error is CancellationError) { other = JoinOther.told(error) } }
    }

    private func form(_ o: JoinOrg) -> some View {
        BeginFrame("Join \(o.name) on Beetle") {
            JoinHead(org: o)
            VStack(alignment: .leading, spacing: 18) {
                if once {
                    NoteBox("To show your organizations, Silicon Accounts asks once more.")
                } else {
                    VStack(alignment: .leading, spacing: 8) {
                        IdField(label: "Your handle", check: handle, after: ".\(o.id)")
                        if handle.ok { youWill("\(handle.text).\(o.id)") }
                    }
                    if asks { Named("A word to its admins") { WritingBox($note, "Who you are, or why you’d like to join", least: 64).onChange(of: note) { if note.count > 200 { note = String(note.prefix(200)) } } } }
                }
                WhatTheySee(name: o.name)
                if let problem { FailedBox(problem, who: accounts.individual?.owner) }
            }
        } foot: {
            Spacer(minLength: 0)
            Btn("Not now", look: .ghost, big: true) { begin.close() }
            if once {
                Btn("Continue", busy: SignInFlow.shared.busy, big: true) { SignInFlow.shared.start(add: true, want: accounts.individual?.owner.accountId) { ok in if ok { begin.open(.join(token)) } } }.keyboardShortcut(.defaultAction)
            } else {
                Btn(asks ? "Ask to join" : "Join \(o.name)", busy: busy, big: true) { Task { await join(o) } }.disabled(!handle.ok).keyboardShortcut(.defaultAction)
            }
        }
    }

    private func join(_ o: JoinOrg) async {
        busy = true
        problem = nil
        do {
            let got = try await api.post("\(url)/join", .of(["handle": handle.text, "note": note.trimmingCharacters(in: .whitespacesAndNewlines).nilIfBlank]))
            if got.s("state") == "in" { Feel.success(); other = .joined(JoinOrg(got), account: got["work_account"].so("id") ?? "c:\(handle.text).\(o.id)"); accounts.look() } else { state = "asked" }
        } catch {
            switch (error as? ApiError)?.code {
            case "handle_taken": handle.wrong(error.saying)
            case "link_over": other = .over
            case "already_member": await load()
            default: problem = Failure(error)
            }
        }
        busy = false
    }

    private func member(_ o: JoinOrg) -> some View {
        BeginFrame("You’re in \(o.name) already") { OrgMark(id: o.id, name: o.name, logo: o.logo, size: 64) } foot: {
            Spacer(minLength: 0)
            Btn("Open \(o.name)", big: true) {
                if let row = accounts.here.first(where: { $0.space.orgId == o.id }) { begin.close(); accounts.choose(row) }
                else { accounts.asking = .signIn(want: accounts.near?.orgs.first { $0.id == o.id }?.account ?? "c:\(handle.text).\(o.id)", title: "Open \(o.name)", text: nil) }
            }
            .keyboardShortcut(.defaultAction)
        }
    }

    private func asked(_ o: JoinOrg) -> some View {
        BeginFrame("You asked to join", lead: Text("We’ve asked \(o.name)’s admins. You’ll hear here and by email.")) { OrgMark(id: o.id, name: o.name, logo: o.logo, size: 64) } foot: {
            Spacer(minLength: 0)
            Btn("Take it back", look: .ghost, busy: busy, big: true) {
                busy = true
                Task {
                    do { _ = try await api.delete("\(url)/join"); Toast.show("Taken back."); begin.close() } catch { Toast.show(error.saying) }
                    busy = false
                }
            }
            Btn("OK", big: true) { begin.close() }.keyboardShortcut(.defaultAction)
        }
    }

    /// They asked and weren't let in. Not who said it, nor why: Beetle doesn't know more than that either. OK closes it for good.
    private func no(_ o: JoinOrg) -> some View {
        BeginFrame("\(o.name) didn’t let you in", lead: Text("If you think that’s a mistake, talk to whoever sent you the link.")) { OrgMark(id: o.id, name: o.name, logo: o.logo, size: 64) } foot: {
            Spacer(minLength: 0)
            Btn("OK", big: true) { let api = api, url = url; begin.close(); Task { _ = try? await api.delete("\(url)/join") } }.keyboardShortcut(.defaultAction)
        }
    }
}

// ---------- an invitation ----------

struct InvitedPage: View {
    var id: String
    @State private var other: JoinPart? = .loading
    @State private var org: JoinOrg?
    @State private var account = ""
    @State private var busy: String?
    @State private var declining = false
    @State private var problem: Failure?
    private var accounts = Accounts.shared
    private var begin = Begin.shared
    init(id: String) { self.id = id }
    private var url: String { "/api/org-invites/\(id.enc)" }
    private var api: Api? { accounts.individual.map { Api.of($0.owner) } }

    var body: some View {
        Group {
            if let other { JoinOther(other, title: "Opening the invitation…", page: .invited(id)) { Task { await load() } } }
            else if let org { form(org) }
        }
        .task(id: accounts.individual?.owner) { await load() }
    }

    private func load() async {
        other = .loading
        if accounts.individual == nil { await accounts.looked() }
        guard let api else { other = .needsOwn("an organization"); return }
        do {
            let d = try await api.get(url), o = JoinOrg(d)
            org = o
            account = d.s("handle").contains(".") ? d.s("handle") : "\(d.s("handle")).\(o.id)"
            other = nil
        } catch { if !(error is CancellationError) { other = JoinOther.told(error) } }
    }

    private func form(_ o: JoinOrg) -> some View {
        BeginFrame("Join \(o.name) on Beetle") {
            JoinHead(org: o)
            VStack(alignment: .leading, spacing: 18) {
                youWill(account)
                WhatTheySee(name: o.name)
                if let problem { FailedBox(problem, who: accounts.individual?.owner) }
            }
        } foot: {
            Btn("Decline", look: .ghost, big: true) { declining = true }.disabled(busy != nil)
            Spacer(minLength: 0)
            if Fit.pointer { Btn("Not now", look: .ghost, big: true) { begin.close() } }
            Btn("Join \(o.name)", busy: busy == "accept", big: true) { Task { await answer("accept", o) } }.disabled(busy == "decline").keyboardShortcut(.defaultAction)
        }
        .alert("Decline \(o.name)’s invitation?", isPresented: $declining) {
            Button("Decline") { Task { await answer("decline", o) } }
            Button("Cancel", role: .cancel) {}
        } message: { Text("Whoever invited you sees that you said no. They can invite you again.") }
    }

    private func answer(_ what: String, _ o: JoinOrg) async {
        guard busy == nil, let api else { return }
        busy = what
        problem = nil
        do {
            let got = try await api.post("\(url)/\(what)", .object([:]))
            if what == "accept" { Feel.success(); other = .joined(JoinOrg(got), account: got["work_account"].so("id") ?? "c:\(account)") } else { Toast.show("You declined \(o.name)’s invitation."); begin.close() }
            accounts.look()
        } catch { if (error as? ApiError)?.code == "link_over" { other = .over } else { problem = Failure(error) } }
        busy = nil
    }
}

// ---------- the first moment in one ----------

/// "You're in Acme", once on this device: with the silicons that are for them. While there are none the first page says so by itself.
@MainActor
@Observable
final class OrgIn {
    static let shared = OrgIn()
    struct Note: Identifiable, Hashable { var org: MyOrg; var silicons: [SiliconSpec]; var id: String { org.id } }
    var note: Note?
    private static let most = 8

    /// An account that was just joined with is open now.
    func came(_ account: String) { Task { await show(joined: true, account) } }
    /// It was opened: who was let in lately and sees it here for the first time.
    func opened() { guard let id = Accounts.shared.now?.accountId, Beetle.repo.me?.org != nil, !Beetle.prefs.once("org_in") else { return }; Task { await show(joined: false, id) } }

    private func show(joined: Bool, _ account: String) async {
        guard Accounts.shared.now?.accountId == account else { return }
        let prefs = Beetle.prefs, repo = Beetle.repo
        if repo.me == nil { await repo.loadMe() }
        guard !prefs.once("org_in"), let org = repo.me?.org else { return }
        if !joined {
            guard let got = try? await Beetle.api.get("/api/org") else { return }
            let lately = got["me"].so("joined_at").flatMap(When.parse).map { Date().timeIntervalSince($0) < 3 * 86400 } ?? false
            if !lately || org.role == .owner { prefs.did("org_in"); return }
        }
        await repo.loadSilicons()
        guard Accounts.shared.now?.accountId == account, !prefs.once("org_in"), Begin.shared.path.isEmpty else { return }
        prefs.did("org_in")
        let some = repo.silicons.filter { $0.org?.id == org.id && $0.stage == "deployed" }
        if !some.isEmpty { note = Note(org: org, silicons: Array(some.prefix(Self.most))) }
    }
}

struct OrgInNote: View {
    var note: OrgIn.Note
    private func done() { OrgIn.shared.note = nil }
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("You’re in \(note.org.name)").type(Txt.title).accessibilityAddTraits(.isHeader)
            Text("These silicons are for you.").type(Txt.body.color(Ui.secondary))
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 84), spacing: 8)], spacing: 8) {
                ForEach(note.silicons) { s in
                    Button { done(); Beetle.nav.openChat("s:\(s.handle)") } label: {
                        VStack(spacing: 6) { Avatar(s.who, size: 52); Text(verbatim: s.name).type(Txt.small.color(Ui.ink)).lineLimit(1) }
                            .frame(maxWidth: .infinity).padding(.vertical, 10).contentShape(Rectangle())
                    }
                    .buttonStyle(RowPress(radius: 12)).accessibilityHint("Opens the chat")
                }
            }
            .padding(.top, 8)
            HStack { Spacer(minLength: 0); Btn("OK", action: done).keyboardShortcut(.defaultAction) }.padding(.top, 10)
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 20).padding(.vertical, 6)
    }
}
