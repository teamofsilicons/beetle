namespace Beetle.App.Views;

/// <summary>A page beside the chats: its name on top, and what it holds in the middle.</summary>
public abstract class Page_ : Grid, IDisposable
{
    protected readonly Border Body = new();
    protected readonly Flex Head = Row(8);
    private readonly TextBlock _title;
    private readonly List<Action> _after = [];

    protected Page_(string title, double wide = 640, Action? back = null)
    {
        Background = Skin.Canvas;
        _title = Heading(title);
        Head.Margin = new(0, 20, 0, 14);
        if (back is not null) Head.Children.Add(IconBtn("caret-left", "Back", back, 34));
        Head.Children.Add(_title.Grow());
        Children.Add(Scroll(Col(0, Head, Body).AtMost(wide).Pad(28, 0, 28, 44)));
    }

    /// <summary>In Settings its name and the way back stand above it already.</summary>
    public Page_ InSettings()
    {
        foreach (var b in Head.Children.OfType<Press>().Where(b => b.ToolTip as string == "Back")) b.Show(false);
        if (Head.Children.OfType<Press>().All(b => b.Visibility != Visibility.Visible)) Head.Show(false);
        else { _title.Visibility = Visibility.Hidden; Head.Margin = new(0, 0, 0, 2); }
        return this;
    }

    protected string Named { set => _title.Text = value; }
    /// <summary>Listens while the page is open.</summary>
    protected void While(Action begin, Action end) { begin(); _after.Add(end); }
    /// <summary>The same to something of the account in use: it is let go of there, whichever is in use by then.</summary>
    protected void While<T>(T to, Action<T> begin, Action<T> end) => While(() => begin(to), () => end(to));
    public virtual void Dispose() { foreach (var a in _after) a(); _after.Clear(); }

    protected static FrameworkElement Note(string words, bool bad = false) => Round(Text(words, 14, bad ? Skin.Bad : Skin.Warn), bad ? Skin.BadSoft : Skin.WarnSoft, 12, new(13, 10, 13, 10)).Pad(0, 0, 0, 12);

    /// <summary>More of a page, closed until it is asked for.</summary>
    protected static FrameworkElement More(string words, Func<FrameworkElement> make, bool open = false, Action<bool>? told = null)
    {
        var box = new Border();
        var caret = Icon("caret-right", 13, Skin.Soft);
        Press b = null!;
        void Set(bool on) { open = on; caret.Text = Skin.Glyph(on ? "caret-down" : "caret-right"); box.Child = on ? make() : null; told?.Invoke(on); }
        b = Tap(Row(7, caret, Text(words, 14, Skin.Second, FontWeights.Medium)).Left().Pad(6, 7), () => Set(!open), 9).Called(words).Left();
        Set(open);
        return Col(4, b, box).Pad(0, 16, 0, 0);
    }
}

public static class Photos
{
    /// <summary>A picture chosen for a silicon or a group: made square and small enough. Null when none was taken.</summary>
    public static (byte[] Data, string Mime)? Choose()
    {
        var d = new Microsoft.Win32.OpenFileDialog { Title = "Choose a photo", Filter = "Pictures|*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp;*.heic" };
        if (d.ShowDialog(Here.Shell) != true) return null;
        return Made(d.FileName);
    }

    /// <summary>The same for an organization's picture, which has its name on it more often than a face: where it isn't square they choose the part that shows.</summary>
    public static async Task<(byte[] Data, string Mime)?> ChooseSquare()
    {
        var d = new Microsoft.Win32.OpenFileDialog { Title = "Choose a photo", Filter = "Pictures|*.png;*.jpg;*.jpeg;*.webp" };
        if (d.ShowDialog(Here.Shell) != true) return null;
        if (Read(d.FileName) is not { } image) return null;
        if (!SquareCut.Needed(image.PixelWidth, image.PixelHeight)) return Cut(image, Middle(image));
        return await SquareSheet.Ask(image) is { } part ? Cut(image, part) : null;
    }

    /// <summary>The same of a file that is there already: one that was dropped.</summary>
    public static (byte[] Data, string Mime)? Made(string file) => Read(file) is { } image ? Cut(image, Middle(image)) : null;

    private static System.Windows.Media.Imaging.BitmapSource? Read(string file)
    {
        var image = Pictures.Decode(File.ReadAllBytes(file));
        if (image is null) Say.Line("That file isn’t a picture Beetle can show.");
        return image;
    }
    private static Int32Rect Middle(System.Windows.Media.Imaging.BitmapSource i) { var side = Math.Min(i.PixelWidth, i.PixelHeight); return new((i.PixelWidth - side) / 2, (i.PixelHeight - side) / 2, side, side); }

    private static (byte[] Data, string Mime) Cut(System.Windows.Media.Imaging.BitmapSource image, Int32Rect part)
    {
        var cut = new System.Windows.Media.Imaging.CroppedBitmap(image, part);
        var by = Math.Min(1, 640.0 / part.Width);
        var small = new System.Windows.Media.Imaging.TransformedBitmap(cut, new ScaleTransform(by, by));
        var jpg = new System.Windows.Media.Imaging.JpegBitmapEncoder { QualityLevel = 88 };
        // Under a clear picture goes white, not black.
        var v = new DrawingVisual();
        using (var c = v.RenderOpen()) { var r = new Rect(0, 0, small.PixelWidth, small.PixelHeight); c.DrawRectangle(Brushes.White, null, r); c.DrawImage(small, r); }
        var flat = new System.Windows.Media.Imaging.RenderTargetBitmap(small.PixelWidth, small.PixelHeight, 96, 96, PixelFormats.Pbgra32);
        flat.Render(v);
        jpg.Frames.Add(System.Windows.Media.Imaging.BitmapFrame.Create(flat));
        using var m = new MemoryStream();
        jpg.Save(m);
        return (m.ToArray(), "image/jpeg");
    }
}
