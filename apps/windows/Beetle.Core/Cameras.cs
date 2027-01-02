namespace Beetle.Core;

/// <summary>Why there is no picture from this PC's camera.</summary>
public enum CameraTrouble
{
    /// <summary>Windows keeps apps from the camera (Settings, Privacy and security, Camera).</summary>
    Refused,
    NotFound,
    InUse,
    Unplugged,
    /// <summary>It ran and then stopped by itself.</summary>
    Stopped,
    Failed,
    /// <summary>Not the camera: this PC's screen, which goes in its place.</summary>
    NotShared,
}

public sealed class CameraException(CameraTrouble trouble, Exception? inner = null) : Exception(trouble.ToString(), inner)
{
    public CameraTrouble Trouble { get; } = trouble;

    public static string Words(CameraTrouble t) => t switch
    {
        CameraTrouble.Refused => "Beetle can’t use your camera.",
        CameraTrouble.NotFound => "No camera was found.",
        CameraTrouble.InUse => "Your camera is in use by another app.",
        CameraTrouble.Unplugged => "Your camera was unplugged.",
        CameraTrouble.Stopped => "Your camera stopped.",
        CameraTrouble.NotShared => "Your screen could not be shared.",
        _ => "Your camera could not be started.",
    };
}

public sealed record CameraInfo(string Id, string Name);

/// <summary>One picture as cameras give it: brightness for each pixel, colour for each four. Only valid during the call it is handed to.</summary>
public readonly ref struct Nv12(ReadOnlySpan<byte> y, int yStride, ReadOnlySpan<byte> uv, int uvStride, int width, int height)
{
    public readonly ReadOnlySpan<byte> Y = y;
    public readonly int YStride = yStride;
    public readonly ReadOnlySpan<byte> Uv = uv;
    public readonly int UvStride = uvStride;
    public readonly int Width = width, Height = height;

    /// <summary>What a call sends at most of a camera, and of a screen, where words are to be read.</summary>
    public const int MaxWidth = 1280, MaxHeight = 720, ScreenWidth = 1920, ScreenHeight = 1080;

    public static int Bytes(int width, int height) => width * height + width * (height / 2);

    /// <summary>The largest even size with the shape of the picture that a call can send. Upright pictures are sent upright.</summary>
    public static (int Width, int Height) Fit(int width, int height, int wide = MaxWidth, int high = MaxHeight)
    {
        if (width <= 0 || height <= 0) return (0, 0);
        var (w, h) = width >= height ? (wide, high) : (high, wide);
        var scale = Math.Min(1.0, Math.Min((double)w / width, (double)h / height));
        static int Even(double v) => Math.Max(2, (int)Math.Round(v / 2) * 2);
        return (Even(width * scale), Even(height * scale));
    }

    /// <summary>Written tightly into <paramref name="to"/> at this size, each pixel the average of what it covers.</summary>
    public Nv12 Into(Span<byte> to, int width, int height)
    {
        var y = to[..(width * height)];
        var uv = to.Slice(width * height, width * (height / 2));
        if (width == Width && height == Height)
        {
            for (var row = 0; row < height; row++) Y.Slice(row * YStride, width).CopyTo(y[(row * width)..]);
            for (var row = 0; row < height / 2; row++) Uv.Slice(row * UvStride, width).CopyTo(uv[(row * width)..]);
        }
        else
        {
            Scale(Y, YStride, Width, Height, y, width, height, 1);
            Scale(Uv, UvStride, Width / 2, Height / 2, uv, width / 2, height / 2, 2);
        }
        return new Nv12(y, width, uv, width, width, height);
    }

    private static void Scale(ReadOnlySpan<byte> from, int stride, int fw, int fh, Span<byte> to, int width, int height, int channels)
    {
        var at = 0;
        for (var row = 0; row < height; row++)
        {
            var top = (int)((long)row * fh / height);
            var bottom = Math.Max(top + 1, (int)((long)(row + 1) * fh / height));
            for (var col = 0; col < width; col++)
            {
                var left = (int)((long)col * fw / width);
                var right = Math.Max(left + 1, (int)((long)(col + 1) * fw / width));
                var count = (right - left) * (bottom - top);
                for (var c = 0; c < channels; c++)
                {
                    var sum = count / 2;
                    for (var y = top; y < bottom; y++)
                    {
                        var line = from.Slice(y * stride, fw * channels);
                        for (var x = left; x < right; x++) sum += line[x * channels + c];
                    }
                    to[at++] = (byte)(sum / count);
                }
            }
        }
    }

    /// <summary>Every <paramref name="step"/>th pixel as blue, green, red and 255 (BT.601, as calls read it).</summary>
    public void ToBgra(int step, Span<byte> to)
    {
        int width = Width / step, height = Height / step, at = 0;
        for (var row = 0; row < height; row++)
        {
            var luma = Y.Slice(row * step * YStride, Width);
            var chroma = Uv.Slice(row * step / 2 * UvStride, Width);
            for (var col = 0; col < width; col++)
            {
                var x = col * step;
                int c = 298 * (luma[x] - 16) + 128, d = chroma[x & ~1] - 128, e = chroma[x | 1] - 128;
                to[at] = Clamp((c + 516 * d) >> 8);
                to[at + 1] = Clamp((c - 100 * d - 208 * e) >> 8);
                to[at + 2] = Clamp((c + 409 * e) >> 8);
                to[at + 3] = 255;
                at += 4;
            }
        }
    }

    /// <summary>The other way: a picture in blue, green, red and anything, of an even size, written tightly into <paramref name="to"/>.</summary>
    public static Nv12 OfBgra(ReadOnlySpan<byte> from, int stride, int width, int height, Span<byte> to)
    {
        var luma = to[..(width * height)];
        var chroma = to.Slice(width * height, width * (height / 2));
        for (var row = 0; row < height; row++)
        {
            var line = from.Slice(row * stride, width * 4);
            var y = luma.Slice(row * width, width);
            for (var x = 0; x < y.Length; x++) y[x] = (byte)((25 * line[x * 4] + 129 * line[x * 4 + 1] + 66 * line[x * 4 + 2] + 4224) >> 8);
        }
        for (var row = 0; row < height / 2; row++)
        {
            var one = from.Slice(row * 2 * stride, width * 4);
            var two = from.Slice((row * 2 + 1) * stride, width * 4);
            var uv = chroma.Slice(row * width, width);
            for (var x = 0; x + 1 < uv.Length; x += 2)
            {
                var at = x * 4;
                int b = one[at] + one[at + 4] + two[at] + two[at + 4], g = one[at + 1] + one[at + 5] + two[at + 1] + two[at + 5], r = one[at + 2] + one[at + 6] + two[at + 2] + two[at + 6];
                uv[x] = (byte)((112 * b - 74 * g - 38 * r + 131584) >> 10);
                uv[x + 1] = (byte)((112 * r - 94 * g - 18 * b + 131584) >> 10);
            }
        }
        return new Nv12(luma, width, chroma, width, width, height);
    }

    private static byte Clamp(int v) => (byte)Math.Clamp(v, 0, 255);
}

/// <summary>
/// The newest picture of one camera, between the thread it comes on and the one that draws it. One buffer is written
/// over again and again; a picture nobody drew in time is lost.
/// </summary>
public sealed class VideoFeed
{
    /// <summary>Somebody's screen: shown whole, with nothing cut off.</summary>
    public bool Screen { get; init; }

    /// <summary>Your own camera is drawn small, about this wide.</summary>
    private const int OwnWidth = 426;
    private readonly object _lock = new();
    private byte[] _pixels = [];
    private long _at;

    /// <summary>On the thread the picture came on: ask the window's thread to draw, and return.</summary>
    public event Action? Came;
    public int Count { get; private set; }
    /// <summary>How long ago the last picture came. A camera that is on and sends nothing has too poor a connection.</summary>
    public TimeSpan Age => Interlocked.Read(ref _at) is var at and not 0 ? TimeSpan.FromMilliseconds(Environment.TickCount64 - at) : TimeSpan.MaxValue;

    /// <summary>A picture in blue, green, red and 255. <paramref name="turn"/>: how far it is to be turned clockwise to stand upright.</summary>
    public void Put(ReadOnlySpan<byte> bgra, int width, int height, int stride, int turn = 0)
    {
        var row = width * 4;
        if (width <= 0 || height <= 0 || stride < row || bgra.Length < stride * (height - 1) + row) return;
        lock (_lock)
        {
            Size(width, height, turn);
            if (stride == row) bgra[..(row * height)].CopyTo(_pixels);
            else for (var y = 0; y < height; y++) bgra.Slice(y * stride, row).CopyTo(_pixels.AsSpan(y * row));
        }
        Came?.Invoke();
    }

    /// <summary>The camera's own picture, as small as it is drawn.</summary>
    public void PutOwn(Nv12 p)
    {
        var step = Math.Max(1, (p.Width + OwnWidth / 2) / OwnWidth);
        if (p.Width / step <= 0 || p.Height / step <= 0) return;
        lock (_lock) { Size(p.Width / step, p.Height / step, 0); p.ToBgra(step, _pixels); }
        Came?.Invoke();
    }

    private void Size(int width, int height, int turn)
    {
        if (_pixels.Length < width * height * 4) _pixels = GC.AllocateUninitializedArray<byte>(width * height * 4);
        (Width, Height, Turn) = (width, height, turn);
        Interlocked.Exchange(ref _at, Environment.TickCount64);
        Count++;
    }
    public int Width { get; private set; }
    public int Height { get; private set; }
    public int Turn { get; private set; }

    /// <summary>Forgets the picture, so that a camera turned on again does not start with an old one.</summary>
    public void Clear() { lock (_lock) { (Width, Height, Turn) = (0, 0, 0); Interlocked.Exchange(ref _at, 0); } Came?.Invoke(); }

    public delegate void Reader(byte[] bgra, int width, int height, int turn);
    /// <summary>Hands the newest picture over; the array is not to be kept. False: there is none.</summary>
    public bool Read(Reader to) { lock (_lock) { if (Width == 0) return false; to(_pixels, Width, Height, Turn); return true; } }
}

/// <summary>This PC's cameras. The app has the real ones.</summary>
public interface ICameras
{
    /// <summary>A picture of at most 1280 by 720, on any thread, one at a time.</summary>
    delegate void Frame(Nv12 picture);

    Task<List<CameraInfo>> All();
    /// <summary>Turns one on: this one, or the best one there is. <paramref name="gone"/>: it went away by itself, said once, on any thread. Throws <see cref="CameraException"/>.</summary>
    Task<ICameraOn> Open(string? id, Frame frame, Action<CameraTrouble> gone);
}

/// <summary>A camera that is on. Its light is off once <see cref="Stop"/> has finished, and no picture comes from it any more.</summary>
public interface ICameraOn
{
    string Id { get; }
    int Width { get; }
    int Height { get; }
    /// <summary>It looks away from the person: not shown as in a mirror.</summary>
    bool Back { get; }
    Task Stop();
}

/// <summary>One picture going out to a call's room: the camera's, or the screen's.</summary>
public interface IWayOut
{
    Task Publish(int width, int height);
    void Push(Nv12 picture);
    Task Unpublish();
}

/// <summary>The pictures of a call's room: everyone else's, and this PC's going out. What it says, it says on the window's thread.</summary>
public interface ICallSight : IWayOut
{
    /// <summary>What Silicon Ring calls this Beetle in the room.</summary>
    string Me { get; }
    event Action? Changed;
    /// <summary>Whose pictures there are now, one each: their screen while they show it, else their camera. Published, and not muted.</summary>
    IReadOnlyDictionary<string, VideoFeed> On { get; }
    IReadOnlyCollection<string> Talking { get; }
    /// <summary>This PC's screen going out. The camera goes by this itself.</summary>
    IWayOut Screen { get; }
    /// <summary>How large somebody's picture is drawn, so that no more of it is sent than is seen. Nothing: it is not on screen.</summary>
    void Drawn(string who, int width, int height);
}

/// <summary>
/// Your camera in one call, or your screen, which goes the same way. It is on only while the person wants it on: nobody
/// else can turn it on. One place holds the camera, and every way out (off, hung up, moved away, a dropped connection, a mistake halfway) stops it there, so that
/// its light goes off. Changes are made one at a time, and what is asked for meanwhile is done next.
/// </summary>
public sealed class CallCamera(ICameras cameras, string? choice)
{
    private readonly SynchronizationContext? _context = SynchronizationContext.Current;
    private ICameraOn? _on;
    private IWayOut? _room, _out;
    private volatile IWayOut? _to;
    private string? _choice = choice, _next;
    private volatile int _turn;
    private bool _over;
    private Task? _busy;
    private Task _stopping = Task.CompletedTask;

    /// <summary>What the person sees of themself.</summary>
    public VideoFeed Own { get; } = new();
    /// <summary>Their choice.</summary>
    public bool Wanted { get; private set; }
    /// <summary>The camera is really on.</summary>
    public bool Live => _on is not null;
    public bool Back => _on?.Back == true;
    public string? Id => _on?.Id;

    public event Action? Changed;
    /// <summary>It is off, or the one chosen could not be used, and why.</summary>
    public event Action<CameraTrouble>? Failed;
    /// <summary>Another camera is used from now on.</summary>
    public event Action<string>? Chosen;

    private bool May => Wanted && !_over && _room is not null;

    public Task Want(bool on)
    {
        if (_over || Wanted == on) return _busy ?? Task.CompletedTask;
        Wanted = on;
        _next = null;
        if (!on) Release();
        Changed?.Invoke();
        return Settle();
    }

    /// <summary>Another of this PC's cameras in place of the one that is on.</summary>
    public Task Use(string id)
    {
        if (_on is null || _over || _on.Id == id) return Task.CompletedTask;
        _next = id;
        return Settle();
    }

    /// <summary>The one to start with the next time.</summary>
    public void Choose(string id) { if (_on is null) _choice = id; }

    /// <summary>The call's sound is on in this room: only now may the camera start.</summary>
    public Task Joined(IWayOut room) { if (_over) return Task.CompletedTask; _room = room; return Settle(); }

    /// <summary>That room is gone. The next one starts the camera again, if it is still wanted.</summary>
    public void Left() { if (_room is null) return; _room = _out = null; Release(); Changed?.Invoke(); }

    /// <summary>The call is over here. Finished: the camera is off, whatever was on its way.</summary>
    public async Task End()
    {
        if (!_over)
        {
            _over = true;
            Wanted = false;
            _room = _out = null;
            Release();
            Changed?.Invoke();
        }
        if (_busy is { } busy) await busy;
        await _stopping;
    }

    // The light goes off here, at once, whatever else is still on its way.
    private void Release()
    {
        _turn++;
        _to = null;
        if (_on is { } on) { _on = null; _stopping = Off(_stopping, on); }
        Own.Clear();
    }
    private static async Task Off(Task before, ICameraOn on) { var off = on.Stop(); await before; await off; }

    private Task Settle()
    {
        if (_busy is { IsCompleted: false }) return _busy;
        return _busy = Work();
    }

    private async Task Work()
    {
        for (;;)
        {
            if (May && _on is not null && _out == _room) { if (_next is null) return; await Swap(); }
            else if (_out is not null || _on is not null) await TakeOut();
            else if (May) await Start();
            else return;
        }
    }

    private Task<ICameraOn> Open(string? id, int turn) => cameras.Open(id, p =>
    {
        if (turn != _turn) return;
        Own.PutOwn(p);
        _to?.Push(p);
    }, trouble => { if (_context is null) Gone(turn, trouble); else _context.Post(_ => Gone(turn, trouble), null); });

    private async Task Start()
    {
        var turn = ++_turn;
        var room = _room!;
        bool Stale() => turn != _turn || room != _room || !May;
        ICameraOn? got = null;
        try
        {
            await _stopping;
            if (Stale()) return;
            got = await Open(_choice, turn);
            if (Stale()) return;
            var on = _on = got;                     // from here on Release stops it
            got = null;
            Changed?.Invoke();                      // their own picture, before anyone else has it
            _out = room;
            await room.Publish(on.Width, on.Height);
            if (!Stale()) { _to = room; Changed?.Invoke(); }
        }
        catch (Exception e) when (e is not OutOfMemoryException)
        {
            if (Stale()) return;                    // off, or gone, while it started: no trouble of theirs
            GiveUp(e);
        }
        finally { if (got is not null) _stopping = Off(_stopping, got); }
    }

    // The room has it no more. A room that is gone let go of it by itself.
    private async Task TakeOut()
    {
        var was = _out;
        if (_on is not null) { Release(); Changed?.Invoke(); }
        _out = null;
        if (was is not null && was == _room) { try { await was.Unpublish(); } catch (Exception e) when (e is not OutOfMemoryException) { /* the room is going */ } }
        await _stopping;
    }

    // The old one goes first: two at once is more than some PCs can do. One that can't be used gives the old one back.
    private async Task Swap()
    {
        var (to, before, room) = (_next!, _on!, _room!);
        _next = null;
        var turn = ++_turn;
        bool Stale() => turn != _turn || room != _room || !May;
        CameraTrouble? trouble = null;
        ICameraOn? got = null;
        _on = null;
        try
        {
            await (_stopping = Off(_stopping, before));
            if (Stale()) return;
            try { got = await Open(to, turn); }
            catch (CameraException e) { if (Stale()) return; trouble = e.Trouble; got = await Open(before.Id, turn); }
            if (Stale()) return;
            _on = got;
            got = null;
            _to = room;
            if (trouble is null) { _choice = to; Chosen?.Invoke(to); }
        }
        catch (Exception e) when (e is not OutOfMemoryException) { if (!Stale()) GiveUp(e); return; }
        finally { if (got is not null) _stopping = Off(_stopping, got); }
        Changed?.Invoke();
        if (trouble is { } t) Failed?.Invoke(t);
    }

    private void GiveUp(Exception e)
    {
        Release();
        Wanted = false;
        Changed?.Invoke();
        Failed?.Invoke((e as CameraException)?.Trouble ?? CameraTrouble.Failed);
    }

    // Unplugged, or taken by Windows or another app.
    private void Gone(int turn, CameraTrouble trouble)
    {
        if (turn != _turn || _over) return;
        Release();
        Wanted = false;
        Changed?.Invoke();
        Failed?.Invoke(trouble);
        _ = Settle();
    }
}

/// <summary>Where the pictures of a call go.</summary>
public static class Tiling
{
    /// <summary>
    /// Even tiles for this many people, a gap apart, with as much room for a face as they can have: the largest square in
    /// one wins. Below the least height they keep that, and the rest is scrolled to.
    /// </summary>
    public static (int Columns, double Width, double Height, bool Scrolls) Tiles(int n, double w, double h, double gap = 8, double least = 120)
    {
        n = Math.Max(1, n);
        var best = (Columns: 1, Width: w, Height: h);
        var most = -1.0;
        for (var cols = 1; cols <= n; cols++)
        {
            var rows = (n + cols - 1) / cols;
            var (tw, th) = ((w - gap * (cols - 1)) / cols, (h - gap * (rows - 1)) / rows);
            if (Math.Min(tw, th) > most + 0.5) { most = Math.Min(tw, th); best = (cols, tw, th); }
        }
        if (best.Height >= least) return (best.Columns, Math.Floor(best.Width), Math.Floor(best.Height), false);
        var columns = Math.Clamp((int)((w + gap) / (least * 4 / 3 + gap)), 1, n);
        return (columns, Math.Floor((w - gap * (columns - 1)) / columns), least, (n + columns - 1) / columns * (least + gap) - gap > h);
    }

    /// <summary>The corner a picture was let go nearest to.</summary>
    public static (bool Bottom, bool Right) Corner(double left, double top, double w, double h, double wide, double high) => (top + h / 2 > high / 2, left + w / 2 >= wide / 2);
}
