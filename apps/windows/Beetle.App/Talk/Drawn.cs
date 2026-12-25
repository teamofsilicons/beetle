using System.Windows.Shapes;

namespace Beetle.App.Talk;

/// <summary>What a person has open and half written in a panel: a new version of it must not lose that.</summary>
public sealed class Held
{
    private readonly Dictionary<string, int> _at = [];
    private readonly Dictionary<string, string> _words = [];
    /// <summary>The tab or page shown of a part that has now this many.</summary>
    public int At(string id, int of) => _at.TryGetValue(id, out var i) && i < of ? i : 0;
    public void To(string id, int i) { if (id.Length > 0) _at[id] = i; }
    public string? Words(string id) => _words.GetValueOrDefault(id);
    public void Write(string id, string? words) { if (words is null || id.Length == 0) _words.Remove(id); else _words[id] = words; }
}

/// <summary>What a drawn part shows and does: a panel of a chat's interface, or a widget.</summary>
public abstract class DrawnFrom
{
    public Held Held { get; init; } = new();
    /// <summary>It has been drawn anew since: a field of this drawing that loses the keyboard now was not left by the person.</summary>
    public bool Over { get; set; }
    public virtual J Value(string key) => J.Null;
    public virtual int Accent => Tones.Fill("blue")!.Value;
    public virtual string Text(Node n) => n.Raw.S("text");
    public virtual bool On(Node n) => n.Raw.B("checked");
    public virtual double? Progress(Node n) => n.Raw.D("value") is { } v ? Math.Clamp(v, 0, 1) : null;
    public virtual List<double> Values(Node n) => n.Raw["values"].Items.Select(x => x.Number ?? 0).ToList();
    public virtual string? Chosen(Node n) => n.Raw.Said("value");
    public virtual string Typed(Node n) => "";
    public virtual List<Interface.Row> Rows(Node n) => [];
    public virtual string? NameOf(string id) => null;
    public virtual event Action<string>? Kept { add { } remove { } }

    public abstract void Tap(Node n, string id);
    public abstract void Check(Node n, bool on);
    public virtual void Put(Node n, J value) { }
    public virtual void Submit(Node n, string text) { }
    public virtual void Add(Node n, string text) { }
    public virtual void CheckRow(Node n, Interface.Row r, bool on) { }
    public virtual void Remove(Node n, Interface.Row r) { }
    /// <summary>A button that opens a panel, sends words or closes: false when it is not one of those.</summary>
    public virtual bool Goes(Node n) => false;
}

/// <summary>Draws the parts of the standard interface (docs/standard-interface.md) with Beetle's own controls. What it does not know it leaves out, and draws what is in it.</summary>
public static class Drawn
{
    private static Brush? Fill(string? c) => Tones.Fill(c) is { } x ? Skin.Of(x) : null;
    private static Brush? Ink(string? c) => Tones.Text(c) is { } x ? Skin.Of(x) : null;

    public static FrameworkElement Of(Node n, DrawnFrom f, Brush? ink = null)
    {
        var r = n.Raw;
        var v = n.Type switch
        {
            "col" or "stack" or "row" => Line(n, f, ink),
            "grid" => GridOf(n, f, ink),
            "pages" => Pages(n, f, ink),
            "text" => Keyed(n, f, () => Words(n, f.Text(n), ink)),
            "countdown" => Countdown(n, ink),
            "icon" => Icon(r.S("icon"), Math.Clamp(r.D("size") ?? 18, 8, 96), Ink(r.Said("color")) ?? ink),
            "image" => Picture(n),
            "progress" => Keyed(n, f, () => Progress(n, f, ink)),
            "chart" => Keyed(n, f, () => new Chart(f.Values(n), r.Strings("labels"), Fill(r.Said("color")) ?? Skin.Of(f.Accent), r.S("kind") == "line", r.D("max")) { Height = Math.Clamp(r.D("height") ?? 80, 24, 320) }),
            "check" => Keyed(n, f, () => Check(n, f, ink)),
            "button" => Button(n, f),
            "spacer" => new Border { Width = r.D("size") ?? 0, Height = r.D("size") ?? 0 },
            "divider" => new Border { Height = 1, Background = Fill(r.Said("color")) ?? Skin.Line },
            "input" => Input(n, f),
            "toggle" => Keyed(n, f, () => Toggle(n, f, ink)),
            "select" => Keyed(n, f, () => Select(n, f)),
            "tabs" => Tabs(n, f, ink),
            "list" => List(n, f, ink),
            _ => n.Children.Count > 0 ? Col(8, [.. n.Children.Select(c => (UIElement)Of(c, f, ink))]) : new Border(),
        };
        if (r["grow"].Flag == true || r.D("grow") > 0 || n.Type == "spacer" && r["size"].IsNull) v.Grow();
        if (r.D("width") is { } w) v.Width = Math.Clamp(w, 1, 900);
        if (r.D("height") is { } h && n.Type != "chart") v.Height = Math.Clamp(h, 1, 900);
        return v;
    }

    /// <summary>Drawn again by itself when the value it shows changes.</summary>
    private static FrameworkElement Keyed(Node n, DrawnFrom f, Func<FrameworkElement> view)
    {
        if (n.Key is not { } key) return view();
        var shown = f.Value(key);
        var b = new Border { Child = view() };
        void Again(string k) { if (k != key || f.Value(key) is var now && now.Equals(shown)) return; shown = f.Value(key); b.Swap(view()); }
        b.Loaded += (_, _) => { f.Kept -= Again; f.Kept += Again; Again(key); };
        b.Unloaded += (_, _) => f.Kept -= Again;
        return b;
    }

    private static FrameworkElement Line(Node n, DrawnFrom f, Brush? ink)
    {
        var r = n.Raw;
        if (Tones.Fill(r.Said("bg")) is not null && Tones.Ground(r.Said("bg")) is { } g && !Tones.All.ContainsKey(r.S("bg"))) ink = Skin.Of(Tones.On(g)) is var on && on.Color == Colors.White ? Skin.White : ink;
        var kids = n.Children.Select(c => Of(c, f, ink)).ToList();
        var down = n.Type != "row";
        var align = r.S("align");
        if (n.Type != "stack")
            foreach (var k in kids)
            {
                if (down) k.HorizontalAlignment = align switch { "center" => HorizontalAlignment.Center, "end" => HorizontalAlignment.Right, "start" => HorizontalAlignment.Left, _ => k.HorizontalAlignment };
                else k.VerticalAlignment = align switch { "start" => VerticalAlignment.Top, "end" => VerticalAlignment.Bottom, "stretch" => VerticalAlignment.Stretch, _ => VerticalAlignment.Center };
            }
        Panel p;
        if (n.Type == "stack") p = Make.Fill(new Grid(), kids);
        else
        {
            p = new Flex { Down = down, Gap = Math.Clamp(r.D("gap") ?? 8, 0, 60) };
            var spread = r["spread"].Flag == true || r["spread"].IsText;
            for (var i = 0; i < kids.Count; i++) { if (spread && i > 0) p.Children.Add(new Border().Grow()); p.Children.Add(kids[i]); }
        }
        Brush? ground = Tones.Ground(r.Said("bg")) is { } b ? Skin.Of(b) : null;
        FrameworkElement box = ground is null && r.D("pad") is null && r.D("radius") is null ? p : Round(p, ground, Math.Clamp(r.D("radius") ?? (ground is null ? 0 : 12), 0, 60), new(Math.Clamp(r.D("pad") ?? (ground is null ? 0 : 12), 0, 60)));
        if (r.Said("tap") is { } tap) return Make.Tap(box, () => f.Tap(n, tap), Math.Clamp(r.D("radius") ?? 12, 0, 60));
        if (r.Said("link") is { } link) return Make.Tap(box, () => Opening.Link(link), Math.Clamp(r.D("radius") ?? 12, 0, 60)).Tip(link);
        return box;
    }

    private static FrameworkElement GridOf(Node n, DrawnFrom f, Brush? ink)
    {
        var g = new System.Windows.Controls.Primitives.UniformGrid { Columns = Math.Clamp(n.Raw.Io("columns") ?? 2, 1, 6) };
        var gap = Math.Clamp(n.Raw.D("gap") ?? 8, 0, 40) / 2;
        foreach (var c in n.Children) g.Children.Add(new Border { Child = Of(c, f, ink), Margin = new(gap) });
        g.Margin = new(-gap);
        return new Border { Child = g };
    }

    private static FrameworkElement Pages(Node n, DrawnFrom f, Brush? ink)
    {
        var kids = n.Children;
        if (kids.Count == 0) return new Border();
        var at = f.Held.At(n.Id, kids.Count);
        var box = new Border();
        var dots = Row(5).Middle();
        void Show()
        {
            f.Held.To(n.Id, at);
            box.Child = Of(kids[at], f, ink);
            dots.Children.Clear();
            for (var i = 0; i < kids.Count; i++) { var to = i; dots.Children.Add(Make.Tap(Round(null, i == at ? Skin.Second : Skin.LineStrong, 3.5).Wide(7).Tall(7), () => { at = to; Show(); }, 6, new(3)).Called($"Page {i + 1}")); }
        }
        Show();
        // In minutes, as server/widgets.js has it.
        if (n.Raw.D("every") is >= 1 and var m) Media.Every(TimeSpan.FromMinutes(Math.Min(m, 1440)), box, () => { at = (at + 1) % kids.Count; Show(); });
        return kids.Count < 2 || n.Raw["dots"].Flag == false ? box : Col(6, box, dots);
    }

    private static TextBlock Words(Node n, string text, Brush? ink)
    {
        var r = n.Raw;
        var size = Math.Clamp(r.D("size") ?? 15, 8, 96);
        var t = new TextBlock
        {
            FontFamily = r.B("mono") ? Skin.Mono : Skin.Font, FontSize = size, Foreground = Ink(r.Said("color")) ?? ink ?? Skin.Ink, TextWrapping = TextWrapping.Wrap, VerticalAlignment = VerticalAlignment.Center,
            FontWeight = r.S("weight") switch { "bold" => FontWeights.Bold, "medium" => FontWeights.Medium, "semibold" => FontWeights.SemiBold, _ => FontWeights.Normal },
            TextAlignment = r.S("align") switch { "center" => TextAlignment.Center, "end" or "right" => TextAlignment.Right, _ => TextAlignment.Left }, TextDecorations = r.B("strike") ? TextDecorations.Strikethrough : null,
        };
        if (r.Io("lines") is { } l and > 0) { t.TextTrimming = TextTrimming.CharacterEllipsis; if (l == 1) t.TextWrapping = TextWrapping.NoWrap; else { t.LineHeight = Math.Round(size * 1.32); t.MaxHeight = t.LineHeight * l; } }
        Emoji.Into(t.Inlines, text, size);
        return t;
    }

    private static FrameworkElement Countdown(Node n, Brush? ink)
    {
        var r = n.Raw;
        var t = Words(n, "", ink);
        void Show()
        {
            var left = When.Parse(r.S("to")) is { } to ? to - DateTimeOffset.UtcNow : TimeSpan.Zero;
            t.Text = left <= TimeSpan.Zero ? r.Said("done") ?? "Now" : left.TotalDays >= 2 ? $"{(int)left.TotalDays} days" : left.TotalHours >= 1 ? $"{(int)left.TotalHours}:{left.Minutes:00}:{left.Seconds:00}" : $"{left.Minutes}:{left.Seconds:00}";
        }
        Show();
        Media.Every(TimeSpan.FromSeconds(1), t, Show);
        return t;
    }

    private static FrameworkElement Picture(Node n)
    {
        var r = n.Raw;
        var url = r.S("url");
        if (!url.StartsWith("https://", StringComparison.Ordinal) && !url.StartsWith("/api/", StringComparison.Ordinal)) return new Border();
        return new Picture(url, Math.Clamp(r.D("radius") ?? 10, 0, 60), r.S("fit") == "contain", 900) { MaxHeight = 420, Height = r["height"].IsNull && r["width"].IsNull ? 160 : double.NaN };
    }

    private static FrameworkElement Progress(Node n, DrawnFrom f, Brush? ink)
    {
        var r = n.Raw;
        var v = f.Progress(n) ?? 0;
        var c = Fill(r.Said("color")) ?? Skin.Of(f.Accent);
        if (r.S("style") == "ring") return new Gauge(v, c, r.Said("label") ?? $"{v * 100:0}%", ink ?? Skin.Ink) { Width = Math.Clamp(r.D("size") ?? 64, 24, 220), Height = Math.Clamp(r.D("size") ?? 64, 24, 220) };
        var bar = new Meter_(v, c, Math.Clamp(r.D("size") ?? 7, 3, 24));
        return r.Said("label") is { } l ? Col(4, bar, Small(l, ink is null ? null : ink)) : bar;
    }

    private static FrameworkElement Check(Node n, DrawnFrom f, Brush? ink) => Ticked(n.Raw.S("text"), n.Raw.Said("detail"), f.On(n), on => f.Check(n, on), ink, Lit(n, f), Name(n));

    /// <summary>What a part is found by: for the keyboard's place when it is drawn again, for readers and for tests.</summary>
    private static string Name(Node n, string? more = null) => n.Id.Length == 0 ? "" : $"part:{n.Id}{(more is null ? "" : ":" + more)}";
    private static int Lit(Node n, DrawnFrom f) => Tones.Fill(n.Raw.Said("color")) ?? f.Accent;

    private static FrameworkElement Ticked(string text, string? detail, bool on, Action<bool> go, Brush? ink, int lit, string name)
    {
        var words = Emoji.Line(text, 15, on ? Skin.Soft : ink);
        words.TextWrapping = TextWrapping.Wrap;
        if (on) words.TextDecorations = TextDecorations.Strikethrough;
        var t = new Tick { IsChecked = on, Lit = Skin.Of(lit), Mark = Skin.Of(Tones.On(lit)), Content = detail.IsBlank() ? words : Col(0, words, Tiny(detail)) }.Called(text).Id(name);
        t.Click += (_, _) => { var now = t.IsChecked == true; words.TextDecorations = now ? TextDecorations.Strikethrough : null; go(now); };
        return t;
    }

    private static Press Styled(string? label, string? icon, string? color, string style, int accent)
    {
        var fill = Tones.Fill(color) ?? accent;
        var tint = Tones.Ground(color) ?? Skin.Mix(0xffffff, accent, 0.13);
        var (ground, ink) = style switch { "fill" => (Skin.Of(fill), Skin.Of(Tones.On(fill))), "plain" => (Skin.Clear, Skin.Of(Tones.Text(color) ?? accent)), _ => (Skin.Of(tint), Skin.Of(Tones.Text(color) ?? accent)) };
        var b = Btn(label ?? "", Kind.Quiet, icon is not null && Skin.HasIcon(icon) ? icon : null);
        b.Background = ground;
        b.Hover = style == "plain" ? Skin.Muted : Skin.Of(Skin.Mix(ground.Color.R << 16 | ground.Color.G << 8 | ground.Color.B, 0, 0.06));
        b.Down = style == "plain" ? Skin.Pressed : Skin.Of(Skin.Mix(ground.Color.R << 16 | ground.Color.G << 8 | ground.Color.B, 0, 0.13));
        foreach (var t in ((Flex)b.Content).Children.OfType<TextBlock>()) t.Foreground = ink;
        return b;
    }

    private static FrameworkElement Button(Node n, DrawnFrom f)
    {
        var r = n.Raw;
        var b = Styled(r.S("label"), r.Said("icon"), r.Said("color"), r.S("style"), f.Accent);
        b.Click += (_, _) => { if (r.Said("link") is { } l) { Opening.Link(l); if (r.B("closes")) f.Goes(n); } else if (!f.Goes(n)) f.Tap(n, n.Id); };
        return b.Id(Name(n));
    }

    private static FrameworkElement Input(Node n, DrawnFrom f)
    {
        var r = n.Raw;
        var lines = Math.Clamp(r.Io("lines") ?? 1, 1, 12);
        var kind = r.S("kind");
        var box = new Box { Hint = r.Said("placeholder") ?? kind switch { "date" => "2026-01-31", "time" => "09:30", "number" => "0", _ => "" }, Text = f.Held.Words(n.Id) ?? f.Typed(n), AcceptsReturn = lines > 1, TextWrapping = lines > 1 ? TextWrapping.Wrap : TextWrapping.NoWrap, MinHeight = lines > 1 ? 22 * lines + 14 : 36, VerticalContentAlignment = lines > 1 ? VerticalAlignment.Top : VerticalAlignment.Center };
        if (n.Raw.Said("label") is { } name) box.Called(name);
        box.Id(Name(n));
        FrameworkElement field = box;
        var last = f.Typed(n);
        box.TextChanged += (_, _) => { if (!f.Over) f.Held.Write(n.Id, box.Text == last ? null : box.Text); };
        if (kind == "date")
        {
            var pick = IconBtn("calendar-blank", "Pick a day", null, 32, Skin.Second);
            pick.Click += (_, _) =>
            {
                var cal = new Calendar { SelectedDate = DateTime.TryParse(box.Text, out var d) ? d : null };
                var pop = new System.Windows.Controls.Primitives.Popup { PlacementTarget = pick, StaysOpen = false, AllowsTransparency = true, Child = Round(cal, Skin.White, 12, new(4), Skin.Line), IsOpen = true };
                cal.SelectedDatesChanged += (_, _) => { if (cal.SelectedDate is { } x) box.Text = x.ToString("yyyy-MM-dd"); pop.IsOpen = false; Save(); };
            };
            field = Row(4, box.Grow(), pick);
        }
        void Save()
        {
            var t = box.Text.Trim();
            if (n.Key is null && r.Said("button") is not null || t == last) return;
            if (kind == "number" && t.Length > 0 && !double.TryParse(t, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out _)) { box.Text = last; return; }
            last = t;
            f.Held.Write(n.Id, null);
            f.Put(n, kind == "number" && double.TryParse(t, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var num) ? num : t!);
        }
        void Send() { var t = box.Text.Trim(); if (t.Length == 0) return; f.Submit(n, t); box.Text = last = ""; }
        box.LostKeyboardFocus += (_, _) => { if (!f.Over) Save(); };
        box.KeyDown += (_, e) => { if (e.Key != Key.Enter || lines > 1 && !Keyboard.Modifiers.HasFlag(ModifierKeys.Control)) return; e.Handled = true; if (r.Said("button") is not null) Send(); else Save(); };
        if (n.Key is { } key)
        {
            void Again(string k) { if (k == key && !box.IsKeyboardFocused) box.Text = last = f.Typed(n); }
            box.Loaded += (_, _) => { f.Kept -= Again; f.Kept += Again; if (f.Held.Words(n.Id) is null) Again(key); };
            box.Unloaded += (_, _) => f.Kept -= Again;
        }
        if (r.Said("button") is { } words) { var go = Styled(words, null, r.Said("color"), "fill", f.Accent); go.Id(Name(n, "send")).Click += (_, _) => Send(); field = lines > 1 ? Col(8, field, go.Right()) : Row(8, field.Grow(), go); }
        return r.Said("label") is { } label ? Col(4, Small(label), field) : field;
    }

    private static FrameworkElement Toggle(Node n, DrawnFrom f, Brush? ink) => Row(10,
        Col(0, Words(n, n.Raw.S("text"), ink), n.Raw.Said("detail") is { } d ? Small(d) : null).Grow().At(v: VerticalAlignment.Center), Make.Toggle(f.On(n), on => f.Check(n, on), n.Raw.S("text")).With(s => s.Lit = Skin.Of(Lit(n, f))).Id(Name(n)));

    private static FrameworkElement Select(Node n, DrawnFrom f)
    {
        var options = n.Raw["options"].Items.Select(o => (o.S("value"), o.Said("label") ?? o.S("value"))).ToList();
        var icons = n.Raw["options"].Items.Where(o => Skin.HasIcon(o.Said("icon"))).ToDictionary(o => o.S("value"), o => o.S("icon"));
        var pick = Choice(options, f.Chosen(n), v => f.Put(n, v!), null, v => icons.GetValueOrDefault(v)).Left().Id(Name(n));
        return n.Raw.Said("label") is { } label ? Col(4, Small(label), pick) : pick;
    }

    private static FrameworkElement Tabs(Node n, DrawnFrom f, Brush? ink)
    {
        var labels = n.Raw.Strings("labels");
        var kids = n.Children;
        var box = new Border();
        var bar = Row(2);
        void Show(int i)
        {
            f.Held.To(n.Id, i);
            if (i < kids.Count) box.Child = Of(kids[i], f, ink);
            var keys = bar.IsKeyboardFocusWithin;
            bar.Children.Clear();
            for (var x = 0; x < Math.Min(labels.Count, kids.Count); x++) { var to = x; bar.Children.Add(Btn(labels[x], Kind.Quiet, null, () => Show(to)).With(b => { b.MinHeight = 28; b.Padding = new(10, 0, 10, 0); if (to == i) { b.Background = Skin.White; b.Hover = Skin.White; } }).Id(Name(n, $"{to}"))); }
            if (keys && i < bar.Children.Count) bar.Children[i].Focus();
        }
        Show(f.Held.At(n.Id, Math.Min(labels.Count, kids.Count)));
        return Col(10, Round(bar, Skin.Muted, 11, new(3)).Left(), box);
    }

    private static FrameworkElement List(Node n, DrawnFrom f, Brush? ink)
    {
        var r = n.Raw;
        FrameworkElement Rows()
        {
            var rows = f.Rows(n);
            if (rows.Count == 0) return Small(r.Said("empty") ?? "Nothing here yet.").Pad(0, 4);
            return Col(2, [.. rows.Select(x =>
            {
                var by = x.By is { } id ? f.NameOf(id) : null;
                var detail = string.Join(" · ", new[] { x.Detail, by }.Where(s => !s.IsBlank()));
                var words = r.B("check") ? Ticked(x.Text, detail, x.Checked, on => f.CheckRow(n, x, on), ink, Lit(n, f), Name(n, x.Id)) : Col(0, Emoji.Line(x.Text, 15, ink).With(t => t.TextWrapping = TextWrapping.Wrap), detail.Length == 0 ? null : Tiny(detail));
                var go = r.B("remove") ? IconBtn("x", "Remove", () => f.Remove(n, x), 26, Skin.Faint).Id(Name(n, x.Id + ":remove")) : null;
                return (UIElement)Row(6, words.Grow(), go).With(l => l.MinHeight = 30);
            })]);
        }
        var body = Keyed(n, f, Rows);
        if (r.Said("add") is not { } add) return body;
        var box = new Box { Hint = add, Text = f.Held.Words(n.Id) ?? "" }.Id(Name(n, "add"));
        box.TextChanged += (_, _) => { if (!f.Over) f.Held.Write(n.Id, box.Text.OrNull()); };
        box.Done(t => { if (t.Trim().Length == 0) return; f.Add(n, t); box.Text = ""; });
        return Col(6, body, box);
    }
}

/// <summary>A ring that fills, with its words inside.</summary>
public sealed class Gauge(double value, Brush color, string words, Brush ink) : FrameworkElement
{
    protected override void OnRender(DrawingContext d)
    {
        double size = Math.Min(ActualWidth, ActualHeight), w = Math.Max(3, size * 0.11), r = (size - w) / 2;
        var c = new Point(ActualWidth / 2, ActualHeight / 2);
        d.DrawEllipse(null, new Pen(Skin.Line, w), c, r, r);
        if (value > 0)
        {
            var end = Math.Min(value, 0.9999) * 2 * Math.PI - Math.PI / 2;
            var g = new StreamGeometry();
            using (var x = g.Open()) { x.BeginFigure(new(c.X, c.Y - r), false, false); x.ArcTo(new(c.X + r * Math.Cos(end), c.Y + r * Math.Sin(end)), new(r, r), 0, value > 0.5, SweepDirection.Clockwise, true, false); }
            d.DrawGeometry(null, new Pen(color, w) { StartLineCap = PenLineCap.Round, EndLineCap = PenLineCap.Round }, g);
        }
        var f = new FormattedText(words, System.Globalization.CultureInfo.CurrentCulture, FlowDirection.LeftToRight, new Typeface(Skin.Font, FontStyles.Normal, FontWeights.SemiBold, FontStretches.Normal), Math.Max(9, size * 0.2), ink, VisualTreeHelper.GetDpi(this).PixelsPerDip) { MaxTextWidth = Math.Max(10, size - w * 2 - 4), TextAlignment = TextAlignment.Center, MaxLineCount = 2, Trimming = TextTrimming.CharacterEllipsis };
        d.DrawText(f, new(c.X - f.MaxTextWidth / 2, c.Y - f.Height / 2));
    }
}

/// <summary>A small chart: bars or a line, with its labels under it.</summary>
public sealed class Chart(List<double> values, List<string> labels, Brush color, bool line, double? max) : FrameworkElement
{
    protected override void OnRender(DrawingContext d)
    {
        if (values.Count == 0 || ActualWidth < 4) return;
        var foot = labels.Count > 0 ? 16 : 0;
        var h = ActualHeight - foot;
        var top = Math.Max(max ?? 0, values.Max());
        var low = Math.Min(0, values.Min());
        if (top <= low) top = low + 1;
        double Y(double v) => h - (v - low) / (top - low) * (h - 4);
        var step = ActualWidth / values.Count;
        if (line)
        {
            var g = new StreamGeometry();
            using (var x = g.Open()) { x.BeginFigure(new(step / 2, Y(values[0])), false, false); for (var i = 1; i < values.Count; i++) x.LineTo(new(step * (i + 0.5), Y(values[i])), true, true); }
            d.DrawGeometry(null, new Pen(color, 2.5) { LineJoin = PenLineJoin.Round, StartLineCap = PenLineCap.Round, EndLineCap = PenLineCap.Round }, g);
        }
        else for (var i = 0; i < values.Count; i++) { var w = Math.Min(28, step * 0.62); var y = Math.Min(Y(values[i]), Y(0) - 2); d.DrawRoundedRectangle(color, null, new Rect(step * (i + 0.5) - w / 2, y, w, Math.Max(2, Y(0) - y)), Math.Min(4, w / 3), Math.Min(4, w / 3)); }
        for (var i = 0; i < Math.Min(labels.Count, values.Count); i++)
        {
            var f = new FormattedText(labels[i], System.Globalization.CultureInfo.CurrentCulture, FlowDirection.LeftToRight, new Typeface(Skin.Font, FontStyles.Normal, FontWeights.Normal, FontStretches.Normal), 11, Skin.Soft, VisualTreeHelper.GetDpi(this).PixelsPerDip) { MaxTextWidth = Math.Max(8, step), MaxLineCount = 1, TextAlignment = TextAlignment.Center, Trimming = TextTrimming.CharacterEllipsis };
            d.DrawText(f, new(step * i, ActualHeight - 14));
        }
    }
}

/// <summary>A panel on the page for as long as it is there. It is drawn again when its silicon changes it, and only then, with the tab, the words and the keyboard where the person has them.</summary>
public sealed class Board(Func<Core.Panel, DrawnFrom> from, Func<Core.Panel, FrameworkElement, FrameworkElement> frame) : Border
{
    private DrawnFrom? _from;
    private string _look = "";
    public Core.Panel? Is { get; private set; }

    /// <summary>As it is now. `look` is what else it is drawn with: a colour, a name.</summary>
    public void Show(Core.Panel p, string look = "")
    {
        if (p == Is && look == _look) return;
        (Is, _look) = (p, look);
        if (_from is { } was) was.Over = true;
        _from = from(p);
        this.Swap(frame(p, Drawn.Of(p.Layout, _from)));
    }
}

/// <summary>A panel of a chat's interface: it shows what the chat keeps, and what a person does with it is sent.</summary>
public sealed class PanelFrom(Core.Chat chat, Core.Panel panel, Action<Core.Panel, Node> goes) : DrawnFrom
{
    private Interface I => chat.Interface;
    public override J Value(string key) => I.Value(key);
    public override int Accent => Tones.Fill(I.Now.Theme.GetValueOrDefault("accent")) ?? 0x3460F0;
    public override string Text(Node n) => I.Text(n);
    public override bool On(Node n) => I.On(n);
    public override double? Progress(Node n) => I.Progress(n);
    public override List<double> Values(Node n) => I.Values(n);
    public override string? Chosen(Node n) => I.Chosen(n);
    public override string Typed(Node n) => I.Typed(n);
    public override List<Interface.Row> Rows(Node n) => I.Rows(n);
    public override string? NameOf(string id) => I.Group ? chat.Known(id)?.Label : null;
    public override event Action<string>? Kept { add => I.Kept += value; remove => I.Kept -= value; }
    public override void Tap(Node n, string id) => _ = I.Tap(panel, id);
    public override void Check(Node n, bool on) => _ = I.Put(panel, n, on);
    public override void Put(Node n, J value) => _ = I.Put(panel, n, value);
    public override void Submit(Node n, string text) => _ = I.Submit(panel, n, text);
    public override void Add(Node n, string text) => _ = I.Add(panel, n, text);
    public override void CheckRow(Node n, Interface.Row r, bool on) => _ = I.Check(panel, n, r, on);
    public override void Remove(Node n, Interface.Row r) => _ = I.Remove(panel, n, r);
    public override bool Goes(Node n)
    {
        var did = n.Raw.Said("opens") is not null || n.Raw.Said("sends") is not null || n.Raw.B("closes");
        if (did) goes(panel, n);
        return did && !n.Raw.B("tells");
    }
}
