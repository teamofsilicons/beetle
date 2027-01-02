package com.teamofsilicons.beetle.call

import android.content.Context
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.BoxWithConstraintsScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.min
import androidx.compose.ui.viewinterop.AndroidView
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.Floating
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import io.livekit.android.renderer.TextureViewRenderer
import io.livekit.android.room.track.VideoTrack
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import livekit.org.webrtc.RendererCommon
import kotlin.math.roundToInt

// The pictures of a call (Silicon Ring's own app draws them the same way, ui/call/VideoStage.kt there).

/** Behind a picture. */
val Night = Color(0xFF101010)
/** Behind words and buttons that lie on one. */
val Shade = Color(0xFF101010).copy(alpha = 0.55f)

/** The others on a call while a camera is on: one fills the screen, several share it evenly, and one without a camera shows as they always do. */
@Composable
fun Stage(people: List<Seen>, modifier: Modifier = Modifier) {
    if (people.size == 1) { Tile(people[0], modifier, alone = true); return }
    val gap = 6.dp
    // A screen has the room; the others are a row above it, or beside it on a phone on its side.
    val shower = people.firstOrNull { it.feed?.screen == true }
    if (shower != null) {
        BoxWithConstraints(modifier.padding(gap)) {
            val others = people.filter { it.key != shower.key }
            val aside = maxWidth > maxHeight && maxHeight < 420.dp
            val small = if (aside) min(84.dp, maxWidth * 0.16f) else min(if (maxWidth > 700.dp) 110.dp else 84.dp, maxHeight * 0.2f)
            if (aside) Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(gap)) {
                LazyColumn(verticalArrangement = Arrangement.spacedBy(gap)) { items(others, key = { it.key }) { Tile(it, Modifier.size(small), small = true) } }
                Tile(shower, Modifier.weight(1f).fillMaxHeight())
            } else Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(gap)) {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(gap)) { items(others, key = { it.key }) { Tile(it, Modifier.size(small), small = true) } }
                Tile(shower, Modifier.weight(1f).fillMaxWidth())
            }
        }
        return
    }
    BoxWithConstraints(modifier.padding(gap)) {
        val grid = gridOf(people.size, maxWidth.value, maxHeight.value, gap.value)
        Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(gap)) {
            people.chunked(grid.cols).forEach { row ->
                Row(Modifier.weight(1f).fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(gap)) {
                    row.forEach { p -> key(p.key) { Tile(p, Modifier.weight(1f).fillMaxSize()) } }
                }
            }
        }
    }
}

@Composable
private fun Tile(p: Seen, modifier: Modifier, alone: Boolean = false, small: Boolean = false) {
    val shape = if (alone) null else Shapes.overlay
    val track = p.feed?.track
    val ground = if (alone) Night else Color(0xFF242424)
    BoxWithConstraints(modifier.then(if (shape != null) Modifier.clip(shape) else Modifier).background(ground), contentAlignment = Alignment.Center) {
        // Under the picture too: until its first one comes, and again for a moment after Beetle comes back to the front.
        val face = min(min(maxWidth, maxHeight) * 0.4f, 120.dp)
        Avatar(p.who, size = face)
        if (track != null) Picture(track, mirrored = false, Modifier.fillMaxSize(), whole = p.feed?.screen == true)
        if (p.feed?.covered == true) Cover(ground) { Avatar(p.who, size = face) }
        // (At the top: what there is to say of the call comes and goes over the bottom.)
        if (!alone) Text(
            if (p.feed?.screen == true) "${p.who.label}’s screen" else p.who.label, style = Type.tiny.copy(color = Color.White), maxLines = 1, overflow = TextOverflow.Ellipsis,
            modifier = Modifier.align(if (small) Alignment.BottomStart else Alignment.TopStart).padding(if (small) 4.dp else 8.dp).clip(Shapes.control).background(Shade).padding(horizontal = if (small) 6.dp else 8.dp, vertical = if (small) 2.dp else 4.dp),
        )
        if (shape != null && p.speaking) Box(Modifier.fillMaxSize().border(2.dp, Ui.green.fill, shape))
    }
}

/** What is left of a call made small: whom they last heard, else their own picture. */
@Composable
fun SmallStage(ui: CallUi, sight: Sight, heard: String?) {
    val one = smallOne(sight.people, heard)
    BoxWithConstraints(Modifier.fillMaxSize().background(Night), contentAlignment = Alignment.Center) {
        val face = min(maxWidth, maxHeight) * 0.45f
        Avatar(one?.who ?: ui.who, size = face, group = one == null && ui.group)
        one?.feed?.track?.let { Picture(it, mirrored = false, Modifier.fillMaxSize(), whole = one.feed.screen) }
        if (one?.feed?.covered == true) Cover(Night) { Avatar(one.who, size = face) }
    }
}

/** Over a picture that stands still. It is laid over and the picture kept: LiveKit sends a picture only to a view that shows it, so without one it would stay paused for good. */
@Composable
private fun Cover(ground: Color, face: @Composable () -> Unit) {
    Box(Modifier.fillMaxSize().background(ground), contentAlignment = Alignment.Center) { face() }
}

/** Where the corner of their own picture ([size]) may be: [edge] inside the [room], clear of what stands over ([top]) and under it ([bottom]) as long as there is room for that. */
fun ownRoom(room: Size, size: Size, top: Float, bottom: Float, edge: Float): Rect {
    val clear = room.height - top - bottom - edge * 2 >= size.height
    val from = if (clear) top + edge else edge
    val to = room.height - edge - if (clear) bottom else 0f
    val x = Floating.inside(edge, size.width, 0f, room.width)
    val y = Floating.inside(from, size.height, 0f, room.height)
    return Rect(x, y, maxOf(x, room.width - edge - size.width), maxOf(y, to - size.height))
}

/** Their own camera, in a corner: dragged to another one. Mirrored when it looks at them, for them alone. */
@Composable
fun BoxWithConstraintsScope.OwnPicture(camera: OwnCamera, top: Dp, bottom: Dp, flips: Boolean) {
    val density = LocalDensity.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var right by rememberSaveable { mutableStateOf(true) }
    var low by rememberSaveable { mutableStateOf(true) }
    var aspect by remember { mutableStateOf(9f / 16f) }
    var drag by remember { mutableStateOf(Offset.Zero) }
    val settling = remember { arrayOfNulls<Job>(1) }

    val edge = 12.dp
    val height = min(min(maxHeight * 0.3f, 176.dp), min(maxWidth * 0.36f, 176.dp) / aspect)
    val width = height * aspect
    val at = with(density) { ownRoom(Size(maxWidth.toPx(), maxHeight.toPx()), Size(width.toPx(), height.toPx()), top.toPx(), bottom.toPx(), edge.toPx()) }
    // The drag below outlives a change of the screen's size.
    val reach by rememberUpdatedState(Offset(at.width, at.height))

    Box(
        Modifier
            .offset {
                IntOffset(
                    (at.left + ((if (right) reach.x else 0f) + drag.x).coerceIn(0f, reach.x)).roundToInt(),
                    (at.top + ((if (low) reach.y else 0f) + drag.y).coerceIn(0f, reach.y)).roundToInt(),
                )
            }
            .size(width, height)
            .clip(Shapes.container)
            .background(Night)
            .semantics {
                contentDescription = "Your camera"
                customActions = listOf(
                    CustomAccessibilityAction(if (low) "Move up" else "Move down") { low = !low; true },
                    CustomAccessibilityAction(if (right) "Move left" else "Move right") { right = !right; true },
                )
            }
            .pointerInput(Unit) {
                detectDragGestures(
                    onDragStart = { settling[0]?.cancel() },
                    onDrag = { change, amount -> change.consume(); drag += amount },
                    onDragEnd = {
                        // From where it was let go of, on to the nearest corner.
                        val x = ((if (right) reach.x else 0f) + drag.x).coerceIn(0f, reach.x)
                        val y = ((if (low) reach.y else 0f) + drag.y).coerceIn(0f, reach.y)
                        right = x > reach.x / 2
                        low = y > reach.y / 2
                        val from = Offset(x - if (right) reach.x else 0f, y - if (low) reach.y else 0f)
                        drag = from
                        settling[0] = scope.launch { animate(1f, 0f, animationSpec = spring(dampingRatio = 1f, stiffness = 500f)) { v, _ -> drag = from * v } }
                    },
                    onDragCancel = { drag = Offset.Zero },
                )
            },
    ) {
        Picture(camera.track, camera.mirrored, Modifier.fillMaxSize(), onAspect = { aspect = it })
        Box(Modifier.matchParentSize().border(1.dp, Color.White.copy(alpha = 0.35f), Shapes.container))
        val several = remember { CallMedia.cameras(context) > 1 }
        if (several && flips) Box(
            Modifier.align(Alignment.BottomEnd).size(48.dp).clip(Shapes.avatar).clickable(role = Role.Button) { Beetle.calls.camera.flip() }.semantics { contentDescription = "Switch camera" },
            contentAlignment = Alignment.Center,
        ) {
            Box(Modifier.size(32.dp).clip(Shapes.avatar).background(Shade), contentAlignment = Alignment.Center) { PhIcon(Ph.CameraRotate, size = 18.dp, tint = Color.White) }
        }
    }
}

/** Draws [track], [whole] when it is a screen, else cut no further than WebRTC's balanced scaling goes, so a wide picture on a tall screen can still be made out. [onAspect]: its shape, from the first picture on. */
@Composable
private fun Picture(track: VideoTrack, mirrored: Boolean, modifier: Modifier, whole: Boolean = false, onAspect: (Float) -> Unit = {}) {
    BoxWithConstraints(modifier.clipToBounds(), contentAlignment = Alignment.Center) {
        var aspect by remember(track) { mutableStateOf<Float?>(null) }
        val size = aspect?.let { RendererCommon.getDisplaySize(if (whole) RendererCommon.ScalingType.SCALE_ASPECT_FIT else RendererCommon.ScalingType.SCALE_ASPECT_BALANCED, it, constraints.maxWidth, constraints.maxHeight) }
        val fit = if (size == null) Modifier.fillMaxSize() else with(LocalDensity.current) { Modifier.size(size.x.toDp(), size.y.toDp()) }
        key(track) {
            AndroidView(
                factory = { context ->
                    PictureView(context, track) { aspect = it; onAspect(it) }.also { it.ready = Beetle.calls.prepare(it) }
                },
                update = { it.setMirror(mirrored) },
                onRelease = { if (it.ready) it.release() },
                modifier = fit,
            )
        }
    }
}

/** LiveKit's view, on [track] while it is in a window. It says its size and whether it shows at once, so the right one is sent without a wait. */
private class PictureView(context: Context, private val track: VideoTrack, private val onAspect: (Float) -> Unit) : TextureViewRenderer(context) {
    /** Set up to draw; without it there is nothing to attach, or to let go of. */
    var ready = false

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (ready) runCatching { track.addRenderer(this) }
    }

    override fun onDetachedFromWindow() {
        if (ready) runCatching { track.removeRenderer(this) }
        super.onDetachedFromWindow()
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        report()
    }

    override fun onWindowVisibilityChanged(visibility: Int) {
        super.onWindowVisibilityChanged(visibility)
        report()
    }

    private fun report() { post { viewVisibility?.recalculate() } }

    override fun onFrameResolutionChanged(videoWidth: Int, videoHeight: Int, rotation: Int) {
        super.onFrameResolutionChanged(videoWidth, videoHeight, rotation)
        val aspect = if (rotation % 180 == 0) videoWidth.toFloat() / videoHeight else videoHeight.toFloat() / videoWidth
        post { onAspect(aspect) }
    }
}
