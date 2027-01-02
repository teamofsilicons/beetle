package com.teamofsilicons.beetle.ui

import kotlinx.coroutines.launch
import android.Manifest
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import com.google.android.gms.common.api.ResolvableApiException
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.LocationSettingsRequest
import com.google.android.gms.location.Priority
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.phone.Step
import com.teamofsilicons.beetle.phone.stepsFor

/**
 * Android's own steps for the parts of the phone, in one place. Given parts ("location", "wifi"…),
 * it walks through what they still need on this phone, one step after another: Android's own
 * question where it has one, Beetle's word first where Android's page needs explaining, and a
 * settings page only when Android leaves no other way. Used after the carbon allows what a silicon
 * asked for, from the "Turn on…" notification, and by Phone tools' rows.
 *
 * The window's model keeps it, so a walk goes on when the phone is turned; [PhoneSetupHost] lends
 * it the window to ask from.
 */
@Stable
class PhoneSetup {
    /** Goes up whenever a setting may have changed: pages read the phone's settings again. */
    var tick by mutableIntStateOf(0)
        private set

    /** Walking through steps now. */
    var running by mutableStateOf(false)
        private set

    /** The step Beetle says a word about before Android's page (all the time, alarms to the minute). */
    internal var asking by mutableStateOf<Step?>(null)

    internal var caps: List<String> = emptyList()
        private set
    private val tried = mutableSetOf<Step>()
    private var waiting = false

    /** The step Android was asked for, and when: a no that comes back at once means it didn't ask. */
    internal var asked: Step? = null
    internal var askedAt = 0L

    internal var host: Host? = null
        set(v) {
            field = v
            if (v != null && waiting) { waiting = false; next() }
        }

    internal interface Host { fun start(step: Step) }

    /** Walks through what [caps] still need on this phone. Nothing shows when nothing is missing. */
    fun run(caps: Collection<String>) {
        this.caps = caps.toList()
        tried.clear()
        asking = null
        running = true
        Beetle.phone.turningOn(this.caps)
        if (host == null) waiting = true else next()
    }

    /** One step by itself, asked of Android directly: the carbon tapped its row. */
    fun open(step: Step) {
        caps = emptyList()
        over()
        asking = null
        host?.start(step)
    }

    /** The step before is done (or was refused): the next one that is still missing, never the same twice. */
    internal fun next() {
        changed()
        if (!running) return
        val step = stepsFor(caps, Beetle.phone.can(), Beetle.prefs.exactOffered, photosOffered = false).firstOrNull { it !in tried }
        if (step == null) { over(); return }
        tried += step
        when (step) {
            Step.Always, Step.Photos -> asking = step
            // Nice to have: offered this once, and never by itself again.
            Step.ExactAlarms -> { Beetle.prefs.exactOffered = true; asking = step }
            else -> host?.start(step) ?: over()
        }
    }

    /** Android was asked for all of it: what a silicon wanted of these parts meanwhile goes on now, or hears that they are off. */
    private fun over() {
        running = false
        Beetle.phone.turningOn(emptyList())
    }

    /** A setting may have changed: Beetle hears what the phone allows now, and places and alarms are set to match. */
    fun changed() {
        tick++
        Beetle.phone.checkIn(force = true)
        Beetle.phone.fences()
        Beetle.phone.alarms()
        Beetle.scope.launch { Beetle.phone.nearLook() }
    }
}

/** The window's [PhoneSetup], for pages that start Android's steps (Phone tools). None in a bubble or the assistant's sheet. */
val LocalPhoneSetup = compositionLocalOf<PhoneSetup?> { null }

/** Lends [setup] this window: Android's questions are asked from it, and Beetle's own sheets show over it. */
@Composable
fun PhoneSetupHost(setup: PhoneSetup) {
    val context = LocalContext.current
    val settings = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { setup.next() }
    val resolve = rememberLauncherForActivityResult(ActivityResultContracts.StartIntentSenderForResult()) { setup.next() }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        val step = setup.asked
        setup.asked = null
        // Still missing, and answered at once: Android didn't ask (it was refused twice before), so
        // only its settings page is left.
        val unasked = step != null && SystemClock.elapsedRealtime() - setup.askedAt < 600 && step in stepsFor(setup.caps, Beetle.phone.can())
        if (unasked) settings.launch(settingsFor(context, step!!)) else setup.next()
    }
    fun ask(step: Step, vararg permissions: String) {
        setup.asked = step
        setup.askedAt = SystemClock.elapsedRealtime()
        permission.launch(arrayOf(*permissions))
    }
    DisposableEffect(setup) {
        val host = object : PhoneSetup.Host {
            override fun start(step: Step) {
                when (step) {
                    Step.Notifications -> {
                        Beetle.prefs.notifyAsked = true
                        if (Build.VERSION.SDK_INT >= 33) ask(step, Manifest.permission.POST_NOTIFICATIONS) else settings.launch(settingsFor(context, step))
                    }
                    Step.Location -> ask(step, Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
                    Step.Always -> if (Build.VERSION.SDK_INT >= 29) ask(step, Manifest.permission.ACCESS_BACKGROUND_LOCATION) else setup.next()
                    // Play services offers to turn the phone's location and Google Location Accuracy on, right here.
                    Step.Accuracy -> {
                        val request = LocationSettingsRequest.Builder()
                            .addLocationRequest(LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 60_000).build())
                            .setAlwaysShow(true).build()
                        LocationServices.getSettingsClient(context).checkLocationSettings(request)
                            .addOnSuccessListener { setup.next() }
                            .addOnFailureListener { e ->
                                if (e is ResolvableApiException) resolve.launch(IntentSenderRequest.Builder(e.resolution).build())
                                else settings.launch(settingsFor(context, step))
                            }
                    }
                    Step.Nearby -> if (Build.VERSION.SDK_INT >= 31) ask(step, Manifest.permission.BLUETOOTH_CONNECT) else setup.next()
                    // Android has no question for this one, only its page.
                    Step.ExactAlarms -> if (Build.VERSION.SDK_INT >= 31) settings.launch(settingsFor(context, step)) else setup.next()
                    Step.Movement -> if (Build.VERSION.SDK_INT >= 29) ask(step, Manifest.permission.ACTIVITY_RECOGNITION) else setup.next()
                    Step.Calendar -> ask(step, Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR)
                    Step.Contacts -> ask(step, Manifest.permission.READ_CONTACTS)
                    // Android's own page of switches, one for each kind; with Beetle closed too, where Android has that.
                    Step.Health -> ask(step, *(com.teamofsilicons.beetle.phone.Health.WHAT.values + com.teamofsilicons.beetle.phone.Health.CLOSED).toTypedArray())
                    Step.Photos -> setup.asking = step
                }
            }
        }
        setup.host = host
        onDispose { if (setup.host === host) setup.host = null }
    }
    when (setup.asking) {
        Step.Always -> AskSheet(
            Ph.MapPin, "Also when Beetle is closed?",
            // Wi-Fi alone: to Android, the name of the network is where the phone is.
            if ("wifi" in setup.caps && "location" !in setup.caps) "So rules know when this phone joins or leaves a Wi-Fi network. Android asks next: choose Allow all the time."
            else "So a silicon can remind you when you reach or leave a place. Android asks next: choose Allow all the time.",
            "Continue",
            onYes = { setup.asking = null; setup.host?.start(Step.Always) },
            onNo = { setup.asking = null; setup.next(); if ("location" in setup.caps) Told.say("OK. Reminders at a place come only while Beetle is open.") },
        )
        Step.ExactAlarms -> AskSheet(
            Ph.Alarm, "Reminders to the minute?",
            "Without it, Android may show a reminder a few minutes late. Android’s page opens next: turn Beetle on there.",
            "Continue",
            onYes = { setup.asking = null; setup.host?.start(Step.ExactAlarms) },
            onNo = { setup.asking = null; setup.next() },
        )
        Step.Photos -> PhotosSheet { setup.asking = null; setup.next() }
        else -> {}
    }
}

/** Android's page for a step it will not ask about itself. */
private fun settingsFor(context: Context, step: Step): Intent = when (step) {
    Step.Notifications -> Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
    Step.Accuracy -> Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)
    Step.ExactAlarms -> Intent(if (Build.VERSION.SDK_INT >= 31) Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM else Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
    else -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
}
