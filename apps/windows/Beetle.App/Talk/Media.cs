using System.Windows.Shapes;
using NAudio.Wave;
using Path = System.IO.Path;

namespace Beetle.App.Talk;

/// <summary>What came with a message, each kind its own way.</summary>
public static class Media
{
    /// <param name="up">Its upload, while it is on its way to Beetle.</param>
    public static FrameworkElement Of(Attachment a, bool mine, double wide, Upload? up = null, bool going = false)
    {
        var uploading = a is { Ref: null, Local: not null, Gif: null };
        return a.Kind switch
        {
            "image" or "gif" => Picture(a, wide, uploading && going ? up : null, uploading && going),
            "video" => Video(a, wide, uploading && going ? up : null, uploading && going),
            "audio" => new AudioLine(a, mine),
            "link" => Link(a, wide),
            _ => FileCard(a, wide, up, uploading && going),
        };
    }

    private static FrameworkElement Picture(Attachment a, double wide, Upload? up, bool still)
    {
        var (w, h) = Acts.Fit(a.Width, a.Height, Math.Min(wide, 340), 400);
        var at = a.Local is { } l && File.Exists(l) ? l : a.Kind == "gif" ? a.Preview.OrNull() ?? a.Url : a.Preview.OrNull() ?? a.Url;
        var pic = new Picture(at, 14, false, 900, a.Kind == "gif") { Width = w, Height = h };
        // One that Beetle would not give says why in its place. Pressed, it is asked for again.
        var shut = new Border { IsHitTestVisible = false };
        pic.Settled += () => shut.Child = pic.Missing && FileShut.Why(at) is { } why ? Shut.Tile(why, a.Name) : null;
        void Press()
        {
            if (pic.Missing && FileShut.Why(at) is { } why) { if (!why.Over) { shut.Child = null; pic.Again(); } }
            else if (StickerPacks.From(a, Here.Repo.Features) is { } pack) StickerSheet.Pack(pack);
            else Here.Shell.View(a);
        }
        var g = Fill(new Grid(), [pic, shut, still ? new Ring(up) : null]);
        var b = Tap(g, still ? null : Press, 14).Called(a.Sticker is not null ? $"Sticker {a.Sticker.Emoji}".Trim() : a.Kind == "gif" ? $"GIF: {a.Name}" : $"Photo: {a.Name}");
        b.Hover = b.Down = Skin.Clear;
        return b;
    }

    private static FrameworkElement Video(Attachment a, double wide, Upload? up, bool still)
    {
        var words = string.Join(" · ", new[] { a.Duration > 0 ? When.Duration(a.Duration) : "Video", Words.Bytes(a.Size) }.Where(s => s.Length > 0));
        var row = Row(10, Round(Icon("play", 17, Skin.White, true), Skin.B(0xffffff, 0.18), 18).Wide(36).Tall(36),
            Col(0, Text(a.Name.OrNull() ?? "Video", 14, Skin.White, FontWeights.Medium, false), Tiny(words, Skin.B(0xffffff, 0.7)), Shut.Line(a, Skin.B(0xffffff, 0.8))).Grow().At(v: VerticalAlignment.Center)).Pad(14, 11);
        var b = Tap(Round(Fill(new Grid(), [row, still ? new Ring(up) : null]), Skin.Ink, 14), still ? null : () => Here.Shell.View(a), 14).Called($"Video: {a.Name}");
        b.MinWidth = 200;
        b.MaxWidth = Math.Min(wide, 300);
        return b;
    }

    private static FrameworkElement Link(Attachment a, double wide)
    {
        var url = a.Link ?? a.Url;
        var host = Uri.TryCreate(url, UriKind.Absolute, out var u) ? u.Host.Replace("www.", "") : "";
        return Tap(Round(Row(10, Icon("link", 19, Skin.Second), Col(0, Text(a.Name.OrNull() ?? host.OrNull() ?? "Link", 14, null, FontWeights.Medium, false), Tiny(host)).Grow()), Skin.White, 14, new(12, 9, 12, 9), Skin.Line), () => Opening.Link(url), 14).AtMost(Math.Min(wide, 320)).WithWays(a);
    }

    public static FrameworkElement FileCard(Attachment a, double wide = 320, Upload? up = null, bool uploading = false)
    {
        var ext = Path.GetExtension(a.Name).TrimStart('.').ToUpperInvariant();
        var under = Tiny(uploading ? up?.Words ?? "Starting…" : string.Join(" · ", new[] { ext.Length > 6 ? ext[..6] : ext, Words.Bytes(a.Size) }.Where(s => s.Length > 0)));
        var bar = uploading ? new Meter_(up?.Part ?? 0, null, 3).Bottom() : null;
        if (uploading) Every(TimeSpan.FromMilliseconds(200), under, () => { under.Text = up?.Words ?? "Starting…"; bar!.Value = up?.Part ?? 0; });
        var open = Tap(Row(10, Round(Icon(ChatFiles.IconOf(a.Name, a.Mime), 19, Skin.Second), Skin.Muted, 10).Wide(36).Tall(36), Col(0, Text(a.Name.OrNull() ?? "File", 14, null, FontWeights.Medium, false).With(t => t.ToolTip = a.Name), under, Shut.Line(a)).Grow().At(v: VerticalAlignment.Center)), null, 9, new(4)).Called($"File: {a.Name}");
        open.HorizontalContentAlignment = HorizontalAlignment.Stretch;
        if (!uploading) open.Does(() => ChatFiles.Open(a)); else open.IsHitTestVisible = false;
        var save = uploading ? null : IconBtn("download-simple", "Save", null, 32, Skin.Second);
        save?.Does(() => ChatFiles.Save(a));
        return Round(Fill(new Grid(), [Row(2, open.Grow(), save).Pad(6, 5), bar]), Skin.White, 14, null, Skin.Line).With(b => { b.MinWidth = 220; b.MaxWidth = Math.Min(wide, 320); if (!uploading) b.WithWays(a); });
    }

    /// <summary>Does something now and then while something is on screen.</summary>
    public static void Every(TimeSpan each, FrameworkElement of, Action what)
    {
        var t = new DispatcherTimer { Interval = each };
        t.Tick += (_, _) => what();
        of.Loaded += (_, _) => t.Start();
        of.Unloaded += (_, _) => t.Stop();
        if (of.IsLoaded) t.Start();
    }
}

/// <summary>How much of a picture has gone, over it.</summary>
public sealed class Ring : FrameworkElement
{
    private readonly Upload? _up;
    public Ring(Upload? up) { _up = up; IsHitTestVisible = false; Media.Every(TimeSpan.FromMilliseconds(120), this, InvalidateVisual); }
    protected override void OnRender(DrawingContext d)
    {
        d.DrawRoundedRectangle(Skin.B(0, 0.2), null, new Rect(0, 0, ActualWidth, ActualHeight), 14, 14);
        var c = new Point(ActualWidth / 2, ActualHeight / 2);
        d.DrawEllipse(null, new Pen(Skin.B(0xffffff, 0.35), 3.5), c, 17, 17);
        var part = Math.Clamp(_up?.Part ?? 0, 0.03, 0.999);
        var end = part * 2 * Math.PI - Math.PI / 2;
        var g = new StreamGeometry();
        using (var x = g.Open()) { x.BeginFigure(new(c.X, c.Y - 17), false, false); x.ArcTo(new(c.X + 17 * Math.Cos(end), c.Y + 17 * Math.Sin(end)), new(17, 17), 0, part > 0.5, SweepDirection.Clockwise, true, false); }
        d.DrawGeometry(null, new Pen(Skin.White, 3.5) { StartLineCap = PenLineCap.Round, EndLineCap = PenLineCap.Round }, g);
    }
}

/// <summary>The one sound that plays at a time: a voice note or a song.</summary>
public static class Player
{
    private static WaveOutEvent? _out;
    private static MediaFoundationReader? _in;
    private static readonly DispatcherTimer Tick = new() { Interval = TimeSpan.FromMilliseconds(100) };
    public static string? Now { get; private set; }
    public static double Part => _in is { } i && i.TotalTime.TotalSeconds > 0 ? i.CurrentTime.TotalSeconds / i.TotalTime.TotalSeconds : 0;
    public static TimeSpan At => _in?.CurrentTime ?? TimeSpan.Zero;
    public static TimeSpan Length => _in?.TotalTime ?? TimeSpan.Zero;
    public static bool Playing => _out?.PlaybackState == PlaybackState.Playing;
    public static event Action? Changed;

    static Player() => Tick.Tick += (_, _) => Changed?.Invoke();

    public static void Toggle(string id, string file)
    {
        if (Now == id && _out is { } o) { if (Playing) o.Pause(); else o.Play(); Tick.IsEnabled = Playing; Changed?.Invoke(); return; }
        Stop();
        _in = new MediaFoundationReader(file);
        _out = new WaveOutEvent { DesiredLatency = 200 };
        var mine = _out;
        _out.PlaybackStopped += (_, _) => Application.Current.Dispatcher.BeginInvoke(() => { if (_out == mine) Stop(); });
        _out.Init(_in);
        _out.Play();
        Now = id;
        Tick.Start();
        Changed?.Invoke();
    }

    public static void Seek(double part) { if (_in is { } i) i.CurrentTime = i.TotalTime * Math.Clamp(part, 0, 1); Changed?.Invoke(); }

    public static void Stop()
    {
        Tick.Stop();
        var (o, i) = (_out, _in);
        _out = null;
        _in = null;
        Now = null;
        o?.Dispose();
        i?.Dispose();
        Changed?.Invoke();
    }
}

/// <summary>A voice note or a song: play, how far it is, and what was said in it.</summary>
public sealed class AudioLine : Border
{
    private readonly Attachment _a;
    private readonly string _id;
    private readonly Press _play;
    private readonly WaveLine _wave;
    private readonly TextBlock _time;
    private readonly Brush _ink;

    public AudioLine(Attachment a, bool mine)
    {
        _a = a;
        _id = a.Ref ?? a.Url.OrNull() ?? a.Local ?? "";
        var (ground, ink) = mine ? (Skin.Accent, Skin.White) : (Skin.Other, Skin.Ink);
        _ink = ink;
        _play = IconBtn("play", "Play", null, 34, ink, true).Does(async () => { var f = await ChatFiles.Fetch(_a); try { Player.Toggle(_id, f); } catch (Exception e) when (e is System.Runtime.InteropServices.COMException or NAudio.MmException or InvalidOperationException) { Say.Line("This PC can’t play that sound.", "Save", () => Here.Do(() => ChatFiles.Save(_a))); } });
        _play.Hover = mine ? Skin.B(0xffffff, 0.16) : Skin.Pressed;
        _play.Down = mine ? Skin.B(0xffffff, 0.24) : Skin.LineStrong;
        _wave = new WaveLine(_id, ink) { Height = 26 };
        _wave.MouseLeftButtonDown += (_, e) => { if (Player.Now == _id) { Player.Seek(e.GetPosition(_wave).X / _wave.ActualWidth); e.Handled = true; } };
        _time = Tiny(a.Duration > 0 ? When.Duration(a.Duration) : "", mine ? Skin.B(0xffffff, 0.8) : null);
        _time.MinWidth = 30;
        var said = a.Transcript.IsBlank() ? null : new Selectable { Text = a.Transcript, FontFamily = Skin.Font, FontSize = 13.5, Foreground = ink, Opacity = 0.85, TextWrapping = TextWrapping.Wrap, Margin = new(6, 0, 6, 4) };
        var title = a.Voice ? null : Text(a.Name.OrNull() ?? "Audio", 13.5, ink, FontWeights.Medium, false).Pad(6, 4, 6, 0);
        Child = Col(2, title, Row(6, _play, _wave.Grow(), _time).With(r => r.Margin = new(0, 0, 8, 0)), Shut.Line(a, ink).Pad(6, 0, 6, 4), said);
        Background = ground;
        CornerRadius = new(18);
        Padding = new(4);
        MinWidth = 230;
        MaxWidth = 320;
        Loaded += (_, _) => { Player.Changed += Show; Show(); };
        Unloaded += (_, _) => Player.Changed -= Show;
    }

    private void Show()
    {
        var on = Player.Now == _id;
        if (!_play.Busy) _play.Content = Icon(on && Player.Playing ? "pause" : "play", 18, _ink, true);
        _wave.Part = on ? Player.Part : 0;
        _time.Text = on ? When.Duration((int)Player.At.TotalMilliseconds) : _a.Duration > 0 ? When.Duration(_a.Duration) : "";
    }
}

/// <summary>Bars that stand for a sound, filled as far as it has played.</summary>
public sealed class WaveLine(string seed, Brush ink) : FrameworkElement
{
    private double _part;
    public double Part { get => _part; set { if (Math.Abs(_part - value) < 0.001) return; _part = value; InvalidateVisual(); } }
    protected override Size MeasureOverride(Size s) => new(double.IsInfinity(s.Width) ? 140 : s.Width, 26);
    protected override void OnRender(DrawingContext d)
    {
        d.DrawRectangle(Skin.Clear, null, new Rect(RenderSize));
        var r = new Random(seed.Aggregate(7, (a, c) => unchecked(a * 31 + c)));
        var n = Math.Max(1, (int)(ActualWidth / 5));
        for (var i = 0; i < n; i++)
        {
            var h = 4 + r.NextDouble() * (ActualHeight - 8);
            d.PushOpacity(i < _part * n ? 1 : 0.35);
            d.DrawRoundedRectangle(ink, null, new Rect(i * 5, (ActualHeight - h) / 2, 3, h), 1.5, 1.5);
            d.Pop();
        }
    }
}

/// <summary>A picture or a video, large, over the window.</summary>
public sealed class Viewer : Grid
{
    private readonly MediaElement? _video;
    public event Action? Closed;

    public Viewer(Attachment a)
    {
        Background = Skin.B(0x101010, 0.94);
        Focusable = true;
        var top = Row(6, Text(a.Name, 14, Skin.White, null, false).Grow(), Light("copy", "Copy", CopyIt).Show(a.Kind == "image"), Light("download-simple", "Save", () => ChatFiles.Save(a)), Light("arrow-square-out", "Open in another app", () => ChatFiles.With(a)), Light("x", "Close", () => { Close(); return Task.CompletedTask; })).Pad(18, 12).Top();
        if (a.Kind == "video")
        {
            var wait = Text("Loading…", 14, Skin.White).Middle();
            _video = new MediaElement { LoadedBehavior = MediaState.Manual, UnloadedBehavior = MediaState.Close, Margin = new(40, 64, 40, 84), Stretch = Stretch.Uniform };
            var bar = new Meter_(0, Skin.White, 5) { Cursor = Cursors.Hand };
            var time = Tiny("", Skin.White);
            var playing = true;
            Press play = null!;
            play = Light("pause", "Play or pause", () => { if (playing) _video.Pause(); else _video.Play(); playing = !playing; play.Content = Icon(playing ? "pause" : "play", 18, Skin.White, true); return Task.CompletedTask; });
            bar.MouseLeftButtonDown += (_, e) => { if (_video.NaturalDuration.HasTimeSpan) _video.Position = _video.NaturalDuration.TimeSpan * (e.GetPosition(bar).X / bar.ActualWidth); };
            _video.MediaOpened += (_, _) => wait.Text = "";
            _video.MediaFailed += (_, _) => wait.Text = "This PC can’t play that video here. Open it in another app.";
            _video.MediaEnded += (_, _) => { _video.Position = TimeSpan.Zero; _video.Pause(); playing = false; play.Content = Icon("play", 18, Skin.White, true); };
            Media.Every(TimeSpan.FromMilliseconds(200), this, () => { if (!_video.NaturalDuration.HasTimeSpan) return; bar.Value = _video.Position / _video.NaturalDuration.TimeSpan; time.Text = $"{When.Duration((int)_video.Position.TotalMilliseconds)} / {When.Duration((int)_video.NaturalDuration.TimeSpan.TotalMilliseconds)}"; });
            Fill(this, [_video, wait, Row(12, play, bar.Grow(), time).Pad(40, 24).Bottom()]);
            Here.Do(async () => { string f; try { f = await ChatFiles.Fetch(a, p => Dispatcher.BeginInvoke(() => wait.Text = $"Loading… {p:P0}")); } catch (ApiError e) { wait.Text = e.Saying; return; } _video.Source = new Uri(f); _video.Play(); });
        }
        else
        {
            var pic = new Picture(a.Local is { } l && File.Exists(l) ? l : a.Url.OrNull() ?? a.Preview ?? "", 6, true, 3200, a.Kind == "gif");
            var zoom = new ScaleTransform(1, 1);
            var move = new TranslateTransform();
            pic.RenderTransformOrigin = new(0.5, 0.5);
            pic.RenderTransform = new TransformGroup { Children = { zoom, move } };
            pic.Settled += () => { if (pic.Source is { } s) (pic.MaxWidth, pic.MaxHeight) = (Math.Max(s.Width, 200), Math.Max(s.Height, 200)); };
            MouseWheel += (_, e) => { zoom.ScaleX = zoom.ScaleY = Math.Clamp(zoom.ScaleX * (e.Delta > 0 ? 1.15 : 1 / 1.15), 0.5, 10); if (zoom.ScaleX <= 1) move.X = move.Y = 0; };
            Point? from = null;
            pic.MouseLeftButtonDown += (_, e) => { if (e.ClickCount == 2) { zoom.ScaleX = zoom.ScaleY = zoom.ScaleX > 1.05 ? 1 : 2.5; move.X = move.Y = 0; } from = e.GetPosition(this) - new Vector(move.X, move.Y); pic.CaptureMouse(); e.Handled = true; };
            pic.MouseMove += (_, e) => { if (from is { } f && zoom.ScaleX > 1) { var p = e.GetPosition(this); (move.X, move.Y) = (p.X - f.X, p.Y - f.Y); } };
            pic.MouseLeftButtonUp += (_, _) => { from = null; pic.ReleaseMouseCapture(); };
            var none = Text("", 14, Skin.White).AtMost(420).Middle().With(t => { t.TextAlignment = TextAlignment.Center; t.IsHitTestVisible = false; });
            pic.Settled += () => { if (pic.Missing && FileShut.Why(a.Url) is { } why) { none.Text = why.Words; pic.Show(false); } };
            Fill(this, [new Border { Child = pic, Margin = new(40, 64, 40, 40), ClipToBounds = false }, none]);
            async Task Copy() { if (await Pictures.Get(a.Url, 0) is { } b) { Clipboard.SetImage(b); Say.Line("Copied."); } }
            _copy = Copy;
        }
        Children.Add(top);
        MouseLeftButtonDown += (_, _) => Close();
        KeyDown += (_, e) => { if (e.Key == Key.Escape) { e.Handled = true; Close(); } };
        Loaded += (_, _) => Focus();
    }

    private Func<Task>? _copy;
    private Task CopyIt() => _copy?.Invoke() ?? Task.CompletedTask;
    private void Close() { _video?.Close(); Closed?.Invoke(); }

    private static Press Light(string icon, string tip, Func<Task> go)
    {
        var b = IconBtn(icon, tip, null, 36, Skin.White).Does(go);
        b.Foreground = Skin.White;
        b.Hover = Skin.B(0xffffff, 0.14);
        b.Down = Skin.B(0xffffff, 0.24);
        return b;
    }
}
