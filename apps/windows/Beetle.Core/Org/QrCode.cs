using System.Text;

namespace Beetle.Core.Org;

/// <summary>
/// A QR code for a short text, an invitation's link: drawn here, so the link goes to nobody to be drawn. Bytes, error correction M,
/// versions 1 to 12, up to 287 bytes (ISO/IEC 18004). The same squares as web/qr.js makes.
/// </summary>
public static class QrCode
{
    // Error correction bytes for each block, and blocks, by version.
    private static readonly int[] Per = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22], Blocks = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8];
    private static readonly Func<int, int, int>[] Masks = [(x, y) => (x + y) % 2, (_, y) => y % 2, (x, _) => x % 3, (x, y) => (x + y) % 3, (x, y) => (x / 3 + y / 2) % 2, (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];

    /// <summary>The bytes there is room for, error correction included.</summary>
    private static int Room(int v)
    {
        var n = (16 * v + 128) * v + 64;
        if (v >= 2) { var at = v / 7 + 2; n -= (25 * at - 10) * at - 55; if (v >= 7) n -= 36; }
        return n >> 3;
    }
    private static int Data(int v) => Room(v) - Per[v] * Blocks[v];

    // Arithmetic in GF(2^8), and the remainder that is the error correction of one block.
    private static int Times(int a, int b) { var z = 0; for (var i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >> 7) * 0x11d); z ^= ((b >> i) & 1) * a; } return z; }
    private static int[] Divisor(int n)
    {
        var all = new int[n];
        all[^1] = 1;
        for (int i = 0, root = 1; i < n; i++, root = Times(root, 2))
            for (var j = 0; j < n; j++) { all[j] = Times(all[j], root); if (j + 1 < n) all[j] ^= all[j + 1]; }
        return all;
    }
    private static int[] Remainder(IEnumerable<int> data, int[] by)
    {
        var left = new int[by.Length];
        foreach (var b in data)
        {
            var f = b ^ left[0];
            Array.Copy(left, 1, left, 0, left.Length - 1);
            left[^1] = 0;
            for (var i = 0; i < by.Length; i++) left[i] ^= Times(by[i], f);
        }
        return left;
    }

    private static List<int> Bytes(byte[] input, int v)
    {
        var bits = new List<int>();
        void Put(int value, int n) { for (var i = n - 1; i >= 0; i--) bits.Add((value >> i) & 1); }
        Put(4, 4);
        Put(input.Length, v < 10 ? 8 : 16);
        foreach (var b in input) Put(b, 8);
        var room = Data(v) * 8;
        Put(0, Math.Min(4, room - bits.Count));
        Put(0, (8 - bits.Count % 8) % 8);
        for (var pad = 0xec; bits.Count < room; pad ^= 0xec ^ 0x11) Put(pad, 8);
        var data = bits.Chunk(8).Select(c => c.Aggregate(0, (a, b) => a << 1 | b)).ToList();
        // In blocks, each with its own correction, then woven into each other.
        int n = Blocks[v], all = Room(v), shorter = n - all % n, size = all / n;
        var by = Divisor(Per[v]);
        var blocks = new List<List<int?>>();
        for (int i = 0, k = 0; i < n; i++)
        {
            var part = data.Skip(k).Take(size - Per[v] + (i < shorter ? 0 : 1)).ToList();
            k += part.Count;
            blocks.Add([.. part.Select(x => (int?)x), .. i < shorter ? new int?[] { null } : [], .. Remainder(part, by).Select(x => (int?)x)]);
        }
        return [.. Enumerable.Range(0, blocks[0].Count).SelectMany(i => blocks.Select(b => b[i])).OfType<int>()];
    }

    /// <summary>Its squares by row and column, true for dark. Null when the text is too long for one.</summary>
    public static bool[,]? Of(string text)
    {
        var input = Encoding.UTF8.GetBytes(text);
        var v = 1;
        while (v <= 12 && Data(v) * 8 < 4 + (v < 10 ? 8 : 16) + input.Length * 8) v++;
        if (v > 12) return null;
        var size = v * 4 + 17;
        bool[,] on = new bool[size, size], set = new bool[size, size];
        void Set(int x, int y, bool dark) => (on[y, x], set[y, x]) = (dark, true);
        for (var i = 0; i < size; i++) { Set(6, i, i % 2 == 0); Set(i, 6, i % 2 == 0); }
        foreach (var (cx, cy) in new[] { (3, 3), (size - 4, 3), (3, size - 4) })
            for (var dy = -4; dy <= 4; dy++) for (var dx = -4; dx <= 4; dx++)
            {
                var (far, x, y) = (Math.Max(Math.Abs(dx), Math.Abs(dy)), cx + dx, cy + dy);
                if (x >= 0 && x < size && y >= 0 && y < size) Set(x, y, far is not (2 or 4));
            }
        var marks = new List<int>();
        if (v > 1)
        {
            int n = v / 7 + 2, step = (v * 8 + n * 3 + 5) / (n * 4 - 4) * 2;
            for (var at = size - 7; marks.Count < n - 1; at -= step) marks.Insert(0, at);
            marks.Insert(0, 6);
        }
        var last = marks.Count - 1;
        for (var i = 0; i <= last; i++) for (var j = 0; j <= last; j++)
        {
            if (i == 0 && j == 0 || i == 0 && j == last || i == last && j == 0) continue;
            for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) Set(marks[i] + dx, marks[j] + dy, Math.Max(Math.Abs(dx), Math.Abs(dy)) != 1);
        }
        void Format(int mask)
        {
            var rem = mask;                                  // M is 00
            for (var i = 0; i < 10; i++) rem = rem << 1 ^ (rem >> 9) * 0x537;
            var bits = (mask << 10 | rem) ^ 0x5412;
            bool Bit(int i) => (bits >> i & 1) == 1;
            for (var i = 0; i <= 5; i++) Set(8, i, Bit(i));
            Set(8, 7, Bit(6)); Set(8, 8, Bit(7)); Set(7, 8, Bit(8));
            for (var i = 9; i < 15; i++) Set(14 - i, 8, Bit(i));
            for (var i = 0; i < 8; i++) Set(size - 1 - i, 8, Bit(i));
            for (var i = 8; i < 15; i++) Set(8, size - 15 + i, Bit(i));
            Set(8, size - 8, true);
        }
        Format(0);
        if (v >= 7)
        {
            var rem = v;
            for (var i = 0; i < 12; i++) rem = rem << 1 ^ (rem >> 11) * 0x1f25;
            var bits = v << 12 | rem;
            for (var i = 0; i < 18; i++) { int a = size - 11 + i % 3, b = i / 3; Set(a, b, (bits >> i & 1) == 1); Set(b, a, (bits >> i & 1) == 1); }
        }
        var bytes = Bytes(input, v);
        for (int right = size - 1, k = 0; right >= 1; right -= 2)
        {
            if (right == 6) right = 5;
            for (var i = 0; i < size; i++) for (var j = 0; j < 2; j++)
            {
                int x = right - j, y = (right + 1 & 2) == 0 ? size - 1 - i : i;
                if (set[y, x] || k >= bytes.Count * 8) continue;
                on[y, x] = (bytes[k >> 3] >> 7 - (k & 7) & 1) == 1;
                k++;
            }
        }
        void Flip(int mask) { for (var y = 0; y < size; y++) for (var x = 0; x < size; x++) if (!set[y, x] && Masks[mask](x, y) == 0) on[y, x] = !on[y, x]; }
        var (best, least) = (0, int.MaxValue);
        for (var m = 0; m < 8; m++) { Flip(m); Format(m); var n = Bad(on, size); if (n < least) (best, least) = (m, n); Flip(m); }
        Flip(best);
        Format(best);
        return on;
    }

    /// <summary>How hard it would be to read: long runs, blocks of one colour, what looks like a corner, and too much of one colour.</summary>
    private static int Bad(bool[,] on, int size)
    {
        int sum = 0, dark = 0;
        for (var way = 0; way < 2; way++) for (var l = 0; l < size; l++)
        {
            var line = string.Concat(Enumerable.Range(0, size).Select(i => (way == 0 ? on[l, i] : on[i, l]) ? '1' : '0'));
            for (int i = 0, n; i < size; i += n) { for (n = 1; i + n < size && line[i + n] == line[i]; n++) { } if (n >= 5) sum += n - 2; }
            foreach (var corner in new[] { "10111010000", "00001011101" }) for (var i = line.IndexOf(corner, StringComparison.Ordinal); i >= 0; i = line.IndexOf(corner, i + 1, StringComparison.Ordinal)) sum += 40;
        }
        for (var y = 0; y < size; y++) for (var x = 0; x < size; x++)
        {
            if (on[y, x]) dark++;
            if (x > 0 && y > 0 && on[y, x] == on[y - 1, x] && on[y, x] == on[y, x - 1] && on[y, x] == on[y - 1, x - 1]) sum += 3;
        }
        return sum + (int)Math.Floor(Math.Abs(dark * 20.0 / (size * size) - 10)) * 10;
    }
}
