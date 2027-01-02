package com.teamofsilicons.beetle.push

import android.app.Application
import android.util.Log
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.BuildConfig
import com.teamofsilicons.beetle.accounts.Seat
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.CallOffer
import com.teamofsilicons.beetle.data.Ringing
import com.teamofsilicons.beetle.notify.Arrivals
import com.teamofsilicons.beetle.notify.Sealed
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import com.teamofsilicons.beetle.org.OrgNews

/**
 * Push through Firebase Cloud Messaging, when this build has its (public) client settings
 * (secrets/firebase.properties). Without them Beetle has no push: the feed while it is open, and a
 * look every quarter hour otherwise (notify/SyncWorker).
 */
object Push {
    val enabled: Boolean get() = BuildConfig.FCM_APPLICATION_ID.isNotBlank()

    fun init(app: Application) {
        if (!enabled) return
        try {
            if (FirebaseApp.getApps(app).isEmpty()) {
                val options = FirebaseOptions.Builder()
                    .setProjectId(BuildConfig.FCM_PROJECT_ID)
                    .setApplicationId(BuildConfig.FCM_APPLICATION_ID)
                    .setApiKey(BuildConfig.FCM_API_KEY)
                    .setGcmSenderId(BuildConfig.FCM_SENDER_ID)
                    .build()
                FirebaseApp.initializeApp(app, options)
            }
            FirebaseMessaging.getInstance().isAutoInitEnabled = true
        } catch (e: Exception) {
            Log.w(TAG, "Push could not start", e)
        }
    }

    /** Asks for this install's push token; a new one is sent to Beetle with the phone's registration. */
    fun refresh() {
        if (!enabled) return
        runCatching {
            val fcm = FirebaseMessaging.getInstance()
            // FCM 26 hands the token to PushService.onRegistered; older services still answer getToken.
            fcm.register()
            @Suppress("DEPRECATION")
            fcm.token.addOnSuccessListener { took(it) }
        }.onFailure { Log.w(TAG, "No push token", it) }
    }

    /** A push token for this install, one for all its accounts: Beetle hears of it, for each of them, when it is new. */
    fun took(token: String?) {
        if (token.isNullOrBlank() || token == Beetle.prefs.pushToken) return
        Beetle.prefs.pushToken = token
        Beetle.accounts.each { it.phone.checkIn(force = true) }
    }

    const val TAG = "BeetlePush"
}

/**
 * What Beetle pushes (server/push.js): all data, no notification of Firebase's own, so this app
 * decides what shows. `message` (which chat, and its `words` locked for this phone alone: notify/Sealed.kt) and `read`
 * for chats; `call` and `call.gone` for calls ringing; `call.offer` and `call.offer.gone` for a call
 * they are on, sent to this phone from another of their devices;
 * `phone` when a silicon changed what it asked of this phone, or sent it something (`item`).
 * `org` for what an organization wants of them or has answered, its `words` locked the same way; `account.gone` when an account
 * ended, or its organization lets Beetle in no more.
 * `quiet` on a `message`, a `phone` or an `org`: they are somewhere else, or have quiet hours, so it goes up without a sound.
 */
class PushService : FirebaseMessagingService() {
    override fun onRegistered(token: String) = Push.took(token)

    @Deprecated("FCM 26 calls onRegistered; kept for the services that still call this")
    override fun onNewToken(token: String) = Push.took(token)

    override fun onMessageReceived(message: RemoteMessage) {
        val d = message.data
        // Each push names the account it is for. One this phone doesn't know by that id is asked about first (this is Firebase's
        // own thread, which may wait); one that is really not here any more is dropped.
        val seat: Seat = (if (d["for"] == null) Beetle.accounts.now.value else runBlocking { Beetle.accounts.whose(d["for"]) })?.takeIf { it.signedIn } ?: return
        if (d["type"] == "account.gone") return runBlocking(Dispatchers.Main) { Beetle.accounts.ended(seat, d["why"] ?: "ended") }
        // Its organization let Beetle in no more, as far as this phone knew. Beetle says how it is now.
        if (!seat.open) { runBlocking(seat.bound) { withTimeoutOrNull(8_000) { seat.repo.readMe() } }; if (!seat.open) return }
        // They are using another device: this phone shows it, without a sound (server/attention.js).
        val hush = d["quiet"] == "true"
        // Runs on Firebase's own thread, with up to twenty seconds to do its work: the next push waits for it.
        runBlocking(seat.bound) {
            withTimeoutOrNull(if (d["type"] == "message") 14_000 else 9_000) {
                when (d["type"]) {
                    "message" -> {
                        val key = d["key"] ?: return@withTimeoutOrNull
                        val words = d["words"]
                        val said = words?.let { Sealed.open(it, Beetle.store.wordsKey(), Beetle.store.current?.accountId.orEmpty(), key, d["at"]) }
                        // Locked with a key this phone has no more (its storage was cleared, say): Beetle is told the one it has.
                        if (words != null && said == null) Beetle.phone.checkIn(force = true)
                        Arrivals.arrived(key, d["at"]?.toLongOrNull(), hush, said)
                    }
                    "org" -> {
                        val what = d["what"].orEmpty()
                        val said = Sealed.news(d["words"], Beetle.store.wordsKey(), Beetle.store.current?.accountId.orEmpty(), what, d["at"])
                        if (d["words"] != null && said == null) Beetle.phone.checkIn(force = true)
                        Beetle.notifier.org(what, said ?: OrgNews.of(what, seat.place), d["open"], d["at"]?.toLongOrNull() ?: System.currentTimeMillis(), hush)
                    }
                    "read" -> Beetle.notifier.clearChat(d["key"])
                    "call" -> d["ringing"]?.let { runCatching { BeetleJson.decodeFromString(Ringing.serializer(), it) }.getOrNull() }?.let { r ->
                        withContext(Dispatchers.Main) { Beetle.calls.ringIn(r) }
                    }
                    "call.gone" -> d["ringid"]?.let { id -> withContext(Dispatchers.Main) { Beetle.calls.gone(id) } }
                    "call.offer" -> d["offer"]?.let { runCatching { BeetleJson.decodeFromString(CallOffer.serializer(), it) }.getOrNull() }?.let { o ->
                        withContext(Dispatchers.Main) { Beetle.calls.offerIn(o) }
                    }
                    "call.offer.gone" -> d["ringid"]?.let { id -> withContext(Dispatchers.Main) { Beetle.calls.offerGone(id, d["reason"]) } }
                    // It goes on when this push's own time is up: a location can take longer, and what came after it is still to be shown.
                    "phone" -> Beetle.scope.launch { Beetle.phone.pushed(d["item"], hush) }.join()
                }
            }
        }
    }
}
