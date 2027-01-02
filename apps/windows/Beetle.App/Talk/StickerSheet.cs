using System.Windows.Media.Imaging;

namespace Beetle.App.Talk;

/// <summary>Making a sticker from a picture, and a pack's page (web/stickers.js).</summary>
public static class StickerSheet
{
    private static readonly string[] Usual = ["😀", "😂", "😍", "👍", "❤️", "🎉", "😢", "😡", "🔥", "🙏", "👋", "😴"];

    /// <param name="into">The pack it is for; without one it is asked.</param>
    public static void New(StickerPack? into, Action<StickerPack> made) => Here.Do(async () =>
    {
        var mine = into is null ? (await Here.Repo.Stickers()).Where(p => p.Mine).ToList() : [];
        ISheet sheet = null!;
        FrameworkElement tools = null!;
        var stage = new StickerStage();
        var (emoji, once) = ("", Guid.NewGuid().ToString());

        var why = Tiny("");
        var clear = Toggle(false, on => stage.Clear = on, "Take out the background");
        tools = Col(12,
            Row(4, IconBtn("minus", "Smaller", () => stage.ZoomBy(1 / 1.2), 30, Skin.Second), IconBtn("plus", "Larger", () => stage.ZoomBy(1.2), 30, Skin.Second), new Border().Grow(), Btn("Another picture", Kind.Quiet, null, Choose)),
            Row(10, Col(1, Text("Take out the background", 14, null, FontWeights.Medium), why).Grow(), clear)).Show(false);
        void Choose()
        {
            var d = new Microsoft.Win32.OpenFileDialog { Title = "Choose a picture", Filter = "Pictures|*.png;*.jpg;*.jpeg;*.gif;*.webp;*.heic;*.bmp" };
            if (d.ShowDialog(Here.Shell) == true) Take(() => File.ReadAllBytes(d.FileName));
        }
        void Take(Func<byte[]> read) => Here.Do(async () =>
        {
            var got = await Task.Run(() => Pictures.Decode(read(), 1024) is { } b ? StickerStage.Cut(b) : ((BitmapSource, BitmapSource?)?)null);
            if (got is not { } x) { Say.Line("That picture can’t be read. Try a PNG or a JPEG."); return; }
            once = Guid.NewGuid().ToString();
            stage.Take(x.Item1, x.Item2);
            clear.IsEnabled = x.Item2 is not null;
            clear.IsChecked = x.Item2 is not null;
            why.Text = x.Item2 is null ? "Only a plain background can be taken out here." : "";
            why.Show(x.Item2 is null);
            tools.Show(true);
            stage.Focus();
        });
        stage.Ask = Choose;
        stage.Drop += (_, e) => { if (e.Data.GetData(DataFormats.FileDrop) is string[] { Length: > 0 } f) { e.Handled = true; Take(() => File.ReadAllBytes(f[0])); } };

        var stands = new Border { MinWidth = 30, VerticalAlignment = VerticalAlignment.Center };
        var found = Row(2);
        void Offer(IEnumerable<string> all)
        {
            found.Children.Clear();
            foreach (var e in all)
            {
                Press b = null!;
                b = Tap(Emoji.Show(e, 24), () =>
                {
                    emoji = emoji == e ? "" : e;
                    stands.Child = emoji.Length == 0 ? null : Emoji.Show(emoji, 24);
                    foreach (var x in found.Children.OfType<Press>()) x.Background = x == b && emoji.Length > 0 ? Skin.Muted : Skin.Clear;
                }, 8, new(5)).Called(e);
                b.Background = e == emoji ? Skin.Muted : Skin.Clear;
                found.Children.Add(b);
            }
        }
        Offer(Usual);
        var words = new Box { Hint = "Happy, tired, yes…" }.Changes(q => Offer(q.IsBlank() ? Usual : Emojis.Find(q.Trim()).Take(24).Select(x => x.Emoji)));
        var along = new ScrollViewer { Content = found, HorizontalScrollBarVisibility = ScrollBarVisibility.Hidden, VerticalScrollBarVisibility = ScrollBarVisibility.Disabled, Focusable = false, MinHeight = 36 };
        along.PreviewMouseWheel += (_, e) => { along.ScrollToHorizontalOffset(along.HorizontalOffset - e.Delta); e.Handled = true; };

        var pack = into?.Id ?? mine.FirstOrDefault()?.Id ?? "";
        var name = new Box { Hint = "Name of the pack", MaxLength = 64 }.Show(pack.Length == 0);
        var which = into is not null ? null : Col(8, Text("Pack", 14, null, FontWeights.Medium),
            mine.Count == 0 ? null : Choice([.. mine.Select(p => (p.Id, p.Name)), ("", "A new pack")], pack, v => { pack = v; name.Show(v.Length == 0); if (v.Length == 0) name.Focus(); }).Left(), name);

        Press add = null!;
        add = Btn("Add sticker", Kind.Primary, null, () => Here.Do(async () =>
        {
            if (stage.Png() is not { } png) { Say.Line("Choose a picture first."); return; }
            if (pack.Length == 0 && name.Text.IsBlank()) { Say.Line("Give the pack a name."); name.Focus(); return; }
            add.IsEnabled = false;
            try { var p = await StickerPacks.Make(Here.Api, png, emoji, once, pack.OrNull(), name.Text); sheet.Close(); made(p); }
            finally { add.IsEnabled = true; }
        })).Id("sticker-add");
        sheet = Here.Shell.Sheet(into is null ? "New sticker" : $"New sticker in {into.Name}", Col(16, stage.Middle(), tools,
            Col(8, Text("What it stands for", 14, null, FontWeights.Medium), Row(8, words.Grow(), stands), along), which,
            Row(8, Btn("Cancel", Kind.Second, null, () => sheet.Close()), add).Right()), 420);
    });

    /// <summary>A pack's stickers, who made it, and what may be done with it.</summary>
    public static void Pack(string id, Action? changed = null)
    {
        var body = new Border { Child = new Dots { HorizontalAlignment = HorizontalAlignment.Center, Height = 60 } };
        ISheet sheet = null!;
        void Do(Func<Task<StickerPack?>> what) => Here.Do(async () => { if (await what() is { } p) Show(p); changed?.Invoke(); });
        void Show(StickerPack p)
        {
            var several = p.Stickers.Count > 1;
            var w = new Wrap { Gap = 8 };
            if (p.Mine) w.Children.Add(Tap(Col(4, Icon("plus", 20, Skin.Second), Tiny("Add").Middle()).At(v: VerticalAlignment.Center), () => New(p, made => { Show(made); changed?.Invoke(); }), 12).With(b => { (b.Width, b.Height, b.BorderBrush, b.BorderThickness) = (82, 82, Skin.LineStrong, new(1)); }).Called("Add a sticker"));
            foreach (var s in p.Stickers)
            {
                var g = new Grid { Width = 82, Height = 82 }.Called(s.Emoji.Length > 0 ? $"Sticker {s.Emoji}" : "Sticker");
                g.Children.Add(Round(new Picture(s.Url, 8, true, 240, true), Skin.Muted, 12, new(8)));
                if (s.Emoji.Length > 0) g.Children.Add(Emoji.Show(s.Emoji, 14).Left().Bottom().Pad(5));
                // A pack keeps one sticker at least: the last goes with the pack.
                if (p.Mine && several) g.Children.Add(IconBtn("x", "Take it out", () => Do(async () => await StickerPacks.TakeOut(Here.Api, id, s.Id)), 22, Skin.White).With(b => { b.Background = b.Hover = b.Down = Skin.Ink; b.Radius = new(11); }).Right().Top().Pad(2));
                w.Children.Add(g);
            }
            async Task<StickerPack?> Rename() => await Here.Shell.AskFor("Rename the pack", "Name of the pack", p.Name, "Rename") is { } to ? await StickerPacks.Rename(Here.Api, id, to) : null;
            async Task<StickerPack?> Delete()
            {
                if (!await Here.Shell.Confirm($"Delete {p.Name}?", "Everybody who added it loses it too. Stickers already sent stay in their chats.", "Delete pack", true)) return null;
                await StickerPacks.Delete(Here.Api, id);
                sheet.Close();
                return null;
            }
            body.Child = Col(14,
                Row(8, Col(2, Text(p.Name, 16, null, FontWeights.Medium), Small($"{p.Stickers.Count} {(several ? "stickers" : "sticker")} · {(p.Mine ? "made by you" : "by " + (p.By.OrNull() ?? "Silicon DM"))}"), p.About.IsBlank() ? null : Text(p.About, 14)).Grow(), p.Mine ? IconBtn("pencil-simple", "Rename", () => Do(Rename), 30, Skin.Second).Top() : null),
                w,
                p.Mine ? Btn("Delete pack", Kind.Danger, "trash", () => Do(Delete)).Left()
                    : p.Added ? Btn("Take off my stickers", Kind.Second, null, () => Do(async () => { await StickerPacks.TakeOff(Here.Api, id); return p with { Added = false }; })).Left()
                    : Btn("Add to my stickers", Kind.Primary, "plus", () => Do(async () => await StickerPacks.Add(Here.Api, id))).Left());
        }
        sheet = Here.Shell.Sheet("Sticker pack", body, 420);
        async void Read() { try { Show(await StickerPacks.Get(Here.Api, id)); } catch (ApiError e) { body.Child = Text(e.Status == 404 ? "This pack is gone: whoever made it deleted it." : e.Saying, 14.5, Skin.Second); } }
        Read();
    }
}

/// <summary>A sticker's square: the picture is dragged about in it, and zoomed with the wheel. What is clear in it shows as squares, as in a picture editor.</summary>
public sealed class StickerStage : FrameworkElement
{
    private const double Shown = 220;
    private BitmapSource? _whole, _cut;
    private StickerFrame? _frame;
    private bool _clear;
    private (Point At, double X, double Y)? _from;
    private static readonly Brush Squares = Checks();

    /// <summary>Asked for a picture, while there is none.</summary>
    public Action? Ask { get; set; }

    public StickerStage()
    {
        (Width, Height, Focusable, AllowDrop, Cursor) = (Shown, Shown, true, true, Cursors.Hand);
        RenderOptions.SetBitmapScalingMode(this, BitmapScalingMode.HighQuality);
        this.Called("Choose a picture").Id("sticker-stage");
    }

    private BitmapSource? Now => _clear ? _cut ?? _whole : _whole;
    public bool Clear { get => _clear; set { _clear = value && _cut is not null; Settle(); } }

    /// <summary>A picture, and the same without its background where that is plain: only the part that is left.</summary>
    public static (BitmapSource, BitmapSource?) Cut(BitmapSource picture)
    {
        var b = new FormatConvertedBitmap(picture, PixelFormats.Bgra32, null, 0);
        var (w, h) = (b.PixelWidth, b.PixelHeight);
        var px = new byte[w * h * 4];
        b.CopyPixels(px, w * 4, 0);
        var whole = Of(px);
        if (!PlainBackground.Clear(px, w, h)) return (whole, null);
        var ink = PlainBackground.Ink(px, w, h);
        var cut = new CroppedBitmap(Of(px), new Int32Rect(ink.X, ink.Y, ink.W, ink.H));
        cut.Freeze();
        return (whole, cut);
        BitmapSource Of(byte[] p) { var made = BitmapSource.Create(w, h, 96, 96, PixelFormats.Bgra32, null, p, w * 4); made.Freeze(); return made; }
    }

    public void Take(BitmapSource whole, BitmapSource? cut)
    {
        (_whole, _cut, _clear, Cursor) = (whole, cut, cut is not null, Cursors.SizeAll);
        this.Called("Your sticker. Drag to move it, arrow keys too.");
        Settle();
    }

    public void ZoomBy(double by) { _frame?.ZoomTo(_frame.Zoom * by); InvalidateVisual(); }
    private void Settle() { if (Now is { } b) _frame = new(b.PixelWidth, b.PixelHeight, _clear); InvalidateVisual(); }

    /// <summary>The sticker as it is sent.</summary>
    public byte[]? Png()
    {
        if (Now is not { } b || _frame is not { } f) return null;
        var v = new DrawingVisual();
        RenderOptions.SetBitmapScalingMode(v, BitmapScalingMode.HighQuality);
        using (var d = v.RenderOpen()) d.DrawImage(b, Of(f, 1));
        var t = new RenderTargetBitmap(StickerFrame.Side, StickerFrame.Side, 96, 96, PixelFormats.Pbgra32);
        t.Render(v);
        var png = new PngBitmapEncoder();
        png.Frames.Add(BitmapFrame.Create(t));
        using var s = new MemoryStream();
        png.Save(s);
        return s.ToArray();
    }

    private static Rect Of(StickerFrame f, double k) { var r = f.Rect; return new(r.X * k, r.Y * k, r.W * k, r.H * k); }

    protected override void OnRender(DrawingContext d)
    {
        var all = new Rect(0, 0, Shown, Shown);
        if (Now is not { } b || _frame is not { } f)
        {
            d.DrawRoundedRectangle(Skin.White, new Pen(Skin.LineStrong, 1) { DashStyle = new DashStyle([5, 4], 0) }, new Rect(0.5, 0.5, Shown - 1, Shown - 1), 14, 14);
            void Line(string words, double size, Brush ink, double y, FontFamily? font = null)
            {
                var t = new FormattedText(words, System.Globalization.CultureInfo.InvariantCulture, FlowDirection.LeftToRight, new Typeface(font ?? Skin.Font, FontStyles.Normal, FontWeights.Medium, FontStretches.Normal), size, ink, VisualTreeHelper.GetDpi(this).PixelsPerDip);
                d.DrawText(t, new Point((Shown - t.Width) / 2, y));
            }
            Line(Skin.Glyph("image"), 30, Skin.Soft, 66, Skin.Icons);
            Line("Choose a picture", 14, Skin.Ink, 106);
            Line("or drop one here", 12, Skin.Soft, 128);
            return;
        }
        d.PushClip(new RectangleGeometry(all, 14, 14));
        d.DrawRectangle(Skin.White, null, all);
        d.DrawRectangle(Squares, null, all);
        d.DrawImage(b, Of(f, Shown / StickerFrame.Side));
        d.Pop();
        d.DrawRoundedRectangle(null, new Pen(IsKeyboardFocused ? Skin.Accent : Skin.Line, 1), new Rect(0.5, 0.5, Shown - 1, Shown - 1), 14, 14);
    }

    private static DrawingBrush Checks()
    {
        var two = new GeometryGroup { Children = { new RectangleGeometry(new Rect(0, 0, 10, 10)), new RectangleGeometry(new Rect(10, 10, 10, 10)) } };
        var b = new DrawingBrush(new GeometryDrawing(Skin.Muted, null, two)) { TileMode = TileMode.Tile, Viewport = new Rect(0, 0, 20, 20), ViewportUnits = BrushMappingMode.Absolute, Viewbox = new Rect(0, 0, 20, 20), ViewboxUnits = BrushMappingMode.Absolute };
        b.Freeze();
        return b;
    }

    protected override void OnMouseLeftButtonDown(MouseButtonEventArgs e)
    {
        Focus();
        e.Handled = true;
        if (_frame is not { } f) { Ask?.Invoke(); return; }
        _from = (e.GetPosition(this), f.X, f.Y);
        CaptureMouse();
    }
    protected override void OnMouseMove(MouseEventArgs e)
    {
        if (_from is not { } s || _frame is not { } f) return;
        var (p, k) = (e.GetPosition(this), StickerFrame.Side / Shown);
        f.MoveTo(s.X + (p.X - s.At.X) * k, s.Y + (p.Y - s.At.Y) * k);
        InvalidateVisual();
    }
    protected override void OnMouseLeftButtonUp(MouseButtonEventArgs e) { _from = null; ReleaseMouseCapture(); }
    protected override void OnMouseWheel(MouseWheelEventArgs e) { if (_frame is null) return; ZoomBy(Math.Exp(e.Delta / 800.0)); e.Handled = true; }
    protected override void OnGotKeyboardFocus(KeyboardFocusChangedEventArgs e) => InvalidateVisual();
    protected override void OnLostKeyboardFocus(KeyboardFocusChangedEventArgs e) => InvalidateVisual();
    protected override void OnKeyDown(KeyEventArgs e)
    {
        if (_frame is not { } f) { if (e.Key is Key.Enter or Key.Space) { e.Handled = true; Ask?.Invoke(); } return; }
        (double X, double Y)? by = e.Key switch { Key.Left => (-8, 0), Key.Right => (8, 0), Key.Up => (0, -8), Key.Down => (0, 8), _ => null };
        if (by is not { } go) return;
        e.Handled = true;
        f.MoveTo(f.X + go.X, f.Y + go.Y);
        InvalidateVisual();
    }
}
