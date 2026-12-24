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
import android.util.Log
import androidx.compose.ui.graphics.toArgb
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import androidx.core.app.RemoteInput
import androidx.core.content.ContextCompat
import androidx.core.graphics.drawable.IconCompat
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.conv.BubbleActivity
import com.teamofsilicons.beetle.conv.Shortcuts
import com.teamofsilicons.beetle.MainActivity
import com.teamofsilicons.beetle.R
import com.teamofsilicons.beetle.call.CallActionReceiver
import com.teamofsilicons.beetle.call.CallActivity
import com.teamofsilicons.beetle.call.CallUi
import com.teamofsilicons.beetle.call.Calls
import com.teamofsilicons.beetle.call.Phase
import com.teamofsilicons.beetle.data.AccessRequest
import com.teamofsilicons.beetle.data.InboxItem
import com.teamofsilicons.beetle.data.Ringing
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.phone.AccessReceiver
import com.teamofsilicons.beetle.phone.AnswerReceiver
import com.teamofsilicons.beetle.phone.ClockActivity
import com.teamofsilicons.beetle.phone.PhotoActivity
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.widget.PinActivity
import com.teamofsilicons.beetle.widget.SiliconWidgets
import kotlinx.coroutines.launch

/**
 * Everything Beetle says outside the app: messages (with a reply right from the notification),
 * calls ringing and on, and what silicons send through the phone tools.
 */
class Notifier(private val app: Application) {
    private val manager get() = NotificationManagerCompat.from(app)

    fun channels() {
        val system = app.getSystemService(NotificationManager::class.java)
        val ring = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
        system.createNotificationChannelGroup(NotificationChannelGroup("chats", "Chats"))
        system.createNotificationChannels(
            listOf(
                NotificationChannel(MESSAGES, "Messages", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "When silicons or carbons message you"
                    group = "chats"
                    setShowBadge(true)
                    if (Build.VERSION.SDK_INT >= 29) setAllowBubbles(true)
                },
                NotificationChannel(WORKING, "Silicons at work", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "A silicon working on what you asked, until it answers"
                    group = "chats"
                    setShowBadge(false)
                },
                NotificationChannel(CALLS, "Calls", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "Rings when someone calls you in Beetle"
                    setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), ring)
                    enableVibration(true)
                    vibrationPattern = longArrayOf(0, 700, 400, 700, 1400)
                    lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                },
                NotificationChannel(ONGOING, "Call on now", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "The call you are on"
                    setSound(null, null)
                    lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                },
                NotificationChannel(SILICONS, "From your silicons", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "Reminders and notices your silicons send to this phone"
                },
            ),
        )
    }

    // ---------- messages ----------

    /**
     * A message in [key]'s chat. Nothing shows for the chat on screen. [face] is the chat as the list
     * draws it ([com.teamofsilicons.beetle.data.RailItem.who]) and [from] who wrote it
     * ([com.teamofsilicons.beetle.data.RailItem.senderOf]), so every face here is the list's.
     */
    suspend fun message(key: String, title: String, group: Boolean, face: Who, from: Who, text: String, at: Long) {
        if (!allowed(app)) return
        if (Beetle.foreground && Beetle.repo.focusedKey == key) return
        val id = idOf(key)
        val me = Person.Builder().setName("You").setKey("me").build()
        val before = manager.activeNotifications.firstOrNull { it.id == id && it.tag == TAG_CHAT }?.notification
        val style = before?.let { NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(it) }
            ?: NotificationCompat.MessagingStyle(me)
        val line = text.ifBlank { "Sent something" }
        // Told twice of one message (two pushes that each found it newest): it shows once.
        if (style.messages.any { it.timestamp == at && it.text?.toString() == line }) return
        style.setConversationTitle(if (group) title else null)
        style.setGroupConversation(group)
        // A line of a group that names nobody is the group's own.
        val person = Person.Builder().setName(from.label).setKey(from.id.ifBlank { key }).setBot(from.isSilicon)
            .setIcon(runCatching { Pictures.icon(app, from, group && from.id == face.id) }.getOrNull()).build()
        style.addMessage(line, at, person)
        while (style.messages.size > 8) style.messages.removeAt(0)
        // A conversation in Android's sense: its shortcut first, so the notification can name it.
        Shortcuts.ensure(app, key, title, face, group)
        val icon = runCatching { Pictures.adaptive(app, face, group) }.getOrNull()
        post(TAG_CHAT, id, chat(key, title, group, style, text, icon))
    }

    /** The carbon replied from the notification: it shows there, sent or not. */
    enum class Sent { Sent, Waiting, Failed }

    fun replied(key: String, title: String, group: Boolean, text: String, sent: Sent) {
        val id = idOf(key)
        val before = manager.activeNotifications.firstOrNull { it.id == id && it.tag == TAG_CHAT }?.notification
        val me = Person.Builder().setName("You").setKey("me").build()
        val style = before?.let { NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(it) } ?: NotificationCompat.MessagingStyle(me)
        val line = when (sent) { Sent.Sent -> text; Sent.Waiting -> "$text (sends when you’re online)"; Sent.Failed -> "$text (not sent)" }
        style.addMessage(line, System.currentTimeMillis(), null as Person?)
        while (style.messages.size > 8) style.messages.removeAt(0)
        val icon = before?.let { NotificationCompat.getBubbleMetadata(it)?.icon }
        post(TAG_CHAT, id, chat(key, title, group, style, text, icon, quiet = true))
    }

    /**
     * The chat floats over other apps, as a bubble, opened at once: the carbon asked for it in the
     * app ([canBubble] says whether Android lets it).
     */
    suspend fun bubbleNow(key: String, title: String, group: Boolean, who: Who, lastText: String?) {
        Shortcuts.ensure(app, key, title, who, group)
        val icon = runCatching { Pictures.adaptive(app, who, group) }.getOrNull() ?: return
        val id = idOf(key)
        val before = manager.activeNotifications.firstOrNull { it.id == id && it.tag == TAG_CHAT }?.notification
        val me = Person.Builder().setName("You").setKey("me").build()
        val style = before?.let { NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(it) } ?: NotificationCompat.MessagingStyle(me).also { s ->
            s.setConversationTitle(if (group) title else null)
            s.setGroupConversation(group)
            val person = Person.Builder().setName(who.label).setKey(who.id.ifBlank { key }).setBot(who.isSilicon).setIcon(runCatching { Pictures.icon(app, who, group) }.getOrNull()).build()
            s.addMessage(lastText?.takeIf { it.isNotBlank() } ?: title, System.currentTimeMillis(), person)
        }
        post(TAG_CHAT, id, chat(key, title, group, style, lastText.orEmpty(), icon, quiet = true, expand = true))
    }

    private fun chat(
        key: String, title: String, group: Boolean, style: NotificationCompat.MessagingStyle, text: String,
        icon: IconCompat?, quiet: Boolean = false, expand: Boolean = false,
    ): Notification {
        val id = idOf(key)
        val open = PendingIntent.getActivity(app, id, MainActivity.chatIntent(app, key), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val reply = RemoteInput.Builder(ReplyReceiver.REPLY).setLabel("Reply").build()
        val replyIntent = PendingIntent.getBroadcast(
            app, id, ReplyReceiver.intent(app, key, title, group),
            PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val action = NotificationCompat.Action.Builder(R.drawable.ic_stat_beetle, "Reply", replyIntent)
            .addRemoteInput(reply).setAllowGeneratedReplies(true)
            .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY).setShowsUserInterface(false).build()
        // Read without opening (and on a car's screen or a watch, which need it to be named so).
        val readIntent = PendingIntent.getBroadcast(app, id, ReadReceiver.intent(app, key), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val read = NotificationCompat.Action.Builder(R.drawable.ic_stat_beetle, "Mark as read", readIntent)
            .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_MARK_AS_READ).setShowsUserInterface(false).build()
        val builder = NotificationCompat.Builder(app, MESSAGES)
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setColor(Ui.accent.toArgb())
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
        if (icon != null && Build.VERSION.SDK_INT >= 30) {
            // Android 12 and later want a bubble's intent mutable (it fills in the bubble's size).
            val float = PendingIntent.getActivity(app, id, BubbleActivity.intent(app, key), PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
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
                NotificationManager.BUBBLE_PREFERENCE_SELECTED -> system.getNotificationChannel(MESSAGES, Shortcuts.idOf(key))?.canBubble() == true
                else -> false
            }
        }
        @Suppress("DEPRECATION")
        return system.areBubblesAllowed() || system.getNotificationChannel(MESSAGES, Shortcuts.idOf(key))?.canBubble() == true
    }

    /**
     * [key]'s chat was read: its notification goes. One that floats as a bubble stays a bubble, only
     * out of the shade and without its dot (cancelling it would pop the bubble).
     */
    fun clearChat(key: String?) {
        if (key == null) return
        val id = idOf(key)
        val live = runCatching { manager.activeNotifications.firstOrNull { it.id == id && it.tag == TAG_CHAT } }.getOrNull()
        if (live != null && Build.VERSION.SDK_INT >= 30 && live.notification.flags and Notification.FLAG_BUBBLE != 0) {
            tuck(id, live.notification)
            return
        }
        manager.cancel(TAG_CHAT, id)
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
        runCatching { post(TAG_CHAT, id, Notification.Builder.recoverBuilder(app, n).setBubbleMetadata(quiet).setOnlyAlertOnce(true).build()) }
    }

    fun clearAll() = manager.cancelAll()

    // ---------- calls ----------

    fun incomingCall(r: Ringing) {
        if (!allowed(app)) return
        Beetle.scope.launch {
            val screen = PendingIntent.getActivity(app, idOf("ring:" + r.ringid), CallActivity.incoming(app, r).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val answer = PendingIntent.getActivity(app, idOf("answer:" + r.ringid), CallActivity.answer(app, r).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val decline = PendingIntent.getBroadcast(app, idOf("decline:" + r.ringid), CallActionReceiver.intent(app, CallActionReceiver.DECLINE, r.ringid, r.invitation), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            // A call names its caller without the seed of its creature: the list of chats has it.
            val person = Person.Builder().setName(r.from.label).setImportant(true).setBot(r.from.isSilicon)
                .setIcon(runCatching { Pictures.icon(app, Beetle.repo.known(r.from)) }.getOrNull()).build()
            val words = when {
                !r.group -> if (r.from.isSilicon) "Silicon calling" else "Calling"
                r.others.isNotEmpty() -> "Group call with ${Calls.namesOf(r.others.map { it.label })}"
                else -> "Group call"
            }
            val left = r.expiresInMs?.takeIf { it > 0 }?.coerceAtMost(120_000) ?: 60_000
            val builder = NotificationCompat.Builder(app, CALLS)
                .setSmallIcon(R.drawable.ic_stat_beetle)
                .setColor(Ui.accent.toArgb())
                .setContentTitle(r.from.label)
                .setContentText(words)
                .setFullScreenIntent(screen, true)
                .setContentIntent(screen)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOngoing(true)
                .setTimeoutAfter(left + 3_000)
            val styled = runCatching { builder.setStyle(NotificationCompat.CallStyle.forIncomingCall(person, decline, answer)).build() }.getOrNull()
                ?: builder.setStyle(null).addAction(0, "Decline", decline).addAction(0, "Answer", answer).build()
            // Rings until it is answered, declined or stops ringing (the channel's sound is the ringtone).
            styled.flags = styled.flags or Notification.FLAG_INSISTENT
            post(TAG_CALL, idOf(r.ringid), styled)
        }
    }

    fun cancelCall(ringid: String) = manager.cancel(TAG_CALL, idOf(ringid))

    fun ongoingCall(ui: CallUi): Notification {
        val screen = PendingIntent.getActivity(app, 7101, CallActivity.show(app).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val hang = PendingIntent.getBroadcast(app, 7102, CallActionReceiver.intent(app, CallActionReceiver.HANG_UP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val person = Person.Builder().setName(ui.title.ifBlank { ui.who.label }).setImportant(true).build()
        val status = when {
            ui.over -> ui.words
            ui.phase == Phase.On && ui.muted -> "On the call · muted"
            else -> ui.words
        }
        val on = ui.phase == Phase.On && ui.answeredAt != null && ui.joined
        val builder = NotificationCompat.Builder(app, ONGOING)
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setColor(Ui.accent.toArgb())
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
    suspend fun notice(id: String, silicon: Who?, title: String, text: String, link: String?, chatKey: String?) {
        if (!allowed(app)) return
        val target = when {
            link != null && Uri.parse(link).scheme in setOf("http", "https") -> Intent(Intent.ACTION_VIEW, Uri.parse(link))
            chatKey != null -> MainActivity.chatIntent(app, chatKey)
            else -> MainActivity.chatIntent(app, null)
        }.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val open = PendingIntent.getActivity(app, idOf("notice:$id"), target, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder = NotificationCompat.Builder(app, SILICONS)
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setColor(Ui.accent.toArgb())
            .setContentTitle(title.ifBlank { silicon?.label ?: "Beetle" })
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(open)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
        if (silicon != null) {
            builder.setSubText(silicon.label)
            runCatching { builder.setLargeIcon(Pictures.of(app, silicon)) }
        }
        post(TAG_NOTICE, idOf(id), builder.build())
    }

    // ---------- what silicons ask, answered right here ----------

    /** A question from a silicon: its answers as buttons, and with two or fewer, a box to type another. */
    suspend fun question(item: InboxItem) {
        if (!allowed(app)) return
        val title = "${item.silicon?.label ?: "Your silicon"} asks"
        val builder = offer(item, title, item.title, listOfNotNull(item.title, item.text.takeIf { it.isNotBlank() }).joinToString("\n"), chatOpener(item))
        val choices = item.options.ifEmpty { listOf("Yes", "No") }.take(3)
        choices.forEachIndexed { i, choice ->
            val tap = PendingIntent.getBroadcast(app, idOf("offer:${item.id}:$i"), AnswerReceiver.answer(app, item.id, title, choice), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            builder.addAction(NotificationCompat.Action.Builder(0, choice, tap).setShowsUserInterface(false).build())
        }
        if (choices.size <= 2) {
            val words = RemoteInput.Builder(AnswerReceiver.TYPED).setLabel("Your answer").build()
            val typed = PendingIntent.getBroadcast(app, idOf("offer:${item.id}:typed"), AnswerReceiver.answer(app, item.id, title, null), PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            builder.addAction(
                NotificationCompat.Action.Builder(0, "Reply", typed).addRemoteInput(words).setAllowGeneratedReplies(false)
                    .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY).setShowsUserInterface(false).build(),
            )
        }
        post(TAG_NOTICE, idOf("offer:${item.id}"), builder.build())
    }

    /** A silicon asks for a photo: one tap opens the camera, and the photo waits in its chat to be sent. */
    suspend fun photoAsk(item: InboxItem) {
        if (!allowed(app)) return
        val take = PendingIntent.getActivity(app, idOf("offer:${item.id}:take"), PhotoActivity.intent(app, item.id, item.chat), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val what = item.title.replaceFirstChar { it.uppercase() }
        val builder = offer(item, "${item.silicon?.label ?: "Your silicon"} asks for a photo", what, what, take)
        builder.addAction(NotificationCompat.Action.Builder(0, "Take photo", take).build())
        post(TAG_NOTICE, idOf("offer:${item.id}"), builder.build())
    }

    /** An alarm or a timer a silicon offers: one tap sets it on the phone's own clock. */
    suspend fun clockOffer(item: InboxItem) {
        val a = item.alarm ?: return
        if (!allowed(app)) return
        val title = ClockActivity.words(app, a)
        // The face says who offers it; the words say when it repeats and what it is for.
        val text = listOfNotNull(ClockActivity.days(a), item.title.ifBlank { "From ${item.silicon?.label ?: "your silicon"}" }).joinToString(" · ")
        val set = PendingIntent.getActivity(app, idOf("offer:${item.id}:set"), ClockActivity.intent(app, item.id, a, item.title, title), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder = offer(item, title, text, text, chatOpener(item))
        builder.addAction(NotificationCompat.Action.Builder(0, if (a.timer != null) "Start timer" else "Set alarm", set).build())
        post(TAG_NOTICE, idOf("offer:${item.id}"), builder.build())
    }

    /**
     * A silicon made a widget for the home screen: one tap asks the home screen to add it (which
     * asks the carbon to be sure). Nothing when it is there already, or gone again.
     */
    suspend fun widgetOffer(item: InboxItem) {
        val key = item.widget ?: return
        if (!allowed(app)) return
        if (key in SiliconWidgets.placedKeys(app) || Beetle.phone.state.value.widgets.none { it.key == key }) return
        val who = item.silicon?.label ?: "Your silicon"
        val canPin = AppWidgetManager.getInstance(app).isRequestPinAppWidgetSupported
        val add = PendingIntent.getActivity(app, idOf("widget:$key:add"), PinActivity.intent(app, key), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val text = if (canPin) "$who made this widget for your home screen." else "$who made this widget for your home screen. Add it from your home screen’s widgets: Beetle, Silicon widget."
        val builder = NotificationCompat.Builder(app, SILICONS)
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setColor(Ui.accent.toArgb())
            .setContentTitle(item.title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(if (canPin) add else chatOpener(item))
            .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setOnlyAlertOnce(true)
        item.silicon?.let { s -> runCatching { builder.setLargeIcon(Pictures.of(app, s)) } }
        if (canPin) builder.addAction(NotificationCompat.Action.Builder(0, "Add to home screen", add).build())
        post(TAG_NOTICE, idOf("widget:$key"), builder.build())
    }

    fun cancelWidgetOffer(key: String) = manager.cancel(TAG_NOTICE, idOf("widget:$key"))

    // ---------- who may use what ----------

    /**
     * A silicon asks to use parts of the phone ([what]: "Location and Triggers"). Allow opens Beetle,
     * since Android's own questions may follow; Not now answers from here. Swiped away, the request
     * waits in Beetle. The parts go under the title: beside the silicon's face a title has room for
     * little more than "Scout asks to use".
     */
    suspend fun accessAsk(q: AccessRequest, what: String) {
        if (!allowed(app)) return
        val who = q.silicon?.label ?: "Your silicon"
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        val open = PendingIntent.getActivity(app, idOf("access:${q.id}:open"), MainActivity.accessIntent(app, q.id, allow = false), flags)
        val allow = PendingIntent.getActivity(app, idOf("access:${q.id}:allow"), MainActivity.accessIntent(app, q.id, allow = true), flags)
        val later = PendingIntent.getBroadcast(app, idOf("access:${q.id}:later"), AccessReceiver.later(app, q.id), flags)
        val builder = NotificationCompat.Builder(app, SILICONS)
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setColor(Ui.accent.toArgb())
            .setContentTitle("$who asks to use")
            .setContentText(listOf(what, q.why.trim()).filter { it.isNotEmpty() }.joinToString(": "))
            .setStyle(NotificationCompat.BigTextStyle().bigText(listOf(what, q.why.trim()).filter { it.isNotEmpty() }.joinToString("\n")))
            .setContentIntent(open)
            .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setOnlyAlertOnce(true)
            .addAction(NotificationCompat.Action.Builder(0, "Allow", allow).build())
            .addAction(NotificationCompat.Action.Builder(0, "Not now", later).setShowsUserInterface(false).build())
        q.silicon?.let { s -> runCatching { builder.setLargeIcon(Pictures.of(app, s)) } }
        post(TAG_NOTICE, idOf("access:${q.id}"), builder.build())
    }

    fun cancelAccess(id: String) = manager.cancel(TAG_NOTICE, idOf("access:$id"))

    /**
     * A silicon was allowed parts of the phone whose Android settings are off here ([caps], in
     * words [what]): a tap opens Beetle, which asks Android for them.
     */
    suspend fun setupAsk(item: InboxItem, caps: List<String>, what: String, note: String) {
        if (!allowed(app)) return
        // No silicon named: the part was opened to all of them.
        val who = item.silicon?.label ?: "Your silicons"
        val text = "$who can use ${if (caps.size > 1) "them" else "it"} once this phone has ${if (caps.size > 1) "them" else "it"} on"
        val open = PendingIntent.getActivity(app, idOf("setup:${item.id}"), MainActivity.setupIntent(app, caps), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder = NotificationCompat.Builder(app, SILICONS)
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setColor(Ui.accent.toArgb())
            .setContentTitle("Turn on $what")
            .setContentText(text)
            .setContentIntent(open)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setOnlyAlertOnce(true)
        item.silicon?.let { s -> runCatching { builder.setLargeIcon(Pictures.of(app, s)) } }
        // One per silicon: asked again for more, the newer one takes its place.
        post(TAG_NOTICE, idOf("setup:$note"), builder.build())
    }

    fun cancelSetup(note: String) = manager.cancel(TAG_NOTICE, idOf("setup:$note"))

    /** What the carbon answered shows a moment where the question was, then goes. */
    fun answered(id: String, title: String, line: String) {
        val n = NotificationCompat.Builder(app, SILICONS)
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setColor(Ui.accent.toArgb())
            .setContentTitle(title.ifBlank { "Beetle" })
            .setContentText(line)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setTimeoutAfter(6_000)
            .build()
        post(TAG_NOTICE, idOf("offer:$id"), n)
    }

    fun cancelOffer(id: String) = manager.cancel(TAG_NOTICE, idOf("offer:$id"))

    private fun chatOpener(item: InboxItem): PendingIntent = PendingIntent.getActivity(
        app, idOf("offer:${item.id}:open"), MainActivity.chatIntent(app, item.chat), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    /** What every ask looks like: the silicon's face, and a swipe that tells it "not now". */
    private suspend fun offer(item: InboxItem, title: String, text: String, long: String, open: PendingIntent): NotificationCompat.Builder {
        val gone = PendingIntent.getBroadcast(app, idOf("offer:${item.id}:gone"), AnswerReceiver.dismissed(app, item.id), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder = NotificationCompat.Builder(app, SILICONS)
            .setSmallIcon(R.drawable.ic_stat_beetle)
            .setColor(Ui.accent.toArgb())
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
        const val SILICONS = "silicons"
        const val WORKING = "working"
        const val CALL_ID = 7100
        private const val TAG_CHAT = "chat"
        private const val TAG_CALL = "call"
        private const val TAG_NOTICE = "notice"

        fun idOf(key: String): Int = key.hashCode() and 0x7fffffff

        /** Notifications are on for Beetle, and (Android 13+) allowed. */
        fun allowed(context: Context): Boolean {
            if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false
            return Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        }
    }
}
