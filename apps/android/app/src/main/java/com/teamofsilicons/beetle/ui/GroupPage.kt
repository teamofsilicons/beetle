package com.teamofsilicons.beetle.ui

import android.content.Intent
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DropdownMenuItem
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.ownState
import com.teamofsilicons.beetle.call.Calls
import com.teamofsilicons.beetle.data.Attachment
import com.teamofsilicons.beetle.data.ChatInfo
import com.teamofsilicons.beetle.data.GroupGuest
import com.teamofsilicons.beetle.data.GroupRule
import com.teamofsilicons.beetle.data.PeopleFound
import com.teamofsilicons.beetle.data.Lookup
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.guests
import com.teamofsilicons.beetle.data.heirs
import com.teamofsilicons.beetle.data.inside
import com.teamofsilicons.beetle.data.mayDescribe
import com.teamofsilicons.beetle.data.mayInvite
import com.teamofsilicons.beetle.data.mayLeave
import com.teamofsilicons.beetle.data.mayManage
import com.teamofsilicons.beetle.data.mayName
import com.teamofsilicons.beetle.data.mayPicture
import com.teamofsilicons.beetle.data.mayTakeOut
import com.teamofsilicons.beetle.data.number
import com.teamofsilicons.beetle.data.owners
import com.teamofsilicons.beetle.data.sorted
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.notify.ReplyReceiver
import com.teamofsilicons.beetle.open.Apps
import com.teamofsilicons.beetle.open.OpenSheet
import com.teamofsilicons.beetle.open.rememberOpener
import com.teamofsilicons.beetle.ui.chat.Links
import com.teamofsilicons.beetle.ui.chat.MediaViewer
import com.teamofsilicons.beetle.ui.chat.Paged
import com.teamofsilicons.beetle.ui.chat.PinsSheet
import com.teamofsilicons.beetle.ui.chat.SearchSheet
import com.teamofsilicons.beetle.ui.chat.SharedSheet
import com.teamofsilicons.beetle.ui.chat.srcOf
import com.teamofsilicons.beetle.data.Change
import com.teamofsilicons.beetle.data.Changes
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

// A group's page: its picture, name and what it is about, calling it, its people and who is there now, its link and
// who asks to come in, what was shared and pinned, muting it, who may change what, leaving it and ending it. Each part
// shows only what the one who looks may do; Beetle says what that is. The same order and words as on the web
// (web/group.js).

/** A message to show once its chat is on screen: found from the group's page, which is another page than the chat. */
object JumpTo { var at by ownState<Pair<String, String>?> { null } }

private const val FIRST = 8       // people shown before "Show all"
private const val MANY = 12       // more than this, and they can be searched

/** What is asked before it is done. */
private class Ask(val title: String, val text: String?, val yes: String, val danger: Boolean = true, val no: String = "Cancel", val run: suspend () -> Unit)
private enum class Up { Picture, Add, Heir, Search, Shared, Links, Pins }

@Composable
fun GroupScreen(key: String, nav: Nav) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val g = remember(key) { GroupModel(key.removePrefix("c:")) }
    val rail by Beetle.repo.rail.collectAsState()
    val item = (rail.items + rail.hidden).firstOrNull { it.key == key }
    val features by Beetle.repo.features.collectAsState()
    val films by Beetle.calls.video.collectAsState()
    val opener = rememberOpener(nav)
    var asking by remember { mutableStateOf<Ask?>(null) }
    var up by remember { mutableStateOf<Up?>(null) }
    var about by remember { mutableStateOf<Who?>(null) }
    var viewing by remember { mutableStateOf<Attachment?>(null) }
    LaunchedEffect(key) { Beetle.calls.askVideo(key) }
    LaunchedEffect(key) {
        // Nothing is left to show of it: back to the list of chats.
        g.onLeft = { while (nav.stack.size > 1 && nav.back()) Unit }
        g.follow()
    }
    fun jump(id: String) { up = null; JumpTo.at = key to id; nav.go(Screen.Chat(key)) }
    val info = g.info

    Column(Modifier.fillMaxSize().background(LocalGround.current)) {
        TopBar("Group", onBack = { nav.back() })
        Column(Modifier.fillMaxSize().imePadding().verticalScroll(rememberScrollState()), horizontalAlignment = Alignment.CenterHorizontally) {
            if (info == null) {
                if (g.problem == null) Box(Modifier.fillMaxWidth().padding(top = 90.dp), contentAlignment = Alignment.Center) { Dots(Ui.faint) }
                else Empty(if (g.out) Ph.UsersThree else Ph.WarningCircle, if (g.out) g.problem!! else "This can’t be read right now", if (g.out) null else g.problem, Modifier.padding(top = 40.dp)) {
                    if (!g.out) Button("Try again", { scope.launch { g.load() } }, look = Look.Secondary)
                }
                return@Column
            }
            val who = Who(id = g.cid, name = info.title, pfp = info.pfp)
            fun call(video: Boolean) = Calls.open(context, key, info.title, who, true, video = video)
            Column(Modifier.widthIn(max = 620.dp).fillMaxWidth().padding(horizontal = 14.dp).navigationBarsPadding().padding(bottom = 32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                // ---------- who it is ----------
                Spacer(Modifier.height(24.dp))
                if (info.mayPicture) Box(Modifier.size(112.dp).clip(Shapes.avatar).clickable(onClickLabel = "Change the picture", role = Role.Button) { up = Up.Picture }.semantics { contentDescription = "The group’s picture" }) {
                    Avatar(who, size = 112.dp, group = true)
                } else Avatar(who, size = 112.dp, group = true)
                // A small camera at its foot says what pressing it does.
                if (info.mayPicture) Box(Modifier.height(0.dp)) {
                    Box(Modifier.offset(x = 40.dp, y = (-32).dp).size(34.dp).clip(CircleShape).background(Ui.background).border(1.dp, Ui.border, CircleShape), contentAlignment = Alignment.Center) { PhIcon(Ph.Camera, size = 18.dp, tint = Ui.ink) }
                }
                Spacer(Modifier.height(10.dp))
                GroupWords(info.title, "Name", Type.heading, 120, info.mayName) { g.rename(it) }
                if (info.mayDescribe || info.description.isNotBlank())
                    GroupWords(info.description, "Description", Type.body.copy(color = Ui.secondary), 4000, info.mayDescribe, empty = "Add a description", hint = "What is this group about?", long = true) { g.describe(it) }
                Spacer(Modifier.height(4.dp))
                Row(Modifier.semantics(mergeDescendants = true) {}, verticalAlignment = Alignment.CenterVertically) {
                    Text(info.number.words, style = Type.small)
                    if (g.here.size > 1) {
                        Spacer(Modifier.width(8.dp))
                        Box(Modifier.size(7.dp).clip(CircleShape).background(Ui.green.fill))
                        Spacer(Modifier.width(5.dp))
                        Text("${g.here.size} here now", style = Type.small.copy(color = Ui.green.ink))
                    }
                }
                Spacer(Modifier.height(18.dp))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally)) {
                    val one = Modifier.weight(1f, fill = false).widthIn(max = 120.dp).fillMaxWidth()
                    if (Apps.offered("ring")) {
                        Act(Ph.Phone, "Call", one) { call(false) }
                        if (films[key] == true) Act(Ph.VideoCamera, "Video", one) { call(true) }
                    }
                    if (features.search) Act(Ph.MagnifyingGlass, "Search", one) { up = Up.Search }
                    if (info.mayInvite) Act(Ph.UserPlus, "Add", one) { up = Up.Add }
                    else if (features.shared) Act(Ph.Images, "Shared", one) { up = Up.Shared }
                }

                // ---------- who asks to come in ----------
                g.link?.requests?.takeIf { it.isNotEmpty() }?.let { asks ->
                    Section(if (asks.size > 1) "Waiting to join · ${asks.size}" else "Waiting to join")
                    Card {
                        asks.forEachIndexed { i, a ->
                            Column(Modifier.padding(horizontal = 14.dp, vertical = 12.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Avatar(a.who, size = 40.dp)
                                    Spacer(Modifier.width(12.dp))
                                    Column(Modifier.weight(1f)) { OneLine(a.who.label, Type.label); OneLine(a.who.id, Type.small) }
                                }
                                Spacer(Modifier.height(10.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button("Decline", { scope.launch { g.answer(a, false) } }, Modifier.weight(1f), look = Look.Secondary, enabled = g.busy == null)
                                    Button("Accept", { scope.launch { g.answer(a, true) } }, Modifier.weight(1f), look = Look.Accent, busy = g.busy == a.id, enabled = g.busy == null || g.busy == a.id)
                                }
                            }
                            if (i < asks.size - 1) Line()
                        }
                    }
                }

                // ---------- its people ----------
                People(g, info, onAdd = { up = Up.Add }, onAbout = { about = it }, onAsk = { asking = it })

                // ---------- its link ----------
                g.link?.takeIf { info.mayInvite }?.let { link ->
                    Section("Group link")
                    Card {
                        val l = link.link
                        if (l != null) {
                            Row(Modifier.padding(start = 12.dp, end = 4.dp, top = 10.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                                Box(Modifier.weight(1f).height(40.dp).clip(Shapes.control).background(Ui.muted).padding(horizontal = 10.dp), contentAlignment = Alignment.CenterStart) {
                                    Text(l.replace(Regex("^https?://"), ""), style = Type.mono, maxLines = 1, overflow = TextOverflow.MiddleEllipsis)
                                }
                                Spacer(Modifier.width(8.dp))
                                Button("Copy", { scope.launch { g.copyLink(context) } }, look = Look.Accent, icon = Ph.Copy)
                                MoreMenu("More about the link") { close ->
                                    MoreItem("Share…") { close(); runCatching { context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, l), null)) } }
                                    MoreItem("Make a new link") { close(); asking = Ask("Make a new link?", "The old one stops working. Who is in already stays in.", "Make a new link", danger = false) { g.newLink() } }
                                    MoreItem("Turn off", danger = true) { close(); scope.launch { g.noLink() } }
                                }
                            }
                            Line()
                            ListRow("Ask first", detail = if (link.ask) "You let each person in." else "Whoever opens the link joins right away.", icon = Ph.HandWaving, divider = false,
                                trailing = { Toggle(link.ask, { on -> scope.launch { g.askFirst(on) } }, enabled = g.busy == null) })
                        } else ListRow("Invite with a link", detail = "Whoever opens it can join this group.", icon = Ph.LinkSimple, divider = false,
                            trailing = { Button("Make a link", { scope.launch { g.makeLink() } }, look = Look.Secondary, busy = g.busy == "link") })
                    }
                }

                // ---------- what is in it ----------
                if (features.shared || features.pins) {
                    Section("Shared")
                    if (features.shared && g.recent.isNotEmpty()) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            g.recent.forEach { a ->
                                Box(Modifier.weight(1f).aspectRatio(1f).clip(Shapes.control).background(Ui.muted).clickable(onClickLabel = "Pictures and files") { up = Up.Shared }, contentAlignment = Alignment.Center) {
                                    PhIcon(Ph.Image, size = 20.dp, tint = Ui.faint)
                                    AsyncImage(model = srcOf(a, preview = a.preview != null), contentDescription = a.name.ifBlank { "Picture" }, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                                }
                            }
                            repeat(5 - g.recent.size) { Spacer(Modifier.weight(1f)) }
                        }
                        Spacer(Modifier.height(8.dp))
                    }
                    Card {
                        if (features.shared) {
                            ListRow("Pictures and files", icon = Ph.Images, chevron = true) { up = Up.Shared }
                            ListRow("Links", icon = Ph.LinkSimple, chevron = true, divider = features.pins) { up = Up.Links }
                        }
                        if (features.pins) ListRow("Pinned messages", icon = Ph.PushPin, chevron = true, divider = false) { up = Up.Pins }
                    }
                }

                // ---------- how it sounds and looks ----------
                if (item != null) {
                    Section("Notifications")
                    Card {
                        ListRow("Mute", detail = "No notifications and no sounds from it. Calls still ring.", icon = if (item.muted) Ph.BellSlash else Ph.Bell, divider = false,
                            trailing = { Toggle(item.muted, { on -> Beetle.repo.mute(key, on) }) })
                    }
                }
                if (g.dressed) {
                    Section("Look")
                    Card {
                        ListRow("Clear what was added", detail = "Buttons, panels and colours silicons made here, for everyone.", icon = Ph.Eraser, divider = false) {
                            asking = Ask("Clear what was added?", "This chat goes back to its plain look, for everyone here. Silicons can add things again.", "Clear") { g.undress() }
                        }
                    }
                }

                // ---------- who may, and going ----------
                val rules = info.permissions
                if (info.mayManage && rules != null) {
                    Section("Who may")
                    Card {
                        GroupRule.entries.forEach { r ->
                            ListRow(r.label, divider = r != GroupRule.entries.last(), trailing = { if (g.busy == r.id) Dots(dot = 4.dp) else WhoMay(rules[r.id] == "owners", r.label) { on -> scope.launch { g.rule(r, on) } } })
                        }
                    }
                }
                Spacer(Modifier.height(22.dp))
                val ends = info.may?.end == true
                com.teamofsilicons.beetle.trust.ReportLink(com.teamofsilicons.beetle.trust.About.group(key.removePrefix("c:")), Modifier.align(Alignment.Start))
                if (item != null || info.mayLeave || ends) Card {
                    if (item != null) ListRow("Hide from Beetle", detail = "It stays on Silicon DM, and comes back when you open it.", icon = Ph.EyeSlash, divider = info.mayLeave || ends) {
                        Beetle.repo.hide(key, true)
                        g.onLeft()
                        Told.say("“${info.title}” is hidden.", "Undo") { Beetle.repo.hide(key, false) }
                    }
                    if (info.mayLeave) ListRow("Leave group", icon = Ph.SignOut, danger = true, divider = ends, trailing = { if (g.busy == "leave") Dots(dot = 4.dp) }) {
                        if (info.may?.heir == true) up = Up.Heir else asking = Ask("Leave ${info.title}?", "You won’t see it any more, and what you wrote stays. Somebody in the group can invite you back.", "Leave", no = "Stay") { g.leave() }
                    }
                    if (ends) ListRow("Delete group", icon = Ph.Trash, danger = true, divider = false, trailing = { if (g.busy == "end") Dots(dot = 4.dp) }) {
                        asking = Ask("Delete ${info.title} for everyone?", "Nobody can read it any more, you included, and it can’t be brought back.", "Delete it", no = "Keep it") { g.end() }
                    }
                }
            }
        }
    }

    asking?.let { a ->
        Sheet({ asking = null }) {
            Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(a.title, style = Type.heading, textAlign = TextAlign.Center)
                if (a.text != null) { Spacer(Modifier.height(6.dp)); Text(a.text, style = Type.body.copy(color = Ui.secondary), textAlign = TextAlign.Center) }
                Spacer(Modifier.height(20.dp))
                Button(a.yes, { asking = null; scope.launch { a.run() } }, Modifier.fillMaxWidth(), look = if (a.danger) Look.Danger else Look.Accent, big = true)
                Spacer(Modifier.height(6.dp))
                Button(a.no, { asking = null }, Modifier.fillMaxWidth(), look = Look.Ghost)
            }
        }
    }
    about?.let { w -> PersonSheet(w, nav) { about = null } }
    val path = ReplyReceiver.pathOf(key)
    val title = info?.title.orEmpty()
    when (up) {
        Up.Picture -> GroupPictureSheet(g) { up = null }
        Up.Add -> AddSheet(g) { up = null }
        Up.Heir -> HeirSheet(g) { up = null }
        Up.Search -> SearchSheet(path, title, { jump(it.id) }) { up = null }
        Up.Shared, Up.Links -> SharedSheet(path, title, { _, s ->
            val a = s.file
            when {
                s.link != null -> Links.open(context, s.link)
                a == null -> Unit
                s.picture -> viewing = a
                !opener.file(a) -> opener.download(a)
            }
            up = null
        }, { jump(it.id) }, from = if (up == Up.Links) "links" else "all") { up = null }
        Up.Pins -> {
            val pins = remember { Paged { before -> "$path/chat/pins${before?.let { "?before=${Api.enc(it)}" }.orEmpty()}" } }
            PinsSheet(pins, pins.items, title, { jump(it.id) }, { e -> pins.items = pins.items - e; Changes.add(Change(key = key, kind = Change.PIN, message = e.id, code = e.code, on = false)) }) { up = null }
        }
        null -> Unit
    }
    viewing?.let { a -> MediaViewer(a, { opener.download(a) }) { viewing = null } }
    OpenSheet(opener)
}

@Composable
private fun Section(text: String) = SectionLabel(text, Modifier.fillMaxWidth())

@Composable
private fun Line() = Box(Modifier.padding(start = 14.dp).fillMaxWidth().height(1.dp).background(Ui.borderSubtle))

@Composable
private fun OneLine(text: String, style: TextStyle) = Text(text, style = style, maxLines = 1, overflow = TextOverflow.Ellipsis)

@Composable
private fun Act(icon: String, words: String, modifier: Modifier, run: () -> Unit) {
    Column(modifier.height(62.dp).clip(Shapes.container).background(Ui.accentSubtle).clickable(role = Role.Button, onClick = run), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        PhIcon(icon, size = 22.dp, tint = Ui.accentStrong)
        Spacer(Modifier.height(4.dp))
        Text(words, style = Type.small.copy(color = Ui.ink), maxLines = 1)
    }
}

/** Three dots, and what they open. */
@Composable
internal fun MoreMenu(label: String, choices: @Composable (close: () -> Unit) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        IconButton(Ph.DotsThree, { open = true }, tint = Ui.textMuted, label = label)
        Menu(open, { open = false }) { choices { open = false } }
    }
}

@Composable
internal fun MoreItem(words: String, danger: Boolean = false, on: Boolean = false, run: () -> Unit) =
    DropdownMenuItem({ Text(words, style = Type.body.copy(color = if (danger) Ui.danger else Ui.ink)) }, run, trailingIcon = if (on) ({ PhIcon(Ph.Check, size = 18.dp, tint = Ui.accent) }) else null)

/** Everyone, or its owners. */
@Composable
private fun WhoMay(owners: Boolean, label: String, onPick: (Boolean) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        Row(Modifier.clip(Shapes.control).background(Ui.muted).clickable(onClickLabel = label) { open = true }.padding(start = 10.dp, end = 8.dp, top = 7.dp, bottom = 7.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(if (owners) "Owners" else "Everyone", style = Type.small.copy(color = Ui.ink))
            Spacer(Modifier.width(4.dp))
            PhIcon(Ph.CaretDown, size = 12.dp, tint = Ui.textMuted)
        }
        Menu(open, { open = false }) {
            MoreItem("Everyone", on = !owners) { open = false; if (owners) onPick(false) }
            MoreItem("Owners", on = owners) { open = false; if (!owners) onPick(true) }
        }
    }
}

@Composable
private fun People(g: GroupModel, info: ChatInfo, onAdd: () -> Unit, onAbout: (Who) -> Unit, onAsk: (Ask) -> Unit) {
    val scope = rememberCoroutineScope()
    var all by remember { mutableStateOf(false) }
    var q by remember { mutableStateOf("") }
    val inside = info.sorted(g.here.keys)
    val guests = info.guests
    val many = inside.size + guests.size > MANY
    val want = if (many) q.trim() else ""
    fun fits(w: Who) = want.isEmpty() || "${w.name} ${w.id}".contains(want, ignoreCase = true)
    val whole = all || inside.size <= FIRST + 1 || want.isNotEmpty()
    val shown = if (whole) inside.filter(::fits) else inside.take(FIRST)
    val asked = if (whole) guests.filter { fits(it.who) } else guests.take(3)
    Section("People")
    if (many) { Field(q, { q = it.take(80) }, "Search people", icon = Ph.MagnifyingGlass); Spacer(Modifier.height(8.dp)) }
    Card(Modifier.animateContentSize()) {
        if (want.isEmpty() && info.mayInvite) ListRow("Add people", divider = shown.isNotEmpty(), leading = {
            Box(Modifier.size(40.dp).clip(Shapes.avatar).background(Ui.accentSubtle), contentAlignment = Alignment.Center) { PhIcon(Ph.UserPlus, size = 18.dp, tint = Ui.accentStrong) }
        }, onClick = onAdd)
        shown.forEachIndexed { i, w ->
            Person(g, info, w, onAbout, onAsk) { on -> scope.launch { g.owner(w, on) } }
            if (i < shown.size - 1 || asked.isNotEmpty() || !whole) Line()
        }
        asked.forEachIndexed { i, guest ->
            Guest(g, info, guest, onAsk)
            if (i < asked.size - 1 || !whole) Line()
        }
        if (!whole) ListRow("Show all ${inside.size + guests.size}", divider = false, trailing = { PhIcon(Ph.CaretDown, size = 16.dp, tint = Ui.faint) }) { all = true }
        if (want.isNotEmpty() && shown.isEmpty() && asked.isEmpty()) Text("Nobody by that name here.", style = Type.small, modifier = Modifier.padding(16.dp))
    }
    if (!info.named) Text("To change who’s here, start a new group.", style = Type.small, modifier = Modifier.fillMaxWidth().padding(start = 4.dp, top = 8.dp))
}

@Composable
private fun Person(g: GroupModel, info: ChatInfo, w: Who, onAbout: (Who) -> Unit, onAsk: (Ask) -> Unit, onOwner: (Boolean) -> Unit) {
    val doing = g.here[w.id]
    Row(Modifier.fillMaxWidth().then(if (w.me) Modifier else Modifier.clickable { onAbout(w) }).heightIn(min = 56.dp).padding(start = 14.dp, end = 4.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Box {
            Avatar(w, size = 40.dp)
            if (doing != null) Box(Modifier.align(Alignment.BottomEnd).size(12.dp).clip(CircleShape).background(Ui.background).padding(2.dp).clip(CircleShape).background(Ui.green.fill).semantics { contentDescription = "Here now" })
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(buildAnnotatedString { append(w.label); if (w.me) withStyle(SpanStyle(color = Ui.textMuted)) { append(" (you)") } }, style = Type.label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                if (com.teamofsilicons.beetle.trust.aiOf(w)) com.teamofsilicons.beetle.trust.AiMark(Modifier.padding(start = 6.dp))
            }
            if (!doing.isNullOrBlank()) OneLine(doing, Type.small.copy(color = Ui.green.ink)) else if (w.label != w.id) OneLine(w.id, Type.small)
        }
        if (w.owner) { Spacer(Modifier.width(8.dp)); Badge("Owner", Ui.blue) }
        if (g.busy == w.id) Box(Modifier.size(40.dp), contentAlignment = Alignment.Center) { Dots(dot = 4.dp) }
        else if (!w.me || (info.mayManage && w.owner && info.owners > 1)) MoreMenu("More about ${w.label}") { close ->
            if (!w.me) MoreItem(if (w.isSilicon) "About this silicon" else "About this person") { close(); onAbout(w) }
            if (info.mayManage && !w.deleted) {
                if (!w.owner) MoreItem("Make an owner") { close(); onOwner(true) } else if (info.owners > 1) MoreItem("No longer an owner") { close(); onOwner(false) }
            }
            if (info.mayTakeOut && !w.me) MoreItem("Take out of the group", danger = true) { close(); onAsk(Ask("Take ${w.label} out?", "${w.label} won’t see this group any more. What ${w.label} wrote stays.", "Take ${w.label} out") { g.takeOut(w) }) }
        } else Spacer(Modifier.width(10.dp))
    }
}

@Composable
private fun Guest(g: GroupModel, info: ChatInfo, guest: GroupGuest, onAsk: (Ask) -> Unit) {
    val w = guest.who
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(start = 14.dp, end = 4.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Avatar(w, size = 40.dp, modifier = Modifier.alpha(0.7f))
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) { OneLine(w.label, Type.label); OneLine(guest.by?.name?.takeIf { it.isNotBlank() }?.let { "Invited by $it" } ?: w.id, Type.small) }
        Spacer(Modifier.width(8.dp))
        Badge("Invited", Ui.amber)
        if (g.busy == w.id) Box(Modifier.size(40.dp), contentAlignment = Alignment.Center) { Dots(dot = 4.dp) }
        else if (info.mayInvite || info.mayTakeOut) MoreMenu("More about ${w.label}") { close ->
            MoreItem("Take back the invitation", danger = true) { close(); onAsk(Ask("Take back ${w.label}’s invitation?", "${w.label} may have seen it already, but can’t come in with it any more.", "Take it back", no = "Keep it") { g.takeOut(w) }) }
        } else Spacer(Modifier.width(10.dp))
    }
}

// ---------- words changed in their place ----------

/** A name or a few lines that are pressed to be changed where they stand. Done, or a press elsewhere, saves them. */
@Composable
private fun GroupWords(value: String, name: String, style: TextStyle, most: Int, may: Boolean, empty: String = "", hint: String = "", long: Boolean = false, save: suspend (String) -> Boolean) {
    val scope = rememberCoroutineScope()
    var writing by remember { mutableStateOf(false) }
    var text by remember { mutableStateOf(TextFieldValue()) }
    /** As it was just set here, until Beetle's own answer is drawn. */
    var set by remember(value) { mutableStateOf<String?>(null) }
    val now = set ?: value
    val middle = style.copy(textAlign = TextAlign.Center)
    if (writing) {
        val focus = remember { FocusRequester() }
        var had by remember { mutableStateOf(false) }
        fun end() {
            if (!writing) return
            writing = false
            val v = text.text.trim()
            if (v == value || (!long && v.isEmpty())) return
            set = v
            scope.launch { if (!save(v)) set = null }
        }
        LaunchedEffect(Unit) { focus.requestFocus() }
        Box(Modifier.fillMaxWidth().clip(Shapes.control).background(Ui.muted).padding(horizontal = 12.dp, vertical = 8.dp), contentAlignment = Alignment.Center) {
            if (text.text.isEmpty()) Text(hint.ifEmpty { name }, style = middle.copy(color = Ui.textMuted))
            BasicTextField(
                text, { t -> text = if (t.text.length > most) t.copy(text = t.text.take(most)) else t }, singleLine = !long, maxLines = if (long) 8 else 1,
                textStyle = middle.copy(color = Ui.ink), cursorBrush = SolidColor(Ui.accent),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done), keyboardActions = KeyboardActions(onDone = { end() }),
                modifier = Modifier.fillMaxWidth().focusRequester(focus).onFocusChanged { if (it.isFocused) had = true else if (had) end() }.semantics { contentDescription = name },
            )
        }
    } else if (may) Row(
        Modifier.clip(Shapes.control).clickable(onClickLabel = "Change the ${name.lowercase()}") { text = TextFieldValue(now, TextRange(now.length)); writing = true }.padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(now.ifBlank { empty }, style = if (now.isBlank()) middle.copy(color = Ui.textMuted) else middle, modifier = Modifier.weight(1f, fill = false))
        Spacer(Modifier.width(6.dp))
        PhIcon(Ph.PencilSimple, size = 15.dp, tint = Ui.faint)
    } else if (now.isNotBlank()) Text(now, style = middle, modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp))
}

// ---------- adding people, who is who, and who owns it next ----------

@Composable
private fun AddSheet(g: GroupModel, done: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var q by remember { mutableStateOf("") }
    var found by remember { mutableStateOf<List<Who>?>(null) }
    var said by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(q) {
        if (found != null) delay(200)
        val v = q.trim()
        val people = runCatching { Beetle.api.get("/api/people/search?q=${Api.enc(v)}").decode<PeopleFound>().items }.getOrDefault(emptyList())
        val exact = if (Regex("^(c|si):[a-z0-9][a-z0-9_.-]{0,62}$").matches(v.lowercase())) runCatching { Beetle.api.get("/api/people/lookup?q=${Api.enc(v.lowercase())}").decode<Lookup>().account }.getOrNull() else null
        found = (listOfNotNull(exact) + people).distinctBy { it.id }.filter { !it.me }
    }
    val known = (g.info?.members.orEmpty().map { it.id } + g.info?.guests.orEmpty().map { it.id }).toSet()
    val list = found.orEmpty().filter { it.id !in known }
    Sheet(done, title = "Add people", own = true) {
        Field(q, { q = it.take(80) }, "Name or id", Modifier.padding(horizontal = 20.dp), icon = Ph.MagnifyingGlass)
        said?.let { Text(it, style = Type.small.copy(color = Ui.green.ink), modifier = Modifier.padding(horizontal = 20.dp).padding(top = 10.dp).fillMaxWidth().clip(Shapes.control).background(Ui.green.tint).padding(horizontal = 12.dp, vertical = 9.dp)) }
        LazyColumn(Modifier.fillMaxWidth().weight(1f, fill = false).height(300.dp).padding(top = 6.dp)) {
            items(list, key = { it.id }) { w ->
                Row(Modifier.fillMaxWidth().clickable(enabled = g.busy == null, onClickLabel = "Add ${w.label}") { scope.launch { if (g.add(w)) said = "${w.label} is invited. They join when they accept." } }.padding(horizontal = 20.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Avatar(w, size = 40.dp)
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) { OneLine(w.label, Type.label); OneLine(w.id, Type.small) }
                    if (g.busy == w.id) Dots(dot = 4.dp) else PhIcon(Ph.Plus, size = 18.dp, tint = Ui.accentStrong)
                }
            }
            if (found != null && list.isEmpty()) item { Text(if (q.isBlank()) "Type a name or an id, such as c:ana." else "Nobody found.", style = Type.small, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(24.dp)) }
        }
        Column(Modifier.padding(horizontal = 20.dp)) {
            if (g.info?.may != null) {
                Card { ListRow("Copy group link", detail = "Send it to anyone you want here", icon = Ph.LinkSimple, iconTint = Ui.accentStrong, divider = false, trailing = { if (g.busy == "link") Dots(dot = 4.dp) }) { scope.launch { g.copyLink(context) } } }
                Spacer(Modifier.height(10.dp))
            }
            Button("Done", done, Modifier.fillMaxWidth(), look = Look.Secondary)
        }
    }
}

@Composable
private fun PersonSheet(who: Who, nav: Nav, done: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var writing by remember { mutableStateOf(false) }
    Sheet(done) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Avatar(who, size = 96.dp)
            Spacer(Modifier.height(12.dp))
            Text(who.label, style = Type.heading, textAlign = TextAlign.Center)
            Row(Modifier.clip(Shapes.control).clickable(onClickLabel = "Copy the id") { copyWords(context, who.id, "Id copied") }.padding(horizontal = 10.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(who.id, style = Type.small)
                Spacer(Modifier.width(5.dp))
                PhIcon(Ph.Copy, size = 13.dp, tint = Ui.textMuted)
            }
            if (!who.deleted) {
                Spacer(Modifier.height(14.dp))
                Button("Message", { writing = true; scope.launch { writeTo(who, nav); writing = false; done() } }, Modifier.fillMaxWidth(), look = Look.Accent, icon = Ph.ChatCircle, big = true, busy = writing)
                ContactPart(who)
                com.teamofsilicons.beetle.trust.SayRows(who)
            }
        }
    }
}

@Composable
private fun HeirSheet(g: GroupModel, done: () -> Unit) {
    val scope = rememberCoroutineScope()
    val others = g.info?.heirs.orEmpty()
    var next by remember { mutableStateOf(others.firstOrNull()?.id) }
    Sheet(done, title = "Leave ${g.info?.title.orEmpty()}?", own = true) {
        Text("You’re its only owner. Who should look after it next?", style = Type.body.copy(color = Ui.secondary), modifier = Modifier.padding(horizontal = 20.dp))
        LazyColumn(Modifier.fillMaxWidth().weight(1f, fill = false).heightIn(max = 320.dp).padding(horizontal = 6.dp, vertical = 8.dp)) { items(others, key = { it.id }) { w -> PersonRow(w, w.id == next) { next = w.id } } }
        Row(Modifier.padding(horizontal = 20.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button("Stay", done, Modifier.weight(1f), look = Look.Secondary)
            Button("Hand on and leave", { scope.launch { g.leave(next); done() } }, Modifier.weight(1f), look = Look.Danger, enabled = next != null, busy = g.busy == "leave")
        }
    }
}
