package com.teamofsilicons.beetle.conv

import android.content.Context
import android.util.Log
import androidx.core.app.Person
import androidx.core.content.LocusIdCompat
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.MainActivity
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.accounts.Seat.Companion.forSeat
import com.teamofsilicons.beetle.ask.AskActivity
import com.teamofsilicons.beetle.data.RailItem
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.notify.Pictures
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

/**
 * Chats as Android conversations: one long-lived shortcut per recent chat, with the face the app
 * draws. Android then lists them when Beetle's icon is long-pressed, in the share sheet's top row,
 * in the shade's Conversations section (where the carbon can make one a priority), as bubbles, and
 * in the system's Conversation widget. Notifications and bubbles hang on these shortcuts.
 */
object Shortcuts {
    /** The share sheet's direct-share row: shortcuts in this category take what is shared (res/xml/shortcuts.xml). */
    const val SHARE = "com.teamofsilicons.beetle.category.SHARE_TARGET"
    private const val ASK = "ask"

    /** The first account's are "chat:<key>", as they always were; another's say its place on the phone: "chat@<slot>:<key>". */
    fun idOf(key: String) = of(Beetle.seat.slot) + key
    private fun of(slot: String) = if (slot.isEmpty()) "chat:" else "chat@$slot:"
    private val ID = Regex("chat(?:@([0-9a-f]+))?:(.+)")
    fun keyOf(id: String?): String? = id?.let { ID.matchEntire(it) }?.groupValues?.get(2)
    /** Whose chat it is: null when that account isn't here any more. */
    fun seatOf(id: String?): Seat? = id?.let { ID.matchEntire(it) }?.groupValues?.get(1)?.let { slot -> Beetle.accounts.all.value.firstOrNull { it.slot == slot } }
    fun locusOf(key: String) = LocusIdCompat(idOf(key))

    /** Most messaged, with recency breaking ties. Keep a place for both silicons and people. */
    fun suggested(items: List<RailItem>, recent: List<String>): List<RailItem> {
        val counts = recent.groupingBy { it }.eachCount()
        val ranked = items.filter { it.key.isNotBlank() && it.title.isNotBlank() && !it.unfinished && !it.request }
            .sortedWith(compareByDescending<RailItem> { counts[it.key] ?: 0 }.thenBy { recent.indexOf(it.key) })
        val first = listOfNotNull(ranked.firstOrNull { it.isSilicon }, ranked.firstOrNull { it.kind == "carbon" })
        return (ranked.take(1) + first + ranked).distinctBy { it.key }.take(8)
    }

    private suspend fun build(context: Context, key: String, title: String, who: Who, group: Boolean, rank: Int, wait: Long = 6_000): ShortcutInfoCompat {
        val icon = Pictures.adaptive(context, who, group, wait = wait)
        // Not marked as a bot here, even for a silicon: Android doesn't count a chat whose only people
        // are bots as a conversation (no conversation section, no bubble). Its messages still say so.
        val person = Person.Builder().setName(title.ifBlank { who.label }).setKey(if (group) key else who.id.ifBlank { key })
            .setIcon(icon).setImportant(true).build()
        return ShortcutInfoCompat.Builder(context, idOf(key))
            .setShortLabel(title.ifBlank { who.label }.take(24))
            .setLongLabel(title.ifBlank { who.label })
            .setIcon(icon)
            .setIntent(MainActivity.chatIntent(context, key).forSeat())
            .setLongLived(true)
            .setIsConversation()
            .setPerson(person)
            .setLocusId(locusOf(key))
            .setCategories(setOf(SHARE))
            .setRank(rank)
            .build()
    }

    /** Publish even when notifications are off. Android limits the number of shortcuts per activity. */
    suspend fun publish(context: Context, items: List<RailItem>, askName: String?) {
        runCatching {
            val max = ShortcutManagerCompat.getMaxShortcutCountPerActivity(context)
            val ask = askName?.takeIf { max > 2 }?.let { askShortcut(context, it) }
            val chats = coroutineScope {
                items.take(max - if (ask == null) 0 else 1).mapIndexed { i, item ->
                    async { build(context, item.key, item.title, item.who, item.isGroup, i + 1) }
                }.awaitAll()
            }
            ShortcutManagerCompat.setDynamicShortcuts(context, listOfNotNull(ask) + chats)
        }.onFailure { if (it !is kotlinx.coroutines.CancellationException) Log.w("BeetleShortcuts", "Could not publish shortcuts", it) }
    }

    /** One chat's shortcut, made or brought up to date: a notification or bubble for it needs it first. Its photo is waited for as long as [wait]. */
    suspend fun ensure(context: Context, key: String, title: String, who: Who, group: Boolean, wait: Long = 6_000) {
        val owner = Beetle.store.current ?: return
        runCatching {
            val shortcut = build(context, key, title, who, group, 1, wait)
            if (owner == Beetle.store.current) ShortcutManagerCompat.pushDynamicShortcut(context, shortcut)
        }.onFailure { Log.w("BeetleShortcuts", "Could not push the shortcut of $key", it) }
    }

    /** The carbon wrote in [key]: Android ranks the shortcuts it offers by this. */
    fun used(context: Context, key: String) {
        Beetle.prefs.wroteTo(key)
        val chat = Beetle.repo.item(key)
        if (chat != null) Beetle.scope.launch { ensure(context, key, chat.title, chat.who, chat.isGroup) }
        else runCatching { ShortcutManagerCompat.reportShortcutUsed(context, idOf(key)) }
    }

    /** The shortcut to pin to the home screen: the chat, with its face. */
    suspend fun pinnable(context: Context, key: String, title: String, who: Who, group: Boolean): ShortcutInfoCompat =
        build(context, key, title, who, group, 0)

    private fun askShortcut(context: Context, name: String): ShortcutInfoCompat =
        ShortcutInfoCompat.Builder(context, ASK)
            .setShortLabel("Ask $name".take(24))
            .setLongLabel("Ask $name anything")
            .setIcon(androidx.core.graphics.drawable.IconCompat.createWithResource(context, com.teamofsilicons.beetle.R.drawable.ic_shortcut_ask))
            .setIntent(AskActivity.intent(context, AskActivity.FROM_SHORTCUT))
            .setRank(0)
            .build()

    /** Signed out: none of this account's chats stay on the phone. */
    fun clear(context: Context) {
        val mine = of(Beetle.seat.slot)
        runCatching {
            val ids = ShortcutManagerCompat.getShortcuts(context, ShortcutManagerCompat.FLAG_MATCH_DYNAMIC or ShortcutManagerCompat.FLAG_MATCH_CACHED).map { it.id }
                .filter { it.startsWith(mine) || (it == ASK && Beetle.accounts.now.value === Beetle.seat) }
            if (ids.isEmpty()) return
            ShortcutManagerCompat.removeDynamicShortcuts(context, ids)
            ShortcutManagerCompat.removeLongLivedShortcuts(context, ids)
        }
    }
}
