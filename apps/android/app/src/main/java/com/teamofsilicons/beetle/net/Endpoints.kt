package com.teamofsilicons.beetle.net

import android.content.Context
import android.content.RestrictionsManager
import com.teamofsilicons.beetle.BuildConfig
import java.net.URI

/**
 * Every address on the web this app knows. No other file spells one out.
 *
 * Each can be another one without a new build. What wins, in this order: `SILICON_BEETLE_BACKEND_URL` in the app's
 * environment, the saved setting `beetle-backend-url` (what an organisation sets for its phones,
 * res/xml/app_restrictions.xml), and what is written here. An app is not started from a command line, so there is no
 * flag; a debug build is given its Beetle as it is built (-Pbeetle.backend). Only https, or in a debug build a Beetle
 * on this computer; anything else counts as not said.
 */
object Endpoints {
    private const val COMPANY = "teamofsilicons.com"

    /** Beetle's server: all the app asks for, with the sign-in. */
    val backend: String get() = at("beetle-backend-url") ?: usual
    /** Beetle's pages: what a person opens in a browser, and the viewer and the Home the app shows inside itself. */
    val page: String get() = at("beetle-url") ?: pagesOf(backend)
    /** Draws the picture of whoever has set none. */
    val iris: String get() = at("iris-url") ?: "https://iris.$COMPANY"

    const val LIVE = "https://backend.beetle.$COMPANY"
    private val usual = BuildConfig.DEV_BACKEND.takeIf { it.isNotEmpty() }?.let(::checked) ?: LIVE
    /**
     * Beetle's one address before its server had its own. Nothing is asked of it: what was kept on this phone then,
     * the sign-in and unsent words, has it in its name (data/Store.kt).
     */
    const val BEFORE = "https://beetle.$COMPANY"

    /** "" with the usual Beetle; else the other one's name, which keeps its sign-in apart. */
    val realm: String get() = if (backend == usual) "" else "-" + backend.replace(Regex("[^A-Za-z0-9]"), "-")

    // ---------- the other apps' ----------

    private val SERVICES = listOf("briefcase", "write", "calc", "dm", "ring")

    /** Which of the Silicon services has this host, or null. */
    fun service(host: String): String? {
        val h = host.lowercase()
        if (briefcaseServer(h)) return "briefcase"
        return SERVICES.firstOrNull { h == hostOf(at("$it-url") ?: "https://$it.$COMPANY") }
    }

    /** Briefcase's server, whose links to public files are in messages; those from before it was `backend.` too. */
    fun briefcaseServer(host: String): Boolean = host.lowercase().let { it == hostOf(at("briefcase-backend-url") ?: "https://backend.briefcase.$COMPANY") || it == "api.briefcase.$COMPANY" }

    /** The names before the company's in one of its hosts, or null for anybody else's. */
    fun ours(host: String): List<String>? = host.lowercase().let { h -> if (h.endsWith(".$COMPANY")) h.removeSuffix(".$COMPANY").split('.') else null }

    // ---------- what is said ----------

    private var said: Map<String, String> = emptyMap()

    /** Before anything asks for an address (Beetle.init). Another one counts from the app's next start. */
    fun load(context: Context) {
        val kept = context.getSystemService(RestrictionsManager::class.java)?.applicationRestrictions
        say(kept?.keySet().orEmpty().mapNotNull { k -> kept?.getString(k)?.let { k to it } }.toMap())
    }

    internal fun say(kept: Map<String, String>, env: Map<String, String> = System.getenv()) {
        val told = env.filterKeys { it.startsWith("SILICON_") && it.endsWith("_URL") }.mapKeys { it.key.removePrefix("SILICON_").lowercase().replace('_', '-') }
        said = (kept.toList() + told.toList()).mapNotNull { (k, v) -> checked(v)?.let { k to it } }.toMap()
    }

    private fun at(name: String): String? = said[name]

    /** An address as it is kept: a scheme, a host and a port, and nothing after them. */
    internal fun checked(url: String): String? {
        val u = runCatching { URI(url.trim()) }.getOrNull() ?: return null
        val scheme = u.scheme?.lowercase() ?: return null
        val host = u.host?.lowercase()?.takeIf { it.isNotEmpty() } ?: return null
        if (u.rawUserInfo != null || u.rawQuery != null || u.rawFragment != null || u.rawPath.orEmpty() !in setOf("", "/")) return null
        if (scheme != "https" && !(scheme == "http" && here(host))) return null
        return "$scheme://$host" + if (u.port == -1) "" else ":${u.port}"
    }

    // The computer an emulator runs on is 10.0.2.2 to it.
    private fun here(host: String) = host == "localhost" || host == "127.0.0.1" || host == "10.0.2.2"

    /** A server is at "backend." before its pages' name; a Beetle on this computer has them on the port after its server's (tools/dev/run.mjs). */
    private fun pagesOf(server: String): String {
        val u = URI(server)
        return if (here(u.host) && u.port != -1) "${u.scheme}://${u.host}:${u.port + 1}" else server.replaceFirst("://backend.", "://")
    }

    private fun hostOf(url: String): String = URI(url).host.orEmpty().lowercase()
}
