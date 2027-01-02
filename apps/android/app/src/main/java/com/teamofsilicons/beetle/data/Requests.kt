package com.teamofsilicons.beetle.data

import kotlinx.serialization.json.JsonObject

/** A title creates a DM group even with just one other member. Two or more can also start an unnamed chat. */
fun newChatBody(members: List<Who>, name: String, group: Boolean): JsonObject? {
    val title = name.trim().takeIf { it.isNotEmpty() && (group || members.size > 1) }
    if (members.isEmpty() || (group && members.size == 1 && title == null)) return null
    return json("members" to members.map { it.id }, "title" to title)
}

/** The stranger's request the chat [key] still is, if it waits for the carbon's word. */
fun List<Invitation>.requestIn(key: String): Invitation? =
    key.takeIf { it.startsWith("c:") }?.removePrefix("c:")?.let { cid -> firstOrNull { it.kind == "request" && it.cid == cid } }

/** A stale DM read may still have newer pin, photo or mute settings. Only keep the preview. */
internal fun RailItem.withPreview(previous: RailItem?, stale: Boolean): RailItem {
    if (previous?.last == null) return this
    if (isSilicon && uuid != null && previous.uuid != null && uuid != previous.uuid) return this
    val was = previous.last.at.orEmpty()
    val now = last?.at.orEmpty()
    return if ((stale && was >= now) || (last != null && was > now)) {
        copy(last = previous.last, at = previous.at, unread = previous.unread)
    } else this
}

/** Feed events delivered while a refresh was in flight win over that response, including removals. */
internal fun Rail.reconcile(before: Repo.RailState, current: Repo.RailState): Rail {
    val live = current.items.associateBy { it.key }
    val changed = if (before.items === current.items) emptySet() else {
        val start = before.items.associateBy { it.key }
        (start.keys + live.keys).filterTo(mutableSetOf()) { start[it] != live[it] }
    }
    val fresh = items.filterNot { it.key in changed }.map { it.withPreview(live[it.key], stale) }
    return copy(
        items = fresh + current.items.filter { it.key in changed },
        hidden = if (before.hidden != current.hidden) current.hidden else hidden,
    )
}

/** Both full loads and live changes use the same order, including when a pinned chat gets a message. */
fun List<RailItem>.inChatOrder(): List<RailItem> =
    sortedWith(compareBy<RailItem> { it.pin ?: Int.MAX_VALUE }
        .thenByDescending { it.last?.at.orEmpty() }
        .thenByDescending { it.at.orEmpty() })

fun List<RailItem>.with(item: RailItem): List<RailItem> = (without(item.key) + item).inChatOrder()

/** The list without the chat [key]: removed here, or (`rail.gone`) on another device. */
fun List<RailItem>.without(key: String): List<RailItem> = filterNot { it.key == key }

/** The chat [key] is answered (the carbon wrote in it, or chose to continue): a request no longer. The same list when it was none. */
fun List<RailItem>.answered(key: String): List<RailItem> = if (none { it.key == key && it.request }) this else map { if (it.key == key) it.copy(request = false) else it }

/** The chat [key] muted or heard again. The same list when nothing changes. */
fun List<RailItem>.muted(key: String, on: Boolean): List<RailItem> = if (none { it.key == key && it.muted != on }) this else map { if (it.key == key) it.copy(muted = on) else it }

/** What a badge should say: everything unread, but for the muted chats (as Beetle's own total leaves them out). */
fun List<RailItem>.unreadHeard(): Int = sumOf { if (it.muted || it.blocked) 0 else it.unread }

/** Whether the open chat shows the request bar: only a chat with one person ever does. */
fun RailItem?.asksAnswer(): Boolean = this != null && request && kind == "carbon"
