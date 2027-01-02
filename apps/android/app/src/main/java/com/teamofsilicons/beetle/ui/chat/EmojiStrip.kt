package com.teamofsilicons.beetle.ui.chat

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui

/** Stands right above the place it has, over what is there, and takes no room itself. */
private fun Modifier.above(): Modifier = layout { measurable, constraints ->
    val it = measurable.measure(constraints.copy(minHeight = 0))
    layout(it.width, 0) { it.placeRelative(0, -it.height) }
}

/**
 * What ":smi" finds, right above the box: one row of emoji, as many as fit, the rest by scrolling sideways. Without
 * names: with a real keyboard, that of the one Return takes ([chosen], else -1) stands small under it.
 */
@Composable
internal fun EmojiStrip(all: List<Suggestion>, chosen: Int, onPick: (Suggestion) -> Unit) {
    // What was there last stays while the strip fades.
    var shown by remember { mutableStateOf(all) }
    if (all.isNotEmpty() && all !== shown) shown = all
    val along = rememberLazyListState()
    LaunchedEffect(shown.map { it.id }) { along.scrollToItem(0) }
    LaunchedEffect(chosen) {
        val seen = along.layoutInfo.visibleItemsInfo.filter { it.offset >= 0 && it.offset + it.size <= along.layoutInfo.viewportEndOffset }.map { it.index }
        if (chosen >= 0 && chosen !in seen) along.scrollToItem(if (seen.isNotEmpty() && chosen > seen.last()) chosen - seen.size + 1 else chosen)
    }
    Box(Modifier.fillMaxWidth().above()) {
        AnimatedVisibility(visible = all.isNotEmpty(), enter = fadeIn(), exit = fadeOut()) {
            Column(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp).shadow(6.dp, Shapes.overlay).clip(Shapes.overlay).background(Ui.background).border(1.dp, Ui.border, Shapes.overlay)) {
                LazyRow(Modifier.fillMaxWidth(), state = along, contentPadding = PaddingValues(4.dp)) {
                    itemsIndexed(shown, key = { _, s -> s.id }) { i, s ->
                        Box(
                            Modifier.size(46.dp).clip(Shapes.control).background(if (i == chosen) Ui.accentSubtle else Color.Transparent).clickable(role = Role.Button) { onPick(s) }
                                .semantics { contentDescription = s.title.trim(':').replace('_', ' '); selected = i == chosen },
                            contentAlignment = Alignment.Center,
                        ) {
                            if (s.image != null) AsyncImage(model = s.image, contentDescription = null, modifier = Modifier.size(30.dp))
                            else Text(s.emoji.orEmpty(), style = Type.field.copy(fontSize = 27.sp, lineHeight = 34.sp), maxLines = 1)
                        }
                    }
                }
                shown.getOrNull(chosen)?.let { Text(it.title, style = Type.tiny, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 12.dp, end = 12.dp, bottom = 6.dp)) }
            }
        }
    }
}
