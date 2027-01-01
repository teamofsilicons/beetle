using System.Diagnostics;
using System.Runtime.InteropServices;

namespace Beetle.App.Sys;

/// <summary>This PC's screens for a call: the one that was chosen, whole and with the mouse on it, at most 1920 by 1080 and 15 a second.</summary>
public sealed class Screens : ICameras
{
    internal const int PerSecond = 15;
    private sealed record One(string Id, Win.RECT At, bool Main);

    private static List<One> Now()
    {
        var all = new List<One>();
        Win.EnumDisplayMonitors(0, 0, (IntPtr m, IntPtr _, ref Win.RECT _, IntPtr _) =>
        {
            var i = new Win.MONITORINFO { Size = Marshal.SizeOf<Win.MONITORINFO>() };
            if (Win.GetMonitorInfoW(m, ref i) && i.Monitor is { W: > 1, H: > 1 }) all.Add(new(i.Device, i.Monitor, (i.Flags & 1) != 0));
            return true;
        }, 0);
        return [.. all.OrderBy(o => !o.Main).ThenBy(o => o.At.L).ThenBy(o => o.At.T)];
    }

    public Task<List<CameraInfo>> All()
    {
        var all = Now();
        return Task.FromResult(all.Select((o, n) => new CameraInfo(o.Id, all.Count == 1 ? "Share this screen" : $"{(o.Main ? "Main screen" : $"Screen {n + 1}")} ({o.At.W} × {o.At.H})")).ToList());
    }

    public async Task<ICameraOn> Open(string? id, ICameras.Frame frame, Action<CameraTrouble> gone)
    {
        // Never another one than they chose.
        var it = Now().FirstOrDefault(o => o.Id == id) ?? throw new CameraException(CameraTrouble.NotFound);
        var film = new Film(it, frame, gone);
        // (The first picture first: a screen that Windows does not show is said at once.)
        if (await Task.Run(film.First)) { film.Start(); return film; }
        film.Dispose();
        throw new CameraException(CameraTrouble.Failed);
    }

    /// <summary>
    /// One screen, copied as Windows draws it. A picture goes out when something on it changed, and the last one again
    /// every second: for whoever comes on later, and for one who missed it.
    /// </summary>
    private sealed class Film(One it, ICameras.Frame frame, Action<CameraTrouble> gone) : ICameraOn, IDisposable
    {
        private readonly object _lock = new();
        private readonly ManualResetEventSlim _stop = new();
        private readonly TaskCompletionSource _ended = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private IntPtr _dc, _bitmap, _before, _bits;
        private Win.RECT _at = it.At;
        private (int W, int H) _size;
        private byte[] _last = [], _ready = [];
        private bool _over;

        public string Id => it.Id;
        public int Width { get; } = Nv12.Fit(it.At.W, it.At.H, Nv12.ScreenWidth, Nv12.ScreenHeight).Width;
        public int Height { get; } = Nv12.Fit(it.At.W, it.At.H, Nv12.ScreenWidth, Nv12.ScreenHeight).Height;
        public bool Back => true;                           // not as in a mirror

        public bool First() => Copy() && Changed();

        public void Start() => new Thread(Run) { IsBackground = true, Name = "Beetle: the screen in a call" }.Start();

        private void Run()
        {
            try
            {
                var (sent, looked, missing) = (0L, Stopwatch.GetTimestamp(), 0);
                while (!_stop.IsSet)
                {
                    var began = Stopwatch.GetTimestamp();
                    // It can be turned, made larger, or pulled out; for a moment it is gone while Windows changes something.
                    if (Stopwatch.GetElapsedTime(looked) > TimeSpan.FromSeconds(1))
                    {
                        looked = began;
                        var now = Now().FirstOrDefault(o => o.Id == it.Id);
                        if (now is not null) (_at, missing) = (now.At, 0);
                        else if (++missing > 4) { if (!Over()) gone(CameraTrouble.Unplugged); return; }
                    }
                    // While Windows asks for a password or is locked there is nothing to copy: the last one stays.
                    var anew = sent == 0 || Copy() && Changed();
                    if (anew || Stopwatch.GetElapsedTime(sent) > TimeSpan.FromSeconds(1)) { Hand(); sent = began; }
                    _stop.Wait(Math.Max(1, 1000 / PerSecond - (int)Stopwatch.GetElapsedTime(began).TotalMilliseconds));
                }
            }
            finally { Dispose(); _ended.TrySetResult(); }
        }

        private bool Copy()
        {
            var size = Nv12.Fit(_at.W, _at.H, Nv12.ScreenWidth, Nv12.ScreenHeight);
            var screen = Win.GetDC(0);
            if (screen == 0) return false;
            try
            {
                if (size != _size && !Canvas(screen, size)) return false;
                var (w, h) = size;
                // (Without CAPTUREBLT: with it the mouse flickers on the screen itself, and Windows' own drawing has every window in it.)
                const uint copy = 0x00CC0020;
                if (!(w == _at.W && h == _at.H ? Win.BitBlt(_dc, 0, 0, w, h, screen, _at.L, _at.T, copy) : Win.StretchBlt(_dc, 0, 0, w, h, screen, _at.L, _at.T, _at.W, _at.H, copy))) return false;
                Mouse_(w, h);
                return Win.GdiFlush();
            }
            finally { Win.ReleaseDC(0, screen); }
        }

        private bool Canvas(IntPtr screen, (int W, int H) size)
        {
            Free();
            var info = new Win.BITMAPINFO { Size = 40, Width = size.W, Height = -size.H, Planes = 1, Bits = 32 };     // (negative: its first row is the top one)
            _dc = Win.CreateCompatibleDC(screen);
            _bitmap = Win.CreateDIBSection(_dc, ref info, 0, out _bits, 0, 0);
            if (_dc == 0 || _bitmap == 0 || _bits == 0) { Free(); return false; }
            _before = Win.SelectObject(_dc, _bitmap);
            // Made smaller evenly, so that words stay readable.
            Win.SetStretchBltMode(_dc, 4);
            Win.SetBrushOrgEx(_dc, 0, 0, 0);
            _size = size;
            return true;
        }

        private void Mouse_(int w, int h)
        {
            var c = new Win.CURSORINFO { Size = Marshal.SizeOf<Win.CURSORINFO>() };
            if (!Win.GetCursorInfo(ref c) || c.Flags != 1 || c.Cursor == 0 || c.At.X < _at.L || c.At.X >= _at.R || c.At.Y < _at.T || c.At.Y >= _at.B) return;
            if (!Win.GetIconInfo(c.Cursor, out var i)) return;
            if (i.Mask != 0) Win.DeleteObject(i.Mask);
            if (i.Colour != 0) Win.DeleteObject(i.Colour);
            Win.DrawIconEx(_dc, (int)((long)(c.At.X - _at.L) * w / _at.W) - i.X, (int)((long)(c.At.Y - _at.T) * h / _at.H) - i.Y, c.Cursor, 0, 0, 0, 0, 3);
        }

        /// <summary>Whether it is another picture than the last one. Then it is made ready to go.</summary>
        private unsafe bool Changed()
        {
            var (w, h) = _size;
            var now = new ReadOnlySpan<byte>((void*)_bits, w * h * 4);
            if (now.SequenceEqual(_last)) return false;
            if (_last.Length != now.Length) (_last, _ready) = (new byte[now.Length], new byte[Nv12.Bytes(w, h)]);
            now.CopyTo(_last);
            Nv12.OfBgra(_last, w * 4, w, h, _ready);
            return true;
        }

        private void Hand()
        {
            var (w, h) = _size;
            lock (_lock) if (!_over && _ready.Length == Nv12.Bytes(w, h)) frame(new Nv12(_ready.AsSpan(0, w * h), w, _ready.AsSpan(w * h), w, w, h));
        }

        private bool Over() { lock (_lock) { var was = _over; _over = true; return was; } }

        public Task Stop() { Over(); _stop.Set(); return _ended.Task; }

        private void Free()
        {
            if (_before != 0) Win.SelectObject(_dc, _before);
            if (_bitmap != 0) Win.DeleteObject(_bitmap);
            if (_dc != 0) Win.DeleteDC(_dc);
            (_dc, _bitmap, _before, _bits, _size) = (0, 0, 0, 0, default);
        }
        public void Dispose() => Free();
    }
}
