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
    var draftPreview: String?
    var draftVersion = ""
    var unread = 0
    var at: String?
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
        last = j.opt("last", Last.init); unread = j.i("unread"); at = j.so("at")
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
    /// Only on this phone: a file still uploading or a picture shown before it is sent.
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

struct Sticker: Hashable, Sendable {
    var id = ""
    var emoji = ""
    var url = ""
    init(_ j: JSON) { id = j.s("id"); emoji = j.s("emoji"); url = j.s("url") }
    var json: JSON { .of(["id": id, "emoji": emoji, "url": url]) }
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
    init(_ j: JSON) { id = j.s("id"); name = j.so("name")?.nilIfBlank ?? "Stickers"; stickers = j.list("stickers", Sticker.init).filter { !$0.id.isEmpty && !$0.url.isEmpty } }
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
        ms = j.io("ms"); error = j["error"]; changed = j.b("changed"); deletable = j.b("deletable")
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
    /// Pinning messages, a chat's files and links, and finding messages: false on a Beetle that has them not (yet).
    var pins = false
    var shared = false
    var search = false
    var contacts = false
    var stickers = false

    init() {}
    init(_ j: JSON) {
        pins = j.b("pins"); shared = j.b("shared"); search = j.b("search"); contacts = j.b("contacts"); stickers = j.b("stickers")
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
    init(_ j: JSON) { account = RingAccount(j["account"]); state = j.s("state"); representative = j["representative"]; media = j.so("media_identity")?.nilIfBlank }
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
    var video = false

    var id: String { ringid }

    init(_ j: JSON) {
        ringid = j.s("ringid"); invitation = j.so("invitation"); expiresInMs = j.io("expires_in_ms")
        from = j.opt("from", Who.init) ?? Who(); group = j.b("group"); others = j.list("others", Who.init); video = j.b("video")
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

extension String {
    var isBlank: Bool { allSatisfy { $0.isWhitespace } }
    var nilIfBlank: String? { isBlank ? nil : self }
    /// As a part of a path or a query value.
    var enc: String { addingPercentEncoding(withAllowedCharacters: .beetleUnreserved) ?? self }
}

extension CharacterSet {
    static let beetleUnreserved = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~!*'()")
}
