import SwiftUI

// One of the carbon's silicons that Silicon Accounts knows already, brought into this Home instead of making a new one
// (web/create.js, reviewPage). Beetle needs its key to run it: the one it has, one the carbon kept, or a new one.

struct BringSilicon: View {
    private let api = Beetle.api
    /// The silicon once it is here, or nil when nothing was brought.
    var done: (SiliconSpec?) -> Void
    /// Asked for from Settings: the page that makes silicons opens with this over it.
    @MainActor static var wanted = false
    @State private var items: [JSON]?
    @State private var problem: String?
    @State private var picked: JSON?
    @State private var way = Way.have
    @State private var key = ""
    @State private var sure = false
    @State private var busy = false
    enum Way: Hashable { case saved, have, fresh }

    var body: some View {
        PageSheet(picked.map { $0.so("display_name")?.nilIfBlank ?? $0.s("id") } ?? "Bring a silicon", done: "Cancel") {
            VStack(alignment: .leading, spacing: 14) {
                if let picked { how(picked) } else if let problem {
                    Empty(Ph.wifiSlash, "They can’t be read", problem) { Btn("Try again", look: .secondary) { Task { await load() } } }
                } else if let items {
                    if items.isEmpty { Empty(Ph.robot, "None to bring", "Every silicon you look after is one you would make here.") } else {
                        Text("Choose a silicon you look after. It moves into your Home only once you say so.").type(Txt.body.color(Ui.secondary))
                        Card {
                            ForEach(items, id: \.self) { s in
                                let who = Who(id: s.s("id"), name: s.so("display_name") ?? s.s("id"), pfp: s.so("pfp_url"), kind: "silicon", uuid: s.so("uuid"))
                                ListRow(who.label, detail: who.id + (s.b("here") ? " · In your Home" : ""), chevron: true, divider: s != items.last, action: {
                                    Feel.tap()
                                    way = s.b("here") ? .saved : .have
                                    withAnimation(.snappy(duration: 0.2)) { picked = s }
                                }, leading: { Avatar(who, size: 38) })
                            }
                        }
                    }
                } else { Dots().frame(maxWidth: .infinity).padding(40) }
            }
            .padding(16)
        }
        .task { await load() }
    }

    @ViewBuilder private func how(_ p: JSON) -> some View {
        Text("Beetle needs its key (its STK) to run \(p.s("id")).").type(Txt.body.color(Ui.secondary))
        Card {
            if p.b("here") { choice(.saved, "Use the key Beetle has", nil) }
            choice(.have, "I have its key", "It begins with stk-")
            choice(.fresh, "Make a new key", "Every earlier key stops working", last: true)
        }
        if way == .have {
            HStack(spacing: 8) {
                SecureField("", text: $key, prompt: Text("stk-…").foregroundStyle(Ui.faint)).type(Txt.mono).tint(Ui.accent).autocorrectionDisabled().asTyped()
                    .padding(.horizontal, 12).frame(minHeight: 46).background(Ui.muted, in: Shapes.control).accessibilityLabel("Its key")
                PasteButton(payloadType: String.self) { got in if let k = got.first { Task { @MainActor in key = k.trimmingCharacters(in: .whitespacesAndNewlines) } } }
                    .labelStyle(.iconOnly).buttonBorderShape(.roundedRectangle(radius: Ui.rControl)).tint(Ui.secondary)
            }
        }
        if way == .fresh {
            VStack(alignment: .leading, spacing: 10) {
                Text("This signs it out everywhere. Other copies of it stop working until they get the new key, also if bringing it here fails.").type(Txt.body.color(Ui.coral.ink))
                HStack { Text("Sign it out everywhere else").type(Txt.label); Spacer(); Toggler("Sign it out everywhere else", on: $sure) }
            }
            .padding(12).background(Ui.coral.tint, in: Shapes.container)
        }
        if let problem { Text(verbatim: problem).type(Txt.small.color(Ui.danger)) }
        Btn("Bring it here", look: .primary, busy: busy, big: true, stretch: true) { bring(p) }.disabled(way == .have && key.isBlank || way == .fresh && !sure)
        Btn("Pick another", look: .ghost, stretch: true) { withAnimation(.snappy(duration: 0.2)) { picked = nil }; problem = nil; key = ""; sure = false }.disabled(busy)
    }

    private func choice(_ w: Way, _ title: String, _ detail: String?, last: Bool = false) -> some View {
        ListRow(title, detail: detail, divider: !last, action: { Feel.tick(); way = w; problem = nil }, trailing: {
            PhIcon(way == w ? Ph.radioButton : Ph.circle, size: 22, tint: way == w ? Ui.accent : Ui.borderStrong)
        })
        .accessibilityAddTraits(way == w ? .isSelected : [])
    }

    private func load() async {
        problem = nil
        do { items = try await api.get("/api/accounts/silicons")["items"].array.filter { $0.so("uuid") != nil } } catch { if !(error is CancellationError) { problem = error.saying } }
    }

    private func bring(_ p: JSON) {
        busy = true; problem = nil
        let id = p.s("id"), mine = Beetle.repo.silicons.first { $0.id == id }
        Task {
            defer { busy = false }
            do {
                let s = SiliconSpec(try await api.post("/api/silicons/adopt", .of([
                    "handle": id.hasPrefix("si:") ? String(id.dropFirst(3)) : id, "uuid": p.so("uuid"), "here": mine?.stage != nil, "confirm": id,
                    "saved": way == .saved ? true : nil, "rotate": way == .fresh ? true : nil, "stk": way == .have ? key.trimmingCharacters(in: .whitespacesAndNewlines) : nil])))
                key = ""
                Feel.success()
                await Beetle.repo.loadSilicons()
                done(s)
            } catch { Feel.warn(); problem = error.saying }
        }
    }
}

/// On the page that looks a silicon over before it starts: its apps, which can still be changed.
struct ReviewApps: View {
    private let api = Beetle.api
    var spec: SiliconSpec
    @State private var busy = false
    private var now: SiliconSpec { Beetle.repo.silicon(spec.handle) ?? spec }
    /// It has apps of its own already. Until then it is to get the usual ones.
    private var own: Bool { !now.raw["base"].isNull && now.raw["base"].bool != false || now.raw["appsPicked"].bool || now.stage == "deployed" }

    var body: some View {
        let apps = now.raw.strings("apps")
        ListRow("Apps", detail: own ? (apps.isEmpty ? "Only messages, calls and files" : apps.map(SiliconWords.app).joined(separator: ", ")) : "The usual ones", icon: Ph.squaresFour, chevron: true, action: { open() }, trailing: { if busy { Dots(dot: 4) } })
    }

    private func open() {
        guard !busy else { return }
        if own { Beetle.nav.go(.siliconApps(spec.handle)); return }
        // The usual ones become its own first, so that one added or taken away is counted from them.
        busy = true
        Task {
            defer { busy = false }
            do {
                let b = try await api.get("/api/blueprint")["apps"]
                let core = Set(b.strings("core")), all = b.strings("default").filter { !core.contains($0) }
                let own = now.raw.strings("apps")
                let got = try await api.patch("/api/silicons/\(spec.handle.enc)", .of(["apps": JSON.array((all + own.filter { !all.contains($0) }).map(JSON.string))]))
                if got.so("handle") != nil { Beetle.repo.took(SiliconSpec(got)) }
                Beetle.nav.go(.siliconApps(spec.handle))
            } catch { Toast.show(error.saying) }
        }
    }
}
