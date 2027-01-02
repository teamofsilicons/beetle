using System.Windows.Automation;
using System.Windows.Documents;
using System.Windows.Media.Imaging;

namespace Beetle.App.Org;

/// <summary>What the pages about organizations are made of: words with their important part in bold, an error with the way to try again, what an organization can see.</summary>
public static class OrgParts
{
    /// <summary>Words that change are read out by a screen reader when they do.</summary>
    public static T Read<T>(this T e, bool now = false) where T : DependencyObject { AutomationProperties.SetLiveSetting(e, now ? AutomationLiveSetting.Assertive : AutomationLiveSetting.Polite); return e; }

    /// <summary>A sentence, its second, fourth and so on part in bold: <c>Said("You’ll be ", "alex.acme", ".")</c></summary>
    public static TextBlock Said(double size, params string[] parts)
    {
        var t = new TextBlock { FontFamily = Skin.Font, FontSize = size, Foreground = Skin.Second, TextWrapping = TextWrapping.Wrap, VerticalAlignment = VerticalAlignment.Center };
        for (var i = 0; i < parts.Length; i++) t.Inlines.Add(i % 2 == 0 ? new Run(parts[i]) : new Run(parts[i]) { FontWeight = FontWeights.SemiBold, Foreground = Skin.Ink });
        return t;
    }
    /// <summary>The sentence under a heading.</summary>
    public static TextBlock Lead(params string[] parts) => Said(15.5, parts);

    /// <summary>"That didn't work", what Beetle said of it, and the way to do it again.</summary>
    public static FrameworkElement Failed(ApiError e, Action? again = null)
    {
        var words = Said(14, "", "That didn’t work.", " " + e.Saying);
        words.Foreground = Skin.Bad;
        foreach (var r in words.Inlines) r.Foreground = Skin.Bad;
        return Round(Row(12, words.Grow(), again is null ? null : Btn("Try again", Kind.Second, null, again).Id("try-again")), Skin.BadSoft, 13, new(14, 10, again is null ? 14 : 9, 10)).Called("That didn’t work. " + e.Saying).Read(true).Id("failed");
    }

    /// <summary>The same, or the one thing that is missing: a sign-in from before organizations has to be asked for once more.</summary>
    /// <param name="e">What was answered.</param>
    /// <param name="by">The account it was asked with.</param>
    /// <param name="then">The page that goes on afterwards.</param>
    /// <param name="again">The way to do it again.</param>
    public static FrameworkElement Told(ApiError e, Hub? by, string then, Action? again = null) => e.Code == "organizations_sign_in" && by is not null ? AskedAgain(by, then) : Failed(e, again);
    public static FrameworkElement AskedAgain(Hub by, string then) => Round(Row(12, Text(OrgWords.AskOnce, 14.5, Skin.Second).Grow(), Btn("Continue", Kind.Primary, null, () => SigningIn.Again(by, then)).Id("ask-again")), Skin.White, 14, new(16, 12, 12, 12), Skin.Line).Read();

    /// <summary>A quiet line that something isn't as usual, with what can be done about it.</summary>
    public static Border Noted(string words, UIElement? act = null) => Round(Row(12, Text(words, 14, Skin.Warn).Grow(), act), Skin.WarnSoft, 12, new(13, act is null ? 10 : 7, act is null ? 13 : 8, act is null ? 10 : 7)).Called(words).Read();

    /// <summary>An organization that waits for an answer, with the one thing to do about it.</summary>
    public static Border Invites(IEnumerable<OrgInvite> all, Action<OrgInvite> join) =>
        Card([.. all.Select(i => (UIElement)ListRow($"{i.OrgName} invited you", i.About, null, AccountsHere.Mark(i.Space, 38), Btn("Join", Kind.Second, null, () => join(i)).Called($"Join {i.OrgName}").Id("invite:" + i.Id)))]);

    /// <summary>An organization as it will be, or as it is joined: its picture, its name and its id.</summary>
    public static Border Look(Space s) => Round(Row(18, AccountsHere.Mark(s, 72), Col(1, Text(s.Name, 20, null, FontWeights.SemiBold), new TextBlock { Text = s.OrgId, FontFamily = Skin.Mono, FontSize = 13, Foreground = Skin.Soft }).Grow().At(v: VerticalAlignment.Center)), Skin.White, 16, new(20), Skin.Line);

    /// <summary>What an organization can see. Always open, never behind a button.</summary>
    public static Border TheySee(string name) => Round(Col(11, [Text($"What {name} can see", 15, null, FontWeights.SemiBold).With(t => AutomationProperties.SetHeadingLevel(t, AutomationHeadingLevel.Level2)),
        .. OrgWords.TheySee(name).Select(l => (UIElement)Said(14, "", l.Title, " " + l.Text).With(t => t.LineHeight = 20))]), Skin.White, 16, new(20, 17, 20, 19), Skin.Line).Id("they-see");

    /// <summary>Two or three ways to do something, one of them shown: small buttons on one ground.</summary>
    public static FrameworkElement Tabs(string name, IReadOnlyList<(string Value, string Words)> all, string at, Action<string> to)
    {
        var bar = Row(2).Called(name);
        void Draw(string now)
        {
            var keys = bar.IsKeyboardFocusWithin;
            bar.Children.Clear();
            foreach (var (value, words) in all)
            {
                var on = value == now;
                var b = Btn(words, Kind.Quiet, null, () => { if (value == now) return; Draw(value); to(value); }).Id("tab:" + value);
                (b.MinHeight, b.Padding) = (30, new(12, 0, 12, 0));
                if (on) b.Background = b.Hover = Skin.White;
                AutomationProperties.SetItemStatus(b, on ? "Chosen" : "");
                bar.Children.Add(b);
                if (keys && on) b.Focus();
            }
        }
        Draw(at);
        return Round(bar, Skin.Pressed, 11, new(3)).Left();
    }
}

/// <summary>A field for an id, with what Beetle says of it below: whether it is free, and others that are (Core/Org/IdAsk.cs).</summary>
public sealed class IdField : Border
{
    public Box Box { get; }
    private readonly TextBlock _says = Small(""), _after;
    private readonly IdAsk _id;
    private bool _setting;

    /// <summary>What stands after it: ".acme".</summary>
    public string After { set { _after.Text = value; _after.Show(value.Length > 0); } }

    public IdField(IdAsk id, string label, string hint, string name, string after = "")
    {
        _id = id;
        Box = new Box { Hint = hint, Text = id.Value, MaxLength = 80 }.Called(label).Id(name);
        _after = Text("", 15, Skin.Soft, null, false).AtMost(240);
        After = after;
        _says.Read().Id(name + "-says");
        Box.Changes(Typed);
        Child = Col(5, Small(label), Row(6, Box.Grow(), _after), _says);
        Loaded += (_, _) => { _id.Changed -= Draw; _id.Changed += Draw; Draw(); };
        Unloaded += (_, _) => _id.Changed -= Draw;
        Draw();
    }

    private void Typed(string v)
    {
        if (_setting) return;
        var clean = OrgId.Clean(v);
        if (clean != v) Put(clean, Math.Min(Box.CaretIndex, clean.Length));
        _id.Type(clean);
    }
    private void Put(string v, int at) { _setting = true; Box.Text = v; Box.CaretIndex = at; _setting = false; }

    private void Draw()
    {
        if (Box.Text != _id.Value) Put(_id.Value, _id.Value.Length);
        _says.Foreground = _id.Tone switch { Tone.Good => Skin.Good, Tone.Bad => Skin.Bad, _ => Skin.Soft };
        _says.Inlines.Clear();
        _says.Inlines.Add(new Run(_id.Says));
        if (_id.Missed) { _says.Inlines.Add(new Run(" ")); _says.Inlines.Add(Link("Try again", () => _ = _id.Look())); }
        if (_id.Ideas.Count > 0)
        {
            _says.Inlines.Add(new Run(" Free: ") { Foreground = Skin.Second });
            for (var i = 0; i < _id.Ideas.Count; i++)
            {
                var idea = _id.Ideas[i];
                if (i > 0) _says.Inlines.Add(new Run(", ") { Foreground = Skin.Second });
                _says.Inlines.Add(Link(idea, () => { _id.Pick(idea); Box.Focus(); Box.CaretIndex = Box.Text.Length; }));
            }
        }
        _says.Show(_id.Says.Length > 0 || _id.Ideas.Count > 0);
    }
}

/// <summary>An organization's picture, which shows it and changes it. Without one: its first letter, or a camera while it has no name.</summary>
public sealed class LogoPick : Press
{
    private readonly Func<byte[], string, Task> _used;
    private readonly Hub? _of;
    private readonly double _size;
    private Space _space;
    private ImageSource? _mine;
    private bool _sends;

    /// <param name="space">The organization.</param>
    /// <param name="used">Sends the picture in.</param>
    /// <param name="of">The account that may see it.</param>
    /// <param name="size">How large.</param>
    public LogoPick(Space space, Func<byte[], string, Task> used, Hub? of = null, double size = 84)
    {
        (_space, _used, _of, _size, Radius, Background, Hover, Down) = (space, used, of, size, new(size * 0.29), Skin.Clear, Skin.Clear, Skin.Clear);
        VerticalAlignment = VerticalAlignment.Center;
        this.Id("logo");
        Click += async (_, _) => { if (!_sends) await Choose(); };
        Draw();
    }

    /// <summary>Its name was typed: the letter on it goes with it.</summary>
    public void Show(Space s) { if (s == _space) return; _space = s; Draw(); }

    private async Task Choose()
    {
        if (await Photos.ChooseSquare() is not { } p) return;
        var was = _mine;
        // There at once; the one before is back if it couldn't be sent.
        (_mine, _sends) = (Pictures.Decode(p.Data, (int)(_size * 2.5)), true);
        Draw();
        try { await _used(p.Data, p.Mime); } catch (ApiError e) { _mine = was; Say.Line(e.Saying); }
        _sends = false;
        Draw();
    }

    private void Draw()
    {
        var some = _mine is not null || _space.Logo is not null;
        FrameworkElement face = _mine is { } m ? new Border { Width = _size, Height = _size, CornerRadius = new(_size * 0.29), Background = new ImageBrush(m) { Stretch = Stretch.UniformToFill } }
            : some || !_space.Name.IsBlank() ? AccountsHere.Mark(_space, _size, _of) : Round(Icon("camera", 28, Skin.Soft), Skin.Muted, _size * 0.29).Wide(_size).Tall(_size);
        Content = Fill(new Grid(), [face, _sends ? Round(new Dots(Skin.White).At(HorizontalAlignment.Center, VerticalAlignment.Center), Skin.B(0x000000, 0.35), _size * 0.29)
            : some || !_space.Name.IsBlank() ? Round(Icon("camera", 14, Skin.White), Skin.Primary, 9, null, Skin.Canvas).With(b => b.BorderThickness = new(2)).Wide(30).Tall(30).At(HorizontalAlignment.Right, VerticalAlignment.Bottom).Pad(0, 0, -5, -5) : null]);
        this.Tip(some ? "Change the photo" : "Add a photo");
    }
}

/// <summary>The part of a picture that is used: it is moved under the frame by dragging or with the arrow keys, and made larger or smaller with the wheel or the two buttons.</summary>
public static class SquareSheet
{
    private const double Side = 300;

    public static Task<Int32Rect?> Ask(BitmapSource picture)
    {
        var cut = new SquareCut(picture.PixelWidth, picture.PixelHeight);
        var done = new TaskCompletionSource<Int32Rect?>();
        var image = new Image { Source = picture, Stretch = Stretch.Fill, HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Top };
        RenderOptions.SetBitmapScalingMode(image, BitmapScalingMode.HighQuality);
        var inside = new Canvas { Width = Side, Height = Side, ClipToBounds = true, Clip = new RectangleGeometry(new(0, 0, Side, Side), 24, 24), Children = { image } };
        var frame = new Press { Content = inside, Width = Side, Height = Side, Radius = new(24), Cursor = Cursors.SizeAll, Background = Skin.Muted }.Called("The part that shows. Move the picture with the arrow keys.").Id("cut").Middle();
        void Draw()
        {
            var k = Side / cut.Side;
            (image.Width, image.Height) = (picture.PixelWidth * k, picture.PixelHeight * k);
            Canvas.SetLeft(image, -cut.X * k);
            Canvas.SetTop(image, -cut.Y * k);
        }
        Point? from = null;
        frame.PreviewMouseLeftButtonDown += (_, e) => { from = e.GetPosition(frame); frame.Focus(); frame.CaptureMouse(); e.Handled = true; };
        frame.PreviewMouseMove += (_, e) =>
        {
            if (from is not { } was) return;
            var now = e.GetPosition(frame);
            var k = Side / cut.Side;
            cut.Move((was.X - now.X) / k, (was.Y - now.Y) / k);
            from = now;
            Draw();
        };
        frame.PreviewMouseLeftButtonUp += (_, e) => { from = null; frame.ReleaseMouseCapture(); e.Handled = true; };
        frame.LostMouseCapture += (_, _) => from = null;
        frame.PreviewMouseWheel += (_, e) => { cut.To(cut.Zoom * (e.Delta > 0 ? 1.1 : 1 / 1.1)); Draw(); e.Handled = true; };
        frame.PreviewKeyDown += (_, e) =>
        {
            var (x, y) = e.Key switch { Key.Left => (-1, 0), Key.Right => (1, 0), Key.Up => (0, -1), Key.Down => (0, 1), _ => (0, 0) };
            if ((x, y) == (0, 0)) return;
            cut.Step(x, y);
            Draw();
            e.Handled = true;
        };
        void Zoom(double by) { cut.To(cut.Zoom * by); Draw(); }
        Draw();
        ISheet s = null!;
        s = Here.Shell.Sheet("Choose the part to show", Col(16, frame, Row(8, IconBtn("minus", "Smaller", () => Zoom(1 / 1.2)), IconBtn("plus", "Larger", () => Zoom(1.2))).Middle(),
            Row(8, Btn("Cancel", Kind.Second, null, () => s.Close()), Btn("Use it", Kind.Primary, null, () =>
            {
                var side = Math.Max(1, (int)Math.Floor(cut.Side));
                done.TrySetResult(new((int)Math.Min(cut.X, picture.PixelWidth - side), (int)Math.Min(cut.Y, picture.PixelHeight - side), side, side));
                s.Close();
            }).Id("cut-use")).Right()), 380, () => done.TrySetResult(null));
        return done.Task;
    }
}
