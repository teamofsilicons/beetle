package com.teamofsilicons.beetle.ui

import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.ask.Ask
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.notify.Notifier
import com.teamofsilicons.beetle.widget.SiliconWidgets

/**
 * Settings for Beetle outside its own screens: who answers "Ask" (the power button, selected text,
 * the Quick Settings tile), silicons at work in the status bar, chats floating over other apps,
 * and the home screen's widgets its silicons made. Each row says how it is now and opens what changes it.
 */
enum class Everywhere { Ask, Notify, Widgets }

/** Its three parts, each in the section of Settings it belongs to. */
@Composable
fun EverywhereSection(show: Everywhere) {
    val context = LocalContext.current
    val rail by Beetle.repo.rail.collectAsState()
    val silicons = remember(rail) { rail.items.filter { it.isSilicon } }
    var picking by remember { mutableStateOf(false) }
    var askName by remember { mutableStateOf(Ask.defaultName()) }
    var assistant by remember { mutableStateOf(Ask.isAssistant(context)) }
    var tile by remember { mutableStateOf<Boolean?>(null) }
    var promoted by remember { mutableStateOf(canPromote(context)) }
    var bubbles by remember { mutableStateOf(bubblesOn(context)) }
    val phone by Beetle.phone.state.collectAsState()
    val bound by SiliconWidgets.changes.collectAsState()
    var siliconPlaced by remember(bound) { mutableStateOf(SiliconWidgets.placedKeys(context)) }
    // Back from Android's settings (or the home screen): read again what they say now.
    LifecycleResumeEffect(Unit) {
        assistant = Ask.isAssistant(context)
        promoted = canPromote(context)
        bubbles = bubblesOn(context)
        siliconPlaced = SiliconWidgets.placedKeys(context)
        onPauseOrDispose {}
    }

    if (show == Everywhere.Ask && silicons.isNotEmpty()) {
        SectionLabel("Ask from anywhere")
        Card {
            ListRow("Who answers", detail = askName ?: silicons.first().title, icon = Ph.Sparkle, chevron = true) { picking = true }
            ListRow(
                "Power button", icon = Ph.Power, chevron = !assistant,
                detail = if (assistant) "Hold it to ask" else "Make Beetle the phone’s assistant",
            ) { open(context, Intent(Settings.ACTION_VOICE_INPUT_SETTINGS)) }
            if (Build.VERSION.SDK_INT >= 33) ListRow(
                "Quick Settings", icon = Ph.SquaresFour,
                detail = when (tile) { true -> "Added"; false -> "Not added"; null -> "Add the Ask tile" },
            ) { Ask.addTile(context) { tile = it } }
            ListRow("Selected text", detail = "Select words in any app, then Ask Beetle", icon = Ph.TextAa, divider = false)
        }
    }

    if (show == Everywhere.Notify && Build.VERSION.SDK_INT >= 30) {
        SectionLabel("Around the phone")
        Card {
            if (Build.VERSION.SDK_INT >= 36) ListRow(
                "Live updates", icon = Ph.Pulse, chevron = !promoted,
                detail = if (promoted) "Silicons at work show in the status bar" else "Show silicons at work in the status bar",
            ) {
                open(context, Intent(Settings.ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))
            }
            ListRow(
                "Floating chats", icon = Ph.PictureInPicture, chevron = true, divider = false,
                detail = if (bubbles) "Chats can float over other apps" else "Off",
            ) {
                open(context, Intent(Settings.ACTION_APP_NOTIFICATION_BUBBLE_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))
            }
        }
    }

    if (show == Everywhere.Widgets) {
        SectionLabel("Made by your silicons")
        Card {
            val pin = remember { AppWidgetManager.getInstance(context).isRequestPinAppWidgetSupported }
            val made = phone.widgets
            if (made.isEmpty()) ListRow("None yet", detail = "Ask a silicon to make you one", icon = Ph.SquaresFour, divider = false)
            // Widgets the carbon's silicons made: each can go on the home screen from here too.
            made.forEachIndexed { i, w ->
                val on = w.key in siliconPlaced
                ListRow(
                    w.title, detail = if (on) "On your home screen" else "From ${w.silicon?.label ?: "a silicon"}",
                    leading = { Avatar(w.silicon ?: Who(name = w.title), size = 26.dp) },
                    divider = i < made.lastIndex,
                    trailing = if (pin && !on) ({ AddPill { SiliconWidgets.pin(context, w.key) } }) else null,
                )
            }
        }
    }

    if (picking) Sheet(onDismiss = { picking = false }, title = "Who answers") {
        silicons.forEach { s ->
            val on = s.title == (askName ?: silicons.first().title)
            ListRow(
                s.title, leading = { Avatar(s.who, size = 34.dp) },
                trailing = if (on) ({ PhIcon(Ph.Check, tint = Ui.accent) }) else null,
                divider = s != silicons.last(),
            ) {
                Ask.pick(s)
                askName = s.title
                picking = false
                com.teamofsilicons.beetle.feel.Feel.tick()
            }
        }
        Spacer(Modifier.width(1.dp))
    }
}

@Composable
private fun AddPill(onClick: () -> Unit) {
    Button("Add", onClick, look = Look.Secondary)
}

private fun canPromote(context: Context): Boolean =
    Build.VERSION.SDK_INT < 36 || runCatching { NotificationManagerCompat.from(context).canPostPromotedNotifications() }.getOrDefault(false)

private fun bubblesOn(context: Context): Boolean = Notifier.bubblesAllowed(context)

private fun open(context: Context, intent: Intent) {
    runCatching { context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        .onFailure { runCatching { context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:${context.packageName}"))) } }
}
