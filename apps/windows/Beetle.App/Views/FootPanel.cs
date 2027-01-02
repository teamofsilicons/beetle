namespace Beetle.App.Views;

/// <summary>
/// The foot of the chat list: who you are, and what is left of the AI accounts your silicons think with, each as its
/// company's mark inside rings. Resting on one says whose it is and when it starts over. Pressed, it opens Settings; when
/// something is wrong with Home or a silicon asks for this PC it says so, and opens Settings there.
/// </summary>
public sealed class FootPanel : Border
{
    // The one that is shown: whoever signs in next begins with their own.
    private static HomeModel Model = new(Here.Hub);
    private string _drawn = "";

    public static string? Trouble => FootSay.Trouble(Model.View, Here.Repo.Me?.Member == true);

    public FootPanel()
    {
        Model = new(Here.Hub);
        Loaded += (_, _) => { Listen(false); Listen(true); Draw(); Read(); };
        Unloaded += (_, _) => Listen(false);
        // What is left moves while silicons work.
        Talk.Media.Every(TimeSpan.FromMinutes(2), this, Read);
    }

    private void Listen(bool on)
    {
        if (on) { Model.Changed += Draw; Here.Repo.MeChanged += Changed; Here.Pc.Changed += Draw; } else { Model.Changed -= Draw; Here.Repo.MeChanged -= Changed; Here.Pc.Changed -= Draw; }
    }
    private void Changed() { Draw(); if (Model.View is null) Read(); }
    private static void Read() { if (Here.Repo.Me?.Member == true) _ = Model.Load(); }

    private void Draw()
    {
        if (Here.Repo.Me?.Account is not { } me) { Child = null; _drawn = ""; return; }
        var member = Here.Repo.Me.Member;
        var (bad, asks) = (Trouble, Here.Pc.Requests.Count + Here.Pc.Permits.Count + Here.Pc.Runner.Waiting.Count);
        List<(Provider P, HomeAccount A)> all = member && bad is null && Model.View is { } v ? [.. v.Providers.SelectMany(p => p.Accounts.Where(a => a.Connected).Select(a => (p, a)))] : [];
        var shown = FootSay.Nearest(all, x => FootSay.Rings(x.A) is { Count: > 0 } r ? r.Min(y => y.Left) : null);
        var sign = $"{me}|{bad}|{asks}|{string.Join('|', shown.Select(x => $"{x.P.Id}{x.A.Name}{string.Join(',', x.A.Meters)}"))}";
        if (sign == _drawn) return;
        _drawn = sign;
        var (says, ink, sign_) = asks > 0 ? (asks == 1 ? "1 question about this PC" : $"{asks} questions about this PC", Skin.AccentStrong, "desktop") : bad is not null ? (bad, Skin.Warn, "warning-circle") : ("", Skin.Soft, "");
        var rings = Row(5);
        foreach (var (p, a) in shown) rings.Children.Add(new UsageRings(p.Id, a).With(r => { r.ToolTip = Tip(p, a); ToolTipService.SetInitialShowDelay(r, 250); ToolTipService.SetShowDuration(r, 60_000); }));
        Child = Tap(Row(9, new Avatar(me.Who, 30), Col(0, Text(me.Name, 14, null, FontWeights.Medium, false), says.Length == 0 ? null : Row(4, Icon(sign_, 12, ink), Tiny(says, ink).Grow())).Grow().At(v: VerticalAlignment.Center),
                shown.Count > 0 ? rings : Icon("gear-six", 19, bad is null ? Skin.Second : Skin.Warn).Pad(0, 0, 5, 0)).Pad(8, 7), () => Here.Shell.Go(asks > 0 ? "pc" : bad is not null ? "home" : "settings"), 11)
            .Called(string.Join(". ", new[] { $"{me.Name}. Settings", says.OrNull() }.OfType<string>().Concat(shown.Select(x => string.Join(", ", FootSay.Rings(x.A).Select(r => $"{r.Label} {r.Left}% left").Prepend(x.A.Name)))))).Id("me");
    }

    /// <summary>An account's limits, one a line: how much is left and when it starts over.</summary>
    private static ToolTip Tip(Provider p, HomeAccount a) => new()
    {
        Content = Col(7, [Row(7, Logos.Of(p.Id, 15), Text(a.Name, 13.5, null, FontWeights.SemiBold, false)), a.Meters.Count == 0 ? Small("No limits known") : null,
            .. a.Meters.Where(m => m.LeftPercent is not null).Select(m => (UIElement)Row(14, Col(0, Small(m.Label.OrNull() ?? "Limit", Skin.Ink), m.ResetAt.OrNull() is { } at ? Tiny($"Resets in {When.Until(at)}") : null).Grow(), Small($"{m.LeftPercent}% left", UsageRings.Ink(m.LeftPercent!.Value)).Top()))]).With(c => c.MinWidth = 190).Pad(6),
    };
}

/// <summary>What is left of an AI account as rings around its company's mark, as Beetle's web draws them: a full green ring is plenty, a sliver of red is nearly out.</summary>
public sealed class UsageRings : Grid
{
    public static Brush Ink(int left) => left < 10 ? Skin.Bad : left < 25 ? Skin.B(0xE09A1A) : Skin.Good;

    public UsageRings(string provider, HomeAccount a, double size = 30)
    {
        (Width, Height, Background) = (size, size, Skin.Clear);
        var rings = FootSay.Rings(a);
        Children.Add(new Drawing_(rings, size / 30));
        Children.Add(Logos.Of(provider, (rings.Count == 0 ? 20 : rings.Count == 1 ? 15 : 11.5) * size / 30).At(HorizontalAlignment.Center, VerticalAlignment.Center));
    }

    private sealed class Drawing_(List<(string Label, int Left)> rings, double unit) : FrameworkElement
    {
        protected override void OnRender(DrawingContext d)
        {
            var mid = new Point(ActualWidth / 2, ActualHeight / 2);
            for (var i = 0; i < rings.Count; i++)
            {
                var r = (rings.Count == 1 || i == 1 ? 26.6 : 18.8) * unit / 2;
                d.DrawEllipse(null, new Pen(Skin.Pressed, 2.7 * unit), mid, r, r);
                var part = Math.Clamp(rings[i].Left / 100.0, 0, 1);
                if (part <= 0) continue;
                var pen = new Pen(Ink(rings[i].Left), 2.7 * unit) { StartLineCap = PenLineCap.Round, EndLineCap = PenLineCap.Round };
                if (part >= 0.999) { d.DrawEllipse(null, pen, mid, r, r); continue; }
                var turn = part * 2 * Math.PI;
                var g = new StreamGeometry();
                using (var c = g.Open()) { c.BeginFigure(new(mid.X, mid.Y - r), false, false); c.ArcTo(new(mid.X + r * Math.Sin(turn), mid.Y - r * Math.Cos(turn)), new(r, r), 0, part > 0.5, SweepDirection.Clockwise, true, false); }
                d.DrawGeometry(null, pen, g);
            }
        }
    }
}
