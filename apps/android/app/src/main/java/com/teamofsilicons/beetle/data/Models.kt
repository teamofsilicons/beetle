package com.teamofsilicons.beetle.data

import com.teamofsilicons.beetle.org.Can
import com.teamofsilicons.beetle.org.Chosen
import com.teamofsilicons.beetle.org.Named
import com.teamofsilicons.beetle.org.Org
import com.teamofsilicons.beetle.org.OrgShort
import com.teamofsilicons.beetle.org.SiliconCan
import com.teamofsilicons.beetle.org.Space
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
data class Me(
    val account: Account? = null, val mode: String? = null, val member: Boolean = false, val host: HostInfo = HostInfo(),
    /** "choose": nobody asked them yet how they use Beetle. "later": they came by a link to one silicon, and are asked once they want a Home or a silicon. */
    val start: String? = null,
    /** Where this account is: a person's own, or an organization's. A Beetle from before organizations says nothing. */
    val space: Space? = null,
    val org: Org? = null,
    val can: Can = Can(),
    /** False until there is a Home: the first silicon starts with making it. */
    @SerialName("home_made") val homeMade: Boolean? = null,
    /** Whether the terms and the birth date are settled, or the account is stopped (docs/trust.md). */
    val trust: com.teamofsilicons.beetle.trust.TrustBrief? = null,
) {
    /** Somebody with a Beetle of their own or in an organization, who may make silicons, ask for one, see the Home. A guest may none of it. */
    val makes: Boolean get() = member && can.make
    /** Whose Home it is, as said: an organization's silicons share one. */
    val homeName: String get() = org?.let { "${it.title}’s Home" } ?: "your Home"
    val asks: Boolean get() = member && !can.make && can.ask
    val seesHome: Boolean get() = member && can.home
}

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
    val legacy: Boolean = false,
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
    /** It is no message but a call they missed (server/calllog.js). */
    val call: CallCard? = null,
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
    /** They blocked who this chat is with: no count, and nothing of it is announced. */
    val blocked: Boolean = false,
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
    val invitations: List<Invitation>? = null,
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
    /** A stranger's chat waiting for the carbon's word: its conversation, which can be read before it is answered. */
    val cid: String? = null,
    val unread: Int = 0,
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
    /** One of Silicon DM's stickers: it comes as a `gif`, drawn small and without a frame. */
    val sticker: Sticker? = null,
    /** Only on this phone: a file still uploading or a picture shown before it is sent. */
    val local: String? = null,
)

@Serializable
data class Sticker(val id: String = "", val pack: String = "", val emoji: String = "")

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
    /** Why it failed, where Beetle worded it: "stopped" halfway, or it couldn't "start", and then what was said about that. */
    val cause: String? = null,
    val detail: String? = null,
    /** How the turn ended: "cancelled" when it was stopped before it was done. */
    val stopReason: String? = null,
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
    /** Pinned for everyone in the chat, and when. */
    val pinned: Pinned? = null,
) {
    val mine: Boolean get() = role == "user"
    val bubbly: Boolean get() = (role == "user" || role == "other" || role == "silicon") && (text.isNotBlank() || attachments.isNotEmpty())
    val errorText: String? get() = error?.let { runCatching { (it as kotlinx.serialization.json.JsonPrimitive).content }.getOrNull() }?.takeIf { it.isNotBlank() && it != "true" }
}

/** A message pinned in its chat. Silicon DM doesn't say who pinned it, so [by] is null and no name is shown. */
@Serializable
data class Pinned(val by: Who? = null, val at: String? = null)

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
    /** Where everyone can see when it is at work, and no more than that. */
    val activityUrl: String? = null,
)

/** One mind of a silicon: what it runs on ([model]: a kind of work, or a model's address) and what it came with. */
@Serializable
data class Isi(val name: String = "", val model: String? = null, val baseModel: String? = null, val modelOptions: ModelOptions? = null)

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
    /** Its apps were chosen for it; until then one that never ran is to get the usual ones. */
    val appsPicked: Boolean = false,
    val coreApps: List<String> = emptyList(),
    val createdAt: String? = null,
    val deployedAt: String? = null,
    /** Saved changes that wait for it to be restarted with them. */
    val pending: Boolean = false,
    /** Whose it is when it isn't a person's: an organization's, who made it there, and in whose name. */
    val org: OrgShort? = null, val maker: Named? = null, @SerialName("as") val inName: Named? = null,
    /** In an organization: who can use it, and how many from outside talk to it. */
    val use: Chosen? = null, @SerialName("guests_count") val guestsCount: Int? = null,
    /** Why they can use it ("everyone", "team:…", "person"), and what they may do with it. An individual's says neither. */
    val why: String? = null, val can: SiliconCan? = null,
    /** Who it is for, in words: for who looks after it. */
    @SerialName("for") val forWhom: String? = null,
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
    /** What a newer Beetle says of a group (data/Groups.kt): how many are in it, who is invited, who may do what. */
    val count: GroupCount? = null,
    val invited: List<GroupGuest>? = null,
    val may: GroupMay? = null,
    val permissions: Map<String, String>? = null,
)

@Serializable
data class Features(val dm: Boolean = false, val gifs: Boolean = false, val transcripts: Boolean = false, val people: Boolean = false, val maxBytes: Long = 25L * 1024 * 1024,
    /** What this Beetle can do beyond that; one it doesn't name is not there yet, and is not shown. */
    val pins: Boolean = false, val shared: Boolean = false, val search: Boolean = false, val contacts: Boolean = false, val stickers: Boolean = false, val stickerPacks: Boolean = false, val briefcase: Boolean = false,
    /** What can be done with a call that is on: others added to it or taken off it, one of a group joined later, a screen shown. */
    val addToCall: Boolean = false, val removeFromCall: Boolean = false, val joinCall: Boolean = false, val shareScreen: Boolean = false,
    /** The calls of a chat among its messages (data/CallLog.kt). */
    val callLog: Boolean = false)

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
    /** How long this limit's window is; the shorter one is drawn inside (home/HomeWords.kt). */
    val windowSecs: Double? = null,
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
    /** The person gave it a name of their own. */
    val named: Boolean = false,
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
    /** What its accounts did in the last day, and the ways it can be connected (home/HomeWords.kt). */
    val usage: com.teamofsilicons.beetle.home.ProviderUsage? = null,
    val ways: List<com.teamofsilicons.beetle.home.ConnectWay> = emptyList(),
)

@Serializable
data class HomeView(
    val ready: Boolean = false, val standIn: Boolean = false, val providers: List<Provider> = emptyList(),
    val live: Boolean = true, val omni: Boolean = true, val limitsAvailable: Boolean = true, val checkedAt: String? = null,
    /** False: nobody made it yet, and reading it makes nothing. It comes with the first account that is connected. */
    val made: Boolean = true,
    /** False: what the accounts did and have left isn't for this person. */
    val usage: Boolean = true,
)

// ---------- calls ----------

@Serializable
data class MediaGrant(
    val url: String = "",
    val token: String = "",
    val room: String? = null,
    val identity: String? = null,
    @SerialName("expires_at") val expiresAt: String? = null,
    @SerialName("preroll_to") val prerollTo: String? = null,
    /** Whether silicons on the call can see this carbon while their camera is on. An older Ring says nothing: they can't. */
    @SerialName("silicon_video") val siliconVideo: Boolean = false,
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
    /** Who it is, however they are called now. */
    val key: String get() = uuid?.ifBlank { null } ?: id
    val who: Who get() = Who(id = id, name = name, pfp = pfpUrl, uuid = uuid, kind = kind)
}

@Serializable
data class RingParticipant(
    val account: RingAccount = RingAccount(), val state: String = "", val representative: JsonElement? = null,
    /** Who this is in the call's room: whose camera a picture comes from. */
    @SerialName("media_identity") val mediaIdentity: String? = null,
    /** Somebody took them off the call: they did not hang up. */
    val removed: Boolean = false,
)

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
    /** It is a video call. Null from a Ring that has no video: nothing about cameras is offered then. */
    val video: Boolean? = null,
)

@Serializable
data class PlacedCall(
    val call: RingCall = RingCall(), val invitation: RingInvitation? = null, val media: MediaGrant? = null, val notRung: List<NotRung> = emptyList(),
    val handoff: Handoff? = null,
)

/** Somebody who could not be rung, and why. */
@Serializable
data class NotRung(val id: String = "", val name: String = "", val code: String? = null, val message: String? = null) {
    val label: String get() = name.ifBlank { id }
}

/** What Beetle answers when people are added to a call: the call as it is now, and who was not rung. */
@Serializable
data class CallAdded(val call: RingCall = RingCall(), val notRung: List<NotRung> = emptyList())

/** A call that goes on in a group without the carbon, as the feed says it (`open`, server/ringing.js): they can join it. [cid]: the group's chat here. */
@Serializable
data class GroupCall(val ringid: String = "", val cid: String = "", val count: Int = 0, val on: List<Who> = emptyList(), val video: Boolean? = null, @SerialName("_account") val account: String = "") {
    val key: String get() = "c:$cid"
}

/** How the call was on the device it came from: it goes on here the same way. */
@Serializable
data class Handoff(val from: OnDevice? = null, val muted: Boolean = false, val camera: Boolean = false)

@Serializable
data class CallRead(val call: RingCall = RingCall())

@Serializable
data class MediaAgain(val media: MediaGrant? = null)

@Serializable
data class CallAvailable(val id: String? = null, val available: Boolean = false, val ringUrl: String? = null, val video: Boolean = false) {
    /** The video button is there: for a person, and for a silicon where Ring lets it see. */
    val films: Boolean get() = available && video
}

/** A call ringing this carbon, as Beetle's feed says it (server/ringing.js). */
@Serializable
data class Ringing(
    val ringid: String = "",
    val invitation: String? = null,
    @SerialName("expires_in_ms") val expiresInMs: Long? = null,
    val from: Who = Who(),
    val group: Boolean = false,
    val others: List<Who> = emptyList(),
    val video: Boolean? = null,
    /** The account of theirs it is for: this app's own word, for where several are signed in. */
    @SerialName("_account") val account: String = "",
)

/** A call they are on, on whichever of their devices (server/oncall.js). [client] is the Beetle that has it, null when that is not known, or it is in Silicon Ring's own app. */
@Serializable
data class OnCall(
    val ringid: String = "", val state: String = "", val with: Who = Who(), val group: Boolean = false, val count: Int = 0,
    val device: OnDevice? = null, val client: String? = null,
    /** It is on this very install: Beetle started again while it went on. */
    val here: Boolean = false,
    val video: Boolean? = null,
    @SerialName("_account") val account: String = "",
)

/** One of their devices, as a call says it. [app]: "Beetle", or "Ring" for Silicon Ring's own app. */
@Serializable
data class OnDevice(val name: String? = null, val platform: String? = null, val id: String? = null, val app: String? = null)

/** A call they are on, sent from one of their devices to another: nothing moves until that one takes it. */
@Serializable
data class CallOffer(
    val ringid: String = "", val with: Who = Who(), val group: Boolean = false, val count: Int = 0, val video: Boolean? = null,
    val from: OnDevice? = null, val to: OnDevice? = null, @SerialName("expires_in_ms") val expiresInMs: Long? = null,
    @SerialName("_account") val account: String = "",
)

@Serializable
data class CallOffered(val offer: CallOffer = CallOffer())

/** A device of theirs a call can be sent to. */
@Serializable
data class CallDevice(
    val id: String = "", val name: String? = null, val platform: String? = null, val app: String? = null, val online: Boolean = false, val reachable: Boolean = false,
)

@Serializable
data class CallDevices(val devices: List<CallDevice> = emptyList())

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
    /** The map's own tags for [what], when the silicon named them. */
    val tags: List<String> = emptyList(),
    /** Only those next to something: a flower shop by a river. */
    val beside: Beside? = null,
    /** Several conditions put together (phone/Conditions.kt works them out): all of these, any of these, not this. */
    val all: List<RuleWhen> = emptyList(),
    val any: List<RuleWhen> = emptyList(),
    val not: RuleWhen? = null,
    /** For a part of the day ("between"). */
    val from: String? = null,
    val to: String? = null,
    /** For the battery, or a signal that is a number. */
    val below: Double? = null,
    val above: Double? = null,
    /** Charging or not. */
    val on: Boolean? = null,
    /** An app or a signal, by name; [installed] for the one, [wanted] what the other should be. */
    val name: String? = null,
    val installed: Boolean? = null,
    @SerialName("is") val wanted: kotlinx.serialization.json.JsonElement? = null,
) {
    /** "all", "any" or "not" when it is made of others ([parts]); null for a single condition. */
    val group: String? get() = when { all.isNotEmpty() -> "all"; any.isNotEmpty() -> "any"; not != null -> "not"; else -> null }
    val parts: List<RuleWhen> get() = all.ifEmpty { any.ifEmpty { listOfNotNull(not) } }
}

/** What has to be next to a kind of place, and how near to it, in metres. */
@Serializable
data class Beside(val what: String = "", val tags: List<String> = emptyList(), val within: Double? = null)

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
    /** Beetle's own sentence for what it waits for, a title for it, and the silicon whose it is, with its face. */
    val says: String? = null,
    val title: String? = null,
    val who: Who? = null,
    /** The device it was set for, as Beetle names it; null for their phones. */
    val target: String? = null,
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
    /**
     * What was chosen for each part on this phone: always, ask, folders, deny, or null (nothing yet).
     * Null as a whole from a Beetle before the three choices.
     */
    val choices: Map<String, String?>? = null,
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
data class AccessRequest(
    val id: String = "", val handle: String = "", val silicon: Who? = null, val caps: List<String> = emptyList(), val why: String = "", val at: String? = null,
    /** The request as one sentence, Beetle's own. */
    val says: String? = null,
    /** The same in two: who would like to use what, and where and why. */
    val title: String? = null, val text: String? = null,
    /** The parts that can only be allowed at the computer they are of. */
    @SerialName("only_there") val onlyThere: List<String> = emptyList(),
    /** The phone or computer it is about. */
    val source: DeviceRef? = null,
)

/** One of the carbon's phones or computers, by the name silicons know it by. */
@Serializable
data class DeviceRef(val id: String = "", val name: String = "", val kind: String = "", val platform: String? = null)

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
    /** Every part of all their devices, a computer's own among them. Empty from a Beetle before it sent them. */
    @SerialName("all_caps") val allCaps: List<PhoneCap> = emptyList(),
    /** What silicons asked for and the carbon has not answered yet, oldest first. */
    val requests: List<AccessRequest> = emptyList(),
    /**
     * What each Beetle widget on this phone's home screen shows: its spot (Android's id for it) to a
     * widget's key. Null from a Beetle that knows no spots.
     */
    val spots: Map<String, String>? = null,
    /** Every phone and computer Beetle is on, with who may use what of each. */
    val devices: List<Device> = emptyList(),
    /** Whether their phones stay quiet while they are at a computer. Null from a Beetle that can't tell. */
    val attention: Attention? = null,
) {
    /** This Beetle knows the three choices: Always allow, Ask each time, Deny. */
    val choosing: Boolean get() = silicons.any { it.choices != null } || devices.any { it.choices != null }
    /** What Beetle calls this phone. */
    val here: String? get() = devices.firstOrNull { it.here }?.id
}

/** [phone]: `waits` while they use another device, or `always` hears of everything at once. */
@Serializable
data class Attention(val phone: String = "waits")

/** A phone or computer of the carbon's: [caps] are the parts it has, each on, ask or denied in its system's settings (null: nothing to turn on). */
@Serializable
data class Device(
    val id: String = "", val name: String = "", val kind: String = "", val platform: String = "", val computer: Boolean = false, @SerialName("this") val here: Boolean = false,
    /** Turned off for every silicon at once. */
    val off: Boolean = false,
    val online: Boolean = false, @SerialName("seen_at") val seenAt: String? = null, val battery: Double? = null, val charging: Boolean? = null,
    val caps: Map<String, String?> = emptyMap(),
    /** Per silicon and part, what was said for this device alone. */
    val access: Map<String, Map<String, String>> = emptyMap(),
    /** Per silicon and part, how it stands on this very device, all said and done. Empty from a Beetle before it sent them. */
    val marks: Map<String, Map<String, String>> = emptyMap(),
    /** Per silicon and part, what was chosen for this device ([PhoneSilicon.choices]). */
    val choices: Map<String, Map<String, String?>>? = null,
    /** A command there that waits for a tap may be answered on this phone. */
    @SerialName("phone_asks") val phoneAsks: Boolean = false,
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
     * request's), setup ([caps] were allowed and may still be off in this phone's settings), permit (a
     * silicon wants to use [part] once, and [choice] is "ask" or, with nothing chosen yet, null)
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
    /** For action: what a silicon wants done with a [part] of this phone (phone/Parts.kt). */
    val part: String? = null,
    val choice: String? = null,
    val action: String? = null,
    val args: kotlinx.serialization.json.JsonObject? = null,
    val why: String? = null,
    val at: String? = null,
    /** What they answered, here or on another device. */
    val answered: kotlinx.serialization.json.JsonObject? = null,
)

/** An alarm ([time], HH:MM, on [days] or the next one) or a timer ([timer] seconds) for the phone's clock. */
@Serializable
data class ClockOffer(val time: String? = null, val days: List<String> = emptyList(), val timer: Int? = null)

@Serializable
data class PhoneInbox(val items: List<InboxItem> = emptyList(), val seq: Long = 0)
