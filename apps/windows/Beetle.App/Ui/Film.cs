using System.Windows.Media.Imaging;

namespace Beetle.App.Ui;

/// <summary>
/// Draws the newest picture of a camera while it is on screen. When the window is busy, pictures in between are left out,
/// never queued. It fills its place; only an upright picture in a wide place is shown whole.
/// </summary>
public sealed class Film : Border
{
    private readonly Image _image = new() { HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center, RenderTransformOrigin = new(0.5, 0.5) };
    private readonly Action _draw;
    private VideoFeed? _feed, _heard;
    private WriteableBitmap? _bitmap;
    private int _asked, _turn;
    private bool _mirrored, _whole;

    public Film() { _draw = Draw; Child = _image; ClipToBounds = true; IsVisibleChanged += (_, _) => Attach(); SizeChanged += (_, _) => { Fit(); if (CornerRadius.TopLeft > 0) Clip = new RectangleGeometry(new(0, 0, ActualWidth, ActualHeight), CornerRadius.TopLeft, CornerRadius.TopLeft); }; }

    public VideoFeed? Feed { get => _feed; set { if (_feed == value) return; _feed = value; Attach(); } }
    /// <summary>As in a mirror, for one's own camera.</summary>
    public bool Mirrored { get => _mirrored; set { if (_mirrored == value) return; _mirrored = value; _image.RenderTransform = value ? new ScaleTransform(-1, 1) : Transform.Identity; } }
    /// <summary>Nothing of it is cut off: a screen.</summary>
    public bool Whole { get => _whole; set { if (_whole == value) return; _whole = value; Fit(); } }
    /// <summary>There is a picture in it now.</summary>
    public bool Has => _bitmap is not null;
    /// <summary>Wide by high, as it stands; 0 while there is none.</summary>
    public double Shape => _bitmap is not { } b ? 0 : _turn is 90 or 270 ? (double)b.PixelHeight / b.PixelWidth : (double)b.PixelWidth / b.PixelHeight;
    public event Action? Shaped;

    // One that is not seen draws nothing.
    private void Attach()
    {
        var feed = IsVisible ? _feed : null;
        if (feed != _heard)
        {
            if (_heard is not null) _heard.Came -= Came;
            _heard = feed;
            if (feed is not null) feed.Came += Came;
        }
        Draw();
    }

    private void Came() { if (Interlocked.Exchange(ref _asked, 1) == 0) Dispatcher.BeginInvoke(DispatcherPriority.Render, _draw); }

    private void Draw()
    {
        Interlocked.Exchange(ref _asked, 0);                // before reading: one that comes from here on asks again
        if (_heard?.Read(Copy) == true || _bitmap is null) return;
        _image.Source = _bitmap = null;
        Shaped?.Invoke();
    }

    private void Copy(byte[] bgra, int w, int h, int turn)
    {
        var anew = _bitmap is null || _bitmap.PixelWidth != w || _bitmap.PixelHeight != h || _turn != turn;
        if (_bitmap is null || _bitmap.PixelWidth != w || _bitmap.PixelHeight != h) _image.Source = _bitmap = new WriteableBitmap(w, h, 96, 96, PixelFormats.Bgr32, null);
        _bitmap.WritePixels(new Int32Rect(0, 0, w, h), bgra, w * 4, 0);
        if (!anew) return;
        if (_turn != turn) { _turn = turn; _image.LayoutTransform = turn == 0 ? Transform.Identity : new RotateTransform(turn); }
        Fit();
        Shaped?.Invoke();
    }

    private void Fit() => _image.Stretch = _whole || Shape is > 0 and < 1 && ActualWidth >= ActualHeight ? Stretch.Uniform : Stretch.UniformToFill;
}
