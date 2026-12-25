package com.teamofsilicons.beetle.custom

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.teamofsilicons.beetle.data.arr
import com.teamofsilicons.beetle.data.bool
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.long
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonObject
import java.util.UUID

// What a silicon adds to a chat: buttons, panels and colours, written once as JSON and drawn here with
// Beetle's own controls (docs/standard-interface.md). None of it is code, and Beetle has checked it.
// This file reads it and keeps its values; CustomViews.kt draws it.

/** A button in the chat. It opens a panel, sends words as the carbon's own, or tells the silicon: one of them. */
data class ChatAction(
    val id: String, val label: String, val icon: String?, val place: String, val color: String?, val by: String?,
    val opens: String?, val sends: String?,
)

/** A sheet over the chat, or a strip under its header (`banner`). [lone]: a desktop's column that no button opens. */
data class ChatPanel(val id: String, val title: String, val icon: String?, val place: String, val by: String?, val layout: Bit?, val lone: Boolean = false)

/** One part of a layout, with the parts in it. What it lacks has the app's own default; what the app doesn't know is left out. */
class Bit(private val o: JsonObject) {
    val type: String = o.str("type").orEmpty()
    val id: String get() = o.str("id").orEmpty()
    val key: String? get() = o.str("key")
    val children: List<Bit> = o.arr("children")?.mapNotNull { (it as? JsonObject)?.let(::Bit) }.orEmpty()
    fun str(name: String): String? = o.str(name)?.takeIf { it.isNotEmpty() }
    fun flag(name: String): Boolean = o.bool(name)
    fun has(name: String): Boolean = o[name].let { it != null && it !is JsonNull }
    fun num(name: String): Float? = (o[name] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull?.toFloat()
    fun words(name: String): List<String> = o.arr(name)?.map { (it as? JsonPrimitive)?.contentOrNull.orEmpty() }.orEmpty()
    fun numbers(name: String): List<Float> = o.arr(name).asNumbers().orEmpty()
    fun list(name: String): List<JsonObject> = o.arr(name)?.mapNotNull { it as? JsonObject }.orEmpty()
    override fun equals(other: Any?) = other is Bit && other.o == o
    override fun hashCode() = o.hashCode()
}

/** The whole description, as the chat uses it. Empty: the chat is drawn as usual. */
data class Standard(
    val version: Long = 0, val group: Boolean = false, val theme: Map<String, String> = emptyMap(), val hidden: Set<String> = emptySet(),
    val actions: List<ChatAction> = emptyList(), val panels: List<ChatPanel> = emptyList(),
) {
    fun panel(id: String): ChatPanel? = panels.firstOrNull { it.id == id }
    fun at(place: String): List<ChatAction> = actions.filter { it.place == place }
    val banners: List<ChatPanel> get() = panels.filter { it.place == "banner" }
}

/** Reads what `GET …/custom?on=mobile` answers. Whatever it can't make sense of is left out, and the rest still shows. */
fun standardOf(said: JsonObject): Standard {
    val s = said.obj("standard") ?: return Standard(version = said.long("version") ?: 0)
    val panels = s.arr("panels")?.mapNotNull { e ->
        val o = e as? JsonObject ?: return@mapNotNull null
        val id = o.str("id") ?: return@mapNotNull null
        val place = o.str("place") ?: "sheet"
        if (place !in setOf("sheet", "sidebar", "banner")) return@mapNotNull null
        ChatPanel(id, o.str("title") ?: "", o.str("icon"), place, o.str("by"), o.obj("layout")?.let(::Bit))
    }.orEmpty()
    val actions = s.arr("actions")?.mapNotNull { e ->
        val o = e as? JsonObject ?: return@mapNotNull null
        val id = o.str("id") ?: return@mapNotNull null
        val label = o.str("label")?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
        val place = o.str("place") ?: "header"
        val opens = o.str("opens")
        if (place !in setOf("header", "composer", "message") || (opens != null && panels.none { it.id == opens })) return@mapNotNull null
        ChatAction(id, label, o.str("icon"), place, o.str("color"), o.str("by"), opens, o.str("sends"))
    }.orEmpty()
    return Standard(
        version = said.long("version") ?: 0, group = said.str("scope") == "group",
        theme = s.obj("theme")?.mapNotNull { (k, v) -> (v as? JsonPrimitive)?.contentOrNull?.let { k to it } }?.toMap().orEmpty(),
        hidden = s.arr("hidden")?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }?.toSet().orEmpty(),
        actions = actions,
        // A computer shows a sidebar all the time. Here it is a sheet, and one that no button opens gets its own.
        panels = panels.map { p -> p.copy(lone = p.place == "sidebar" && actions.none { it.opens == p.id }) },
    )
}

private fun JsonArray?.asNumbers(): List<Float>? =
    this?.map { (it as? JsonPrimitive)?.takeIf { p -> !p.isString }?.doubleOrNull?.toFloat() ?: return null }

/** One row of a list people share. */
data class Listed(val id: String, val text: String, val detail: String = "", val checked: Boolean = false, val by: String? = null) {
    fun wire(check: Boolean): JsonObject = json("id" to id, "text" to text, "detail" to detail.ifEmpty { null }, "checked" to if (check) checked else null, "by" to by)
}

/** The rows a list's value holds; anything else in it is left out. One with no id goes by its place. */
fun rowsOf(v: JsonElement?): List<Listed> = (v as? JsonArray)?.mapIndexedNotNull { i, e ->
    when (e) {
        is JsonObject -> e.str("text")?.takeIf { it.isNotBlank() }?.let { Listed(e.str("id") ?: "$i", it, e.str("detail").orEmpty(), e.bool("checked"), e.str("by")) }
        is JsonPrimitive -> e.contentOrNull?.takeIf { it.isNotBlank() }?.let { Listed("$i", it) }
        else -> null
    }
}.orEmpty()

/**
 * What a silicon made of one chat, and the values in it. [base] is the chat's address, and [nameOf]
 * what the carbon calls someone. A value they change shows at once and is put back, with a word why,
 * when Beetle could not keep it.
 */
class ChatCustom(private val base: String, private val api: Api, private val scope: CoroutineScope, private val nameOf: (String) -> String, private val say: (String) -> Unit) {
    var now by mutableStateOf(Standard())
        private set
    private val storage = mutableStateMapOf<String, JsonElement>()
    /** The newest word heard about each key, and about all of them: an older one is not news. */
    private val marks = HashMap<String, Long>()
    private var floor = 0L

    /** Draws what was kept from last time, until Beetle has answered. */
    fun show(said: JsonObject) = take(said)

    /** Reads it again. Answers what was said, to keep; null when there is nothing (a Beetle from before this, or no line). */
    suspend fun read(): JsonObject? = try {
        (api.get("$base/custom?on=mobile") as? JsonObject)?.also(::take)
    } catch (_: ApiError) {
        null
    }

    private fun take(said: JsonObject) {
        val next = standardOf(said)
        if (next != now) now = next
        val mark = said.long("readAt") ?: 0
        if (mark < floor) return
        floor = mark
        val values = said.obj("storage") ?: JsonObject(emptyMap())
        storage.keys.filter { it !in values && (marks[it] ?: 0) <= mark }.forEach(storage::remove)
        values.forEach { (k, v) -> if ((marks[k] ?: 0) <= mark) storage[k] = v }
    }

    /** `storage`, on the chat's stream. */
    fun onStorage(ev: JsonObject) {
        val key = ev.str("key") ?: return
        heard(key, ev["value"], ev.long("mark") ?: Long.MAX_VALUE)
    }

    private fun heard(key: String, value: JsonElement?, mark: Long) {
        if (mark < maxOf(marks[key] ?: 0, floor)) return
        if (mark != Long.MAX_VALUE) marks[key] = mark
        set(key, value)
    }

    private fun set(key: String, value: JsonElement?) { if (value == null || value is JsonNull) storage.remove(key) else storage[key] = value }

    // ---------- values: what is stored when it is of the right kind, else what the description says ----------

    private fun plain(key: String?): JsonPrimitive? = key?.let { storage[it] } as? JsonPrimitive
    fun words(b: Bit, otherwise: String): String = plain(b.key)?.takeIf { it.isString || it.doubleOrNull != null }?.contentOrNull ?: otherwise
    fun on(b: Bit): Boolean = plain(b.key)?.takeIf { !it.isString }?.booleanOrNull ?: b.flag("checked")
    fun part(b: Bit): Float = (plain(b.key)?.takeIf { !it.isString }?.doubleOrNull?.toFloat() ?: b.num("value") ?: 0f).coerceIn(0f, 1f)
    fun values(b: Bit): List<Float> = (b.key?.let { storage[it] } as? JsonArray).asNumbers()?.takeIf { it.isNotEmpty() }?.take(60) ?: b.numbers("values")
    fun picked(b: Bit): String? = plain(b.key)?.contentOrNull?.takeIf { v -> b.list("options").any { it.str("value") == v } } ?: b.str("value")
    fun rows(b: Bit): List<Listed> = rowsOf(b.key?.let { storage[it] })

    // ---------- what a person does ----------

    /** A value changed: shown now, kept by Beetle a moment later. [done] hears whether it was. */
    fun put(panel: String, b: Bit, value: JsonElement?, vararg body: Pair<String, Any?>, done: (JsonObject?) -> Unit = {}) {
        val key = b.key
        val was = key?.let { storage[it] }
        if (key != null) set(key, value)
        scope.launch {
            try {
                val r = tap(json("panel" to panel, "part" to b.id, *body))
                // Words handed over by a field's own button are gone from it: so it is said where they went.
                val handed = body.any { it.first == "submit" } && r.bool("told")
                (note(r) ?: if (handed) "Sent to ${who(r)}" else null)?.let(say)
                done(r)
            } catch (e: ApiError) {
                if (key != null) set(key, was)
                failed(e)
                done(null)
            }
        }
    }

    /** The silicon hears of a press; nothing appears in the chat. [done]: whether it was sent. */
    fun press(vararg body: Pair<String, Any?>, done: (Boolean) -> Unit = {}) {
        scope.launch {
            try {
                val r = tap(json(*body))
                say(note(r) ?: "Sent to ${who(r)}")
                done(true)
            } catch (e: ApiError) {
                failed(e)
                done(false)
            }
        }
    }

    fun who(r: JsonObject): String = r.str("by")?.let(nameOf) ?: "the silicon"

    private fun note(r: JsonObject): String? = noteOf(r, who(r))

    private suspend fun failed(e: ApiError) {
        say(e.saying)
        if (e.status == 409) read()                              // the part is gone: what there is now
    }

    /** The same id each try, so a lost answer never does it twice. */
    private suspend fun tap(body: JsonObject): JsonObject {
        val whole = JsonObject(mapOf("id" to JsonPrimitive(UUID.randomUUID().toString()), "version" to JsonPrimitive(now.version)) + body)
        var wait = 700L
        while (true) {
            try {
                val r = api.post("$base/custom/tap", whole).jsonObject
                val marks = r.obj("marks")
                r.obj("storage")?.forEach { (k, v) -> heard(k, v, marks?.long(k) ?: Long.MAX_VALUE) }
                return r
            } catch (e: ApiError) {
                if (!e.offline || wait > 6_000) throw e
                delay(wait)
                wait *= 3
            }
        }
    }
}

/** What there is to say of a tap's answer that was not simply "told": why it was not, or that [who] hears it once it is up. */
internal fun noteOf(r: JsonObject, who: String): String? = r.str("why")?.takeIf { it.isNotBlank() }
    ?: if (r.bool("later")) "${who.replaceFirstChar { it.uppercase() }} is starting. It will hear this." else null

/** What is left until a moment, as a countdown says it: "2d 4h", "3h 12m", "4:07", "9s" (web/tab/standard.js). */
fun leftWords(seconds: Long): String {
    val s = maxOf(0, seconds)
    val d = s / 86_400
    val h = s % 86_400 / 3_600
    val m = s % 3_600 / 60
    return if (d > 0) "${d}d ${h}h" else if (h > 0) "${h}h ${m}m" else if (m > 0) "$m:${"%02d".format(s % 60)}" else "${s}s"
}
