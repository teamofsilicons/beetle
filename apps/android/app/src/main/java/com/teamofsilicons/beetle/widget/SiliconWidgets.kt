package com.teamofsilicons.beetle.widget

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.core.content.edit
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.updateAll
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.R
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.accounts.Seat.Companion.forSeat
import com.teamofsilicons.beetle.data.PhoneState
import com.teamofsilicons.beetle.data.SiliconWidget
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.notify.Notifier
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.BeetleTheme
import com.teamofsilicons.beetle.ui.ListRow
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.SectionLabel
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.time.Instant

/**
 * The silicon widgets on this phone's home screen. Each is a spot: Beetle is told of them all, and
 * says what each shows (a widget shown nowhere yet fills an empty one, a silicon can place its own),
 * unless the carbon picked a widget for it themself. Also: asking the home screen to add one, and
 * drawing them again when what they show changes, a countdown moves on or a carousel turns. Each spot is one
 * account's ([seatOf]), and only that account's silicons hear of it.
 */
object SiliconWidgets {
    private const val TAG = "BeetleWidgets"
    const val KEY = "key"
    const val PINNED = "com.teamofsilicons.beetle.widget.PINNED"
    const val REDRAW = "com.teamofsilicons.beetle.widget.REDRAW"

    private fun store(context: Context) = context.getSharedPreferences("beetle-widgets", Context.MODE_PRIVATE)

    /** The home screen's silicon widgets, by Android's ids. */
    fun ids(context: Context): IntArray = runCatching {
        AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, SiliconWidgetReceiver::class.java))
    }.getOrDefault(IntArray(0))

    /**
     * Whose spot [appWidgetId] is: that of the account it was added in, until another is picked for it. One from before there
     * were several is the first's. Null when nobody is signed in there.
     */
    fun seatOf(context: Context, appWidgetId: Int): Seat? {
        val s = store(context)
        val slot = s.getString("a$appWidgetId", null) ?: if (known(context, appWidgetId)) "" else Beetle.accounts.now.value.slot
        return Beetle.accounts.all.value.firstOrNull { it.slot == slot && it.signedIn }
    }

    private fun give(context: Context, appWidgetId: Int, seat: Seat) = store(context).edit { putString("a$appWidgetId", seat.slot) }

    /** Those that are this account's. */
    private fun mine(context: Context): List<Int> = Beetle.seat.let { seat -> ids(context).filter { seatOf(context, it) === seat } }

    fun boundTo(context: Context, appWidgetId: Int): String? = store(context).getString("w$appWidgetId", null)

    private val _changes = MutableStateFlow(0)
    /**
     * Goes up with each change the widgets draw that Beetle's phone state doesn't carry: a widget
     * picked (or gone), a button tapped, a countdown's alarm, signing in or out.
     */
    val changes: StateFlow<Int> = _changes.asStateFlow()

    fun bump() { _changes.value += 1 }

    fun bind(context: Context, appWidgetId: Int, key: String) {
        store(context).edit { putString("w$appWidgetId", key) }
        _changes.value += 1
    }

    fun unbind(context: Context, appWidgetIds: IntArray) {
        val s = store(context)
        s.edit {
            appWidgetIds.forEach { id ->
                remove("w$id")
                s.all.keys.filter { it.startsWith("p$id/") }.forEach { remove(it) }
            }
        }
        _changes.value += 1
    }

    /** A home screen widget is gone: nothing of it is kept. */
    fun gone(context: Context, appWidgetIds: IntArray) {
        unbind(context, appWidgetIds)
        store(context).edit { appWidgetIds.forEach { remove("k$it"); remove("a$it") } }
    }

    /** A Beetle widget on this phone's home screen, as Beetle is told of it: Android's id for it, how big it is, and the widget the carbon picked for it themself. */
    data class Spot(val id: String, val size: String, val pin: String?)

    /** Every silicon widget of this account on the home screen, as a spot. */
    fun spots(context: Context): List<Spot> = mine(context).sorted().map { Spot(it.toString(), sizeOf(context, it), boundTo(context, it)) }

    /** How big home screen widget [appWidgetId] is, as Beetle names sizes (the home screen says, in dp). */
    fun sizeOf(context: Context, appWidgetId: Int): String {
        val o = runCatching { AppWidgetManager.getInstance(context).getAppWidgetOptions(appWidgetId) }.getOrNull() ?: return "small"
        val wide = context.resources.configuration.orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE
        val w = o.getInt(if (wide) AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH else AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH)
        val h = o.getInt(if (wide) AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT else AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT)
        return if (w <= 0 || h <= 0) "small" else Design.sizeOf(w.toFloat(), h.toFloat())
    }

    /**
     * What [appWidgetId] shows: the widget the carbon picked for it; else what Beetle says its spot
     * shows (it fills an empty spot with a widget that shows nowhere yet, and silicons place their
     * own). Null for an empty spot. A Beetle from before spots says nothing: the only widget there
     * is shows then.
     */
    fun shownKey(context: Context, appWidgetId: Int, state: PhoneState): String? =
        boundTo(context, appWidgetId) ?: shownIn(appWidgetId.toString(), state)

    internal fun shownIn(spot: String, state: PhoneState): String? {
        val spots = state.spots ?: return state.widgets.singleOrNull()?.key
        return spots[spot]
    }

    /** Which silicon widgets are on the home screen. */
    fun placedKeys(context: Context, state: PhoneState = Beetle.phone.state.value): List<String> =
        mine(context).mapNotNull { shownKey(context, it, state) }.distinct()

    /** The widget the carbon just asked to add (from a silicon's offer): the new home screen widget is its. */
    fun justPinned(context: Context, all: List<SiliconWidget>): String? {
        val s = store(context)
        return s.getString("pin", null)?.takeIf { k -> System.currentTimeMillis() - s.getLong("pin_at", 0) < 5 * 60_000 && all.any { it.key == k } }
    }

    // A home screen widget Beetle has drawn before: its settings were opened to pick again, not to add it.
    fun known(context: Context, appWidgetId: Int): Boolean = store(context).getBoolean("k$appWidgetId", false)
    fun know(context: Context, appWidgetId: Int) { if (!known(context, appWidgetId)) store(context).edit { if (!contains(context, "a$appWidgetId")) putString("a$appWidgetId", Beetle.accounts.now.value.slot); putBoolean("k$appWidgetId", true) } }
    private fun contains(context: Context, name: String) = store(context).contains(name)

    // ---------- pages: where the carbon turned a carousel to ----------

    private fun turnedOf(context: Context, key: String): Design.Turned =
        store(context).let { s -> Design.Turned(s.getInt(key, 0), s.getLong("$key@", -1).takeIf { it >= 0 }) }

    private fun keepTurned(context: Context, key: String, t: Design.Turned) = store(context).edit {
        putInt(key, t.at)
        if (t.step != null) putLong("$key@", t.step) else remove("$key@")
    }

    /** The page carousel [pages] of home screen widget [appWidgetId] shows now ([every] minutes it moves on by itself). */
    fun pageOf(context: Context, appWidgetId: Int, pages: String, count: Int, every: Int?, nowMs: Long): Int {
        val key = "p$appWidgetId/$pages"
        val was = turnedOf(context, key)
        val now = Design.settled(was, every, nowMs)
        if (now != was) keepTurned(context, key, now)
        return Design.page(count, now.at)
    }

    fun turn(context: Context, appWidgetId: Int, pages: String, by: Int, every: Int?) {
        val key = "p$appWidgetId/$pages"
        keepTurned(context, key, Design.turned(turnedOf(context, key), by, every, System.currentTimeMillis()))
        _changes.value += 1
    }

    private fun forgetPin(context: Context) = store(context).edit { remove("pin"); remove("pin_at") }

    /**
     * Asks the home screen to add silicon widget [key] (it shows its own "Add to home screen?").
     * Android lets only an app in front ask, so from a notification this goes through [PinActivity].
     */
    fun pin(context: Context, key: String): Boolean {
        val manager = AppWidgetManager.getInstance(context)
        if (!manager.isRequestPinAppWidgetSupported) return false
        store(context).edit { putString("pin", key); putLong("pin_at", System.currentTimeMillis()) }
        // Android adds the new widget's id to this: mutable, and only for Beetle's own receiver.
        val done = PendingIntent.getBroadcast(
            context, Notifier.idOf("pinned:$key"),
            Intent(context, SiliconWidgetEvents::class.java).setAction(PINNED).putExtra(KEY, key).forSeat(),
            PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0),
        )
        return runCatching { manager.requestPinAppWidget(ComponentName(context, SiliconWidgetReceiver::class.java), null, done) }
            .onFailure { Log.i(TAG, "Pin refused", it) }.getOrDefault(false)
    }

    /**
     * The carbon picked what a home screen widget shows ([key]), or left it to Beetle and their
     * silicons (null): it draws, and Beetle hears. It is this account's from here on; the one that had it hears too.
     */
    suspend fun placed(context: Context, appWidgetId: Int, key: String?) {
        val before = seatOf(context, appWidgetId)
        give(context, appWidgetId, Beetle.seat)
        if (before !== Beetle.seat) before?.phone?.spotsChanged()
        if (key != null) bind(context, appWidgetId, key) else unbind(context, intArrayOf(appWidgetId))
        forgetPin(context)
        if (key != null) Beetle.notifier.cancelWidgetOffer(key)
        runCatching { SiliconHomeWidget().update(context, GlanceAppWidgetManager(context).getGlanceIdBy(appWidgetId)) }
            .onFailure { Log.w(TAG, "Could not draw", it) }
        Beetle.phone.tellSpots()
    }

    /** What the widgets show changed: they draw again (if any is on the home screen). */
    fun redraw(context: Context) {
        if (ids(context).isEmpty()) return
        Beetle.always.launch { runCatching { SiliconHomeWidget().updateAll(context) }.onFailure { Log.w(TAG, "Could not redraw", it) } }
    }

    /** Signed out: no widget keeps showing (or remembers) what this account's silicons made. An empty spot is free for another account. */
    fun forget(context: Context) {
        val own = Beetle.seat.slot
        val left = ids(context).filter { id -> (store(context).getString("a$id", null) ?: "") == own }
        gone(context, left.toIntArray())
        if (Beetle.accounts.only) store(context).edit { clear() }
        _changes.value += 1
        tapped.clear()
        schedule(context)
    }

    // ---------- a button tapped: "Sent" for a moment ----------

    private val tapped = java.util.concurrent.ConcurrentHashMap<String, Long>()

    fun tap(key: String, button: String) { tapped["$key/$button"] = System.currentTimeMillis(); bump() }
    fun untap(key: String, button: String) { tapped.remove("$key/$button"); bump() }
    fun tappedNow(): Set<String> = tapped.filterValues { System.currentTimeMillis() - it < 10_000 }.keys

    // ---------- countdowns: drawn again when the words change, and at zero ----------

    /**
     * Sets the one alarm the home screen's widgets need next (or none): when a countdown's words
     * change, or a carousel that moves by itself moves on.
     */
    fun schedule(context: Context) {
        val now = Instant.now()
        val next = ids(context).toList().mapNotNull { id ->
            val state = seatOf(context, id)?.phone?.state?.value ?: return@mapNotNull null
            val w = shownKey(context, id, state)?.let { k -> state.widgets.firstOrNull { it.key == k } } ?: return@mapNotNull null
            val design = Design.pick(w, sizeOf(context, id))
            if (design != null) Design.nextChange(Design.parse(design), now)
            else w.countdown?.let { runCatching { Instant.parse(it) }.getOrNull() }?.let { Countdown.nextChange(it, now) }
        }.minOrNull()
        alarm(context, next)
    }

    private fun alarm(context: Context, at: Instant?) {
        val manager = context.getSystemService(AlarmManager::class.java) ?: return
        val intent = PendingIntent.getBroadcast(
            context, Notifier.idOf("widget-redraw"),
            Intent(context, SiliconWidgetEvents::class.java).setAction(REDRAW),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        if (at == null) { manager.cancel(intent); return }
        val ms = at.toEpochMilli()
        // A widget only needs redrawing while the screen is on, so these don't wake the phone. Without
        // exact alarms, a window: Android may put off a plain one by most of the time until it, which
        // would leave a clock counting past zero for hours (Android 12+ widens the window to 10 min).
        runCatching {
            if (Beetle.phone.exactAlarms()) manager.setExact(AlarmManager.RTC, ms, intent)
            else manager.setWindow(AlarmManager.RTC, ms, 60_000L, intent)
        }.onFailure { Log.w(TAG, "No alarm for the countdown", it) }
    }

    // ---------- icons by name ----------

    private var names: Map<String, String>? = null

    /** A Phosphor icon by its name ("bus", "airplane-tilt"), as a character of the app's Phosphor font. */
    fun glyphOf(context: Context, name: String?): String? {
        if (name.isNullOrBlank()) return null
        val all = names ?: runCatching {
            context.resources.openRawResource(R.raw.phosphor_names).bufferedReader().useLines { lines ->
                lines.mapNotNull { line ->
                    val (n, hex) = line.split(' ').takeIf { it.size == 2 } ?: return@mapNotNull null
                    n to String(Character.toChars(hex.toInt(16)))
                }.toMap()
            }
        }.getOrDefault(emptyMap()).also { names = it }
        return all[name]
    }
}

/** Android's answer to a pin (the new widget's id), and the countdowns' alarm. */
class SiliconWidgetEvents : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val pending = goAsync()
        val seat = Seat.of(intent)
        (seat?.scope ?: Beetle.always).launch {
            try {
                when (intent.action) {
                    SiliconWidgets.PINNED -> {
                        val key = intent.getStringExtra(SiliconWidgets.KEY)
                        val id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
                        if (seat != null && key != null && id != AppWidgetManager.INVALID_APPWIDGET_ID) SiliconWidgets.placed(context, id, key)
                    }
                    SiliconWidgets.REDRAW -> {
                        SiliconWidgets.bump()
                        runCatching { SiliconHomeWidget().updateAll(context) }
                    }
                }
            } finally {
                pending.finish()
            }
        }
    }
}

/**
 * "Add to home screen" from a silicon's offer: only an app in front may ask the home screen, so
 * this comes forward for a moment, asks, and goes.
 */
class PinActivity : ComponentActivity() {
    private var asked = false

    override fun onResume() {
        super.onResume()
        if (asked) return
        asked = true
        val key = intent.getStringExtra(SiliconWidgets.KEY)
        val seat = Seat.of(intent)
        if (key != null && seat != null && !seat.inside { SiliconWidgets.pin(this, key) }) {
            Toast.makeText(this, "Add it from your home screen’s widgets: Beetle, Silicon widget.", Toast.LENGTH_LONG).show()
        }
        finish()
    }

    companion object {
        fun intent(context: Context, key: String): Intent = Intent(context, PinActivity::class.java)
            .setAction("com.teamofsilicons.beetle.PIN.$key")
            .putExtra(SiliconWidgets.KEY, key)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
}

/**
 * Which of the silicons' widgets a home screen widget shows: picked as it goes on the home screen
 * (where Android asks), later from its own settings, or with a tap when it has none.
 */
class WidgetChooser : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(statusBarStyle = SystemBarStyle.auto(0, 0), navigationBarStyle = SystemBarStyle.auto(0, 0))
        super.onCreate(savedInstanceState)
        val id = intent?.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID) ?: AppWidgetManager.INVALID_APPWIDGET_ID
        setResult(RESULT_CANCELED, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id))
        if (id == AppWidgetManager.INVALID_APPWIDGET_ID || !Beetle.accounts.now.value.signedIn) { finish(); return }
        // Going on the home screen: nothing to pick. It shows the widget just asked for (a silicon's
        // offer), or what Beetle puts in an empty spot; its settings pick another later.
        if (savedInstanceState == null && intent.action == AppWidgetManager.ACTION_APPWIDGET_CONFIGURE && !SiliconWidgets.known(this, id)) {
            // The offer may be from a silicon of another account than the one on screen.
            val asked = Beetle.accounts.all.value.firstNotNullOfOrNull { s -> SiliconWidgets.justPinned(this, s.phone.state.value.widgets)?.let { s to it } }
            done(asked?.first ?: Beetle.accounts.now.value, id, asked?.second)
            return
        }
        setContent {
            BeetleTheme {
                val seats by Beetle.accounts.all.collectAsState()
                val whose = SiliconWidgets.seatOf(this, id)
                Sheet(onDismiss = { finish() }, title = "Which widget?") { seats.sortedByDescending { it === whose }.forEach { seat ->
                    val state by seat.phone.state.collectAsState()
                    LaunchedEffect(seat) { seat.within { seat.phone.sync() } }
                    val current = SiliconWidgets.boundTo(this@WidgetChooser, id).takeIf { seat === whose }
                    val placed = seat.inside { SiliconWidgets.placedKeys(this@WidgetChooser, state) }
                    // With several accounts, whose silicons these are.
                    seat.label?.let { SectionLabel(it) }
                    ListRow(
                        "Any",
                        detail = if (current == null && seat === whose) "Shown here · your silicons choose" else "Your silicons choose",
                        leading = { PhIcon(Ph.SquaresFour, size = 20.dp, tint = Ui.textMuted, modifier = Modifier.padding(horizontal = 7.dp)) },
                        divider = state.widgets.isNotEmpty(),
                    ) { done(seat, id, null) }
                    state.widgets.forEach { w ->
                        val who = w.silicon?.label
                        ListRow(
                            w.title,
                            detail = listOfNotNull(who?.let { "From $it" }, if (w.key == current) "Shown here" else if (w.key in placed) "On your home screen" else null).joinToString(" · "),
                            leading = { Avatar(w.silicon ?: Who(name = w.title), size = 34.dp) },
                            divider = w != state.widgets.last(),
                        ) { done(seat, id, w.key) }
                    }
                    if (state.widgets.isEmpty()) {
                        Text(
                            "None of your silicons has made one yet. Ask one in its chat, like “keep my next bus on my home screen”.",
                            style = Type.small.copy(color = Ui.textMuted),
                            modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
                        )
                    }
                    Spacer(Modifier.height(4.dp))
                } }
            }
        }
    }

    private fun done(seat: Seat, id: Int, key: String?) {
        SiliconWidgets.know(this, id)
        setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id))
        val app = applicationContext
        seat.scope.launch { SiliconWidgets.placed(app, id, key) }
        finish()
    }

    override fun finish() {
        super.finish()
        if (Build.VERSION.SDK_INT >= 34) overrideActivityTransition(OVERRIDE_TRANSITION_CLOSE, 0, android.R.anim.fade_out)
    }

    companion object {
        fun intent(context: Context, appWidgetId: Int): Intent = Intent(context, WidgetChooser::class.java)
            .setAction("com.teamofsilicons.beetle.PICK.$appWidgetId")
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
}
