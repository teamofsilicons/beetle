import SwiftUI

// Making an organization, in three steps on one page: what it is called, a look at it before it is made, and the one tap at Silicon
// Accounts that opens it. Then who else is in it. It is made by the person's individual account, whichever account is open: nobody
// needs an individual Beetle for it. What was typed, and the key it is made with, are kept until it is open, so an app that was
// closed meanwhile goes on where it was and never makes a second one (docs/organizations.md, 4.5).

@MainActor
@Observable
final class OrgMaking {
    static let shared = OrgMaking()
    enum Step: String { case details, look, making, made }
    private(set) var step = Step.details
    var name = "" { didSet { keep() } }
    private(set) var logoId: String?
    private(set) var logo: String?
    /// The account they have in it, once it is made.
    private(set) var account = ""
    private(set) var problem: Failure?
    private(set) var id = IdCheck()
    private(set) var handle = IdCheck()
    @ObservationIgnored private var key = OrgMaking.newKey()
    @ObservationIgnored private var reading = false

    private static let kept = "org_making"
    private static func newKey() -> String { "org-\(UUID().uuidString.lowercased())" }
    private var api: Api? { Accounts.shared.individual.map { Api.of($0.owner) } }

    private init() {
        reading = true
        let j = Config.kept.string(forKey: Self.kept).flatMap(JSON.parse) ?? .null
        key = j.so("key") ?? key; name = j.s("name"); logoId = j.so("logo_id"); logo = j.so("logo"); account = j.s("account")
        step = Step(rawValue: j.s("step")) ?? .details
        id = IdCheck(j.s("id"), ask: { v in try await OrgMaking.free(v) })
        id.typed = !j.s("id").isEmpty && j.s("id") != OrgId.slug(name)
        handle = IdCheck(j.s("handle"))
        reading = false
    }

    private static func free(_ v: String) async throws -> JSON {
        guard let own = Accounts.shared.individual else { throw ApiError.unreachable }
        return try await Api.of(own.owner).get("/api/orgs/available?id=\(v.enc)")
    }

    /// The page opens: with their own handle, until they type another.
    func begin() {
        if handle.text.isEmpty, let own = Accounts.shared.individual { handle.set(OrgId.slug(OrgId.bare(own.owner.accountId))) }
        if step == .making { make(asked: true) }
    }

    func keep() {
        guard !reading else { return }
        Config.kept.set(JSON.of(["key": key, "name": name, "id": id.text, "handle": handle.text, "logo_id": logoId, "logo": logo, "account": account, "step": step.rawValue]).text, forKey: Self.kept)
    }

    func named() { if !id.typed { id.set(OrgId.slug(name), after: 400) }; keep() }
    func picture(_ i: String, _ url: String) { logoId = i; logo = url; keep() }
    var clean: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }
    var ready: Bool { !clean.isEmpty && clean.count <= 100 && id.ok && handle.ok }
    var you: String { "\(handle.text).\(id.text)" }

    func look() { name = clean; problem = nil; step = .look; keep() }
    func details() { step = .details; problem = nil; keep() }

    /// `asked`: it was asked for before the app was closed, so first how far it is.
    func make(asked: Bool = false) {
        guard let api else { step = .look; return }
        step = .making
        problem = nil
        keep()
        Task {
            do {
                if asked {
                    for _ in 0..<20 {
                        let d = try await api.get("/api/orgs/making?key=\(key.enc)")
                        if d.s("state") == "complete" { made(d); return }
                        if d.s("state") == "none" { break }
                        try await Task.sleep(for: .milliseconds(1500))
                    }
                }
                made(try await api.post("/api/orgs", .of(["key": key, "org_id": id.text, "name": name, "handle": handle.text, "logo_id": logoId])))
            } catch {
                let e = error as? ApiError
                // Refused, so nothing was made: what is sent next is another one.
                if let e, !e.offline { key = Self.newKey() }
                if e?.code == "org_taken" { step = .details; id.wrong(error.saying) }
                else if e?.code == "handle_taken" { step = .details; handle.wrong(error.saying) }
                else { step = .look; problem = Failure(error) }
                keep()
            }
        }
    }

    private func made(_ d: JSON) {
        let o = d["org"]
        if let n = o.so("name") { name = n }
        logo = o.so("logo_url") ?? logo
        account = d["work_account"].so("id") ?? "c:\(you)"
        step = .made
        keep()
        Accounts.shared.look()
        Feel.success()
    }

    /// It is open, or they want to begin again.
    func forget() {
        Config.kept.removeObject(forKey: Self.kept)
        reading = true
        key = Self.newKey(); name = ""; logoId = nil; logo = nil; account = ""; step = .details; problem = nil
        id.set(""); id.typed = false; handle.set("")
        reading = false
    }
}

struct MakePage: View {
    @Bindable private var m = OrgMaking.shared
    private var accounts = Accounts.shared
    private var begin = Begin.shared
    @FocusState private var naming: Bool

    var body: some View {
        Group {
            if accounts.individual == nil { notYet } else {
                switch m.step {
                case .details: details
                case .look: look
                case .making: making
                case .made: made
                }
            }
        }
        .task(id: accounts.individual?.owner) { m.begin() }
    }

    private var details: some View {
        BeginFrame("Make an organization") {
            VStack(alignment: .leading, spacing: 18) {
                HStack(alignment: .bottom, spacing: 16) {
                    LogoPicker(id: m.id.text, name: m.clean, logo: m.logo, who: accounts.individual?.owner) { id, url in m.picture(id, url); return true }
                    Named("Name") { Field($m.name, "Acme").focused($naming).onChange(of: m.name) { if m.name.count > 100 { m.name = String(m.name.prefix(100)) }; m.named() } }
                }
                IdField(label: "Organization id", check: m.id, hint: "This can’t be changed later.", placeholder: "acme").onChange(of: m.id.text) { m.keep() }
                VStack(alignment: .leading, spacing: 8) {
                    IdField(label: "Your handle", check: m.handle, after: ".\(m.id.text.isEmpty ? "acme" : m.id.text)").onChange(of: m.handle.text) { m.keep() }
                    if m.handle.ok, !m.id.text.isEmpty { (Text("You’ll be ") + Text(verbatim: m.you).fontWeight(.semibold).foregroundColor(Ui.ink) + Text(".")).type(Txt.body.color(Ui.secondary)) }
                }
                if let own = accounts.individual, own.owner != accounts.now {
                    Text("New organizations are made from your individual account, \(AccountWords.bare(own.owner.accountId)).").type(Txt.small).fixedSize(horizontal: false, vertical: true)
                }
            }
        } foot: {
            Spacer(minLength: 0)
            Btn("Next", big: true) { m.look() }.disabled(!m.ready).keyboardShortcut(.defaultAction)
        }
        .onAppear { if Fit.pointer { naming = true } }
    }

    private var shown: some View {
        HStack(spacing: 14) {
            OrgMark(id: m.id.text, name: m.name, logo: m.logo, size: 56)
            VStack(alignment: .leading, spacing: 0) {
                Text(verbatim: m.name).type(Txt.heading).lineLimit(2)
                Text(verbatim: m.id.text).type(Txt.body.color(Ui.textMuted))
            }
        }
        .accessibilityElement(children: .combine)
    }

    /// Nothing is made before this was read: an id is for good.
    private var look: some View {
        BeginFrame("Make \(m.name)?", back: { m.details() }) {
            shown
            VStack(alignment: .leading, spacing: 12) {
                fact(Ph.user, Text("You’ll be ") + Text(verbatim: m.you).fontWeight(.semibold) + Text(", its owner."))
                fact(Ph.houseSimple, Text("It gets a Home and silicons of its own. They belong to \(m.name), not to you."))
                fact(Ph.chatCircle, Text("Chats in \(m.name) are separate from your own."))
                fact(Ph.lockSimple, Text("The id \(m.id.text) can’t be changed."))
            }
            .padding(.top, 22)
            if let p = m.problem { FailedBox(p, who: accounts.individual?.owner).padding(.top, 18) }
        } foot: {
            Spacer(minLength: 0)
            Btn("Make \(m.name)", big: true) { m.make() }.keyboardShortcut(.defaultAction)
        }
    }
    private func fact(_ icon: String, _ text: Text) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            PhIcon(icon, size: 17, tint: Ui.textMuted).frame(width: 20)
            text.type(Txt.body).fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }

    private var making: some View {
        BeginFrame("Making \(m.name)…", held: true) { shown; Dots().padding(.top, 26).padding(.leading, 4) }
    }

    private var made: some View {
        BeginFrame("\(m.name) is ready", lead: Text("Choose ") + Text(verbatim: AccountWords.bare(m.account)).fontWeight(.semibold).foregroundColor(Ui.ink) + Text(" on the next page."), held: true) {
            shown
            if let p = SignInFlow.shared.problem { FailedBox(Failure(p)).padding(.top, 18) }
        } foot: {
            Spacer(minLength: 0)
            Btn("Continue", busy: SignInFlow.shared.busy, big: true) { SignInFlow.shared.start(add: true, want: m.account) { ok in if ok { m.forget(); begin.open(.welcome) } } }.keyboardShortcut(.defaultAction)
        }
    }

    /// There is no individual sign-in on this device to make one from.
    private var notYet: some View {
        BeginFrame("Make an organization", lead: Text("New organizations are made from your individual account. Choose it on the next page: it has no organization after its name.")) {} foot: {
            Spacer(minLength: 0)
            Btn("Continue", busy: SignInFlow.shared.busy, big: true) { SignInFlow.shared.start(add: true) { ok in if ok { begin.open(.make) } } }.keyboardShortcut(.defaultAction)
        }
    }
}

/// "Who else is in Acme?", right after it was made.
struct WelcomePage: View {
    private var begin = Begin.shared
    @State private var invite = InviteModel()

    var body: some View {
        BeginFrame("Who else is in \(Beetle.repo.me?.org?.name ?? "it")?", wide: true) { InviteBox(m: invite) } foot: {
            Spacer(minLength: 0)
            if invite.sent > 0 { Btn("Done", big: true) { begin.close() } } else { Btn("Skip for now", look: .secondary, big: true) { begin.close() } }
        }
    }
}
