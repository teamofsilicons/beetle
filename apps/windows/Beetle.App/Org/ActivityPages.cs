using System.Windows.Automation;
using System.Windows.Automation.Peers;
using System.Windows.Automation.Provider;

namespace Beetle.App.Org;

// When an organization's people were in Beetle and how much (Core/Org/Activity.cs). Never what was said.

/// <summary>What the three pages share: how far back, the picture of the days, the numbers of one person.</summary>
public static class ActivityBits
{
    public static FrameworkElement Spans(Activity m) => OrgParts.Tabs("How far back", ActivityLook.Spans, $"{m.Look.Days}", v => Here.Do(() => m.Far(int.Parse(v, System.Globalization.CultureInfo.InvariantCulture))));

    public static IEnumerable<FrameworkElement?> Of(Activity m)
    {
        var p = m.One;
        var (days, calls) = (p?.Days ?? 0, p?.Much.Calls ?? 0);
        return
        [
            new DayChart(m.Bars).Pad(0, 14, 0, 0),
            OrgBits.Numbers([($"{days}", days == 1 ? "day here" : "days here"), ($"{calls:N0}", calls == 1 ? "call" : "calls"), (p?.Devices.Count > 0 ? string.Join(", ", p.Devices) : "–", "used")]).Pad(0, 12, 0, 0),
            p?.Silicons.Count > 0 ? Section("By silicon") : null,
            p?.Silicons.Count > 0 ? Card([.. p.Silicons.Select(s => (UIElement)ListRow(s.Who.Name, null, null, new Avatar(s.Who, 32), OrgBits.End(s.Much.Messages, s.Much.CallsSaid)).Called($"{s.Who.Name}, {s.Much.Messages}{(s.Much.Calls > 0 ? $", {s.Much.CallsSaid}" : "")}"))]).Id("by-silicon") : null,
        ];
    }

    /// <summary>What was changed, by day, and by whom. A member has only what is by or about them.</summary>
    /// <param name="draw">Draws the page again, with more of it.</param>
    public static IEnumerable<FrameworkElement?> Log(Activity m, string org, Action draw)
    {
        var days = m.ByDay.ToList();
        return
        [
            OrgBits.Top("What changed", days.Count == 0 ? null : Btn("Download", Kind.Quiet, "download-simple").Does(() => Save(m, org)).With(b => b.MinHeight = 30).Id("log-save")),
            m.Missing ? OrgParts.Noted(m.Misses).Pad(0, 0, 0, 10).Id("log-misses") : null,
            days.Count == 0 && m.HasMore ? null : days.Count == 0 ? Small("Nothing yet.").Pad(4, 0) : Round(Col(0, [.. days.SelectMany((d, i) => new UIElement[] { Small(d.Day, Skin.Second).With(t => t.FontWeight = FontWeights.Medium).Pad(0, i == 0 ? 0 : 14, 0, 4) }
                .Concat(d.Items.Select(e => (UIElement)Row(14, Text(e.Text, 14).Top().Grow(), Small(When.Clock(e.At), null, false).Top().Pad(0, 1, 0, 0)).Pad(0, 4))))]), Skin.White, 14, new(16, 13, 16, 11), Skin.Line).Id("log"),
            m.HasMore ? OrgBits.Act("Show more", async () => { await m.ShowMore(); draw(); }).Left().Pad(0, 10, 0, 6).Id("log-more") : null,
        ];
    }

    private static async Task Save(Activity m, string org)
    {
        var d = new Microsoft.Win32.SaveFileDialog { FileName = $"{org}-log.csv", DefaultExt = "csv", Filter = "CSV|*.csv" };
        if (d.ShowDialog(Here.Shell) != true) return;
        await using (var f = File.Create(d.FileName)) await m.Hub.Api.Download(m.Csv, f);
        Say.Line("Saved.", "Show it", () => Talk.ChatFiles.Reveal(d.FileName));
    }
}

/// <summary>Everybody, or one of them, and below it what was changed in the organization and by whom.</summary>
public sealed class ActivityPart : OrgPart
{
    private readonly Activity _m;
    private readonly string? _who;
    private readonly Border _team = new();
    private string _teams = "";

    public ActivityPart(string? who) : base("Activity")
    {
        (_who, _m) = (who, new(Hub, who));
        Shows(_m.Read, Draw, top: Row(8, ActivityBits.Spans(_m), new Border().Grow(), who is null ? _team : null).Pad(0, 14, 0, 0));
    }
    public override void Dispose() { base.Dispose(); _m.Dispose(); }

    private FrameworkElement Draw()
    {
        var teams = _m.Teams;
        if (_who is null && string.Join('\n', teams.Select(t => t.Id + t.Name)) is var now && now != _teams)
        {
            _teams = now;
            _team.Child = Choice([("", Can.Activity == "all" ? "Everybody" : "All your teams"), .. teams.Select(t => (t.Id, t.Name))], _m.Look.Team, v => Here.Do(() => _m.In(v))).AtMost(230).Called("Team").Id("activity-team");
        }
        if (_who is not null)
        {
            var still = _m.Now(_who);
            var who = still?.Who ?? _m.One?.Who;
            return Col(0, [who is null ? null : Row(10, new Avatar(who, 30), Text(who.Name, 16, null, FontWeights.SemiBold, false).Id("activity-who"), Small(still?.Last ?? (_m.One is { } one ? _m.Here(one) : ""), null, false).Grow(), still is null ? null : OrgBits.More("Their page", "org/members/" + _who)).Pad(0, 16, 0, 0),
                .. ActivityBits.Of(_m), .. ActivityBits.Log(_m, Org.Id, Show), OrgBits.Foot(OrgWords.WhenNotWhat)]);
        }
        var people = _m.People;
        return Col(0, [new DayChart(_m.Bars).Pad(0, 14, 0, 0), Section(people.Count == 1 ? "1 person was here" : $"{people.Count} people were here"),
            people.Count == 0 ? Small("Nobody in these days.").Pad(4, 0) : Card([.. people.Select(p => (UIElement)ListRow(p.Who.Name, string.Join(" · ", new[] { _m.About(p), string.Join(", ", p.Devices).OrNull() }.OfType<string>()), null, new Avatar(p.Who, 34),
                Row(10, OrgBits.End(p.Much.Messages, p.Much.CallsSaid), Icon("caret-right", 14, Skin.Faint)), () => Here.Shell.Go("org/activity/" + p.Who.Uuid)).Called($"{p.Who.Name}, {_m.About(p)}, {p.Much.Messages}{(p.Much.Calls > 0 ? $", {p.Much.CallsSaid}" : "")}").Id("active:" + p.Who.Uuid))]).Id("active"),
            .. ActivityBits.Log(_m, Org.Id, Show), OrgBits.Foot(OrgWords.WhenNotWhat)]);
    }
}

/// <summary>Privacy, for somebody in an organization: the page its admins see, with only this person on it.</summary>
public sealed class OwnPart : OrgPart
{
    private readonly Activity _m;

    public OwnPart() : base("Privacy")
    {
        _m = new(Hub, own: true);
        Shows(_m.Read, () => Col(0, [.. ActivityBits.Of(_m), .. ActivityBits.Log(_m, Org.Id, Show), OrgBits.Foot(OrgWords.NotYourMessages)]),
            top: Col(0, new CountRows().Pad(0, 14, 0, 0), Section(OrgWords.SeenOfYou(Org.Name)), Small(OrgWords.SamePage).Pad(4, 0, 4, 12), ActivityBits.Spans(_m)));
    }
    public override void Dispose() { base.Dispose(); _m.Dispose(); }
}

/// <summary>
/// Messages by day, or by week where there are many: one column each. What one stands for is said in the line above them, under the
/// pointer and with the arrow keys; while none is pointed at, the line says the whole.
/// </summary>
public sealed class DayChart : Border
{
    private readonly IReadOnlyList<DayBar> _all;
    private readonly TextBlock _big = Text("", 21, null, FontWeights.SemiBold, false), _about = Small("", Skin.Second, false);
    private readonly Columns _bars;

    public DayChart(IReadOnlyList<DayBar> all)
    {
        _all = all;
        _bars = new(all, Light);
        _about.Margin = new(0, 5, 0, 0);
        var top = Tiny($"{Math.Max(1, all.Select(b => b.Sent).DefaultIfEmpty(0).Max()):N0}", Skin.Faint).Right();
        var days = new Grid();
        void Day(DayBar b, HorizontalAlignment h) => days.Children.Add(Tiny($"{b.From:d MMM}").At(h));
        if (all.Count > 0) Day(all[0], HorizontalAlignment.Left);
        if (all.Count > 4) Day(all[(all.Count - 1) / 2], HorizontalAlignment.Center);
        if (all.Count > 1) Day(all[^1], HorizontalAlignment.Right);
        (Background, BorderBrush, BorderThickness, CornerRadius, Padding) = (Skin.White, Skin.Line, new(1), new(14), new(18, 12, 18, 12));
        Child = Col(0, Row(8, _big, _about.Grow(), top.Top()), _bars.Pad(0, 6, 0, 5), days);
        this.Id("day-chart");
        Light(-1);
    }

    private void Light(int i)
    {
        var (one, sent) = (i >= 0 && i < _all.Count ? _all[i] : null, i < 0 ? _all.Sum(b => b.Sent) : _all[i].Sent);
        _big.Text = $"{sent:N0}";
        var calls = one is null ? "" : new Much(one.Sent, 0, one.Calls, one.Seconds).CallsSaid;
        _about.Text = one is null ? $"{(sent == 1 ? "message" : "messages")} to silicons" : $"{(sent == 1 ? "message" : "messages")}{(calls.Length > 0 ? $", {calls}" : "")} · {one.Named}";
    }

    private sealed class Columns : FrameworkElement, IKeepsPlace
    {
        private const double High = 96, Gap = 2;
        private readonly IReadOnlyList<DayBar> _all;
        private readonly Action<int> _light;
        private readonly double _top;
        public int Lit { get; private set; } = -1;
        /// <summary>By its day: another one may have come since.</summary>
        public object? Place { get => Lit < 0 ? null : _all[Lit].From; set { for (var i = 0; i < _all.Count; i++) if (_all[i].From.Equals(value)) To(i); } }
        public string Says => _all.Count == 0 ? "" : _all[Lit < 0 ? _all.Count - 1 : Lit] is var b ? $"{b.Named}: {b.Says}" : "";

        public Columns(IReadOnlyList<DayBar> all, Action<int> light)
        {
            (_all, _light, _top, Height, Focusable) = (all, light, Math.Max(1, all.Select(b => b.Sent).DefaultIfEmpty(0).Max()), High, all.Count > 0);
            SetResourceReference(FocusVisualStyleProperty, "Focus");
            this.Called(all.Any(b => b.From != b.To) ? "Messages by week" : "Messages by day").Id("day-bars");
        }

        protected override Size MeasureOverride(Size s) => new(double.IsInfinity(s.Width) ? 300 : s.Width, High);
        private double Step => ActualWidth / Math.Max(1, _all.Count);

        protected override void OnRender(DrawingContext d)
        {
            // All of it takes the pointer, also where a column is low.
            d.DrawRectangle(Skin.Clear, null, new(0, 0, ActualWidth, High));
            d.DrawRectangle(Skin.Line, null, new(0, High - 1, ActualWidth, 1));
            var wide = Math.Min(Step - Gap, 22);
            for (var i = 0; i < _all.Count; i++)
            {
                var x = i * Step + (Step - wide) / 2;
                if (i == Lit) d.DrawRoundedRectangle(Skin.Muted, null, new(i * Step, 0, Step, High - 1), 3, 3);
                if (_all[i].Sent == 0) continue;
                var h = Math.Max(3, _all[i].Sent / _top * (High - 3));
                var r = Math.Min(3.5, Math.Min(wide, h) / 2);
                var bar = new StreamGeometry();
                using (var g = bar.Open())
                {
                    g.BeginFigure(new(x, High - 1), true, true);
                    g.LineTo(new(x, High - 1 - h + r), false, false);
                    g.ArcTo(new(x + r, High - 1 - h), new(r, r), 0, false, SweepDirection.Clockwise, false, false);
                    g.LineTo(new(x + wide - r, High - 1 - h), false, false);
                    g.ArcTo(new(x + wide, High - 1 - h + r), new(r, r), 0, false, SweepDirection.Clockwise, false, false);
                    g.LineTo(new(x + wide, High - 1), false, false);
                }
                bar.Freeze();
                d.DrawGeometry(i == Lit ? Skin.AccentStrong : Skin.Accent, null, bar);
            }
        }

        private void To(int i)
        {
            if (i == Lit || _all.Count == 0) return;
            Lit = i < 0 ? -1 : Math.Clamp(i, 0, _all.Count - 1);
            InvalidateVisual();
            _light(Lit);
            (UIElementAutomationPeer.FromElement(this) as Peer)?.Tell();
        }

        protected override void OnMouseMove(MouseEventArgs e) { base.OnMouseMove(e); To((int)Math.Clamp(e.GetPosition(this).X / Step, 0, _all.Count - 1)); }
        protected override void OnMouseLeave(MouseEventArgs e) { base.OnMouseLeave(e); if (!IsKeyboardFocused) To(-1); }
        protected override void OnMouseDown(MouseButtonEventArgs e) { base.OnMouseDown(e); Focus(); }
        protected override void OnGotKeyboardFocus(KeyboardFocusChangedEventArgs e) { base.OnGotKeyboardFocus(e); if (Lit < 0) To(_all.Count - 1); }
        protected override void OnLostKeyboardFocus(KeyboardFocusChangedEventArgs e) { base.OnLostKeyboardFocus(e); if (!IsMouseOver) To(-1); }
        protected override void OnKeyDown(KeyEventArgs e)
        {
            base.OnKeyDown(e);
            var now = Lit < 0 ? _all.Count - 1 : Lit;
            int? to = e.Key switch { Key.Left => now - 1, Key.Right => now + 1, Key.Home => 0, Key.End => _all.Count - 1, _ => null };
            if (to is not { } i) return;
            e.Handled = true;
            To(Math.Clamp(i, 0, _all.Count - 1));
        }

        protected override AutomationPeer OnCreateAutomationPeer() => new Peer(this);

        /// <summary>Read out as a slider whose value is a day and what was written on it.</summary>
        private sealed class Peer(Columns of) : FrameworkElementAutomationPeer(of), IValueProvider
        {
            private string _was = of.Says;
            protected override AutomationControlType GetAutomationControlTypeCore() => AutomationControlType.Slider;
            protected override string GetClassNameCore() => "DayChart";
            public override object? GetPattern(PatternInterface p) => p == PatternInterface.Value ? this : base.GetPattern(p);
            public bool IsReadOnly => true;
            public string Value => ((Columns)Owner).Says;
            public void SetValue(string value) => throw new InvalidOperationException("It shows what was.");
            public void Tell() { var now = Value; RaisePropertyChangedEvent(ValuePatternIdentifiers.ValueProperty, _was, now); _was = now; }
        }
    }
}
