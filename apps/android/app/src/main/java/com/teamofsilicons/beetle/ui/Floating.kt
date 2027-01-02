package com.teamofsilicons.beetle.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.coerceAtLeast
import androidx.compose.ui.unit.dp

// Nothing that floats is cut off, whatever it is over: a small phone on its side with the keyboard up, half a screen, large
// words. Whatever comes up over a page gets its size and its place here: [Floating] says where, [SheetRoom] is what every
// sheet holds (Sheets.kt), and [Menu] every menu beside a button.

object Floating {
    /** Kept free around what floats. */
    val MARGIN = 8.dp

    /** How much of something [want] long there is room for. */
    fun length(want: Float, from: Float, to: Float): Float = want.coerceIn(0f, (to - from).coerceAtLeast(0f))

    /** Where something [length] long starts that would like to start [at]: moved until all of it is between [from] and [to]. What is longer than that starts at [from]. */
    fun inside(at: Float, length: Float, from: Float, to: Float): Float = if (to - length < from) from else at.coerceIn(from, to - length)
}

/** Lower than this there is no room for a list and the buttons under it: then all of a sheet scrolls, its title too. */
private val LEAST = 240.dp
/** Taller than this it scrolls, so that some of the page behind stays in sight. */
private val MOST = 640.dp

/**
 * What a sheet holds: never taller than the room there is, and what doesn't fit scrolls under its [title]. With [own] the content does
 * that itself: a list, or words that scroll over buttons which stay.
 */
@Composable
internal fun SheetRoom(title: String?, own: Boolean, content: @Composable ColumnScope.() -> Unit) = BoxWithConstraints(Modifier.fillMaxWidth()) {
    val low = maxHeight < LEAST
    val all = rememberScrollState()
    val some = rememberScrollState()
    Column(
        Modifier.fillMaxWidth().then(if (low) Modifier.verticalScroll(all) else Modifier).heightIn(max = if (!low) maxHeight else if (own) LEAST else Dp.Infinity)
            .navigationBarsPadding().padding(bottom = 12.dp),
    ) {
        if (title != null) Text(title, style = Type.title, modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp))
        if (own) content()
        else Column(Modifier.fillMaxWidth().then(if (low) Modifier else Modifier.weight(1f, fill = false).heightIn(max = MOST).verticalScroll(some)), content = content)
    }
}

/** Android's own menu with a sheet's edge, beside what it stands in. Android puts it where there is room; here it is never taller than that, and scrolls. */
@Composable
fun Menu(open: Boolean, onDismiss: () -> Unit, color: Color = Ui.background, content: @Composable ColumnScope.() -> Unit) =
    DropdownMenu(open, onDismiss, Modifier.touches().heightIn(max = menuRoom()), containerColor = color, border = BorderStroke(1.dp, if (color == Ui.background) Ui.edge else Ui.ink.copy(alpha = 0.3f)), content = content)

/**
 * So little room over the keyboard (a phone on its side, a strip of a screen) that what is being written needs all of it: what
 * stands between a chat's name and its messages goes meanwhile. (It changes when that does, not with every step of the keyboard.)
 */
@Composable
fun lowOverKeyboard(): Boolean {
    val density = LocalDensity.current
    val keys = WindowInsets.ime
    val window = LocalWindowInfo.current
    val low by remember(density, window) { derivedStateOf { keys.getBottom(density) > 0 && window.containerSize.height - keys.getBottom(density) < with(density) { 280.dp.toPx() } } }
    return low
}

/** The window without the system's bars and the keyboard, and a little air. */
@Composable
private fun menuRoom(): Dp {
    val density = LocalDensity.current
    val edges = WindowInsets.safeDrawing
    val free = LocalWindowInfo.current.containerSize.height - edges.getTop(density) - edges.getBottom(density)
    return (with(density) { free.toDp() } - Floating.MARGIN * 2).coerceAtLeast(0.dp)
}
