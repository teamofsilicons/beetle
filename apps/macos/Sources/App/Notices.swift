import Foundation

/// What silicons send their person, shown here while Beetle runs: something to know, or a question whose answers are
/// buttons. Answered or taken back anywhere, it goes away here too.
@MainActor
final class Inbox {
    private let owner = SessionStore.shared.owner
    private let api = Beetle.api
    private let prefs = Prefs(of: SessionStore.shared.owner)
    private var mac: ThisMac { Beetle.macs.of(owner) }
    private var kept: InboxRead {
        get { InboxRead(prefs["inbox_read"] ?? .null) }
        set { prefs["inbox_read"] = newValue.json }
    }
    private lazy var reading = Latest { [weak self] in await self?.read() }

    func look() { reading.say() }
    func forget() { prefs["inbox_read"] = nil }

    private func read() async {
        let at = SessionStore.shared.of(owner)
        var read = kept, from = read.after
        // Every permit still waiting: what is up is read again each time.
        var permits: [SentItem] = []
        while at != nil, SessionStore.shared.of(owner) == at {
            guard let j = try? await api.get("/api/phone/inbox?after=\(from)&device=\(mac.device.enc)"), SessionStore.shared.of(owner) == at, j["items"].arrayOrNil != nil else { return }
            let page = j.list("items", SentItem.init), seq = max(from, j.i("seq"))
            let news = read.take(page, from: from, seq: seq)
            kept = read
            for id in news.over { Beetle.notifier.take(back: "item:\(id)") }
            for i in news.new where i.kind != "permit" { await Beetle.notifier.show(i, of: owner) }
            permits += page.filter { $0.kind == "permit" && !$0.answered }
            guard page.count >= 50, seq > from else { mac.asks(permits); return }
            from = seq
        }
    }

    /// Answered here: the silicon hears it, also when there is no network just now.
    func answer(_ id: String, _ choice: String?, typed: Bool = false) {
        var r = kept
        r.up[id] = nil
        kept = r
        mac.rules.tell(.of(["id": "an-\(id)", "kind": "answer", "answer": id, "choice": choice, "typed": typed ? true : nil, "dismissed": choice == nil ? true : nil, "at": When.iso(Date())]))
    }
}
