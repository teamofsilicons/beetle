package com.teamofsilicons.beetle.home

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.HomeView
import com.teamofsilicons.beetle.data.Provider
import com.teamofsilicons.beetle.data.arr
import com.teamofsilicons.beetle.data.bool
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.long
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.net.ApiError
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject

// Signing an AI account in to the Home, without a screen: what Beetle asks for next, what is given back, and how it
// ends. It happens on the provider's own page; what the carbon brings back differs (a code to enter there, one to
// paste here, or a key). Beetle never sees a password. The same talk as web/home.js and the iPhone's ConnectSteps.
// It runs as long as the app does, not as long as a screen: the provider's page is in front of Beetle meanwhile.

/** One thing a form asks for. */
@Serializable
data class Asked(val name: String = "", val label: String = "", val placeholder: String? = null, val secret: Boolean = false, val required: Boolean = false)

/** What Beetle is asked, so the steps can be walked without one. */
interface ConnectTalk {
    suspend fun connect(body: JsonObject): JsonObject
    suspend fun auth(body: JsonObject): JsonObject
}

private object BeetleTalk : ConnectTalk {
    override suspend fun connect(body: JsonObject) = Beetle.api.post("/api/home/connect", body).jsonObject.obj("step") ?: JsonObject(emptyMap())
    override suspend fun auth(body: JsonObject) = Beetle.api.post("/api/home/auth", body).jsonObject
}

class ConnectSteps(val provider: Provider, account: String? = null, private val scope: CoroutineScope = Beetle.scope, private val talk: ConnectTalk = BeetleTalk, private val keep: (Left?) -> Unit = ::keepLeft) {
    /** The account it is for: one that is signed in again, else the one Beetle makes. */
    var account = account
        private set
    /** The way chosen, where a provider can be connected in several. */
    var way by mutableStateOf<ConnectWay?>(null)
        private set
    var step by mutableStateOf<JsonObject?>(null)
        private set
    /** Why it is over, in words. [again] is what there is to do. */
    var problem by mutableStateOf<String?>(null)
        private set
    /** What was given last was not taken: it can be given again. */
    var refused by mutableStateOf<String?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    var waiting by mutableStateOf(WAITS)
        private set
    /** The account that was connected: it is done. */
    var connected by mutableStateOf<String?>(null)
        private set
    var pasted by mutableStateOf("")
        private set
    val fields = mutableStateMapOf<String, String>()

    /** Hears that it ended, either way: nobody may be looking then. */
    var onOver: () -> Unit = {}
    private var over = false
    private var run: Job? = null
    private var asking = false
    private var misses = 0
    /** The app is behind another: a look that fails then says nothing about the sign-in. */
    private var away = false

    enum class Kind { Choose, Starting, Code, Paste, Form, Strange, Failed, Done }
    val kind: Kind get() = when {
        connected != null -> Kind.Done
        problem != null -> Kind.Failed
        way == null && step == null && provider.choices.isNotEmpty() -> Kind.Choose
        else -> when (step?.str("kind")) {
            null, "" -> Kind.Starting
            "device_code" -> Kind.Code
            "oauth" -> Kind.Paste
            "form" -> Kind.Form
            else -> Kind.Strange
        }
    }

    /** What Beetle calls a step this app doesn't know. */
    val strange: String get() = step?.str("title")?.ifBlank { null } ?: step?.str("kind").orEmpty()
    /** Whose page it is on, and what the carbon signs in with there. */
    val site: String get() = way?.site ?: provider.by?.ifBlank { null } ?: provider.name
    val yours: String get() = if (provider.id == "agy") "Google account" else "${way?.site ?: provider.name} account"
    /** Only a page that is really on the web is opened. */
    val url: String? get() = step?.str("url")?.takeIf { it.startsWith("https://") }
    val code: String get() = step?.str("userCode").orEmpty()
    /** What is pasted is a code the page shows. Otherwise it is the address of a page that doesn't load. */
    val codeOnly: Boolean get() = step?.bool("codeOnly") == true
    val asked: List<Asked> get() = step?.arr("fields")?.mapNotNull { f -> (f as? JsonObject)?.let { Asked(it.str("name").orEmpty(), it.str("label").orEmpty(), it.str("placeholder"), it.bool("secret"), it.bool("required")) } }.orEmpty()
    /** What one thing in the form is called: a key by the company it is from. */
    fun label(f: Asked): String = way?.takeIf { it.method == "api_key" && asked.size == 1 }?.label ?: f.label
    /** Everything that is needed has been given. */
    val ready: Boolean get() = if (kind == Kind.Form) asked.none { it.required && fields[it.name].isNullOrBlank() } else pasted.isNotBlank()

    fun paste(text: String) { pasted = text; refused = null }
    fun field(name: String, text: String) { fields[name] = text; refused = null }

    // ---------- the steps ----------

    fun choose(w: ConnectWay) { way = w; begin() }

    fun begin() {
        if (way == null && provider.choices.isNotEmpty()) return
        run?.cancel()
        run = scope.launch { start() }
    }

    /** After it failed: everything from the start, with the same account. */
    fun again() {
        problem = null; refused = null; step = null; pasted = ""; fields.clear()
        begin()
    }

    /** Left before it was done: Beetle gives the sign-in up, and the account it made for it. */
    fun leave() {
        run?.cancel()
        keep(null)
        val s = step
        if (over || s == null) return
        over = true
        scope.launch { runCatching { talk.auth(ask("cancel", s)) } }
    }

    fun submit() {
        val s = step
        if (busy || !ready || s == null) return
        busy = true
        refused = null
        val form = kind == Kind.Form
        scope.launch {
            try {
                val got = talk.auth(ask("submit", s, *if (form) arrayOf("fields" to fields.mapValues { it.value.trim() }) else arrayOf("code" to pasted.trim())))
                if (!took(got)) refused = if (form) "That wasn’t accepted. Check it and try again." else "$site didn’t take that code. It may be cut off or too old. Please copy all of it once more."
            } catch (e: ApiError) {
                if (e.code == "sign_in_over") fail(e.saying) else refused = e.saying
            } finally { busy = false }
        }
    }

    /** The app went behind another, or came back: then it looks at once, for most approve while it is away. */
    fun away(now: Boolean) {
        away = now
        if (!now && kind == Kind.Code) scope.launch { look() }
    }

    private suspend fun start() {
        over = false
        val mine = currentCoroutineContext()[Job]
        try {
            // Left while it was being started: the sign-in Beetle began is given up, not forgotten.
            val s = withContext(NonCancellable) {
                val got = talk.connect(json("plugin" to provider.plugin, "account" to account, "method" to way?.method, "slot" to way?.slot))
                if (mine?.isCancelled == true) { runCatching { talk.auth(ask("cancel", got)) }; null } else got
            } ?: return
            s.str("account")?.ifBlank { null }?.let { account = it }
            if (took(s)) return
            step = s
            if (s.str("kind") != "form") keep(Left(provider.id, account, s, way, System.currentTimeMillis()))
        } catch (e: ApiError) { fail(e.saying); return }
        watch()
    }

    private suspend fun watch() {
        misses = 0
        while (kind == Kind.Code && !over && scope.isActive) {
            delay(maxOf(1500L, step?.long("every") ?: 0))
            if (over) return
            look()
        }
    }

    private suspend fun look() {
        val s = step
        if (asking || over || s == null || kind != Kind.Code) return
        asking = true
        try {
            if (took(talk.auth(ask("poll", s)))) return
            misses = 0; waiting = WAITS
        } catch (e: ApiError) {
            if (over || away) return
            misses += 1
            if (misses >= 3 || e.status == 400) fail(e.saying) else waiting = "Connection interrupted. Retrying…"
        } finally { asking = false }
    }

    private fun took(r: JsonObject): Boolean {
        if (r.str("kind") != "done") return false
        if (r.str("status") == "authenticated") { over = true; keep(null); connected = r.str("account")?.ifBlank { null } ?: account ?: ""; onOver() }
        else fail(HomeWords.why(r.str("message"), r.str("status"), site))
        return true
    }

    private fun fail(words: String) { over = true; keep(null); problem = words; onOver() }

    private fun ask(action: String, s: JsonObject, vararg more: Pair<String, Any?>) = json("action" to action, "account" to s.str("account"), "step" to s["id"], *more)

    // ---------- kept while the app is closed ----------

    /** Goes on with one that was kept. */
    fun resume() {
        run?.cancel()
        run = scope.launch { look(); watch() }
    }

    /** A sign-in that was going on. Android may end the app while the provider's page is in front: the same code still counts when they are back. Never what was typed. */
    @Serializable
    data class Left(val provider: String, val account: String?, val step: JsonObject, val way: ConnectWay?, val at: Long)

    companion object {
        private const val WAITS = "Waiting for approval…"
        const val LASTS = 15 * 60_000L
        private const val KEPT = "connect-step"

        /** Kept with the rest of what Beetle said (data/Kept.kt), so it goes when they sign out. */
        private fun keepLeft(l: Left?) = Beetle.kept.write(KEPT, Left.serializer(), l)

        /** The sign-in that was going on when the app was ended, as it was. */
        fun left(home: HomeView?): ConnectSteps? = of(Beetle.kept.read(KEPT, Left.serializer()), home).also { if (it == null) keepLeft(null) }

        fun of(l: Left?, home: HomeView?, now: Long = System.currentTimeMillis(), scope: CoroutineScope = Beetle.scope, talk: ConnectTalk = BeetleTalk, keep: (Left?) -> Unit = ::keepLeft): ConnectSteps? {
            if (l == null || now - l.at >= LASTS) return null
            val p = home?.providers?.firstOrNull { it.id == l.provider } ?: return null
            return ConnectSteps(p, l.account, scope, talk, keep).apply { way = l.way; step = l.step }
        }
    }
}
