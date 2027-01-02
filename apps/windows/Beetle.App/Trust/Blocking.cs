namespace Beetle.App.Views;

/// <summary>Blocking somebody: the question, its Undo, and the list in Settings. What a block does is Beetle's, and so are its words.</summary>
public static class Blocking
{
    private static Blocks B => Here.Hub.Trust.Blocks;

    /// <summary>Somebody one can block or report: not oneself, and not a silicon one looks after.</summary>
    public static bool About(Who w) => ReportSheet.Can && !w.Deleted && w.Id != Here.Repo.MyId && !w.Me && !Here.Repo.Mine(w) && (w.Id.StartsWith("c:", StringComparison.Ordinal) || w.Id.StartsWith("si:", StringComparison.Ordinal));

    /// <summary>Asks, blocks, and says what it doesn't undo by itself: their way to silicons of this account.</summary>
    /// <param name="w">Whom.</param>
    /// <param name="done">It was done.</param>
    public static void Ask(Who w, Action? done = null) => Here.Do(async () =>
    {
        var b = B;
        await b.Needs();
        var all = b.Words;
        string Of(string text, string silicon = "") => TrustWords.Filled(text, ("name", w.Label), ("silicon", silicon));
        var ask = all["ask"];
        if (!await Here.Shell.Confirm(Of(ask.S("title")), $"{Of(ask.S("text"))}\n\n{Of(ask.S("more"))}".Trim(), Of(ask.S("button")), true, Of(ask.S("cancel")))) return;
        var guests = await b.Add(w.Id);
        Say.Line(Of(all.S(b.Rings(w.Id) ? "calls" : "done")), all.S("undo"), () => Here.Do(() => b.Take(w.Id)));
        done?.Invoke();
        foreach (var (handle, name) in guests)
            if (await Here.Shell.Confirm(Of(all["still"].S("text"), name), "", Of(all["still"].S("out"), name), false, Of(all["still"].S("leave"), name))) await b.Out(handle, w.Id);
    });

    public static void Undo(Who w) => Here.Do(async () =>
    {
        var b = B;
        await b.Needs();
        var t = b.Words["unblock"];
        string Of(string text) => TrustWords.Filled(text, ("name", w.Label));
        if (await Here.Shell.Confirm(Of(t.S("title")), Of(t.S("text")), Of(t.S("button")), false, Of(t.S("cancel")))) await b.Take(w.Id);
    });

    /// <summary>Both on somebody's page. Null for who can't be.</summary>
    /// <param name="w">Whose page it is.</param>
    /// <param name="first">Runs before either.</param>
    public static FrameworkElement? Rows(Who w, Action? first = null)
    {
        if (!About(w)) return null;
        var shut = B.Has(w);
        return Card(ListRow("Report", null, "flag", click: () => { first?.Invoke(); ReportSheet.Open(Core.About.Of(w)); }).Id("report"),
            ListRow(shut ? "Unblock" : "Block", null, "prohibit", click: () => { first?.Invoke(); if (shut) Undo(w); else Ask(w); }, danger: !shut).Id(shut ? "unblock" : "block"));
    }
}

/// <summary>"Blocked": whom this account blocked, each with Unblock.</summary>
public sealed class BlockedPart : RowsPart
{
    private readonly Blocks _b = Here.Hub.Trust.Blocks;

    public BlockedPart() : base("Blocked")
    {
        While(_b, b => b.Changed += Draw, b => b.Changed -= Draw);
        if (_b.Known) { Draw(); _ = _b.Read(); } else Read();
    }

    private async void Read()
    {
        Body.Child = new Dots().Left().Pad(6, 20, 0, 0);
        try { await _b.Needs(); } catch (ApiError e) { Body.Child = OrgParts.Failed(e, Read).Pad(0, 14, 0, 0); }
    }

    private void Draw()
    {
        var words = _b.Words["unblock"].S("button");
        Body.Swap(_b.All.Count == 0 ? Small(_b.Words.S("none")).Pad(4, 20, 0, 0).Id("none-blocked")
            : Card([.. _b.All.Select(w => (UIElement)Row(12, new Avatar(w, 38), Col(1, Ai.Beside(Text(w.Label, 14.5, null, null, false), w), Small(w.Id, null, false)).Grow().At(v: VerticalAlignment.Center),
                Btn(words, Kind.Second, null, () => Blocking.Undo(w)).Called($"{words} {w.Label}").Id("unblock:" + w.Id)).Pad(14, 9))]).Pad(0, 14, 0, 0));
    }
}
