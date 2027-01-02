namespace Beetle.Core;

/// <summary>Where a picture lies in a sticker's square, in the square's own pixels: dragged and zoomed there, then drawn the same (web/stickers.js).</summary>
public sealed class StickerFrame
{
    /// <summary>A sticker's picture, in pixels; it is shown at 160 points.</summary>
    public const int Side = 400;
    /// <summary>How far it can be zoomed in, from the whole of it.</summary>
    public const double Most = 4;

    private readonly double _w, _h;
    public double Zoom { get; private set; } = 1;
    /// <summary>The middle of the picture, from the middle of the square.</summary>
    public double X { get; private set; }
    public double Y { get; private set; }

    /// <param name="whole">A cut-out is shown whole; a photo fills the square.</param>
    public StickerFrame(double width, double height, bool whole)
    {
        (_w, _h) = (Math.Max(1, width), Math.Max(1, height));
        if (!whole) Zoom = Math.Min(Most, Math.Max(_w, _h) / Math.Min(_w, _h));
    }

    public (double X, double Y, double W, double H) Rect
    {
        get
        {
            var by = Side / Math.Max(_w, _h) * Zoom;
            return (Side / 2.0 + X - _w * by / 2, Side / 2.0 + Y - _h * by / 2, _w * by, _h * by);
        }
    }

    public void ZoomTo(double z) { Zoom = Math.Clamp(z, 1, Most); MoveTo(X, Y); }

    /// <summary>Some of it always stays in the square.</summary>
    public void MoveTo(double x, double y)
    {
        var (_, _, w, h) = Rect;
        static double Kept(double v, double l) { var far = (l + Side) / 2 - 40; return Math.Clamp(v, -far, far); }
        (X, Y) = (Kept(x, w), Kept(y, h));
    }
}

/// <summary>Taking a plain background out of a picture, as the web does (web/stickers.js clearBackground): Windows has nothing that tells what a picture is of.</summary>
public static class PlainBackground
{
    /// <summary>What runs in from the edges in the edges' own colour becomes clear, and the line around what is left soft. False, with nothing changed, when the edges are not of one colour or clear already.</summary>
    /// <param name="px">Four bytes a pixel, the last of them how solid it is.</param>
    public static bool Clear(byte[] px, int w, int h)
    {
        var edge = new List<int>(2 * (w + h));
        for (var x = 0; x < w; x++) { edge.Add(x); edge.Add((h - 1) * w + x); }
        for (var y = 1; y < h - 1; y++) { edge.Add(y * w); edge.Add(y * w + w - 1); }
        if (edge.Count(i => px[i * 4 + 3] < 128) > edge.Count / 5.0) return false;
        var middle = new int[3];
        for (var c = 0; c < 3; c++) middle[c] = edge.Select(i => px[i * 4 + c]).Order().ElementAt(edge.Count / 2);
        double Off(int i) { double a = px[i * 4] - middle[0], b = px[i * 4 + 1] - middle[1], c = px[i * 4 + 2] - middle[2]; return Math.Sqrt(a * a + b * b + c * c); }
        var todo = new Stack<int>(edge.Where(i => Off(i) < 48));
        if (todo.Count < edge.Count * 0.6) return false;
        var gone = new bool[w * h];
        foreach (var i in todo) gone[i] = true;
        void Look(int i) { if (!gone[i] && Off(i) < 48) { gone[i] = true; todo.Push(i); } }
        while (todo.TryPop(out var i))
        {
            var x = i % w;
            if (x > 0) Look(i - 1);
            if (x < w - 1) Look(i + 1);
            if (i >= w) Look(i - w);
            if (i < w * (h - 1)) Look(i + w);
        }
        for (var i = 0; i < w * h; i++)
        {
            if (gone[i]) { px[i * 4 + 3] = 0; continue; }
            var x = i % w;
            if ((x > 0 && gone[i - 1]) || (x < w - 1 && gone[i + 1]) || (i >= w && gone[i - w]) || (i < w * (h - 1) && gone[i + w])) px[i * 4 + 3] = (byte)Math.Min(px[i * 4 + 3], Math.Round(Math.Min(1, Off(i) / 120) * 255));
        }
        return true;
    }

    /// <summary>The part of it that is not clear.</summary>
    public static (int X, int Y, int W, int H) Ink(byte[] px, int w, int h)
    {
        var (l, t, r, b) = (w, h, -1, -1);
        for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 16) (l, t, r, b) = (Math.Min(l, x), Math.Min(t, y), Math.Max(r, x), Math.Max(b, y));
        return r < 0 ? (0, 0, w, h) : (l, t, r - l + 1, b - t + 1);
    }
}

/// <summary>Packs of one's own on Silicon DM, and the pack of a sticker somebody sent (server/stickers.js).</summary>
public static class StickerPacks
{
    private static string At(string pack) => $"/api/sticker-packs/{pack.Enc()}";
    private static async Task<StickerPack> Of(Task<J> ask) => new((await ask)["pack"]);

    /// <summary>A new sticker, in <paramref name="pack"/> or, without one, in a new pack of this name: Silicon DM has none without a sticker.</summary>
    /// <param name="once">The app's own name for this try, so one sent twice is made once.</param>
    public static Task<StickerPack> Make(Api api, byte[] png, string emoji, string once, string? pack, string name) =>
        Of(api.Upload($"{(pack is null ? "/api/sticker-packs" : At(pack) + "/stickers")}?emoji={emoji.Enc()}&once={once.Enc()}{(pack is null ? $"&name={name.Trim().Enc()}" : "")}", "image/png", "sticker.png", new MemoryStream(png)));
    public static Task<StickerPack> Get(Api api, string pack) => Of(api.Get(At(pack)));
    public static Task<StickerPack> Rename(Api api, string pack, string name) => Of(api.Patch(At(pack), J.Obj(("name", name.Trim()))));
    public static Task<StickerPack> TakeOut(Api api, string pack, string sticker) => Of(api.Delete($"{At(pack)}/stickers/{sticker.Enc()}"));
    public static Task Delete(Api api, string pack) => api.Delete(At(pack));
    public static Task<StickerPack> Add(Api api, string pack) => Of(api.Put($"/api/stickers/{pack.Enc()}", J.Obj()));
    public static Task TakeOff(Api api, string pack) => api.Delete($"/api/stickers/{pack.Enc()}");

    /// <summary>The pack a sticker somebody sent came from, where this Beetle can show it.</summary>
    public static string? From(Attachment? a, Features f) => f.StickerPacks ? a?.Sticker?.Pack.OrNull() : null;
}
