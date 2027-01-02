package com.teamofsilicons.beetle.data

import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.own
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.open.OpenLinks
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import com.teamofsilicons.beetle.org.Named
import kotlinx.serialization.SerialName

// A silicon asks for a new silicon (server/silicon-requests.js): what waits for this carbon's yes or no, and
// what came of it. Nothing is made without the yes. A Beetle from before this has none. ui/SiliconAsks.kt draws it.

/** One that was asked for, as the list and the card show it. Beetle words its [title] and what it [says]. */
@Serializable
data class SiliconAsk(
    val id: String = "", val at: String? = null, val state: String = "", val title: String = "", val says: String = "",
    /** Which version of it this is: the yes says which one they saw. */
    val rev: Int = 0,
    /** Said yes to, and it did not start. */
    val stopped: Boolean = false,
    /** It has a card in the chat with the silicon that asked. */
    val card: Boolean = false,
    /** That silicon can't ask this carbon any more. */
    val blocked: Boolean = false,
    /** Who asks. */
    val silicon: Who = Who(),
    val wish: Wish = Wish(),
    val made: Made? = null,
    /** In an organization: its id, whether it is this person's own wish, whether they may answer, and what was said by whom. */
    val org: String? = null, val mine: Boolean = false, @SerialName("may_answer") val mayAnswer: Boolean = true, val answeredBy: Named? = null, val reason: String? = null,
) {
    @Serializable
    data class Wish(val id: String = "", val name: String = "", val about: String = "", val why: String = "", val seed: String? = null, val pfp: String? = null) {
        val who: Who get() = Who(id = id, name = name, pfp = pfp, kind = "silicon", seed = seed)
    }

    /** What came of it, and its handle here. */
    @Serializable
    data class Made(val handle: String = "", val id: String = "", val name: String = "", val uuid: String? = null, val pfp: String? = null, val seed: String? = null) {
        val who: Who get() = Who(id = id, name = name, pfp = pfp, kind = "silicon", uuid = uuid, seed = seed)
    }

    val waits: Boolean get() = state == "waiting"
    val making: Boolean get() = state == "making" && !stopped
    /** Said yes to, and there is nothing more to wait for. */
    val over: Boolean get() = state == "made" || stopped
    val who: Who get() = made?.who ?: wish.who

    companion object {
        /** The request a link of this Beetle's leads to (https://…/#/requests/<id>): a notification has one. */
        fun linked(link: String, base: String): String? =
            if (OpenLinks.sameOrigin(link, base)) Regex("#/requests/([\\w-]+)$").find(link)?.groupValues?.get(1) else null
    }
}

@Serializable
data class SiliconAsked(val items: List<SiliconAsk> = emptyList(), val blocked: List<Who> = emptyList()) {
    /** Those that wait for this person. */
    val waiting: List<SiliconAsk> get() = items.filter { it.waits && it.mayAnswer }
    /** The cards on top of the chat with [id]. */
    fun cards(id: String): List<SiliconAsk> = items.filter { it.card && it.silicon.id == id }.take(3)
}

/** Everything the new one would be, in parts to read; and the create form, filled in with it, until it is answered. */
@Serializable
data class SiliconAskWhole(val parts: List<Part> = emptyList(), val note: String = "", val form: JsonObject? = null) {
    @Serializable
    data class Part(val id: String = "", val title: String = "", val note: String = "", val items: List<Item> = emptyList())
    @Serializable
    data class Item(val title: String = "", val note: String = "", val text: String = "")
}

object SiliconAsks {
    private val _now by own { MutableStateFlow(SiliconAsked()) }
    val now: StateFlow<SiliconAsked> get() = _now

    fun load() {
        Beetle.scope.launch {
            val who = Beetle.store.current ?: return@launch
            val j = runCatching { Beetle.api.get("/api/silicon-requests") }.getOrNull() ?: return@launch
            if (who == Beetle.store.current) took(j)
        }
    }

    /** What Beetle answered, when it is the list. */
    fun took(j: JsonElement?) {
        if ((j as? JsonObject)?.get("items") !is JsonArray) return
        runCatching { j.decode<SiliconAsked>() }.getOrNull()?.let { _now.value = it }
    }

    fun forget() { _now.value = SiliconAsked() }

    // ---------- the answers ----------

    private fun at(a: SiliconAsk) = "/api/silicon-requests/${Api.enc(a.id)}"

    /** One of them, whole. */
    suspend fun whole(id: String): Pair<SiliconAsk, SiliconAskWhole> = Beetle.api.get("/api/silicon-requests/${Api.enc(id)}").let { it.decode<SiliconAsk>() to it.decode<SiliconAskWhole>() }
    /** Yes: it is made as it was asked for. */
    suspend fun create(a: SiliconAsk): JsonObject = Beetle.api.post("${at(a)}/create", json("rev" to a.rev, "timezone" to java.util.TimeZone.getDefault().id)).jsonObject
    suspend fun decline(a: SiliconAsk, reason: String, block: Boolean) = took(Beetle.api.post("${at(a)}/decline", json("reason" to reason.trim(), "block" to block)))
    suspend fun allow(who: Who) = took(Beetle.api.delete("/api/silicon-requests/blocked/${Api.enc(who.id)}"))
    /** The card of one that is answered is put away. */
    suspend fun close(a: SiliconAsk) { Beetle.api.post("${at(a)}/close", json()); load() }
}
