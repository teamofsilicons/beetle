package com.teamofsilicons.beetle.data

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.text.Normalizer

// What a silicon's minds run on and what they are told, as the web has it (web/minds.js,
// web/model-options.js, web/model-scope.js): the words for them, whom a model change reaches, and
// what the Advanced part of a new silicon sends. Nothing here draws or asks Beetle anything.

/** What each mind of a Classic silicon does, for people who have never heard the word "isi". */
private val MIND_WORDS = mapOf(
    "intuit" to ("Talks with you" to "Reads every message and answers. Quick by default."),
    "advisor" to ("Thinks things through" to "Called in for hard questions and plans. Careful by default."),
    "worker" to ("Does the work" to "Runs tasks from start to end: files, code, the web."),
    "main" to ("Its one mind" to "Talks with you and does the work."),
)
fun mindWords(name: String): Pair<String, String> = MIND_WORDS[name] ?: (name to "One of this silicon’s minds.")

/** The kinds of work a Home picks models for, as people say them. */
val KINDS = mapOf(
    "fast" to "Fast", "code" to "Good at code", "research" to "Careful and thorough", "design" to "Good at design",
    "economy" to "Cheapest that does the job", "open-weight" to "Open models only", "general" to "General", "writing" to "Writing",
    "gpt" to "GPT", "gemini" to "Gemini", "claude" to "Claude",
)

// ---------- thinking and speed ----------

/** A missing one is the next layer's: the Home's, then the model's own. */
@Serializable
data class ModelOptions(val effort: String? = null, val fastMode: Boolean? = null) {
    val empty: Boolean get() = effort == null && fastMode == null
    fun wire(): JsonObject = json("effort" to effort, "fastMode" to fastMode)
    fun over(under: ModelOptions) = ModelOptions(effort ?: under.effort, fastMode ?: under.fastMode)
}

@Serializable
data class HomeModel(
    val address: String = "", val label: String? = null, val name: String? = null, val account: String? = null, val accountLabel: String? = null, val provider: String? = null,
    val efforts: List<String>? = null, val effectiveEfforts: Map<String, String>? = null, val supportsThinking: Boolean? = null, val supportsFastMode: Boolean? = null,
) {
    val title: String get() = label ?: name ?: address
}

/** One place a kind of work runs, in the order omni tries them. */
@Serializable
data class Stop(val address: String? = null, val label: String = "", val account: String? = null, val accountName: String? = null, val healthy: Boolean = false, val effort: String? = null, val fast: Boolean? = null)

@Serializable
data class Kind(val id: String = "", val label: String? = null, val order: List<Stop> = emptyList(), val options: ModelOptions = ModelOptions()) {
    val title: String get() = KINDS[id] ?: label ?: id
    /** Where its next chat runs: the first that has not run out, else the first. */
    val first: Stop? get() = order.firstOrNull { it.healthy } ?: order.firstOrNull()
    /** What a mind that follows it gets without saying anything itself. */
    val inherited: ModelOptions get() = options.over(ModelOptions(first?.effort, first?.fast))
}

@Serializable
data class HomeModels(val models: List<HomeModel> = emptyList(), val categories: List<Kind> = emptyList()) {
    fun kind(id: String?): Kind? = categories.firstOrNull { it.id == id }
    fun model(address: String?): HomeModel? = models.firstOrNull { it.address == address }
}

object Thinking {
    val LEVELS = linkedMapOf(
        "none" to "None", "minimal" to "Minimal", "low" to "Low", "medium" to "Medium", "high" to "High",
        "xhigh" to "Extra high", "max" to "Max", "ultra" to "Ultra", "persistent" to "Persistent",
    )
    /** Levels only a named model has; a kind of work may move to another model, which wouldn't. */
    private val NATIVE = setOf("minimal", "ultra", "persistent")

    fun levels(model: HomeModel?): List<String> = when {
        model?.supportsThinking == false -> emptyList()
        model?.efforts != null -> LEVELS.keys.filter { it in model.efforts }
        else -> LEVELS.keys.filter { it !in NATIVE }
    }
    fun fast(model: HomeModel?): Boolean = model?.supportsFastMode != false

    /** "High thinking · Fast mode", or nothing when neither is set. */
    fun summary(o: ModelOptions, model: HomeModel? = null): String = listOfNotNull(
        o.effort?.takeIf { it in LEVELS && model?.supportsThinking != false }?.let {
            val does = model?.effectiveEfforts?.get(it) ?: it
            if (does == "none") "No thinking" else "${LEVELS[does] ?: does} thinking"
        },
        if (o.fastMode == true) (if (fast(model)) "Fast mode" else "Fast unavailable") else null,
    ).joinToString(" · ")
}

// ---------- whom a model change is for ----------

@Serializable
data class FollowMind(val name: String = "", val kind: String? = null, val model: String = "", val options: ModelOptions = ModelOptions(), val follows: Boolean = false)

@Serializable
data class Follower(val handle: String = "", val id: String = "", val displayName: String? = null, val uuid: String? = null, val seed: String? = null, val pfp: String? = null, val stage: String? = null, val minds: List<FollowMind> = emptyList()) {
    val who: Who get() = Who(id = id, name = displayName?.takeIf { it.isNotBlank() } ?: id, pfp = pfp, kind = "silicon", uuid = uuid, seed = seed)
}

@Serializable
data class Followers(val silicons: List<Follower> = emptyList())

/** One of the Home's lists (GET /api/home/routing). */
@Serializable
data class HomeList(val id: String = "", val label: String? = null, val models: List<String> = emptyList(), val options: ModelOptions = ModelOptions(), val revision: String = "") {
    val title: String get() = KINDS[id] ?: label ?: id

    /** The model goes first and the rest stay behind it, for when it runs out. */
    fun change(model: String?, options: ModelOptions): JsonObject = wire(revision, if (model == null) models else listOf(model) + models.filter { it != model }, options.over(this.options))
    /** Back to what this list was, over [saved], which took its place. */
    fun undo(saved: HomeList): JsonObject = wire(saved.revision, models, options)

    private fun wire(revision: String, models: List<String>, options: ModelOptions) =
        json("lists" to mapOf(id to json("revision" to revision, "models" to models, "options" to options.wire())))
}

@Serializable
data class HomeLists(val categories: List<HomeList> = emptyList())

/** Who follows the Home for [kind], and who has a choice of their own. The one being changed always counts as following. */
fun reach(all: List<Follower>, kind: String, handle: String): Pair<List<Follower>, List<Follower>> {
    val uses = all.filter { s -> s.handle == handle || s.minds.any { it.kind == kind } }
    return uses.partition { s -> s.handle == handle || s.minds.any { it.kind == kind && it.follows } }
}

// ---------- what each mind is told ----------

/** One part of a mind's DNA: a file, words said right there, a command, or a gene. [entry] is how Beetle wrote it. */
@Serializable
data class Part(val entry: String? = null, val kind: String = "file", val path: String? = null, val text: String? = null) {
    val key: String get() = "$kind:${path ?: text.orEmpty()}"
    /** As Beetle takes it: what it wrote itself goes back untouched. */
    fun wire(): JsonElement = when {
        entry != null -> toJson(entry)
        kind == "words" -> json("words" to text.orEmpty())
        kind == "command" -> json("command" to text.orEmpty())
        else -> json("file" to path.orEmpty())
    }
    val title: String get() = when (kind) {
        "file" -> fileName(path.orEmpty())
        "words" -> text.orEmpty().lineSequence().firstOrNull().orEmpty()
        "command" -> "What a command answers"
        else -> "Gene ${text.orEmpty()}"
    }

    companion object {
        fun file(path: String) = Part(kind = "file", path = path)
        fun words(text: String) = Part(kind = "words", text = text)
        fun command(text: String) = Part(kind = "command", text = text)

        /** One as it is sent: words, a command or a file, or an entry of a silicon's own file. */
        fun sent(j: JsonElement): Part? {
            val e = (j as? JsonPrimitive)?.takeIf { it.isString }?.content
            return when {
                e == null -> (j as? JsonObject)?.let { o -> o.str("words")?.let(::words) ?: o.str("command")?.let(::command) ?: o.str("file")?.let(::file) }
                e.startsWith('"') || e.startsWith('\'') -> Part(e, "words", text = e.drop(1).dropLast(1))
                e.startsWith('!') -> Part(e, "command", text = e.drop(1).trim())
                e.startsWith("g:") -> Part(e, "gene", text = e.drop(2))
                else -> Part(e, "file", path = e)
            }
        }
    }
}

private val FILE_NAMES = mapOf(
    "prompts/silicon.md" to "Who it is", "prompts/intuit.md" to "How it talks with you", "prompts/advisor.md" to "How it thinks things through",
    "prompts/worker.md" to "How it does the work", "prompts/tools.md" to "Its tools", "memories/worker_skills.md" to "What its worker can do",
    "memories/surface.md" to "What it always remembers", "memories/creativity-algo.md" to "How to be creative", "memories/diary.md" to "Its diary",
)
/** A file by what is in it, or its own name made readable. */
fun fileName(path: String): String = FILE_NAMES[path]
    ?: path.substringAfterLast('/').replace(Regex("\\.(md|txt)$"), "").replace(Regex("[-_]+"), " ").replaceFirstChar { it.uppercase() }

/** Where a new file with this name goes, or null when the name has nothing to make one from. */
fun newFilePath(name: String): String? = Normalizer.normalize(name.trim().lowercase(), Normalizer.Form.NFKD)
    .replace(Regex("[^a-z0-9]+"), "-").trim('-').takeIf { it.isNotEmpty() }?.let { "prompts/$it.md" }

@Serializable
data class MindDna(val name: String = "", val model: String = "", val dna: List<Part> = emptyList(), val defaultDna: List<Part>? = null) {
    val changed: Boolean get() = defaultDna != null && defaultDna.map { it.key } != dna.map { it.key }
}

@Serializable
data class MindFile(val path: String = "", val kind: String? = null, val minds: List<String> = emptyList(), val text: String = "", val default: String? = null, val missing: Boolean = false)

@Serializable
data class MindGene(val id: String = "", val title: String = "", val description: String = "", val text: String? = null, val default: Boolean = false, val on: Boolean = false)

@Serializable
data class MindUndo(val waiting: Boolean = false, val at: String? = null)

@Serializable
data class MindView(
    val mode: String? = null, val stage: String? = null, val pending: Boolean = false, val revision: String? = null,
    val minds: List<MindDna> = emptyList(), val files: List<MindFile> = emptyList(), val genes: List<MindGene> = emptyList(), val added: List<MindFile> = emptyList(),
    val canUndo: MindUndo? = null,
) {
    fun file(path: String?): MindFile? = files.firstOrNull { it.path == path }
    fun mind(name: String?): MindDna? = minds.firstOrNull { it.name == name } ?: minds.firstOrNull()
}

/** One change to them: any of a mind's whole list, files' text, and the genes that are on. */
data class MindEdit(val dna: Map<String, List<Part>> = emptyMap(), val files: Map<String, String> = emptyMap(), val genes: List<String>? = null) {
    fun wire(revision: String?): JsonObject = json(
        "dna" to dna.takeIf { it.isNotEmpty() }?.mapValues { (_, parts) -> parts.map { it.wire() } },
        "files" to files.takeIf { it.isNotEmpty() }, "genes" to genes, "revision" to revision,
    )

    /** What [view] says about the parts this is for: the same before and after means nobody else changed them. */
    fun touches(view: MindView): List<Any?> = listOf(
        files.keys.map { view.file(it)?.text }, dna.keys.map { n -> view.minds.firstOrNull { it.name == n }?.dna?.map { it.key } },
        if (genes != null) view.genes.filter { it.on }.map { it.id } else null,
    )
}

// ---------- a new silicon's, kept on its form ----------

@Serializable
data class BlueprintApps(val core: List<String> = emptyList(), val default: List<String> = emptyList())

/** What a new silicon starts from (GET /api/blueprint). */
@Serializable
data class Blueprint(val minds: List<MindDna> = emptyList(), val files: List<MindFile> = emptyList(), val genes: List<MindGene> = emptyList(), val apps: BlueprintApps = BlueprintApps())

data class MindSetup(val model: String? = null, val options: ModelOptions = ModelOptions(), val dna: List<Part>? = null) {
    val empty: Boolean get() = model == null && options.empty && dna == null
}

/** What the maker changed in Advanced: only what differs from the blueprint, so Beetle's own defaults stay Beetle's. */
data class Setup(val minds: Map<String, MindSetup> = emptyMap(), val files: Map<String, String> = emptyMap(), val genes: List<String>? = null, val apps: List<String>? = null) {
    val modelsChanged: Boolean get() = minds.values.any { it.model != null || !it.options.empty }
    val dnaChanged: Boolean get() = files.isNotEmpty() || genes != null || minds.values.any { it.dna != null }

    private fun mind(name: String, change: (MindSetup) -> MindSetup): Setup {
        val next = change(minds[name] ?: MindSetup())
        return copy(minds = if (next.empty) minds - name else minds + (name to next))
    }

    /** Another model for a mind; its thinking and speed were for the one it had. */
    fun model(name: String, model: String, bp: Blueprint) = mind(name) { it.copy(model = model.takeIf { m -> m.isNotEmpty() && m != bp.minds.firstOrNull { b -> b.name == name }?.model }, options = ModelOptions()) }
    fun options(name: String, options: ModelOptions) = mind(name) { it.copy(options = options) }

    fun edit(e: MindEdit, bp: Blueprint): Setup {
        var out = this
        e.dna.forEach { (name, parts) ->
            val from = bp.minds.firstOrNull { it.name == name }?.dna.orEmpty()
            out = out.mind(name) { it.copy(dna = parts.takeIf { p -> p.map(Part::key) != from.map(Part::key) }) }
        }
        val texts = (out.files + e.files).filter { (path, text) -> bp.files.firstOrNull { it.path == path }?.text != text }
        val usual = bp.genes.filter { it.default }.map { it.id }.toSet()
        return out.copy(files = texts, genes = if (e.genes == null) out.genes else e.genes.takeIf { it.toSet() != usual })
    }

    fun apps(ids: List<String>, bp: Blueprint) = copy(apps = ids.distinct().takeIf { it.toSet() != bp.apps.default.toSet() })
    fun withoutModels() = copy(minds = minds.mapValues { it.value.copy(model = null, options = ModelOptions()) }.filterValues { !it.empty })
    fun withoutDna() = copy(minds = minds.mapValues { it.value.copy(dna = null) }.filterValues { !it.empty }, files = emptyMap(), genes = null)

    /** The blueprint with this over it, as the editor shows it. */
    fun view(bp: Blueprint): MindView {
        val list = bp.minds.map { m -> MindDna(m.name, minds[m.name]?.model ?: m.model, minds[m.name]?.dna ?: m.dna, m.dna) }
        val on = genes ?: bp.genes.filter { it.default }.map { it.id }
        val paths = (bp.files.map { it.path } + files.keys).distinct()
        return MindView(
            minds = list, genes = bp.genes.map { it.copy(on = it.id in on) },
            files = paths.map { path ->
                val from = bp.files.firstOrNull { it.path == path }
                MindFile(path, from?.kind ?: "prompt", list.filter { m -> m.dna.any { it.path == path } }.map { it.name }, files[path] ?: from?.text.orEmpty(), from?.text)
            },
        )
    }

    /** What POST /api/silicons takes as `advanced`, or null when nothing was changed. */
    fun wire(): JsonObject? = json(
        "minds" to minds.takeIf { it.isNotEmpty() }?.mapValues { (_, m) -> json("model" to m.model, "modelOptions" to m.options.takeIf { !it.empty }?.wire(), "dna" to m.dna?.map { it.wire() }) },
        "files" to files.takeIf { it.isNotEmpty() }, "genes" to genes, "apps" to apps,
    ).takeIf { it.isNotEmpty() }

    companion object {
        /** What a silicon asked for, as Beetle fills the form in with it. */
        fun of(j: JsonObject?): Setup {
            fun words(key: String) = j?.arr(key)?.mapNotNull { (it as? JsonPrimitive)?.content }
            val minds = j?.obj("minds")?.mapNotNull { (name, v) ->
                val m = v as? JsonObject ?: return@mapNotNull null
                name to MindSetup(m.str("model"), m.obj("modelOptions")?.decode<ModelOptions>() ?: ModelOptions(), m.arr("dna")?.mapNotNull(Part::sent))
            }.orEmpty().filter { !it.second.empty }.toMap()
            return Setup(minds, j?.obj("files")?.mapNotNull { (path, t) -> (t as? JsonPrimitive)?.let { path to it.content } }.orEmpty().toMap(), words("genes"), words("apps"))
        }

        /** Which part of Advanced a refusal is about (`details.at`): models, dna, apps, or nothing it can point to. */
        fun section(at: String?): String? = when {
            at == null -> null
            at == "apps" -> "apps"
            at == "prompts" || at == "genes" || at.endsWith(".dna") -> "dna"
            at == "models" || at.endsWith(".model") -> "models"
            else -> null
        }
    }
}

// ---------- what changed in a text ----------

enum class Side { Same, Gone, New }

/** Two texts line by line: what went, what came, and what stayed. */
fun lineDiff(before: String, after: String): List<Pair<Side, String>> {
    val a = if (before.isEmpty()) emptyList() else before.split('\n')
    val b = if (after.isEmpty()) emptyList() else after.split('\n')
    var from = 0
    while (from < a.size && from < b.size && a[from] == b[from]) from++
    var ea = a.size
    var eb = b.size
    while (ea > from && eb > from && a[ea - 1] == b[eb - 1]) { ea--; eb-- }
    val x = a.subList(from, ea)
    val y = b.subList(from, eb)
    val out = a.subList(0, from).mapTo(mutableListOf()) { Side.Same to it }
    if (x.size.toLong() * y.size > 1_000_000) {
        x.mapTo(out) { Side.Gone to it }
        y.mapTo(out) { Side.New to it }
    } else {
        val n = Array(x.size + 1) { IntArray(y.size + 1) }
        for (i in x.indices.reversed()) for (j in y.indices.reversed()) n[i][j] = if (x[i] == y[j]) n[i + 1][j + 1] + 1 else maxOf(n[i + 1][j], n[i][j + 1])
        var i = 0
        var j = 0
        while (i < x.size || j < y.size) when {
            i < x.size && j < y.size && x[i] == y[j] -> { out += Side.Same to x[i]; i++; j++ }
            i < x.size && (j >= y.size || n[i + 1][j] >= n[i][j + 1]) -> { out += Side.Gone to x[i]; i++ }
            else -> { out += Side.New to y[j]; j++ }
        }
    }
    a.subList(ea, a.size).mapTo(out) { Side.Same to it }
    return out
}
