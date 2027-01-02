package com.teamofsilicons.beetle.org

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.size
import androidx.compose.ui.draw.clip
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.ownState
import com.teamofsilicons.beetle.data.SiliconAsks
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Creature
import com.teamofsilicons.beetle.ui.CreatureFace
import com.teamofsilicons.beetle.ui.Input
import com.teamofsilicons.beetle.ui.Labeled
import com.teamofsilicons.beetle.ui.Nav
import kotlinx.coroutines.launch
import com.teamofsilicons.beetle.ui.Shapes

// Asking for a silicon, in an organization, for who can't make one: a name and what it should do. Its owners and admins see it
// among their Requests, with Create, Change first and Decline (web/org-ask.js).

/** What is typed, until it was sent. */
private class Wish { var name by mutableStateOf(""); var about by mutableStateOf(""); val seed = Creature.newSeed() }
private object Wishing { var now by ownState { Wish() } }

/** It was asked for, and now it is with the organization's owners and admins. */
@Composable
fun AskedFor(name: String, onBack: () -> Unit) {
    val org = Beetle.repo.me.collectAsState().value?.org ?: return
    BeginPage("You asked for $name", onBack, face = orgWho(org.orgId, org.name, org.logo), foot = { Button("Back to chats", onBack, Modifier.fillMaxWidth(), big = true) }) {
        Lead("We’ve asked ${org.title}’s owners and admins. You’ll hear here, and when it’s made it’s in your list.")
    }
}

@Composable
fun AskSiliconScreen(nav: Nav) {
    val org = Beetle.repo.me.collectAsState().value?.org ?: return
    val scope = rememberCoroutineScope()
    val w = Wishing.now
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<ApiError?>(null) }
    var asked by remember { mutableStateOf<String?>(null) }
    asked?.let { name -> AskedFor(name) { nav.back() }; return }
    fun send() {
        busy = true
        problem = null
        scope.launch {
            try {
                Beetle.api.post("/api/org/silicon-requests", json("name" to w.name.trim(), "about" to w.about.trim(), "pfpSeed" to w.seed))
                Feel.send()
                asked = w.name.trim()
                Wishing.now = Wish()
                SiliconAsks.load()
            } catch (e: ApiError) { problem = e }
            busy = false
        }
    }
    BeginPage("Ask for a silicon", { nav.back() }, foot = { Button("Ask", ::send, Modifier.fillMaxWidth(), big = true, enabled = w.name.trim().length >= 2 && w.about.isNotBlank(), busy = busy) }) {
        Lead("${org.title}’s owners and admins make it, or say why not.")
        Spacer(Modifier.height(20.dp))
        CreatureFace(w.seed, 72.dp, Modifier.size(72.dp).clip(Shapes.avatar))
        Labeled("Name") { Input(w.name, { w.name = it.take(60) }, "Scribe", label = "Name", keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next)) }
        Labeled("What should it do?") { Input(w.about, { w.about = it.take(400) }, "Writes down what customers ask, every evening.", lines = 4, label = "What should it do?", keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences)) }
        problem?.let { Failed(it, Modifier.padding(top = 14.dp)) }
    }
}
