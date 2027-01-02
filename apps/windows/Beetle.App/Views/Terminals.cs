using Beetle.Core.Computer;

namespace Beetle.App.Views;

/// <summary>Draws a terminal, and passes on what the person types in it.</summary>
public sealed class TermView : FrameworkElement
{
    private static readonly int[] First16 = [0x2e3436, 0xc4321f, 0x1f8a55, 0x9c6300, 0x2f5fd8, 0x8a3ffc, 0x0b7f8a, 0x6b6b6b, 0x8a8a8a, 0xe0483a, 0x2fae6e, 0xc98a14, 0x4c7dff, 0xa56eff, 0x18a6b5, 0x1b1b1b];
    private static readonly Dictionary<Core.Computer.Item, TermScreen> Screens = [];
    private readonly Core.Computer.Item _i;
    private readonly TermScreen _s;
    private readonly Runner _run;
    private readonly Typeface _face = new(Skin.Mono, FontStyles.Normal, FontWeights.Normal, FontStretches.Normal), _bold = new(Skin.Mono, FontStyles.Normal, FontWeights.Bold, FontStretches.Normal);
    private const double Size_ = 13;
    private double _w = 7.8, _h = 17;
    private int _scroll;                                             // how many lines up from the newest
    private (int Line, int Col)? _from, _to;
    private bool _asked;

    /// <summary>What it shows is kept while the terminal is there, also when nobody looks.</summary>
    public static TermScreen ScreenOf(Core.Computer.Item i)
    {
        if (Screens.TryGetValue(i, out var s)) return s;
        s = Screens[i] = new TermScreen(i.Cols, i.Rows);
        s.Write(i.Output.All());
        foreach (var gone in Screens.Keys.Where(k => k.Over && k != i && DateTimeOffset.Now - k.Ended > TimeSpan.FromMinutes(10)).ToList()) Screens.Remove(gone);
        return s;
    }

    /// <summary>An account is signed out: what was seen in its terminals is nobody else's.</summary>
    public static void Forget() { foreach (var i in Screens.Keys.Where(i => Here.Pcs.All.All(p => p.Runner.Find(i.Id) != i)).ToList()) Screens.Remove(i); }

    /// <summary>One printed something, whichever account it is of.</summary>
    public static void Heard(Core.Computer.Item i, string text) { if (Screens.TryGetValue(i, out var s)) s.Write(text); }

    public TermView(Core.Computer.Item i)
    {
        _i = i;
        _s = ScreenOf(i);
        Focusable = true;
        FocusVisualStyle = null;
        Cursor = Cursors.IBeam;
        ClipToBounds = true;
        this.Called(i.Name);
        InputMethod.SetIsInputMethodEnabled(this, true);
        _run = Here.Pcs.Of(i).Runner;
        Loaded += (_, _) => { _run.Printed -= Printed; _run.Printed += Printed; var t = Letters("M", _face, Brushes.Black); (_w, _h) = (t.WidthIncludingTrailingWhitespace, Math.Ceiling(t.Height * 1.08)); Fit(); Focus(); };
        Unloaded += (_, _) => _run.Printed -= Printed;
        SizeChanged += (_, _) => Fit();
        GotKeyboardFocus += (_, _) => InvalidateVisual();
        LostKeyboardFocus += (_, _) => InvalidateVisual();
        this.WithMenu(() => Menu(_from is not null ? Item("Copy", "copy", Copy) : null, _i.Live ? Item("Paste", "clipboard", Paste) : null, Item("Copy everything", "article", () => Pasteboard.Put(_s.Text()))));
    }

    private FormattedText Letters(string s, Typeface f, Brush b) => new(s, System.Globalization.CultureInfo.InvariantCulture, FlowDirection.LeftToRight, f, Size_, b, VisualTreeHelper.GetDpi(this).PixelsPerDip);

    private void Printed(Core.Computer.Item i, string t)
    {
        if (i != _i || _asked) return;
        // Many lines at once are drawn once.
        _asked = true;
        Dispatcher.BeginInvoke(DispatcherPriority.Render, () => { _asked = false; InvalidateVisual(); });
    }

    private void Fit()
    {
        if (ActualWidth < 50 || ActualHeight < 40) return;
        var (c, r) = (Math.Max(20, (int)((ActualWidth - 16) / _w)), Math.Max(5, (int)((ActualHeight - 12) / _h)));
        // A silicon's terminal keeps its own size unless the person took it over: resizing it would move its words about.
        if (_i.Live && (_i.Own || _i.Held)) _run.Resize(_i, c, r);
        _s.Resize(_i.Cols, _i.Rows);
        InvalidateVisual();
    }

    protected override void OnRender(DrawingContext d)
    {
        d.DrawRoundedRectangle(Skin.White, null, new Rect(RenderSize), 13, 13);
        d.PushTransform(new TranslateTransform(8, 6));
        var rows = Math.Min((int)Math.Ceiling(ActualHeight / _h), _s.Rows);
        // A terminal taller than the view shows its lower part, where things happen.
        var from = Math.Max(0, _s.Rows - rows) - _scroll;
        for (var y = 0; y < rows; y++)
        {
            var at = from + y;
            if (at < -_s.Past || at >= _s.Rows) continue;
            var line = _s.Line(at);
            for (var x = 0; x < line.Length;)
            {
                var look = line[x].Look;
                var to = x + 1;
                var words = line[x].Text ?? " ";
                var wide = words.Length > 0 && TermScreen.Wide(words);
                // Same look and one cell each: drawn together. A wide one stands alone, so that columns stay columns.
                if (!wide && words.Length == 1 && words[0] < 0x2000) while (to < line.Length && line[to].Look == look && (line[to].Text ?? " ") is { Length: 1 } n && n[0] < 0x2000) { words += n; to++; }
                var (fore, back) = (look.Fore == -1 ? 0x1b1b1b : TermScreen.Rgb(look.Bold && look.Fore < 8 ? look.Fore + 8 : look.Fore, First16), look.Back == -1 ? 0xffffff : TermScreen.Rgb(look.Back, First16));
                if (look.Reverse) (fore, back) = (back, fore);
                if (look.Dim) fore = Skin.Mix(fore, back, 0.45);
                if (back != 0xffffff) d.DrawRectangle(Skin.Of(back), null, new Rect(x * _w, y * _h, (to - x) * _w + 0.5, _h + 0.5));
                if (words.Trim().Length > 0)
                {
                    if (Emoji.Is(words)) { if (Emoji.Get(words, (int)Math.Ceiling(Size_ * 1.15)) is { } img) d.DrawImage(img, new Rect(x * _w, y * _h + 1, _w * 2 - 1, _h - 2)); }
                    else
                    {
                        var t = Letters(words, look.Bold ? _bold : _face, Skin.Of(fore));
                        if (look.Italic) t.SetFontStyle(FontStyles.Italic);
                        if (look.Under) t.SetTextDecorations(TextDecorations.Underline);
                        if (look.Strike) t.SetTextDecorations(TextDecorations.Strikethrough);
                        d.DrawText(t, new(x * _w, y * _h));
                    }
                }
                x = to;
            }
            if (Chosen(at) is { } c) d.DrawRectangle(Skin.B(0x3460F0, 0.2), null, new Rect(c.From * _w, y * _h, Math.Max(0, c.To - c.From) * _w, _h));
        }
        if (_s.CursorShown && _scroll == 0 && !_i.Over)
        {
            var r = new Rect(_s.X * _w, (_s.Y - from) * _h, _w, _h);
            if (IsKeyboardFocused) d.DrawRectangle(Skin.B(0x3460F0, 0.45), null, r); else d.DrawRectangle(null, new Pen(Skin.Faint, 1), r);
        }
        d.Pop();
        if (_scroll > 0) { var past = _s.Past + (double)_s.Rows; var h = Math.Max(24, ActualHeight * _s.Rows / past); d.DrawRoundedRectangle(Skin.LineStrong, null, new Rect(ActualWidth - 7, (ActualHeight - h) * (1 - (double)_scroll / Math.Max(1, _s.Past)), 4, h), 2, 2); }
    }

    // ---------- choosing words ----------

    private (int Line, int Col) Where(Point p) { var rows = Math.Min((int)Math.Ceiling(ActualHeight / _h), _s.Rows); return ((int)Math.Floor((p.Y - 6) / _h) + Math.Max(0, _s.Rows - rows) - _scroll, Math.Clamp((int)Math.Round((p.X - 8) / _w), 0, _s.Cols)); }

    private (int From, int To)? Chosen(int line)
    {
        if (_from is not { } a || _to is not { } b) return null;
        if (a.CompareTo(b) > 0) (a, b) = (b, a);
        return line < a.Line || line > b.Line ? null : (line == a.Line ? a.Col : 0, line == b.Line ? b.Col : _s.Cols);
    }

    protected override void OnMouseLeftButtonDown(MouseButtonEventArgs e) { Focus(); CaptureMouse(); _from = Where(e.GetPosition(this)); _to = null; if (e.ClickCount == 3) { _from = (_from.Value.Line, 0); _to = (_from.Value.Line, _s.Cols); } InvalidateVisual(); e.Handled = true; }
    protected override void OnMouseMove(MouseEventArgs e) { if (!IsMouseCaptured) return; _to = Where(e.GetPosition(this)); InvalidateVisual(); }
    protected override void OnMouseLeftButtonUp(MouseButtonEventArgs e) { ReleaseMouseCapture(); if (_to is null || _to == _from) { _from = _to = null; InvalidateVisual(); } }
    protected override void OnMouseWheel(MouseWheelEventArgs e) { _scroll = Math.Clamp(_scroll + Math.Sign(e.Delta) * 3, 0, _s.Past); InvalidateVisual(); e.Handled = true; }

    private void Copy()
    {
        if (_from is not { } a || _to is not { } b) return;
        if (a.CompareTo(b) > 0) (a, b) = (b, a);
        var all = new List<string>();
        for (var y = Math.Max(a.Line, -_s.Past); y <= Math.Min(b.Line, _s.Rows - 1); y++) if (Chosen(y) is { } c) all.Add(string.Concat(_s.Line(y).Skip(c.From).Take(c.To - c.From).Select(x => x.Text ?? " ")).TrimEnd());
        if (Pasteboard.Put(string.Join("\r\n", all))) { _from = _to = null; InvalidateVisual(); }
    }

    // ---------- typing ----------

    private void Send(string s) { if (s.Length == 0 || !_i.Live) return; _scroll = 0; _run.Type(_i, s); }

    private async void Paste()
    {
        if (Pasteboard.Try(() => Clipboard.ContainsText() ? Clipboard.GetText() : null) is not { Length: > 0 } t) return;
        t = t.ReplaceLineEndings("\r").TrimEnd('\r');
        // Several lines at a bare prompt would each run at once.
        if (t.Contains('\r') && !_s.Bracketed && !await Here.Shell.Confirm("Paste several lines?", "Each line runs as it is pasted.", "Paste")) return;
        Send(_s.Bracketed ? "\x1b[200~" + t.Replace("\x1b", "") + "\x1b[201~" : t);
        Focus();
    }

    protected override void OnTextInput(TextCompositionEventArgs e) { if (e.Text.Length > 0 && !char.IsControl(e.Text[0])) { Send(e.Text); e.Handled = true; } }

    protected override void OnKeyDown(KeyEventArgs e)
    {
        var k = e.Key == Key.System ? e.SystemKey : e.Key;
        var (ctrl, shift, alt) = (Keyboard.Modifiers.HasFlag(ModifierKeys.Control), Keyboard.Modifiers.HasFlag(ModifierKeys.Shift), Keyboard.Modifiers.HasFlag(ModifierKeys.Alt));
        if (ctrl && !alt && k == Key.C && _from is not null && _to is not null || ctrl && shift && k == Key.C) { Copy(); e.Handled = true; return; }
        if (ctrl && !alt && k == Key.V) { Paste(); e.Handled = true; return; }
        if (shift && k is Key.PageUp or Key.PageDown) { _scroll = Math.Clamp(_scroll + (k == Key.PageUp ? 1 : -1) * (_s.Rows - 2), 0, _s.Past); InvalidateVisual(); e.Handled = true; return; }
        var name = k switch
        {
            Key.Enter => "enter", Key.Tab when !ctrl => shift ? "shift-tab" : "tab", Key.Escape => "esc", Key.Back => "backspace", Key.Delete => "delete", Key.Insert => "insert", Key.Up => "up", Key.Down => "down", Key.Left => "left", Key.Right => "right", Key.Home => "home", Key.End => "end",
            Key.PageUp => "page-up", Key.PageDown => "page-down", >= Key.F1 and <= Key.F12 => $"f{k - Key.F1 + 1}", Key.Space when ctrl => "ctrl-space", >= Key.A and <= Key.Z when ctrl && !alt => $"ctrl-{(char)('a' + (k - Key.A))}", >= Key.A and <= Key.Z when alt && !ctrl => $"alt-{(char)('a' + (k - Key.A))}", _ => null,
        };
        if (name is null) return;
        var b = Keys.Bytes(name);
        if (_s.AppKeys && name is "up" or "down" or "left" or "right" or "home" or "end") b = b.Replace("[", "O");
        Send(b);
        e.Handled = true;
    }
}

/// <summary>The terminals on this PC: silicons' own, to watch and take over, and the person's, which can be handed to a silicon.</summary>
public sealed class Terminals : Grid, IDisposable
{
    public static string? Want { get; set; }
    private readonly Flex _tabs = Row(3), _bar = Row(8);
    private readonly Border _view = new();
    private Core.Computer.Item? _now;
    private readonly PcLink _pc = Here.Pc;
    private Runner Run => _pc.Runner;

    public Terminals()
    {
        Height = 540;
        Children.Add(Col(10, _tabs, _bar, Round(_view, Skin.White, 14, new(1), Skin.Line).With(b => b.ClipToBounds = true).Grow()));
        Run.Changed += Draw;
        Draw();
    }

    public void Dispose() => Run.Changed -= Draw;

    private void Draw()
    {
        var all = Run.Items.Where(i => i.IsTerminal && (!i.Over || i == _now)).OrderBy(i => i.At).ToList();
        if (Want is { } w) { _now = all.FirstOrDefault(i => i.Id == w) ?? _now; Want = null; }
        if (_now is null || !all.Contains(_now)) _now = all.LastOrDefault();
        _tabs.Children.Clear();
        foreach (var i in all)
        {
            var b = Tap(Row(7, i.Own ? Icon("terminal-window", 16, Skin.Second) : new Avatar(i.Silicon, 19), Text(i.Name, 13.5, i.Over ? Skin.Faint : null, FontWeights.Medium, false), i.Waiting ? Round(null, Skin.Accent, 4).Wide(8).Tall(8) : null, i.Over || i.Own ? IconBtn("x", "Close", () => { if (!i.Over) Run.StopIt(i); if (_now == i) _now = null; Draw(); }, 20, Skin.Soft) : null).Pad(9, 5), () => { _now = i; Draw(); }).Called(i.Name);
            if (i == _now) b.Background = b.Hover = Skin.Muted;
            _tabs.Children.Add(b);
        }
        Press add = null!;
        add = IconBtn("plus", "New terminal", () => Menu([.. Shells().Select(s => (object)Item(s.Words, "terminal-window", () => { _now = Run.OpenOwn(s.Id); Draw(); }))]).Open(add), 30, Skin.Second).Id("new-terminal");
        _tabs.Children.Add(add);
        _bar.Children.Clear();
        if (_now is not { } n) { _view.Child = Empty("terminal-window", "No terminals open", "A silicon’s terminal shows here while it is open: you can watch it, type in it, or stop it.", Btn("Open one of your own", Kind.Second, null, () => { _now = Run.OpenOwn(); Draw(); })); return; }
        if (n.Own)
        {
            _bar.Children.Add(Small(n.Over ? n.Error ?? $"It ended{(n.Exit is { } x ? $" with {x}" : "")}." : n.Cwd, null, false).Grow());
            Press give = null!;
            var may = _pc.Silicons.Select(s => new Who(s)).Where(s => _pc.May.For(s, Parts.Terminal) is { Level: not Level.Folders }).ToList();
            if (!n.Over) { give = Btn("Hand to a silicon", Kind.Second, "hand-arrow-up", () => { if (may.Count == 0) Say.Line("First choose Ask each time or Always allow for a silicon’s terminal, under Silicons."); else Menu([.. may.Select(s => (object)Item(s.Label, null, () => Here.Do(async () => { try { _now = await Run.HandOver(n, s); Draw(); } catch (PcException e) { Say.Line(e.Message); } })))]).Open(give); }); _bar.Children.Add(give); }
        }
        else
        {
            _bar.Children.Add(Small(n.Over ? "It is over." : n.Held ? "You have it. The silicon can only read." : n.Program is { } p ? $"{n.Silicon.Label} runs {p}" : $"{n.Silicon.Label} works here. Type to take it over.", null, false).Grow());
            if (n.Confined is { Count: > 0 } f) _bar.Children.Add(Badge("Changes only its folders").Tip($"{Parts.InFolders(Parts.Terminal)}\n\n{string.Join("\n", f)}"));
            if (!n.Over) { _bar.Children.Add(Btn(n.Held ? "Hand it back" : "Take it over", Kind.Second, null, () => Run.Hold(n, !n.Held))); _bar.Children.Add(Btn("Stop", Kind.Danger, null, () => Run.StopIt(n))); }
        }
        if (_view.Child is not FrameworkElement { Tag: Core.Computer.Item had } || had != n) _view.Child = new TermView(n) { Tag = n };
    }

    private static IEnumerable<(string? Id, string Words)> Shells()
    {
        foreach (var (id, words) in new[] { ("pwsh", "PowerShell 7"), ("powershell", "Windows PowerShell"), ("cmd", "Command Prompt"), ("wsl", "Linux (WSL)") }) if (Sys.WindowsPc.Path_(id) is not null) yield return (id, words);
    }
}
