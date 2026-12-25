using System.Globalization;
using System.Windows.Documents;
using System.Windows.Media.Imaging;
using Vortice.DCommon;
using Vortice.Direct2D1;
using Vortice.DirectWrite;
using Vortice.Mathematics;
using Vortice.WIC;

namespace Beetle.App.Ui;

/// <summary>Emoji in colour. WPF draws them in black and white, so each is drawn once by Direct2D and kept as a picture.</summary>
public static class Emoji
{
    private static readonly Dictionary<(string, int), BitmapSource?> Kept = [];
    private static readonly object Lock = new();
    private static bool _broken;

    public static bool Is(string element)
    {
        if (element.Length == 0) return false;
        var first = char.ConvertToUtf32(element, 0) is var c && char.IsHighSurrogate(element[0]) && element.Length > 1 ? c : element[0];
        if (element.Contains('\uFE0E')) return false;
        if (element.Contains('\uFE0F') || element.Contains('\u20E3')) return true;
        if (first is >= 0x1F000 and <= 0x1FAFF) return true;
        // Those drawn in colour without being asked.
        return first is 0x231A or 0x231B or 0x23E9 or 0x23EA or 0x23EB or 0x23EC or 0x23F0 or 0x23F3 or 0x25FD or 0x25FE or 0x2614 or 0x2615 or (>= 0x2648 and <= 0x2653) or 0x267F or 0x2693 or 0x26A1 or 0x26AA or 0x26AB
            or 0x26BD or 0x26BE or 0x26C4 or 0x26C5 or 0x26CE or 0x26D4 or 0x26EA or 0x26F2 or 0x26F3 or 0x26F5 or 0x26FA or 0x26FD or 0x2705 or 0x270A or 0x270B or 0x2728 or 0x274C or 0x274E or 0x2753 or 0x2754 or 0x2755 or 0x2757
            or 0x2795 or 0x2796 or 0x2797 or 0x27B0 or 0x27BF or 0x2B1B or 0x2B1C or 0x2B50 or 0x2B55 or 0x2764;
    }

    /// <summary>The text in parts: runs of plain words, and emoji one by one.</summary>
    public static IEnumerable<(string Text, bool Emoji)> Split(string text)
    {
        var plain = new System.Text.StringBuilder();
        var each = StringInfo.GetTextElementEnumerator(text);
        while (each.MoveNext())
        {
            var e = each.GetTextElement();
            if (e.Length == 1 && e[0] < 0x2000 || !Is(e)) { plain.Append(e); continue; }
            if (plain.Length > 0) { yield return (plain.ToString(), false); plain.Clear(); }
            yield return (e, true);
        }
        if (plain.Length > 0) yield return (plain.ToString(), false);
    }

    /// <summary>One to three emoji and nothing else: shown big.</summary>
    public static bool Only(string text)
    {
        var t = text.Trim();
        if (t.Length is 0 or > 60) return false;
        var parts = Split(t).Where(p => p.Emoji || !string.IsNullOrWhiteSpace(p.Text)).ToList();
        return parts.Count is > 0 and <= 3 && parts.All(p => p.Emoji);
    }

    public static BitmapSource? Get(string e, int px)
    {
        lock (Lock)
        {
            if (Kept.TryGetValue((e, px), out var b)) return b;
            if (_broken) return null;
            try { b = Draw(e, px); } catch (Exception x) when (x is SharpGen.Runtime.SharpGenException or DllNotFoundException or EntryPointNotFoundException or InvalidOperationException) { _broken = true; }
            return Kept[(e, px)] = b;
        }
    }

    private static ID2D1Factory? _d2d;
    private static IDWriteFactory? _dw;
    private static IWICImagingFactory? _wic;

    private static unsafe BitmapSource Draw(string e, int px)
    {
        _d2d ??= D2D1.D2D1CreateFactory<ID2D1Factory>();
        _dw ??= DWrite.DWriteCreateFactory<IDWriteFactory>();
        _wic ??= new IWICImagingFactory();
        using var bmp = _wic.CreateBitmap((uint)px, (uint)px, Vortice.WIC.PixelFormat.Format32bppPBGRA, BitmapCreateCacheOption.CacheOnLoad);
        using var rt = _d2d.CreateWicBitmapRenderTarget(bmp, new RenderTargetProperties(new Vortice.DCommon.PixelFormat(Vortice.DXGI.Format.B8G8R8A8_UNorm, Vortice.DCommon.AlphaMode.Premultiplied)));
        using var format = _dw.CreateTextFormat("Segoe UI Emoji", null, Vortice.DirectWrite.FontWeight.Normal, Vortice.DirectWrite.FontStyle.Normal, Vortice.DirectWrite.FontStretch.Normal, px * 0.74f, "en-us");
        format.TextAlignment = Vortice.DirectWrite.TextAlignment.Center;
        format.ParagraphAlignment = ParagraphAlignment.Center;
        format.WordWrapping = WordWrapping.NoWrap;
        using var ink = rt.CreateSolidColorBrush(new Color4(0.1f, 0.1f, 0.1f, 1f));
        rt.BeginDraw();
        rt.Clear(new Color4(0f, 0f, 0f, 0f));
        rt.DrawText(e, format, new Vortice.Mathematics.Rect(0, 0, px, px), ink, DrawTextOptions.EnableColorFont);
        rt.EndDraw();
        var data = new byte[px * px * 4];
        fixed (byte* p = data) bmp.CopyPixels(new Vortice.Mathematics.RectI(0, 0, px, px), (uint)(px * 4), (uint)data.Length, (nint)p);
        var made = BitmapSource.Create(px, px, 96, 96, PixelFormats.Pbgra32, null, data, px * 4);
        made.Freeze();
        return made;
    }

    /// <summary>One emoji on its own, of a size.</summary>
    public static FrameworkElement Show(string e, double size, string? image = null)
    {
        if (image is not null) return new Picture(image, 4, true, 96) { Width = size, Height = size };
        return Get(e, (int)Math.Ceiling(size * 2)) is { } b
            ? new Image { Source = b, Width = size, Height = size }.With(i => RenderOptions.SetBitmapScalingMode(i, BitmapScalingMode.HighQuality))
            : new TextBlock { Text = e, FontSize = size * 0.78, FontFamily = new("Segoe UI Emoji"), VerticalAlignment = VerticalAlignment.Center };
    }

    public static Inline In(string e, double fontSize, string? image = null) => new InlineUIContainer(Show(e, Math.Round(fontSize * 1.28), image).Pad(0.5, -2)) { BaselineAlignment = BaselineAlignment.Center };

    /// <summary>Words with their emoji in colour, on one line.</summary>
    public static TextBlock Line(string text, double size, Brush? ink = null, System.Windows.FontWeight? weight = null)
    {
        var t = Text("", size, ink, weight, false);
        Into(t.Inlines, text, size);
        return t;
    }

    public static void Into(InlineCollection to, string text, double size)
    {
        foreach (var (s, emoji) in Split(text)) to.Add(emoji ? In(s, size) : new Run(s));
    }
}
