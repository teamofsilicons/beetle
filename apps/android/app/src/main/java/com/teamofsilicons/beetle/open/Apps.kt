package com.teamofsilicons.beetle.open

import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.SignInFlow
import com.teamofsilicons.beetle.ui.Told
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.Serializable
import java.net.URI

/** What this sign-in may use of one of the carbon's other apps (`GET /api/access`, server/access.js). */
@Serializable
data class AppState(val state: String = "allowed", val name: String = "")

@Serializable
data class AppStates(val apps: Map<String, AppState> = emptyMap())

/**
 * Briefcase, Write, Calc, DM and Ring, for this sign-in. An app the carbon said no to is not
 * offered here at all, and its links open its own website; one Beetle never asked for is one sign-in
 * away. A Beetle that does not say means what it always did: they are all there.
 */
object Apps {
    const val NOT_ASKED = "not_asked"
    const val DENIED = "denied"
    /** The apps whose things open in Beetle's own viewer. */
    val VIEWED = setOf("briefcase", "write", "calc")

    private val _all by lazy { MutableStateFlow(kept()) }
    val all: StateFlow<AppStates> by lazy { _all.asStateFlow() }

    private fun kept() = if (Beetle.repo.signedIn) Beetle.kept.read("access", AppStates.serializer()) ?: AppStates() else AppStates()

    fun of(app: String): String = _all.value.of(app)
    /** Whether anything of [app] is shown in Beetle. */
    fun offered(app: String): Boolean = of(app) != DENIED

    suspend fun read() {
        try {
            val got = Beetle.api.get("/api/access").decode<AppStates>()
            _all.value = got
            Beetle.kept.write("access", AppStates.serializer(), got)
        } catch (e: ApiError) {
            if (e.status == 404) _all.value = AppStates()
        }
    }

    fun forget() { _all.value = AppStates() }

    /** The app a link belongs to, when it is one of these. */
    fun appOf(link: String): String? {
        val host = runCatching { URI(link.trim()).host }.getOrNull()?.lowercase() ?: return null
        val site = host.removeSuffix(".teamofsilicons.com").takeIf { it != host } ?: return null
        return site.removePrefix("backend.").removePrefix("api.").takeIf { it in setOf("briefcase", "write", "calc", "dm", "ring") }
    }

    /** Whether [link] is to be left to its own website: the carbon said no to its app. */
    fun leaves(link: String): Boolean = appOf(link)?.let { !offered(it) } == true
}

internal fun AppStates.of(app: String): String = apps[app]?.state ?: "allowed"

/** When all that is wrong is that the sign-in is older than the app it needs: says so, with the one press that mends it. */
fun Told.oldSignIn(e: ApiError): Boolean {
    if (e.details?.let { it["state"]?.toString()?.trim('"') } != Apps.NOT_ASKED) return false
    say(e.message.orEmpty(), "Sign in again") { SignInFlow.start(Beetle.app) }
    return true
}
