using System.Windows.Automation;
using System.Windows.Documents;

namespace Beetle.App.Ui;

/// <summary>Short ways to put a screen together.</summary>
public static class Make
{
    // ---------- words and icons ----------

    public static TextBlock Text(string? text, double size = 15, Brush? ink = null, FontWeight? weight = null, bool wrap = true) => new()
    {
        Text = text ?? "", FontSize = size, Foreground = ink ?? Skin.Ink, FontWeight = weight ?? FontWeights.Normal, FontFamily = Skin.Font,
        TextWrapping = wrap ? TextWrapping.Wrap : TextWrapping.NoWrap, TextTrimming = wrap ? TextTrimming.None : TextTrimming.CharacterEllipsis, VerticalAlignment = VerticalAlignment.Center,
    };
    public static TextBlock Small(string? text, Brush? ink = null, bool wrap = true) => Text(text, 13, ink ?? Skin.Soft, null, wrap);
    public static TextBlock Tiny(string? text, Brush? ink = null) => Text(text, 11.5, ink ?? Skin.Soft, null, false);
    public static TextBlock Title(string? text) => Text(text, 17, null, FontWeights.SemiBold);
    public static TextBlock Heading(string? text) => Text(text, 22, null, FontWeights.SemiBold);

    public static TextBlock Icon(string? name, double size = 18, Brush? ink = null, bool fill = false) => new()
    {
        Text = Skin.Glyph(name), FontFamily = fill ? Skin.IconsFill : Skin.Icons, FontSize = size, Width = size, Height = size, LineHeight = size, LineStackingStrategy = LineStackingStrategy.BlockLineHeight,
        Foreground = ink ?? Skin.Ink, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center, TextAlignment = TextAlignment.Center, IsHitTestVisible = false,
    };

    public static Hyperlink Link(string words, Action go)
    {
        var l = new Hyperlink(new Run(words)) { Foreground = Skin.Accent, TextDecorations = null, Cursor = Cursors.Hand };
        l.Click += (_, _) => go();
        return l;
    }

    // ---------- putting together ----------

    public static Flex Col(double gap, params UIElement?[] c) => Fill(new Flex { Down = true, Gap = gap }, c);
    public static Flex Row(double gap, params UIElement?[] c) => Fill(new Flex { Gap = gap }, c);
    public static T Fill<T>(T p, IEnumerable<UIElement?> c) where T : Panel
    {
        foreach (var x in c)
        {
            // One that a page keeps while it is drawn again leaves where it was first.
            if (x is FrameworkElement { Parent: Panel was }) was.Children.Remove(x);
            if (x is not null) p.Children.Add(x);
        }
        return p;
    }

    public static T Grow<T>(this T e) where T : UIElement { Flex.SetGrow(e, true); return e; }
    public static T With<T>(this T e, Action<T> how) { how(e); return e; }
    /// <summary>With less room than this for what grows in it, the rest goes on a line of its own.</summary>
    public static Flex Breaks(this Flex row, double least) { row.Least = least; return row; }
    public static T Pad<T>(this T e, double all) where T : FrameworkElement { e.Margin = new(all); return e; }
    public static T Pad<T>(this T e, double x, double y) where T : FrameworkElement { e.Margin = new(x, y, x, y); return e; }
    public static T Pad<T>(this T e, double l, double t, double r, double b) where T : FrameworkElement { e.Margin = new(l, t, r, b); return e; }
    public static T At<T>(this T e, HorizontalAlignment? h = null, VerticalAlignment? v = null) where T : FrameworkElement { if (h is { } x) e.HorizontalAlignment = x; if (v is { } y) e.VerticalAlignment = y; return e; }
    public static T Left<T>(this T e) where T : FrameworkElement => e.At(HorizontalAlignment.Left);
    public static T Middle<T>(this T e) where T : FrameworkElement => e.At(HorizontalAlignment.Center);
    public static T Right<T>(this T e) where T : FrameworkElement => e.At(HorizontalAlignment.Right);
    public static T Top<T>(this T e) where T : FrameworkElement => e.At(v: VerticalAlignment.Top);
    public static T Bottom<T>(this T e) where T : FrameworkElement => e.At(v: VerticalAlignment.Bottom);
    public static T Wide<T>(this T e, double w) where T : FrameworkElement { e.Width = w; return e; }
    public static T Tall<T>(this T e, double h) where T : FrameworkElement { e.Height = h; return e; }
    public static T AtMost<T>(this T e, double w) where T : FrameworkElement { e.MaxWidth = w; return e; }
    public static T Tip<T>(this T e, string? tip) where T : FrameworkElement { e.ToolTip = tip.OrNull(); if (tip.OrNull() is { } t) AutomationProperties.SetName(e, t); return e; }
    public static T Called<T>(this T e, string name) where T : DependencyObject { AutomationProperties.SetName(e, name); return e; }
    /// <summary>A name the screenshots and tests find it by.</summary>
    public static T Id<T>(this T e, string id) where T : DependencyObject { AutomationProperties.SetAutomationId(e, id); return e; }
    public static T Show<T>(this T e, bool on) where T : UIElement { e.Visibility = on ? Visibility.Visible : Visibility.Collapsed; return e; }

    /// <summary>
    /// What is open, as a sheet of paper on the base: white, with a fine edge and small round corners. It is clipped once,
    /// so that nothing in it has to know of them.
    /// </summary>
    public static Border Paper(FrameworkElement inside, Thickness around)
    {
        inside.SizeChanged += (_, e) => inside.Clip = new RectangleGeometry(new Rect(e.NewSize), 7, 7);
        return Round(inside, Skin.White, 8, null, Skin.Edge).With(b => b.Margin = around);
    }

    /// <summary>A search that is always there: filled while it rests, with the keys that lead to it, and written in right where it is.</summary>
    /// <param name="find">Where one writes. It is made bare.</param>
    /// <param name="keys">"Ctrl K"</param>
    public static Border Search(Box find, string keys)
    {
        (find.Bare, find.FontSize, find.MinHeight, find.Padding, find.VerticalAlignment) = (true, 14, 0, new(0), VerticalAlignment.Center);
        var key = Round(Text(keys, 11, Skin.Second, FontWeights.Medium, false), Skin.White, 5, new(5, 2, 5, 2), Skin.Line).At(v: VerticalAlignment.Center);
        var clear = IconBtn("x", "Empty the search", null, 24, Skin.Second);
        var box = Round(Row(8, Icon("magnifying-glass", 16, Skin.Second).At(v: VerticalAlignment.Center), find.Grow(), key, clear), Skin.Muted, 8, new(9, 0, 4, 0), Skin.Muted).With(b => { b.Height = 32; b.Cursor = Cursors.IBeam; });
        void Look()
        {
            var on = find.IsKeyboardFocusWithin || find.Text.Length > 0;
            (box.Background, box.BorderBrush) = on ? (Skin.White, Skin.LineStrong) : (Skin.Muted, Skin.Muted);
            key.Show(!on);
            clear.Show(find.Text.Length > 0);
        }
        clear.Click += (_, _) => { find.Text = ""; find.Focus(); };
        find.IsKeyboardFocusWithinChanged += (_, _) => Look();
        find.TextChanged += (_, _) => Look();
        box.MouseLeftButtonDown += (_, e) => { find.Focus(); e.Handled = true; };
        Look();
        return box;
    }

    public static Border Round(UIElement? child, Brush? ground = null, double radius = 11, Thickness? pad = null, Brush? line = null) => new()
    {
        Child = child, Background = ground, CornerRadius = new(radius), Padding = pad ?? new(0), BorderBrush = line, BorderThickness = new(line is null ? 0 : 1),
    };

    public static ScrollViewer Scroll(UIElement child) => new()
    {
        Content = child, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled, Focusable = false, PanningMode = PanningMode.VerticalOnly,
    };

    // ---------- buttons ----------

    public static Press Btn(string words, Kind kind = Kind.Second, string? icon = null, Action? click = null)
    {
        var (ground, hover, down, ink, line) = kind switch
        {
            Kind.Primary => (Skin.Primary, Skin.B(0x303030), Skin.PrimaryDown, Skin.White, null),
            Kind.Accent => (Skin.Accent, Skin.B(0x4A72F3), Skin.AccentStrong, Skin.White, null),
            Kind.Danger => (Skin.White, Skin.BadSoft, Skin.Pressed, Skin.Bad, Skin.Line),
            Kind.Quiet => (Skin.Clear, Skin.Muted, Skin.Pressed, Skin.Ink, (Brush?)null),
            _ => (Skin.White, Skin.Muted, Skin.Pressed, Skin.Ink, Skin.Line),
        };
        var b = new Press
        {
            Background = ground, Hover = hover, Down = down, Foreground = ink, BorderBrush = line, BorderThickness = new(line is null ? 0 : 1), Padding = new(14, 0, 14, 0), MinHeight = 34, VerticalAlignment = VerticalAlignment.Center,
            Content = Row(7, icon is null ? null : Icon(icon, 16, ink), Text(words, 14, ink, FontWeights.Medium, false)).Middle(),
        }.Called(words);
        if (click is not null) b.Click += (_, _) => click();
        return b;
    }

    public static Press IconBtn(string icon, string tip, Action? click = null, double size = 34, Brush? ink = null, bool fill = false)
    {
        var b = new Press { Background = Skin.Clear, Content = Icon(icon, Math.Round(size * 0.54), ink, fill), Width = size, Height = size, Radius = new(9) }.Tip(tip);
        if (click is not null) b.Click += (_, _) => click();
        return b;
    }

    /// <summary>Anything that is pressed as a whole.</summary>
    public static Press Tap(UIElement content, Action? click = null, double radius = 9, Thickness? pad = null)
    {
        var b = new Press { Background = Skin.Clear, Content = content, Radius = new(radius), Padding = pad ?? new(0), HorizontalContentAlignment = HorizontalAlignment.Stretch };
        if (click is not null) b.Click += (_, _) => click();
        return b;
    }

    // ---------- lists as settings draw them ----------

    public static Border Card(params UIElement?[] rows)
    {
        var col = new Flex { Down = true };
        foreach (var r in rows.Where(r => r is not null))
        {
            if (col.Children.Count > 0) col.Children.Add(new Border { Height = 1, Background = Skin.Line, Margin = new(14, 0, 0, 0) });
            col.Children.Add(r!);
        }
        // A row under the pointer keeps to the round corners.
        col.SizeChanged += (_, e) => col.Clip = new RectangleGeometry(new(e.NewSize), 13, 13);
        return Round(col, Skin.White, 14, null, Skin.Line);
    }

    public static FrameworkElement ListRow(string title, string? detail = null, string? icon = null, UIElement? leading = null, UIElement? trailing = null, Action? click = null, bool danger = false)
    {
        var ink = danger ? Skin.Bad : Skin.Ink;
        var line = Row(12, leading ?? (icon is null ? null : Icon(icon, 19, danger ? Skin.Bad : Skin.Second)),
            Col(1, Text(title, 14.5, ink), detail.IsBlank() ? null : Small(detail)).Grow().At(v: VerticalAlignment.Center), trailing, click is not null && trailing is null ? Icon("caret-right", 14, Skin.Faint) : null).Pad(14, 9);
        (line.MinHeight, line.Least) = (32, 120);
        return click is null ? line : Tap(line, click, 0).Called(title);
    }

    public static TextBlock Section(string words) => Text(words, 13, Skin.Soft, FontWeights.Medium).Pad(4, 22, 0, 7);

    public static Border Badge(string words, Brush? ink = null, Brush? ground = null) => Round(Text(words, 11.5, ink ?? Skin.Second, FontWeights.Medium, false), ground ?? Skin.Muted, 6, new(7, 2, 7, 2)).With(b => b.VerticalAlignment = VerticalAlignment.Center);

    public static FrameworkElement Empty(string icon, string title, string? text = null, UIElement? act = null) =>
        Col(0, Round(Icon(icon, 26, Skin.Soft), Skin.Muted, 16).Wide(58).Tall(58), Title(title).With(t => t.TextAlignment = TextAlignment.Center).Pad(0, 14, 0, 0),
            text is null ? null : Small(text).With(t => { t.TextAlignment = TextAlignment.Center; t.MaxWidth = 380; }).Pad(0, 5, 0, 0), act is null ? null : new Border { Child = act, HorizontalAlignment = HorizontalAlignment.Center, Margin = new(0, 16, 0, 0) })
            .With(c => { foreach (FrameworkElement f in c.Children) f.HorizontalAlignment = HorizontalAlignment.Center; }).At(HorizontalAlignment.Center, VerticalAlignment.Center).Pad(28);

    // ---------- menus ----------

    public static ContextMenu Menu(params object?[] items)
    {
        var m = new ContextMenu();
        foreach (var i in items.Where(i => i is not null)) m.Items.Add(i);
        return m;
    }

    public static MenuItem Item(string words, string? icon, Action go, bool danger = false, bool? on = null, string keys = "")
    {
        var i = new MenuItem { Header = words, Icon = icon is null ? null : Icon(icon, 16, danger ? Skin.Bad : Skin.Second), Foreground = danger ? Skin.Bad : Skin.Ink, IsChecked = on == true, InputGestureText = keys };
        i.Click += (_, _) => go();
        return i;
    }

    public static MenuItem More(string words, string icon, params object?[] items)
    {
        var i = new MenuItem { Header = words, Icon = Icon(icon, 16, Skin.Second), Foreground = Skin.Ink };
        foreach (var x in items.Where(x => x is not null)) i.Items.Add(x);
        return i;
    }

    private static UIElement? _shut;

    /// <summary>A button closes what it opened when it is pressed again. Windows closes it as the mouse goes down; the press as a whole must not open it again (<see cref="JustShut"/>).</summary>
    public static void ShutWith(this DependencyObject what, DependencyProperty isOpen, UIElement by)
    {
        var d = System.ComponentModel.DependencyPropertyDescriptor.FromProperty(isOpen, what.GetType());
        void Changed(object? s, EventArgs e)
        {
            if ((bool)what.GetValue(isOpen)) return;
            d.RemoveValueChanged(what, Changed);
            if (Mouse.LeftButton != MouseButtonState.Pressed || !new Rect(by.RenderSize).Contains(Mouse.GetPosition(by))) return;
            _shut = by;
            by.PreviewMouseLeftButtonUp += Up;
        }
        void Up(object s, MouseButtonEventArgs e)
        {
            by.PreviewMouseLeftButtonUp -= Up;
            by.Dispatcher.BeginInvoke(DispatcherPriority.Background, () => _shut = null);
        }
        d.AddValueChanged(what, Changed);
    }
    public static bool JustShut(UIElement by) => _shut == by;

    public static void Open(this ContextMenu m, UIElement by, bool above = false)
    {
        if (JustShut(by)) return;
        m.ShutWith(ContextMenu.IsOpenProperty, by);
        Float.Open(m, by, new(above ? Placing.Side.Above : Placing.Side.Below));
    }

    /// <summary>A choice out of a few: shows the one chosen, and opens as a menu.</summary>
    public static Press Choice(IReadOnlyList<(string Value, string Words)> options, string? chosen, Action<string> pick, string? none = null, Func<string, string?>? icon = null)
    {
        var words = Text(options.FirstOrDefault(o => o.Value == chosen).Words ?? none ?? chosen ?? "Choose", 14, null, null, false);
        var b = new Press { Background = Skin.White, BorderBrush = Skin.Line, BorderThickness = new(1), Padding = new(11, 0, 9, 0), MinHeight = 32, VerticalAlignment = VerticalAlignment.Center, Content = Row(8, chosen is not null && icon?.Invoke(chosen) is { } own ? Icon(own, 16, Skin.Second) : null, words.Grow(), Icon("caret-down", 12, Skin.Soft)) };
        b.Click += (_, _) => Menu([.. options.Select(o => (object)Item(o.Words, o.Value == chosen ? "check" : icon?.Invoke(o.Value), () => { chosen = o.Value; words.Text = o.Words; pick(o.Value); }))]).Open(b);
        return b;
    }

    public static Switch Toggle(bool on, Action<bool> change, string name)
    {
        var s = new Switch { IsChecked = on, VerticalAlignment = VerticalAlignment.Center }.Called(name);
        s.Click += (_, _) => change(s.IsChecked == true);
        return s;
    }

    public static void Later(this DispatcherObject o, Action what, DispatcherPriority p = DispatcherPriority.Loaded) => o.Dispatcher.BeginInvoke(p, what);

    /// <summary>All that is drawn in it, from the outside in.</summary>
    public static IEnumerable<DependencyObject> Under(DependencyObject o)
    {
        for (var i = 0; i < VisualTreeHelper.GetChildrenCount(o); i++) { var c = VisualTreeHelper.GetChild(o, i); yield return c; foreach (var x in Under(c)) yield return x; }
    }

    /// <summary>The words a line shows, also when they were put together from pieces.</summary>
    public static string WordsOf(TextBlock t) => WordsOf(t.Inlines);
    // (A range over all of it leaves out a link that stands last.)
    private static string WordsOf(InlineCollection all) => string.Concat(all.Select(i => i switch { Run r => r.Text, Span s => WordsOf(s.Inlines), LineBreak => "\n", _ => "" }));

    /// <summary>Puts a new drawing where the old one was, and the keyboard back on what has the same id in it.</summary>
    public static void Swap(this Border b, FrameworkElement now)
    {
        var had = b.IsKeyboardFocusWithin ? Keyboard.FocusedElement as FrameworkElement : null;
        var id = had is null ? "" : AutomationProperties.GetAutomationId(had);
        var (from, length) = had is TextBox t ? (t.SelectionStart, t.SelectionLength) : (0, 0);
        var place = (had as IKeepsPlace)?.Place;
        b.Child = now;
        if (id.Length == 0) return;
        b.UpdateLayout();
        if (Under(b).OfType<FrameworkElement>().FirstOrDefault(e => AutomationProperties.GetAutomationId(e) == id) is not { } to) return;
        to.Focus();
        if (to is IKeepsPlace p && place is not null) p.Place = place;
        if (to is TextBox box) { from = Math.Min(from, box.Text.Length); box.Select(from, Math.Min(length, box.Text.Length - from)); }
    }

    public static T? Above<T>(DependencyObject? o) where T : DependencyObject
    {
        while (o is not null and not T) o = o is Visual or System.Windows.Media.Media3D.Visual3D ? VisualTreeHelper.GetParent(o) : LogicalTreeHelper.GetParent(o);
        return o as T;
    }
}

/// <summary>Something the arrow keys go about in: where they are goes along to the drawing that takes its place (<see cref="Make.Swap"/>).</summary>
public interface IKeepsPlace { object? Place { get; set; } }

/// <summary>A line that comes up for a moment at the foot of the window.</summary>
public static class Say
{
    public static event Action<string, string?, Action?>? Said;
    public static void Line(string words, string? act = null, Action? go = null) => Said?.Invoke(words, act, go);
    public static void Line_(string words) => Line(words);
}
