using System.Windows.Automation;

namespace Beetle.App.Views;

/// <summary>The small card above the foot of the chats: terms that are about to change, and now and then a reminder of the rules. One at a time, never over anything, and not while the card about counting stands there.</summary>
public sealed class TrustCard : Border
{
    private readonly Trust _t = Here.Hub.Trust;
    private readonly Measure _m = Here.Hub.Measure;
    private string _is = "";

    public TrustCard()
    {
        this.Id("trust-card").Show(false);
        Loaded += (_, _) => { Listen(false); Listen(true); Draw(); };
        Unloaded += (_, _) => Listen(false);
    }
    private void Listen(bool on) { if (on) { _t.Changed += Draw; _m.Changed += Draw; } else { _t.Changed -= Draw; _m.Changed -= Draw; } }

    private void Draw()
    {
        var what = _m.Words is null ? _t.Card : null;
        var now = what is null ? "" : $"{what}{_t.Now![what]}";
        if (now == _is) return;
        _is = now;
        this.Show(what is not null);
        if (what is null) { Child = null; return; }
        var c = _t.Now![what];
        static TextBlock Head(string words) => Text(words, 14, null, FontWeights.SemiBold).With(t => AutomationProperties.SetHeadingLevel(t, AutomationHeadingLevel.Level2));
        TextBlock Read(string words, string to) { var t = Small(""); t.Inlines.Add(Link(words, () => Papers.Open(to)).Called(words)); return t; }
        var ok = Btn(c.S("button"), Kind.Second).Id("trust-ok").Does(() => _t.Seen(what));
        ok.HorizontalAlignment = HorizontalAlignment.Stretch;
        FrameworkElement words = what == "remind" ? Col(4, Head(c.S("title")), TrustParts.Linked(c.S("text"), c["links"], 13, Skin.Soft))
            : Col(12, [.. c["items"].Items.Select(i => (UIElement)Col(5, Head(i.S("title")), Small(c.S("text")), TrustParts.Lines(i["changes"].Items.Select(x => x.Text ?? "")), Read(c.S("read"), i.S("url")))), Small(c.S("after"))]);
        // A long list of changes scrolls: the chats keep the larger part.
        Child = Round(Col(10, Scroll(words).With(s => s.MaxHeight = 190), ok), Skin.White, 12, new(12), Skin.Line).Pad(8, 4, 8, 8).Called(what == "remind" ? c.S("title") : c["items"][0].S("title"));
    }
}
