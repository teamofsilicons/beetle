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
    /// What a new person has yet to say: whether they use Beetle by themselves or with an organization.
    enum Start: String, Sendable { case choose, later }
    var start: Start?
    var space = Space()
    var org: MyOrg?
    var can = Can()
    /// There is a Home already: the first silicon doesn't begin with making one.
    var homeMade = true

    init(_ j: JSON) {
        account = j.opt("account", Account.init); mode = j.so("mode"); member = j.b("member")
        host = j.opt("host", HostInfo.init) ?? HostInfo()
        start = Start(rawValue: j.s("start")); space = Space(j["space"]); org = j.opt("org", MyOrg.init); can = Can(j)
        homeMade = j["home_made"].boolOrNil ?? true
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
    /// A DM account from before people had one of Silicon's: nobody can be reached by it.
    var legacy = false

    init(id: String = "", name: String = "", pfp: String? = nil, kind: String? = nil, uuid: String? = nil, seed: String? = nil) {
        self.id = id; self.name = name; self.pfp = pfp; self.kind = kind; self.uuid = uuid; self.seed = seed
    }

    init(_ j: JSON) {
        id = j.s("id"); name = j.s("name"); pfp = j.so("pfp"); kind = j.so("kind"); uuid = j.so("uuid"); seed = j.so("seed")
        me = j.b("me"); owner = j.b("owner"); pending = j.b("pending"); deleted = j.b("deleted"); legacy = j.b("legacy")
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
    /// It is a missed call, not a message (CallLog.swift).
    var call = false

    init(text: String = "", at: String? = nil, from: Who? = nil, mine: Bool = false) {
        self.text = text; self.at = at; self.from = from; self.mine = mine
    }

    init(_ j: JSON) {
        text = j.s("text"); at = j.so("at"); from = j.opt("from", Who.init); mine = j.b("mine"); status = j.so("status")
        call = j["call"].isObject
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
    var draftPreview: String?
    var draftVersion = ""
    var unread = 0
    var at: String?
    /// When the last message was, while `last` is a missed call.
    var said: String?
    /// The time of its newest message: a call is not one.
    var wrote: String { (last?.call == true ? said : last?.at ?? at) ?? "" }
    /// A one-to-one chat that listed itself (someone on this Beetle wrote first), not yet kept or
    /// removed. Beetle leaves the field out of every other item.
    var request = false
    var pin: Int?

    /// An offline snapshot still knows the saved pin and mute choices.
    func keepingPreview(of old: RailItem?) -> RailItem {
        guard let old, old.key == key, old.uuid == uuid else { return self }
        var copy = self
        copy.draftPreview = old.draftPreview
        copy.draftVersion = old.draftVersion
        guard let preview = old.last, last == nil || (preview.at ?? "") >= (last?.at ?? "") else { return copy }
        copy.last = preview
        copy.at = old.at
        copy.unread = old.unread
        return copy
    }

    static func precedes(_ a: RailItem, _ b: RailItem) -> Bool {
        if a.pin != b.pin { return (a.pin ?? .max) < (b.pin ?? .max) }
        if a.last?.at != b.last?.at { return (a.last?.at ?? "") > (b.last?.at ?? "") }
        return (a.at ?? "") > (b.at ?? "")
    }
    /// Muted by the carbon: no notification for it, and its unread count is not the app's.
    /// Beetle leaves the field out of every other item.
    var muted = false

    var id: String { key }

    init(_ j: JSON) {
        key = j.s("key"); kind = j.so("kind") ?? "carbon"; cid = j.so("cid"); title = j.s("title")
        accountId = j.so("id"); uuid = j.so("uuid"); seed = j.so("seed"); pfp = j.so("pfp"); handle = j.so("handle")
        role = j.so("role"); stage = j.so("stage"); state = j.so("state")
        last = j.opt("last", Last.init); unread = j.i("unread"); at = j.so("at"); said = j.so("said")
        draftPreview = j.so("draftPreview")?.nilIfBlank
        draftVersion = j.s("draftVersion")
        request = j.b("request")
        pin = j.io("pin")
        muted = j.b("muted")
        #if DEBUG
        // A stand-in for a picture that comes through Beetle (`-beetle_demo_pfp <address>`), where
        // there are no groups to try one on: Scout gets it.
        if key == "s:scout", let p = UserDefaults.standard.string(forKey: "beetle_demo_pfp") { pfp = p }
        #endif
    }

    var isSilicon: Bool { kind == "silicon" }
    var isGroup: Bool { kind == "group" }
    var who: Who { Who(id: accountId ?? key, name: title, pfp: pfp, kind: kind, uuid: uuid, seed: seed) }
    /// Who wrote the chat's newest line, with their face. The line itself names only an id and a
    /// name: with one other in the chat it is them, as the list draws them (a silicon's creature is
    /// drawn from its seed, which only the chat carries).
    func sender(_ last: Last) -> Who {
        guard let from = last.from else { return who }
        if !isGroup && !last.mine { return who }
        if from.id == accountId { return who }
        return from
    }
    /// A silicon its custodian made and never deployed: it opens on the Review page, to finish.
    var unfinished: Bool { isSilicon && stage == "setup" && role == "custodian" && handle != nil }
    var name: String { title.isBlank ? (accountId ?? "Chat") : title }
}

struct Rail: Sendable {
    var dm = false
    var items: [RailItem] = []
    var hidden: [RailItem] = []
    var stale = false
    var partial = false
    /// What waits for the carbon's answer, strangers' chats among it. nil from a Beetle before they came with the list.
    var invitations: [Invitation]?

    init(_ j: JSON) {
        invitations = j["invitations"].arrayOrNil?.map(Invitation.init)
        hidden = j.list("hidden", RailItem.init)
        dm = j.b("dm"); items = j.list("items", RailItem.init); stale = j.b("stale"); partial = j.b("partial")
    }

    /// The shared preferences cache is not account-scoped. Keep drafts in protected files only.
    static func cache(_ snapshot: JSON) -> JSON {
        func rows(_ key: String) -> JSON {
            .array(snapshot[key].array.map { item in
                var fields = item.object ?? [:]
                fields.removeValue(forKey: "draftPreview")
                fields.removeValue(forKey: "draftVersion")
                return .object(fields)
            })
        }
        return snapshot.merging(["items": rows("items"), "hidden": rows("hidden")])
    }

    /// What the app's badge says: the unread messages of every chat that is not muted.
    var badge: Int { items.reduce(0) { $0 + ($1.muted ? 0 : $1.unread) } }
}

struct Invitation: Hashable, Sendable, Identifiable {
    var kind = "chat"
    var invitationId = ""
    var title = ""
    var about = ""
    var by: Who?
    var with: Who?
    var at: String?
    var preview: String?
    var previewAt: String?
    var previewSource: String?
    /// The chat of a request that can be read before it is answered.
    var cid: String?
    var unread = 0

    var id: String { kind + ":" + invitationId }
    /// That chat as the list draws one, and as its page opens it.
    var item: RailItem? {
        guard kind == "request", let cid, let who = with else { return nil }
        var i = RailItem(.of(["key": "c:\(cid)", "kind": who.isSilicon ? "silicon" : "carbon", "cid": cid, "title": who.name.nilIfBlank ?? title, "id": who.id, "uuid": who.uuid,
                              "seed": who.seed, "pfp": who.pfp, "unread": unread, "at": at, "request": true]))
        if let preview { i.last = Last(text: preview, at: previewAt ?? at, from: who, mine: false) }
        return i
    }

    init(_ j: JSON) {
        kind = j.so("kind") ?? "chat"; invitationId = j.s("id"); title = j.s("title"); about = j.s("about")
        by = j.opt("by", Who.init); with = j.opt("with", Who.init); at = j.so("at")
        cid = j.so("cid")?.nilIfBlank; unread = j.i("unread")
        if kind == "request", case .string(let message) = j["preview"], !message.isBlank {
            preview = message
            previewAt = j.so("previewAt")
            previewSource = j.so("previewSource")
        }
    }

    var sender: Who { with ?? by ?? Who(name: title) }
    var isHistory: Bool { previewSource == "history" }
    var requestText: String { preview ?? "No message was delivered with this request" }

    /// Use an explicit excerpt so the full-text button never depends on layout or font size.
    var excerpt: String {
        guard let preview else { return requestText }
        let first = preview.prefix(160).split(omittingEmptySubsequences: false, whereSeparator: \.isNewline).prefix(3)
        return first.joined(separator: "\n")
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
    /// A sticker of Silicon DM's: its picture, shown as it is, small.
    var sticker: Sticker?
    /// Only on this device: a file still uploading or a picture shown before it is sent.
    var local: String?

    init() {}
    init(_ j: JSON) {
        kind = j.so("kind") ?? "file"; url = j.s("url"); link = j.so("link"); name = j.s("name"); mime = j.so("mime")
        size = j.io("size"); voice = j.b("voice"); spoken = j.b("spoken"); duration = j.i("duration")
        transcript = j.s("transcript"); preview = j.so("preview"); width = j.io("width"); height = j.io("height")
        ref = j.so("ref"); gif = j.opt("gif", Gif.init); local = j.so("local")
        sticker = j.opt("sticker", Sticker.init)
    }

    var json: JSON {
        .of(["kind": kind, "url": url, "link": link, "name": name, "mime": mime, "size": size, "voice": voice, "spoken": spoken,
             "duration": duration, "transcript": transcript, "preview": preview, "width": width, "height": height,
             "ref": ref, "gif": gif?.json, "local": local, "sticker": sticker?.json])
    }
}

struct Sticker: Hashable, Sendable, Identifiable {
    var id = ""
    var emoji = ""
    var url = ""
    /// The pack it came from, when somebody sent it.
    var pack = ""
    init(_ j: JSON) { id = j.s("id"); emoji = j.s("emoji"); url = j.s("url"); pack = j.s("pack") }
    var json: JSON { .of(["id": id, "emoji": emoji, "url": url, "pack": pack]) }
    var label: String { emoji.isEmpty ? "Sticker" : "Sticker \(emoji)" }

    /// To send: there is nothing of it to upload, so its place in Beetle is said from the start.
    var attachment: Attachment {
        var a = Attachment()
        a.kind = "gif"; a.url = url; a.preview = url; a.name = label; a.sticker = self; a.ref = "sticker"
        return a
    }
}

struct StickerPack: Hashable, Sendable, Identifiable {
    var id = ""
    var name = ""
    var stickers: [Sticker] = []
    /// Who made it ("": Silicon DM) and what they say of it; whether that is this carbon, and whether it is among their stickers.
    var by = "", about = "", mine = false, added = false
    init(_ j: JSON) { id = j.s("id"); by = j.s("by"); about = j.s("about"); mine = j.b("mine"); added = j.b("added"); name = j.so("name")?.nilIfBlank ?? "Stickers"; stickers = j.list("stickers", Sticker.init).filter { !$0.id.isEmpty && !$0.url.isEmpty } }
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
/// One emoji a message was given, by how many, and whether the carbon is one of them. A custom
/// emoji of Silicon DM's comes as its picture (`image`), and its `emoji` is then ":name:".
/// A custom emoji of Silicon DM's: written ":name:", drawn as its picture.
struct CustomEmoji: Hashable, Sendable {
    var name = ""
    var image = ""

    init(name: String, image: String) { self.name = name; self.image = image }
    /// Nothing without a name and a picture that is safely fetched.
    init?(_ j: JSON) {
        name = j.s("name"); image = j.s("image")
        if name.isEmpty || !image.hasPrefix("https://") { return nil }
    }

    /// As it is written, and sent as a reaction.
    var emoji: String { ":\(name):" }
    var json: JSON { .of(["name": name, "image": image]) }
}

struct Reaction: Hashable, Sendable {
    var emoji = ""
    var count = 1
    var mine = false
    var names: [String] = []
    var image: String?
    /// Who gave it, earliest first, each with what their face is drawn from.
    var who: [Who] = []

    init(_ j: JSON) {
        emoji = j.s("emoji"); count = max(1, j.io("count") ?? 1); mine = j.b("mine"); names = j.strings("names")
        image = j.so("image").flatMap { $0.hasPrefix("https://") ? $0 : nil }
        who = j.list("who", Who.init)
    }

    var json: JSON {
        .of([
            "emoji": emoji, "count": count, "mine": mine, "names": JSON.array(names.map { .string($0) }), "image": image,
            "who": who.isEmpty ? nil : JSON.array(who.map { w in .of(["id": w.id, "name": w.name, "pfp": w.pfp, "kind": w.kind, "uuid": w.uuid, "seed": w.seed, "me": w.me ? true : nil]) }),
        ])
    }

    /// Each one who gave it, for the list of who reacted: their faces where the server sent them,
    /// else only their names ("You" is the carbon).
    var people: [Who] {
        if !who.isEmpty { return who }
        return names.map { n in var w = Who(name: n); w.me = n == "You"; return w }
    }

    /// What VoiceOver calls it: the emoji, or a custom one's name without its colons.
    var spoken: String { image == nil ? emoji : emoji.trimmingCharacters(in: CharacterSet(charactersIn: ":")).replacingOccurrences(of: "_", with: " ") }
}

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
    /// The turn was stopped before it was done.
    var stopped = false
    var changed = false
    /// The carbon may delete it for everyone: their own, or one of a silicon they look after.
    var deletable = false
    /// Passed on from another chat; `silicon` when a silicon wrote it (its words are Markdown then).
    var forwarded: Bool = false
    var forwardedSilicon = false
    var editedAt: String?
    var deliveredAt: String?
    var readAt: String?
    var reactions: [Reaction] = []
    /// The sender's custom emoji that its words name as ":name:".
    var emojis: [CustomEmoji] = []
    /// Pinned for everyone in the chat.
    var pinned: PinMark?

    init() {}
    init(_ j: JSON) {
        pinned = j.opt("pinned", PinMark.init)
        reactions = j.list("reactions", Reaction.init).filter { !$0.emoji.isEmpty }
        emojis = j["emojis"].array.compactMap(CustomEmoji.init)
        id = j.s("id"); code = j.so("code"); role = j.so("role") ?? "other"; text = j.s("text"); at = j.so("at")
        steps = j.list("steps", Step.init); from = j.opt("from", Who.init); attachments = j.list("attachments", Attachment.init)
        edited = j.b("edited"); reply = j.opt("reply", Reply.init); status = j.so("status"); nonce = j.so("nonce")
        ms = j.io("ms"); error = j["error"]; stopped = j.s("stopReason") == "cancelled"; changed = j.b("changed"); deletable = j.b("deletable")
        forwarded = j["forwarded"].isObject; forwardedSilicon = j["forwarded"].b("silicon")
        editedAt = j.so("edited_at"); deliveredAt = j.so("delivered_at"); readAt = j.so("read_at")
    }

    var mine: Bool { role == "user" }
    var bubbly: Bool { (role == "user" || role == "other" || role == "silicon") && (!text.isBlank || !attachments.isEmpty) }
    /// The turn failed, whatever it says of why.
    var failed: Bool {
        switch error {
        case .null: return false
        case .bool(let b): return b
        case .string(let s): return !s.isEmpty
        default: return true
        }
    }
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
        case "gif": return a.sticker?.label ?? "GIF"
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

/// A silicon that can't think now: every account that could run the chat's model is signed out, or
/// has used up its limit. As Beetle says it (the chat's first page, and `blocked` on its stream).
struct Blocked: Hashable, Sendable {
    /// `signed_out` or `limit`.
    var reason = "signed_out"
    /// The providers that are out for that reason, by the names people know ("Claude").
    var providers: [String] = []
    /// With a limit, when the first of them is back, if that is known.
    var resets: String?
    /// This carbon can do something about it in the Home.
    var canFix = false
    /// For someone who is not the custodian: whom to ask.
    var custodian: String?

    init(_ j: JSON) {
        reason = j.so("reason") ?? "signed_out"; providers = j.strings("providers").filter { !$0.isBlank }
        resets = j.so("resets").flatMap { $0.isEmpty ? nil : $0 }; canFix = j.b("canFix")
        custodian = j.so("custodian").flatMap { $0.isBlank ? nil : $0 }
    }
}

struct History: Sendable {
    var entries: [Entry] = []
    var live: Live?
    /// The last Beetle knew of whether the silicon can think (it may be missing: the stream then says).
    var blocked: Blocked?
    var via: String?
    /// What asks Beetle for the messages before these (`?before=`); nil at the chat's start.
    var older: String?

    init(_ j: JSON) {
        entries = j.list("entries", Entry.init); live = j.opt("live", Live.init); via = j.so("via")
        blocked = j.opt("blocked", Blocked.init)
        older = j.so("older").flatMap { $0.isEmpty ? nil : $0 }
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

/// What a silicon at work is doing, for everyone who may see it: `say` is ready to show, and never says which file or for whom.
struct Doing: Hashable, Sendable {
    var say: String
    var since: String?

    /// nil while it rests, and from a Beetle that says nothing of it.
    init?(_ j: JSON) {
        guard let s = j.so("say")?.trimmingCharacters(in: .whitespacesAndNewlines), !s.isEmpty else { return nil }
        say = String(s.prefix(40)); since = j.so("since")
    }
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
    /// The organization it belongs to; nil for an individual's.
    struct Org: Hashable, Sendable { var id: String; var name: String }
    var org: Org?
    /// Who made it, where it is an organization's.
    var maker: String?
    /// What this account may do with it.
    struct Can: Hashable, Sendable { var manage = true, log = true, files = true, who = false, guests = true, remove = true }
    var can = Can()
    /// Everything Beetle said, for the pages that read more of it.
    var raw: JSON = .null

    init(_ j: JSON) {
        org = j.opt("org") { Org(id: $0.s("org_id"), name: $0.so("name")?.nilIfBlank ?? $0.s("org_id")) }
        maker = j["maker"].so("name")
        if let c = j.opt("can", { $0 }) {
            can = Can(manage: c.b("manage"), log: c.b("log"), files: c.b("files"), who: c.b("who"), guests: c.b("guests"), remove: c.b("remove"))
        } else { let mine = j.s("role") != "guest"; can = Can(manage: mine, log: mine, files: mine, guests: mine, remove: mine) }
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
    /// What a group has besides (GroupRules.swift).
    var more = GroupMore()

    init(_ j: JSON) {
        id = j.s("id"); kind = j.so("kind") ?? "direct"; title = j.s("title"); named = j.b("named"); description = j.s("description")
        pfp = j.so("pfp"); members = j.list("members", Who.init); canManage = j.b("canManage"); more = GroupMore(j)
    }
}

struct Features: Hashable, Sendable {
    var dm = false
    var gifs = false
    var transcripts = false
    var people = false
    var maxBytes = 25 * 1024 * 1024
    /// Pinning messages, a chat's files and links, and finding messages: false on a Beetle that has them not (yet).
    var pins = false
    var shared = false
    var search = false
    var contacts = false
    var stickers = false
    /// Packs of one's own can be made.
    var stickerPacks = false
    /// What can be done on a call that is on: adding people, taking them off it again, joining one that goes on in a
    /// group, and showing this device's screen.
    var addToCall = false
    var removeFromCall = false
    var joinCall = false
    var shareScreen = false
    /// The calls of a chat, among its messages (CallLog.swift).
    var callLog = false

    init() {}
    init(_ j: JSON) {
        pins = j.b("pins"); shared = j.b("shared"); search = j.b("search"); contacts = j.b("contacts"); stickers = j.b("stickers"); stickerPacks = j.b("stickerPacks")
        addToCall = j.b("addToCall"); removeFromCall = j.b("removeFromCall"); joinCall = j.b("joinCall"); shareScreen = j.b("shareScreen"); callLog = j.b("callLog")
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
    /// How long this limit's window is; the shorter one is drawn inside.
    var window: Double?

    init(_ j: JSON) {
        label = j.so("label"); used = j.d("used"); remaining = j.d("remaining"); unit = j.so("unit"); resetAt = j.so("resetAt"); window = j.d("windowSecs")
    }

    var leftPct: Int? { used.map { Int(((1 - $0) * 100).rounded()) } }
}

struct HomeAccount: Hashable, Sendable, Identifiable {
    var id = ""
    /// Whose account it is ("claude"): said by the provider it was read with.
    var provider = ""
    /// The person gave it a name of their own.
    var named = false
    var connected = false
    var since: String?
    var plan: String?
    var meters: [Meter] = []
    var error: JSON = .null
    var name = ""

    init(_ j: JSON) {
        id = j.s("id"); connected = j.b("connected"); since = j.so("since"); plan = j.so("plan")
        meters = j.list("meters", Meter.init); error = j["error"]; name = j.s("name"); named = j.b("named")
    }

    /// The limit that will run out first.
    var tightest: Meter? { meters.filter { $0.leftPct != nil }.min { $0.leftPct! < $1.leftPct! } }
}

/// One way to connect a provider that runs many others' models: a key, a subscription, a server of their own.
struct ConnectWay: Hashable, Sendable, Identifiable {
    var slot = ""
    var method = ""
    var name = ""
    var id: String { slot + " " + method }

    init(_ j: JSON) { slot = j.s("slot"); method = j.s("method"); name = j.s("name") }

    /// Omni's own names, in plain words: a key is a key, a device code is a sign-in (web/home.js, wayName).
    var label: String {
        switch method {
        case "local": return "Your own Ollama server"
        case "device_code": return "ChatGPT subscription"
        case "api_key": return name.replacingOccurrences(of: "API Key$", with: "key", options: [.regularExpression, .caseInsensitive])
        default: return name.replacingOccurrences(of: "\\s*\\(OAuth\\)$", with: "", options: [.regularExpression, .caseInsensitive])
        }
    }
    /// Whose page the sign-in is on, when there is one.
    var site: String? { method == "device_code" ? "ChatGPT" : method == "api_key" || method == "local" ? nil : label.nilIfBlank }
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
    var product: String?
    var accounts: [HomeAccount] = []
    var usage: ProviderUsage?
    /// As Beetle has sorted them: the one of their own last.
    var ways: [ConnectWay] = []

    /// What there is to choose from first; nothing for one that goes straight to its own sign-in.
    /// The same subscription by a code or by an address to paste back: the code is the easier one.
    var choices: [ConnectWay] {
        guard !known, ways.count > 1 else { return [] }
        return ways.filter { w in !(w.method == "oauth" && ways.contains { $0.slot == w.slot && $0.method == "device_code" }) }
    }

    init(_ j: JSON) {
        ways = j.list("ways", ConnectWay.init)
        id = j.s("id"); plugin = j.so("plugin"); name = j.s("name"); by = j.so("by"); known = j.b("known"); ready = j.b("ready")
        product = j.so("product"); usage = j.opt("usage", ProviderUsage.init)
        about = j.s("about"); message = j.s("message")
        accounts = j.list("accounts") { a in var a = HomeAccount(a); a.provider = j.s("id"); return a }
    }
}

/// What a provider did for this Home in the last 24 hours.
struct ProviderUsage: Hashable, Sendable {
    var requests = 0, failed = 0, tokens = 0
    var hours: [Int] = []
    init(_ j: JSON) { requests = j.i("requests"); failed = j.i("failed"); tokens = j.i("tokens"); hours = j["hours"].array.map { $0.int ?? 0 } }
}

struct HomeView: Hashable, Sendable {
    var ready = false
    var standIn = false
    var live = true
    var omni = true
    var limits = true
    var refreshing = false
    var checkedAt: String?
    var providers: [Provider] = []

    init(_ j: JSON) {
        ready = j.b("ready"); standIn = j.b("standIn"); providers = j.list("providers", Provider.init)
        live = j["live"].boolOrNil != false; omni = j["omni"].boolOrNil != false
        limits = j["limitsAvailable"].boolOrNil != false; refreshing = j.b("refreshing"); checkedAt = j.so("checkedAt")
    }

    var accounts: [HomeAccount] { providers.flatMap(\.accounts) }
}

// ---------- calls ----------

struct MediaGrant: Hashable, Sendable {
    var url = ""
    var token = ""
    var room: String?
    var identity: String?
    var expiresAt: String?
    var prerollTo: String?
    /// Silicons on the call can see this carbon's camera on this device. An older Ring says nothing: they can't.
    var siliconVideo = false

    init(_ j: JSON) {
        url = j.s("url"); token = j.s("token"); room = j.so("room"); identity = j.so("identity")
        expiresAt = j.so("expires_at"); prerollTo = j.so("preroll_to"); siliconVideo = j.b("silicon_video")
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
    /// Who they are in the call's room, which is how a camera there is told to be theirs.
    var media: String?
    /// Somebody else took them off it.
    var removed = false
    init(_ j: JSON) {
        account = RingAccount(j["account"]); state = j.s("state"); representative = j["representative"]
        media = j.so("media_identity")?.nilIfBlank; removed = j.b("removed")
    }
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
    /// It rang as a video call, or somebody's camera has been on. nil from a Ring that has no video.
    var video: Bool?

    init(_ j: JSON) {
        ringid = j.s("ringid"); state = j.s("state"); answeredAt = j.so("answered_at"); endedAt = j.so("ended_at")
        endReason = j.so("end_reason"); createdBy = j.opt("created_by", RingAccount.init)
        participants = j.list("participants", RingParticipant.init); invitations = j.list("invitations", RingInvitation.init)
        video = j["video"].boolOrNil
    }

    /// Whether a camera has anybody to be seen by. Silicons count where they can see it (`silicons`, as the grant
    /// says), voicemail takes sound only, and a Ring without video says nothing of it. `calling`: the carbon placed
    /// it with video, so whoever is still being rung counts too, whoever picks up first.
    func hasEyes(on there: [Who], calling: Bool, silicons: Bool = false) -> Bool {
        guard video != nil else { return false }
        func sees(_ w: Who) -> Bool { silicons || !w.isSilicon }
        switch state {
        case "ringing": return calling && (invitations.isEmpty || called.contains(where: sees))
        case "active": return there.contains(where: sees) || calling && called.contains(where: sees)
        default: return false
        }
    }

    /// The silicons on it, and those it still rings: they see a camera from the moment they pick up, so that is said before.
    /// `asking`: those about to be rung.
    func silicons(on there: [Who], asking: [Who] = []) -> [Who] {
        var seen: Set<String> = []
        return (there + rung + asking).filter { $0.isSilicon && seen.insert($0.id.nilIfBlank ?? $0.uuid ?? "").inserted }
    }

    private var rung: [Who] { invitations.filter { $0.state == "ringing" }.compactMap(\.to?.who) }
    /// Still rung, or picked up and about to be on it.
    private var called: [Who] { invitations.filter { !["declined", "missed", "cancelled", "busy"].contains($0.state) }.compactMap(\.to?.who) }
}

struct PlacedCall: Sendable {
    var call: RingCall
    var invitation: RingInvitation?
    var media: MediaGrant?
    var notRung: [Who] = []
    /// It came from another of their devices, and how it was there.
    var handoff: CallHandoff?

    init(_ j: JSON) {
        call = RingCall(j["call"]); invitation = j.opt("invitation", RingInvitation.init)
        media = j.opt("media", MediaGrant.init); notRung = j.list("notRung", Who.init); handoff = j.opt("handoff", CallHandoff.init)
    }
}

/// A call ringing this carbon, as Beetle's feed says it (server/ringing.js).
struct Ringing: Hashable, Sendable, Identifiable {
    var ringid = ""
    var invitation: String?
    var expiresInMs: Int?
    var from = Who()
    var group = false
    var others: [Who] = []
    var video = false
    /// The account of this device it rings for.
    var owner: Owner?

    var id: String { ringid }
    func of(_ who: Owner?) -> Ringing { var r = self; r.owner = who; return r }

    init(_ j: JSON) {
        ringid = j.s("ringid"); invitation = j.so("invitation"); expiresInMs = j.io("expires_in_ms")
        from = j.opt("from", Who.init) ?? Who(); group = j.b("group"); others = j.list("others", Who.init); video = j.b("video")
    }
}

// ---------- phone tools ----------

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
    /// For a rule on a kind of place (`near`): what to look for ("flower shop"), how close the phone
    /// has to come (metres), how long it then stays quiet (minutes), and OpenStreetMap's tags for it.
    var what: String?
    var within: Double?
    var again: Double?
    var tags: [String] = []
    /// For `near`: only the ones with this beside them ("a flower shop next to a river").
    var beside: Beside?
    /// For `all`, `any` and `not` (kind is that word): the conditions it is made of.
    var parts: [RuleWhen] = []
    /// `between`: from one time of the day to another, on `days`.
    var from: String?
    var to: String?
    /// `app` and `signal`: which one; `installed` for an app, `equals` for a signal.
    var name: String?
    var installed: Bool?
    var equals: JSON?
    /// `battery` and `signal`.
    var below: Double?
    var above: Double?
    /// `charging`.
    var on: Bool?

    struct Beside: Hashable, Sendable {
        var what = ""
        var tags: [String] = []
        var within = 100.0
        init(_ j: JSON) { what = j.s("what"); tags = j.strings("tags"); within = j.d("within") ?? 100 }
    }

    /// The whole condition as a short word, to tell it from another.
    var hashed: String { String(UInt64(bitPattern: Int64(words.unicodeScalars.reduce(5381) { ($0 &* 33) &+ Int($1.value) })), radix: 36) }
    private var words: String {
        [kind, place, device, network, event, at, time, days.joined(), tz, what, key, from, to, name, installed.map { "\($0)" }, equals?.text, below.map { "\($0)" }, above.map { "\($0)" }, on.map { "\($0)" }]
            .compactMap { $0 }.joined(separator: ";") + "(" + parts.map(\.words).joined(separator: ",") + ")"
    }

    /// The same for two conditions that look for the same thing.
    var key: String { [kind, what ?? "", tags.joined(separator: ","), within.map { "\(Int($0))" } ?? "", beside.map { "\($0.what)/\($0.tags.joined(separator: ","))/\(Int($0.within))" } ?? ""].joined(separator: "|") }

    init(_ j: JSON) {
        for k in ["all", "any", "not"] where j[k].isObject || j[k].arrayOrNil != nil {
            kind = k
            parts = (j[k].arrayOrNil ?? [j[k]]).map(RuleWhen.init)
            again = j.d("again")
            return
        }
        beside = j["beside"].isObject ? Beside(j["beside"]) : nil
        from = j.so("from"); to = j.so("to"); name = j.so("name"); installed = j["installed"].boolOrNil
        below = j.d("below"); above = j.d("above"); on = j["on"].boolOrNil
        equals = j["is"].isNull ? nil : j["is"]
        kind = j.so("kind") ?? "place"; place = j.so("place"); device = j.so("device"); network = j.so("network")
        event = j.so("event"); at = j.so("at"); time = j.so("time"); days = j.strings("days"); tz = j.so("tz")
        what = j.so("what"); within = j.d("within"); again = j.d("again"); tags = j.strings("tags")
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
    /// What it waits for as a sentence, and whose it is, as Beetle says them.
    var says: String?
    var who: Who?

    init(_ j: JSON) {
        says = j.so("says")?.nilIfBlank; who = j.opt("who", Who.init)
        id = j.s("id"); silicon = j.s("silicon"); handle = j.so("handle"); label = j.s("label"); when = RuleWhen(j["when"])
        notifyTitle = j["notify"].so("title"); notifyText = j["notify"].so("text")
        ting = j["ting"].boolOrNil ?? true; once = j.b("once"); paused = j.b("paused")
        createdAt = j.so("created_at"); firedAt = j.so("fired_at")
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
    /// Its own design (WidgetDesign): a tree of parts for every size, and a size's own (small, medium, large).
    var layout: JSON = .null
    var layouts: JSON = .null
    /// A colour for the whole widget.
    var background: String?

    var id: String { key }

    init(_ j: JSON) {
        key = j.s("key"); widgetId = j.s("id"); handle = j.s("handle"); silicon = j.opt("silicon", Who.init); chat = j.so("chat")
        title = j.s("title"); note = j.so("note"); icon = j.so("icon"); tone = j.so("tone") ?? "blue"; value = j.so("value")
        countdown = j.so("countdown"); label = j.so("label"); progress = j.d("progress"); progressLabel = j.so("progress_label")
        rows = j.list("rows", WidgetRow.init); buttons = j.list("buttons", WidgetButton.init); link = j.so("link")
        updatedAt = j.so("updated_at")
        layout = j["layout"]; layouts = j["layouts"]; background = j.so("background")
    }

    var json: JSON {
        .of(["key": key, "id": widgetId, "handle": handle, "silicon": silicon?.json, "chat": chat, "title": title, "note": note,
             "icon": icon, "tone": tone, "value": value, "countdown": countdown, "label": label, "progress": progress,
             "progress_label": progressLabel, "rows": JSON.array(rows.map(\.json)), "buttons": JSON.array(buttons.map(\.json)),
             "link": link, "updated_at": updatedAt, "layout": layout.isObject ? layout : nil, "layouts": layouts.isObject ? layouts : nil,
             "background": background])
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

extension RailItem {
    /// The chats with a message that is new and unread since the list was `old`.
    static func news(in list: [RailItem], since old: [RailItem]) -> [RailItem] {
        let was = Dictionary(old.map { ($0.key, $0) }, uniquingKeysWith: { a, _ in a })
        return list.filter { i in
            guard let last = i.last, i.unread > 0, !last.mine, !i.muted, !i.request else { return false }
            return (last.at ?? "") > (was[i.key]?.last?.at ?? "")
        }
    }
}
