package com.teamofsilicons.beetle.ui

import android.content.Context
import android.graphics.BitmapFactory
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import coil3.compose.AsyncImage
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.graphics.Color
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.accounts.SeatModel
import com.teamofsilicons.beetle.accounts.ownState
import com.teamofsilicons.beetle.data.Blueprint
import com.teamofsilicons.beetle.data.HomeModels
import com.teamofsilicons.beetle.data.Making
import com.teamofsilicons.beetle.data.Setup
import com.teamofsilicons.beetle.data.SiliconAsks
import com.teamofsilicons.beetle.data.SiliconId
import com.teamofsilicons.beetle.data.SiliconSpec
import com.teamofsilicons.beetle.data.arr
import com.teamofsilicons.beetle.data.bool
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.data.json
import com.teamofsilicons.beetle.data.long
import com.teamofsilicons.beetle.data.obj
import com.teamofsilicons.beetle.data.str
import com.teamofsilicons.beetle.data.type
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.home.HomeFirst
import com.teamofsilicons.beetle.home.HomeScreen
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.org.AskSiliconScreen
import com.teamofsilicons.beetle.org.AskedFor
import com.teamofsilicons.beetle.org.ChooseScreen
import com.teamofsilicons.beetle.org.Chosen
import com.teamofsilicons.beetle.org.UseField
import com.teamofsilicons.beetle.org.oneHome
import com.teamofsilicons.beetle.org.wire
import com.teamofsilicons.beetle.ui.chat.Links
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonObject
import java.util.TimeZone

// Making a silicon from the phone, as the web does (web/create.js): one page with its face, its name
// and what it is for, and Create. What it thinks with, what it is told and its apps unfold under
// that for who wants them (Advanced.kt). Then each step of making it is shown.

enum class StepState { Wait, Run, Done, Bad }

class DeployStep(val key: String, val label: String) {
    var state by mutableStateOf(StepState.Wait)
    var detail by mutableStateOf("")
}

/** Silicon Accounts asking the carbon, once, to let Beetle manage their silicons (web/app.js setApprover). */
class Approval {
    var code by mutableStateOf<String?>(null)
    var link by mutableStateOf<String?>(null)
    var problem by mutableStateOf<String?>(null)
    internal val answer = CompletableDeferred<Boolean>()
    internal var job: Job? = null
}

enum class HintTone { Plain, Good, Bad }

/**
 * A silicon being made (or, with [resume], one made earlier and never deployed, being finished; [start]: at once).
 * Without its [form] it only asks for the approval (SiliconAsks.kt).
 */
class CreateModel(val resume: String?, private val start: Boolean = false, form: Boolean = true) : SeatModel() {
    private val api = seat.api

    var page by mutableIntStateOf(if (resume != null) 2 else 1)
    var name by mutableStateOf("")
        private set
    var handle by mutableStateOf("")
        private set
    var about by mutableStateOf("")
        private set
    private var touched = false
    /** In an organization: who can use it; and the end of every id there. */
    var use by mutableStateOf(Chosen())
    private val org get() = seat.repo.me.value?.org
    val end: String get() = org?.let { ".${it.orgId}" }.orEmpty()
    /** It went to the organization's owners and admins: who makes silicons in somebody's name asks when that one is signed in nowhere. */
    var asked by mutableStateOf<String?>(null)
        private set
    /** The id's own field: only for who wants another than their name gives, and when that one can't be had. */
    var idOpen by mutableStateOf(false)
        private set

    /** What a new silicon starts from; null while it is read, and where this Beetle has no Advanced yet. */
    var blueprint by mutableStateOf<Blueprint?>(null)
        private set
    var models by mutableStateOf<HomeModels?>(null)
        private set
    var setup by mutableStateOf(Setup())
    var advanced by mutableStateOf(false)
    /** The part of Advanced a refusal was about ("models", "dna", "apps"), and the mind it named. */
    var wrong by mutableStateOf<String?>(null)
        private set
    var wrongMind by mutableStateOf<String?>(null)
        private set

    /** Its creature, kept through Back and Continue: the server draws the same one from this seed. */
    var seed by mutableStateOf(Creature.newSeed())
        private set
    var photo by mutableStateOf<Uri?>(null)
        private set
    private var photoBytes: ByteArray? = null
    private var photoMime: String? = null

    var hint by mutableStateOf(SiliconId.HINT)
        private set
    var hintTone by mutableStateOf(HintTone.Plain)
        private set
    var idOk by mutableStateOf(false)
        private set
    val canContinue: Boolean get() = name.isNotBlank() && idOk

    /** The silicon once its account is there: from then on, trying again only deploys it. */
    var spec by mutableStateOf<SiliconSpec?>(null)
        private set
    var loading by mutableStateOf(resume != null)
        private set
    var loadProblem by mutableStateOf<String?>(null)
        private set

    val steps = mutableStateListOf<DeployStep>()
    var deploying by mutableStateOf(false)
        private set
    var failed by mutableStateOf(false)
        private set
    var problem by mutableStateOf<String?>(null)
        private set
    var issues by mutableStateOf<List<String>>(emptyList())
        private set
    /** Their Home has no model account yet: the way to set it up is offered. */
    var needsHome by mutableStateOf(false)
        private set

    var approval by mutableStateOf<Approval?>(null)
        private set
    /** Deployed and running: the screen opens its chat. */
    var done by mutableStateOf<SiliconSpec?>(null)
        private set
    var notice by mutableStateOf<String?>(null)
    /** Said once it is live, in place of the hello: the apps that couldn't be installed. */
    var missed: String? = null

    /** What a silicon asked for (SiliconAsks.kt) is on this form, to be changed before it is made. */
    var request by mutableStateOf<Asked?>(null)
        private set
    class Asked(val id: String, val by: String)

    private var seq = 0
    private var checking: Job? = null
    /** Nothing was refused, Beetle only didn't answer: the steps stay, and trying again goes on from there. */
    var unfinished by mutableStateOf(false)
        private set
    /** Waits for its two long requests, whatever the line does. */
    private val making = Making({ method, path, body, slow -> approved { api.request(method, path, body, slow).jsonObject } }, ::noted)

    init {
        if (resume != null) scope.launch { load(); if (start && spec != null) deploy() }
        else if (form) {
            kept?.let(::take)
            kept = null
            scope.launch {
                blueprint = runCatching { api.get("/api/blueprint").decode<Blueprint>() }.getOrNull()?.takeIf { it.minds.isNotEmpty() }
                models = seat.kept.read("home-models", HomeModels.serializer())
                runCatching { api.get("/api/home/models").decode<HomeModels>() }.getOrNull()?.let { models = it; seat.kept.write("home-models", HomeModels.serializer(), it) }
            }
        }
    }

    /** Something was filled in or chosen: it can be let go of ([startOver]). */
    val changed: Boolean get() = name.isNotBlank() || about.isNotBlank() || photo != null || setup != Setup() || use != Chosen()

    private fun take(f: Form) {
        name = f.name; handle = f.handle; about = f.about; seed = f.seed; photo = f.photo; photoBytes = f.bytes; photoMime = f.mime
        touched = f.touched; idOpen = f.idOpen; setup = f.setup; advanced = f.advanced; request = f.request; use = f.use
        onId()
    }

    /** An empty form instead, or the one they were at before a silicon's request was put on it. */
    fun startOver() {
        take(aside ?: Form(null, "", "", "", Creature.newSeed(), null, null, null, touched = false, idOpen = false, Setup(), advanced = false))
        aside = null
        settled()
        issues = emptyList(); needsHome = false
    }

    /** Left before it was made: what was filled in is there the next time. */
    override fun onCleared() {
        if (resume == null && spec == null && asked == null && changed) {
            seat.inside { kept = Form(Beetle.store.current?.accountId, name, handle, about, seed, photo, photoBytes, photoMime, touched, idOpen, setup, advanced, request, use) }
        }
    }

    private class Form(
        val owner: String?, val name: String, val handle: String, val about: String, val seed: String, val photo: Uri?, val bytes: ByteArray?, val mime: String?,
        val touched: Boolean, val idOpen: Boolean, val setup: Setup, val advanced: Boolean, val request: Asked? = null, val use: Chosen = Chosen(),
    )

    suspend fun load() {
        val h = resume ?: return
        loading = true
        loadProblem = null
        try { spec = api.get("/api/silicons/${Api.enc(h)}").decode<SiliconSpec>() } catch (e: ApiError) { loadProblem = e.saying }
        loading = false
    }

    // ---------- who it is ----------

    fun named(v: String) {
        name = v.take(60)
        if (!touched) { handle = SiliconId.slug(name); onId() }
    }

    fun handled(v: String) {
        touched = true
        handle = SiliconId.clean(v)
        onId()
    }

    fun described(v: String) { about = v.take(400) }
    fun openId() { idOpen = true }
    /** What a refusal was about was put right. */
    fun settled() { wrong = null; wrongMind = null; problem = null }

    private fun hinted(text: String, tone: HintTone = HintTone.Plain) { hint = text; hintTone = tone }

    /** The id changed: its shape is checked here, and whether it is free with Silicon Accounts, a moment after the last key. */
    private fun onId() {
        seq += 1
        idOk = false
        checking?.cancel()
        val v = handle.trim()
        when {
            // A name that gives no id (one in another alphabet, say) needs one written.
            v.isEmpty() -> { if (name.isNotBlank()) idOpen = true; hinted(if (name.isBlank()) SiliconId.HINT else "Give it an id too. It can’t be changed later.") }
            !SiliconId.valid(v) -> { if (touched) idOpen = true; hinted(if (v.length < 3) "Its id needs at least 3 letters or numbers." else SiliconId.INVALID, if (touched) HintTone.Bad else HintTone.Plain) }
            else -> {
                hinted("Checking…")
                val mine = seq
                checking = scope.launch {
                    delay(350)
                    try {
                        val r = api.get("/api/ids/available?id=${Api.enc("si:$v")}").jsonObject
                        if (mine != seq) return@launch
                        idOk = (r["available"] as? JsonPrimitive)?.booleanOrNull != false
                        if (idOk) hinted("si:$v$end is free. It can’t be changed later.", HintTone.Good) else { idOpen = true; hinted(r.str("message") ?: "si:$v$end is taken. Try another.", HintTone.Bad) }
                    } catch (e: ApiError) {
                        if (mine != seq) return@launch
                        idOk = true                                  // it is checked again when the account is made
                        hinted("Couldn’t check si:$v$end right now. It’s checked again when you create it.")
                    }
                }
            }
        }
    }

    /** Another creature; a chosen photo makes way for the creature it had. */
    fun shuffle() {
        if (photo != null) { photo = null; photoBytes = null; photoMime = null } else seed = Creature.newSeed()
        Feel.tick()
    }

    /** A photo picked instead of the creature: kept to upload once the silicon exists. */
    fun pick(context: Context, uri: Uri) {
        val mime = context.contentResolver.getType(uri)
        if (mime !in SiliconId.PHOTO_TYPES) { notice = "Use a PNG, JPEG, WebP or GIF."; return }
        val bytes = runCatching { context.contentResolver.openInputStream(uri)?.use { it.readNBytesCompat(SiliconId.PHOTO_MAX + 1) } }.getOrNull()
        if (bytes == null) { notice = "That photo can’t be read."; return }
        if (bytes.size > SiliconId.PHOTO_MAX) { notice = "That photo is over 2 MB. Choose a smaller one."; return }
        // A file that can't be drawn (cut off, or not a picture at all) isn't taken: every app would show it broken.
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        if (bounds.outWidth <= 0) { notice = "That file isn’t a photo Beetle can show."; return }
        photo = uri
        photoBytes = bytes
        photoMime = mime
    }

    fun create() {
        if (!canContinue || deploying) return
        name = name.trim()
        about = about.trim()
        settled()
        page = 2
        deploy()
    }

    /** Refused before anything was made: the form again, with why, at the part it is about. */
    private fun refused(e: ApiError) {
        val at = e.details?.str("at")
        wrong = Setup.section(at)
        wrongMind = at?.substringBefore('.')?.takeIf { it != at }
        if (wrong != null) advanced = true
        if (e.code == "exists") { idOk = false; idOpen = true; hinted(e.saying, HintTone.Bad) }
        problem = e.saying
        steps.clear()
        page = 1
    }

    /** Back to the form, from steps that stopped before its account was there. */
    fun edit() {
        if (deploying || spec != null) return
        failed = false
        problem = null
        steps.clear()
        page = 1
    }

    // ---------- deploying, with each step shown ----------

    fun deploy() {
        if (deploying) return
        deploying = true
        failed = false
        problem = null
        issues = emptyList()
        needsHome = false
        unfinished = false
        steps.clear()
        steps.addAll(STEPS.filter { (k, _) -> k != "account" || spec == null }.map { (k, label) -> DeployStep(k, label) })
        scope.launch {
            val made = run()
            deploying = false
            if (made != null) done = made else if (asked == null) failed = true
        }
    }

    private fun mark(key: String, state: StepState, detail: String? = null) {
        val at = steps.indexOfFirst { it.key == key }
        steps.forEachIndexed { i, s -> if (at >= 0 && i < at && s.state != StepState.Bad) s.state = StepState.Done }
        val step = steps.getOrNull(at) ?: return
        step.state = state
        if (detail != null) step.detail = detail
    }

    /** A word beside the step that runs; "" takes it away again. */
    private fun noted(text: String) {
        val step = steps.firstOrNull { it.state == StepState.Run } ?: return
        if (text.isNotEmpty() || step.detail == Making.TRYING) step.detail = text
    }

    private fun fail(key: String, text: String, lines: List<String> = emptyList()): SiliconSpec? {
        mark(key, StepState.Bad)
        problem = text
        issues = lines
        return null
    }

    private suspend fun run(): SiliconSpec? {
        var s = spec
        if (s == null) {
            mark("account", StepState.Run)
            try {
                val body = json(
                    "request" to request?.id, "handle" to handle, "displayName" to name, "description" to about, "timezone" to TimeZone.getDefault().id, "pfpSeed" to seed,
                    "advanced" to (setup.wire() ?: request?.let { JsonNull }),
                    "use" to if (org != null) use.wire() else null,
                )
                val got = making.account(handle + end, body)
                if (got.obj("request") != null) {
                    if (request != null) { kept = aside; aside = null }
                    asked = name
                    SiliconAsks.load()
                    return null
                }
                s = got.decode<SiliconSpec>()
            } catch (e: ApiError) {
                unfinished = Making.unfinished(e)
                if (unfinished) return fail("account", e.saying)
                needsHome = e.code == "home_not_ready"
                refused(e)
                return null
            }
            spec = s
            if (request != null) { kept = aside; aside = null }
            // The seed Beetle kept is the one its creature is drawn from (it picks another for a grey one).
            s.seed?.takeIf { it.isNotBlank() }?.let { seed = it }
            scope.launch { seat.repo.loadRail(); seat.repo.loadSilicons() }
            val bytes = photoBytes
            if (bytes != null) {
                try {
                    s = approved { api.upload("/api/silicons/${Api.enc(s!!.handle)}/photo", photoMime ?: "image/jpeg", "photo", bytes.size.toLong(), method = "PUT") { bytes.inputStream() }.decode<SiliconSpec>() }
                    spec = s
                } catch (e: ApiError) {
                    notice = "${e.message} You can add it later."
                }
            }
        }
        val made = s!!
        val base = "/api/silicons/${Api.enc(made.handle)}"
        mark("files", StepState.Run)
        val follow = scope.launch {
            api.stream("$base/events").collect { ev ->
                if (ev.type != "deploy") return@collect
                val step = ev.str("step") ?: return@collect
                if (step == "done") return@collect
                val detail = ev.str("detail").orEmpty()
                mark(step, StepState.Run, if (step == "apps" && detail.startsWith("Installing ")) detail.removePrefix("Installing ").trim().removeSuffix("…") else null)
            }
        }
        val r: JsonObject
        try {
            r = making.deploy(made.handle, if (made.stage == "deployed") made.deployedAt else null)
        } catch (e: ApiError) {
            follow.cancel()
            return fail(steps.firstOrNull { it.state == StepState.Run }?.key ?: "files", e.saying)
        }
        follow.cancel()
        if (!r.bool("ok")) {
            val lines = r.obj("check")?.arr("issues")?.mapNotNull { (it as? JsonObject)?.str("message") }.orEmpty().take(4)
            return fail("check", "Its files didn’t pass the check, so it wasn’t started.", lines)
        }
        finished()
        val missing = r.arr("apps")?.mapNotNull { it as? JsonObject }?.filter { !it.bool("ok") }?.mapNotNull { it.str("app") }.orEmpty()
        if (missing.isNotEmpty()) missed = "It’s running, but ${missing.joinToString(", ", transform = ::appName)} couldn’t be installed."
        return r.obj("silicon")?.let { runCatching { it.decode<SiliconSpec>() }.getOrNull() } ?: made
    }

    private fun finished() = steps.forEach { it.state = StepState.Done; it.detail = "" }

    // ---------- the one approval Silicon Accounts may ask for ----------

    /** Runs [block]; when Accounts needs the carbon's approval first, asks for it and runs it once more. */
    suspend fun <T> approved(block: suspend () -> T): T = try { block() } catch (e: ApiError) {
        if (e.code != "needs_account_approval" || !askApproval()) throw e
        block()
    }

    private suspend fun askApproval(): Boolean {
        val a = Approval()
        approval = a
        beginApproval()
        val ok = a.answer.await()
        a.job?.cancel()
        approval = null
        return ok
    }

    fun beginApproval() {
        val a = approval ?: return
        a.job?.cancel()
        a.problem = null
        a.code = null
        a.job = scope.launch {
            try {
                val d = api.post("/api/auth/manage/start", json()).jsonObject
                a.link = d.str("verification_uri_complete") ?: d.str("verification_uri")
                a.code = d.str("user_code")
                val until = System.currentTimeMillis() + (d.long("expires_in") ?: 600) * 1000
                val every = maxOf(2, d.long("interval") ?: 5) * 1000
                while (System.currentTimeMillis() < until) {
                    delay(every)
                    val r = try { api.post("/api/auth/manage/poll", json("handle" to d.str("handle"))).jsonObject } catch (e: ApiError) { if (e.offline) continue else throw e }
                    if (r.str("status") == "done") { a.answer.complete(true); return@launch }
                }
                a.code = null
                a.problem = "That approval expired."
            } catch (e: ApiError) {
                a.code = null
                a.problem = e.saying
            }
        }
    }

    fun closeApproval() { approval?.answer?.complete(false) }

    companion object {
        /** What was filled in and not made yet, kept while the app runs, for the account that wrote it. */
        private var kept: Form? by ownState { null }
        /** Their own form, while one a silicon asked for is on it. */
        private var aside: Form? by ownState { null }

        /** The next form opened has what a silicon asked for, as Beetle fills it in. */
        fun fill(form: JsonObject, photo: ByteArray?, file: Uri?, request: String, by: String) {
            kept?.takeIf { it.request == null }?.let { aside = it }
            val mime = photo?.let { b -> BitmapFactory.Options().apply { inJustDecodeBounds = true }.also { BitmapFactory.decodeByteArray(b, 0, b.size, it) }.outMimeType }
            val setup = Setup.of(form.obj("advanced"))
            kept = Form(
                Beetle.store.current?.accountId, form.str("name").orEmpty(), form.str("handle").orEmpty(), form.str("about").orEmpty(), form.str("seed") ?: Creature.newSeed(),
                file.takeIf { mime != null }, photo.takeIf { mime != null }, mime, touched = true, idOpen = false, setup, advanced = setup != Setup(), Asked(request, by),
            )
        }

        val STEPS = listOf("account" to "Creating its account", "files" to "Writing its files", "check" to "Checking everything", "apps" to "Installing its apps", "start" to "Starting it")
    }
}

/** InputStream.readNBytes is newer than the oldest Android this app runs on. */
private fun java.io.InputStream.readNBytesCompat(max: Int): ByteArray {
    val out = java.io.ByteArrayOutputStream()
    val buf = ByteArray(16 * 1024)
    while (out.size() < max) {
        val n = read(buf, 0, minOf(buf.size, max - out.size()))
        if (n < 0) break
        out.write(buf, 0, n)
    }
    return out.toByteArray()
}

/**
 * Making a silicon, and what comes before the first one: how they use Beetle, when nobody asked yet, and the Home it lives in.
 * In an organization who may not make one asks for it here.
 */
@Composable
fun NewSiliconScreen(screen: Screen.NewSilicon, nav: Nav) {
    val me by Beetle.repo.me.collectAsState()
    val home by Beetle.repo.home.collectAsState()
    val silicons by Beetle.repo.silicons.collectAsState()
    val none = remember(me, home, silicons) { Beetle.repo.noHome() }
    // Once the Home is there this is about the silicon, whatever is heard of the Home while it is being made.
    var past by rememberSaveable { mutableStateOf(screen.resume != null) }
    LaunchedEffect(none, home) { if (!none && home != null) past = true }
    when {
        past -> SiliconForm(screen, nav)
        me?.start != null -> ChooseScreen(nav) { nav.back() }
        me?.asks == true -> AskSiliconScreen(nav)
        none -> HomeFirstScreen(nav, "New silicon")
        else -> SiliconForm(screen, nav)
    }
}

/** "1 Your Home · 2 Your silicon", with the one they are at. */
@Composable
private fun FirstSteps(at: Int) {
    val org = Beetle.repo.me.collectAsState().value?.org
    val names = listOf(org?.let { "${it.title}’s Home" } ?: "Your Home", "Your silicon")
    Row(Modifier.fillMaxWidth().background(Ui.background).padding(horizontal = 18.dp, vertical = 10.dp).semantics(mergeDescendants = true) { contentDescription = "Step $at of 2: ${names[at - 1]}" }, verticalAlignment = Alignment.CenterVertically) {
        names.forEachIndexed { i, name ->
            val on = i + 1 == at
            val done = i + 1 < at
            if (i > 0) Box(Modifier.padding(horizontal = 10.dp).width(20.dp).height(1.dp).background(Ui.borderStrong))
            Box(Modifier.size(22.dp).clip(Shapes.avatar).background(if (on) Ui.accent else if (done) Ui.green.tint else Ui.muted), contentAlignment = Alignment.Center) {
                if (done) PhIcon(Ph.Check, size = 13.dp, tint = Ui.green.ink) else Text("${i + 1}", style = Type.small.copy(color = if (on) Color.White else Ui.textMuted, fontWeight = FontWeight(600)))
            }
            Text(name, style = Type.label.copy(color = if (on) Ui.ink else Ui.textMuted), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 8.dp).clearAndSetSemantics { })
        }
    }
}

/** The first of the two steps to a first silicon: the Home it lives in. */
@Composable
fun HomeFirstScreen(nav: Nav, title: String) {
    val me = Beetle.repo.me.collectAsState().value ?: return
    val org = me.org
    Column(Modifier.fillMaxSize().background(LocalGround.current)) {
        TopBar(title, onBack = { nav.back() })
        if (!me.can.configure) {
            Empty(Ph.HouseSimple, "${org?.title}’s Home isn’t ready", "Ask an owner or admin.", Modifier.padding(top = 40.dp)) { Button("Back", { nav.back() }, look = Look.Secondary) }
            return
        }
        FirstSteps(1)
        HomeScreen(nav, HomeFirst(
            title = if (org != null) "${org.title}’s Home" else "Your Home",
            text = if (org != null) "${org.title}’s silicons live in this Home and think with the model accounts you connect here. ${oneHome(org.title)}" else "Your silicons live in your Home and think with the model accounts you connect there.",
            make = if (org != null) "Make ${org.title}’s Home" else "Make my Home",
        ) { Beetle.repo.homeMade() })
    }
}

@Composable
private fun SiliconForm(screen: Screen.NewSilicon, nav: Nav) {
    val m: CreateModel = viewModel(key = "create:${screen.resume.orEmpty()}:${screen.visit}") { CreateModel(screen.resume, screen.start) }
    val context = LocalContext.current
    var again by remember { mutableStateOf(false) }

    LaunchedEffect(m.notice) {
        val n = m.notice ?: return@LaunchedEffect
        Toast.makeText(context, n, Toast.LENGTH_LONG).show()
        m.notice = null
    }
    // Live: its chat opens, with the list already knowing it.
    LaunchedEffect(m.done) {
        val s = m.done ?: return@LaunchedEffect
        Feel.receive()
        Beetle.repo.loadRail()
        Beetle.scope.launch { Beetle.repo.loadSilicons() }
        delay(350)                                              // the last tick is seen before the page turns
        val missed = m.missed
        Toast.makeText(context, missed ?: "${s.name} is live. Say hello.", if (missed != null) Toast.LENGTH_LONG else Toast.LENGTH_SHORT).show()
        nav.openChat("s:${s.handle}")
    }
    // One that was deployed meanwhile (from a computer, say) has nothing left to finish here.
    LaunchedEffect(m.spec?.stage, m.resume) {
        val s = m.spec ?: return@LaunchedEffect
        if (m.resume != null && s.stage == "deployed" && !m.deploying && m.done == null) nav.openChat("s:${s.handle}")
    }
    // While it is being made the page stays.
    BackHandler(enabled = m.deploying || m.done != null) { }

    m.asked?.let { AskedFor(it) { nav.back() }; return }

    Column(Modifier.fillMaxSize().background(Ui.background)) {
        val still = m.deploying || m.done != null
        TopBar(if (m.page == 1) "New silicon" else m.spec?.name ?: m.name, onBack = if (still) null else ({ nav.back() })) {
            if (m.page == 1 && m.changed) Button("Start over", { again = true }, look = Look.Ghost)
        }
        when {
            m.loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Dots() }
            m.resume != null && m.spec == null -> Empty(Ph.WarningCircle, "It can’t be read right now", m.loadProblem, Modifier.padding(top = 40.dp)) {
                Button("Try again", { Beetle.scope.launch { m.load() } }, look = Look.Secondary)
            }
            m.page == 1 -> FormPage(m, nav)
            else -> MakingPage(m, nav)
        }
    }
    if (again) AskSheet(Ph.ArrowCounterClockwise, "Start over?", "What you wrote and chose here goes.", "Start over", onYes = { again = false; m.startOver() }, onNo = { again = false })
    m.approval?.let { ApprovalSheet(it, onAgain = { m.beginApproval() }, onClose = { m.closeApproval() }) }
}

@Composable
private fun FormPage(m: CreateModel, nav: Nav) {
    val context = LocalContext.current
    val photos = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri -> if (uri != null) m.pick(context, uri) }
    Column(Modifier.fillMaxSize().imePadding()) {
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 18.dp)) {
            m.request?.let { SiliconAskedFor(it.by) { m.startOver() } }
            Spacer(Modifier.height(20.dp))
            // Its picture: the creature it will have, another one with a tap, or a photo.
            Box(Modifier.align(Alignment.CenterHorizontally).size(132.dp, 124.dp)) {
                Box(Modifier.align(Alignment.TopCenter).size(112.dp).clip(Shapes.avatar).border(1.dp, Ui.ink.copy(alpha = 0.09f), Shapes.avatar).clickable { m.shuffle() }) {
                    AnimatedContent(
                        targetState = m.photo ?: m.seed, label = "picture",
                        transitionSpec = { (fadeIn(tween(140)) + scaleIn(spring(dampingRatio = 0.6f, stiffness = 520f), initialScale = 0.82f)) togetherWith fadeOut(tween(90)) },
                    ) { shown ->
                        if (shown is Uri) AsyncImage(model = shown, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                        else CreatureFace(shown as String, 112.dp)
                    }
                }
                RoundTool(Ph.Camera, "Choose a photo", Modifier.align(Alignment.BottomStart)) { photos.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }
                RoundTool(Ph.Shuffle, "Another picture", Modifier.align(Alignment.BottomEnd)) { m.shuffle() }
            }
            Spacer(Modifier.height(18.dp))
            Labeled("Name") {
                Input(m.name, m::named, "Pebble", keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next))
            }
            if (m.idOpen) Labeled("Id") {
                Input(
                    m.handle, m::handled, "pebble", prefix = "si:", suffix = m.end.ifEmpty { null },
                    keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false, keyboardType = KeyboardType.Ascii, imeAction = ImeAction.Next),
                )
            }
            if (m.name.isNotBlank() || m.idOpen) Row(verticalAlignment = Alignment.CenterVertically) {
                val tone = when (m.hintTone) { HintTone.Good -> Ui.success; HintTone.Bad -> Ui.danger; HintTone.Plain -> Ui.textMuted }
                Text(m.hint, style = Type.small.copy(color = tone), modifier = Modifier.weight(1f).padding(start = 2.dp, top = 8.dp, bottom = 8.dp))
                if (!m.idOpen) Text("Change", style = Type.small.copy(color = Ui.accent), modifier = Modifier.clip(Shapes.control).clickable { m.openId() }.padding(horizontal = 10.dp, vertical = 8.dp))
            }
            Labeled("What is it for?") {
                Input(
                    m.about, m::described, "Helps me plan my week and keeps track of what I promised people.", lines = 3,
                    keyboard = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                )
            }
            if (m.end.isNotEmpty()) UseField(m.use, m.name.trim()) { m.use = it }
            if (m.wrong == null) m.problem?.let { Problem(it, m, nav) }
            val bp = m.blueprint
            if (m.advanced && bp != null) AdvancedParts(m, bp)
            Button("Bring one you already have", { nav.go(Screen.BringSilicon) }, Modifier.align(Alignment.CenterHorizontally).padding(top = 22.dp), look = Look.Ghost, icon = Ph.ArrowSquareIn)
            Spacer(Modifier.height(24.dp))
        }
        Row(Modifier.fillMaxWidth().navigationBarsPadding().padding(start = 8.dp, end = 18.dp, top = 12.dp, bottom = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            if (m.blueprint != null) Row(
                Modifier.clip(Shapes.control).clickable(role = Role.Button, onClickLabel = if (m.advanced) "Hide" else "Show") { Feel.tap(); m.advanced = !m.advanced }.heightIn(min = 48.dp).padding(horizontal = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Advanced", style = Type.label.copy(color = Ui.secondary))
                Spacer(Modifier.width(6.dp))
                PhIcon(if (m.advanced) Ph.CaretUp else Ph.CaretDown, size = 14.dp, tint = Ui.textMuted)
            }
            Spacer(Modifier.weight(1f))
            Button("Create", { Feel.send(); m.create() }, Modifier.width(150.dp), look = Look.Primary, big = true, enabled = m.canContinue)
        }
    }
}

@Composable
private fun Problem(text: String, m: CreateModel, nav: Nav) {
    Column(Modifier.padding(top = 14.dp).fillMaxWidth().clip(Shapes.container).background(Ui.coral.tint).padding(12.dp)) {
        Text(text, style = Type.body.copy(color = Ui.coral.ink))
        m.issues.forEach { Text(it, style = Type.small.copy(color = Ui.coral.ink), modifier = Modifier.padding(top = 6.dp)) }
    }
    if (m.needsHome) Button("Connect an AI account", { nav.settings(com.teamofsilicons.beetle.settings.SettingsPart.Home) }, Modifier.padding(top = 10.dp), look = Look.Secondary, icon = Ph.HouseSimple)
}

@Composable
private fun RoundTool(icon: String, label: String, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Box(modifier.size(38.dp).clip(Shapes.avatar).background(Ui.background).border(1.dp, Ui.border, Shapes.avatar)) {
        IconButton(icon, onClick, size = 38.dp, tint = Ui.soft, label = label)
    }
}

@Composable
internal fun Labeled(label: String, content: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(top = 14.dp)) {
        Text(label, style = Type.small.copy(color = Ui.secondary), modifier = Modifier.padding(start = 2.dp, bottom = 6.dp))
        content()
    }
}

/** Silicon UI's text box: a muted squircle; with [prefix] and [suffix] the parts of the value that are always there. [label] is what TalkBack calls it. */
@Composable
internal fun Input(value: String, onChange: (String) -> Unit, placeholder: String, prefix: String? = null, lines: Int = 1, keyboard: KeyboardOptions = KeyboardOptions.Default, suffix: String? = null, label: String? = null, actions: KeyboardActions = KeyboardActions.Default) {
    Row(Modifier.fillMaxWidth().clip(Shapes.control).background(Ui.muted).heightIn(min = if (lines > 1) (22 * lines + 22).dp else 44.dp).padding(horizontal = 12.dp, vertical = 11.dp), verticalAlignment = if (lines > 1) Alignment.Top else Alignment.CenterVertically) {
        if (prefix != null) Text(prefix, style = Type.body.copy(color = Ui.textMuted))
        Box(Modifier.weight(1f)) {
            if (value.isEmpty()) Text(placeholder, style = Type.body.copy(color = Ui.textMuted), maxLines = lines, overflow = TextOverflow.Ellipsis)
            BasicTextField(
                value = value, onValueChange = onChange, singleLine = lines == 1, maxLines = if (lines == 1) 1 else 8,
                textStyle = Type.body, cursorBrush = SolidColor(Ui.accent), keyboardOptions = keyboard, keyboardActions = actions,
                modifier = Modifier.fillMaxWidth().then(if (label != null) Modifier.semantics { contentDescription = label } else Modifier),
            )
        }
        if (suffix != null) Text(suffix, style = Type.body.copy(color = Ui.textMuted), maxLines = 1)
    }
}

/** Its account, its files and its apps being made, step by step; also where one left half made is finished. */
@Composable
private fun MakingPage(m: CreateModel, nav: Nav) {
    val home by Beetle.repo.home.collectAsState()
    val me by Beetle.repo.me.collectAsState()
    val spec = m.spec
    val name = spec?.name ?: m.name
    val id = spec?.id ?: "si:${m.handle}${m.end}"
    val about = spec?.description ?: m.about
    val accounts = home?.providers.orEmpty().flatMap { p -> p.accounts.filter { it.connected }.map { a -> a.name.ifBlank { p.name } } }.distinct()
    val shown = m.steps.isNotEmpty()

    Column(Modifier.fillMaxSize()) {
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 18.dp)) {
            Spacer(Modifier.height(20.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(72.dp).clip(Shapes.avatar).border(1.dp, Ui.ink.copy(alpha = 0.09f), Shapes.avatar)) {
                    val photo = m.photo
                    when {
                        photo != null -> AsyncImage(model = photo, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                        // One made earlier has its account's picture; a new one the creature picked for it,
                        // which is the one its account gets.
                        m.resume != null && spec != null -> Avatar(spec.who, size = 72.dp)
                        else -> CreatureFace(m.seed, 72.dp)
                    }
                }
                Spacer(Modifier.width(14.dp))
                Column(Modifier.weight(1f)) {
                    Text(name, style = Type.heading, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(id, style = Type.small)
                }
            }
            if (about.isNotBlank()) Text(about, style = Type.body.copy(color = Ui.secondary), modifier = Modifier.padding(top = 12.dp))
            if (!shown) {
                Spacer(Modifier.height(18.dp))
                Card {
                    if (m.resume != null && spec != null) ReviewApps(spec, nav)
                    ListRow("Thinks with", trailing = { Fact(if (accounts.isEmpty()) "The accounts in ${me?.homeName ?: "your Home"}" else accounts.joinToString(", ")) })
                    val org = me?.org
                    if (org != null) ListRow("Belongs to", divider = false, trailing = { Fact(org.title) }) else ListRow("Custodian", divider = false, trailing = { Fact("You") })
                }
            } else {
                Spacer(Modifier.height(18.dp))
                m.steps.forEach { StepRow(it) }
            }
            m.problem?.let { Problem(it, m, nav) }
            Spacer(Modifier.height(16.dp))
        }
        Box(Modifier.fillMaxWidth().navigationBarsPadding().padding(horizontal = 18.dp, vertical = 12.dp)) {
            when {
                m.failed -> Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button("Try again", { Feel.tap(); m.deploy() }, Modifier.fillMaxWidth(), look = Look.Primary, big = true, icon = Ph.ArrowClockwise)
                    if (m.unfinished && m.spec == null) Button("Change who it is", { m.edit() }, Modifier.fillMaxWidth(), look = Look.Ghost)
                }
                else -> Button("Finish making it", { Feel.send(); m.deploy() }, Modifier.fillMaxWidth(), look = Look.Primary, big = true, busy = m.deploying || m.done != null)
            }
        }
    }
}

@Composable
private fun Fact(text: String) {
    Text(text, style = Type.body.copy(color = Ui.textMuted), maxLines = 2, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.End, modifier = Modifier.width(190.dp))
}

@Composable
private fun StepRow(step: DeployStep) {
    Row(Modifier.fillMaxWidth().padding(vertical = 7.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(22.dp), contentAlignment = Alignment.Center) {
            when (step.state) {
                StepState.Wait -> PhIcon(Ph.Circle, size = 20.dp, tint = Ui.track)
                StepState.Run -> {
                    val turn by rememberInfiniteTransition(label = "step").animateFloat(0f, 360f, infiniteRepeatable(tween(800, easing = LinearEasing)), label = "turn")
                    PhIcon(Ph.CircleNotch, size = 20.dp, tint = Ui.accent, modifier = Modifier.rotate(turn))
                }
                StepState.Done -> PhIcon(Ph.CheckCircle, size = 20.dp, tint = Ui.success)
                StepState.Bad -> PhIcon(Ph.WarningCircle, size = 20.dp, tint = Ui.danger)
            }
        }
        Spacer(Modifier.width(12.dp))
        Text(step.label, style = Type.body.copy(color = if (step.state == StepState.Wait) Ui.textMuted else Ui.ink), modifier = Modifier.weight(1f))
        if (step.detail.isNotBlank()) Text(step.detail, style = Type.small, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
internal fun ApprovalSheet(a: Approval, onAgain: () -> Unit, onClose: () -> Unit) {
    val context = LocalContext.current
    Sheet(onClose, title = "One more approval") {
        Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            val code = a.code
            val problem = a.problem
            when {
                problem != null -> {
                    Text(problem, style = Type.body.copy(color = Ui.danger))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button("Start again", onAgain, look = Look.Primary)
                        Button("Close", onClose, look = Look.Secondary)
                    }
                }
                code == null -> Row(Modifier.padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Dots()
                    Spacer(Modifier.width(10.dp))
                    Text("Asking Silicon Accounts…", style = Type.small)
                }
                else -> {
                    Text("Making and managing your silicons needs your approval on Silicon Accounts, once. Check the code there matches.", style = Type.body.copy(color = Ui.secondary))
                    Text(
                        code, style = Type.mono.copy(fontSize = Type.heading.fontSize, lineHeight = Type.heading.lineHeight, letterSpacing = Type.heading.fontSize * 0.12f), textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth().clip(Shapes.container).background(Ui.muted).padding(vertical = 16.dp),
                    )
                    Button("Open Silicon Accounts", { a.link?.let { Links.open(context, it) } }, Modifier.fillMaxWidth(), look = Look.Primary, big = true, icon = Ph.ArrowSquareOut)
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Dots(dot = 5.dp)
                        Spacer(Modifier.width(10.dp))
                        Text("Waiting for you to approve", style = Type.small)
                    }
                }
            }
            Spacer(Modifier.height(4.dp))
        }
    }
}
