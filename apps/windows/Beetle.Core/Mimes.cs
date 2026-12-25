namespace Beetle.Core;

/// <summary>What kind a file is by its name, and how big a picture is by its first bytes.</summary>
public sealed class Mimes
{
    private static readonly Dictionary<string, string> By = new(StringComparer.OrdinalIgnoreCase)
    {
        ["png"] = "image/png", ["jpg"] = "image/jpeg", ["jpeg"] = "image/jpeg", ["gif"] = "image/gif", ["webp"] = "image/webp", ["bmp"] = "image/bmp", ["svg"] = "image/svg+xml",
        ["heic"] = "image/heic", ["avif"] = "image/avif", ["ico"] = "image/x-icon", ["tif"] = "image/tiff", ["tiff"] = "image/tiff",
        ["mp4"] = "video/mp4", ["m4v"] = "video/mp4", ["mov"] = "video/quicktime", ["webm"] = "video/webm", ["mkv"] = "video/x-matroska", ["avi"] = "video/x-msvideo",
        ["mp3"] = "audio/mpeg", ["m4a"] = "audio/mp4", ["aac"] = "audio/aac", ["wav"] = "audio/wav", ["ogg"] = "audio/ogg", ["opus"] = "audio/ogg", ["flac"] = "audio/flac",
        ["pdf"] = "application/pdf", ["zip"] = "application/zip", ["json"] = "application/json", ["txt"] = "text/plain", ["log"] = "text/plain", ["md"] = "text/markdown", ["csv"] = "text/csv",
        ["html"] = "text/html", ["htm"] = "text/html", ["css"] = "text/css", ["js"] = "text/javascript", ["xml"] = "text/xml",
        ["doc"] = "application/msword", ["docx"] = "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ["xls"] = "application/vnd.ms-excel", ["xlsx"] = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        ["ppt"] = "application/vnd.ms-powerpoint", ["pptx"] = "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    };

    public static string Of(string name) => By.GetValueOrDefault(Path.GetExtension(name).TrimStart('.')) ?? "application/octet-stream";

    public static bool Knows(string name) => By.ContainsKey(Path.GetExtension(name).TrimStart('.'));
    /// <summary>".pdf" for "application/pdf"; null for a kind that says nothing.</summary>
    public static string? Ending(string? mime) => By.FirstOrDefault(x => x.Value.Equals(mime, StringComparison.OrdinalIgnoreCase)).Key is { } e ? "." + e : null;

    public static string Kind(string mime) => mime == "image/gif" ? "gif" : mime.StartsWith("image/", StringComparison.Ordinal) ? "image"
        : mime.StartsWith("video/", StringComparison.Ordinal) ? "video" : mime.StartsWith("audio/", StringComparison.Ordinal) ? "audio" : "file";

    /// <summary>A video's size and length; the app sets this (Windows reads the file). Null when it could not.</summary>
    public Func<string, Task<(int W, int H, int Ms)?>>? Video { get; set; }

    public static (int W, int H)? Picture(string file)
    {
        try
        {
            using var f = File.OpenRead(file);
            var b = new byte[64 * 1024];
            var n = f.ReadAtLeast(b, b.Length, false);
            return Picture(b.AsSpan(0, n));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return null; }
    }

    public static (int W, int H)? Picture(ReadOnlySpan<byte> b)
    {
        static int Big(ReadOnlySpan<byte> s, int at, int len) { var v = 0; for (var i = 0; i < len; i++) v = v << 8 | s[at + i]; return v; }
        static int Little(ReadOnlySpan<byte> s, int at, int len) { var v = 0; for (var i = len - 1; i >= 0; i--) v = v << 8 | s[at + i]; return v; }
        (int, int)? Real(int w, int h) => w is > 0 and < 100_000 && h is > 0 and < 100_000 ? (w, h) : null;
        if (b.Length > 24 && b[0] == 0x89 && b[1] == 'P') return Real(Big(b, 16, 4), Big(b, 20, 4));
        if (b.Length > 10 && b[0] == 'G' && b[1] == 'I' && b[2] == 'F') return Real(Little(b, 6, 2), Little(b, 8, 2));
        if (b.Length > 26 && b[0] == 'B' && b[1] == 'M') return Real(Little(b, 18, 4), Math.Abs(Little(b, 22, 4)));
        if (b.Length > 30 && b[0] == 'R' && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P')
        {
            if (b[15] == 'X') return Real(Little(b, 24, 3) + 1, Little(b, 27, 3) + 1);
            if (b[15] == 'L') { var v = (uint)Little(b, 21, 4); return Real((int)(v & 0x3FFF) + 1, (int)(v >> 14 & 0x3FFF) + 1); }
            return Real(Little(b, 26, 2) & 0x3FFF, Little(b, 28, 2) & 0x3FFF);
        }
        if (b.Length > 4 && b[0] == 0xFF && b[1] == 0xD8)
        {
            // A phone's photo may be kept on its side with a note to turn it: the size as it is seen.
            var turned = false;
            for (var i = 2; i + 9 < b.Length;)
            {
                if (b[i] != 0xFF) { i++; continue; }
                var mark = b[i + 1];
                if (mark is 0xFF or 0x01 or >= 0xD0 and <= 0xD9) { i += mark == 0xFF ? 1 : 2; continue; }
                var len = Big(b, i + 2, 2);
                if (mark == 0xE1 && i + 20 < b.Length && b[i + 4] == 'E' && b[i + 5] == 'x') turned = Turned(b[(i + 10)..Math.Min(b.Length, i + 2 + len)]);
                if (mark is >= 0xC0 and <= 0xCF and not (0xC4 or 0xC8 or 0xCC)) return turned ? Real(Big(b, i + 5, 2), Big(b, i + 7, 2)) : Real(Big(b, i + 7, 2), Big(b, i + 5, 2));
                i += 2 + len;
            }
        }
        return null;
    }

    private static bool Turned(ReadOnlySpan<byte> t)
    {
        if (t.Length < 14) return false;
        var little = t[0] == 'I';
        int Num(ReadOnlySpan<byte> s, int at, int len) { var v = 0; for (var i = 0; i < len; i++) v |= s[at + i] << 8 * (little ? i : len - 1 - i); return v; }
        var ifd = Num(t, 4, 4);
        if (ifd < 0 || ifd + 2 > t.Length) return false;
        var n = Num(t, ifd, 2);
        for (var i = 0; i < n; i++)
        {
            var at = ifd + 2 + i * 12;
            if (at + 12 > t.Length) return false;
            if (Num(t, at, 2) == 0x0112) return Num(t, at + 8, 2) is >= 5 and <= 8;
        }
        return false;
    }
}
