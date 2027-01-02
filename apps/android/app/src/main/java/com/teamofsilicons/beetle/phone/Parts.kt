package com.teamofsilicons.beetle.phone

import android.Manifest
import android.app.Application
import android.app.NotificationManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentResolver
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.database.Cursor
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import android.provider.CalendarContract
import android.provider.ContactsContract
import android.provider.Settings
import android.view.KeyEvent
import androidx.core.content.ContextCompat
import com.teamofsilicons.beetle.data.json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.util.TimeZone

// The newer parts of the phone: the calendar, contacts, health, photos, what is playing, the
// clipboard and the device itself. A silicon asks (an inbox item of kind "action", server/actions.js),
// the phone does it and says what came of it. The words of the arguments and the answers are the
// iPhone's (PhoneParts.swift), so a silicon needs to know only one phone.

/** Why something was not done, in words for the silicon: failed, or refused (the carbon or Android does not let it). */
class PartProblem(val words: String, val state: String = "failed") : Exception(words)

/** It takes the carbon: Beetle open, or Android's leave for just this ([need]). They are asked, and it goes on from there. */
class PartWaits(val need: Need) : Exception()

/** What a waiting action needs of the carbon. */
enum class Need { Open, Pick, Dnd, Settings }

/** An action's arguments, read forgivingly. */
class Args(private val o: JsonObject) {
    private fun p(k: String) = (o[k] as? JsonPrimitive)?.takeIf { it.contentOrNull != null }
    fun has(k: String) = p(k) != null
    fun s(k: String): String? = p(k)?.contentOrNull
    fun words(k: String): String? = s(k)?.trim()?.takeIf { it.isNotEmpty() }
    fun d(k: String): Double? = p(k)?.let { it.doubleOrNull ?: it.contentOrNull?.trim()?.removeSuffix("%")?.toDoubleOrNull() }
    fun b(k: String): Boolean? = p(k)?.let { v -> v.booleanOrNull ?: when (v.contentOrNull?.lowercase()) { "true", "1", "yes", "on" -> true; "false", "0", "no", "off" -> false; else -> null } }
    /** "0.4", 40 and "40%" are the same. */
    fun share(k: String): Double? = d(k)?.let { (if (it > 1 || s(k)?.trim()?.endsWith("%") == true) it / 100 else it).coerceIn(0.0, 1.0) }

    companion object {
        /** "2026-12-25T09:00:00Z", "2026-12-25T09:00" (here) or "2026-12-25". */
        fun date(s: String?, zone: ZoneId = ZoneId.systemDefault()): Instant? {
            val t = s?.trim()?.takeIf { it.isNotEmpty() } ?: return null
            return runCatching { Instant.parse(t) }.getOrNull()
                ?: runCatching { OffsetDateTime.parse(t).toInstant() }.getOrNull()
                ?: runCatching { LocalDateTime.parse(t.replace(' ', 'T')).atZone(zone).toInstant() }.getOrNull()
                ?: runCatching { LocalDate.parse(t).atStartOfDay(zone).toInstant() }.getOrNull()
        }
    }
}

class Parts(private val app: Application, private val signals: Signals, kept: android.content.SharedPreferences) {
    private val resolver: ContentResolver get() = app.contentResolver
    val health = Health(app)
    val pictures = Pictures(app, kept)

    private fun has(p: String) = ContextCompat.checkSelfPermission(app, p) == PackageManager.PERMISSION_GRANTED

    // ---------- how Android stands on each ----------

    /** The parts this phone has, each as "on" or "ask" (Android has not been asked, or said no). */
    fun states(): Map<String, String> = NEW.mapNotNull { p -> state(p)?.let { p to it } }.toMap()

    fun state(part: String): String? = when (part) {
        // Android asks nobody for these: only the carbon does, in Beetle.
        "apps", "clipboard", "media", "device", "photos" -> "on"
        "sensors" -> if (!signals.hasSensors) null else if (signals.movement) "on" else "ask"
        "calendar" -> if (has(Manifest.permission.READ_CALENDAR) && has(Manifest.permission.WRITE_CALENDAR)) "on" else "ask"
        "contacts" -> if (has(Manifest.permission.READ_CONTACTS)) "on" else "ask"
        "health" -> if (!health.here) null else if (health.allowed()) "on" else "ask"
        else -> null
    }

    // ---------- what a silicon asks for ----------

    /** Does it and says what came of it, or throws a [PartProblem], or [PartWaits] while it takes the carbon. */
    suspend fun act(part: String, action: String, a: Args, open: Boolean): JsonObject {
        val s = state(part) ?: throw PartProblem("This phone has no ${capLabel(part).lowercase()}.", "refused")
        if (s != "on") throw PartProblem("${capLabel(part)} is off for Beetle in Android’s settings on this phone.", "refused")
        return when (part) {
            "calendar" -> calendar(action, a)
            "contacts" -> contacts(action, a)
            "health" -> health.read(action, a, open)
            "photos" -> photos(action, a)
            "media" -> media(action, a)
            "clipboard" -> clipboard(action, a, open)
            "device" -> device(action, a)
            "sensors" -> JsonObject(signals.sense())
            "apps" -> json("installed" to strings(signals.apps()))
            else -> throw PartProblem("This phone does not know that part.", "refused")
        }
    }

    private fun unknown(part: String, action: String, vararg can: String): Nothing =
        throw PartProblem("An Android phone has no “$action” for $part. It does: ${can.joinToString(", ")}.", "refused")

    // ---------- the calendar ----------

    private fun calendar(action: String, a: Args): JsonObject = when (action) {
        "list", "read", "get", "events" -> {
            val from = Args.date(a.s("from")) ?: LocalDate.now().atStartOfDay(ZoneId.systemDefault()).toInstant()
            val to = Args.date(a.s("to")) ?: from.plusSeconds(((a.d("days") ?: 7.0) * 86_400).toLong())
            if (to <= from || to.epochSecond - from.epochSecond > 370 * 86_400L) throw PartProblem("Give a `to` after `from`, a year apart at most.")
            val q = a.words("query")
            val uri = CalendarContract.Instances.CONTENT_URI.buildUpon().also { ContentUris.appendId(it, from.toEpochMilli()); ContentUris.appendId(it, to.toEpochMilli()) }.build()
            val all = rows(uri, INSTANCE, null, null, CalendarContract.Instances.BEGIN) { c ->
                eventWords(c.str(0), c.str(1), c.long(2), c.long(3), c.int(4) == 1, c.str(5), c.str(6), c.str(7), !c.str(8).isNullOrEmpty())
            }.filter { e -> q == null || listOf("title", "location").any { k -> (e[k] as? JsonPrimitive)?.contentOrNull?.contains(q, ignoreCase = true) == true } }
            json("events" to JsonArray(all.take(200)), "more" to if (all.size > 200) true else null)
        }
        "add", "create" -> {
            val title = a.words("title")
            val start = Args.date(a.s("start") ?: a.s("at"))
            if (title == null || start == null) throw PartProblem("An event needs a `title` and a `start`.")
            val calendars = calendars()
            val into = a.words("calendar")?.let { n -> calendars.firstOrNull { it.name.equals(n, ignoreCase = true) } } ?: calendars.firstOrNull { it.primary } ?: calendars.firstOrNull()
                ?: throw PartProblem("There is no calendar to add to on this phone.")
            val allDay = a.b("all_day") == true
            val v = ContentValues().apply { put(CalendarContract.Events.CALENDAR_ID, into.id); put(CalendarContract.Events.TITLE, title) }
            times(v, start, end(a, start) ?: start.plusSeconds(if (allDay) 86_400 else 3_600), allDay)
            extras(v, a)
            val id = resolver.insert(CalendarContract.Events.CONTENT_URI, v)?.lastPathSegment ?: throw PartProblem("The calendar did not take it.")
            remind(id, a)
            json("added" to event(id))
        }
        "change", "update" -> {
            val id = a.words("id") ?: throw PartProblem("Say which event: its `id`.")
            val was = raw(id)
            val v = ContentValues()
            a.words("title")?.let { v.put(CalendarContract.Events.TITLE, it) }
            val start = Args.date(a.s("start"))
            val end = end(a, start ?: Instant.ofEpochMilli(was.start))
            if (start != null || end != null || a.has("all_day")) {
                // It moves as long as it is, unless told when it ends. A repeating one keeps its rule, and so its length in words.
                val begins = start ?: Instant.ofEpochMilli(was.start)
                val ends = end ?: begins.plusMillis(was.end - was.start)
                if (was.repeats) throw PartProblem("That event repeats: Beetle can change its title, place and notes, not when it is.")
                times(v, begins, ends, a.b("all_day") ?: was.allDay)
            }
            extras(v, a)
            if (v.size() > 0) resolver.update(eventUri(id), v, null, null)
            remind(id, a)
            json("changed" to event(id))
        }
        "remove", "delete" -> {
            val id = a.words("id") ?: throw PartProblem("Say which event: its `id`.")
            val was = raw(id)
            removable(was.repeats)
            if (resolver.delete(eventUri(id), null, null) == 0) throw PartProblem("The calendar did not let it be removed.")
            json("removed" to was.words)
        }
        else -> unknown("the calendar", action, "list", "add", "change", "remove")
    }

    private class Cal(val id: Long, val name: String, val primary: Boolean)
    private fun calendars(): List<Cal> = rows(
        CalendarContract.Calendars.CONTENT_URI,
        arrayOf(CalendarContract.Calendars._ID, CalendarContract.Calendars.CALENDAR_DISPLAY_NAME, CalendarContract.Calendars.IS_PRIMARY),
        "${CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL} >= ${CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR} AND ${CalendarContract.Calendars.VISIBLE} = 1", null, CalendarContract.Calendars._ID,
    ) { Cal(it.long(0), it.str(1).orEmpty(), it.int(2) == 1) }

    private fun eventUri(id: String): Uri = ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, id.toLongOrNull() ?: throw PartProblem("There is no such event. List them again."))

    private fun end(a: Args, start: Instant): Instant? {
        val end = Args.date(a.s("end")) ?: a.d("minutes")?.let { start.plusSeconds((it * 60).toLong()) } ?: return null
        if (end < start) throw PartProblem("The event ends before it starts.")
        return end
    }

    /** Android keeps a whole day as midnight to midnight in UTC, whatever the phone's own time is. */
    private fun times(v: ContentValues, start: Instant, end: Instant, allDay: Boolean) {
        val (from, to) = if (allDay) wholeDays(start, end, ZoneId.systemDefault()) else start.toEpochMilli() to end.toEpochMilli()
        v.put(CalendarContract.Events.DTSTART, from)
        v.put(CalendarContract.Events.DTEND, to)
        v.put(CalendarContract.Events.ALL_DAY, if (allDay) 1 else 0)
        v.put(CalendarContract.Events.EVENT_TIMEZONE, if (allDay) "UTC" else TimeZone.getDefault().id)
    }

    private fun extras(v: ContentValues, a: Args) {
        a.s("location")?.let { v.put(CalendarContract.Events.EVENT_LOCATION, it) }
        // Android's calendar has no field for a link: it goes with the notes.
        val notes = listOfNotNull(a.s("notes"), a.words("url")).joinToString("\n")
        if (a.has("notes") || notes.isNotEmpty()) v.put(CalendarContract.Events.DESCRIPTION, notes)
    }

    private fun remind(id: String, a: Args) {
        val m = a.d("remind") ?: a.d("alarm") ?: return
        resolver.insert(CalendarContract.Reminders.CONTENT_URI, ContentValues().apply {
            put(CalendarContract.Reminders.EVENT_ID, id.toLong())
            put(CalendarContract.Reminders.MINUTES, kotlin.math.abs(m).toInt())
            put(CalendarContract.Reminders.METHOD, CalendarContract.Reminders.METHOD_ALERT)
        })
    }

    private class Raw(val start: Long, val end: Long, val allDay: Boolean, val repeats: Boolean, val words: JsonObject)
    private fun raw(id: String): Raw = rows(eventUri(id), EVENT, "${CalendarContract.Events.DELETED} = 0", null, null) { c ->
        val start = c.long(2)
        val end = c.long(3).takeIf { it > 0 } ?: (start + 3_600_000)
        val repeats = !c.str(8).isNullOrEmpty()
        Raw(start, end, c.int(4) == 1, repeats, eventWords(c.str(0), c.str(1), start, end, c.int(4) == 1, c.str(5), c.str(6), c.str(7), repeats))
    }.firstOrNull() ?: throw PartProblem("There is no such event. List them again.")

    private fun event(id: String): JsonObject = raw(id).words

    private fun eventWords(id: String?, title: String?, start: Long, end: Long, allDay: Boolean, location: String?, notes: String?, calendar: String?, repeats: Boolean): JsonObject = json(
        "id" to id, "title" to title.orEmpty(),
        "start" to if (allDay) Instant.ofEpochMilli(start).atZone(ZoneOffset.UTC).toLocalDate().toString() else Instant.ofEpochMilli(start).toString(),
        "end" to if (allDay) Instant.ofEpochMilli(end).atZone(ZoneOffset.UTC).toLocalDate().toString() else Instant.ofEpochMilli(end).toString(),
        "all_day" to if (allDay) true else null, "location" to location?.ifBlank { null }, "notes" to notes?.take(1000)?.ifBlank { null }, "calendar" to calendar, "repeats" to if (repeats) true else null,
    )

    // ---------- contacts ----------

    private fun contacts(action: String, a: Args): JsonObject {
        if (action !in setOf("search", "find", "list", "read", "get")) unknown("contacts", action, "search", "list")
        val q = a.words("query") ?: a.words("q") ?: a.words("name")
        val most = (a.d("limit")?.toInt() ?: 100).coerceIn(1, 500)
        val name = ContactsContract.Contacts.DISPLAY_NAME_PRIMARY
        val base = arrayOf(ContactsContract.Contacts._ID, name)
        val found = LinkedHashMap<String, String>()
        fun take(uri: Uri, columns: Array<String>, order: String?) = rows(uri, columns, null, null, order) { it.str(0)!! to it.str(1).orEmpty() }.forEach { (id, n) -> found.putIfAbsent(id, n) }
        if (q == null) take(ContactsContract.Contacts.CONTENT_URI, base, "$name COLLATE LOCALIZED ASC")
        else {
            // By any part of a name; and by number or address, the way the phone's own search does.
            take(Uri.withAppendedPath(ContactsContract.Contacts.CONTENT_FILTER_URI, Uri.encode(q)), base, name)
            if (q.count(Char::isDigit) >= 3) take(Uri.withAppendedPath(ContactsContract.CommonDataKinds.Phone.CONTENT_FILTER_URI, Uri.encode(q)), arrayOf(ContactsContract.CommonDataKinds.Phone.CONTACT_ID, name), name)
            if ('@' in q) take(Uri.withAppendedPath(ContactsContract.CommonDataKinds.Email.CONTENT_FILTER_URI, Uri.encode(q)), arrayOf(ContactsContract.CommonDataKinds.Email.CONTACT_ID, name), name)
        }
        val some = found.entries.take(most)
        return json("contacts" to JsonArray(details(some.map { it.key }).let { d -> some.map { (id, n) -> person(id, n, d[id].orEmpty()) } }), "more" to if (found.size > most) true else null)
    }

    private class Detail(val mime: String?, val data: String?, val type: Int)
    private fun details(ids: List<String>): Map<String, List<Detail>> = ids.chunked(200).flatMap { some ->
        rows(
            ContactsContract.Data.CONTENT_URI, arrayOf(ContactsContract.Data.CONTACT_ID, ContactsContract.Data.MIMETYPE, ContactsContract.Data.DATA1, ContactsContract.Data.DATA2),
            "${ContactsContract.Data.CONTACT_ID} IN (${some.joinToString(",") { "?" }})", some.toTypedArray(), ContactsContract.Data._ID,
        ) { it.str(0)!! to Detail(it.str(1), it.str(2), it.int(3)) }
    }.groupBy({ it.first }, { it.second })

    private fun person(id: String, name: String, d: List<Detail>): JsonObject {
        fun of(mime: String) = d.filter { it.mime == mime }.mapNotNull { it.data?.trim()?.ifEmpty { null } }.distinct()
        val born = d.firstOrNull { it.mime == ContactsContract.CommonDataKinds.Event.CONTENT_ITEM_TYPE && it.type == ContactsContract.CommonDataKinds.Event.TYPE_BIRTHDAY }?.data
        val homes = of(ContactsContract.CommonDataKinds.StructuredPostal.CONTENT_ITEM_TYPE)
        return json(
            "id" to id, "name" to name, "nickname" to of(ContactsContract.CommonDataKinds.Nickname.CONTENT_ITEM_TYPE).firstOrNull(),
            "company" to of(ContactsContract.CommonDataKinds.Organization.CONTENT_ITEM_TYPE).firstOrNull(),
            "phones" to strings(of(ContactsContract.CommonDataKinds.Phone.CONTENT_ITEM_TYPE)), "emails" to strings(of(ContactsContract.CommonDataKinds.Email.CONTENT_ITEM_TYPE)),
            // "1990-04-12" and "--04-12": the day, without the year.
            "birthday" to born?.takeLast(5)?.takeIf { it.matches(Regex("\\d\\d-\\d\\d")) },
            "addresses" to if (homes.isEmpty()) null else strings(homes.map { it.replace("\n", ", ") }),
        )
    }

    // ---------- photos ----------

    private suspend fun photos(action: String, a: Args): JsonObject = when (action) {
        "list", "latest", "read" -> {
            val all = pictures.seen()
            json("photos" to JsonArray(all.take((a.d("limit")?.toInt() ?: 50).coerceIn(1, 200)).map { json("id" to it.id, "at" to it.at?.toString()) }), "count" to all.size)
        }
        "get" -> {
            val hit = pictures.seen().firstOrNull { it.id == a.s("id") } ?: throw PartProblem("There is no such photo among those you may see.")
            val image = pictures.small(hit.uri, (a.d("size") ?: 1280.0).toInt().coerceIn(200, 2048)) ?: throw PartProblem("That photo could not be read now.")
            json("id" to hit.id, "at" to hit.at?.toString(), "mime" to "image/jpeg", "image" to image)
        }
        "pick" -> throw PartWaits(Need.Pick)
        else -> unknown("photos", action, "list", "get", "pick")
    }

    // ---------- what is playing ----------

    private suspend fun media(action: String, a: Args): JsonObject {
        val audio = app.getSystemService(AudioManager::class.java)
        fun press(key: Int) {
            val now = SystemClock.uptimeMillis()
            audio.dispatchMediaKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_DOWN, key, 0))
            audio.dispatchMediaKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_UP, key, 0))
        }
        when (action) {
            "now", "playing", "state", "read", "get" -> Unit
            "play", "resume" -> press(KeyEvent.KEYCODE_MEDIA_PLAY)
            "pause", "stop" -> press(KeyEvent.KEYCODE_MEDIA_PAUSE)
            "next", "skip" -> press(KeyEvent.KEYCODE_MEDIA_NEXT)
            "previous", "back" -> press(KeyEvent.KEYCODE_MEDIA_PREVIOUS)
            "volume" -> setVolume(a, AudioManager.STREAM_MUSIC)
            else -> unknown("media", action, "now", "play", "pause", "next", "previous", "volume")
        }
        // The app that plays takes a moment to do as it is told.
        if (action !in setOf("now", "playing", "state", "read", "get", "volume")) kotlinx.coroutines.delay(700)
        val on = audio.isMusicActive
        return json(
            "state" to if (on) "playing" else "stopped", "volume" to percent(signals.volume()),
            "note" to if (on) "Android tells an app what is playing only if it may read all notifications, and Beetle does not ask for that." else null,
        )
    }

    private fun setVolume(a: Args, stream: Int) {
        val audio = app.getSystemService(AudioManager::class.java)
        val level = a.share("level") ?: a.share("volume") ?: return
        audio.setStreamVolume(stream, Math.round(level * audio.getStreamMaxVolume(stream)).toInt(), 0)
    }

    // ---------- the clipboard ----------

    private fun clipboard(action: String, a: Args, open: Boolean): JsonObject {
        val board = app.getSystemService(ClipboardManager::class.java)
        return when (action) {
            "read", "get" -> {
                // Android lets only the app in front read it.
                if (!open) throw PartWaits(Need.Open)
                val clip = board.primaryClip
                val text = clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(app)?.toString().orEmpty()
                if (text.isEmpty()) json("empty" to true) else json("text" to text.take(100_000))
            }
            "write", "set", "copy" -> {
                val text = a.s("text")?.takeIf { it.isNotEmpty() } ?: throw PartProblem("Say the `text` to copy.")
                board.setPrimaryClip(ClipData.newPlainText("Beetle", text))
                json("copied" to true)
            }
            else -> unknown("the clipboard", action, "read", "write")
        }
    }

    // ---------- the device ----------

    private fun device(action: String, a: Args): JsonObject {
        val audio = app.getSystemService(AudioManager::class.java)
        val notes = app.getSystemService(NotificationManager::class.java)
        return when (action) {
            "torch" -> {
                val camera = app.getSystemService(CameraManager::class.java)
                val id = camera.cameraIdList.firstOrNull { camera.getCameraCharacteristics(it).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true } ?: throw PartProblem("This phone has no torch.", "refused")
                val on = a.b("on") ?: true
                val most = if (Build.VERSION.SDK_INT >= 33) camera.getCameraCharacteristics(id).get(CameraCharacteristics.FLASH_INFO_STRENGTH_MAXIMUM_LEVEL) ?: 1 else 1
                val level = a.share("level")
                if (on && level != null && most > 1 && Build.VERSION.SDK_INT >= 33) camera.turnOnTorchWithStrengthLevel(id, Math.round(level * most).toInt().coerceIn(1, most)) else camera.setTorchMode(id, on)
                json("torch" to on)
            }
            "brightness" -> {
                val level = a.share("level")
                if (level != null) {
                    if (!Settings.System.canWrite(app)) throw PartWaits(Need.Settings)
                    Settings.System.putInt(resolver, Settings.System.SCREEN_BRIGHTNESS_MODE, Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL)
                    Settings.System.putInt(resolver, Settings.System.SCREEN_BRIGHTNESS, brightnessOf(level))
                }
                json("brightness" to brightness())
            }
            "volume" -> {
                val stream = when (a.words("stream")?.lowercase()) { "ring", "ringer", "ringtone" -> AudioManager.STREAM_RING; "alarm" -> AudioManager.STREAM_ALARM; "notification", "notifications" -> AudioManager.STREAM_NOTIFICATION; else -> AudioManager.STREAM_MUSIC }
                try { setVolume(a, stream) } catch (_: SecurityException) { throw PartWaits(Need.Dnd) }
                json("volume" to percent(signals.volume(stream)))
            }
            "ringer" -> {
                val mode = when (a.words("mode")?.lowercase()) {
                    null -> null
                    "normal", "ring", "sound", "on" -> AudioManager.RINGER_MODE_NORMAL
                    "vibrate" -> AudioManager.RINGER_MODE_VIBRATE
                    "silent", "off", "mute" -> AudioManager.RINGER_MODE_SILENT
                    else -> throw PartProblem("The ringer is normal, vibrate or silent: say it as `mode`.")
                }
                // To Android, a silent phone is close to Do Not Disturb: it takes the same leave.
                if (mode != null) {
                    if (!notes.isNotificationPolicyAccessGranted && (mode == AudioManager.RINGER_MODE_SILENT || audio.ringerMode == AudioManager.RINGER_MODE_SILENT)) throw PartWaits(Need.Dnd)
                    try { audio.ringerMode = mode } catch (_: SecurityException) { throw PartWaits(Need.Dnd) }
                }
                json("ringer" to ringer(audio.ringerMode))
            }
            "dnd", "do_not_disturb" -> {
                a.b("on")?.let { on ->
                    if (!notes.isNotificationPolicyAccessGranted) throw PartWaits(Need.Dnd)
                    notes.setInterruptionFilter(if (on) NotificationManager.INTERRUPTION_FILTER_PRIORITY else NotificationManager.INTERRUPTION_FILTER_ALL)
                    return json("dnd" to on)
                }
                json("dnd" to signals.dnd())
            }
            "state", "read", "get" -> json(
                "battery" to signals.battery()?.let { Math.round(it * 100) / 100.0 }, "charging" to signals.charging(), "low_power" to app.getSystemService(PowerManager::class.java).isPowerSaveMode,
                "brightness" to brightness(), "volume" to percent(signals.volume()), "ringer" to ringer(audio.ringerMode), "dnd" to signals.dnd(),
            )
            else -> unknown("the device", action, "state", "torch", "brightness", "volume", "ringer", "dnd")
        }
    }

    private fun ringer(m: Int) = when (m) { AudioManager.RINGER_MODE_SILENT -> "silent"; AudioManager.RINGER_MODE_VIBRATE -> "vibrate"; else -> "normal" }
    private fun brightness(): Double? = runCatching { Settings.System.getInt(resolver, Settings.System.SCREEN_BRIGHTNESS) }.getOrNull()?.let(::levelOf)

    // ---------- reading what other apps keep ----------

    private fun <T> rows(uri: Uri, columns: Array<String>, where: String?, args: Array<String>?, order: String?, row: (Cursor) -> T): List<T> =
        resolver.query(uri, columns, where, args, order)?.use { c -> buildList { while (c.moveToNext()) add(row(c)) } }.orEmpty()
    private fun Cursor.str(i: Int): String? = if (isNull(i)) null else getString(i)
    private fun Cursor.long(i: Int): Long = if (isNull(i)) 0 else getLong(i)
    private fun Cursor.int(i: Int): Int = if (isNull(i)) 0 else getInt(i)

    companion object {
        /** The parts beyond the first six, as Android has them. */
        val NEW = listOf("sensors", "apps", "calendar", "contacts", "health", "photos", "media", "device", "clipboard")

        /** Every time an event comes has the same id: removing one that [repeats] would remove them all, so it isn't done. */
        fun removable(repeats: Boolean) {
            if (repeats) throw PartProblem("That event repeats, and removing it here would remove every one of them. They can remove the one they mean in their calendar.")
        }

        private val INSTANCE = arrayOf(
            CalendarContract.Instances.EVENT_ID, CalendarContract.Instances.TITLE, CalendarContract.Instances.BEGIN, CalendarContract.Instances.END, CalendarContract.Instances.ALL_DAY,
            CalendarContract.Instances.EVENT_LOCATION, CalendarContract.Instances.DESCRIPTION, CalendarContract.Instances.CALENDAR_DISPLAY_NAME, CalendarContract.Instances.RRULE,
        )
        private val EVENT = arrayOf(
            CalendarContract.Events._ID, CalendarContract.Events.TITLE, CalendarContract.Events.DTSTART, CalendarContract.Events.DTEND, CalendarContract.Events.ALL_DAY,
            CalendarContract.Events.EVENT_LOCATION, CalendarContract.Events.DESCRIPTION, CalendarContract.Events.CALENDAR_DISPLAY_NAME, CalendarContract.Events.RRULE,
        )

        fun strings(list: Collection<String>): JsonElement = JsonArray(list.map { JsonPrimitive(it) })
        private fun percent(v: Double): Int = Math.round(v * 100).toInt()

        /** Android's screen brightness is 0 to 255, and its darkest is not black. */
        fun brightnessOf(level: Double): Int = Math.round(level.coerceIn(0.0, 1.0) * 255).toInt().coerceAtLeast(1)
        fun levelOf(value: Int): Double = Math.round(value / 255.0 * 100) / 100.0

        /** Midnight to midnight in UTC, of the days [start] and [end] are on here; at least one. */
        fun wholeDays(start: Instant, end: Instant, zone: ZoneId): Pair<Long, Long> {
            val from = start.atZone(zone).toLocalDate()
            val last = end.atZone(zone).let { if (it.toLocalTime().toSecondOfDay() == 0) it.toLocalDate() else it.toLocalDate().plusDays(1) }
            val to = if (last <= from) from.plusDays(1) else last
            return from.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli() to to.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
        }
    }
}
