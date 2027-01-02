using System.Reflection;

namespace Beetle.App.Ui;

/// <summary>Silicon UI on Windows: near-white, small squircles, flat colour, little text.</summary>
public static class Skin
{
    public static readonly SolidColorBrush Canvas = B(0xF8F8F8), White = B(0xFFFFFF), Muted = B(0xF1F1F1), Pressed = B(0xE3E3E3), Over = B(0x1B1B1B, 0.05), Ink = B(0x1B1B1B), Second = B(0x505050), Soft = B(0x6B6B6B), Faint = B(0xA4A4A4),
        Line = B(0xE9E9E9), Edge = B(0xE5E7EB), LineStrong = B(0xD4D4D4), Accent = B(0x3460F0), AccentStrong = B(0x2449C9), AccentSoft = B(0xEEF2FE), AccentLine = B(0x3460F0, 0.45), Primary = B(0x181818), PrimaryDown = B(0x0D0D0D),
        Good = B(0x1F8A55), GoodSoft = B(0xE9F6EF), Warn = B(0x9C6300), WarnSoft = B(0xFDF4E3), Bad = B(0xC4321F), BadSoft = B(0xFDEEEC), Other = B(0xF0F0F2), Clear = B(0xFFFFFF, 0), Dim = B(0x000000, 0.28);

    public static readonly FontFamily Font = new(new Uri("pack://application:,,,/Beetle;component/"), "./Fonts/#Allo, Segoe UI Variable Text, Segoe UI, Segoe UI Emoji");
    public static readonly FontFamily Mono = new("Cascadia Mono, Consolas, Courier New");
    public static readonly FontFamily Icons = new(new Uri("pack://application:,,,/Beetle;component/"), "./Fonts/#Phosphor");
    public static readonly FontFamily IconsFill = new(new Uri("pack://application:,,,/Beetle;component/"), "./Fonts/#Phosphor-Fill");

    private static readonly Dictionary<int, SolidColorBrush> Brushes_ = [];

    public static SolidColorBrush B(int rgb, double a = 1)
    {
        var b = new SolidColorBrush(Color.FromArgb((byte)Math.Round(a * 255), (byte)(rgb >> 16), (byte)(rgb >> 8), (byte)rgb));
        b.Freeze();
        return b;
    }

    /// <summary>A flat colour by its number, kept.</summary>
    public static SolidColorBrush Of(int rgb) { lock (Brushes_) return Brushes_.TryGetValue(rgb, out var b) ? b : Brushes_[rgb] = B(rgb); }
    public static int Mix(int a, int b, double t)
    {
        int C(int s) => (int)Math.Round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * t);
        return C(16) << 16 | C(8) << 8 | C(0);
    }

    /// <summary>The bubble of a silicon: a breath of its own colour.</summary>
    public static int Bubble(Who silicon) { var c = Creature.For(silicon.Creature).Wash; return Mix(0xFFFFFF, c.R << 16 | c.G << 8 | c.B, 0.62); }

    private static readonly Lazy<Dictionary<string, string>> Glyphs = new(() =>
    {
        using var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("phosphor_names.txt")!;
        using var r = new StreamReader(s);
        var all = new Dictionary<string, string>();
        while (r.ReadLine() is { } l) if (l.Split(' ') is [var name, var hex]) all[name] = char.ConvertFromUtf32(Convert.ToInt32(hex, 16));
        return all;
    });

    public static bool HasIcon(string? name) => name is not null && Glyphs.Value.ContainsKey(name);
    public static string Glyph(string? name) => Glyphs.Value.GetValueOrDefault(name ?? "") ?? Glyphs.Value["question"];
}
