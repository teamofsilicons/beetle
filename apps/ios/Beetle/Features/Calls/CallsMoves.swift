import SwiftUI
import UIKit

/// Sending the call that is on here to another of the carbon's devices, and being asked to take one
/// (Shared/Core/CallMoves.swift, server/oncall.js). Nothing moves until the device asked takes it: then
/// `call.moved` comes, and this phone lets go of the audio (Calls.movedAway).
extension Calls {
    /// Silicon Ring's own app is on this very phone too, and can take the call.
    var ringCanTake: Bool { Calls.ringInstalled && Beetle.repo.signedIn }

    /// Where this call can go now: "Send to…" shows only when there is somewhere.
    var targets: [CallDevice] { devices.filter { $0.reachable && !isRingHere($0) } }

    /// Ring's app on this phone, as Ring lists it, when that is certain: the only one of its kind there.
    private var ringHere: CallDevice? {
        let those = devices.filter { $0.isRing && ($0.platform ?? "").lowercased().hasPrefix("i") }
        return those.count == 1 ? those[0] : nil
    }

    private func isRingHere(_ d: CallDevice) -> Bool { ringCanTake && d == ringHere }

    /// Asked as the call comes on, about every twenty seconds while it is, and as the menu opens.
    func askDevices() async {
        guard let ui = now, !ui.over, ui.phase == .on, !pretending else { return }
        // (A Beetle without it answers 404: nothing to send to.)
        let list = (try? await api.get("/api/calls/devices"))?.list("devices", CallDevice.init) ?? []
        guard now?.uuid == ui.uuid else { return }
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

    /// To Silicon Ring's own app on this phone. Sent to it first when Ring lists it, so it takes the call without asking again.
    func openInRing() {
        guard let ringid = now?.ringid, let url = URL(string: "com.teamofsilicons.ring:/call/\(ringid.enc)") else { return }
        let to = ringHere.flatMap { $0.reachable ? $0 : nil }
        Task {
            if let to { _ = try? await api.post("/api/calls/\(ringid.enc)/send", .of(["device": to.id])) }
            await UIApplication.shared.open(url)
        }
    }

    // ---------- asked to take one ----------

    /// From the feed or a push: this phone is asked, or another one is about the call that is on here.
    func offerCame(_ o: CallOffer, here: Bool) {
        guard !o.ringid.isBlank, o.expiresInMs > 0 else { return }
        guard here else {
            if busy, now?.ringid == o.ringid, sent != o { sent = o; waits(for: o) }
            return
        }
        // (The feed and the push can both bring it, and a new one takes the place of the last.)
        guard !(busy && now?.ringid == o.ringid) else { return }
        let fresh = offered?.ringid != o.ringid
        withAnimation(.snappy) { offered = o }
        if fresh, UIApplication.shared.applicationState == .active { Feel.tap() }
        Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(o.expiresInMs))
            if let self, self.offered == o { withAnimation(.snappy) { self.offered = nil } }
        }
    }

    func offerGone(_ ringid: String, reason: String?, here: Bool) {
        if here || offered?.ringid == ringid {
            // One that takes its place comes by itself.
            if offered?.ringid == ringid, reason != "replaced" { withAnimation(.snappy) { offered = nil } }
            Beetle.notifier.offerGone(ringid)
        }
        guard !here, reason != "replaced", let o = sent, o.ringid == ringid else { return }
        sent = nil
        if busy, let words = CallOfferEnd.words(reason, o.to.label) { say(words) }
    }

    func takeOffer() {
        guard let o = offered else { return }
        withAnimation(.snappy) { offered = nil }
        Beetle.notifier.offerGone(o.ringid)
        take(o)
    }

    func declineOffer() {
        guard let o = offered else { return }
        withAnimation(.snappy) { offered = nil }
        notHere(o.ringid)
    }

    /// "Not here", also from the notification. Then it isn't offered again as "Move here" either.
    func notHere(_ ringid: String) {
        leftThere.insert(ringid)
        offer()
        Beetle.notifier.offerGone(ringid)
        withdraw(ringid)
    }

    private func take(_ o: CallOffer) {
        guard card == nil, incoming == nil else { return }
        if busy { hangUp() }
        proceed(.move(CallElsewhere(o)))
    }

    /// The notification was opened, or Beetle came to the front: what is asked of this phone now.
    func askOffers() async {
        Beetle.notifier.offerGone()
        guard Beetle.repo.signedIn, let j = try? await api.get("/api/calls") else { return }
        j.list("offers", CallOffer.init).forEach { offerCame($0, here: true) }
    }

    /// "Take" on the notification. The offer may be over by then: the call can still come here while it goes on.
    func take(ringid: String) async {
        Beetle.notifier.offerGone(ringid)
        if busy, now?.ringid == ringid { expanded = true; return }
        if let o = offered, o.ringid == ringid { takeOffer(); return }
        let j = try? await api.get("/api/calls")
        if let o = j?.list("offers", CallOffer.init).first(where: { $0.ringid == ringid }) { take(o); return }
        if let c = j?.list("calls", OnCall.init).first(where: { $0.ringid == ringid && $0.state == "active" }) {
            guard card == nil, incoming == nil, !busy else { return }
            proceed(.move(CallElsewhere(c)))
        } else {
            Toast.show(j == nil ? "Beetle can’t be reached now." : "That call is over.")
        }
    }
}

@MainActor extension CallElsewhere {
    init(_ o: CallOffer) {
        self.init(ringid: o.ringid, who: o.with, title: o.group ? Calls.namesOf(([o.with] + o.others.filter { $0.id != o.with.id }).map(\.label)) : o.with.label, group: o.group,
                  key: o.group ? nil : Beetle.repo.items.first { !$0.isGroup && $0.accountId == o.with.id }?.key, device: o.from.name.nilIfBlank)
    }

    init(_ c: OnCall) {
        self.init(ringid: c.ringid, who: c.with, title: c.group ? Calls.namesOf(([c.with] + c.others.filter { $0.id != c.with.id }).map(\.label)) : c.with.label,
                  group: c.group, key: c.group ? nil : Beetle.repo.items.first { !$0.isGroup && $0.accountId == c.with.id }?.key, device: c.device, here: c.here)
    }
}
