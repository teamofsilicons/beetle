using System.Buffers.Binary;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;

namespace Beetle.Core;

/// <summary>Finds an emoji by its name, its tags and what it means, on this PC and within a millisecond. What it knows is in
/// emoji.find (web/vendor/emoji/build.py says how that is made and laid out): every word that leads to an emoji, and 64 numbers
/// for what each word and each emoji means. Nothing typed leaves the PC, and no model runs on it: a phrase means the sum of its words.
/// It is web/emoji-find.js in C#, as the Apple and Android apps have it in their languages: all of them change together, and are held
/// to the same finds (test/standins/emoji-finds.json).</summary>
public sealed class EmojiFinder
{
    private readonly int _d, _e, _v;
    private readonly uint[] _starts, _posts;
    private readonly ushort[] _rare, _to;
    private readonly byte[] _strong, _text;
    private readonly sbyte[] _like, _emoji, _words;
    /// <summary>How long each emoji's row of numbers is.</summary>
    private readonly float[] _long;

    public EmojiFinder(byte[] file)
    {
        if (file.Length < 20 || !file.AsSpan(0, 4).SequenceEqual("BEF1"u8)) throw new InvalidDataException("Not an emoji.find");
        uint Number(int at) => BinaryPrimitives.ReadUInt32LittleEndian(file.AsSpan(at));
        (_d, _e, _v) = (BinaryPrimitives.ReadUInt16LittleEndian(file.AsSpan(4)), BinaryPrimitives.ReadUInt16LittleEndian(file.AsSpan(6)), (int)Number(8));
        int p = (int)Number(12), t = (int)Number(16), at = 20;
        T[] Take<T>(int n) where T : unmanaged
        {
            var bytes = file.AsSpan(at, n * Marshal.SizeOf<T>());
            at += bytes.Length;
            return MemoryMarshal.Cast<byte, T>(bytes).ToArray();
        }
        _starts = Take<uint>(_v + 1);
        _posts = Take<uint>(_v + 1);
        _rare = Take<ushort>(_v);
        _to = Take<ushort>(p);
        _strong = Take<byte>(p);
        _like = Take<sbyte>(_e);
        _emoji = Take<sbyte>(_e * _d);
        _words = Take<sbyte>(_v * _d);
        _text = Take<byte>(t);
        _long = new float[_e];
        for (var i = 0; i < _e; i++) { var n = 0; for (var k = 0; k < _d; k++) n += _emoji[i * _d + k] * _emoji[i * _d + k]; _long[i] = (float)Math.Sqrt(n); }
    }

    /// <summary>Letters, digits and + alone: "ship it", "Ship_it" and "shipit" are one. -1 is a name of its own.</summary>
    public static string Key(string s)
    {
        var plain = string.Concat(s.Normalize(NormalizationForm.FormD).Where(c => CharUnicodeInfo.GetUnicodeCategory(c) is not (UnicodeCategory.NonSpacingMark or UnicodeCategory.SpacingCombiningMark or UnicodeCategory.EnclosingMark))).ToLowerInvariant();
        return plain.Trim() == "-1" ? "-1" : string.Concat(plain.Where(c => c is (>= 'a' and <= 'z') or (>= '0' and <= '9') or '+'));
    }
    private static List<string> Parts(string q)
    {
        var all = new List<string>();
        var word = new StringBuilder();
        void Done() { if (Key(word.ToString()) is { Length: > 0 } k) all.Add(k); word.Clear(); }
        foreach (var c in q) if (char.IsWhiteSpace(c) || c is '_' or '-') Done(); else word.Append(c);
        Done();
        return all;
    }

    /// <summary>The words that begin with <paramref name="k"/>: from, up to. They are sorted.</summary>
    private (int From, int To) Range(string k)
    {
        var key = Encoding.ASCII.GetBytes(k);
        int First(bool past)
        {
            int lo = 0, hi = _v;
            while (lo < hi)
            {
                var mid = (lo + hi) / 2;
                // Less than `k`, the same as far as it goes, or more.
                var order = _text.AsSpan((int)_starts[mid], Math.Min(Size(mid), key.Length)).SequenceCompareTo(key);
                if (order < 0 || (past && order == 0)) lo = mid + 1; else hi = mid;
            }
            return lo;
        }
        return (First(false), First(true));
    }
    private int Size(int i) => (int)(_starts[i + 1] - _starts[i]);

    /// <summary>Whether several words, so far, may be a name or a phrase known here: ":ship i" goes on, ":done see you" is a sentence.</summary>
    public bool Begins(string q)
    {
        var k = Key(q);
        if (k.Length == 0) return false;
        var (from, to) = Range(k);
        for (var i = from; i < to; i++) if (_rare[i] >= 32768) return true;
        return false;
    }

    /// <summary>What the words mean, as one row of numbers; null when none is known. One still being typed counts as the three most used that begin with it.</summary>
    private double[]? Meaning(string q)
    {
        var sum = new double[_d];
        var any = false;
        void Put(int i, double much)
        {
            var n = 0;
            for (var k = 0; k < _d; k++) n += _words[i * _d + k] * _words[i * _d + k];
            if (n == 0) return;
            var by = much / Math.Sqrt(n);
            for (var k = 0; k < _d; k++) sum[k] += _words[i * _d + k] * by;
            any = true;
        }
        void Look(string k, bool open)
        {
            var (from, to) = Range(k);
            if (from == to) return;
            if (Size(from) == k.Length) { Put(from, 1); return; }
            if (!open || k.Length < 2) return;
            var best = new List<(int Rare, int At)>();
            for (var i = from; i < to; i++)
            {
                int r = _rare[i] & 32767, at = best.FindIndex(b => r < b.Rare);
                if (at < 0) at = best.Count;
                if (at < 3) { best.Insert(at, (r, i)); if (best.Count > 3) best.RemoveAt(3); }
            }
            for (var n = 0; n < best.Count; n++) Put(best[n].At, 1.0 / (n + 1));
        }
        var whole = Key(q);
        var all = Parts(q);
        var (first, last) = Range(whole);
        if (first < last || all.Count < 2) Look(whole, true); else for (var n = 0; n < all.Count; n++) Look(all[n], n == all.Count - 1);
        return any ? sum : null;
    }

    /// <summary>The places (in emoji.json) of those that fit, best first: its name, then its tags and what people mean by the word, then what means nearly the same.</summary>
    public List<int> Find(string q, int most = 40)
    {
        var key = Key(q);
        if (key.Length == 0) return [];
        var score = new float[_e];
        void ByWord(string k, double much)
        {
            var (from, to) = Range(k);
            for (var i = from; i < to; i++)
            {
                var whole = Size(i) == k.Length;
                var done = (double)k.Length / Size(i);
                for (var p = (int)_posts[i]; p < _posts[i + 1]; p++)
                {
                    // A name, or what people mean by it, typed in full: that first, in its order. Else a begun name before a begun tag.
                    double n = _strong[p];
                    var s = much * (whole ? n == 255 ? 3 : n >= 180 ? 1 + (n - 180) / 75 : n / 255 : (0.3 + 0.35 * done) * (n / 255) + (n == 255 ? 0.1 : 0));
                    if (s > score[_to[p]]) score[_to[p]] = (float)s;
                }
            }
        }
        ByWord(key, 1);
        var all = Parts(q);
        if (all.Count > 1) foreach (var w in all) if (w.Length > 2) ByWord(w, 0.5);
        var v = Meaning(q);
        var far = Math.Sqrt(v?.Sum(x => x * x) ?? 0);
        var found = new List<(double Score, int At)>();
        for (var i = 0; i < _e; i++)
        {
            double s = score[i];
            if (v is not null && _long[i] > 0)
            {
                double dot = 0;
                for (int n = 0, row = i * _d; n < _d; n++) dot += v[n] * _emoji[row + n];
                var near = dot / (far * _long[i]);
                if (near > 0.4) s += (near - 0.4) * 0.9;
            }
            if (s > 0) found.Add((s + _like[i] / 1000.0, i));
        }
        found.Sort((a, b) => b.Score != a.Score ? b.Score.CompareTo(a.Score) : a.At.CompareTo(b.At));
        return [.. found.Take(most).Select(x => x.At)];
    }
}
