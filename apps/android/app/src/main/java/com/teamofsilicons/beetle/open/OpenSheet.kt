package com.teamofsilicons.beetle.open

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.Dialog
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Environment
import android.os.Build
import android.provider.MediaStore
import android.util.Base64
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.MimeTypeMap
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.ModalBottomSheetProperties
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.Dots
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.SheetItem
import com.teamofsilicons.beetle.ui.SignInFlow
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.chat.Links
import com.teamofsilicons.beetle.ui.touches
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.jsonObject
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.OutputStream
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume

// The viewer sheet (docs/open-natively.md, "For the phone apps"): Beetle's `/open/` page in a web
// view, in a sheet from the bottom whose bar is drawn here from what the page says of itself.

/** The sheet's colours: the page's own, so bar and page are one surface in light and in dark. */
private class Look(val bg: Color, val ink: Color, val soft: Color, val muted: Color, val pressed: Color, val border: Color, val primary: Color, val onPrimary: Color, val handle: Color, val edge: Color)
private val LightLook = Look(Ui.background, Ui.ink, Ui.textMuted, Ui.muted, Ui.pressed, Ui.border, Ui.primary, Color.White, Ui.borderStrong, Ui.edge)
private val DarkLook = Look(Color(0xFF161616), Color(0xFFF2F2F2), Color(0xFF8F8F8F), Color(0xFF262626), Color(0xFF333333), Color(0xFF2C2C2C), Color(0xFFF2F2F2), Color(0xFF161616), Color(0xFF444444), Color(0xFF2C2C2C))

/** A `blob:` file being read out of the page, piece by piece. */
private class Taking(val out: OutputStream, val done: CompletableDeferred<Boolean> = CompletableDeferred())

/** The same page on a sheet of its own beside the chat. */
@Composable
fun OpenBeside(opener: Opener, modifier: Modifier) {
    val ask = opener.ask ?: return
    val dark = isSystemInDarkTheme() && ask != OpenAsk.Home
    val look = if (dark) DarkLook else LightLook
    androidx.activity.compose.BackHandler { opener.close() }
    if (ask != OpenAsk.Home) com.teamofsilicons.beetle.ui.EscIsTheDocuments()
    Column(modifier.background(look.bg).windowInsetsPadding(WindowInsets.ime.only(WindowInsetsSides.Bottom))) { key(ask) { OpenPage(ask, opener, dark, look) { opener.close() } } }
}

/** Draws [opener]'s sheet while it has something to show. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OpenSheet(opener: Opener) {
    val ask = opener.ask ?: return
    // With room beside the chat it lies there as a sheet of its own (MainActivity.kt).
    val beside = com.teamofsilicons.beetle.ui.LocalBeside.current
    if (beside != null) { DisposableEffect(opener) { beside.opener = opener; onDispose { if (beside.opener === opener) beside.opener = null } }; return }
    val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    // The Home page is light only.
    val dark = isSystemInDarkTheme() && ask != OpenAsk.Home
    val look = if (dark) DarkLook else LightLook
    val close: () -> Unit = { scope.launch { state.hide() }.invokeOnCompletion { opener.close() } }
    val context = LocalContext.current
    // Files fetched for the last sheet's Save and Share are done with by now.
    LaunchedEffect(Unit) { withContext(Dispatchers.IO) { File(context.cacheDir, "shared/open").deleteRecursively() } }
    ModalBottomSheet(
        onDismissRequest = { opener.close() },
        modifier = Modifier.touches(),
        sheetState = state,
        shape = Shapes.sheet,
        containerColor = look.bg,
        scrimColor = Ui.scrim,
        dragHandle = { com.teamofsilicons.beetle.ui.SheetHandle(look.handle, look.edge) },
        contentWindowInsets = { WindowInsets(0, 0, 0, 0) },
        // Back goes one step back inside the page first (below).
        properties = ModalBottomSheetProperties(shouldDismissOnBackPress = false),
    ) {
        com.teamofsilicons.beetle.ui.EscCloses(document = ask != OpenAsk.Home, close)
        // Nearly the whole screen: the chat stays visible above it, under the status bar. The sheet
        // itself moves up over the keyboard (Material does that), so the keyboard's room comes off the
        // page's height: the bar stays where it was and what is typed stays in view.
        val density = LocalDensity.current
        val room = LocalWindowInfo.current.containerSize.height - WindowInsets.statusBars.getTop(density) - WindowInsets.ime.getBottom(density)
        val free = with(density) { room.toDp() }
        val height = (free - 30.dp).coerceAtLeast(minOf(free, 160.dp)).coerceAtLeast(0.dp)
        Column(Modifier.fillMaxWidth().height(height).windowInsetsPadding(WindowInsets.ime.union(WindowInsets.navigationBars).only(WindowInsetsSides.Bottom))) {
            key(ask) { OpenPage(ask, opener, dark, look, close) }
        }
    }
}

@Composable
private fun ColumnScope.OpenPage(ask: OpenAsk, opener: Opener, dark: Boolean, look: Look, close: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val base = Beetle.api.base
    var bridged by remember { mutableStateOf(WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) }
    var bar by remember { mutableStateOf(OpenBar(title = ask.title, icon = ask.icon)) }
    var web by remember { mutableStateOf<WebView?>(null) }
    var tries by remember { mutableIntStateOf(0) }
    var expired by remember { mutableIntStateOf(0) }
    var problem by remember { mutableStateOf<String?>(null) }
    var shown by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf<OpenMessage.Save?>(null) }
    var sharing by remember { mutableStateOf<OpenMessage.Share?>(null) }
    var busy by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    val taking = remember { HashMap<String, Taking>() }
    val darkNow by rememberUpdatedState(dark)

    fun act(what: String) {
        val w = web ?: return
        w.evaluateJavascript(OpenLinks.act(what) ?: return, null)
        // The page puts the cursor in the words; the keyboard has to be asked for, as no finger touched them.
        if (what == "do:edit") { w.requestFocus(); context.getSystemService(InputMethodManager::class.java)?.showSoftInput(w, 0) }
    }

    // What the page asks of the phone: a file to put in, the microphone for a voice note, the whole screen.
    var choosing by remember { mutableStateOf<ValueCallback<Array<Uri>>?>(null) }
    val files = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        choosing?.onReceiveValue(chosen(r.resultCode, r.data, context.packageName))
        choosing = null
    }
    var speaking by remember { mutableStateOf<PermissionRequest?>(null) }
    val microphone = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        speaking?.let { if (ok) it.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) else it.deny() }
        speaking = null
    }
    val asks = remember {
        PageAsks(
            base,
            files = { answer, what ->
                choosing?.onReceiveValue(null)
                choosing = answer
                val pick = what.createIntent().putExtra(Intent.EXTRA_ALLOW_MULTIPLE, what.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)
                if (runCatching { files.launch(pick) }.isFailure) { choosing = null; answer.onReceiveValue(null) }
            },
            microphone = { ask ->
                if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) ask.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                else { speaking?.deny(); speaking = ask; microphone.launch(Manifest.permission.RECORD_AUDIO) }
            },
        )
    }

    fun hear(m: OpenMessage) {
        when (m) {
            is OpenMessage.Bar -> bar = m.over(bar)
            is OpenMessage.Save -> if (OpenLinks.saveKind(m.url, base) != null) saving = m
            is OpenMessage.External -> Links.open(context, m.url)
            is OpenMessage.Share -> sharing = m
            is OpenMessage.Picked -> if (ask is OpenAsk.Pick) { ask.onPicked(m.link, m.name); close() }
            is OpenMessage.Copy -> context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Beetle", m.text))
            is OpenMessage.Link -> opener.link(m.href)
            OpenMessage.Close -> close()
            // The sheet stays: it is read again as soon as the sign-in is the new one (below).
            OpenMessage.SignIn -> SignInFlow.start(context)
            OpenMessage.Changed -> Beetle.scope.launch { runCatching { Beetle.repo.loadHome() } }
            is OpenMessage.Piece -> taking[m.key]?.let { t ->
                val ok = !m.failed && runCatching { t.out.write(Base64.decode(m.data, Base64.DEFAULT)) }.isSuccess
                if (!ok || m.done) { taking.remove(m.key); runCatching { t.out.close() }; t.done.complete(ok) }
            }
        }
    }

    /** Brings what `save` named into the app's own folder: from Beetle with the web view's sign-in, or out of the page. */
    suspend fun fetch(m: OpenMessage.Save): File? {
        val dir = File(context.cacheDir, "shared/open").apply { mkdirs() }
        return when (OpenLinks.saveKind(m.url, base)) {
            "http" -> withContext(Dispatchers.IO) { download(m.url, m.name.ifBlank { bar.title }, base, dir) }
            "blob" -> {
                val key = UUID.randomUUID().toString()
                val f = File(dir, OpenLinks.fileName(m.name.ifBlank { bar.title }, ""))
                val script = OpenLinks.readBlob(m.url, key) ?: return null
                val t = Taking(runCatching { f.outputStream() }.getOrNull() ?: return null)
                taking[key] = t
                web?.evaluateJavascript(script, null)
                val ok = withTimeoutOrNull(120_000) { t.done.await() } ?: false
                if (!ok) { taking.remove(key); runCatching { t.out.close() }; f.delete() }
                f.takeIf { ok }
            }
            else -> null
        }
    }

    fun save(m: OpenMessage.Save, share: Boolean) {
        if (busy) return
        if (!share && m.name.isNotBlank() && OpenLinks.saveKind(m.url, base) == "http") {
            busy = true
            opener.download(m.url, m.name, null).invokeOnCompletion { busy = false }
            return
        }
        busy = true
        scope.launch {
            val f = fetch(m)
            busy = false
            if (f == null) { Toast.makeText(context, "That file can’t be downloaded.", Toast.LENGTH_SHORT).show(); return@launch }
            val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(f.extension.lowercase()) ?: "application/octet-stream"
            if (share) {
                val uri = FileProvider.getUriForFile(context, context.packageName + ".files", f)
                val send = Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                send.clipData = ClipData.newRawUri(f.name, uri)
                runCatching { context.startActivity(Intent.createChooser(send, f.name).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            } else {
                opener.saveFile(f, mime)
            }
        }
    }

    // Each opening signs the web view in afresh: its cookies are not the app's, and a one-use ticket is.
    LaunchedEffect(web, tries) {
        val w = web ?: return@LaunchedEffect
        problem = null
        try {
            clearCookies()
            val ticket = if (ask == OpenAsk.Home) Beetle.api.post("/api/open/ticket", json("to" to "home")) else Beetle.api.post("/api/open/ticket")
            val path = ticket.jsonObject.str("path") ?: throw ApiError(500, "no_ticket", "That didn’t open.")
            val hash = ask.hash(darkNow)
            val url = OpenLinks.address(base, path, if (bridged) hash else hash.replace("&bare=1", "")) ?: throw ApiError(500, "no_ticket", "That didn’t open.")
            w.loadUrl(url)
        } catch (e: ApiError) {
            problem = e.saying
        } catch (e: java.io.IOException) {
            problem = "Beetle can’t be reached."
        }
    }
    LaunchedEffect(dark) { if (shown && ask != OpenAsk.Home) act(if (dark) "theme:dark" else "theme:light") }
    // Signed in once more, for an app the sign-in before did not have: the same document, with it.
    val signIn by Beetle.store.signIn.collectAsState()
    var openedWith by remember { mutableStateOf(signIn) }
    LaunchedEffect(signIn) {
        if (signIn == null || signIn == openedWith) return@LaunchedEffect
        openedWith = signIn
        shown = false
        bar = OpenBar(title = ask.title, icon = ask.icon)
        expired = 0
        tries += 1
    }
    // The web view's sign-in ends with the sheet.
    DisposableEffect(Unit) {
        onDispose {
            taking.values.forEach { runCatching { it.out.close() }; it.done.complete(false) }
            choosing?.onReceiveValue(null)
            speaking?.deny()
            asks.onHideCustomView()
            CookieManager.getInstance().removeAllCookies(null)
            // What was done in the Home shows in the app as the sheet goes: accounts and what is left of them.
            if (ask == OpenAsk.Home) Beetle.scope.launch { runCatching { Beetle.repo.loadHome() } }
        }
    }

    BackHandler {
        val w = web
        if (w == null || !bridged || !shown) close()
        else w.evaluateJavascript(OpenLinks.CAN_GO_BACK) { can -> if (can == "true") act("back") else close() }
    }

    // ---------- the bar ----------
    val plan = if (bridged && bar.ready) bar.plan(drawable = { OpenIcons.has(it) }) else BarPlan()
    Row(Modifier.fillMaxWidth().height(52.dp).padding(start = 6.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        if (bridged && bar.depth > 1) BarIcon(Ph.CaretLeft, "Back", look) { act("back") }
        else Box(Modifier.size(40.dp), contentAlignment = Alignment.Center) { PhIcon(OpenIcons.of(bar.icon), size = 20.dp, tint = look.soft) }
        Column(Modifier.weight(1f).padding(start = 2.dp, end = 6.dp)) {
            Text(bar.title.ifBlank { ask.title }, style = Type.label.copy(color = look.ink, fontWeight = FontWeight(600)), maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (bar.sub.isNotBlank()) Text(bar.sub, style = Type.tiny.copy(color = look.soft), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (busy) Box(Modifier.padding(horizontal = 8.dp)) { Dots(color = look.soft) }
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            plan.buttons.forEach { b -> BarButton(b, look) { act(b.what) } }
        }
        plan.icons.forEach { b -> BarIcon(OpenIcons.of(b.icon), b.label, look, enabled = !b.disabled) { act(b.what) } }
        if (plan.more.isNotEmpty()) Box {
            BarIcon(OpenIcons.of("dots-three"), "More", look) { menu = true }
            com.teamofsilicons.beetle.ui.Menu(menu, { menu = false }, color = look.bg) {
                plan.more.forEach { b ->
                    DropdownMenuItem(
                        text = { Text(b.label, style = Type.body.copy(color = look.ink)) },
                        leadingIcon = { PhIcon(OpenIcons.of(b.icon, Ph.ArrowSquareOut), size = 20.dp, tint = look.ink) },
                        enabled = !b.disabled,
                        onClick = { menu = false; act(b.what) },
                    )
                }
            }
        }
        // Without the bridge the page cannot say what it offers: its address on its own site is all there is.
        if (!bridged) ask.web?.let { w -> BarIcon(Ph.ArrowSquareOut, "Open in browser", look) { Links.open(context, w) } }
        BarIcon(Ph.X, "Close", look, onClick = close)
    }
    Box(Modifier.fillMaxWidth().height(1.dp).background(look.border))

    // ---------- the page ----------
    Box(Modifier.fillMaxWidth().weight(1f).background(look.bg)) {
        AndroidView(
            modifier = Modifier.fillMaxSize().alpha(if (shown && problem == null) 1f else 0f),
            factory = { ctx ->
                viewer(
                    ctx, base, asks,
                    onBridge = { bridged = it },
                    onMessage = { hear(it) },
                    onPage = { url ->
                        if (!OpenLinks.expired(url)) { expired = 0; shown = true }
                        else if (expired < 2) { expired += 1; tries += 1 }
                        else problem = "That didn’t open."
                    },
                    onFailed = { problem = "Beetle can’t be reached." },
                    onOutside = { Links.open(context, it) },
                    onSave = { url, name -> hear(OpenMessage.Save(url, name)) },
                    onGone = close,
                ).also { web = it }
            },
            update = { it.setBackgroundColor(look.bg.toArgb()) },
            onRelease = { w -> web = null; w.stopLoading(); (w.parent as? ViewGroup)?.removeView(w); w.destroy() },
        )
        val p = problem
        if (p != null) Column(Modifier.align(Alignment.Center).padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            PhIcon(OpenIcons.of("warning-circle"), size = 28.dp, tint = look.soft)
            Spacer(Modifier.height(10.dp))
            Text(p, style = Type.body.copy(color = look.ink), textAlign = TextAlign.Center)
            Spacer(Modifier.height(16.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                BarButton(BarItem("", "Try again", "", primary = true), look) { expired = 0; tries += 1 }
                ask.web?.let { w -> BarButton(BarItem("", "Open in browser", ""), look) { Links.open(context, w) } }
            }
        } else if (!shown) Box(Modifier.align(Alignment.Center)) { Dots(color = look.soft) }
    }

    // ---------- what the system does with a file, and with a link ----------
    saving?.let { m ->
        Sheet({ saving = null }, title = OpenLinks.fileName(m.name.ifBlank { bar.title }, "")) {
            SheetItem(Ph.DownloadSimple, if (Build.VERSION.SDK_INT >= 29) "Save to Downloads" else "Save as…") { saving = null; save(m, share = false) }
            SheetItem(Ph.ShareNetwork, "Share") { saving = null; save(m, share = true) }
        }
    }
    sharing?.let { m ->
        Sheet({ sharing = null }, title = m.title.ifBlank { "Share" }) {
            opener.sendInChat?.let { send -> SheetItem(OpenIcons.of("chat-circle"), "Send in a chat") { sharing = null; send(m.link) } }
            SheetItem(Ph.ShareNetwork, "Share") {
                sharing = null
                val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, m.link)
                if (m.title.isNotBlank()) send.putExtra(Intent.EXTRA_SUBJECT, m.title)
                runCatching { context.startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            }
            SheetItem(Ph.Copy, "Copy link") {
                sharing = null
                context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Link", m.link))
                if (Build.VERSION.SDK_INT < 33) Toast.makeText(context, "Link copied", Toast.LENGTH_SHORT).show()
            }
        }
    }
}

@Composable
private fun BarIcon(glyph: String, label: String, look: Look, enabled: Boolean = true, onClick: () -> Unit) {
    Box(
        Modifier.size(40.dp).clip(Shapes.avatar).clickable(enabled = enabled, role = Role.Button, onClick = onClick).semantics { contentDescription = label }.alpha(if (enabled) 1f else 0.4f),
        contentAlignment = Alignment.Center,
    ) { PhIcon(glyph, size = 21.dp, tint = look.ink) }
}

@Composable
private fun BarButton(b: BarItem, look: Look, onClick: () -> Unit) {
    Box(
        Modifier.clip(Shapes.control).background(if (b.primary) look.primary else look.muted)
            .clickable(enabled = !b.disabled, role = Role.Button, onClick = onClick).alpha(if (b.disabled) 0.45f else 1f).padding(horizontal = 14.dp, vertical = 8.dp),
        contentAlignment = Alignment.Center,
    ) { Text(b.label, style = Type.label.copy(fontSize = 14.sp, color = if (b.primary) look.onPrimary else look.ink), maxLines = 1) }
}

private suspend fun clearCookies() = suspendCancellableCoroutine<Unit> { c ->
    CookieManager.getInstance().removeAllCookies { if (c.isActive) c.resume(Unit) }
}

/**
 * The web view: kept to this Beetle's origin, with no way to the phone's files, and the bridge
 * heard only from the page itself (the main frame, on Beetle's origin), never from the frame an
 * opened file is drawn in.
 */
@SuppressLint("SetJavaScriptEnabled", "ClickableViewAccessibility")
private fun viewer(
    context: Context, base: String, asks: PageAsks,
    onBridge: (Boolean) -> Unit, onMessage: (OpenMessage) -> Unit, onPage: (String) -> Unit, onFailed: () -> Unit,
    onOutside: (String) -> Unit, onSave: (url: String, name: String) -> Unit, onGone: () -> Unit,
): WebView {
    val origin = OpenLinks.origin(base) ?: ""
    val w = WebView(context)
    w.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
    w.settings.apply {
        javaScriptEnabled = true
        domStorageEnabled = true
        allowFileAccess = false
        allowContentAccess = false
        @Suppress("DEPRECATION") run { allowFileAccessFromFileURLs = false; allowUniversalAccessFromFileURLs = false }
        mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        safeBrowsingEnabled = true
        javaScriptCanOpenWindowsAutomatically = false
        setSupportMultipleWindows(false)
        setGeolocationEnabled(false)
        mediaPlaybackRequiresUserGesture = true
        @Suppress("DEPRECATION") run { saveFormData = false }
    }
    CookieManager.getInstance().setAcceptCookie(true)
    CookieManager.getInstance().setAcceptThirdPartyCookies(w, false)
    w.isVerticalScrollBarEnabled = false
    w.overScrollMode = WebView.OVER_SCROLL_NEVER
    // A finger on the page scrolls the page: the sheet is dragged by its bar and handle. (Compose hands a
    // view its moves only after the sheet has had its chance at them, unless the view asks first.)
    w.setOnTouchListener { v, e -> if (e.actionMasked == MotionEvent.ACTION_DOWN) v.parent?.requestDisallowInterceptTouchEvent(true); false }

    var bridged = false
    if (origin.isNotEmpty() && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
        bridged = runCatching {
            WebViewCompat.addWebMessageListener(w, "BeetleOpen", setOf(origin)) { _, message, source, isMainFrame, _ ->
                if (!isMainFrame || OpenLinks.origin(source.toString()) != origin) return@addWebMessageListener
                message.data?.let { OpenLinks.parse(it) }?.let(onMessage)
            }
        }.isSuccess
    }
    onBridge(bridged)

    w.webViewClient = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val url = request.url.toString()
            if (OpenLinks.sameOrigin(url, base)) return false
            if (!request.isForMainFrame) return !(url.startsWith("about:") || url.startsWith("blob:") || url.startsWith("data:"))
            // Anywhere else is the browser's, and only when the person asked for it with a tap.
            if (OpenLinks.origin(url) != null && request.hasGesture()) onOutside(url)
            return true
        }
        override fun onPageFinished(view: WebView, url: String) {
            if (OpenLinks.sameOrigin(url, base)) onPage(url)
        }
        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) onFailed()
        }
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean { onGone(); return true }
    }
    w.webChromeClient = asks
    // The page asks with `save`; a download it starts some other way is treated the same.
    w.setDownloadListener { url, _, disposition, _, _ -> onSave(url, OpenLinks.nameIn(disposition) ?: "") }
    return w
}

/** The files picked for a page. Only what a picker hands over, never something of Beetle's own. */
private fun chosen(code: Int, data: Intent?, own: String): Array<Uri>? {
    if (code != Activity.RESULT_OK || data == null) return null
    val many = data.clipData?.let { c -> (0 until c.itemCount).mapNotNull { c.getItemAt(it).uri } }
    return (many ?: listOfNotNull(data.data)).filter { it.scheme == "content" && it.authority?.startsWith(own) == false }.takeIf { it.isNotEmpty() }?.toTypedArray()
}

/**
 * What a page may ask beyond being drawn. Only Beetle's own page, and the front ends of Write and Calc
 * on its origin, get the microphone; a file being read has no origin and gets nothing.
 * Its questions ("Leave without saving?") are Android's own dialogs.
 */
private class PageAsks(
    private val base: String,
    private val files: (ValueCallback<Array<Uri>>, FileChooserParams) -> Unit, private val microphone: (PermissionRequest) -> Unit,
) : WebChromeClient() {
    private var full: Dialog? = null

    override fun onShowFileChooser(view: WebView, answer: ValueCallback<Array<Uri>>, what: FileChooserParams): Boolean { files(answer, what); return true }

    override fun onPermissionRequest(request: PermissionRequest) {
        if (OpenLinks.sameOrigin(request.origin.toString(), base) && PermissionRequest.RESOURCE_AUDIO_CAPTURE in request.resources) microphone(request) else request.deny()
    }

    /** A deck being presented, or a video: over everything, until Back or the page's own way out. */
    override fun onShowCustomView(view: View, callback: CustomViewCallback) {
        full?.dismiss()
        full = Dialog(view.context, android.R.style.Theme_Black_NoTitleBar_Fullscreen).apply {
            setContentView(view)
            window?.let { w ->
                WindowCompat.setDecorFitsSystemWindows(w, false)
                WindowCompat.getInsetsController(w, view).run { systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE; hide(WindowInsetsCompat.Type.systemBars()) }
            }
            setOnDismissListener { (view.parent as? ViewGroup)?.removeView(view); full = null; callback.onCustomViewHidden() }
            show()
        }
    }

    override fun onHideCustomView() { full?.dismiss() }
}

private val plain by lazy {
    OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).connectTimeout(20, TimeUnit.SECONDS).readTimeout(60, TimeUnit.SECONDS).build()
}

/** Fetches [url] into [dir] signed in as the web view is (its cookies go only to Beetle's own origin). */
private fun download(url: String, name: String, base: String, dir: File): File? = runCatching {
    var at = url
    repeat(4) {
        val req = Request.Builder().url(at)
        if (OpenLinks.sameOrigin(at, base)) CookieManager.getInstance().getCookie(at)?.let { req.header("Cookie", it) }
        plain.newCall(req.build()).execute().use { res ->
            if (res.isRedirect) {
                at = res.header("Location")?.let { res.request.url.resolve(it)?.toString() } ?: return null
                if (OpenLinks.origin(at) == null) return null
                return@repeat
            }
            if (!res.isSuccessful) return null
            val said = OpenLinks.nameIn(res.header("Content-Disposition")) ?: res.header("X-Open-Name")?.let { runCatching { java.net.URLDecoder.decode(it.replace("+", "%2B"), "UTF-8") }.getOrNull() }
            val f = File(dir, OpenLinks.fileName(said ?: name, at))
            res.body?.byteStream()?.use { i -> f.outputStream().use { o -> i.copyTo(o) } } ?: return null
            return f
        }
    }
    null
}.getOrNull()

/** Puts [f] in the phone's Downloads, where the Files app shows it. */
internal fun saveToDownloads(context: Context, f: File, mime: String): Boolean {
    if (Build.VERSION.SDK_INT < 29) return false
    val r = context.contentResolver
    val values = ContentValues().apply {
        put(MediaStore.Downloads.DISPLAY_NAME, f.name)
        put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
        put(MediaStore.Downloads.MIME_TYPE, mime)
        put(MediaStore.Downloads.IS_PENDING, 1)
    }
    val uri = runCatching { r.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) }.getOrNull() ?: return false
    return runCatching {
        r.openOutputStream(uri)!!.use { o -> f.inputStream().use { it.copyTo(o) } }
        check(r.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null) == 1)
        true
    }.getOrElse { runCatching { r.delete(uri, null, null) }; false }
}
