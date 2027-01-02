package com.teamofsilicons.beetle.ui.chat

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Paint
import android.graphics.RectF
import android.net.Uri
import android.os.Build
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.graphics.createBitmap
import androidx.core.graphics.scale
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.arr
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.net.Api
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.AskSheet
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Dots
import com.teamofsilicons.beetle.ui.Emojis
import com.teamofsilicons.beetle.ui.Field
import com.teamofsilicons.beetle.ui.IconButton
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.PlainBackground
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Sheet
import com.teamofsilicons.beetle.ui.StickerFrame
import com.teamofsilicons.beetle.ui.Toggle
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import java.io.ByteArrayOutputStream
import java.util.UUID
import kotlin.math.max
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject

private val USUAL = listOf("😀", "😂", "😍", "👍", "❤️", "🎉", "😢", "😡", "🔥", "🙏", "👋", "😴")
private val STRONG = Type.label

/** A picture the right way up and no larger than there is use for, and the same without its background where that is plain. */
private class Picture(val whole: Bitmap, val cut: Bitmap?)

private fun open(context: Context, uri: Uri): Picture? = runCatching {
    val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return null
    val read = if (Build.VERSION.SDK_INT >= 28) ImageDecoder.decodeBitmap(ImageDecoder.createSource(java.nio.ByteBuffer.wrap(bytes))) { d, info, _ ->
        d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        val by = minOf(1f, 1024f / max(info.size.width, info.size.height))
        d.setTargetSize((info.size.width * by).roundToInt().coerceAtLeast(1), (info.size.height * by).roundToInt().coerceAtLeast(1))
    } else BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.let { b -> val by = minOf(1f, 1024f / max(b.width, b.height)); b.scale((b.width * by).roundToInt().coerceAtLeast(1), (b.height * by).roundToInt().coerceAtLeast(1)) } ?: return null
    val whole = read.copy(Bitmap.Config.ARGB_8888, false)
    val px = IntArray(whole.width * whole.height).also { whole.getPixels(it, 0, whole.width, 0, 0, whole.width, whole.height) }
    if (!PlainBackground.clear(px, whole.width, whole.height)) return Picture(whole, null)
    val (l, t, w, h) = PlainBackground.ink(px, whole.width, whole.height)
    Picture(whole, Bitmap.createBitmap(px, t * whole.width + l, whole.width, w, h, Bitmap.Config.ARGB_8888))
}.getOrNull()

private fun png(b: Bitmap, f: StickerFrame): ByteArray {
    val side = StickerFrame.SIDE.toInt()
    val out = createBitmap(side, side)
    android.graphics.Canvas(out).drawBitmap(b, null, RectF(f.left, f.top, f.left + f.width, f.top + f.height), Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG))
    return ByteArrayOutputStream().also { out.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
}

/** Both sheets: [ask] is the pack to look at, or "" for a new sticker. [onMade]: one was made on its own, in this pack. */
@Composable
internal fun StickerDesk(ask: String, onMade: (StickerPack) -> Unit, onDismiss: () -> Unit) {
    var into by remember(ask) { mutableStateOf<StickerPack?>(null) }
    val now = into
    when {
        ask.isEmpty() -> StickerMaker(null, { opened(it); onMade(it) }, onDismiss)
        now != null -> StickerMaker(now, { into = null }, { into = null })
        else -> PackSheet(ask, { into = it }, onDismiss)
    }
}

// ---------- one sticker ----------

/** A sticker from a picture: moved and sized in its square, its background taken out where it is plain, the emoji it stands for, and its pack (web/stickers.js). */
@Composable
private fun StickerMaker(into: StickerPack?, onDone: (StickerPack) -> Unit, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var picture by remember { mutableStateOf<Picture?>(null) }
    var clear by remember { mutableStateOf(false) }
    var frame by remember { mutableStateOf(StickerFrame(1f, 1f)) }
    var emoji by remember { mutableStateOf("") }
    var q by remember { mutableStateOf("") }
    var found by remember { mutableStateOf(USUAL) }
    var mine by remember { mutableStateOf<List<StickerPack>>(emptyList()) }
    var pack by remember { mutableStateOf(into?.id.orEmpty()) }
    var name by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    // One sticker, however often sending it is tried.
    var once by remember { mutableStateOf(UUID.randomUUID().toString()) }
    val now = picture?.let { if (clear) it.cut ?: it.whole else it.whole }
    fun say(words: String) = Toast.makeText(context, words, Toast.LENGTH_LONG).show()
    fun settle(p: Picture, cut: Boolean) { clear = cut && p.cut != null; val b = if (clear) p.cut!! else p.whole; frame = StickerFrame.of(b.width, b.height, clear) }

    val photos = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) scope.launch {
            val p = withContext(Dispatchers.Default) { open(context, uri) }
            if (p == null) say("That picture can’t be read.") else { picture = p; once = UUID.randomUUID().toString(); settle(p, true) }
        }
    }
    val choose = { photos.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }
    LaunchedEffect(Unit) {
        if (into == null) runCatching { Beetle.api.get("/api/stickers").jsonObject.arr("items")?.map { it.decode<StickerPack>() }.orEmpty().filter { it.mine } }.onSuccess { mine = it; if (name.isBlank()) pack = it.firstOrNull()?.id.orEmpty() }
    }
    LaunchedEffect(q) { found = if (q.isBlank()) USUAL else runCatching { Emojis.all().search(q, 24).map { it.emoji } }.getOrDefault(emptyList()) }

    Sheet(onDismiss, title = into?.let { "New sticker in ${it.name}" } ?: "New sticker") {
        Column(Modifier.fillMaxWidth().weight(1f, fill = false).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                if (now == null) Column(
                    Modifier.size(220.dp).clip(Shapes.container).border(1.dp, Ui.border, Shapes.container).clickable(role = Role.Button, onClick = choose),
                    horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterVertically),
                ) { PhIcon(Ph.Image, size = 30.dp, tint = Ui.textMuted); Text("Choose a picture", style = STRONG) }
                else {
                    val drawn = remember(now) { now.asImageBitmap() }
                    Canvas(
                        Modifier.size(220.dp).clip(Shapes.container).border(1.dp, Ui.border, Shapes.container).semantics { contentDescription = "Your sticker. Drag to move it, pinch to size it." }
                            .pointerInput(now) { detectTransformGestures { _, pan, zoom, _ -> val k = StickerFrame.SIDE / size.width; frame = frame.zoomed(frame.zoom * zoom).let { it.moved(it.x + pan.x * k, it.y + pan.y * k) } } },
                    ) {
                        // What is clear in it shows as squares, as in a picture editor.
                        drawRect(Ui.background)
                        val s = 10.dp.toPx()
                        for (y in 0..(size.height / s).toInt()) for (x in 0..(size.width / s).toInt()) if ((x + y) % 2 == 0) drawRect(Ui.muted, Offset(x * s, y * s), Size(s, s))
                        val k = size.width / StickerFrame.SIDE
                        drawImage(drawn, dstOffset = IntOffset((frame.left * k).roundToInt(), (frame.top * k).roundToInt()), dstSize = IntSize((frame.width * k).roundToInt(), (frame.height * k).roundToInt()), filterQuality = FilterQuality.High)
                    }
                }
            }
            picture?.let { p ->
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    PhIcon(Ph.Minus, size = 15.dp, tint = Ui.textMuted)
                    Slider(frame.zoom, { frame = frame.zoomed(it) }, Modifier.weight(1f).semantics { contentDescription = "Size" }, valueRange = 1f..StickerFrame.MOST, colors = SliderDefaults.colors(thumbColor = Ui.accent, activeTrackColor = Ui.accent, inactiveTrackColor = Ui.muted))
                    PhIcon(Ph.Plus, size = 15.dp, tint = Ui.textMuted)
                    Button("Another", choose, look = Look.Secondary)
                }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Take out the background", style = STRONG)
                        if (p.cut == null) Text("Only a plain background can be taken out here.", style = Type.tiny)
                    }
                    Toggle(clear, { settle(p, it) }, enabled = p.cut != null)
                }
            }
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(Modifier.fillMaxWidth()) { Text("What it stands for", style = STRONG, modifier = Modifier.weight(1f)); Text(emoji, style = Type.body.copy(fontSize = 20.sp)) }
                Field(q, { q = it }, "Happy, tired, yes…", icon = Ph.MagnifyingGlass)
                Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())) {
                    found.forEach { e ->
                        Box(Modifier.size(46.dp).clip(Shapes.control).background(if (e == emoji) Ui.accentSubtle else Color.Transparent).clickable(role = Role.Button) { emoji = if (e == emoji) "" else e }.semantics { selected = e == emoji }, contentAlignment = Alignment.Center) {
                            Text(e, style = Type.field.copy(fontSize = 26.sp, lineHeight = 33.sp), maxLines = 1)
                        }
                    }
                }
            }
            if (into == null) Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Pack", style = STRONG)
                if (mine.isNotEmpty()) Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    (mine.map { it.id to it.name } + ("" to "A new pack")).forEach { (id, label) ->
                        val on = id == pack
                        Text(label, style = Type.small.copy(color = if (on) Ui.accentStrong else Ui.secondary, fontWeight = FontWeight(if (on) 600 else 500)), modifier = Modifier.clip(Shapes.avatar).background(if (on) Ui.accentSubtle else Ui.muted).clickable(role = Role.Tab) { pack = id }.semantics { selected = on }.padding(horizontal = 12.dp, vertical = 7.dp))
                    }
                }
                if (pack.isEmpty()) Field(name, { name = it.take(64) }, "Name of the pack")
            }
            Button("Add sticker", {
                when {
                    now == null -> say("Choose a picture first.")
                    pack.isEmpty() && name.isBlank() -> say("Give the pack a name.")
                    else -> scope.launch {
                        busy = true
                        try {
                            val bytes = withContext(Dispatchers.Default) { png(now, frame) }
                            val path = if (pack.isEmpty()) "/api/sticker-packs?name=${Api.enc(name.trim())}&" else "/api/sticker-packs/${Api.enc(pack)}/stickers?"
                            packOf(Beetle.api.upload("${path}emoji=${Api.enc(emoji)}&once=$once", "image/png", "sticker.png", bytes.size.toLong()) { bytes.inputStream() })?.let(onDone)
                        } catch (e: ApiError) { say(e.saying) } finally { busy = false }
                    }
                }
            }, Modifier.fillMaxWidth(), busy = busy, big = true)
        }
    }
}

private fun packOf(j: JsonElement): StickerPack? = (j.jsonObject["pack"] as? JsonObject)?.decode<StickerPack>()

// ---------- a pack ----------

/** A pack's stickers, who made it, and what may be done with it: one of the carbon's own is changed here, anybody else's added to theirs or taken off. */
@Composable
private fun PackSheet(id: String, onMore: (StickerPack) -> Unit, onDismiss: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var pack by remember { mutableStateOf<StickerPack?>(null) }
    var name by remember { mutableStateOf("") }
    var problem by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var deleting by remember { mutableStateOf(false) }
    val at = "/api/sticker-packs/${Api.enc(id)}"
    fun take(p: StickerPack?) { if (p != null) { pack = p; name = p.name } }
    fun run(what: suspend () -> StickerPack?) {
        if (busy) return
        busy = true
        scope.launch { try { take(what()) } catch (e: ApiError) { Toast.makeText(context, e.saying, Toast.LENGTH_LONG).show() } finally { busy = false } }
    }
    LaunchedEffect(id) { try { take(packOf(Beetle.api.get(at))) } catch (e: ApiError) { problem = if (e.status == 404) "This pack is gone: whoever made it deleted it." else e.saying } }

    Sheet(onDismiss, title = "Sticker pack") {
        val p = pack
        if (p == null) { Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) { problem?.let { Text(it, style = Type.body) } ?: Dots() }; return@Sheet }
        Column(Modifier.fillMaxWidth().weight(1f, fill = false).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (p.mine) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Field(name, { name = it.take(64) }, "Name of the pack", Modifier.weight(1f))
                    if (name.isNotBlank() && name.trim() != p.name) Button("Rename", { run { packOf(Beetle.api.patch(at, buildJsonObject { put("name", JsonPrimitive(name.trim())) })) } }, look = Look.Secondary, busy = busy)
                } else Text(p.name, style = Type.title)
                Text("${p.stickers.size} ${if (p.stickers.size == 1) "sticker" else "stickers"} · ${if (p.mine) "made by you" else "by ${p.by.ifBlank { "Silicon DM" }}"}", style = Type.small)
                if (p.about.isNotBlank()) Text(p.about, style = Type.body)
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (p.mine) Column(
                    Modifier.size(80.dp).clip(Shapes.container).border(1.dp, Ui.border, Shapes.container).clickable(role = Role.Button) { onMore(p) }.semantics { contentDescription = "Add a sticker" },
                    horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
                ) { PhIcon(Ph.Plus, size = 20.dp, tint = Ui.secondary); Text("Add", style = Type.small) }
                p.stickers.forEach { s ->
                    Box(Modifier.size(80.dp).semantics { contentDescription = "Sticker ${s.emoji}".trim() }) {
                        Box(Modifier.fillMaxSize().clip(Shapes.container).background(Ui.muted).padding(8.dp), contentAlignment = Alignment.Center) { StickerArt(s.url, s.emoji, Modifier.fillMaxSize()) }
                        Text(s.emoji, style = Type.body.copy(fontSize = 13.sp, lineHeight = 17.sp), modifier = Modifier.align(Alignment.BottomStart).padding(5.dp))
                        // A pack keeps one sticker at least: the last goes with the pack.
                        if (p.mine && p.stickers.size > 1) IconButton(Ph.X, { run { packOf(Beetle.api.delete("$at/stickers/${Api.enc(s.id)}")) } }, Modifier.align(Alignment.TopEnd).padding(3.dp), tint = Color.White, size = 24.dp, background = Ui.ink, label = "Take it out", shape = CircleShape)
                    }
                }
            }
            if (p.mine) Button("Delete pack", { deleting = true }, look = Look.Danger, icon = Ph.Trash)
            else if (p.added) Button("Take off my stickers", { run { Beetle.api.delete("/api/stickers/${Api.enc(id)}"); p.copy(added = false) } }, look = Look.Secondary, busy = busy)
            else Button("Add to my stickers", { run { packOf(Beetle.api.put("/api/stickers/${Api.enc(id)}", buildJsonObject { })) } }, icon = Ph.Plus, busy = busy)
        }
    }
    if (deleting) AskSheet(Ph.Trash, "Delete ${pack?.name}?", "Everybody who added it loses it too. Stickers already sent stay in their chats.", "Delete pack", { deleting = false; run { Beetle.api.delete(at); onDismiss(); null } }, { deleting = false })
}
