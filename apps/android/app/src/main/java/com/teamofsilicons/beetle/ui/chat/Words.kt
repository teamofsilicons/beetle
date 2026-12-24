package com.teamofsilicons.beetle.ui.chat

/**
 * What a silicon wrote, as it reads without the Markdown it is drawn with: what Copy puts on the
 * clipboard (`copy`: a link keeps its address), so it reads the same pasted into any chat. The
 * same function as Beetle's own (server/util.js unmark, and its copy in web/tab/tab.js): it takes
 * out only what the chat does not show (the marks of a heading, a quote, emphasis, a code fence,
 * a table's rule). A list's numbers are never counted again ("8)" stays "8)"), code and addresses
 * are left alone, and a mark that is no mark ("2 * 3 * 4", snake_case, "a | b") is kept. A
 * bullet's mark becomes "•", as the chat draws it.
 */
fun unmark(text: String, copy: Boolean = false): String {
    val keep = ArrayList<String>()
    fun put(s: String): String { keep.add(s); return "\u0000${keep.size - 1}\u0000" }
    val row = Regex("^\\s*\\|.*\\|\\s*$")
    fun cells(l: String) = l.trim().removePrefix("|").removeSuffix("|").split(Regex("(?<!\\\\)\\|")).joinToString(if (copy) "\t" else " ") { it.trim() }
    var s = text.replace("\u0000", "").replace("\r", "")
    s = Regex("^[ \\t]*```[^`\\n]*(?:\\n([\\s\\S]*?))?(?:\\n[ \\t]*```[ \\t]*$|(?![\\s\\S]))", RegexOption.MULTILINE).replace(s) { put(it.groupValues[1]) }
    s = Regex("`([^`\\n]+)`").replace(s) { put(it.groupValues[1]) }
    s = Regex("\\\\([*_`~#|>\\[\\]])").replace(s) { put(it.groupValues[1]) }
    s = Regex("\\[([^\\[\\]\\n]+)]\\((https?://(?:[^\\s()<]|\\([^\\s()<]*\\))+)(?:\\s+\"[^\"\\n]*\")?\\)", RegexOption.IGNORE_CASE).replace(s) {
        val (words, url) = it.destructured
        if (Regex("://|^\\s*www\\.", RegexOption.IGNORE_CASE).containsMatchIn(words)) put(url) else words + (if (copy) put(" ($url)") else "")
    }
    s = Regex("<(https?://[^\\s<>]+)>", RegexOption.IGNORE_CASE).replace(s) { put(it.groupValues[1]) }
    s = Regex("(^|[\\s(\\[\"'*_~>])((?:https?://|www\\.)[^\\s<]+)", RegexOption.IGNORE_CASE).replace(s) { it.groupValues[1] + put(it.groupValues[2]) }
    val lines = s.split('\n')
    val out = ArrayList<String>()
    val heading = Regex("^#{1,4}\\s+")
    val rule = Regex("^\\s*([-*_])\\s*\\1\\s*\\1[\\s\\-*_]*$")
    val quote = Regex("^\\s*>\\s?")
    val tableRule = Regex("^\\s*\\|[\\s:|-]+\\|\\s*$")
    val bullet = Regex("^(\\s*)[-*+]\\s+")
    var i = 0
    while (i < lines.size) {
        val l = lines[i]
        when {
            heading.containsMatchIn(l) -> out.add(heading.replaceFirst(l, ""))
            rule.matches(l) -> {}
            quote.containsMatchIn(l) -> out.add(quote.replaceFirst(l, ""))
            row.matches(l) && tableRule.matches(lines.getOrElse(i + 1) { "" }) -> {
                out.add(cells(l))
                i += 1
                while (row.matches(lines.getOrElse(i + 1) { "" })) { i += 1; out.add(cells(lines[i])) }
            }
            else -> out.add(bullet.replaceFirst(l, "$1• "))
        }
        i += 1
    }
    s = out.joinToString("\n")
    s = Regex("\\*\\*(?!\\s)([^*\\n]+?)(?<!\\s)\\*\\*").replace(s, "$1")
    s = Regex("(^|[^\\w*])\\*(?!\\s)([^*\\n]+?)(?<!\\s)\\*(?!\\w)").replace(s, "$1$2")
    s = Regex("(^|[^\\w_])_(?!\\s)([^_\\n]+?)(?<!\\s)_(?!\\w)").replace(s, "$1$2")
    s = Regex("~~(?!\\s)([^~\\n]+?)(?<!\\s)~~").replace(s, "$1")
    return Regex("\u0000(\\d+)\u0000").replace(s) { keep[it.groupValues[1].toInt()] }
}
