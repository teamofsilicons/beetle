namespace Beetle.Core;

/// <summary>
/// A silicon's pixel creature, the same one Silicon Accounts and Beetle's web draw for its uuid
/// (web/avatar.js). Ported number for number, so a silicon looks the same everywhere.
/// </summary>
public static class Creature
{
    private const int Size = 16;
    private const double Blend = 0.12, Grain = 10, Edge = 0.55, Halo = 0.35;

    private static readonly (string Name, string[] Rows)[] Forms =
    [
        ("walker", ["#.#######..", "#########..", "#########..", "###########", "#EE#EE#####", "##########.", "#########..", ".########..", ".##.##.##..", ".##.##.##..", ".##.##.###.", ".##.##..##."]),
        ("cloud", ["..##.oooo...", ".#########..", "###########o", "#EE#EE#####o", "############", ".##########o", "..########o.", "...######...", "....###.....", ".....oo....."]),
        ("spark", ["....o#o....", "....##o....", "..#######o.", ".########o.", "o#EE#EE###o", "o#########o", "o#########o", "o########o.", ".o######o..", "...o##o....", "....##.....", "....#o.....", "....o......"]),
        ("ghost", ["...####...", ".########.", "##########", "##EE##EE##", "##########", "##########", "##########", "##########", "##.####.##", "#...##...#"]),
        ("drop", ["....##....", "....##....", "...####...", "..######..", ".########.", "##########", "##EE##EE##", "##########", "##########", ".########.", "..######.."]),
        ("sprout", ["....##.##...", ".....###....", "......#.....", "...######...", "..########..", ".##########.", ".##EE##EE##.", ".##########.", ".##########.", "..########..", "...######..."]),
        ("crystal", ["...######...", "..########..", ".##########.", "############", "###EE##EE###", ".##########.", "..########..", "...######...", "....####....", ".....##....."]),
        ("bot", ["....oo....", ".....#....", ".....#....", ".########.", ".########.", ".#EE##EE#.", ".########.", "##########", ".########.", ".########.", "..##..##..", "..##..##.."]),
    ];

    private static readonly (string Name, double Angle, double[][] Stops)[] Palettes =
    [
        ("bloom", 45, [[80, 68, 50], [330, 80, 66], [205, 75, 62]]),
        ("reef", 30, [[205, 72, 56], [82, 65, 52], [355, 80, 62], [330, 80, 74]]),
        ("ember", 30, [[195, 65, 52], [78, 62, 50], [20, 85, 58], [355, 85, 60], [330, 80, 76]]),
        ("sunset", 315, [[44, 92, 55], [26, 92, 55], [325, 75, 68], [158, 72, 50]]),
        ("aurora", 60, [[168, 70, 48], [215, 75, 62], [278, 62, 66], [322, 75, 70]]),
        ("candy", 90, [[330, 85, 74], [18, 90, 72], [52, 90, 64], [150, 58, 62]]),
        ("orange", 45, [[42, 95, 58], [25, 92, 56], [12, 85, 58]]),
        ("blue", 45, [[196, 80, 60], [214, 78, 58], [234, 68, 66]]),
        ("green", 45, [[86, 66, 50], [118, 48, 52], [150, 55, 46]]),
        ("pink", 45, [[348, 82, 72], [326, 75, 66], [304, 58, 66]]),
        ("violet", 45, [[252, 70, 72], [272, 60, 64], [292, 55, 64]]),
        ("teal", 45, [[166, 64, 48], [180, 60, 44], [196, 68, 52]]),
        ("yellow", 45, [[56, 92, 60], [46, 96, 55], [36, 96, 55]]),
        ("red", 45, [[12, 82, 60], [356, 78, 57], [342, 72, 56]]),
        ("mono", 45, [[220, 8, 62], [220, 8, 46], [220, 10, 32]]),
    ];

    public readonly record struct Rgb(byte R, byte G, byte B);
    public readonly record struct Cell(int Row, int Col, Rgb Color);
    public sealed record Look(IReadOnlyList<Cell> Cells, double Left, double Top, double Size, Rgb Wash, string Form, string Palette);

    private static double Hash(int r, int c, int s) { var x = Math.Sin(r * 12.9898 + c * 78.233 + s * 37.719) * 43758.5453; return x - Math.Floor(x); }

    // JavaScript's own rounding: halves go up, never to even.
    private static double Round(double v) => Math.Floor(v + 0.5);

    private static double[] Hsl(double h, double s, double l)
    {
        h = (h % 360 + 360) % 360; s /= 100; l /= 100;
        double K(double n) => (n + h / 30) % 12;
        var a = s * Math.Min(l, 1 - l);
        double F(double n) => l - a * Math.Max(-1, Math.Min(K(n) - 3, Math.Min(9 - K(n), 1)));
        return [F(0) * 255, F(8) * 255, F(4) * 255];
    }

    private static Rgb ToRgb(double[] v) => new((byte)Round(Math.Clamp(v[0], 0, 255)), (byte)Round(Math.Clamp(v[1], 0, 255)), (byte)Round(Math.Clamp(v[2], 0, 255)));
    private static double[] Mix(double[] a, double[] b, double t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

    private static double[] Sample(double[][] stops, double t)
    {
        var x = Math.Clamp(t, 0, 1) * (stops.Length - 1);
        var i = Math.Min((int)Math.Floor(x), stops.Length - 2);
        var f = x - i;
        double[] a = stops[i], b = stops[i + 1];
        var dh = (b[0] - a[0] + 540) % 360 - 180;
        return [a[0] + dh * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    }

    /// <summary>mulberry32 seeded from the text as the web seeds it.</summary>
    private struct Rnd
    {
        private int _s;
        public Rnd(string seed) { foreach (var rune in seed.EnumerateRunes()) _s = unchecked(_s * 31 + (rune.Value > 0xFFFF ? 0xD800 + ((rune.Value - 0x10000) >> 10) : rune.Value)); }
        public double Next()
        {
            unchecked
            {
                _s += 0x6d2b79f5;
                var t = _s;
                t = (t ^ (int)((uint)t >> 15)) * (t | 1);
                t ^= t + (t ^ (int)((uint)t >> 7)) * (t | 61);
                return (uint)(t ^ (int)((uint)t >> 14)) / 4294967296.0;
            }
        }
    }

    private static (int Form, int Palette, string Eyes, bool Mirror, int Sd) Choice(string seed)
    {
        var r = new Rnd(seed);
        var form = (int)Math.Floor(r.Next() * Forms.Length);
        var palette = (int)Math.Floor(r.Next() * Palettes.Length);
        var eyes = new[] { "right", "left", "inward" }[(int)Math.Floor(r.Next() * 3)];
        var mirror = r.Next() < 0.3;
        return (form, palette, eyes, mirror, (int)Round(r.Next() * 999) + 1);
    }

    private static string Of(string? s) => string.IsNullOrEmpty(s) ? "silicon" : s;

    /// <summary>A seed for a new silicon's creature: a random lowercase uuid, never one of the grey palette.</summary>
    public static string NewSeed()
    {
        while (true) { var s = Guid.NewGuid().ToString(); if (Palettes[Choice(s).Palette].Name != "mono") return s; }
    }

    private static readonly Dictionary<string, Look> Made = [];

    public static Look For(string? given)
    {
        var seed = Of(given);
        lock (Made) if (Made.TryGetValue(seed, out var known)) return known;
        var pick = Choice(seed);
        var (formName, rows) = Forms[pick.Form];
        var (paletteName, angle, stops) = Palettes[pick.Palette];
        var sd = pick.Sd;
        int width = rows.Max(r => r.Length), height = rows.Length;
        var mask = rows.Select(r => { var a = r.PadRight(width, '.').ToCharArray(); if (pick.Mirror) Array.Reverse(a); return a; }).ToArray();
        int r0 = (int)Math.Floor((Size - height) / 2.0), c0 = (int)Math.Floor((Size - width) / 2.0);
        char At(int r, int c) => r >= 0 && r < height && c >= 0 && c < width ? mask[r][c] : '.';
        bool Empty(int r, int c) => At(r, c) == '.';
        double rad = angle * Math.PI / 180, dx = Math.Cos(rad), dy = Math.Sin(rad);
        double Project(int r, int c) => (c + 0.5 - width / 2.0) * dx + (r + 0.5 - height / 2.0) * dy;
        double low = double.MaxValue, high = double.MinValue;
        for (var r = 0; r < height; r++) for (var c = 0; c < width; c++) if (!Empty(r, c)) { var v = Project(r, c); low = Math.Min(low, v); high = Math.Max(high, v); }
        var span = high - low == 0 ? 1 : high - low;
        double[] ColourAt(int r, int c)
        {
            var t = (Project(r, c) - low) / span + (Hash(r, c, sd + 1) - 0.5) * Blend * 2;
            var s = Sample(stops, t);
            return Hsl(s[0] + (Hash(r, c, sd + 7) - 0.5) * 8, s[1], Math.Clamp(s[2] + (Hash(r, c, sd + 3) - 0.5) * Grain * 2, 18, 90));
        }
        double[] white = [255, 255, 255], ink = [12, 12, 12];
        var cells = new Dictionary<(int, int), Cell>();
        void Put(int r, int c, double[] v) => cells[(r, c)] = new Cell(r0 + r, c0 + c, ToRgb(v));
        for (var r = 0; r < height; r++)
            for (var c = 0; c < width; c++)
            {
                var ch = At(r, c);
                if (ch is '.' or 'E') continue;
                var onEdge = Empty(r - 1, c) || Empty(r + 1, c) || Empty(r, c - 1) || Empty(r, c + 1);
                var w = ch == 'o' ? 0.5 + 0.35 * Hash(r, c, sd + 19) : onEdge ? Edge * (0.1 + 0.6 * Hash(r, c, sd + 17)) : 0;
                Put(r, c, Mix(ColourAt(r, c), white, w));
            }
        for (var r = -1; r <= height; r++)
            for (var c = -1; c <= width; c++)
            {
                if (!Empty(r, c)) continue;
                bool Touch(int p, int q) => !Empty(r + p, c + q) && At(r + p, c + q) != 'E';
                if ((Touch(1, 0) || Touch(-1, 0) || Touch(0, 1) || Touch(0, -1)) && Hash(r, c, sd + 23) < Halo * 0.55)
                    Put(r, c, Mix(ColourAt(r, c), white, 0.72 + 0.2 * Hash(r, c, sd + 29)));
            }
        int[][] looks = pick.Eyes switch { "right" => [[0, 1], [0, 1]], "left" => [[1, 0], [1, 0]], _ => [[0, 1], [1, 0]] };
        var eye = 0;
        for (var r = 0; r < height; r++)
            for (var c = 0; c < width; c++)
                if (At(r, c) == 'E' && At(r, c + 1) == 'E')
                {
                    var p = looks[Math.Min(eye, 1)];
                    Put(r, c, p[0] == 1 ? ink : white);
                    Put(r, c + 1, p[1] == 1 ? ink : white);
                    eye++;
                    c++;
                }
        var list = cells.Values.ToList();
        int top = list.Min(x => x.Row), bottom = list.Max(x => x.Row) + 1, left = list.Min(x => x.Col), right = list.Max(x => x.Col) + 1;
        double side = Math.Max(bottom - top, right - left);
        var first = ToRgb(Hsl(stops[0][0], stops[0][1], stops[0][2]));
        static byte Lerp(byte a) => (byte)Round(255 + (a - 255) * 0.22);
        var look = new Look(list, left - (side - (right - left)) / 2, top - (side - (bottom - top)) / 2, side, new Rgb(Lerp(first.R), Lerp(first.G), Lerp(first.B)), formName, paletteName);
        lock (Made) Made[seed] = look;
        return look;
    }
}
