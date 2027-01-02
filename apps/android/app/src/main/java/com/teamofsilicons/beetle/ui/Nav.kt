package com.teamofsilicons.beetle.ui

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.teamofsilicons.beetle.settings.SettingsPart

/** Where the carbon is in the app. */
sealed interface Screen {
    data object Chats : Screen
    data class Chat(val key: String) : Screen
    data object NewChat : Screen
    data object NewGroup : Screen
    /** Making a silicon; with [resume], finishing one that was made and never deployed ([start]: at once). [visit] tells one opening from the next. */
    data class NewSilicon(val resume: String? = null, val visit: Long = 0, val start: Boolean = false) : Screen
    /** One of the carbon's silicons that isn't on this Beetle yet, brought here. */
    data object BringSilicon : Screen
    /** A silicon's request for a new silicon: all of it, and the answer. */
    data class SiliconAsk(val id: String) : Screen
    data object Settings : Screen
    /** A section of Settings; the Home's models, the ones of one kind of work, and a few words with one account. */
    data class Section(val part: SettingsPart) : Screen
    data object HomeModels : Screen
    data class HomeLane(val id: String) : Screen
    data class HomeTry(val account: String) : Screen
    /** What silicons may do on this phone. */
    data object PhoneTools : Screen
    /** The carbon's phones and computers; one of them; a terminal or command on a computer, live; what was done (on one, or all). */
    data object Devices : Screen
    data class Device(val id: String) : Screen
    data class Terminal(val id: String) : Screen
    data class DeviceLog(val id: String?) : Screen
    data class Info(val key: String) : Screen
    /** A silicon's custodian's pages: what each mind runs on, its apps, what it is made of, its logs. */
    data class Minds(val handle: String) : Screen
    data class Prompts(val handle: String) : Screen
    data class SiliconApps(val handle: String) : Screen
    data class Facts(val handle: String) : Screen
    data class Logs(val handle: String) : Screen
    /** In an organization: who can use a silicon; somebody in it; one of its teams; when somebody was here and how much. */
    data class WhoUses(val handle: String) : Screen
    /** Letting guests in to one of its silicons. */
    data class LetIn(val handle: String) : Screen
    data class OrgMember(val uuid: String) : Screen
    data class OrgTeam(val id: String) : Screen
    data class OrgSeen(val uuid: String) : Screen
    /** What another app shared, waiting for the chat it goes to. */
    data object ShareTo : Screen

    // What fills the window for a moment, because something is decided there that the rest follows from (org/Start.kt).
    /** Another account on this phone. */
    data object AddAccount : Screen, Begins
    /** Which of their organizations to open; a new one; who else is in it, once it is open. */
    data object YourOrgs : Screen, Begins
    data object MakeOrg : Screen, Begins
    data object OrgWelcome : Screen, Begins
    /** An organization asked them in; a link to one was opened. */
    data class Invited(val id: String) : Screen, Begins
    data class JoinOrg(val token: String) : Screen, Begins
    /** The same to one silicon. */
    data class GuestIn(val token: String) : Screen, Begins
}

/** A page that is over once an account was signed in from it. */
sealed interface Begins

/** A plain back stack: the list at the bottom, each page on top of the one it was opened from. */
class Nav(start: Screen = Screen.Chats) {
    val stack = mutableStateListOf<Screen>(start)
    val top: Screen get() = stack.last()

    /** The chat Esc closed last: the list has the focus on it once it is there. */
    var closed by mutableStateOf<String?>(null)

    /** Hears each page as it leaves the stack, however it left. */
    var onGone: ((Screen) -> Unit)? = null

    // Taken off first: in `onGone?.invoke(…)` it would stay when nobody listens.
    private fun pop() { val s = stack.removeAt(stack.lastIndex); onGone?.invoke(s) }

    fun go(s: Screen) {
        if (stack.last() == s) return
        closed = null
        // Opening a chat that is already open somewhere below goes back to it.
        val at = stack.indexOf(s)
        if (at >= 0) { while (stack.size > at + 1) pop(); return }
        stack.add(s)
    }

    /** Opens a chat on top of the list, whatever was open. */
    fun openChat(key: String) {
        closed = null
        while (stack.size > 1) pop()
        stack.add(Screen.Chat(key))
    }

    /** A silicon's chat, or the page that finishes one that was never deployed. */
    fun openSilicon(key: String, unfinished: Boolean) {
        if (unfinished) go(Screen.NewSilicon(resume = key.removePrefix("s:"), visit = System.nanoTime())) else go(Screen.Chat(key))
    }

    /** A section of Settings: with Settings under it from the chats, else on top of what it was asked for from. */
    fun settings(p: SettingsPart) {
        val at = stack.indexOf(Screen.Settings)
        if (at >= 0) { if (stack.size == at + 2 && stack.last() == p.screen) return; while (stack.size > at + 1) pop() }
        else if (stack.size == 1) stack.add(Screen.Settings)
        go(p.screen)
    }

    /** Whether the chats' column shows the sections of Settings: Settings was opened, and no chat since. */
    val sections: Boolean get() = stack.indexOf(Screen.Settings) > stack.indexOfLast { it is Screen.Chat }

    /** Beside the list: whether another page lies under [s] in the sheet. The list doesn't count, nor do the sections that stand there instead. Null: it has gone. */
    fun under(s: Screen): Boolean? {
        val at = stack.indexOf(s)
        if (at < 0) return null
        val set = if (sections) stack.indexOf(Screen.Settings) else return at > 1
        return at > if (stack.getOrNull(set + 1) is Screen.Section) set + 1 else set
    }

    /** Leaves [s], with whatever was opened from it. */
    fun leave(s: Screen) { val at = stack.indexOf(s); if (at > 0) while (stack.size > at) pop() }

    /** Takes [s] away without a word to who listens: it goes on somewhere else. */
    fun drop(s: Screen) { if (stack.size > 1) stack.remove(s) }

    /** What was decided on those pages is done: they aren't there when one comes back. */
    fun begun() { stack.removeAll { it is Begins } }

    /** An account they come back to begins at its list: a chat that was open in it isn't open any more. */
    fun toList() { if (stack.any { it is Screen.Chat }) while (stack.size > 1) pop(); closed = null }

    fun back(): Boolean {
        if (stack.size <= 1) return false
        pop()
        return true
    }
}
