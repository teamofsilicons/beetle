package com.teamofsilicons.beetle.home

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.shape.RoundedCornerShape
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.long
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Choice
import com.teamofsilicons.beetle.ui.Dots
import com.teamofsilicons.beetle.ui.Empty
import com.teamofsilicons.beetle.ui.Field
import com.teamofsilicons.beetle.ui.IconButton
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Nav
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PickSheet
import com.teamofsilicons.beetle.ui.TopBar
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import kotlinx.coroutines.launch
import kotlinx.serialization.json.jsonObject

private class Said(val mine: Boolean, val text: String, val note: String? = null, val bad: Boolean = false)

/** A few messages straight to one account, to see that it answers. Kept nowhere: the chat ends with the page. */
@Composable
fun HomeTryScreen(id: String, nav: Nav) {
    val scope = rememberCoroutineScope()
    val home by Beetle.repo.home.collectAsState()
    val name = home?.accounts?.firstOrNull { it.id == id }?.name.orEmpty()
    var models by remember { mutableStateOf<List<LaneModel>?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }
    var model by remember { mutableStateOf("") }
    var key by remember { mutableStateOf<String?>(null) }
    var text by remember { mutableStateOf("") }
    val lines = remember { mutableStateListOf<Said>() }
    var busy by remember { mutableStateOf(false) }
    var picking by remember { mutableStateOf(false) }
    var tries by remember { mutableIntStateOf(0) }
    val list = rememberLazyListState()

    fun end(k: String) = Beetle.scope.launch { runCatching { Beetle.api.delete("/api/home/chats/${Api.enc(k)}") } }
    DisposableEffect(Unit) { onDispose { key?.let(::end) } }
    LaunchedEffect(tries) {
        problem = null
        try {
            val all = Beetle.api.get("/api/home/targets").decode<List<LaneModel>>().filter { it.account == id }
            models = all
            model = all.firstOrNull()?.address.orEmpty()
            if (all.isEmpty()) problem = "This account has no models yet. Check its sign-in, and read your Home again."
        } catch (e: ApiError) { problem = e.saying }
    }
    LaunchedEffect(lines.size, busy) { val last = lines.size - 1 + if (busy) 1 else 0; if (last >= 0) list.animateScrollToItem(last) }

    fun send() {
        val say = text.trim()
        if (busy || say.isEmpty() || model.isEmpty()) return
        text = ""; busy = true
        Feel.send()
        lines += Said(true, say)
        scope.launch {
            try {
                val k = key ?: Beetle.api.post("/api/home/chats", json("account" to id, "address" to model)).jsonObject.str("key").orEmpty().also { key = it }
                val r = Beetle.api.request("POST", "/api/home/chats/${Api.enc(k)}", json("text" to say), slow = true).jsonObject
                Feel.receive()
                lines += Said(false, r.str("text").orEmpty(), "${models?.firstOrNull { it.address == model }?.title ?: model} · ${"%.1f".format((r.long("ms") ?: 0) / 1000.0)} s")
            } catch (e: ApiError) {
                key?.let(::end); key = null
                lines += Said(false, e.saying, "The next message starts a new chat.", bad = true)
                if (text.isEmpty()) text = say
            }
            busy = false
        }
    }

    Column(Modifier.fillMaxSize().background(Ui.background)) {
        TopBar(name.ifBlank { "Try it" }, onBack = { nav.back() }, subtitle = "To see that it answers")
        when {
            problem != null -> Empty(Ph.WarningCircle, "It can’t be tried", problem) { Button("Try again", { tries += 1 }, look = Look.Secondary) }
            models == null -> Box(Modifier.fillMaxWidth().padding(60.dp), contentAlignment = Alignment.Center) { Dots() }
            else -> {
                LazyColumn(Modifier.weight(1f).fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite }, state = list, contentPadding = androidx.compose.foundation.layout.PaddingValues(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (lines.isEmpty()) item { Empty(Ph.ChatCircle, "Say something", if (home?.standIn == true) "This account gives simulated replies." else "Messages go straight to this account and count toward its usage. Nothing of this chat is kept.") }
                    items(lines) { l ->
                        Column(Modifier.fillMaxWidth().padding(start = if (l.mine) 48.dp else 0.dp, end = if (l.mine) 0.dp else 48.dp), horizontalAlignment = if (l.mine) Alignment.End else Alignment.Start) {
                            SelectionContainer { Text(l.text, style = Type.bubble.copy(color = if (l.bad) Ui.danger else if (l.mine) Color.White else Ui.ink), modifier = Modifier.widthIn(max = 520.dp).clip(RoundedCornerShape(Ui.bubble)).background(if (l.bad) Ui.coral.tint else if (l.mine) Ui.accent else Ui.otherBubble).padding(horizontal = 13.dp, vertical = 8.dp)) }
                            if (l.note != null) Text(l.note, style = Type.tiny, modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp))
                        }
                    }
                    if (busy) item { Box(Modifier.padding(8.dp)) { Dots() } }
                }
                Column(Modifier.fillMaxWidth().imePadding().navigationBarsPadding().padding(horizontal = 14.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    // Another model is another chat: it can be chosen until the first message.
                    Button(models?.firstOrNull { it.address == model }?.title ?: "Model", { picking = true }, look = Look.Secondary, icon = Ph.Brain, enabled = key == null && !busy)
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Field(text, { text = it }, "Send a test message", Modifier.weight(1f), keyboard = KeyboardOptions(imeAction = ImeAction.Send), actions = KeyboardActions(onSend = { send() }))
                        IconButton(Ph.ArrowUp, ::send, size = 44.dp, tint = Color.White, background = Ui.primary, enabled = !busy && text.isNotBlank(), label = "Send")
                    }
                }
            }
        }
    }
    if (picking) PickSheet("Model", models.orEmpty().map { Choice(it.address, it.title, "") }, model, { picking = false }) { model = it }
}
