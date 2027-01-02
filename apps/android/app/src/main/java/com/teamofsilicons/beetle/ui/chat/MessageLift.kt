package com.teamofsilicons.beetle.ui.chat

import android.content.Context
import android.provider.Settings
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layoutId
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.dismiss
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.util.lerp
import com.teamofsilicons.beetle.data.Entry
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.roundToInt

/**
 * A message pressed and held, as Messages on iPhone does it: the thread behind blurs and dims, the
 * bubble stays sharp where it was and lifts a little, the six quick emoji pop in as one capsule
 * above it, and what can be done with it is a card under it. The page keeps one of these while a
 * message is held: [open] runs from 0 (the thread as it was) to 1 (all of this shown), and the
 * page blurs itself by it.
 */
@Stable
class Held(val id: String, val first: Boolean, val last: Boolean, bounds: Rect) {
    /** Where the bubble is in the thread (in the window): it glides from there, and back to there. */
    var bounds by mutableStateOf(bounds)
    val open = Animatable(0f)
    /** On its way out: nothing on it answers any more. */
    var leaving by mutableStateOf(false)
}

/** "Remove animations" is on (Android's Reduce Motion): things fade, nothing moves. */
fun reducedMotion(context: Context): Boolean =
    Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f

/** With animations removed Compose finishes every animation at once: the plain fade still takes its time. */
private object OwnPace : MotionDurationScale { override val scaleFactor: Float get() = 1f }

/** Shows what is held: quick and springy, or a plain fade when motion is reduced. */
suspend fun Held.show(reduced: Boolean) {
    if (reduced) withContext(OwnPace) { open.animateTo(1f, tween(160)) }
    else open.animateTo(1f, spring(dampingRatio = 0.74f, stiffness = 420f))
}

/** Lets go of it: the bubble settles back, the blur fades. */
suspend fun Held.hide(reduced: Boolean) {
    leaving = true
    if (reduced) withContext(OwnPace) { open.animateTo(0f, tween(140)) }
    else open.animateTo(0f, tween(210))
}

private val BarHeight = 52.dp
private val Slot = 40.dp
private val CardWidth = 250.dp

/**
 * [e] is the message as the thread holds it now (an emoji given elsewhere shows at once). [emoji]:
 * it can be given one. [onReact] gets what a tap on an emoji asks for (null: theirs taken back),
 * [onClose] lets go of it (a tap outside, a swipe down, Back).
 */
@Composable
fun MessageLift(
    held: Held, e: Entry, sender: Who?, names: (String) -> Who?,
    emoji: Boolean, items: List<MenuItem>, reduced: Boolean,
    onReact: (ReactAsk) -> Unit, onMore: () -> Unit, onClose: () -> Unit,
) {
    // The lift itself: up a little as it is picked, and back as it settles.
    val bump = remember { Animatable(1f) }
    LaunchedEffect(held) {
        if (reduced) return@LaunchedEffect
        bump.animateTo(1.04f, tween(130))
        bump.animateTo(1f, spring(dampingRatio = 0.55f, stiffness = 260f))
    }
    fun t(): Float = held.open.value
    fun seen(): Float = t().coerceIn(0f, 1f)
    /** How far things have moved: with motion reduced they are in place from the start, and only fade. */
    fun moved(): Float = if (reduced) 1f else t()

    var origin by remember { mutableStateOf(Offset.Zero) }
    var shown by remember { mutableFloatStateOf(Float.MAX_VALUE) }
    val mine = e.mine
    val soft = oneShape(e)
    val dim = if (android.os.Build.VERSION.SDK_INT >= 31) 0.26f else 0.44f      // no blur before Android 12: the dim does the work
    Box(
        Modifier.fillMaxSize()
            .semantics { paneTitle = "Message actions"; dismiss { onClose(); true } }
            .pointerInput(Unit) { detectTapGestures { onClose() } }
            .pointerInput(Unit) {
                var down = 0f
                detectVerticalDragGestures(onDragStart = { down = 0f }) { _, dy -> down += dy; if (down > 36.dp.toPx()) onClose() }
            }
            .drawWithContent { drawRect(Color.Black, alpha = dim * seen()); drawContent() },
    ) {
        Layout(
            modifier = Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).onGloballyPositioned { origin = it.positionInWindow() },
            content = {
                if (emoji) Bar(e, held, reduced, mine, Modifier.layoutId("bar").graphicsLayer {
                    alpha = seen()
                    val s = lerp(0.55f, 1f, moved()); scaleX = s; scaleY = s
                    transformOrigin = TransformOrigin(if (mine) 0.9f else 0.1f, 1f)
                }, onMore = { if (!held.leaving) onMore() }) { pick -> if (!held.leaving) onReact(pick) }
                Box(
                    Modifier.layoutId("bubble")
                        .graphicsLayer {
                            scaleX = bump.value; scaleY = bump.value
                            transformOrigin = TransformOrigin(if (mine) 1f else 0f, 0.5f)
                            if (reduced) alpha = seen()         // nothing moves: it fades in where it settles
                            // A soft shadow under it, where the bubble is one flat shape to cast it (and all of it shows).
                            if (soft && shown >= size.height) {
                                shadowElevation = 14.dp.toPx() * seen()
                                shape = RoundedCornerShape(Ui.bubble)
                                ambientShadowColor = Color.Black.copy(alpha = 0.5f); spotShadowColor = Color.Black.copy(alpha = 0.5f)
                            }
                        }
                        // A very tall one shows from its top, as much as there is room for.
                        .drawWithContent { clipRect(bottom = lerp(size.height, minOf(shown, size.height), moved().coerceIn(0f, 1f))) { this@drawWithContent.drawContent() } },
                ) {
                    BubbleStack(e, held.first, held.last, sender, names, onLong = null, onOpen = {})
                    // Nothing on the lifted bubble answers: a tap on it lets go, like one beside it.
                    Box(Modifier.matchParentSize().pointerInput(Unit) { detectTapGestures { onClose() } })
                }
                Card(items, Modifier.layoutId("card").graphicsLayer {
                    alpha = seen()
                    val s = lerp(0.7f, 1f, moved()); scaleX = s; scaleY = s
                    transformOrigin = TransformOrigin(if (mine) 0.9f else 0.1f, 0f)
                }) { item -> if (!held.leaving) { item.run(); onClose() } }
            },
        ) { measurables, constraints ->
            val w = constraints.maxWidth
            val h = constraints.maxHeight
            val edge = 10.dp.roundToPx()
            val gap = 8.dp.roundToPx()
            val least = 56.dp.toPx()
            val b = held.bounds.translate(-origin.x, -origin.y)
            val wide = Constraints(maxWidth = (w - 2 * edge).coerceAtLeast(0))
            val bar = measurables.firstOrNull { it.layoutId == "bar" }?.measure(wide)
            val barH = bar?.height ?: 0
            val room = h - 2 * edge
            val cardMax = (room - (if (barH > 0) barH + gap else 0) - gap - minOf(least, b.height)).roundToInt().coerceAtLeast(0)
            val card = measurables.first { it.layoutId == "card" }.measure(wide.copy(maxHeight = cardMax))
            val place = Lift.place(edge.toFloat(), (h - edge).toFloat(), b.top, b.height, barH.toFloat(), card.height.toFloat(), gap.toFloat(), least)
            shown = place.shown
            val bubble = measurables.first { it.layoutId == "bubble" }.measure(Constraints.fixed(b.width.roundToInt().coerceAtLeast(0), b.height.roundToInt().coerceAtLeast(0)))
            layout(w, h) {
                val m = moved()
                val y = lerp(b.top, place.bubble, m)
                val tall = lerp(b.height, place.shown, m.coerceIn(0f, 1f))
                bubble.place(b.left.roundToInt(), y.roundToInt())
                bar?.place(Lift.side(mine, b.left, b.right, bar.width.toFloat(), edge.toFloat(), (w - edge).toFloat()).roundToInt(), (y - gap - barH).roundToInt())
                card.place(Lift.side(mine, b.left, b.right, card.width.toFloat(), edge.toFloat(), (w - edge).toFloat()).roundToInt(), (y + tall + gap).roundToInt())
            }
        }
    }
}

/** The six quick emoji in one capsule, popping in one after another; the ones the carbon gave sit on a tinted circle. */
@Composable
private fun Bar(e: Entry, held: Held, reduced: Boolean, mine: Boolean, modifier: Modifier, onMore: () -> Unit, onPick: (ReactAsk) -> Unit) {
    val scope = rememberCoroutineScope()
    val theirs = given(e)
    Row(
        modifier.shadow(12.dp, Shapes.avatar, ambientColor = Color.Black.copy(alpha = 0.35f), spotColor = Color.Black.copy(alpha = 0.35f))
            .clip(Shapes.avatar).background(Ui.background)
            // A tap between two emoji is not a tap outside.
            .pointerInput(Unit) { detectTapGestures { } }
            // Narrower than all of them, they go past sideways.
            .height(BarHeight).horizontalScroll(rememberScrollState()).padding(horizontal = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // The pop starts at the bubble's side. After the six, a plus: every other emoji.
        val slots = QUICK_REACTIONS.size + 1
        val order = if (mine) (0 until slots).reversed().toList() else (0 until slots).toList()
        @Composable fun popOf(i: Int): Animatable<Float, *> {
            val pop = remember { Animatable(if (reduced) 1f else 0f) }
            LaunchedEffect(held) {
                if (reduced) return@LaunchedEffect
                delay(50L + 30L * order.indexOf(i))
                pop.animateTo(1f, spring(dampingRatio = 0.5f, stiffness = 520f))
            }
            return pop
        }
        QUICK_REACTIONS.forEachIndexed { i, emoji ->
            val pop = popOf(i)
            val given = emoji in theirs
            Box(
                Modifier.size(Slot).padding(2.dp).clip(Shapes.avatar).background(if (given) Ui.accent.copy(alpha = 0.16f) else Color.Transparent)
                    .clickable(onClickLabel = if (given) "Take it back" else "React", role = Role.Button) {
                        // It bounces, and then the overlay closes. One of theirs is taken back, any other added.
                        scope.launch {
                            if (!reduced) { pop.animateTo(1.35f, tween(90)); pop.animateTo(1f, tween(90)) }
                            onPick(reactionTap(e, emoji))
                        }
                    }
                    .semantics { contentDescription = if (given) "$emoji, given" else emoji },
                contentAlignment = Alignment.Center,
            ) {
                Text(emoji, style = Type.body.copy(fontSize = 25.sp, lineHeight = 30.sp), modifier = Modifier.graphicsLayer { scaleX = pop.value; scaleY = pop.value })
            }
        }
        val pop = popOf(QUICK_REACTIONS.size)
        Box(
            Modifier.size(Slot).padding(4.dp).clip(Shapes.avatar).background(Ui.muted).clickable(onClickLabel = "More emoji", role = Role.Button, onClick = onMore)
                .semantics { contentDescription = "More emoji" },
            contentAlignment = Alignment.Center,
        ) { PhIcon(Ph.Plus, size = 16.dp, tint = Ui.secondary, modifier = Modifier.graphicsLayer { scaleX = pop.value; scaleY = pop.value }) }
    }
}

/** What can be done with the message: one card, each row its words on the left and its icon on the right. */
@Composable
private fun Card(items: List<MenuItem>, modifier: Modifier, onPick: (MenuItem) -> Unit) {
    Column(
        modifier.shadow(14.dp, Shapes.overlay, ambientColor = Color.Black.copy(alpha = 0.35f), spotColor = Color.Black.copy(alpha = 0.35f))
            .clip(Shapes.overlay).background(Ui.background).width(CardWidth)
            .pointerInput(Unit) { detectTapGestures { } }
            .verticalScroll(rememberScrollState()),
    ) {
        items.forEachIndexed { i, item ->
            if (i > 0) {
                // A hairline between rows, a wider line where another kind of thing starts.
                if (items[i - 1].group != item.group) Box(Modifier.fillMaxWidth().height(6.dp).background(Ui.muted))
                else Box(Modifier.fillMaxWidth().height(1.dp).background(Ui.border))
            }
            val ink = if (item.danger) Ui.danger else Ui.ink
            Row(
                Modifier.fillMaxWidth().heightIn(min = 44.dp).clickable(role = Role.Button) { onPick(item) }.padding(horizontal = 16.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(item.label, style = Type.body.copy(color = ink), maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(end = 12.dp))
                PhIcon(item.icon, size = 20.dp, tint = ink)
            }
        }
    }
}
