using System.Globalization;

namespace Beetle.Core;

/// <summary>A chat as a file: every message of it, oldest first, as text to read or as JSON for another program. (The same file as the web's, web/chat-save.js.)</summary>
public static class ChatSave
{
    private static string What(Attachment a) => a.Voice ? "Voice note" : a.Sticker is not null ? "Sticker" : a.Kind switch { "image" => "Photo", "gif" => "GIF", "video" => "Video", "audio" => "Audio", "link" => "Link", _ => "File" };
    private static string NameOf(Entry e, string me) => e.Role == "user" ? me : e.From?.Label ?? "";

    public static string Text(IReadOnlyList<Entry> all, string title, string me, DateTime? now = null, CultureInfo? culture = null)
    {
        culture ??= CultureInfo.CurrentCulture;
        string Day(DateTime d) => d.ToString("D", culture);
        var (lines, last) = (new List<string> { title, $"Saved from Beetle on {Day(now ?? DateTime.Now)}. {all.Count.ToString("N0", culture)} message{(all.Count == 1 ? "" : "s")}." }, "");
        foreach (var e in all)
        {
            var at = When.Parse(e.At)?.ToLocalTime().DateTime;
            if (at is { } d && Day(d) != last) { last = Day(d); lines.AddRange(["", $"--- {last} ---"]); }
            lines.AddRange(["", string.Join(" · ", new[] { NameOf(e, me), at?.ToString("t", culture) ?? "" }.Where(x => x.Length > 0))]);
            if (e.Reply is { Text.Length: > 0 } r) { var words = string.Join(' ', r.Text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)); lines.Add($"> {(r.From.Label.Length > 0 ? r.From.Label + ": " : "")}{(words.Length > 200 ? words[..200] : words)}"); }
            if (e.Text.Length > 0) lines.Add(e.Text);
            foreach (var a in e.Attachments) lines.Add($"[{What(a)}{(a.Name.Length > 0 ? ": " + a.Name : "")}]{(a.Transcript.Length > 0 ? " " + a.Transcript : "")}");
        }
        return string.Join('\n', lines) + "\n";
    }

    public static string Json(IReadOnlyList<Entry> all, string title, string me, DateTimeOffset? now = null) => J.Obj(("chat", title), ("saved_at", When.Iso(now)), ("messages", J.Arr(all.Select(e => J.Obj(
        ("at", e.At ?? ""), ("from", J.Obj(("id", e.From?.Id ?? ""), ("name", NameOf(e, me)))), ("text", e.Text),
        ("attachments", e.Attachments.Count == 0 ? null : J.Arr(e.Attachments.Select(a => J.Obj(("what", What(a)), ("name", a.Name), ("transcript", a.Transcript.OrNull()))))),
        ("reply_to", e.Reply is { Text.Length: > 0 } r ? J.Obj(("from", r.From.Label), ("text", r.Text)) : null), ("edited", e.Edited ? true : null)))))).Indented() + "\n";

    /// <summary>A file's name from a chat's: nothing a disk minds.</summary>
    public static string Name(string title, DateTime? now = null)
    {
        var clean = string.Join(' ', new string([.. title.Select(c => "/\\:*?\"<>|".Contains(c) || char.IsControl(c) ? ' ' : c)]).Split(' ', StringSplitOptions.RemoveEmptyEntries));
        if (clean.Length > 80) clean = clean[..80].TrimEnd();
        return $"{(clean.Length > 0 ? clean : "Chat")} {(now ?? DateTime.Now).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)}";
    }

    /// <summary>The whole chat from Beetle, a page at a time, which marks nothing as read.</summary>
    public static async Task<List<Entry>> All(Api api, RailItem i, Action<int> so, CancellationToken stop)
    {
        var at = i.Handle is { } h ? $"/api/silicons/{h.Enc()}/chat" : $"/api/chats/{(i.Cid ?? "").Enc()}/chat";
        var (pages, before, n) = (new List<List<Entry>>(), (string?)null, 0);
        while (true)
        {
            stop.ThrowIfCancellationRequested();
            var j = await api.Get($"{at}?peek=1{(before is null ? "" : $"&before={before.Enc()}")}");
            if (j.Said("problem") is { } problem) throw new IOException(problem);
            var page = new History(j);
            pages.Insert(0, page.Entries);
            so(n += page.Entries.Count);
            if (page.Older is null || page.Older == before) return [.. pages.SelectMany(p => p)];
            before = page.Older;
        }
    }
}
