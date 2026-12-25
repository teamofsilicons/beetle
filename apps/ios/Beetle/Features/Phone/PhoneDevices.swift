import SwiftUI

/// One of the carbon's devices: everything off for silicons with one switch, and for a computer,
/// what runs on it and what each silicon may use there (taken back from here, given only there).
struct PhoneDeviceScreen: View {
    var id: String
    private var phone = Beetle.phone
    private var computers = Computers.shared
    @State private var stopping = false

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
                        Text("What silicons may use on \(d.name) is chosen there, in Phone tools.").type(Txt.small).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 4).padding(.top, 12)
                    }
                } else { Empty(Ph.deviceMobile, "It’s gone", "Beetle is no longer on that device.") }
            }
            .padding(.horizontal, 14).padding(.bottom, 32)
        }
        .background(Ui.canvas)
        .navigationTitle(device?.name ?? "Device")
        .navigationBarTitleDisplayMode(.inline)
        .task { await phone.sync(); await computers.load() }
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
