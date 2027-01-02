package com.teamofsilicons.beetle.ui

import kotlinx.coroutines.withContext
import kotlinx.coroutines.Dispatchers
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.clickable
import androidx.activity.result.PickVisualMediaRequest
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.phone.hasWhat
import com.teamofsilicons.beetle.call.Calls
import com.teamofsilicons.beetle.data.ChatInfo
import com.teamofsilicons.beetle.data.Meter
import com.teamofsilicons.beetle.data.SiliconSpec
import com.teamofsilicons.beetle.data.SiliconStatus
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.data.People
import com.teamofsilicons.beetle.data.requestIn
import com.teamofsilicons.beetle.open.Apps
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.chat.ShareSheet
import kotlinx.coroutines.launch

// ---------- what is left of an AI account ----------

/** Fine, running low, nearly out (web/home.js levelOf). */
fun levelOf(pct: Int?): Ui.Tone? = when {
    pct == null -> null
    pct <= 10 -> Ui.coral
    pct <= 30 -> Ui.amber
    else -> Ui.green
}

/** One limit, like a battery: a full green bar means plenty left. */
@Composable
fun MeterRow(m: Meter) {
    val left = m.leftPct
    val tone = levelOf(left)
    Column {
        Row {
            Text(m.label ?: "Limit", style = Type.small.copy(color = Ui.secondary), modifier = Modifier.weight(1f))
            val words = when {
                left != null -> "$left% left"
                m.remaining != null -> "${m.remaining.toLong()} ${if (m.unit == "ratio") "" else m.unit.orEmpty()} left".replace(Regex("\\s+"), " ")
                else -> ""
            }
            Text(words, style = Type.small.copy(color = Ui.ink, fontWeight = FontWeight(600)))
        }
        if (left != null) {
            Spacer(Modifier.height(6.dp))
            Box(Modifier.fillMaxWidth().height(6.dp).clip(CircleShape).background(Ui.muted)) {
                Box(Modifier.fillMaxWidth(maxOf(2, left) / 100f).height(6.dp).clip(CircleShape).background(tone?.fill ?: Ui.accent))
            }
        }
        if (!m.resetAt.isNullOrBlank()) Text("Resets in ${When.until(m.resetAt)}", style = Type.tiny, modifier = Modifier.padding(top = 4.dp))
    }
}

// ---------- about a chat, or a silicon ----------

/** Whether someone is in the carbon's contacts, and as what: at once, and put back with a word why when Silicon DM could not. */
@Composable
private fun ContactPart(who: Who) {
    val scope = rememberCoroutineScope()
    val features by Beetle.repo.features.collectAsState()
    var saved by remember(who.id) { mutableStateOf<Who?>(null) }
    var read by remember(who.id) { mutableStateOf(false) }
    var naming by remember(who.id) { mutableStateOf(false) }
    LaunchedEffect(who.id, features.contacts) { if (features.contacts) try { saved = People.contact(who.id); read = true } catch (_: ApiError) {} }
    if (!read) return
    fun change(to: Who?, run: suspend () -> Unit) {
        val was = saved
        saved = to
        scope.launch { try { run() } catch (e: ApiError) { saved = was; Told.say(e.saying, "Try again") { change(to, run) } } }
    }
    Spacer(Modifier.height(16.dp))
    Card {
        val s = saved
        if (s == null) ListRow("Add to contacts", icon = Ph.UserPlus, divider = false, onClick = { change(who) { People.save(who.id, who.name.ifBlank { null }) } })
        else {
            ListRow(s.label, detail = "In your contacts", icon = Ph.AddressBook, chevron = true, onClick = { naming = true })
            ListRow("Remove from contacts", icon = Ph.UserMinus, divider = false, onClick = { change(null) { People.forget(who.id) } })
        }
    }
    if (naming) Sheet({ naming = false }, title = "Name in your contacts") {
        var name by remember { mutableStateOf(saved?.name.orEmpty()) }
        Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Field(name, { name = it.take(120) }, who.id)
            Button("Save", { naming = false; val n = name.trim(); change(who.copy(name = n)) { People.save(who.id, n) } }, Modifier.fillMaxWidth(), enabled = name.isNotBlank() && name.trim() != saved?.name)
        }
    }
}

@Composable
fun InfoScreen(key: String, nav: Nav) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val item = Beetle.repo.item(key)
    val silicon = key.startsWith("s:")
    val handle = if (silicon) key.removePrefix("s:") else null
    // What the phone last had of it shows at once; Beetle's own comes quietly after.
    val cidKept = item?.cid ?: if (!silicon) key.removePrefix("c:") else null
    var spec by remember { mutableStateOf(handle?.let { keptSilicon(it) }) }
    var info by remember { mutableStateOf(cidKept?.let { Beetle.kept.read("chatinfo:$it", ChatInfo.serializer()) }) }
    var busy by remember { mutableStateOf<String?>(null) }
    var share by remember { mutableStateOf(false) }
    var access by remember { mutableStateOf(false) }
    var picture by remember { mutableStateOf(false) }
    var preview by remember(key) { mutableStateOf<String?>(null) }
    val phone by Beetle.phone.state.collectAsState()

    // An owner changes the group's picture: Beetle answers the chat as it now is.
    fun change(what: String, ask: suspend (String) -> ChatInfo) {
        val cid = info?.id?.takeIf { it.isNotBlank() } ?: item?.cid ?: return
        busy = "picture"
        scope.launch {
            try {
                info = ask(cid)
                Toast.makeText(context, what, Toast.LENGTH_SHORT).show()
                runCatching { Beetle.repo.loadRail() }
            } catch (e: ApiError) { Toast.makeText(context, e.saying, Toast.LENGTH_LONG).show() }
            busy = null
        }
    }
    val pickPhoto = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) change("Picture changed.") { cid ->
            val bytes = withContext(Dispatchers.IO) { groupPicture(context, uri) } ?: throw ApiError(400, "invalid_input", "That picture could not be read.")
            Beetle.api.upload("/api/chats/${Api.enc(cid)}/picture", "image/jpeg", "picture.jpg", bytes.size.toLong(), method = "PUT") { bytes.inputStream() }.decode<ChatInfo>()
        }
    }
    LaunchedEffect(key) {
        if (handle != null) runCatching { spec = Beetle.api.get("/api/silicons/${Api.enc(handle)}").decode<SiliconSpec>().also { keepSilicon(it) } }
        val cid = cidKept
        if (cid != null) runCatching { info = Beetle.api.get("/api/chats/${Api.enc(cid)}").decode<ChatInfo>().also { Beetle.kept.write("chatinfo:$cid", ChatInfo.serializer(), it) } }
    }
    // How it runs changes while the page is open.
    LaunchedEffect(handle) {
        if (handle != null) Beetle.api.stream("/api/silicons/${Api.enc(handle)}/events").collect { ev ->
            if (ev.str("type") == "status") ev.obj("status")?.let { st -> runCatching { st.decode<SiliconStatus>() }.getOrNull() }?.let { st -> spec = spec?.copy(status = st) }
        }
    }
    val group = item?.isGroup == true || info?.kind == "group"
    // A group's picture is the one the chat itself has, once that is known: it may have just changed.
    // A silicon's own page is the truth about it (its name and photo may have just changed here).
    val who = ((if (silicon) spec?.who else null) ?: item?.who ?: Beetle.repo.invitations.value.requestIn(key)?.with ?: info?.takeIf { !group }?.members?.firstOrNull { !it.me } ?: Who(id = key.substringAfter(':'), name = info?.title ?: "")).let { w -> if (group && info != null) w.copy(pfp = info?.pfp) else w }
    val manages = group && info?.canManage == true
    val owner = spec != null && spec?.role != "guest"

    // A silicon's own picture, by its custodian: Beetle answers the silicon as it now is.
    fun face(what: String, ask: suspend () -> SiliconSpec) {
        busy = "picture"
        scope.launch {
            try {
                spec = ask().also { keepSilicon(it) }
                preview = null
                Toast.makeText(context, what, Toast.LENGTH_SHORT).show()
                Beetle.repo.loadRail()
                Beetle.repo.loadSilicons()
            } catch (e: ApiError) { Toast.makeText(context, e.saying, Toast.LENGTH_LONG).show() }
            busy = null
        }
    }
    val films by Beetle.calls.video.collectAsState()
    LaunchedEffect(key) { Beetle.calls.askVideo(key) }
    val pickFace = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null && handle != null) face("Photo saved.") {
            val bytes = withContext(Dispatchers.IO) { groupPicture(context, uri) } ?: throw ApiError(400, "invalid_input", "That picture could not be read.")
            Beetle.api.upload("/api/silicons/${Api.enc(handle)}/photo", "image/jpeg", "photo", bytes.size.toLong(), method = "PUT") { bytes.inputStream() }.decode<SiliconSpec>()
        }
    }

    Column(Modifier.fillMaxSize().background(Ui.canvas)) {
        TopBar(if (silicon) "Silicon" else if (group) "Group" else "Chat", onBack = { nav.back() })
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 14.dp).navigationBarsPadding(), horizontalAlignment = Alignment.CenterHorizontally) {
            Spacer(Modifier.height(24.dp))
            if (manages || (silicon && owner)) Box(
                Modifier.size(88.dp).clip(Shapes.avatar).clickable(enabled = busy == null, onClickLabel = if (group) "Change the group’s picture" else "Change its avatar", role = Role.Button) { picture = true },
            ) {
                Avatar(who, size = 88.dp, group = group)
                // What pressing it does: a small camera at its foot.
                Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(26.dp).background(Color.Black.copy(alpha = 0.42f)), contentAlignment = Alignment.Center) {
                    if (busy == "picture") Dots(Color.White, 4.dp) else PhIcon(Ph.Camera, size = 14.dp, tint = Color.White)
                }
            } else Avatar(who, size = 88.dp, group = group)
            Spacer(Modifier.height(12.dp))
            Text(info?.title?.takeIf { group } ?: who.label, style = Type.heading, textAlign = TextAlign.Center)
            if (!group) Text(who.id, style = Type.small)
            spec?.status?.state?.let { s -> Spacer(Modifier.height(6.dp)); Badge(s.replaceFirstChar { it.uppercase() }, if (s == "running") Ui.green else if (s == "crashed") Ui.coral else Ui.amber) }
            Spacer(Modifier.height(16.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                if (Apps.offered("ring")) {
                    Button("Call", { Calls.open(context, key, info?.title ?: who.label, who, group) }, look = Look.Secondary, icon = Ph.Phone)
                    if (films[key] == true) Button("Video", { Calls.open(context, key, info?.title ?: who.label, who, group, video = true) }, look = Look.Secondary, icon = Ph.VideoCamera)
                }
                if (silicon && owner) Button("Share", { share = true }, look = Look.Secondary, icon = Ph.UserPlus)
            }
            if (!silicon && !group && (who.id.startsWith("c:") || who.isSilicon)) ContactPart(who)
            // Quiet or not: for any chat in the list, at once (Beetle's refusal puts it back).
            if (item != null) {
                Spacer(Modifier.height(16.dp))
                Card {
                    ListRow(
                        "Mute", detail = "No notifications for this chat", icon = if (item.muted) Ph.BellSlash else Ph.Bell, divider = false,
                        trailing = { Toggle(item.muted, { on -> Beetle.repo.mute(key, on) }) },
                    )
                }
            }
            if (silicon && owner) {
                val mine = phone.silicons.firstOrNull { it.handle == handle }
                SectionLabel("Devices", Modifier.fillMaxWidth())
                Card {
                    // Part by part; from a Beetle before that, one switch for everything.
                    if (mine != null && phone.caps.isNotEmpty()) ListRow("Use this phone", detail = hasWhat(mine, phone.caps), icon = Ph.DeviceMobile, chevron = true, divider = false) { access = true }
                    else ListRow(
                        "Use this phone", detail = "Notifications, where you are, and reminders by place or time", icon = Ph.DeviceMobile, divider = false,
                        trailing = { Toggle(mine?.allowed ?: true, { on -> scope.launch { Beetle.phone.allow(handle!!, on) } }) },
                    )
                }
            }
            // Everything else its custodian can see and change (ui/Silicon.kt).
            spec?.takeIf { silicon && owner && it.role == "custodian" && handle != null }?.let { s -> SiliconSettings(handle!!, s, nav) { next -> spec = next; keepSilicon(next) } }
            val members = info?.members.orEmpty()
            if (group && members.isNotEmpty()) {
                SectionLabel("${members.count { !it.pending }} people", Modifier.fillMaxWidth())
                Card {
                    members.forEachIndexed { i, m ->
                        ListRow(
                            if (m.me) "${m.label} (you)" else m.label, detail = if (m.pending) "Invited" else m.id,
                            leading = { Avatar(m, size = 36.dp) }, divider = i < members.size - 1,
                            trailing = { if (m.owner) Badge("Owner") },
                        )
                    }
                }
            }
            Spacer(Modifier.height(32.dp))
        }
    }
    if (owner && handle != null) preview?.let { seed ->
        Sheet({ if (busy == null) preview = null }, title = "Customize avatar") {
            Column(Modifier.fillMaxWidth().padding(14.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
                CreatureFace(seed, 112.dp, Modifier.size(112.dp).clip(Shapes.avatar).clickable(enabled = busy == null) { preview = Creature.newSeed() })
                Button("Shuffle", { preview = Creature.newSeed() }, look = Look.Secondary, icon = Ph.Shuffle, enabled = busy == null)
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Button("Cancel", { preview = null }, look = Look.Ghost, enabled = busy == null)
                    Button("Save", {
                        face("Avatar saved.") {
                            Beetle.api.put("/api/silicons/${Api.enc(handle)}/avatar", json("pfpSeed" to seed)).decode<SiliconSpec>()
                        }
                    }, look = Look.Accent, busy = busy != null)
                }
            }
        }
    }
    if (picture && owner && silicon) Sheet({ picture = false }) {
        SheetItem(Ph.Shuffle, "Customize avatar") { picture = false; preview = Creature.newSeed() }
        SheetItem(Ph.Image, "Choose a photo") { picture = false; pickFace.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }
        // Taking a chosen photo away brings its pixel creature back.
        if (!spec?.pfp.isNullOrBlank() && !com.teamofsilicons.beetle.data.isIrisDefault(spec?.pfp)) SheetItem(Ph.Trash, "Use its pixel face") {
            picture = false
            face("Its pixel face is back.") { Beetle.api.delete("/api/silicons/${Api.enc(handle!!)}/photo").decode<SiliconSpec>() }
        }
    } else if (picture && manages) Sheet({ picture = false }) {
        SheetItem(Ph.Image, "Choose a picture") { picture = false; pickPhoto.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }
        if (!info?.pfp.isNullOrBlank()) SheetItem(Ph.Trash, "Remove picture", danger = true) {
            picture = false
            change("Picture removed.") { cid -> Beetle.api.delete("/api/chats/${Api.enc(cid)}/picture").decode<ChatInfo>() }
        }
    }
    if (share && handle != null) ShareSheet(handle, who.label) { share = false }
    if (access && handle != null) SiliconAccessSheet(handle, LocalPhoneSetup.current) { access = false }
}
