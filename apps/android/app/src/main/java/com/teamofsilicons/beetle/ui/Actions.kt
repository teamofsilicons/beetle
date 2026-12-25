package com.teamofsilicons.beetle.ui

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.InboxItem
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.phone.Need
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull

// What a silicon asked of a part it may use already, where it still takes the carbon: a photo to
// pick, or Android's leave for one thing. (What only waits for Beetle to be open goes on by itself.)

/** What it wants, in a sentence: for the notification and the sheet. */
fun actionWords(item: InboxItem, need: Need): String = when (need) {
    Need.Pick -> (item.args?.get("what") as? JsonPrimitive)?.contentOrNull?.ifBlank { null }?.let { "Would like a photo: $it" } ?: "Would like you to pick a photo."
    Need.Dnd -> if (item.action == "ringer") "Would like to change the ringer. Android has to let Beetle first." else "Would like to change Do Not Disturb. Android has to let Beetle first."
    Need.Settings -> "Would like to change the brightness. Android has to let Beetle first."
    Need.Open -> if (item.part == "clipboard") "Would like to read what you copied. Tap to let it." else "Tap to open Beetle and let it finish."
}

/** Android's page for what is missing. */
private fun pageFor(context: Context, need: Need): Intent = when (need) {
    Need.Dnd -> Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)
    else -> Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS, Uri.parse("package:${context.packageName}"))
}

/** Asks for the next thing that waits; false when there is none. */
@Composable
fun ActionPrompt(): Boolean {
    val waiting by Beetle.phone.waiting.collectAsState()
    val w = waiting.firstOrNull { !it.old && it.need != Need.Open.name } ?: return false
    val need = Need.entries.firstOrNull { it.name == w.need } ?: return false
    val context = LocalContext.current
    val id = w.item.id
    fun settle(images: List<String>?) = Beetle.scope.launch {
        Beetle.phone.settle(id, images?.takeIf { it.isNotEmpty() }?.let { list -> json("photos" to JsonArray(list.map { json("mime" to "image/jpeg", "image" to it) })) })
    }
    val most = (w.item.args?.get("limit") as? JsonPrimitive)?.intOrNull?.coerceIn(1, 10) ?: 1
    var busy by remember(id) { mutableStateOf(false) }
    fun took(uris: List<Uri>) {
        if (uris.isEmpty()) { busy = false; return }
        Beetle.scope.launch { settle(uris.take(most).mapNotNull { Beetle.phone.parts.pictures.small(it, 1280) }) }
    }
    val one = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { took(listOfNotNull(it)) }
    val some = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(maxOf(2, most))) { took(it) }
    val page = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        // Back from Android's page: it is done now, or they left it off, which is their no.
        Beetle.scope.launch { if (allowedNow(context, need)) Beetle.phone.goOn(id) else Beetle.phone.settle(id, null) }
    }
    val images = PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
    val who = w.item.silicon ?: Who(id = w.item.handle.orEmpty(), name = "Your silicon", kind = "silicon")
    Sheet({ settle(null) }, about = id) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Avatar(who, size = 56.dp)
            Spacer(Modifier.height(16.dp))
            Text("${who.label} ${actionWords(w.item, need).replaceFirstChar { it.lowercase() }}", style = Type.heading, textAlign = TextAlign.Center)
            w.item.why?.trim()?.takeIf { it.isNotEmpty() }?.let {
                Spacer(Modifier.height(10.dp))
                Text("“$it”", style = Type.body.copy(color = Ui.secondary), textAlign = TextAlign.Center)
            }
            Spacer(Modifier.height(20.dp))
            Button(if (need == Need.Pick) (if (most > 1) "Choose photos" else "Choose a photo") else "Continue", {
                busy = true
                when {
                    need != Need.Pick -> runCatching { page.launch(pageFor(context, need)) }.onFailure { busy = false }
                    most > 1 -> some.launch(images)
                    else -> one.launch(images)
                }
            }, Modifier.fillMaxWidth(), look = Look.Accent, big = true, busy = busy)
            Spacer(Modifier.height(6.dp))
            Button("Not now", { settle(null) }, Modifier.fillMaxWidth(), look = Look.Ghost)
        }
    }
    return true
}

private fun allowedNow(context: Context, need: Need): Boolean = when (need) {
    Need.Dnd -> context.getSystemService(android.app.NotificationManager::class.java).isNotificationPolicyAccessGranted
    Need.Settings -> Settings.System.canWrite(context)
    else -> true
}

/** Which photos silicons may see: some, or one album. Android's pickers hand Beetle just those. */
@Composable
private fun rememberPhotoChoice(onDone: () -> Unit): Pair<() -> Unit, () -> Unit> {
    val some = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(100)) { if (it.isNotEmpty()) Beetle.phone.parts.pictures.choose(it); onDone() }
    val folder = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { if (it != null) Beetle.phone.parts.pictures.chooseAlbum(it); onDone() }
    return Pair({ some.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }, { folder.launch(null) })
}

@Composable
fun PhotosSheet(onDone: () -> Unit) {
    val (photos, album) = rememberPhotoChoice(onDone)
    Sheet(onDone, title = "Which photos?") {
        Text("Silicons you allow see only these, never the rest of your photos.", style = Type.small, modifier = Modifier.padding(horizontal = 20.dp).padding(bottom = 8.dp))
        SheetItem(Ph.Images, "Choose photos", null) { photos() }
        SheetItem(Ph.Folder, "Choose an album", "What comes into it later too") { album() }
        SheetItem(Ph.X, "Not now", null) { onDone() }
    }
}

/** What is chosen, in the Photos part's own sheet, and a way to change it. */
@Composable
fun PhotosRow() {
    var tick by remember { mutableIntStateOf(0) }
    var choosing by remember { mutableStateOf(false) }
    val words = remember(tick) { Beetle.phone.parts.pictures.words() }
    ListRow(
        words ?: "No photos chosen", modifier = Modifier.padding(horizontal = 6.dp), detail = if (words == null) "They can still ask you to pick one" else "What silicons may see",
        icon = Ph.Images, iconTint = Ui.accent, divider = false,
        trailing = if (words == null) null else { { IconButton(Ph.X, { Beetle.phone.parts.pictures.forget(); tick++ }, tint = Ui.textMuted, size = 36.dp, label = "Choose none") } },
    ) { choosing = true }
    if (choosing) PhotosSheet { choosing = false; tick++ }
}
