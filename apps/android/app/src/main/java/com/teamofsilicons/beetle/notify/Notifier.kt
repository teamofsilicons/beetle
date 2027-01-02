package com.teamofsilicons.beetle.notify

import android.Manifest
import android.app.Application
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationChannelGroup
import android.app.NotificationManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.util.Log
import androidx.compose.ui.graphics.toArgb
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import androidx.core.app.RemoteInput
import androidx.core.content.ContextCompat
import androidx.core.graphics.drawable.IconCompat
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.accounts.Seat.Companion.forSeat
import com.teamofsilicons.beetle.conv.BubbleActivity
import com.teamofsilicons.beetle.conv.Shortcuts
import com.teamofsilicons.beetle.MainActivity
import com.teamofsilicons.beetle.R
import com.teamofsilicons.beetle.call.CallActionReceiver
import com.teamofsilicons.beetle.computers.CommandReceiver
import com.teamofsilicons.beetle.call.CallActivity
import com.teamofsilicons.beetle.call.CallUi
import com.teamofsilicons.beetle.call.Calls
import com.teamofsilicons.beetle.call.Phase
import com.teamofsilicons.beetle.call.asCall
import com.teamofsilicons.beetle.call.callWith
import com.teamofsilicons.beetle.call.offerFrom
import com.teamofsilicons.beetle.call.offerLasts
import com.teamofsilicons.beetle.data.AccessRequest
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.CallOffer
import com.teamofsilicons.beetle.data.InboxItem
import com.teamofsilicons.beetle.data.Rail
import com.teamofsilicons.beetle.data.RailItem
import com.teamofsilicons.beetle.data.Ringing
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.org.OrgNews
import com.teamofsilicons.beetle.phone.AccessReceiver
import com.teamofsilicons.beetle.phone.PermitReceiver
import com.teamofsilicons.beetle.phone.lacking
import com.teamofsilicons.beetle.phone.permitAnswers
import com.teamofsilicons.beetle.phone.requestAnswers
import com.teamofsilicons.beetle.phone.AnswerReceiver
import com.teamofsilicons.beetle.phone.ClockActivity
import com.teamofsilicons.beetle.phone.PhotoActivity
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.widget.PinActivity
import com.teamofsilicons.beetle.widget.SiliconWidgets
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Everything Beetle says outside the app: messages (with a reply right from the notification),
 * calls ringing and on, and what silicons send through the phone tools. Each account has its own, with a part of
 * Android's settings to itself: what is turned off there is off for that account.
 */
class Notifier(private val app: Application, private val seat: Seat) {
    private val manager get() = NotificationManagerCompat.from(app)

    // The first account has the names there were before several could be here: what was chosen for them in Android's settings stays.
    private val chatTag = seat.named("chat")
    private val callTag = seat.named("call")
    private val sentTag = seat.named("call-sent")
    private val noticeTag = seat.named("notice")
    private val orgTag = seat.named("org")
    private val part = seat.named("chats")
    /** One of this account's channels. */
    fun channel(name: String): String = if (name == ONGOING) name else seat.named(name)

    /** An intent of Beetle's own says whose it is; one that opens another app says nothing. */
    private fun Intent.ours(): Intent = if (component != null) forSeat(seat) else this
    private fun activity(code: Int, intent: Intent, flags: Int): PendingIntent = PendingIntent.getActivity(app, code, intent.ours(), flags)
    private fun broadcast(code: Int, intent: Intent, flags: Int): PendingIntent = PendingIntent.getBroadcast(app, code, intent.ours(), flags)

    /** With several accounts here, which one it is for. */
    private fun NotificationCompat.Builder.forWhom(): NotificationCompat.Builder = apply { seat.label?.let { setSubText(it) } }

    /** What Android's settings show of this account: named after it once there are several. Called again when one comes or goes. */
    fun channels() {
        val system = app.getSystemService(NotificationManager::class.java)
        val ring = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
        system.createNotificationChannelGroup(NotificationChannelGroup(part, seat.label ?: "Chats"))
        if (seat.me?.org != null) system.createNotificationChannel(organization())
        system.createNotificationChannels(
            listOf(
                NotificationChannel(channel(MESSAGES), "Messages", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "When silicons or carbons message you"
                    group = part
                    setShowBadge(true)
                    if (Build.VERSION.SDK_INT >= 29) setAllowBubbles(true)
                },
                NotificationChannel(channel(WORKING), "Silicons at work", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "A silicon working on what you asked, until it answers"
                    group = part
                    setShowBadge(false)
                },
                NotificationChannel(channel(CALLS), "Calls", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "Rings when someone calls you in Beetle"
                    setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), ring)
                    enableVibration(true)
                    vibrationPattern = longArrayOf(0, 700, 400, 700, 1400)
                    lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                },
                // It doesn't ring: they asked for it themselves, on their other device.
                NotificationChannel(channel(SENT_HERE), "Calls sent to this phone", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "Asks to take a call you are on with another of your devices"
                    setSound(null, null)
                    enableVibration(true)
                    vibrationPattern = longArrayOf(0, 60)
                    lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                },
                NotificationChannel(channel(ONGOING), "Call on now", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "The call you are on"
                    setSound(null, null)
                    lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                },
                NotificationChannel(channel(SILICONS), "From your silicons", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "Reminders and notices your silicons send to this phone"
                },
            ),
        )
    }

    /** Only who is in an organization, or was let in to one, has this. */
    private fun organization() = NotificationChannel(channel(ORGANIZATION), "Organization", NotificationManager.IMPORTANCE_HIGH).apply {
        description = "Who asks to be let in, and what was answered"
        group = part
    }

    // ---------- messages ----------

    /**
     * A message in [key]'s chat. Nothing shows for the chat on screen. [face] is the chat as the list
     * draws it ([com.teamofsilicons.beetle.data.RailItem.who]) and [from] who wrote it
     * ([com.teamofsilicons.beetle.data.RailItem.senderOf]), so every face here is the list's.
     */
    suspend fun message(key: String, title: String, group: Boolean, face: Who, from: Who, text: String, at: Long, hush: Boolean) =
        messages(key, title, group, face, listOf(Line(from, text, at)), hush)

    /**
     * What came in [key]'s chat, beside what its notification says already ([Arrivals.merge]). [hush]: without a
     * sound, since they are somewhere else; told once more without that word, it is heard ([Tellings.of]).
     * [since]: from when on [lines] is all that came. [mend]: it is up already and lacks these words, which make no sound of their own.
     */
    suspend fun messages(key: String, title: String, group: Boolean, face: Who, lines: List<Line>, hush: Boolean, since: Long? = null, mend: Boolean = false) = drawing.withLock {
        draw(key, title, group, face, lines, hush, since, mend)
    }

    /** One at a time: each reads what is up and adds to it. */
    private val drawing = Mutex()

    private suspend fun draw(key: String, title: String, group: Boolean, face: Who, lines: List<Line>, hush: Boolean, since: Long?, mend: Boolean) {
        if (!allowed(app)) return
        if (Beetle.here.looking && seat.repo.focusedKey == key) return
        val id = idOf(key)
        val add = lines.map { it.copy(text = it.text.ifBlank { "Sent something" }) }
        val before = up(chatTag, id)
        // Swiped away or read while its words were on their way: it doesn't come back.
        if (mend && before == null) return
        val style = before?.let { NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(it) }
            ?: NotificationCompat.MessagingStyle(Person.Builder().setName("You").setKey("me").build())
        // What it held, by place: a line that stays keeps the message Android drew.
        val held = style.messages.map { Line(null, it.text?.toString().orEmpty(), it.timestamp, it.extras.getBoolean(PLACE)) to it }
        val was = before?.extras?.getBoolean(HUSHED) == true
        val told = Tellings.of(held.map { it.first }, was, add, hush || mend, since ?: add.filter { !it.place }.minOfOrNull { it.at })
            ?.let { if (mend) it.copy(hushed = was) else it } ?: return
        // The words don't wait for a photo: one that isn't on the phone and takes its time comes after them ([faces]).
        val till = SystemClock.elapsedRealtime() + SOON
        fun wait() = (till - SystemClock.elapsedRealtime()).coerceAtLeast(300)
        var lacks = false
        style.setConversationTitle(if (group) title else null)
        style.setGroupConversation(group)
        val drawn = told.lines.map { l ->
            held.firstOrNull { it.first === l }?.second ?: run {
                // A line of a group that names nobody is the group's own.
                val from = l.from ?: face
                val person = Person.Builder().setName(from.label).setKey(from.id.ifBlank { key }).setBot(from.isSilicon)
                    .setIcon(runCatching { Pictures.icon(app, from, group && from.id == face.id, wait()) }.getOrNull()).build()
                NotificationCompat.MessagingStyle.Message(l.text, l.at, person).apply {
                    if (l.place) extras.putBoolean(PLACE, true)
                    if (Pictures.lacks(from, group && from.id == face.id)) { lacks = true; extras.putString(PHOTO, from.photo) }
                }
            }
        }
        style.messages.clear()
        drawn.forEach { style.addMessage(it) }
        // A conversation in Android's sense: its shortcut first, so the notification can name it.
        Shortcuts.ensure(app, key, title, face, group, wait())
        val icon = runCatching { Pictures.adaptive(app, face, group, wait = wait()) }.getOrNull()
        if (Pictures.lacks(face, group)) lacks = true
        val extras = Bundle().apply { putBoolean(LACKS, lacks || before?.extras?.getBoolean(LACKS) == true); putString(FACE, BeetleJson.encodeToString(Who.serializer(), face)) }
        post(chatTag, id, chat(key, title, group, style, told.lines.last().text, icon, quiet = told.quiet || !sounds(), hushed = told.hushed, more = extras))
    }

    /** The chats' notifications that lack words ("New message") or a photo. */
    fun missing(): List<Missing> = runCatching { manager.activeNotifications.filter { it.tag == chatTag } }.getOrDefault(emptyList()).mapNotNull { s ->
        val x = s.notification.extras
        val key = x.getString(KEY) ?: return@mapNotNull null
        val since = NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(s.notification)?.messages?.filter { it.extras.getBoolean(PLACE) }?.minOfOrNull { it.timestamp }
        val face = x.getBoolean(LACKS)
        if (since == null && !face) null else Missing(key, since, face, s.postTime)
    }

    /** What stood in for words in [key]'s chat has none to come: taken back, or read by now. */
    suspend fun unsaid(key: String) = drawing.withLock {
        val id = idOf(key)
        val n = up(chatTag, id) ?: return@withLock
        val style = NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(n) ?: return@withLock
        if (!style.messages.removeAll { it.extras.getBoolean(PLACE) }) return@withLock
        // Nothing of anyone else's is left to tell.
        if (style.messages.none { it.person != null }) clear(id) else again(n, style)
    }

    /** The photos that were not on the phone when [key]'s notification went up: each takes the place of the face drawn for it. */
    suspend fun faces(key: String) {
        val id = idOf(key)
        val lacking = up(chatTag, id)?.takeIf { it.extras.getBoolean(LACKS) } ?: return
        val face = faceOf(lacking)
        val group = lacking.extras.getBoolean(GROUP)
        fun photos(n: Notification) = NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(n)?.messages.orEmpty().mapNotNull { m -> m.extras.getString(PHOTO)?.let { whoOf(m, it) } }.distinct()
        // Brought first, as long as that takes: what comes meanwhile goes up beside it.
        for (who in photos(lacking)) Pictures.of(app, who, group && who.id == face?.id)
        face?.let { Pictures.adaptive(app, it, group) }
        drawing.withLock {
            val n = up(chatTag, id) ?: return@withLock
            val style = NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(n) ?: return@withLock
            var lacks = face != null && Pictures.lacks(face, group)
            var came = face != null && !lacks
            val drawn = style.messages.map { m ->
                val who = m.extras.getString(PHOTO)?.let { whoOf(m, it) } ?: return@map m
                if (Pictures.lacks(who, group && who.id == face?.id)) { lacks = true; return@map m }
                came = true
                NotificationCompat.MessagingStyle.Message(m.text, m.timestamp, m.person!!.toBuilder().setIcon(Pictures.icon(app, who, group && who.id == face?.id)).build())
                    .apply { extras.putAll(m.extras); extras.remove(PHOTO) }
            }
            // Still none of them: it stays as it is, and is tried again.
            if (!came && lacks) return@withLock
            style.messages.clear()
            drawn.forEach { style.addMessage(it) }
            if (face != null) Shortcuts.ensure(app, key, n.extras.getString(TITLE).orEmpty(), face, group)
            again(n, style, lacks)
        }
    }

    private fun whoOf(m: NotificationCompat.MessagingStyle.Message, photo: String) = Who(id = m.person?.key.orEmpty(), name = m.person?.name?.toString().orEmpty(), pfp = photo, kind = if (m.person?.isBot == true) "silicon" else null)
    private fun faceOf(n: Notification): Who? = n.extras.getString(FACE)?.let { runCatching { BeetleJson.decodeFromString(Who.serializer(), it) }.getOrNull() }

    /** What is up goes up once more with [style], without a sound. */
    private suspend fun again(n: Notification, style: NotificationCompat.MessagingStyle, lacks: Boolean = n.extras.getBoolean(LACKS)) {
        val key = n.extras.getString(KEY) ?: return
        val group = n.extras.getBoolean(GROUP)
        val icon = faceOf(n)?.let { runCatching { Pictures.adaptive(app, it, group, wait = SOON) }.getOrNull() } ?: NotificationCompat.getBubbleMetadata(n)?.icon
        post(chatTag, idOf(key), chat(key, n.extras.getString(TITLE).orEmpty(), group, style, style.messages.lastOrNull()?.text?.toString().orEmpty(), icon, quiet = true, hushed = n.extras.getBoolean(HUSHED),
            more = Bundle().apply { putBoolean(LACKS, lacks); putString(FACE, n.extras.getString(FACE)) }))
    }

    /** Several within a moment make one sound, whichever accounts they are for: true for the first of them. */
    fun sounds(): Boolean = synchronized(Notifier) {
        val now = SystemClock.elapsedRealtime()
        if (sounded > 0 && now - sounded < Tellings.TOGETHER) return false
        sounded = now
        true
    }

    private fun up(tag: String, id: Int): Notification? = runCatching { manager.activeNotifications.firstOrNull { it.id == id && it.tag == tag }?.notification }.getOrNull()

    /** The chats' notifications that are up. */
    private fun chatsUp(): List<Shown> = runCatching { manager.activeNotifications.filter { it.tag == chatTag } }.getOrDefault(emptyList()).map { s ->
        val theirs = NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(s.notification)?.messages?.lastOrNull { it.person != null }
        Shown(s.id, theirs?.timestamp ?: s.postTime, s.postTime)
    }

    /** The whole list was read: what it says is read, or no longer has, is not told of here any more. */
    fun sweep(rail: Rail) {
        if (rail.stale || rail.partial) return
        Tellings.read(chatsUp(), rail.items + rail.hidden, System.currentTimeMillis()).forEach { clear(it.id) }
    }

    /** One chat of the list changed: read on another device, its notification goes here too. */
    fun readElsewhere(item: RailItem) {
        if (item.unread > 0) return
        val id = idOf(item.key)
        Tellings.read(chatsUp().filter { it.id == id }, listOf(item), System.currentTimeMillis()).forEach { clear(it.id) }
    }

    /** The carbon replied from the notification: it shows there, sent or not. */
    enum class Sent { Sent, Waiting, Failed }

    fun replied(key: String, title: String, group: Boolean, text: String, sent: Sent) {
        val id = idOf(key)
        val before = manager.activeNotifications.firstOrNull { it.id == id && it.tag == chatTag }?.notification
        val me = Person.Builder().setName("You").setKey("me").build()
        val style = before?.let { NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(it) } ?: NotificationCompat.MessagingStyle(me)
        val line = when (sent) { Sent.Sent -> text; Sent.Waiting -> "$text (sends when you’re online)"; Sent.Failed -> "$text (not sent)" }
        style.addMessage(line, System.currentTimeMillis(), null as Person?)
        while (style.messages.size > 8) style.messages.removeAt(0)
        val icon = before?.let { NotificationCompat.getBubbleMetadata(it)?.icon }
        // What it lacks still comes.
        val more = Bundle().apply { before?.extras?.let { x -> putBoolean(LACKS, x.getBoolean(LACKS)); putString(FACE, x.getString(FACE)) } }
        post(chatTag, id, chat(key, title, group, style, text, icon, quiet = true, more = more))
    }

    /**
     * The chat floats over other apps, as a bubble, opened at once: the carbon asked for it in the
     * app ([canBubble] says whether Android lets it).
     */
    suspend fun bubbleNow(key: String, title: String, group: Boolean, who: Who, lastText: String?) {
        Shortcuts.ensure(app, key, title, who, group)
        val icon = runCatching { Pictures.adaptive(app, who, group) }.getOrNull() ?: return
        val id = idOf(key)
        val before = manager.activeNotifications.firstOrNull { it.id == id && it.tag == chatTag }?.notification
        val me = Person.Builder().setName("You").setKey("me").build()
        val style = before?.let { NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(it) } ?: NotificationCompat.MessagingStyle(me).also { s ->
            s.setConversationTitle(if (group) title else null)
            s.setGroupConversation(group)
            val person = Person.Builder().setName(who.label).setKey(who.id.ifBlank { key }).setBot(who.isSilicon).setIcon(runCatching { Pictures.icon(app, who, group) }.getOrNull()).build()
            s.addMessage(lastText?.takeIf { it.isNotBlank() } ?: title, System.currentTimeMillis(), person)
        }
        post(chatTag, id, chat(key, title, group, style, lastText.orEmpty(), icon, quiet = true, expand = true))
    }

    private fun chat(
        key: String, title: String, group: Boolean, style: NotificationCompat.MessagingStyle, text: String,
        icon: IconCompat?, quiet: Boolean = false, expand: Boolean = false, hushed: Boolean = false, more: Bundle? = null,
    ): Notification {
        val id = idOf(key)
        val open = activity(id, MainActivity.chatIntent(app, key), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val reply = RemoteInput.Builder(ReplyReceiver.REPLY).setLabel("Reply").build()
        val replyIntent = broadcast(
            id, ReplyReceiver.intent(app, key, title, group),
            PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val action = NotificationCompat.Action.Builder(R.drawable.ic_stat_beetle, "Reply", replyIntent)
            .addRemoteInput(reply).setAllowGeneratedReplies(true)
            .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY).setShowsUserInterface(false).build()
        // Read without opening (and on a car's screen or a watch, which need it to be named so).
        val readIntent = broadcast(id, ReadReceiver.intent(app, key), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val read = NotificationCompat.Action.Builder(R.drawable.ic_stat_beetle, "Mark as read", readIntent)
            .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_MARK_AS_READ).setShowsUserInterface(false).build()
        val builder = NotificationCompat.Builder(app, channel(MESSAGES))
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setColor(Ui.accent.toArgb()).forWhom()
            .setStyle(style)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(open)
            .addAction(action)
            .addAction(read)
            .setShortcutId(Shortcuts.idOf(key))
            .setLocusId(Shortcuts.locusOf(key))
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setOnlyAlertOnce(quiet)
            .setSilent(quiet)
            .addExtras(Bundle(more ?: Bundle()).apply { putBoolean(HUSHED, hushed); putString(KEY, key); putString(TITLE, title); putBoolean(GROUP, group) })
        if (icon != null && Build.VERSION.SDK_INT >= 30) {
            // Android 12 and later want a bubble's intent mutable (it fills in the bubble's size).
            val float = activity(id, BubbleActivity.intent(app, key), PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            builder.setBubbleMetadata(
                NotificationCompat.BubbleMetadata.Builder(float, icon)
                    .setDesiredHeight(640)
                    .setAutoExpandBubble(expand)
                    .setSuppressNotification(expand)
                    .build(),
            )
        }
        return builder.build()
    }

    /** Whether Android lets [key]'s chat float as a bubble now (else only the carbon can allow it, in settings). */
    fun canBubble(key: String): Boolean {
        if (Build.VERSION.SDK_INT < 30 || !allowed(app)) return false
        val system = app.getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 31) {
            if (!system.areBubblesEnabled()) return false
            return when (system.bubblePreference) {
                NotificationManager.BUBBLE_PREFERENCE_ALL -> true
                NotificationManager.BUBBLE_PREFERENCE_SELECTED -> system.getNotificationChannel(channel(MESSAGES), Shortcuts.idOf(key))?.canBubble() == true
                else -> false
            }
        }
        @Suppress("DEPRECATION")
        return system.areBubblesAllowed() || system.getNotificationChannel(channel(MESSAGES), Shortcuts.idOf(key))?.canBubble() == true
    }

    /**
     * [key]'s chat was read: its notification goes. One that floats as a bubble stays a bubble, only
     * out of the shade and without its dot (cancelling it would pop the bubble).
     */
    fun clearChat(key: String?) {
        if (key != null) clear(idOf(key))
    }

    private fun clear(id: Int) {
        val live = up(chatTag, id)
        if (live != null && Build.VERSION.SDK_INT >= 30 && live.flags and Notification.FLAG_BUBBLE != 0) {
            tuck(id, live)
            return
        }
        manager.cancel(chatTag, id)
    }

    @androidx.annotation.RequiresApi(30)
    private fun tuck(id: Int, n: Notification) {
        val meta = n.bubbleMetadata ?: return
        if (meta.isNotificationSuppressed) return
        val intent = meta.intent ?: return
        val icon = meta.icon ?: return
        val quiet = Notification.BubbleMetadata.Builder(intent, icon)
            .setDesiredHeight(meta.desiredHeight.takeIf { it > 0 } ?: 640)
            .setSuppressNotification(true)
            .build()
        runCatching { post(chatTag, id, Notification.Builder.recoverBuilder(app, n).setBubbleMetadata(quiet).setOnlyAlertOnce(true).build()) }
    }

    /** Nothing of this account's stays in the shade. */
    fun clearAll() {
        val tags = setOf(chatTag, callTag, sentTag, noticeTag, orgTag)
        runCatching { manager.activeNotifications.filter { it.tag in tags } }.getOrDefault(emptyList()).forEach { manager.cancel(it.tag, it.id) }
    }

    /** The account left this phone: its notifications and its part of Android's settings go (Android keeps what was chosen there, should it come back). */
    fun gone() {
        clearAll()
        if (Beetle.accounts.all.value.none { it !== seat }) return
        val system = app.getSystemService(NotificationManager::class.java)
        runCatching { ALL.forEach { system.deleteNotificationChannel(channel(it)) }; system.deleteNotificationChannelGroup(part) }
    }

    // ---------- calls ----------

    fun incomingCall(r: Ringing) {
        if (!allowed(app)) return
        seat.scope.launch {
            val screen = activity(idOf("ring:" + r.ringid), CallActivity.incoming(app, r).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val video = r.video == true
            fun answering(camera: Boolean) = activity(idOf((if (camera) "video:" else "answer:") + r.ringid), CallActivity.answer(app, r, camera).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val answer = answering(video)
            val decline = broadcast(idOf("decline:" + r.ringid), CallActionReceiver.intent(app, CallActionReceiver.DECLINE, r.ringid, r.invitation), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            // A call names its caller without the seed of its creature: the list of chats has it.
            // A photo that takes its time doesn't hold up the ringing: their drawn face stands in.
            val caller = seat.repo.known(r.from)
            val face = runCatching { withTimeoutOrNull(1_200) { Pictures.icon(app, caller) } ?: Pictures.icon(app, caller.copy(pfp = null)) }.getOrNull()
            // Answered, declined or given up while the picture came.
            if (Beetle.calls.ringing.value.none { it.ringid == r.ringid }) return@launch
            // "Pebble · Acme": whose call it is, first of all.
            val name = listOfNotNull(r.from.label, seat.label).joinToString(" · ")
            val person = Person.Builder().setName(name).setImportant(true).setBot(r.from.isSilicon).setIcon(face).build()
            val words = when {
                !r.group -> if (video) "Video call" else if (r.from.isSilicon) "Silicon calling" else "Calling"
                r.others.isNotEmpty() -> "Group ${if (video) "video " else ""}call with ${Calls.namesOf(r.others.map { it.label })}"
                else -> if (video) "Group video call" else "Group call"
            }
            val left = r.expiresInMs?.takeIf { it > 0 }?.coerceAtMost(120_000) ?: 60_000
            val builder = NotificationCompat.Builder(app, channel(CALLS))
                .setSmallIcon(R.drawable.ic_stat_beetle)
                .setColor(Ui.accent.toArgb())
                .setContentTitle(name)
                .setContentText(words)
                .setFullScreenIntent(screen, true)
                .setContentIntent(screen)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setTimeoutAfter(left + 3_000)
            // A video call can be taken with sound only as well: the camera stays off then.
            if (video) builder.addAction(0, "Sound only", answering(false))
            val styled = runCatching { builder.setStyle(NotificationCompat.CallStyle.forIncomingCall(person, decline, answer).setIsVideo(video)).build() }.getOrNull()
                ?: builder.setStyle(null).addAction(0, "Decline", decline).addAction(0, if (video) "With video" else "Answer", answer).build()
            // Rings until it is answered, declined or stops ringing (the channel's sound is the ringtone).
            styled.flags = styled.flags or Notification.FLAG_INSISTENT
            post(callTag, idOf(r.ringid), styled)
        }
    }

    /** The call that rings became a video call, or rings someone more: its notification says so, where there is one. */
    fun incomingCallChanged(r: Ringing) {
        if (up(callTag, idOf(r.ringid)) != null) incomingCall(r)
    }

    /** Its screen was left while it rings: it goes on here, unless it already does. */
    fun incomingCallLeft(r: Ringing) { if (up(callTag, idOf(r.ringid)) == null) incomingCall(r) }

    fun cancelCall(ringid: String) = manager.cancel(callTag, idOf(ringid))

    /** A call they are on, on another of their devices, asks to come to this phone. */
    fun callOffer(o: CallOffer) {
        if (!allowed(app)) return
        seat.scope.launch {
            val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            val open = activity(idOf("sent:${o.ringid}:open"), MainActivity.chatIntent(app, null).setAction("com.teamofsilicons.beetle.SENT.${o.ringid}").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), flags)
            val take = activity(idOf("sent:${o.ringid}:take"), CallActivity.move(app, o.asCall()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), flags)
            val not = broadcast(idOf("sent:${o.ringid}:not"), CallActionReceiver.intent(app, CallActionReceiver.NOT_HERE, o.ringid), flags)
            val face = withTimeoutOrNull(1_200) { runCatching { Pictures.of(app, o.with) }.getOrNull() }
            // Taken, or taken back, while the picture came.
            if (Beetle.calls.offers.value.none { it.ringid == o.ringid }) return@launch
            val n = NotificationCompat.Builder(app, channel(SENT_HERE))
                .setSmallIcon(R.drawable.ic_stat_beetle)
                .setColor(Ui.accent.toArgb()).forWhom()
                .setContentTitle("Take your call here?")
                .setContentText(listOfNotNull(callWith(o), offerFrom(o)).joinToString(" · "))
                .setLargeIcon(face)
                .setContentIntent(open)
                .addAction(0, "Take the call", take)
                .addAction(0, "Not here", not)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOnlyAlertOnce(true)
                .setTimeoutAfter(offerLasts(o.expiresInMs) + 1_000)
                .build()
            post(sentTag, idOf(o.ringid), n)
        }
    }

    fun cancelCallOffer(ringid: String) = manager.cancel(sentTag, idOf(ringid))

    fun ongoingCall(ui: CallUi): Notification {
        val screen = activity(7101, CallActivity.show(app).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val hang = broadcast(7102, CallActionReceiver.intent(app, CallActionReceiver.HANG_UP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val person = Person.Builder().setName(ui.title.ifBlank { ui.who.label }).setImportant(true).build()
        val status = when {
            ui.over -> ui.words
            ui.held -> "On hold"
            ui.phase == Phase.On && ui.muted -> "On the call · muted"
            else -> ui.words
        }
        val on = ui.phase == Phase.On && ui.answeredAt != null && ui.joined
        val builder = NotificationCompat.Builder(app, channel(ONGOING))
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setColor(Ui.accent.toArgb()).forWhom()
            .setContentTitle(ui.title.ifBlank { ui.who.label })
            .setContentText(status)
            .setContentIntent(screen)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setUsesChronometer(on)
            .setShowWhen(on)
            .setWhen(ui.answeredAt ?: System.currentTimeMillis())
        return runCatching { builder.setStyle(NotificationCompat.CallStyle.forOngoingCall(person, hang)).build() }.getOrNull()
            ?: builder.setStyle(null).addAction(0, "Hang up", hang).build()
    }

    // ---------- from silicons, through the phone tools ----------

    /**
     * What a silicon sends this phone: a reminder, a heads-up. Tapping it opens [link] if it has
     * one, else the silicon's chat.
     */
    suspend fun notice(id: String, silicon: Who?, title: String, text: String, link: String?, chatKey: String?, seq: Long = 0, hush: Boolean = false) {
        if (!allowed(app)) return
        val ask = link?.let { com.teamofsilicons.beetle.data.SiliconAsk.linked(it, seat.api.base) }
        val target = when {
            ask != null -> MainActivity.screenIntent(app, "requests/$ask")
            link != null && Uri.parse(link).scheme in setOf("http", "https") -> Intent(Intent.ACTION_VIEW, Uri.parse(link))
            chatKey != null -> MainActivity.chatIntent(app, chatKey)
            else -> MainActivity.chatIntent(app, null)
        }.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val open = activity(idOf("notice:$id"), target, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder = NotificationCompat.Builder(app, channel(SILICONS))
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setColor(Ui.accent.toArgb()).forWhom()
            .setContentTitle(title.ifBlank { silicon?.label ?: "Beetle" })
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(open)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
        if (silicon != null) {
            builder.setSubText(listOfNotNull(silicon.label, seat.label).joinToString(" · "))
            runCatching { builder.setLargeIcon(Pictures.of(app, silicon)) }
        }
        put(idOf(id), builder, id, "notify", seq, hush)
    }

    /** Something of an organization, or of who is let in to a silicon, is for them to know or to answer. A tap opens [address] (org/Opens.kt). */
    fun org(what: String, news: OrgNews, address: String?, at: Long, hush: Boolean) {
        if (!allowed(app)) return
        app.getSystemService(NotificationManager::class.java).createNotificationChannel(organization())
        val id = idOf("org:$what:$address:$at")
        val open = activity(id, MainActivity.openIntent(app, address), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val n = NotificationCompat.Builder(app, channel(ORGANIZATION))
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setColor(Ui.accent.toArgb()).forWhom()
            .setContentTitle(news.title)
            .apply { if (news.text.isNotBlank()) { setContentText(news.text); setStyle(NotificationCompat.BigTextStyle().bigText(news.text)) } }
            .setContentIntent(open)
            .setWhen(at).setShowWhen(true)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_SOCIAL)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setOnlyAlertOnce(true).setSilent(hush || !sounds())
            .build()
        post(orgTag, id, n)
    }

    /**
     * One from a silicon goes up. It holds what it is of, so it goes again once that is answered or gone
     * ([settle]); told quietly before and to be heard now, it is heard.
     */
    private fun put(id: Int, builder: NotificationCompat.Builder, item: String, kind: String, seq: Long, hush: Boolean) {
        val was = up(noticeTag, id)
        val again = was != null && was.extras.getBoolean(HUSHED) && !hush
        builder.setOnlyAlertOnce(!again).setSilent(hush || !sounds())
            .addExtras(Bundle().apply { putString(ITEM, item); putString(KIND, kind); putLong(SEQ, seq); putBoolean(HUSHED, hush) })
        post(noticeTag, id, builder.build())
    }

    /** What silicons sent that is up here now. */
    fun itemsUp(): List<ShownItem> = runCatching { manager.activeNotifications.filter { it.tag == noticeTag } }.getOrDefault(emptyList()).mapNotNull { s ->
        val x = s.notification.extras
        x.getString(ITEM)?.let { ShownItem(s.id, it, x.getString(KIND).orEmpty(), x.getLong(SEQ), x.getBoolean(HUSHED)) }
    }

    /** Answered somewhere, or gone. */
    fun settle(items: List<ShownItem>) = items.forEach { manager.cancel(noticeTag, it.notification) }

    // ---------- what silicons ask, answered right here ----------

    /** A question from a silicon: its answers as buttons, and with two or fewer, a box to type another. */
    suspend fun question(item: InboxItem, hush: Boolean) {
        if (!allowed(app)) return
        val title = "${item.silicon?.label ?: "Your silicon"} asks"
        val builder = offer(item, title, item.title, listOfNotNull(item.title, item.text.takeIf { it.isNotBlank() }).joinToString("\n"), chatOpener(item))
        val choices = item.options.ifEmpty { listOf("Yes", "No") }.take(3)
        choices.forEachIndexed { i, choice ->
            val tap = broadcast(idOf("offer:${item.id}:$i"), AnswerReceiver.answer(app, item.id, title, choice), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            builder.addAction(NotificationCompat.Action.Builder(0, choice, tap).setShowsUserInterface(false).build())
        }
        if (choices.size <= 2) {
            val words = RemoteInput.Builder(AnswerReceiver.TYPED).setLabel("Your answer").build()
            val typed = broadcast(idOf("offer:${item.id}:typed"), AnswerReceiver.answer(app, item.id, title, null), PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            builder.addAction(
                NotificationCompat.Action.Builder(0, "Reply", typed).addRemoteInput(words).setAllowGeneratedReplies(false)
                    .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY).setShowsUserInterface(false).build(),
            )
        }
        put(idOf("offer:${item.id}"), builder, item.id, item.kind, item.seq, hush)
    }

    /** A silicon asks for a photo: one tap opens the camera, and the photo waits in its chat to be sent. */
    suspend fun photoAsk(item: InboxItem, hush: Boolean) {
        if (!allowed(app)) return
        val take = activity(idOf("offer:${item.id}:take"), PhotoActivity.intent(app, item.id, item.chat), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val what = item.title.replaceFirstChar { it.uppercase() }
        val builder = offer(item, "${item.silicon?.label ?: "Your silicon"} asks for a photo", what, what, take)
        builder.addAction(NotificationCompat.Action.Builder(0, "Take photo", take).build())
        put(idOf("offer:${item.id}"), builder, item.id, item.kind, item.seq, hush)
    }

    /** An alarm or a timer a silicon offers: one tap sets it on the phone's own clock. */
    suspend fun clockOffer(item: InboxItem, hush: Boolean) {
        val a = item.alarm ?: return
        if (!allowed(app)) return
        val title = ClockActivity.words(app, a)
        // The face says who offers it; the words say when it repeats and what it is for.
        val text = listOfNotNull(ClockActivity.days(a), item.title.ifBlank { "From ${item.silicon?.label ?: "your silicon"}" }).joinToString(" · ")
        val set = activity(idOf("offer:${item.id}:set"), ClockActivity.intent(app, item.id, a, item.title, title), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder = offer(item, title, text, text, chatOpener(item))
        builder.addAction(NotificationCompat.Action.Builder(0, if (a.timer != null) "Start timer" else "Set alarm", set).build())
        put(idOf("offer:${item.id}"), builder, item.id, item.kind, item.seq, hush)
    }

    /**
     * A silicon made a widget for the home screen: one tap asks the home screen to add it (which
     * asks the carbon to be sure). Nothing when it is there already, or gone again.
     */
    suspend fun widgetOffer(item: InboxItem, hush: Boolean) {
        val key = item.widget ?: return
        if (!allowed(app)) return
        if (key in SiliconWidgets.placedKeys(app) || seat.phone.state.value.widgets.none { it.key == key }) return
        val who = item.silicon?.label ?: "Your silicon"
        val canPin = AppWidgetManager.getInstance(app).isRequestPinAppWidgetSupported
        val add = activity(idOf("widget:$key:add"), PinActivity.intent(app, key), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val text = if (canPin) "$who made this widget for your home screen." else "$who made this widget for your home screen. Add it from your home screen’s widgets: Beetle, Silicon widget."
        val builder = NotificationCompat.Builder(app, channel(SILICONS))
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setColor(Ui.accent.toArgb()).forWhom()
            .setContentTitle(item.title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(if (canPin) add else chatOpener(item))
            .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setOnlyAlertOnce(true)
        item.silicon?.let { s -> runCatching { builder.setLargeIcon(Pictures.of(app, s)) } }
        if (canPin) builder.addAction(NotificationCompat.Action.Builder(0, "Add to home screen", add).build())
        put(idOf("widget:$key"), builder, item.id, item.kind, item.seq, hush)
    }

    fun cancelWidgetOffer(key: String) = manager.cancel(noticeTag, idOf("widget:$key"))

    // ---------- who may use what ----------

    /**
     * A silicon asks to use parts of the phone ([what]: "Location and Triggers"). A yes opens Beetle,
     * since Android's own questions may follow; Deny or Not now answers from here. Swiped away, the request
     * waits in Beetle. The parts go under the title: beside the silicon's face a title has room for
     * little more than "Scout asks to use".
     */
    suspend fun accessAsk(q: AccessRequest, hush: Boolean) {
        if (!allowed(app)) return
        val who = q.silicon?.label ?: "Your silicon"
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        val open = activity(idOf("access:${q.id}:open"), MainActivity.accessIntent(app, q.id, answer = null), flags)
        fun yes(words: String, answer: String) = NotificationCompat.Action.Builder(0, words, activity(idOf("access:${q.id}:$answer"), MainActivity.accessIntent(app, q.id, answer, q.caps), flags)).build()
        fun no(words: String, answer: String) = NotificationCompat.Action.Builder(0, words, broadcast(idOf("access:${q.id}:$answer"), AccessReceiver.intent(app, q.id, answer), flags)).setShowsUserInterface(false).build()
        // Some parts of a computer can only be allowed at it.
        val there = q.caps.isNotEmpty() && q.caps.all { it in q.onlyThere }
        val buttons = when {
            seat.phone.state.value.choosing -> requestAnswers(q.caps).filter { !it.yes || !there }.map { if (it.yes) yes(it.words, it.id) else no(it.words, it.id) }
            there -> emptyList()
            else -> listOf(yes("Allow", "allow"))
        }
        val builder = NotificationCompat.Builder(app, channel(SILICONS))
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setColor(Ui.accent.toArgb()).forWhom()
            .setContentTitle(who)
            .setContentText(q.says ?: com.teamofsilicons.beetle.phone.asks(who, q.caps, q.why))
            .setStyle(NotificationCompat.BigTextStyle().bigText(q.says ?: com.teamofsilicons.beetle.phone.asks(who, q.caps, q.why)))
            .setContentIntent(open)
            .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setOnlyAlertOnce(true)
            .apply { buttons.forEach(::addAction); if (buttons.size < 3) addAction(no("Not now", "later")) }
        q.silicon?.let { s -> runCatching { builder.setLargeIcon(Pictures.of(app, s)) } }
        put(idOf("access:${q.id}"), builder, q.id, "access", 0, hush)
    }

    fun cancelAccess(id: String) = manager.cancel(noticeTag, idOf("access:$id"))

    /**
     * A silicon wants to do one thing with a part of the phone, and waits for the answer: what and why, and the
     * buttons. A yes needs the phone unlocked, and opens Beetle where Android has to be asked too. Swiped away, it waits in Beetle.
     */
    suspend fun permitAsk(item: InboxItem, hush: Boolean) {
        if (!allowed(app)) return
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        val asksAndroid = lacking(listOfNotNull(item.part), seat.phone.can()).isNotEmpty()
        val builder = NotificationCompat.Builder(app, channel(SILICONS))
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setColor(Ui.accent.toArgb()).forWhom()
            .setContentTitle(item.title.ifBlank { item.silicon?.label ?: "Your silicon" })
            .setContentText(item.text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(item.text))
            .setContentIntent(permitPage(item.id))
            .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setOnlyAlertOnce(true)
        permitAnswers(item.part, item.choice).forEach { a ->
            val key = idOf("permit:${item.id}:${a.id}")
            // Below Android 12 a button that stays here works without the unlock; one that opens Beetle asks for it.
            val opens = a.yes && (asksAndroid || Build.VERSION.SDK_INT < 31)
            val tap = if (opens) activity(key, MainActivity.permitIntent(app, item.id, a), flags)
                else broadcast(key, PermitReceiver.intent(app, item.id, a), flags)
            builder.addAction(NotificationCompat.Action.Builder(0, a.words, tap).setAuthenticationRequired(a.yes).setShowsUserInterface(opens).build())
        }
        item.silicon?.let { s -> runCatching { builder.setLargeIcon(Pictures.of(app, s)) } }
        put(idOf("permit:${item.id}"), builder, item.id, item.kind, item.seq, hush)
    }

    private fun permitPage(id: String): PendingIntent = activity(idOf("permit:$id:open"), MainActivity.permitIntent(app, id, null), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    /** The answer didn't get there: a tap opens Beetle, where it can be given again. */
    fun permitFailed(id: String, why: String) = notAnswered("permit:$id", why, permitPage(id))

    fun cancelPermit(id: String) = manager.cancel(noticeTag, idOf("permit:$id"))

    /**
     * A silicon was allowed parts of the phone whose Android settings are off here ([caps], in
     * words [what]): a tap opens Beetle, which asks Android for them.
     */
    suspend fun setupAsk(item: InboxItem, caps: List<String>, what: String, note: String, hush: Boolean) {
        if (!allowed(app)) return
        // No silicon named: the part was opened to all of them.
        val who = item.silicon?.label ?: "Your silicons"
        val text = "$who can use ${if (caps.size > 1) "them" else "it"} once this phone has ${if (caps.size > 1) "them" else "it"} on"
        val open = activity(idOf("setup:${item.id}"), MainActivity.setupIntent(app, caps), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder = NotificationCompat.Builder(app, channel(SILICONS))
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setColor(Ui.accent.toArgb()).forWhom()
            .setContentTitle("Turn on $what")
            .setContentText(text)
            .setContentIntent(open)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setOnlyAlertOnce(true)
        item.silicon?.let { s -> runCatching { builder.setLargeIcon(Pictures.of(app, s)) } }
        // One per silicon: asked again for more, the newer one takes its place.
        put(idOf("setup:$note"), builder, item.id, item.kind, item.seq, hush)
    }

    /** A silicon wants something done that takes the carbon ([need]): a tap opens Beetle, which goes on from there. */
    suspend fun actionAsk(item: InboxItem, need: com.teamofsilicons.beetle.phone.Need, hush: Boolean) {
        if (!allowed(app)) return
        val open = activity(idOf("action:${item.id}"), MainActivity.chatIntent(app, null).setAction("com.teamofsilicons.beetle.ACTION.${item.id}").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder = NotificationCompat.Builder(app, channel(SILICONS))
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setColor(Ui.accent.toArgb()).forWhom()
            .setContentTitle(item.silicon?.label ?: "Your silicon")
            .setContentText(com.teamofsilicons.beetle.ui.actionWords(item, need))
            .setStyle(NotificationCompat.BigTextStyle().bigText(com.teamofsilicons.beetle.ui.actionWords(item, need)))
            .setContentIntent(open)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setOnlyAlertOnce(true)
        item.silicon?.let { s -> runCatching { builder.setLargeIcon(Pictures.of(app, s)) } }
        put(idOf("action:${item.id}"), builder, item.id, item.kind, item.seq, hush)
    }

    fun cancelAction(id: String) = manager.cancel(noticeTag, idOf("action:$id"))

    /** A silicon wants to run a command on a computer of theirs: exactly what, where, and Allow (with the phone unlocked). */
    suspend fun commandAsk(item: InboxItem, hush: Boolean) {
        val id = item.ask ?: return
        if (!allowed(app)) return
        val open = commandPage(id)
        fun tap(allow: Boolean) = broadcast(idOf("command:$id:$allow"), CommandReceiver.intent(app, id, allow), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder = NotificationCompat.Builder(app, channel(SILICONS))
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setColor(Ui.accent.toArgb()).forWhom()
            .setContentTitle(item.title)
            // On one line, so that what comes after the first is not left out without a sign.
            .setContentText(item.text.replace("\n", " \u23CE "))
            .setStyle(NotificationCompat.BigTextStyle().bigText(item.text))
            .setContentIntent(open)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setOnlyAlertOnce(true)
            // Allow stands only beside all of what will run; else a tap opens Beetle, where it can be read.
            // Below Android 12 a button like this works from the lock screen without the unlock: there a tap opens Beetle too.
            .apply {
                if (Build.VERSION.SDK_INT >= 31 && shownWhole(item.text, app.resources.configuration.fontScale))
                    addAction(NotificationCompat.Action.Builder(0, "Allow", tap(true)).setAuthenticationRequired(true).setShowsUserInterface(false).build())
            }
            .addAction(NotificationCompat.Action.Builder(0, "Don’t", tap(false)).setShowsUserInterface(false).build())
        item.silicon?.let { s -> runCatching { builder.setLargeIcon(Pictures.of(app, s)) } }
        put(idOf("command:$id"), builder, item.id, item.kind, item.seq, hush)
    }

    /** Beetle where the command [id] can be read and answered. */
    private fun commandPage(id: String): PendingIntent = activity(idOf("command:$id"), Intent(app, MainActivity::class.java).setAction("com.teamofsilicons.beetle.COMMAND.$id").putExtra(MainActivity.SCREEN, "devices").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    /** The answer didn't get there: a tap opens Beetle, where it can be given again. */
    fun commandFailed(id: String, why: String) = notAnswered("command:$id", why, commandPage(id))

    private fun notAnswered(key: String, why: String, open: PendingIntent) = post(noticeTag, idOf(key), NotificationCompat.Builder(app, channel(SILICONS))
        .setSmallIcon(R.drawable.ic_stat_beetle).setColor(Ui.accent.toArgb()).forWhom().setContentTitle("That was not answered").setContentText(why).setContentIntent(open).setAutoCancel(true).setTimeoutAfter(60_000).build())

    fun cancelCommand(id: String) = manager.cancel(noticeTag, idOf("command:$id"))

    fun cancelSetup(note: String) = manager.cancel(noticeTag, idOf("setup:$note"))

    /** What the carbon answered shows a moment where the question was, then goes. */
    fun answered(id: String, title: String, line: String) {
        val n = NotificationCompat.Builder(app, channel(SILICONS))
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setColor(Ui.accent.toArgb()).forWhom()
            .setContentTitle(title.ifBlank { "Beetle" })
            .setContentText(line)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setTimeoutAfter(6_000)
            .build()
        post(noticeTag, idOf("offer:$id"), n)
    }

    fun cancelOffer(id: String) = manager.cancel(noticeTag, idOf("offer:$id"))

    private fun chatOpener(item: InboxItem): PendingIntent = activity(
        idOf("offer:${item.id}:open"), MainActivity.chatIntent(app, item.chat), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    /** What every ask looks like: the silicon's face, and a swipe that tells it "not now". */
    private suspend fun offer(item: InboxItem, title: String, text: String, long: String, open: PendingIntent): NotificationCompat.Builder {
        val gone = broadcast(idOf("offer:${item.id}:gone"), AnswerReceiver.dismissed(app, item.id), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder = NotificationCompat.Builder(app, channel(SILICONS))
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setColor(Ui.accent.toArgb()).forWhom()
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(long))
            .setContentIntent(open)
            .setDeleteIntent(gone)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setOnlyAlertOnce(true)
        item.silicon?.let { s -> runCatching { builder.setLargeIcon(Pictures.of(app, s)) } }
        return builder
    }

    private fun post(tag: String, id: Int, n: Notification) {
        if (!allowed(app)) return
        @Suppress("MissingPermission")
        runCatching { manager.notify(tag, id, n) }.onFailure { Log.w("BeetleNotify", "Could not notify", it) }
    }

    companion object {
        /** Whether this app's chats may float at all (for all of them, or those the carbon picked). */
        fun bubblesAllowed(context: Context): Boolean {
            if (Build.VERSION.SDK_INT < 30) return false
            val system = context.getSystemService(NotificationManager::class.java) ?: return false
            if (Build.VERSION.SDK_INT >= 31) return system.areBubblesEnabled() && system.bubblePreference != NotificationManager.BUBBLE_PREFERENCE_NONE
            @Suppress("DEPRECATION")
            return system.areBubblesAllowed()
        }
        const val MESSAGES = "messages"
        const val CALLS = "calls"
        const val ONGOING = "ongoing"
        const val SENT_HERE = "calls_sent_here"
        const val ORGANIZATION = "organization"
        const val SILICONS = "silicons"
        const val WORKING = "working"
        /** The channels every account has of its own. */
        private val ALL = listOf(ORGANIZATION, MESSAGES, WORKING, CALLS, SENT_HERE, SILICONS)
        const val CALL_ID = 7100
        private var sounded = 0L
        /** On a line that only stands in for words still to be read. */
        private const val PLACE = "beetle.place"
        /** On one that went up without a sound because they were somewhere else. */
        private const val HUSHED = "beetle.hushed"
        /** On a chat's: which chat, as what, and its face as the list had it. */
        private const val KEY = "beetle.key"
        private const val TITLE = "beetle.title"
        private const val GROUP = "beetle.group"
        private const val FACE = "beetle.face"
        /** A photo did not come in time: on the line whose sender's it is, its address; on the notification, that there is one. */
        private const val PHOTO = "beetle.photo"
        private const val LACKS = "beetle.lacks"
        /** How long words wait for the photos beside them. */
        private const val SOON = 1_500L
        /** On one from a silicon: what it is of (InboxItem). */
        private const val ITEM = "beetle.item"
        private const val KIND = "beetle.kind"
        private const val SEQ = "beetle.seq"

        fun idOf(key: String): Int = key.hashCode() and 0x7fffffff

        /** Notifications are on for Beetle, and (Android 13+) allowed. */
        fun allowed(context: Context): Boolean {
            if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false
            return Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        }
    }
}
