package com.teamofsilicons.beetle.data

import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.Told
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch
import kotlinx.serialization.json.jsonObject

/**
 * Who people are to the carbon: everyone they may mention (their contacts and their chat list), and
 * saving someone as a contact. Contacts are Silicon DM's, the same in every client (web/people.js).
 */
object People {
    private const val FRESH = 60_000L
    private var whose: String? = null
    private var at = 0L
    private var reading: CompletableDeferred<List<Who>>? = null
    /** Everyone, as last read: a mention is found among them without waiting. */
    @Volatile var everyone: List<Who> = emptyList()
        private set

    /** Everyone the carbon may mention, read once a minute at most. What was last read when Beetle can't be asked. */
    suspend fun read(): List<Who> {
        val me = Beetle.repo.me.value?.account?.id
        if (whose != me) { whose = me; everyone = emptyList(); at = 0; reading = null }
        reading?.let { return it.await() }
        if (System.currentTimeMillis() - at < FRESH) return everyone
        val wait = CompletableDeferred<List<Who>>().also { reading = it }
        try {
            val got = Beetle.api.get("/api/people/mentions?q=").decode<PeopleFound>().items
            if (whose == me) { everyone = got; at = System.currentTimeMillis() }
        } catch (e: ApiError) {
            // From before Beetle could say: who the search by name finds is all there is.
            if (e.status == 404) at = System.currentTimeMillis()
        } finally {
            if (reading === wait) reading = null
            wait.complete(everyone)
        }
        return everyone
    }

    fun changed() { at = 0 }

    /** The sign-in is gone: who its carbon knows goes with it. */
    fun clear() { whose = null; everyone = emptyList(); at = 0; reading = null }

    /** "Add Ana to your contacts?", with one press that does it. */
    fun offer(who: Who?) {
        if (who == null || who.id.isBlank() || !Beetle.repo.features.value.contacts) return
        Told.say("Add ${who.label} to your contacts?", "Add") { add(who) }
    }

    fun add(who: Who) {
        Beetle.scope.launch {
            try {
                val saved = save(who.id, who.name.ifBlank { null })
                Told.say("${saved?.label ?: who.label} is in your contacts.")
            } catch (e: ApiError) {
                Told.say(e.saying, "Try again") { add(who) }
            }
        }
    }

    /** Saves someone, or calls a saved one something else. */
    suspend fun save(id: String, name: String?): Who? {
        val got = Beetle.api.post("/api/contacts", json("id" to id, "name" to name)).jsonObject.obj("contact")
        changed()
        Beetle.scope.launch { Beetle.repo.loadRail() }                 // they are called what the carbon saved them as, everywhere
        return got?.let { runCatching { it.decode<Who>() }.getOrNull() }
    }

    suspend fun forget(id: String) {
        Beetle.api.delete("/api/contacts/${Api.enc(id)}")
        changed()
        Beetle.scope.launch { Beetle.repo.loadRail() }
    }

    /** What the carbon calls them, or null: not a contact. Throws when Beetle can't be asked. */
    suspend fun contact(id: String): Who? =
        Beetle.api.get("/api/contacts").decode<PeopleFound>().items.firstOrNull { it.id == id }
}

/** A stranger let in, or not: shown at once, and put back with a word why when Beetle could not. */
fun answerRequest(asked: Invitation, yes: Boolean) {
    Beetle.scope.launch {
        try { People.offer(Beetle.repo.answerRequest(asked, yes)) } catch (e: ApiError) { Told.say(e.saying, "Try again") { answerRequest(asked, yes) } }
    }
}

/**
 * Who [words] after an "@" may mean, best first: a name or an id that begins with them, then a word
 * of the name, then anywhere in either (server/finding.js). [all] keeps its own order otherwise.
 */
internal fun matching(words: String, all: Collection<Who>): List<Who> {
    val w = words.trim().lowercase().removePrefix("@")
    if (w.isEmpty()) return all.toList()
    fun rank(p: Who): Int {
        val name = p.label.lowercase()
        val handle = p.id.lowercase().substringAfter(':')
        return when {
            name.startsWith(w) || handle.startsWith(w) || p.id.lowercase().startsWith(w) -> 0
            name.split(Regex("[\\s._-]+")).any { it.startsWith(w) } -> 1
            name.contains(w) || handle.contains(w) -> 2
            else -> 3
        }
    }
    return all.map { it to rank(it) }.filter { it.second < 3 }.sortedBy { it.second }.map { it.first }
}
