using Beetle.App.Sys;

namespace Beetle.App.Views;

/// <summary>
/// The pictures of a call: the other person fills it, several are even tiles, and somebody without a camera is their face.
/// A screen that is shared is seen whole and has the room; the others are a row above it. The call made small shows one:
/// the screen, or who was heard last, of those with a picture.
/// </summary>
public sealed class CallStage : Grid
{
    private sealed class Tile : Grid
    {
        public Other Who { get; set; }
        public Film Film { get; } = new();
        public Border Ring { get; } = new() { BorderBrush = Skin.Good, IsHitTestVisible = false };
        /// <summary>Their name; where the carbon may take them off the call, a press on it offers that.</summary>
        public Press Label { get; }
        private readonly TextBlock _name;
        private Face? _may;
        public Tile(Other o)
        {
            Who = o;
            Background = Skin.Of(0x262626);
            _name = Text(o.Who.Label, 12.5, Skin.White, FontWeights.Medium, false);
            Label = new Press { Content = Ai.Beside(_name, o.Who, Here.Calls.Now?.By, Skin.White, 9.5), Background = Skin.B(0x000000, 0.45), Hover = Skin.B(0x000000, 0.65), Down = Skin.B(0x000000, 0.75), Radius = new(7), Padding = new(8, 3, 8, 3), MinHeight = 0 }.At(HorizontalAlignment.Left, VerticalAlignment.Bottom).Pad(10).Id("call-name");
            Label.Click += (_, _) => { if (_may is { } f) CallWindow.Taking([f]).Open(Label, true); };
            Children.Add(new Avatar(o.Who, 96).Middle());
            Children.Add(Film);
            Children.Add(Label);
            Children.Add(Ring);
            this.Called(o.Who.Label);
        }
        public void Say(bool screen, Face? face)
        {
            _may = face is not null && Here.Calls.MayRemove(face) ? face : null;
            Label.IsHitTestVisible = Label.Focusable = _may is not null;
            _name.Text = screen ? $"{Who.Who.Label}’s screen" : Who.Who.Label;
            var said = screen ? _name.Text : Ai.Spoken(Who.Who, Here.Calls.Now?.By);
            Label.Called(said);
            this.Called(said);
            Film.Whole = screen;
        }
    }

    private readonly WrapPanel _tiles = new() { HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
    private readonly ScrollViewer _scroll;
    private readonly Dictionary<string, Tile> _drawn = [];
    private string? _heard, _shows;
    private bool _small;

    public CallStage()
    {
        Background = Skin.Of(0x161616);
        _scroll = new ScrollViewer { Content = _tiles, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled, Focusable = false };
        Children.Add(_scroll);
        SizeChanged += (_, _) => Lay();
        // A camera that is on and sends nothing has too poor a connection: their face, rather than a frozen picture.
        Talk.Media.Every(TimeSpan.FromSeconds(1), this, Look);
    }

    /// <summary>Whom the small call shows, and is about.</summary>
    public Other? Lead { get; private set; }

    public void Take(CallNow n, ICallSight s, bool small)
    {
        _small = small;
        if (n.Others.FirstOrDefault(o => s.Talking.Contains(o.Identity)) is { } talking) _heard = talking.Key;
        var shows = n.Others.FirstOrDefault(o => s.On.GetValueOrDefault(o.Identity)?.Screen == true);
        _shows = n.Others.Count > 1 ? shows?.Key : null;
        Lead = shows ?? n.Others.FirstOrDefault(o => o.Key == _heard && s.On.ContainsKey(o.Identity)) ?? n.Others.FirstOrDefault(o => s.On.ContainsKey(o.Identity)) ?? n.Others.FirstOrDefault();
        foreach (var key in _drawn.Keys.Where(k => n.Others.All(o => o.Key != k)).ToList()) { _tiles.Children.Remove(_drawn[key]); _drawn.Remove(key); }
        // (The screen last: it stands under the others.)
        var all = n.Others.OrderBy(o => o.Key == _shows).ToList();
        for (var i = 0; i < all.Count; i++)
        {
            var o = all[i];
            if (!_drawn.TryGetValue(o.Key, out var t)) t = _drawn[o.Key] = new Tile(o);
            t.Who = o;
            t.Film.Feed = s.On.GetValueOrDefault(o.Identity);
            t.Say(t.Film.Feed?.Screen == true, n.People.FirstOrDefault(f => f.Who.Id == o.Who.Id));
            t.Ring.BorderThickness = new(n.Others.Count > 1 && !small && s.Talking.Contains(o.Identity) ? 3 : 0);
            t.Show(!small || o == Lead);
            if (_tiles.Children.IndexOf(t) is var at && at != i) { if (at >= 0) _tiles.Children.RemoveAt(at); _tiles.Children.Insert(Math.Min(i, _tiles.Children.Count), t); }
        }
        Look();
        Lay();
    }

    private void Look() { foreach (var t in _drawn.Values) t.Film.Opacity = t.Film.Has && t.Film.Feed is { } f && f.Age < TimeSpan.FromSeconds(4) ? 1 : 0; }

    private void Lay()
    {
        if (ActualWidth < 1 || ActualHeight < 1) return;
        if (!_small && _shows is { } key && _drawn.TryGetValue(key, out var screen)) { Beside(screen); Ask(); return; }
        if (!_small) foreach (var t in _drawn.Values) t.Show(true);
        var seen = _drawn.Values.Where(t => t.Visibility == Visibility.Visible).ToList();
        if (seen.Count == 0) return;
        var gap = seen.Count > 1 ? 8.0 : 0;
        var (columns, w, h, scrolls) = Tiling.Tiles(seen.Count, Math.Max(1, ActualWidth - gap * 2), Math.Max(1, ActualHeight - gap * 2), gap);
        _tiles.Width = columns * (w + gap) + 1;
        _tiles.VerticalAlignment = scrolls ? VerticalAlignment.Top : VerticalAlignment.Center;
        foreach (var t in seen) Put(t, w, h, gap, seen.Count > 1 && !_small);
        Ask();
    }

    private static void Put(Tile t, double w, double h, double gap, bool named)
    {
        (t.Width, t.Height, t.Margin) = (w, h, new(gap / 2));
        t.Label.Show(named);
        t.Label.MaxWidth = Math.Max(20, w - 20);
        t.Film.CornerRadius = t.Ring.CornerRadius = new(gap > 0 ? 12 : 0);
        t.Clip = gap > 0 ? new RectangleGeometry(new(0, 0, w, h), 12, 12) : null;
        ((Avatar)t.Children[0]).LayoutTransform = Math.Min(w, h) is < 170 and var least ? new ScaleTransform(least / 210, least / 210) : Transform.Identity;
    }

    // Somebody's screen has the room, and as many of the others as fit are a row above it.
    private void Beside(Tile screen)
    {
        const double gap = 8;
        var (wide, high) = (Math.Max(1, ActualWidth - gap * 2), Math.Max(1, ActualHeight - gap * 2));
        var small = Math.Floor(Math.Min(96, high * 0.22));
        var each = Math.Floor(small * 4 / 3);
        var left = Math.Max(1, (int)((wide + gap) / (each + gap)));
        _tiles.Width = wide + gap + 1;
        _tiles.VerticalAlignment = VerticalAlignment.Top;
        foreach (var t in _tiles.Children.OfType<Tile>().Where(t => t != screen)) { var fits = left-- > 0; t.Show(fits); if (fits) Put(t, each, small, gap, true); }
        screen.Show(true);
        Put(screen, Math.Floor(wide), Math.Floor(Math.Max(1, high - small - gap)), gap, true);
    }

    /// <summary>No more of a picture is sent than is drawn, and none of one that is not on screen.</summary>
    public void Ask()
    {
        if (Here.Calls.Sight is not { } s) return;
        var away = !IsVisible || Window.GetWindow(this) is not { WindowState: not WindowState.Minimized };
        var dots = VisualTreeHelper.GetDpi(this).DpiScaleX;
        foreach (var t in _drawn.Values) if (t.Film.Feed is not null) { var on = !away && t.Visibility == Visibility.Visible; s.Drawn(t.Who.Identity, on ? (int)(t.Width * dots) : 0, on ? (int)(t.Height * dots) : 0); }
    }
}

/// <summary>Your own camera, small in a corner of the call. It goes to another corner when it is dragged there, or with the arrow keys.</summary>
public sealed class SelfView : Border
{
    private static (bool Bottom, bool Right) _corner = (false, true);
    private readonly Film _film = new() { CornerRadius = new(10) };
    private readonly Press _other;
    private Point? _from;
    private bool _moved;

    public SelfView()
    {
        CornerRadius = new(11);
        Background = Skin.Of(0x262626);
        BorderBrush = Skin.B(0xFFFFFF, 0.35);
        BorderThickness = new(1);
        Focusable = true;
        Cursor = Cursors.SizeAll;
        (HorizontalAlignment, VerticalAlignment) = (HorizontalAlignment.Left, VerticalAlignment.Top);
        _other = new Press { Content = Icon("camera-rotate", 16, Skin.White), Background = Skin.B(0x000000, 0.45), Hover = Skin.B(0x000000, 0.65), Down = Skin.B(0x000000, 0.75), Width = 28, Height = 28, Radius = new(9), Cursor = Cursors.Arrow }.Tip("Choose camera").Id("choose-camera").At(HorizontalAlignment.Right, VerticalAlignment.Bottom).Pad(5);
        _other.Click += async (_, _) => Menu([.. (await Here.Calls.AllCameras()).Select(c => (object)Item(c.Name, c.Id == Here.Calls.Camera?.Id ? "check" : "video-camera", () => _ = Here.Calls.Camera?.Use(c.Id)))]).Open(_other, true);
        Child = new Grid().With(g => { g.Children.Add(Icon("video-camera", 20, Skin.Faint).At(HorizontalAlignment.Center, VerticalAlignment.Center)); g.Children.Add(_film); g.Children.Add(_other); });
        this.Called("Your camera. Move it with the arrow keys.").Id("own-camera");
        _film.Shaped += Place;
        Loaded += (_, _) => { if (Parent is FrameworkElement p) p.SizeChanged += (_, _) => Place(); Place(); };
        IsVisibleChanged += (_, _) => { if (IsVisible) Cameras(); };
        MouseLeftButtonDown += (_, e) => { (_from, _moved) = (e.GetPosition(this), false); CaptureMouse(); Focus(); e.Handled = true; };
        MouseMove += (_, e) =>
        {
            if (_from is not { } from || Parent is not UIElement p) return;
            var at = e.GetPosition(p);
            if (!_moved && (e.GetPosition(this) - from).Length < 5) return;
            _moved = true;
            Margin = new(at.X - from.X, at.Y - from.Y, -4000, -4000);
        };
        MouseLeftButtonUp += (_, _) => ReleaseMouseCapture();
        LostMouseCapture += (_, _) =>
        {
            if (_from is null) return;
            _from = null;
            if (_moved && Parent is FrameworkElement p) _corner = Tiling.Corner(Margin.Left, Margin.Top, ActualWidth, ActualHeight, p.ActualWidth, p.ActualHeight);
            Place();
        };
        KeyDown += (_, e) =>
        {
            var to = e.Key switch { Key.Left => (_corner.Bottom, false), Key.Right => (_corner.Bottom, true), Key.Up => (false, _corner.Right), Key.Down => (true, _corner.Right), _ => _corner };
            if (e.Key is not (Key.Left or Key.Right or Key.Up or Key.Down)) return;
            e.Handled = true;
            _corner = to;
            Place();
        };
    }

    /// <summary>Beside the controls when it is at the bottom, not over them.</summary>
    public double Foot { get; set; } = 12;

    public void Take(CallCamera c)
    {
        _film.Feed = c.Own;
        _film.Mirrored = !c.Back;
        this.Show(c.Wanted);
    }

    public async void Cameras() => _other.Show((await Here.Calls.AllCameras()).Count > 1);

    private void Place()
    {
        if (_from is not null || Parent is not FrameworkElement p || p.ActualWidth < 1) return;
        var shape = _film.Shape is > 0 and var s ? s : 16.0 / 9;
        var side = Math.Clamp(Math.Min(p.ActualWidth, p.ActualHeight * 1.4) * 0.24, 96, 240);
        (Width, Height) = shape >= 1 ? (side, Math.Round(side / shape)) : (Math.Round(side * shape), side);
        Margin = new(_corner.Right ? p.ActualWidth - Width - 12 : 12, _corner.Bottom ? p.ActualHeight - Height - Foot : 12, 0, 0);
    }
}
