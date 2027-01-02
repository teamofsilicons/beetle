namespace Beetle.Core;

/// <summary>
/// Where the keyboard is in one of Beetle's menus. The faces are one row, across; every line is a row of its own. It goes
/// round at the ends. (The Mac's is BeetleMenuWalk in Sources/Menu/BeetleMenu.swift.)
/// </summary>
public sealed class MenuWalk(int faces, IReadOnlyList<string> titles)
{
    public enum Way { Up, Down, Left, Right, First, Last }

    private int _at = -1, _face;
    private string _typed = "";
    private double _typedAt = -100;

    /// <summary>The one chosen: the faces first, then the lines; -1, none.</summary>
    public int At { get => _at; set { _at = value; if (value >= 0 && value < faces) _face = value; } }

    public void Go(Way way)
    {
        var (now, count) = (At, faces + titles.Count);
        if (count == 0) return;
        _typed = "";
        if (now < 0) { At = way is Way.Up or Way.Last ? count - 1 : 0; return; }
        var onFaces = now < faces;
        At = way switch
        {
            Way.First => 0,
            Way.Last => count - 1,
            Way.Left => onFaces ? (now + faces - 1) % faces : now,
            Way.Right => onFaces ? (now + 1) % faces : now,
            Way.Down => onFaces ? (titles.Count == 0 ? now : faces) : now + 1 < count ? now + 1 : faces > 0 ? _face : 0,
            _ => onFaces ? (titles.Count == 0 ? now : count - 1) : now > faces ? now - 1 : faces > 0 ? _face : count - 1,
        };
    }

    /// <summary>Letters typed one after the other are the beginning of a line; the same letter again goes to the next that begins with it. <paramref name="time"/> in seconds.</summary>
    public void Type(string letters, double time)
    {
        _typed = time - _typedAt < 1 ? _typed + letters : letters;
        _typedAt = time;
        bool Begins(string title) => title.StartsWith(_typed, StringComparison.OrdinalIgnoreCase);
        if (!titles.Any(Begins)) _typed = letters;
        // (A longer beginning may still be the line it is on.)
        var here = At < 0 ? -1 : At - faces;
        var from = Math.Max(0, _typed.Length == 1 ? here + 1 : here);
        for (var i = 0; i < titles.Count; i++)
        {
            var n = (from + i) % titles.Count;
            if (Begins(titles[n])) { At = faces + n; return; }
        }
    }
}

public static class Menus
{
    /// <summary>Words that are too wide lose some of their middle: a file's name keeps its beginning and its end. <paramref name="wide"/> says how wide some words are.</summary>
    public static string Middle(string words, double room, Func<string, double> wide)
    {
        if (wide(words) <= room) return words;
        string Cut(int keep)
        {
            var (a, b) = ((keep + 1) / 2, words.Length - keep / 2);
            if (a > 0 && char.IsHighSurrogate(words[a - 1])) a--;
            if (b < words.Length && char.IsLowSurrogate(words[b])) b++;
            return words[..a].TrimEnd() + "…" + words[b..].TrimStart();
        }
        int low = 0, high = words.Length - 1;
        while (low < high) { var m = (low + high + 1) / 2; if (wide(Cut(m)) <= room) low = m; else high = m - 1; }
        return Cut(low);
    }
}
