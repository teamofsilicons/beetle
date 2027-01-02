package com.teamofsilicons.beetle.ui.chat

import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.contentDescription
import android.content.Context
import android.media.MediaPlayer
import android.net.Uri
import android.os.PowerManager
import android.widget.MediaController
import android.widget.VideoView
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandHorizontally
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkHorizontally
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.unit.toSize
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import coil3.compose.AsyncImage
import com.teamofsilicons.beetle.Beetle
import com.teamofsilicons.beetle.feel.Feel
import com.teamofsilicons.beetle.data.Attachment
import com.teamofsilicons.beetle.data.Change
import com.teamofsilicons.beetle.data.Entry
import com.teamofsilicons.beetle.data.FileShut
import com.teamofsilicons.beetle.data.Live
import com.teamofsilicons.beetle.data.Outgoing
import com.teamofsilicons.beetle.data.Pending
import com.teamofsilicons.beetle.data.Who
import com.teamofsilicons.beetle.open.CardPreview
import com.teamofsilicons.beetle.open.Previews
import com.teamofsilicons.beetle.custom.ChatLook
import com.teamofsilicons.beetle.custom.LocalChatLook
import com.teamofsilicons.beetle.custom.inkOn
import com.teamofsilicons.beetle.open.LinkCard
import com.teamofsilicons.beetle.open.LocalOpener
import com.teamofsilicons.beetle.open.OpenLinks
import com.teamofsilicons.beetle.ui.Avatar
import com.teamofsilicons.beetle.ui.BubbleShape
import com.teamofsilicons.beetle.ui.Dots
import com.teamofsilicons.beetle.ui.IconButton
import com.teamofsilicons.beetle.ui.Ph
import com.teamofsilicons.beetle.ui.PhFill
import com.teamofsilicons.beetle.ui.PhIcon
import com.teamofsilicons.beetle.ui.Shapes
import com.teamofsilicons.beetle.ui.Type
import com.teamofsilicons.beetle.ui.Ui
import com.teamofsilicons.beetle.ui.When
import com.teamofsilicons.beetle.ui.bytes
import com.teamofsilicons.beetle.data.Outbox
import com.teamofsilicons.beetle.ui.siliconColors
import com.teamofsilicons.beetle.ui.touches
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow

/** Where a message's file is: the picture shown before it is sent, else Beetle's own link. */
fun srcOf(a: Attachment, preview: Boolean = false): String {
    // The phone's own copy while it has one (a file being sent, or just sent): nothing waits on the network, nothing blinks.
    if (a.local != null && a.gif == null && (a.url.isEmpty() || java.io.File(a.local).isFile)) return a.local
    val u = if (preview && a.preview != null) a.preview else OpenLinks.attachmentPath(a, Beetle.api.base)
    return Beetle.api.url(u)
}

private fun cookieFor(url: String): Map<String, String> {
    val sid = Beetle.store.current?.sid ?: return emptyMap()
    return if (OpenLinks.sameOrigin(url, Beetle.api.base)) mapOf("Cookie" to "beetle_sid=$sid") else emptyMap()
}

/** The colours of a bubble: the carbon's own in the accent, a silicon's a wash of its colour, people grey. */
data class BubbleColors(val bg: Color, val ink: Color)

fun bubbleColors(e: Entry, sender: Who?, look: ChatLook = ChatLook()): BubbleColors = when {
    e.mine -> (look.bubble ?: Ui.accent).let { BubbleColors(it, inkOn(it)) }
    look.reply != null -> BubbleColors(look.reply, inkOn(look.reply))
    e.role == "silicon" || e.from?.isSilicon == true || sender?.isSilicon == true -> {
        val c = siliconColors(sender ?: e.from ?: Who())
        BubbleColors(lerp(Ui.background, c[0], 0.15f), Ui.ink)
    }
    else -> BubbleColors(Ui.otherBubble, Ui.ink)
}

/**
 * One message: who said it (in a group), what it answers, what came with it, its words, and for the
 * carbon's last one where it has got to. [other] is the chat itself when it has one other party: every
 * message that isn't the carbon's is theirs, with their face and colour ([senderOf]). Its own way for each kind of attachment. While messages are
 * being picked ([selecting]) a tap anywhere on it picks it or lets it go, and nothing else on it answers.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun MessageRow(
    e: Entry,
    first: Boolean,
    last: Boolean,
    group: Boolean,
    other: Who?,
    names: (String) -> Who?,
    receipt: String?,
    /** Pressed and held: the message, and where its bubble is in the window. */
    onLong: (Entry, Rect) -> Unit,
    onOpen: (Attachment) -> Unit,
    selecting: Boolean = false,
    picked: Boolean = false,
    onPick: (Entry) -> Unit = {},
    /** A tap on one of the emoji under it: given too, or the carbon's own taken back. */
    onReact: (Entry, ReactAsk) -> Unit = { _, _ -> },
    /** One of the emoji under it pressed and held: who gave what. */
    onWho: (Entry) -> Unit = {},
    /** Held now: its bubble is drawn lifted over the thread (ui/chat/MessageLift.kt), not here, and says where it is when that changes. */
    lifted: Boolean = false,
    onMoved: (Rect) -> Unit = {},
    /** "Edited" under it was tapped: what it said before. */
    onEdited: (Entry) -> Unit = {},
    /** A change of it that Beetle refused, with what to do about that. */
    trouble: Change? = null,
    onRetry: (Change) -> Unit = {},
    onUndo: (Change) -> Unit = {},
) {
    Box(Modifier.fillMaxWidth().padding(top = if (first) 8.dp else 2.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            AnimatedVisibility(selecting, enter = expandHorizontally() + fadeIn(), exit = shrinkHorizontally() + fadeOut()) {
                Box(
                    Modifier.padding(end = 10.dp).size(22.dp).clip(CircleShape).background(if (picked) Ui.accent else Color.Transparent).border(1.5.dp, if (picked) Ui.accent else Ui.borderStrong, CircleShape),
                    contentAlignment = Alignment.Center,
                ) { if (picked) PhIcon(Ph.Check, size = 13.dp, tint = Color.White) }
            }
            Column(Modifier.weight(1f)) {
                MessageBody(e, first, last, group, other, names, receipt, onLong, onOpen, onReact, onWho, lifted, onMoved, onEdited, Modifier.fillMaxWidth())
                if (trouble != null) TroubleLine(trouble, Modifier.align(if (e.mine) Alignment.End else Alignment.Start).padding(start = if (group && !e.mine) 42.dp else 4.dp), { onRetry(trouble) }, { onUndo(trouble) })
            }
        }
        if (selecting) Box(
            Modifier.matchParentSize().clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClickLabel = if (picked) "Let go" else "Pick") { onPick(e) },
        )
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun MessageBody(
    e: Entry,
    first: Boolean,
    last: Boolean,
    group: Boolean,
    other: Who?,
    names: (String) -> Who?,
    receipt: String?,
    onLong: (Entry, Rect) -> Unit,
    onOpen: (Attachment) -> Unit,
    onReact: (Entry, ReactAsk) -> Unit,
    onWho: (Entry) -> Unit,
    lifted: Boolean,
    onMoved: (Rect) -> Unit,
    onEdited: (Entry) -> Unit,
    modifier: Modifier,
) {
    val mine = e.mine
    val sender = senderOf(e, other, names)
    val showAvatar = group && !mine
    // Where the bubble is: asked for when it is pressed and held, and told while it is.
    val at = remember { arrayOfNulls<LayoutCoordinates>(1) }
    fun where(): Rect? = at[0]?.takeIf { it.isAttached }?.let { Rect(it.positionInWindow(), it.size.toSize()) }
    val held = { where()?.let { onLong(e, it) } ?: Unit }
    Column(modifier, horizontalAlignment = if (mine) Alignment.End else Alignment.Start) {
        if (group && !mine && first) {
            Text(sender?.label ?: "Someone", style = Type.tiny.copy(fontSize = 12.sp), modifier = Modifier.padding(start = if (showAvatar) 46.dp else 12.dp, bottom = 2.dp))
        }
        Row(verticalAlignment = Alignment.Bottom) {
            if (showAvatar) {
                Box(Modifier.width(36.dp)) { if (last && sender != null) Avatar(sender, size = 28.dp) }
                Spacer(Modifier.width(6.dp))
            }
            BubbleStack(
                e, first, last, sender, names, held, onOpen,
                Modifier.widthIn(max = 300.dp)
                    .onGloballyPositioned { c -> at[0] = c; if (lifted) where()?.let(onMoved) }
                    .alpha(if (lifted) 0f else 1f)
                    .combinedClickable(onClick = {}, onLongClickLabel = "Message actions", onLongClick = held),
            )
        }
        if (e.reactions.isNotEmpty()) Reactions(e, Modifier.padding(start = if (showAvatar) 44.dp else 2.dp, end = 2.dp, top = 3.dp), onReact, onWho)
        // "Edited" opens what it said before, on anyone's message.
        if (e.pinned != null) Row(Modifier.padding(start = if (showAvatar) 46.dp else 8.dp, end = 4.dp, top = 2.dp).semantics(mergeDescendants = true) { contentDescription = "Pinned" }, verticalAlignment = Alignment.CenterVertically) {
            PhIcon(Ph.PushPin, size = 11.dp, tint = Ui.faint)
            Text(" Pinned", style = Type.tiny)
        }
        val edited: @Composable () -> Unit = {
            Text("Edited", style = Type.tiny, modifier = Modifier.clip(Shapes.control).clickable(enabled = e.code != null, onClickLabel = "See what it said before") { onEdited(e) }.padding(horizontal = 4.dp, vertical = 2.dp))
        }
        if (mine && (receipt != null || e.edited)) Row(Modifier.padding(end = if (e.edited) 0.dp else 4.dp), verticalAlignment = Alignment.CenterVertically) {
            if (receipt != null) Text(receipt + if (e.edited) " ·" else "", style = Type.tiny, modifier = Modifier.padding(top = 2.dp))
            if (e.edited) edited()
        }
        if (e.edited && !mine) Box(Modifier.padding(start = if (showAvatar) 42.dp else 8.dp)) { edited() }
    }
}

/**
 * The bubble itself: what it passes on or answers, what came with it, and its words. Drawn in the
 * thread, and once more lifted over it while the message is pressed and held.
 */
@Composable
internal fun BubbleStack(
    e: Entry, first: Boolean, last: Boolean, sender: Who?, names: (String) -> Who?,
    onLong: (() -> Unit)?, onOpen: (Attachment) -> Unit, modifier: Modifier = Modifier,
) {
    val mine = e.mine
    val colors = bubbleColors(e, sender, LocalChatLook.current)
    Column(modifier, horizontalAlignment = if (mine) Alignment.End else Alignment.Start, verticalArrangement = Arrangement.spacedBy(3.dp)) {
        if (e.forwarded != null) Row(Modifier.padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            PhIcon(Ph.ArrowBendUpRight, size = 12.dp, tint = Ui.faint)
            Spacer(Modifier.width(4.dp))
            Text("Forwarded", style = Type.tiny.copy(fontSize = 11.5.sp, color = Ui.faint))
        }
        e.reply?.let { Quote(it.from.label, it.text, it.gone, mine) }
        e.attachments.forEach { a -> AttachmentView(a, mine, onLong, onOpen) }
        val onlyLink = remember(e.text) { if (e.attachments.isEmpty()) Links.only(e.text) else null }
        val big = remember(e.text, e.emojis) { customOnly(e) }
        when {
            e.text.isBlank() -> Unit
            // One to three of the sender's own emoji alone: big, like an emoji-only message.
            big.isNotEmpty() -> Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                big.forEach { AsyncImage(model = it, contentDescription = null, modifier = Modifier.size(48.dp), contentScale = ContentScale.Fit) }
            }
            onlyLink != null -> LinkCard(onlyLink, onLong = onLong)
            emojiOnly(e.text) -> Text(e.text.trim(), style = Type.bubble.copy(fontSize = 44.sp, lineHeight = 52.sp))
            else -> Box(
                Modifier.background(colors.bg, BubbleShape(mine, first, last, tail = true)).padding(horizontal = 12.dp, vertical = 8.dp),
            ) { RichText(e.text, marked(e), colors.ink, mine, remember(e.emojis) { emojiPictures(e.emojis) }, names) }
        }
        // A Briefcase link among the words still gets its card, under them (at most three).
        if (onlyLink == null && e.text.contains("briefcase.teamofsilicons.com", ignoreCase = true)) {
            remember(e.text) { briefcaseLinks(e.text) }.forEach { u -> LinkCard(u, under = true, onLong = onLong) }
        }
    }
}

/** Whether a message's bubble is one flat shape (its words on their colour, or a picture): only that casts a clean shadow when lifted. */
internal fun oneShape(e: Entry): Boolean = e.text.isNotBlank() && !emojiOnly(e.text) && customOnly(e).isEmpty() && (e.attachments.isNotEmpty() || Links.only(e.text) == null)

/**
 * What a message was given, under it: each emoji once, with how many gave it when more than one;
 * the carbon's own tinted (there can be several). A tap gives the same too, or takes that one of
 * theirs back; pressed and held, who gave what (web/tab/tab.js reactionsNode).
 */
@OptIn(ExperimentalLayoutApi::class, ExperimentalFoundationApi::class)
@Composable
private fun Reactions(e: Entry, modifier: Modifier, onReact: (Entry, ReactAsk) -> Unit, onWho: (Entry) -> Unit) {
    FlowRow(
        modifier.widthIn(max = 300.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp, if (e.mine) Alignment.End else Alignment.Start),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        e.reactions.forEach { r ->
            val shape = RoundedCornerShape(Ui.rContainer)
            val count = reactionCount(r)
            Row(
                Modifier.height(26.dp).clip(shape)
                    .background(if (r.mine) Ui.accent.copy(alpha = 0.10f) else Ui.background)
                    .border(1.dp, if (r.mine) Ui.accent.copy(alpha = 0.45f) else Ui.border, shape)
                    .combinedClickable(
                        onClickLabel = if (r.mine) "Take yours back" else "Give it too", onLongClickLabel = "Who reacted",
                        onLongClick = { onWho(e) },
                    ) { onReact(e, reactionTap(e, r.emoji)) }
                    .padding(horizontal = 7.dp)
                    .semantics { contentDescription = listOf("${r.emoji}, ${r.count}", r.names.joinToString(", ")).filter { it.isNotBlank() }.joinToString(". ") },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                // One of Silicon DM's own emoji is a picture; its name (":party:") is what a tap sends.
                val image = reactionImage(r)
                if (image != null) AsyncImage(model = image, contentDescription = null, modifier = Modifier.size(18.dp), contentScale = ContentScale.Fit)
                else Text(r.emoji, style = Type.body.copy(fontSize = 14.sp, lineHeight = 18.sp))
                if (count != null) {
                    Spacer(Modifier.width(4.dp))
                    Text(count, style = Type.tiny.copy(fontSize = 11.5.sp, fontWeight = FontWeight.Medium, color = if (r.mine) Ui.accent else Ui.faint))
                }
            }
        }
    }
}

@Composable
fun Quote(from: String, text: String, gone: Boolean, mine: Boolean) {
    Row(
        Modifier.clip(Shapes.container).background(Ui.muted).padding(horizontal = 10.dp, vertical = 6.dp).widthIn(max = 260.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.width(2.dp).height(28.dp).clip(CircleShape).background(if (mine) Ui.accent else Ui.borderStrong))
        Spacer(Modifier.width(8.dp))
        Column {
            Text(from, style = Type.tiny.copy(color = Ui.secondary, fontWeight = FontWeight(600)), maxLines = 1)
            Text(if (gone) "Message deleted" else text, style = Type.small.copy(color = Ui.textMuted), maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}

/**
 * A message on its way: in the thread from the moment it was sent, drawn as the carbon's own from
 * what the phone has (its pictures and files from their copies here, each with how far it has gone
 * up), with a small clock until Beetle has it. One that did not go stays, marked, with Retry.
 */
@Composable
fun PendingRow(o: Outgoing, names: (String) -> Who?, onRetry: () -> Unit, onDiscard: () -> Unit, onOpen: (Attachment) -> Unit = {}) {
    Column(Modifier.fillMaxWidth().padding(top = 6.dp), horizontalAlignment = Alignment.End) {
        Column(Modifier.widthIn(max = 300.dp), horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(3.dp)) {
            o.attachments.forEach { AttachmentView(it, true, null, onOpen, waiting = !o.failed) }
            if (o.text.isNotBlank()) Box(Modifier.background(Ui.accent, BubbleShape(true, true, true, tail = true)).padding(horizontal = 12.dp, vertical = 8.dp)) {
                RichText(o.text, false, Color.White, true, names = names)
            }
        }
        if (o.failed) {
            Row(Modifier.padding(top = 3.dp), verticalAlignment = Alignment.CenterVertically) {
                PhIcon(Ph.WarningCircle, size = 12.dp, tint = Ui.danger)
                Text(" Not delivered", style = Type.tiny.copy(color = Ui.danger))
                Text("  ·  Retry", style = Type.tiny.copy(color = Ui.accent, fontWeight = FontWeight(600)), modifier = Modifier.clickable(onClickLabel = "Send it again", onClick = onRetry))
                Text("  ·  Delete", style = Type.tiny.copy(color = Ui.textMuted), modifier = Modifier.clickable(onClick = onDiscard))
            }
        } else if (o.waiting) {
            Row(Modifier.padding(top = 3.dp), verticalAlignment = Alignment.CenterVertically) {
                PhIcon(Ph.Clock, size = 12.dp, tint = Ui.faint)
                Text(" Sends when you’re online", style = Type.tiny)
                Text("  ·  Delete", style = Type.tiny.copy(color = Ui.textMuted), modifier = Modifier.clickable(onClick = onDiscard))
            }
        } else {
            PhIcon(Ph.Clock, size = 12.dp, tint = Ui.faint, modifier = Modifier.padding(top = 3.dp, end = 4.dp).semantics { contentDescription = "Sending" })
        }
    }
}

/** Beetle refused a change of a message: what, why (pressed), and the two ways on. */
@Composable
private fun TroubleLine(c: Change, modifier: Modifier, onRetry: () -> Unit, onUndo: () -> Unit) {
    Column(modifier.padding(top = 3.dp).widthIn(max = 300.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            PhIcon(Ph.WarningCircle, size = 12.dp, tint = Ui.danger)
            Text(" " + Pending.words(c), style = Type.tiny.copy(color = Ui.danger))
            Text("  ·  Retry", style = Type.tiny.copy(color = Ui.accent, fontWeight = FontWeight(600)), modifier = Modifier.clickable(onClickLabel = "Try again", onClick = onRetry).padding(vertical = 4.dp))
            Text("  ·  " + if (c.kind == Change.EDIT) "Undo" else "Dismiss", style = Type.tiny.copy(color = Ui.textMuted), modifier = Modifier.clickable(onClick = onUndo).padding(vertical = 4.dp))
        }
        c.error?.let { Text(it, style = Type.tiny, maxLines = 3, overflow = TextOverflow.Ellipsis) }
    }
}

/** What a silicon's turn did when its words went over DM: a quiet line, opened to see the steps. */
@Composable
fun WorkLine(e: Entry) {
    var open by remember { mutableStateOf(false) }
    val err = e.errorText
    Column(Modifier.fillMaxWidth().padding(vertical = 4.dp).animateContentSize()) {
        Row(Modifier.clip(Shapes.control).clickable { open = !open }.padding(horizontal = 6.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            PhIcon(if (err != null) Ph.Warning else Ph.Sparkle, size = 14.dp, tint = if (err != null) Ui.warning else Ui.textMuted)
            Spacer(Modifier.width(6.dp))
            val took = e.ms?.let { " ${Math.round(it / 1000.0)} s" } ?: ""
            val words = if (err != null) err else "Worked$took · ${e.steps.size} step${if (e.steps.size == 1) "" else "s"}"
            Text(words, style = Type.tiny.copy(fontSize = 12.sp, color = Ui.textMuted), maxLines = if (err != null) 4 else 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            if (e.steps.isNotEmpty()) PhIcon(if (open) Ph.CaretUp else Ph.CaretDown, size = 12.dp, tint = Ui.faint, modifier = Modifier.padding(start = 4.dp))
        }
        if (open) Column(Modifier.padding(start = 26.dp, top = 2.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            e.steps.forEach { s ->
                Text(s.label.ifBlank { s.kind }, style = Type.small.copy(color = Ui.secondary), maxLines = 1)
                if (s.detail.isNotBlank() && s.kind != "think") Text(s.detail, style = Type.tiny, maxLines = 3, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

/**
 * The silicon can't think (its provider is signed out, or at its limit) and something the person wrote
 * is unanswered: said where it would be working, quietly, with at most one small way out ([onFix]: the Home).
 */
@Composable
fun StuckRow(b: com.teamofsilicons.beetle.data.Blocked, onFix: () -> Unit) {
    val words = Stuck.words(b)
    val go = Stuck.button(b)
    Row(
        Modifier.fillMaxWidth().padding(top = 6.dp, start = 6.dp, end = 6.dp).semantics(mergeDescendants = true) { liveRegion = androidx.compose.ui.semantics.LiveRegionMode.Polite },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        PhIcon(Ph.Warning, size = 14.dp, tint = Ui.warning)
        Spacer(Modifier.width(6.dp))
        Text(words, style = Type.tiny.copy(fontSize = 12.5.sp, lineHeight = 18.sp, color = Ui.textMuted), modifier = Modifier.weight(1f, fill = false))
        if (go != null) {
            Spacer(Modifier.width(8.dp))
            Text(
                go, style = Type.tiny.copy(fontSize = 13.sp, color = Ui.warning, fontWeight = FontWeight(500)), maxLines = 1,
                modifier = Modifier.clip(Shapes.control).background(lerp(Ui.background, Ui.warning, 0.13f)).clickable(role = androidx.compose.ui.semantics.Role.Button, onClick = onFix).padding(horizontal = 12.dp, vertical = 7.dp),
            )
        }
    }
}

/** The silicon working on a reply: what it is doing now, and its words as they come. */
@Composable
fun LiveRow(live: Live, silicon: Who) {
    val colors = siliconColors(silicon)
    val bg = lerp(Ui.background, colors[0], 0.15f)
    val doing = liveLabel(live)
    Column(Modifier.fillMaxWidth().padding(top = 8.dp)) {
        if (live.text.isNotBlank()) {
            Box(Modifier.widthIn(max = 300.dp).background(bg, BubbleShape(false, true, true, tail = true)).padding(horizontal = 12.dp, vertical = 8.dp)) {
                RichText(live.text, true, Ui.ink, false) { null }
            }
        } else {
            Box(Modifier.background(bg, BubbleShape(false, true, true, tail = true)).padding(horizontal = 14.dp, vertical = 13.dp)) { Dots(color = Ui.ink.copy(alpha = 0.45f)) }
        }
        if (doing != null) Text(doing, style = Type.tiny.copy(fontSize = 12.sp), modifier = Modifier.padding(start = 8.dp, top = 4.dp), maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
fun TypingRow(names: Collection<String>) {
    Row(Modifier.fillMaxWidth().padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.background(Ui.otherBubble, BubbleShape(false, true, true, tail = true)).padding(horizontal = 14.dp, vertical = 13.dp)) { Dots(color = Ui.ink.copy(alpha = 0.45f)) }
        Spacer(Modifier.width(8.dp))
        Text(names.joinToString(", ") + if (names.size == 1) " is typing" else " are typing", style = Type.tiny.copy(fontSize = 12.sp))
    }
}

/** A line across the chat with a word on it, as where a new session starts. */
@Composable
fun DividerLine(text: String) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f).height(1.dp).background(Ui.borderSubtle))
        Text(text, style = Type.tiny.copy(fontSize = 12.sp, fontWeight = FontWeight(500)), modifier = Modifier.padding(horizontal = 10.dp))
        Box(Modifier.weight(1f).height(1.dp).background(Ui.borderSubtle))
    }
}

@Composable
fun DayLine(text: String) {
    Text(text, style = Type.tiny.copy(fontSize = 12.sp, fontWeight = FontWeight(500)), modifier = Modifier.fillMaxWidth().padding(top = 16.dp, bottom = 6.dp), textAlign = androidx.compose.ui.text.style.TextAlign.Center)
}

// ---------- attachments, each its own way ----------

/** [onLong]: a long press on it, which a picture, a video or a link would otherwise keep to itself. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun AttachmentView(a: Attachment, mine: Boolean, onLong: (() -> Unit)?, onOpen: (Attachment) -> Unit, waiting: Boolean = false) {
    val context = LocalContext.current
    // On its way from this phone: how far it has gone up (data/Outbox.kt), drawn on it.
    val up = if (waiting) a.local?.let { Outbox.progress[it] } else null
    val briefcase = if (a.kind == "file") OpenLinks.briefcaseLink(a) else null
    when {
        briefcase != null -> LinkCard(java.net.URI(briefcase), onLong = onLong)
        // A sticker stands alone: small, with no frame and nothing to open.
        a.sticker != null -> Box(Modifier.combinedClickable(onClick = {}, onLongClick = onLong).semantics { contentDescription = a.name.ifBlank { "Sticker" } }) {
            StickerArt(a.preview ?: a.url, a.sticker.emoji, Modifier.size(144.dp))
        }
        a.kind == "image" || a.kind == "gif" -> Box {
            val fit = remember(a.width, a.height) { fitMedia(a.width, a.height) }
            val src = srcOf(a, preview = a.kind == "gif")
            val shut = FileShut.why(src)
            LaunchedEffect(src) { FileShut.seen(src) }
            if (shut != null) ShutPicture(shut, a.name, Modifier.size(fit.first.dp, fit.second.dp).clip(Shapes.overlay).combinedClickable(onClickLabel = "Try again", onClick = { FileShut.again(src) }, onLongClick = onLong))
            else key(FileShut.tries(src)) { AsyncImage(
                model = src, contentDescription = a.name, contentScale = ContentScale.Fit,
                modifier = Modifier.size(fit.first.dp, fit.second.dp)
                    .clip(Shapes.overlay).background(Ui.muted).combinedClickable(onClick = { onOpen(a) }, onLongClick = onLong),
            ) }
            if (up != null) UploadRing(up, Modifier.align(Alignment.Center))
        }
        a.kind == "video" -> Box(Modifier.clip(Shapes.overlay).background(Ui.ink)) {
            Row(
                Modifier.combinedClickable(onClick = { onOpen(a) }, onLongClick = onLong).padding(horizontal = 14.dp, vertical = 12.dp).widthIn(min = 180.dp, max = 260.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.size(36.dp).clip(Shapes.avatar).background(Color.White.copy(alpha = 0.18f)), contentAlignment = Alignment.Center) { PhIcon(PhFill.Play, size = 18.dp, tint = Color.White, fill = true) }
                Spacer(Modifier.width(10.dp))
                Column {
                    Text(a.name.ifBlank { "Video" }, style = Type.label.copy(color = Color.White), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    val under = up?.let { uploadWords(it, System.currentTimeMillis()) }
                        ?: listOf(if (a.duration > 0) When.duration(a.duration) else "Video", bytes(a.size)).filter { it.isNotEmpty() }.joinToString(" · ")
                    val shut = FileShut.why(srcOf(a))?.words
                    Text(shut ?: under, style = Type.tiny.copy(color = Color.White.copy(alpha = 0.7f)), maxLines = if (shut != null) 5 else 1)
                }
            }
            if (up != null) UploadBar(up, Color.White, Modifier.matchParentSize())
        }
        a.kind == "audio" -> AudioPlayer(a, mine, onLong, waiting = waiting)
        a.kind == "link" -> {
            val target = a.link ?: Beetle.api.url(a.url)
            val u = Links.web(target)
            val opener = LocalOpener.current
            // A file that came as a link, when Beetle can open it: its card (a name, a size, whose it is).
            if (u != null && OpenLinks.opensHere(u.toString(), Beetle.api.base)) LinkCard(u, onLong = onLong)
            else Row(
                Modifier.clip(Shapes.container).background(Ui.background).border(1.dp, Ui.border, Shapes.container).combinedClickable(onClick = { opener?.link(target) ?: Links.open(context, target) }, onLongClick = onLong).padding(horizontal = 12.dp, vertical = 10.dp).widthIn(max = 280.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                PhIcon(u?.host?.let { Links.icon(it) } ?: Ph.Link, size = 20.dp, tint = Ui.secondary)
                Spacer(Modifier.width(10.dp))
                Column {
                    Text(a.name.ifBlank { u?.host ?: "Link" }, style = Type.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (u != null) Text(u.host.removePrefix("www."), style = Type.tiny)
                }
            }
        }
        else -> FileCard(a, onLong, up = up, sending = waiting && a.url.isEmpty()) { onOpen(a) }
    }
}

/** A thin bar along the foot of a file on its way up: how much of it has gone. */
@Composable
internal fun UploadBar(up: Upload, color: Color, modifier: Modifier = Modifier) {
    val part by animateFloatAsState(up.part, tween(180, easing = androidx.compose.animation.core.LinearEasing), label = "upload")
    Box(modifier) {
        Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(3.dp).background(color.copy(alpha = 0.14f)))
        Box(Modifier.align(Alignment.BottomStart).fillMaxWidth(part).height(3.dp).background(color))
    }
}

/** A file: what it is and how big, and the one download button of a chat. A tap opens it ([onOpen]). */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun FileCard(a: Attachment, onLong: (() -> Unit)? = null, up: Upload? = null, sending: Boolean = false, onOpen: (() -> Unit)? = null) {
    val opener = LocalOpener.current
    val icon = when {
        a.mime == "application/pdf" || a.name.endsWith(".pdf", true) -> Ph.FilePdf
        a.mime?.startsWith("text/") == true -> Ph.FileText
        a.name.endsWith(".zip", true) -> Ph.FileZip
        else -> Ph.File
    }
    // Still only on this phone (on its way up): nothing to open or download yet.
    val here = a.url.isEmpty()
    val pdf = if (icon == Ph.FilePdf) Previews.attachmentPdf(a, Beetle.api.base) else null
    Box(Modifier.clip(Shapes.container).background(Ui.background).border(1.dp, Ui.border, Shapes.container)) {
        Row(
            Modifier
                .then(if (onOpen != null && !here) Modifier.combinedClickable(onClickLabel = "Open", onClick = onOpen, onLongClick = onLong) else Modifier)
                .padding(start = 12.dp, end = 4.dp, top = 8.dp, bottom = 8.dp).widthIn(min = 200.dp, max = 280.dp).heightIn(min = 40.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (pdf != null) CardPreview(pdf)
            else Box(Modifier.size(36.dp).clip(Shapes.control).background(Ui.muted), contentAlignment = Alignment.Center) { PhIcon(icon, size = 20.dp, tint = Ui.secondary) }
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(a.name.ifBlank { "File" }, style = Type.label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                val ext = a.name.substringAfterLast('.', "").uppercase().take(6)
                val shut = if (here) null else FileShut.why(srcOf(a))?.words
                Text(shut ?: up?.let { uploadWords(it, System.currentTimeMillis()) } ?: listOf(ext, bytes(a.size)).filter { it.isNotEmpty() }.joinToString(" · "), style = Type.tiny, maxLines = if (shut != null) 5 else 1)
            }
            if (!here && opener != null) IconButton(Ph.DownloadSimple, { opener.download(a) }, label = "Download")
            else Spacer(Modifier.width(10.dp))
        }
        if (up != null) UploadBar(up, Ui.accent, Modifier.matchParentSize())
    }
}

// ---------- voice notes and audio: one plays at a time ----------

object Player {
    val playing = MutableStateFlow<String?>(null)
    val progress = MutableStateFlow(0f)
    private var mp: MediaPlayer? = null
    private var prepared = false

    fun toggle(context: Context, url: String, voice: Boolean) {
        if (playing.value == url) { stop(); return }
        if (Beetle.drafts.activeRecordings.isNotEmpty()) return
        stop()
        if (voice && !VoiceService.begin(recording = false, stop = ::stop)) return
        playing.value = url
        progress.value = 0f
        try {
            val p = MediaPlayer()
            mp = p
            if (voice) p.setWakeMode(context.applicationContext, PowerManager.PARTIAL_WAKE_LOCK)
            p.setDataSource(context.applicationContext, Uri.parse(url), cookieFor(url))
            p.setOnPreparedListener {
                if (mp === it) {
                    prepared = true
                    runCatching { it.start() }.onFailure { stop() }
                }
            }
            p.setOnCompletionListener {
                if (mp === it) {
                    if (voice) Feel.voice(start = false)
                    stop()
                }
            }
            p.setOnErrorListener { who, _, _ -> if (mp === who) { stop(); cantPlay(url, "sound") }; true }
            p.prepareAsync()
        } catch (e: Exception) {
            stop()
        }
    }

    fun position(): Float = mp?.let { if (prepared && it.duration > 0) it.currentPosition / it.duration.toFloat() else 0f } ?: 0f

    fun stop() {
        val wasPlaying = mp
        mp = null
        prepared = false
        runCatching { wasPlaying?.release() }
        VoiceService.finish(recording = false)
        playing.value = null
        progress.value = 0f
    }
}

/** What a voice note's bars are drawn from: something that is the same on this phone and once Beetle has it. */
internal fun waveOf(a: Attachment): Int = if (a.duration > 0) (a.duration * 2654435761L).let { (it xor (it ushr 32)).toInt() } else a.url.hashCode()

@Composable
fun AudioPlayer(a: Attachment, mine: Boolean, onLong: (() -> Unit)? = null, waiting: Boolean = false) {
    val context = LocalContext.current
    val url = srcOf(a)
    val now by Player.playing.collectAsState()
    val on = now == url
    var at by remember { mutableFloatStateOf(0f) }
    LaunchedEffect(on) { while (on) { at = Player.position(); delay(120) }; at = 0f }
    val bg = if (mine) Ui.accent else Ui.otherBubble
    val ink = if (mine) Color.White else Ui.ink
    Column(Modifier.clip(Shapes.overlay).background(bg).padding(start = 6.dp, end = 14.dp, top = 6.dp, bottom = 6.dp).widthIn(min = 200.dp, max = 260.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(if (on) PhFill.Pause else PhFill.Play, { FileShut.again(url); Player.toggle(context, url, a.voice) }, tint = ink, fill = true, label = if (on) "Pause" else "Play")
            // A row of bars filled as far as it has played.
            Row(Modifier.weight(1f).height(26.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                val bars = 26
                // Its own bars, the same from the moment it is recorded until Beetle has it and after.
                val seed = waveOf(a)
                repeat(bars) { i ->
                    val h = 6 + ((seed shr (i % 16)) and 7) * 2 + (if (i % 3 == 0) 4 else 0)
                    Box(Modifier.weight(1f).height(h.dp).clip(CircleShape).background(ink.copy(alpha = if (i / bars.toFloat() < at) 0.95f else 0.35f)))
                }
            }
            Spacer(Modifier.width(8.dp))
            Text(if (a.duration > 0) When.duration(a.duration) else "", style = Type.tiny.copy(color = ink.copy(alpha = 0.8f)))
        }
        FileShut.why(url)?.let { Text(it.words, style = Type.tiny.copy(color = ink.copy(alpha = 0.85f)), modifier = Modifier.padding(start = 10.dp, bottom = 4.dp)) }
        if (a.voice && a.transcript.isNotBlank()) Transcript(a.transcript, ink, onLong)
        // A voice note on its way: Beetle writes its words down as it takes it (where it can), and they come back with it.
        else if (a.voice && waiting && Beetle.repo.features.collectAsState().value.transcripts) Row(Modifier.padding(start = 10.dp, top = 2.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Dots(color = ink.copy(alpha = 0.7f), dot = 4.dp)
            Spacer(Modifier.width(6.dp))
            Text("Transcribing…", style = Type.small.copy(color = ink.copy(alpha = 0.85f)))
        }
        else if (!a.voice && a.name.isNotBlank()) Text(a.name, style = Type.tiny.copy(color = ink.copy(alpha = 0.8f)), modifier = Modifier.padding(start = 10.dp, bottom = 2.dp), maxLines = 1)
    }
}

/**
 * A voice note's words: one line, cut with "…". When there is more, a small caret at the end says so,
 * and a tap unfolds them all (another folds them back); words that fit have nothing to tap ([Fold]).
 * The thread is laid out from its end, so a bubble growing at the end of it stays in view.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun Transcript(words: String, ink: Color, onLong: (() -> Unit)?) {
    var open by rememberSaveable(words) { mutableStateOf(false) }
    var more by rememberSaveable(words) { mutableStateOf(false) }
    val fold = Fold(open, more)
    val turn by animateFloatAsState(if (fold.unfolded) 180f else 0f, tween(220), label = "caret")
    val tap = if (fold.tappable) Modifier.combinedClickable(
        interactionSource = remember { MutableInteractionSource() }, indication = null,
        onClickLabel = if (fold.unfolded) "Show less" else "Show all", onLongClick = onLong,
    ) { fold.tapped().let { open = it.open; more = it.more } } else Modifier
    Row(
        Modifier.fillMaxWidth().then(tap).padding(start = 10.dp, top = 2.dp, bottom = 4.dp).animateContentSize(tween(220)),
        verticalAlignment = Alignment.Top,
    ) {
        Text(
            if (fold.unfolded) words.trim() else Fold.line(words),
            style = Type.small.copy(color = ink.copy(alpha = 0.85f)),
            maxLines = if (fold.unfolded) Int.MAX_VALUE else 1, overflow = TextOverflow.Ellipsis,
            onTextLayout = { l ->
                val cut = l.hasVisualOverflow || (l.lineCount > 0 && l.isLineEllipsized(l.lineCount - 1))
                fold.measured(cut, l.lineCount).let { open = it.open; more = it.more }
            },
            modifier = Modifier.weight(1f, fill = false),
        )
        if (fold.tappable) PhIcon(
            Ph.CaretDown, size = 12.dp, tint = ink.copy(alpha = 0.6f),
            modifier = Modifier.padding(start = 6.dp, top = 3.dp).graphicsLayer { rotationZ = turn },
        )
    }
}

// ---------- full screen: a picture, or a video ----------

@Composable
fun MediaViewer(a: Attachment, onSave: () -> Unit, onClose: () -> Unit) {
    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        Box(Modifier.fillMaxSize().touches().background(Color.Black)) {
            val shown = srcOf(a)
            val shut = FileShut.why(shown)
            if (shut != null) ShutOver(shut, shown, a.name, Modifier.align(Alignment.Center))
            else if (a.kind == "video") {
                val url = shown
                AndroidView(
                    factory = { ctx ->
                        VideoView(ctx).apply {
                            val mc = MediaController(ctx)
                            mc.setAnchorView(this)
                            setMediaController(mc)
                            setVideoURI(Uri.parse(url), cookieFor(url))
                            setOnPreparedListener { start() }
                            setOnErrorListener { _, _, _ -> cantPlay(url, "video"); true }
                        }
                    },
                    modifier = Modifier.fillMaxSize().padding(vertical = 40.dp),
                )
            } else {
                var scale by remember { mutableFloatStateOf(1f) }
                var offset by remember { mutableStateOf(androidx.compose.ui.geometry.Offset.Zero) }
                val state = rememberTransformableState { _, zoom, pan, _ ->
                    scale = (scale * zoom).coerceIn(1f, 5f)
                    offset = if (scale > 1f) offset + pan else androidx.compose.ui.geometry.Offset.Zero
                }
                AsyncImage(
                    model = srcOf(a), contentDescription = a.name, contentScale = ContentScale.Fit,
                    modifier = Modifier.fillMaxSize().transformable(state).graphicsLayer(scaleX = scale, scaleY = scale, translationX = offset.x, translationY = offset.y),
                )
            }
            Row(Modifier.fillMaxWidth().statusBarsPadding().padding(8.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                IconButton(Ph.X, onClose, tint = Color.White, background = Color.White.copy(alpha = 0.12f), label = "Close")
                if (a.kind != "gif" && a.url.isNotEmpty()) IconButton(Ph.DownloadSimple, onSave, tint = Color.White, background = Color.White.copy(alpha = 0.12f), label = "Save")
            }
        }
    }
    DisposableEffect(Unit) { onDispose { } }
}
