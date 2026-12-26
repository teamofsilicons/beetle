package com.teamofsilicons.beetle.open

import com.teamofsilicons.beetle.data.Attachment
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.RailItem
import com.teamofsilicons.beetle.data.arr
import com.teamofsilicons.beetle.data.bool
import com.teamofsilicons.beetle.data.long
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.net.Endpoints
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder

// Opening things inside Beetle (docs/open-natively.md, "For the phone apps"): what a link is, the
// address of the viewer page, and what that page tells the sheet that holds it. Nothing here
// touches Android, so it is tried by unit tests.

/** What Beetle says a link is (`GET /api/open/card?u=`): how to draw it, and what a tap does. */
@Serializable
data class OpenCard(
    val kind: String = "page",
    val what: String = "",
    /** viewer, window (both: the sheet), chat, call, web. */
    val how: String = "web",
    val web: String = "",
    val site: String = "",
    /** A Phosphor name. */
    val icon: String = "link",
    val title: String = "",
    val sub: String = "",
    /** A picture for it: a path on this Beetle. */
    val thumb: String? = null,
    /** A Silicon DM chat or person, or a Ring call. */
    val id: String? = null,
    /** A chat of this Beetle: `#/c/<id>` or `#/s/<handle>`. */
    val hash: String? = null,
    /** A file's size in bytes, when Beetle knows it. */
    val size: Long? = null,
    /** What the file is, for a card that is one. */
    val file: CardFile? = null,
    /** One GET of this path downloads the file (with the app's sign-in). */
    val download: String? = null,
    /** The first lines of a file made of text: a path on this Beetle (see [Peek]). */
    val peek: String? = null,
) {
    val inSheet: Boolean get() = how == "viewer" || how == "window"
    /** Worth a card of its own: the web app draws one for anything but a plain page. */
    val drawn: Boolean get() = how != "web" && title.isNotBlank()
}

/** A card's file: its kind in one word (`pdf`, `image`, `text`, …), that kind as a word to show, and the name to save it under. */
@Serializable
data class CardFile(val kind: String = "unknown", val word: String = "", val name: String = "", val mime: String? = null, val size: Long? = null)

/** One thing the page's own bar would offer, for the sheet's bar: pressed with `act('do:<id>')`. */
data class OpenAction(val id: String, val label: String, val icon: String = "", val primary: Boolean = false, val disabled: Boolean = false)

/** What the sheet's bar shows, from the page's `ready` and `title`. */
data class OpenBar(
    val title: String = "",
    val sub: String = "",
    val icon: String = "file",
    val kind: String = "",
    val web: String = "",
    val site: String = "",
    val download: String = "",
    val depth: Int = 1,
    val actions: List<OpenAction> = emptyList(),
    /** The page has spoken: until then the sheet shows only a name and Close. */
    val ready: Boolean = false,
)

/** One thing in the sheet's bar: [what] is what `window.beetleOpen.act` is asked. */
data class BarItem(val what: String, val label: String, val icon: String, val primary: Boolean = false, val disabled: Boolean = false)

/** How the bar is laid out: words on buttons, then icons, then what is left behind "…". */
data class BarPlan(val buttons: List<BarItem> = emptyList(), val icons: List<BarItem> = emptyList(), val more: List<BarItem> = emptyList())

/**
 * The bar for what the page says it offers. With a main thing to do (Save, while editing) the
 * actions up to it are buttons with words and the rest waits behind "…". Otherwise the page's
 * first action (Edit) and then Download, Share and "Open in …" are icons, as many as [room], and
 * the rest is behind "…". [drawable]: whether there is a glyph for an action's icon.
 */
fun OpenBar.plan(room: Int = 3, drawable: (String) -> Boolean = { true }): BarPlan {
    val usual = listOfNotNull(
        if (download.isNotEmpty()) BarItem("download", "Download", "download-simple") else null,
        if (web.isNotEmpty()) BarItem("share", "Share", "share-network") else null,
        if (web.isNotEmpty()) BarItem("external", if (site.isNotEmpty()) "Open in $site" else "Open in browser", "arrow-square-out") else null,
    )
    val acts = actions.map { BarItem("do:${it.id}", it.label, it.icon, it.primary, it.disabled) }
    val main = acts.indexOfLast { it.primary }
    if (main >= 0) return BarPlan(buttons = acts.take(main + 1), more = acts.drop(main + 1) + usual)
    val first = acts.take(1).filter { drawable(it.icon) }
    val line = first + usual
    return BarPlan(icons = line.take(room), more = acts.drop(first.size) + line.drop(room))
}

sealed interface OpenMessage {
    /** "Sign in again", for an app the sign-in does not have yet. */
    data object SignIn : OpenMessage
    /** `ready` and `title`: the bar as it is now ([from] is what the bar was). */
    data class Bar(val ready: Boolean, private val said: JsonObject) : OpenMessage {
        fun over(from: OpenBar): OpenBar = from.copy(
            title = said.str("title") ?: from.title,
            sub = said.str("sub") ?: from.sub,
            icon = said.str("icon")?.takeIf { OpenLinks.ICON.matches(it) } ?: from.icon,
            kind = said.str("kind") ?: from.kind,
            web = said.str("web")?.let { if (it.isEmpty()) "" else OpenLinks.http(it) } ?: from.web,
            site = said.str("site")?.take(40) ?: from.site,
            download = said.str("download") ?: from.download,
            depth = said.long("depth")?.toInt()?.coerceIn(1, 99) ?: from.depth,
            actions = said.arr("actions")?.mapNotNull { a ->
                val o = a as? JsonObject ?: return@mapNotNull null
                val id = o.str("id")?.takeIf { OpenLinks.ACTION.matches(it) } ?: return@mapNotNull null
                val label = o.str("label")?.trim()?.take(60)?.takeIf { it.isNotEmpty() } ?: return@mapNotNull null
                OpenAction(id, label, o.str("icon")?.takeIf { OpenLinks.ICON.matches(it) } ?: "", o.bool("primary"), o.bool("disabled"))
            } ?: from.actions,
            ready = from.ready || ready,
        )
    }
    data class Save(val url: String, val name: String) : OpenMessage
    data class External(val url: String) : OpenMessage
    data class Share(val link: String, val title: String) : OpenMessage
    data class Picked(val link: String, val name: String) : OpenMessage
    data class Copy(val text: String) : OpenMessage
    data class Link(val href: String) : OpenMessage
    data object Close : OpenMessage
    /** The Home page changed something the app shows too (an account signed in or out, a plan): read usage and accounts again. */
    data object Changed : OpenMessage
    /** Not the page's own: a piece of a `blob:` file the sheet asked the page to read out ([OpenLinks.readBlob]). */
    data class Piece(val key: String, val data: String, val done: Boolean, val failed: Boolean) : OpenMessage
}

object OpenLinks {
    internal val ICON = Regex("^[a-z0-9-]{1,40}$")
    internal val ACTION = Regex("^[\\w-]{1,40}$")
    private val FILE = Regex("^https?://[^/]+/[^?#]*\\.[a-z0-9]{1,8}(?:[?#]|$)", RegexOption.IGNORE_CASE)
    private val PAGE = Regex("\\.(?:html?|php|aspx?|jsp|cgi)(?:[?#]|$)", RegexOption.IGNORE_CASE)
    private val MEDIA = Regex("^/api/media\\?u=([\\w.%~-]+)$")

    /** `scheme://host[:port]` of an http(s) address, as a browser writes an origin; null for anything else. */
    fun origin(url: String): String? {
        val u = runCatching { URI(url.trim()) }.getOrNull() ?: return null
        val scheme = u.scheme?.lowercase() ?: return null
        if (scheme != "http" && scheme != "https") return null
        val host = u.host?.lowercase()?.takeIf { it.isNotEmpty() } ?: return null
        if (u.rawUserInfo != null) return null
        val usual = if (scheme == "https") 443 else 80
        return if (u.port == -1 || u.port == usual) "$scheme://$host" else "$scheme://$host:${u.port}"
    }

    fun sameOrigin(url: String, base: String): Boolean = origin(url).let { it != null && it == origin(base) }

    /** The address when it is http(s), else nothing. */
    fun http(url: String): String = if (origin(url) != null) url.trim() else ""

    /**
     * What Beetle may show itself, told from the address alone (`opensHere` in web/tab/tab.js):
     * Briefcase, Write, Calc, a chat on Silicon DM, a file by its ending; and here also a
     * Ring call and a chat of this Beetle. Beetle has the last word: its card says `how`.
     */
    fun opensHere(link: String, page: String): Boolean {
        val rest = link.trim().substringAfter("://").substringAfter('/', "")
        when (service(link)) {
            "briefcase" -> return briefcase(link)
            "ring" -> return rest.startsWith("call?", ignoreCase = true)
            null -> if (origin(link) == null) return false
            else -> return rest.isNotEmpty()
        }
        if (sameOrigin(link, page)) return Regex("#/[cs]/.").containsMatchIn(link)
        return FILE.containsMatchIn(link) && !PAGE.containsMatchIn(link)
    }

    /** A Briefcase link: among a message's words it still gets its card, under them. */
    fun briefcase(link: String): Boolean {
        if (service(link) != "briefcase") return false
        val rest = link.trim().substringAfter("://").substringAfter('/', "")
        return if (Endpoints.briefcaseServer(origin(link).orEmpty().substringAfter("://"))) SHARED.containsMatchIn(rest) else rest.isNotEmpty()
    }
    private val SHARED = Regex("^api/v1/(?:public|paths)/.", RegexOption.IGNORE_CASE)

    /** Which Silicon service an https link leads to. */
    private fun service(link: String): String? = origin(link)?.takeIf { it.startsWith("https://") }?.let { Endpoints.service(it.substringAfter("://")) }

    fun briefcaseLink(a: Attachment): String? = (a.link ?: a.url).trim().takeIf { briefcase(it) && origin(it) != null }

    // DM's media URL for a Briefcase link can only read public files. Use the viewer's signed-in route.
    fun attachmentPath(a: Attachment, base: String, download: Boolean = false): String {
        val path = briefcaseLink(a)?.let { "/api/open/file?u=${enc(it)}" }
            ?: mediaRef(a.url, base)?.let { "/api/media?u=$it" }
            ?: return a.url
        return if (download) "$path&download=1" else path
    }

    /** As JavaScript's encodeURIComponent. */
    fun enc(v: String): String = URLEncoder.encode(v, "UTF-8").replace("+", "%20").replace("%21", "!").replace("%27", "'").replace("%28", "(").replace("%29", ")").replace("%7E", "~")

    /** The `<ref>` of a file sent in a chat, from its `/api/media?u=<ref>` address (as it is, not decoded). */
    fun mediaRef(url: String, base: String): String? {
        val o = origin(base)
        val path = if (o != null && url.startsWith("$o/")) url.substring(o.length) else url
        return MEDIA.find(path)?.groupValues?.get(1)
    }

    // ---------- the viewer page's address: what follows `/open/#` ----------

    private fun tail(dark: Boolean) = "&bare=1&theme=${if (dark) "dark" else "light"}"
    fun forLink(link: String, dark: Boolean) = "u=${enc(link)}${tail(dark)}"
    fun forFile(ref: String, name: String, mime: String?, size: Long?, dark: Boolean) =
        "m=$ref&n=${enc(name.ifBlank { "File" }.take(200))}&t=${enc((mime ?: "").take(100))}&s=${size?.takeIf { it >= 0 } ?: ""}${tail(dark)}"
    fun forBrowse(pick: Boolean, dark: Boolean) = "browse=1${if (pick) "&pick=1" else ""}${tail(dark)}"

    /** Where the web view goes: Beetle, the ticket's path, and the viewer's parameters after `#`. */
    fun address(base: String, ticketPath: String, hash: String): String? {
        if (!ticketPath.startsWith("/") || ticketPath.startsWith("//") || ticketPath.contains('#')) return null
        return base.trimEnd('/') + ticketPath + if (hash.isEmpty()) "" else "#$hash"
    }

    /** Whether the Home may open on the phone: it has an account already (first setup is a computer's). */
    fun homeOpens(home: com.teamofsilicons.beetle.data.HomeView?): Boolean = home?.providers?.any { it.accounts.isNotEmpty() } == true

    /** The ticket was used up or too old: the page landed on `/open/#expired=1`. */
    fun expired(url: String): Boolean = url.substringAfter('#', "").split('&').any { it == "expired=1" }

    // ---------- a card that is a chat ----------

    /** The chat a `how: chat` card means, when it is in the list here; else null (the browser has it). */
    fun chatKey(card: OpenCard, rail: List<RailItem>): String? {
        if (card.kind == "beetle") {
            val m = Regex("^#/([cs])/([^/?#]+)$").find(card.hash ?: "") ?: return null
            val key = "${m.groupValues[1]}:${runCatching { URLDecoder.decode(m.groupValues[2].replace("+", "%2B"), "UTF-8") }.getOrNull() ?: return null}"
            return rail.firstOrNull { it.key == key }?.key
        }
        val id = card.id?.takeIf { it.isNotEmpty() } ?: return null
        if (card.kind != "dm") return null
        return when (card.what) {
            "chat" -> rail.firstOrNull { it.cid == id }
            "person" -> rail.firstOrNull { it.kind == "carbon" && it.cid != null && it.id == id }
            else -> null
        }?.key
    }

    // ---------- the bridge ----------

    /** What the page said (`BeetleOpen.postMessage(json)`); null for anything that is not one of its messages. */
    fun parse(json: String): OpenMessage? {
        val o = runCatching { BeetleJson.parseToJsonElement(json).jsonObject }.getOrNull() ?: return null
        if (o.long("beetleOpen") != 1L) return null
        fun s(key: String, most: Int = 4000) = (o.str(key) ?: "").take(most)
        return when (o.str("type")) {
            "ready" -> OpenMessage.Bar(true, o)
            "title" -> OpenMessage.Bar(false, o)
            "save" -> s("url", 8000).takeIf { it.isNotEmpty() }?.let { OpenMessage.Save(it, s("name", 200)) }
            "external" -> http(s("url")).takeIf { it.isNotEmpty() }?.let { OpenMessage.External(it) }
            "share" -> http(s("link")).takeIf { it.isNotEmpty() }?.let { OpenMessage.Share(it, s("title", 200)) }
            "picked" -> http(s("link")).takeIf { it.isNotEmpty() }?.let { OpenMessage.Picked(it, s("name", 200)) }
            "copy" -> OpenMessage.Copy(s("text", 100_000))
            "link" -> s("href").takeIf { it.isNotEmpty() }?.let { OpenMessage.Link(it) }
            "close" -> OpenMessage.Close
            "signin" -> OpenMessage.SignIn
            "changed" -> OpenMessage.Changed
            "piece" -> OpenMessage.Piece(s("key", 40), o.str("data") ?: "", o.bool("done"), o.bool("failed"))
            else -> null
        }
    }

    /** Script that asks the page to do something: `back`, `download`, `external`, `share`, `theme:dark`, `do:<id>`. */
    fun act(what: String): String? {
        if (!Regex("^[\\w:-]{1,60}$").matches(what)) return null
        return "window.beetleOpen&&window.beetleOpen.act('$what')"
    }
    const val CAN_GO_BACK = "!!(window.beetleOpen&&window.beetleOpen.canGoBack())"

    /** Where a `save` may come from: Beetle's [server], or a `blob:` its [page] made. */
    fun saveKind(url: String, page: String, server: String): String? = when {
        url.startsWith("blob:") -> if (sameOrigin(url.removePrefix("blob:"), page)) "blob" else null
        sameOrigin(url, server) -> "http"
        else -> null
    }

    /**
     * Script that reads a `blob:` the page made and hands it over in pieces of base64 through the
     * bridge (`{ beetleOpen: 1, type: 'piece', key, data, done }`): the phone cannot fetch a blob itself.
     */
    fun readBlob(url: String, key: String): String? {
        if (!Regex("^blob:https?://[\\w.:\\[\\]-]+/[\\w-]{1,80}$").matches(url) || !Regex("^[\\w-]{1,40}$").matches(key)) return null
        return """(async()=>{const say=(m)=>BeetleOpen.postMessage(JSON.stringify({beetleOpen:1,type:'piece',key:'$key',...m}));
try{const b=new Uint8Array(await (await fetch('$url')).arrayBuffer());const N=262143;
for(let i=0;i<b.length||i===0;i+=N){let s='';const p=b.subarray(i,i+N);for(let j=0;j<p.length;j+=8192)s+=String.fromCharCode.apply(null,p.subarray(j,j+8192));say({data:btoa(s),done:i+N>=b.length});}}
catch(e){say({failed:true,done:true});}})()"""
    }

    /** The file's name in a `Content-Disposition` header, when it says one. */
    fun nameIn(disposition: String?): String? {
        val d = disposition ?: return null
        Regex("filename\\*=(?:UTF-8|utf-8)''([^;]+)").find(d)?.let { m -> runCatching { URLDecoder.decode(m.groupValues[1].replace("+", "%2B"), "UTF-8") }.getOrNull()?.let { return it } }
        return Regex("filename=\"?([^\";]+)\"?").find(d)?.groupValues?.get(1)?.trim()?.takeIf { it.isNotEmpty() }
    }

    /** A name safe to keep a file under. */
    fun fileName(name: String, url: String): String {
        val given = name.ifBlank { runCatching { URI(url).path }.getOrNull()?.substringAfterLast('/') ?: "" }
        val clean = given.replace(Regex("[/\\\\:*?\"<>|\\u0000-\\u001f]"), "_").trim().trimStart('.').take(120)
        return clean.ifBlank { "file" }
    }
}
