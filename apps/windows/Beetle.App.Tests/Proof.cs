using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace Beetle.App.Tests;

public static class Proof
{
    /// <summary>What Windows did, in words, where that is worth knowing and not a matter of right or wrong.</summary>
    public static void Note(string what, string said)
    {
        if (Environment.GetEnvironmentVariable("BEETLE_PROOF") is not { Length: > 0 } to) return;
        Directory.CreateDirectory(to);
        File.AppendAllText(Path.Combine(to, "notes.txt"), $"{what}:\n{said.Trim()}\n\n");
    }

    /// <summary>For the eyes of whoever looks at the build's results.</summary>
    public static void Keep(Window w, string name)
    {
        if (Environment.GetEnvironmentVariable("BEETLE_PROOF") is not { Length: > 0 } to) return;
        var c = (FrameworkElement)w.Content;
        c.UpdateLayout();
        var under = new DrawingVisual();
        using (var d = under.RenderOpen()) d.DrawRectangle(w.Background, null, new(0, 0, c.ActualWidth, c.ActualHeight));
        var b = new RenderTargetBitmap((int)(c.ActualWidth * 1.5), (int)(c.ActualHeight * 1.5), 144, 144, PixelFormats.Pbgra32);
        b.Render(under);
        b.Render(c);
        var png = new PngBitmapEncoder { Frames = { BitmapFrame.Create(b) } };
        Directory.CreateDirectory(to);
        using var f = File.Create(Path.Combine(to, name + ".png"));
        png.Save(f);
    }
}
