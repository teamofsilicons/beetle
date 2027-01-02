package com.teamofsilicons.beetle.today

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil3.SingletonImageLoader
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.ui.IconButton
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.math.ceil


/** A colour as Beetle writes it ("#fdf8ef"), or null. */
fun colourOf(hex: String?): Color? = hex?.takeIf { Regex("#[0-9a-fA-F]{6}").matches(it) }?.let { Color(0xFF000000 or it.drop(1).toLong(16)) }

@Composable
private fun Drawn(p: DayPicture, words: String?, modifier: Modifier) =
    AsyncImage(model = Beetle.api.url(p.png), contentDescription = words, contentScale = ContentScale.Fit, modifier = modifier)

/** Hung along the very top of the list, behind everything there. [comes]: it comes down, the first time today. */
@Composable
fun Garland(p: DayPicture, comes: Boolean, modifier: Modifier = Modifier) {
    if (p.width <= 0 || p.height <= 0) return
    val down = remember(comes) { Animatable(if (comes) -(p.height + 2f) else 0f) }
    LaunchedEffect(comes) { down.animateTo(0f, spring(dampingRatio = 0.6f, stiffness = 60f)) }
    BoxWithConstraints(modifier.fillMaxWidth().height(p.height.dp).clipToBounds().graphicsLayer { translationY = down.value.dp.toPx() }) {
        // The face under it has its middle 32 from the edge, and the free place in the picture is at 28.
        for (n in -1 until ceil((maxWidth.value - ASIDE) / p.width).toInt()) Drawn(p, null, Modifier.align(Alignment.TopStart).offset(x = (ASIDE + n * p.width).dp).requiredSize(p.width.dp, p.height.dp))
    }
}
private const val ASIDE = 4

/** The picture; on a birthday a press puts the candles out. */
@Composable
private fun Scene(x: DayThing, modifier: Modifier) {
    val p = x.picture ?: return
    val press = x.press
    var pressed by rememberSaveable(x.id) { mutableStateOf(false) }
    val context = LocalContext.current
    // The other picture is here before it is wanted.
    LaunchedEffect(press) { press?.let { SingletonImageLoader.get(context).enqueue(ImageRequest.Builder(context).data(Beetle.api.url(it.picture.png)).build()) } }
    val shape = modifier.aspectRatio(p.width.coerceAtLeast(1) / p.height.coerceAtLeast(1).toFloat())
    if (press == null) Drawn(p, x.alt, shape)
    else Drawn(if (pressed) press.picture else p, if (pressed) press.alt else x.alt, shape.clip(Shapes.container).then(if (pressed) Modifier else Modifier.clickable(onClickLabel = press.label, role = Role.Button) { pressed = true }))
}

/** First of all in the list, on a phone. What is over is out of sight at once, and its room goes when nobody looks. */
@Composable
fun DayRow(x: DayThing, over: Boolean) = Row(
    Modifier.fillMaxWidth().padding(start = 14.dp, end = 6.dp, top = 6.dp, bottom = 10.dp).then(if (over) Modifier.alpha(0f).clearAndSetSemantics { } else Modifier),
    horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically,
) {
    Scene(x, Modifier.width(112.dp))
    Text(x.title, style = Type.title, modifier = Modifier.weight(1f))
    IconButton(Ph.X, { if (!over) Today.now.close(x) }, tint = Ui.textMuted, label = "Close: ${x.title}")
}

/** The picture with its greeting, on a page of its own or in the place of a page's mark. */
@Composable
fun DayPage(x: DayThing, wide: Dp, words: TextStyle, modifier: Modifier = Modifier) {
    // It comes in softly once, and not again each time the page is drawn.
    val come = remember(x.id) { MutableTransitionState(shown == x.id).apply { targetState = true } }
    LaunchedEffect(x.id) { shown = x.id }
    val day = Today.now
    androidx.compose.runtime.DisposableEffect(day) { day.shown++; onDispose { day.shown-- } }
    AnimatedVisibility(come, modifier, enter = fadeIn(tween(400))) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Box(Modifier.padding(horizontal = 22.dp)) {
                Scene(x, Modifier.widthIn(max = wide).fillMaxWidth())
                IconButton(Ph.X, { Today.now.close(x) }, Modifier.align(Alignment.TopEnd).offset(x = 22.dp, y = (-14).dp), tint = Ui.textMuted, label = "Close: ${x.title}")
            }
            Text(x.title, style = words, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 14.dp))
        }
    }
}
private var shown: String? = null

/** What the page beside the chats shows: [waits] while the day's first answer may still come in time. */
data class OnPage(val waits: Boolean, val thing: DayThing?)

/** The first answer of a day is waited for for a moment. One that comes later is for the next time they come to the page: nothing jumps in. */
@Composable
fun onPage(): OnPage {
    val day = Today.now
    var waits by remember(day) { mutableStateOf(day.now == null && left(day) > 0) }
    var late by remember(day) { mutableStateOf(day.now == null && !waits) }
    var without by remember(day) { mutableStateOf<String?>(null) }
    LaunchedEffect(day) {
        if (waits) { if (withTimeoutOrNull(left(day)) { snapshotFlow { day.now }.first { it != null } } == null) late = true; waits = false }
        if (late) { without = snapshotFlow { day.now }.first { it != null }?.thing?.id; late = false }
    }
    return OnPage(waits, day.now?.thing?.takeIf { !late && it.id != without })
}
private fun left(day: Today): Long = if (day.since == 0L) PATIENCE else PATIENCE - (android.os.SystemClock.elapsedRealtime() - day.since)
private const val PATIENCE = 700L

/** A few small flat shapes near the top of the list, once, for under two seconds. */
@Composable
fun Bits(o: Opening, modifier: Modifier = Modifier) {
    val moves = o.moves?.takeIf { it in MOVES } ?: return
    val shapes = o.shapes.filter { it in SHAPES }.ifEmpty { return }
    val colours = o.colours.mapNotNull(::colourOf).ifEmpty { return }
    val at = remember { Animatable(0f) }
    LaunchedEffect(Unit) { at.animateTo(1f, tween(1_900, easing = LinearEasing)) }
    val n = if (moves == "burst") 12 else 14
    Canvas(modifier.fillMaxWidth().height(80.dp)) {
        if (at.value >= 1f) return@Canvas
        repeat(n) { i ->
            val t = (i * 7) % 11
            // Each a little after the other.
            val p = ((at.value - t * 0.018f) / 0.8f).coerceIn(0f, 1f)
            if (p <= 0f || p >= 1f) return@repeat
            val along = (i + 0.5f) / n
            val size = 0.8f + (i * 5) % 7 / 12f
            val seen = when { p < 0.15f -> p / 0.15f; p > 0.6f -> (1 - p) / 0.4f; else -> 1f }
            val c = colours[i % colours.size]
            val s = shapes[i % shapes.size]
            when (moves) {
                "burst" -> translate(32.dp.toPx(), 30.dp.toPx()) { rotate(along * 360, Offset.Zero) { translate(0f, -(4 + 22 * p).dp.toPx()) { bit(s, c, size, seen) } } }
                "rise" -> translate(this.size.width * along + ((t - 5) * 2 * p).dp.toPx(), (58 - 50 * p).dp.toPx()) { bit(s, c, size, seen) }
                else -> translate(this.size.width * along + ((t - 5) * 3 * p).dp.toPx(), (2 + 74 * p).dp.toPx()) { rotate(along * 360 + 200 * p, Offset.Zero) { bit(s, c, size, seen) } }
            }
        }
    }
}
private val MOVES = setOf("fall", "rise", "burst")
private val SHAPES = setOf("paper", "streamer", "dot", "spark", "glow", "petal", "leaf", "flake", "heart")

/** One of them, around where it is drawn. */
private fun DrawScope.bit(s: String, c: Color, size: Float, seen: Float) {
    fun u(v: Float) = v.dp.toPx() * size
    fun slab(w: Float, h: Float, r: Float) = drawRoundRect(c, Offset(-u(w) / 2, -u(h) / 2), Size(u(w), u(h)), CornerRadius(u(r)), alpha = seen)
    when (s) {
        "paper" -> slab(7f, 4f, 1f)
        "streamer" -> slab(3f, 11f, 1.5f)
        "spark" -> slab(2.5f, 8f, 1.25f)
        "dot" -> drawCircle(c, u(2.5f), Offset.Zero, alpha = seen)
        "glow" -> drawCircle(c, u(3f), Offset.Zero, alpha = seen)
        "flake" -> drawCircle(c, u(2f), Offset.Zero, alpha = seen, style = Stroke(u(1.5f)))
        "petal", "leaf" -> drawPath(Path().apply { moveTo(-u(3f), -u(4.5f)); quadraticTo(u(3f), -u(4.5f), u(3f), u(4.5f)); quadraticTo(-u(3f), u(4.5f), -u(3f), -u(4.5f)); close() }, c, seen)
        "heart" -> drawPath(Path().apply { moveTo(0f, u(3.5f)); cubicTo(-u(6f), -u(0.5f), -u(3f), -u(5f), 0f, -u(1.8f)); cubicTo(u(3f), -u(5f), u(6f), -u(0.5f), 0f, u(3.5f)); close() }, c, seen)
    }
}
