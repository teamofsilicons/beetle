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
    // Activity ViewModels outlive a logout. Give each sign-in its own keys without exposing the session id.
    @kotlinx.serialization.Transient private val viewScope = UUID.randomUUID()
    fun chatKey(key: String) = "$viewScope|$key"
}

/**
 * Keeps the session id sealed with a non-exportable AES-GCM key in the Android Keystore. The
 * ciphertext lives in private preferences, and nothing is ever backed up (see the manifest).
 */
class SessionStore(context: Context) {
    private val prefs = context.getSharedPreferences("beetle-session", Context.MODE_PRIVATE)
    private val _signIn = MutableStateFlow(load())
    val signIn: StateFlow<SignIn?> = _signIn.asStateFlow()
    val current: SignIn? get() = _signIn.value

    fun save(value: SignIn) {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val sealed = cipher.doFinal(BeetleJson.encodeToString(SignIn.serializer(), value).toByteArray())
        prefs.edit(commit = true) {
            putString("iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
            putString("session", Base64.encodeToString(sealed, Base64.NO_WRAP))
        }
        _signIn.value = value
    }

    @Synchronized
    fun clear() {
        prefs.edit(commit = true) { clear() }
        wordsKey = null
        _signIn.value = null
    }

    /**
     * What Beetle seals the words of this carbon's pushes with (notify/Sealed.kt), kept as the sign-in is. Made when
     * there is none for them yet; it goes with the sign-in.
     */
    @Synchronized
    fun wordsKey(): String? {
        val owner = current?.accountId?.takeIf { it.isNotBlank() } ?: return null
        wordsKey?.let { (whose, key) -> if (whose == owner) return key }
        val kept = if (prefs.getString("words_for", null) == owner) runCatching { opened("words_iv", "words") }.getOrNull() else null
        val made = kept ?: Sealed.key().also { new ->
            runCatching {
                val cipher = Cipher.getInstance(TRANSFORMATION)
                cipher.init(Cipher.ENCRYPT_MODE, key())
                val sealed = cipher.doFinal(new.toByteArray())
                prefs.edit(commit = true) {
                    putString("words_for", owner)
                    putString("words_iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
                    putString("words", Base64.encodeToString(sealed, Base64.NO_WRAP))
                }
            }.onFailure { Log.w("BeetleSession", "The key for pushes could not be kept", it); return null }
        }
        wordsKey = owner to made
        return made
    }
    private var wordsKey: Pair<String, String>? = null

    private fun opened(iv: String, name: String): String? {
        val sealed = prefs.getString(name, null) ?: return null
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, Base64.decode(prefs.getString(iv, null) ?: return null, Base64.NO_WRAP)))
        return String(cipher.doFinal(Base64.decode(sealed, Base64.NO_WRAP)))
    }

    private fun load(): SignIn? {
        return try {
            BeetleJson.decodeFromString(SignIn.serializer(), opened("iv", "session") ?: return null)
        } catch (e: Exception) {
            // A lost Keystore key (after a restore, say) leaves a blob nobody can read: start over.
            Log.w("BeetleSession", "The stored sign-in could not be opened", e)
            prefs.edit(commit = true) { clear() }
            null
        }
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

/** What was agreed to on this phone before a call (call/CallNotice.kt). */
interface Agreements {
    /** The notice from before silicons saw video. Its yes stays as it is, and nothing gives it any more. */
    val recordingConsent: Boolean
    /** The number of the notice [account] agreed to, 0 for none. */
    fun callNotice(account: String): Int
    fun agreed(account: String, notice: Int)
}

/** Small things the app remembers on this phone. Nothing here is secret. */
class Prefs(context: Context) : Agreements {
    private val p = context.getSharedPreferences("beetle", Context.MODE_PRIVATE)

    /** This install's own id, sent with the phone's registration: one per install, never reused. */
    val deviceId: String
        get() = p.getString("device_id", null) ?: UUID.randomUUID().toString().also { p.edit { putString("device_id", it) } }

    var notifyAsked: Boolean
        get() = p.getBoolean("notify_asked", false)
        set(v) = p.edit { putBoolean("notify_asked", v) }

    /** The build of Beetle whose banner was put away. */
    var updateAway: Long
        get() = p.getLong("update_away", 0)
        set(v) = p.edit { putLong("update_away", v) }

    /** The carbon talked to a silicon and it answered: the moment to offer notifications. */
    var talkedToSilicon: Boolean
        get() = p.getBoolean("talked_to_silicon", false)
        set(v) = p.edit { putBoolean("talked_to_silicon", v) }

    override val recordingConsent: Boolean get() = p.getBoolean("recording_consent", false)

    // Kept through a sign-out: it is theirs, and another account is asked itself.
    override fun callNotice(account: String): Int = p.getInt("call_notice:$account", 0)
    override fun agreed(account: String, notice: Int) = p.edit(commit = true) { putInt("call_notice:$account", notice) }

    var homeSetupLater: Long
        get() = p.getLong("home_setup_later", 0)
        set(v) = p.edit { putLong("home_setup_later", v) }

    /** Alarms to the minute were offered while setting up what a silicon was allowed: once is enough. */
    var exactOffered: Boolean
        get() = p.getBoolean("exact_offered", false)
        set(v) = p.edit { putBoolean("exact_offered", v) }

    var pushToken: String?
        get() = p.getString("push_token", null)
        set(v) = p.edit { putString("push_token", v) }

    var phoneState: String?
        get() = p.getString("phone_state", null)
        set(v) = p.edit { putString("phone_state", v) }

    /** What this phone is asked to turn on (phone/Access.kt PhoneOwed), until the carbon answers. */
    var phoneOwed: String?
        get() = p.getString("phone_owed", null)
        set(v) = p.edit { putString("phone_owed", v) }

    var inboxSeq: Long
        get() = p.getLong("inbox_seq", 0)
        set(v) = p.edit { putLong("inbox_seq", v) }

    /** This Beetle's name to the carbon's other ones, for a call that moves between them (server/oncall.js). */
    val callClient: String get() = "android-$deviceId"

    /** Who rings here, as Beetle last said, with the install of Ring's app it was said of (call/Rings.kt). */
    var ringSaid: String?
        get() = p.getString("ring_said", null)
        set(v) = p.edit { putString("ring_said", v) }

    /** Calls ring in Beetle: null leaves it to whether Silicon Ring's own app rings on this phone. */
    var ringHere: Boolean?
        get() = if (p.contains("ring_here")) p.getBoolean("ring_here", true) else null
        set(v) = p.edit { if (v == null) remove("ring_here") else putBoolean("ring_here", v) }

    /** Unread counts per chat at the last background check, to tell what is new (no push). */
    var lastUnread: String?
        get() = p.getString("last_unread", null)
        set(v) = p.edit { putString("last_unread", v) }

    /** The silicon that answers "Ask" (the assistant, selected text, the tile): its chat key and name. */
    var askKey: String?
        get() = p.getString("ask_key", null)
        set(v) = p.edit { putString("ask_key", v) }

    var askName: String?
        get() = p.getString("ask_name", null)
        set(v) = p.edit { putString("ask_name", v) }

    // Only chat keys, newest first. Frequent recipients change as the last 50 sends roll over.
    val recentChats = MutableStateFlow(p.getString("recent_chats", null)?.lines().orEmpty())

    fun wroteTo(key: String) {
        val keys = listOf(key) + recentChats.value.take(49)
        recentChats.value = keys
        p.edit { putString("recent_chats", keys.joinToString("\n")) }
    }

    /** What the widgets show, as Beetle last read it (they draw from this, not the network). */
    var widgetUsage: String?
        get() = p.getString("widget_usage", null)
        set(v) = p.edit { putString("widget_usage", v) }

    var widgetChats: String?
        get() = p.getString("widget_chats", null)
        set(v) = p.edit { putString("widget_chats", v) }

    /** The app version whose widget previews were last given to Android 15's picker. */
    var widgetPreviews: Int
        get() = p.getInt("widget_previews", 0)
        set(v) = p.edit { putInt("widget_previews", v) }

    fun clearForSignOut() = p.edit {
        recentChats.value = emptyList()
        remove("recent_chats")
        remove("phone_state"); remove("inbox_seq"); remove("talked_to_silicon"); remove("home_setup_later"); remove("last_unread")
        remove("ask_key"); remove("ask_name"); remove("widget_usage"); remove("widget_chats"); remove("ring_said")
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
