package com.teamofsilicons.beetle.ui.chat

import android.content.ClipData
import android.content.Intent
import android.os.Build
import android.widget.Toast
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.CallCard
import com.teamofsilicons.beetle.data.CallLine
import com.teamofsilicons.beetle.data.CallPast
import com.teamofsilicons.beetle.data.CallPerson
import com.teamofsilicons.beetle.data.CallRecorded
import com.teamofsilicons.beetle.data.CallRecording
import com.teamofsilicons.beetle.data.CallVoicemail
import com.teamofsilicons.beetle.data.asKnown
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.data.type
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.open.LocalOpener
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Dots
import com.teamofsilicons.beetle.ui.Field
import com.teamofsilicons.beetle.ui.IconButton
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhFill
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Silicon Ring keeps a recording as Opus in MP4, and makes a WAV for who can't play that: Android before 10. */
private val OPUS = Build.VERSION.SDK_INT >= 29

/**
 * A call, opened from its card in a chat (web/call-past.js): who was on it and when they came and left, its recording,
 * what was said, and a voicemail. Each only as far as Silicon Ring lets this person have it. [title]: what the chat is
 * called. [ring] calls it again, with video or not; null where it can't be called.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun CallPastSheet(card: CallCard, title: String, ring: ((Boolean) -> Unit)?, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val opener = LocalOpener.current
    val at = "/api/calls/${Api.enc(card.ringid)}"
    val kind = if (OPUS) "opus=1" else "opus="
    var past by remember { mutableStateOf<CallPast?>(null) }
    var recording by remember { mutableStateOf<CallRecording?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }
    var again by remember { mutableIntStateOf(0) }
    var asking by remember { mutableStateOf(false) }
    var q by remember { mutableStateOf("") }
    val sound = remember { CallSound(context.applicationContext) }
    DisposableEffect(Unit) { onDispose { sound.close() } }

    LaunchedEffect(again) {
        problem = null
        try {
            val got = Beetle.api.get("$at/past?$kind").decode<CallPast>()
            past = got
            recording = got.recording
        } catch (e: ApiError) {
            if (past == null || e.status == 403 || e.status == 404) { past = null; problem = e.saying }
        } catch (_: IllegalArgumentException) { if (past == null) problem = "It did not answer as expected." }
    }
    // It is back from the archive, or the call that was opened while it went on is over.
    LaunchedEffect(Unit) {
        Beetle.repo.events.collect { ev ->
            if ((ev.type == "call.recording" && ev.str("ringid") == card.ringid) || (ev.type == "call.log" && ev.obj("call")?.str("ringid") == card.ringid)) again++
        }
    }
    // One that is being made is there in a moment.
    LaunchedEffect(recording?.state) {
        while (recording?.state == "making") {
            delay(4_000)
            runCatching { Beetle.api.get("$at/recording?$kind").decode<CallRecorded>() }.onSuccess { recording = it.recording }
        }
    }
    fun path(what: String) = "$at/$what?$kind"
    fun save(what: String, name: String) { opener?.download("${path(what)}&download=1", name + if (OPUS) ".m4a" else ".wav", if (OPUS) "audio/mp4" else "audio/wav") }
    fun restore() {
        asking = true
        scope.launch {
            try { recording = Beetle.api.post("$at/recording/restore?$kind").decode<CallRecorded>().recording }
            catch (e: ApiError) { Toast.makeText(context, e.saying, Toast.LENGTH_LONG).show() } finally { asking = false }
        }
    }

    val call = past?.call ?: card
    Sheet(onDismiss, own = true) {
        Text(call.text, style = Type.title, modifier = Modifier.padding(horizontal = 20.dp).padding(top = 8.dp).semantics { heading() })
        Text(CallPast.said(call), style = Type.small, modifier = Modifier.padding(horizontal = 20.dp).padding(bottom = 12.dp))
        val p = past
        if (p == null) {
            Column(Modifier.fillMaxWidth().padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                if (problem == null) Dots() else {
                    Text(problem.orEmpty(), style = Type.small, textAlign = TextAlign.Center)
                    Spacer(Modifier.height(12.dp))
                    Button("Try again", { again++ }, look = Look.Secondary)
                }
            }
            return@Sheet
        }
        val lines = remember(p, q) { p.found(q) }
        LazyColumn(Modifier.fillMaxWidth().weight(1f, fill = false).imePadding()) {
            p.voicemail?.let { v ->
                item("voicemail") { Voicemail(v, sound, path("voicemail")) { save("voicemail", p.file(title, voicemail = true)) } }
            }
            recording?.let { r ->
                item("recording") {
                    Box(Modifier.padding(horizontal = 20.dp).padding(bottom = 16.dp)) {
                        val words = r.words
                        if (words == null) Track("Recording", sound, path("audio"), r.ms ?: call.ms ?: 0) { save("audio", p.file(title)) }
                        else Row(Modifier.fillMaxWidth().clip(Shapes.container).background(Ui.muted).padding(horizontal = 12.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                            PhIcon(Ph.Microphone, size = 18.dp, tint = Ui.textMuted)
                            Spacer(Modifier.width(10.dp))
                            Text(words, style = Type.small.copy(color = Ui.secondary), modifier = Modifier.weight(1f))
                            if (r.state == "archived") { Spacer(Modifier.width(10.dp)); Button("Get it back", { restore() }, look = Look.Secondary, busy = asking) }
                        }
                    }
                }
            }
            item("people") { Head("People") }
            itemsIndexed(p.people, key = { i, one -> "p$i:${one.id}" }) { _, one -> PersonOn(one) }
            if (p.lines.isNotEmpty()) {
                // The box to search in stays in sight over what it finds.
                stickyHeader("said") {
                    Column(Modifier.fillMaxWidth().background(Ui.background).padding(top = 18.dp, bottom = 6.dp)) {
                        Head("What was said")
                        Row(Modifier.padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) {
                            Field(q, { q = it.take(200) }, "Search what was said", Modifier.weight(1f), icon = Ph.MagnifyingGlass)
                            if (q.isNotBlank()) Text(if (lines.isEmpty()) "Nothing found" else "${lines.size} found", style = Type.small, modifier = Modifier.padding(start = 10.dp))
                        }
                    }
                }
                itemsIndexed(lines, key = { i, l -> "l$i:${l.id}" }) { i, l ->
                    val first = q.isNotBlank() || i == 0 || lines[i - 1].from.let { (it.uuid ?: it.id) != (l.from.uuid ?: l.from.id) }
                    LineSaid(l, first, q, if (recording?.state == "ready") ({ sound.play(path("audio"), l.ms) }) else null)
                }
                item("end") { Spacer(Modifier.height(12.dp)) }
            }
        }
        Foot(p, ring)
    }
}

@Composable
private fun Head(words: String) = Text(words, style = Type.small.copy(fontWeight = FontWeight(600), color = Ui.secondary), modifier = Modifier.padding(horizontal = 20.dp).padding(bottom = 6.dp).semantics { heading() })

@Composable
private fun Voicemail(v: CallVoicemail, sound: CallSound, path: String, onSave: () -> Unit) {
    Column(Modifier.padding(horizontal = 20.dp).padding(bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (v.ready) Track(if (v.mine) "Your voicemail" else "Voicemail", sound, path, v.ms ?: 0, onSave)
        if (v.text.isNotBlank()) SelectionContainer { Text(v.text, style = Type.body) } else if (v.waiting) Text("Its words are being written down.", style = Type.small)
    }
}

@Composable
private fun PersonOn(one: CallPerson) {
    Row(Modifier.fillMaxWidth().heightIn(min = 40.dp).padding(horizontal = 20.dp, vertical = 4.dp).semantics(mergeDescendants = true) { }, verticalAlignment = Alignment.CenterVertically) {
        Avatar(one.who.asKnown(Beetle.repo.rail.value.items), size = 28.dp)
        Spacer(Modifier.width(10.dp))
        Text(if (one.me) "You" else one.who.label, style = Type.label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        Text(one.words, style = Type.small, textAlign = TextAlign.End, modifier = Modifier.padding(start = 10.dp).widthIn(max = 220.dp))
    }
}

/** Something said, under who said it when the line before was another's. [onPlay] plays the recording from there. */
@Composable
private fun LineSaid(l: CallLine, first: Boolean, q: String, onPlay: (() -> Unit)?) {
    Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 12.dp, top = if (first) 10.dp else 2.dp)) {
        Box(Modifier.width(28.dp)) { if (first) Avatar(l.from.asKnown(Beetle.repo.rail.value.items), size = 28.dp) }
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            if (first) Text(l.name, style = Type.small.copy(fontWeight = FontWeight(500)))
            SelectionContainer { Text(remember(l.text, q) { marked(l.text, q) }, style = Type.body) }
        }
        val time = CallPast.clock(l.ms)
        Text(
            time, style = Type.tiny.copy(fontSize = 12.sp),
            modifier = (if (onPlay != null) Modifier.clip(Shapes.control).clickable(onClickLabel = "Play from here", role = Role.Button, onClick = onPlay) else Modifier).padding(horizontal = 8.dp, vertical = 4.dp),
        )
    }
}

/** All of [text], with every place where the words looked for are. */
private fun marked(text: String, q: String): AnnotatedString {
    val need = q.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
    if (need.isEmpty()) return AnnotatedString(text)
    return buildAnnotatedString {
        append(text)
        Regex(need.joinToString("|") { Regex.escape(it) }, RegexOption.IGNORE_CASE).findAll(text).forEach { addStyle(SpanStyle(fontWeight = FontWeight(600), color = Ui.accentStrong), it.range.first, it.range.last + 1) }
    }
}

/** One sound of the call: how far it is, to drag to another place, and a way to keep it. */
@Composable
private fun Track(label: String, sound: CallSound, path: String, ms: Long, onSave: () -> Unit) {
    val here = sound.what == path
    val on = here && sound.playing
    LaunchedEffect(on) { while (on) { sound.tick(); delay(200) } }
    val all = ms.coerceAtLeast(1)
    var held by remember { mutableFloatStateOf(-1f) }
    val at = if (held >= 0) (held * all).toLong() else if (here) sound.at.coerceAtMost(all) else 0L
    fun go(part: Float) { val to = (part.coerceIn(0f, 0.999f) * all).toLong(); if (here) sound.go(to) else sound.play(path, to) }
    Row(Modifier.fillMaxWidth().border(1.dp, Ui.border, Shapes.container).padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton(if (on) PhFill.Pause else PhFill.Play, { sound.toggle(path) }, tint = Ui.accentStrong, fill = true, background = Ui.accentSubtle, label = if (on) "Pause" else "Play")
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Row {
                Text(label, style = Type.small.copy(color = Ui.ink, fontWeight = FontWeight(500)), maxLines = 1, modifier = Modifier.weight(1f))
                Text("${CallPast.clock(at)} / ${CallPast.clock(ms)}", style = Type.tiny.copy(fontSize = 12.sp), maxLines = 1)
            }
            Box(
                Modifier.fillMaxWidth().height(20.dp)
                    .pointerInput(path, all, here) { detectTapGestures { go(it.x / size.width) } }
                    .pointerInput(path, all, here) {
                        detectHorizontalDragGestures(onDragStart = { held = (it.x / size.width).coerceIn(0f, 1f) }, onDragEnd = { go(held); held = -1f }, onDragCancel = { held = -1f }) { c, _ ->
                            c.consume()
                            held = (c.position.x / size.width).coerceIn(0f, 1f)
                        }
                    }
                    .semantics {
                        contentDescription = label
                        progressBarRangeInfo = ProgressBarRangeInfo(at.toFloat(), 0f..all.toFloat())
                        setProgress { go(it / all); true }
                    },
                contentAlignment = Alignment.CenterStart,
            ) {
                Box(Modifier.fillMaxWidth().height(4.dp).clip(CircleShape).background(Ui.track))
                Box(Modifier.fillMaxWidth((at / all.toFloat()).coerceIn(0f, 1f)).height(4.dp).clip(CircleShape).background(Ui.accent))
            }
        }
        IconButton(Ph.DownloadSimple, onSave, tint = Ui.textMuted, label = "Save the ${label.lowercase()}")
    }
}

/** What can be done with it: its words copied or shared, and calling again. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ColumnScope.Foot(p: CallPast, ring: ((Boolean) -> Unit)?) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val clipboard = LocalClipboard.current
    val back = p.call.back?.takeIf { it.isNotBlank() && ring != null }
    if (p.lines.isEmpty() && back == null) return
    val wide = LocalConfiguration.current.screenWidthDp >= 400
    Box(Modifier.fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
    FlowRow(Modifier.align(Alignment.End).padding(horizontal = 20.dp).padding(top = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (p.lines.isNotEmpty()) {
            Button("Copy transcript", {
                scope.launch { clipboard.setClipEntry(ClipEntry(ClipData.newPlainText("Transcript", p.copied))) }
                Toast.makeText(context, "Transcript copied.", Toast.LENGTH_SHORT).show()
            }, look = Look.Secondary, icon = if (wide) Ph.Copy else null)
            IconButton(Ph.ShareNetwork, {
                val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, p.call.text).putExtra(Intent.EXTRA_TEXT, p.copied)
                context.startActivity(Intent.createChooser(send, "Share the transcript"))
            }, Modifier.border(1.dp, Ui.border, Shapes.control), shape = Shapes.control, label = "Share the transcript")
        }
        if (back != null) Button(back, { ring?.invoke(p.call.video) }, icon = if (p.call.video) Ph.VideoCamera else Ph.Phone)
    }
}
