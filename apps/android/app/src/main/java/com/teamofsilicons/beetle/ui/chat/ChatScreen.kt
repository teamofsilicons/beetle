package com.teamofsilicons.beetle.ui.chat

import com.teamofsilicons.beetle.data.Who
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.ui.draw.shadow
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import com.teamofsilicons.beetle.custom.BannerStrip
import com.teamofsilicons.beetle.custom.ChatAction
import com.teamofsilicons.beetle.custom.ChatPanel
import com.teamofsilicons.beetle.custom.LocalChatLook
import com.teamofsilicons.beetle.custom.PanelHost
import com.teamofsilicons.beetle.custom.PanelSheet
import com.teamofsilicons.beetle.custom.glyphOr
import com.teamofsilicons.beetle.custom.inkColor
import com.teamofsilicons.beetle.custom.lookOf
import com.teamofsilicons.beetle.data.answerRequest
import com.teamofsilicons.beetle.data.asksAnswer
import com.teamofsilicons.beetle.open.of
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Shapes
import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.LocusId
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
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.viewmodel.compose.viewModel
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.MainActivity
import com.teamofsilicons.beetle.notify.InFront
import com.teamofsilicons.beetle.call.Calls
import com.teamofsilicons.beetle.conv.Sharing
import com.teamofsilicons.beetle.conv.Shortcuts
import com.teamofsilicons.beetle.conv.Shot
import com.teamofsilicons.beetle.conv.rememberCapture
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.notify.Notifier
import com.teamofsilicons.beetle.notify.ReplyReceiver
import com.teamofsilicons.beetle.open.LocalOpener
import com.teamofsilicons.beetle.open.OpenSheet
import com.teamofsilicons.beetle.open.rememberOpener
import androidx.compose.runtime.saveable.rememberSaveable
import com.teamofsilicons.beetle.ui.AskSheet
import com.teamofsilicons.beetle.data.Attachment
import com.teamofsilicons.beetle.data.CallCard
import com.teamofsilicons.beetle.data.CallLog
import com.teamofsilicons.beetle.data.Changes
import com.teamofsilicons.beetle.data.Entry
import com.teamofsilicons.beetle.data.Outgoing
import com.teamofsilicons.beetle.data.WorkRuns
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.number
import com.teamofsilicons.beetle.data.pinsNow
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.Empty
import com.teamofsilicons.beetle.ui.EmojiSheet
import com.teamofsilicons.beetle.ui.WriteKind
import com.teamofsilicons.beetle.ui.WriteSheet
import com.teamofsilicons.beetle.ui.IconButton
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.NotifyAskSheet
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Screen
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.SheetItem
import com.teamofsilicons.beetle.ui.CallBar
import com.teamofsilicons.beetle.ui.CallGoingBar
import com.teamofsilicons.beetle.ui.TopBar
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.doingOf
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
    data class Work(override val id: String, val turns: List<Entry>) : Item
    data class Rang(override val id: String, val call: CallCard) : Item
    data class Pending(override val id: String, val o: Outgoing) : Item
    data class Busy(override val id: String) : Item
    data class Stuck(override val id: String, val b: com.teamofsilicons.beetle.data.Blocked) : Item
    data class Typing(override val id: String, val names: Collection<String>) : Item
}

private fun sameRun(a: Entry, b: Entry): Boolean =
    a.role == b.role && (a.from?.id ?: "") == (b.from?.id ?: "") && When.sameDay(a.at, b.at) && When.minutesApart(a.at, b.at) < 5

/** A message someone went to, from a pin or a search: it stands out for a moment. */
@Composable
private fun Lit(on: Boolean, content: @Composable () -> Unit) {
    val back by androidx.compose.animation.animateColorAsState(if (on) Ui.accentSubtle else Ui.accentSubtle.copy(alpha = 0f), label = "lit")
    Box(Modifier.fillMaxWidth().background(back, Shapes.container)) { content() }
}

/** What the presses in a message's menu are counted as (count/Count.kt). */
private val COUNTED = mapOf(
    "Reply" to "message.reply", "Copy" to "message.copy", "Forward" to "message.forward", "Pin" to "message.pin", "Unpin" to "message.pin",
    "Edit" to "message.edit", "Select" to "message.select", "Info" to "message.info", "Delete" to "message.delete",
)

/** The bar of a chat request: who began it, and the two answers (web/tab: "wrote to you on Beetle"). */
@Composable
private fun RequestBar(name: String, said: String, no: String, yes: String, onRemove: () -> Unit, onContinue: () -> Unit, who: Who? = null) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 10.dp).padding(top = 6.dp).clip(Shapes.container).background(Ui.muted).padding(horizontal = 12.dp, vertical = 10.dp)) {
        Text(
            buildAnnotatedString { withStyle(SpanStyle(color = Ui.ink, fontWeight = FontWeight(600))) { append(name) }; append(" $said") },
            style = Type.small, maxLines = 2, overflow = TextOverflow.Ellipsis,
        )
        Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(no, onRemove, Modifier.weight(1f), look = Look.Secondary)
            Button(yes, onContinue, Modifier.weight(1f), look = Look.Accent)
        }
        com.teamofsilicons.beetle.trust.SayLine(who, Modifier.padding(top = 2.dp))
    }
}

/** A button a silicon put in the chat, wherever it is drawn. */
private class OwnButton(val id: String, val label: String, val icon: String?, val color: String?, val run: () -> Unit)

/** Its icon, or its words when it has none. */
@Composable
private fun OwnIcon(b: OwnButton, inBox: Boolean = false) {
    val ink = inkColor(b.color) ?: Ui.secondary
    val row = if (inBox) Shapes.box else null
    if (b.icon != null) IconButton(glyphOr(b.icon, Ph.SquaresFour), b.run, size = if (inBox) boxHeight() else 40.dp, shape = row ?: Shapes.avatar, tint = ink, label = b.label)
    else com.teamofsilicons.beetle.ui.Button(b.label, b.run, if (inBox) Modifier.height(boxHeight()) else Modifier, look = Look.Ghost, shape = row ?: Shapes.control)
}

/** [leaving]: the silicon's row is on its way out (see [LeavingLive]). */
private fun build(m: ChatModel, leaving: Boolean = false): List<Item> {
    val out = ArrayList<Item>()
    // A silicon that can't think says so where it would be working (ui/chat/Blocked.kt); the turns that
    // failed for it since the unanswered message give their own error lines up to that one line.
    val stuck = if (m.silicon) Stuck.over(m.blocked, m.live != null, m.outbox.any { !it.failed }, m.entries) else null
    val list = m.entries.filter { (it.bubbly || it.role == "divider" || (it.role == "silicon" && (it.steps.isNotEmpty() || it.errorText != null))) && stuck?.contains(it.id) != true }
    val lastMine = list.lastOrNull { it.mine && it.bubbly }?.id
    val used = HashSet<String>()
    var prevAt: String? = null
    // The calls, where they happened: one between two messages ends the run they are in (ui/chat/CallRow.kt).
    val calls = CallLog.among(m.calls.shown, list.map { it.at })
    fun rang(i: Int) = calls[i]?.forEach { c ->
        if (prevAt == null || !When.sameDay(prevAt, c.at)) out.add(Item.Day("day-${c.ringid}", When.dayLine(c.at)))
        prevAt = c.at
        out.add(Item.Rang("call-${c.ringid}", c))
    }
    for ((i, e) in list.withIndex()) {
        rang(i)
        // Said where its run began: what comes after has a day of its own when one went by meanwhile.
        val run = (out.lastOrNull() as? Item.Work)?.turns
        if (run != null && WorkRuns.together(run.last(), e)) { out[out.lastIndex] = Item.Work("w-${run[0].id}", run + e); continue }
        if (prevAt == null || !When.sameDay(prevAt, e.at)) out.add(Item.Day("day-${e.id}", When.dayLine(e.at)))
        prevAt = e.at ?: prevAt
        if (e.role == "divider") { out.add(Item.Divider("dv-${e.id}", e.text.ifBlank { "New session" })); continue }      // /new-session, say
        if (!e.bubbly) { if ("activity" !in m.custom.now.hidden || e.errorText != null) out.add(Item.Work("w-${e.id}", listOf(e))); continue }
        val before = list.getOrNull(i - 1)?.takeIf { it.bubbly && calls[i] == null }
        val after = list.getOrNull(i + 1)?.takeIf { it.bubbly && calls[i + 1] == null }
        val receipt = if (e.id == lastMine) when (e.status) { "read" -> "Read"; "delivered" -> "Delivered"; "sent" -> "Sent"; else -> null } else null
        out.add(Item.Msg(rowKey(e, used), e, before == null || !sameRun(before, e), after == null || !sameRun(e, after), receipt))
    }
    rang(list.size)
    m.outbox.forEach { if (it.nonce !in used) out.add(Item.Pending("o-${it.nonce}", it)) }
    if (m.live != null || (leaving && out.lastOrNull() is Item.Work)) out.add(Item.Busy("live")) else if (stuck != null) m.blocked?.let { out.add(Item.Stuck("stuck", it)) }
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
    // Signed in once more: the chat goes on with the new sign-in, with what was written in it.
    val signIn by Beetle.store.signIn.collectAsState()
    val m: ChatModel = viewModel(key = (signIn ?: return).chatKey(key)) { ChatModel(key) }
    val list = rememberLazyListState()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val clipboard = LocalClipboard.current
    val features by Beetle.repo.features.collectAsState()
    val apps by com.teamofsilicons.beetle.open.Apps.all.collectAsState()
    // Read only in the window they use: this one can be under a bubble, behind a call or beside another app.
    InFront(m) { m.front(it) }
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
    // The picker for writing, opened at one of its kinds, with the words a GIF is looked for by ("/gif cats").
    var picking by remember { mutableStateOf<Pair<WriteKind, String>?>(null) }
    var desk by remember { mutableStateOf<String?>(null) }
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
    // What is picked or held goes as Back does it; a page over this one is asked instead of it.
    com.teamofsilicons.beetle.ui.OnEsc {
        when {
            (!bubble && nav.top != Screen.Chat(key)) || held != null || sel.isNotEmpty() -> false
            recording -> { finishRecording(VoiceAction.Save); true }
            m.escape() -> true
            else -> { if (!bubble) nav.closed = key; false }
        }
    }
    // Screen lock/backgrounding keeps the chat composed. Leaving the chat saves the note.
    DisposableEffect(key) {
        onDispose { finishRecording(VoiceAction.Save) }
    }

    val photos = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(com.teamofsilicons.beetle.conv.ShareIntake.PER_MESSAGE)) { uris -> uris.forEach { m.attach(context, it) } }
    val files = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris -> uris.forEach { m.attach(context, it) } }
    val capture = rememberCapture(key) { uris -> uris.forEach { m.attach(context, it) } }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    fun record() {
        if (!lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) return
        if (recorder.start { finishRecording(VoiceAction.Save) }) { recording = true; recordStarted = recorder.startedAt } else Toast.makeText(context, "The microphone can’t be used right now.", Toast.LENGTH_SHORT).show()
    }
    val micAsk = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> if (ok) record() }
    fun mic() {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) record() else micAsk.launch(Manifest.permission.RECORD_AUDIO)
    }

    val notifyAsk = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { Beetle.phone.checkIn(force = true) }   // so silicons know at once
    fun call(video: Boolean = false) = com.teamofsilicons.beetle.count.Count.control(if (video) "chat.video" else "chat.call").let { Calls.open(context, key, m.title, m.who, m.group, video) }
    val films by Beetle.calls.video.collectAsState()
    LaunchedEffect(key) { Beetle.calls.askVideo(key) }

    var starting by remember { mutableStateOf(false) }

    // A command typed or picked runs here: some open a sheet, the call, or another page.
    LaunchedEffect(m.pendingCommand) {
        val (cmd, words) = m.pendingCommand ?: return@LaunchedEffect
        m.pendingCommand = null
        when (cmd.name) {
            "new-session" -> starting = true
            "call" -> call()
            "stop" -> m.stop()
            "model" -> { val names = m.models().names; if (words in names) { m.model = words; m.notice = "Replies use $words now." } else models = true }
            "gif" -> picking = WriteKind.Gif to words
            "sticker" -> picking = WriteKind.Sticker to ""
            "emoji" -> picking = WriteKind.Emoji to ""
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

    val leaving = remember(m) { LeavingLive() }
    val items by remember(m) { derivedStateOf { build(m, leaving.last != null) } }
    leaving.Follow(m.live)
    // What is pinned here: read when the chat opens, and again when a pin of a message on hand changes.
    var menu by remember { mutableStateOf(false) }
    var finding by remember { mutableStateOf<String?>(null) }
    var lit by remember { mutableStateOf<String?>(null) }
    var pinAt by remember(key) { mutableStateOf(0) }
    val pins = remember(key) { Paged { before -> "${ReplyReceiver.pathOf(key)}/chat/pins${before?.let { "?before=${com.teamofsilicons.beetle.net.Api.enc(it)}" }.orEmpty()}" } }
    val pinnedHere by remember(m) { derivedStateOf { m.entries.filter { it.pinned != null }.map { it.id } } }
    val pinned by remember(m, pins) { derivedStateOf { pinsNow(pins.items, m.entries) } }
    LaunchedEffect(pins, features.pins, m.loading, pinnedHere) { if (features.pins && !m.loading) { delay(400); pins.again() } }
    /** To a message of this chat, however far back, which then shows for a moment which one it is. */
    fun jump(id: String) {
        scope.launch {
            if (!m.reach(id)) { com.teamofsilicons.beetle.ui.Told.say("That message can’t be found right now."); return@launch }
            androidx.compose.runtime.withFrameNanos { }
            val at = items.asReversed().indexOfFirst { it is Item.Msg && it.e.id == id }
            if (at < 0) return@launch
            list.scrollToItem(at, -list.layoutInfo.viewportSize.height / 3)
            lit = id
            delay(1_600)
            if (lit == id) lit = null
        }
    }
    // Found from the group's own page (ui/GroupPage.kt): shown here.
    val sent = com.teamofsilicons.beetle.ui.JumpTo.at
    LaunchedEffect(sent, m.loading) { if (sent?.first == key && !m.loading) { com.teamofsilicons.beetle.ui.JumpTo.at = null; jump(sent.second) } }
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

    // At work for anyone, in Beetle's own few words; while it answers here the steps are in the chat already.
    val doing = doingOf(m.handle, m.state)
    val subtitle = when {
        m.live != null -> "Working…"
        m.typing.isNotEmpty() -> "typing…"
        doing != null -> doing.say
        m.silicon -> when (m.state) { "running" -> "Active"; "starting" -> "Starting…"; "paused" -> "Paused"; "stopped" -> "Stopped"; "crashed", "error", "failed" -> "Stopped working"; null -> null; else -> m.state?.replaceFirstChar { it.uppercase() } }
        m.group -> m.info?.number?.words
        else -> null
    }

    // Links and files in the thread open inside Beetle, in a sheet from the bottom, when Beetle can show them.
    val opener = rememberOpener(if (bubble) null else nav)
    // What a silicon made of this chat: its colours, what it left out, its buttons and its panels.
    val own = m.custom.now
    val look = remember(own.theme) { lookOf(own.theme) }
    fun shows(part: String) = part !in own.hidden
    // A call of this chat, opened from its card; and calling again from there, where the chat can be called at all.
    var past by remember { mutableStateOf<CallCard?>(null) }
    val rings = !bubble && shows("call") && apps.of("ring") != com.teamofsilicons.beetle.open.Apps.DENIED
    fun ringAgain(video: Boolean) = call(video = video && films[key] == true)
    var panel by rememberSaveable(key) { mutableStateOf<String?>(null) }
    fun host(p: ChatPanel) = PanelHost(
        m.custom, p.id, look.accent ?: Ui.accent, m::called, Beetle.repo.me.value?.account?.id.orEmpty(),
        opens = { panel = it }, sends = { m.say(it) }, link = { opener.link(it) }, close = { if (panel == p.id) panel = null },
    )
    fun act(a: ChatAction, message: String? = null) = when {
        a.opens != null -> panel = a.opens
        a.sends != null -> m.say(a.sends)
        else -> m.custom.press("action" to a.id, "message" to message)
    }
    // Two of its buttons are in sight at each place, the rest behind the menu that is there anyway.
    val tops = own.at("header").map { a -> OwnButton(a.id, a.label, a.icon, a.color) { act(a) } } +
        own.panels.filter { it.lone }.map { p -> OwnButton(p.id, p.title, p.icon ?: "squares-four", null) { panel = p.id } }
    val besides = own.at("composer").map { a -> OwnButton(a.id, a.label, a.icon, a.color) { act(a) } }
    // What somebody they blocked wrote in a group is folded, until it is opened.
    var unfolded by remember { mutableStateOf(emptySet<String>()) }
    LaunchedEffect(m.group) { if (m.group) com.teamofsilicons.beetle.trust.Trust.now.let { if (it.blocks == null) it.readBlocks() } }
    var reporting by remember { mutableStateOf<Entry?>(null) }
    CompositionLocalProvider(LocalOpener provides opener, LocalChatLook provides look) {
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
            .background(look.ground ?: Ui.background).imePadding(),
    ) {
        val ai = m.silicon && com.teamofsilicons.beetle.trust.aiOf(m.who)
        TopBar(
            mark = if (ai) ({ com.teamofsilicons.beetle.trust.AiMark() }) else null,
            title = m.title, subtitle = subtitle.takeIf { shows("status") }, working = m.live != null || (doing != null && m.typing.isEmpty()), onBack = if (bubble) null else ({ nav.back() }),
            leading = if (shows("avatar")) ({ Avatar(m.who, size = 34.dp, group = m.group, modifier = Modifier.sharedFace(key)) }) else null,
            onTitle = { nav.go(Screen.Info(key)) },
        ) {
            tops.take(2).forEach { OwnIcon(it) }
            if (m.silicon && m.live != null) IconButton(Ph.Stop, { m.stop() }, tint = Ui.danger, label = "Stop the reply")
            if (bubble) IconButton(Ph.ArrowsOut, { if (onExpand != null) onExpand() else context.startActivity(MainActivity.chatIntent(context, key)) }, label = "Open in Beetle")
            else {
                if (shows("call") && apps.of("ring") != com.teamofsilicons.beetle.open.Apps.DENIED) {
                    if (films[key] == true) IconButton(Ph.VideoCamera, { call(video = true) }, label = "Video call")
                    IconButton(Ph.Phone, { call() }, label = "Call")
                }
                IconButton(Ph.DotsThree, { menu = true }, label = "More")
            }
        }
        // With hardly any room over the keyboard, what is being written has all of it.
        val low = com.teamofsilicons.beetle.ui.lowOverKeyboard()
        // A bubble floats over other apps, and beside the list of chats the list has it.
        if (!low && !bubble && LocalConfiguration.current.screenWidthDp < 640) CallBar()
        // A call goes on in this group: they can come onto it at any time.
        val open by Beetle.calls.open.collectAsState()
        val onCall = Beetle.calls.now.collectAsState().value?.over == false
        if (!low && !onCall && m.group) open.firstOrNull { it.key == key }?.let { CallGoingBar(it) { call() } }
        if (!low && !bubble && m.silicon) com.teamofsilicons.beetle.ui.SiliconAskCards(m.who.id, nav)
        if (!low) own.banners.forEach { BannerStrip(it, host(it)) }
        if (!low && features.pins && pinned.isNotEmpty()) PinnedBar(pinned, pinAt, { e -> pinAt = (pinAt + 1).mod(pinned.size); jump(e.id) }) { finding = "pins" }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when {
                m.loading && m.entries.isEmpty() && m.outbox.isEmpty() -> Unit
                m.problem != null && m.entries.isEmpty() -> Empty(Ph.WarningCircle, "This chat can’t be read right now", m.problem, Modifier.align(Alignment.Center))
                items.isEmpty() -> Column(Modifier.align(Alignment.Center), horizontalAlignment = Alignment.CenterHorizontally) {
                    Avatar(m.who, size = 72.dp, group = m.group)
                    Text(m.title, style = Type.heading, modifier = Modifier.padding(top = 12.dp))
                    if (ai) com.teamofsilicons.beetle.trust.AiMark(Modifier.padding(top = 6.dp))
                    Text(if (m.silicon) "Say hello." else "No messages yet.", style = Type.small, modifier = Modifier.padding(top = 4.dp))
                }
            }
            LazyColumn(Modifier.fillMaxSize(), state = list, reverseLayout = true, contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 12.dp, vertical = 10.dp)) {
                items(items.asReversed(), key = { it.id }) { it ->
                    when (it) {
                        is Item.Day -> DayLine(it.text)
                        is Item.Divider -> DividerLine(it.text)
                        is Item.Msg -> if (m.group && !it.e.mine && it.e.id !in unfolded && com.teamofsilicons.beetle.trust.Trust.now.blocked(it.e.from?.id)) com.teamofsilicons.beetle.trust.Folded(it.e.from?.label ?: "someone") { unfolded = unfolded + it.e.id } else Lit(it.e.id == lit) { MessageRow(
                            it.e, it.first, it.last, m.group, other, m::name, it.receipt,
                            onLong = { e, where -> if (held == null) { Feel.tick(context); held = Held(e.id, it.first, it.last, where) } },
                            // A picture or a video has its own viewer; any other file opens in the sheet (and is downloaded where the sheet can't take it).
                            onOpen = { a -> if (a.sticker != null) desk = a.sticker.pack.takeIf { features.stickerPacks && it.isNotBlank() } else if (a.kind in listOf("image", "gif", "video")) viewing = a else if (!opener.file(a)) opener.download(a) },
                            selecting = sel.isNotEmpty(), picked = it.e.id in sel,
                            onPick = { e -> sel = if (e.id in sel) sel - e.id else sel + e.id },
                            onReact = { e, ask -> if (reactable(e)) { Feel.tick(context); m.react(e.id, ask) } },
                            onWho = { e -> Feel.tick(context); whoFor = e.id },
                            lifted = held?.id == it.e.id, onMoved = { where -> held?.let { h -> if (h.bounds != where) h.bounds = where } },
                            onEdited = { e -> e.code?.let { code -> editsOf = "${m.base}/chat/messages/${Api.enc(code)}/edits" } },
                            trouble = m.trouble(it.e.id), onRetry = { c -> Changes.retry(c.id) }, onUndo = { c -> Changes.undo(c.id) },
                        ) }
                        is Item.Work -> WorkLine(it.turns, again = it.turns.singleOrNull()?.let(m::askedBefore)?.let { text -> { m.again(text) } })
                        is Item.Rang -> CallRow(it.call, features.joinCall, if (rings) ({ ringAgain(it.call.video && it.call.how != "going") }) else null) { focusManager.clearFocus(); past = it.call }
                        is Item.Pending -> PendingRow(it.o, m::name, { m.retry(it.o) }, { m.discard(it.o) }, onOpen = { a -> if (a.sticker == null && a.kind in listOf("image", "gif", "video")) viewing = a })
                        is Item.Busy -> leaving.Row(m.live, m.who)
                        is Item.Stuck -> StuckRow(it.b, m.title) { opener.home() }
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
                Modifier.align(Alignment.BottomEnd).padding(end = 6.dp, bottom = 10.dp).size(boxHeight()).shadow(4.dp, Shapes.box).clip(Shapes.box).background(Ui.background)
                    .border(1.dp, Ui.border, Shapes.box).clickable(onClickLabel = "Go to the newest message", role = Role.Button) { scope.launch { list.scrollToItem(0) } }
                    .semantics { contentDescription = "Go to the newest message" },
                contentAlignment = Alignment.Center,
            ) { PhIcon(Ph.ArrowDown, size = 20.dp, tint = Ui.secondary) }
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
                    m.title, "wrote to you on Beetle", "Remove from Beetle", "Continue chat",
                    onRemove = { answer { Beetle.repo.removeChat(asked.key) }; if (bubble) (context as? Activity)?.finish() else nav.back() },
                    onContinue = { answer { Beetle.repo.continueChat(asked) } }, who = m.who.takeIf { !m.group },
                )
            }
            // Someone who is not in the contacts wrote: they can be read first, and hear nothing of it. Writing back lets them in too.
            m.asked?.let { asked ->
                RequestBar(
                    m.title, "isn’t in your contacts", "Decline", "Accept",
                    onRemove = { answerRequest(asked, false); if (bubble) (context as? Activity)?.finish() else nav.back() },
                    onContinue = { answerRequest(asked, true) },
                    who = asked.with ?: m.who,
                )
            }
            if (!m.group && m.item?.blocked == true) { com.teamofsilicons.beetle.trust.BlockedBar(m.who.id, m.title); return@Column }
            aboveComposer?.invoke()
            val behind = shows("attach") || shows("emoji") || ((features.gifs || features.stickers) && shows("gif")) || besides.size > 2
            Composer(
                m, recording, recordStarted, onPlus = if (behind) ({ plus = true }) else null, onMic = if (shows("voice")) ({ mic() }) else null,
                focus = focus, tools = { besides.take(2).forEach { OwnIcon(it, inBox = true) } }, onRecordDone = ::finishRecording,
            )
        }
    }

    panel?.let { id ->
        val p = own.panel(id)
        // It may be gone in the interface as it is now: then so is its sheet.
        if (p == null) LaunchedEffect(id, own) { panel = null } else PanelSheet(p, host(p), own.group) { panel = null }
    }

    if (menu) Sheet({ menu = false }) {
        tops.drop(2).forEach { b -> SheetItem(glyphOr(b.icon, Ph.SquaresFour), b.label) { menu = false; b.run() } }
        if (features.search) SheetItem(Ph.MagnifyingGlass, "Search") { menu = false; finding = "search" }
        if (features.shared) SheetItem(Ph.Images, "Shared files") { menu = false; finding = "shared" }
        if (features.pins) SheetItem(Ph.PushPin, "Pinned messages") { menu = false; finding = "pins" }
        m.item?.let { i -> SheetItem(if (i.muted) Ph.Bell else Ph.BellSlash, if (i.muted) "Unmute" else "Mute") { menu = false; Beetle.repo.mute(key, !i.muted) } }
        if (Build.VERSION.SDK_INT >= 30) SheetItem(Ph.PictureInPicture, "Float over other apps") { menu = false; float() }
        SheetItem(Ph.Info, "Chat info") { menu = false; nav.go(Screen.Info(key)) }
    }
    past?.let { c -> CallPastSheet(c, m.title, if (rings) ({ video -> past = null; ringAgain(video) }) else null) { past = null } }
    when (finding) {
        "search" -> SearchSheet(ReplyReceiver.pathOf(key), m.title, { finding = null; jump(it.id) }) { finding = null }
        "pins" -> PinsSheet(pins, pinned, m.title, { finding = null; jump(it.id) }, { m.pin(it, false) }) { finding = null }
        "shared" -> SharedSheet(ReplyReceiver.pathOf(key), m.title, { _, s ->
            finding = null
            val a = s.file
            when {
                s.link != null -> Links.open(context, s.link)
                a == null -> Unit
                s.picture -> viewing = a
                !opener.file(a) -> opener.download(a)
            }
        }, { finding = null; jump(it.id) }) { finding = null }
    }

    if (plus) Sheet({ plus = false }) {
        besides.drop(2).forEach { b -> SheetItem(glyphOr(b.icon, Ph.SquaresFour), b.label) { plus = false; b.run() } }
        // The chosen file's link goes in where the caret is, as a word of its own.
        fun put(link: String) {
            val before = m.input.text.take(m.input.selection.start.coerceIn(0, m.input.text.length))
            m.insertText((if (before.isEmpty() || before.last().isWhitespace()) "" else " ") + link + " ")
        }
        PlusGrid(Plus.entries.filter {
            when (it) {
                Plus.Photos, Plus.File, Plus.Camera, Plus.Video -> shows("attach")
                Plus.Briefcase -> shows("attach") && !m.guest && apps.of("briefcase") != com.teamofsilicons.beetle.open.Apps.DENIED
                Plus.Document -> shows("attach") && !m.guest && apps.apps["write"]?.state == "allowed"
                Plus.Table -> shows("attach") && !m.guest && apps.apps["calc"]?.state == "allowed"
                Plus.Gif -> features.gifs && shows("gif")
                Plus.Sticker -> features.stickers && shows("gif")
                Plus.Voice -> shows("voice")
                Plus.Emoji -> shows("emoji")
            }
        }) {
            plus = false
            when (it) {
                Plus.Photos -> photos.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo))
                Plus.File -> files.launch(arrayOf("*/*"))
                Plus.Camera -> capture(Shot.Photo)
                Plus.Video -> capture(Shot.Video)
                Plus.Briefcase -> opener.pick(::put)
                Plus.Document, Plus.Table -> scope.launch {
                    try { makeDoc(it == Plus.Table).let { link -> put(link); opener.link(link) } } catch (e: ApiError) { Toast.makeText(context, e.saying, Toast.LENGTH_LONG).show() }
                }
                Plus.Gif -> picking = WriteKind.Gif to ""
                Plus.Sticker -> picking = WriteKind.Sticker to ""
                Plus.Voice -> mic()
                Plus.Emoji -> picking = WriteKind.Emoji to ""
            }
        }
    }
    if (starting) com.teamofsilicons.beetle.ui.AskSheet(Ph.NotePencil, "Start fresh?", "${m.title} starts over with a clear head. The messages stay here.", "Start fresh", { starting = false; m.fresh() }, { starting = false })
    picking?.let { (start, words) ->
        // What was asked for by its command is there too, though a page hides it from the plus.
        val kinds = WriteKind.entries.filter { it == start || when (it) { WriteKind.Emoji -> shows("emoji"); WriteKind.Gif -> features.gifs && shows("gif"); WriteKind.Sticker -> features.stickers && shows("gif") } }
        WriteSheet(
            start, kinds, search = words, onDismiss = { picking = null },
            // One of the carbon's own emoji is written by its name (":party: "), as the web chat writes it.
            onEmoji = { e, image -> m.insertText(if (image != null) "$e " else e) },
            onGif = { g -> picking = null; m.attachGif(g) },
            onSticker = { s -> picking = null; m.sticker(s) },
            onStickerAsk = if (features.stickerPacks) { ask -> picking = null; desk = ask } else null,
        )
    }
    // A new sticker, or a pack's page. One that was made waits in the picker, open at its pack.
    desk?.let { StickerDesk(it, onMade = { desk = null; picking = WriteKind.Sticker to "" }) { desk = null } }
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
            val acts = actsFor(e, features.dm, features.pins)
            val items = buildList {
                if (Act.Reply in acts) add(MenuItem(Ph.ArrowBendUpLeft, "Reply") { m.startReply(e) })
                if (Act.Copy in acts) add(MenuItem(Ph.Copy, "Copy") {
                    // A silicon's words are copied as they read in the bubble, so they read the same pasted anywhere.
                    val words = copyable(e)
                    scope.launch { clipboard.setClipEntry(ClipEntry(ClipData.newPlainText("Message", words))) }
                })
                if (Act.Forward in acts) add(MenuItem(Ph.ArrowBendUpRight, "Forward") { forwarding = listOfNotNull(e.code) })
                if (Act.Pin in acts) add(if (e.pinned == null) MenuItem(Ph.PushPin, "Pin") { m.pin(e, true) } else MenuItem(Ph.PushPinSlash, "Unpin") { m.pin(e, false) })
                if (Act.Edit in acts) add(MenuItem(Ph.PencilSimple, "Edit") { m.startEdit(e) })
                if (Act.Select in acts) add(MenuItem(Ph.CheckCircle, "Select") { focusManager.clearFocus(); sel = setOf(e.id) })
                if (e.reactions.isNotEmpty()) add(MenuItem(Ph.Smiley, "Reactions") { whoFor = e.id })
                e.attachments.firstOrNull { it.kind == "file" || it.kind == "image" || it.kind == "video" || (it.kind == "audio" && !it.voice) }?.let { a ->
                    add(MenuItem(Ph.DownloadSimple, "Save ${a.name.ifBlank { "file" }}") { opener.download(a) })
                }
                e.attachments.firstOrNull()?.sticker?.pack?.takeIf { features.stickerPacks && it.isNotBlank() }?.let { p -> add(MenuItem(Ph.Sticker, "Sticker pack") { desk = p }) }
                menuExtra?.invoke(e)?.let(::addAll)
                own.at("message").forEach { a -> add(MenuItem(glyphOr(a.icon, Ph.Circle), a.label) { act(a, e.id) }) }
                if (Act.Info in acts) {
                    add(MenuItem(Ph.Info, "Info", group = 1) { infoFor = e })
                    add(MenuItem(Ph.Code, "Inspect", group = 1) { inspecting = e })
                }
                if (Act.Report in acts) add(MenuItem(Ph.Flag, "Report", danger = true, group = 2) { reporting = e })
                if (Act.Delete in acts) add(MenuItem(Ph.Trash, "Delete", danger = true, group = 2) { deleting = listOf(e.id) })
            }
            MessageLift(
                h, e, senderOf(e, other, m::name), m::name, emoji = reactable(e), items = items.map { i -> COUNTED[i.label]?.let { name -> i.copy(run = { com.teamofsilicons.beetle.count.Count.control(name); i.run() }) } ?: i }, reduced = reduced,
                onReact = { ask -> Feel.tick(context); com.teamofsilicons.beetle.count.Count.control("message.react"); m.react(e.id, ask); letGo() },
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
    reporting?.let { e -> com.teamofsilicons.beetle.trust.ReportSheet(com.teamofsilicons.beetle.trust.About.message(if (m.silicon) key else m.cid ?: key, e.id)) { reporting = null } }
    deleting?.let { ids ->
        DeleteSheet(ids.size, m.title.takeIf { m.silicon }, onYes = { deleting = null; m.remove(ids) }, onNo = { deleting = null })
    }
    infoFor?.let { e ->
        val from = if (e.role == "silicon") m.title else e.from?.label?.takeIf { it.isNotBlank() } ?: "Someone"
        InfoSheet(e, from) { infoFor = null }
    }
    inspecting?.let { e -> InspectSheet(m.base, e) { inspecting = null } }
    viewing?.let { a -> MediaViewer(a, { opener.download(a) }) { viewing = null } }
    if (share && m.handle != null) { val ours = Beetle.repo.silicons.collectAsState().value.firstOrNull { it.handle == m.handle && it.org != null }; if (ours != null) com.teamofsilicons.beetle.org.LetInSheet(ours, nav) { share = false } else ShareSheet(m.handle, m.title) { share = false } }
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
