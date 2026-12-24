package com.teamofsilicons.beetle.ui.chat

// Where things sit when a message is pressed and held (ui/chat/MessageLift.kt draws it): the part
// that can be tried without a phone. All in pixels, down from the top of the room there is.

/** One thing a held message's card offers. A new [group] starts after a wider line; [danger] is red. */
data class MenuItem(val icon: String, val label: String, val danger: Boolean = false, val group: Int = 0, val run: () -> Unit)

/**
 * A held message, settled: the emoji bar's top, the bubble's top and how much of its height shows
 * (a very tall one is shown from its top), the card's top and the height the card may take.
 */
data class Lifted(val bar: Float, val bubble: Float, val shown: Float, val card: Float, val cardHeight: Float)

object Lift {
    /**
     * The bubble stays where it was pressed ([bubbleTop], [bubbleHeight]) unless the [bar] above it
     * or the [card] under it would leave the room ([top] to [bottom]): then it moves just far enough.
     * When all three cannot fit, the bubble gives way first, down to [least] of it, then the card
     * (which scrolls). [bar] 0: there is no emoji bar, and no gap for one.
     */
    fun place(top: Float, bottom: Float, bubbleTop: Float, bubbleHeight: Float, bar: Float, card: Float, gap: Float, least: Float): Lifted {
        val room = (bottom - top).coerceAtLeast(0f)
        val above = if (bar > 0f) bar + gap else 0f
        val keep = minOf(least, bubbleHeight)
        val cardHeight = minOf(card, (room - above - gap - keep).coerceAtLeast(0f))
        val shown = minOf(bubbleHeight, (room - above - gap - cardHeight).coerceAtLeast(keep))
        val highest = top + above
        val lowest = bottom - gap - cardHeight - shown
        val y = if (lowest < highest) highest else bubbleTop.coerceIn(highest, lowest)
        return Lifted(bar = y - above, bubble = y, shown = shown, card = y + shown + gap, cardHeight = cardHeight)
    }

    /** Where a bar or card [width] wide starts: at the bubble's own side ([mine]: its right edge), kept inside [left]..[right]. */
    fun side(mine: Boolean, bubbleLeft: Float, bubbleRight: Float, width: Float, left: Float, right: Float): Float {
        val x = if (mine) bubbleRight - width else bubbleLeft
        return if (right - width < left) left else x.coerceIn(left, right - width)
    }
}
