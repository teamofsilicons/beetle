package com.teamofsilicons.beetle.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.custom.Standard
import com.teamofsilicons.beetle.custom.standardOf
import com.teamofsilicons.beetle.data.Attachment
import com.teamofsilicons.beetle.data.ChatInfo
import com.teamofsilicons.beetle.data.Found
import com.teamofsilicons.beetle.data.GroupLink
import com.teamofsilicons.beetle.data.GroupRule
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.data.arr
import com.teamofsilicons.beetle.data.bool
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.data.type
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject

/**
 * One group's page: who is in it and who is there now, its link and who asks to come in, the last pictures shared,
 * and every change made from it. Read anew while it is on screen whenever Beetle says the group changed.
 */
class GroupModel(val cid: String) {
    val key = "c:$cid"
    var info by mutableStateOf(Beetle.kept.read("chatinfo:$cid", ChatInfo.serializer())); private set
    var link by mutableStateOf<GroupLink?>(null); private set
    /** Who has it open now, and what a silicon among them is doing ("" when it says nothing). */
    var here by mutableStateOf<Map<String, String>>(emptyMap()); private set
    var recent by mutableStateOf<List<Attachment>>(emptyList()); private set
    /** Whether silicons added anything to how this chat looks. */
    var dressed by mutableStateOf(false); private set
    /** Why it can't be read, and whether that is because they are not in it. */
    var problem by mutableStateOf<String?>(null); private set
    var out by mutableStateOf(false); private set
    /** What is being changed now: its button says so. */
    var busy by mutableStateOf<String?>(null); private set
    /** They left it, or ended it. */
    var onLeft: () -> Unit = {}

    private val at = "/api/chats/${Api.enc(cid)}"

    // ---------- reading ----------

    /** For as long as the page is on screen. */
    suspend fun follow() = coroutineScope {
        launch { load(); readRecent(); readLook() }
        // Several come at once when several people change.
        launch { Beetle.repo.events.filter { it.type == "conversation" && it.str("cid") == cid }.collectLatest { delay(150); load() } }
        launch { while (true) { look(); delay(30_000) } }
    }

    suspend fun load() {
        try { took(Beetle.api.get(at).decode()) } catch (e: ApiError) {
            val gone = e.status == 403 || e.status == 404
            // What is on screen still holds when Beetle is only out of reach.
            if (gone || info == null) { out = gone; problem = if (gone) "You’re not in this group." else e.saying; if (gone) info = null }
        }
    }

    private suspend fun took(next: ChatInfo) {
        if (next.id.isBlank()) return
        problem = null; out = false; info = next
        Beetle.kept.write("chatinfo:$cid", ChatInfo.serializer(), next)
        if (next.may?.invite == true) try { link = Beetle.api.get("$at/link").decode() } catch (_: ApiError) {} else link = null
    }

    private suspend fun look() {
        if (info?.may == null) return
        try { here = Beetle.api.get("$at/here").jsonObject.arr("items")?.mapNotNull { it as? JsonObject }?.associate { it.str("id").orEmpty() to it.str("doing").orEmpty() }.orEmpty() } catch (_: ApiError) {}
    }

    private suspend fun readRecent() {
        if (!Beetle.repo.features.value.shared) return
        try { recent = Beetle.api.get("$at/chat/shared?kind=files").decode<Found>().items.flatMap { it.attachments }.filter { it.kind == "image" && it.url.isNotBlank() && it.sticker == null }.take(5) } catch (_: ApiError) {}
    }

    private suspend fun readLook() {
        try { dressed = (Beetle.api.get("$at/custom?on=mobile") as? JsonObject)?.let { standardOf(it).copy(version = 0, group = false) != Standard() } == true } catch (_: ApiError) {}
    }

    // ---------- changing ----------

    /** One change at a time; the page is then drawn from Beetle's answer. */
    private suspend fun change(what: String, ok: String? = null, run: suspend () -> JsonElement): Boolean {
        if (busy != null) return false
        busy = what
        try {
            val j = run().jsonObject
            if (j.bool("left")) { onLeft(); Beetle.scope.launch { runCatching { Beetle.repo.loadRail() } }; return true }
            took(j.decode())
            if (ok != null) Told.say(ok)
            Beetle.scope.launch { runCatching { Beetle.repo.loadRail() } }
            return true
        } catch (e: ApiError) { Told.say(e.saying); return false } finally { busy = null }
    }

    suspend fun rename(title: String) = change("name") { Beetle.api.patch(at, json("title" to title)) }
    suspend fun describe(words: String) = change("description") { Beetle.api.patch(at, json("description" to words)) }
    suspend fun rule(r: GroupRule, owners: Boolean) = change(r.id) { Beetle.api.patch(at, json("permissions" to json(r.id to if (owners) "owners" else "everyone"))) }

    suspend fun add(w: Who) = change(w.id) { Beetle.api.post("$at/members", json("id" to w.id)) }
    suspend fun takeOut(w: Who) = change(w.id) { Beetle.api.delete("$at/members/${Api.enc(w.id)}") }
    suspend fun owner(w: Who, on: Boolean) = change(w.id, if (on) "${w.label} is an owner now" else "${w.label} is no longer an owner") {
        Beetle.api.request(if (on) "PUT" else "DELETE", "$at/owners/${Api.enc(w.id)}")
    }

    /** [next]: who owns it from then on, when they are its only owner. */
    suspend fun leave(next: String? = null) = change("leave") {
        // A Beetle from before this takes a member out by their own id alone.
        if (info?.may == null) Beetle.api.delete("$at/members/me") else Beetle.api.post("$at/leave", json("owner" to next))
    }
    suspend fun end() = change("end") { Beetle.api.delete(at) }

    suspend fun picture(bytes: ByteArray, mime: String) = change("picture", "Picture changed") { Beetle.api.upload("$at/picture", mime, "picture", bytes.size.toLong(), method = "PUT") { bytes.inputStream() } }
    suspend fun picture(seed: String) = change("picture", "Picture changed") { Beetle.api.post("$at/picture", json("seed" to seed)) }
    suspend fun noPicture() = change("picture", "Picture removed") { Beetle.api.delete("$at/picture") }

    /** The chat's own look again, for everyone in it. */
    suspend fun undress() {
        if (busy != null) return
        busy = "look"
        try { Beetle.api.delete("$at/custom"); dressed = false } catch (e: ApiError) { Told.say(e.saying) } finally { busy = null }
    }

    // ---------- its link ----------

    private suspend fun relink(what: String, ok: String? = null, run: suspend () -> JsonElement): JsonObject? {
        if (busy != null) return null
        busy = what
        try {
            val j = run().jsonObject
            link = j.decode()
            if (ok != null) Told.say(ok)
            return j
        } catch (e: ApiError) { Told.say(e.saying); return null } finally { busy = null }
    }

    suspend fun makeLink() = relink("link") { Beetle.api.post("$at/link") }
    suspend fun newLink() = relink("link", "New link made") { Beetle.api.post("$at/link", json("renew" to true)) }
    suspend fun noLink() = relink("link", "The link is off") { Beetle.api.delete("$at/link") }
    suspend fun askFirst(on: Boolean) = relink("ask") { Beetle.api.post("$at/link", json("ask" to on)) }

    /** The link on the clipboard, made first when the group has none yet. */
    suspend fun copyLink(context: Context) {
        if (link?.link == null) makeLink()
        copyWords(context, link?.link ?: return, "Link copied")
    }

    suspend fun answer(a: GroupLink.Ask, yes: Boolean) {
        val j = relink(a.id) { Beetle.api.post("$at/requests/${Api.enc(a.id)}/${if (yes) "accept" else "decline"}") } ?: return
        if (yes) Told.say(if (j.bool("joined")) "${a.who.label} is in the group" else "${a.who.label} is invited")
        load()
    }
}

/** Android 13 and later say themselves that something was copied. */
internal fun copyWords(context: Context, words: String, said: String) {
    context.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("Beetle", words))
    if (Build.VERSION.SDK_INT < 33) Told.say(said)
}

/** The chat with one of them: the one there is, or a new one. */
internal suspend fun writeTo(w: Who, nav: Nav) {
    Beetle.repo.rail.value.items.firstOrNull { !it.isGroup && it.id == w.id }?.let { nav.openChat(it.key); return }
    try {
        val cid = Beetle.api.post("/api/chats", json("members" to listOf(w.id))).jsonObject.str("id") ?: return
        Beetle.repo.loadRail()
        nav.openChat("c:$cid")
    } catch (e: ApiError) { Told.say(e.saying) }
}
