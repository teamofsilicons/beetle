package com.teamofsilicons.beetle.widget

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Paint
import android.graphics.Typeface
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import android.text.format.DateUtils
import android.util.TypedValue
import android.widget.RemoteViews
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.glance.action.Action
import androidx.glance.action.ActionParameters
import androidx.glance.action.actionParametersOf
import androidx.glance.action.clickable
import androidx.glance.appwidget.AndroidRemoteViews
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.PreviewSizeMode
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.appWidgetBackground
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextAlign
import androidx.glance.text.TextDecoration
import androidx.glance.text.TextStyle
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.MainActivity
import com.teamofsilicons.beetle.R
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.accounts.Seat.Companion.forSeat
import com.teamofsilicons.beetle.data.PhoneState
import com.teamofsilicons.beetle.data.SiliconWidget
import com.teamofsilicons.beetle.data.WidgetButton
import com.teamofsilicons.beetle.data.WidgetRow
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.notify.Pictures
import com.teamofsilicons.beetle.phone.EventWorker
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhFill
import com.teamofsilicons.beetle.ui.Ui
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull
import java.time.Instant
import kotlin.math.roundToInt
import kotlinx.coroutines.flow.MutableStateFlow

/**
 * A silicon's widget on the home screen: what the silicon described (a value or a countdown, a bar,
 * rows and tick boxes, buttons), laid out in Beetle's look as far as the size allows. A tap on a
 * button or a tick box goes to the silicon; anywhere else opens its link, or its chat.
 */
class SiliconHomeWidget : GlanceAppWidget() {
    override val sizeMode: SizeMode = SizeMode.Exact

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val appWidgetId = runCatching { GlanceAppWidgetManager(context).getAppWidgetId(id) }.getOrDefault(AppWidgetManager.INVALID_APPWIDGET_ID)
        // Drawn once, it is on the home screen: its settings pick another widget from here on, and
        // Beetle hears of the spot (it may have been added while the app slept).
        if (appWidgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
            SiliconWidgets.know(context, appWidgetId)
            SiliconWidgets.seatOf(context, appWidgetId)?.run { inside { phone.spotsChanged() } }
        }
        // Faces first (they may have to load); the rest is worked out as it draws.
        val faces = SiliconWidgets.seatOf(context, appWidgetId)?.run { within { MadeArt.faces(context, phone.state.value.widgets) } }.orEmpty()
        provideContent {
            // Glance asks provideGlance once a session, so while it shows the widget follows what
            // Beetle sends (state) and what happens here (a tap, a widget picked, the countdown's alarm).
            val changes by SiliconWidgets.changes.collectAsState()
            val seat = remember(changes) { SiliconWidgets.seatOf(context, appWidgetId) }
            val state by remember(seat) { seat?.phone?.state ?: MutableStateFlow(PhoneState()) }.collectAsState()
            val size = LocalSize.current
            val shown = remember(seat, state, changes, size) { MadeShown.of(context, appWidgetId, seat, state, faces, Design.sizeOf(size.width.value, size.height.value)) }
            SiliconBody(shown)
        }
    }

    // The widget picker lays the preview out at a size it chooses: these are the ones it may pick from.
    override val previewSizeMode: PreviewSizeMode = SizeMode.Responsive(setOf(DpSize(150.dp, 150.dp), DpSize(170.dp, 220.dp), DpSize(260.dp, 150.dp), DpSize(300.dp, 230.dp)))

    override suspend fun providePreview(context: Context, widgetCategory: Int) {
        val art = MadeArt.of(context, SAMPLE, MadeArt.faces(context, listOf(SAMPLE)))
        provideContent { SiliconBody(MadeShown(MadeKind.Made, SAMPLE, AppWidgetManager.INVALID_APPWIDGET_ID, null, art, emptySet(), Instant.now(), null)) }
    }

    private companion object {
        /** What the widget picker shows (Android 15): a made-up silicon's bus widget. */
        val SAMPLE = SiliconWidget(
            key = "scout/bus", id = "bus", handle = "scout", chat = "s:scout",
            silicon = Who(id = "si:scout", name = "Scout", kind = "silicon"),
            title = "Bus 42", note = "Park Rd stop", icon = "bus", tone = "blue", value = "7 min", label = "next bus",
            rows = listOf(WidgetRow("8-14", "8:14", "then 8:29"), WidgetRow("traffic", "Traffic is light")),
            buttons = listOf(WidgetButton("leaving-now", "Leaving now")),
        )
    }
}

class SiliconWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = SiliconHomeWidget()

    override fun onDeleted(context: Context, appWidgetIds: IntArray) {
        super.onDeleted(context, appWidgetIds)
        val whose = appWidgetIds.toList().mapNotNull { SiliconWidgets.seatOf(context, it) }.distinct()
        SiliconWidgets.gone(context, appWidgetIds)
        whose.forEach { it.inside { it.phone.spotsChanged() } }
    }

    /** Resized: its spot may be another size now, which Beetle and the silicons design for. */
    override fun onAppWidgetOptionsChanged(context: Context, appWidgetManager: AppWidgetManager, appWidgetId: Int, newOptions: Bundle) {
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions)
        SiliconWidgets.seatOf(context, appWidgetId)?.run { inside { phone.spotsChanged() } }
    }
}

// ---------- taps that go to the silicon ----------

internal val KeyParam = ActionParameters.Key<String>("key")
internal val PartParam = ActionParameters.Key<String>("part")
internal val CheckedParam = ActionParameters.Key<Boolean>("checked")
internal val SpotParam = ActionParameters.Key<Int>("spot")
internal val ByParam = ActionParameters.Key<Int>("by")
internal val EveryParam = ActionParameters.Key<Int>("every")

/** A carousel turned, back or on: the widget shows the other page at once. Nothing is told: it is only where they look. */
class WidgetPage : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val spot = parameters[SpotParam] ?: return
        val pages = parameters[PartParam] ?: return
        SiliconWidgets.turn(context, spot, pages, parameters[ByParam] ?: 1, parameters[EveryParam]?.takeIf { it > 0 })
        runCatching { SiliconHomeWidget().update(context, glanceId) }
    }
}

/** The account whose spot was touched. */
private fun seatAt(context: Context, glanceId: GlanceId): Seat? = runCatching { SiliconWidgets.seatOf(context, GlanceAppWidgetManager(context).getAppWidgetId(glanceId)) }.getOrNull()

/** A button tapped: it says "Sent" for a moment while its silicon hears of it. */
class WidgetTap : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val key = parameters[KeyParam] ?: return
        val button = parameters[PartParam] ?: return
        val started = System.currentTimeMillis()
        SiliconWidgets.tap(key, button)
        runCatching { SiliconHomeWidget().update(context, glanceId) }
        seatAt(context, glanceId)?.let { s -> if (s.within { withTimeoutOrNull(8_000) { s.phone.widgetTap(key, button) } } == null) EventWorker.later(context) }
        delay((2_500 - (System.currentTimeMillis() - started)).coerceAtLeast(0))
        SiliconWidgets.untap(key, button)
        runCatching { SiliconHomeWidget().update(context, glanceId) }
    }
}

/** A tick box ticked (or not): it shows at once, and its silicon hears of it. */
class WidgetTick : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val key = parameters[KeyParam] ?: return
        val row = parameters[PartParam] ?: return
        val checked = parameters[CheckedParam] ?: return
        seatAt(context, glanceId)?.let { s -> if (s.within { withTimeoutOrNull(8_000) { s.phone.widgetTick(key, row, checked) } } == null) EventWorker.later(context) }
    }
}

// ---------- drawing ----------

private enum class MadeKind { SignedOut, None, Pick, Gone, Made }

private class MadeShown(
    val kind: MadeKind, val w: SiliconWidget?, val appWidgetId: Int, val seat: Seat?, val art: MadeArt, val tapped: Set<String>, val now: Instant,
    /** Its own design for this size, when it has one: drawn in place of the standard arrangement. */
    val design: Part?,
) {
    companion object {
        /** What home screen widget [appWidgetId] shows now, at [size] (small, medium, large). */
        fun of(context: Context, appWidgetId: Int, seat: Seat?, state: PhoneState, faces: Map<String, Bitmap>, size: String): MadeShown {
            val signedIn = seat?.signedIn == true || Beetle.accounts.all.value.isNotEmpty()
            val all = if (signedIn) state.widgets else emptyList()
            val key = if (signedIn) SiliconWidgets.shownKey(context, appWidgetId, state) else null
            val w = all.firstOrNull { it.key == key }
            val kind = when {
                !signedIn -> MadeKind.SignedOut
                w != null -> MadeKind.Made
                // What the carbon picked for it is gone; a spot Beetle fills just waits for the next.
                key != null && SiliconWidgets.boundTo(context, appWidgetId) != null -> MadeKind.Gone
                all.isEmpty() -> MadeKind.None
                else -> MadeKind.Pick
            }
            // One alarm serves every widget on the home screen: the next time any of them changes by itself.
            if (signedIn) SiliconWidgets.schedule(context)
            val design = w?.let { Design.pick(it, size) }?.let { Design.parse(it) }
            return MadeShown(kind, w, appWidgetId, seat, MadeArt.of(context, w, faces), SiliconWidgets.tappedNow(), Instant.now(), design)
        }
    }
}

/** A widget's colour, from Silicon UI's tones; gray for one that wants none. */
internal fun toneOf(name: String?): Ui.Tone = when (name) {
    "violet" -> Ui.violet
    "green" -> Ui.green
    "amber" -> Ui.amber
    "orange" -> Ui.orange
    "coral" -> Ui.coral
    "rose" -> Ui.rose
    "gray" -> GRAY
    else -> Ui.blue
}

private val GRAY = Ui.Tone(Color(0xFF737373), Color(0xFF353535), Color(0xFFF0F0F0))

/** The pictures a widget draws (a widget can't use the app's fonts): icons as bitmaps, and the face. */
private class MadeArt(
    val icon: Bitmap?,
    val face: Bitmap?,
    val rows: Map<String, Bitmap>,
    val buttons: Map<String, Bitmap>,
    val boxOn: Bitmap,
    val boxOff: Bitmap,
    val sent: Bitmap,
    val quiet: Bitmap,
    val pick: Bitmap,
) {
    companion object {
        /** The faces of the silicons that made widgets, by their ids. */
        suspend fun faces(context: Context, widgets: List<SiliconWidget>): Map<String, Bitmap> =
            widgets.mapNotNull { it.silicon }.distinctBy { it.id }
                .mapNotNull { who -> runCatching { who.id to Pictures.of(context, who, px = 64) }.getOrNull() }.toMap()

        fun of(context: Context, w: SiliconWidget?, faces: Map<String, Bitmap>): MadeArt {
            val tone = toneOf(w?.tone)
            val made = HashMap<String, Bitmap>()
            fun named(name: String?, color: Color): Bitmap? = SiliconWidgets.glyphOf(context, name)?.let { g ->
                made.getOrPut("$name ${color.toArgb()}") { Widgets.glyph(context, g, 48, color.toArgb()) }
            }
            return MadeArt(
                icon = named(w?.icon, tone.fill),
                face = w?.silicon?.let { faces[it.id] },
                rows = w?.rows.orEmpty().mapNotNull { r -> named(r.icon, Ui.secondary)?.let { r.id to it } }.toMap(),
                buttons = w?.buttons.orEmpty().mapNotNull { b -> named(b.icon, tone.ink)?.let { b.id to it } }.toMap(),
                boxOn = Widgets.glyph(context, PhFill.CheckSquare, 48, tone.fill.toArgb(), fill = true),
                boxOff = Widgets.glyph(context, Ph.Square, 48, Ui.faint.toArgb()),
                sent = Widgets.glyph(context, Ph.Check, 48, tone.ink.toArgb()),
                quiet = Widgets.glyph(context, Ph.BugBeetle, 56, Ui.textMuted.toArgb()),
                pick = Widgets.glyph(context, Ph.SquaresFour, 56, Ui.textMuted.toArgb()),
            )
        }
    }
}

@Composable
private fun SiliconBody(s: MadeShown) {
    val context = LocalContext.current
    val base = GlanceModifier.fillMaxSize().appWidgetBackground().cornerRadius(20.dp).background(c(Ui.background))
    val w = s.w
    val chooser = actionStartActivity(WidgetChooser.intent(context, s.appWidgetId))
    when {
        s.kind == MadeKind.Made && w != null && s.design != null -> {
            // Its own design: the parts as its silicon arranged them, on the ground it chose.
            val d = Draw(context, w, s.appWidgetId, s.tapped, s.now)
            val link = w.link?.takeIf { it.startsWith("https://") }
            val open = if (link != null) actionStartActivity(Intent(Intent.ACTION_VIEW, Uri.parse(link)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            else actionStartActivity(MainActivity.chatIntent(context, w.chat).apply { s.seat?.let { forSeat(it) } })
            DesignBody(d, s.design, GlanceModifier.fillMaxSize().appWidgetBackground().cornerRadius(20.dp).background(c(d.ground)), open, LocalSize.current.width)
        }
        s.kind == MadeKind.Made && w != null -> Made(w, s, base)
        s.kind == MadeKind.SignedOut -> Quiet(base, s.art.quiet, "Sign in to Beetle", actionStartActivity(MainActivity.chatIntent(context, null)))
        s.kind == MadeKind.None -> Quiet(base, s.art.quiet, "Ask a silicon to make you a widget", actionStartActivity(MainActivity.chatIntent(context, null)))
        s.kind == MadeKind.Gone -> Quiet(base, s.art.pick, "Its silicon took this widget away. Tap to pick another", chooser)
        else -> Quiet(base, s.art.pick, "Nothing here yet. Tap to pick a widget", chooser)
    }
}

@Composable
private fun Quiet(base: GlanceModifier, icon: Bitmap, text: String, action: Action) {
    Column(
        base.padding(12.dp).clickable(action),
        verticalAlignment = Alignment.CenterVertically, horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Image(ImageProvider(icon), contentDescription = null, modifier = GlanceModifier.size(22.dp))
        Spacer(GlanceModifier.height(6.dp))
        Text(text, style = TextStyle(color = c(Ui.textMuted), fontSize = 12.sp, textAlign = TextAlign.Center), maxLines = 3)
    }
}

@Composable
private fun Made(w: SiliconWidget, s: MadeShown, base: GlanceModifier) {
    val context = LocalContext.current
    val size = LocalSize.current
    val p = SiliconLayout.plan(w, size.width.value, size.height.value)
    val tone = toneOf(w.tone)
    val pad = SiliconLayout.PAD.dp
    val link = w.link?.takeIf { it.startsWith("https://") }
    val open = if (link != null) actionStartActivity(Intent(Intent.ACTION_VIEW, Uri.parse(link)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    else actionStartActivity(MainActivity.chatIntent(context, w.chat).apply { s.seat?.let { forSeat(it) } })
    val countdown = w.countdown?.let { runCatching { Instant.parse(it) }.getOrNull() }?.let { Countdown.of(it, s.now) }
    // Each part is one child here: Glance drops what a column holds past ten.
    Column(
        base.padding(pad).clickable(open),
        verticalAlignment = if (p.tiny) Alignment.CenterVertically else Alignment.Top,
    ) {
        Header(w, s.art, tone, p, countdown)
        if (p.note) Text(w.note.orEmpty(), style = TextStyle(color = c(Ui.textMuted), fontSize = 11.sp), maxLines = 1, modifier = GlanceModifier.padding(top = 2.dp))
        if (p.big) Column(GlanceModifier.padding(top = SiliconLayout.BIG_GAP.dp)) {
            Value(w, countdown, p.bigSp, Ui.ink, FontWeight.Medium)
            if (!w.label.isNullOrBlank()) Text(w.label, style = TextStyle(color = c(Ui.textMuted), fontSize = 12.sp), maxLines = 1)
        }
        if (p.progress) Progress(w, tone, size.width - pad * 2)
        if (p.rows > 0) Column(GlanceModifier.fillMaxWidth().padding(top = SiliconLayout.ROWS_GAP.dp)) {
            // Short of room, ticked rows go last: what's still to do shows first.
            val rows = (if (p.more > 0) w.rows.sortedBy { it.check == true } else w.rows).take(p.rows)
            val lead = rows.any { it.check != null || s.art.rows[it.id] != null }
            rows.forEach { RowLine(w, it, s.art, lead) }
            if (p.more > 0) Row(GlanceModifier.fillMaxWidth().height(SiliconLayout.ROW.dp), verticalAlignment = Alignment.CenterVertically) {
                if (lead) Spacer(GlanceModifier.width(24.dp))
                Text("${p.more} more", style = TextStyle(color = c(Ui.textMuted), fontSize = 12.sp), maxLines = 1)
            }
        }
        if (p.buttons > 0) {
            Spacer(GlanceModifier.defaultWeight())
            Buttons(w, p.buttons, s)
        }
    }
}

@Composable
private fun Header(w: SiliconWidget, art: MadeArt, tone: Ui.Tone, p: Plan, countdown: Countdown?) {
    Row(GlanceModifier.fillMaxWidth().height(SiliconLayout.HEADER.dp), verticalAlignment = Alignment.CenterVertically) {
        art.icon?.let {
            Box(GlanceModifier.size(22.dp).cornerRadius(6.dp).background(c(tone.tint)), contentAlignment = Alignment.Center) {
                Image(ImageProvider(it), contentDescription = null, modifier = GlanceModifier.size(14.dp))
            }
            Spacer(GlanceModifier.width(7.dp))
        }
        Text(w.title, style = TextStyle(color = c(Ui.ink), fontSize = 13.sp, fontWeight = FontWeight.Medium), maxLines = 1, modifier = GlanceModifier.defaultWeight())
        if (p.inline) {
            Spacer(GlanceModifier.width(6.dp))
            Value(w, countdown, 13, tone.ink, FontWeight.Bold)
        } else if (p.face && art.face != null) {
            Spacer(GlanceModifier.width(6.dp))
            Image(ImageProvider(art.face), contentDescription = w.silicon?.label, modifier = GlanceModifier.size(18.dp))
        }
    }
}

/** The big part: a value, or a countdown (words when days away, a ticking clock within a day). */
@Composable
private fun Value(w: SiliconWidget, countdown: Countdown?, sp: Int, color: Color, weight: FontWeight) {
    val style = TextStyle(color = c(color), fontSize = sp.sp, fontWeight = weight)
    when {
        !w.value.isNullOrBlank() -> Text(w.value, style = style, maxLines = 1)
        countdown is Countdown.Words -> Text(countdown.text, style = style, maxLines = 1)
        // Glance sizes the clock's frame wrongly when left to wrap it (cut short under the title, all the
        // room beside it): the big one spans the widget, the one beside the title is as wide as its text.
        countdown is Countdown.Ticking -> {
            val context = LocalContext.current
            val beside = weight == FontWeight.Bold
            AndroidRemoteViews(
                ticking(context, countdown.target, sp, color, beside),
                modifier = if (beside) GlanceModifier.width(clockWidth(context, countdown.target, sp)) else GlanceModifier.fillMaxWidth(),
            )
        }
        countdown == Countdown.Done -> Text("Now", style = style, maxLines = 1)
    }
}

/**
 * How wide the bold clock beside the title gets: as it is now (it only narrows as it counts down),
 * or past zero ("−00:09") until the redraw that says "Now" comes.
 */
internal fun clockWidth(context: Context, target: Instant, sp: Int): Dp {
    val metrics = context.resources.displayMetrics
    val left = ((target.toEpochMilli() - System.currentTimeMillis()) / 1000).coerceAtLeast(0)
    val paint = Paint().apply {
        typeface = Typeface.DEFAULT_BOLD
        textSize = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp.toFloat(), metrics)
    }
    val px = maxOf(paint.measureText(DateUtils.formatElapsedTime(left)), paint.measureText("\u2212" + DateUtils.formatElapsedTime(599)))
    return (px / metrics.density + 3).dp
}

/** Android's own ticking clock (a widget can't redraw every second), counting down to [target]. */
internal fun ticking(context: Context, target: Instant, sp: Int, color: Color, bold: Boolean): RemoteViews =
    RemoteViews(context.packageName, if (bold) R.layout.widget_countdown_bold else R.layout.widget_countdown).apply {
        val left = target.toEpochMilli() - System.currentTimeMillis()
        setChronometer(R.id.countdown, SystemClock.elapsedRealtime() + left, null, true)
        setChronometerCountDown(R.id.countdown, true)
        setTextColor(R.id.countdown, color.toArgb())
        setTextViewTextSize(R.id.countdown, TypedValue.COMPLEX_UNIT_SP, sp.toFloat())
    }

@Composable
private fun Progress(w: SiliconWidget, tone: Ui.Tone, width: Dp) {
    val v = (w.progress ?: 0.0).coerceIn(0.0, 1.0)
    Column(GlanceModifier.fillMaxWidth().padding(top = 8.dp)) {
        Row(GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(w.progressLabel.orEmpty(), style = TextStyle(color = c(Ui.secondary), fontSize = 11.sp), maxLines = 1, modifier = GlanceModifier.defaultWeight())
            Text("${(v * 100).roundToInt()}%", style = TextStyle(color = c(Ui.ink), fontSize = 11.sp, fontWeight = FontWeight.Bold), maxLines = 1)
        }
        Spacer(GlanceModifier.height(4.dp))
        Box(GlanceModifier.width(width).height(6.dp).cornerRadius(3.dp).background(c(Ui.muted))) {
            val fill = width * v.toFloat()
            if (v > 0.0) Box(GlanceModifier.width(maxOf(fill, 6.dp)).height(6.dp).cornerRadius(3.dp).background(c(tone.fill))) {}
        }
    }
}

@Composable
private fun RowLine(w: SiliconWidget, r: WidgetRow, art: MadeArt, lead: Boolean) {
    val tick = r.check?.let { actionRunCallback<WidgetTick>(actionParametersOf(KeyParam to w.key, PartParam to r.id, CheckedParam to !it)) }
    Row(
        GlanceModifier.fillMaxWidth().height(SiliconLayout.ROW.dp).let { if (tick != null) it.clickable(tick) else it },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        val glyph = when (r.check) { true -> art.boxOn; false -> art.boxOff; null -> art.rows[r.id] }
        if (glyph != null) {
            Image(ImageProvider(glyph), contentDescription = if (r.check == true) "Done" else null, modifier = GlanceModifier.size(16.dp))
            Spacer(GlanceModifier.width(8.dp))
        } else if (lead) Spacer(GlanceModifier.width(24.dp))
        val done = r.check == true
        Text(
            r.text, maxLines = 1, modifier = GlanceModifier.defaultWeight(),
            style = TextStyle(color = c(if (done) Ui.faint else Ui.ink), fontSize = 13.sp, textDecoration = if (done) TextDecoration.LineThrough else TextDecoration.None),
        )
        if (!r.detail.isNullOrBlank()) {
            Spacer(GlanceModifier.width(6.dp))
            Text(r.detail, style = TextStyle(color = c(Ui.textMuted), fontSize = 12.sp), maxLines = 1)
        }
    }
}

@Composable
private fun Buttons(w: SiliconWidget, n: Int, s: MadeShown) {
    val tone = toneOf(w.tone)
    Row(GlanceModifier.fillMaxWidth().height(32.dp)) {
        w.buttons.take(n).forEachIndexed { i, b ->
            if (i > 0) Spacer(GlanceModifier.width(SiliconLayout.BUTTON_GAP.dp))
            val sent = "${w.key}/${b.id}" in s.tapped
            Row(
                GlanceModifier.defaultWeight().height(32.dp).cornerRadius(8.dp).background(c(tone.tint))
                    .clickable(actionRunCallback<WidgetTap>(actionParametersOf(KeyParam to w.key, PartParam to b.id))),
                horizontalAlignment = Alignment.CenterHorizontally, verticalAlignment = Alignment.CenterVertically,
            ) {
                val g = if (sent) s.art.sent else s.art.buttons[b.id]
                if (g != null) {
                    Image(ImageProvider(g), contentDescription = null, modifier = GlanceModifier.size(14.dp))
                    Spacer(GlanceModifier.width(5.dp))
                }
                Text(if (sent) "Sent" else b.label, style = TextStyle(color = c(tone.ink), fontSize = 12.sp, fontWeight = FontWeight.Medium), maxLines = 1)
            }
        }
    }
}
