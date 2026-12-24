package com.teamofsilicons.beetle.ui.chat

import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.ui.draw.shadow
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import kotlinx.coroutines.delay
import com.teamofsilicons.beetle.data.asksAnswer
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Shapes
import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.LocusId
import android.content.ActivityNotFoundException
import android.provider.Settings
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleResumeEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.BlurEffect
import androidx.compose.ui.graphics.TileMode
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.lifecycle.viewmodel.compose.viewModel
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.MainActivity
import com.teamofsilicons.beetle.call.Calls
import com.teamofsilicons.beetle.conv.Sharing
import com.teamofsilicons.beetle.conv.Shortcuts
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.notify.Notifier
import com.teamofsilicons.beetle.open.LocalOpener
import com.teamofsilicons.beetle.open.OpenSheet
import com.teamofsilicons.beetle.open.rememberOpener
import com.teamofsilicons.beetle.ui.AskSheet
import com.teamofsilicons.beetle.data.Attachment
import com.teamofsilicons.beetle.data.Entry
import com.teamofsilicons.beetle.data.Outgoing
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.Empty
import com.teamofsilicons.beetle.ui.EmojiSheet
import com.teamofsilicons.beetle.ui.GifSheet
import com.teamofsilicons.beetle.ui.IconButton
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.NotifyAskSheet
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Screen
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.SheetItem
import com.teamofsilicons.beetle.ui.TopBar
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.sharedFace
import com.teamofsilicons.beetle.ui.When
import kotlinx.coroutines.launch
import kotlinx.serialization.json.jsonObject
import java.io.File

/** What the thread draws, oldest first: days, messages, sends on their way, work, and who is busy. */
private sealed interface Item {
    val id: String
    data class Day(override val id: String, val text: String) : Item
    data class Divider(override val id: String, val text: String) : Item
    data class Msg(override val id: String, val e: Entry, val first: Boolean, val last: Boolean, val receipt: String?) : Item
    data class Work(override val id: String, val e: Entry) : Item
    data class Pending(override val id: String, val o: Outgoing) : Item
    data class Busy(override val id: String) : Item
    data class Stuck(override val id: String, val b: com.teamofsilicons.beetle.data.Blocked) : Item
    data class Typing(override val id: String, val names: Collection<String>) : Item
}

private fun sameRun(a: Entry, b: Entry): Boolean =
    a.role == b.role && (a.from?.id ?: "") == (b.from?.id ?: "") && When.sameDay(a.at, b.at) && When.minutesApart(a.at, b.at) < 5

/** The bar of a chat request: who began it, and the two answers (web/tab: "wrote to you on Beetle"). */
@Composable
private fun RequestBar(name: String, onRemove: () -> Unit, onContinue: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp).padding(top = 6.dp).clip(Shapes.container).background(Ui.muted).padding(horizontal = 12.dp, vertical = 10.dp)) {
        Text(
            buildAnnotatedString { withStyle(SpanStyle(color = Ui.ink, fontWeight = FontWeight(600))) { append(name) }; append(" wrote to you on Beetle") },
            style = Type.small, maxLines = 2, overflow = TextOverflow.Ellipsis,
        )
        Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button("Remove from Beetle", onRemove, Modifier.weight(1f), look = Look.Secondary)
            Button("Continue chat", onContinue, Modifier.weight(1f), look = Look.Primary)
        }
    }
}

private fun build(m: ChatModel): List<Item> {
    val out = ArrayList<Item>()
    // A silicon that can't think says so where it would be working (ui/chat/Blocked.kt); the turns that
    // failed for it since the unanswered message give their own error lines up to that one line.
    val stuck = if (m.silicon) Stuck.over(m.blocked, m.live != null, m.outbox.any { !it.failed }, m.entries) else null
    val list = m.entries.filter { (it.bubbly || it.role == "divider" || (it.role == "silicon" && (it.steps.isNotEmpty() || it.errorText != null))) && stuck?.contains(it.id) != true }
    val lastMine = list.lastOrNull { it.mine && it.bubbly }?.id
    val used = HashSet<String>()
    var prevAt: String? = null
    for ((i, e) in list.withIndex()) {
        if (prevAt == null || !When.sameDay(prevAt, e.at)) out.add(Item.Day("day-${e.id}", When.dayLine(e.at)))
        prevAt = e.at ?: prevAt
        if (e.role == "divider") { out.add(Item.Divider("dv-${e.id}", e.text.ifBlank { "New session" })); continue }      // /new-session, say
        if (!e.bubbly) { out.add(Item.Work("w-${e.id}", e)); continue }
        val before = list.getOrNull(i - 1)?.takeIf { it.bubbly }
        val after = list.getOrNull(i + 1)?.takeIf { it.bubbly }
        val receipt = if (e.id == lastMine) when (e.status) { "read" -> "Read"; "delivered" -> "Delivered"; "sent" -> "Sent"; else -> null } else null
        out.add(Item.Msg(rowKey(e, used), e, before == null || !sameRun(before, e), after == null || !sameRun(e, after), receipt))
    }
    m.outbox.forEach { if (it.nonce !in used) out.add(Item.Pending("o-${it.nonce}", it)) }
    if (m.live != null) out.add(Item.Busy("live")) else if (stuck != null) m.blocked?.let { out.add(Item.Stuck("stuck", it)) }
    // In a silicon's own chat only it can be typing, and while it works its own row has the dots (web/tab/tab.js typingRow).
    if (m.typing.isNotEmpty() && !(m.silicon && m.live != null)) out.add(Item.Typing("typing", m.typing.values))
    return out
}

/**
 * One chat. [bubble]: floating over other apps (conv/BubbleActivity, ask/AskActivity), with no way
 * back but to Beetle. Whoever hosts it there can say what "Open in Beetle" does ([onExpand]), hold
 * the composer's focus to bring the keyboard ([composerFocus]), put a strip of its own right above
 * the composer ([aboveComposer]) and add to what a held message offers ([menuExtra]).
 */
@Composable
fun ChatScreen(
    key: String, nav: Nav, bubble: Boolean = false,
    onExpand: (() -> Unit)? = null,
    composerFocus: FocusRequester? = null,
    aboveComposer: (@Composable () -> Unit)? = null,
    menuExtra: ((Entry) -> List<MenuItem>)? = null,
) {
    val m: ChatModel = viewModel(key = (Beetle.store.current ?: return).chatKey(key)) { ChatModel(key) }
    val list = rememberLazyListState()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val clipboard = LocalClipboard.current
    val features by Beetle.repo.features.collectAsState()
    DisposableEffect(m) {
        m.onScreen(true, reading = !atNewest(list.firstVisibleItemIndex, list.firstVisibleItemScrollOffset))
        // Android knows which conversation is on screen: it ranks it, and hides its bubble's notification.
        val activity = context as? Activity
        if (Build.VERSION.SDK_INT >= 30) activity?.setLocusContext(LocusId(Shortcuts.idOf(key)), null)
        onDispose {
            m.onScreen(false)
            if (Build.VERSION.SDK_INT >= 30) activity?.setLocusContext(null, null)
        }
    }
    // Back on screen with this chat open: what came for it while away is read here, not in the shade.
    LifecycleResumeEffect(m) {
        Beetle.notifier.clearChat(key)
        // The composer can stay mounted while another device changes the cloud draft.
        m.refreshDraft()
        onPauseOrDispose { m.flushDraft() }
    }
    // What another app shared (or a photo a silicon asked for), for this chat: into the composer, to
    // send when the carbon is ready. Also when it comes while this chat is already open.
    LaunchedEffect(key, Sharing.arrivals, m.editing?.id) {
        if (m.editing != null) {
            if (Sharing.waiting.any { it.key == key }) m.notice = "Finish editing to add what you shared."
            return@LaunchedEffect
        }
        Sharing.take(key).forEach { s ->
            s.text?.takeIf { it.isNotBlank() }?.let {
                val text = if (m.input.text.isBlank()) it else "${m.input.text}\n$it"
                m.edited(androidx.compose.ui.text.input.TextFieldValue(text, androidx.compose.ui.text.TextRange(text.length)))
            }
            s.files.forEach { m.attachLocal(it) }
            s.problems.firstOrNull()?.let { m.notice = it }
        }
    }
    var floatAsk by remember { mutableStateOf(false) }
    fun float() {
        if (!Beetle.notifier.canBubble(key)) { floatAsk = true; return }
        scope.launch {
            Beetle.notifier.bubbleNow(key, m.title, m.group, m.who, m.entries.lastOrNull { it.bubbly && !it.mine }?.text)
            Feel.tap(context)
            // Beetle steps aside: the chat floats over whatever is open next.
            kotlinx.coroutines.delay(350)
            (context as? Activity)?.moveTaskToBack(true)
        }
    }

    // The message pressed and held, lifted over the blurred thread (ui/chat/MessageLift.kt).
    var held by remember { mutableStateOf<Held?>(null) }
    val reduced = remember { reducedMotion(context) }
    fun letGo() {
        val h = held ?: return
        if (h.leaving) return
        scope.launch { h.hide(reduced); if (held === h) held = null }
    }
    // Messages picked with "Select" (their ids), and what was asked for one message or the picked ones.
    var sel by remember { mutableStateOf(emptySet<String>()) }
    var forwarding by remember { mutableStateOf<List<String>?>(null) }
    var deleting by remember { mutableStateOf<List<String>?>(null) }
    var infoFor by remember { mutableStateOf<Entry?>(null) }
    // The message being given an emoji from the full picker, and the one whose "who reacted" is open (their ids).
    var reactingTo by remember { mutableStateOf<String?>(null) }
    var whoFor by remember { mutableStateOf<String?>(null) }
    var inspecting by remember { mutableStateOf<Entry?>(null) }
    val picked = if (sel.isEmpty()) emptyList() else m.entries.filter { it.id in sel && it.bubbly }
    // One that left the thread (deleted, here or by someone else) is no longer picked.
    LaunchedEffect(picked.size, sel.size) { if (picked.size != sel.size) sel = picked.map { it.id }.toSet() }
    BackHandler(enabled = sel.isNotEmpty()) { sel = emptySet() }
    BackHandler(enabled = held != null) { letGo() }
    val focus = composerFocus ?: remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    val focusManager = LocalFocusManager.current
    // A message being edited: its words are in the box, so the keyboard comes up for them.
    LaunchedEffect(m.editing?.id) {
        if (m.editing == null) return@LaunchedEffect
        kotlinx.coroutines.delay(250)                        // the held message is still settling back
        runCatching { focus.requestFocus() }
        keyboard?.show()
    }
    var viewing by remember { mutableStateOf<Attachment?>(null) }
    var plus by remember { mutableStateOf(false) }
    var gifs by remember { mutableStateOf<String?>(null) }
    var emoji by remember { mutableStateOf(false) }
    var models by remember { mutableStateOf(false) }
    var share by remember { mutableStateOf(false) }
    var recording by remember(key) { mutableStateOf(false) }
    var recordStarted by remember { mutableLongStateOf(0L) }
    val recorder = remember(key) { VoiceRecorder(context.applicationContext, key) }
    fun finishRecording(action: VoiceAction) {
        val got = recorder.stop(keep = action != VoiceAction.Discard)
        recording = false
        if (got != null) m.voice(got.first, got.second, send = action == VoiceAction.Send)
    }
    // Screen lock/backgrounding keeps the chat composed. Leaving the chat saves the note.
    DisposableEffect(key) {
        onDispose { finishRecording(VoiceAction.Save) }
    }

    val photos = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(com.teamofsilicons.beetle.conv.ShareIntake.PER_MESSAGE)) { uris -> uris.forEach { m.attach(context, it) } }
    val files = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris -> uris.forEach { m.attach(context, it) } }
    var cameraFile by remember(key) { mutableStateOf<File?>(null) }
    var videoFile by remember(key) { mutableStateOf<File?>(null) }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        val made = cameraFile
        cameraFile = null
        if (ok && made != null && made.isFile && made.length() > 0L) {
            // Move it into Beetle's durable sending storage. The chat's existing share intake then
            // adds it to the composer, where the carbon can review it before sending.
            Sharing.hold(context, made, made.name, "image/jpeg", key)
        } else {
            made?.delete()
        }
    }
    val video = rememberLauncherForActivityResult(ActivityResultContracts.CaptureVideo()) { ok ->
        val made = videoFile
        videoFile = null
        if (ok && made != null && made.isFile && made.length() > 0L) {
            Sharing.hold(context, made, made.name, "video/mp4", key)
        } else {
            made?.delete()
        }
    }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    fun record() {
        if (!lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) return
        if (recorder.start { finishRecording(VoiceAction.Save) }) { recording = true; recordStarted = recorder.startedAt } else Toast.makeText(context, "The microphone can’t be used right now.", Toast.LENGTH_SHORT).show()
    }
    val micAsk = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> if (ok) record() }
    fun mic() {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) record() else micAsk.launch(Manifest.permission.RECORD_AUDIO)
    }
    fun capture() {
        val dir = File(context.cacheDir, "photos").apply { mkdirs() }
        val made = File(dir, "photo-${System.currentTimeMillis()}.jpg")
        cameraFile = made
        try {
            camera.launch(FileProvider.getUriForFile(context, "${context.packageName}.files", made))
        } catch (_: ActivityNotFoundException) {
            cameraFile = null
            made.delete()
            Toast.makeText(context, "This phone has no camera app.", Toast.LENGTH_LONG).show()
        } catch (_: IllegalArgumentException) {
            cameraFile = null
            made.delete()
            Toast.makeText(context, "The camera can’t be opened right now.", Toast.LENGTH_LONG).show()
        }
    }
    fun recordVideo() {
        val dir = File(context.cacheDir, "photos").apply { mkdirs() }
        val made = File(dir, "video-${System.currentTimeMillis()}.mp4")
        videoFile = made
        try {
            video.launch(FileProvider.getUriForFile(context, "${context.packageName}.files", made))
        } catch (_: ActivityNotFoundException) {
            videoFile = null
            made.delete()
            Toast.makeText(context, "This phone has no camera app.", Toast.LENGTH_LONG).show()
        } catch (_: IllegalArgumentException) {
            videoFile = null
            made.delete()
            Toast.makeText(context, "The camera can’t be opened right now.", Toast.LENGTH_LONG).show()
        }
    }
    val notifyAsk = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { Beetle.phone.checkIn(force = true) }   // so silicons know at once
    fun call() = Calls.open(context, key, m.title, m.who, m.group)

    // A command typed or picked runs here: some open a sheet, the call, or another page.
    LaunchedEffect(m.pendingCommand) {
        val (cmd, words) = m.pendingCommand ?: return@LaunchedEffect
        m.pendingCommand = null
        when (cmd.name) {
            "new-session" -> m.fresh()
            "call" -> call()
            "stop" -> m.stop()
            "model" -> { val names = m.models().names; if (words in names) { m.model = words; m.notice = "Replies use $words now." } else models = true }
            "gif" -> gifs = words
            "emoji" -> emoji = true
            "attach" -> files.launch(arrayOf("*/*"))
            "voice" -> mic()
            "settings", "info" -> nav.go(Screen.Info(key))
            "share" -> share = true
        }
    }
    LaunchedEffect(m.notice) {
        val n = m.notice ?: return@LaunchedEffect
        Toast.makeText(context, n, Toast.LENGTH_SHORT).show()
        m.notice = null
    }

    val items by remember(m) { derivedStateOf { build(m) } }
    // The one other party of the chat, once the list (or the silicon itself) says who that is.
    val other = when { m.group -> null; m.silicon || m.item != null -> m.who; else -> null }
    // Sample the old layout before LazyColumn anchors the visible key in the new list.
    // Earlier pages leave the newest key alone, as does the acknowledgement of a send.
    val newest = items.lastOrNull()?.id
    val following = remember(list, newest) {
        atNewest(list.firstVisibleItemIndex, list.firstVisibleItemScrollOffset) && !list.isScrollInProgress
    }
    LaunchedEffect(newest) { if (following && !list.isScrollInProgress) list.scrollToItem(0) }
    // An explicit send always goes to the end. Restoring the screen mustn't replay a past send.
    val sentAtOpen = remember(m) { m.sent }
    LaunchedEffect(m.sent) { if (m.sent != sentAtOpen) list.scrollToItem(0) }
    // Near the thread's top, the page before is read and put in above. The list is laid out from its
    // end, so what the reader is looking at stays where it is. A failed read is tried again, quietly.
    val nearTop by remember { derivedStateOf { list.layoutInfo.let { l -> l.totalItemsCount > 0 && (l.visibleItemsInfo.lastOrNull()?.index ?: 0) >= l.totalItemsCount - 12 } } }
    LaunchedEffect(nearTop, m.older, m.olderLoading, m.olderTries) {
        if (!nearTop || m.older == null || m.olderLoading) return@LaunchedEffect
        delay(olderWait(m.olderTries))
        m.loadOlder()
    }
    val farUp by remember(list) { derivedStateOf {
        list.firstVisibleItemIndex > 0 || list.firstVisibleItemScrollOffset > list.layoutInfo.viewportSize.height / 2
    } }
    // Taken out of the list, here or on another device: there is no chat to show.
    LaunchedEffect(m.gone) { if (m.gone) { m.left(); if (bubble) (context as? Activity)?.finish() else nav.back() } }
    // "Edited" under a message was tapped: where what it said before is read.
    var editsOf by remember { mutableStateOf<String?>(null) }

    val subtitle = when {
        m.live != null -> "Working…"
        m.typing.isNotEmpty() -> "typing…"
        m.silicon -> when (m.state) { "running" -> "Active"; "starting" -> "Starting…"; "paused" -> "Paused"; "stopped" -> "Stopped"; "crashed", "error", "failed" -> "Stopped working"; null -> null; else -> m.state?.replaceFirstChar { it.uppercase() } }
        m.group -> m.info?.members?.count { !it.pending && !it.deleted }?.let { "$it people" }
        else -> null
    }

    // Links and files in the thread open inside Beetle, in a sheet from the bottom, when Beetle can show them.
    val opener = rememberOpener(if (bubble) null else nav)
    CompositionLocalProvider(LocalOpener provides opener) {
    Box(Modifier.fillMaxSize()) {
    Column(
        Modifier.fillMaxSize()
            // Behind a held message everything blurs, the header and the composer too (Android 12+; before it, the dim alone).
            .then(held?.let { h ->
                Modifier.clearAndSetSemantics { }.graphicsLayer {
                    val r = 18.dp.toPx() * h.open.value.coerceIn(0f, 1f)
                    renderEffect = if (Build.VERSION.SDK_INT >= 31 && r >= 0.5f) BlurEffect(r, r, TileMode.Clamp) else null
                    clip = true
                }
            } ?: Modifier)
            .background(Ui.background).imePadding(),
    ) {
        TopBar(
            title = m.title, subtitle = subtitle, onBack = if (bubble) null else ({ nav.back() }),
            leading = { Avatar(m.who, size = 34.dp, group = m.group, modifier = Modifier.sharedFace(key)) },
            onTitle = { nav.go(Screen.Info(key)) },
        ) {
            if (m.silicon && m.live != null) IconButton(Ph.Stop, { m.stop() }, tint = Ui.danger, label = "Stop the reply")
            if (bubble) IconButton(Ph.ArrowsOut, { if (onExpand != null) onExpand() else context.startActivity(MainActivity.chatIntent(context, key)) }, label = "Open in Beetle")
            else {
                IconButton(Ph.Phone, { call() }, label = "Call")
                if (Build.VERSION.SDK_INT >= 30) IconButton(Ph.PictureInPicture, { float() }, label = "Float over other apps")
            }
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when {
                m.loading && m.entries.isEmpty() && m.outbox.isEmpty() -> Unit
                m.problem != null && m.entries.isEmpty() -> Empty(Ph.WarningCircle, "This chat can’t be read right now", m.problem, Modifier.align(Alignment.Center))
                items.isEmpty() -> Column(Modifier.align(Alignment.Center), horizontalAlignment = Alignment.CenterHorizontally) {
                    Avatar(m.who, size = 72.dp, group = m.group)
                    Text(m.title, style = Type.heading, modifier = Modifier.padding(top = 12.dp))
                    Text(if (m.silicon) "Say hello." else "No messages yet.", style = Type.small, modifier = Modifier.padding(top = 4.dp))
                }
            }
            LazyColumn(Modifier.fillMaxSize(), state = list, reverseLayout = true, contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 12.dp, vertical = 10.dp)) {
                items(items.asReversed(), key = { it.id }) { it ->
                    when (it) {
                        is Item.Day -> DayLine(it.text)
                        is Item.Divider -> DividerLine(it.text)
                        is Item.Msg -> MessageRow(
                            it.e, it.first, it.last, m.group, other, m::name, it.receipt,
                            onLong = { e, where -> if (held == null) { Feel.tick(context); held = Held(e.id, it.first, it.last, where) } },
                            // A picture or a video has its own viewer; any other file opens in the sheet (and is downloaded where the sheet can't take it).
                            onOpen = { a -> if (a.kind in listOf("image", "gif", "video")) viewing = a else if (!opener.file(a)) opener.download(a) },
                            selecting = sel.isNotEmpty(), picked = it.e.id in sel,
                            onPick = { e -> sel = if (e.id in sel) sel - e.id else sel + e.id },
                            onReact = { e, ask -> if (reactable(e)) { Feel.tick(context); m.react(e.id, ask) } },
                            onWho = { e -> Feel.tick(context); whoFor = e.id },
                            lifted = held?.id == it.e.id, onMoved = { where -> held?.let { h -> if (h.bounds != where) h.bounds = where } },
                            onEdited = { e -> e.code?.let { code -> editsOf = "${m.base}/chat/messages/${Api.enc(code)}/edits" } },
                        )
                        is Item.Work -> WorkLine(it.e)
                        is Item.Pending -> PendingRow(it.o, m::name, { m.retry(it.o) }, { m.discard(it.o) }, onOpen = { a -> if (a.kind in listOf("image", "gif", "video")) viewing = a })
                        is Item.Busy -> m.live?.let { l -> LiveRow(l, m.who) }
                        is Item.Stuck -> StuckRow(it.b) { opener.home() }
                        is Item.Typing -> TypingRow(it.names)
                    }
                }
                // Above the oldest message held, while there are earlier ones: where their reading shows.
                if (m.older != null) item(key = "older", contentType = "older") {
                    Box(Modifier.fillMaxWidth().height(40.dp), contentAlignment = Alignment.Center) {
                        if (m.olderLoading) CircularProgressIndicator(Modifier.size(16.dp).semantics { contentDescription = "Loading earlier messages" }, color = Ui.faint, strokeWidth = 1.5.dp)
                    }
                }
            }
            // Far up the thread: one press back to its end.
            if (farUp && held == null) Box(
                Modifier.align(Alignment.BottomEnd).padding(end = 12.dp, bottom = 10.dp).size(36.dp).shadow(4.dp, CircleShape).clip(CircleShape).background(Ui.background)
                    .border(1.dp, Ui.border, CircleShape).clickable(onClickLabel = "Go to the newest message", role = Role.Button) { scope.launch { list.scrollToItem(0) } }
                    .semantics { contentDescription = "Go to the newest message" },
                contentAlignment = Alignment.Center,
            ) { PhIcon(Ph.ArrowDown, size = 18.dp, tint = Ui.secondary) }
        }
        if (m.problem != null && m.entries.isNotEmpty()) {
            Text(m.problem!!, style = Type.small.copy(color = Ui.warning), modifier = Modifier.fillMaxWidth().background(Ui.amber.tint).padding(horizontal = 14.dp, vertical = 8.dp))
        }
        if (sel.isNotEmpty() && !recording) {
            SelectBar(
                picked.size, pickedActs(picked, features.dm),
                onCancel = { sel = emptySet() },
                onCopy = {
                    val words = copyAll(picked)
                    sel = emptySet()
                    scope.launch { clipboard.setClipEntry(ClipEntry(ClipData.newPlainText("Messages", words))) }
                },
                onForward = { forwarding = picked.mapNotNull { it.code } },
                onDelete = { deleting = picked.map { it.id } },
            )
        } else {
            // Someone else on this Beetle began this chat: keep it, or take it out of Beetle. Writing keeps it too.
            m.item?.takeIf { it.asksAnswer() }?.let { asked ->
                // Answered at once: the bar goes (or the chat does), and Beetle's refusal puts it back with its words.
                fun answer(run: suspend () -> Unit) {
                    val app = context.applicationContext
                    Beetle.scope.launch {
                        try { run() } catch (e: ApiError) { Toast.makeText(app, e.saying, Toast.LENGTH_LONG).show() }
                    }
                }
                RequestBar(
                    m.title,
                    onRemove = { answer { Beetle.repo.removeChat(asked.key) }; if (bubble) (context as? Activity)?.finish() else nav.back() },
                    onContinue = { answer { Beetle.repo.continueChat(asked) } },
                )
            }
            aboveComposer?.invoke()
            Composer(m, recording, recordStarted, onPlus = { plus = true }, onMic = { mic() }, focus = focus, onRecordDone = ::finishRecording)
        }
    }

    if (plus) Sheet({ plus = false }) {
        SheetItem(Ph.Camera, "Take photo") { plus = false; capture() }
        SheetItem(Ph.VideoCamera, "Record video") { plus = false; recordVideo() }
        SheetItem(Ph.Image, "Photos and videos") { plus = false; photos.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo)) }
        SheetItem(Ph.Paperclip, "File") { plus = false; files.launch(arrayOf("*/*")) }
        if (!m.guest) SheetItem(Ph.Briefcase, "Attach from Briefcase") {
            plus = false
            // The chosen file's link goes in where the caret is, as a word of its own.
            opener.pick { link ->
                val before = m.input.text.take(m.input.selection.start.coerceIn(0, m.input.text.length))
                m.insertText((if (before.isEmpty() || before.last().isWhitespace()) "" else " ") + link + " ")
            }
        }
        if (features.gifs) SheetItem(Ph.Gif, "GIF") { plus = false; gifs = "" }
        SheetItem(Ph.Smiley, "Emoji") { plus = false; emoji = true }
        SheetItem(Ph.Microphone, "Voice note") { plus = false; mic() }
    }
    gifs?.let { start -> GifSheet(start, onPick = { g -> gifs = null; m.attachGif(g) }, onDismiss = { gifs = null }) }
    // One of the carbon's own emoji is written by its name (":party: "), as the web chat writes it.
    if (emoji) EmojiSheet(onPick = { e, image -> m.insertText(if (image != null) "$e " else e) }, onDismiss = { emoji = false })
    reactingTo?.let { id ->
        EmojiSheet(title = "React", onDismiss = { reactingTo = null }, onPick = { e, image ->
            // A pick adds: one that is already theirs stays as it is.
            m.entries.firstOrNull { it.id == id }?.let { entry -> reactionTap(entry, e, image).takeIf { !it.remove }?.let { ask -> Feel.tick(context); m.react(id, ask) } }
            reactingTo = null
        })
    }
    whoFor?.let { id ->
        val e = m.entries.firstOrNull { it.id == id }
        if (e == null || e.reactions.isEmpty()) LaunchedEffect(id) { whoFor = null }
        else ReactionsSheet(e, onTakeBack = { r -> Feel.tick(context); m.react(id, ReactAsk(r.emoji, remove = true)); if (reactors(e).size <= 1) whoFor = null }, onDismiss = { whoFor = null })
    }
    if (models) Sheet({ models = false }, title = "Model") {
        val ms = m.models()
        ms.names.forEach { n ->
            SheetItem(if (n == (m.model ?: ms.default)) Ph.CheckCircle else Ph.Circle, n, if (n == ms.default) "Default" else null) { m.model = n; models = false }
        }
    }
    // A held message: the quick emoji above it, and under it what can be done with it (web/tab/tab.js
    // messageItems, in its order). What Silicon DM does (forward, edit, delete) is only offered for a message it holds.
    held?.let { h ->
        val e = m.entries.firstOrNull { it.id == h.id }
        LaunchedEffect(h, e == null) { if (e == null) held = null else h.show(reduced) }      // deleted meanwhile: nothing to hold
        if (e != null) {
            val acts = actsFor(e, features.dm)
            val items = buildList {
                if (Act.Reply in acts) add(MenuItem(Ph.ArrowBendUpLeft, "Reply") { m.startReply(e) })
                if (Act.Copy in acts) add(MenuItem(Ph.Copy, "Copy") {
                    // A silicon's words are copied as they read in the bubble, so they read the same pasted anywhere.
                    val words = copyable(e)
                    scope.launch { clipboard.setClipEntry(ClipEntry(ClipData.newPlainText("Message", words))) }
                })
                if (Act.Forward in acts) add(MenuItem(Ph.ArrowBendUpRight, "Forward") { forwarding = listOfNotNull(e.code) })
                if (Act.Edit in acts) add(MenuItem(Ph.PencilSimple, "Edit") { m.startEdit(e) })
                if (Act.Select in acts) add(MenuItem(Ph.CheckCircle, "Select") { focusManager.clearFocus(); sel = setOf(e.id) })
                if (e.reactions.isNotEmpty()) add(MenuItem(Ph.Smiley, "Reactions") { whoFor = e.id })
                e.attachments.firstOrNull { it.kind == "file" || it.kind == "image" || it.kind == "video" || (it.kind == "audio" && !it.voice) }?.let { a ->
                    add(MenuItem(Ph.DownloadSimple, "Save ${a.name.ifBlank { "file" }}") { opener.download(a) })
                }
                menuExtra?.invoke(e)?.let(::addAll)
                if (Act.Info in acts) {
                    add(MenuItem(Ph.Info, "Info", group = 1) { infoFor = e })
                    add(MenuItem(Ph.Code, "Inspect", group = 1) { inspecting = e })
                }
                if (Act.Delete in acts) add(MenuItem(Ph.Trash, "Delete", danger = true, group = 2) { deleting = listOf(e.id) })
            }
            MessageLift(
                h, e, senderOf(e, other, m::name), m::name, emoji = reactable(e), items = items, reduced = reduced,
                onReact = { ask -> Feel.tick(context); m.react(e.id, ask); letGo() },
                onMore = { reactingTo = e.id; letGo() },
                onClose = { letGo() },
            )
        }
    }
    }
    }
    OpenSheet(opener)
    editsOf?.let { path -> EditsSheet(path) { editsOf = null } }
    forwarding?.let { codes ->
        ForwardSheet(m.handle, if (m.silicon) null else m.cid, codes) { sent -> forwarding = null; if (sent) sel = emptySet() }
    }
    deleting?.let { ids ->
        DeleteSheet(ids.size, onYes = { deleting = null; m.remove(ids) }, onNo = { deleting = null })
    }
    infoFor?.let { e ->
        val from = if (e.role == "silicon") m.title else e.from?.label?.takeIf { it.isNotBlank() } ?: "Someone"
        InfoSheet(e, from) { infoFor = null }
    }
    inspecting?.let { e -> InspectSheet(m.base, e) { inspecting = null } }
    viewing?.let { a -> MediaViewer(a, { opener.download(a) }) { viewing = null } }
    if (share && m.handle != null) ShareSheet(m.handle, m.title) { share = false }
    if (floatAsk) {
        val notifications = Notifier.allowed(context)
        AskSheet(
            Ph.PictureInPicture, "Float chats over apps?",
            if (notifications) "A chat can stay on top of any app, as a bubble. Android asks you first: choose All conversations."
            else "A chat can stay on top of any app, as a bubble. Bubbles need Beetle’s notifications on first.",
            "Open settings",
            onYes = {
                floatAsk = false
                val intent = if (notifications && Build.VERSION.SDK_INT >= 30) Intent(Settings.ACTION_APP_NOTIFICATION_BUBBLE_SETTINGS) else Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                runCatching { context.startActivity(intent.putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)) }
            },
            onNo = { floatAsk = false },
        )
    }
    if (m.offerNotifications) NotifyAskSheet(
        onYes = {
            m.offerNotifications = false
            Beetle.prefs.notifyAsked = true
            if (Build.VERSION.SDK_INT >= 33) notifyAsk.launch(Manifest.permission.POST_NOTIFICATIONS) else Beetle.phone.checkIn(force = true)
        },
        onNo = { m.offerNotifications = false; Beetle.prefs.notifyAsked = true },
    )
}

/** Sharing a silicon: its invite link, through the phone's own share sheet. */
@Composable
fun ShareSheet(handle: String, name: String, onDismiss: () -> Unit) {
    val context = LocalContext.current
    var link by remember { mutableStateOf<String?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }
    val clipboard = LocalClipboard.current
    val scope = rememberCoroutineScope()
    LaunchedEffect(handle) {
        try {
            link = Beetle.api.post("/api/silicons/${Api.enc(handle)}/share", json("action" to "link")).jsonObject.str("link")
        } catch (e: ApiError) { problem = e.saying }
    }
    Sheet(onDismiss, title = "Share $name") {
        Text("Anyone with this link can talk to $name. They get a chat of their own; you see who joined.", style = Type.small, modifier = Modifier.padding(horizontal = 20.dp))
        val l = link
        if (l != null) {
            Text(l, style = Type.small.copy(color = Ui.ink), modifier = Modifier.padding(horizontal = 20.dp, vertical = 12.dp))
            SheetItem(Ph.Copy, "Copy link") { scope.launch { clipboard.setClipEntry(ClipEntry(ClipData.newPlainText("Invite link", l))) }; Toast.makeText(context, "Link copied", Toast.LENGTH_SHORT).show() }
            SheetItem(Ph.ShareNetwork, "Share…") {
                context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "Talk to $name on Beetle: $l"), "Share $name"))
            }
        } else if (problem != null) {
            Text(problem!!, style = Type.small.copy(color = Ui.danger), modifier = Modifier.padding(20.dp))
        } else {
            Box(Modifier.fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) { PhIcon(Ph.CircleNotch, tint = Ui.faint) }
        }
    }
}
