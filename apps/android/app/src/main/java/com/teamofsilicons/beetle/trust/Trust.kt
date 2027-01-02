package com.teamofsilicons.beetle.trust

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.accounts.own
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import kotlinx.coroutines.launch
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

// Terms, age, reports, blocking and one's own data (docs/trust.md, "The shapes" and "What the apps show"). Beetle decides what
// comes and says it: every word of a step is the server's. Nothing of the birth date is kept, logged or counted here.

/** In `/api/me`: how somebody stands. [must]: nothing else works until then. */
@Serializable
data class TrustBrief(val state: String = "ok", val next: String? = null, val must: Boolean = false)

@Serializable
data class WhyWords(val link: String = "", val text: String = "")
@Serializable
data class DateWords(val day: String = "", val month: String = "", val year: String = "")
@Serializable
data class ConfirmWords(val title: String = "", val text: String = "", val no: String = "", val yes: String = "")
@Serializable
data class Tick(val id: String = "", val text: String = "", val small: String? = null)
/** The words of a step or a state: each uses its own of them. */
@Serializable
data class StepWords(
    val title: String = "", val text: String = "", val button: String? = null, val links: Map<String, String> = emptyMap(),
    val why: kotlinx.serialization.json.JsonElement? = null, val fields: DateWords = DateWords(), val says: DateWords = DateWords(), val missing: String = "", val wrong: String = "", val tries: String = "", val confirm: ConfirmWords = ConfirmWords(),
    val changes: List<String> = emptyList(), val ticks: List<Tick> = emptyList(), val more: String? = null, val open: String? = null, val data: String? = null,
    val slip: String? = null, val copy: String? = null, val out: String? = null, val keep: String? = null, @SerialName("object") val objects: String? = null,
)
@Serializable
data class ChangeTo(val doc: String = "", val title: String = "", val from: String? = null, val changes: List<String> = emptyList(), val url: String = "")
@Serializable
data class ComingWords(val text: String = "", val after: String = "", val button: String = "", val read: String = "", val items: List<ChangeTo> = emptyList())
@Serializable
data class RemindWords(val title: String = "", val text: String = "", val button: String = "", val links: Map<String, String> = emptyMap())
@Serializable
data class News(val reports: Int = 0, val acts: Int = 0)
@Serializable
data class Contact(val privacy: String = "", val abuse: String = "", val safety: String = "", val grievance: String = "")
@Serializable
data class Standing(
    val state: String = "ok", val next: String? = null, val must: Boolean = false, val version: String? = null, val act: String? = null, val on: String? = null, val why: String? = null,
    val waits: Boolean = false, val gone: Boolean = false, val keep: String? = null, val contact: Contact = Contact(), val words: StepWords = StepWords(),
    val coming: ComingWords? = null, val remind: RemindWords? = null, val news: News = News(),
)

// ---------- what was decided ----------

@Serializable
data class AboutWhat(val type: String = "", val id: String = "", val name: String = "")
@Serializable
data class Rule(val id: String = "", val title: String = "", val url: String = "")
@Serializable
data class OfOrg(val id: String = "", val name: String = "")
@Serializable
data class WasOver(val at: String? = null, val title: String = "", val text: String = "", val words: String = "")
@Serializable
data class Answered(val at: String? = null, val kept: Boolean = false, val title: String? = null, val words: String = "")
@Serializable
data class Objected(val at: String? = null, val words: String = "", val by: String? = null, val text: String? = null, val answer: Answered? = null)
@Serializable
data class MayObject(val open: Boolean = false, val until: String? = null, val text: String? = null, val button: String? = null, val elsewhere: String? = null, val said: Objected? = null)
@Serializable
data class Act(
    val id: String = "", val at: String? = null, val what: String = "", val title: String = "", val text: String = "", val org: OfOrg? = null, val about: AboutWhat? = null, val rule: Rule? = null,
    val words: String = "", val until: String? = null, val by: String = "", val automatic: Boolean = false, val reported: Boolean = false, val state: String = "on", val over: WasOver? = null,
    @SerialName("object") val may: MayObject? = null,
)
@Serializable
data class Acts(val items: List<Act> = emptyList())
@Serializable
data class OneAct(val act: Act = Act())

// ---------- reports ----------

@Serializable
data class KindOf(val id: String = "", val label: String = "")
@Serializable
data class CameOf(val id: String = "", val at: String? = null, val text: String = "", val words: String = "")
@Serializable
data class Again(val open: Boolean = false, val until: String? = null, val text: String? = null, val said: kotlinx.serialization.json.JsonElement? = null)
@Serializable
data class Report(val id: String = "", val no: String = "", val at: String? = null, val kind: KindOf = KindOf(), val about: AboutWhat = AboutWhat(), val state: String = "arrived", val result: CameOf? = null, val again: Again = Again())
@Serializable
data class Reports(val items: List<Report> = emptyList())
@Serializable
data class OneReport(val report: Report = Report())

// ---------- blocking ----------

@Serializable
data class BlockedOne(val id: String = "", val uuid: String? = null, val name: String = "", val kind: String? = null, val pfp: String? = null, val at: String? = null, val calls: Boolean = true) {
    val who: Who get() = Who(id = id, name = name, pfp = pfp, uuid = uuid, kind = kind)
}
@Serializable
data class AskWords(val title: String = "", val text: String = "", val more: String? = null, val cancel: String = "", val button: String = "")
@Serializable
data class StillWords(val text: String = "", val leave: String = "", val out: String = "")
@Serializable
data class BlockWords(val title: String = "", val none: String = "", val ask: AskWords = AskWords(), val done: String = "", val undo: String = "", val calls: String = "", val still: StillWords = StillWords(), val unblock: AskWords = AskWords())
@Serializable
data class Blocks(val items: List<BlockedOne> = emptyList(), val words: BlockWords = BlockWords())
@Serializable
data class StillIn(val handle: String = "", val name: String = "")
@Serializable
data class Still(val guests: List<StillIn> = emptyList())
@Serializable
data class DidBlock(val block: BlockedOne = BlockedOne(), val still: Still = Still())

/** All of it, for one account. */
class Trust(private val seat: Seat) {
    /** How they stand, with its words. Null until it was asked. */
    var now by mutableStateOf<Standing?>(null)
        private set
    var problem by mutableStateOf<ApiError?>(null)
        private set
    var blocks by mutableStateOf<Blocks?>(null)
        private set
    /** Goes up when a report, a decision or one's data is another: a page that shows it reads again. */
    var news by mutableStateOf(0)
        private set

    suspend fun read() { try { took(seat.within { seat.api.get("/api/trust").decode<Standing>() }) } catch (e: ApiError) { problem = e } }
    /** Once a step was passed, Beetle opens: everything it is made of is read. */
    suspend fun took(next: Standing) {
        problem = null
        next.keep?.let { seat.api.ageKept = it }
        now = next
        if (next.must != (seat.repo.me.value?.trust?.must == true)) { seat.repo.load(); if (!next.must) seat.within { seat.repo.stopFeed(); seat.repo.startFeed() } }
    }
    suspend fun seen(what: String) { try { seat.api.post("/api/trust/seen", json("what" to what)); now = now?.run { when (what) { "coming" -> copy(coming = null); "remind" -> copy(remind = null); "reports" -> copy(news = news.copy(reports = 0)); else -> copy(news = news.copy(acts = 0)) } } } catch (e: ApiError) { /* it comes again */ } }

    suspend fun readBlocks() { try { blocks = seat.within { seat.api.get("/api/blocks").decode<Blocks>() } } catch (e: ApiError) { /* the last ones stay */ } }
    fun blocked(id: String?): Boolean = id != null && blocks?.items?.any { it.id == id || it.uuid == id } == true
    suspend fun block(id: String): DidBlock { val got = seat.api.put("/api/blocks/${Api.enc(id)}", json()).decode<DidBlock>(); readBlocks(); seat.repo.loadRail(); return got }
    suspend fun unblock(id: String) { seat.api.delete("/api/blocks/${Api.enc(id)}"); readBlocks(); seat.repo.loadRail() }

    /** The feed said that something of this is another. */
    fun heard(what: String) { seat.scope.launch { when (what) { "trust" -> { read(); seat.repo.readMe() }; "blocks" -> { readBlocks(); seat.repo.loadRail() }; else -> { news++; if (what != "my_data") read() } } } }

    companion object {
        private val of: Trust by own { Trust(Beetle.seat) }
        /** That of the account that is worked for. */
        val now: Trust get() = of
    }
}

// ---------- days and links in Beetle's texts ----------

/** "4 March 1990", as their language has it. */
fun longDay(d: LocalDate): String = d.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG).withLocale(Locale.getDefault()))
fun longDay(iso: String?): String = runCatching { longDay(Instant.parse(iso).atZone(ZoneId.systemDefault()).toLocalDate()) }.getOrDefault("")
fun clockOf(iso: String?): String = runCatching { Instant.parse(iso).atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofLocalizedTime(FormatStyle.SHORT).withLocale(Locale.getDefault())) }.getOrDefault("")
/** "4 March" from "03-04". */
fun dayAndMonth(day: String): String = runCatching { LocalDate.parse("2000-$day").format(DateTimeFormatter.ofPattern(android.text.format.DateFormat.getBestDateTimePattern(Locale.getDefault(), "dMMMM"), Locale.getDefault())) }.getOrDefault("")

/** A text of Beetle's in parts: what is written, and the links in it ("[terms]", by its key). */
fun parts(text: String, links: Map<String, String>): List<Pair<String, String?>> {
    val out = ArrayList<Pair<String, String?>>()
    var at = 0
    Regex("\\[([^\\]]+)]").findAll(text).forEach { m ->
        val to = links[m.groupValues[1]] ?: return@forEach
        if (m.range.first > at) out += text.substring(at, m.range.first) to null
        // An address for emails is shown as such, so it can be written down.
        out += (if (to.startsWith("mailto:")) to.removePrefix("mailto:").substringBefore('?') else m.groupValues[1]) to to
        at = m.range.last + 1
    }
    if (at < text.length) out += text.substring(at) to null
    return out
}
