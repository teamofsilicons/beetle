using System.Text;

namespace Beetle.Core.Computer;

/// <summary>
/// What a command or a terminal printed: its last two megabytes, by where each byte (as UTF-8) came in
/// the whole. The oldest is dropped; what is asked for from before then says so with a later start.
/// </summary>
public sealed class OutputLog(int keep = 2 << 20)
{
    private readonly object _lock = new();
    private readonly LinkedList<(long At, byte[] Data)> _pieces = new();

    public long Start { get; private set; }
    public long End { get; private set; }

    public void Add(string text)
    {
        if (text.Length == 0) return;
        var b = Encoding.UTF8.GetBytes(text);
        lock (_lock)
        {
            // In pieces, so the oldest can go a little at a time.
            for (var i = 0; i < b.Length;)
            {
                var n = Math.Min(b.Length - i, 16 << 10);
                while (i + n < b.Length && (b[i + n] & 0xC0) == 0x80) n--;
                _pieces.AddLast((End, b[i..(i + n)]));
                End += n;
                i += n;
            }
            while (_pieces.Count > 1 && End - (_pieces.First!.Value.At + _pieces.First.Value.Data.Length) >= keep) _pieces.RemoveFirst();
            Start = _pieces.First!.Value.At;
        }
    }

    /// <summary>Whole characters from <paramref name="from"/> on, <paramref name="max"/> bytes at most.</summary>
    public (long From, string Text, long Next) Read(long from, int max = 48 << 10)
    {
        lock (_lock)
        {
            from = Math.Clamp(from, Start, End);
            var o = new MemoryStream();
            foreach (var (at, data) in _pieces)
            {
                if (at + data.Length <= from) continue;
                var skip = (int)Math.Max(0, from - at);
                var n = Math.Min(data.Length - skip, max - (int)o.Length);
                if (n <= 0) break;
                o.Write(data, skip, n);
            }
            var b = o.GetBuffer().AsSpan(0, (int)o.Length);
            // From the start of a character, to the end of one.
            var head = 0;
            while (head < b.Length && head < 3 && (b[head] & 0xC0) == 0x80) head++;
            var end = b.Length;
            if (from + end < End) { var i = end - 1; while (i > head && end - i < 4 && (b[i] & 0xC0) == 0x80) i--; if (i >= head && (b[i] >= 0xF0 ? 4 : b[i] >= 0xE0 ? 3 : b[i] >= 0xC0 ? 2 : 1) > end - i) end = i; }
            return (from + head, Encoding.UTF8.GetString(b[head..end]), from + end);
        }
    }

    public string All() { var s = new StringBuilder(); for (var at = Start; at < End;) { var (_, t, next) = Read(at, 1 << 20); if (next <= at) break; s.Append(t); at = next; } return s.ToString(); }
    public string Tail(int bytes) => Read(Math.Max(Start, End - bytes), bytes).Text;
}

/// <summary>Bytes a program prints, made into whole characters whatever way they were cut.</summary>
public sealed class TextIn(Encoding? encoding = null)
{
    private readonly Decoder _d = (encoding ?? Encoding.UTF8).GetDecoder();
    public string Take(ReadOnlySpan<byte> b) { var c = new char[b.Length + 4]; var n = _d.GetChars(b, c, false); return new string(c, 0, n).Replace("\0", ""); }
}

/// <summary>Every job a silicon asked of this PC, kept on this PC: who, what, where, when, and how it ended. Each account has its own, and sees no other's.</summary>
public sealed class JobLog(Places places, SessionStore? session = null)
{
    private readonly object _lock = new();
    /// <summary>Whose it is that something is written to now. A job keeps the one it began with.</summary>
    public string Now => session?.Current is { } s ? s.Name : "nobody";
    private string Folder(string of) { var d = Path.Combine(places.Private, "Log", of); Directory.CreateDirectory(d); return d; }
    /// <summary>Its file, for the person who wants to look.</summary>
    public string At => InFolder(Now);
    private string InFolder(string of) => Path.Combine(Folder(of), "log.jsonl");

    public event Action? Changed;

    public void Note(string id, Who silicon, string what, string about, J? more = null, string? of = null)
    {
        of ??= Now;
        var line = J.Obj(("at", When.Iso()), ("id", id), ("silicon", silicon.Id), ("name", silicon.Label), ("what", what), ("about", about.Length <= 20_000 ? about : $"{about[..20_000]}\n\n… and {about.Length - 20_000} more characters.")).Merge(more ?? J.Obj());
        lock (_lock)
        {
            try
            {
                var f = InFolder(of);
                if (File.Exists(f) && new FileInfo(f).Length > 8 << 20) File.Move(f, f + ".1", true);
                File.AppendAllText(f, line + "\n");
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
        Changed?.Invoke();
    }

    /// <summary>What it printed, in full, beside the log.</summary>
    public void Print(string id, string text, string? of = null)
    {
        if (id.Any(c => !char.IsAsciiLetterOrDigit(c) && c is not ('_' or '-'))) return;
        lock (_lock)
        {
            try
            {
                var f = Path.Combine(Folder(of ?? Now), id + ".txt");
                if (!File.Exists(f) || new FileInfo(f).Length < 64 << 20) File.AppendAllText(f, text);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        }
    }

    public string? Printed(string id) { try { return File.ReadAllText(Path.Combine(Folder(Now), Path.GetFileName(id) + ".txt")); } catch (IOException) { return null; } }

    /// <summary>Newest first.</summary>
    public List<J> Read(int max = 500)
    {
        lock (_lock)
        {
            var o = new List<J>();
            foreach (var f in new[] { At + ".1", At })
                try { if (File.Exists(f)) o.AddRange(File.ReadLines(f).Select(l => J.Parse(l)).OfType<J>()); } catch (IOException) { }
            o.Reverse();
            return o.Take(max).ToList();
        }
    }

    public void Clear() { lock (_lock) try { Directory.Delete(Folder(Now), true); } catch (IOException) { } Changed?.Invoke(); }
}
