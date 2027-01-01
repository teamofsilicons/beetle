import SwiftUI

/// Who comes to the call that is on and who leaves it (Shared/Core/CallAdding.swift, server/ring.js): adding people and
/// silicons, taking one off it again or stopping their ring, and coming onto one that goes on in a group.
extension Calls {
    /// Ring lets whoever is on a call add to it: while it is on, and while it still rings for the one who placed it.
    var canAdd: Bool {
        (pretending ? !there.isEmpty : Beetle.repo.features.addToCall) && stands
    }

    private var stands: Bool {
        guard let ui = now else { return false }
        switch ui.phase {
        case .ringing, .on: return true
        // Joining again: for Ring they are on it all along.
        case .joining: return ui.answeredAt != nil
        default: return false
        }
    }

    /// Whether the carbon may take this one off the call, or stop their ring. On a call of two they hang up instead.
    func canRemove(_ f: CallFace) -> Bool {
        guard Beetle.repo.features.removeFromCall || pretending, stands, let ui = now, !ui.people.isEmpty, let call else { return false }
        return !asking.contains { $0.id == f.who.id } && call.mayRemove(f.who, me: me?.key ?? "")
    }

    /// Takes them off the call, or stops ringing them. They can be added again.
    func remove(_ f: CallFace) {
        guard canRemove(f), let ringid = now?.ringid else { return }
        let g = gen, name = f.who.label
        Task {
            do {
                let got = try await take(f, off: ringid)
                guard alive(g) else { return }
                answers += 1
                if !got.ringid.isBlank { show(got) }
                say(f.on ? "\(name) was removed from the call." : "Stopped ringing \(name).")
            } catch {
                guard alive(g) else { return }
                say(Calls.saying(error))
                // (They may have picked up, or left, meanwhile.)
                await look(g)
            }
        }
    }

    private func take(_ f: CallFace, off ringid: String) async throws -> RingCall {
        #if DEBUG
        if pretending { return pretendRemoving(f) }
        #endif
        return RingCall(try await api.post("/api/calls/\(ringid.enc)/remove", .of(["to": f.who.id]))["call"])
    }

    // ---------- a group's call that goes on without them ----------

    /// The one going on in this chat.
    func going(_ key: String) -> GroupCall? { open.first { $0.key == key } }

    func heardOpen(_ list: JSON) {
        let next = (list.arrayOrNil ?? []).map(GroupCall.init).filter { !$0.ringid.isBlank && !$0.cid.isBlank }
        if next != open { withAnimation(.snappy) { open = next } }
    }

    /// Those still being rung while the call is on, in a line.
    var stillRung: String? {
        guard let ui = now, !ui.over, ui.phase != .ringing else { return nil }
        let rung = ui.people.filter { !$0.on }.map(\.who.label)
        return rung.isEmpty ? nil : "Ringing \(Calls.namesOf(rung))…"
    }

    /// Rings `who` into the call. They show as being rung at once, and go again if they can't be.
    func add(_ who: [Who]) {
        adding = false
        guard canAdd, !who.isEmpty, let ringid = now?.ringid else { return }
        let g = gen
        let ids = Set(who.map(\.id))
        asking += who
        showAgain()
        Task {
            let got: CallAdded
            do {
                got = try await ring(who, into: ringid, g)
            } catch {
                guard alive(g) else { return }
                asking.removeAll { ids.contains($0.id) }
                showAgain()
                say(Calls.saying(error))
                return
            }
            guard alive(g) else { return }
            asking.removeAll { ids.contains($0.id) }
            answers += 1
            added.merge(got.rung(who)) { $1 }
            if got.call.ringid.isBlank { showAgain() } else { show(got.call) }
            if let words = CallWords.notRung(got.notRung) { say(words) }
        }
    }

    private func ring(_ who: [Who], into ringid: String, _ g: Int) async throws -> CallAdded {
        #if DEBUG
        if pretending { return try await pretendAdding(who, g) }
        #endif
        let ask = CallAdded.ask(ringid, who, key: UUID().uuidString.lowercased())
        var tries = 0
        while true {
            do { return CallAdded(try await api.request("POST", ask.path, ask.body, slow: true)) } catch let e as ApiError where e.offline && tries < 2 {
                // Lost on the way: asked again with the same key, so nobody is rung twice.
                tries += 1
                try? await Task.sleep(for: .seconds(tries))
                guard alive(g) else { throw e }
            }
        }
    }

    private func showAgain() { if let call { show(call) } }

    /// Says who of those added from here did not come.
    func heardBack(_ c: RingCall) {
        guard !added.isEmpty else { return }
        let over = c.settled(added)
        for o in over { added[o.id] = nil }
        if let words = CallWords.didNotCome(over) { say(words) }
    }
}
