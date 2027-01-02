package com.teamofsilicons.beetle.home

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.HomeModel
import com.teamofsilicons.beetle.data.HomeModels
import com.teamofsilicons.beetle.data.ModelOptions
import com.teamofsilicons.beetle.data.Stop
import com.teamofsilicons.beetle.data.Thinking
import com.teamofsilicons.beetle.data.bool
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.data.long
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.Told
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject

// Home's lists: which models each kind of work uses (web/home-board.js). A lane is a kind of work, and the model on
// top of it is tried first. Each change is shown at once, saved as it is made and can be undone; Reset, and the
// switch to Omni's newest lists, say now against after. The screens are HomeModelsScreen.kt's.

@Serializable
data class Lane(
    val id: String = "", val label: String = "", val about: String = "", val family: Boolean = false, val models: List<String> = emptyList(),
    val options: ModelOptions = ModelOptions(), val custom: Boolean = false, val resettable: Boolean = false, val revision: JsonElement = JsonNull,
) {
    val icon: String get() = when (id) {
        "fast" -> Ph.Lightning; "code" -> Ph.Code; "general" -> Ph.ChatsCircle; "design" -> Ph.PaintBrush; "writing" -> Ph.PenNib
        "research" -> Ph.Books; "economy" -> Ph.Coins; "open-weight" -> Ph.Cube; else -> Ph.Stack
    }
}

@Serializable
data class LaneSide(val models: List<String> = emptyList(), val options: ModelOptions = ModelOptions())

@Serializable
data class LaneChange(val id: String = "", val label: String = "", val yours: Boolean = false, val added: Boolean = false, val now: LaneSide = LaneSide(), val after: LaneSide = LaneSide())

@Serializable
private data class Lanes(val categories: List<Lane> = emptyList(), val models: List<LaneModel>? = null)

/** A model of one account, as the lists' own reading names it. */
@Serializable
data class LaneModel(val address: String = "", val label: String = "", val provider: String = "", val providerName: String = "", val account: String = "", @SerialName("name") val accountName: String = "", val efforts: List<String>? = null, val supportsThinking: Boolean? = null, val supportsFastMode: Boolean? = null) {
    val title: String get() = label.ifBlank { address }
    val asPicked: HomeModel get() = HomeModel(address = address, label = title, provider = provider, efforts = efforts, supportsThinking = supportsThinking, supportsFastMode = supportsFastMode)
}

class LaneReset(val to: String, val changes: List<LaneChange>, val stamp: JsonElement, val newer: Boolean, val only: String?) { val latest: Boolean get() = to == "latest" }

/** What a row says: a model of one account, or a rule like "claude/opus/latest/high" for whichever has it. */
data class LaneWords(val title: String, val detail: String, val provider: String?)

/** What is put in a list's place. */
data class LaneEdit(val models: List<String>? = null, val options: ModelOptions? = null)

object HomeLanes {
    var lanes by mutableStateOf<List<Lane>>(emptyList())
        private set
    var models by mutableStateOf<List<LaneModel>>(emptyList())
        private set
    /** How many lists Omni suggests differently now; null when none. */
    var newer by mutableStateOf<Int?>(null)
        private set
    var orders by mutableStateOf<Map<String, List<Stop>>>(emptyMap())
        private set
    var problem by mutableStateOf<String?>(null)
        private set
    var reset by mutableStateOf<LaneReset?>(null)

    private var line: Job? = null
    private val edits = HashMap<String, Int>()
    private val revisions = HashMap<String, JsonElement>()
    private var whose: String? = null
    private const val URL = "/api/home/routing"

    fun lane(id: String): Lane? = lanes.firstOrNull { it.id == id }
    fun model(a: String): LaneModel? = models.firstOrNull { it.address == a }
    fun words(a: String): LaneWords = wordsOf(a, model(a))

    fun wordsOf(a: String, m: LaneModel?): LaneWords {
        if (m != null) return LaneWords(m.title, if (m.providerName == m.accountName) m.accountName else "${m.providerName} · ${m.accountName}", m.provider)
        val parts = a.split('/').filter { it.isNotEmpty() }.toMutableList()
        var o = ModelOptions()
        if (parts.lastOrNull() in listOf("fast", "off")) o = o.copy(fastMode = parts.removeAt(parts.lastIndex) == "fast")
        if (parts.size > 3 && (parts.last() == "default" || parts.last() in Thinking.LEVELS)) parts.removeAt(parts.lastIndex).let { if (it != "default") o = o.copy(effort = it) }
        val newest = parts.getOrNull(2) == "latest"
        val title = parts.filterIndexed { i, p -> !(i == 2 && p == "latest") && p != "*" }.joinToString(" ") { if (it in listOf("gpt", "glm")) it.uppercase() else it.replaceFirstChar { c -> c.uppercase() } }
        return LaneWords(title, listOf(if (newest) "Newest, on any account" else "On any account", Thinking.summary(o)).filter { it.isNotEmpty() }.joinToString(" · "), mapOf("claude" to "claude", "gpt" to "codex", "gemini" to "agy")[parts.firstOrNull()])
    }

    private fun took(j: JsonObject) {
        val got = j.decode<Lanes>()
        lanes = got.categories
        got.models?.let { models = it }
        when (val n = j["newer"]) { is JsonObject -> newer = n.long("changes")?.toInt() ?: 0; null -> {}; else -> newer = null }
        lanes.forEach { revisions[it.id] = it.revision }
    }

    suspend fun read() {
        val me = Beetle.repo.me.value?.account?.id
        if (whose != me) { lanes = emptyList(); models = emptyList(); orders = emptyMap(); newer = null; whose = me }
        line?.join()
        try { took(Beetle.api.get(URL).jsonObject); problem = null; readOrders() } catch (e: ApiError) { if (lanes.isEmpty()) problem = e.saying }
    }

    private fun readOrders() {
        Beetle.scope.launch {
            val got = runCatching { Beetle.api.get("/api/home/models").decode<HomeModels>() }.getOrNull() ?: return@launch
            // With accounts but no order for any of them, Omni didn't say in time: nothing is claimed then.
            orders = if (models.isEmpty() || got.categories.any { it.order.isNotEmpty() }) got.categories.associate { it.id to it.order } else emptyMap()
            Beetle.kept.write("home-models", HomeModels.serializer(), got)
        }
    }

    /** Shown at once and saved in turn, each on what the one before it left. */
    fun save(change: Map<String, LaneEdit>, said: String? = null, undo: Boolean = true) {
        val before = HashMap<String, LaneEdit>()
        val mine = HashMap<String, Int>()
        lanes = lanes.map { l ->
            val c = change[l.id] ?: return@map l
            before[l.id] = LaneEdit(l.models, l.options)
            mine[l.id] = ((edits[l.id] ?: 0) + 1).also { edits[l.id] = it }
            l.copy(models = c.models ?: l.models, options = c.options ?: l.options)
        }
        val sent = lanes.filter { it.id in change }
        if (said != null) { if (undo) Told.say(said, "Undo") { save(before, "Put back.", undo = false) } else Told.say(said) }
        val last = line
        line = Beetle.scope.launch {
            last?.join()
            try {
                val lists = sent.associate { l -> l.id to json("models" to l.models, "options" to l.options.wire(), "revision" to revisions[l.id], "automatic" to (l.family && l.models.isEmpty())) }
                for (l in Beetle.api.put(URL, json("lists" to lists)).decode<Lanes>().categories) {
                    revisions[l.id] = l.revision
                    if (edits[l.id] == mine[l.id]) lanes = lanes.map { if (it.id == l.id) l else it }
                }
                readOrders()
            } catch (e: ApiError) {
                Told.say(e.saying)
                runCatching { took(Beetle.api.get(URL).jsonObject) }
            }
        }
    }

    /** To another place of its own list, or of another; [at] counts the places of the list without it. */
    fun move(from: String, address: String, to: String, at: Int, copy: Boolean = false) {
        val a = lane(from) ?: return
        val b = lane(to) ?: return
        val title = words(address).title
        if (from == to) { val list = placed(a.models, address, at); if (list != a.models) save(mapOf(to to LaneEdit(list))); return }
        if (address in b.models) { Told.say("${b.label} already has $title."); return }
        // A kind of work with no model at all can't be done, so its last one stays there too.
        val last = !copy && a.models.size == 1 && !a.family
        val change = HashMap<String, LaneEdit>()
        change[to] = LaneEdit(placed(b.models, address, at))
        if (!copy && !last) change[from] = LaneEdit(a.models - address)
        save(change, when { last -> "$title is in ${b.label} too. ${a.label} needs at least one model, so it stayed there."; copy -> "$title is in ${b.label} too."; else -> "$title moved from ${a.label} to ${b.label}." })
    }

    fun remove(from: String, address: String) {
        val l = lane(from) ?: return
        if (l.models.size < 2 && !l.family) { Told.say("${l.label} needs at least one model. Add another first."); return }
        save(mapOf(from to LaneEdit(l.models - address)), "${words(address).title} was taken out of ${l.label}.")
    }

    fun add(to: String, address: String) {
        val l = lane(to) ?: return
        if (address !in l.models) save(mapOf(to to LaneEdit(l.models + address)), "${words(address).title} was added to ${l.label}, tried last.")
    }

    fun preview(to: String, only: String? = null) {
        Beetle.scope.launch {
            line?.join()
            try {
                val j = Beetle.api.post("$URL/reset/preview", json("to" to to)).jsonObject
                val changes = j["changes"]?.decode<List<LaneChange>>().orEmpty().filter { only == null || it.id == only }
                if (changes.isEmpty()) { Told.say(if (to == "latest") "You already have the latest lists." else "Nothing to reset. Every list is Omni’s own."); if (to == "latest") read() }
                else reset = LaneReset(to, changes, j["stamp"] ?: JsonPrimitive(""), j.bool("newer"), only)
            } catch (e: ApiError) { Told.say(if (e.status == 404) "This Beetle can’t reset lists yet." else e.saying) }
        }
    }

    suspend fun apply(r: LaneReset, ids: Set<String>) {
        try {
            took(Beetle.api.post("$URL/reset", json("to" to r.to, "only" to ids.toList(), "stamp" to r.stamp)).jsonObject)
            reset = null
            val back = r.changes.filter { c -> c.id in ids && lane(c.id)?.let { c.now.models.isNotEmpty() || it.family } == true }.associate { it.id to LaneEdit(it.now.models, it.now.options) }
            val said = if (r.latest) "You have the latest lists." else if (ids.size == 1) "The list is back to the default." else "${ids.size} lists are back to the default."
            if (back.isEmpty()) Told.say(said) else Told.say(said, "Undo") { save(back, "Put back.", undo = false) }
            readOrders()
        } catch (e: ApiError) { reset = null; Told.say(e.saying); if (e.code == "routing_changed") read() }
    }

    /** Every model a list has not got, by the account it is of, then the rules like "whichever has the newest Opus". */
    fun addable(to: String, find: String): List<Pair<String, List<String>>> = addableTo(lane(to)?.models.orEmpty(), models, lanes.flatMap { it.models }, find)

    fun addableTo(has: List<String>, models: List<LaneModel>, inLists: List<String>, find: String): List<Pair<String, List<String>>> {
        val q = find.trim().lowercase()
        fun fits(w: LaneWords) = q.isEmpty() || q in "${w.title} ${w.detail}".lowercase()
        val out = LinkedHashMap<String, MutableList<String>>()
        for (m in models) if (m.address !in has && fits(wordsOf(m.address, m)))
            out.getOrPut(if (m.providerName == m.accountName) m.accountName else "${m.providerName} · ${m.accountName}") { ArrayList() } += m.address
        val known = models.mapTo(HashSet()) { it.address }
        val rules = inLists.distinct().filter { it !in known && it !in has && fits(wordsOf(it, null)) }
        return out.toList() + if (rules.isEmpty()) emptyList() else listOf("Whichever account has it" to rules)
    }

    /** [list] with [address] at place [at], counted without it. */
    fun placed(list: List<String>, address: String, at: Int): List<String> = (list - address).toMutableList().apply { add(at.coerceIn(0, size), address) }

    /** Who would do it right now. */
    fun now(order: List<Stop>): String {
        val up = order.firstOrNull { it.healthy }
        return if (up != null) "Now: " + listOfNotNull(up.label.ifBlank { null }, up.accountName?.ifBlank { null }).joinToString(" · ") else if (order.isEmpty()) "Nothing connected can do this" else "All used up right now"
    }
}
