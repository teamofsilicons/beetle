import SwiftUI
import UIKit
import PhotosUI
import ImageIO

// About a chat, or a silicon: who it is, calling it, and for the carbon's own silicons how it runs,
// who it is shared with and what it may use of this phone.

/// The parts of the phone, in the order they are shown, and what each is called.
enum InfoPhoneWords {
    static let order = ["notify", "location", "bluetooth", "wifi", "triggers", "widgets"]
    private static let labels = ["notify": "Notifications", "location": "Location", "bluetooth": "Bluetooth", "wifi": "Wi-Fi", "triggers": "Triggers", "widgets": "Widgets"]

    static func label(_ cap: String, _ caps: [PhoneCap]) -> String {
        if let own = caps.first(where: { $0.id == cap })?.label, !own.isBlank { return own }
        return labels[cap] ?? cap.prefix(1).uppercased() + cap.dropFirst()
    }

    /// Whether a silicon may use a part now: never when it is off or the silicon is blocked; else
    /// when it is open to all, or the silicon is on its list.
    static func may(_ mode: String, _ mark: String?) -> Bool { mode != "off" && mark != "no" && (mode == "all" || mark == "yes") }

    /// What one silicon may use now, in a few words: "Location, Wi-Fi", "Everything", "Nothing yet".
    static func hasWhat(_ s: PhoneSilicon, _ caps: [PhoneCap]) -> String {
        let has = caps.filter { may($0.mode, s.access[$0.id]) }
        if has.isEmpty { return "Nothing yet" }
        if has.count == caps.count { return "Everything" }
        return has.map { label($0.id, caps) }.joined(separator: ", ")
    }
}

struct InfoScreen: View {
    var key: String

    private var repo = Beetle.repo
    private var phone = Beetle.phone
    @State private var info: ChatInfo?
    /// The pieces of a silicon's settings that open over this page.
    @State private var naming = false
    @State private var removing = false
    @State private var busy: String?
    @State private var share = false
    /// The one switch for a silicon, as it was just set here (until Beetle's own answer is read).
    @State private var allowedHere: Bool?
    @State private var arrived = false
    /// A group's picture, changed here by one who runs it.
    @State private var picking = false
    @State private var picked: PhotosPickerItem?
    @State private var picturing = false
    @State private var choosingAvatar = false
    @State private var avatarSeed = ""
    /// What a silicon added to this chat, to put it back to Beetle's own look.
    @State private var added: ChatStandard
    /// What few people change is shown.
    @State private var deep = false
    @State private var clearing = false

    init(key: String) {
        self.key = key
        _added = State(initialValue: ChatStandard(base: chatPath(key)))
    }

    private var item: RailItem? { repo.item(key) }
    private var silicon: Bool { key.hasPrefix("s:") }
    private var handle: String? { silicon ? String(key.dropFirst(2)) : nil }
    /// The silicon as Beetle last described it: there at once when the app has read it before.
    private var spec: SiliconSpec? { handle.flatMap { repo.silicon($0) } }
    private var who: Who {
        item?.who ?? spec?.who ?? Who(id: key.split(separator: ":", maxSplits: 1).last.map(String.init) ?? key, name: info?.title ?? "")
    }
    private var group: Bool { item?.isGroup == true || info?.kind == "group" }
    private var cid: String? { item?.cid ?? (silicon ? nil : key.hasPrefix("c:") ? String(key.dropFirst(2)) : nil) }
    /// Who is drawn at the top: a group with the picture its own page says it has now.
    private var face: Who {
        var w = spec?.who ?? who
        if group, let info { w.pfp = info.pfp }
        return w
    }
    /// Whether pressing the picture changes it: a group, for one who runs it.
    private var canPicture: Bool { (group && info?.canManage == true && cid != nil) || (silicon && owner) }
    private var owner: Bool { spec != nil && spec?.role != "guest" }
    private var name: String { group ? (info?.title.nilIfBlank ?? who.label) : who.label }
    private var state: String? { spec?.status?.state ?? (silicon ? item?.state : nil) }

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                header
                actions.padding(.top, 16)
                if let about = (silicon ? spec?.description : info?.description)?.nilIfBlank {
                    Text(about).type(Txt.body.color(Ui.secondary)).multilineTextAlignment(.center).padding(.top, 14).padding(.horizontal, 10)
                }
                if silicon && owner, let spec { SiliconApplyBar(spec: spec).padding(.top, 16) }
                finds
                if item != nil, item?.request != true { quiet }
                if !group, !owner, repo.features.contacts, who.id.contains(":") { ContactCard(who: who) }
                if silicon && owner && spec?.stage == "deployed" { running }
                if silicon && owner { about }
                if silicon && owner { phoneTools }
                if group { people }
                if !added.now.isEmpty { interface }
                if silicon && owner { removal }
            }
            .padding(.horizontal, 14).padding(.bottom, 32)
            .animation(.snappy(duration: 0.25), value: spec)
            .animation(.snappy(duration: 0.25), value: info)
        }
        .background(Ui.canvas)
        .navigationTitle(silicon ? "Silicon" : group ? "Group" : "Chat")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: key) { await load() }
        .task(id: key) { await Beetle.calls.askVideo(key) }
        .task(id: key) { await added.load() }
        .beetleSheet(isPresented: $clearing) {
            AskSheet(icon: Ph.eraser, title: "Back to Beetle's own look?", text: group ? "The buttons, panels and colours added to this group go, for everyone in it." : "The buttons, panels and colours \(name) added to this chat go. It can make them again.", yes: "Clear", onYes: {
                clearing = false
                Task { await added.reset() }
            }, onNo: { clearing = false })
        }
        // A link may put another page on top (something shared from another app): the sheet goes with this page.
        .onDisappear { share = false }
        .beetleSheet(isPresented: $share) {
            if let handle { InfoShareSheet(handle: handle, name: who.label) { share = false } }
        }
        .beetleSheet(isPresented: $choosingAvatar) {
            if let handle {
                VStack(spacing: 16) {
                    Text("Pixel avatar").type(Txt.title)
                    CreatureFace(seed: avatarSeed).id(avatarSeed)
                        .frame(width: 112, height: 112).clipShape(Shapes.avatar)
                    HStack {
                        Btn("Shuffle", look: .secondary, icon: Ph.shuffle) { avatarSeed = Creature.newSeed() }
                            .disabled(picturing)
                        Btn("Save", busy: picturing) {
                            picturing = true
                            Task {
                                defer { picturing = false }
                                do {
                                    pictured(try await Beetle.api.put("/api/silicons/\(handle.enc)/avatar", .of(["pfpSeed": avatarSeed])))
                                    choosingAvatar = false
                                } catch { Feel.warn(); Toast.show(error.saying) }
                            }
                        }
                    }
                }
                .interactiveDismissDisabled(picturing)
            }
        }
        .beetleSheet(isPresented: $naming) {
            if let spec { SiliconNameSheet(spec: spec) { naming = false } }
        }
        .beetleSheet(isPresented: $removing) {
            if let spec {
                SiliconRemoveSheet(spec: spec) { gone in
                    removing = false
                    // Nothing is left to show of it: back to the list of chats.
                    if gone { Beetle.nav.reset() }
                }
            }
        }
        .photosPicker(isPresented: $picking, selection: $picked, matching: .images)
        .onChange(of: picked) {
            guard let item = picked else { return }
            picked = nil
            Task { await setPicture(item) }
        }
    }

    private var header: some View {
        VStack(spacing: 0) {
            picture
                .scaleEffect(arrived ? 1 : 0.86).opacity(arrived ? 1 : 0)
                .padding(.top, 20)
            Text(name).type(Txt.heading).multilineTextAlignment(.center).padding(.top, 12)
            if !group {
                Text(who.id).type(Txt.small).padding(.top, 1)
                    .contextMenu {
                        Button { UIPasteboard.general.string = who.id; Toast.show("Id copied") } label: { Label("Copy id", systemImage: "doc.on.doc") }
                    }
            }
            if let s = state {
                Badge(owner ? SiliconWords.state(s) : s.prefix(1).uppercased() + s.dropFirst(), tone: s == "running" ? Ui.green : s == "crashed" ? Ui.coral : Ui.amber)
                    .padding(.top, 8)
                    .transition(.scale(scale: 0.8).combined(with: .opacity))
                if owner, s != "running", let e = spec?.raw["status"].so("lastError"), !e.isBlank {
                    Text(verbatim: e).type(Txt.small.color(Ui.danger)).multilineTextAlignment(.center).lineLimit(4).padding(.top, 6).padding(.horizontal, 10)
                }
            }
        }
        .frame(maxWidth: .infinity)
        .animation(.snappy(duration: 0.25), value: state)
        .onAppear { withAnimation(.spring(response: 0.45, dampingFraction: 0.72)) { arrived = true } }
        .accessibilityElement(children: canPicture ? .contain : .combine)
    }

    /// The picture at the top. A group's, for one who runs it, is pressed to change it or take it away.
    @ViewBuilder private var picture: some View {
        if canPicture {
            Menu {
                Button { picking = true } label: { Label { Text(face.photo == nil ? "Choose a picture" : "Change picture") } icon: { ChatGlyph.image(Ph.image) } }
                if silicon {
                    Button {
                        avatarSeed = Creature.newSeed()
                        choosingAvatar = true
                    } label: { Label { Text("Customize avatar") } icon: { ChatGlyph.image(Ph.shuffle) } }
                    // Taking a chosen photo away brings its pixel creature back.
                    if spec?.pfp?.isEmpty == false {
                        Button { removePicture() } label: { Label { Text("Use its pixel face") } icon: { ChatGlyph.image(Ph.ghost) } }
                    }
                } else if face.photo != nil {
                    Button(role: .destructive) { removePicture() } label: { Label { Text("Remove picture") } icon: { ChatGlyph.image(Ph.trash) } }
                }
            } label: {
                Avatar(face, size: 96, group: group)
                    .overlay { if picturing { ZStack { Shapes.avatar.fill(Color.white.opacity(0.6)); Dots(color: Ui.ink.opacity(0.6), dot: 5) } } }
                    .overlay(alignment: .bottomTrailing) {
                        PhIcon(Ph.camera, size: 16, tint: Ui.ink)
                            .frame(width: 30, height: 30)
                            .background(Ui.background, in: Circle())
                            .overlay { Circle().strokeBorder(Ui.border, lineWidth: 1) }
                            .offset(x: 2, y: 2)
                    }
                    .contentShape(Shapes.avatar)
            }
            .disabled(picturing)
            .accessibilityLabel(group ? "Group picture" : "Its photo")
            .accessibilityHint("Changes it")
        } else {
            Avatar(face, size: 96, group: group)
        }
    }

    private var actions: some View {
        HStack(spacing: 10) {
            Btn("Call", look: .secondary, icon: Ph.phone) {
                Feel.tap()
                Beetle.calls.place(key: key, title: name, who: who, group: group)
            }
            if Beetle.calls.videoChats.contains(key) {
                Btn("Video", look: .secondary, icon: Ph.videoCamera) {
                    Feel.tap()
                    Beetle.calls.place(key: key, title: name, who: who, group: group, video: true)
                }
            }
            if silicon && owner {
                Btn("Share", look: .secondary, icon: Ph.userPlus) { share = true }
            }
        }
    }

    @ViewBuilder private var running: some View {
        let on = state == "running" || state == "starting"
        SectionLabel("Running")
        Card {
            if on {
                // Pressed as "Start", it is this row by now: the dots stay until Beetle has answered.
                ListRow("Pause", detail: "It stops until you start it", icon: Ph.pause, action: { act("pause") }, trailing: { if busy == "pause" || busy == "resume" { Dots() } })
            } else {
                ListRow("Start", detail: "It picks up where it left off", icon: Ph.play, action: { act("resume") }, trailing: { if busy == "pause" || busy == "resume" { Dots() } })
            }
            ListRow("Restart", detail: "Start it over, keeping everything", icon: Ph.arrowClockwise, divider: false, action: { act("restart") }, trailing: { if busy == "restart" { Dots() } })
        }
        if let model = spec?.defaultModel?.nilIfBlank {
            Card {
                ListRow("Thinks with", icon: Ph.brain, divider: false, trailing: { Text(model).type(Txt.body.color(Ui.textMuted)).lineLimit(1) })
            }
            .padding(.top, 10)
        }
    }

    /// What was shared here, what is pinned, and finding a message: as far as this Beetle has them.
    @ViewBuilder private var finds: some View {
        let f = repo.features
        if f.shared || f.search || f.pins {
            Card {
                if f.search { ListRow("Search", icon: Ph.magnifyingGlass, chevron: true, divider: f.shared || f.pins, action: { Beetle.nav.go(.search(key)) }) }
                if f.shared { ListRow("Shared files", icon: Ph.images, chevron: true, divider: f.pins, action: { Beetle.nav.go(.shared(key)) }) }
                if f.pins { ListRow("Pinned messages", icon: Ph.pushPin, chevron: true, divider: false, action: { Beetle.nav.go(.pins(key)) }) }
            }
            .padding(.top, 16)
        }
    }

    /// Mute, for any chat in the list: shown the moment it is flipped (Repo.mute puts it back if refused).
    @ViewBuilder private var quiet: some View {
        let muted = item?.muted == true
        Card {
            ListRow("Mute", detail: muted ? "No notifications from this chat" : nil, icon: muted ? Ph.bellSlash : Ph.bell, divider: false, trailing: {
                Toggle("Mute", isOn: Binding(get: { muted }, set: { on in Feel.tick(); repo.mute(key, on) })).labelsHidden().tint(Ui.accent)
            })
        }
        .padding(.top, 16)
    }

    /// The rest of what the web's settings hold for its custodian.
    @ViewBuilder private var about: some View {
        if let handle, let spec {
            SectionLabel("Silicon")
            Card {
                ListRow("Name and about", detail: spec.description?.nilIfBlank ?? "What it is called, and what it is for", icon: Ph.identificationCard, chevron: true, action: { naming = true })
                ListRow("Models", detail: models(spec), icon: Ph.brain, chevron: true, action: { Beetle.nav.go(.siliconModels(handle)) })
                ListRow("Apps", detail: apps(spec), icon: Ph.squaresFour, chevron: true, action: { Beetle.nav.go(.siliconApps(handle)) })
                ListRow("Advanced", icon: Ph.slidersHorizontal, divider: deep, action: { withAnimation(.snappy(duration: 0.25)) { deep.toggle() } }, trailing: {
                    PhIcon(Ph.caretDown, size: 16, tint: Ui.faint).rotationEffect(.degrees(deep ? 180 : 0))
                })
                if deep {
                ListRow("Prompts and DNA", detail: "What each of its minds is told", icon: Ph.dna, chevron: true, action: { Beetle.nav.go(.siliconMinds(handle)) })
                ListRow("Logs", detail: "Everything it has logged", icon: Ph.terminalWindow, chevron: true, action: { Beetle.nav.go(.logs(handle)) })
                ListRow("Details", detail: "What it is made from, and its files", icon: Ph.info, chevron: true, divider: false, action: { Beetle.nav.go(.siliconDetails(handle)) })
                }
            }
        }
    }

    private func models(_ s: SiliconSpec) -> String {
        let isis = s.raw["isis"].array
        if isis.isEmpty { return "What each of its minds thinks with" }
        return isis.map { SiliconWords.kinds[$0.s("model")] ?? $0.so("model")?.nilIfBlank ?? "Default" }.joined(separator: ", ")
    }

    private func apps(_ s: SiliconSpec) -> String {
        let all = SiliconWords.allApps(s.raw).map(SiliconWords.app)
        return all.isEmpty ? "None yet" : all.count > 4 ? all.prefix(4).joined(separator: ", ") + " and \(all.count - 4) more" : all.joined(separator: ", ")
    }

    /// The way back from what a silicon added to the chat, whatever it hid there.
    @ViewBuilder private var interface: some View {
        SectionLabel("Interface")
        Card {
            ListRow("Clear what was added", detail: group ? "Buttons, panels and colours, for everyone here" : "Buttons, panels and colours \(name) made", icon: Ph.eraser, divider: false, action: { clearing = true })
        }
    }

    @ViewBuilder private var removal: some View {
        Card {
            ListRow("Remove this silicon", icon: Ph.trash, danger: true, divider: false, action: { removing = true })
        }
        .padding(.top, 22)
    }

    @ViewBuilder private var phoneTools: some View {
        let mine = phone.state.silicons.first { $0.handle == handle }
        SectionLabel("Phone tools")
        Card {
            // Part by part; from a Beetle before that, one switch for everything.
            if let mine, !phone.state.caps.isEmpty {
                ListRow("Use this \(Device.noun)", detail: InfoPhoneWords.hasWhat(mine, phone.state.caps), icon: Ph.deviceMobile, chevron: true, divider: false, action: { Beetle.nav.go(.phoneTools) })
            } else {
                ListRow("Use this \(Device.noun)", detail: "Notifications, where you are, and reminders by place or time", icon: Ph.deviceMobile, divider: false, trailing: {
                    Toggle("Use this \(Device.noun)", isOn: Binding(get: { allowedHere ?? mine?.allowed ?? true }, set: { allow($0) })).labelsHidden().tint(Ui.accent)
                })
            }
        }
    }

    @ViewBuilder private var people: some View {
        let members = info?.members ?? []
        if !members.isEmpty {
            let n = members.filter { !$0.pending }.count
            SectionLabel(n == 1 ? "1 person" : "\(n) people")
            Card {
                ForEach(Array(members.enumerated()), id: \.offset) { i, m in
                    ListRow(m.me ? "\(m.label) (you)" : m.label, detail: m.pending ? "Invited" : m.id, divider: i < members.count - 1,
                            leading: { Avatar(m, size: 36) }, trailing: { if m.owner { Badge("Owner") } })
                }
            }
        }
    }

    private func load() async {
        #if DEBUG
        // `-beetle_open beetle://info/c:demo-group`: a group of one's own that no Beetle holds, to look at its
        // page (`-beetle_demo_pfp <address>` gives it a picture).
        if key == "c:demo-group" {
            info = ChatInfo(JSON.of(["id": "demo-group", "kind": "group", "title": "Weekend plans", "named": true, "canManage": true,
                                     "pfp": UserDefaults.standard.string(forKey: "beetle_demo_pfp"),
                                     "members": JSON.array([JSON.of(["id": "c:dev", "name": "Dev Carbon", "kind": "carbon", "me": true, "owner": true]),
                                                            JSON.of(["id": "si:scout", "name": "Scout", "kind": "silicon"])])]))
            return
        }
        #endif
        if let handle, let j = try? await Beetle.api.get("/api/silicons/\(handle.enc)"), j.isObject { repo.took(SiliconSpec(j)) }
        if let cid, let j = try? await Beetle.api.get("/api/chats/\(cid.enc)") { info = ChatInfo(j) }
    }

    /// The photo picked becomes the group's picture: made small enough first, then sent as it is.
    private func setPicture(_ item: PhotosPickerItem) async {
        guard cid != nil || handle != nil, !picturing else { return }
        picturing = true
        defer { picturing = false }
        guard let data = try? await item.loadTransferable(type: Data.self), let fit = GroupPicture.fit(data) else {
            Toast.show("That picture couldn’t be read.")
            return
        }
        do {
            // A silicon's photo, or a group's picture: the same bytes either way.
            let path = handle.map { "/api/silicons/\($0.enc)/photo" } ?? "/api/chats/\((cid ?? "").enc)/picture"
            let j = try await Beetle.api.upload(path, mime: fit.mime, name: "picture", data: fit.data, method: "PUT")
            pictured(j)
            // Kept here, but Silicon Accounts didn't take it yet: Beetle gives it again when this silicon is next opened.
            if handle != nil, j["pfpSynced"].boolOrNil == false { Toast.show("Saved here. Other apps still show the old one.") }
        } catch { Feel.warn(); Toast.show(error.saying) }
    }

    private func removePicture() {
        guard cid != nil || handle != nil, !picturing else { return }
        picturing = true
        Task {
            defer { picturing = false }
            let path = handle.map { "/api/silicons/\($0.enc)/photo" } ?? "/api/chats/\((cid ?? "").enc)/picture"
            do { pictured(try await Beetle.api.delete(path)) } catch { Feel.warn(); Toast.show(error.saying) }
        }
    }

    /// Beetle's answer to either: the chat or the silicon as it is now. The list of chats is read again, so it shows there too.
    private func pictured(_ j: JSON) {
        if handle != nil { if j.so("handle") != nil { repo.took(SiliconSpec(j)) } } else if j["id"].string != nil { info = ChatInfo(j) }
        Feel.success()
        Task { await Beetle.repo.loadRail() }
    }

    /// Pause, start, restart: the state flips the moment it is pressed and the row shows it is
    /// working; Beetle's answer is what stands, and a refusal puts back what was there and says why.
    private func act(_ action: String) {
        guard let handle, busy == nil else { return }
        let before = repo.silicon(handle)
        let was = state
        busy = action
        Feel.tap()
        withAnimation(.snappy(duration: 0.22)) { repo.expect(handle, state: InfoWords.expected(action)) }
        Task {
            do {
                let got = SiliconSpec(try await Beetle.api.post("/api/silicons/\(handle.enc)/action", .of(["action": action])))
                withAnimation(.snappy(duration: 0.22)) { repo.took(got) }
                Feel.success()
            } catch {
                withAnimation(.snappy(duration: 0.22)) {
                    repo.expect(handle, state: was)
                    if let before { repo.took(before) }
                }
                Feel.warn()
                Toast.show(error.saying)
            }
            busy = nil
        }
    }

    private func allow(_ on: Bool) {
        guard let handle else { return }
        allowedHere = on
        Feel.tick()
        Task {
            do {
                try await Beetle.api.put("/api/phone/silicons/\(handle.enc)", .of(["allowed": on]))
                await Beetle.phone.sync()
            } catch {
                allowedHere = nil
                Toast.show(error.saying)
            }
        }
    }
}

/// A link anyone can use to talk to the carbon's silicon, each in a chat of their own.
private struct InfoShareSheet: View {
    var handle: String
    var name: String
    var onDone: () -> Void
    @State private var link: String?
    @State private var problem: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("Share \(name)").type(Txt.title).padding(.horizontal, 20)
            Text("Anyone with this link can talk to \(name). They get a chat of their own; you see who joined.")
                .type(Txt.small).padding(.horizontal, 20).padding(.top, 6)
            if let link {
                Text(link).type(Txt.small.color(Ui.ink)).lineLimit(2).truncationMode(.middle)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(12).background(Ui.muted, in: Shapes.control)
                    .padding(.horizontal, 20).padding(.vertical, 12)
                    .textSelection(.enabled)
                SheetItem(Ph.copy, "Copy link") {
                    UIPasteboard.general.string = link
                    Feel.tap()
                    Toast.show("Link copied")
                    onDone()
                }
                ShareLink(item: "Talk to \(name) on Beetle: \(link)") {
                    HStack(spacing: 16) {
                        PhIcon(Ph.shareNetwork, size: 22)
                        Text("Share…").type(Txt.body)
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 20).padding(.vertical, 13)
                }
                .buttonStyle(RowPress())
            } else if let problem {
                Text(problem).type(Txt.small.color(Ui.danger)).padding(20)
            } else {
                Dots().frame(maxWidth: .infinity).padding(24)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .task {
            do {
                let j = try await Beetle.api.post("/api/silicons/\(handle.enc)/share", .of(["action": "link"]))
                withAnimation(.snappy(duration: 0.2)) { link = j.so("link") }
                if link == nil { problem = "Beetle gave no link. Try again." }
            } catch {
                problem = error.saying
            }
        }
    }
}

/// A photo made fit to be a group's picture: Beetle takes PNG, JPEG, WebP and GIF, 2 MB at most.
enum GroupPicture {
    static let most = 2 * 1024 * 1024
    /// The longer side of one that had to be made smaller.
    static let side: CGFloat = 512

    /// What kind of picture these bytes are, of the kinds Beetle takes; nil for any other.
    static func mime(of d: Data) -> String? {
        let b = [UInt8](d.prefix(12))
        if b.starts(with: [0x89, 0x50, 0x4E, 0x47]) { return "image/png" }
        if b.starts(with: [0xFF, 0xD8, 0xFF]) { return "image/jpeg" }
        if b.starts(with: [0x47, 0x49, 0x46, 0x38]) { return "image/gif" }
        if b.count >= 12, b.starts(with: [0x52, 0x49, 0x46, 0x46]), Array(b[8..<12]) == [0x57, 0x45, 0x42, 0x50] { return "image/webp" }
        return nil
    }

    /// The bytes to send and what they are: as they came when they are of a kind Beetle takes and
    /// small already (a GIF keeps moving); else drawn again about 512 points on the longer side, as
    /// a JPEG. Nil when they are no picture.
    static func fit(_ data: Data) -> (data: Data, mime: String)? {
        if let kind = mime(of: data), data.count <= most, kind == "image/gif" || longest(data) <= side * 2 { return (data, kind) }
        guard let image = UIImage(data: data), image.size.width > 0, image.size.height > 0 else { return nil }
        let scale = min(1, side / max(image.size.width, image.size.height))
        let size = CGSize(width: max(1, (image.size.width * scale).rounded()), height: max(1, (image.size.height * scale).rounded()))
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let small = UIGraphicsImageRenderer(size: size, format: format).image { ctx in
            UIColor.white.setFill()
            ctx.fill(CGRect(origin: .zero, size: size))
            image.draw(in: CGRect(origin: .zero, size: size))
        }
        guard let out = small.jpegData(compressionQuality: 0.86), out.count <= most else { return nil }
        return (out, "image/jpeg")
    }

    /// Its longer side in pixels, read from the start of the file.
    private static func longest(_ data: Data) -> CGFloat {
        guard let src = CGImageSourceCreateWithData(data as CFData, nil),
              let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any] else { return .infinity }
        let w = (props[kCGImagePropertyPixelWidth] as? CGFloat) ?? .infinity
        let h = (props[kCGImagePropertyPixelHeight] as? CGFloat) ?? .infinity
        return max(w, h)
    }
}

enum InfoWords {
    /// The state a silicon is in the moment the carbon asks for `action`, before Beetle answers.
    static func expected(_ action: String) -> String {
        switch action {
        case "pause": return "paused"
        default: return "starting"      // resume, restart
        }
    }
}
