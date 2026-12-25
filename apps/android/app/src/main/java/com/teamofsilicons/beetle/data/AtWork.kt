package com.teamofsilicons.beetle.data

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

/** What a silicon is at, in one of a few fixed phrases ("Reading a file"), never for whom. [since]: when it began to work. */
@Serializable
data class Doing(val say: String = "", val since: String? = null)

/**
 * Which silicons are at work now, by handle, whoever it is for (the parity contract, section 20). Apart from
 * the list of chats: it changes every second, and only the dots that show it are drawn again. A feed that
 * opens says the whole of it; one that ends leaves what it said last. An older Beetle says nothing of it.
 */
class AtWork {
    private val _all = MutableStateFlow<Map<String, Doing>>(emptyMap())
    val all: StateFlow<Map<String, Doing>> = _all.asStateFlow()

    /** An event of the feed, or of [handle]'s own stream. */
    fun on(ev: JsonObject, handle: String? = ev.str("handle")) {
        when (ev.type) {
            "doings" -> ev.obj("doings")?.let { all -> _all.value = all.mapNotNull { (h, d) -> read(d as? JsonObject)?.let { h to it } }.toMap() }
            "doing" -> note(handle, read(ev.obj("doing")))
            "status" -> ev.obj("status")?.let { if ("doing" in it) note(handle, read(it.obj("doing"))) }
        }
    }

    fun forget() { _all.value = emptyMap() }

    private fun note(handle: String?, doing: Doing?) {
        if (handle != null) _all.update { if (doing == null) it - handle else it + (handle to doing) }
    }

    private fun read(d: JsonObject?): Doing? =
        d?.let { runCatching { it.decode<Doing>() }.getOrNull() }?.let { it.copy(say = it.say.trim().take(40)) }?.takeIf { it.say.isNotEmpty() }
}

/** What counts of it: only a silicon that runs is at work. */
fun Doing?.whileIn(state: String?): Doing? = takeIf { state == "running" }
