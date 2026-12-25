package com.teamofsilicons.beetle.ui

import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathOperation
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin

/**
 * A squircle: each corner is a quarter of a superellipse |x|⁴ + |y|⁴ = 1, which is what CSS draws
 * for `corner-shape: squircle` (superellipse(2)) and what Silicon UI's corners are everywhere.
 * Radii larger than half a side shrink to fit, as CSS shrinks them.
 */
class SquircleShape(
    private val topStart: Dp,
    private val topEnd: Dp = topStart,
    private val bottomEnd: Dp = topStart,
    private val bottomStart: Dp = topStart,
) : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline {
        val rtl = layoutDirection == LayoutDirection.Rtl
        with(density) {
            val tl = (if (rtl) topEnd else topStart).toPx()
            val tr = (if (rtl) topStart else topEnd).toPx()
            val br = (if (rtl) bottomStart else bottomEnd).toPx()
            val bl = (if (rtl) bottomEnd else bottomStart).toPx()
            return Outline.Generic(squirclePath(size, tl, tr, br, bl))
        }
    }
}

private const val STEPS = 14

/** The path of a squircle rectangle with these corner radii, in pixels. */
fun squirclePath(size: Size, tl0: Float, tr0: Float, br0: Float, bl0: Float): Path {
    val w = size.width
    val h = size.height
    val cap = min(w, h) / 2f
    val tl = min(tl0, cap)
    val tr = min(tr0, cap)
    val br = min(br0, cap)
    val bl = min(bl0, cap)
    // A point of the corner's curve: t from 0 (one edge) to 1 (the other).
    fun bend(t: Float): Pair<Float, Float> {
        val th = t * PI / 2
        return (1 - cos(th).pow(0.5)).toFloat() to (1 - sin(th).pow(0.5)).toFloat()
    }
    return Path().apply {
        moveTo(0f, tl)
        // top-left: from (0, tl) to (tl, 0)
        for (i in 1..STEPS) {
            val (a, b) = bend(i / STEPS.toFloat())
            lineTo(tl * a, tl * b)
        }
        lineTo(w - tr, 0f)
        for (i in 1..STEPS) {
            val (a, b) = bend(1 - i / STEPS.toFloat())
            lineTo(w - tr * a, tr * b)
        }
        lineTo(w, h - br)
        for (i in 1..STEPS) {
            val (a, b) = bend(i / STEPS.toFloat())
            lineTo(w - br * a, h - br * b)
        }
        lineTo(bl, h)
        for (i in 1..STEPS) {
            val (a, b) = bend(1 - i / STEPS.toFloat())
            lineTo(bl * a, h - bl * b)
        }
        close()
    }
}

object Shapes {
    val detail = SquircleShape(Ui.rDetail)
    val control = SquircleShape(Ui.rControl)
    val container = SquircleShape(Ui.rContainer)
    val overlay = SquircleShape(Ui.rOverlay)
    /** The message box and every button beside it. */
    val box = SquircleShape(Ui.rBox)
    /** As round as a squircle gets: pictures of who it is, badges, chips, tags and pills (the web's `--radius-full`). */
    val avatar = SquircleShape(999.dp)
    /** A sheet that comes up from the bottom: only its top corners are round. */
    val sheet = SquircleShape(Ui.rOverlay * 1.5f, Ui.rOverlay * 1.5f, 0.dp, 0.dp)
}

/**
 * An iMessage bubble: squircle corners, tight on the side a run of bubbles shares, and on the last
 * one of a run the tail, cut as the web's tab.css cuts it (a 17 px corner of the bubble's colour,
 * curved by a 10 px cut of the thread's).
 */
class BubbleShape(
    private val mine: Boolean,
    private val first: Boolean,
    private val last: Boolean,
    private val tail: Boolean,
    private val r: Dp = Ui.bubble,
    private val tight: Dp = Ui.bubbleTight,
) : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline = with(density) {
        val full = r.toPx()
        val small = tight.toPx()
        val outerTop = if (first) full else small
        val outerBottom = if (last) full else small
        val body = if (mine) squirclePath(size, full, outerTop, outerBottom, full) else squirclePath(size, outerTop, full, full, outerBottom)
        if (!tail || !last) return Outline.Generic(body)
        val w = size.width
        val h = size.height
        val horn = Path()
        val cut = Path()
        if (mine) {
            horn.addRoundRect(RoundRect(w - 11.dp.toPx(), h - 17.dp.toPx(), w + 6.dp.toPx(), h, bottomLeftCornerRadius = CornerRadius(14.dp.toPx(), 12.dp.toPx())))
            cut.addRoundRect(RoundRect(w + 0.5f, h - 17.dp.toPx(), w + 10.dp.toPx(), h + 0.5f, bottomLeftCornerRadius = CornerRadius(10.dp.toPx(), 10.dp.toPx())))
        } else {
            horn.addRoundRect(RoundRect(-6.dp.toPx(), h - 17.dp.toPx(), 11.dp.toPx(), h, bottomRightCornerRadius = CornerRadius(14.dp.toPx(), 12.dp.toPx())))
            cut.addRoundRect(RoundRect(-10.dp.toPx(), h - 17.dp.toPx(), -0.5f, h + 0.5f, bottomRightCornerRadius = CornerRadius(10.dp.toPx(), 10.dp.toPx())))
        }
        val tailPath = Path.combine(PathOperation.Difference, horn, cut)
        Outline.Generic(Path.combine(PathOperation.Union, body, tailPath))
    }
}
