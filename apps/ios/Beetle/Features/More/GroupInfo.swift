import SwiftUI

/// A group's page on the phone (GroupPage.swift), opened from the top of its chat.
struct GroupInfo: View {
    var key: String
    @State private var g: GroupModel
    @State private var look: ChatStandard

    init(key: String, info: ChatInfo?) {
        self.key = key
        _g = State(initialValue: GroupModel(cid: String(key.dropFirst(2)), info: info))
        _look = State(initialValue: ChatStandard(base: chatPath(key)))
    }

    var body: some View {
        let f = Beetle.repo.features, nav = Beetle.nav
        GroupPage(g: g, look: look, does: GroupDoes(
            call: { place(video: false) },
            video: Beetle.calls.videoChats.contains(key) ? { place(video: true) } : nil,
            search: f.search ? { nav.go(.search(key)) } : nil,
            shared: f.shared ? { nav.go($0 == .links ? .links(key) : .shared(key)) } : nil,
            pins: f.pins ? { nav.go(.pins(key)) } : nil))
            .background(Ui.canvas)
            .navigationTitle("Group").navigationBarTitleDisplayMode(.inline)
            .task(id: key) { await look.load() }
            .task(id: key) { await Beetle.calls.askVideo(key) }
            .task(id: key) {
                // Nothing is left to show of it: back to the list of chats.
                g.onLeft = { nav.reset() }
                await g.follow()
            }
    }

    private func place(video: Bool) {
        var who = Beetle.repo.item(key)?.who ?? Who(id: g.cid, name: g.info?.title ?? "")
        if let info = g.info { who.pfp = info.pfp }
        Beetle.calls.place(key: key, title: g.info?.title ?? who.label, who: who, group: true, video: video)
    }
}
