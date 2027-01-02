package com.teamofsilicons.beetle.ui

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.zIndex
import com.teamofsilicons.beetle.feel.Feel

/** Where a row at [from], dragged by [by], lands among rows of these [heights]: past a row once it is over the middle of it. */
fun landing(from: Int, by: Float, heights: List<Int>): Int {
    var at = from
    var left = by
    while (left > 0 && at < heights.lastIndex && left > heights[at + 1] / 2f) { at += 1; left -= heights[at] }
    while (left < 0 && at > 0 && -left > heights[at - 1] / 2f) { at -= 1; left += heights[at] }
    return at
}

/**
 * Rows put in order by a finger: each has a handle (the modifier it is given), the others make room as
 * one passes, and [onMove] hears where it was let go. For a list short enough to be there whole.
 */
@Composable
fun <T : Any> ReorderColumn(items: List<T>, onMove: (from: Int, to: Int) -> Unit, modifier: Modifier = Modifier, row: @Composable (index: Int, item: T, handle: Modifier) -> Unit) {
    var held by remember { mutableStateOf<T?>(null) }
    var by by remember { mutableFloatStateOf(0f) }
    val heights = remember { mutableStateMapOf<T, Int>() }
    val rows by rememberUpdatedState(items)
    val moved by rememberUpdatedState(onMove)
    val from = items.indexOf(held)
    val to = if (from < 0) -1 else landing(from, by, items.map { heights[it] ?: 0 })
    Column(modifier) {
        items.forEachIndexed { i, item ->
            key(item) {
                val mine = held == item
                val room = when { from < 0 || mine -> 0; i in (from + 1)..to -> -(heights[held] ?: 0); i in to until from -> heights[held] ?: 0; else -> 0 }
                val shift by animateFloatAsState(room.toFloat(), label = "room")
                Box(
                    Modifier.zIndex(if (mine) 1f else 0f).onSizeChanged { heights[item] = it.height }
                        .graphicsLayer { translationY = if (mine) by else if (held == null) 0f else shift; shadowElevation = if (mine) 12f else 0f },
                ) {
                    row(i, item, Modifier.pointerInput(item) {
                        var was = -1
                        detectDragGestures(
                            onDragStart = { held = item; by = 0f; was = rows.indexOf(item); Feel.tick() },
                            onDragCancel = { held = null },
                            onDragEnd = {
                                val start = rows.indexOf(item)
                                val end = landing(start, by, rows.map { heights[it] ?: 0 })
                                held = null
                                if (start >= 0 && end != start) moved(start, end)
                            },
                        ) { change, delta ->
                            change.consume()
                            by += delta.y
                            val at = landing(rows.indexOf(item), by, rows.map { heights[it] ?: 0 })
                            if (at != was) { was = at; Feel.tick() }
                        }
                    })
                }
            }
        }
    }
}
