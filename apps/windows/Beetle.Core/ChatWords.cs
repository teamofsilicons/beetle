using System.Text.RegularExpressions;

namespace Beetle.Core;

/// <summary>
/// What a silicon wrote, as it reads without the Markdown it is drawn with: the same function as
/// Beetle's own (server/util.js unmark, web/tab/tab.js). It takes out only what the chat does not show.
/// </summary>
public static partial class ChatWords
{
    private const RegexOptions M = RegexOptions.Multiline | RegexOptions.CultureInvariant, I = RegexOptions.IgnoreCase | RegexOptions.CultureInvariant;
    private static readonly Regex Fence = new(@"^[ \t]*```[^`\n]*(?:\n([\s\S]*?))?(?:\n[ \t]*```[ \t]*$|(?![\s\S]))", M);
    private static readonly Regex Code = new(@"`([^`\n]+)`");
    private static readonly Regex Escaped = new(@"\\([*_`~#|>\[\]])");
    private static readonly Regex MdLink = new(@"\[([^\[\]\n]+)]\((https?://(?:[^\s()<]|\([^\s()<]*\))+)(?:\s+""[^""\n]*"")?\)", I);
    private static readonly Regex Addressy = new(@"://|^\s*www\.", I);
    private static readonly Regex Angled = new(@"<(https?://[^\s<>]+)>", I);
    private static readonly Regex Bare = new(@"(^|[\s(\[""'*_~>])((?:https?://|www\.)[^\s<]+)", I);
    private static readonly Regex Heading = new(@"^#{1,4}\s+");
    private static readonly Regex Rule = new(@"^\s*([-*_])\s*\1\s*\1[\s\-*_]*$");
    private static readonly Regex Quote = new(@"^\s*>\s?");
    private static readonly Regex Row = new(@"^\s*\|.*\|\s*$");
    private static readonly Regex TableRule = new(@"^\s*\|[\s:|-]+\|\s*$");
    private static readonly Regex Bullet = new(@"^(\s*)[-*+]\s+");
    private static readonly Regex CellEdge = new(@"(?<!\\)\|");
    private static readonly Regex Bold = new(@"\*\*(?!\s)([^*\n]+?)(?<!\s)\*\*");
    private static readonly Regex Star = new(@"(^|[^\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?!\w)");
    private static readonly Regex Under = new(@"(^|[^\w_])_(?!\s)([^_\n]+?)(?<!\s)_(?!\w)");
    private static readonly Regex Strike = new(@"~~(?!\s)([^~\n]+?)(?<!\s)~~");
    private static readonly Regex Kept = new("\u0000(\\d+)\u0000");

    /// <param name="copy">For the clipboard: a link keeps its address, a table's cells are told apart.</param>
    public static string Unmark(string text, bool copy = false)
    {
        var keep = new List<string>();
        string Put(string s) { keep.Add(s); return $"\u0000{keep.Count - 1}\u0000"; }
        string Cells(string l)
        {
            var t = l.Trim();
            if (t.StartsWith('|')) t = t[1..];
            if (t.EndsWith('|')) t = t[..^1];
            return string.Join(copy ? "\t" : " ", CellEdge.Split(t).Select(c => c.Trim()));
        }
        var s = text.Replace("\u0000", "").Replace("\r", "");
        s = Fence.Replace(s, m => Put(m.Groups[1].Value));
        s = Code.Replace(s, m => Put(m.Groups[1].Value));
        s = Escaped.Replace(s, m => Put(m.Groups[1].Value));
        s = MdLink.Replace(s, m => Addressy.IsMatch(m.Groups[1].Value) ? Put(m.Groups[2].Value) : m.Groups[1].Value + (copy ? Put($" ({m.Groups[2].Value})") : ""));
        s = Angled.Replace(s, m => Put(m.Groups[1].Value));
        s = Bare.Replace(s, m => m.Groups[1].Value + Put(m.Groups[2].Value));
        var lines = s.Split('\n');
        string Line(int n) => n < lines.Length ? lines[n] : "";
        var made = new List<string>();
        for (var i = 0; i < lines.Length; i++)
        {
            var l = lines[i];
            if (Heading.IsMatch(l)) made.Add(Heading.Replace(l, ""));
            else if (Rule.IsMatch(l)) { }
            else if (Quote.IsMatch(l)) made.Add(Quote.Replace(l, "", 1));
            else if (Row.IsMatch(l) && TableRule.IsMatch(Line(i + 1)))
            {
                made.Add(Cells(l));
                i++;
                while (Row.IsMatch(Line(i + 1))) made.Add(Cells(lines[++i]));
            }
            else made.Add(Bullet.Replace(l, m => m.Groups[1].Value + "• ", 1));
        }
        s = string.Join('\n', made);
        s = Bold.Replace(s, "$1");
        s = Star.Replace(s, "$1$2");
        s = Under.Replace(s, "$1$2");
        s = Strike.Replace(s, "$1");
        return Kept.Replace(s, m => int.TryParse(m.Groups[1].Value, out var n) && n < keep.Count ? keep[n] : "");
    }

    // ---------- ":smile" and "@" ----------

    // At the start, or after a space or "(": not in "10:30", "http://", "si:ana" nor inside a word.
    private static readonly Regex Smiling = new(@"(?:^|[\s(]):([a-z0-9_+-]{2,32}(?: [a-z0-9_+-]+){0,3})\z", I);
    private static readonly Regex Smile = new(@"(?:^|[\s(]):([a-z0-9_+-]{1,40}):\z", I);

    /// <summary>The name in ":smile:" when it was typed in full and ends at the caret, and where it begins.</summary>
    public static (int At, string Name)? Whole(string text, int caret)
    {
        caret = Math.Clamp(caret, 0, text.Length);
        return caret > 2 && text[caret - 1] == ':' && Smile.Match(text[..caret]) is { Success: true } m ? (m.Groups[1].Index - 1, m.Groups[1].Value) : null;
    }

    /// <summary>An id named in a message: "@c:ana", "@si:scout". The reader sees their own name for it.</summary>
    private static readonly Regex Mention = new(@"(?<![\w@/])@((?:c|si|g):[a-z0-9][a-z0-9_-]{0,63})", I);

    public readonly record struct Named(int At, int Length, string Id);
    public static List<Named> Mentions(string text) => Mention.Matches(text).Select(m => new Named(m.Index, m.Length, m.Groups[1].Value.ToLowerInvariant())).ToList();

    /// <summary>The text with each mention as the reader knows them; an id nobody knows stays as it was sent.</summary>
    public static string WithNames(string text, Func<string, string?> name) => Mention.Replace(text, m => name(m.Groups[1].Value.ToLowerInvariant()) is { } n ? "@" + n : m.Value);

    /// <summary>What is being typed at the caret when it starts with "@", with a "/" that opens the message, or with the ":" of an emoji's name. That may be a few words (":ship it"): whether they are one, or a sentence that goes on, <see cref="Emojis.For"/> knows.</summary>
    public static (char Mark, int At, string Word)? Typed(string text, int caret)
    {
        caret = Math.Clamp(caret, 0, text.Length);
        var from = caret;
        while (from > 0 && !char.IsWhiteSpace(text[from - 1])) from--;
        if (from == caret) return null;
        var word = text[from..caret];
        if (word[0] == '/' && from == 0) return ('/', from, word[1..]);
        if (word[0] == '@') return ('@', from, word[1..]);
        return text.LastIndexOf(':', caret - 1) >= Math.Max(0, caret - 140) && Smiling.Match(text[..caret]) is { Success: true } m ? (':', m.Groups[1].Index - 1, m.Groups[1].Value) : null;
    }
}
