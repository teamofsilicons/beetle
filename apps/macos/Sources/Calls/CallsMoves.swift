import SwiftUI

/// Sending the call that is on here to another of the carbon's devices, and being asked to take one
/// (apps/ios/Shared/Core/CallMoves.swift, server/oncall.js). Nothing moves until the device asked takes it: then
/// `call.moved` comes, and this Mac lets go of the audio (Calls.movedAway).
extension Calls {
    /// Silicon Ring's own app is on this very Mac too, and can take the call.
    var ringCanTake: Bool { Calls.ringInstalled && Beetle.repo.signedIn }

    /// Where this call can go now: "Send to…" shows only when there is somewhere.
    var targets: [CallDevice] { devices.filter { $0.reachable && !(ringCanTake && $0 == ringHere) } }

    /// Ring's app on this Mac, as Ring lists it, when that is certain: the only one of its kind there.
    private var ringHere: CallDevice? {
        let those = devices.filter { $0.isRing && ($0.platform ?? "").lowercased().hasPrefix("mac") }
        return those.count == 1 ? those[0] : nil
    }

    /// Asked as the call comes on, about every twenty seconds while it is, and as the pointer comes to the menu.
    func askDevices() async {
        guard let ui = now, !ui.over, ui.phase == .on, !pretending else { return }
        // (A Beetle without it answers 404: nothing to send to.)
        let list = (try? await api.get("/api/calls/devices"))?.list("devices", CallDevice.init) ?? []
        guard now?.id == ui.id else { return }
        if list != devices { devices = list }
    }

    func send(to d: CallDevice) {
        guard let ui = now, !ui.over, let ringid = ui.ringid else { return }
        let g = gen
        // Said at once; put back if Ring won't ask that device.
        let asked = CallOffer(ringid: ringid, with: ui.who, to: d)
        sent = asked
        Task {
            do {
                let o = CallOffer(try await api.post("/api/calls/\(ringid.enc)/send", .of(["device": d.id]))["offer"])
                if sent == asked { sent = o; waits(for: o) } else if sent == nil, alive(g) { withdraw(ringid) }     // taken back meanwhile
            } catch {
                if sent == asked { sent = nil }
                if alive(g) { say(Calls.saying(error)); await askDevices() }
            }
        }
    }

    func takeBack() {
        guard let o = sent else { return }
        sent = nil
        withdraw(o.ringid)
    }

    private func withdraw(_ ringid: String) {
        background { [api] in _ = try? await api.request("DELETE", "/api/calls/\(ringid.enc)/send") }
    }

    /// Ring says when nobody took it; it goes by itself too, in case that word is lost.
    private func waits(for o: CallOffer) {
        Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(o.expiresInMs + 2_000))
            guard let self, self.sent == o else { return }
            self.sent = nil
            if self.busy { self.say(CallOfferEnd.words("expired", o.to.label)) }
        }
    }

    /// To Silicon Ring's own app on this Mac. Sent to it first when Ring lists it, so it takes the call without asking again.
    func openInRing() {
        guard let ringid = now?.ringid, let url = URL(string: "\(Calls.ringApp):/call/\(ringid.enc)") else { return }
        let to = ringHere.flatMap { $0.reachable ? $0 : nil }
        Task {
            if let to { _ = try? await api.post("/api/calls/\(ringid.enc)/send", .of(["device": to.id])) }
            NSWorkspace.shared.open(url)
        }
    }

    // ---------- asked to take one ----------

    /// This Mac is asked, or another device is about the call that is on here.
    func offerCame(_ o: CallOffer, here: Bool) {
        guard !o.ringid.isBlank, o.expiresInMs > 0 else { return }
        guard here else {
            if busy, now?.ringid == o.ringid, sent != o { sent = o; waits(for: o) }
            return
        }
        // (A new one takes the place of the last.)
        guard !(busy && now?.ringid == o.ringid) else { return }
        offered = o
        CallAsked.shared.look()
        Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(o.expiresInMs))
            if let self, self.offered == o { self.putAway() }
        }
    }

    /// What is asked of this Mac when the feed opens: one of before may be over by now.
    func offersNow(_ list: [CallOffer]) {
        if let o = offered, !list.contains(where: { $0.ringid == o.ringid }) { offerGone(o.ringid, reason: nil, here: true) }
        list.forEach { offerCame($0, here: true) }
    }

    func offerGone(_ ringid: String, reason: String?, here: Bool) {
        // One that takes its place comes by itself.
        if offered?.ringid == ringid, reason != "replaced" { putAway() }
        guard !here, reason != "replaced", let o = sent, o.ringid == ringid else { return }
        sent = nil
        if busy, let words = CallOfferEnd.words(reason, o.to.label) { say(words) }
    }

    private func putAway() {
        offered = nil
        CallAsked.shared.look()
    }

    func takeOffer() {
        guard let o = offered else { return }
        putAway()
        guard card == nil, incoming == nil else { return }
        if busy { hangUp() }
        proceed(.move(CallElsewhere(o)))
    }

    /// "Not here". Then it isn't offered again as "Move here" either.
    func declineOffer() {
        guard let o = offered else { return }
        putAway()
        leftThere.insert(o.ringid)
        offer()
        withdraw(o.ringid)
    }
}

@MainActor
extension CallElsewhere {
    init(_ o: CallOffer) {
        self.init(ringid: o.ringid, who: o.with, title: Self.title(o.with, o.group, o.others), group: o.group, key: Self.chat(o.with, o.group), device: o.from.name.nilIfBlank)
    }

    init(_ c: OnCall) {
        self.init(ringid: c.ringid, who: c.with, title: Self.title(c.with, c.group, c.others), group: c.group, key: Self.chat(c.with, c.group), device: c.device, here: c.here)
    }

    private static func title(_ with: Who, _ group: Bool, _ others: [Who]) -> String {
        group ? Calls.namesOf(([with] + others.filter { $0.id != with.id }).map(\.label)) : with.label
    }

    private static func chat(_ with: Who, _ group: Bool) -> String? {
        group ? nil : Beetle.repo.items.first { !$0.isGroup && $0.accountId == with.id }?.key
    }
}
