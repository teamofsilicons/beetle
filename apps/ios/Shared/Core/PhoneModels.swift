import Foundation

// What Beetle says of the phone and the other devices: the iPhone’s and iPad’s alone.

struct Place: Hashable, Sendable, Identifiable {
    var name = ""
    var lat = 0.0
    var lng = 0.0
    var radius = 150.0
    var setBy: String?

    var id: String { name }

    init(_ j: JSON) {
        name = j.s("name"); lat = j.d("lat") ?? 0; lng = j.d("lng") ?? 0; radius = j.d("radius") ?? 150; setBy = j.so("set_by")
    }

    var json: JSON { .of(["name": name, "lat": lat, "lng": lng, "radius": radius, "set_by": setBy]) }
}

struct PhoneSilicon: Hashable, Sendable, Identifiable {
    var handle = ""
    var id = ""
    var name = ""
    var uuid: String?
    var seed: String?
    var pfp: String?
    /// Whether it may use any part of the phone at all.
    var allowed = true
    /// Part by part (notify, location…): "yes" (on the allow list), "no" (blocked), "ask" (neither: it has to ask).
    var access: [String: String] = [:]
    /// What was chosen for it on this device: "always", "ask", "folders" or "deny". A part that is not here
    /// was not chosen yet. Nil from a Beetle that knows no choices.
    var choices: [String: String]?

    init(_ j: JSON) {
        choices = j["choices"].object?.compactMapValues(\.string)
        handle = j.s("handle"); id = j.s("id"); name = j.s("name"); uuid = j.so("uuid"); seed = j.so("seed"); pfp = j.so("pfp")
        allowed = j["allowed"].boolOrNil ?? true
        access = (j["access"].object ?? [:]).compactMapValues { $0.string }
    }

    var who: Who { Who(id: id, name: name, pfp: pfp, kind: "silicon", uuid: uuid, seed: seed) }

    /// Whether it may use a part of this phone at all, asked each time or not.
    func may(_ cap: PhoneCap) -> Bool {
        guard let choices else { return PhoneWords.may(mode: cap.mode, mark: access[cap.id]) }
        return cap.mode != "off" && PhoneWords.lets(choices[cap.id])
    }
}

/// A part of the phone silicons may be let into: notify, location, bluetooth, wifi, triggers, widgets.
/// `mode` says who may use it: "list" (only silicons on the allow list; the others ask), "all"
/// (every silicon but the blocked ones) or "off" (nobody, and nobody may ask).
struct PhoneCap: Hashable, Sendable, Identifiable {
    var id = ""
    var label = ""
    var about = ""
    var mode = "list"
    /// The mode it has until the carbon picks one: "all" for what tells silicons little (widgets,
    /// rules, Bluetooth, Wi-Fi), "list" for notifications and location.
    var normal = "list"
    /// Only a computer has it, and only the computer itself can allow it.
    var hereOnly = false
    init(_ j: JSON) { hereOnly = j.b("here_only"); id = j.s("id"); label = j.s("label"); about = j.s("about"); normal = j.so("default") ?? "list"; mode = j.so("mode") ?? normal }
}

/// A silicon asks to use parts of the phone (`caps`), with its reason (`why`); waiting for the carbon's answer.
struct AccessRequest: Hashable, Sendable, Identifiable {
    var id = ""
    var handle = ""
    var silicon: Who?
    var caps: [String] = []
    var why = ""
    var at: String?
    /// The whole request as one sentence, from Beetle.
    var says: String?
    /// The device it is about, by name and id; none for one that is not about a certain device.
    var device: String?
    var deviceId: String?
    /// The parts among `caps` that only that device itself can allow (a computer's terminal).
    var onlyThere: [String] = []

    init(_ j: JSON) {
        id = j.s("id"); handle = j.s("handle"); silicon = j.opt("silicon", Who.init); caps = j.strings("caps")
        why = j.s("why"); at = j.so("at"); says = j.so("says"); device = j["source"].so("name"); deviceId = j["source"].so("id"); onlyThere = j.strings("only_there")
    }

    /// What it asks, as one sentence.
    func sentence(_ state: PhoneState) -> String {
        if let says, !says.isBlank { return says }
        let who = silicon ?? state.silicons.first { $0.handle == handle }?.who
        return PhoneWords.asks(who?.label ?? handle, caps, why: why)
    }
}

/// One of the carbon's devices with Beetle on it: this one, another phone, a computer.
struct PhoneDevice: Hashable, Sendable, Identifiable {
    var id = ""
    var name = ""
    var kind = ""
    var computer = false
    var this = false
    var off = false
    var online = false
    var seenAt: String?
    /// The parts it has: "on", "ask" (its system was not asked yet), "denied", or "" (nothing to turn on).
    var caps: [String: String] = [:]
    /// Silicon by silicon, what was chosen on this device alone.
    var access: [String: [String: String]] = [:]
    /// Silicon by silicon, how each part of it stands on this device, all said and done. Nil from an older Beetle.
    var marks: [String: [String: String]]?
    /// Silicon by silicon, what was chosen for each part on this device. Nil from a Beetle that knows no choices.
    var choices: [String: [String: String]]?
    /// A command waiting for a tap may be answered on a phone too (chosen at the computer).
    var phoneAsks = false

    init(_ j: JSON) {
        id = j.s("id"); name = j.s("name"); kind = j.s("kind"); computer = j.b("computer"); this = j.b("this"); off = j.b("off"); online = j.b("online")
        seenAt = j.so("seen_at"); caps = (j["caps"].object ?? [:]).mapValues { $0.string ?? "" }
        access = (j["access"].object ?? [:]).mapValues { ($0.object ?? [:]).compactMapValues(\.string) }
        marks = j["marks"].object?.mapValues { ($0.object ?? [:]).compactMapValues(\.string) }
        choices = j["choices"].object?.mapValues { ($0.object ?? [:]).compactMapValues(\.string) }
        phoneAsks = j.b("phone_asks")
    }
}

struct PhoneState: Sendable {
    /// Every device of theirs with Beetle on it, this one included.
    var devices: [PhoneDevice] = []
    var places: [Place] = []
    var rules: [Rule] = []
    var silicons: [PhoneSilicon] = []
    /// The widgets the carbon's silicons keep for their home screen.
    var widgets: [SiliconWidget] = []
    var push = false
    /// The parts of the phone, and who each is open to.
    var caps: [PhoneCap] = []
    /// The parts of all their devices; empty from an older Beetle.
    var allCaps: [PhoneCap] = []
    /// What silicons asked for and the carbon has not answered yet, oldest first.
    var requests: [AccessRequest] = []
    /// What each Beetle widget on this phone's home screen shows (spot id: widget key); only in an
    /// answer to a question that named this phone.
    var spots: [String: String] = [:]
    /// The carbon's phones wait while they are at another of their devices. Nil from a Beetle that knows nothing of it.
    var waits: Bool?
    var raw: JSON = .null

    init() {}
    init(_ j: JSON) {
        waits = j["attention"].so("phone").map { $0 != "always" }
        places = j.list("places", Place.init); rules = j.list("rules", Rule.init); silicons = j.list("silicons", PhoneSilicon.init)
        widgets = j.list("widgets", SiliconWidget.init); push = j.b("push"); caps = j.list("caps", PhoneCap.init); allCaps = j.list("all_caps", PhoneCap.init)
        requests = j.list("requests", AccessRequest.init); raw = j; devices = j.list("devices", PhoneDevice.init)
        spots = (j["spots"].object ?? [:]).compactMapValues { $0.string }
    }

    /// Beetle knows the choices: always allow, ask each time, deny.
    var chooses: Bool { silicons.contains { $0.choices != nil } }

    /// The parts by name and mode, whichever device has them.
    var parts: [PhoneCap] { allCaps.isEmpty ? caps : allCaps }

    /// Who may use what on one of their devices, another than this one: only parts it has. An older Beetle
    /// tells only what was chosen on that device alone.
    func allowed(on d: PhoneDevice) -> [(silicon: PhoneSilicon, parts: [String])] {
        let modes = Dictionary(parts.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        return silicons.compactMap { s in
            let on: [String]
            if let choices = d.choices {
                on = d.caps.keys.filter { modes[$0]?.mode != "off" && PhoneWords.lets(choices[s.handle]?[$0]) }
            } else if let marks = d.marks {
                on = d.caps.keys.filter { id in
                    let mark = marks[s.handle]?[id], cap = modes[id]
                    // What only the computer itself can allow is never open to all of them.
                    return cap?.hereOnly == true ? mark == "yes" && cap?.mode != "off" : PhoneWords.may(mode: cap?.mode ?? "list", mark: mark)
                }
            } else {
                on = (d.access[s.handle] ?? [:]).filter { $0.value == "yes" }.map(\.key)
            }
            return on.isEmpty ? nil : (s, PhoneWords.ordered(on.sorted()))
        }
    }

    /// What each of `caps` becomes when it is taken back: asked for again, or blocked where the part is
    /// open to every silicon (there, "ask" would leave it theirs).
    func takenBack(_ caps: [String]) -> [String: String] {
        Dictionary(caps.map { id in (id, parts.contains { $0.id == id && $0.mode == "all" && !$0.hereOnly } ? "no" : "ask") }, uniquingKeysWith: { a, _ in a })
    }
}

/// An alarm (`time`, HH:MM, on `days` or the next one) or a timer (`timer` seconds) for the phone's clock.
struct ClockOffer: Hashable, Sendable {
    var time: String?
    var days: [String] = []
    var timer: Int?
    init(_ j: JSON) { time = j.so("time"); days = j.strings("days"); timer = j.io("timer") }
}

/// Something a silicon sent this phone. `kind`: notify, locate, ask (a question: `options` as buttons),
/// photo (a photo of `title`), alarm, widget (a new `widget` to put on the home screen), access (a
/// silicon asks for `caps`; `id` is the request's), setup (`caps` were allowed and may still be off
/// in this phone's settings), permit (it wants to use `part` now, and the carbon says whether it may).
struct InboxItem: Hashable, Sendable, Identifiable {
    var seq = 0
    var id = ""
    var kind = ""
    var silicon: Who?
    var handle: String?
    var title = ""
    var text = ""
    var link: String?
    var chat: String?
    /// For a command on a computer: the terminal or job that waits for a tap.
    var ask: String?
    var options: [String] = []
    var alarm: ClockOffer?
    /// For a widget: its key (handle/id) in `PhoneState.widgets`.
    var widget: String?
    /// For access and setup: the parts of the phone it is about.
    var caps: [String] = []
    /// For setup: the phone that already took care of it (this one does nothing then), or nil.
    var device: String?
    var at: String?
    /// For an action: the part of the phone, what to do with it, and how.
    var part = ""
    var action = ""
    var args: JSON = .null
    /// For a permit: what was chosen for the part before ("ask"), or nil when nothing was yet.
    var choice: String?

    init(_ j: JSON) {
        choice = j.so("choice")
        let a = j["action"].isObject ? j["action"] : j
        part = a.s("part"); action = a.s("action"); args = a["args"]
        seq = j.i("seq"); id = j.s("id"); kind = j.s("kind"); silicon = j.opt("silicon", Who.init); handle = j.so("handle")
        title = j.s("title"); text = j.s("text"); link = j.so("link"); chat = j.so("chat"); ask = j.so("ask")
        options = j.strings("options"); alarm = j.opt("alarm", ClockOffer.init); widget = j.so("widget")
        caps = j.strings("caps"); device = j.so("device"); at = j.so("at")
    }
}
