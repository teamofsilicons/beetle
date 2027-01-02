package com.teamofsilicons.beetle.ui

import android.content.Intent
import android.os.Build
import android.provider.Settings
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.Rule
import com.teamofsilicons.beetle.phone.Step
import com.teamofsilicons.beetle.phone.asksFor
import com.teamofsilicons.beetle.phone.choiceShown
import com.teamofsilicons.beetle.phone.choicesLine
import com.teamofsilicons.beetle.phone.whoHas
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** A rule in a few words: "When you reach office", "When a flower shop is a short walk away", "When the phone connects to Honda", "When the phone joins Home 5G", "Weekdays at 08:30", "12 Dec at 12:00". */
fun ruleWords(r: Rule): String {
    // Beetle's own sentence, when it sent one: "Near a flower shop that is next to a river and between 15:00 and 16:00".
    r.says?.takeIf { it.isNotBlank() }?.let { return it }
    val w = r.whenOf
    if (w.group != null) return "Several things at once"
    if (w.kind == "place") return (if (w.event == "exit") "When you leave " else "When you reach ") + (w.place ?: "a place")
    if (w.kind == "near") return "When ${com.teamofsilicons.beetle.phone.Near.a(w.what ?: "place of a kind")} is a short walk away"
    if (w.kind == "bluetooth") return (if (w.event == "disconnect") "When the phone disconnects from " else "When the phone connects to ") + (w.device ?: "a device")
    if (w.kind == "wifi") return (if (w.event == "disconnect") "When the phone leaves " else "When the phone joins ") + (w.network ?: "a Wi-Fi network")
    w.at?.let { at ->
        val t = runCatching { Instant.parse(at) }.getOrNull() ?: return "Once"
        return t.atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("d MMM 'at' HH:mm"))
    }
    val days = w.days.map { it.lowercase().take(3) }.toSet()
    val on = when {
        days.isEmpty() || days.size == 7 -> "Every day"
        days == setOf("mon", "tue", "wed", "thu", "fri") -> "Weekdays"
        days == setOf("sat", "sun") -> "Weekends"
        else -> listOf("mon", "tue", "wed", "thu", "fri", "sat", "sun").filter { it in days }.joinToString(", ") { it.replaceFirstChar { c -> c.uppercase() } }
    }
    return "$on at ${w.time ?: "?"}"
}

@Composable
fun PhoneToolsScreen(nav: Nav) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val state by Beetle.phone.state.collectAsState()
    val me by Beetle.repo.me.collectAsState()
    // Android's own questions for each row are asked by the window's PhoneSetup, as after a silicon's request.
    val setup = LocalPhoneSetup.current ?: return
    var tick by remember { mutableIntStateOf(0) }
    var naming by remember { mutableStateOf(false) }
    var cap by remember { mutableStateOf<String?>(null) }
    LifecycleResumeEffect(Unit) {
        tick++
        onPauseOrDispose { }
    }
    LaunchedEffect(Unit) { Beetle.phone.sync() }
    val placesWork by Beetle.phone.placesWork.collectAsState()
    // Read again whenever the page comes back (from the system's settings, say), or a step was taken.
    val can = remember(tick, setup.tick, placesWork) { Beetle.phone.can() }
    val wifi = remember(tick, setup.tick) { Beetle.phone.wifiNow() }
    val notifications = can.notify
    val bluetooth = can.bluetooth
    val location = can.location
    val exact = can.exactAlarms
    val hasBluetooth = can.hasBluetooth

    Column(Modifier.fillMaxSize().background(LocalGround.current)) {
        com.teamofsilicons.beetle.settings.SettingsBar("What silicons may do", nav)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 14.dp).navigationBarsPadding()) {
            Text(
                // Not "each asks first": what a phone gives any app without asking is open to them from the start.
                listOfNotNull(
                    "Your silicons can use this phone: notify you, ask you things you answer with a tap, keep widgets on your home screen, and remind you by place, time, Bluetooth or Wi-Fi.",
                    if (state.choosing) "For each silicon and each part you choose: Always allow, Ask each time or Deny." else asksFor(state.caps),
                ).joinToString(" "),
                style = Type.small, modifier = Modifier.padding(start = 4.dp, end = 4.dp, top = 14.dp),
            )
            // This phone as the others see it: all of it off with one press, and each part, silicon by silicon.
            state.devices.firstOrNull { it.here }?.let { d -> Spacer(Modifier.height(14.dp)); DeviceSwitch(d); DeviceParts(d) }
            SectionLabel("What Beetle may do")
            Card {
                ListRow(
                    "Notifications", detail = if (notifications) "On" else "Off", icon = Ph.Bell,
                    trailing = {
                        Toggle(notifications, { on ->
                            if (on) setup.run(listOf("notify"))
                            else context.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))
                        })
                    },
                )
                ListRow(
                    "Location",
                    detail = when (location) {
                        "always" -> if (placesWork) "All the time: places work" else "Places need Google Location Accuracy"
                        "foreground" -> "Only while Beetle is open: places need all the time"
                        else -> "Off"
                    },
                    icon = Ph.MapPin,
                    trailing = {
                        when (location) {
                            "off" -> Button("Allow", { setup.run(listOf("location")) }, look = Look.Secondary)
                            "foreground" -> Button("All the time", { setup.run(listOf("location")) }, look = Look.Secondary)
                            else -> if (placesWork) Badge("On", Ui.green) else Button("Turn on", { setup.run(listOf("location")) }, look = Look.Secondary)
                        }
                    },
                )
                if (hasBluetooth) ListRow(
                    "Bluetooth", detail = if (bluetooth) "Rules know when your car or headphones connect" else "For rules like “when I get in the car”",
                    icon = Ph.Bluetooth,
                    trailing = {
                        if (bluetooth) Badge("On", Ui.green)
                        else Button("Allow", { setup.run(listOf("bluetooth")) }, look = Look.Secondary)
                    },
                )
                // To Android, the name of the Wi-Fi network is where the phone is: it takes precise location, all the time.
                if (can.hasWifi) ListRow(
                    "Wi-Fi", detail = if (can.wifi) wifi?.let { "Connected to $it" } ?: "Rules know which network you join or leave" else "For rules like “when I get home”. Needs precise location, all the time",
                    icon = Ph.WifiHigh,
                    trailing = {
                        if (can.wifi) Badge("On", Ui.green)
                        else Button("Allow", { setup.run(listOf("wifi")) }, look = Look.Secondary)
                    },
                )
                ListRow(
                    "Reminders on time", detail = if (exact) "To the minute" else "Within a few minutes", icon = Ph.Alarm, divider = false,
                    trailing = {
                        if (!exact && Build.VERSION.SDK_INT >= 31) Button("Allow", { setup.open(Step.ExactAlarms) }, look = Look.Secondary)
                        else Badge("On", Ui.green)
                    },
                )
            }

            // Part by part: who has it, in a few words; a tap opens its list.
            if (state.caps.isNotEmpty() && state.devices.isEmpty()) {
                SectionLabel("What your silicons may use")
                Card {
                    state.caps.forEachIndexed { i, c ->
                        ListRow(c.label, detail = if (state.choosing && c.mode != "off") choicesLine(state.silicons.map { it.who.label to choiceShown(c.mode, it.choices?.get(c.id)) }) else whoHas(c, state.silicons), icon = capIcon(c.id), chevron = true, divider = i < state.caps.size - 1) { cap = c.id }
                    }
                }
            }
            // A Beetle from before that: one switch per silicon.
            if (state.caps.isEmpty()) SectionLabel("Silicons")
            if (state.caps.isEmpty()) Card {
                if (state.silicons.isEmpty()) ListRow("No silicons yet", detail = "Your own silicons show here", icon = Ph.Robot, divider = false)
                state.silicons.forEachIndexed { i, s ->
                    ListRow(
                        s.name.ifBlank { s.id }, detail = if (s.allowed) "Can use this phone" else "Can’t use this phone",
                        leading = { Avatar(s.who, size = 34.dp) },
                        divider = i < state.silicons.size - 1,
                        trailing = { Toggle(s.allowed, { on -> scope.launch { Beetle.phone.allow(s.handle, on) } }) },
                    )
                }
            }

            SectionLabel("Places")
            Card {
                state.places.forEach { p ->
                    // Who saved it, by name: one of their silicons, or no word when it was them.
                    val by = p.setBy?.let { id -> if (id == me?.account?.id) null else state.silicons.firstOrNull { it.id == id }?.name?.ifBlank { null } ?: id }
                    ListRow(
                        p.name.replaceFirstChar { it.uppercase() }, detail = "Within ${p.radius.toInt()} m" + (by?.let { " · saved by $it" } ?: ""), icon = Ph.MapPin,
                        trailing = { IconButton(Ph.Trash, { scope.launch { Beetle.phone.removePlace(p.name) } }, tint = Ui.textMuted, size = 36.dp, label = "Remove") },
                    )
                }
                ListRow("Save where I am as a place", icon = Ph.Plus, iconTint = Ui.accent, divider = false) {
                    if (location == "off") setup.run(listOf("location")) else naming = true
                }
            }

            SectionLabel("Triggers")
            Card {
                if (state.rules.isEmpty()) ListRow("No triggers yet", detail = "Ask a silicon: “remind me about my meeting when I reach the office”", icon = Ph.Lightning, divider = false)
                state.rules.forEachIndexed { i, r -> RuleRow(r, state, last = i == state.rules.size - 1) }
            }
            Text(
                "They work offline too: what they show appears on time, and silicons hear of it once the phone is back online.",
                style = Type.tiny, modifier = Modifier.padding(start = 4.dp, end = 4.dp, top = 10.dp),
            )
            Spacer(Modifier.height(32.dp))
        }
    }
    cap?.let { CapSheet(it, setup) { cap = null } }
    if (naming) PlaceSheet(onDismiss = { naming = false }) { name ->
        scope.launch {
            val problem = Beetle.phone.placeHere(name)
            Toast.makeText(context, problem ?: "Saved “$name”", Toast.LENGTH_SHORT).show()
            naming = false
        }
    }
}

/** A trigger: whose it is, what it waits for as one sentence, on or paused, and gone with the bin. */
@Composable
fun RuleRow(r: Rule, state: com.teamofsilicons.beetle.data.PhoneState, last: Boolean) {
    val scope = rememberCoroutineScope()
    val who = r.who ?: state.silicons.firstOrNull { it.id == r.silicon || it.handle == r.handle }?.who
    ListRow(
        r.title?.ifBlank { null } ?: r.label.ifBlank { r.notify?.title ?: ruleWords(r) },
        detail = ruleWords(r),
        leading = who?.let { { Avatar(it, size = 34.dp) } },
        icon = if (who != null) null else when (r.whenOf.kind) { "place", "near" -> Ph.MapPin; "bluetooth" -> Ph.Bluetooth; "wifi" -> Ph.WifiHigh; else -> Ph.Clock },
        divider = !last,
        trailing = {
            androidx.compose.foundation.layout.Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                Toggle(!r.paused, { on -> scope.launch { Beetle.phone.pauseRule(r.id, !on) } })
                Spacer(Modifier.width(4.dp))
                IconButton(Ph.Trash, { scope.launch { Beetle.phone.removeRule(r.id) } }, tint = Ui.textMuted, size = 36.dp, label = "Remove")
            }
        },
    )
}

@Composable
private fun PlaceSheet(onDismiss: () -> Unit, onSave: (String) -> Unit) {
    var name by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    Sheet(onDismiss, title = "Name this place") {
        Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp)) {
            Text("Where this phone is now, within about 150 m.", style = Type.small)
            Spacer(Modifier.height(12.dp))
            Field(name, { name = it.take(40) }, "Home, office, gym…", icon = Ph.MapPin)
            Spacer(Modifier.height(14.dp))
            Button("Save", {
                busy = true
                onSave(name.trim().lowercase())
            }, Modifier.fillMaxWidth(), look = Look.Accent, big = true, enabled = name.isNotBlank() && !busy, busy = busy)
        }
    }
}
