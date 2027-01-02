using System.Collections.Concurrent;
using System.Windows.Media.Imaging;

namespace Beetle.App.Ui;

/// <summary>Pictures from Beetle and the web: read once, kept in memory and on disk, never larger than they are drawn.</summary>
public static class Pictures
{
    private static Hub? _hub;
    private static readonly ConcurrentDictionary<string, WeakReference<BitmapSource>> Kept = [];
    private static readonly ConcurrentDictionary<string, Task<byte[]?>> Reading = [];
    private static readonly ConcurrentDictionary<string, DateTime> Failed = [];
    private static readonly SemaphoreSlim Few = new(6);

    /// <summary>The account in use: whose pictures these are, unless another one is said.</summary>
    public static void Use(Hub hub) => _hub = hub;
    // Each account's apart: the same address may be another picture to somebody else, or none.
    private static string Mine(string url, Hub? of = null) => $"{(of ?? _hub)?.Places.Account}|{url}";
    /// <summary>One is signed out. The files go with the rest of what was kept.</summary>
    public static void Forget(Hub of)
    {
        var mine = Mine("", of);
        foreach (var k in Kept.Keys.Where(k => k.Contains(mine, StringComparison.Ordinal))) Kept.TryRemove(k, out _);
        foreach (var k in Failed.Keys.Where(k => k.StartsWith(mine, StringComparison.Ordinal))) Failed.TryRemove(k, out _);
    }

    /// <summary>One that is already here, so nothing blinks.</summary>
    public static BitmapSource? Now(string url, int pixels, Hub? of = null) => Kept.TryGetValue($"{pixels}|{Mine(url, of)}", out var w) && w.TryGetTarget(out var b) ? b : null;

    public static async Task<BitmapSource?> Get(string url, int pixels = 0, Hub? of = null)
    {
        if (Now(url, pixels, of) is { } b) return b;
        // Whose it is is settled as it is asked for: another account may be in use when it comes.
        var key = $"{pixels}|{Mine(url, of)}";
        var data = await Bytes(url, of);
        if (data is null) return null;
        var made = await Task.Run(() => Decode(data, pixels));
        if (made is not null) Kept[key] = new(made);
        return made;
    }

    /// <summary>The file itself: from this PC when it was read before.</summary>
    public static Task<byte[]?> Bytes(string url, Hub? of = null)
    {
        var key = Mine(url, of);
        var by = of ?? _hub;
        if (Failed.TryGetValue(key, out var at) && DateTime.UtcNow - at < TimeSpan.FromSeconds(30)) return Task.FromResult<byte[]?>(null);
        return Reading.GetOrAdd(key, k => Task.Run(async () =>
        {
            var u = url;
            try
            {
                if (by is not { } hub) return null;
                if (File.Exists(u)) return await File.ReadAllBytesAsync(u);
                var whose = hub.Session.Current;
                var file = Path.Combine(hub.Places.Cache, "p-" + Places.Hash(key)[..32]);
                if (Places.Read(file) is { Length: > 0 } kept) { try { File.SetLastWriteTimeUtc(file, DateTime.UtcNow); } catch (IOException) { } return kept; }
                await Few.WaitAsync();
                try { var b = await hub.Api.Bytes(u); if (b.Length > 0 && (whose is null ? hub.Session.Current is null : whose.Is(hub.Session.Current))) Places.Write(file, b); FileShut.Heard(url, null); return b; } finally { Few.Release(); }
            }
            // (The account it was asked for may have been signed out since: nothing answers for it any more.)
            catch (Exception e) when (e is ApiError or ObjectDisposedException or IOException or HttpRequestException or OperationCanceledException or UnauthorizedAccessException or UriFormatException) { Failed[key] = DateTime.UtcNow; if (e is ApiError a) FileShut.Heard(url, a); return null; }
            finally { Reading.TryRemove(key, out _); }
        }));
    }

    /// <summary>Asked for again at once, whatever came of it before.</summary>
    public static void Again(string url) => Failed.TryRemove(Mine(url), out _);

    public static BitmapSource? Decode(byte[] data, int pixels = 0)
    {
        try
        {
            using var s = new MemoryStream(data);
            var turned = 0;
            var frame = BitmapDecoder.Create(s, BitmapCreateOptions.DelayCreation | BitmapCreateOptions.IgnoreColorProfile, BitmapCacheOption.None).Frames[0];
            try { turned = (frame.Metadata as BitmapMetadata)?.GetQuery("System.Photo.Orientation") is ushort o ? o : 0; } catch (Exception) { /* most kinds have none */ }
            var b = new BitmapImage();
            s.Position = 0;
            b.BeginInit();
            b.CacheOption = BitmapCacheOption.OnLoad;
            b.CreateOptions = BitmapCreateOptions.IgnoreColorProfile;
            b.StreamSource = s;
            if (pixels > 0 && Math.Max(frame.PixelWidth, frame.PixelHeight) > pixels) { if (frame.PixelWidth >= frame.PixelHeight) b.DecodePixelWidth = pixels; else b.DecodePixelHeight = pixels; }
            b.EndInit();
            BitmapSource r = turned switch { 3 => new TransformedBitmap(b, new RotateTransform(180)), 6 => new TransformedBitmap(b, new RotateTransform(90)), 8 => new TransformedBitmap(b, new RotateTransform(270)), _ => b };
            r.Freeze();
            return r;
        }
        catch (Exception e) when (e is NotSupportedException or FileFormatException or IOException or ArgumentException or InvalidOperationException or OverflowException or System.Runtime.InteropServices.COMException) { return null; }
    }

    /// <summary>What was kept and not looked at for a month goes.</summary>
    public static void Tidy(Accounts all)
    {
        // (Those from before each account had a folder of its own, too.)
        var at = all.All.Select(h => h.Places).Append(all.Places).ToList();
        _ = Task.Run(() =>
        {
            foreach (var p in at)
            {
                // Files from open documents, made for another program or on their way to where they were saved.
                try { foreach (var d in new DirectoryInfo(p.Files).EnumerateDirectories("opened-*")) if (d.LastWriteTimeUtc < DateTime.UtcNow.AddDays(-7)) d.Delete(true); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
                try { foreach (var f in new DirectoryInfo(p.Cache).EnumerateFiles("p-*")) if (f.LastWriteTimeUtc < DateTime.UtcNow.AddDays(-30)) f.Delete(); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
            }
        });
    }
}

/// <summary>A picture that fills its squircle. While it is not there: a quiet ground. A GIF moves.</summary>
public sealed class Picture : FrameworkElement
{
    private readonly string _url;
    private readonly bool _fit;
    private readonly double _radius;
    private readonly int _pixels;
    private readonly bool _moves;
    private ImageSource? _image;
    private GifPlayer? _gif;
    private bool _asked;
    public bool Missing { get; private set; }
    public event Action? Settled;

    public Picture(string url, double radius = 11, bool fit = false, int pixels = 720, bool moves = false)
    {
        (_url, _radius, _fit, _pixels, _moves) = (url, radius, fit, pixels, moves);
        _image = Pictures.Now(url, pixels);
        RenderOptions.SetBitmapScalingMode(this, BitmapScalingMode.HighQuality);
        Loaded += (_, _) => Ask();
        Unloaded += (_, _) => _gif?.Stop();
        IsVisibleChanged += (_, _) => { if (IsVisible) _gif?.Start(); else _gif?.Stop(); };
    }

    public ImageSource? Source => _image;
    public void Again() { Pictures.Again(_url); _asked = Missing = false; Ask(); }

    private async void Ask()
    {
        if (_asked) { _gif?.Start(); return; }
        _asked = true;
        if (_moves && await Pictures.Bytes(_url) is { } b && await Task.Run(() => GifPlayer.Read(b)) is { } g)
        {
            _gif = g;
            g.Frame += f => { _image = f; InvalidateVisual(); };
            if (IsVisible) g.Start();
            Settled?.Invoke();
            return;
        }
        _image ??= await Pictures.Get(_url, _pixels);
        Missing = _image is null;
        InvalidateMeasure();
        InvalidateVisual();
        Settled?.Invoke();
    }

    protected override Size MeasureOverride(Size s)
    {
        double w = double.IsInfinity(s.Width) ? _image?.Width ?? 200 : s.Width, h = double.IsInfinity(s.Height) ? _image is { } i ? w * i.Height / Math.Max(1, i.Width) : w : s.Height;
        return new(w, h);
    }

    protected override void OnRender(DrawingContext d)
    {
        var all = new Rect(0, 0, ActualWidth, ActualHeight);
        if (ActualWidth <= 0 || ActualHeight <= 0) return;
        if (_image is not { } i) { d.DrawRoundedRectangle(Skin.Muted, null, all, _radius, _radius); return; }
        d.PushClip(new RectangleGeometry(all, _radius, _radius));
        var k = _fit ? Math.Min(ActualWidth / i.Width, ActualHeight / i.Height) : Math.Max(ActualWidth / i.Width, ActualHeight / i.Height);
        d.DrawImage(i, new Rect((ActualWidth - i.Width * k) / 2, (ActualHeight - i.Height * k) / 2, i.Width * k, i.Height * k));
        d.Pop();
    }
}

/// <summary>The frames of a GIF, put together as each says and shown in their time.</summary>
public sealed class GifPlayer
{
    private readonly List<(BitmapSource Image, int Ms)> _frames;
    private readonly DispatcherTimer _timer = new(DispatcherPriority.Render);
    private int _at;
    public event Action<BitmapSource>? Frame;

    private GifPlayer(List<(BitmapSource, int)> f) { _frames = f; _timer.Tick += (_, _) => { _at = (_at + 1) % _frames.Count; Show(); }; }

    public void Start() { if (!_timer.IsEnabled) { Show(); if (_frames.Count > 1 && SystemParameters.ClientAreaAnimation) _timer.Start(); } }
    public void Stop() => _timer.Stop();
    private void Show() { _timer.Interval = TimeSpan.FromMilliseconds(_frames[_at].Ms); Frame?.Invoke(_frames[_at].Image); }

    public static GifPlayer? Read(byte[] data)
    {
        if (data.Length < 6 || data[0] != 'G' || data[1] != 'I' || data[2] != 'F') return null;
        try
        {
            var dec = new GifBitmapDecoder(new MemoryStream(data), BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad);
            T Q<T>(BitmapFrame f, string q, T or) { try { return (f.Metadata as BitmapMetadata)?.GetQuery(q) is T v ? v : or; } catch (Exception) { return or; } }
            int w = 0, h = 0;
            try { w = Convert.ToInt32(dec.Metadata?.GetQuery("/logscrdesc/Width")); h = Convert.ToInt32(dec.Metadata?.GetQuery("/logscrdesc/Height")); } catch (Exception) { /* its first frame says */ }
            if (w <= 0 || h <= 0) (w, h) = (dec.Frames[0].PixelWidth, dec.Frames[0].PixelHeight);
            // A long, large one is shown by its first frame: it would fill the memory.
            if ((long)w * h * 4 * dec.Frames.Count > 220_000_000) return null;
            var frames = new List<(BitmapSource, int)>();
            var canvas = new byte[w * h * 4];
            foreach (var f in dec.Frames)
            {
                int left = Q<ushort>(f, "/imgdesc/Left", 0), top = Q<ushort>(f, "/imgdesc/Top", 0), delay = Q<ushort>(f, "/grctlext/Delay", 10), dispose = Q<byte>(f, "/grctlext/Disposal", 0);
                var before = dispose == 3 ? (byte[])canvas.Clone() : null;
                var b = new FormatConvertedBitmap(f, PixelFormats.Bgra32, null, 0);
                int fw = b.PixelWidth, fh = b.PixelHeight;
                var px = new byte[fw * fh * 4];
                b.CopyPixels(px, fw * 4, 0);
                for (var y = 0; y < fh && y + top < h; y++)
                    for (var x = 0; x < fw && x + left < w; x++)
                        if (px[(y * fw + x) * 4 + 3] > 0) Array.Copy(px, (y * fw + x) * 4, canvas, ((y + top) * w + x + left) * 4, 4);
                var one = BitmapSource.Create(w, h, 96, 96, PixelFormats.Bgra32, null, canvas, w * 4);
                one.Freeze();
                frames.Add((one, Math.Max(20, delay < 2 ? 100 : delay * 10)));
                if (before is not null) canvas = before;
                else if (dispose == 2) for (var y = top; y < Math.Min(h, top + fh); y++) Array.Clear(canvas, (y * w + left) * 4, Math.Min(fw, w - left) * 4);
            }
            return frames.Count == 0 ? null : Application.Current.Dispatcher.Invoke(() => new GifPlayer(frames));
        }
        catch (Exception e) when (e is NotSupportedException or FileFormatException or IOException or ArgumentException or InvalidOperationException or OverflowException) { return null; }
    }
}
