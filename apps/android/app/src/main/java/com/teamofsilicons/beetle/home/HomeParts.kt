package com.teamofsilicons.beetle.home

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.HomeAccount
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.levelOf

private val LOGOS = mapOf("claude" to "claude", "codex" to "openai", "agy" to "antigravity", "gemini" to "gemini", "opencode" to "opencode", "pi" to "pi")

/** A provider's own mark, as on the web. */
@Composable
fun ProviderMark(id: String?, size: Dp = 20.dp) {
    val logo = LOGOS[id]
    if (logo != null) AsyncImage(model = "${Beetle.api.base}/logos/$logo.svg", contentDescription = null, modifier = Modifier.size(size))
    else PhIcon(if (id == null) Ph.ArrowsSplit else Ph.Plugs, size = size, tint = Ui.textMuted)
}

/** What is left of one account: its provider's mark inside its rings, or the mark alone when no limits are known. */
@Composable
fun UsageRings(a: HomeAccount, provider: String?, size: Dp = 30.dp, modifier: Modifier = Modifier) {
    val rings = a.rings
    val unit = size / 30
    Box(modifier.size(size).clearAndSetSemantics { contentDescription = a.usageWords }, contentAlignment = Alignment.Center) {
        if (rings.isNotEmpty()) Canvas(Modifier.fillMaxSize()) {
            rings.forEachIndexed { i, ring ->
                val across = (unit * if (rings.size == 1 || i == 1) 26.6f else 18.8f).toPx()
                val thick = (unit * 2.7f).toPx()
                val at = Offset((this.size.width - across) / 2, (this.size.height - across) / 2)
                val ink = levelOf(ring.left)?.fill ?: Ui.accent
                // What is used up stays a light tint of the same colour, so that an empty ring is still seen as one.
                drawArc(ink.copy(alpha = 0.22f), 0f, 360f, false, at, Size(across, across), style = Stroke(thick))
                if (ring.left > 0) drawArc(ink, -90f, 3.6f * ring.left.coerceAtMost(100), false, at, Size(across, across), style = Stroke(thick, cap = StrokeCap.Round))
            }
        }
        ProviderMark(provider, unit * if (rings.isEmpty()) 20f else if (rings.size == 1) 15f else 11.5f)
    }
}

/** A line in a tint, over a page or in a card. */
@Composable
fun Note(text: String, tone: Ui.Tone, modifier: Modifier = Modifier) =
    Text(text, style = Type.body.copy(color = tone.ink), modifier = modifier.fillMaxWidth().clip(Shapes.container).background(tone.tint).padding(12.dp))

/** The body of a page: one column that scrolls, no wider than reads well. */
@Composable
fun PageBody(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Column(modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 14.dp).navigationBarsPadding(), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.widthIn(max = 640.dp).fillMaxWidth().padding(bottom = 32.dp)) { content() }
    }
}

/** A step of several: its number, what it is, and what there is to press. */
@Composable
fun StepOf(n: Int, title: String, content: @Composable () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
        Box(Modifier.size(26.dp).clip(Shapes.avatar).background(Ui.accentSubtle).clearAndSetSemantics { }, contentAlignment = Alignment.Center) { Text("$n", style = Type.small.copy(color = Ui.accentStrong)) }
        Column(Modifier.weight(1f).padding(start = 12.dp, top = 3.dp)) { Text(title, style = Type.label); content() }
    }
}
