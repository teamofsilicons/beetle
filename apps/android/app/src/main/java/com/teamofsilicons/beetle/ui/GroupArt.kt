package com.teamofsilicons.beetle.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.core.graphics.createBitmap
import com.teamofsilicons.beetle.data.Who
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream

// A group's picture: a photo, an emoji on a colour, or one of Beetle's creatures. The same choices, colours and sizes
// in every Beetle app (web/group.js pictureDialog).

object GroupArt {
    private const val SIDE = 512
    /** What an emoji stands on. */
    val colours = listOf("blue" to 0xFFD5E4FD, "violet" to 0xFFE3DAFF, "green" to 0xFFCFF3E5, "amber" to 0xFFFBE8C2, "orange" to 0xFFFDE0C8, "coral" to 0xFFFCD8D5, "rose" to 0xFFFCD7E8, "grey" to 0xFFE8E8E8)
    val emoji = listOf("🏕️", "⛵", "🏠", "🎉", "🍕", "☕", "⚽", "🎸", "🎮", "📚", "💼", "🚀", "💡", "🛠️", "🌱", "🌊", "🔥", "⭐", "❤️", "🐝", "🐞", "🦊", "🐼", "🌈")
    private val TONES = listOf("blue", "violet", "green", "orange", "rose", "amber", "coral")

    /** The one a group begins with: the tone it is drawn in while it has no picture ([toneOf]). */
    fun colourOf(cid: String): Int {
        val name = TONES[Ui.tones.indexOf(toneOf(cid))]
        return colours.indexOfFirst { it.first == name }
    }

    /** An emoji in the middle of its colour, a little over half as tall as the picture: a PNG. */
    fun drawn(e: String, on: Long): ByteArray {
        val out = createBitmap(SIDE, SIDE)
        val pen = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply { textSize = SIDE * 0.52f }
        val box = Rect().also { pen.getTextBounds(e, 0, e.length, it) }
        Canvas(out).apply {
            drawColor(on.toInt())
            drawText(e, (SIDE - box.width()) / 2f - box.left, (SIDE - box.height()) / 2f - box.top, pen)
        }
        return ByteArrayOutputStream().also { out.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
    }

    /** A photo as it is sent. A GIF that is small already goes as it is, so it still moves. */
    fun photo(context: Context, uri: Uri): Pair<ByteArray, String>? {
        if (context.contentResolver.getType(uri) == "image/gif") {
            val whole = runCatching { context.contentResolver.openInputStream(uri)?.use { it.readBytes() } }.getOrNull()
            if (whole != null && whole.size < 2_000_000) return whole to "image/gif"
        }
        return groupPicture(context, uri)?.let { it to "image/jpeg" }
    }

    /** The last emoji typed, whole (a flag, or a person with a skin colour, is several characters). */
    fun last(text: String): String? {
        val all = mutableListOf<String>()
        var i = 0
        var joined = false
        while (i < text.length) {
            val cp = text.codePointAt(i)
            val s = String(Character.toChars(cp))
            val flag = cp in 0x1F1E6..0x1F1FF
            when {
                // What belongs to the one before it: a joiner, a colour of skin, how it is drawn, a key's ring.
                all.isNotEmpty() && (joined || cp == 0x200D || cp == 0xFE0F || cp == 0x20E3 || cp in 0x1F3FB..0x1F3FF || cp in 0xE0020..0xE007F) -> all[all.lastIndex] += s
                // A flag is two letters.
                flag && all.isNotEmpty() && all.last().let { it.length == 2 && it.codePointAt(0) in 0x1F1E6..0x1F1FF } -> all[all.lastIndex] += s
                else -> all += s
            }
            joined = cp == 0x200D
            i += Character.charCount(cp)
        }
        return all.lastOrNull { e ->
            val cp = e.codePointAt(0)
            cp >= 0x1F000 || cp in 0x2600..0x27BF || cp in 0x2B00..0x2BFF || cp in 0x2300..0x23FF || e.endsWith('\uFE0F') || e.endsWith('\u20E3')
        }
    }
}

@Composable
fun GroupPictureSheet(g: GroupModel, done: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var kind by remember { mutableStateOf("photo") }
    var photo by remember { mutableStateOf<Pair<ByteArray, String>?>(null) }
    var emoji by remember { mutableStateOf(GroupArt.emoji[0]) }
    var any by remember { mutableStateOf("") }
    var colour by remember { mutableStateOf(GroupArt.colourOf(g.cid)) }
    var seeds by remember { mutableStateOf(List(8) { Creature.newSeed() }) }
    var seed by remember { mutableStateOf(seeds[0]) }
    val busy = g.busy == "picture"
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) scope.launch {
            val got = withContext(Dispatchers.IO) { GroupArt.photo(context, uri) }
            if (got == null) Told.say("That file isn’t a photo Beetle can show.") else photo = got
        }
    }
    Sheet({ if (!busy) done() }, title = "Group picture") {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
            val face = Modifier.size(112.dp).clip(Shapes.avatar).border(1.dp, Ui.ink.copy(alpha = 0.09f), Shapes.avatar)
            val own = photo
            when {
                kind == "emoji" -> Box(face.background(Color(GroupArt.colours[colour].second)), contentAlignment = Alignment.Center) { Emoji(emoji, 58) }
                kind == "made" -> CreatureFace(seed, 112.dp, face)
                own != null -> remember(own) { BitmapFactory.decodeByteArray(own.first, 0, own.first.size)?.asImageBitmap() }?.let { Image(it, null, face, contentScale = ContentScale.Crop) }
                else -> Avatar(Who(id = g.cid, name = g.info?.title.orEmpty(), pfp = g.info?.pfp), size = 112.dp, group = true)
            }
            Segmented(listOf("photo" to "Photo", "emoji" to "Emoji", "made" to "Creature"), kind, Modifier.fillMaxWidth(), stretch = true, plain = true) { kind = it }
            Column(Modifier.fillMaxWidth().heightIn(min = 190.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                when (kind) {
                    "photo" -> Column(
                        Modifier.fillMaxWidth().height(130.dp).clip(Shapes.container).background(Ui.muted).border(1.dp, Ui.borderStrong, Shapes.container)
                            .clickable(role = Role.Button) { pick.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
                        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
                    ) {
                        PhIcon(Ph.Image, size = 24.dp, tint = Ui.accentStrong)
                        Spacer(Modifier.height(6.dp))
                        Text(if (photo == null) "Choose a photo" else "Choose another photo", style = Type.label)
                    }
                    "emoji" -> {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            GroupArt.colours.forEachIndexed { i, (name, hex) ->
                                Box(Modifier.size(38.dp).clip(CircleShape).clickable { colour = i }.border(2.dp, if (i == colour) Ui.accent else Color.Transparent, CircleShape).padding(5.dp).clip(CircleShape).background(Color(hex)).border(1.dp, Ui.ink.copy(alpha = 0.1f), CircleShape)
                                    .semantics { contentDescription = name.replaceFirstChar { it.uppercase() }; selected = i == colour })
                            }
                        }
                        GroupArt.emoji.chunked(8).forEach { row ->
                            Row(Modifier.fillMaxWidth()) {
                                row.forEach { e -> Box(Modifier.weight(1f).height(40.dp).clip(Shapes.control).background(if (e == emoji) Ui.accentSubtle else Color.Transparent).clickable { emoji = e; any = "" }, contentAlignment = Alignment.Center) { Emoji(e, 24) } }
                            }
                        }
                        Field(any, { t -> val e = GroupArt.last(t); any = e ?: t.take(8); if (e != null) emoji = e }, "Any emoji", icon = Ph.Smiley)
                    }
                    else -> {
                        seeds.chunked(4).forEach { row ->
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                                row.forEach { s -> Box(Modifier.size(70.dp).clip(CircleShape).clickable { seed = s }.border(2.dp, if (s == seed) Ui.accent else Color.Transparent, CircleShape).padding(5.dp).semantics { contentDescription = "A creature"; selected = s == seed }) { CreatureFace(s, 60.dp, Modifier.size(60.dp).clip(Shapes.avatar)) } }
                            }
                        }
                        Button("Show others", { seeds = List(8) { Creature.newSeed() }; seed = seeds[0] }, look = Look.Secondary, icon = Ph.Shuffle)
                    }
                }
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (!g.info?.pfp.isNullOrBlank()) Button("Remove", { scope.launch { if (g.noPicture()) done() } }, look = Look.Ghost, enabled = !busy)
                Spacer(Modifier.weight(1f))
                Button("Cancel", done, look = Look.Secondary, enabled = !busy)
                Button("Save", {
                    scope.launch {
                        val ok = when (kind) {
                            "emoji" -> g.picture(withContext(Dispatchers.Default) { GroupArt.drawn(emoji, GroupArt.colours[colour].second) }, "image/png")
                            "made" -> g.picture(seed)
                            else -> photo?.let { g.picture(it.first, it.second) } == true
                        }
                        if (ok) done()
                    }
                }, look = Look.Accent, busy = busy, enabled = kind != "photo" || photo != null)
            }
        }
    }
}

/** An emoji as big as [size] dp, whatever the phone's own size of words is. */
@Composable
private fun Emoji(e: String, size: Int) = Text(e, style = TextStyle(fontSize = with(LocalDensity.current) { size.dp.toSp() }))
