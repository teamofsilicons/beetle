package com.teamofsilicons.beetle.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.util.Log
import androidx.core.content.edit
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import com.teamofsilicons.beetle.notify.Sealed
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

val BeetleJson = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    coerceInputValues = true
    isLenient = true
    encodeDefaults = true
}

/** The sign-in: Beetle's session id for this phone, bound to the Beetle it came from. */
@Serializable
data class SignIn(val base: String, val sid: String, val accountId: String = "") {
    // Activity ViewModels outlive a logout. Give each sign-in its own keys without exposing the session id. An id that changes is still the same sign-in.
    @kotlinx.serialization.Transient val viewScope: String = UUID.nameUUIDFromBytes("$base $sid".toByteArray()).toString()
    fun chatKey(key: String) = "$viewScope|$key"
}

/** A sign-in on this phone: where its account keeps its things ([slot], accounts/Seat.kt), and what Beetle seals the words of its pushes with. */
@Serializable
data class SignedIn(val slot: String, val signIn: SignIn, val words: String? = null, /** Ids it had before: a handle in an organization can change. */ val was: List<String> = emptyList())

/** An account that ended somewhere else: it stays in the list, to sign in with again, until they put it away. */
@Serializable
data class Ended(val who: Who, val place: String? = null, val why: String = "ended")

/** The accounts on this phone in the order they came, and their slots as they were [used], the last one first: that one is shown. */
@Serializable
data class SignIns(val list: List<SignedIn> = emptyList(), val used: List<String> = emptyList(), val ended: List<Ended> = emptyList()) {
    /** The one shown, or the one to show when it is gone. */
    val at: SignedIn? get() = used.firstNotNullOfOrNull { slot -> list.firstOrNull { it.slot == slot } } ?: list.firstOrNull()
}

/**
 * The sign-ins on this phone, sealed with a non-exportable AES-GCM key in the Android Keystore. The
 * ciphertext lives in private preferences, and nothing is ever backed up (see the manifest). Up to 1.15
 * there was one: it is the first of the list, with everything it had.
 */
class Sessions(context: Context, private val seal: Seal = KeystoreSeal()) {
    /** Seals a text and opens it again: the Keystore's, and a plain one in tests. */
    interface Seal {
        /** What it makes of [text]: the start value, and the sealed text. */
        fun close(text: String): Pair<String, String>
        fun open(iv: String, sealed: String): String
    }

    private val prefs = context.getSharedPreferences("beetle-session", Context.MODE_PRIVATE)
    private val _all = MutableStateFlow(load())
    val all: StateFlow<SignIns> = _all.asStateFlow()
    val now: SignIns get() = _all.value

    /** False when it could not be kept: nothing changed then. */
    @Synchronized
    fun change(with: (SignIns) -> SignIns): Boolean {
        val next = with(_all.value)
        if (next == _all.value) return true
        if (next.list.isEmpty() && next.ended.isEmpty()) prefs.edit(commit = true) { clear() }
        else {
            val (iv, sealed) = try { seal.close(BeetleJson.encodeToString(SignIns.serializer(), next)) } catch (e: Exception) { Log.w(TAG, "The sign-ins could not be kept", e); return false }
            prefs.edit(commit = true) {
                OLD.forEach { remove(it) }
                putString("list_iv", iv)
                putString("list", sealed)
            }
        }
        _all.value = next
        return true
    }

    fun of(slot: String): SignedIn? = now.list.firstOrNull { it.slot == slot }

    fun change(slot: String, with: (SignedIn) -> SignedIn?): Boolean = change { all -> all.copy(list = all.list.mapNotNull { if (it.slot == slot) with(it) else it }) }

    private fun opened(iv: String, name: String): String? {
        return seal.open(prefs.getString(iv, null) ?: return null, prefs.getString(name, null) ?: return null)
    }

    private fun load(): SignIns = try {
        opened("list_iv", "list")?.let { BeetleJson.decodeFromString(SignIns.serializer(), it) } ?: old()
    } catch (e: Exception) {
        // A lost Keystore key (after a restore, say) leaves a blob nobody can read: start over.
        Log.w(TAG, "The stored sign-ins could not be opened", e)
        prefs.edit(commit = true) { clear() }
        SignIns()
    }

    /** The one sign-in from before there were several. It stays as it is on the phone until something changes. */
    private fun old(): SignIns {
        val one = BeetleJson.decodeFromString(SignIn.serializer(), opened("iv", "session") ?: return SignIns())
        val words = if (one.accountId.isNotBlank() && prefs.getString("words_for", null) == one.accountId) runCatching { opened("words_iv", "words") }.getOrNull() else null
        return SignIns(list = listOf(SignedIn(slot = "", signIn = one, words = words)))
    }

    private companion object {
        const val TAG = "BeetleSession"
        val OLD = listOf("iv", "session", "words_for", "words_iv", "words")
    }
}

/** What the Android Keystore seals: the key never leaves it. */
class KeystoreSeal : Sessions.Seal {
    override fun close(text: String): Pair<String, String> {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val sealed = cipher.doFinal(text.toByteArray())
        return Base64.encodeToString(cipher.iv, Base64.NO_WRAP) to Base64.encodeToString(sealed, Base64.NO_WRAP)
    }

    override fun open(iv: String, sealed: String): String {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)))
        return String(cipher.doFinal(Base64.decode(sealed, Base64.NO_WRAP)))
    }

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return gen.generateKey()
    }

    private companion object {
        const val ALIAS = "beetle-session"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
    }
}

/** The sign-in of one of the accounts on this phone; none once it was signed out. */
class SessionStore(private val all: Sessions, private val slot: String) {
    private val _signIn = MutableStateFlow(all.of(slot)?.signIn)
    val signIn: StateFlow<SignIn?> = _signIn.asStateFlow()
    val current: SignIn? get() = _signIn.value

    /** The others on this phone, for what is about the phone and not one account: a push token, the feed, the list of accounts. */
    val beside: List<String> get() = all.now.list.filter { it.slot != slot }.map { it.signIn.sid }.take(9)

    /** The same account signed in once more, or under another id. */
    fun save(value: SignIn) {
        val before = current
        all.change(slot) { it.copy(signIn = value, was = if (before != null && before.accountId != value.accountId) (listOf(before.accountId) + it.was).distinct().take(5) else it.was) }
        _signIn.value = value
    }

    fun clear() {
        all.change(slot) { null }
        _signIn.value = null
    }

    /**
     * What Beetle seals the words of this carbon's pushes with (notify/Sealed.kt), kept as the sign-in is. Made when
     * there is none for them yet; it goes with the sign-in.
     */
    @Synchronized
    fun wordsKey(): String? {
        if (current?.accountId.isNullOrBlank()) return null
        all.of(slot)?.words?.let { return it }
        val made = Sealed.key()
        return made.takeIf { all.change(slot) { it.copy(words = made) } }
    }
}

/** What was agreed to on this phone before a call (call/CallNotice.kt). */
interface Agreements {
    /** The notice from before silicons saw video. Its yes stays as it is, and nothing gives it any more. */
    val recordingConsent: Boolean
    /** The number of the notice [account] agreed to, 0 for none. */
    fun callNotice(account: String): Int
    fun agreed(account: String, notice: Int)
}

/**
 * Small things the app remembers on this phone. Nothing here is secret. [p] is the phone's, one for all accounts;
 * [own] is the account's that has [slot] (the first one's are beside the phone's, where they always were).
 */
class Prefs(context: Context, slot: String = "") : Agreements {
    private val p = context.getSharedPreferences("beetle", Context.MODE_PRIVATE)
    private val own = if (slot.isEmpty()) p else context.getSharedPreferences("beetle-$slot", Context.MODE_PRIVATE)

    /** This install's own id, sent with the phone's registration: one per install, never reused. */
    val deviceId: String
        get() = p.getString("device_id", null) ?: UUID.randomUUID().toString().also { p.edit { putString("device_id", it) } }

    var notifyAsked: Boolean
        get() = p.getBoolean("notify_asked", false)
        set(v) = p.edit { putBoolean("notify_asked", v) }

    /** Beetle's own word about the birth date step, for this phone and every account on it. */
    var ageKept: String?
        get() = p.getString("age_kept", null)
        set(v) = p.edit { putString("age_kept", v) }

    /** The build of Beetle whose banner was put away. */
    var updateAway: Long
        get() = p.getLong("update_away", 0)
        set(v) = p.edit { putLong("update_away", v) }

    /** The carbon talked to a silicon and it answered: the moment to offer notifications. */
    var talkedToSilicon: Boolean
        get() = own.getBoolean("talked_to_silicon", false)
        set(v) = own.edit { putBoolean("talked_to_silicon", v) }

    override val recordingConsent: Boolean get() = p.getBoolean("recording_consent", false)

    // Kept through a sign-out: it is theirs, and another account is asked itself.
    override fun callNotice(account: String): Int = p.getInt("call_notice:$account", 0)
    override fun agreed(account: String, notice: Int) = p.edit(commit = true) { putInt("call_notice:$account", notice) }

    /** An organization they are making with this account (org/MakeOrg.kt), until it is open: never made twice. */
    var orgMaking: String?
        get() = own.getString("org_making", null)
        set(v) = own.edit(commit = true) { putString("org_making", v) }

    /** In an organization: "You're in Acme" was said on this phone. */
    var orgGreeted: Boolean
        get() = own.getBoolean("org_greeted", false)
        set(v) = own.edit { putBoolean("org_greeted", v) }

    /** Alarms to the minute were offered while setting up what a silicon was allowed: once is enough. */
    var exactOffered: Boolean
        get() = p.getBoolean("exact_offered", false)
        set(v) = p.edit { putBoolean("exact_offered", v) }

    var pushToken: String?
        get() = p.getString("push_token", null)
        set(v) = p.edit { putString("push_token", v) }

    var phoneState: String?
        get() = own.getString("phone_state", null)
        set(v) = own.edit { putString("phone_state", v) }

    /** What this phone is asked to turn on (phone/Access.kt PhoneOwed), until the carbon answers. */
    var phoneOwed: String?
        get() = own.getString("phone_owed", null)
        set(v) = own.edit { putString("phone_owed", v) }

    var inboxSeq: Long
        get() = own.getLong("inbox_seq", 0)
        set(v) = own.edit { putLong("inbox_seq", v) }

    /** This Beetle's name to the carbon's other ones, for a call that moves between them (server/oncall.js). */
    val callClient: String get() = "android-$deviceId"

    /** Calls ring in Beetle on this phone: what the carbon chose here; null as long as they chose nothing (call/Rings.kt). */
    var ringHere: Boolean?
        get() = if (p.contains("ring_here")) p.getBoolean("ring_here", true) else null
        set(v) = p.edit { if (v == null) remove("ring_here") else putBoolean("ring_here", v) }

    /** Unread counts per chat at the last background check, to tell what is new (no push). */
    var lastUnread: String?
        get() = own.getString("last_unread", null)
        set(v) = own.edit { putString("last_unread", v) }

    /** The silicon that answers "Ask" (the assistant, selected text, the tile): its chat key and name. */
    var askKey: String?
        get() = own.getString("ask_key", null)
        set(v) = own.edit { putString("ask_key", v) }

    var askName: String?
        get() = own.getString("ask_name", null)
        set(v) = own.edit { putString("ask_name", v) }

    // Only chat keys, newest first. Frequent recipients change as the last 50 sends roll over.
    val recentChats = MutableStateFlow(own.getString("recent_chats", null)?.lines().orEmpty())

    fun wroteTo(key: String) {
        val keys = listOf(key) + recentChats.value.take(49)
        recentChats.value = keys
        own.edit { putString("recent_chats", keys.joinToString("\n")) }
    }

    /** What the widgets show, as Beetle last read it (they draw from this, not the network). */
    var widgetUsage: String?
        get() = own.getString("widget_usage", null)
        set(v) = own.edit { putString("widget_usage", v) }

    var widgetChats: String?
        get() = own.getString("widget_chats", null)
        set(v) = own.edit { putString("widget_chats", v) }

    /** What was unread in this account when it was last heard of: for the list of accounts. */
    var unreadChats: Int
        get() = own.getInt("unread_chats", 0)
        set(v) = own.edit { putInt("unread_chats", v) }

    var unreadCalls: Int
        get() = own.getInt("unread_calls", 0)
        set(v) = own.edit { putInt("unread_calls", v) }

    /** Mute and quiet hours of this account, as Beetle last said them (accounts/Loudness.kt). */
    var loud: String?
        get() = own.getString("loud", null)
        set(v) = own.edit { putString("loud", v) }

    /** The app its organization hasn't allowed, while it lets Beetle in no more ("": Beetle didn't say which). Null when all is well. */
    var shut: String?
        get() = own.getString("shut", null)
        set(v) = own.edit { putString("shut", v) }

    /** The app version whose widget previews were last given to Android 15's picker. */
    var widgetPreviews: Int
        get() = p.getInt("widget_previews", 0)
        set(v) = p.edit { putInt("widget_previews", v) }

    fun clearForSignOut() = own.edit {
        recentChats.value = emptyList()
        remove("recent_chats")
        remove("phone_state"); remove("phone_owed"); remove("inbox_seq"); remove("talked_to_silicon"); remove("home_setup_later"); remove("org_making"); remove("org_greeted"); remove("last_unread")
        remove("ask_key"); remove("ask_name"); remove("widget_usage"); remove("widget_chats"); remove("ring_said")
        remove("unread_chats"); remove("unread_calls")
    }
}

/**
 * Drafts and messages not sent yet, per chat, written the moment they change: whatever the carbon
 * typed is still there after the app is closed, killed or the phone restarts.
 */
class Drafts(context: Context, private val store: SessionStore) {
    private val p = context.getSharedPreferences("beetle-drafts", Context.MODE_PRIVATE)
    private val prefix get() = store.current?.let { "${it.base}|${it.accountId}|" } ?: "signed-out|"

    init {
        // Only the session already signed in on upgrade can own the old, unscoped records.
        val old = p.all.filterKeys { it.startsWith("d:") || it.startsWith("o:") }
        if (old.isNotEmpty()) p.edit(commit = true) {
            for ((key, value) in old) {
                if (store.current != null) putString(prefix + key, value as String)
                remove(key)
            }
        }
    }

    // A pending clear has a key with a null value. Until DM answers it must mask an older preview.
    private val _pending = MutableStateFlow<Map<String, String?>>(emptyMap())
    val pending = _pending.asStateFlow()

    fun restorePending(): Set<String> {
        val previews = buildMap {
            for (key in draftKeys()) {
                val state = state(key)
                if (state.change != null) put(key, state.draft?.preview())
            }
        }
        _pending.value = previews
        return previews.keys
    }

    fun clearPending() { _pending.value = emptyMap() }

    fun state(key: String): DraftState {
        val raw = p.getString(prefix + "d:$key", null) ?: return DraftState()
        val obj = BeetleJson.parseToJsonElement(raw) as kotlinx.serialization.json.JsonObject
        if ("text" !in obj) return obj.decode()
        // Migrate once. A new change id on each read would make every acknowledgement look stale.
        return DraftState().edited(obj.decode<Draft>()).also { save(key, it) }
    }

    fun draft(key: String) = state(key).draft

    fun save(key: String, state: DraftState): Boolean {
        if (!p.edit().putString(prefix + "d:$key", state.encode().toString()).commit()) return false
        val pending = _pending.value
        if (state.change != null) _pending.value = pending + (key to state.draft?.preview())
        else if (key in pending) _pending.value = pending - key
        return true
    }

    fun recording(key: String) = p.getString(prefix + "r:$key", null)
    fun recording(key: String, path: String?) = p.edit().putString(prefix + "r:$key", path).commit()

    fun outbox(key: String): List<Outgoing> = p.getString(prefix + "o:$key", null)?.let {
        BeetleJson.decodeFromString(OutboxList.serializer(), it).items
    } ?: emptyList()

    fun saveOutbox(key: String, items: List<Outgoing>): Boolean {
        val k = prefix + "o:$key"
        return if (items.isEmpty()) p.edit().remove(k).commit()
        else p.edit().putString(k, OutboxList(items).encode().toString()).commit()
    }

    /** What was changed and is not answered for yet (data/Changes.kt), in the order it was made. */
    fun changes(): List<Change> = p.getString(prefix + "x:", null)?.let {
        runCatching { BeetleJson.decodeFromString(ChangeList.serializer(), it).items }.getOrNull()
    } ?: emptyList()

    fun saveChanges(items: List<Change>): Boolean =
        if (items.isEmpty()) p.edit().remove(prefix + "x:").commit()
        else p.edit().putString(prefix + "x:", ChangeList(items).encode().toString()).commit()

    private fun keys(kind: String) = p.all.keys.filter { it.startsWith(prefix + kind) }.map { it.removePrefix(prefix + kind) }
    fun outboxKeys() = keys("o:")
    fun draftKeys() = keys("d:")
    fun recordingKeys() = keys("r:")
    val activeRecordings = mutableSetOf<String>()

    // Keep files from an expired session, too. A different sign-in has its own drafts.
    fun keptFiles(): Set<String> = buildSet {
        for ((key, raw) in p.all) if (raw is String) {
            if ("|r:" in key) add(raw)
            else {
                val obj = BeetleJson.parseToJsonElement(raw) as kotlinx.serialization.json.JsonObject
                for (d in listOfNotNull(obj, obj.obj("draft"), obj.obj("other")) + obj.arr("items").orEmpty()) {
                    (d as? kotlinx.serialization.json.JsonObject)?.arr("attachments")?.forEach {
                        (it as? kotlinx.serialization.json.JsonObject)?.str("local")?.let(::add)
                    }
                }
            }
        }
    }

    fun clearAll() = p.edit(commit = true) { p.all.keys.filter { it.startsWith(prefix) }.forEach { remove(it) } }

    /** Their id changed (a handle in an organization can): what is written and waiting stays theirs. Before the sign-in says so. */
    fun renamed(from: SignIn, to: SignIn) = p.edit(commit = true) {
        val was = "${from.base}|${from.accountId}|"
        val now = "${to.base}|${to.accountId}|"
        for ((key, value) in p.all) if (key.startsWith(was) && value is String) { putString(now + key.removePrefix(was), value); remove(key) }
    }
}

@Serializable
data class DraftState(
    val draft: Draft? = null,
    val version: String = "",
    val change: String? = null,
    val other: Draft? = null,
    val otherVersion: String = "",
    // Written to disk before a PUT. Only a change actually attempted here can be our predecessor.
    val attempted: Boolean = false,
    val previousChange: String? = null,
) {
    fun edited(value: Draft) = copy(
        draft = value.takeUnless { it.isEmpty() },
        change = UUID.randomUUID().toString(),
        previousChange = if (attempted) change else previousChange,
        attempted = false,
    )

    fun attempting() = if (change != null && !attempted) copy(attempted = true) else this

    fun answered(sent: DraftState, remote: Draft?, rev: String, conflict: Boolean): DraftState = when {
        // A read started before the next keystroke cannot replace it. A successful write
        // still advances the base revision for the edits that followed it.
        this != sent -> if (sent.change != null && !conflict && version == sent.version) {
            copy(version = rev, previousChange = null)
        } else this
        conflict && remote == draft -> DraftState(draft, rev)
        conflict && draft != null && remote != null -> copy(other = remote, otherVersion = rev, attempted = false, previousChange = null)
        conflict && draft != null -> copy(version = rev, other = null, otherVersion = "", attempted = false, previousChange = null)
        change != null && !conflict -> DraftState(draft, rev)
        version == rev && change == null && (draft == null) == (remote == null) -> this
        else -> DraftState(remote, rev)
    }
}

@Serializable
data class Draft(
    val text: String = "",
    val replyTo: String? = null,
    val replyFrom: String? = null,
    val replyText: String? = null,
    val attachments: List<Attachment> = emptyList(),
) {
    fun isEmpty() = text.isEmpty() && replyTo == null && attachments.isEmpty()

    /** Same single-line summary as the server. The saved draft retains its complete text. */
    fun preview(): String {
        val label = when {
            text.isNotBlank() -> text
            attachments.any { it.voice } -> "Voice note"
            attachments.any { it.gif != null || it.kind == "gif" } -> "GIF"
            attachments.isNotEmpty() -> attachments.first().name.ifBlank { "Attachment" }
            replyTo != null -> "Reply"
            else -> "Unsent message"
        }.trim().replace(spaces, " ")
        if (label.length <= 160) return label
        return label.take(if (label[158].isHighSurrogate()) 158 else 159) + "…"
    }

    companion object { private val spaces = Regex("""\s+""") }
}

internal fun RailItem.draftChangedSince(previous: RailItem?): Boolean =
    draftVersion.orEmpty() != previous?.draftVersion.orEmpty() || draftPreview.orEmpty() != previous?.draftPreview.orEmpty()

/** An edit saved on this device takes precedence over the last server summary, including an unsent clear. */
internal fun RailItem.draftText(pending: Map<String, String?>): String? =
    if (key in pending) pending[key] else draftPreview?.takeIf { it.isNotBlank() }

/** A message on its way: kept until Beetle has it, sent again with the same nonce so it arrives once. */
@Serializable
data class Outgoing(
    val nonce: String,
    val text: String,
    val attachments: List<Attachment> = emptyList(),
    val replyTo: String? = null,
    val model: String? = null,
    val at: String,
    val failed: Boolean = false,
    /** There was no connection: it goes by itself once the phone is online (data/Outbox.kt). */
    val waiting: Boolean = false,
    /** Why Beetle refused it, in its words: shown under it with "Not delivered". */
    val error: String? = null,
)

@Serializable
data class OutboxList(val items: List<Outgoing> = emptyList())
