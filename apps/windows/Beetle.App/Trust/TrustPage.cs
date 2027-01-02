using System.Windows.Automation;

namespace Beetle.App.Views;

/// <summary>
/// What has to be settled before Beetle opens: when somebody was born, and the terms. And the page of somebody who was turned away,
/// or whose account is paused, closed or leaving. Each fills the window, and nothing of Beetle is under it. The words come with
/// each answer, and none are written here. Nothing of the birth date goes anywhere but into the one request that says it: it
/// isn't kept, counted or logged, and what was typed is gone once it was taken. The window closes this page by itself once all
/// of it is settled, here or elsewhere (<see cref="Shell"/>).
/// </summary>
public sealed class TrustPage : BeginPage
{
    private readonly Trust _t = Here.Hub.Trust;
    private readonly DispatcherTimer _again = new() { Interval = TimeSpan.FromMinutes(1) };
    private readonly HashSet<string> _ticked = [];
    private readonly Dictionary<string, string> _born = new() { ["day"] = "", ["month"] = "", ["year"] = "" };
    private string _is = "-";
    private IDisposable? _open;

    public override double Wide => 600;

    protected override void Open()
    {
        _t.Changed += Draw;
        // Settled on another device, or by our team: it hears of nothing meanwhile.
        _again.Tick += (_, _) => _ = _t.Ask();
        _again.Start();
        Draw();
        _ = _t.Ask();
    }
    public override void Gone() { _t.Changed -= Draw; _again.Stop(); Let(); foreach (var k in _born.Keys.ToList()) _born[k] = ""; }
    private void Let() { _open?.Dispose(); _open = null; }

    private void Draw()
    {
        if (On.Over) return;
        if (_t.Now is not { } t)
        {
            _is = "-";
            Page("Beetle", _t.Problem is { } e ? OrgParts.Failed(e, () => { Box.Child = new Dots().Left(); _ = _t.Ask(); }) : new Dots().Left());
            return;
        }
        if (!t.B("must") && !_t.Out) return;
        // The same again: what they are in the middle of stays.
        var now = $"{t.S("state")}|{t.S("next")}|{t.S("version")}|{t.Said("on")}|{t.S("why")}|{t["act"]}|{t["words"]}";
        if (now == _is) return;
        _is = now;
        if (t.S("next") != "age") foreach (var k in _born.Keys.ToList()) _born[k] = "";
        switch (t.S("state"))
        {
            case "away": Away(t); break;
            case "paused" or "closed": Stopped(t); break;
            case "leaving": Leaving(t); break;
            case "ok" when t.S("next") == "age": Birth(t["words"]); break;
            case "ok" when t.S("next") == "terms": Terms(t); break;
            default: Page("Beetle", OrgParts.Lead("This Beetle is older than what it has to show you now."), Begin.Big("Updates", Kind.Primary, () => Web.Open(Here.Api.Base + "/apps"))); break;
        }
    }

    private void Page(string title, FrameworkElement what, params FrameworkElement?[] acts)
    {
        Let();
        On.Back(null);
        On.Named(title);
        Box.Child = what;
        On.Foot(acts);
    }

    private static Press Out(string? words, Kind kind = Kind.Second) => Begin.Big(words ?? "", kind, SettingsPage.SignOut).Id("trust-out").Show(!words.IsBlank());
    private static FrameworkElement? More(string? text, J links) => text.IsBlank() ? null : TrustParts.Linked(text, links, 14.5);

    // ---------- when they were born ----------

    /// <summary>Three fields, in the order their language writes a date. None is filled in, and no year is named as an example.</summary>
    private void Birth(J w, string? wrong = null)
    {
        var order = TrustWords.Order();
        var say = TrustParts.Wrong(null, "birth-wrong");
        var edges = new Dictionary<string, Border>();
        var fields = new Dictionary<string, FrameworkElement>();
        void Clear(string key) => edges[key].BorderBrush = Skin.Clear;
        void Told(string words, IReadOnlyList<string> which)
        {
            say.Say(words);
            foreach (var k in order)
            {
                edges[k].BorderBrush = which.Contains(k) ? Skin.Bad : Skin.Clear;
                AutomationProperties.SetHelpText(fields[k], which.Contains(k) ? words : "");
            }
            fields[which[0]].Focus();
        }
        void Go()
        {
            if (order.Where(k => _born[k].Length == 0).ToList() is { Count: > 0 } open) { Told(w.S("missing"), open); return; }
            if (TrustWords.Day(_born["day"], _born["month"], _born["year"]) is not { } day) { Told(w.S("wrong"), order); return; }
            Confirm(w, day);
        }
        FrameworkElement Figures(string key, int most)
        {
            var b = new Box { Text = _born[key], MaxLength = most };
            b.Changes(v =>
            {
                var only = TrustWords.Digits(v);
                if (only != v) { var at = b.CaretIndex; b.Text = only; b.CaretIndex = Math.Min(at, only.Length); return; }
                _born[key] = only;
                Clear(key);
            }).Done(_ => Go());
            return b;
        }
        // Opens as a menu. The first letters choose in it without opening it, as in any list of Windows.
        FrameworkElement Month()
        {
            var all = TrustWords.Months();
            var words = Text("", 14, null, null, false);
            var b = new Press { Background = Skin.Muted, Hover = Skin.Pressed, Padding = new(11, 0, 9, 0), MinHeight = 36, Radius = new(10), Content = Row(8, words.Grow(), Icon("caret-down", 12, Skin.Soft)) };
            int At() => int.TryParse(_born["month"], out var m) ? m - 1 : -1;
            void Shows() { words.Text = At() < 0 ? "" : all[At()]; b.Called(At() < 0 ? w["says"].S("month") : $"{w["says"].S("month")}, {all[At()]}"); }
            void Take(int n) { _born["month"] = $"{n + 1}"; Shows(); Clear("month"); }
            b.Click += (_, _) => Menu([.. all.Select((m, n) => (object)Item(m, n == At() ? "check" : null, () => Take(n)))]).Open(b);
            b.PreviewKeyDown += (_, e) => { if (e.Key is Key.Down or Key.F4) { e.Handled = true; b.RaiseEvent(new RoutedEventArgs(System.Windows.Controls.Primitives.ButtonBase.ClickEvent)); } };
            b.TextInput += (_, e) => { if (TrustWords.Next(all, At(), e.Text) is { } n) { e.Handled = true; Take(n); } };
            Shows();
            return b;
        }
        foreach (var key in order)
        {
            fields[key] = (key switch { "month" => Month(), "year" => Figures(key, 4).Called(w["says"].S(key)), _ => Figures(key, 2).Called(w["says"].S(key)) }).Id("birth-" + key);
            edges[key] = new Border { Child = fields[key], BorderThickness = new(1.5), BorderBrush = Skin.Clear, CornerRadius = new(11) };
        }
        var why = Text(w["why"].S("text"), 14, Skin.Second).Read().Show(false).Id("birth-why-text").Pad(8, 4, 0, 0);
        Press ask = null!;
        ask = Tap(Text(w["why"].S("link"), 14, Skin.Accent), () => { why.Show(!why.IsVisible); AutomationProperties.SetItemStatus(ask, why.Visibility == Visibility.Visible ? "Open" : ""); }, 8, new(8, 5, 8, 5)).Called(w["why"].S("link")).Left().Id("birth-why");
        Page(w.S("title"), Col(0, OrgParts.Lead(w.S("text")),
            Row(10, [.. order.Select(k => { var f = Col(5, Small(w["fields"].S(k), Skin.Second), edges[k]); return (UIElement)(k == "month" ? f.Grow() : f.Wide(k == "day" ? 84 : 112)); })]).Wide(440).Left().Pad(0, 22, 0, 0),
            say.Pad(0, 10, 0, 0), ask.Pad(-8, 14, 0, 0), why.Pad(0, 4, 0, 0)), Begin.Big(w.S("button"), Kind.Primary, Go).Id("birth-go"));
        if (wrong is not null) Soon(() => Told(wrong, order));
    }
    private void Soon(Action what) => Box.Later(() => { if (!On.Over) what(); }, DispatcherPriority.Input);

    /// <summary>Everybody is shown what they gave, whatever it was.</summary>
    private void Confirm(J w, string day)
    {
        var c = w["confirm"];
        Page(TrustWords.Filled(c.S("title"), ("date", TrustWords.LongDay(day))), OrgParts.Lead(c.S("text")),
            Begin.Big(c.S("yes"), Kind.Primary).Id("birth-yes").Does(async () =>
            {
                try { await _t.Born(day); }
                catch (ApiError e) when (e.Code is "bad_date" or "too_many")
                {
                    Birth(w, e.Code == "bad_date" ? w.S("wrong") : e.Body["error"]["details"].Said("again_at") is { } at ? TrustWords.Filled(w.S("tries"), ("time", TrustWords.Time(at))) : e.Saying);
                }
            }), Begin.Big(c.S("no"), Kind.Second, () => Birth(w)).Id("birth-no"));
    }

    // ---------- the terms ----------

    /// <summary>A tick is never set for somebody, and the button always answers: it says what is still open.</summary>
    private void Terms(J t)
    {
        var (w, version) = (t["words"], t.S("version"));
        var links = w["links"];
        var say = TrustParts.Wrong(null, "terms-open").Pad(0, 12, 0, 0);
        var all = new Dictionary<string, (Tick Tick, Border Line)>();
        void Open(IReadOnlyList<string> ids)
        {
            say.Say(w.S("open"));
            foreach (var (id, x) in all) x.Line.Background = ids.Contains(id) ? Skin.BadSoft : Skin.Clear;
            all.FirstOrDefault(x => ids.Contains(x.Key)).Value.Tick?.Focus();
        }
        foreach (var k in w["ticks"].Items)
        {
            var id = k.S("id");
            all[id] = TrustParts.Ticked("tick-" + id, k.S("text"), links, k.Said("small"), _ticked.Contains(id), on =>
            {
                if (on) _ticked.Add(id); else _ticked.Remove(id);
                all[id].Line.Background = Skin.Clear;
                if (all.Keys.All(_ticked.Contains)) say.Say("");
            });
        }
        async Task Go()
        {
            if (all.Keys.Where(k => !_ticked.Contains(k)).ToList() is { Count: > 0 } left) { Open(left); return; }
            try { await _t.Agree(version, all.Keys); }
            catch (ApiError e) when (e.Code == "not_ticked") { Open(e.Body["error"]["details"].Strings("ticks")); }
            catch (ApiError e) when (e.Code is "newer_terms" or "age_first") { _ticked.Clear(); await _t.Ask(); Say.Line(e.Saying); }
        }
        Page(w.S("title"), Col(0, OrgParts.Lead(w.S("text")), w["changes"].Items.Count == 0 ? null : TrustParts.Lines(w["changes"].Items.Select(x => x.Text ?? "")).Pad(0, 12, 0, 0),
                Col(4, [.. all.Values.Select(x => (UIElement)x.Line)]).Pad(-10, 14, -10, 0), TrustParts.Linked(w.S("more"), links).Pad(0, 12, 0, 0), say),
            Begin.Big(w.S("button"), Kind.Primary).Id("terms-go").Does(Go), Begin.Big(w.S("data"), Kind.Quiet, () => Data(t)).Id("terms-data"), Out(w.S("out"), Kind.Quiet));
    }

    /// <summary>They would rather not: the same page that stands in Settings.</summary>
    private void Data(J t)
    {
        var view = new DataView();
        Page(t["words"].S("data"), view);
        _open = view;
        view.Titled += On.Named;
        On.Back(() => { Let(); Terms(t); });
    }

    // ---------- turned away, paused, closed, leaving ----------

    /// <summary>Getting the copy opens it on the same page, and begins one where there is none.</summary>
    private Press? Copies(string? words, Border place)
    {
        if (words.IsBlank()) return null;
        Press b = null!;
        b = Begin.Big(words!, Kind.Second).Id("trust-copy").Does(async () =>
        {
            var m = new MyData(Here.Hub);
            try
            {
                await m.Read();
                if (m.Problem is { } e) throw e;
                await m.Begin();
            }
            catch { m.Dispose(); throw; }
            if (On.Over) { m.Dispose(); return; }
            Let();
            _open = m;
            place.Child = new CopyView(m).Pad(0, 18, 0, 0);
            b.Show(false);
        });
        return b;
    }

    private void Away(J t)
    {
        var (w, place) = (t["words"], new Border());
        // Nothing of theirs is here: Beetle ended the sign-in, and it goes from this PC as well once they have read it.
        var end = w.Said("out") is { } o ? Out(o) : Begin.Big(w.S("button"), Kind.Primary, _t.Leave).Id("away-ok");
        Page(w.S("title"), Col(0, OrgParts.Lead(w.S("text")), More(w.Said("slip"), w["links"])?.Pad(0, 14, 0, 0), place), Copies(w.Said("copy"), place), end);
    }

    private void Stopped(J t)
    {
        var (w, act, place) = (t["words"], t["act"], new Border());
        Page(w.S("title"), Col(0, OrgParts.Lead(w.S("text")), !act.IsObject ? null : Round(Col(16, Decisions.Why(act, w.S("why")), Decisions.Answer(act, w.S("object"), said => { _ = _t.Ask(); })), Skin.White, 16, new(20, 17, 20, 19), Skin.Line).Pad(0, 20, 0, 0).Id("act"), place),
            Copies(w.Said("copy"), place), Out(w.Said("out")));
    }

    private void Leaving(J t)
    {
        var (w, place) = (t["words"], new Border());
        // Only what they asked for themselves can be taken back.
        var keep = t.S("why") == "asked" ? w.Said("keep") : null;
        Page(w.S("title"), Col(0, OrgParts.Lead(w.S("text")), keep is null ? null : More(w.Said("mind"), J.Null)?.Pad(0, 14, 0, 0), place),
            keep is null ? null : Begin.Big(keep, Kind.Primary).Id("leaving-keep").Does(async () => { if (await _t.Stay() is { } said) Say.Line(said); }), Copies(w.Said("copy"), place), Out(w.Said("out")));
    }
}
