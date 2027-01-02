package com.teamofsilicons.beetle.ui.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.arr
import com.teamofsilicons.beetle.data.decode
import com.teamofsilicons.beetle.net.ApiError
import com.teamofsilicons.beetle.ui.Button
import com.teamofsilicons.beetle.ui.Dots
import com.teamofsilicons.beetle.ui.Look
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.jsonObject

/** One of the carbon's sticker packs (`GET /api/stickers`): Silicon DM's, the same in every client. */
@Serializable
data class StickerPack(val id: String = "", val name: String = "", val stickers: List<PackSticker> = emptyList(),
    /** Who made it ("": Silicon DM) and what they say of it; whether that is this carbon, and whether it is among their stickers. */
    val by: String = "", val about: String = "", val mine: Boolean = false, val added: Boolean = false)

@Serializable
data class PackSticker(val id: String = "", val url: String = "", val emoji: String = "")

/** The packs as last read, and the one last looked at: the sheet opens on them. */
private var kept: List<StickerPack> = emptyList()
private var lastPack: String? = null
internal fun opened(p: StickerPack) { lastPack = p.id }

/**
 * The carbon's stickers, one pack at a time. A press sends the sticker: it goes by itself, and what is written stays.
 * [onAsk], where packs can be made: a new sticker (""), or the page of the pack with this id.
 */
@Composable
internal fun ColumnScope.StickerPane(onPick: (PackSticker) -> Unit, onAsk: ((String) -> Unit)? = null) {
    var packs by remember { mutableStateOf(kept) }
    var loading by remember { mutableStateOf(kept.isEmpty()) }
    var problem by remember { mutableStateOf<String?>(null) }
    var again by remember { mutableIntStateOf(0) }
    var at by remember { mutableStateOf(lastPack) }
    LaunchedEffect(again) {
        problem = null
        try {
            packs = Beetle.api.get("/api/stickers").jsonObject.arr("items")?.map { it.decode<StickerPack>() }.orEmpty().filter { it.stickers.isNotEmpty() }
            kept = packs
        } catch (e: ApiError) {
            if (packs.isEmpty()) problem = e.saying
        }
        loading = false
    }
    val pack = packs.firstOrNull { it.id == at } ?: packs.firstOrNull()
    if (pack == null) {
        Column(Modifier.fillMaxWidth().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (loading) Dots()
            else {
                Text(problem ?: "No stickers yet.", style = Type.small)
                if (problem != null) Button("Try again", { loading = true; again++ }, look = Look.Secondary)
                else if (onAsk != null) Button("New sticker", { onAsk("") }, look = Look.Secondary, icon = Ph.Plus)
            }
        }
        return
    }
    if (packs.size > 1) Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        packs.forEach { p ->
            val on = p.id == pack.id
            Box(
                Modifier.size(48.dp).clip(Shapes.control).background(if (on) Ui.accentSubtle else Ui.background)
                    .clickable(role = Role.Tab) { at = p.id; lastPack = p.id }.semantics { contentDescription = p.name.ifBlank { "Stickers" }; selected = on }.padding(6.dp),
            ) { StickerArt(p.stickers.first().url, "", Modifier.size(36.dp)) }
        }
    }
    LazyVerticalGrid(GridCells.Adaptive(76.dp), Modifier.fillMaxWidth().weight(1f).padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        items(pack.stickers, key = { it.id }) { s ->
            Box(
                Modifier.fillMaxWidth().aspectRatio(1f).clip(Shapes.container)
                    .clickable(role = Role.Button) { onPick(s) }.semantics { contentDescription = if (s.emoji.isBlank()) "Send sticker" else "Send sticker ${s.emoji}" }.padding(8.dp),
                contentAlignment = Alignment.Center,
            ) { StickerArt(s.url, s.emoji, Modifier.fillMaxWidth().aspectRatio(1f)) }
        }
        if (onAsk != null) {
            item { More(Ph.Plus, "New") { onAsk("") } }
            item { if (pack.mine) More(Ph.PencilSimple, "Edit pack") { onAsk(pack.id) } else More(Ph.Info, "This pack") { onAsk(pack.id) } }
        }
    }
}

@Composable
private fun More(icon: String, label: String, onClick: () -> Unit) = Column(
    Modifier.fillMaxWidth().aspectRatio(1f).clip(Shapes.container).clickable(role = Role.Button, onClick = onClick),
    horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterVertically),
) { PhIcon(icon, size = 21.dp, tint = Ui.secondary); Text(label, style = Type.tiny, maxLines = 1) }

/** A sticker's picture, or what it stands for when its art can't be had. */
@Composable
internal fun StickerArt(url: String, emoji: String, modifier: Modifier = Modifier) {
    var failed by remember(url) { mutableStateOf(false) }
    if (failed && emoji.isNotBlank()) Box(modifier, contentAlignment = Alignment.Center) { Text(emoji, style = Type.bubble.copy(fontSize = 44.sp, lineHeight = 52.sp)) }
    else AsyncImage(model = Beetle.api.url(url), contentDescription = null, contentScale = ContentScale.Fit, modifier = modifier, onError = { failed = true })
}
