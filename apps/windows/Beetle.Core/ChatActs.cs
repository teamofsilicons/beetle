using System.Globalization;
using System.Text.RegularExpressions;

namespace Beetle.Core;

/// <summary>What a message's menu offers, in its order.</summary>
public enum Act { Reply, Copy, Forward, Edit, Pin, Unpin, Select, Save, Reactions, Info, Inspect, Edits, Report, Delete, Pack }

/// <summary>An emoji given to a message, or (<paramref name="Remove"/>) taken back. <paramref name="Image"/>: a custom emoji's picture.</summary>
public sealed record React(string Emoji, string? Image = null, bool Remove = false)
{
    public J Body => J.Obj(("emoji", Emoji), ("remove", Remove ? true : null), ("image", Remove ? null : Image));
}

/// <summary>What a message's menu offers and what each choice needs, as the web does it (web/tab/tab.js, web/app.js).</summary>
public static class Acts
{
    public static readonly string[] Quick = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

    /// <summary>Silicon DM holds it, so it can be forwarded, edited, pinned and deleted there.</summary>
    public static bool Held(Entry e, bool dm) => dm && !e.Code.IsBlank();
    public static string Copyable(Entry e) => !e.Bubbly ? "" : (e.Marked ? ChatWords.Unmark(e.Text, true) : e.Text).Trim();
    public static bool Reactable(Entry e) => e.Bubbly && e.Id.Length > 0 && !e.Id.StartsWith("local-", StringComparison.Ordinal);

    /// <param name="e">The message.</param>
    /// <param name="f">What this Beetle has.</param>
    /// <param name="reports">It takes reports: of what anybody else wrote, a silicon of one’s own too.</param>
    public static List<Act> For(Entry e, Features f, bool reports = false)
    {
        if (!e.Bubbly) return [];
        var held = Held(e, f.Dm);
        var o = new List<Act> { Act.Reply };
        if (Copyable(e).Length > 0) o.Add(Act.Copy);
        if (held) o.Add(Act.Forward);
        if (held && e.Mine && !e.Text.IsBlank()) o.Add(Act.Edit);
        if (held && f.Pins) o.Add(e.Pinned is null ? Act.Pin : Act.Unpin);
        o.Add(Act.Select);
        if (Saved(e) is not null) o.Add(Act.Save);
        if (e.Reactions.Count > 0) o.Add(Act.Reactions);
        if (StickerPacks.From(e.Attachments.FirstOrDefault(), f) is not null) o.Add(Act.Pack);
        o.Add(Act.Info);
        if (held && e.Edited) o.Add(Act.Edits);
        o.Add(Act.Inspect);
        if (held && reports && !e.Mine) o.Add(Act.Report);
        if (held && e.Deletable) o.Add(Act.Delete);
        return o;
    }

    /// <summary>
    /// The same in four groups, as the menu has them: what is done with the message; what else there is (and what a silicon added
    /// goes there); what is known of it; and reporting and deleting, by themselves. (The Mac: ChatActs.groups. The web: messageItems in tab.js.)
    /// </summary>
    public static List<Act>[] Groups(IEnumerable<Act> all)
    {
        var o = new List<Act>[] { [], [], [], [] };
        foreach (var a in all)
            o[a switch { Act.Reply or Act.Copy or Act.Forward or Act.Edit or Act.Pin or Act.Unpin => 0, Act.Info or Act.Edits or Act.Inspect => 2, Act.Report or Act.Delete => 3, _ => 1 }].Add(a);
        return o;
    }

    /// <summary>The file of a message that "Save" saves.</summary>
    public static Attachment? Saved(Entry e) => e.Attachments.FirstOrDefault(a => a.Kind is "file" or "image" or "video" || a is { Kind: "audio", Voice: false });

    public static string CopyAll(IEnumerable<Entry> list) => string.Join("\n\n", list.Select(Copyable).Where(t => t.Length > 0));

    // ---------- reactions ----------

    /// <summary>The same emoji, however it was written (with or without the mark that asks for its colour).</summary>
    public static bool Same(string a, string b) => a.Replace("\uFE0F", "") == b.Replace("\uFE0F", "");

    public static React Tapped(string emoji, Entry e) =>
        e.Reactions.FirstOrDefault(r => r.Mine && Same(r.Emoji, emoji)) is { } r ? new React(r.Emoji, null, true) : new React(emoji);
    public static React Tapped(Reaction r) => r.Mine ? new React(r.Emoji, null, true) : new React(r.Emoji, r.Image);

    /// <summary>A message's reactions as they will be once Beetle has done it.</summary>
    public static List<Reaction> Reacted(List<Reaction> list, React r)
    {
        var o = list.ToList();
        var at = o.FindIndex(x => Same(x.Emoji, r.Emoji));
        if (r.Remove)
        {
            if (at < 0 || !o[at].Mine) return list;
            if (o[at].Count <= 1) { o.RemoveAt(at); return o; }
            o[at] = o[at] with { Count = o[at].Count - 1, Mine = false, Names = o[at].Names.Where(n => n != "You").ToList(), Who = o[at].Who.Where(w => !w.Me).ToList() };
            return o;
        }
        if (at >= 0)
        {
            if (o[at].Mine) return list;
            o[at] = o[at] with { Count = o[at].Count + 1, Mine = true, Names = [.. o[at].Names, "You"] };
            return o;
        }
        o.Add(new Reaction(r.Emoji, 1, true, ["You"], r.Image, []));
        return o;
    }

    // ---------- forward ----------

    public static List<RailItem> ForwardTargets(IEnumerable<RailItem> items, string q = "")
    {
        var words = q.Trim().ToLowerInvariant();
        return items.Where(i => i.Handle is not null ? i.Stage is null or "deployed" : i.Cid is not null)
            .Where(i => words.Length == 0 || $"{i.Title} {i.AccountId}".ToLowerInvariant().Contains(words)).ToList();
    }

    public static J ForwardBody(string key, IEnumerable<string> codes, IEnumerable<RailItem> to, string stamp) => J.Obj(
        ("from", Chat.HandleOf(key) is { } h ? J.Obj(("handle", h)) : J.Obj(("cid", key[2..]))),
        ("codes", J.Texts(codes.Distinct().Take(30))),
        ("to", J.Arr(to.Take(20).Select(i => i.Handle is not null ? J.Obj(("handle", i.Handle)) : J.Obj(("cid", i.Cid))))),
        ("stamp", stamp));

    public static string ForwardSaying(int sent, int asked, string? problem) =>
        sent < asked ? $"Forwarded to {sent} of {asked} chats.{(problem is null ? "" : " " + problem)}" : asked > 1 ? $"Forwarded to {asked} chats" : "Forwarded";

    // ---------- pictures and files ----------

    public static (double W, double H) Fit(int? width, int? height, double maxWidth = 320, double maxHeight = 360)
    {
        var (w, h) = width is > 0 && height is > 0 ? ((double)width, (double)height) : (320, 240);
        var fit = Math.Min(1, Math.Min(maxWidth / w, maxHeight / h));
        return (Math.Max(1, Math.Round(w * fit)), Math.Max(1, Math.Round(h * fit)));
    }

    public static string UploadWords(long sent, long size, double took)
    {
        if (sent <= 0 || size <= 0) return "Starting…";
        if (sent >= size) return "Finishing…";
        var small = size < 1_000_000;
        string N(long v) => small ? Math.Round(v / 1000.0).ToString(CultureInfo.InvariantCulture) : (v / 1e6).ToString(size < 10_000_000 ? "0.0" : "0", CultureInfo.InvariantCulture);
        var left = took > 1.5 ? (int)Math.Round((size - sent) / (sent / took)) : 0;
        var time = left >= 60 ? $" · {(int)Math.Ceiling(left / 60.0)} min left" : left >= 5 ? $" · {left} s left" : "";
        return $"{N(sent)} of {N(size)} {(small ? "KB" : "MB")} · {sent * 100 / size}%{time}";
    }

    private static readonly Regex Fences = new(@"```[^\n]*\n?"), Marks = new(@"[*_`#>|]+"), Spaces = new(@"\s+");

    /// <summary>A message in a line: what a reply quotes, what "Editing" shows, what a notification says.</summary>
    public static string Snippet(Entry e, int max = 160)
    {
        var t = Spaces.Replace(Marks.Replace(Fences.Replace(e.Text, ""), ""), " ").Trim();
        if (t.Length > 0) return Words.Clip(t, max);
        return e.Attachments.Count == 0 ? "" : e.Attachments[0] is { Kind: "audio", Voice: false } a ? a.Name.OrNull() ?? "Audio" : e.Attachments[0].Label;
    }

    // ---------- info and inspect ----------

    public static List<(string, string)> InfoRows(Entry e, string from)
    {
        var o = new List<(string, string)>();
        if (!e.Mine && !from.IsBlank()) o.Add(("From", from));
        if (When.Exact(e.At) is { } at) o.Add(("Sent", at));
        if (e.Mine)
        {
            o.Add(("Delivered", When.Exact(e.DeliveredAt) ?? (e.Status is "read" or "delivered" ? "Yes" : "Not yet")));
            o.Add(("Read", When.Exact(e.ReadAt) ?? (e.Status == "read" ? "Yes" : "Not yet")));
        }
        if (e.Edited) o.Add(("Edited", When.Exact(e.EditedAt) ?? "Yes"));
        return o;
    }

    public static List<(string, string)> InspectFacts(Entry shown, J? got)
    {
        var m = got?["message"] ?? J.Null;
        var files = m["attachment_details"].IsArray ? m["attachment_details"].Items.Count : m["attachments"].IsArray ? m["attachments"].Items.Count : shown.Attachments.Count;
        var words = m.So("message") ?? shown.Text;
        var earlier = m["history"].Items.Count;
        var rows = new (string, string?)[]
        {
            ("Message", m.Said("message-id") ?? shown.Code ?? shown.Id),
            ("Conversation", got?.Said("conversation")),
            ("From", string.Join(" · ", new[] { m["sender"].Said("id") ?? shown.From?.Id, m["sender"].Said("uuid") }.Where(x => !x.IsBlank()))),
            ("Sent", When.Exact(m.Said("created_at") ?? shown.At)),
            ("Delivered", When.Exact(m.Said("delivered_at") ?? shown.DeliveredAt)),
            ("Read", When.Exact(m.Said("read_at") ?? shown.ReadAt)),
            ("Edited", earlier > 0 ? $"{When.Exact(m.Said("updated_at"))} · {earlier} earlier version{(earlier == 1 ? "" : "s")}" : null),
            ("Answers", m["reply"].Said("message-id")),
            ("Routed to", m.Said("routed_to")),
            ("Carries", $"{words.Length:N0} characters{(files > 0 ? $", {files} file{(files == 1 ? "" : "s")}" : "")}"),
            ("Held by", m.IsObject ? "Silicon DM" : "This Beetle"),
        };
        return rows.Where(r => !r.Item2.IsBlank()).Select(r => (r.Item1, r.Item2!)).ToList();
    }

    public static string InspectJson(Entry shown, J? got) => J.Obj(("shown", shown.Json), ("dm", got?["message"] is { IsObject: true } m ? m : null)).Indented();
}
