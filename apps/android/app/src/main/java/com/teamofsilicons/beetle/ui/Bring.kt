package com.teamofsilicons.beetle.ui

import android.content.ClipboardManager
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.Blueprint
import com.teamofsilicons.beetle.data.SiliconSpec
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.home.PageBody
import com.teamofsilicons.beetle.home.Typed
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import kotlinx.coroutines.launch
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject

// One of the carbon's silicons that Silicon Accounts knows already, brought into this Home instead of making a new one
// (web/create.js, reviewPage). Beetle needs its key to run it: the one it has, one the carbon kept, or a new one.

/** A silicon the carbon looks after, as Silicon Accounts tells of it. [here]: this Home has it already. */
@Serializable
data class Bringable(
    val id: String = "", val uuid: String? = null, @SerialName("display_name") val name: String? = null, @SerialName("pfp_url") val pfp: String? = null, val here: Boolean = false,
) {
    val who: Who get() = Who(id = id, name = name?.ifBlank { null } ?: id, pfp = pfp, kind = "silicon", uuid = uuid)
}

private enum class Way { Saved, Have, Fresh }

@Composable
fun BringSiliconScreen(nav: Nav) {
    val scope = rememberCoroutineScope()
    var items by remember { mutableStateOf<List<Bringable>?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }
    var picked by remember { mutableStateOf<Bringable?>(null) }
    var busy by remember { mutableStateOf(false) }

    suspend fun load() {
        problem = null
        try {
            items = BeetleJson.decodeFromJsonElement(ListSerializer(Bringable.serializer()), Beetle.api.get("/api/accounts/silicons").jsonObject["items"] ?: JsonArray(emptyList())).filter { it.uuid != null }
        } catch (e: ApiError) { problem = e.saying }
    }
    LaunchedEffect(Unit) { load() }
    fun leave() { if (!busy) { if (picked != null) { picked = null; problem = null } else nav.back() } }
    BackHandler(busy || picked != null) { leave() }

    fun bring(p: Bringable, way: Way, key: String) {
        busy = true
        problem = null
        val mine = Beetle.repo.silicons.value.firstOrNull { it.id == p.id }
        scope.launch {
            try {
                val asked = buildMap<String, Any?> {
                    put("handle", p.id.removePrefix("si:")); put("uuid", p.uuid); put("here", mine?.stage != null); put("confirm", p.id)
                    when (way) { Way.Saved -> put("saved", true); Way.Fresh -> put("rotate", true); Way.Have -> put("stk", key.trim()) }
                }
                val s = Beetle.api.post("/api/silicons/adopt", json(*asked.map { it.key to it.value }.toTypedArray())).decode<SiliconSpec>()
                Feel.receive()
                Beetle.repo.loadSilicons()
                nav.leave(Screen.BringSilicon)
                // One that ran here already starts again with its key. Another is looked over first.
                nav.go(Screen.NewSilicon(resume = s.handle, visit = System.nanoTime(), start = s.stage == "deployed"))
            } catch (e: ApiError) { problem = e.saying }
            busy = false
        }
    }

    Column(Modifier.fillMaxSize().background(LocalGround.current).imePadding()) {
        val p = picked
        TopBar(p?.who?.name ?: "Bring a silicon", onBack = if (busy) null else ({ leave() }), steps = p != null)
        PageBody {
            val list = items
            when {
                p != null -> How(p, busy, problem, { bring(p, it.first, it.second) })
                problem != null -> Empty(Ph.WifiSlash, "They can’t be read", problem) { Button("Try again", { scope.launch { load() } }, look = Look.Secondary) }
                list == null -> Box(Modifier.fillMaxWidth().padding(60.dp), contentAlignment = Alignment.Center) { Dots() }
                list.isEmpty() -> Empty(Ph.Robot, "None to bring", "Every silicon you look after is one you would make here.")
                else -> {
                    Text("Choose a silicon you look after. It moves into your Home only once you say so.", style = Type.body.copy(color = Ui.secondary), modifier = Modifier.padding(start = 4.dp, end = 4.dp, top = 16.dp, bottom = 14.dp))
                    Card { list.forEach { s -> ListRow(s.who.name, detail = s.id + if (s.here) " · In your Home" else "", leading = { Avatar(s.who, size = 38.dp) }, chevron = true, divider = s != list.last()) { Feel.tap(); picked = s } } }
                }
            }
        }
    }
}

/** How Beetle gets its key, each way with what comes of it. */
@Composable
private fun How(p: Bringable, busy: Boolean, problem: String?, onBring: (Pair<Way, String>) -> Unit) {
    val context = LocalContext.current
    var way by remember(p.id) { mutableStateOf(if (p.here) Way.Saved else Way.Have) }
    var key by remember(p.id) { mutableStateOf("") }
    var sure by remember(p.id) { mutableStateOf(false) }

    @Composable
    fun choice(w: Way, title: String, detail: String?, last: Boolean = false) =
        ListRow(title, Modifier.semantics { role = Role.RadioButton; selected = way == w }, detail = detail, divider = !last, trailing = { PhIcon(if (way == w) Ph.RadioButton else Ph.Circle, size = 22.dp, tint = if (way == w) Ui.accent else Ui.borderStrong) }) { Feel.tick(); way = w }

    Text("Beetle needs its key (its STK) to run ${p.id}.", style = Type.body.copy(color = Ui.secondary), modifier = Modifier.padding(start = 4.dp, end = 4.dp, top = 16.dp, bottom = 14.dp))
    Card {
        if (p.here) choice(Way.Saved, "Use the key Beetle has", null)
        choice(Way.Have, "I have its key", "It begins with stk-")
        choice(Way.Fresh, "Make a new key", "Every earlier key stops working", last = true)
    }
    if (way == Way.Have) Row(Modifier.padding(top = 14.dp), verticalAlignment = Alignment.CenterVertically) {
        Typed(key, { key = it }, "stk-…", Modifier.weight(1f), secret = true, name = "Its key")
        Spacer(Modifier.width(8.dp))
        Button("Paste", { context.getSystemService(ClipboardManager::class.java).primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString()?.trim()?.let { key = it } }, look = Look.Secondary)
    }
    if (way == Way.Fresh) Column(Modifier.padding(top = 14.dp).fillMaxWidth().clip(Shapes.container).background(Ui.coral.tint).padding(12.dp)) {
        Text("This signs it out everywhere. Other copies of it stop working until they get the new key, also if bringing it here fails.", style = Type.body.copy(color = Ui.coral.ink))
        Row(Modifier.padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Sign it out everywhere else", style = Type.label, modifier = Modifier.weight(1f))
            Box(Modifier.semantics(mergeDescendants = true) { contentDescription = "Sign it out everywhere else" }) { Toggle(sure, { Feel.tick(); sure = it }) }
        }
    }
    if (problem != null) Text(problem, style = Type.small.copy(color = Ui.danger), modifier = Modifier.padding(start = 4.dp, end = 4.dp, top = 12.dp))
    Spacer(Modifier.height(18.dp))
    Button("Bring it here", { onBring(way to key) }, Modifier.fillMaxWidth(), look = Look.Primary, big = true, busy = busy, enabled = !busy && when (way) { Way.Saved -> true; Way.Have -> key.isNotBlank(); Way.Fresh -> sure })
}

/** On the page that looks a silicon over before it starts: its apps, which can still be changed. */
@Composable
fun ReviewApps(was: SiliconSpec, nav: Nav) {
    val scope = rememberCoroutineScope()
    val (kept, took) = rememberSilicon(was.handle)
    val now = kept ?: was
    var busy by remember { mutableStateOf(false) }
    // It has apps of its own already. Until then it is to get the usual ones.
    val own = now.base != null || now.appsPicked || now.stage == "deployed"
    ListRow(
        "Apps", detail = if (!own) "The usual ones" else if (now.apps.isEmpty()) "Only messages, calls and files" else now.apps.joinToString(", ", transform = ::appName), icon = Ph.SquaresFour, chevron = !busy,
        trailing = if (busy) ({ Dots(dot = 4.dp) }) else null,
    ) {
        if (busy) return@ListRow
        if (own) { nav.go(Screen.SiliconApps(now.handle)); return@ListRow }
        // The usual ones become its own first, so that one added or taken away is counted from them.
        busy = true
        scope.launch {
            try {
                val b = Beetle.api.get("/api/blueprint").decode<Blueprint>().apps
                val apps = (b.default.filter { it !in b.core } + now.apps).distinct()
                took(Beetle.api.patch("/api/silicons/${Api.enc(now.handle)}", json("apps" to JsonArray(apps.map(::JsonPrimitive)))).decode<SiliconSpec>())
                nav.go(Screen.SiliconApps(now.handle))
            } catch (e: ApiError) { Told.say(e.saying) }
            busy = false
        }
    }
}
