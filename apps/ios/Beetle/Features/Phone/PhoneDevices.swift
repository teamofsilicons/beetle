import SwiftUI

/// One of the carbon's devices: everything off for silicons with one switch, and for a computer,
/// what runs on it and what each silicon may use there (taken back from here, given only there).
struct PhoneDeviceScreen: View {
    var id: String
    private var phone = Beetle.phone
    private var computers = Computers.shared
    @State private var stopping = false
    /// The silicon whose choices on this computer are open.
    @State private var choosing: PhoneSilicon?

    init(id: String) { self.id = id }

    private var device: PhoneDevice? { phone.state.devices.first { $0.id == id } ?? computers.state.computer(id) }

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                if let d = device {
                    Card {
                        ListRow("Silicons may use it", detail: d.off ? (d.computer ? "Off. Turn it on again in Beetle on \(d.name)" : "Off for all of them") : "What each one may use is yours to choose",
                                icon: d.computer ? computerIcon(d) : Ph.deviceMobile, divider: false, trailing: {
                            Toggle("Silicons may use it", isOn: Binding(get: { !d.off }, set: { on in
                                Feel.tick()
                                Task { await phone.setDevice(d.id, on: on); await computers.load() }
                            })).labelsHidden().tint(Ui.accent).disabled(d.off && d.computer)
                        })
                    }
                    .padding(.top, 14)
                    if d.computer { computer(d) } else if !d.this {
                        Text("What silicons may use on \(d.name) is chosen there, in Settings, What silicons may do.").type(Txt.small).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 4).padding(.top, 12)
                    }
                } else { Empty(Ph.deviceMobile, "It’s gone", "Beetle is no longer on that device.") }
            }
            .padding(.horizontal, 14).padding(.bottom, 32)
        }
        .background(Ui.canvas)
        .navigationTitle(device?.name ?? "Device")
        .navigationBarTitleDisplayMode(.inline)
        .task { await phone.sync(); await computers.load() }
        .beetleSheet(item: $choosing) { ComputerChoicesSheet(device: id, handle: $0.handle) }
    }

    @ViewBuilder private func computer(_ d: PhoneDevice) -> some View {
        let going = (computers.state.asking + computers.state.going).filter { $0.computer == d.id }
        if !going.isEmpty {
            SectionLabel("Running now")
            Card { ForEach(Array(going.enumerated()), id: \.element.id) { i, w in ComputerWorkRow(work: w, divider: i < going.count - 1) } }
            Btn("Stop everything on it", look: .danger, icon: Ph.stop, busy: stopping, stretch: true) {
                stopping = true
                Task { await computers.stopAll(d.id); stopping = false }
            }
            .padding(.top, 10)
        }
        if d.choices != nil { choices(d) } else { allowed(d) }
    }

    /// Each silicon, and what it may use there; a tap opens its choices.
    private func choices(_ d: PhoneDevice) -> some View {
        let on = Dictionary(phone.state.allowed(on: d).map { ($0.silicon.handle, $0.parts) }, uniquingKeysWith: { a, _ in a }), all = phone.state.silicons
        return VStack(spacing: 0) {
            SectionLabel("What your silicons may use")
            Card {
                if all.isEmpty { ListRow("No silicons yet", detail: "Your own silicons show here", icon: Ph.robot, divider: false) }
                ForEach(Array(all.enumerated()), id: \.element.handle) { i, s in
                    ListRow(s.name.isBlank ? s.handle : s.name, detail: on[s.handle].map { PhoneWords.capWords($0, phone.state.parts) } ?? "Nothing yet", chevron: true, divider: i < all.count - 1,
                            action: { Feel.tap(); choosing = s }, leading: { Avatar(s.who, size: 34) })
                }
            }
        }
    }

    /// From a Beetle that knows no choices: who was allowed what, to take back.
    @ViewBuilder private func allowed(_ d: PhoneDevice) -> some View {
        let allowed = phone.state.allowed(on: d), names = phone.state.parts
        SectionLabel("Allowed on it")
        Card {
            if allowed.isEmpty { ListRow("Nobody yet", detail: "A silicon asks, and you allow it on \(d.name)", icon: Ph.robot, divider: false) }
            ForEach(Array(allowed.enumerated()), id: \.element.silicon.handle) { i, row in
                let (s, on) = row
                ListRow(s.name.isBlank ? s.handle : s.name, detail: PhoneWords.capWords(on, names), divider: i < allowed.count - 1, leading: { Avatar(s.who, size: 34) }, trailing: {
                    // Taken back part by part, or all of it.
                    Menu {
                        ForEach(on, id: \.self) { cap in Button("Turn off \(PhoneWords.label(cap, names))") { take(s, [cap], d) } }
                        if on.count > 1 { Button("Turn all of it off", role: .destructive) { take(s, on, d) } }
                    } label: { Text("Change").type(Txt.label.color(Ui.accent)).padding(.vertical, 8) }
                })
            }
        }
    }

    private func take(_ s: PhoneSilicon, _ caps: [String], _ d: PhoneDevice) {
        Feel.tick()
        Task { await phone.takeBack(s.handle, caps, on: d.id); await computers.load() }
    }
}

/// What one silicon may do with each part of a computer. Only Deny can be chosen from here.
private struct ComputerChoicesSheet: View {
    var device: String
    var handle: String
    private var phone: Phone { Beetle.phone }

    var body: some View {
        if let d = phone.state.devices.first(where: { $0.id == device }), let s = phone.state.silicons.first(where: { $0.handle == handle }) {
            let parts = PhoneWords.ordered(d.caps.keys.sorted())
            VStack(alignment: .leading, spacing: 0) {
                Text("\(s.name.isBlank ? s.handle : s.name) on \(d.name)").type(Txt.title).padding(.horizontal, 20)
                Text("You can deny a part from here. Anything else you choose on \(d.name).").type(Txt.small).padding(.horizontal, 20).padding(.top, 4).padding(.bottom, 8)
                ForEach(Array(parts.enumerated()), id: \.element) { i, cap in
                    PhoneChoiceRow(title: PhoneWords.label(cap, phone.state.parts), detail: phone.state.parts.contains { $0.id == cap && $0.mode == "off" } ? "Off for every silicon" : nil,
                                   choice: d.choices?[handle]?[cap], options: PhoneWords.choices(cap, computer: true), elsewhere: d.name, divider: i < parts.count - 1,
                                   onPick: { v in Feel.tick(); Task { await phone.setChoice(handle, cap, v, on: d.id); await Computers.shared.load() } },
                                   leading: { PhIcon(phoneCapIcon(cap), size: 20, tint: Ui.secondary) })
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// The album silicons may see (where iOS lets Beetle see all photos), or the way to iOS's own list
/// of picked ones. Never the whole library.
struct PhonePhotosChoice: View {
    @State private var albums: [(id: String, title: String, count: Int)] = []
    @State private var picked = PhoneParts.album
    @State private var limited = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(limited ? "Photos you picked" : "The album they see").type(Txt.label).padding(.top, 18)
            if limited {
                Text("Silicons see only the photos you picked for Beetle.").type(Txt.small).padding(.top, 4)
                Btn("Choose photos", look: .secondary, stretch: true) { if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) } }.padding(.top, 10)
            } else {
                Card {
                    ForEach(Array(albums.enumerated()), id: \.element.id) { i, a in
                        ListRow(a.title, detail: "\(a.count)", icon: Ph.image, divider: i < albums.count - 1, action: { Feel.tick(); picked = picked == a.id ? nil : a.id; PhoneParts.album = picked }, trailing: {
                            if picked == a.id { PhIcon(Ph.check, size: 18, tint: Ui.accent) }
                        })
                    }
                    if albums.isEmpty { ListRow("No albums yet", detail: "Make one in Photos with what silicons may see", icon: Ph.image, divider: false) }
                }
                .padding(.top, 8)
            }
        }
        .padding(.horizontal, 20)
        .task {
            guard PhoneParts.state("photos") == "on" else { return }
            limited = PhoneParts.limited
            albums = PhoneParts.albums()
        }
    }
}
