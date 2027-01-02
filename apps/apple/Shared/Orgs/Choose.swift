import SwiftUI

// The first choice, and one's organizations (docs/organizations.md, 4.2 and 4.4).

/// "Individual or Organization": asked once, of somebody new. Both can be had later.
struct ChoosePage: View {
    private var begin = Begin.shared
    private var accounts = Accounts.shared
    @State private var going: Way?
    @State private var problem: Failure?
    private enum Way { case individual, organization }

    var body: some View {
        BeginFrame("How will you use Beetle?", wide: true, middle: true) {
            if let invites = accounts.near?.invites, !invites.isEmpty {
                Card { ForEach(invites) { i in InviteRow(invite: i, last: i.id == invites.last?.id) { begin.go(.invited(i.id)) } } }.padding(.bottom, 16)
            }
            let ways = Group {
                way(.individual, "Individual", "A Home and silicons of your own.", Ph.user)
                way(.organization, "Organization", "One Home and silicons shared with your team.", Ph.buildings)
            }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 14) { ways.frame(minWidth: 240) }
                VStack(spacing: 12) { ways }
            }
            Text("You can add the other at any time.").type(Txt.small).frame(maxWidth: .infinity).padding(.top, 16)
            if let problem { FailedBox(problem).padding(.top, 16) }
        }
        .task { accounts.look() }
    }

    private func way(_ w: Way, _ name: String, _ text: String, _ icon: String) -> some View {
        Button { choose(w) } label: {
            VStack(alignment: .leading, spacing: 4) {
                ZStack { if going == w { Dots(color: Ui.accentStrong) } else { PhIcon(icon, size: 24, tint: Ui.accentStrong) } }
                    .frame(width: 48, height: 48).background(Ui.accentSubtle, in: Squircle(14)).padding(.bottom, 12)
                Text(name).type(Txt.heading)
                Text(text).type(Txt.body.color(Ui.secondary)).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .topLeading)
            .padding(20)
            .background(Ui.raised, in: Shapes.container)
            .overlay { Shapes.container.strokeBorder(Ui.borderStrong, lineWidth: 1) }
            .contentShape(Shapes.container)
        }
        .buttonStyle(WayPress())
        .accessibilityElement(children: .ignore).accessibilityLabel("\(name). \(text)").accessibilityAddTraits(.isButton)
    }

    private func choose(_ w: Way) {
        guard going == nil else { return }
        going = w
        problem = nil
        Task {
            switch w {
            case .individual:
                do {
                    _ = try await Beetle.api.post("/api/me/start", .of(["as": "individual"]))
                    await Beetle.repo.loadMe()
                    accounts.look()
                    begin.chose()
                } catch { problem = Failure(error) }
            case .organization:
                if accounts.near == nil { await accounts.looked() }
                begin.go(accounts.hasOrgs ? .orgs : .make)
            }
            going = nil
        }
    }
}

/// A large card that is pressed.
struct WayPress: ButtonStyle {
    func makeBody(configuration c: Configuration) -> some View { Hovered(pressed: c.isPressed) { c.label } }
    private struct Hovered<L: View>: View {
        var pressed: Bool
        @ViewBuilder var label: () -> L
        @State private var over = false
        var body: some View {
            label().overlay { Shapes.container.strokeBorder(over || pressed ? Ui.accent : .clear, lineWidth: 1.5) }
                .scaleEffect(pressed ? 0.985 : 1).animation(.snappy(duration: 0.15), value: pressed)
                .onHover { over = $0 }.pointed(Shapes.container)
        }
    }
}

/// Which one to open: those signed in here, those that only need a sign-in, and those that wait for an answer.
struct OrgsPage: View {
    private var begin = Begin.shared
    private var accounts = Accounts.shared
    @State private var problem: Failure?
    @State private var looked = false

    private struct Line: Identifiable { var id: String; var name: String; var logo: String?; var about: String; var does: String; var run: @MainActor () -> Void }
    private var lines: [Line] {
        func about(_ id: String, _ role: OrgRole?) -> String { [AccountWords.bare(id), role?.word].compactMap { $0 }.joined(separator: " · ") }
        let here = accounts.rows.filter { $0.space.organization }.map { a in
            Line(id: a.owner.accountId, name: a.space.name, logo: a.space.logo, about: about(a.owner.accountId, a.role), does: a.state == .ok ? "Open" : "Sign in") { begin.close(); accounts.choose(a) }
        }
        return here + (accounts.near?.orgs ?? []).map { o in
            Line(id: o.account ?? o.id, name: o.name, logo: o.logo, about: about(o.account ?? o.id, o.role), does: "Sign in") { accounts.asking = .signIn(want: o.account ?? "", title: "Open \(o.name)", text: nil) }
        }
    }

    var body: some View {
        let lines = lines, invites = accounts.near?.invites ?? []
        BeginFrame("Your organizations") {
            if let problem { FailedBox(problem, who: accounts.individual?.owner) { Task { await look() } }.padding(.bottom, 16) }
            if !invites.isEmpty {
                Card { ForEach(invites) { i in InviteRow(invite: i, last: i.id == invites.last?.id) { begin.go(.invited(i.id)) } } }.padding(.bottom, lines.isEmpty ? 0 : 14)
            }
            if !lines.isEmpty {
                Card {
                    ForEach(lines) { l in
                        ListRow(l.name, detail: l.about, divider: l.id != lines.last?.id, action: nil, leading: { OrgMark(id: l.id, name: l.name, logo: l.logo, size: Fit.face) }, trailing: {
                            Btn(l.does, look: .secondary, action: l.run).accessibilityLabel("\(l.does) \(l.name)")
                        })
                    }
                }
            } else if !looked { HStack(spacing: 10) { Dots(); Text("Looking for your organizations…").type(Txt.body.color(Ui.secondary)) }.padding(.vertical, 20) }
            if accounts.near?.away == true {
                Text("Silicon Organizations isn’t answering, so some of your organizations may be missing here.").type(Txt.small).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 4).padding(.top, 10)
            }
        } foot: {
            Spacer(minLength: 0)
            Btn("Make a new organization", look: .secondary, icon: Ph.plus, big: true) { begin.go(.make) }
        }
        .task { await look() }
    }

    private func look() async {
        problem = nil
        // (A sign-in from before organizations has to be asked for once more: that is only said when it is asked.)
        if let own = accounts.individual?.owner { do { _ = try await Api.of(own).get("/api/orgs") } catch { problem = Failure(error) } }
        await accounts.looked()
        looked = true
        if !accounts.hasOrgs, problem == nil { begin.turn(.make) }
    }
}
