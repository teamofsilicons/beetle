package com.teamofsilicons.beetle.count

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.content.res.Configuration
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.accounts.own
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.settings.SettingsPart
import com.teamofsilicons.beetle.ui.Screen
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

// What this app has to do with counting (docs/analytics.md, "What each app needs"; web/measure.js): how it stands, and telling
// Beetle how the app is used, by names from server/measure-names.json. Beetle decides whether a card shows, which one and its
// words, and whether anything may be told. Until it may, nothing is kept and nothing is sent. Nothing of it is written down, and
// no record has a place for a title, a name, an id, an address or an error's words.

@Serializable
data class Said(val text: String = "", val link: String = "")
@Serializable
data class SpokenWords(val yes: String = "", val no: String = "", val more: String = "")
@Serializable
data class AfterWords(val yes: String = "", val no: String = "")
@Serializable
data class CardWords(val title: String = "", val text: String = "", val yes: String = "", val no: String = "", val more: Said = Said(), val spoken: SpokenWords = SpokenWords(), val said: AfterWords = AfterWords())
@Serializable
data class CopyWords(val title: String = "", val about: String = "")
@Serializable
data class RemoveWords(val title: String = "", val about: String = "", val ask: String = "", val yes: String = "", val no: String = "", val done: String = "")
@Serializable
data class SwitchWords(val title: String = "", val about: String = "", val more: Said = Said(), val organization: String? = null, val copy: CopyWords = CopyWords(), val remove: RemoveWords = RemoveWords(), val on: String = "", val off: String = "")
@Serializable
data class CountWords(val card: CardWords? = null, val settings: SwitchWords? = null)
/** [card]: "ask", "tell" or none. [counting]: something may be told. [settled]: why there is no switch. */
@Serializable
data class HowItStands(val card: String? = null, val counting: Boolean = false, val on: Boolean = false, val settled: String? = null, val words: Int = 0, val text: CountWords = CountWords())
@Serializable
data class OrgCounts(val on: Boolean = false, val here: Boolean = false, val text: SwitchWords = SwitchWords())

/** Counting for one account. */
class Counting(private val seat: Seat) {
    var now by mutableStateOf<HowItStands?>(null)
        private set
    /** What was said after an answer, in the card's place for a few seconds. */
    var said by mutableStateOf<String?>(null)
    private val early = ArrayList<JsonObject>()
    private val did = ArrayList<JsonObject>()
    private val tried = ArrayList<JsonObject>()
    private var front = 0
    private var screen: String? = null
    private val zone: String get() = TimeZone.getDefault().id
    private val at: String get() = "/api/measure?zone=${Api.enc(zone)}"

    fun look() { seat.scope.launch { try { took(seat.api.get(at).decode<HowItStands>()) } catch (e: ApiError) { /* nothing is shown of it */ } } }

    private fun took(next: HowItStands) {
        val was = now
        now = next
        // From now on: of what was before only where they are.
        if (next.counting && was?.counting != true) { did.clear(); if (was == null) did.addAll(early) else screen?.let { did += json("screen" to it) }; front = 0; ended()?.let { did += it } }
        if (!next.counting) { did.clear(); tried.clear() }
        early.clear()
    }

    private suspend fun put(body: JsonObject) = took(seat.api.put("/api/measure", JsonObject(body + json("zone" to zone))).decode<HowItStands>())

    /** A yes or no, from the card or from Settings. Answers what is then said. */
    suspend fun answer(yes: Boolean) { put(json("answer" to if (yes) "yes" else "no", "words" to (now?.words ?: 0))) }
    /** The card that tells was in front of them. */
    suspend fun shown() { put(json("shown" to (now?.words ?: 0))) }
    suspend fun remove() = took(seat.api.delete(at).decode<HowItStands>())

    fun tell(record: JsonObject) {
        val s = now
        if (s == null) { if (early.size < MOST) early += record; return }
        if (s.counting && did.size < MOST) did += record
    }
    fun screen(name: String) { if (name != screen) { screen = name; tell(json("screen" to name)) } }

    /** A second in front of them. */
    fun tick() { front++ }

    fun send() {
        if (now?.counting != true || (did.isEmpty() && front < 5)) return
        val some = did.toList()
        val body = json("session" to Count.session, "front" to front, "about" to Count.about(), "did" to JsonArray(some))
        did.clear(); front = 0
        seat.scope.launch {
            try {
                val got = seat.api.post("/api/measure", body).decode<HowItStands>()
                tried.clear()
                if (!got.counting) { now = now?.copy(counting = false); did.clear(); look() }
            } catch (e: ApiError) {
                // Once more with the next one, and then no more.
                val again = some.filter { r -> tried.none { it === r } }
                tried.clear(); tried.addAll(again)
                did.addAll(0, again.take(MOST - did.size.coerceAtMost(MOST)))
            }
        }
    }

    /** Beetle broke off the last time. Android knows; here only the moment that was looked at last is kept. */
    private fun ended(): JsonObject? {
        if (Build.VERSION.SDK_INT < 30) return null
        val kept = Beetle.app.getSharedPreferences("beetle-exits", Context.MODE_PRIVATE)
        val before = kept.getLong("at", 0)
        kept.edit().putLong("at", System.currentTimeMillis()).apply()
        if (before == 0L) return null
        val exits = runCatching { Beetle.app.getSystemService(ActivityManager::class.java).getHistoricalProcessExitReasons(null, 0, 5) }.getOrNull().orEmpty()
        val e = exits.firstOrNull { it.timestamp > before && it.reason in BROKE } ?: return null
        return json("broke" to "crash", "place" to if (e.processStateSummary?.decodeToString() == Count.READY) "running" else "start")
    }

    private companion object {
        const val MOST = 200
        val BROKE = setOf(ApplicationExitInfo.REASON_CRASH, ApplicationExitInfo.REASON_CRASH_NATIVE, ApplicationExitInfo.REASON_ANR)
    }
}

/** Counting for the account on screen, by names. */
object Count {
    private val of: Counting by own { Counting(Beetle.seat) }
    /** That of the account that is worked for. */
    val now: Counting get() = of

    const val READY = "ready"
    var session: String = UUID.randomUUID().toString()
        private set
    private var away = 0L
    private var started = 0L
    private var ready = false

    fun screen(name: String?) { if (name != null) now.screen(name) }
    fun control(name: String) = now.tell(json("control" to name))
    fun feature(name: String, result: String = "done", ms: Long? = null, size: Long? = null, code: String? = null) = now.tell(json("feature" to name, "result" to result, "ms" to ms, "size" to size, "code" to code))
    fun setting(name: String, value: String? = null) = now.tell(json("setting" to name, "value" to value))
    fun time(name: String, ms: Long) = now.tell(json("time" to name, "ms" to ms))
    fun notification(name: String, was: String) = now.tell(json("notification" to name, "was" to was))
    fun step(name: String) = now.tell(json("step" to name))
    fun call(video: Boolean, ms: Long, ended: String, people: Int? = null, why: String? = null) = now.tell(json("call" to if (video) "video" else "audio", "ms" to ms, "quality" to "unknown", "ended" to ended, "people" to people, "why" to why))

    /** They opened the window. */
    fun opening() { if (!ready && started == 0L) started = SystemClock.elapsedRealtime() }

    /** The list of chats can be used: how long that took, once, when they opened the app themselves. */
    fun ready() {
        if (ready) return
        ready = true
        if (Build.VERSION.SDK_INT >= 30) runCatching { Beetle.app.getSystemService(ActivityManager::class.java).setProcessStateSummary(READY.toByteArray()) }
        val ms = SystemClock.elapsedRealtime() - started
        if (started > 0 && ms < 60_000) time("start", ms)
    }

    fun came() {
        if (away > 0 && SystemClock.elapsedRealtime() - away > 30 * 60_000) session = UUID.randomUUID().toString()
        away = 0
        now.look()
    }
    fun left() { away = SystemClock.elapsedRealtime(); now.send() }

    /** What a record goes with: what kind of device this is, never its name, model or id. */
    fun about(): JsonObject {
        val c = Beetle.app.resources.configuration
        val net = runCatching { Beetle.app.getSystemService(ConnectivityManager::class.java).run { getNetworkCapabilities(activeNetwork) } }.getOrNull()
        return json(
            "device" to if (c.smallestScreenWidthDp >= 600) "tablet" else "phone", "system" to "android", "system_version" to Build.VERSION.RELEASE.takeIf { v -> v.all { it.isDigit() || it == '.' } },
            "language" to Locale.getDefault().let { l -> listOf(l.language, l.country).filter { it.isNotEmpty() }.joinToString("-") }, "zone" to TimeZone.getDefault().id,
            "window" to if (c.screenWidthDp < 600) "compact" else if (c.screenWidthDp < 1024) "medium" else "wide",
            "connection" to net?.let { if (it.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) "wifi" else if (it.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) "wired" else if (it.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) "cellular" else "other" },
            "look" to if (c.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES) "dark" else "light",
        )
    }

    /** What a page is called in what is counted; null for one that has no name of its own there. */
    fun nameOf(s: Screen): String? = when (s) {
        Screen.Chats -> "chats"
        is Screen.Chat -> if (s.key.startsWith("s:")) "chat" else Beetle.repo.item(s.key).let { if (it?.isGroup == true) "chat_group" else "chat_person" }
        Screen.NewChat -> "new_chat"
        Screen.NewGroup -> "new_group"
        is Screen.NewSilicon, Screen.BringSilicon -> "new_silicon"
        is Screen.SiliconAsk -> "silicon_request"
        Screen.Settings -> "settings"
        is Screen.Section -> nameOf(s.part)
        Screen.HomeModels, is Screen.HomeLane -> "home_models"
        is Screen.HomeTry -> "home_chat"
        Screen.PhoneTools -> "settings_device"
        Screen.Devices -> "settings_devices"
        is Screen.Device, is Screen.DeviceLog -> "device"
        is Screen.Terminal -> "terminal"
        is Screen.Info -> if (s.key.startsWith("s:")) "silicon_general" else Beetle.repo.item(s.key).let { if (it?.isGroup == true) "group_info" else "contact" }
        is Screen.Minds -> "silicon_models"
        is Screen.Prompts -> "silicon_dna"
        is Screen.SiliconApps -> "silicon_apps"
        is Screen.Facts -> "silicon_info"
        is Screen.Logs -> "silicon_logs"
        is Screen.WhoUses -> "silicon_people"
        is Screen.LetIn -> "share"
        is Screen.OrgMember -> "org_person"
        is Screen.OrgTeam -> "org_team"
        is Screen.OrgSeen -> "org_activity"
        Screen.YourOrgs -> "start"
        Screen.MakeOrg -> "org_new"
        is Screen.GuestIn, is Screen.Invited -> "invite"
        is Screen.JoinOrg -> "join"
        else -> null
    }
    private fun nameOf(p: SettingsPart): String? = when (p) {
        SettingsPart.General -> "settings_general"
        SettingsPart.Notifications -> "settings_notifications"
        SettingsPart.Calls -> "settings_calls"
        SettingsPart.Storage -> "settings_storage"
        SettingsPart.Home -> "home"
        SettingsPart.Silicons -> "settings_silicons"
        SettingsPart.Widgets -> "settings_widgets"
        SettingsPart.Account -> "settings_account"
        SettingsPart.Privacy -> "settings_privacy"
        SettingsPart.Updates -> "settings_updates"
        SettingsPart.Help -> "settings_help"
        SettingsPart.Org -> "organization"
        SettingsPart.OrgMembers -> "org_people"
        SettingsPart.OrgTeams -> "org_teams"
        SettingsPart.OrgSilicons -> "org_silicons"
        SettingsPart.OrgHome -> "org_home"
        SettingsPart.OrgInvites -> "org_invites"
        SettingsPart.OrgActivity -> "org_activity"
        SettingsPart.OrgProfile, SettingsPart.OrgGuests, SettingsPart.OrgSecurity, SettingsPart.OrgOwners, SettingsPart.OrgLeave -> "org_settings"
        SettingsPart.Computer -> "settings_device"
        SettingsPart.Data, SettingsPart.Blocked, SettingsPart.Rules -> "settings_privacy"
        SettingsPart.Devices -> "settings_devices"
    }
}
