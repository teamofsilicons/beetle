package com.teamofsilicons.beetle.org

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui

/**
 * A silicon they were talking to left the list while its chat was open. When that is because who can use it was changed, its
 * chat doesn't just close: it says so (docs/organizations.md, the states in section 4).
 */
object Taken {
    class One(val name: String, val org: String)
    var now by mutableStateOf<One?>(null)
        private set

    /** [name] is what the list called it. Beetle is asked why: one they removed themselves, here or elsewhere, needs no words. */
    suspend fun look(key: String, name: String, org: String, api: Api) {
        try { api.get("/api/silicons/${Api.enc(key.removePrefix("s:"))}") } catch (e: ApiError) { if (e.code == "no_right") now = One(name, org) }
    }
    fun read() { now = null }
}

@Composable
fun TakenSheet() {
    val t = Taken.now ?: return
    Sheet(Taken::read, title = "${t.name} isn’t available to you any more") {
        Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp)) {
            Text("Somebody at ${t.org} changed who can use it. If you still need it, ask an owner or admin.", style = Type.body.copy(color = Ui.secondary))
            Button("OK", Taken::read, Modifier.fillMaxWidth().padding(top = 20.dp), big = true)
        }
    }
}

