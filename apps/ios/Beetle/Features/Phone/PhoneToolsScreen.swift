import SwiftUI
import UIKit

/// What this phone does for the carbon's silicons, and who may use which part of it.
struct PhoneToolsScreen: View {
    private var phone = Beetle.phone
    @Environment(\.scenePhase) private var scene
    @State private var cap: PhoneCap?
    @State private var naming = false
    @State private var alarms = PhoneClock.allowed
    @State private var removing: String?

    private var state: PhoneState { phone.state }
    private var can: PhoneCan { phone.can }
    /// The parts of this phone; a computer's own are on that computer's page.
    private var caps: [PhoneCap] { state.caps.filter { !$0.hereOnly } }
    private var me: PhoneDevice? { state.devices.first(where: \.this) }
    private var setup: PhoneSetup { phone.setup }

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                Text("Your silicons can use this \(PhoneWords.device): notify you, ask you things you answer with a tap, and remind you by place, time or Wi-Fi. \(state.chooses ? "Choose below what each may do. What you have not chosen yet, a silicon asks for first." : PhoneWords.asksFirst(state.caps))")
                    .type(Txt.small).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 4).padding(.top, 14)
                if let me {
                    Card {
                        ListRow("Silicons may use this \(PhoneWords.device)", detail: me.off ? "Off for all of them" : nil, icon: Ph.power, divider: false, trailing: {
                            Toggle("Silicons may use this \(PhoneWords.device)", isOn: Binding(get: { !me.off }, set: { on in Feel.tick(); Task { await phone.setDevice(me.id, on: on) } })).labelsHidden().tint(Ui.accent)
                        })
                    }
                    .padding(.top, 14)
                }
                SectionLabel("What Beetle may do")
                allowed
                if !caps.isEmpty {
                    // Part by part: who has it, in a few words; a tap opens its list.
                    SectionLabel("What your silicons may use")
                    Card {
                        ForEach(Array(caps.enumerated()), id: \.element.id) { i, c in
                            ListRow(c.label, detail: PhoneWords.whoHas(c, state.silicons), icon: phoneCapIcon(c.id), chevron: true, divider: i < caps.count - 1) {
                                Feel.tap()
                                cap = c
                            }
                        }
                    }
                } else {
                    // A Beetle from before that: one switch per silicon.
                    SectionLabel("Silicons")
                    Card {
                        if state.silicons.isEmpty { ListRow("No silicons yet", detail: "Your own silicons show here", icon: Ph.robot, divider: false) }
                        ForEach(Array(state.silicons.enumerated()), id: \.element.handle) { i, s in
                            ListRow(s.name.isBlank ? s.id : s.name, detail: s.allowed ? "Can use this \(PhoneWords.device)" : "Can’t use this \(PhoneWords.device)", divider: i < state.silicons.count - 1,
                                    leading: { Avatar(s.who, size: 34) },
                                    trailing: { Toggle("", isOn: Binding(get: { s.allowed }, set: { on in Task { await phone.allow(s.handle, on) } })).labelsHidden() })
                        }
                    }
                }
                others
                SectionLabel("Places")
                places
                SectionLabel("Rules")
                rules
                Text("Silicons set these with beetle-interface phone. Rules work offline too: what they show appears on time, and silicons hear of it once Beetle is awake and online.")
                    .type(Txt.tiny).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 4).padding(.top, 10)
            }
            .padding(.horizontal, 14).padding(.bottom, 32)
        }
        .background(Ui.canvas)
        .navigationTitle("Phone tools")
        .navigationBarTitleDisplayMode(.inline)
        .task { await phone.sync() }
        // Read again whenever the page comes back (from Settings, say), or a step was taken.
        .onChange(of: scene) { _, now in if now == .active { refresh() } }
        .onChange(of: setup.tick) { refresh() }
        .beetleSheet(item: $cap) { PhoneCapSheet(id: $0.id) }
        .beetleSheet(isPresented: $naming) { PhonePlaceSheet { naming = false } }
    }

    /// Their other devices, each with a page of its own.
    @ViewBuilder private var others: some View {
        let rest = state.devices.filter { !$0.this }
        if !rest.isEmpty {
            SectionLabel("Other devices")
            Card {
                ForEach(Array(rest.enumerated()), id: \.element.id) { i, d in
                    ListRow(d.name, detail: ComputersScreen.words(d), icon: d.computer ? computerIcon(d) : Ph.deviceMobile, chevron: true, divider: i < rest.count - 1) { Feel.tap(); Beetle.nav.go(.device(d.id)) }
                }
            }
        }
    }

    private func refresh() {
        alarms = PhoneClock.allowed
        Task { await phone.readCan() }
    }

    private func settings(_ address: String = UIApplication.openSettingsURLString) {
        if let url = URL(string: address) { UIApplication.shared.open(url) }
    }

    // ---------- what iOS lets Beetle do ----------

    private var allowed: some View {
        Card {
            ListRow("Notifications", detail: can.notify ? "On" : "Off", icon: Ph.bell, trailing: {
                Toggle("", isOn: Binding(get: { can.notify }, set: { on in
                    Feel.tap()
                    if on { setup.run(["notify"]) } else { settings(UIApplication.openNotificationSettingsURLString) }
                })).labelsHidden()
            })
            ListRow("Location", detail: locationWords, icon: Ph.mapPin, trailing: {
                switch can.location {
                case "off": Btn("Allow", look: .secondary) { setup.run(["location"]) }
                case "foreground": Btn("All the time", look: .secondary) { setup.run(["location"]) }
                default: if can.locationOn { Badge("On", tone: Ui.green) } else { Btn("Turn on", look: .secondary) { setup.run(["location"]) } }
                }
            })
            // To iOS, the name of the Wi-Fi network is where the phone is: it takes precise location, all the time.
            ListRow("Wi-Fi", detail: wifiWords, icon: Ph.wifiHigh, trailing: {
                if can.wifi { Badge("On", tone: Ui.green) } else { Btn("Allow", look: .secondary) { setup.run(["wifi"]) } }
            })
            ListRow("Bluetooth", detail: "\(PhoneWords.os) tells Beetle only of audio devices, and only while Beetle is awake: rules fire when it next looks", icon: Ph.bluetooth, trailing: {
                Badge("Limited", tone: Ui.amber)
            })
            ListRow("Alarms and timers", detail: !PhoneClock.rings ? "A notification that rings at the time. Real alarms need iOS 26" : alarms ? "Set with a tap when a silicon offers one" : "\(PhoneWords.os) asks the first time you set one", icon: Ph.alarm, divider: false, trailing: {
                if alarms { Badge("On", tone: Ui.green) }
                else if PhoneClock.refused { Btn("Settings", look: .secondary) { settings() } }
                else { Btn("Allow", look: .secondary) { Task { alarms = await PhoneClock.ask(); NotifyKit.alarmsOK = alarms } } }
            })
        }
    }

    private var locationWords: String {
        if !can.locationOn { return "Location Services are off for the whole \(PhoneWords.device)" }
        switch can.location {
        case "always": return can.places ? "All the time: places work" : "All the time. This \(PhoneWords.device) can’t watch places"
        case "foreground": return "Only while Beetle is open: places need all the time"
        default: return "Off"
        }
    }

    private var wifiWords: String {
        if can.wifi { return phone.wifi.map { "Connected to \($0)" } ?? "Rules know which network you join or leave" }
        return "For rules like “when I get home”. Needs precise location, all the time"
    }

    // ---------- places ----------

    private var places: some View {
        Card {
            ForEach(state.places) { p in
                ListRow(p.name.prefix(1).uppercased() + p.name.dropFirst(), detail: "Within \(Int(p.radius)) m" + (savedBy(p).map { " · saved by \($0)" } ?? ""), icon: Ph.mapPin, trailing: {
                    IconBtn(Ph.trash, "Remove \(p.name)", tint: Ui.textMuted, size: 36) {
                        Feel.tap()
                        Task { await phone.removePlace(p.name) }
                    }
                })
            }
            ListRow("Save where I am as a place", icon: Ph.plus, iconTint: Ui.accent, divider: false) {
                Feel.tap()
                if can.location == "off" { setup.run(["location"]) } else { naming = true }
            }
        }
    }

    /// Who saved it, by name: one of their silicons, or no word when it was them.
    private func savedBy(_ p: Place) -> String? {
        guard let id = p.setBy, id != Beetle.repo.me?.account?.id else { return nil }
        return state.silicons.first { $0.id == id }?.name.nilIfBlank ?? id
    }

    // ---------- rules ----------

    private var rules: some View {
        Card {
            if state.rules.isEmpty {
                ListRow("No rules yet", detail: "Ask a silicon: “remind me about my meeting when I reach the office”", icon: Ph.lightning, divider: false)
            }
            ForEach(Array(state.rules.enumerated()), id: \.element.id) { i, r in
                let who = r.who?.label ?? state.silicons.first { $0.id == r.silicon || $0.handle == r.handle }?.name.nilIfBlank
                let words = r.says ?? PhoneWords.rule(r)
                ListRow(r.label.isBlank ? (r.notifyTitle?.nilIfBlank ?? words) : r.label,
                        detail: [words, who, PhoneWords.late(r)].compactMap { $0 }.joined(separator: " · "),
                        icon: ruleIcon(r), divider: i < state.rules.count - 1, trailing: {
                    HStack(spacing: 4) {
                        Toggle("", isOn: Binding(get: { !r.paused }, set: { on in
                            Feel.tick()
                            Task { await phone.pauseRule(r.id, !on) }
                        })).labelsHidden().accessibilityLabel(r.paused ? "Paused" : "On")
                        IconBtn(Ph.trash, "Remove rule", tint: Ui.textMuted, size: 36) {
                            Feel.tap()
                            Task { await phone.removeRule(r.id) }
                        }
                    }
                })
            }
        }
    }

    private func ruleIcon(_ r: Rule) -> String {
        switch r.when.kind {
        case "place", "near": return Ph.mapPin
        case "bluetooth": return Ph.bluetooth
        case "wifi": return Ph.wifiHigh
        case "all", "any", "not": return Ph.lightning
        case "battery", "charging": return Ph.batteryHigh
        case "app": return Ph.appWindow
        case "signal": return Ph.pulse
        default: return Ph.clock
        }
    }
}

private struct PhonePlaceSheet: View {
    var onDone: () -> Void
    @State private var name = ""
    @State private var busy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("Name this place").type(Txt.title)
            Text("Where this \(PhoneWords.device) is now, within about 150 m.").type(Txt.small).padding(.top, 4)
            Field($name, "Home, office, gym…", icon: Ph.mapPin, submit: .done) { save() }.padding(.top, 12)
            Btn("Save", look: .accent, busy: busy, big: true, stretch: true) { save() }
                .disabled(name.isBlank || busy).opacity(name.isBlank ? 0.5 : 1)
                .padding(.top, 14)
        }
        .padding(.horizontal, 20).padding(.bottom, 8)
        .onChange(of: name) { _, v in if v.count > 40 { name = String(v.prefix(40)) } }
    }

    private func save() {
        let n = name.trimmingCharacters(in: .whitespaces).lowercased()
        guard !n.isEmpty, !busy else { return }
        busy = true
        Task {
            let problem = await Beetle.phone.placeHere(n)
            busy = false
            if let problem { Feel.warn(); Toast.show(problem) } else { Feel.success(); Toast.show("Saved “\(n)”"); onDone() }
        }
    }
}

private let phoneModes = [("list", "Allow list"), ("all", "Everyone"), ("off", "Off")]

/// One part of the phone: who it is open to (its allow list, everyone, or off), and each silicon as
/// allowed, asking first, or blocked. Allowing here goes on to iOS's steps for the part.
private struct PhoneCapSheet: View {
    var id: String
    private var phone = Beetle.phone

    init(id: String) { self.id = id }

    var body: some View {
        if let cap = phone.state.caps.first(where: { $0.id == id }) {
            VStack(alignment: .leading, spacing: 0) {
                Text(cap.label).type(Txt.title).padding(.horizontal, 20)
                if !cap.about.isBlank { Text(cap.about).type(Txt.small).padding(.horizontal, 20).padding(.top, 4) }
                if let limit = PhoneWords.limits(cap.id) { Text(limit).type(Txt.small).padding(.horizontal, 20).padding(.top, 4) }
                if !phone.state.chooses {
                    PhoneSegmented(options: phoneModes, picked: cap.mode, stretch: true) { mode in
                        Task { await phone.setMode(cap.id, mode) }
                        if mode == "all" { phone.setup.run([cap.id]) }
                    }
                    .padding(.horizontal, 20).padding(.top, 14)
                    Text(PhoneWords.modeWords(cap.mode)).type(Txt.tiny).padding(.horizontal, 20).padding(.top, 8).padding(.bottom, 10)
                } else if cap.mode == "off" {
                    // Turned off for all of them before there was a choice for each.
                    Text("It’s off for every silicon.").type(Txt.small).padding(.horizontal, 20).padding(.top, 14)
                    Btn("Turn it on", look: .secondary, stretch: true) { Feel.tap(); Task { await phone.setMode(cap.id, "list") } }.padding(.horizontal, 20).padding(.top, 10)
                }
                if cap.mode != "off" {
                    ForEach(Array(phone.state.silicons.enumerated()), id: \.element.handle) { i, s in
                        let name = s.name.isBlank ? s.handle : s.name, divider = i < phone.state.silicons.count - 1
                        if phone.state.chooses {
                            PhoneChoiceRow(title: name, choice: s.choices?[cap.id], options: PhoneWords.choices(cap.id), divider: divider,
                                           onPick: { choose(s.handle, cap.id, $0) }, leading: { Avatar(s.who, size: 34) })
                        } else {
                            // Open to everyone, a silicon is in unless it is blocked: asking first means nothing then.
                            PhoneAccessRow(title: name, divider: divider,
                                           options: PhoneWords.marks(mode: cap.mode), picked: PhoneWords.picked(mode: cap.mode, mark: s.access[cap.id]),
                                           onPick: { v in
                                               Task { await phone.setAccess(s.handle, cap.id, PhoneWords.mark(mode: cap.mode, picked: v)) }
                                               if v == "yes" { phone.setup.run([cap.id]) }
                                           }, leading: { Avatar(s.who, size: 34) })
                        }
                    }
                    if cap.id == "photos", phone.can.parts["photos"] == "on" { PhonePhotosChoice() }
                    // iOS says no for now, though a silicon was let in: the way to turn it on.
                    if !PhoneWords.lacking([cap.id], phone.can).isEmpty, phone.opened(cap.id) {
                        Btn("Turn on \(cap.label) for Beetle", look: .secondary, stretch: true) { phone.setup.run([cap.id]) }.padding(.horizontal, 20).padding(.top, 14)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// One silicon: each part of the phone as allowed, asking first, or blocked (for a silicon's own page).
struct PhoneSiliconAccessSheet: View {
    var handle: String
    private var phone = Beetle.phone

    init(handle: String) { self.handle = handle }

    var body: some View {
        if let s = phone.state.silicons.first(where: { $0.handle == handle }) {
            VStack(alignment: .leading, spacing: 0) {
                Text("Phone tools").type(Txt.title).padding(.horizontal, 20).padding(.bottom, 8)
                ForEach(Array(phone.state.caps.filter { !$0.hereOnly }.enumerated()), id: \.element.id) { i, cap in
                    if phone.state.chooses {
                        PhoneChoiceRow(title: cap.label, detail: cap.mode == "off" ? "Off for every silicon" : nil, choice: s.choices?[cap.id], options: PhoneWords.choices(cap.id),
                                       divider: i < phone.state.caps.filter { !$0.hereOnly }.count - 1, onPick: { choose(s.handle, cap.id, $0) }, leading: { PhIcon(phoneCapIcon(cap.id), size: 20, tint: Ui.secondary) })
                    } else {
                    PhoneAccessRow(title: cap.label, detail: cap.mode == "off" ? "Off for everyone" : cap.mode == "all" ? "Open to everyone" : nil,
                                   divider: i < phone.state.caps.filter { !$0.hereOnly }.count - 1, options: PhoneWords.marks(mode: cap.mode), picked: PhoneWords.picked(mode: cap.mode, mark: s.access[cap.id]),
                                   onPick: { v in
                                       Task { await phone.setAccess(s.handle, cap.id, PhoneWords.mark(mode: cap.mode, picked: v)) }
                                       if v == "yes" && cap.mode != "off" { phone.setup.run([cap.id]) }
                                   }, leading: { PhIcon(phoneCapIcon(cap.id), size: 20, tint: Ui.secondary) })
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .task { if phone.state.caps.isEmpty { await phone.sync() } }
        }
    }
}

/// The carbon chose what a silicon may do with a part of this phone. Let in, iOS's own steps follow.
@MainActor
private func choose(_ handle: String, _ cap: String, _ choice: String) {
    Feel.tick()
    Task { await Beetle.phone.setChoice(handle, cap, choice) }
    if PhoneWords.lets(choice) { Beetle.phone.setup.run([cap]) }
}

/// A row with one menu at its end: always allow, ask each time, deny. `elsewhere` names the computer on
/// which all but Deny is chosen.
struct PhoneChoiceRow<Leading: View>: View {
    var title: String
    var detail: String?
    var choice: String?
    var options: [String]
    var elsewhere: String?
    var divider = true
    var onPick: (String) -> Void
    @ViewBuilder var leading: () -> Leading

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                leading()
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).type(Txt.body)
                    if let detail, !detail.isBlank { Text(detail).type(Txt.small) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Menu {
                    if let elsewhere {
                        Section("Choose this on \(elsewhere)") { ForEach(options.filter { $0 != "deny" }, id: \.self) { item($0).disabled(true) } }
                        item("deny")
                    } else { ForEach(options, id: \.self) { item($0) } }
                } label: {
                    HStack(spacing: 4) {
                        Text(PhoneWords.choice(choice)).type(Txt.label.color(ink)).lineLimit(1)
                        PhIcon(Ph.caretDown, size: 14, tint: ink)
                    }
                    .padding(.vertical, 8).contentShape(Rectangle())
                }
                .fixedSize()
                .accessibilityLabel("\(title): \(PhoneWords.choice(choice))")
            }
            .padding(.horizontal, 20).padding(.vertical, 6)
            .frame(minHeight: 52)
            if divider { Ui.borderSubtle.frame(height: 1).padding(.leading, 20) }
        }
    }

    private func item(_ option: String) -> some View {
        Button { if option != choice { onPick(option) } } label: {
            if option == choice { Label(PhoneWords.choice(option), systemImage: "checkmark") } else { Text(PhoneWords.choice(option)) }
        }
    }

    private var ink: Color { choice == "deny" ? Ui.danger : choice == nil ? Ui.textMuted : Ui.accent }
}

/// A row with a choice at its end. Where the row is too narrow for both (a small phone, a folded
/// one, large type), the choice goes under the name at full width.
private struct PhoneAccessRow<Leading: View>: View {
    var title: String
    var detail: String?
    var divider = true
    var options: [(String, String)]
    var picked: String
    var onPick: (String) -> Void
    @ViewBuilder var leading: () -> Leading

    var body: some View {
        VStack(spacing: 0) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) {
                    words(lines: 1)
                    Spacer(minLength: 0)
                    PhoneSegmented(options: options, picked: picked, onPick: onPick)
                }
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 12) { words(lines: 2); Spacer(minLength: 0) }
                    PhoneSegmented(options: options, picked: picked, stretch: true, onPick: onPick)
                }
            }
            .padding(.horizontal, 20).padding(.vertical, 10)
            .frame(minHeight: 52)
            if divider { Ui.borderSubtle.frame(height: 1).padding(.leading, 20) }
        }
    }

    private func words(lines: Int) -> some View {
        HStack(spacing: 12) {
            leading()
            VStack(alignment: .leading, spacing: 1) {
                Text(title).type(Txt.body).lineLimit(lines)
                if let detail, !detail.isBlank { Text(detail).type(Txt.small).lineLimit(lines) }
            }
        }
    }
}

/// A few choices side by side, one of them picked: a muted squircle, the pick in white.
struct PhoneSegmented: View {
    var options: [(String, String)]
    var picked: String
    var stretch = false
    var onPick: (String) -> Void
    @Namespace private var space

    var body: some View {
        HStack(spacing: 0) {
            ForEach(options, id: \.0) { value, label in
                let on = value == picked
                Button {
                    guard !on else { return }
                    Feel.tick()
                    onPick(value)
                } label: {
                    Text(label).type(Txt.small.weight(500).color(ink(value, on))).lineLimit(1)
                        .padding(.horizontal, 9).padding(.vertical, 6)
                        .frame(maxWidth: stretch ? .infinity : nil)
                        .background {
                            if on { Shapes.detail.fill(Ui.background).matchedGeometryEffect(id: "pick", in: space) }
                        }
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .padding(3)
        .background(Ui.muted, in: Shapes.control)
        .animation(.snappy(duration: 0.22), value: picked)
    }

    private func ink(_ value: String, _ on: Bool) -> Color {
        if !on { return Ui.textMuted }
        switch value {
        case "no", "off": return Ui.danger
        case "yes", "all": return Ui.accent
        default: return Ui.ink
        }
    }
}
