package com.teamofsilicons.beetle.ui

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.StartOffset
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.keyframes
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.data.Doing
import com.teamofsilicons.beetle.data.whileIn
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map

/** A Phosphor icon: a character of the icon font (see [Ph] and [PhFill]). */
@Composable
fun PhIcon(icon: String, size: Dp = 20.dp, tint: Color = Ui.ink, fill: Boolean = false, modifier: Modifier = Modifier) {
    val px = size.value.sp
    Text(
        icon,
        modifier = modifier.clearAndSetSemantics { },          // a character of the icon font: nothing to read out
        style = TextStyle(fontFamily = if (fill) PhosphorFill else Phosphor, fontSize = px, lineHeight = px, color = tint, letterSpacing = TextUnit.Unspecified),
    )
}

enum class Look { Primary, Accent, Secondary, Ghost, Danger }

/** Silicon UI's button: a squircle at the control radius, flat colour, a step darker when pressed. */
@Composable
fun Button(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    look: Look = Look.Primary,
    icon: String? = null,
    enabled: Boolean = true,
    busy: Boolean = false,
    big: Boolean = false,
    shape: Shape = Shapes.control,
) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val (bg, fg, edge) = when (look) {
        Look.Primary -> Triple(if (pressed) Color(0xFF0D0D0D) else Ui.primary, Color.White, null)
        Look.Accent -> Triple(if (pressed) Ui.accentStrong else Ui.accent, Color.White, null)
        Look.Secondary -> Triple(if (pressed) Ui.pressed else Ui.background, Ui.ink, Ui.border)
        Look.Ghost -> Triple(if (pressed) Ui.pressed else Color.Transparent, Ui.ink, null)
        Look.Danger -> Triple(if (pressed) Ui.pressed else Ui.background, Ui.danger, Ui.border)
    }
    Row(
        modifier
            .heightIn(min = if (big) 48.dp else 40.dp)
            .clip(shape)
            .background(bg, shape)
            .then(if (edge != null) Modifier.border(1.dp, edge, shape) else Modifier)
            .clickable(interactionSource = source, indication = null, enabled = enabled && !busy, onClick = onClick)
            // Always a layer: taking the alpha modifier away as a button is enabled left it undrawn.
            .graphicsLayer { alpha = if (enabled) 1f else 0.45f }
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        if (busy) {
            Dots(color = fg)
        } else {
            if (icon != null) {
                PhIcon(icon, size = 18.dp, tint = fg)
                Spacer(Modifier.width(8.dp))
            }
            Text(text, style = Type.label.copy(color = fg), maxLines = 1)
        }
    }
}

/** An icon button, 40 dp, with a soft pressed state: round, or in [shape]. */
@Composable
fun IconButton(icon: String, onClick: () -> Unit, modifier: Modifier = Modifier, tint: Color = Ui.ink, fill: Boolean = false, size: Dp = 40.dp, glyph: Dp = size * 0.5f, background: Color = Color.Transparent, enabled: Boolean = true, label: String? = null, shape: Shape = Shapes.avatar) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    Box(
        modifier
            .size(size)
            .clip(shape)
            .background(if (pressed) Ui.pressed else background)
            .clickable(interactionSource = source, indication = null, enabled = enabled, role = Role.Button, onClick = onClick)
            .semantics { if (label != null) contentDescription = label }
            .graphicsLayer { alpha = if (enabled) 1f else 0.4f },
        contentAlignment = Alignment.Center,
    ) {
        PhIcon(icon, size = glyph, tint = tint, fill = fill)
    }
}

/** The typing dots follow web/tab/tab.css. Zero animation scale leaves all three at rest. */
private val dotEase = CubicBezierEasing(0.42f, 0f, 0.58f, 1f)

@Composable
fun Dots(color: Color = Ui.textMuted, dot: Dp = 7.dp) {
    val t = rememberInfiniteTransition(label = "dots")
    Row(horizontalArrangement = Arrangement.spacedBy(if (dot == 7.dp) 4.dp else dot * 0.6f)) {
        repeat(3) { i ->
            val lift by t.animateFloat(
                initialValue = 0f, targetValue = 0f, label = "dot$i",
                animationSpec = infiniteRepeatable(
                    animation = keyframes {
                        durationMillis = 1300
                        0f at 0 using dotEase
                        1f at 390 using dotEase
                        0f at 780
                    },
                    initialStartOffset = StartOffset(i * 160),
                ),
            )
            Box(Modifier.size(dot).graphicsLayer {
                translationY = -3.dp.toPx() * lift
                alpha = 0.4f + 0.6f * lift
            }.clip(CircleShape).background(color))
        }
    }
}

/** The small blue dot of a silicon at work: it pulses gently, and like [Dots] it is at rest when Android's animations are off. */
@Composable
fun WorkDot(modifier: Modifier = Modifier) {
    val glow by rememberInfiniteTransition(label = "work").animateFloat(
        initialValue = 1f, targetValue = 1f, label = "work",
        animationSpec = infiniteRepeatable(keyframes {
            durationMillis = 1200
            1f at 0 using dotEase
            0.35f at 600 using dotEase
        }),
    )
    Box(modifier.graphicsLayer { alpha = glow }.clip(CircleShape).background(Ui.accent))
}

/** What [handle] is at now, whoever it is for, while it runs. Only what reads this is drawn again when it changes. */
@Composable
fun doingOf(handle: String?, state: String?): Doing? {
    val work = Beetle.repo.atWork.all
    val its = remember(handle) { work.map { it[handle] }.distinctUntilChanged() }
    return its.collectAsState(work.value[handle]).value.whileIn(state)
}

/** The bar at the top of a page: back, a title (with what is under it), and actions. */
@Composable
fun TopBar(
    title: String,
    onBack: (() -> Unit)? = null,
    subtitle: String? = null,
    /** What the subtitle says is a silicon at work. */
    working: Boolean = false,
    leading: (@Composable () -> Unit)? = null,
    onTitle: (() -> Unit)? = null,
    /** Stands right after the title. */
    mark: (@Composable () -> Unit)? = null,
    /** Back goes a step back within this page. */
    steps: Boolean = false,
    actions: @Composable RowScope.() -> Unit = {},
) {
    Column(Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.statusBars)) {
        Row(Modifier.fillMaxWidth().height(52.dp).padding(horizontal = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            if (onBack != null && (steps || LocalArrow.current)) IconButton(Ph.CaretLeft, onBack, label = "Back") else Spacer(Modifier.width(10.dp))
            Row(
                Modifier.weight(1f).clip(Shapes.control).then(if (onTitle != null) Modifier.clickable(onClick = onTitle) else Modifier).padding(horizontal = 4.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (leading != null) { leading(); Spacer(Modifier.width(10.dp)) }
                Column(Modifier.weight(1f)) {
                    if (mark == null) Text(title, style = Type.title, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    else Row(verticalAlignment = Alignment.CenterVertically) { Text(title, style = Type.title, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false)); Spacer(Modifier.width(6.dp)); mark() }
                    if (!subtitle.isNullOrBlank()) Row(verticalAlignment = Alignment.CenterVertically) {
                        if (working) { WorkDot(Modifier.size(7.dp)); Spacer(Modifier.width(5.dp)) }
                        Text(subtitle, style = Type.tiny.copy(fontSize = 12.sp), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
            actions()
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
    }
}

/** A grouped list, as Silicon UI draws settings: a squircle card with hairlines between rows. */
@Composable
fun Card(modifier: Modifier = Modifier, padding: PaddingValues = PaddingValues(0.dp), content: @Composable () -> Unit) {
    Column(modifier.fillMaxWidth().clip(Shapes.container).background(Ui.background).border(1.dp, Ui.edge, Shapes.container).padding(padding)) {
        content()
    }
}

@Composable
fun ListRow(
    title: String,
    modifier: Modifier = Modifier,
    detail: String? = null,
    icon: String? = null,
    iconTint: Color = Ui.secondary,
    danger: Boolean = false,
    leading: (@Composable () -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
    chevron: Boolean = false,
    divider: Boolean = true,
    onClick: (() -> Unit)? = null,
) {
    Column(modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier).heightIn(min = 48.dp).padding(horizontal = 14.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (leading != null) { leading(); Spacer(Modifier.width(12.dp)) }
            else if (icon != null) { PhIcon(icon, size = 20.dp, tint = if (danger) Ui.danger else iconTint); Spacer(Modifier.width(12.dp)) }
            Column(Modifier.weight(1f)) {
                Text(title, style = Type.body.copy(color = if (danger) Ui.danger else Ui.ink))
                if (!detail.isNullOrBlank()) Text(detail, style = Type.small)
            }
            if (trailing != null) { Spacer(Modifier.width(8.dp)); trailing() }
            if (chevron) { Spacer(Modifier.width(6.dp)); PhIcon(Ph.CaretRight, size = 16.dp, tint = Ui.faint) }
        }
        if (divider) Box(Modifier.padding(start = 14.dp).fillMaxWidth().height(1.dp).background(Ui.borderSubtle))
    }
}

@Composable
fun SectionLabel(text: String, modifier: Modifier = Modifier) {
    Text(text, style = Type.small.copy(color = Ui.textMuted), modifier = modifier.padding(start = 4.dp, top = 18.dp, bottom = 6.dp))
}

/** Silicon UI's switch: a grey track, the accent when on, a white thumb. */
@Composable
fun Toggle(on: Boolean, onChange: (Boolean) -> Unit, enabled: Boolean = true) {
    Switch(
        checked = on, onCheckedChange = onChange, enabled = enabled,
        colors = SwitchDefaults.colors(
            checkedTrackColor = Ui.accent, checkedThumbColor = Color.White, checkedBorderColor = Color.Transparent,
            uncheckedTrackColor = Ui.track, uncheckedThumbColor = Color.White, uncheckedBorderColor = Color.Transparent,
        ),
    )
}

/** A text field drawn as Silicon UI's: a muted squircle, no underline. */
@Composable
fun Field(
    value: String,
    onChange: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    icon: String? = null,
    singleLine: Boolean = true,
    keyboard: KeyboardOptions = KeyboardOptions.Default,
    actions: KeyboardActions = KeyboardActions.Default,
    shape: Shape = Shapes.control,
) {
    // All of it is the field: wherever it is pressed, one writes in it.
    BasicTextField(
        value = value, onValueChange = onChange, singleLine = singleLine,
        textStyle = Type.body, cursorBrush = SolidColor(Ui.accent),
        keyboardOptions = keyboard, keyboardActions = actions,
        modifier = modifier.fillMaxWidth().semantics { contentDescription = placeholder },
        decorationBox = { words ->
            Row(Modifier.fillMaxWidth().clip(shape).background(Ui.muted).heightIn(min = 48.dp).padding(horizontal = 12.dp, vertical = 9.dp), verticalAlignment = Alignment.CenterVertically) {
                if (icon != null) { PhIcon(icon, size = 18.dp, tint = Ui.textMuted); Spacer(Modifier.width(8.dp)) }
                Box(Modifier.weight(1f)) {
                    if (value.isEmpty()) Text(placeholder, style = Type.body.copy(color = Ui.textMuted), maxLines = 1)
                    words()
                }
            }
        },
    )
}

/** A pill of colour that says how something is: good, warn, bad or plain. */
@Composable
fun Badge(text: String, tone: Ui.Tone? = null, modifier: Modifier = Modifier) {
    val bg = tone?.tint ?: Ui.muted
    val fg = tone?.ink ?: Ui.secondary
    Text(text, style = Type.tiny.copy(color = fg, fontSize = 12.sp), modifier = modifier.clip(Shapes.avatar).background(bg).padding(horizontal = 8.dp, vertical = 3.dp))
}

/** A page's empty state: a big quiet icon, a line, and what to do. */
@Composable
fun Empty(icon: String, title: String, text: String? = null, modifier: Modifier = Modifier, action: (@Composable () -> Unit)? = null) {
    Column(modifier.fillMaxWidth().padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.size(64.dp).clip(Shapes.overlay).background(Ui.muted), contentAlignment = Alignment.Center) { PhIcon(icon, size = 30.dp, tint = Ui.textMuted) }
        Spacer(Modifier.height(16.dp))
        Text(title, style = Type.title, textAlign = TextAlign.Center)
        if (text != null) { Spacer(Modifier.height(6.dp)); Text(text, style = Type.small, textAlign = TextAlign.Center) }
        if (action != null) { Spacer(Modifier.height(18.dp)); action() }
    }
}
