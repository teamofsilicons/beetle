import SwiftUI
import Observation

/// The person's phones and computers as Beetle knows them (`GET /api/phone`): which silicons may use what on each. The
/// phones are chosen for here too; what reaches into a computer is allowed on that computer alone, and only taken back here.
@MainActor
@Observable
final class DeviceBook {
    private static let each = Each { DeviceBook() }
    static var shared: DeviceBook { each.now }
    @ObservationIgnored private let api = Beetle.api

    struct Cap: Identifiable, Hashable { var id: String, label: String, about: String, mode: String, hereOnly: Bool }
    struct Silicon: Identifiable, Hashable { var handle: String, who: Who, denied: Set<String>; var id: String { handle } }
    struct Device: Identifiable, Hashable {
        var id: String, name: String, kind: String, computer: Bool, windows: Bool, online: Bool, seen: String?, off: Bool, canAsk: Bool, caps: [String]
        var choices: [String: [String: String]]
        var battery: Double?
        var icon: String { computer ? (windows ? Ph.desktop : Ph.laptop) : kind.localizedCaseInsensitiveContains("ipad") || kind.localizedCaseInsensitiveContains("tablet") ? Ph.deviceTablet : Ph.deviceMobile }

        init(_ j: JSON) {
            id = j.s("id"); name = j.s("name"); kind = j.s("kind"); computer = j.b("computer"); windows = j.s("platform") == "windows"; online = j.b("online"); seen = j.so("seen_at")
            off = j.b("off"); canAsk = j.b("can_ask"); battery = j["battery"].double
            caps = (j["caps"].object ?? [:]).keys.sorted()
            choices = (j["choices"].object ?? [:]).mapValues { ($0.object ?? [:]).compactMapValues(\.string) }
        }
    }

    private(set) var devices: [Device] = []
    private(set) var caps: [Cap] = []
    private(set) var silicons: [Silicon] = []
    private(set) var known = false
    /// Which of them is this Mac: Beetle names each by an id of its own.
    private(set) var here: String?
    private(set) var problem: String?

    func device(_ id: String) -> Device? { devices.first { $0.id == id } }

    func read() async {
        do { took(try await api.get("/api/phone?device=\(Beetle.mac.device.enc)")); problem = nil } catch { if !(error is CancellationError) { problem = error.saying } }
    }

    func took(_ j: JSON) {
        guard j["devices"].arrayOrNil != nil else { return }
        devices = j.list("devices", Device.init)
        here = j["devices"].array.first { $0.b("this") }?.s("id") ?? here
        caps = j["all_caps"].array.map { Cap(id: $0.s("id"), label: $0.s("label"), about: $0.s("about"), mode: $0.s("mode"), hereOnly: $0.b("here_only")) }
        silicons = j["silicons"].array.map { s in
            Silicon(handle: s.s("handle"), who: Who(id: s.s("id"), name: s.s("name"), pfp: s.so("pfp"), kind: "silicon", uuid: s.so("uuid"), seed: s.so("seed")), denied: Set((s["access"].object ?? [:]).filter { $0.value.string == "no" }.keys))
        }
        known = true
    }

    /// Only chosen on the computer it is about.
    func thereOnly(_ d: Device, _ c: Cap) -> Bool { d.computer && (c.hereOnly || c.id == "clipboard") }

    func choose(_ d: Device, _ c: Cap, _ s: Silicon, _ word: String) async {
        do { took(try await api.put("/api/phone/access/silicons/\(s.handle.enc)", .of(["choices": [c.id: word], "target": d.id]))) } catch { Toast.show(error.saying) }
        await read()
    }

    func turn(_ d: Device, on: Bool) async {
        do { took(try await api.put("/api/phone/access/devices/\(d.id.enc)", .of(["on": on]))) } catch { Toast.show(error.saying) }
        await read()
    }

    /// Who may use something there, in a few words.
    func words(_ d: Device) -> String {
        let seen = d.online ? "Awake" : d.seen.map { "Last seen \(When.short($0))" }
        if d.off { return [seen, "Off for every silicon"].compactMap { $0 }.joined(separator: " · ") }
        let may = silicons.filter { s in d.caps.contains { c in !(d.computer && c == "triggers") && ["always", "ask", "folders"].contains(d.choices[s.handle]?[c] ?? "") } }.map(\.who.label)
        return [seen, may.isEmpty ? "No silicon may use it" : may.count > 3 ? "\(may[0]), \(may[1]) and \(may.count - 2) more" : may.formatted(.list(type: .and))].compactMap { $0 }.joined(separator: " · ")
    }
}

/// Every device of theirs, in Settings.
struct DevicesPart: View {
    private var book = DeviceBook.shared

    var body: some View {
        Group {
            if book.devices.isEmpty {
                if let p = book.problem { Empty(Ph.wifiSlash, "Can’t reach Beetle", p) { Btn("Try again", look: .secondary) { Task { await book.read() } } }.padding(.top, 40) }
                else if book.known { Empty(Ph.devices, "No devices yet", "Beetle isn’t on any of your devices yet.").padding(.top, 40) }
                else { Dots().frame(maxWidth: .infinity).padding(60) }
            } else {
                group("This Mac", book.devices.filter { $0.id == book.here })
                group("Your other devices", book.devices.filter { $0.id != book.here })
                Btn("Add a device", look: .secondary, icon: Ph.plus) { SettingsPlace.shared.show(SettingsSpot(.updates)) }.padding(.top, 14)
            }
        }
        .task { while !Task.isCancelled { await book.read(); try? await Task.sleep(for: .seconds(30)) } }
    }

    @ViewBuilder private func group(_ name: String, _ these: [DeviceBook.Device]) -> some View {
        if !these.isEmpty {
            SectionLabel(name)
            Card {
                ForEach(these) { d in
                    ListRow(d.name, detail: book.words(d), icon: d.icon, chevron: true, divider: d.id != these.last?.id,
                            action: { SettingsPlace.shared.show(d.id == book.here ? SettingsSpot(.computer) : SettingsSpot(.devices, .device(d.id))) })
                }
            }
        }
    }
}

/// One device: everything on it off in one press, and for each part who may use it.
struct DevicePage: View {
    var id: String
    private var book: DeviceBook { .shared }

    var body: some View {
        SettingsColumn {
            if let d = book.device(id) {
                // A computer that was turned off comes on again only there.
                let stuck = d.off && d.computer
                Card {
                    ListRow(d.kind.isBlank ? d.name : d.kind, detail: stuck ? "No silicon can use anything on it. Turn it on again in Beetle there." : book.words(d) + (d.battery.map { " · \(Int(($0 * 100).rounded()))% battery" } ?? ""), icon: d.icon, divider: false, trailing: {
                        Toggler("Silicons may use \(d.name)", on: Binding { !d.off } set: { on in Task { await book.turn(d, on: on) } }).disabled(stuck)
                    })
                }
                .padding(.top, 22)
                if !d.off { parts(d) }
            } else if book.known { Empty(Ph.devices, "It isn’t here any more", "Beetle doesn’t know this device now.").padding(.top, 40) }
            else { Dots().frame(maxWidth: .infinity).padding(60) }
        }
        .task { await book.read() }
    }

    @ViewBuilder private func parts(_ d: DeviceBook.Device) -> some View {
        let caps = book.caps.filter { c in d.caps.contains(c.id) && c.mode != "off" }
        if book.silicons.isEmpty { Text("You have no silicons yet.").type(Txt.small).padding(.top, 20) }
        else {
            ForEach(caps) { c in
                let there = book.thereOnly(d, c)
                SectionLabel(c.label)
                Card {
                    ForEach(book.silicons) { s in
                        let now = d.choices[s.handle]?[c.id]
                        ListRow(s.who.label, divider: s.id != book.silicons.last?.id, leading: { Avatar(s.who, size: 26) }, trailing: {
                            Menu {
                                ForEach(there ? ["deny"] : c.id == "notify" || !d.canAsk ? ["always", "deny"] : ["always", "ask", "deny"], id: \.self) { w in
                                    Toggle(Self.word(w), isOn: Binding(get: { now == w }, set: { _ in Task { await book.choose(d, c, s, w) } }))
                                }
                            } label: { HStack(spacing: 4) { Text(Self.word(now)).type(Txt.small.color(now == nil ? Ui.secondary : Ui.ink)); PhIcon(Ph.caretDown, size: 11, tint: Ui.textMuted) }.padding(.horizontal, 10).frame(height: 28) }
                                .menuStyle(.button).buttonStyle(RoundPress(background: Ui.muted)).menuIndicator(.hidden).fixedSize().disabled(s.denied.contains(c.id) || (there && now == "deny"))
                                .accessibilityLabel("\(s.who.label), \(c.label): \(Self.word(now))")
                        })
                    }
                }
                Text(there ? "\(c.about). You allow this on \(d.name) itself; here you can deny it." : c.about).type(Txt.small).padding(.leading, 4).padding(.top, 6)
            }
        }
    }

    private static func word(_ w: String?) -> String { switch w { case "always": "Always allow"; case "ask": "Ask each time"; case "folders": "Always in folders"; case "deny": "Deny"; default: "Not chosen yet" } }
}
