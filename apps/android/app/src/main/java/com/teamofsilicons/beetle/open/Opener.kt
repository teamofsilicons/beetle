package com.teamofsilicons.beetle.open

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.webkit.MimeTypeMap
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.platform.LocalContext
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.call.CallActivity
import com.teamofsilicons.beetle.conv.Sharing
import com.teamofsilicons.beetle.data.Attachment
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.org.linkIn
import com.teamofsilicons.beetle.org.openLink
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.Screen
import com.teamofsilicons.beetle.ui.Told
import com.teamofsilicons.beetle.ui.chat.Links
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.io.File
import java.util.UUID

/** What the sheet is asked to show. */
sealed interface OpenAsk {
    val title: String
    val icon: String
    /** The address on its real site, when it has one: all a sheet without the bridge can offer. */
    val web: String? get() = null
    /** What follows `/open/#`. */
    fun hash(dark: Boolean): String

    data class Link(val link: String, override val title: String = "", override val icon: String = "file") : OpenAsk {
        override val web get() = link
        override fun hash(dark: Boolean) = OpenLinks.forLink(link, dark)
    }
    /** A file sent in a chat. */
    data class File(val ref: String, val name: String, val mime: String?, val size: Long?) : OpenAsk {
        override val title get() = name.ifBlank { "File" }
        override val icon get() = "file"
        override fun hash(dark: Boolean) = OpenLinks.forFile(ref, name, mime, size, dark)
    }
    /**
     * The carbon's Home (AI accounts, usage, sign-ins): Beetle's own Home page, signed in with a
     * ticket made for it. Light only, and it takes none of the viewer's parameters.
     */
    data object Home : OpenAsk {
        override val title get() = "Home"
        override val icon get() = "house-simple"
        override fun hash(dark: Boolean) = ""
    }
    /** Briefcase from the top, to choose a file to send. */
    class Pick(val onPicked: (link: String, name: String) -> Unit) : OpenAsk {
        override val title get() = "Choose from Briefcase"
        override val icon get() = "briefcase"
        override fun hash(dark: Boolean) = OpenLinks.forBrowse(true, dark)
    }
}

/**
 * Opens links and files inside Beetle for one screen: the sheet for what the viewer shows, the
 * chat for a link to a chat, the call for one ringing here, and the browser for everything else.
 * [nav] is null where there is nowhere to go (a bubble): a chat's link then opens in the browser.
 */
class Opener(
    private val context: Context, private val scope: CoroutineScope, private val nav: Nav?,
    held: MutableState<OpenAsk?>, private val saveAs: (File, String) -> Unit,
) {
    var ask by held
        private set

    fun close() { ask = null }

    /** A link was tapped, in a message or inside something the sheet shows. */
    fun link(url: String) {
        if (OpenLinks.origin(url) == null) {
            // mailto: and the like, only when the system has something for it; never a file or an intent address.
            if (url.startsWith("mailto:", true)) runCatching { context.startActivity(Intent(Intent.ACTION_SENDTO, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            return
        }
        if (nav != null && url.startsWith(Beetle.api.base.trimEnd('/'), ignoreCase = true)) linkIn(url)?.takeIf { it.first.startsWith("org/") }?.let { openLink(it, nav, context); return }
        if (nav != null) com.teamofsilicons.beetle.data.GroupJoin.token(url, Beetle.api.base)?.let { com.teamofsilicons.beetle.ui.Joining.token = it; return }
        if (!OpenLinks.opensHere(url, Beetle.api.base) || Apps.leaves(url)) { Links.open(context, url); return }
        scope.launch {
            // Keep Briefcase in the viewer even if its card timed out.
            val card = withTimeoutOrNull(4000) { Cards.how(url) }
            when {
                // The sign-in is from before this app: the viewer says so, with the one press that mends it.
                Apps.appOf(url)?.let { it in Apps.VIEWED && Apps.of(it) == Apps.NOT_ASKED } == true -> ask = OpenAsk.Link(url)
                card != null -> follow(card, url)
                OpenLinks.briefcase(url) -> ask = OpenAsk.Link(url)
                else -> Links.open(context, url)
            }
        }
    }

    /** What a tap on [card] does: its `how`. */
    fun follow(card: OpenCard, url: String) {
        val web = card.web.ifEmpty { url }
        if (Apps.leaves(web)) { Links.open(context, web); return }
        when (card.how) {
            "viewer", "window" -> ask = OpenAsk.Link(web, card.title, card.icon)
            "chat" -> {
                val key = OpenLinks.chatKey(card, Beetle.repo.rail.value.items)
                if (key != null && nav != null) { ask = null; nav.go(Screen.Chat(key)) } else Links.open(context, web)
            }
            "call" -> {
                // A call ringing here is answered as its notification would; any other is Ring's to show.
                val r = Beetle.calls.ringing.value.firstOrNull { it.ringid == card.id }
                if (r != null) context.startActivity(CallActivity.answer(context, r).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) else Links.open(context, web)
            }
            else -> Links.open(context, web)
        }
    }

    /** A file sent in a chat: whether the sheet took it (it does not take one still uploading, or from somewhere else). */
    fun file(a: Attachment): Boolean {
        val ref = OpenLinks.mediaRef(a.url, Beetle.api.base) ?: return false
        ask = OpenAsk.File(ref, a.name, a.mime, a.size)
        return true
    }

    fun download(a: Attachment) = download(OpenLinks.attachmentPath(a, Beetle.api.base, download = true), a.name, a.mime)

    // Keep the transfer alive when its card scrolls away or the viewer closes.
    fun download(path: String, name: String, mime: String?, progress: ((Long, Long?) -> Unit)? = null): Job = scope.launch {
        val file = File(context.cacheDir, "downloads/${UUID.randomUUID()}/${OpenLinks.fileName(name, path)}")
        try {
            if (!path.startsWith("/api/") && OpenLinks.origin(path) == null) throw ApiError(400, "no_file", "That file isn’t available yet.")
            if (progress == null) Toast.makeText(context, "Downloading ${file.name}", Toast.LENGTH_SHORT).show()
            Beetle.api.fetch(path, file, progress)
            val type = mime?.substringBefore(';')?.takeIf { it.isNotBlank() && it != "application/octet-stream" }
                ?: MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase()) ?: "application/octet-stream"
            saveFile(file, type)
        } catch (e: ApiError) {
            if (!Told.oldSignIn(e)) Toast.makeText(context, e.saying, Toast.LENGTH_LONG).show()
        } finally {
            if (!file.exists()) file.parentFile?.delete()
        }
    }

    suspend fun saveFile(file: File, mime: String) {
        if (withContext(Dispatchers.IO) { saveToDownloads(context, file, mime) }) {
            file.delete()
            Toast.makeText(context, "Saved to Downloads", Toast.LENGTH_SHORT).show()
        } else saveAs(file, mime)
    }

    /** The Home: its own page, or Beetle's web page of it where there is no page to go to (a bubble). */
    fun home() { if (nav != null) { ask = null; nav.settings(com.teamofsilicons.beetle.settings.SettingsPart.Home) } else ask = OpenAsk.Home }

    /** "Attach from Briefcase": the chosen file's link goes to [onPicked]. */
    fun pick(onPicked: (link: String) -> Unit) {
        ask = OpenAsk.Pick { link, _ -> onPicked(link) }
    }

    /** "Send in a chat": the link waits for the chat the carbon picks, and lands in its composer. */
    val sendInChat: ((String) -> Unit)? = nav?.let { n ->
        { link -> ask = null; Sharing.hold(link, null); n.go(Screen.ShareTo) }
    }
}

val LocalOpener = staticCompositionLocalOf<Opener?> { null }

/** What is open comes back when the screen is made again (turned, or the phone's theme changed); a choice being made does not. */
private val AskSaver = Saver<OpenAsk?, List<String>>(
    save = { a ->
        when (a) {
            is OpenAsk.Link -> listOf("link", a.link, a.title, a.icon)
            is OpenAsk.File -> listOf("file", a.ref, a.name, a.mime ?: "", a.size?.toString() ?: "")
            OpenAsk.Home -> listOf("home")
            else -> emptyList()
        }
    },
    restore = { l ->
        when (l.firstOrNull()) {
            "link" -> OpenAsk.Link(l[1], l[2], l[3])
            "file" -> OpenAsk.File(l[1], l[2], l[3].ifEmpty { null }, l[4].toLongOrNull())
            "home" -> OpenAsk.Home
            else -> null
        }
    },
)

@Composable
fun rememberOpener(nav: Nav?): Opener {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val held = rememberSaveable(stateSaver = AskSaver) { mutableStateOf<OpenAsk?>(null) }
    // Android 8–9, or a Downloads provider that refused the write: let the user pick the destination.
    var pending by rememberSaveable { mutableStateOf<File?>(null) }
    val create = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val file = pending ?: return@rememberLauncherForActivityResult
        pending = null
        val uri = result.data?.data?.takeIf { result.resultCode == android.app.Activity.RESULT_OK }
        scope.launch {
            val ok = withContext(Dispatchers.IO) {
                val saved = uri != null && runCatching {
                    requireNotNull(context.contentResolver.openOutputStream(uri)).use { out -> file.inputStream().use { it.copyTo(out) } }
                }.isSuccess
                file.delete()
                file.parentFile?.delete()
                saved
            }
            if (uri != null) Toast.makeText(context, if (ok) "File saved" else "That file couldn’t be saved.", Toast.LENGTH_SHORT).show()
        }
    }
    return remember(nav) {
        Opener(context, scope, nav, held) { file, mime ->
            val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE, file.name)
            if (pending != null || runCatching { create.launch(intent) }.isFailure) {
                file.delete()
                Toast.makeText(context, "That file couldn’t be saved.", Toast.LENGTH_LONG).show()
            } else pending = file
        }
    }
}
