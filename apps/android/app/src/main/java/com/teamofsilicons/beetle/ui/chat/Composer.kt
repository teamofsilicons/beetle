package com.teamofsilicons.beetle.ui.chat

import android.content.Context
import android.media.MediaRecorder
import android.media.AudioManager
import android.media.AudioRecordingConfiguration
import android.os.SystemClock
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.Locals
import android.os.Build
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import com.teamofsilicons.beetle.ui.bytes
import coil3.compose.AsyncImage
import com.teamofsilicons.beetle.data.Attachment
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.Dots
import com.teamofsilicons.beetle.ui.IconButton
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhFill
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.SquircleShape
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.When
import kotlinx.coroutines.delay
import java.io.File

/** The path is committed before capture. ADTS needs no final MP4 index on a sudden shutdown. */
class VoiceRecorder(private val context: Context, private val key: String) {
    private var rec: MediaRecorder? = null
    private var monitor: AudioManager.AudioRecordingCallback? = null
    private var file: File? = null
    var startedAt = 0L
        private set

    fun start(interrupted: () -> Unit): Boolean {
        if (rec != null || Beetle.drafts.recording(key) != null) return false
        Player.stop()
        if (!VoiceService.begin(recording = true, stop = interrupted)) return false
        val f = Locals.place(context, "voice-note.aac")
        return try {
            check(Beetle.drafts.recording(key, f.path))
            val r = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(context) else @Suppress("DEPRECATION") MediaRecorder()
            rec = r
            r.setAudioSource(MediaRecorder.AudioSource.MIC)
            r.setOutputFormat(MediaRecorder.OutputFormat.AAC_ADTS)
            r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            r.setAudioChannels(1)
            r.setAudioSamplingRate(44_100)
            r.setAudioEncodingBitRate(64_000)
            r.setOutputFile(f.absolutePath)
            r.setOnErrorListener { who, _, _ -> if (rec === who) interrupted() }
            r.setOnInfoListener { who, what, _ ->
                if (rec === who && what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_DURATION_REACHED) interrupted()
            }
            r.setMaxDuration(48 * 60 * 60 * 1000) // DM's voice duration limit, in milliseconds.
            r.prepare()
            // When a call takes the mic, Android may keep recording silence without reporting an error.
            if (Build.VERSION.SDK_INT >= 29) {
                val listener = object : AudioManager.AudioRecordingCallback() {
                    override fun onRecordingConfigChanged(configs: List<AudioRecordingConfiguration>) {
                        if (rec === r && configs.any { it.isClientSilenced }) interrupted()
                    }
                }
                r.registerAudioRecordingCallback(context.mainExecutor, listener)
                monitor = listener
            }
            r.start()
            file = f
            Beetle.drafts.activeRecordings.add(f.path)
            startedAt = SystemClock.elapsedRealtime()
            Feel.voice(start = true)
            true
        } catch (e: Exception) {
            release()
            VoiceService.finish(recording = true)
            Beetle.drafts.recording(key, null)
            Locals.forget(f)
            false
        }
    }

    private fun release() {
        val r = rec ?: return
        rec = null
        if (Build.VERSION.SDK_INT >= 29) monitor?.let { runCatching { r.unregisterAudioRecordingCallback(it) } }
        monitor = null
        runCatching { r.release() }
    }

    /** Stops; with `keep` the file and how long it is, else it is thrown away. */
    fun stop(keep: Boolean): Pair<File, Long>? {
        val r = rec ?: return null
        val ms = SystemClock.elapsedRealtime() - startedAt
        runCatching { r.stop() }
        release()
        Feel.voice(start = false)
        VoiceService.finish(recording = true)
        val f = file ?: return null
        file = null
        Beetle.drafts.activeRecordings.remove(f.path)
        if (!keep || f.length() == 0L) {
            if (Beetle.drafts.recording(key) == f.path) Beetle.drafts.recording(key, null)
            Locals.forget(f)
            return null
        }
        return f to ms
    }
}

enum class VoiceAction { Discard, Save, Send }

@Composable
fun Composer(
    m: ChatModel,
    recording: Boolean,
    recordStarted: Long,
    onPlus: () -> Unit,
    onMic: () -> Unit,
    focus: FocusRequester? = null,
    onRecordDone: (VoiceAction) -> Unit,
) {
    Column(Modifier.fillMaxWidth().background(Ui.background).navigationBarsPadding()) {
        m.otherDraft?.takeIf { !recording && m.editing == null }?.let { other ->
            Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
                Text("Another draft · ${other.text}  (${other.attachments.size} files)", style = Type.small, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Row {
                    Text("Keep this one", Modifier.clickable { m.resolveDraft(false) }.padding(12.dp), style = Type.label)
                    Text("Use other draft", Modifier.clickable { m.resolveDraft(true) }.padding(12.dp), style = Type.label)
                }
            }
        }
        // What "@" or "/" offers, right above the box.
        AnimatedVisibility(visible = m.suggestions.isNotEmpty()) {
            Column(
                Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 6.dp).clip(Shapes.overlay).background(Ui.background).border(1.dp, Ui.border, Shapes.overlay).padding(vertical = 4.dp),
            ) {
                Text(if (m.suggestions.firstOrNull()?.kind == "command") "Commands" else "People", style = Type.tiny, modifier = Modifier.padding(start = 12.dp, top = 4.dp, bottom = 2.dp))
                // All of them, scrolling when the keyboard leaves little room.
                Column(Modifier.heightIn(max = 296.dp).verticalScroll(rememberScrollState())) { m.suggestions.forEach { s ->
                    Row(Modifier.fillMaxWidth().clickable { m.pick(s) }.padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        if (s.who != null) Avatar(s.who, size = 26.dp) else Box(Modifier.size(26.dp).clip(Shapes.control).background(Ui.muted), contentAlignment = Alignment.Center) { PhIcon(s.icon ?: Ph.Command, size = 15.dp, tint = Ui.secondary) }
                        Spacer(Modifier.width(10.dp))
                        Text(s.title, style = Type.label, maxLines = 1)
                        Spacer(Modifier.width(8.dp))
                        Text(s.detail, style = Type.small, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                } }
            }
        }
        // A message being edited: its words are in the box, and Send saves them.
        m.editing?.let { ed ->
            Row(Modifier.fillMaxWidth().padding(start = 14.dp, end = 6.dp, top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                PhIcon(Ph.PencilSimple, size = 16.dp, tint = Ui.accent)
                Spacer(Modifier.width(8.dp))
                Column(Modifier.weight(1f)) {
                    Text("Editing", style = Type.tiny.copy(color = Ui.accent, fontWeight = FontWeight(600)))
                    Text(ed.snippet, style = Type.small, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                IconButton(Ph.X, { m.endEdit() }, size = 34.dp, tint = Ui.textMuted, label = "Cancel")
            }
        }
        m.reply?.let { r ->
            Row(Modifier.fillMaxWidth().padding(start = 14.dp, end = 6.dp, top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                PhIcon(Ph.ArrowBendUpLeft, size = 16.dp, tint = Ui.accent)
                Spacer(Modifier.width(8.dp))
                Column(Modifier.weight(1f)) {
                    Text("Replying to ${r.from.label}", style = Type.tiny.copy(color = Ui.accent, fontWeight = FontWeight(600)))
                    Text(r.text, style = Type.small, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                IconButton(Ph.X, { m.cancelReply() }, size = 34.dp, tint = Ui.textMuted, label = "Cancel reply")
            }
        }
        // What will go with the message: there the moment it is picked or shared (from the phone's own copies).
        // Files still being copied in keep their place.
        val coming = m.arriving + com.teamofsilicons.beetle.conv.Sharing.comingFor(m.key)
        if (m.attachments.isNotEmpty() || coming > 0) {
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                m.attachments.forEach { a -> TrayItem(a, null) { m.removeAttachment(a) } }
                repeat(coming.coerceAtMost(6)) {
                    Box(Modifier.size(64.dp).clip(Shapes.container).background(Ui.muted).semantics { contentDescription = "Getting a file" }, contentAlignment = Alignment.Center) { Dots() }
                }
            }
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
        if (recording) {
            RecordingBar(recordStarted, onRecordDone)
        } else {
            Row(Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 6.dp), verticalAlignment = Alignment.Bottom) {
                IconButton(Ph.Plus, onPlus, tint = Ui.secondary, label = "Attach")
                Box(
                    Modifier.weight(1f).heightIn(min = 40.dp).clip(SquircleShape(20.dp)).border(1.dp, Ui.border, SquircleShape(20.dp)).padding(horizontal = 14.dp, vertical = 9.dp),
                    contentAlignment = Alignment.CenterStart,
                ) {
                    if (m.input.text.isEmpty()) Text(if (m.silicon || !m.group) "Message ${m.title}" else "Message", style = Type.bubble.copy(color = Ui.faint), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    BasicTextField(
                        value = m.input, onValueChange = { m.edited(it) },
                        textStyle = Type.bubble, cursorBrush = SolidColor(Ui.accent), maxLines = 6,
                        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                        modifier = Modifier.fillMaxWidth().then(if (focus != null) Modifier.focusRequester(focus) else Modifier),
                    )
                }
                Spacer(Modifier.width(6.dp))
                val ready = m.input.text.isNotBlank() || m.attachments.isNotEmpty() || m.editing != null
                if (ready) {
                    IconButton(Ph.ArrowUp, { m.send() }, tint = Color.White, background = Ui.accent, label = if (m.editing != null) "Save" else "Send")
                } else {
                    IconButton(Ph.Microphone, onMic, tint = Ui.secondary, label = "Record a voice note")
                }
            }
        }
    }
}

/**
 * One thing waiting in the composer. While it goes up ([up]) it says how that is going, from the
 * first byte (web/tab/tab.js renderTray, paintUpload): a file its name with "2.1 of 8.4 MB · 25%"
 * under it and a thin bar along its foot, a picture a ring with the percent over it. Taking it
 * out then stops the upload.
 */
@Composable
private fun TrayItem(a: Attachment, up: Upload?, onRemove: () -> Unit) {
    val words = up?.let { uploadWords(it, System.currentTimeMillis()) }
    val part by animateFloatAsState(up?.part ?: 0f, tween(180, easing = LinearEasing), label = "upload")
    Box(Modifier.semantics(mergeDescendants = true) { if (words != null) contentDescription = "${a.name}, uploading: $words" }) {
        if (a.kind == "image" || a.kind == "gif") {
            AsyncImage(model = srcOf(a, preview = true), contentDescription = a.name, contentScale = ContentScale.Crop, modifier = Modifier.size(64.dp).clip(Shapes.container).background(Ui.muted))
            if (up != null) UploadRing(up, Modifier.align(Alignment.Center))
        } else {
            Box(Modifier.clip(Shapes.container).background(Ui.muted)) {
                Row(Modifier.heightIn(min = 64.dp).widthIn(min = if (up != null) 170.dp else 0.dp, max = 220.dp).padding(start = 10.dp, end = 28.dp), verticalAlignment = Alignment.CenterVertically) {
                    PhIcon(if (a.kind == "video") Ph.FilmStrip else if (a.kind == "audio") Ph.Waveform else Ph.File, size = 18.dp, tint = Ui.secondary)
                    Spacer(Modifier.width(8.dp))
                    Column {
                        Text(a.name, style = Type.small.copy(color = Ui.ink), maxLines = if (up != null) 1 else 2, overflow = TextOverflow.Ellipsis)
                        val under = words ?: bytes(a.size)
                        if (under.isNotEmpty()) Text(under, style = Type.tiny, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
                if (up != null) Box(Modifier.matchParentSize()) {
                    Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(3.dp).background(Ui.ink.copy(alpha = 0.09f)))
                    Box(Modifier.align(Alignment.BottomStart).fillMaxWidth(part).height(3.dp).background(Ui.accent))
                }
            }
        }
        Box(
            Modifier.align(Alignment.TopEnd).padding(3.dp).size(20.dp).clip(CircleShape).background(Ui.ink.copy(alpha = 0.7f))
                .clickable(onClickLabel = if (up != null) "Stop uploading ${a.name}" else "Remove ${a.name}", onClick = onRemove),
            contentAlignment = Alignment.Center,
        ) { PhIcon(Ph.X, size = 11.dp, tint = Color.White) }
    }
}

/** Over a picture going up: how much has gone as a ring, the percent in it; turning while Beetle puts the file away. */
@Composable
internal fun UploadRing(up: Upload, modifier: Modifier) {
    val part by animateFloatAsState(up.part, tween(180, easing = LinearEasing), label = "upload")
    val turn = rememberInfiniteTransition(label = "finishing")
    val at by turn.animateFloat(0f, 360f, infiniteRepeatable(tween(700, easing = LinearEasing)), label = "turn")
    Box(
        modifier.size(34.dp).drawBehind {
            val w = 3.dp.toPx()
            drawCircle(Color.Black.copy(alpha = 0.62f), radius = size.minDimension / 2 - w * 0.9f)
            val inset = w / 2
            val arc = Size(size.width - w, size.height - w)
            drawArc(Color.White.copy(alpha = 0.32f), 0f, 360f, false, Offset(inset, inset), arc, style = Stroke(w))
            if (up.finishing) drawArc(Color.White, at - 90f, 90f, false, Offset(inset, inset), arc, style = Stroke(w))
            else drawArc(Color.White, -90f, 360f * part, false, Offset(inset, inset), arc, style = Stroke(w))
        },
        contentAlignment = Alignment.Center,
    ) {
        if (!up.finishing) Text("${(up.part * 100).toInt()}%", style = Type.tiny.copy(fontSize = 10.sp, fontWeight = FontWeight(600), color = Color.White, fontFeatureSettings = "tnum"))
    }
}

@Composable
private fun RecordingBar(started: Long, onDone: (VoiceAction) -> Unit) {
    var now by remember { mutableLongStateOf(SystemClock.elapsedRealtime()) }
    LaunchedEffect(started) { while (true) { now = SystemClock.elapsedRealtime(); delay(200) } }
    Row(Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton(Ph.Trash, { onDone(VoiceAction.Discard) }, tint = Ui.danger, label = "Throw away")
        Spacer(Modifier.width(6.dp))
        Box(Modifier.size(10.dp).clip(CircleShape).background(Ui.danger))
        Spacer(Modifier.width(8.dp))
        Text(When.duration(now - started), style = Type.label)
        Spacer(Modifier.width(8.dp))
        Text("Recording", style = Type.small, modifier = Modifier.weight(1f))
        IconButton(Ph.Stop, { onDone(VoiceAction.Save) }, tint = Ui.secondary, label = "Stop and save voice note as draft")
        IconButton(PhFill.PaperPlaneRight, { onDone(VoiceAction.Send) }, tint = Color.White, background = Ui.accent, fill = true, label = "Send voice note")
    }
}
