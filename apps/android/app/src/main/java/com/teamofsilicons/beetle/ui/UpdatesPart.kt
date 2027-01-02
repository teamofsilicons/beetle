package com.teamofsilicons.beetle.ui

import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.BuildConfig
import com.teamofsilicons.beetle.RootModel
import com.teamofsilicons.beetle.update.AppOut
import com.teamofsilicons.beetle.update.Updater
import kotlinx.serialization.json.JsonObject

/**
 * "Updates and apps" in Settings: this Beetle's version and whether a newer one waits (also one that was put away at the
 * top of the chats), what is new in it, and Beetle for other devices.
 */
@Composable
fun UpdatesPart() {
    val context = LocalContext.current
    val model = androidx.lifecycle.viewmodel.compose.viewModel<RootModel>()
    var apps by remember { mutableStateOf<List<AppOut>>(emptyList()) }
    LaunchedEffect(Unit) {
        model.checkUpdate(now = true)
        // A Beetle from before this says nothing: the link is there all the same.
        runCatching { Beetle.api.get("/api/apps") as? JsonObject }.getOrNull()?.let { apps = AppOut.of(it) }
    }
    val waits = model.waits
    val now = Updater.now
    Column {
        SectionLabel("Beetle for Android")
        Card {
            val about = when {
                now is Updater.Now.Failed -> now.why
                waits != null -> "You have ${BuildConfig.VERSION_NAME}"
                model.answered -> "Up to date"
                else -> "Looking…"
            }
            val host = Beetle.api.base.removePrefix("https://").removePrefix("http://")
            ListRow(
                waits?.let { "Beetle ${it.name} is ready" } ?: "Version ${BuildConfig.VERSION_NAME}", detail = "$about · $host", icon = Ph.BugBeetle, divider = false,
                trailing = waits?.let { r -> { Button(Updater.word(now), { Updater.start(context, r) }, look = Look.Accent, enabled = now !is Updater.Now.Getting) } },
            )
        }
        val mine = apps.firstOrNull { it.id == "android" }
        if (mine?.version != null && mine.news.isNotEmpty()) {
            SectionLabel("What is new in ${mine.version}")
            Card(padding = androidx.compose.foundation.layout.PaddingValues(14.dp)) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    mine.news.forEach { line -> Row { Text("•", style = Type.body.copy(color = Ui.textMuted), modifier = Modifier.padding(end = 8.dp)); Text(line, style = Type.body) } }
                }
            }
        }
        val held = apps.flatMap { a -> a.devices.map { a to it } }
        if (held.isNotEmpty()) {
            SectionLabel("On your devices")
            Card {
                held.forEachIndexed { i, (a, d) ->
                    val has = d.version?.let { "Beetle $it" } ?: "Beetle"
                    ListRow(
                        d.name, detail = if (d.waits) "$has · ${a.version ?: "a newer one"} is ready" else if (d.version != null && a.version != null) "$has · up to date" else has,
                        icon = iconOf(a.id), divider = i < held.size - 1, trailing = if (d.waits) { { Badge("Update there", Ui.blue) } } else null,
                    )
                }
            }
        }
        SectionLabel("Beetle for every device")
        Card {
            apps.filter { it.url != null }.forEach { ListRow("Beetle for ${it.name}", detail = it.about, icon = iconOf(it.id)) }
            ListRow(
                "One link for all of them", detail = "Send it to yourself. It gives each device its own app.", divider = false,
                trailing = {
                    Button("Send", { context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, Beetle.api.base + "/get"), null)) }, look = Look.Secondary)
                },
            )
        }
    }
}

private fun iconOf(id: String) = when (id) {
    "macos" -> Ph.Laptop
    "windows" -> Ph.Desktop
    else -> Ph.DeviceMobile
}
