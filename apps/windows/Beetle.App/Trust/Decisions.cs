using System.Windows.Automation;

namespace Beetle.App.Views;

/// <summary>A decision of our team about somebody, or about the organization they run: what it says, why, and the field to answer it with, once.</summary>
public static class Decisions
{
    /// <summary>The rule, and our team's words.</summary>
    public static FrameworkElement Why(J act, string? title = null)
    {
        var rule = Text("", 14.5);
        rule.Inlines.Add(Link(act["rule"].S("title"), () => Papers.Open(act["rule"].S("url"))).Called(act["rule"].S("title")));
        return Col(5, title.IsBlank() ? null : TrustParts.Head(title!), rule, act.Said("words") is { } words ? Text(words, 14.5, Skin.Second) : null);
    }

    /// <param name="act">The decision.</param>
    /// <param name="label">On a button that opens the field. Null: it is there at once.</param>
    /// <param name="changed">What was written has arrived.</param>
    public static FrameworkElement? Answer(J act, string? label, Action<J> changed)
    {
        var o = act["object"];
        if (o["said"] is { IsObject: true } said)
        {
            var a = said["answer"];
            return Col(6, Quoted(said.S("words")), Small(string.Join(" · ", new[] { said.Said("by"), TrustWords.LongDay(said.Said("at")) }.OfType<string>())), said.Said("text") is { } text ? Text(text, 14.5, Skin.Second) : null,
                !a.IsObject ? null : Col(4, a.Said("title") is { } t ? TrustParts.Head(t) : null, a.Said("words") is { } words ? Text(words, 14.5, Skin.Second) : null, a.B("kept") && o.Said("elsewhere") is { } there ? Small(there) : null)).Id("act-said");
        }
        if (!o.B("open")) return null;
        var box = new Border();
        FrameworkElement Form() => Writing(label ?? o.S("button"), o.S("text"), o.S("button"), "object", async words => changed(await Here.Hub.Trust.Object(act.S("id"), words)), o.Said("elsewhere"));
        if (label.IsBlank()) { box.Child = Form(); return box; }
        box.Child = Btn(label!, Kind.Second, null, () => { box.Child = Form(); box.Later(() => box.MoveFocus(new TraversalRequest(FocusNavigationDirection.First)), DispatcherPriority.Input); }).Left().Id("object-open");
        return box;
    }

    public static Border Quoted(string words) => new() { BorderBrush = Skin.LineStrong, BorderThickness = new(3, 0, 0, 0), Padding = new(10, 1, 0, 1), Child = Text(words, 14.5) };

    /// <summary>A few lines to our team. They stay where they couldn't be sent.</summary>
    public static FrameworkElement Writing(string name, string about, string button, string id, Func<string, Task> send, string? under = null)
    {
        var field = TrustParts.Writes(name, id);
        AutomationProperties.SetHelpText(field, about);
        var go = Btn(button, Kind.Primary).Id(id + "-send");
        go.IsEnabled = false;
        field.Changes(v => go.IsEnabled = v.Trim().Length >= 3);
        go.Does(() => send(field.Text.Trim()));
        return Col(8, Text(about, 14, Skin.Second), field, go.Left(), under.IsBlank() ? null : Small(under));
    }
}

/// <summary>"Rules and reports": what was decided about them or the organization they run, what came of what they reported, and where the terms, the rules and our addresses are.</summary>
public sealed class RulesPart : RowsPart
{
    private readonly Trust _t = Here.Hub.Trust;
    private string _shown = "";

    public RulesPart() : base("Rules and reports")
    {
        Body.Child = new Dots().Left().Pad(6, 20, 0, 0);
        While(_t, t => t.Heard += Heard, t => t.Heard -= Heard);
        Draw();
    }
    private void Heard(string what) { if (what is "report" or "act") Draw(); }

    private async void Draw()
    {
        IReadOnlyList<J> acts, reports;
        try
        {
            if (_t.Now is null) await _t.Ask();
            if (_t.Now is null && _t.Problem is { } e) throw e;
            acts = await _t.Acts();
            reports = await _t.Reports();
        }
        catch (ApiError e) { if (_shown.Length == 0) Body.Child = OrgParts.Failed(e, Draw).Pad(0, 14, 0, 0); return; }
        var now = $"{J.Arr([.. acts])}{J.Arr([.. reports])}";
        // Being written in, it stays as it is.
        if (now == _shown || _shown.Length > 0 && Under(Body).OfType<Box>().Any(b => b.Text.Trim().Length > 0)) return;
        _shown = now;
        void Anew() { foreach (var b in Under(Body).OfType<Box>()) b.Text = ""; Draw(); }
        var mail = _t.Now?["contact"] ?? J.Null;
        Body.Child = Col(0, [
            .. acts.Count == 0 ? [] : acts.Select(a => (UIElement)Act(a, Anew)).Prepend(Section("About your account")),
            .. reports.Count == 0 ? [] : reports.Select(r => (UIElement)Report(r, Anew)).Prepend(Section("What you reported")),
            Section("What counts here"), Card([.. new[] { ("/terms", "Terms"), ("/rules", "Rules"), ("/privacy", "Privacy"), ("/delete-account", "Deleting your account") }.Select(p => (UIElement)ListRow(p.Item2, null, null, click: () => Papers.Open(p.Item1)).Id("paper:" + p.Item1[1..])),
                .. new[] { ("abuse", "Write to us about a report"), ("safety", "Write to us about safety"), ("privacy", "Write to us about your data"), ("grievance", "Grievance officer") }.Where(c => mail.Said(c.Item1) is not null)
                    .Select(c => (UIElement)ListRow(c.Item2, mail.S(c.Item1), null, click: () => Web.Open("mailto:" + mail.S(c.Item1))).Id("contact:" + c.Item1))])]);
        // Read now: the mark at its name goes.
        foreach (var what in new[] { "reports", "acts" }) if (_t.Now?["news"].I(what) > 0) try { await _t.Seen(what); } catch (ApiError) { }
    }

    private static Border Box_(string id, params UIElement?[] what) => Round(Col(9, what), Skin.White, 14, new(16, 13, 16, 15), Skin.Line).Pad(0, 0, 0, 10).Id(id);

    private static Border Act(J a, Action anew)
    {
        var over = a["over"];
        return Box_("act:" + a.S("id"), Col(1, TrustParts.Head(over.Said("title") ?? a.S("title")), Small(string.Join(" · ", new[] { a["org"].Said("name"), TrustWords.LongDay(a.Said("at")) }.OfType<string>()))),
            Text(over.IsObject ? string.Join(" ", new[] { over.Said("text"), over.Said("words") }.OfType<string>()) : a.S("text"), 14.5, Skin.Second), Decisions.Why(a), Decisions.Answer(a, null, _ => anew()));
    }

    private Border Report(J r, Action anew)
    {
        var (w, again) = (r["result"], r["again"]);
        var at = r.S("state") switch { "arrived" => "We have it", "looking" => "We’re looking at it", "done" => "Answered", _ => null };
        return Box_("report:" + r.S("id"), Col(1, TrustParts.Head($"{r["kind"].S("label")}: {r["about"].S("name")}"), Small(string.Join(" · ", new[] { TrustWords.LongDay(r.Said("at")), r.Said("no"), at }.OfType<string>()))),
            w.Said("text") is { } text ? Text(text, 14.5, Skin.Second) : null, w.Said("words") is { } words ? Text(words, 14.5, Skin.Second) : null,
            (again["said"].Said("words") ?? again["said"].Text).OrNull() is { } said ? Decisions.Quoted(said) : null,
            !again.B("open") ? null : Decisions.Writing(again.S("text"), again.S("text"), "Send", "again", async v => { await _t.Again(r.S("id"), v); anew(); }));
    }
}
