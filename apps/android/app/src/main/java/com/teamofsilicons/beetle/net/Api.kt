package com.teamofsilicons.beetle.net

import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resumeWithException
import okhttp3.Callback
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.BuildConfig
import com.teamofsilicons.beetle.data.BeetleJson
import com.teamofsilicons.beetle.data.SessionStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.channelFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.Call
import okhttp3.ConnectionPool
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okio.BufferedSink
import okio.source
import java.io.IOException
import java.io.InputStream
import java.util.concurrent.TimeUnit
import kotlin.math.min

/** What Beetle said went wrong: `{ error: { code, message, hint, details } }`, or a network failure (status 0). */
class ApiError(val status: Int, val code: String, message: String, val hint: String? = null, val details: JsonObject? = null) : IOException(message) {
    val offline: Boolean get() = status == 0
    /** The words to show: the message, then what to do about it. */
    val saying: String get() = listOfNotNull(message, hint).joinToString(" ")
}

/** What every account's requests share: the connections, and when Beetle was last heard from. */
private object Line {
    val kept = ConnectionPool()
    /** Connections that are let go of the moment nothing is on them. */
    fun own() = ConnectionPool(0, 1, TimeUnit.MILLISECONDS)
    val heard = Heard(kept) { SystemClock.elapsedRealtime() }
    val build = MutableStateFlow<String?>(null)
    val http: OkHttpClient = OkHttpClient.Builder()
        .connectionPool(kept)
        .addInterceptor(heard)
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(45, TimeUnit.SECONDS)
        .writeTimeout(120, TimeUnit.SECONDS)
        .addInterceptor(com.teamofsilicons.beetle.data.FileShut.ear)
        .build()
}

/** Marks a request that is about the phone, not one account: the other accounts' sign-ins go with it. */
private object Beside

/** An account's organization doesn't allow an app that Beetle needs. */
private const val SHUT = "organization_blocks_app"

/** Beetle waits for a step, or the account is stopped (docs/trust.md). */
private val STOPS = setOf("agree_first", "too_young", "account_paused", "account_closed", "account_leaving")

/** Beetle answered 401. [code] is its word for why. */
data class SignInOver(val sid: String, val code: String?)

/**
 * Beetle's API, as the sign-in of one account on this phone. Every request carries the session as Beetle's own
 * cookie, and only to Beetle: never to another host (a picture's link, say).
 */
class Api(private val store: SessionStore) {
    val base: String = at.trimEnd('/')
    private val origin = base.toHttpUrl()
    private fun ours(url: HttpUrl) = url.scheme == origin.scheme && url.host == origin.host && url.port == origin.port
    private val agent = "BeetleAndroid/${BuildConfig.VERSION_NAME} (Android ${Build.VERSION.RELEASE}; ${Build.MODEL})"
    private val heard get() = Line.heard

    /** What Beetle gave this phone to keep about the step with the birth date (docs/trust.md): sent back as it came, whoever is signed in. */
    var ageKept: String?
        get() = Beetle.prefs.ageKept
        set(v) { Beetle.prefs.ageKept = v }

    private val _signedOut = MutableSharedFlow<SignInOver>(extraBufferCapacity = 4)
    /** Beetle answered 401: the sign-in ended (signed out elsewhere, or by Silicon Accounts). */
    val signedOut: SharedFlow<SignInOver> = _signedOut.asSharedFlow()

    private val _shut = MutableSharedFlow<String?>(extraBufferCapacity = 4)
    /** Beetle answered that this account's organization doesn't let it in: the app that isn't allowed, where it says. */
    val shut: SharedFlow<String?> = _shut.asSharedFlow()

    private val _stops = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    /** Beetle answered that this account may not go on before a step is passed, or at all. */
    val stops: SharedFlow<Unit> = _stops.asSharedFlow()

    /** Which build of Beetle answers: another one may bring a newer app too. */
    val build: StateFlow<String?> = Line.build.asStateFlow()

    /** What a page of Beetle's needs to be opened as this account: the same sign-in the requests carry. */
    fun cookie(): String? = store.current?.let { "beetle_sid=${it.sid}" }

    val http: OkHttpClient = Line.http.newBuilder()
        // Recheck the destination on every redirect before attaching the session.
        .addNetworkInterceptor { chain ->
            val req = chain.request()
            val b = req.newBuilder().header("User-Agent", agent)
            val sid = store.current?.sid
            if (ours(req.url)) {
                b.header("Beetle-Knows", KNOWS)
                ageKept?.let { b.header("Beetle-Age", it) }
                if (sid != null) {
                    val beside = if (req.tag(Beside::class.java) != null) store.beside else emptyList()
                    b.header("Cookie", if (beside.isEmpty()) "beetle_sid=$sid" else "beetle_sid=$sid; beetle_also=${beside.joinToString(".")}")
                }
            }
            chain.proceed(b.build()).also { r -> if (ours(req.url)) { heard.heard(); r.header("x-beetle-build")?.let { Line.build.value = it } } }
        }
        .build()

    /**
     * For streams: Beetle sends a keep-alive every 25 s, so 75 s of silence means the line is gone. On a connection
     * apart from the rest: one that a stream holds is never idle, so it could not be let go of with the others.
     */
    private val streaming: OkHttpClient = http.newBuilder().connectionPool(Line.own()).readTimeout(75, TimeUnit.SECONDS).build()

    /**
     * For the few seconds a push gives: a connection of its own each time, so a try never waits on one that died
     * while the phone slept, and no long wait for one that will not come.
     */
    private val brief: OkHttpClient = http.newBuilder().connectionPool(Line.own()).connectTimeout(4, TimeUnit.SECONDS).build()

    /** For the few answers that take minutes (deploying a silicon installs its apps before it answers). */
    private val patient: OkHttpClient = http.newBuilder().readTimeout(15, TimeUnit.MINUTES).build()

    fun url(path: String): String = if (path.startsWith("http")) path else base + path

    /** [beside]: it is about the phone, and the other accounts' sign-ins go with it. */
    suspend fun request(method: String, path: String, body: JsonElement? = null, slow: Boolean = false, beside: Boolean = false): JsonElement = withContext(Dispatchers.IO) {
        val rb = when {
            body != null -> BeetleJson.encodeToString(JsonElement.serializer(), body).toRequestBody(JSON)
            method == "GET" || method == "DELETE" -> null
            else -> "{}".toRequestBody(JSON)
        }
        val req = Request.Builder().url(url(path)).method(method, rb).header("Accept", "application/json").apply { if (beside) tag(Beside::class.java, Beside) }.build()
        execute(req, if (slow) patient else http)
    }

    suspend fun get(path: String) = request("GET", path)
    /** Reads [path] on a connection of its own (see [brief]). */
    suspend fun <T> getFresh(path: String, as_: DeserializationStrategy<T>): T = withContext(Dispatchers.IO) {
        BeetleJson.decodeFromJsonElement(as_, execute(Request.Builder().url(url(path)).header("Accept", "application/json").build(), brief))
    }
    suspend fun post(path: String, body: JsonElement? = null) = request("POST", path, body)
    suspend fun patch(path: String, body: JsonElement) = request("PATCH", path, body)
    suspend fun put(path: String, body: JsonElement) = request("PUT", path, body)
    suspend fun delete(path: String) = request("DELETE", path)

    suspend fun <T> get(path: String, as_: DeserializationStrategy<T>): T = BeetleJson.decodeFromJsonElement(as_, get(path))
    suspend fun <T> post(path: String, body: JsonElement?, as_: DeserializationStrategy<T>): T = BeetleJson.decodeFromJsonElement(as_, post(path, body))

    /**
     * Sends a file as the body itself, as Beetle's upload routes take it. [onSent] hears how many
     * bytes have gone, as they go (on another thread). Giving up on it (the coroutine cancelled)
     * stops the request: no use sending the rest.
     */
    suspend fun upload(path: String, mime: String, name: String, size: Long, method: String = "POST", onSent: ((Long) -> Unit)? = null, open: () -> InputStream): JsonElement {
        var unreadable = false
        val body = object : RequestBody() {
            override fun contentType() = mime.toMediaTypeOrNull() ?: "application/octet-stream".toMediaType()
            override fun contentLength() = size
            override fun writeTo(sink: BufferedSink) {
                // A file that can't be opened (gone, or its app took back the leave to read it) must not take the
                // app down with it: anything but an IOException thrown here would, on OkHttp's own thread.
                val input = try { open() } catch (e: Exception) { unreadable = true; throw IOException("The file can’t be read.", e) }
                input.source().use { source ->
                    var sent = 0L
                    while (true) {
                        val n = source.read(sink.buffer, 16 * 1024L)
                        if (n < 0) break
                        sink.flush()
                        sent += n
                        onSent?.invoke(sent)
                        slowUploads.takeIf { it > 0 }?.let { Thread.sleep(n * 1000 / it) }
                    }
                }
            }
        }
        val req = Request.Builder().url(url(path)).method(method, body)
            .header("X-Name", Uri.encode(name))
            .header("Accept", "application/json")
            .build()
        // Voice uploads wait for transcription after the last byte reaches Beetle.
        val call = (if (req.url.queryParameter("voice") == "1") patient else http).newCall(req)
        return suspendCancellableCoroutine { cont ->
            cont.invokeOnCancellation { call.cancel() }
            call.enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) {
                    if (!cont.isActive) return
                    if (unreadable) cont.resumeWithException(ApiError(400, "unreadable", "$name can’t be read any more.", "Attach it again."))
                    else cont.resumeWithException(ApiError(0, "offline", "We can’t reach Beetle.", "Is your internet on?"))
                }
                override fun onResponse(call: Call, response: Response) {
                    val got = runCatching { response.use { read(it) } }
                    if (cont.isActive) cont.resumeWith(got)
                }
            })
        }
    }

    /**
     * Brings [path] into [to] piece by piece, so a file of any size never sits in memory (a silicon's
     * whole log can be tens of megabytes). [onGot] hears how much has come, and the whole when Beetle said it.
     * A refusal is Beetle's own words; a file half-brought is taken away.
     */
    suspend fun fetch(path: String, to: java.io.File, onGot: ((got: Long, of: Long?) -> Unit)? = null): java.io.File = withContext(Dispatchers.IO) {
        val target = url(path).toHttpUrlOrNull() ?: throw ApiError(400, "invalid_file", "That file can’t be downloaded.")
        val call = patient.newCall(Request.Builder().url(target).build())
        val res = try { call.execute() } catch (e: IOException) {
            throw ApiError(0, "offline", "We can’t reach Beetle.", "Is your internet on?")
        }
        res.use { r ->
            if (!r.isSuccessful) {
                if (!ours(r.request.url)) throw ApiError(r.code, "unavailable", "That file can’t be downloaded.")
                read(r)
            }
            val body = r.body ?: throw ApiError(r.code, "empty", "Nothing came.")
            val of = body.contentLength().takeIf { it >= 0 }
            to.parentFile?.mkdirs()
            try {
                body.byteStream().use { i ->
                    to.outputStream().use { o ->
                        val buf = ByteArray(64 * 1024)
                        var got = 0L
                        var told = 0L
                        while (true) {
                            if (!isActive) { call.cancel(); throw kotlinx.coroutines.CancellationException() }
                            val n = i.read(buf)
                            if (n < 0) break
                            o.write(buf, 0, n)
                            got += n
                            if (onGot != null && (got - told >= 128 * 1024)) { told = got; onGot(got, of) }
                        }
                        onGot?.invoke(got, of)
                    }
                }
            } catch (e: Exception) {
                to.delete()
                if (e is kotlinx.coroutines.CancellationException) throw e
                throw ApiError(0, "offline", "It stopped part of the way.", "Try again.")
            }
        }
        to
    }

    /** Only a debug build sets this (MainActivity, a launch extra): uploads held to so many bytes a second, to watch one go. */
    @Volatile var slowUploads: Long = 0

    /**
     * Sends [req] and reads the answer. A read given up on (its coroutine cancelled, or out of time)
     * stops at once, so whoever set a limit keeps to it. Anything that changes something goes on to
     * Beetle even when nobody waits for it any more: leaving a page never undoes what was pressed on it.
     */
    private suspend fun execute(req: Request, client: OkHttpClient = http): JsonElement = suspendCancellableCoroutine { cont ->
        val call = client.newCall(req)
        if (req.method == "GET") cont.invokeOnCancellation { call.cancel() }
        call.enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                if (cont.isActive) cont.resumeWithException(ApiError(0, "offline", "We can’t reach Beetle.", "Is your internet on?"))
            }
            override fun onResponse(call: Call, response: Response) {
                val got = runCatching { response.use { read(it) } }
                    // The line dropped part of the way through the answer: that is no answer.
                    .recoverCatching { e -> throw if (e is IOException && e !is ApiError) ApiError(0, "offline", "We can’t reach Beetle.", "Is your internet on?") else e }
                if (cont.isActive) cont.resumeWith(got)
            }
        })
    }

    /** 401, for the sign-in the request went out with: an answer to an older one says nothing about the one there is now. */
    private fun over(res: Response, code: String?) {
        val sid = (res.networkResponse?.request ?: res.request).header("Cookie")?.let { SID.find(it)?.groupValues?.get(1) } ?: return
        if (sid == store.current?.sid) _signedOut.tryEmit(SignInOver(sid, code))
    }

    private fun read(res: Response): JsonElement {
        val text = res.body?.string().orEmpty()
        val json = runCatching { if (text.isBlank()) JsonNull else BeetleJson.parseToJsonElement(text) }.getOrNull()
        if (res.isSuccessful) return json ?: JsonNull
        val err = (json as? JsonObject)?.get("error")?.let { runCatching { it.jsonObject }.getOrNull() }
        if (res.code == 401) over(res, err?.get("code")?.jsonPrimitive?.contentOrNull)
        if (res.code == 403 && err?.get("code")?.jsonPrimitive?.contentOrNull == SHUT) _shut.tryEmit((err?.get("details") as? JsonObject)?.get("app")?.let { runCatching { it.jsonPrimitive.contentOrNull }.getOrNull() })
        if (res.code == 403 && err?.get("code")?.jsonPrimitive?.contentOrNull in STOPS) _stops.tryEmit(Unit)
        throw ApiError(
            res.code,
            err?.get("code")?.jsonPrimitive?.contentOrNull ?: "http_${res.code}",
            err?.get("message")?.jsonPrimitive?.contentOrNull ?: "Beetle answered ${res.code}.",
            err?.get("hint")?.jsonPrimitive?.contentOrNull,
            err?.get("details") as? JsonObject,
        )
    }

    /**
     * A Beetle event stream (`data: <json>` lines), followed for as long as it is collected. It opens
     * again by itself after a drop, waiting a little longer each time, and says so with a synthetic
     * `{"type":"_open"}` each time it is (re)connected: whoever reads it reads the state again then.
     */
    fun stream(path: String, beside: Boolean = false): Flow<JsonObject> = streamFrom(beside) { path }

    /** The same, asking for [path] afresh each time it opens: from where it had come to, say. */
    fun streamFrom(beside: Boolean = false, path: () -> String): Flow<JsonObject> = channelFlow {
        var current: Call? = null
        val job = launch(Dispatchers.IO) {
            var attempt = 0
            while (isActive) {
                val call = streaming.newCall(Request.Builder().url(url(path())).header("Accept", "text/event-stream").apply { if (beside) tag(Beside::class.java, Beside) }.build())
                current = call
                try {
                    call.execute().use { res ->
                        if (res.code == 401) { over(res, null); return@launch }
                        // (It is opened again once the organization lets Beetle in: data/Accounts.kt, opened.)
                        if (res.code == 403 && (runCatching { read(res) }.exceptionOrNull() as? ApiError)?.code.let { it == SHUT || it in STOPS }) return@launch
                        if (!res.isSuccessful) throw IOException("HTTP ${res.code}")
                        heard.open(call)
                        attempt = 0
                        send(OPEN)
                        val source = res.body!!.source()
                        val data = StringBuilder()
                        while (isActive) {
                            val line = source.readUtf8Line() ?: break
                            heard.heard()
                            when {
                                line.isEmpty() -> {
                                    if (data.isNotEmpty()) {
                                        runCatching { BeetleJson.parseToJsonElement(data.toString()).jsonObject }.getOrNull()?.let { send(it) }
                                        data.setLength(0)
                                    }
                                }
                                line.startsWith("data:") -> data.append(line.substring(5).trimStart())
                            }
                        }
                    }
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    // dropped: open it again below
                } finally {
                    heard.closed(call)
                }
                if (!isActive) break
                delay(min(30_000L, 1_000L shl min(attempt++, 5)))
            }
        }
        awaitClose { job.cancel(); current?.cancel() }
    }

    companion object {
        /** Where Beetle is: always what the app was built for. Only a test sets another. */
        internal var at: String = BuildConfig.BASE_URL
        /** What this app understands beyond what the first ones did (docs/organizations.md). */
        const val KNOWS = "orgs, trust"
        private val SID = Regex("beetle_sid=([^;]+)")
        private val JSON = "application/json; charset=utf-8".toMediaType()
        val OPEN = JsonObject(mapOf("type" to kotlinx.serialization.json.JsonPrimitive("_open")))
        fun enc(v: String): String = Uri.encode(v)
    }
}
