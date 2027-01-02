import Foundation
import UserNotifications
import Intents
import UIKit
import CryptoKit

/// What a notification of Beetle's looks like, made in one place: the app makes them itself (a rule
/// that fired, what its look in the background found) and its notification extension makes them
/// from a push, which carries no words. Both say the same thing, with the same buttons.
enum NotifyKit {
    enum Category {
        static let message = "beetle.message"
        static let notice = "beetle.notice"
        static let photo = "beetle.photo"
        /// An alarm or timer a silicon offers. The `.open` ones bring Beetle up first (iOS still has
        /// to ask whether Beetle may set alarms); the others set it right from the notification.
        static let alarm = "beetle.clock.alarm"
        static let alarmOpen = "beetle.clock.alarm.open"
        static let timer = "beetle.clock.timer"
        static let timerOpen = "beetle.clock.timer.open"
        static let access = "beetle.access"
        static let setup = "beetle.setup"
        /// A silicon wants to use a part now. `.first`: nothing is chosen yet, so the buttons are the choice
        /// itself; `.notify`: the same without asking each time. The `.open` ones bring Beetle up, which
        /// still has to ask iOS for the part.
        static let permit = "beetle.permit"
        static let permitOpen = "beetle.permit.open"
        static let permitFirst = "beetle.permit.first"
        static let permitFirstOpen = "beetle.permit.first.open"
        static let permitNotify = "beetle.permit.notify"
        static let widget = "beetle.widget"
        /// A command on a computer that waits for a tap. `.long`: too long to read whole in a
        /// notification, so it is allowed only where all of it shows (Beetle opens).
        static let computer = "beetle.computer"
        static let computerLong = "beetle.computer.long"
        /// A call sent here from another of their devices.
        static let call = "beetle.call.offer"
        /// A question: one category per set of answers, since iOS fixes a category's buttons.
        static let ask = "beetle.ask."
    }

    enum Action {
        static let reply = "reply"
        static let read = "read"
        static let take = "take"
        static let set = "set"
        static let allow = "allow"
        static let later = "later"
        static let typed = "typed"
        static let choice = "choice."
        /// An answer to a permit or a request, by the word Beetle takes for it.
        static let permit = "permit."
        static let runIt = "computer.allow"
        static let dontRun = "computer.deny"
        static let takeCall = "call.take"
        static let notHere = "call.nothere"
    }

    private static var defaults: UserDefaults { Config.defaults }

    // ---------- categories ----------

    private static func action(_ id: String, _ title: String, _ symbol: String, _ options: UNNotificationActionOptions = []) -> UNNotificationAction {
        UNNotificationAction(identifier: id, title: title, options: options, icon: UNNotificationActionIcon(systemImageName: symbol))
    }

    private static func typing(_ id: String, _ title: String, placeholder: String) -> UNNotificationAction {
        UNTextInputNotificationAction(identifier: id, title: title, options: [], icon: UNNotificationActionIcon(systemImageName: "arrowshape.turn.up.left"),
                                      textInputButtonTitle: "Send", textInputPlaceholder: placeholder)
    }

    /// The sets of answers questions were asked with, newest last.
    private static var asks: [[String]] {
        get { (defaults.array(forKey: "notify_asks") as? [[String]]) ?? [] }
        set { defaults.set(Array(newValue.suffix(24)), forKey: "notify_asks") }
    }

    static func askCategory(_ options: [String]) -> String {
        let digest = SHA256.hash(data: Data(options.joined(separator: "\u{1f}").utf8))
        return Category.ask + digest.prefix(6).map { String(format: "%02x", $0) }.joined()
    }

    /// The buttons of a permit. A yes takes the phone unlocked (from the lock screen, iOS asks for that itself); a no does not.
    private static func permitActions(_ part: String, _ choice: String?, open: Bool) -> [UNNotificationAction] {
        PhoneWords.answers(part, choice).map { a in
            let yes = PhoneWords.isYes(a.answer)
            let symbol = a.answer == "always" ? "checkmark.circle" : a.answer == "each" ? "questionmark.circle" : yes ? "checkmark" : "xmark"
            return action(Action.permit + a.answer, a.label, symbol, yes ? (open ? [.foreground] : [.authenticationRequired]) : [])
        }
    }

    /// The category whose buttons are the answers for `part`, and whether a yes has to bring Beetle up first.
    static func permitCategory(_ parts: [String], _ choice: String?) -> (id: String, opens: Bool) {
        let opens = !PhoneWords.lacking(parts, can).isEmpty
        if choice == nil, parts == ["notify"] { return (Category.permitNotify, false) }
        if choice == nil { return (opens ? Category.permitFirstOpen : Category.permitFirst, opens) }
        return (opens ? Category.permitOpen : Category.permit, opens)
    }

    static func categories() -> Set<UNNotificationCategory> {
        var all: Set<UNNotificationCategory> = [
            UNNotificationCategory(identifier: Category.message, actions: [
                typing(Action.reply, "Reply", placeholder: "Message"),
                action(Action.read, "Mark as read", "checkmark.circle"),
            ], intentIdentifiers: ["INSendMessageIntent"], options: []),
            UNNotificationCategory(identifier: Category.notice, actions: [], intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: Category.photo, actions: [action(Action.take, "Take photo", "camera", [.foreground])], intentIdentifiers: [], options: [.customDismissAction]),
            UNNotificationCategory(identifier: Category.alarm, actions: [action(Action.set, "Set alarm", "alarm")], intentIdentifiers: [], options: [.customDismissAction]),
            UNNotificationCategory(identifier: Category.alarmOpen, actions: [action(Action.set, "Set alarm", "alarm", [.foreground])], intentIdentifiers: [], options: [.customDismissAction]),
            UNNotificationCategory(identifier: Category.timer, actions: [action(Action.set, "Start timer", "timer")], intentIdentifiers: [], options: [.customDismissAction]),
            UNNotificationCategory(identifier: Category.timerOpen, actions: [action(Action.set, "Start timer", "timer", [.foreground])], intentIdentifiers: [], options: [.customDismissAction]),
            UNNotificationCategory(identifier: Category.access, actions: [
                action(Action.allow, "Allow", "checkmark", [.foreground]),
                action(Action.later, "Not now", "clock"),
            ], intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: Category.setup, actions: [], intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: Category.permit, actions: permitActions("", "ask", open: false), intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: Category.permitOpen, actions: permitActions("", "ask", open: true), intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: Category.permitFirst, actions: permitActions("", nil, open: false), intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: Category.permitFirstOpen, actions: permitActions("", nil, open: true), intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: Category.permitNotify, actions: permitActions("notify", nil, open: false), intentIdentifiers: [], options: []),
            // Allowing something on a computer takes the phone unlocked.
            UNNotificationCategory(identifier: Category.computer, actions: [
                action(Action.runIt, "Allow", "checkmark", [.authenticationRequired]),
                action(Action.dontRun, "Don’t allow", "xmark"),
            ], intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: Category.computerLong, actions: [action(Action.dontRun, "Don’t allow", "xmark")], intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: Category.widget, actions: [], intentIdentifiers: [], options: []),
            UNNotificationCategory(identifier: Category.call, actions: [
                action(Action.takeCall, "Take", "phone", [.foreground]),
                action(Action.notHere, "Not here", "xmark"),
            ], intentIdentifiers: [], options: []),
        ]
        for options in asks {
            var actions = options.enumerated().map { action(Action.choice + String($0.offset), $0.element, "hand.tap") }
            // With two answers or fewer there is room for the carbon's own words.
            if options.count <= 2 { actions.append(typing(Action.typed, "Reply", placeholder: "Your answer")) }
            all.insert(UNNotificationCategory(identifier: askCategory(options), actions: actions, intentIdentifiers: [], options: [.customDismissAction]))
        }
        return all
    }

    /// "Take your call here?": who it is with and where it is, and the two answers.
    static func call(_ content: UNMutableNotificationContent, _ o: CallOffer) -> UNNotificationContent {
        guard !o.ringid.isBlank else { return content }
        let who = o.group && !o.others.isEmpty ? "\(o.with.label) and \(o.others.count) more" : o.with.label
        content.title = "Take your call here?"
        content.subtitle = AccountHere.says(SessionStore.shared.owner) ?? ""
        content.body = "\(o.video ? "Video call" : "Call") with \(who)\(o.from.name.nilIfBlank.map { ", on \($0)" } ?? "")"
        content.categoryIdentifier = Category.call
        content.threadIdentifier = "call-\(o.ringid)"
        content.interruptionLevel = .timeSensitive
        return content
    }

    static func register() { UNUserNotificationCenter.current().setNotificationCategories(categories()) }

    /// The category for a question with these answers, made known to iOS if it is new.
    static func ensureAsk(_ options: [String]) async -> String {
        let id = askCategory(options)
        if !asks.contains(options) {
            asks = asks + [options]
            register()
            // iOS takes a moment to know a new category; a notification sent before has no buttons.
            try? await Task.sleep(nanoseconds: 250_000_000)
        }
        return id
    }

    // ---------- what was shown already ----------

    /// What a silicon sent that this phone already showed (by the extension, from a push): the app
    /// reads the same inbox a moment later and does not show it again.
    private static var shown: [String] {
        get { defaults.stringArray(forKey: "inbox_shown") ?? [] }
        set { defaults.set(Array(newValue.suffix(80)), forKey: "inbox_shown") }
    }

    static func markShown(_ id: String) { if !shown.contains(id) { shown = shown + [id] } }
    static func wasShown(_ id: String) -> Bool { shown.contains(id) }
    static func forget() { for k in ["inbox_shown", "notify_asks", "phone_can", "alarms_ok"] { defaults.removeObject(forKey: k) } }

    /// What this phone lets Beetle do, as the app last saw it (the extension cannot ask iOS itself).
    static var can: PhoneCan {
        get { (defaults.string(forKey: "phone_can").flatMap(JSON.parse)).map(PhoneCan.init) ?? PhoneCan() }
        set { defaults.set(newValue.json.text, forKey: "phone_can") }
    }

    /// Beetle may set alarms and timers without asking iOS first.
    static var alarmsOK: Bool {
        get { defaults.bool(forKey: "alarms_ok") }
        set { defaults.set(newValue, forKey: "alarms_ok") }
    }

    // ---------- what a notification carries ----------

    /// Everything about a notification that Beetle reads back when it is tapped or answered.
    static func info(_ pairs: KeyValuePairs<String, Any?>) -> [AnyHashable: Any] {
        var d: [String: Any] = [:]
        for (k, v) in pairs { if let v { d[k] = v } }
        return ["beetle": d]
    }

    static func beetle(_ info: [AnyHashable: Any]) -> JSON {
        // FCM-style payloads carry everything as text; APNs carries it as it is.
        if let s = info["beetle"] as? String { return JSON.parse(s) ?? .null }
        return JSON(any: info["beetle"] as? [String: Any])
    }

    static func pack(_ i: InboxItem) -> String {
        JSON.of([
            "seq": i.seq, "id": i.id, "kind": i.kind, "silicon": i.silicon?.json, "handle": i.handle, "title": i.title, "text": i.text,
            "link": i.link, "chat": i.chat, "options": i.options,
            "alarm": i.alarm.map { JSON.of(["time": $0.time, "days": $0.days, "timer": $0.timer]) },
            "widget": i.widget, "caps": i.caps, "device": i.device, "at": i.at, "ask": i.ask,
            "part": i.part.nilIfBlank, "choice": i.choice,
        ]).text
    }

    static func item(_ b: JSON) -> InboxItem? { b.so("item").flatMap(JSON.parse).map(InboxItem.init) }

    // ---------- faces ----------

    private static let faces = NSCache<NSString, NSData>()

    /// Someone's picture as a square bitmap: their photo, a silicon's creature, a group's mark or
    /// their initials on their own colour, as the app draws them.
    static func faceData(_ who: Who, group: Bool = false, side: CGFloat = 192) async -> Data? {
        let cacheKey = "\(group ? "g" : "p"):\(who.id):\(who.photo ?? who.creature):\(who.name)" as NSString
        if let hit = faces.object(forKey: cacheKey) { return hit as Data }
        var image: UIImage?
        if let photo = who.photo {
            let url = photo.hasPrefix("http") ? photo : Api.shared.base + photo
            if let got = await Pictures.shared.image(url, pixels: side * 2), got.images == nil { image = got }
        }
        let photoMissed = image == nil && who.photo != nil
        if image == nil {
            image = await MainActor.run { drawn(who, group: group, side: side) }
        }
        guard let data = image?.pngData() else { return nil }
        // What was drawn because a photo did not come is not kept: the photo may come the next time.
        if !photoMissed { faces.setObject(data as NSData, forKey: cacheKey) }
        return data
    }

    @MainActor
    private static func drawn(_ who: Who, group: Bool, side: CGFloat) -> UIImage {
        if who.isSilicon && !group { return Creature.image(who.creature, side: side, face: true) }
        let tone = toneOf(group ? (who.id.isBlank ? who.name : who.id) : (who.uuid ?? (who.id.isBlank ? who.name : who.id)))
        let format = UIGraphicsImageRendererFormat()
        format.opaque = true
        format.scale = 1
        return UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format).image { ctx in
            UIColor(tone.tint).setFill()
            ctx.fill(CGRect(x: 0, y: 0, width: side, height: side))
            if group, let p = Symbols.picture(Ph.usersThree, size: side * 0.5, fill: true)?.withTintColor(UIColor(tone.ink), renderingMode: .alwaysOriginal) {
                p.draw(at: CGPoint(x: (side - p.size.width) / 2, y: (side - p.size.height) / 2))
                return
            }
            let s = NSAttributedString(string: initials(who.name.isBlank ? who.id : who.name), attributes: [.font: Fonts.allo(side * 0.38, 500), .foregroundColor: UIColor(tone.ink)])
            let size = s.size()
            s.draw(at: CGPoint(x: (side - size.width) / 2, y: (side - size.height) / 2))
        }
    }

    static func face(_ who: Who, group: Bool = false) async -> INImage? {
        await faceData(who, group: group).map { INImage(imageData: $0) }
    }

    private static func person(_ who: Who, key: String, name: String? = nil, image: INImage?) -> INPerson {
        let id = who.id.isBlank ? key : who.id
        return INPerson(personHandle: INPersonHandle(value: id, type: .unknown), nameComponents: nil, displayName: name ?? who.label,
                        image: image, contactIdentifier: nil, customIdentifier: id, isMe: false, suggestionType: .none)
    }

    private static var me: INPerson {
        INPerson(personHandle: INPersonHandle(value: "me", type: .unknown), nameComponents: nil, displayName: "You",
                 image: nil, contactIdentifier: nil, customIdentifier: "me", isMe: true, suggestionType: .none)
    }

    /// A message as iOS knows them: who it is from, with their face, in which conversation.
    /// `picture`: a group's own picture, when it has one (else its mark is drawn).
    static func intent(key: String, title: String, group: Bool, picture: String? = nil, from: Who, text: String, incoming: Bool) async -> INSendMessageIntent {
        let whole = Who(id: key, name: title, pfp: group ? picture : nil, kind: "group")
        let sender = incoming ? person(from, key: key, name: group ? nil : placed(from.label), image: await face(from)) : nil
        let other = person(group ? whole : from, key: key, name: placed((group ? whole : from).label), image: incoming ? nil : await face(from, group: group))
        let intent = INSendMessageIntent(
            recipients: incoming ? (group ? [me, other] : [me]) : [other],
            outgoingMessageType: .outgoingMessageText, content: text.isEmpty ? nil : text,
            speakableGroupName: group ? INSpeakableString(spokenPhrase: placed(title)) : nil,
            conversationIdentifier: NamedChat(key, of: SessionStore.shared.owner).name, serviceName: "Beetle", sender: sender, attachments: nil)
        if group, let mark = await face(whole, group: true) {
            intent.setImage(mark, forParameterNamed: \.speakableGroupName)
        }
        return intent
    }

    /// Dresses `content` as coming from `from` (their name and face where the app's icon would be).
    /// Left as it was when iOS will not have it.
    private static func asFrom(_ content: UNMutableNotificationContent, key: String, title: String, group: Bool, picture: String? = nil, who: Who, text: String) async -> UNNotificationContent {
        let intent = await intent(key: key, title: title, group: group, picture: picture, from: who, text: text, incoming: true)
        let interaction = INInteraction(intent: intent, response: nil)
        interaction.direction = .incoming
        try? await interaction.donate()
        return (try? content.updating(from: intent)) ?? content
    }

    /// A name with the account it is in, where there are several.
    private static func placed(_ name: String) -> String { AccountHere.says(SessionStore.shared.owner).map { "\(name) · \($0)" } ?? name }

    // ---------- messages ----------

    /// A message in `key`'s chat: a communication notification, grouped with the chat's others.
    static func message(_ content: UNMutableNotificationContent, key: String, title: String, group: Bool, picture: String? = nil, from: Who, text: String, at: Double?, voice: Voice = .aloud) async -> UNNotificationContent {
        let line = text.isBlank ? "Sent something" : text
        // With several accounts here it says which one it is for: "Pebble · Acme". (iOS shows no second line for a message.)
        content.title = placed(group ? title : from.label)
        content.subtitle = group ? from.label : ""
        content.body = line
        let name = NamedChat(key, of: SessionStore.shared.owner).name
        content.threadIdentifier = name
        content.filterCriteria = name                            // a Focus set to only some chats (BeetleFocusFilter)
        content.categoryIdentifier = Category.message
        give(content, voice)
        var b = (content.userInfo["beetle"] as? [String: Any]) ?? [:]
        b["type"] = "message"; b["key"] = key; b["title"] = title; b["group"] = group
        if let at { b["at"] = at }
        content.userInfo["beetle"] = b
        let dressed = await asFrom(content, key: key, title: title, group: group, picture: picture, who: from, text: line)
        return dressed
    }

    // ---------- what silicons send ----------

    /// Fills `content` with what a silicon sent this phone. Nil when there is nothing to show for it
    /// (it is for another phone, it was answered already, its widget is on the home screen).
    /// `placed` are the silicons' widgets on the home screen, when that is known here.
    static func fill(_ content: UNMutableNotificationContent, item: InboxItem, state: PhoneState, deviceId: String, placed: [String]?, voice: @autoclosure () -> Voice = .aloud) async -> UNNotificationContent? {
        let who = item.silicon
        let name = who?.label ?? "Your silicon"
        let chat = item.chat ?? item.handle.map { "s:\($0)" }
        var headline = ""          // the first line under the silicon's name, when iOS shows its face
        var body = ""
        var plainTitle = ""        // when it does not
        var plainBody = ""
        var category = Category.notice
        var extra: [String: Any] = [:]

        switch item.kind {
        case "notify":
            headline = item.title
            body = item.text
            plainTitle = item.title.isBlank ? (who?.label ?? "Beetle") : item.title
            plainBody = item.text
            if item.title.isBlank { headline = ""; body = item.text }
            if item.text.isBlank { headline = ""; body = item.title }
        // Something iOS does only with Beetle open: a tap opens it, and it is done.
        case "action":
            body = item.text.nilIfBlank ?? PhoneWords.wants(item.part, item.action, item.args)
            plainTitle = name
            plainBody = body
        case "ask":
            let options = Array((item.options.isEmpty ? ["Yes", "No"] : item.options).prefix(3))
            category = await ensureAsk(options)
            headline = item.text.isBlank ? "" : item.title
            body = item.text.isBlank ? item.title : item.text
            plainTitle = "\(name) asks"
            plainBody = [item.title, item.text].filter { !$0.isBlank }.joined(separator: "\n")
            extra["options"] = options
        case "photo":
            let what = item.title.prefix(1).uppercased() + item.title.dropFirst()
            category = Category.photo
            headline = "Asks for a photo"
            body = what
            plainTitle = "\(name) asks for a photo"
            plainBody = what
        case "alarm":
            guard let a = item.alarm else { return nil }
            let timer = a.timer != nil
            category = alarmsOK ? (timer ? Category.timer : Category.alarm) : (timer ? Category.timerOpen : Category.alarmOpen)
            let words = [PhoneWords.days(a), item.title.nilIfBlank].compactMap { $0 }.joined(separator: " · ")
            headline = PhoneWords.clock(a)
            body = words.isBlank ? "Touch and hold to \(timer ? "start it" : "set it")." : words
            plainTitle = PhoneWords.clock(a)
            plainBody = words.isBlank ? "From \(who?.label ?? "your silicon")" : words
        case "widget":
            guard let key = item.widget, state.widgets.contains(where: { $0.key == key }), !(placed ?? []).contains(key) else { return nil }
            category = Category.widget
            headline = item.title
            body = "A widget for your home screen. Touch and hold the home screen, tap Edit, then Add Widget, and pick Beetle."
            plainTitle = item.title
            plainBody = "\(name) made this widget for your home screen. Touch and hold the home screen, tap Edit, then Add Widget, and pick Beetle."
        case "access":
            guard let q = state.requests.first(where: { $0.id == item.id }) else { return nil }
            // Only the computer itself can allow it: there is nothing to press here.
            category = q.onlyThere.isEmpty ? Category.access : Category.setup
            if state.chooses, q.onlyThere.isEmpty {
                let made = permitCategory(q.caps, nil)
                category = made.id
                extra["opens"] = made.opens
            }
            // The parts these words name: its buttons answer for those and no others.
            extra["caps"] = q.caps
            body = q.sentence(state) + (q.onlyThere.isEmpty ? "" : " Open Beetle on \(q.device ?? "that computer") to allow it.")
            plainTitle = name
            plainBody = body
        case "permit":
            let made = permitCategory([item.part], item.choice)
            category = made.id
            extra["opens"] = made.opens
            headline = item.title
            body = item.text
            plainTitle = item.title
            plainBody = item.text
        case "computer":
            category = item.text.count > 160 || item.text.split(separator: "\n").count > 4 ? Category.computerLong : Category.computer
            headline = item.title
            body = item.text
            plainTitle = item.title
            plainBody = item.text
            extra["ask"] = item.ask ?? ""
        case "setup":
            // Allowed somewhere else (the web, another phone): this phone's own settings may still be off.
            guard item.device != deviceId else { return nil }
            let off = PhoneWords.lacking(item.caps, can)
            guard !off.isEmpty else { return nil }
            let what = PhoneWords.capWords(off, state.caps)
            let them = off.count > 1 ? "them" : "it"
            category = Category.setup
            headline = "Turn on \(what)"
            // No silicon named: the part was opened to all of them.
            body = "\(who?.label ?? "Your silicons") can use \(them) once this \(PhoneWords.device) has \(them) on."
            plainTitle = "Turn on \(what)"
            plainBody = "\(who?.label ?? "Your silicons") can use \(them) once this \(PhoneWords.device) has \(them) on"
            extra["caps"] = off
        default:
            return nil
        }

        let place = AccountHere.says(SessionStore.shared.owner) ?? ""
        content.title = plainTitle
        content.subtitle = place
        content.body = plainBody
        content.categoryIdentifier = category
        give(content, voice())
        content.threadIdentifier = "silicon:" + (item.handle ?? who?.id ?? "all")
        var b: [String: Any] = ["type": item.kind, "id": item.id, "item": pack(item)]
        if let chat { b["key"] = chat; content.filterCriteria = NamedChat(chat, of: SessionStore.shared.owner).name }
        if let link = item.link { b["link"] = link }
        if let old = content.userInfo["beetle"] as? [String: Any], let f = old["for"] { b["for"] = f }
        for (k, v) in extra { b[k] = v }
        content.userInfo["beetle"] = b
        guard let who else { return content }
        // From the silicon itself: its name and face, then what it says. iOS shows such a
        // notification as a message (the name, then the words), with no line between: the
        // headline is the words' first line.
        let said = [headline, body].filter { !$0.isBlank }.joined(separator: "\n")
        content.subtitle = ""
        content.body = said
        let dressed = await asFrom(content, key: chat ?? who.id, title: who.label, group: false, who: who, text: said)
        if dressed === content {
            // iOS would not dress it: back to words that name the silicon themselves.
            content.title = plainTitle; content.subtitle = place; content.body = plainBody
        }
        return dressed
    }
}
