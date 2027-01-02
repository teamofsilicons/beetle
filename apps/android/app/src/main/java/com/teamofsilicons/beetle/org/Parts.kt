package com.teamofsilicons.beetle.org

import android.content.Context
import android.graphics.Bitmap
import android.graphics.RectF
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.core.graphics.createBitmap
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Dots
import com.teamofsilicons.beetle.ui.HintTone
import com.teamofsilicons.beetle.ui.IconButton
import com.teamofsilicons.beetle.ui.Input
import com.teamofsilicons.beetle.ui.Labeled
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.OrgFace
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.SignInFlow
import com.teamofsilicons.beetle.ui.Told
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.readPicture
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import kotlin.math.abs
import kotlin.math.roundToInt

// What the pages about organizations are made of (web/org-parts.js, web/start.js).

// ---------- a page where something is decided ----------

/**
 * A page that fills the window for a moment, because something is decided on it that the rest follows from: how Beetle is
 * used, an organization to make, to choose or to join. Its heading, what there is, and at the foot, in reach of the thumb,
 * the one way on. [under]: below that, apart from it.
 */
@Composable
fun BeginPage(title: String, onBack: (() -> Unit)? = null, face: Who? = null, foot: (@Composable ColumnScope.() -> Unit)? = null, under: (@Composable () -> Unit)? = null, body: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxSize().background(Ui.background).windowInsetsPadding(WindowInsets.statusBars).navigationBarsPadding().imePadding().semantics { paneTitle = title }, horizontalAlignment = Alignment.CenterHorizontally) {
        Row(Modifier.fillMaxWidth().height(56.dp).padding(horizontal = 6.dp), verticalAlignment = Alignment.CenterVertically) { if (onBack != null && com.teamofsilicons.beetle.ui.LocalArrow.current) IconButton(Ph.CaretLeft, onBack, label = "Back") }
        Column(Modifier.weight(1f).widthIn(max = 520.dp).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
            Spacer(Modifier.height(8.dp))
            if (face != null) { if (face.kind == "silicon") Row(verticalAlignment = Alignment.CenterVertically) { Avatar(face, size = 72.dp); if (com.teamofsilicons.beetle.trust.aiOf(face)) com.teamofsilicons.beetle.trust.AiMark(Modifier.padding(start = 12.dp)) } else OrgFace(face, size = 72.dp); Spacer(Modifier.height(18.dp)) }
            Text(title, style = Type.heading.copy(fontSize = Type.heading.fontSize * 1.1f, lineHeight = Type.heading.lineHeight * 1.1f), modifier = Modifier.semantics { heading() })
            Spacer(Modifier.height(18.dp))
            body()
            Spacer(Modifier.height(24.dp))
        }
        if (foot != null) Column(Modifier.widthIn(max = 520.dp).fillMaxWidth().padding(horizontal = 20.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(6.dp), content = foot)
        under?.invoke()
    }
}

/** What a page says under its heading. */
@Composable
fun Lead(text: String, modifier: Modifier = Modifier) = Text(text, style = Type.body.copy(color = Ui.secondary), modifier = modifier)

/** The same with a part that counts, as an id to choose on the next page. */
@Composable
fun Lead(before: String, strong: String, after: String, modifier: Modifier = Modifier) = Text(
    buildAnnotatedString { append(before); withStyle(SpanStyle(color = Ui.ink, fontWeight = FontWeight(600))) { append(strong) }; append(after) },
    style = Type.body.copy(color = Ui.secondary), modifier = modifier,
)

/** "That didn't work", what was said of it, and the way to do it again. */
@Composable
fun Failed(e: ApiError, modifier: Modifier = Modifier, again: (() -> Unit)? = null) = Column(
    modifier.fillMaxWidth().clip(Shapes.container).background(Ui.coral.tint).padding(14.dp).semantics { liveRegion = LiveRegionMode.Polite },
) {
    Text("That didn’t work. ${e.saying}", style = Type.body.copy(color = Ui.coral.ink))
    if (again != null) Button("Try again", again, Modifier.padding(top = 10.dp), look = Look.Secondary)
}

/** An error, or what Silicon Accounts has to ask once more first: a sign-in from before organizations can't see them. */
@Composable
fun Trouble(e: ApiError, own: Seat?, modifier: Modifier = Modifier, then: String? = null, again: (() -> Unit)? = null) {
    if (e.code == "organizations_sign_in") AskedAgain(own, modifier, then) else Failed(e, modifier, again)
}

@Composable
fun AskedAgain(own: Seat?, modifier: Modifier = Modifier, then: String? = null) {
    val context = LocalContext.current
    Column(modifier.fillMaxWidth().clip(Shapes.container).background(Ui.muted).padding(14.dp)) {
        Text("To show your organizations, Silicon Accounts asks once more.", style = Type.body)
        Button("Continue", { SignInFlow.start(context, own?.id, then) }, Modifier.padding(top = 10.dp))
    }
}

/** What an organization can see of somebody: always open, never behind a button. */
@Composable
fun TheySee(name: String, modifier: Modifier = Modifier) = Column(modifier.fillMaxWidth().clip(Shapes.container).background(Ui.muted).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
    Text("What $name can see", style = Type.title, modifier = Modifier.semantics { heading() })
    theySee(name).forEach { (title, text) ->
        Text(buildAnnotatedString { withStyle(SpanStyle(color = Ui.ink, fontWeight = FontWeight(600))) { append(title) }; append(" $text") }, style = Type.body.copy(color = Ui.secondary))
    }
}

/** A few lines with an icon each: what follows from a press. */
@Composable
fun Fact(icon: String, text: androidx.compose.ui.text.AnnotatedString) = Row(Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
    PhIcon(icon, size = 20.dp, tint = Ui.textMuted)
    Spacer(Modifier.width(14.dp))
    Text(text, style = Type.body)
}

@Composable
fun Waiting(text: String) = Row(Modifier.padding(vertical = 16.dp).semantics { liveRegion = LiveRegionMode.Polite }, verticalAlignment = Alignment.CenterVertically) { Dots(dot = 5.dp); Spacer(Modifier.width(10.dp)); Text(text, style = Type.body) }

// ---------- an id, while it is typed ----------

/**
 * An id as it is typed. [free] asks whether it can be had, 400 ms after the last key; an answer for older words is
 * dropped. Without it only its letters are looked at. [hint] is the line that stands there when nothing else has to be said.
 */
class IdBox(private val scope: CoroutineScope, first: String = "", private val hint: String = "", private val free: (suspend (String) -> Available)? = null) {
    var value by mutableStateOf(first)
        private set
    var ok by mutableStateOf(false)
        private set
    var say by mutableStateOf(hint)
        private set
    var tone by mutableStateOf(HintTone.Plain)
        private set
    /** Ids near it that can be had. */
    var ideas by mutableStateOf<List<String>>(emptyList())
        private set
    /** It couldn't be asked: the line offers to ask again. */
    var missed by mutableStateOf(false)
        private set
    /** It is what they typed, and no longer follows from a name. */
    var typed = false
    private var asking: Job? = null

    init { if (first.isNotEmpty()) look(0) }

    private fun tell(text: String, to: HintTone = HintTone.Plain, good: Boolean = false, more: List<String> = emptyList(), again: Boolean = false) { say = text; tone = to; ok = good; ideas = more; missed = again }

    fun type(v: String) { typed = true; value = OrgId.clean(v); look(400) }
    fun set(v: String, soon: Long = 0) { if (v == value && ok) return; value = v; look(soon) }
    /** One of [ideas]. */
    fun take(v: String) { typed = true; set(v) }
    fun again() = look(0)
    /** It was refused after all. */
    fun problem(text: String) { asking?.cancel(); tell(text, HintTone.Bad) }

    private fun look(wait: Long) {
        asking?.cancel()
        val v = value
        when {
            v.isEmpty() -> tell(hint)
            !OrgId.valid(v) -> tell(OrgId.RULE, if (v.length < 3) HintTone.Plain else HintTone.Bad)
            free == null -> tell(hint, good = true)
            else -> {
                tell("Checking…")
                asking = scope.launch {
                    delay(wait)
                    val got = try { free.invoke(v) } catch (e: ApiError) {
                        if (e.status in 400..499 && e.status != 429) tell(e.saying, HintTone.Bad) else tell("Couldn’t check.", again = true)
                        return@launch
                    }
                    if (got.available) tell("$v is free. $hint".trim(), HintTone.Good, good = true)
                    else tell(got.why ?: "$v is taken.", HintTone.Bad, more = got.ideas)
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun IdField(label: String, box: IdBox, placeholder: String, after: String? = null, last: Boolean = false) = Labeled(label) {
    Input(
        box.value, box::type, placeholder, suffix = after, label = label,
        keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false, keyboardType = KeyboardType.Ascii, imeAction = if (last) ImeAction.Done else ImeAction.Next),
    )
    if (box.say.isNotEmpty()) FlowRow(Modifier.padding(start = 2.dp, top = 6.dp).semantics { liveRegion = LiveRegionMode.Polite }, verticalArrangement = Arrangement.Center) {
        val ink = when (box.tone) { HintTone.Good -> Ui.success; HintTone.Bad -> Ui.danger; HintTone.Plain -> Ui.textMuted }
        Text(box.say, style = Type.small.copy(color = ink))
        if (box.missed) Word("Try again") { box.again() }
        if (box.ideas.isNotEmpty()) { Text(" Free: ", style = Type.small); box.ideas.forEach { v -> Word(v) { box.take(v) } } }
    }
}

/** A word in a line that can be pressed. */
@Composable
private fun Word(text: String, run: () -> Unit) = Text(text, style = Type.small.copy(color = Ui.accent, fontWeight = FontWeight(600)), modifier = Modifier.clip(Shapes.control).clickable(role = Role.Button, onClick = run).padding(horizontal = 5.dp))

// ---------- an organization's picture ----------

/** What is asked of somebody who picks one. */
private const val MOST = 2_000_000
private const val SIDE = 512

/** The tile that shows an organization's picture and changes it. [seat] is the account that sends it in; [onSent] hears what Beetle calls it. */
@Composable
fun LogoPick(org: Who, seat: Seat, modifier: Modifier = Modifier, onSent: suspend (LogoSent) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var cutting by remember { mutableStateOf<Bitmap?>(null) }
    var busy by remember { mutableStateOf(false) }
    // There at once; the one before is back if it couldn't be sent.
    var sending by remember { mutableStateOf<Bitmap?>(null) }
    fun send(b: Bitmap) {
        cutting = null
        busy = true
        sending = b
        scope.launch {
            try {
                val bytes = withContext(Dispatchers.Default) { b.small() }
                onSent(seat.within { seat.api.upload("/api/orgs/logo", bytes.second, "logo", bytes.first.size.toLong()) { bytes.first.inputStream() } }.decode<LogoSent>())
            } catch (e: ApiError) { sending = null; Told.say(e.saying) }
            busy = false
        }
    }
    val photos = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) scope.launch {
            val b = withContext(Dispatchers.Default) { pictureAt(context, uri) }
            when {
                b == null -> Told.say("That file isn’t a picture Beetle can show.")
                // One that is square already isn't asked about.
                abs(b.width - b.height) < minOf(b.width, b.height) * 0.02f -> send(square(b, Cut.of(b)))
                else -> cutting = b
            }
        }
    }
    val words = if (org.pfp != null || sending != null) "Change the photo" else "Add a photo"
    Box(
        modifier.size(76.dp).clickable(enabled = !busy, role = Role.Button) { photos.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }.semantics { contentDescription = words },
    ) {
        val shown = sending
        Box(Modifier.size(72.dp)) {
            if (shown != null) androidx.compose.foundation.Image(shown.asImageBitmap(), null, Modifier.fillMaxSize().clip(com.teamofsilicons.beetle.ui.SquircleShape(20.dp)))
            else if (org.name.isBlank() && org.pfp == null) Box(Modifier.fillMaxSize().clip(com.teamofsilicons.beetle.ui.SquircleShape(20.dp)).background(Ui.muted), contentAlignment = Alignment.Center) { PhIcon(Ph.Image, size = 28.dp, tint = Ui.textMuted) }
            else OrgFace(org, size = 72.dp)
        }
        Box(Modifier.align(Alignment.BottomEnd).size(28.dp).clip(Shapes.avatar).background(Ui.background).border(1.dp, Ui.border, Shapes.avatar), contentAlignment = Alignment.Center) {
            if (busy) Dots(dot = 3.dp) else PhIcon(Ph.Camera, size = 15.dp, tint = Ui.soft)
        }
    }
    cutting?.let { CutSheet(it, { cutting = null }, ::send) }
}

private fun pictureAt(context: Context, uri: Uri): Bitmap? = runCatching { readPicture(context, uri) }.getOrNull()?.takeIf { it.width > 0 && it.height > 0 }

/** The square that is used of a picture, in the picture's own pixels: [side] long, from [x] and [y]. */
data class Cut(val w: Float, val h: Float, val x: Float, val y: Float, val zoom: Float = 1f) {
    val side: Float get() = minOf(w, h) / zoom
    fun moved(dx: Float, dy: Float) = copy(x = (x + dx).coerceIn(0f, w - side), y = (y + dy).coerceIn(0f, h - side))
    /** Larger or smaller around its middle. */
    fun zoomed(to: Float): Cut { val z = to.coerceIn(1f, LARGEST); val was = side; val now = copy(zoom = z); return now.moved((was - now.side) / 2, (was - now.side) / 2) }

    companion object {
        const val LARGEST = 4f
        fun of(b: Bitmap) = of(b.width.toFloat(), b.height.toFloat())
        fun of(w: Float, h: Float): Cut { val s = minOf(w, h); return Cut(w, h, (w - s) / 2, (h - s) / 2) }
    }
}

private fun square(b: Bitmap, c: Cut): Bitmap = createBitmap(SIDE, SIDE).also { out ->
    android.graphics.Canvas(out).drawBitmap(b, android.graphics.Rect(c.x.roundToInt(), c.y.roundToInt(), (c.x + c.side).roundToInt(), (c.y + c.side).roundToInt()), RectF(0f, 0f, SIDE.toFloat(), SIDE.toFloat()), android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG or android.graphics.Paint.ANTI_ALIAS_FLAG))
}

/** As PNG, which keeps what is clear in a mark; a photo that is too large like that, as JPEG. */
private fun Bitmap.small(): Pair<ByteArray, String> {
    fun of(f: Bitmap.CompressFormat, q: Int) = ByteArrayOutputStream().also { compress(f, q, it) }.toByteArray()
    val png = of(Bitmap.CompressFormat.PNG, 100)
    return if (png.size <= MOST) png to "image/png" else of(Bitmap.CompressFormat.JPEG, 88) to "image/jpeg"
}

/** The part of a picture to show: moved with a finger and made larger with two, or with the slider. */
@Composable
private fun CutSheet(picture: Bitmap, onDismiss: () -> Unit, onUse: (Bitmap) -> Unit) = Sheet(onDismiss, title = "Choose the part to show") {
    var cut by remember(picture) { mutableStateOf(Cut.of(picture)) }
    val drawn = remember(picture) { picture.asImageBitmap() }
    Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 6.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Canvas(
            Modifier.size(260.dp).clip(com.teamofsilicons.beetle.ui.SquircleShape(72.dp)).background(Ui.muted).semantics { contentDescription = "The photo. Drag to move it, pinch to size it." }
                .pointerInput(picture) { detectTransformGestures { _, pan, zoom, _ -> val k = cut.side / size.width; cut = cut.zoomed(cut.zoom * zoom).moved(-pan.x * k, -pan.y * k) } },
        ) {
            val k = size.width / cut.side
            drawImage(drawn, dstOffset = IntOffset((-cut.x * k).roundToInt(), (-cut.y * k).roundToInt()), dstSize = IntSize((cut.w * k).roundToInt(), (cut.h * k).roundToInt()), filterQuality = FilterQuality.Medium)
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            PhIcon(Ph.Minus, size = 15.dp, tint = Ui.textMuted)
            Slider(cut.zoom, { cut = cut.zoomed(it) }, Modifier.weight(1f).semantics { contentDescription = "Larger or smaller" }, valueRange = 1f..Cut.LARGEST, colors = SliderDefaults.colors(thumbColor = Ui.accent, activeTrackColor = Ui.accent, inactiveTrackColor = Ui.muted))
            PhIcon(Ph.Plus, size = 15.dp, tint = Ui.textMuted)
        }
        Button("Use it", { onUse(square(picture, cut)) }, Modifier.fillMaxWidth(), big = true)
        Button("Cancel", onDismiss, Modifier.fillMaxWidth(), look = Look.Ghost)
    }
}

/** One line of a list of organizations or people, with what can be done about it at its end. */
@Composable
fun FaceRow(face: @Composable () -> Unit, title: String, about: String? = null, divider: Boolean = true, button: (@Composable () -> Unit)? = null) {
    Row(Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(horizontal = 14.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        face()
        Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
            Text(title, style = Type.label)
            if (!about.isNullOrBlank()) Text(about, style = Type.small)
        }
        button?.invoke()
    }
    if (divider) Box(Modifier.padding(start = 14.dp).fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
}
