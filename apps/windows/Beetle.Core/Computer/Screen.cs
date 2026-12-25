using System.Globalization;
using System.Text;

namespace Beetle.Core.Computer;

/// <summary>How a character looks. Colours are 0-255 (the terminal's own), 0x1000000 + rgb, or -1 for the usual one.</summary>
public readonly record struct Look(int Fore = -1, int Back = -1, bool Bold = false, bool Dim = false, bool Italic = false, bool Under = false, bool Reverse = false, bool Strike = false)
{
    public static readonly Look Usual = new(-1, -1);
}

public struct Cell
{
    /// <summary>One character as the eye sees it; "" is the right half of a wide one, null is empty.</summary>
    public string? Text;
    public Look Look;
}

/// <summary>
/// What a terminal shows, worked out from what its programs print: the screen, what scrolled off it,
/// the cursor and the colours. Enough of an xterm for what Windows' own console host sends and for the
/// full-screen programs people use.
/// </summary>
public sealed class TermScreen
{
    private enum At { Text, Esc, EscSkip, Csi, Osc, OscEsc, Str, StrEsc }

    private readonly object _lock = new();
    private readonly int _keep;
    private List<Cell[]> _lines = [];
    private readonly List<Cell[]> _past = [];
    private List<Cell[]>? _main;
    private (int X, int Y, Look Look) _mainAt, _saved;
    private int _top, _bottom;
    private bool _wrapNext, _wrap = true, _insert;
    private Look _look = Look.Usual;
    private At _at;
    private readonly StringBuilder _args = new();
    private string _pending = "";

    public TermScreen(int cols = 120, int rows = 32, int keep = 5000)
    {
        (Cols, Rows, _keep) = (cols, rows, keep);
        _bottom = rows - 1;
        for (var i = 0; i < rows; i++) _lines.Add(New());
    }

    public int Cols { get; private set; }
    public int Rows { get; private set; }
    public int X { get; private set; }
    public int Y { get; private set; }
    public bool CursorShown { get; private set; } = true;
    public bool Alternate => _main is not null;
    /// <summary>The arrow keys are sent the way full-screen programs ask for.</summary>
    public bool AppKeys { get; private set; }
    public bool Bracketed { get; private set; }
    public string Title { get; private set; } = "";
    public string? Cwd { get; private set; }
    public int Past { get { lock (_lock) return _past.Count; } }

    private Cell[] New() { var l = new Cell[Cols]; if (_look.Back != -1) for (var i = 0; i < Cols; i++) l[i].Look = Look.Usual with { Back = _look.Back }; return l; }

    /// <summary>A line by where it is: below zero is what scrolled off, the latest at -1.</summary>
    public Cell[] Line(int y) { lock (_lock) return (Cell[])(y >= 0 ? _lines[Math.Min(y, Rows - 1)] : _past[Math.Max(0, _past.Count + y)]).Clone(); }

    public string TextOf(int y) => string.Concat(Line(y).Select(c => c.Text ?? " ")).TrimEnd();
    public string Text() { var b = new StringBuilder(); for (var y = -Past; y < Rows; y++) b.Append(TextOf(y)).Append('\n'); return b.ToString().TrimEnd() + "\n"; }

    public void Resize(int cols, int rows)
    {
        lock (_lock)
        {
            if ((cols, rows) == (Cols, Rows) || cols < 1 || rows < 1) return;
            List<Cell[]> Fit(List<Cell[]> lines, bool past)
            {
                while (lines.Count > rows)
                {
                    // Empty lines under the cursor go first; then the oldest scroll off.
                    if (lines[^1].All(c => string.IsNullOrWhiteSpace(c.Text)) && lines.Count - 1 > Y) lines.RemoveAt(lines.Count - 1);
                    else { if (past) Keep(lines[0]); lines.RemoveAt(0); Y = Math.Max(0, Y - 1); }
                }
                return lines.Select(l => { var n = l; Array.Resize(ref n, cols); return n; }).ToList();
            }
            _lines = Fit(_lines, _main is null);
            if (_main is not null) _main = Fit(_main, false);
            (Cols, Rows) = (cols, rows);
            foreach (var l in new[] { _lines, _main }) while (l is not null && l.Count < rows) l.Add(new Cell[cols]);
            (_top, _bottom) = (0, rows - 1);
            X = Math.Min(X, cols - 1);
            Y = Math.Min(Y, rows - 1);
            _wrapNext = false;
        }
    }

    public void Write(string text)
    {
        lock (_lock)
        {
            text = _pending + text;
            _pending = "";
            var i = 0;
            while (i < text.Length)
            {
                if (_at == At.Text && text[i] >= ' ' && text[i] != '\x7f')
                {
                    var n = StringInfo.GetNextTextElementLength(text, i);
                    // The rest of a character may still be on its way.
                    if (i + n == text.Length && (char.IsHighSurrogate(text[^1]) || text[^1] == '\u200d')) { _pending = text[i..]; return; }
                    Put(text.Substring(i, n));
                    i += n;
                }
                else Step(text[i++]);
            }
        }
    }

    // ---------- letters ----------

    public static bool Wide(string s)
    {
        if (!Rune.TryGetRuneAt(s, 0, out var r)) return false;
        var c = r.Value;
        if (s.Contains('\ufe0f')) return true;
        return c is >= 0x1100 and <= 0x115f or >= 0x2e80 and <= 0xa4cf and not 0x303f or >= 0xac00 and <= 0xd7a3 or >= 0xf900 and <= 0xfaff or >= 0xfe30 and <= 0xfe6f or >= 0xff00 and <= 0xff60 or >= 0xffe0 and <= 0xffe6
            or >= 0x1f300 and <= 0x1f64f or >= 0x1f680 and <= 0x1f6ff or >= 0x1f900 and <= 0x1f9ff or >= 0x1fa70 and <= 0x1faff or >= 0x20000 and <= 0x3fffd;
    }

    private void Put(string s)
    {
        var w = Wide(s) ? 2 : 1;
        if (_wrapNext && _wrap) { X = 0; Feed(); }
        _wrapNext = false;
        if (X + w > Cols) { if (_wrap) { X = 0; Feed(); } else X = Math.Max(0, Cols - w); }
        var l = _lines[Y];
        if (_insert) Array.Copy(l, X, l, X + w, Math.Max(0, Cols - X - w));
        if (l[X].Text == "" && X > 0) l[X - 1].Text = null;               // half of a wide one goes with the other
        l[X] = new Cell { Text = s, Look = _look };
        if (w == 2 && X + 1 < Cols) l[X + 1] = new Cell { Text = "", Look = _look };
        X += w;
        if (X >= Cols) { X = Cols - 1; _wrapNext = true; }
    }

    private void Keep(Cell[] l) { _past.Add(l); if (_past.Count > _keep) _past.RemoveRange(0, _past.Count - _keep); }

    private void Feed() { if (Y == _bottom) Up(1); else if (Y < Rows - 1) Y++; }

    private void Up(int n)
    {
        for (n = Math.Min(n, _bottom - _top + 1); n > 0; n--)
        {
            if (_top == 0 && _main is null) Keep(_lines[0]);
            _lines.RemoveAt(_top);
            _lines.Insert(_bottom, New());
        }
    }

    private void Down(int n) { for (n = Math.Min(n, _bottom - _top + 1); n > 0; n--) { _lines.RemoveAt(_bottom); _lines.Insert(_top, New()); } }

    // ---------- what is not a letter ----------

    private void Step(char c)
    {
        switch (_at)
        {
            case At.Text:
                switch (c)
                {
                    case '\x1b': _at = At.Esc; break;
                    case '\r': X = 0; _wrapNext = false; break;
                    case '\n' or '\v' or '\f': Feed(); _wrapNext = false; break;
                    case '\b': X = Math.Max(0, X - 1); _wrapNext = false; break;
                    case '\t': X = Math.Min(Cols - 1, (X / 8 + 1) * 8); break;
                    case '\x9b': _at = At.Csi; _args.Clear(); break;
                }
                break;
            case At.Esc:
                _at = At.Text;
                switch (c)
                {
                    case '[': _at = At.Csi; _args.Clear(); break;
                    case ']': _at = At.Osc; _args.Clear(); break;
                    case 'P' or 'X' or '^' or '_': _at = At.Str; break;
                    case '(' or ')' or '*' or '+' or '#' or '%' or ' ': _at = At.EscSkip; break;
                    case '7': _saved = (X, Y, _look); break;
                    case '8': (X, Y, _look) = (Math.Min(_saved.X, Cols - 1), Math.Min(_saved.Y, Rows - 1), _saved.Look); _wrapNext = false; break;
                    case 'D': Feed(); break;
                    case 'E': X = 0; Feed(); break;
                    case 'M': if (Y == _top) Down(1); else if (Y > 0) Y--; break;
                    case 'c': Reset(); break;
                }
                break;
            case At.EscSkip: _at = At.Text; break;
            case At.Csi:
                if (c is >= '@' and <= '~') { _at = At.Text; Csi(c, _args.ToString()); }
                else if (c == '\x1b') _at = At.Esc;
                else if (_args.Length < 256) _args.Append(c);
                break;
            case At.Osc:
                if (c == '\a' || c == '\x9c') { _at = At.Text; Osc(_args.ToString()); }
                else if (c == '\x1b') _at = At.OscEsc;
                else if (_args.Length < 4096) _args.Append(c);
                break;
            case At.OscEsc: _at = At.Text; Osc(_args.ToString()); if (c != '\\') { _at = At.Esc; Step(c); } break;
            case At.Str: if (c == '\x1b') _at = At.StrEsc; else if (c == '\x9c') _at = At.Text; break;
            case At.StrEsc: _at = c == '\\' ? At.Text : At.Str; break;
        }
    }

    private void Reset()
    {
        _look = Look.Usual;
        _main = null;
        _lines = Enumerable.Range(0, Rows).Select(_ => new Cell[Cols]).ToList();
        (X, Y, _top, _bottom, _wrapNext, _wrap, _insert, CursorShown, AppKeys, Bracketed) = (0, 0, 0, Rows - 1, false, true, false, true, false, false);
    }

    private void Osc(string s)
    {
        var i = s.IndexOf(';');
        if (i < 0) return;
        var rest = s[(i + 1)..];
        switch (s[..i])
        {
            case "0" or "2": Title = Words.Clip(new string(rest.Where(c => !char.IsControl(c)).ToArray()), 200); break;
            case "9" when rest.StartsWith("9;", StringComparison.Ordinal): Cwd = rest[2..].Trim('"'); break;
            case "7": if (Uri.TryCreate(rest, UriKind.Absolute, out var u) && u.IsFile) Cwd = u.LocalPath; break;
        }
    }

    private void Csi(char c, string args)
    {
        var mark = args.Length > 0 && args[0] is '?' or '>' or '<' or '=' ? args[0] : '\0';
        if (args.Length > 0 && args[^1] is >= ' ' and <= '/') { if (c == 'p' && args[^1] == '!') Reset(); return; }
        var p = args.TrimStart('?', '>', '<', '=').Split(';').Select(x => int.TryParse(x.Split(':')[0], NumberStyles.None, CultureInfo.InvariantCulture, out var n) ? n : -1).ToArray();
        int P(int i, int or = 1) => i < p.Length && p[i] > 0 ? p[i] : or;
        if (mark == '?' && c is 'h' or 'l') { foreach (var m in p) Mode(m, c == 'h'); return; }
        if (mark != '\0') return;
        if (c != 'm') _wrapNext = false;
        var line = _lines[Y];
        switch (c)
        {
            case 'A': Y = Math.Max(Y >= _top ? _top : 0, Y - P(0)); break;
            case 'B' or 'e': Y = Math.Min(Y <= _bottom ? _bottom : Rows - 1, Y + P(0)); break;
            case 'C' or 'a': X = Math.Min(Cols - 1, X + P(0)); break;
            case 'D': X = Math.Max(0, X - P(0)); break;
            case 'E': X = 0; Y = Math.Min(Rows - 1, Y + P(0)); break;
            case 'F': X = 0; Y = Math.Max(0, Y - P(0)); break;
            case 'G' or '`': X = Math.Min(Cols, P(0)) - 1; break;
            case 'd': Y = Math.Min(Rows, P(0)) - 1; break;
            case 'H' or 'f': Y = Math.Min(Rows, P(0)) - 1; X = Math.Min(Cols, P(1)) - 1; break;
            case 'J':
                switch (P(0, 0))
                {
                    case 0: Clear(line, X, Cols); for (var y = Y + 1; y < Rows; y++) _lines[y] = New(); break;
                    case 1: Clear(line, 0, X + 1); for (var y = 0; y < Y; y++) _lines[y] = New(); break;
                    case 2: for (var y = 0; y < Rows; y++) _lines[y] = New(); break;
                    case 3: if (_main is null) _past.Clear(); break;
                }
                break;
            case 'K': switch (P(0, 0)) { case 0: Clear(line, X, Cols); break; case 1: Clear(line, 0, X + 1); break; case 2: Clear(line, 0, Cols); break; } break;
            case 'X': Clear(line, X, Math.Min(Cols, X + P(0))); break;
            case 'P': { var n = Math.Min(P(0), Cols - X); Array.Copy(line, X + n, line, X, Cols - X - n); Clear(line, Cols - n, Cols); break; }
            case '@': { var n = Math.Min(P(0), Cols - X); Array.Copy(line, X, line, X + n, Cols - X - n); Clear(line, X, X + n); break; }
            case 'L': if (Y >= _top && Y <= _bottom) for (var n = Math.Min(P(0), _bottom - Y + 1); n > 0; n--) { _lines.RemoveAt(_bottom); _lines.Insert(Y, New()); } break;
            case 'M': if (Y >= _top && Y <= _bottom) for (var n = Math.Min(P(0), _bottom - Y + 1); n > 0; n--) { _lines.RemoveAt(Y); _lines.Insert(_bottom, New()); } break;
            case 'S': Up(P(0)); break;
            case 'T': Down(P(0)); break;
            case 'r': (_top, _bottom) = (Math.Clamp(P(0) - 1, 0, Rows - 1), Math.Clamp(P(1, Rows) - 1, 0, Rows - 1)); if (_top >= _bottom) (_top, _bottom) = (0, Rows - 1); (X, Y) = (0, 0); break;
            case 'h': if (p.Contains(4)) _insert = true; break;
            case 'l': if (p.Contains(4)) _insert = false; break;
            case 's': _saved = (X, Y, _look); break;
            case 'u': (X, Y, _look) = (Math.Min(_saved.X, Cols - 1), Math.Min(_saved.Y, Rows - 1), _saved.Look); break;
            case 'm': Sgr(args); break;
        }
    }

    private void Clear(Cell[] l, int from, int to) { for (var i = Math.Max(0, from); i < Math.Min(to, l.Length); i++) l[i] = new Cell { Look = Look.Usual with { Back = _look.Back } }; }

    private void Mode(int m, bool on)
    {
        switch (m)
        {
            case 1: AppKeys = on; break;
            case 7: _wrap = on; break;
            case 25: CursorShown = on; break;
            case 2004: Bracketed = on; break;
            case 47 or 1047 or 1049:
                if (on == Alternate) break;
                if (on) { _mainAt = (X, Y, _look); _main = _lines; _look = Look.Usual; _lines = Enumerable.Range(0, Rows).Select(_ => new Cell[Cols]).ToList(); (X, Y) = (0, 0); }
                else { _lines = _main!; _main = null; (X, Y, _look) = (Math.Min(_mainAt.X, Cols - 1), Math.Min(_mainAt.Y, Rows - 1), _mainAt.Look); }
                (_top, _bottom, _wrapNext) = (0, Rows - 1, false);
                break;
        }
    }

    private void Sgr(string args)
    {
        var p = args.Split(';', ':').Select(x => x.Length == 0 ? 0 : int.TryParse(x, out var n) ? n : -1).ToList();
        for (var i = 0; i < p.Count; i++)
        {
            int Colour()
            {
                if (i + 2 < p.Count && p[i + 1] == 5) { i += 2; return Math.Clamp(p[i], 0, 255); }
                if (i + 4 < p.Count && p[i + 1] == 2) { var c = 0x1000000 | Math.Clamp(p[i + 2], 0, 255) << 16 | Math.Clamp(p[i + 3], 0, 255) << 8 | Math.Clamp(p[i + 4], 0, 255); i += 4; return c; }
                return -1;
            }
            _look = p[i] switch
            {
                0 => Look.Usual, 1 => _look with { Bold = true }, 2 => _look with { Dim = true }, 3 => _look with { Italic = true }, 4 or 21 => _look with { Under = true }, 7 => _look with { Reverse = true }, 9 => _look with { Strike = true },
                22 => _look with { Bold = false, Dim = false }, 23 => _look with { Italic = false }, 24 => _look with { Under = false }, 27 => _look with { Reverse = false }, 29 => _look with { Strike = false },
                >= 30 and <= 37 => _look with { Fore = p[i] - 30 }, 38 => _look with { Fore = Colour() }, 39 => _look with { Fore = -1 },
                >= 40 and <= 47 => _look with { Back = p[i] - 40 }, 48 => _look with { Back = Colour() }, 49 => _look with { Back = -1 },
                >= 90 and <= 97 => _look with { Fore = p[i] - 82 }, >= 100 and <= 107 => _look with { Back = p[i] - 92 },
                _ => _look,
            };
        }
    }

    /// <summary>The rgb of one of the 256.</summary>
    public static int Rgb(int colour, ReadOnlySpan<int> first16)
    {
        if (colour >= 0x1000000) return colour & 0xffffff;
        if (colour < 16) return first16[Math.Max(0, colour)];
        if (colour >= 232) { var g = 8 + (colour - 232) * 10; return g << 16 | g << 8 | g; }
        static int V(int n) => n == 0 ? 0 : 55 + n * 40;
        var c = colour - 16;
        return V(c / 36) << 16 | V(c / 6 % 6) << 8 | V(c % 6);
    }
}
