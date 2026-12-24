package com.teamofsilicons.beetle.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement

// Beetle's shapes, as its server answers them (server/*.js). Every field has a default, so a
// newer Beetle that adds or drops one never breaks this app.

@Serializable
data class Account(
    val uuid: String? = null,
    val id: String = "",
    val kind: String? = null,
    @SerialName("display_name") val displayName: String? = null,
    @SerialName("pfp_url") val pfpUrl: String? = null,
    val timezone: String? = null,
) {
    val name: String get() = displayName?.takeIf { it.isNotBlank() } ?: id
}

@Serializable
data class HostInfo(
    val dev: Boolean = false,
    @SerialName("interface") val viaInterface: Boolean = false,
    val accountsUrl: String? = null,
    val ringUrl: String? = null,
    val dmUrl: String? = null,
)

@Serializable
data class Me(val account: Account? = null, val mode: String? = null, val member: Boolean = false, val host: HostInfo = HostInfo())

/** Someone as Beetle's pages show them: a person, a silicon, or (for a list) a group. */
@Serializable
data class Who(
    val id: String = "",
    val name: String = "",
    val pfp: String? = null,
    val kind: String? = null,
    val uuid: String? = null,
    /** A silicon whose picture is the creature Beetle drew for it: what the creature is drawn from. */
    val seed: String? = null,
    val me: Boolean = false,
    val owner: Boolean = false,
    val pending: Boolean = false,
    val deleted: Boolean = false,
) {
    val isSilicon: Boolean get() = kind == "silicon" || id.startsWith("si:")
    val label: String get() = name.ifBlank { id }
    /** Their photo, when they have one. Iris's default for a silicon is no photo: Silicon Accounts draws its creature instead. */
    val photo: String? get() = pfp?.takeIf { it.isNotBlank() && !(isSilicon && isIrisDefault(it)) }
    /** What a silicon's creature and colours are made from: its seed when Beetle picked one, else its uuid, as Silicon Accounts draws it. */
    val creature: String get() = seed?.takeIf { it.isNotBlank() } ?: uuid?.takeIf { it.isNotBlank() } ?: id
}

/** Iris's own address for a silicon's default picture: a drawing, not a photo someone chose. */
fun isIrisDefault(url: String?): Boolean = url != null && url.startsWith("https://iris.teamofsilicons.com/pfp/silicon")

@Serializable
data class Last(
    val text: String = "",
    val at: String? = null,
    val from: Who? = null,
    val mine: Boolean = false,
    val status: String? = null,
)

/** One chat in the list: `s:<handle>` for a silicon on this Beetle, `c:<conversation>` for any other. */
@Serializable
data class RailItem(
    val key: String = "",
    val kind: String = "carbon",
    val cid: String? = null,
    val title: String = "",
    val id: String? = null,
    val uuid: String? = null,
    val seed: String? = null,
    val pfp: String? = null,
    val handle: String? = null,
    val role: String? = null,
    val stage: String? = null,
    val state: String? = null,
    val last: Last? = null,
    val unread: Int = 0,
    val at: String? = null,
    /** Older servers used this flag. DM requests now arrive separately in the inbox. */
    val request: Boolean = false,
    /** Muted by the carbon: no notification for it, and its unread count is not part of the total. */
    val muted: Boolean = false,
    /** One-based position in the pinned chats, shared across devices. */
    val pin: Int? = null,
    val draftPreview: String? = null,
    val draftVersion: String? = null,
) {
    val isSilicon: Boolean get() = kind == "silicon"
    val isGroup: Boolean get() = kind == "group"
    val who: Who get() = Who(id = id ?: key, name = title, pfp = pfp, kind = kind, uuid = uuid, seed = seed)

    /**
     * Who a line of this chat that isn't the carbon's own is from, with the face the list of chats
     * draws. A line names its sender by id and name ([Last.from]; a message's has no seed or uuid
     * either), and a face drawn from that alone is another creature, or a person without their photo.
     * With one other party the sender is the chat itself. In a group it is whoever the line names, as
     * [chats] have them when one of them is a chat with them alone; a line that names nobody, or the
     * chat itself, is the chat's.
     */
    fun senderOf(from: Who?, chats: List<RailItem> = emptyList()): Who {
        if (!isGroup || from == null || from.id.isBlank() || from.id == who.id) return who
        return from.asKnown(chats)
    }

    /** A silicon its custodian made and never deployed: it opens on the Review page, to finish. */
    val unfinished: Boolean get() = isSilicon && stage == "setup" && role == "custodian" && handle != null
}

/**
 * Someone as the list of chats draws them, when it has a chat with them alone (which carries their
 * seed, uuid and photo); else as they are. Their name stays the one given, when there is one.
 */
fun Who.asKnown(chats: List<RailItem>): Who {
    if (id.isBlank()) return this
    val known = chats.firstOrNull { !it.isGroup && it.id == id }?.who ?: return this
    return known.copy(name = name.ifBlank { known.name })
}

@Serializable
data class Rail(
    val dm: Boolean = false,
    val items: List<RailItem> = emptyList(),
    val stale: Boolean = false,
    val partial: Boolean = false,
    val hidden: List<RailItem> = emptyList(),
)

@Serializable
data class Invitation(
    val kind: String = "chat",
    val id: String = "",
    val title: String = "",
    val about: String = "",
    val by: Who? = null,
    @SerialName("with") val with: Who? = null,
    val at: String? = null,
    val preview: String? = null,
    val previewAt: String? = null,
    val previewSource: String? = null,
) {
    val requestMessage: String? get() = preview?.takeIf { kind == "request" && it.isNotBlank() }
    val fromHistory: Boolean get() = requestMessage != null && previewSource == "history"
}

@Serializable
data class Inbox(val available: Boolean = false, val invitations: List<Invitation> = emptyList(), val unread: Int = 0)

@Serializable
data class Attachment(
    val kind: String = "file",
    val url: String = "",
    val link: String? = null,
    val name: String = "",
    val mime: String? = null,
    val size: Long? = null,
    val voice: Boolean = false,
    val spoken: Boolean = false,
    val duration: Long = 0,
    val transcript: String = "",
    val preview: String? = null,
    /** How big a picture, GIF or video is, when Silicon DM says so: its place is kept before it loads. */
    val width: Int? = null,
    val height: Int? = null,
    /** What a send carries back: Beetle's sealed reference to an uploaded file. */
    val ref: String? = null,
    /** A GIF picked to send (Silicon DM's own shape). */
    val gif: Gif? = null,
    /** Only on this phone: a file still uploading or a picture shown before it is sent. */
    val local: String? = null,
)

@Serializable
data class Gif(
    @SerialName("provider_id") val providerId: String = "",
    val url: String = "",
    @SerialName("preview_url") val previewUrl: String? = null,
    val title: String = "",
    /** How big it is, as the search said: it goes with the GIF, so every chat keeps its place. */
    val width: Int? = null,
    val height: Int? = null,
)

@Serializable
data class Reply(val id: String = "", val code: String? = null, val from: Who = Who(), val text: String = "", val gone: Boolean = false)

@Serializable
data class Step(val id: String = "", val kind: String = "", val label: String = "", val detail: String = "", val status: String = "")

/** A message passed on from another chat; [silicon] when a silicon wrote it (its words are Markdown then). */
@Serializable
data class Forwarded(val silicon: Boolean = false)

/** A message of a chat, or what a silicon's turn did (`steps`, no words) when the reply went over DM. */
@Serializable
data class Entry(
    val id: String = "",
    val code: String? = null,
    val role: String = "other",
    val text: String = "",
    val at: String? = null,
    val steps: List<Step> = emptyList(),
    val from: Who? = null,
    val attachments: List<Attachment> = emptyList(),
    val edited: Boolean = false,
    val reply: Reply? = null,
    val status: String? = null,
    val nonce: String? = null,
    val ms: Long? = null,
    val error: JsonElement? = null,
    val changed: Boolean = false,
    /** The carbon may delete it for everyone: their own, or one of a silicon they look after. */
    val deletable: Boolean = false,
    /** Passed on from another chat. */
    val forwarded: Forwarded? = null,
    @SerialName("edited_at") val editedAt: String? = null,
    @SerialName("delivered_at") val deliveredAt: String? = null,
    @SerialName("read_at") val readAt: String? = null,
    /** What it was given: each emoji once, with how many gave it. */
    val reactions: List<Reaction> = emptyList(),
    /** The sender's own emoji this message's words name as ":name:": drawn as their pictures. */
    val emojis: List<CustomEmoji> = emptyList(),
) {
    val mine: Boolean get() = role == "user"
    val bubbly: Boolean get() = (role == "user" || role == "other" || role == "silicon") && (text.isNotBlank() || attachments.isNotEmpty())
    val errorText: String? get() = error?.let { runCatching { (it as kotlinx.serialization.json.JsonPrimitive).content }.getOrNull() }?.takeIf { it.isNotBlank() && it != "true" }
}

/**
 * An emoji a message was given: by [count] people ([names], and [who] with their faces, earliest
 * first), the carbon among them when [mine]. A person can give a message several. One of Silicon
 * DM's own emoji comes as a picture ([image]), and its [emoji] is then ":name:".
 */
@Serializable
data class Reaction(
    val emoji: String = "", val count: Int = 1, val mine: Boolean = false, val names: List<String> = emptyList(),
    val image: String? = null, val who: List<Who> = emptyList(),
)

/** One of Silicon DM's own emoji: a picture with a name, written ":name:" ([emoji], where Beetle lists a person's own). */
@Serializable
data class CustomEmoji(val name: String = "", val image: String = "", val emoji: String = "")

@Serializable
data class Live(val id: String = "", val startedAt: String? = null, val steps: List<Step> = emptyList(), val text: String = "")

@Serializable
data class History(
    val entries: List<Entry> = emptyList(), val live: Live? = null, val via: String? = null,
    /** Where the page before this one is asked for (…/chat?before=<older>); none at the chat's start. */
    val older: String? = null,
    /** A silicon's chat: why it can't think now, as Beetle last knew it. None when it can. */
    val blocked: Blocked? = null,
)

/**
 * A silicon that can't think: every account of its Home that could run the chat's model is signed
 * out ([reason] "signed_out"), or has used up its limit ("limit"; [resets]: when the first is back,
 * if known). [canFix]: this person can do something about it in the Home. [custodian]: whom to ask,
 * for someone who is not the custodian.
 */
@Serializable
data class Blocked(
    val reason: String = "signed_out", val providers: List<String> = emptyList(), val resets: String? = null,
    val canFix: Boolean = false, val custodian: String? = null,
)

@Serializable
data class SiliconStatus(
    val state: String? = null, val since: String? = null, val models: Map<String, JsonElement>? = null, val usable: List<String> = emptyList(),
    /** Why it is not running, when it stopped by itself. */
    val lastError: String? = null,
    /** Where its work can be watched live, when it shows it. */
    val streamUrl: String? = null,
)

/** One mind of a silicon: what it runs on ([model]: a kind of work, or a model's address) and what it came with. */
@Serializable
data class Isi(val name: String = "", val model: String? = null, val baseModel: String? = null)

@Serializable
data class Gene(val ref: String = "")

@Serializable
data class OmniModels(val models: List<OmniModel> = emptyList(), val default: String? = null)

@Serializable
data class OmniModel(val name: String = "", val address: String? = null)

/** One silicon of the carbon's (GET /api/silicons/:h), as much as the phone uses of it. */
@Serializable
data class SiliconSpec(
    val handle: String = "",
    val id: String = "",
    val uuid: String? = null,
    val seed: String? = null,
    val displayName: String? = null,
    val description: String? = null,
    val pfp: String? = null,
    val owner: String? = null,
    val stage: String? = null,
    val role: String? = null,
    val omni: OmniModels? = null,
    val status: SiliconStatus? = null,
    val base: String? = null,
    val isis: List<Isi> = emptyList(),
    val genes: List<Gene> = emptyList(),
    val apps: List<String> = emptyList(),
    val baseApps: List<String> = emptyList(),
    val coreApps: List<String> = emptyList(),
    val createdAt: String? = null,
    val deployedAt: String? = null,
    /** Saved changes that wait for it to be restarted with them. */
    val pending: Boolean = false,
) {
    val name: String get() = displayName?.takeIf { it.isNotBlank() } ?: id
    val who: Who get() = Who(id = id, name = name, pfp = pfp, kind = "silicon", uuid = uuid, seed = seed)
}

@Serializable
data class ChatInfo(
    val id: String = "",
    val kind: String = "direct",
    val title: String = "",
    val named: Boolean = false,
    val description: String = "",
    val pfp: String? = null,
    val members: List<Who> = emptyList(),
    val canManage: Boolean = false,
)

@Serializable
data class Features(val dm: Boolean = false, val gifs: Boolean = false, val transcripts: Boolean = false, val people: Boolean = false, val maxBytes: Long = 25L * 1024 * 1024)

@Serializable
data class PeopleFound(val items: List<Who> = emptyList(), val stale: Boolean = false)

@Serializable
data class Lookup(val found: Boolean = false, val account: Who? = null, val message: String? = null)

// ---------- the Home: model accounts and how much of each is left ----------

@Serializable
data class Meter(
    val label: String? = null,
    val used: Double? = null,
    val remaining: Double? = null,
    val unit: String? = null,
    val resetAt: String? = null,
) {
    val leftPct: Int? get() = used?.let { Math.round((1 - it) * 100).toInt() }
}

@Serializable
data class HomeAccount(
    val id: String = "",
    val connected: Boolean = false,
    val since: String? = null,
    val plan: String? = null,
    val meters: List<Meter> = emptyList(),
    val error: JsonElement? = null,
    val name: String = "",
)

@Serializable
data class Provider(
    val id: String = "",
    val plugin: String? = null,
    val name: String = "",
    val by: String? = null,
    val known: Boolean = false,
    val ready: Boolean = false,
    val about: String = "",
    val message: String = "",
    val accounts: List<HomeAccount> = emptyList(),
)

@Serializable
data class HomeView(val ready: Boolean = false, val standIn: Boolean = false, val providers: List<Provider> = emptyList())

// ---------- calls ----------

@Serializable
data class MediaGrant(
    val url: String = "",
    val token: String = "",
    val room: String? = null,
    val identity: String? = null,
    @SerialName("expires_at") val expiresAt: String? = null,
    @SerialName("preroll_to") val prerollTo: String? = null,
)

@Serializable
data class RingAccount(
    val uuid: String? = null,
    val id: String = "",
    val kind: String? = null,
    @SerialName("display_name") val displayName: String? = null,
    @SerialName("pfp_url") val pfpUrl: String? = null,
) {
    val name: String get() = displayName?.takeIf { it.isNotBlank() } ?: id
}

@Serializable
data class RingParticipant(val account: RingAccount = RingAccount(), val state: String = "", val representative: JsonElement? = null)

@Serializable
data class RingInvitation(
    @SerialName("invitation_id") val invitationId: String = "",
    val ringid: String = "",
    val from: RingAccount? = null,
    val to: RingAccount? = null,
    val state: String = "",
)

@Serializable
data class RingCall(
    val ringid: String = "",
    val state: String = "",
    @SerialName("answered_at") val answeredAt: String? = null,
    @SerialName("ended_at") val endedAt: String? = null,
    @SerialName("end_reason") val endReason: String? = null,
    @SerialName("created_by") val createdBy: RingAccount? = null,
    val participants: List<RingParticipant> = emptyList(),
    val invitations: List<RingInvitation> = emptyList(),
)

@Serializable
data class PlacedCall(val call: RingCall = RingCall(), val invitation: RingInvitation? = null, val media: MediaGrant? = null, val notRung: List<Who> = emptyList())

@Serializable
data class TranscriptEntry(val seq: Long = 0, val kind: String = "", val text: String = "", val actor: RingAccount? = null)

@Serializable
data class CallRead(val call: RingCall = RingCall(), val transcript: TranscriptPage? = null)

@Serializable
data class TranscriptPage(val items: List<TranscriptEntry> = emptyList(), @SerialName("next_after_seq") val nextAfterSeq: Long? = null)

@Serializable
data class MediaAgain(val media: MediaGrant? = null)

@Serializable
data class CallAvailable(val id: String? = null, val available: Boolean = false, val ringUrl: String? = null)

/** A call ringing this carbon, as Beetle's feed says it (server/ringing.js). */
@Serializable
data class Ringing(
    val ringid: String = "",
    val invitation: String? = null,
    @SerialName("expires_in_ms") val expiresInMs: Long? = null,
    val from: Who = Who(),
    val group: Boolean = false,
    val others: List<Who> = emptyList(),
)

// ---------- phone tools ----------

@Serializable
data class Place(val name: String = "", val lat: Double = 0.0, val lng: Double = 0.0, val radius: Double = 150.0, @SerialName("set_by") val setBy: String? = null)

@Serializable
data class RuleWhen(
    val kind: String = "place",
    val place: String? = null,
    /** For a Bluetooth rule: the paired device's name, or part of it (connect or disconnect in [event]). */
    val device: String? = null,
    /** For a Wi-Fi rule: the network's name, or part of it (connect or disconnect in [event]). */
    val network: String? = null,
    val event: String? = null,
    val at: String? = null,
    val time: String? = null,
    val days: List<String> = emptyList(),
    val tz: String? = null,
    /** For a rule on a kind of place ("near"): what it waits for, in words ("flower shop"). */
    val what: String? = null,
    /** How near, in metres. */
    val within: Double? = null,
    /** Minutes before the same rule may fire again. */
    val again: Double? = null,
)

@Serializable
data class RuleNotify(val title: String = "", val text: String = "")

@Serializable
data class Rule(
    val id: String = "",
    val silicon: String = "",
    val handle: String? = null,
    val label: String = "",
    @SerialName("when") val whenOf: RuleWhen = RuleWhen(),
    val notify: RuleNotify? = null,
    val ting: Boolean = true,
    val once: Boolean = false,
    val paused: Boolean = false,
    @SerialName("created_at") val createdAt: String? = null,
    @SerialName("fired_at") val firedAt: String? = null,
)

@Serializable
data class PhoneSilicon(
    val handle: String = "", val id: String = "", val name: String = "", val uuid: String? = null, val seed: String? = null, val pfp: String? = null,
    /** Whether it may use any part of the phone at all. */
    val allowed: Boolean = true,
    /**
     * Part by part (notify, location…): "yes" (on the allow list), "no" (blocked), "ask" (neither:
     * it has to ask where the part is open to its list only, and is in where it is open to all).
     */
    val access: Map<String, String> = emptyMap(),
) {
    val who: Who get() = Who(id = id, name = name, uuid = uuid, seed = seed, pfp = pfp, kind = "silicon")
}

/**
 * A part of the phone silicons may be let into: notify, location, bluetooth, wifi, triggers, widgets.
 * [mode] says who may use it: "list" (only silicons on the allow list; the others ask), "all"
 * (every silicon but the blocked ones) or "off" (nobody, and nobody may ask).
 */
@Serializable
data class PhoneCap(
    val id: String = "", val label: String = "", val about: String = "", val mode: String = "list",
    /** The mode it has until the carbon says otherwise: "all" for what a phone gives any app without asking, "list" for the rest. */
    val default: String = "list",
)

/** A silicon asks to use parts of the phone ([caps]), with its reason ([why]); waiting for the carbon's answer. */
@Serializable
data class AccessRequest(val id: String = "", val handle: String = "", val silicon: Who? = null, val caps: List<String> = emptyList(), val why: String = "", val at: String? = null)

@Serializable
data class PhoneState(
    val places: List<Place> = emptyList(),
    val rules: List<Rule> = emptyList(),
    val silicons: List<PhoneSilicon> = emptyList(),
    /** The widgets the carbon's silicons keep for their home screen. */
    val widgets: List<SiliconWidget> = emptyList(),
    val push: Boolean = false,
    /** The parts of the phone, and who each is open to. Empty from a Beetle that has one switch per silicon. */
    val caps: List<PhoneCap> = emptyList(),
    /** What silicons asked for and the carbon has not answered yet, oldest first. */
    val requests: List<AccessRequest> = emptyList(),
    /**
     * What each Beetle widget on this phone's home screen shows: its spot (Android's id for it) to a
     * widget's key. Null from a Beetle that knows no spots.
     */
    val spots: Map<String, String>? = null,
)

/** What Beetle answers a phone that told its spots. */
@Serializable
data class SpotsAnswer(val spots: Map<String, String> = emptyMap(), val widgets: List<SiliconWidget> = emptyList())

/** A place of the kind a rule waits for, as Beetle found it on the map. */
@Serializable
data class NearPlace(val name: String = "", val lat: Double = 0.0, val lng: Double = 0.0, val meters: Double? = null)

@Serializable
data class NearArea(val lat: Double = 0.0, val lng: Double = 0.0, val radius: Double = 2000.0)

@Serializable
data class NearAnswer(val ok: Boolean = false, val area: NearArea? = null, val found: Map<String, List<NearPlace>> = emptyMap())

/** What Beetle says after the carbon answered a request: [onPhone] are the parts still off in this phone's own settings. */
@Serializable
data class AccessAnswered(val id: String = "", val answer: String = "", @SerialName("on_phone") val onPhone: List<String> = emptyList())

/** A line of a silicon's widget; with [check] (true or false) it is a tick box. */
@Serializable
data class WidgetRow(val id: String = "", val text: String = "", val detail: String? = null, val icon: String? = null, val check: Boolean? = null)

/** A button on a silicon's widget: a tap tells the silicon. */
@Serializable
data class WidgetButton(val id: String = "", val label: String = "", val icon: String? = null)

/**
 * A widget a silicon keeps on its carbon's home screen, as Beetle checked it: parts, not code. The
 * phone lays out as many as fit (server/widgets.js says what each is).
 */
@Serializable
data class SiliconWidget(
    /** handle/id, unique among the carbon's silicons. */
    val key: String = "",
    val id: String = "",
    val handle: String = "",
    val silicon: Who? = null,
    val chat: String? = null,
    val title: String = "",
    val note: String? = null,
    /** A Phosphor icon, by name. */
    val icon: String? = null,
    val tone: String = "blue",
    val value: String? = null,
    /** When it counts down to (ISO). */
    val countdown: String? = null,
    val label: String? = null,
    /** 0 to 1. */
    val progress: Double? = null,
    @SerialName("progress_label") val progressLabel: String? = null,
    val rows: List<WidgetRow> = emptyList(),
    val buttons: List<WidgetButton> = emptyList(),
    val link: String? = null,
    @SerialName("updated_at") val updatedAt: String? = null,
    /** Its own design, drawn in place of the standard arrangement: a tree of parts (widget/Design.kt). */
    val layout: JsonElement? = null,
    /** A size's own design: small, medium, large. */
    val layouts: Map<String, JsonElement> = emptyMap(),
    /** A colour for the whole widget (a tone, ink, white…, or #rrggbb). */
    val background: String? = null,
)

@Serializable
data class InboxItem(
    val seq: Long = 0,
    val id: String = "",
    /**
     * notify, locate, ask (a question: [options] as buttons), photo (a photo of [title]), alarm ([alarm]),
     * widget (a new [widget] to put on the home screen), access (a silicon asks for [caps]; [id] is the
     * request's), setup ([caps] were allowed and may still be off in this phone's settings)
     */
    val kind: String = "",
    val silicon: Who? = null,
    val handle: String? = null,
    val title: String = "",
    val text: String = "",
    val link: String? = null,
    val chat: String? = null,
    val ask: String? = null,
    val options: List<String> = emptyList(),
    val alarm: ClockOffer? = null,
    /** For a widget: its key (handle/id) in [PhoneState.widgets]. */
    val widget: String? = null,
    /** For access and setup: the parts of the phone it is about. */
    val caps: List<String> = emptyList(),
    /** For setup: the phone that already took care of it (this one does nothing then), or null. */
    val device: String? = null,
    val at: String? = null,
)

/** An alarm ([time], HH:MM, on [days] or the next one) or a timer ([timer] seconds) for the phone's clock. */
@Serializable
data class ClockOffer(val time: String? = null, val days: List<String> = emptyList(), val timer: Int? = null)

@Serializable
data class PhoneInbox(val items: List<InboxItem> = emptyList(), val seq: Long = 0)
