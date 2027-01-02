package com.teamofsilicons.beetle.ask

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.widget.Toast
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key as keyed
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.compose.runtime.key
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.MainActivity
import com.teamofsilicons.beetle.data.RailItem
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.BeetleTheme
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Dots
import com.teamofsilicons.beetle.ui.IconButton
import com.teamofsilicons.beetle.ui.InfoScreen
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Screen
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.SheetItem
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.chat.MenuItem
import com.teamofsilicons.beetle.ui.chat.ChatModel
import com.teamofsilicons.beetle.ui.chat.ChatScreen
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

/**
 * A silicon's chat, over whatever is on screen: the phone's assistant (long-press power), "Ask
 * Beetle" on text selected in any app (with Replace where the text can be changed), the Quick
 * Settings tile, the launcher's shortcut and the widget. It is the same chat as in the app
 * ([ChatScreen] and its [ChatModel]), in a sheet: its whole history, live, with the chat's own composer.
 */
class AskActivity : com.teamofsilicons.beetle.notify.FrontWindow() {
    override val escLeaves get() = true
    private val model: AskModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(statusBarStyle = SystemBarStyle.auto(0, 0), navigationBarStyle = SystemBarStyle.light(0, 0))
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) model.start(intent)
        setContent {
            // Another account can come on screen under it: then it asks that one's silicons.
            val now by Beetle.accounts.now.collectAsState()
            BeetleTheme { key(now) {
                AskScreen(
                    model,
                    onClose = { finish() },
                    onReplace = { text -> setResult(RESULT_OK, Intent().putExtra(Intent.EXTRA_PROCESS_TEXT, text)); finish() },
                    onOpen = { key -> startActivity(MainActivity.chatIntent(this, key)); finish() },
                )
            } }
        }
    }

    override fun onUserInteraction() {
        super.onUserInteraction()
        Beetle.here.touch()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        model.start(intent)
    }

    override fun finish() {
        super.finish()
        if (Build.VERSION.SDK_INT >= 34) overrideActivityTransition(OVERRIDE_TRANSITION_CLOSE, 0, android.R.anim.fade_out)
    }

    companion object {
        const val ACTION = "com.teamofsilicons.beetle.ASK"
        private const val FROM = "from"
        private const val KEY = "key"
        private const val VOICE = "voice"
        const val FROM_TILE = "tile"
        const val FROM_SHORTCUT = "shortcut"
        const val FROM_WIDGET = "widget"

        /** The sheet, with [key]'s chat (else the usual silicon's); with [voice] it starts listening. */
        fun intent(context: Context, from: String, key: String? = null, voice: Boolean = false): Intent = Intent(context, AskActivity::class.java)
            .setAction(if (voice) "$ACTION.VOICE" else ACTION).putExtra(FROM, from).putExtra(KEY, key).putExtra(VOICE, voice)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }

    /** What the sheet was summoned for, and the listening an assistant does. The chat itself is the [ChatModel]'s. */
    class AskModel : ViewModel() {
        /** Each summoning, counted: a new one (while the sheet is still up) listens or takes the keyboard again. */
        var summon by mutableIntStateOf(0)
            private set
        var voiceFirst by mutableStateOf(false)
        /** The chat in the sheet. */
        var key by mutableStateOf<String?>(null)
            private set
        var loaded by mutableStateOf(false)
            private set
        /** Text selected in another app, and whether it can be changed there. */
        var selection by mutableStateOf<String?>(null)
            private set
        var replaceable by mutableStateOf(false)
            private set
        /** The last quick ask was a rewrite: its answer is the text to put back. */
        var rewriting by mutableStateOf(false)
        var listening by mutableStateOf(false)
            private set
        /** The composer should take the cursor (and bring the keyboard). */
        var wantsKeys by mutableStateOf(false)
        var notice by mutableStateOf<String?>(null)
        private var recognizer: SpeechRecognizer? = null

        // The selection as it was put into a chat's composer, to take it out again if it was never touched.
        private var quotedIn: String? = null
        private var quotedText: String? = null
        private var draftBefore = ""

        fun start(intent: Intent) {
            val from = when (intent.action) {
                Intent.ACTION_ASSIST -> "assist"
                Intent.ACTION_PROCESS_TEXT -> "text"
                else -> intent.getStringExtra(FROM) ?: "app"
            }
            selection = if (from == "text") intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString()?.trim()?.take(8000)?.ifEmpty { null } else null
            replaceable = from == "text" && !intent.getBooleanExtra(Intent.EXTRA_PROCESS_TEXT_READONLY, false)
            rewriting = false
            quotedIn = null
            quotedText = null
            voiceFirst = from == "assist" || intent.getBooleanExtra(VOICE, false)
            val wanted = intent.getStringExtra(KEY)
            viewModelScope.launch {
                if (Beetle.repo.signedIn) {
                    // The sheet can be the first thing of Beetle's to run since the phone started.
                    if (Beetle.repo.me.value == null && Beetle.repo.load()) Beetle.repo.startFeed()
                    if (Beetle.repo.rail.value.items.isEmpty()) Beetle.repo.loadRail()
                }
                key = (wanted?.let { Beetle.repo.item(it) } ?: Ask.defaultSilicon())?.key ?: key
                loaded = true
                summon += 1
            }
        }

        fun pick(item: RailItem) {
            if (item.key == key) return
            stopListening()
            key = item.key
            Ask.pick(item)
            Feel.tick()
        }

        // ---------- selected text ----------

        /** The selection goes into the composer as a quote, for the carbon to add what they ask about it. */
        fun quote(chat: ChatModel) {
            val sel = selection ?: return
            if (quotedIn == chat.key) return
            val draft = chat.input.text
            val text = (if (draft.isBlank()) "" else draft.trimEnd() + "\n\n") + quoted(sel) + "\n\n"
            draftBefore = draft
            quotedIn = chat.key
            quotedText = text
            chat.edited(TextFieldValue(text, TextRange(text.length)))
        }

        /** Leaving a chat whose quote was never touched: it is not left behind as a draft. */
        fun unquote(chat: ChatModel) {
            if (quotedIn != chat.key) return
            if (chat.input.text == quotedText) chat.edited(TextFieldValue(draftBefore, TextRange(draftBefore.length)))
            quotedIn = null
            quotedText = null
        }

        /** A quick ask about the selection: sent as a message of the chat, the selection quoted under it. */
        fun ask(chat: ChatModel, words: String, rewrite: Boolean) {
            val sel = selection ?: return
            // A rewrite goes back into the other app's text box, so the answer must be the text alone.
            val text = words + (if (rewrite) "${if (words.endsWith('.')) " " else ". "}Reply with only the rewritten text, nothing before or after it." else "") + "\n\n" + quoted(sel)
            rewriting = rewrite
            quotedIn = chat.key
            quotedText = null
            chat.edited(TextFieldValue(text, TextRange(text.length)))
            chat.send()
        }

        // ---------- speaking ----------

        fun canDictate(context: Context) = SpeechRecognizer.isRecognitionAvailable(context)

        /**
         * Dictation, as an assistant listens: the words show in the chat's composer as they are heard,
         * and go as a message of the chat when the carbon stops speaking.
         */
        fun listen(context: Context, chat: ChatModel) {
            recognizer?.destroy()
            val r = if (Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(context)) SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
            else SpeechRecognizer.createSpeechRecognizer(context)
            recognizer = r
            fun heard(b: Bundle?) = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim().orEmpty()
            r.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) { Feel.tick() }
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onError(error: Int) {
                    if (recognizer !== r) return
                    listening = false
                    wantsKeys = true
                    if (error != SpeechRecognizer.ERROR_NO_MATCH && error != SpeechRecognizer.ERROR_SPEECH_TIMEOUT && error != SpeechRecognizer.ERROR_CLIENT) notice = "Couldn’t hear that. Try again, or type."
                }
                override fun onResults(results: Bundle?) {
                    if (recognizer !== r) return
                    listening = false
                    val words = heard(results)
                    if (words.isEmpty()) { wantsKeys = true; return }
                    chat.edited(TextFieldValue(words, TextRange(words.length)))
                    chat.send()
                }
                override fun onPartialResults(partial: Bundle?) {
                    if (recognizer !== r || !listening) return
                    val words = heard(partial)
                    if (words.isNotEmpty()) chat.edited(TextFieldValue(words, TextRange(words.length)))
                }
                override fun onEvent(eventType: Int, params: Bundle?) {}
            })
            listening = true
            r.startListening(
                Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                    .putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName),
            )
        }

        /** Stops hearing; what was heard so far stays in the composer, to change or send by hand. */
        fun stopListening() {
            if (!listening) return
            recognizer?.cancel()
            listening = false
            wantsKeys = true
        }

        override fun onCleared() {
            recognizer?.destroy()
            recognizer = null
            super.onCleared()
        }
    }
}

private fun quoted(selection: String): String = selection.lines().joinToString("\n") { "> $it" }

/** An answer as text to put back: without a code fence or quotes wrapped around all of it. */
internal fun plain(answer: String): String {
    var t = answer.trim()
    Regex("^```[\\w-]*\\n([\\s\\S]*?)\\n```$").find(t)?.let { t = it.groupValues[1].trim() }
    if (t.length > 1 && ((t.first() == '"' && t.last() == '"') || (t.first() == '“' && t.last() == '”'))) t = t.substring(1, t.length - 1).trim()
    return t
}

private val QUICK = listOf("Explain this", "Summarize this", "What should I reply?", "Translate to English")
private val QUICK_EDIT = listOf("Fix the grammar", "Make it shorter", "Make it friendlier", "Make it more formal")

private val quiet: Modifier
    @Composable get() = Modifier.clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {}

@Composable
private fun AskScreen(m: AskActivity.AskModel, onClose: () -> Unit, onReplace: (String) -> Unit, onOpen: (String) -> Unit) {
    val context = LocalContext.current
    val signIn by Beetle.store.signIn.collectAsState()
    val rail by Beetle.repo.rail.collectAsState()
    val silicons = remember(rail) { Ask.silicons() }
    var shown by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { shown = true }
    LaunchedEffect(m.notice) {
        val n = m.notice ?: return@LaunchedEffect
        Toast.makeText(context, n, Toast.LENGTH_SHORT).show()
        m.notice = null
    }

    val scrim by animateFloatAsState(if (shown) 0.32f else 0f, tween(220), label = "scrim")
    Box(
        Modifier.fillMaxSize().background(Color.Black.copy(alpha = scrim))
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { onClose() }
            .statusBarsPadding(),
    ) {
        AnimatedVisibility(
            visible = shown,
            modifier = Modifier.align(Alignment.BottomCenter),
            enter = slideInVertically(spring(dampingRatio = 0.86f, stiffness = 420f)) { it / 3 } + fadeIn(tween(160)),
        ) {
            val key = m.key
            when {
                signIn == null -> Note("Sign in to Beetle first", "Then any of your silicons can be asked from here.") {
                    Button("Open Beetle", { context.startActivity(MainActivity.chatIntent(context, null)); onClose() }, look = Look.Primary)
                }
                !m.loaded -> Box(Modifier.fillMaxWidth().clip(Shapes.sheet).background(Ui.background).then(quiet).navigationBarsPadding().padding(36.dp), contentAlignment = Alignment.Center) { Dots() }
                key == null -> Note("No silicons yet", "Make one in Beetle, or open a silicon someone shared with you.") {
                    Button("Open Beetle", { context.startActivity(MainActivity.chatIntent(context, null)); onClose() }, look = Look.Secondary)
                }
                else -> ChatSheet(m, key, silicons, onClose, onReplace, onOpen)
            }
        }
    }
}

/** The sheet when there is no chat to show: a line, what to do about it, and a way into Beetle. */
@Composable
private fun Note(title: String, text: String, action: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth().clip(Shapes.sheet).background(Ui.background).then(quiet).navigationBarsPadding().padding(horizontal = 20.dp, vertical = 20.dp)) {
        Text(title, style = Type.title)
        Text(text, style = Type.small, modifier = Modifier.padding(top = 4.dp, bottom = 14.dp))
        action()
    }
}

/**
 * The chat in its sheet: about four fifths of the screen, all of it (under the status bar) while the
 * keyboard is up. Above it a handle to pull it away by, and the silicons to switch between.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ChatSheet(
    m: AskActivity.AskModel, key: String, silicons: List<RailItem>,
    onClose: () -> Unit, onReplace: (String) -> Unit, onOpen: (String) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val keyboard = LocalSoftwareKeyboardController.current
    // The very ChatModel the chat's screen uses (the same owner, the same key).
    val owner by Beetle.store.signIn.collectAsState()
    val chat: ChatModel = viewModel(key = (owner ?: return).chatKey(key)) { ChatModel(key) }
    val nav = remember(key) { Nav(Screen.Chat(key)) }
    BackHandler(enabled = nav.stack.size > 1) { nav.back() }
    val focus = remember(key) { FocusRequester() }

    val tall by animateFloatAsState(if (WindowInsets.isImeVisible) 1f else 0.8f, spring(dampingRatio = 0.9f, stiffness = 380f), label = "tall")
    val pull = remember { Animatable(0f) }
    val away = with(LocalDensity.current) { 110.dp.toPx() }

    // Summoned: an assistant listens at once (when it may use the microphone and nothing is half
    // written); selected text is quoted in the composer; otherwise the keyboard is ready.
    val askMic = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok && chat.input.text.isBlank()) m.listen(context, chat) else m.wantsKeys = true
    }
    LaunchedEffect(key, m.summon) {
        m.quote(chat)
        val speak = m.voiceFirst && m.selection == null && chat.input.text.isBlank() && m.canDictate(context)
        val mayListen = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        when {
            !speak -> m.wantsKeys = true
            mayListen -> m.listen(context, chat)
            else -> askMic.launch(Manifest.permission.RECORD_AUDIO)      // the first time; the phone stops asking once it is refused
        }
        m.voiceFirst = false
    }
    DisposableEffect(key) { onDispose { m.unquote(chat) } }
    LaunchedEffect(m.wantsKeys, nav.top) {
        if (!m.wantsKeys || nav.top !is Screen.Chat) return@LaunchedEffect
        withFrameNanos { }
        runCatching { focus.requestFocus() }
        keyboard?.show()
        m.wantsKeys = false
    }

    // What the carbon asked from this sheet since it was summoned, and the silicon's newest answer to it.
    val sentBefore = rememberSaveable(key, m.summon) { chat.lastSent.orEmpty() }
    val asked = chat.lastSent?.takeIf { it != sentBefore }
    val answer by remember(key, asked) {
        derivedStateOf {
            val at = if (asked == null) -1 else chat.entries.indexOfFirst { it.nonce == asked }
            if (at < 0) null else chat.entries.drop(at + 1).lastOrNull { it.role == "silicon" && it.text.isNotBlank() }
        }
    }
    val canReplace = m.replaceable && m.selection != null

    Column(
        Modifier.fillMaxWidth().fillMaxHeight(tall).offset { IntOffset(0, pull.value.roundToInt()) }
            .clip(Shapes.sheet).background(Ui.background).then(quiet),
    ) {
        Column(
            Modifier.fillMaxWidth().draggable(
                rememberDraggableState { d -> scope.launch { pull.snapTo((pull.value + d).coerceAtLeast(0f)) } }, Orientation.Vertical,
                onDragStopped = { if (pull.value > away) onClose() else pull.animateTo(0f, spring(dampingRatio = 0.8f, stiffness = 500f)) },
            ),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Box(Modifier.padding(top = 8.dp, bottom = 4.dp).size(36.dp, 4.dp).clip(CircleShape).background(Ui.border))
            // Who is asked: the silicons as faces, the one in the sheet ringed.
            if (silicons.size > 1) Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 14.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                silicons.forEach { item ->
                    val on = item.key == key
                    Box(
                        Modifier.clip(Shapes.avatar).border(2.dp, if (on) Ui.accent else Color.Transparent, Shapes.avatar).clickable(onClickLabel = "Ask ${item.title}") { m.pick(item) }.padding(4.dp),
                    ) { Avatar(item.who, size = 30.dp) }
                }
            }
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            keyed(key) {
                when (val s = nav.top) {
                    is Screen.Info -> InfoScreen(s.key, nav)
                    else -> ChatScreen(
                        key, nav, bubble = true,
                        onExpand = { onOpen(key) },
                        composerFocus = focus,
                        aboveComposer = {
                            if (m.listening) Listening { m.stopListening() }
                            if (m.selection != null && asked == null) Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                (if (m.replaceable) QUICK_EDIT + QUICK.take(2) else QUICK).forEach { q ->
                                    Text(
                                        q, style = Type.small.copy(color = Ui.ink),
                                        modifier = Modifier.clip(Shapes.avatar).border(1.dp, Ui.border, Shapes.avatar).clickable { m.ask(chat, q, rewrite = q in QUICK_EDIT) }.padding(horizontal = 12.dp, vertical = 7.dp),
                                    )
                                }
                            }
                            // The silicon answered what was asked about text that can be changed: its answer can take the text's place.
                            val a = answer
                            if (canReplace && a != null && chat.live == null) Box(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp)) {
                                Button("Replace with this answer", { onReplace(plain(a.text)) }, look = if (m.rewriting) Look.Accent else Look.Secondary, icon = Ph.ArrowsClockwise)
                            }
                        },
                        menuExtra = { e ->
                            if (canReplace && !e.mine && e.text.isNotBlank()) listOf(MenuItem(Ph.ArrowsClockwise, "Replace the selection with this") { onReplace(plain(e.text)) }) else emptyList()
                        },
                    )
                }
            }
        }
    }
}

/** Hearing the carbon: a breathing microphone, and a way to stop and type instead. */
@Composable
private fun Listening(onStop: () -> Unit) {
    val pulse = rememberInfiniteTransition(label = "mic")
    val grow by pulse.animateFloat(1f, 1.3f, infiniteRepeatable(tween(700), RepeatMode.Reverse), label = "grow")
    Row(Modifier.fillMaxWidth().padding(start = 14.dp, end = 6.dp, top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(28.dp), contentAlignment = Alignment.Center) {
            Box(Modifier.size(24.dp).scale(grow).clip(CircleShape).background(Ui.accentSubtle))
            PhIcon(Ph.Microphone, size = 16.dp, tint = Ui.accent)
        }
        Spacer(Modifier.width(10.dp))
        Text("Listening…", style = Type.label.copy(color = Ui.accentStrong), modifier = Modifier.weight(1f))
        IconButton(Ph.X, onStop, size = 36.dp, tint = Ui.textMuted, label = "Stop listening")
    }
}
