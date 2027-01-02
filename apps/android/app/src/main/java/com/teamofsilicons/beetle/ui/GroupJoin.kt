package com.teamofsilicons.beetle.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.ownState
import com.teamofsilicons.beetle.data.GroupJoin
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.net.ApiError
import kotlinx.coroutines.launch
import kotlinx.serialization.json.jsonObject

/** A group's link that was pressed (open/Opener.kt): the group comes up over whatever page is open. */
object Joining { var token by ownState<String?> { null } }

/** What a group's link opens: the group, who gave the link, and joining it or asking to (web/group.js joinPage). */
@Composable
fun GroupJoinSheet(nav: Nav) {
    val token = Joining.token ?: return
    val at = "/api/join/$token"
    val scope = rememberCoroutineScope()
    var join by remember(token) { mutableStateOf<GroupJoin?>(null) }
    var problem by remember(token) { mutableStateOf<String?>(null) }
    /** What went wrong with joining, under what it is about. */
    var said by remember(token) { mutableStateOf<String?>(null) }
    var busy by remember(token) { mutableStateOf(false) }
    fun done() { Joining.token = null }
    suspend fun read() { try { join = Beetle.api.get(at).decode() } catch (e: ApiError) { if (join == null) problem = e.saying } }
    fun run(what: suspend () -> Unit) {
        if (busy) return
        busy = true; said = null
        scope.launch { try { what() } catch (e: ApiError) { said = e.saying }; busy = false }
    }
    fun open(cid: String) { done(); nav.openChat("c:$cid") }
    LaunchedEffect(token) { read() }
    Sheet(::done) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            val j = join
            val middle = Type.body.copy(color = Ui.secondary, textAlign = TextAlign.Center)
            if (j != null) {
                val state = j.state
                Avatar(Who(id = j.group.seed, name = j.group.title, pfp = j.group.pfp), size = 96.dp, group = true)
                Spacer(Modifier.height(14.dp))
                Text(j.group.title, style = Type.heading, textAlign = TextAlign.Center)
                j.group.count?.let { Text(it.words, style = Type.small, modifier = Modifier.padding(top = 4.dp)) }
                if (j.group.description.isNotBlank()) Text(j.group.description, style = middle, maxLines = 6, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 10.dp))
                Text(
                    when { state == "in" -> "You are in this group."; state == "asked" -> "You asked to join. It shows up in your chats when someone there lets you in."; j.ask -> "Someone there lets you in."; else -> "${j.by?.name.orEmpty()} invited you." },
                    style = middle, modifier = Modifier.padding(top = 10.dp),
                )
                said?.let { Text(it, style = Type.small.copy(color = Ui.danger, textAlign = TextAlign.Center), modifier = Modifier.padding(top = 10.dp)) }
                Spacer(Modifier.height(20.dp))
                val wide = Modifier.fillMaxWidth()
                when (state) {
                    "in" -> Button("Open", { j.chat?.id?.let(::open) }, wide, look = Look.Accent, big = true)
                    "asked" -> {
                        Button("Done", ::done, wide, look = Look.Accent, big = true)
                        Spacer(Modifier.height(6.dp))
                        Button("Take it back", { run { Beetle.api.delete(at); read() } }, wide, look = Look.Ghost, busy = busy)
                    }
                    else -> {
                        Button(if (j.ask) "Ask to join" else "Join", {
                            run {
                                val cid = Beetle.api.post(at).jsonObject.obj("chat")?.str("id")
                                if (cid != null) { Beetle.repo.loadRail(); open(cid) } else read()
                            }
                        }, wide, look = Look.Accent, big = true, busy = busy)
                        Spacer(Modifier.height(6.dp))
                        Button("Not now", ::done, wide, look = Look.Ghost)
                        com.teamofsilicons.beetle.trust.ReportLink(com.teamofsilicons.beetle.trust.About.invite(Beetle.api.base + "/#/join/" + token))
                    }
                }
            } else if (problem != null) {
                Box(Modifier.size(56.dp).clip(Shapes.overlay).background(Ui.muted), contentAlignment = Alignment.Center) { PhIcon(Ph.LinkSimple, size = 28.dp, tint = Ui.textMuted) }
                Spacer(Modifier.height(14.dp))
                Text("This link doesn’t work", style = Type.title)
                Text(problem!!, style = Type.small.copy(textAlign = TextAlign.Center), modifier = Modifier.padding(top = 6.dp, bottom = 20.dp))
                Button("Close", ::done, Modifier.fillMaxWidth(), look = Look.Secondary)
            } else Box(Modifier.fillMaxWidth().height(160.dp), contentAlignment = Alignment.Center) { Dots(Ui.faint) }
        }
    }
}
