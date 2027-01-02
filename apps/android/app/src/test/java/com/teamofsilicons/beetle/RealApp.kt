package com.teamofsilicons.beetle

import android.app.Application
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.View
import android.view.WindowManager
import android.view.inspector.WindowInspector
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.test.core.app.ActivityScenario
import coil3.SingletonImageLoader
import android.net.Uri
import com.teamofsilicons.beetle.accounts.Fresh
import com.teamofsilicons.beetle.data.Accounts
import com.teamofsilicons.beetle.data.SignIn
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.robolectric.RuntimeEnvironment
import java.io.File
import org.robolectric.Shadows.shadowOf

/**
 * The app's real window against a Beetle that runs beside the test (`BEETLE_PORT=4940 npm run dev:orgs`), on the JVM. Only with
 * BEETLE_STAND_IN=http://127.0.0.1:4940; with BEETLE_PICTURES=<folder> each step leaves a picture there.
 */
abstract class RealApp {
    @get:Rule val compose = createEmptyComposeRule()
    @get:Rule val test = org.junit.rules.TestName()
    protected open val at: String? = System.getenv("BEETLE_STAND_IN")
    private val http = OkHttpClient()
    protected lateinit var window: ActivityScenario<MainActivity>

    @Before fun there() = assumeTrue("no stand-in", at != null)
    /** The next test has the screen to itself, and nothing of this one goes on. */
    @org.junit.After fun shut() { com.teamofsilicons.beetle.net.Api.at = BuildConfig.BASE_URL; if (::window.isInitialized) window.close(); runCatching { Beetle.accounts.all.value.forEach { it.scope.coroutineContext[kotlinx.coroutines.Job]?.cancel() } } }

    protected fun ask(method: String, path: String, body: String? = null, sid: String? = null): JsonObject {
        val r = Request.Builder().url(at + path).method(method, body?.toRequestBody("application/json".toMediaType()))
        if (sid != null) r.header("Cookie", "beetle_sid=$sid")
        r.header("Beetle-Knows", "orgs, trust")
        return http.newCall(r.build()).execute().use { Json.parseToJsonElement(it.body!!.string().ifBlank { "{}" }).jsonObject }
    }

    /** A sign-in for each of [ids], as Silicon Accounts would give it. */
    protected fun signIns(vararg ids: String): List<SignIn> =
        ask("POST", "/api/dev/accounts", """{"accounts":[${ids.joinToString(",") { "\"$it\"" }}]}""")["accounts"]!!.jsonArray
            .map { it.jsonObject }.map { SignIn(at!!, it["sid"]!!.jsonPrimitive.content, it["id"]!!.jsonPrimitive.content) }

    /** Beetle opens on this phone, with these people signed in, the first one on screen. */
    protected fun open(vararg ids: String): Accounts {
        val app = RuntimeEnvironment.getApplication()
        com.teamofsilicons.beetle.net.Api.at = at!!
        val accounts = Fresh.start(app)
        SingletonImageLoader.setUnsafe((BeetleApp().newImageLoader(app)))
        if (ids.isNotEmpty()) signIns(*ids).map { accounts.add(it) }.first().let { accounts.use(it) }
        Beetle.setForeground(true)
        accounts.each { it.notifier.channels() }
        accounts.read()
        window = ActivityScenario.launch(Intent(app, MainActivity::class.java))
        return accounts
    }

    /**
     * Silicon Accounts' page is open, as the app opened it a moment ago: [id] is chosen there, and its answer comes back to the
     * app as Android would bring it. Answers the page's address.
     */
    protected fun chooseThere(id: String): String {
        val shadow = shadowOf(RuntimeEnvironment.getApplication())
        var url: String? = null
        until { generateSequence { shadow.nextStartedActivity }.forEach { i -> i.dataString?.takeIf { "/auth/app" in it }?.let { url = it } }; url != null }
        val cookies = HashMap<String, String>()
        val browser = OkHttpClient.Builder().followRedirects(false).build()
        // A browser as far as this goes: cookies, and from one address to the next.
        fun go(to: String): Pair<String, String?> {
            val r = Request.Builder().url(to).apply { if (cookies.isNotEmpty()) header("Cookie", cookies.entries.joinToString("; ") { "${it.key}=${it.value}" }) }.build()
            return browser.newCall(r).execute().use { res ->
                res.headers("Set-Cookie").forEach { c -> c.substringBefore(';').split("=", limit = 2).let { cookies[it[0]] = it[1] } }
                res.body!!.string() to res.header("Location")?.let { l -> if (l.startsWith("http") || "signed-in" in l) l else r.url.resolve(l).toString() }
            }
        }
        var next: String = url!!
        var steps = 0
        while ("signed-in" !in next) {
            check(steps++ < 10) { "The sign-in goes round in circles at $next" }
            val here = next
            val (page, to) = go(here)
            if (to != null) next = to
            else {
                check("Choose your account" in page) { "The sign-in ended at $here: ${page.take(400)}" }
                val of = Regex("""value="([^"]+)"><b>[^<]*</b><span>${Regex.escape(id)}</span>""").find(page)?.groupValues?.get(1) ?: throw AssertionError("$id can’t be chosen there")
                val fields = Regex("""<input type="hidden" name="([^"]+)" value="([^"]*)">""").findAll(page).map { it.groupValues[1] to it.groupValues[2].replace("&quot;", "\"").replace("&amp;", "&") }
                // Where its form leads, as a browser has it.
                val form = Regex("""<form action="([^"]+)"""").find(page)!!.groupValues[1].let { here.toHttpUrl().resolve(it).toString() }
                next = (fields + ("as" to of)).joinToString("&", "$form?") { (k, v) -> "$k=${java.net.URLEncoder.encode(v, "UTF-8")}" }
            }
        }
        val app = RuntimeEnvironment.getApplication()
        window.onActivity { a -> MainActivity::class.java.getDeclaredMethod("onNewIntent", Intent::class.java).apply { isAccessible = true }.invoke(a, Intent(Intent.ACTION_VIEW, Uri.parse(next.replaceBefore("://", app.packageName)))) }
        return url!!
    }

    protected fun back() = compose.runOnUiThread { window.onActivity { it.onBackPressedDispatcher.onBackPressed() } }

    /** Waits until [what] is on screen, and gives it. */
    protected fun see(what: SemanticsMatcher, secs: Long = 15, last: Boolean = false): SemanticsNodeInteraction {
        try { compose.waitUntil(secs * 1000) { compose.onAllNodes(what).fetchSemanticsNodes().isNotEmpty() } } catch (e: Throwable) { picture("missing-${test.methodName.take(40).replace(Regex("[^A-Za-z]+"), "-")}"); throw AssertionError("never came: ${what.description}", e) }
        return compose.onAllNodes(what).let { if (last) it.onLast() else it.onFirst() }
    }
    protected fun see(words: String, last: Boolean = false) = see(hasText(words, substring = true).or(hasContentDescription(words, substring = true)), last = last)
    protected fun gone(words: String) = until { compose.onAllNodes(hasText(words, substring = true)).fetchSemanticsNodes().isEmpty() }
    /** Waits for [so], with everything that came meanwhile done. */
    protected fun until(secs: Long = 15, so: () -> Boolean) =
        try { compose.waitUntil(secs * 1000) { compose.waitForIdle(); so() } } catch (e: Throwable) { picture("missing-${test.methodName.take(40).replace(Regex("[^A-Za-z]+"), "-")}"); throw e }
    /** Lets pictures come and moving things stand. */
    protected fun rest(ms: Long = 900) { val until = System.currentTimeMillis() + ms; until(ms / 1000 + 5) { System.currentTimeMillis() > until }; compose.waitForIdle() }

    /** All of the screen, with the sheets and menus over it. */
    protected fun picture(name: String) {
        val into = System.getenv("BEETLE_PICTURES") ?: return
        window.onActivity { a ->
            val page = a.window.decorView
            val all = Bitmap.createBitmap(page.width, page.height, Bitmap.Config.ARGB_8888)
            val c = Canvas(all)
            for (v in WindowInspector.getGlobalWindowViews()) {
                val p = v.layoutParams as? WindowManager.LayoutParams
                c.save()
                if (v !== page && p != null) { if (v.over(p)) c.translate(p.x.toFloat(), p.y.toFloat()) else c.drawColor(0x66000000) }
                v.draw(c)
                c.restore()
            }
            File(into).mkdirs()
            File(into, "$name.png").outputStream().use { all.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
    }
    private fun View.over(p: WindowManager.LayoutParams) = p.type in WindowManager.LayoutParams.FIRST_SUB_WINDOW..WindowManager.LayoutParams.LAST_SUB_WINDOW
}
