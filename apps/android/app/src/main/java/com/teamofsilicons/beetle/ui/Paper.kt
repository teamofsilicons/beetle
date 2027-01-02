package com.teamofsilicons.beetle.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.unit.dp
import com.teamofsilicons.beetle.open.Opener

// The list is the base, and what is open lies on it as a sheet of paper, wherever there is room for both (MainActivity.kt).
// On a phone one thing shows at a time: a chat is white from edge to edge, and pages made of cards stand on the base.

/** What a page stands on: the base, or the white of the sheet it lies on. */
val LocalGround = compositionLocalOf { Ui.canvas }

/** Whether a page's bar shows its way back: beside the list only when another page lies under it in the sheet ([Nav.under]). */
val LocalArrow = compositionLocalOf { true }

/** The place beside the chat, where there is room for a second sheet: what a document opens in instead of over the chat. */
class Beside { var opener by mutableStateOf<Opener?>(null) }
val LocalBeside = staticCompositionLocalOf<Beside?> { null }

/** A sheet of paper: [GAP] from the window's edges, or from what the system keeps there. It is clipped once, not each thing on it. [last]: nothing lies between it and the window's edge. */
@Composable
fun Modifier.paper(last: Boolean = true): Modifier = windowInsetsPadding(WindowInsets.systemBars.union(WindowInsets.displayCutout).only(if (last) WindowInsetsSides.Vertical + WindowInsetsSides.End else WindowInsetsSides.Vertical))
    .padding(top = GAP, end = GAP, bottom = GAP).consumeWindowInsets(PaddingValues(top = GAP, end = GAP, bottom = GAP))
    .clip(Shapes.container).background(Ui.background).border(1.dp, Ui.edge, Shapes.container)
private val GAP = 8.dp

/** What a sheet from below is held by, with the sheet's edge drawn over its round corners. */
@Composable
fun SheetHandle(color: Color = Ui.borderStrong, edge: Color = Ui.edge) = Box(
    Modifier.fillMaxWidth().height(20.dp).drawWithCache {
        val w = 1.dp.toPx()
        // (Longer than what is seen of it: its lower edge lies outside.)
        val line = Shapes.sheet.createOutline(Size(size.width, size.height * 3), layoutDirection, this)
        // Round the corners and a little way down the sides, where it fades.
        val fades = Brush.verticalGradient(0f to edge, 0.4f to edge, 1f to edge.copy(alpha = 0f), endY = size.height)
        onDrawBehind { clipRect { drawOutline(line, fades, style = Stroke(w * 2)) } }
    },
    contentAlignment = Alignment.Center,
) { Box(Modifier.size(36.dp, 4.dp).clip(CircleShape).background(color)) }
