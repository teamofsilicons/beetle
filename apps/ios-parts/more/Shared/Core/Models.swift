import Foundation

// Beetle's shapes, as its server answers them (server/*.js) and as the Android app reads them
// (data/Models.kt). Each is read from loose JSON with a default for every field.

struct Account: Hashable, Sendable {
    var uuid: String?
    var id = ""
    var kind: String?
    var displayName: String?
    var pfpUrl: String?
    var timezone: String?

    init(_ j: JSON) {
        uuid = j.so("uuid"); id = j.s("id"); kind = j.so("kind")
        displayName = j.so("display_name"); pfpUrl = j.so("pfp_url"); timezone = j.so("timezone")
    }

    var name: String { displayName.flatMap { $0.isBlank ? nil : $0 } ?? id }
    var who: Who { Who(id: id, name: name, pfp: pfpUrl, kind: "carbon", uuid: uuid) }
}

struct HostInfo: Hashable, Sendable {
    var dev = false
    var viaInterface = false
    var accountsUrl: String?
    var ringUrl: String?
    var dmUrl: String?

    init() {}
    init(_ j: JSON) {
        dev = j.b("dev"); viaInterface = j.b("interface")
        accountsUrl = j.so("accountsUrl"); ringUrl = j.so("ringUrl"); dmUrl = j.so("dmUrl")
    }
}

struct Me: Hashable, Sendable {
    var account: Account?
    var mode: String?
    var member = false
    var host = HostInfo()

    init(_ j: JSON) {
        account = j.opt("account", Account.init); mode = j.so("mode"); member = j.b("member")
        host = j.opt("host", HostInfo.init) ?? HostInfo()
    }
}

/// Someone as Beetle's pages show them: a person, a silicon, or (for a list) a group.
struct Who: Hashable, Sendable, Identifiable {
    var id = ""
    var name = ""
    var pfp: String?
    var kind: String?
    var uuid: String?
    /// A silicon whose picture is the creature Beetle drew for it: what the creature is drawn from.
    var seed: String?
    var me = false
    var owner = false
    var pending = false
    var deleted = false

    init(id: String = "", name: String = "", pfp: String? = nil, kind: String? = nil, uuid: String? = nil, seed: String? = nil) {
        self.id = id; self.name = name; self.pfp = pfp; self.kind = kind; self.uuid = uuid; self.seed = seed
    }

    init(_ j: JSON) {
        id = j.s("id"); name = j.s("name"); pfp = j.so("pfp"); kind = j.so("kind"); uuid = j.so("uuid"); seed = j.so("seed")
        me = j.b("me"); owner = j.b("owner"); pending = j.b("pending"); deleted = j.b("deleted")
    }

    var json: JSON { .of(["id": id, "name": name, "pfp": pfp, "kind": kind, "uuid": uuid, "seed": seed]) }

    var isSilicon: Bool { kind == "silicon" || id.hasPrefix("si:") }
    var label: String { name.isBlank ? id : name }
    /// Their photo, when they have one. Iris's default for a silicon is no photo: its creature is drawn instead.
    var photo: String? {
        guard let pfp, !pfp.isBlank, !(isSilicon && isIrisDefault(pfp)) else { return nil }
        return pfp
    }
    /// What a silicon's creature and colours are made from: its seed when Beetle picked one, else its uuid.
    var creature: String {
        if let seed, !seed.isBlank { return seed }
        if let uuid, !uuid.isBlank { return uuid }
        return id
    }
    var firstName: String { String(label.split(separator: " ").first ?? Substring(label)) }
}

/// Iris's own address for a silicon's default picture: a drawing, not a photo someone chose.
func isIrisDefault(_ url: String?) -> Bool { url?.hasPrefix("https://iris.teamofsilicons.com/pfp/silicon") ?? false }

struct Last: Hashable, Sendable {
    var text = ""
    var at: String?
    var from: Who?
    var mine = false
    var status: String?

    init(text: String = "", at: String? = nil, from: Who? = nil, mine: Bool = false) {
        self.text = text; self.at = at; self.from = from; self.mine = mine
    }

    init(_ j: JSON) {
        text = j.s("text"); at = j.so("at"); from = j.opt("from", Who.init); mine = j.b("mine"); status = j.so("status")
    }
}

/// One chat in the list: `s:<handle>` for a silicon on this Beetle, `c:<conversation>` for any other.
struct RailItem: Hashable, Sendable, Identifiable {
    var key = ""
    var kind = "carbon"
    var cid: String?
    var title = ""
    var accountId: String?
    var uuid: String?
    var seed: String?
    var pfp: String?
    var handle: String?
    var role: String?
    var stage: String?
    var state: String?
    var last: Last?
    var unread = 0
    var at: String?

    var id: String { key }

    init(_ j: JSON) {
        key = j.s("key"); kind = j.so("kind") ?? "carbon"; cid = j.so("cid"); title = j.s("title")
        accountId = j.so("id"); uuid = j.so("uuid"); seed = j.so("seed"); pfp = j.so("pfp"); handle = j.so("handle")
        role = j.so("role"); stage = j.so("stage"); state = j.so("state")
        last = j.opt("last", Last.init); unread = j.i("unread"); at = j.so("at")
    }

    var isSilicon: Bool { kind == "silicon" }
    var isGroup: Bool { kind == "group" }
    var who: Who { Who(id: accountId ?? key, name: title, pfp: pfp, kind: kind, uuid: uuid, seed: seed) }
    /// A silicon its custodian made and never deployed: it opens on the Review page, to finish.
    var unfinished: Bool { isSilicon && stage == "setup" && role == "custodian" && handle != nil }
    var name: String { title.isBlank ? (accountId ?? "Chat") : title }
}

struct Rail: Sendable {
    var dm = false
    var items: [RailItem] = []
    var stale = false
    var partial = false

    init(_ j: JSON) {
        dm = j.b("dm"); items = j.list("items", RailItem.init); stale = j.b("stale"); partial = j.b("partial")
    }
}

struct Invitation: Hashable, Sendable, Identifiable {
    var kind = "chat"
    var invitationId = ""
    var title = ""
    var about = ""
    var by: Who?
    var with: Who?
    var at: String?

    var id: String { kind + ":" + invitationId }

    init(_ j: JSON) {
        kind = j.so("kind") ?? "chat"; invitationId = j.s("id"); title = j.s("title"); about = j.s("about")
        by = j.opt("by", Who.init); with = j.opt("with", Who.init); at = j.so("at")
    }
}

struct Attachment: Hashable, Sendable {
    var kind = "file"
    var url = ""
    var link: String?
    var name = ""
    var mime: String?
    var size: Int?
    var voice = false
    var spoken = false
    var duration = 0
    var transcript = ""
    var preview: String?
    /// How big a picture, GIF or video is, when Silicon DM says so: its place is kept before it loads.
    var width: Int?
    var height: Int?
    /// What a send carries back: Beetle's sealed reference to an uploaded file.
    var ref: String?
    /// A GIF picked to send (Silicon DM's own shape).
    var gif: Gif?
    /// Only on this phone: a file still uploading or a picture shown before it is sent.
    var local: String?

    init() {}
    init(_ j: JSON) {
        kind = j.so("kind") ?? "file"; url = j.s("url"); link = j.so("link"); name = j.s("name"); mime = j.so("mime")
        size = j.io("size"); voice = j.b("voice"); spoken = j.b("spoken"); duration = j.i("duration")
        transcript = j.s("transcript"); preview = j.so("preview"); width = j.io("width"); height = j.io("height")
        ref = j.so("ref"); gif = j.opt("gif", Gif.init); local = j.so("local")
    }

    var json: JSON {
        .of(["kind": kind, "url": url, "link": link, "name": name, "mime": mime, "size": size, "voice": voice, "spoken": spoken,
             "duration": duration, "transcript": transcript, "preview": preview, "width": width, "height": height,
             "ref": ref, "gif": gif?.json, "local": local])
    }
}

struct Gif: Hashable, Sendable {
    var providerId = ""
    var url = ""
    var previewUrl: String?
    var title = ""
    /// How big it is, as the search said: it goes with the GIF, so every chat keeps its place.
    var width: Int?
    var height: Int?

    init(_ j: JSON) {
        providerId = j.s("provider_id"); url = j.s("url"); previewUrl = j.so("preview_url"); title = j.s("title")
        width = j.io("width"); height = j.io("height")
    }

    var json: JSON { .of(["provider_id": providerId, "url": url, "preview_url": previewUrl, "title": title, "width": width, "height": height]) }
}

struct Reply: Hashable, Sendable {
    var id = ""
    var code: String?
    var from = Who()
    var text = ""
    var gone = false

    init(id: String, from: Who, text: String) { self.id = id; self.from = from; self.text = text }
    init(_ j: JSON) {
        id = j.s("id"); code = j.so("code"); from = j.opt("from", Who.init) ?? Who(); text = j.s("text"); gone = j.b("gone")
    }
}

struct Step: Hashable, Sendable, Identifiable {
    var id = ""
    var kind = ""
    var label = ""
    var detail = ""
    var status = ""

    init(_ j: JSON) {
        id = j.s("id"); kind = j.s("kind"); label = j.s("label"); detail = j.s("detail"); status = j.s("status")
    }
}

/// A message of a chat, or what a silicon's turn did (`steps`, no words) when the reply went over DM.
struct Entry: Hashable, Sendable, Identifiable {
    var id = ""
    var code: String?
    var role = "other"
    var text = ""
    var at: String?
    var steps: [Step] = []
    var from: Who?
    var attachments: [Attachment] = []
    var edited = false
    var reply: Reply?
    var status: String?
    var nonce: String?
    var ms: Int?
    var error: JSON = .null
    var changed = false
    /// The carbon may delete it for everyone: their own, or one of a silicon they look after.
    var deletable = false
    /// Passed on from another chat; `silicon` when a silicon wrote it (its words are Markdown then).
    var forwarded: Bool = false
    var forwardedSilicon = false
    var editedAt: String?
    var deliveredAt: String?
    var readAt: String?

    init() {}
    init(_ j: JSON) {
        id = j.s("id"); code = j.so("code"); role = j.so("role") ?? "other"; text = j.s("text"); at = j.so("at")
        steps = j.list("steps", Step.init); from = j.opt("from", Who.init); attachments = j.list("attachments", Attachment.init)
        edited = j.b("edited"); reply = j.opt("reply", Reply.init); status = j.so("status"); nonce = j.so("nonce")
        ms = j.io("ms"); error = j["error"]; changed = j.b("changed"); deletable = j.b("deletable")
        forwarded = j["forwarded"].isObject; forwardedSilicon = j["forwarded"].b("silicon")
        editedAt = j.so("edited_at"); deliveredAt = j.so("delivered_at"); readAt = j.so("read_at")
    }

    var mine: Bool { role == "user" }
    var bubbly: Bool { (role == "user" || role == "other" || role == "silicon") && (!text.isBlank || !attachments.isEmpty) }
    var errorText: String? {
        guard case .string(let s) = error, !s.isBlank, s != "true" else { return nil }
        return s
    }

    /// What a list says of a message without words.
    var label: String {
        guard let a = attachments.first else { return "" }
        if a.voice { return "Voice note" }
        switch a.kind {
        case "image": return "Photo"
        case "gif": return "GIF"
        case "video": return "Video"
        case "link": return "Link"
        case "audio": return "Audio"
        default: return "File"
        }
    }
}

struct Live: Hashable, Sendable {
    var id = ""
    var startedAt: String?
    var steps: [Step] = []
    var text = ""

    init(_ j: JSON) {
        id = j.s("id"); startedAt = j.so("startedAt"); steps = j.list("steps", Step.init); text = j.s("text")
    }
}

struct History: Sendable {
    var entries: [Entry] = []
    var live: Live?
    var via: String?

    init(_ j: JSON) {
        entries = j.list("entries", Entry.init); live = j.opt("live", Live.init); via = j.so("via")
    }
}

struct OmniModel: Hashable, Sendable {
    var name = ""
    var address: String?
    init(_ j: JSON) { name = j.s("name"); address = j.so("address") }
}

struct SiliconStatus: Hashable, Sendable {
    var state: String?
    var since: String?
    var usable: [String] = []
    init(_ j: JSON) { state = j.so("state"); since = j.so("since"); usable = j.strings("usable") }
}

/// One silicon of the carbon's (GET /api/silicons/:h), as much as the phone uses of it.
struct SiliconSpec: Hashable, Sendable, Identifiable {
    var handle = ""
    var id = ""
    var uuid: String?
    var seed: String?
    var displayName: String?
    var description: String?
    var pfp: String?
    var owner: String?
    var stage: String?
    var role: String?
    var models: [OmniModel] = []
    var defaultModel: String?
    var status: SiliconStatus?
    /// Everything Beetle said, for the pages that read more of it.
    var raw: JSON = .null

    init(_ j: JSON) {
        handle = j.s("handle"); id = j.s("id"); uuid = j.so("uuid"); seed = j.so("seed"); displayName = j.so("displayName")
        description = j.so("description"); pfp = j.so("pfp"); owner = j.so("owner"); stage = j.so("stage"); role = j.so("role")
        models = j["omni"].list("models", OmniModel.init); defaultModel = j["omni"].so("default")
        status = j.opt("status", SiliconStatus.init); raw = j
    }

    var name: String { displayName.flatMap { $0.isBlank ? nil : $0 } ?? id }
    var who: Who { Who(id: id, name: name, pfp: pfp, kind: "silicon", uuid: uuid, seed: seed) }
}

struct ChatInfo: Hashable, Sendable {
    var id = ""
    var kind = "direct"
    var title = ""
    var named = false
    var description = ""
    var pfp: String?
    var members: [Who] = []
    var canManage = false

    init(_ j: JSON) {
        id = j.s("id"); kind = j.so("kind") ?? "direct"; title = j.s("title"); named = j.b("named"); description = j.s("description")
        pfp = j.so("pfp"); members = j.list("members", Who.init); canManage = j.b("canManage")
    }
}

struct Features: Hashable, Sendable {
    var dm = false
    var gifs = false
    var transcripts = false
    var people = false
    var maxBytes = 25 * 1024 * 1024

    init() {}
    init(_ j: JSON) {
        dm = j.b("dm"); gifs = j.b("gifs"); transcripts = j.b("transcripts"); people = j.b("people")
        maxBytes = j.io("maxBytes") ?? 25 * 1024 * 1024
    }
}

// ---------- the Home: model accounts and how much of each is left ----------

struct Meter: Hashable, Sendable {
    var label: String?
    var used: Double?
    var remaining: Double?
    var unit: String?
    var resetAt: String?

    init(_ j: JSON) {
        label = j.so("label"); used = j.d("used"); remaining = j.d("remaining"); unit = j.so("unit"); resetAt = j.so("resetAt")
    }

    var leftPct: Int? { used.map { Int(((1 - $0) * 100).rounded()) } }
}

struct HomeAccount: Hashable, Sendable {
    var id = ""
    var connected = false
    var since: String?
    var plan: String?
    var meters: [Meter] = []
    var error: JSON = .null
    var name = ""

    init(_ j: JSON) {
        id = j.s("id"); connected = j.b("connected"); since = j.so("since"); plan = j.so("plan")
        meters = j.list("meters", Meter.init); error = j["error"]; name = j.s("name")
    }
}

struct Provider: Hashable, Sendable, Identifiable {
    var id = ""
    var plugin: String?
    var name = ""
    var by: String?
    var known = false
    var ready = false
    var about = ""
    var message = ""
    var accounts: [HomeAccount] = []

    init(_ j: JSON) {
        id = j.s("id"); plugin = j.so("plugin"); name = j.s("name"); by = j.so("by"); known = j.b("known"); ready = j.b("ready")
        about = j.s("about"); message = j.s("message"); accounts = j.list("accounts", HomeAccount.init)
    }
}

struct HomeView: Hashable, Sendable {
    var ready = false
    var standIn = false
    var providers: [Provider] = []

    init(_ j: JSON) {
        ready = j.b("ready"); standIn = j.b("standIn"); providers = j.list("providers", Provider.init)
    }
}

// ---------- calls ----------

struct MediaGrant: Hashable, Sendable {
    var url = ""
    var token = ""
    var room: String?
    var identity: String?
    var expiresAt: String?
    var prerollTo: String?

    init(_ j: JSON) {
        url = j.s("url"); token = j.s("token"); room = j.so("room"); identity = j.so("identity")
        expiresAt = j.so("expires_at"); prerollTo = j.so("preroll_to")
    }
}

struct RingAccount: Hashable, Sendable {
    var uuid: String?
    var id = ""
    var kind: String?
    var displayName: String?
    var pfpUrl: String?

    init(_ j: JSON) {
        uuid = j.so("uuid"); id = j.s("id"); kind = j.so("kind"); displayName = j.so("display_name"); pfpUrl = j.so("pfp_url")
    }

    var name: String { displayName.flatMap { $0.isBlank ? nil : $0 } ?? id }
    var who: Who { Who(id: id, name: name, pfp: pfpUrl, kind: kind, uuid: uuid) }
}

struct RingParticipant: Hashable, Sendable {
    var account: RingAccount
    var state = ""
    var representative: JSON = .null
    init(_ j: JSON) { account = RingAccount(j["account"]); state = j.s("state"); representative = j["representative"] }
}

struct RingInvitation: Hashable, Sendable {
    var invitationId = ""
    var ringid = ""
    var from: RingAccount?
    var to: RingAccount?
    var state = ""

    init(_ j: JSON) {
        invitationId = j.s("invitation_id"); ringid = j.s("ringid"); from = j.opt("from", RingAccount.init)
        to = j.opt("to", RingAccount.init); state = j.s("state")
    }
}

struct RingCall: Hashable, Sendable {
    var ringid = ""
    var state = ""
    var answeredAt: String?
    var endedAt: String?
    var endReason: String?
    var createdBy: RingAccount?
    var participants: [RingParticipant] = []
    var invitations: [RingInvitation] = []

    init(_ j: JSON) {
        ringid = j.s("ringid"); state = j.s("state"); answeredAt = j.so("answered_at"); endedAt = j.so("ended_at")
        endReason = j.so("end_reason"); createdBy = j.opt("created_by", RingAccount.init)
        participants = j.list("participants", RingParticipant.init); invitations = j.list("invitations", RingInvitation.init)
    }
}

struct PlacedCall: Sendable {
    var call: RingCall
    var invitation: RingInvitation?
    var media: MediaGrant?
    var notRung: [Who] = []

    init(_ j: JSON) {
        call = RingCall(j["call"]); invitation = j.opt("invitation", RingInvitation.init)
        media = j.opt("media", MediaGrant.init); notRung = j.list("notRung", Who.init)
    }
}

struct TranscriptEntry: Hashable, Sendable {
    var seq = 0
    var kind = ""
    var text = ""
    var actor: RingAccount?
    init(_ j: JSON) { seq = j.i("seq"); kind = j.s("kind"); text = j.s("text"); actor = j.opt("actor", RingAccount.init) }
}

/// A call ringing this carbon, as Beetle's feed says it (server/ringing.js).
struct Ringing: Hashable, Sendable, Identifiable {
    var ringid = ""
    var invitation: String?
    var expiresInMs: Int?
    var from = Who()
    var group = false
    var others: [Who] = []

    var id: String { ringid }

    init(_ j: JSON) {
        ringid = j.s("ringid"); invitation = j.so("invitation"); expiresInMs = j.io("expires_in_ms")
        from = j.opt("from", Who.init) ?? Who(); group = j.b("group"); others = j.list("others", Who.init)
    }
}

// ---------- phone tools ----------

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

struct RuleWhen: Hashable, Sendable {
    var kind = "place"
    var place: String?
    /// For a Bluetooth rule: the paired device's name, or part of it (connect or disconnect in `event`).
    var device: String?
    /// For a Wi-Fi rule: the network's name, or part of it (connect or disconnect in `event`).
    var network: String?
    var event: String?
    var at: String?
    var time: String?
    var days: [String] = []
    var tz: String?

    init(_ j: JSON) {
        kind = j.so("kind") ?? "place"; place = j.so("place"); device = j.so("device"); network = j.so("network")
        event = j.so("event"); at = j.so("at"); time = j.so("time"); days = j.strings("days"); tz = j.so("tz")
    }
}

struct Rule: Hashable, Sendable, Identifiable {
    var id = ""
    var silicon = ""
    var handle: String?
    var label = ""
    var when = RuleWhen(.null)
    var notifyTitle: String?
    var notifyText: String?
    var ting = true
    var once = false
    var paused = false
    var createdAt: String?
    var firedAt: String?

    init(_ j: JSON) {
        id = j.s("id"); silicon = j.s("silicon"); handle = j.so("handle"); label = j.s("label"); when = RuleWhen(j["when"])
        notifyTitle = j["notify"].so("title"); notifyText = j["notify"].so("text")
        ting = j["ting"].boolOrNil ?? true; once = j.b("once"); paused = j.b("paused")
        createdAt = j.so("created_at"); firedAt = j.so("fired_at")
    }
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

    init(_ j: JSON) {
        handle = j.s("handle"); id = j.s("id"); name = j.s("name"); uuid = j.so("uuid"); seed = j.so("seed"); pfp = j.so("pfp")
        allowed = j["allowed"].boolOrNil ?? true
        access = (j["access"].object ?? [:]).compactMapValues { $0.string }
    }

    var who: Who { Who(id: id, name: name, pfp: pfp, kind: "silicon", uuid: uuid, seed: seed) }
}

/// A part of the phone silicons may be let into: notify, location, bluetooth, wifi, triggers, widgets.
/// `mode` says who may use it: "list" (only silicons on the allow list; the others ask), "all"
/// (every silicon but the blocked ones) or "off" (nobody, and nobody may ask).
struct PhoneCap: Hashable, Sendable, Identifiable {
    var id = ""
    var label = ""
    var about = ""
    var mode = "list"
    init(_ j: JSON) { id = j.s("id"); label = j.s("label"); about = j.s("about"); mode = j.so("mode") ?? "list" }
}

/// A silicon asks to use parts of the phone (`caps`), with its reason (`why`); waiting for the carbon's answer.
struct AccessRequest: Hashable, Sendable, Identifiable {
    var id = ""
    var handle = ""
    var silicon: Who?
    var caps: [String] = []
    var why = ""
    var at: String?

    init(_ j: JSON) {
        id = j.s("id"); handle = j.s("handle"); silicon = j.opt("silicon", Who.init); caps = j.strings("caps")
        why = j.s("why"); at = j.so("at")
    }
}

/// A line of a silicon's widget; with `check` (true or false) it is a tick box.
struct WidgetRow: Hashable, Sendable, Identifiable {
    var id = ""
    var text = ""
    var detail: String?
    var icon: String?
    var check: Bool?
    init(_ j: JSON) { id = j.s("id"); text = j.s("text"); detail = j.so("detail"); icon = j.so("icon"); check = j["check"].boolOrNil }
    var json: JSON { .of(["id": id, "text": text, "detail": detail, "icon": icon, "check": check]) }
}

/// A button on a silicon's widget: a tap tells the silicon.
struct WidgetButton: Hashable, Sendable, Identifiable {
    var id = ""
    var label = ""
    var icon: String?
    init(_ j: JSON) { id = j.s("id"); label = j.s("label"); icon = j.so("icon") }
    var json: JSON { .of(["id": id, "label": label, "icon": icon]) }
}

/// A widget a silicon keeps on its carbon's home screen, as Beetle checked it: parts, not code. The
/// phone lays out as many as fit (server/widgets.js says what each is).
struct SiliconWidget: Hashable, Sendable, Identifiable {
    /// handle/id, unique among the carbon's silicons.
    var key = ""
    var widgetId = ""
    var handle = ""
    var silicon: Who?
    var chat: String?
    var title = ""
    var note: String?
    /// A Phosphor icon, by name.
    var icon: String?
    var tone = "blue"
    var value: String?
    /// When it counts down to (ISO).
    var countdown: String?
    var label: String?
    /// 0 to 1.
    var progress: Double?
    var progressLabel: String?
    var rows: [WidgetRow] = []
    var buttons: [WidgetButton] = []
    var link: String?
    var updatedAt: String?

    var id: String { key }

    init(_ j: JSON) {
        key = j.s("key"); widgetId = j.s("id"); handle = j.s("handle"); silicon = j.opt("silicon", Who.init); chat = j.so("chat")
        title = j.s("title"); note = j.so("note"); icon = j.so("icon"); tone = j.so("tone") ?? "blue"; value = j.so("value")
        countdown = j.so("countdown"); label = j.so("label"); progress = j.d("progress"); progressLabel = j.so("progress_label")
        rows = j.list("rows", WidgetRow.init); buttons = j.list("buttons", WidgetButton.init); link = j.so("link")
        updatedAt = j.so("updated_at")
    }

    var json: JSON {
        .of(["key": key, "id": widgetId, "handle": handle, "silicon": silicon?.json, "chat": chat, "title": title, "note": note,
             "icon": icon, "tone": tone, "value": value, "countdown": countdown, "label": label, "progress": progress,
             "progress_label": progressLabel, "rows": JSON.array(rows.map(\.json)), "buttons": JSON.array(buttons.map(\.json)),
             "link": link, "updated_at": updatedAt])
    }
}

struct PhoneState: Sendable {
    var places: [Place] = []
    var rules: [Rule] = []
    var silicons: [PhoneSilicon] = []
    /// The widgets the carbon's silicons keep for their home screen.
    var widgets: [SiliconWidget] = []
    var push = false
    /// The parts of the phone, and who each is open to.
    var caps: [PhoneCap] = []
    /// What silicons asked for and the carbon has not answered yet, oldest first.
    var requests: [AccessRequest] = []
    var raw: JSON = .null

    init() {}
    init(_ j: JSON) {
        places = j.list("places", Place.init); rules = j.list("rules", Rule.init); silicons = j.list("silicons", PhoneSilicon.init)
        widgets = j.list("widgets", SiliconWidget.init); push = j.b("push"); caps = j.list("caps", PhoneCap.init)
        requests = j.list("requests", AccessRequest.init); raw = j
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
/// in this phone's settings).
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

    init(_ j: JSON) {
        seq = j.i("seq"); id = j.s("id"); kind = j.s("kind"); silicon = j.opt("silicon", Who.init); handle = j.so("handle")
        title = j.s("title"); text = j.s("text"); link = j.so("link"); chat = j.so("chat"); ask = j.so("ask")
        options = j.strings("options"); alarm = j.opt("alarm", ClockOffer.init); widget = j.so("widget")
        caps = j.strings("caps"); device = j.so("device"); at = j.so("at")
    }
}

extension String {
    var isBlank: Bool { allSatisfy { $0.isWhitespace } }
    var nilIfBlank: String? { isBlank ? nil : self }
    /// As a part of a path or a query value.
    var enc: String { addingPercentEncoding(withAllowedCharacters: .beetleUnreserved) ?? self }
}

extension CharacterSet {
    static let beetleUnreserved = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~!*'()")
}
