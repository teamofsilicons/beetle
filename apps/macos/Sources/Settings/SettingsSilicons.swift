import SwiftUI

// Your silicons, and the widgets they made, in Settings.

struct SiliconSettings: View {
    private var repo: Repo { Beetle.repo }
    @State private var pausing = false
    @State private var busy = false

    private var mine: [SiliconSpec] { repo.silicons.filter { $0.role != "guest" } }
    private var shared: [SiliconSpec] { repo.silicons.filter { $0.role == "guest" } }
    private func runs(_ s: SiliconSpec) -> Bool { ["running", "starting"].contains(s.status?.state ?? "") }

    var body: some View {
        let ready = mine.filter { $0.stage == "deployed" }, some = ready.contains(where: runs)
        if !mine.isEmpty {
            HStack {
                SectionLabel("Yours")
                if ready.count > 1 {
                    Btn(some ? "Pause all" : "Start all", look: .ghost, icon: some ? Ph.pause : Ph.play, busy: busy) { if some { pausing = true } else { all("start") } }.padding(.top, 12)
                }
            }
            Card {
                ForEach(mine) { s in
                    ListRow(s.name, detail: s.stage == "deployed" ? [SiliconWords.state(s.status?.state), s.description?.nilIfBlank].compactMap { $0 }.joined(separator: " · ") : "Not finished yet", chevron: true, divider: s.id != mine.last?.id,
                            action: { Beetle.nav.go(s.stage == "deployed" ? .silicon(s.handle, .general) : .newSilicon(resume: s.handle)) }, leading: { Avatar(s.who, size: 32) })
                }
            }
        }
        if repo.me?.can.make == true {
            SectionLabel("New silicons")
            Card { ListRow("New silicon", detail: "An AI of your own, with a name and a place to work", icon: Ph.sparkle, chevron: true, divider: false, action: { Beetle.nav.go(.newSilicon(resume: nil)) }).setting("new") }
        } else if mine.isEmpty && shared.isEmpty { Empty(Ph.sparkle, "No silicons here", "A silicon that is shared with you shows here.").padding(.top, 40) }
        if !shared.isEmpty {
            SectionLabel("Shared with you")
            Card { ForEach(shared) { s in ListRow(s.name, detail: s.description?.nilIfBlank ?? s.id, chevron: true, divider: s.id != shared.last?.id, action: { Beetle.nav.openChat("s:\(s.handle)") }, leading: { Avatar(s.who, size: 32) }) } }
        }
        Color.clear.frame(height: 0).task { await repo.loadSilicons() }
            .beetleSheet(isPresented: $pausing, width: 380) {
                ConfirmSheet(title: "Pause all your silicons?", text: "They stop answering until you start them again. Nothing is lost.", yes: "Pause all", onYes: { pausing = false; all("pause") }, onNo: { pausing = false })
            }
    }

    private func all(_ action: String) {
        let these = mine.filter { $0.stage == "deployed" && (action == "pause") == runs($0) }.map(\.handle)
        busy = true
        Task {
            await withTaskGroup(of: Void.self) { g in for h in these { g.addTask { await SiliconSave.act(h, action) } } }
            busy = false
        }
    }
}

struct WidgetSettings: View {
    @State private var all: [SiliconWidget] = []
    var body: some View {
        Group {
            if all.isEmpty {
                Empty(Ph.squaresFour, "No silicon has made one yet", "Ask for it in a chat: “Make me a widget with today’s plan.”").padding(.top, 40)
            } else {
                SectionLabel("Made by your silicons")
                Card {
                    ForEach(all) { w in
                        ListRow(w.title.isBlank ? w.widgetId : w.title, detail: [w.silicon?.label, w.updatedAt.map { "changed \(When.short($0))" }].compactMap { $0 }.joined(separator: " · "), icon: Ph.squaresFour, chevron: w.chat != nil, divider: w.id != all.last?.id,
                                action: w.chat.map { c in { Beetle.nav.openChat(c) } }, leading: { if let s = w.silicon { Avatar(s, size: 28) } })
                    }
                }
            }
            SectionLabel("On your desktop")
            Card { ListRow("Put one on this Mac", detail: "Click the desktop with the right button, choose Edit Widgets, and look for Beetle. Each one can then be set to show what you like.", icon: Ph.desktop, divider: false) }
        }
        .onAppear { all = SessionStore.shared.owner.flatMap { WidgetShelf.every().of[WidgetShelf.name($0)]?.widgets } ?? [] }
    }
}
