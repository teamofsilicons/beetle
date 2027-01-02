using System.Windows.Automation;
using System.Windows.Documents;

namespace Beetle.App.Views;

/// <summary>What the pages about terms, reports, blocking and one's data are made of. Their words are the server's (docs/trust.md).</summary>
public static class TrustParts
{
    /// <summary>A text in which "[terms]" is a link.</summary>
    public static TextBlock Linked(string? text, J links, double size = 14, Brush? ink = null)
    {
        var t = Text("", size, ink ?? Skin.Second);
        foreach (var (words, to) in TrustWords.Pieces(text, links)) t.Inlines.Add(to is null ? new Run(words) : Link(words, () => Papers.Open(to)).Called(words));
        return t;
    }
    /// <summary>The same words without the links, to be read out.</summary>
    public static string Plain(string? text, J links) => string.Concat(TrustWords.Pieces(text, links).Select(p => p.Words));

    /// <param name="all">A line each.</param>
    /// <param name="bold">What stands before the first colon says where it is, and is bold.</param>
    public static FrameworkElement Lines(IEnumerable<string> all, bool bold = false) => Col(7, [.. all.Select(x =>
    {
        var (start, after) = bold ? TrustWords.Start(x) : ("", x);
        var t = Text("", 14, Skin.Second);
        if (start.Length > 0) t.Inlines.Add(new Run(start) { FontWeight = FontWeights.SemiBold, Foreground = Skin.Ink });
        t.Inlines.Add(new Run(after));
        return (UIElement)Row(9, Text("•", 14, Skin.Faint).Top(), t.Grow());
    })]);

    /// <summary>A heading inside of a page.</summary>
    public static TextBlock Head(string words) => Text(words, 15, null, FontWeights.SemiBold).With(t => AutomationProperties.SetHeadingLevel(t, AutomationHeadingLevel.Level2));

    /// <summary>What is still missing or wrong. It is read out as it appears.</summary>
    public static TextBlock Wrong(string? words, string id) => Text(words, 14, Skin.Bad).Read(true).Id(id).Show(!words.IsBlank());
    public static void Say(this TextBlock t, string words)
    {
        t.Show(words.Length > 0);
        t.Text = words;
        t.Called(words);
        if (words.Length > 0) System.Windows.Automation.Peers.UIElementAutomationPeer.CreatePeerForElement(t)?.RaiseAutomationEvent(System.Windows.Automation.Peers.AutomationEvents.LiveRegionChanged);
    }

    /// <summary>Several lines to write in.</summary>
    public static Box Writes(string name, string id, int most = 4000) =>
        new Box { AcceptsReturn = true, TextWrapping = TextWrapping.Wrap, MinHeight = 76, MaxHeight = 220, MaxLength = most, VerticalContentAlignment = VerticalAlignment.Top, VerticalScrollBarVisibility = ScrollBarVisibility.Auto }.Called(name).Id(id);

    /// <summary>Something to tick with its words beside it, which can be long and have links in them. A press on the words ticks it too.</summary>
    public static (Tick Tick, Border Line) Ticked(string id, string? text, J links, string? small, bool on, Action<bool> to)
    {
        var tick = new Tick { IsChecked = on }.Called(string.Join(" ", new[] { Plain(text, links), small }.OfType<string>())).Id(id);
        tick.Checked += (_, _) => to(true);
        tick.Unchecked += (_, _) => to(false);
        var words = Linked(text, links, 15, Skin.Ink);
        var line = Round(Row(5, tick.Top().Pad(0, 1, 0, 0), Col(4, words, small is null ? null : Small(small)).Grow()), Skin.Clear, 12, new(10, 8, 10, 9));
        line.Cursor = Cursors.Hand;
        line.MouseLeftButtonUp += (_, e) => { if (Above<Tick>(e.OriginalSource as DependencyObject) is null && Above<Hyperlink>(e.OriginalSource as DependencyObject) is null) { tick.IsChecked = tick.IsChecked != true; tick.Focus(); } };
        return (tick, line);
    }

    /// <summary>A few ways of which one is chosen, a line each.</summary>
    public static FrameworkElement Ways(string name, IReadOnlyList<(string Value, string Words)> all, string at, Action<string> to)
    {
        var box = new Border();
        void Draw() => box.Swap(Col(0, [.. all.Select(w =>
        {
            var b = Tap(Row(10, Icon(w.Value == at ? "check-circle" : "circle", 20, w.Value == at ? Skin.Accent : Skin.LineStrong, w.Value == at), Text(w.Words, 14.5).Grow()).Pad(8, 7), () => { at = w.Value; to(at); Draw(); }).Called(w.Words).Id("way:" + w.Value);
            AutomationProperties.SetItemStatus(b, w.Value == at ? "Chosen" : "");
            return (UIElement)b;
        })]));
        Draw();
        return box.Called(name);
    }
}

/// <summary>
/// The mark "AI". It stands beside the name of a silicon that somebody else made where somebody may not know yet what it is: over
/// its chat, in calls, in groups, on invitations. Not in the list of chats.
/// </summary>
public static class Ai
{
    public static bool Needs(Who? w, Hub? of = null) => w is { IsSilicon: true } && !(of ?? Here.Hub).Repo.Made(w);
    /// <summary>A name as it is read out.</summary>
    public static string Spoken(Who w, Hub? of = null) => Needs(w, of) ? $"{w.Label}, AI" : w.Label;

    public static Border? Mark(Who? w, Hub? of = null, Brush? ink = null, double size = 11) => !Needs(w, of) ? null
        : Round(Text("AI", size, ink ?? Skin.Second, FontWeights.Medium, false), null, 5, new(4.5, 0, 4.5, 1), ink ?? Skin.LineStrong).At(v: VerticalAlignment.Center).Called("AI").Id("ai-mark");

    /// <summary>A name with the mark after it, where it needs one.</summary>
    public static FrameworkElement Beside(FrameworkElement name, Who? w, Hub? of = null, Brush? ink = null, double size = 11) =>
        Mark(w, of, ink, size) is not { } mark ? name : Row(6, name.Grow(), mark).At(name.HorizontalAlignment == HorizontalAlignment.Stretch ? HorizontalAlignment.Left : name.HorizontalAlignment).With(r => { r.Margin = name.Margin; name.Margin = new(0); });
}
