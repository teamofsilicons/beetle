package com.teamofsilicons.beetle.ui.chat

import com.teamofsilicons.beetle.data.Entry
import com.teamofsilicons.beetle.data.Live
import com.teamofsilicons.beetle.data.RailItem
import com.teamofsilicons.beetle.data.Reaction
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.arr
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.data.str
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

// What can be done with a message, by the rules of the web chat (web/tab/tab.js messageItems, syncSel,
// infoCard; web/tabhost.js inspectDialog; web/app.js forwardDialog). Nothing here draws: it is the
// part that can be tried without a phone.

/** What a message's menu offers, in its order. */
enum class Act { Reply, Copy, Forward, Pin, Edit, Select, Info, Inspect, Report, Delete }

/** Whose words are Markdown: a silicon's, and a silicon's passed on by someone (a forwarded message). */
fun marked(e: Entry): Boolean = e.role == "silicon" || e.from?.isSilicon == true || e.forwarded?.silicon == true

/**
 * Who wrote a message that isn't the carbon's own, with the face the rest of the app draws. A message
 * names its sender without the seed or uuid their creature and colour are made of, so in a chat with
 * one other party it is the chat itself ([other], as the list of chats has it); in a group, whoever
 * it names, as [names] know them (the group's people, then the list).
 */
fun senderOf(e: Entry, other: Who?, names: (String) -> Who?): Who? = when {
    e.mine -> e.from
    other != null -> other
    else -> e.from?.let { f -> f.id.takeIf { it.isNotBlank() }?.let(names)?.let { known -> known.copy(name = f.name.ifBlank { known.name }) } ?: f }
}

/**
 * What a silicon at work is doing, as the few words under its dots (web/tab/tab.js updateLive): the
 * newest step ("Reading plan.md…"), and once it writes, how much work it took ("Working · 3 steps").
 * Nothing before the first step. The newest step, not the newest unfinished one: a thought is only
 * marked finished at the end, so "Thinking…" would otherwise stay under everything that follows it.
 */
fun liveLabel(live: Live): String? {
    val step = live.steps.lastOrNull() ?: return null
    if (live.text.isNotBlank()) return "Working · ${live.steps.size} step${if (live.steps.size == 1) "" else "s"}"
    return step.label.ifBlank { step.kind }.trimEnd(' ', '.', ':', '…', '\n', '\t').ifBlank { "Working" } + "…"
}

/**
 * A voice note's words under its player: one line, cut with "…", until a tap unfolds them all (and
 * another folds them back). [more]: they don't fit on one line, so there is something to unfold;
 * words that fit have no caret and nothing to tap.
 */
data class Fold(val open: Boolean = false, val more: Boolean = false) {
    /** There is a caret, and a tap does something. */
    val tappable: Boolean get() = more
    val unfolded: Boolean get() = open && more

    fun tapped(): Fold = if (more) copy(open = !open) else this

    /**
     * What drawing the words found: on their one line they were cut ([cut]), or unfolded they took
     * [lines] lines. Unfolded words that fit on one line after all (the bubble got wider) fold back.
     */
    fun measured(cut: Boolean, lines: Int): Fold = if (unfolded) (if (lines > 1) this else Fold()) else Fold(open = false, more = cut)

    companion object {
        /** The words as their one line shows them: line breaks and runs of spaces are one space there. */
        fun line(words: String): String = words.trim().replace(Regex("\\s+"), " ")
    }
}

// ---------- reactions ----------

/** The emoji a message's menu offers at its top (web/tab/tab.js QUICK). */
val QUICK_REACTIONS = listOf("👍", "❤️", "😂", "😮", "😢", "🙏")

/** What can be reacted to: a message Beetle holds (one only this phone knows of, a notice of its own, is not). */
fun reactable(e: Entry): Boolean = e.bubbly && e.id.isNotBlank() && !e.id.startsWith("local-")

/** The emoji the carbon gave a message: one from Beetle, and more than one when given from Silicon DM's own app. */
fun given(e: Entry): Set<String> = e.reactions.filter { it.mine }.mapTo(LinkedHashSet()) { it.emoji }

/** What is asked of a message's reactions: [emoji] given beside any the carbon gave before, or ([remove]) that one taken back. */
data class ReactAsk(val emoji: String, val remove: Boolean = false, val image: String? = null)

/**
 * What a tap on [emoji] asks for: one tap adds it, and one tap on one that is already theirs takes
 * that one back. Nothing they gave before is ever replaced. One of Silicon DM's own emoji goes
 * with its picture ([image], or the one the message already shows for it).
 */
fun reactionTap(e: Entry, emoji: String, image: String? = null): ReactAsk =
    if (emoji in given(e)) ReactAsk(emoji, remove = true)
    else ReactAsk(emoji, image = image?.takeIf { it.startsWith("https://", ignoreCase = true) } ?: e.reactions.firstOrNull { it.emoji == emoji }?.let(::reactionImage))

/**
 * A message's reactions as they stand the moment [ask] is pressed, before Beetle has answered: the
 * emoji given beside the others (counted once more where others gave it too), or the carbon's own
 * taken back. Asking for what already is changes nothing.
 */
fun reacted(list: List<Reaction>, ask: ReactAsk, me: Who? = null): List<Reaction> {
    val i = list.indexOfFirst { it.emoji == ask.emoji }
    if (ask.remove) {
        val r = list.getOrNull(i)?.takeIf { it.mine } ?: return list
        if (r.count <= 1) return list.filterIndexed { n, _ -> n != i }
        return list.toMutableList().also { it[i] = r.copy(count = r.count - 1, mine = false, names = r.names - "You", who = r.who.filterNot { w -> w.me }) }
    }
    if (i < 0) return list + Reaction(emoji = ask.emoji, count = 1, mine = true, names = listOf("You"), image = ask.image, who = listOfNotNull(me))
    val r = list[i]
    if (r.mine) return list
    return list.toMutableList().also { it[i] = r.copy(count = r.count + 1, mine = true, names = r.names + "You", who = r.who + listOfNotNull(me)) }
}

/** One person's one emoji on a message, for the list of who gave what. */
data class Reactor(val who: Who, val emoji: String, val image: String?, val me: Boolean) {
    val name: String get() = if (me) "You" else who.label.ifBlank { "Someone" }
}

/** Who gave a message what, emoji by emoji, each earliest first (web/tab/tab.js reactionsCard). An older Beetle only names them. */
fun reactors(e: Entry): List<Reactor> = e.reactions.flatMap { r ->
    r.who.ifEmpty { r.names.map { Who(name = it, me = it == "You") } }.map { w -> Reactor(w, r.emoji, reactionImage(r), w.me) }
}

// ---------- Silicon DM's own emoji in a message's words ----------

private val NAMED = Regex(":[A-Za-z0-9_]{2,32}:")

/** The pictures a message's ":name:"s stand for, by name in small letters (https only). */
fun emojiPictures(list: List<com.teamofsilicons.beetle.data.CustomEmoji>): Map<String, String> =
    list.filter { it.name.isNotBlank() && it.image.startsWith("https://", ignoreCase = true) }.associate { it.name.lowercase() to it.image }

/** Where in [text] a ":name:" with a picture stands: its place and the picture. */
fun emojiSpots(text: String, pictures: Map<String, String>): List<Pair<IntRange, String>> =
    if (pictures.isEmpty()) emptyList()
    else NAMED.findAll(text).mapNotNull { m -> pictures[m.value.trim(':').lowercase()]?.let { m.range to it } }.toList()

/** A message that is only one to three of the sender's own emoji: drawn big, like an emoji-only message. */
fun customOnly(e: Entry): List<String> {
    val pictures = emojiPictures(e.emojis)
    if (pictures.isEmpty() || !Regex("\\s*(:[A-Za-z0-9_]{2,32}:\\s*){1,3}").matches(e.text)) return emptyList()
    val spots = emojiSpots(e.text, pictures)
    return if (spots.size == NAMED.findAll(e.text).count()) spots.map { it.second } else emptyList()
}

/** The picture of one of Silicon DM's own emoji, drawn in place of its ":name:" (https only). */
fun reactionImage(r: com.teamofsilicons.beetle.data.Reaction): String? = r.image?.trim()?.takeIf { it.startsWith("https://", ignoreCase = true) }

/**
 * A message the stream hands over again (edited, or given an emoji: `changed`) that this thread
 * does not hold ([held] false): it is nothing new, so it is neither shown nor counted as arriving.
 */
fun stray(e: Entry, held: Boolean): Boolean = e.changed && !held

/** A chip's words beside its emoji: how many gave it, when more than one. */
fun reactionCount(r: com.teamofsilicons.beetle.data.Reaction): String? = if (r.count > 1) r.count.toString() else null

/** Silicon DM holds it, so it can be forwarded, edited and deleted there ([dm]: this sign-in carries Silicon DM). */
fun held(e: Entry, dm: Boolean): Boolean = dm && !e.code.isNullOrBlank()

/** What Copy copies: the words as they read in the bubble, so they read the same pasted anywhere. */
fun copyable(e: Entry): String = if (!e.bubbly) "" else (if (marked(e)) unmark(e.text, copy = true) else e.text).trim()

fun actsFor(e: Entry, dm: Boolean, pins: Boolean = false): List<Act> = buildList {
    if (!e.bubbly) return@buildList
    add(Act.Reply)
    if (copyable(e).isNotEmpty()) add(Act.Copy)
    if (held(e, dm)) add(Act.Forward)
    if (pins && held(e, dm)) add(Act.Pin)
    if (held(e, dm) && e.mine && e.text.isNotBlank()) add(Act.Edit)
    add(Act.Select)
    add(Act.Info)
    add(Act.Inspect)
    if (held(e, dm) && !e.mine) add(Act.Report)
    if (held(e, dm) && e.deletable) add(Act.Delete)
}

/** The bar under picked messages: which of its buttons are there ([forwards], [deletes]) and which can be pressed. */
data class PickedActs(val copy: Boolean, val forwards: Boolean, val forward: Boolean, val deletes: Boolean, val delete: Boolean)

fun pickedActs(list: List<Entry>, dm: Boolean) = PickedActs(
    copy = list.any { copyable(it).isNotEmpty() },
    forwards = dm,
    forward = list.isNotEmpty() && list.all { held(it, dm) },
    deletes = dm,
    delete = list.isNotEmpty() && list.all { held(it, dm) && it.deletable },
)

/** Several messages copied at once: each one's words, a blank line between them. */
fun copyAll(list: List<Entry>): String = list.map(::copyable).filter { it.isNotEmpty() }.joinToString("\n\n")

/**
 * "Info": when it was sent, and for one of the carbon's own whether it has arrived and been read.
 * [from] is who sent it, [exact] writes a time out (null when there is none).
 */
fun infoRows(e: Entry, from: String, exact: (String?) -> String?): List<Pair<String, String>> = buildList {
    if (!e.mine && from.isNotBlank()) add("From" to from)
    exact(e.at)?.let { add("Sent" to it) }
    if (e.mine) {
        add("Delivered" to (exact(e.deliveredAt) ?: if (e.status == "read" || e.status == "delivered") "Yes" else "Not yet"))
        add("Read" to (exact(e.readAt) ?: if (e.status == "read") "Yes" else "Not yet"))
    }
    if (e.edited) add("Edited" to (exact(e.editedAt) ?: "Yes"))
}

// ---------- forward ----------

/** The chats a message can be passed on to: silicons that are deployed, and every Silicon DM chat. [q]: what was typed to find one. */
fun forwardTargets(items: List<RailItem>, q: String = ""): List<RailItem> {
    val all = items.filter { if (it.handle != null) it.stage == null || it.stage == "deployed" else it.cid != null }
    val words = q.trim().lowercase()
    return if (words.isEmpty()) all else all.filter { "${it.title} ${it.id.orEmpty()}".lowercase().contains(words) }
}

private fun placeOf(it: RailItem): JsonObject = if (it.handle != null) json("handle" to it.handle) else json("cid" to it.cid)

/** What POST /api/chat/forward takes: the messages [codes] of one chat ([handle] or [cid]), on to each of [to]. */
fun forwardBody(handle: String?, cid: String?, codes: List<String>, to: List<RailItem>, stamp: String): JsonObject = json(
    "from" to (if (handle != null) json("handle" to handle) else json("cid" to cid)),
    "codes" to codes.distinct().take(30),
    "to" to JsonArray(to.take(20).map(::placeOf)),
    "stamp" to stamp,
)

/** How it went, in a line: [sent] of [asked] chats got them; [problem] is why the first of the others did not. */
fun forwardSaying(sent: Int, asked: Int, problem: String?): String = when {
    sent < asked -> listOfNotNull("Forwarded to $sent of $asked chats.", problem).joinToString(" ")
    asked > 1 -> "Forwarded to $asked chats"
    else -> "Forwarded"
}

// ---------- pictures ----------

/**
 * The frame stays the same through loading, failure and reuse. Older pictures without a
 * complete size fit inside a 4:3 frame.
 */
fun fitMedia(width: Int?, height: Int?, maxWidth: Int = 240, maxHeight: Int = 320): Pair<Int, Int> {
    val known = width != null && height != null && width > 0 && height > 0
    val w = if (known) width else 240
    val h = if (known) height else 180
    val fit = min(1.0, min(maxWidth / w.toDouble(), maxHeight / h.toDouble()))
    return max(1, (w * fit).roundToInt()) to max(1, (h * fit).roundToInt())
}

/**
 * What an upload says about a video: how big it is as it plays (a phone's video is stored on its
 * side and turned by [rotation]) and how long it lasts. Silicon DM takes the sender's word for it,
 * and every chat keeps the video's place with it. Empty when the phone could not read the file.
 */
fun videoQuery(width: Int?, height: Int?, rotation: Int?, durationMs: Long?): String {
    val w = width ?: return ""
    val h = height ?: return ""
    if (w <= 0 || h <= 0 || w >= 100_000 || h >= 100_000) return ""
    val turned = rotation == 90 || rotation == 270
    val size = "w=${if (turned) h else w}&h=${if (turned) w else h}"
    return if (durationMs != null && durationMs in 1..172_800_000L) "?$size&duration=$durationMs" else "?$size"
}

// ---------- inspect ----------

private val Pretty = Json { prettyPrint = true }

private fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it !is JsonNull }?.content?.takeIf { it.isNotEmpty() }

/**
 * One message with what Beetle and Silicon DM know of it. [shown] is the message as the chat drew
 * it, [got] what GET …/chat/messages/:code answered (`{ conversation, message }`), [stamp] writes a
 * time out. Only the facts there are.
 */
fun inspectFacts(shown: JsonObject?, got: JsonObject?, stamp: (String?) -> String): List<Pair<String, String>> {
    val m = got?.obj("message")
    val files = (m?.arr("attachment_details") ?: m?.arr("attachments") ?: shown?.arr("attachments"))?.size ?: 0
    val words = m?.str("message") ?: shown?.str("text").orEmpty()
    val earlier = m?.arr("history")?.size ?: 0
    return listOf(
        "Message" to (m?.text("message-id") ?: shown?.text("id")),
        "Conversation" to got?.text("conversation"),
        "From" to listOfNotNull(m?.obj("sender")?.text("id") ?: shown?.obj("from")?.text("id"), m?.obj("sender")?.text("uuid")).joinToString(" · "),
        "Sent" to stamp(m?.text("created_at") ?: shown?.text("at")),
        "Delivered" to stamp(m?.text("delivered_at") ?: shown?.text("delivered_at")),
        "Read" to stamp(m?.text("read_at") ?: shown?.text("read_at")),
        "Edited" to (m?.text("updated_at")?.takeIf { earlier > 0 }?.let { "${stamp(it)} · $earlier earlier ${if (earlier == 1) "version" else "versions"}" }),
        "Answers" to m?.obj("reply")?.text("message-id"),
        "Routed to" to m?.text("routed_to"),
        "Carries" to "%,d characters".format(words.length) + (if (files > 0) ", $files ${if (files == 1) "file" else "files"}" else ""),
        "Held by" to if (m != null) "Silicon DM" else "This Beetle",
    ).mapNotNull { (k, v) -> v?.takeIf { it.isNotBlank() }?.let { k to it } }
}

/** Everything, as JSON: the message as shown, and as Silicon DM holds it when it does. */
fun inspectJson(shown: JsonObject?, got: JsonObject?): String {
    val all = LinkedHashMap<String, JsonElement>()
    all["shown"] = shown ?: JsonNull
    got?.obj("message")?.let { all["dm"] = it }
    return Pretty.encodeToString(JsonElement.serializer(), JsonObject(all))
}
