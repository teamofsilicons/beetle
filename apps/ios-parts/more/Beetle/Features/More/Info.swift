import SwiftUI
import UIKit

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
    @State private var spec: SiliconSpec?
    @State private var info: ChatInfo?
    @State private var busy: String?
    @State private var share = false
    /// The one switch for a silicon, as it was just set here (until Beetle's own answer is read).
    @State private var allowedHere: Bool?
    @State private var arrived = false

    init(key: String) { self.key = key }

    private var item: RailItem? { repo.item(key) }
    private var silicon: Bool { key.hasPrefix("s:") }
    private var handle: String? { silicon ? String(key.dropFirst(2)) : nil }
    private var who: Who {
        item?.who ?? spec?.who ?? Who(id: key.split(separator: ":", maxSplits: 1).last.map(String.init) ?? key, name: info?.title ?? "")
    }
    private var group: Bool { item?.isGroup == true || info?.kind == "group" }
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
                if silicon && owner && spec?.stage == "deployed" { running }
                if silicon && owner { phoneTools }
                if group { people }
            }
            .padding(.horizontal, 14).padding(.bottom, 32)
            .animation(.snappy(duration: 0.25), value: spec)
            .animation(.snappy(duration: 0.25), value: info)
        }
        .background(Ui.canvas)
        .navigationTitle(silicon ? "Silicon" : group ? "Group" : "Chat")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: key) { await load() }
        // A link may put another page on top (something shared from another app): the sheet goes with this page.
        .onDisappear { share = false }
        .beetleSheet(isPresented: $share) {
            if let handle { InfoShareSheet(handle: handle, name: who.label) { share = false } }
        }
    }

    private var header: some View {
        VStack(spacing: 0) {
            Avatar(who, size: 96, group: group)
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
                Badge(s.prefix(1).uppercased() + s.dropFirst(), tone: s == "running" ? Ui.green : s == "crashed" ? Ui.coral : Ui.amber)
                    .padding(.top, 8)
                    .transition(.scale(scale: 0.8).combined(with: .opacity))
            }
        }
        .frame(maxWidth: .infinity)
        .animation(.snappy(duration: 0.25), value: state)
        .onAppear { withAnimation(.spring(response: 0.45, dampingFraction: 0.72)) { arrived = true } }
        .accessibilityElement(children: .combine)
    }

    private var actions: some View {
        HStack(spacing: 10) {
            Btn("Call", look: .secondary, icon: Ph.phone) {
                Feel.tap()
                Beetle.calls.place(key: key, title: name, who: who, group: group)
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
                ListRow("Pause", detail: "It stops until you resume it", icon: Ph.pause, action: { act("pause") }, trailing: { if busy == "pause" { Dots() } })
            } else {
                ListRow("Resume", detail: "Start it again", icon: Ph.play, action: { act("resume") }, trailing: { if busy == "resume" { Dots() } })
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

    @ViewBuilder private var phoneTools: some View {
        let mine = phone.state.silicons.first { $0.handle == handle }
        SectionLabel("Phone tools")
        Card {
            // Part by part; from a Beetle before that, one switch for everything.
            if let mine, !phone.state.caps.isEmpty {
                ListRow("Use this phone", detail: InfoPhoneWords.hasWhat(mine, phone.state.caps), icon: Ph.deviceMobile, chevron: true, divider: false, action: { Beetle.nav.go(.phoneTools) })
            } else {
                ListRow("Use this phone", detail: "Notifications, where you are, and reminders by place or time", icon: Ph.deviceMobile, divider: false, trailing: {
                    Toggle("Use this phone", isOn: Binding(get: { allowedHere ?? mine?.allowed ?? true }, set: { allow($0) })).labelsHidden().tint(Ui.accent)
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
        if let handle, let j = try? await Beetle.api.get("/api/silicons/\(handle.enc)") { spec = SiliconSpec(j) }
        let cid = item?.cid ?? (silicon ? nil : key.hasPrefix("c:") ? String(key.dropFirst(2)) : nil)
        if let cid, let j = try? await Beetle.api.get("/api/chats/\(cid.enc)") { info = ChatInfo(j) }
    }

    private func act(_ action: String) {
        guard let handle, busy == nil else { return }
        busy = action
        Feel.tap()
        Task {
            do {
                spec = SiliconSpec(try await Beetle.api.post("/api/silicons/\(handle.enc)/action", .of(["action": action])))
                Feel.success()
            } catch {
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
