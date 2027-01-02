using System.Windows.Automation;
using System.Windows.Documents;
using System.Windows.Media.Animation;
using System.Windows.Shapes;

namespace Beetle.App.Views;

/// <summary>What Beetle wears on a day that is celebrated (Core/Today.cs): what of it is the same wherever it is drawn.</summary>
public static class Worn
{
    private static Today? _front;

    /// <summary>Its pictures are decoded once, off this thread, and held for as long as they are worn.</summary>
    public static void Start() => Today.Bring = async (hub, url) => await Pictures.Get(url, 0, hub);

    /// <summary>Said once a second, and as Beetle comes to the front: whether somebody looks, and as which account.</summary>
    public static void Beat()
    {
        var now = Here.Repo.SignedIn && Here.Hub.Foreground && !Here.Hub.Desk.Away ? Here.Hub.Today : null;
        if (_front != now) _front?.Looks(false);
        _front = now;
        now?.Looks(true);
    }

    /// <summary>Whether things may move on this PC.</summary>
    public static bool Moves => SystemParameters.ClientAreaAnimation;

    public static Image? Of(Today t, DayPicture? d, double? wide = null)
    {
        if (t.Art(d) is not ImageSource art) return null;
        var i = new Image { Source = art, Width = wide ?? d!.Width, Height = d!.Height * (wide ?? d.Width) / d.Width, Stretch = Stretch.Fill };
        RenderOptions.SetBitmapScalingMode(i, BitmapScalingMode.HighQuality);
        return i;
    }

    public static DoubleAnimation Goes(double from, double to, double seconds, double after = 0, IEasingFunction? how = null) =>
        new(from, to, TimeSpan.FromSeconds(seconds)) { BeginTime = TimeSpan.FromSeconds(after), EasingFunction = how ?? new CubicEase { EasingMode = EasingMode.EaseOut } };
    /// <summary>It stands as it is from the start, comes from somewhere, and nothing goes on after.</summary>
    public static void Comes(this UIElement e, DependencyProperty p, double from, double to, double seconds, double after = 0, IEasingFunction? how = null)
    {
        e.SetCurrentValue(p, from);
        var a = Goes(from, to, seconds, after, how);
        a.FillBehavior = FillBehavior.Stop;
        a.Completed += (_, _) => e.SetCurrentValue(p, to);
        e.BeginAnimation(p, a);
    }

    // ---------- a few small shapes, once ----------

    private static Shape? Form(string name, Brush ink) => name switch
    {
        "dot" => new Ellipse { Width = 5, Height = 5, Fill = ink }, "glow" => new Ellipse { Width = 6, Height = 6, Fill = ink },
        "spark" => new Rectangle { Width = 2.5, Height = 8, RadiusX = 1.2, RadiusY = 1.2, Fill = ink }, "paper" => new Rectangle { Width = 7, Height = 4, RadiusX = 1, RadiusY = 1, Fill = ink },
        "streamer" => new Rectangle { Width = 3, Height = 11, RadiusX = 1.5, RadiusY = 1.5, Fill = ink }, "flake" => new Ellipse { Width = 5, Height = 5, Stroke = ink, StrokeThickness = 1.5 },
        "petal" or "leaf" => new System.Windows.Shapes.Path { Data = Geometry.Parse("M0,0 Q6,0 6,9 Q0,9 0,0 Z"), Fill = ink },
        "heart" => new System.Windows.Shapes.Path { Data = Geometry.Parse("M3,6 L0.4,3.2 A1.7,1.7 0 0 1 3,1.1 A1.7,1.7 0 0 1 5.6,3.2 Z"), Fill = ink }, _ => null,
    };

    /// <summary>They move once, for less than two seconds, near the top of the list, and take no press. Null: nothing moves.</summary>
    public static Canvas? Bits(Flourish o, double wide)
    {
        if (!Moves || o.Moves is null || o.Shapes.Count == 0) return null;
        var on = new Canvas { IsHitTestVisible = false, Height = 52, VerticalAlignment = VerticalAlignment.Top };
        var many = o.Moves == "burst" ? 12 : 14;
        for (var i = 0; i < many; i++)
        {
            var s = Form(o.Shapes[i % o.Shapes.Count], o.Colours.Count > 0 ? Skin.B((int)o.Colours[i % o.Colours.Count]) : Skin.Accent)!;
            var (spread, late, size) = ((i + 0.5) / many, i * 7 % 11, 0.8 + i * 5 % 7 / 12.0);
            var (turn, move) = (new RotateTransform(spread * 360), new TranslateTransform());
            s.Opacity = 0;
            s.RenderTransformOrigin = new(0.5, 0.5);
            s.RenderTransform = new TransformGroup { Children = { new ScaleTransform(size, size), turn, move } };
            var burst = o.Moves == "burst";
            Canvas.SetLeft(s, burst ? 28 : spread * wide);
            Canvas.SetTop(s, burst ? 22 : o.Moves == "rise" ? 50 : 0);
            var (after, lasts) = burst ? (0.45, 1.0) : (0.02 * late, 1.6);
            if (burst)
            {
                var way = spread * 2 * Math.PI;
                move.BeginAnimation(TranslateTransform.XProperty, Goes(4 * Math.Sin(way), 26 * Math.Sin(way), lasts, after));
                move.BeginAnimation(TranslateTransform.YProperty, Goes(-4 * Math.Cos(way), -26 * Math.Cos(way), lasts, after));
            }
            else
            {
                move.BeginAnimation(TranslateTransform.XProperty, Goes(0, (late - 5) * (o.Moves == "fall" ? 3 : 2), lasts, after));
                move.BeginAnimation(TranslateTransform.YProperty, o.Moves == "fall" ? Goes(2, 74, lasts, after) : Goes(6, -44, lasts, after));
                if (o.Moves == "fall") turn.BeginAnimation(RotateTransform.AngleProperty, Goes(spread * 360, spread * 360 + 220, lasts, after));
            }
            s.BeginAnimation(UIElement.OpacityProperty, new DoubleAnimationUsingKeyFrames
            {
                BeginTime = TimeSpan.FromSeconds(after), Duration = TimeSpan.FromSeconds(lasts),
                KeyFrames = { new LinearDoubleKeyFrame(burst ? 1 : 0, KeyTime.FromPercent(0)), new LinearDoubleKeyFrame(1, KeyTime.FromPercent(0.25)), new LinearDoubleKeyFrame(0.9, KeyTime.FromPercent(0.6)), new LinearDoubleKeyFrame(0, KeyTime.FromPercent(1)) },
            });
            on.Children.Add(s);
        }
        return on;
    }
}

/// <summary>
/// The top of the page that shows while no chat is open: the mark with what stands below it, or the picture of the day with its
/// greeting. Both stand on the same line, and the picture grows upwards, so what is below never moves.
/// </summary>
internal sealed class TodayBox : Grid
{
    // It comes in softly once, and not again each time the page is drawn.
    private static string _seen = "";
    private readonly Spot _spot;
    private readonly Today _t = Here.Hub.Today;
    private readonly FrameworkElement _usual;
    private readonly bool _greets;
    private FrameworkElement? _picture;
    private Greeting? _is;

    /// <param name="spot">The page's, which decides.</param>
    /// <param name="mark">What stands there on all other days.</param>
    /// <param name="hello">What the page says to them below it, or null when its own heading comes next.</param>
    public TodayBox(Spot spot, FrameworkElement mark, string? hello)
    {
        (_spot, _greets) = (spot, hello is not null);
        _usual = Col(14, mark.Middle(), hello is null ? null : Hello(hello));
        Children.Add(_usual);
        Loaded += (_, _) => { _spot.Changed -= Draw; _spot.Changed += Draw; Draw(); };
        Unloaded += (_, _) => _spot.Changed -= Draw;
        Draw();
    }
    private static TextBlock Hello(string words) => Text(words, 26, null, FontWeights.SemiBold).With(t => { t.TextAlignment = TextAlignment.Center; AutomationProperties.SetHeadingLevel(t, AutomationHeadingLevel.Level1); }).AtMost(420).Middle();

    private void Draw()
    {
        var g = _spot.Shows;
        _usual.Visibility = g is null && !_spot.Waits ? Visibility.Visible : Visibility.Hidden;
        if (ReferenceEquals(g, _is)) return;
        _is = g;
        if (_picture is not null) Children.Remove(_picture);
        _picture = null;
        if (g is null || Picture(g) is not { } p) return;
        _picture = Col(_greets ? 14 : 8, p.Middle(), _greets ? Hello(g.Title) : Text(g.Title, 14.5, Skin.Second, FontWeights.Medium).With(t => t.TextAlignment = TextAlignment.Center).AtMost(300).Middle()).Id("today");
        // It asks for no room of its own, and has what is above it.
        _picture.VerticalAlignment = VerticalAlignment.Bottom;
        _picture.Margin = new(0, -1000, 0, 0);
        Children.Add(_picture);
        if (_seen != g.Id && Worn.Moves) _picture.Comes(OpacityProperty, 0, 1, 0.5);
        _seen = g.Id;
        Here.Shell.Greeted();
    }

    private Grid? Picture(Greeting g)
    {
        var wide = _greets ? 320.0 : 250;
        if (Worn.Of(_t, g.Picture, wide) is not { } image) return null;
        FrameworkElement scene = image.Called(g.Alt).Id("today-picture");
        if (g.Press is { } press && Worn.Of(_t, press.Picture, wide) is { } then)
        {
            Press b = null!;
            b = Tap(image, () =>
            {
                b.Content = then.Called(press.Alt).Id("today-picture");
                (b.ToolTip, b.Cursor, b.Focusable, b.IsHitTestVisible) = (null, Cursors.Arrow, false, false);
                b.Called(press.Alt);
            }, 8).Tip(press.Label).Called($"{g.Alt}. {press.Label}").Id("today-press");
            b.Hover = b.Down = Skin.Clear;
            scene = b;
        }
        var x = IconBtn("x", "Close", null, 30, Skin.Second).Called($"Close: {g.Title}").Id("today-close").At(HorizontalAlignment.Right, VerticalAlignment.Top).Pad(0, -14, -18, 0);
        x.Click += (_, _) =>
        {
            var keys = x.IsKeyboardFocused;
            _ = _t.Close(g);
            if (keys) MoveFocus(new TraversalRequest(FocusNavigationDirection.Next));
        };
        var all = Fill(new Grid { Width = wide, Background = Skin.Clear }, [scene, x]);
        // A finger has no way to hover.
        void Shows() => x.Opacity = all.IsMouseOver || x.IsKeyboardFocused || Tablet.TabletDevices.Cast<TabletDevice>().Any(d => d.Type == TabletDeviceType.Touch) ? 1 : 0;
        all.MouseEnter += (_, _) => Shows();
        all.MouseLeave += (_, _) => Shows();
        x.IsKeyboardFocusedChanged += (_, _) => Shows();
        Shows();
        return all;
    }
}

/// <summary>Settings, General: what Beetle celebrates with them, and their birthday. Until Beetle answered, the rows have their names.</summary>
internal sealed class CelebrateRows : Border
{
    private readonly Celebrations _c = new(Here.Hub);
    private readonly Hub _hub = Here.Hub;
    private bool _adding;
    private int _month = 1, _day = 1;

    public CelebrateRows() { Draw(); Load(); }
    private async void Load() { try { await _c.Load(); Draw(); } catch (ApiError) { } }

    private async void Save(Func<Task<string?>> how)
    {
        try { var said = await how(); _adding = false; if (said is not null) Say.Line(said); }
        catch (ApiError e) { _hub.Say(e); }
        Draw();
    }

    private void Draw()
    {
        var there = _c.State.IsObject;
        this.Swap(Col(0, Line("celebrations", _c.Title, _c.About, !there ? null : Choice(_c.Choices, _c.Show, to => Save(() => _c.Choose(to))).Called(_c.Title).Id("celebrate-show")), Edge(),
            Line("birthday", _c.BirthTitle, _c.BirthText, !there ? null : Row(10, _c.Add is { } a && !_adding ? Btn(a.S("button"), Kind.Second, null, () => { _adding = true; Draw(); }).Id("birthday-add") : null,
                Toggle(_c.On, on => Save(() => _c.Birthday(on)), _c.BirthTitle).Id("birthday-on"))),
            _adding && _c.Add is { } words ? Chooser(words) : null));
    }
    private static Border Edge() => new() { Height = 1, Background = Skin.Line, Margin = new(14, 0, 0, 0) };

    private FrameworkElement Line(string name, string title, string? about, UIElement? end)
    {
        var t = about is null ? null : Small(null);
        if (t is not null) foreach (var (words, link) in Celebrations.Pieces(about!)) t.Inlines.Add(link && _c.Url is { } url ? Link(words, () => Web.Open(url)).Called(words) : new Run(words));
        return Round(Row(12, Col(1, Text(title, 14.5), t).Grow().At(v: VerticalAlignment.Center), end).Pad(14, 9).With(r => r.MinHeight = 32), Skin.Clear, 12).Id("set-" + name);
    }

    /// <summary>The day and the month. Nobody is asked for a year.</summary>
    private FrameworkElement Chooser(J words)
    {
        var day = new Border();
        void Days()
        {
            _day = Math.Min(_day, Celebrations.Days(_month));
            day.Child = Choice([.. Enumerable.Range(1, Celebrations.Days(_month)).Select(n => ($"{n}", $"{n}"))], $"{_day}", n => _day = int.Parse(n, System.Globalization.CultureInfo.InvariantCulture)).Called(words.S("day")).Id("birthday-day");
        }
        Days();
        var month = Choice([.. TrustWords.Months().Select((m, n) => ($"{n + 1}", m))], $"{_month}", n => { _month = int.Parse(n, System.Globalization.CultureInfo.InvariantCulture); Days(); }).Called(words.S("month")).Id("birthday-month");
        return Fill(new Wrap { Gap = 12 }, [Row(7, Small(words.S("day"), Skin.Second), day), Row(7, Small(words.S("month"), Skin.Second), month),
            Btn(words.S("save"), Kind.Primary, null, () => Save(() => _c.Born(_month, _day))).Id("birthday-save")]).Pad(14, 2, 14, 12);
    }
}
