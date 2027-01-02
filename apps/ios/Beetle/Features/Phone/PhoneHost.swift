import SwiftUI
import UIKit

/// What the phone tools bring up over whatever page is open, one thing at a time.
private enum PhoneFront: Identifiable, Hashable {
    /// Beetle's word before one of iOS's steps.
    case step(PhoneStep)
    /// What a notification's tap brought up: a question, an alarm or timer, a widget to add.
    case offer(InboxItem)
    /// A silicon wants to use a part of the phone now.
    case permit(InboxItem)
    /// A silicon asks to use parts of the phone.
    case request(AccessRequest)
    /// Parts allowed somewhere else that this phone still has off.
    case owed(PhoneOwed)
    /// A command on one of their computers waits for a tap.
    case command(ComputerWork)

    var id: String {
        switch self {
        case .step(let s): return "step:" + s.rawValue
        case .offer(let i): return "offer:" + i.id
        case .permit(let p): return "permit:" + p.id
        case .request(let q): return "request:" + q.id
        case .owed(let o): return o.id
        case .command(let w): return "command:" + w.id
        }
    }
}

/// Over whatever page is open: what a silicon asks to use, and the system's steps after Allow.
struct PhoneHost: ViewModifier {
    private var phone = Beetle.phone
    private var repo = Beetle.repo
    private var computers = Computers.shared
    /// Answered here, with Beetle still to hear of it (or out of reach: it shows again next time).
    @State private var aside: [String] = []
    @State private var busy: String?
    @State private var shown = PhoneShown()

    private final class PhoneShown { var front: PhoneFront? }

    /// One thing at a time: the next request waits for iOS's questions about the last.
    private var front: PhoneFront? {
        guard repo.me != nil else { return nil }
        if let step = phone.setup.asking { return .step(step) }
        if let item = phone.offer { return .offer(item) }
        if phone.setup.running || phone.camera != nil { return nil }
        // Someone waits at the other end of this one: before what can wait.
        if let w = computers.asking { return .command(w) }
        if let p = phone.permits.first { return .permit(p) }
        if let q = phone.state.requests.first(where: { !aside.contains($0.id) && $0.id != phone.answering }) { return .request(q) }
        if let o = phone.owed, !PhoneWords.lacking(o.caps, phone.can).isEmpty { return .owed(o) }
        return nil
    }

    func body(content: Content) -> some View {
        // Read here, in the body, so a change to any of it draws this again (a binding's own
        // getter is read outside the body, where SwiftUI does not watch what it touches).
        let now = front, camera = phone.camera
        return content
            .sheet(item: Binding(get: { now }, set: { if $0 == nil, let was = shown.front ?? now { swiped(was) } })) { item in
                SheetBody {
                    switch item {
                    case .step(let step): stepSheet(step)
                    case .offer(let item): PhoneOfferSheet(item: item)
                    case .permit(let p): PhonePermitSheet(item: p)
                    case .request(let q): requestSheet(q)
                    case .owed(let o): owedSheet(o)
                    case .command(let w): ComputerAskSheet(work: w)
                    }
                }
                .onAppear { shown.front = item }
            }
            .fullScreenCover(item: Binding(get: { camera }, set: { phone.camera = $0 })) { item in
                PhoneCamera(item: item).ignoresSafeArea()
            }
    }

    /// Swiped away is "Not now".
    private func swiped(_ was: PhoneFront) {
        shown.front = nil
        // It went by itself (answered, or something else came up in its place): that is no answer.
        guard front?.id == was.id else { return }
        switch was {
        case .step: phone.setup.no()
        case .offer(let item):
            phone.offer = nil
            if item.kind == "ask" || item.kind == "alarm" { Task { await phone.answer(item.id, choice: nil, dismissed: true) } }
        // This one thing only: nothing is chosen by it.
        case .permit(let p): Task { await phone.answer(permit: p, "no") }
        // Swiped away where it can't be allowed anyway: it still waits at the computer.
        case .request(let q): if q.onlyThere.isEmpty { answer(q, "later") } else { aside.append(q.id) }
        case .owed: phone.notNow()
        case .command(let w): computers.notNow(w.id)
        }
    }

    /// Allowed on the web or another phone, or asked for by a silicon that has the part already:
    /// this phone's own setting is still off.
    private func owedSheet(_ o: PhoneOwed) -> some View {
        let off = PhoneWords.lacking(o.caps, phone.can)
        let them = off.count > 1 ? "them" : "it"
        return AskSheet(
            icon: phoneCapIcon(off.first ?? ""), title: "Turn on \(PhoneWords.capWords(off, phone.state.caps))?",
            text: "\(o.silicon?.label ?? "Your silicons") can use \(them) once this \(PhoneWords.device) has \(them) on.",
            yes: "Turn on", onYes: { Feel.tap(); phone.turnOn(off) }, onNo: { phone.notNow() }
        )
        .onAppear { Feel.ting() }
    }

    private func stepSheet(_ step: PhoneStep) -> some View {
        let w = phone.setup.words(step)
        return AskSheet(icon: w.icon, title: w.title, text: w.text, yes: w.yes, onYes: { phone.setup.yes() }, onNo: { phone.setup.no() })
    }

    // ---------- what a silicon asks to use ----------

    private func answer(_ q: AccessRequest, _ a: String) {
        if busy == q.id { aside.append(q.id); return }
        let yes = PhoneWords.isYes(a)
        if yes { busy = q.id } else { aside.append(q.id) }
        Task {
            let caps = await phone.answerRequest(q.id, a, parts: q.caps) { said in if yes { Toast.show(said) } }
            if busy == q.id { busy = nil }
            if yes {
                if caps == nil { aside.append(q.id) } else { Feel.success() }
                if let caps, !caps.isEmpty { phone.setup.run(caps) }
            }
        }
    }

    private func requestSheet(_ q: AccessRequest) -> some View {
        let who = q.silicon ?? phone.state.silicons.first { $0.handle == q.handle }?.who ?? Who(id: q.handle, name: q.handle, kind: "silicon")
        let there = q.onlyThere.isEmpty ? nil : q.device ?? "that computer"
        return VStack(spacing: 0) {
            Avatar(who, size: 56)
            Text(q.sentence(phone.state)).type(Txt.title).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true).padding(.top, 14)
            // What the system leaves of it, where that is less than the words promise.
            if there == nil, q.caps.count == 1, let limit = PhoneWords.limits(q.caps[0]) { Text(limit).type(Txt.small).multilineTextAlignment(.center).padding(.top, 8) }
            if let there {
                // Only the computer itself can allow it: said plainly, with no button that would fail.
                Text("To allow it, open Beetle on \(there).").type(Txt.body.color(Ui.secondary)).multilineTextAlignment(.center).padding(.top, 8)
                Btn("OK", look: .primary, big: true, stretch: true) { Feel.tap(); aside.append(q.id) }.padding(.top, 20)
            } else if phone.state.chooses {
                Btn("Always allow", look: .accent, busy: busy == q.id, big: true, stretch: true) { answer(q, "always") }.padding(.top, 20)
                if q.caps != ["notify"] { Btn("Ask each time", look: .secondary, big: true, stretch: true) { answer(q, "each") }.padding(.top, 8) }
                Btn("Deny", look: .danger, big: true, stretch: true) { answer(q, "deny") }.padding(.top, 8)
            } else {
                Btn("Allow", look: .accent, busy: busy == q.id, big: true, stretch: true) { answer(q, "allow") }.padding(.top, 20)
                Btn("Not now", look: .ghost, stretch: true) { Feel.tap(); answer(q, "later") }.padding(.top, 6)
            }
            if !phone.state.chooses || there != nil {
                Button { answer(q, phone.state.chooses ? "deny" : "never") } label: {
                    Text(phone.state.chooses ? "Deny" : "Don’t ask again").type(Txt.small).padding(.horizontal, 12).padding(.vertical, 8)
                }
                .buttonStyle(RowPress())
            }
        }
        .padding(.horizontal, 24).padding(.vertical, 8)
        // Asked here, on screen, so not in a notification as well.
        .modifier(WhenSeen { Beetle.notifier.cancel(q.id); Feel.ting() })
    }
}

/// What a silicon wants to do with a part of the phone now: who, what exactly and why, and the answers.
/// Nothing chosen yet, they are the choice itself.
private struct PhonePermitSheet: View {
    var item: InboxItem
    private var phone: Phone { Beetle.phone }

    var body: some View {
        VStack(spacing: 0) {
            if let who = item.silicon { Avatar(who, size: 56) } else { PhIcon(phoneCapIcon(item.part), size: 40, tint: Ui.accent) }
            Text(item.title).type(Txt.title).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true).padding(.top, 14)
            // Long ones scroll: nothing is allowed that could not be read.
            if !item.text.isBlank {
                ViewThatFits(in: .vertical) { words; ScrollView { words } }.frame(maxHeight: 280).padding(.top, 8)
            }
            VStack(spacing: 8) {
                ForEach(Array(PhoneWords.answers(item.part, item.choice).enumerated()), id: \.element.answer) { i, a in
                    Btn(a.label, look: i == 0 ? .accent : a.answer == "deny" ? .danger : .secondary, big: true, stretch: true) {
                        Feel.tap()
                        Task { await phone.answer(permit: item, a.answer) }
                    }
                }
            }
            .padding(.top, 20)
        }
        .padding(.horizontal, 24).padding(.vertical, 8)
        .modifier(WhenSeen { Beetle.notifier.cancel(item.id); Feel.ting() })
    }

    private var words: some View {
        Text(item.text).type(Txt.body.color(Ui.secondary)).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true).frame(maxWidth: .infinity)
    }
}

/// Does something once a sheet is seen: the window it came up in can be behind another of Beetle's on an iPad.
struct WhenSeen: ViewModifier {
    var act: () -> Void
    @Environment(\.scenePhase) private var phase
    @State private var done = false

    init(_ act: @escaping () -> Void) { self.act = act }

    func body(content: Content) -> some View {
        content.onAppear(perform: look).onChange(of: phase) { look() }
    }

    private func look() {
        guard !done, phase != .background, Windows.mainShows else { return }
        done = true
        act()
    }
}

func phoneCapIcon(_ cap: String) -> String {
    switch cap {
    case "notify": return Ph.bell
    case "location": return Ph.mapPin
    case "bluetooth": return Ph.bluetooth
    case "wifi": return Ph.wifiHigh
    case "triggers": return Ph.lightning
    case "widgets": return Ph.squaresFour
    case "sensors": return Ph.personSimpleWalk
    case "apps": return Ph.appWindow
    case "calendar": return Ph.calendarBlank
    case "reminders": return Ph.listChecks
    case "contacts": return Ph.addressBook
    case "health": return Ph.heart
    case "photos": return Ph.image
    case "media": return Ph.musicNotes
    case "device": return Ph.slidersHorizontal
    case "clipboard": return Ph.clipboardText
    case "terminal": return Ph.terminalWindow
    case "files": return Ph.folder
    case "control": return Ph.cursorClick
    case "screen": return Ph.monitor
    case "automation": return Ph.magicWand
    default: return Ph.deviceMobile
    }
}

/// A question, an alarm or a widget a silicon put on the phone, opened from its notification: the
/// same answers as the notification's own buttons, which iOS keeps behind a long press.
private struct PhoneOfferSheet: View {
    var item: InboxItem
    @State private var words = ""
    @State private var busy = false
    /// Why the alarm could not be set, said here: a toast would sit under this sheet.
    @State private var problem: String?
    private var phone: Phone { Beetle.phone }
    private var who: Who { item.silicon ?? Who(id: item.handle ?? "", name: "Your silicon", kind: "silicon") }

    var body: some View {
        VStack(spacing: 0) {
            Avatar(who, size: 56)
            switch item.kind {
            case "ask": question
            case "alarm": clock
            default: widget
            }
        }
        .padding(.horizontal, 24).padding(.vertical, 8)
    }

    private func close() { phone.offer = nil }

    @ViewBuilder private var question: some View {
        let options = Array((item.options.isEmpty ? ["Yes", "No"] : item.options).prefix(3))
        Text("\(who.label) asks").type(Txt.small).padding(.top, 12)
        Text(item.title).type(Txt.heading).multilineTextAlignment(.center).padding(.top, 4)
        if !item.text.isBlank { Text(item.text).type(Txt.body.color(Ui.secondary)).multilineTextAlignment(.center).padding(.top, 6) }
        VStack(spacing: 8) {
            ForEach(Array(options.enumerated()), id: \.offset) { i, option in
                Btn(option, look: i == 0 ? .accent : .secondary, big: true, stretch: true) { say(option, typed: false) }
            }
        }
        .padding(.top, 20)
        // With two answers or fewer there is room for the carbon's own words.
        if options.count <= 2 {
            HStack(spacing: 8) {
                Field($words, "Your answer", submit: .send) { send() }
                IconBtn(Ph.arrowUp, "Send", tint: .white, size: 40, background: words.isBlank ? Ui.track : Ui.accent) { send() }
                    .disabled(words.isBlank)
            }
            .padding(.top, 12)
        }
    }

    private func send() {
        let said = words.trimmingCharacters(in: .whitespacesAndNewlines)
        if !said.isEmpty { say(said, typed: true) }
    }

    private func say(_ choice: String, typed: Bool) {
        Feel.send()
        close()
        Toast.show("You said “\(choice)”")
        Task { await phone.answer(item.id, choice: choice, typed: typed) }
    }

    @ViewBuilder private var clock: some View {
        if let a = item.alarm {
            let timer = a.timer != nil
            let detail = [PhoneWords.days(a), item.title.nilIfBlank].compactMap { $0 }.joined(separator: " · ")
            Text("\(who.label) offers").type(Txt.small).padding(.top, 12)
            Text(PhoneWords.clock(a)).type(Txt.heading).multilineTextAlignment(.center).padding(.top, 4)
            if !detail.isBlank { Text(detail).type(Txt.body.color(Ui.secondary)).multilineTextAlignment(.center).padding(.top, 6) }
            Btn(timer ? "Start timer" : "Set alarm", look: .accent, icon: timer ? Ph.timer : Ph.alarm, busy: busy, big: true, stretch: true) {
                busy = true
                Task {
                    let said = await phone.setClock(item)
                    busy = false
                    if let said { Feel.warn(); problem = said } else { Feel.success(); close(); Toast.show(timer ? "Timer started" : "Alarm set") }
                }
            }
            .padding(.top, 20)
            if let problem {
                Text(problem).type(Txt.small).multilineTextAlignment(.center).padding(.top, 10)
                if PhoneClock.refused {
                    Btn("Open Settings", look: .secondary, stretch: true) {
                        if let u = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(u) }
                    }
                    .padding(.top, 8)
                }
            }
            Btn("Not now", look: .ghost, stretch: true) {
                close()
                Task { await phone.answer(item.id, choice: nil, dismissed: true) }
            }
            .padding(.top, 6)
        }
    }

    @ViewBuilder private var widget: some View {
        Text("\(who.label) made you a widget").type(Txt.small).padding(.top, 12)
        Text(item.title).type(Txt.heading).multilineTextAlignment(.center).padding(.top, 4)
        Card {
            ListRow("Touch and hold your home screen", icon: Ph.handTap, iconTint: Ui.accent)
            ListRow("Tap Edit, then Add Widget", icon: Ph.plusCircle, iconTint: Ui.accent)
            ListRow("Pick Beetle, then Silicon widget", icon: Ph.squaresFour, iconTint: Ui.accent, divider: false)
        }
        .padding(.top, 16)
        Btn("Got it", look: .primary, big: true, stretch: true) { close() }.padding(.top, 20)
    }
}

extension Phone {
    /// Sets the alarm or timer a silicon offered on iOS's own clock, and tells the silicon. Says what went wrong, if anything did.
    func setClock(_ item: InboxItem) async -> String? {
        guard let a = item.alarm else { return "That offer is gone." }
        if let problem = await PhoneClock.set(a, label: item.title) { return problem }
        Beetle.notifier.cancel(item.id)
        await answer(item.id, choice: "set")
        return nil
    }

    /// A photo taken for a silicon: it waits in that silicon's chat, ready to send with a word or
    /// without. Nothing goes until the carbon sends it.
    func took(_ image: UIImage, for item: InboxItem) {
        guard let key = item.chat ?? item.silicon.flatMap({ chat(of: $0) }), let data = image.jpegData(compressionQuality: 0.88) else { return }
        let name = "photo-\(Int(Date().timeIntervalSince1970)).jpg"
        guard let file = ChatFiles.write(data, named: name) else { Toast.show("The photo couldn’t be kept."); return }
        Beetle.notifier.cancel(item.id)
        Sharing.shared.hold(SharedItems(files: [.init(stored: name, name: name, mime: "image/jpeg", at: file.absoluteString)]), key: key)
    }
}

/// The phone's camera, for a photo a silicon asked for. Backing out leaves the request where it was.
private struct PhoneCamera: UIViewControllerRepresentable {
    var item: InboxItem

    func makeCoordinator() -> Taker { Taker(item) }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let c = UIImagePickerController()
        // A phone with no camera (a simulator) picks from its photos instead.
        c.sourceType = UIImagePickerController.isSourceTypeAvailable(.camera) ? .camera : .photoLibrary
        c.delegate = context.coordinator
        return c
    }

    func updateUIViewController(_ c: UIImagePickerController, context: Context) {}

    final class Taker: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let item: InboxItem
        /// The account it was asked in, whichever is in use by the time it is taken.
        private let phone = Beetle.phone
        init(_ item: InboxItem) { self.item = item }

        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            let image = info[.originalImage] as? UIImage
            phone.camera = nil
            if let image { phone.took(image, for: item) }
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
            phone.camera = nil
            // Not taken: the request waits in its notification again, without a sound.
            Task { await Beetle.notifier.show(item, state: phone.state, quiet: true, of: phone.owner) }
        }
    }
}
