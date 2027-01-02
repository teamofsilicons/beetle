import SwiftUI

/// What a group's link opens: the group, who gave the link, and joining it or asking to (web/group.js joinPage).
struct GroupJoinSheet: View {
    private let api = Beetle.api
    var token: String
    var done: () -> Void
    @State private var join: GroupJoin?
    @State private var problem: String?
    /// What went wrong with joining, under what it is about.
    @State private var said: String?
    @State private var busy = false

    private var at: String { "/api/join/\(token)" }

    var body: some View {
        VStack(spacing: 0) {
            if let j = join {
                Avatar(Who(id: j.seed, name: j.title, pfp: j.pfp), size: 96, group: true).padding(.top, 8)
                Text(verbatim: j.title).type(Txt.heading).multilineTextAlignment(.center).padding(.top, 14)
                if let c = j.count { Text(verbatim: c.words).type(Txt.small).padding(.top, 4) }
                if !j.about.isBlank { Text(verbatim: j.about).type(Txt.body.color(Ui.secondary)).multilineTextAlignment(.center).lineLimit(6).padding(.top, 10) }
                Text(verbatim: words(j)).type(Txt.body.color(Ui.secondary)).multilineTextAlignment(.center).padding(.top, 10)
                if let said { Text(verbatim: said).type(Txt.small.color(Ui.danger)).multilineTextAlignment(.center).padding(.top, 10) }
                buttons(j).padding(.top, 20)
            } else if let problem {
                PhIcon(Ph.link, size: Fit.pointer ? 24 : 28, tint: Ui.textMuted).frame(width: Fit.sign, height: Fit.sign).background(Ui.muted, in: Squircle(Fit.pointer ? 18 : 22))
                Text("This link doesn’t work").type(Txt.title).padding(.top, 14)
                Text(verbatim: problem).type(Txt.small).multilineTextAlignment(.center).padding(.top, 6)
                Btn("Close", look: .secondary, stretch: true, action: done).padding(.top, 20)
            } else { Dots(color: Ui.faint).frame(maxWidth: .infinity, minHeight: 160) }
        }
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 24)
        .task { await read() }
    }

    private func words(_ j: GroupJoin) -> String {
        switch j.state {
        case .inside: return "You are in this group."
        case .asked: return "You asked to join. It shows up in your chats when someone there lets you in."
        case .invited, .out: return j.ask ? "Someone there lets you in." : "\(j.by) invited you."
        }
    }

    @ViewBuilder private func buttons(_ j: GroupJoin) -> some View {
        switch j.state {
        case .inside: Btn("Open", look: .accent, big: true, stretch: true) { if let c = j.chat { open(c) } }
        case .asked:
            Btn("Done", look: .accent, big: true, stretch: true, action: done)
            Btn("Take it back", look: .ghost, busy: busy, stretch: true) { run { try await api.delete(at); await read() } }.padding(.top, 6)
        case .invited, .out:
            Btn(j.ask ? "Ask to join" : "Join", look: .accent, busy: busy, big: true, stretch: true) {
                run {
                    let r = try await api.post(at)
                    Feel.success()
                    if let c = r["chat"].so("id") { await Beetle.repo.loadRail(); open(c) } else { await read() }
                }
            }
            Btn("Not now", look: .ghost, stretch: true, action: done).padding(.top, 6)
        }
    }

    private func read() async {
        do { join = GroupJoin(try await api.get(at)) } catch { if join == nil { problem = error.saying } }
    }

    private func run(_ what: @escaping () async throws -> Void) {
        guard !busy else { return }
        busy = true; said = nil
        Task { do { try await what() } catch { Feel.warn(); said = error.saying }; busy = false }
    }

    private func open(_ cid: String) { done(); Beetle.nav.openChat("c:\(cid)") }
}
