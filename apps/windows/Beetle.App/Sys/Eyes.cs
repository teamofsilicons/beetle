using System.Diagnostics;
using System.Runtime.InteropServices;
using Windows.Devices.Enumeration;
using Windows.Graphics.Imaging;
using Windows.Media.Capture;
using Windows.Media.Capture.Frames;
using Windows.Media.MediaProperties;
using WinRT;

namespace Beetle.App.Sys;

/// <summary>This PC's cameras for a call, through Windows.Media.Capture: pictures of at most 1280 by 720, at most 30 a second.</summary>
public sealed class Eyes : ICameras
{
    public async Task<List<CameraInfo>> All()
    {
        try { return (await DeviceInformation.FindAllAsync(DeviceClass.VideoCapture)).Where(d => d.IsEnabled).Select(d => new CameraInfo(d.Id, d.Name)).ToList(); }
        catch (Exception e) when (e is COMException or InvalidOperationException) { return []; }
    }

    public async Task<ICameraOn> Open(string? id, ICameras.Frame frame, Action<CameraTrouble> gone) => await Eye.Open(id, frame, gone);

    /// <summary>What Windows' errors about cameras mean.</summary>
    public static CameraTrouble Meaning(int hresult) => unchecked((uint)hresult) switch
    {
        0x80070005 => CameraTrouble.Refused,                                                    // access denied
        0xC00DABE0 or 0xC00D3EA2 or 0x80070002 or 0x80070490 => CameraTrouble.NotFound,          // no such camera, or it went away
        0xC00D3704 or 0xC00D3EA3 or 0x80070020 or 0x800700AA => CameraTrouble.InUse,             // taken, or busy
        _ => CameraTrouble.Failed,
    };

    /// <summary>
    /// How far a format is from 1280 by 720 at 30 a second: the smallest is the best, null can't be used. Speed first
    /// (many cameras send 720p uncompressed at 10 a second only), then size, then shape, then the work of reading it.
    /// </summary>
    public static double? Far(string subtype, int width, int height, double rate)
    {
        double? work = subtype.ToUpperInvariant() switch { "NV12" => 0, "YUY2" or "UYVY" or "YV12" or "I420" or "IYUV" => 0.02, "MJPG" => 0.05, "RGB24" or "RGB32" or "ARGB32" or "BGRA8" => 0.1, _ => null };
        if (width <= 0 || height <= 0) return null;
        return work + Math.Max(0, 29 - rate) / 30 * 4 + Math.Max(0, rate - 31) / 30 * 0.1 + Math.Abs(Math.Log2(width * height / (1280.0 * 720))) + Math.Abs(Math.Log2((double)width / height / (16.0 / 9))) * 0.5;
    }

    private sealed class Eye : ICameraOn
    {
        // One at a time in this app: the next is opened only after the one before has let go of the camera.
        private static readonly SemaphoreSlim Turn = new(1, 1);
        private static readonly Guid Access = new("5B0D3235-4DBA-4D44-865E-8F1D0E4FD04D");

        private readonly object _lock = new();
        private readonly ICameras.Frame _frame;
        private readonly Action<CameraTrouble> _gone;
        private MediaCapture? _capture;
        private MediaFrameReader? _reader;
        private DeviceWatcher? _watcher;
        private byte[] _small = [];
        private long _next;
        private bool _running, _over;
        private Task? _stopping;

        public string Id { get; private set; } = "";
        public int Width { get; private set; }
        public int Height { get; private set; }
        public bool Back { get; private set; }

        private Eye(ICameras.Frame frame, Action<CameraTrouble> gone) => (_frame, _gone) = (frame, gone);

        public static async Task<ICameraOn> Open(string? id, ICameras.Frame frame, Action<CameraTrouble> gone)
        {
            if (Privacy.Denied("webcam")) throw new CameraException(CameraTrouble.Refused);
            await Turn.WaitAsync();
            var eye = new Eye(frame, gone);
            try { await eye.Start(id); return eye; }
            catch (Exception e) { await eye.Stop(); throw e as CameraException ?? new CameraException(Why(e), e); }
        }

        private static CameraTrouble Why(Exception e)
        {
            if (e is CameraException c) return c.Trouble;
            if (e is UnauthorizedAccessException) return CameraTrouble.Refused;
            if (Meaning(e.HResult) is var known and not CameraTrouble.Failed) return known;
            // Some drivers have a number of their own for it while Windows keeps apps from the camera.
            try { return DeviceAccessInformation.CreateFromDeviceClass(DeviceClass.VideoCapture).CurrentStatus is DeviceAccessStatus.DeniedByUser or DeviceAccessStatus.DeniedBySystem ? CameraTrouble.Refused : CameraTrouble.Failed; }
            catch (Exception x) when (x is COMException or InvalidOperationException or UnauthorizedAccessException) { return CameraTrouble.Failed; }
        }

        private async Task Start(string? id)
        {
            var all = (await DeviceInformation.FindAllAsync(DeviceClass.VideoCapture)).Where(d => d.IsEnabled).ToList();
            // The one they chose; else the one that faces them, Windows' own choice, or any.
            var it = all.FirstOrDefault(d => d.Id == id) ?? all.FirstOrDefault(d => d.EnclosureLocation?.Panel == Windows.Devices.Enumeration.Panel.Front) ?? all.FirstOrDefault(d => d.IsDefault) ?? all.FirstOrDefault() ?? throw new CameraException(CameraTrouble.NotFound);
            (Id, Back) = (it.Id, it.EnclosureLocation?.Panel == Windows.Devices.Enumeration.Panel.Back);
            try { await Run(MediaCaptureSharingMode.ExclusiveControl); }
            catch (Exception e) when (Why(e) is not (CameraTrouble.Refused or CameraTrouble.NotFound))
            {
                // Another app has it and sets its size and speed: the pictures it gets are taken as they are.
                await Release();
                await Run(MediaCaptureSharingMode.SharedReadOnly);
            }
            lock (_lock) _running = true;
            Watch();
        }

        private async Task Run(MediaCaptureSharingMode how)
        {
            var c = _capture = new MediaCapture();
            await c.InitializeAsync(new MediaCaptureInitializationSettings { VideoDeviceId = Id, SharingMode = how, MemoryPreference = MediaCaptureMemoryPreference.Cpu, StreamingCaptureMode = StreamingCaptureMode.Video });
            c.Failed += (_, _) => Went(CameraTrouble.Stopped);
            var source = c.FrameSources.Values.Where(s => s.Info.SourceKind == MediaFrameSourceKind.Color).OrderBy(s => s.Info.MediaStreamType == MediaStreamType.VideoRecord ? 0 : 1).FirstOrDefault() ?? throw new CameraException(CameraTrouble.NotFound);
            if (how == MediaCaptureSharingMode.ExclusiveControl && source.SupportedFormats
                    .Select(f => (Format: f, Far: f.VideoFormat is { } v && f.FrameRate is { Denominator: > 0 } r ? Far(f.Subtype, (int)v.Width, (int)v.Height, (double)r.Numerator / r.Denominator) : null))
                    .Where(f => f.Far is not null).OrderBy(f => f.Far).Select(f => f.Format).FirstOrDefault() is { } best) await source.SetFormatAsync(best);
            var now = source.CurrentFormat?.VideoFormat;
            (Width, Height) = Nv12.Fit((int)(now?.Width ?? Nv12.MaxWidth), (int)(now?.Height ?? Nv12.MaxHeight));
            var reader = _reader = await c.CreateFrameReaderAsync(source, MediaEncodingSubtypes.Nv12);
            reader.AcquisitionMode = MediaFrameReaderAcquisitionMode.Realtime;
            reader.FrameArrived += Came;
            var status = await reader.StartAsync();
            if (status != MediaFrameReaderStartStatus.Success) throw new CameraException(status switch { MediaFrameReaderStartStatus.DeviceNotAvailable => CameraTrouble.NotFound, MediaFrameReaderStartStatus.ExclusiveControlNotAvailable => CameraTrouble.InUse, _ => CameraTrouble.Failed });
        }

        private void Came(MediaFrameReader from, MediaFrameArrivedEventArgs _)
        {
            // Nothing may be thrown into Windows' own thread: a picture that can't be read is left out.
            try
            {
                lock (_lock)
                {
                    if (_over) return;
                    using var f = from.TryAcquireLatestFrame();
                    using var b = f?.VideoMediaFrame?.SoftwareBitmap;
                    if (b is not null && b.BitmapPixelFormat == BitmapPixelFormat.Nv12 && Due()) Hand(b);
                }
            }
            catch (Exception e) when (e is COMException or InvalidOperationException or ObjectDisposedException or ArgumentException or InvalidCastException) { }
        }

        // 30 a second, evenly, also from a faster camera. A quarter of a picture early is still this one.
        private bool Due()
        {
            var (now, apart) = (Stopwatch.GetTimestamp(), Stopwatch.Frequency / 30);
            if (now < _next - apart / 4) return false;
            _next = Math.Max(_next + apart, now);
            return true;
        }

        private unsafe void Hand(SoftwareBitmap bitmap)
        {
            using var buffer = bitmap.LockBuffer(BitmapBufferAccessMode.Read);
            using var reference = buffer.CreateReference();
            if (buffer.GetPlaneCount() < 2) return;
            var (y, uv) = (buffer.GetPlaneDescription(0), buffer.GetPlaneDescription(1));
            // The memory itself: IMemoryBufferByteAccess.GetBuffer, the one method after IUnknown's three. Called
            // directly, so that 30 pictures a second leave no wrappers behind.
            if (((IWinRTObject)reference).NativeObject.TryAs(Access, out nint access) < 0 || access == 0) return;
            try
            {
                byte* data;
                uint size;
                if (((delegate* unmanaged[Stdcall]<nint, byte**, uint*, int>)(*(void***)access)[3])(access, &data, &size) < 0) return;
                var all = new ReadOnlySpan<byte>(data, (int)size);
                // Whole pairs of pixels only.
                var p = new Nv12(all[y.StartIndex..], y.Stride, all[uv.StartIndex..], uv.Stride, y.Width & ~1, y.Height & ~1);
                var (w, h) = Nv12.Fit(p.Width, p.Height);
                if (w == p.Width && h == p.Height) { _frame(p); return; }
                if (_small.Length != Nv12.Bytes(w, h)) _small = new byte[Nv12.Bytes(w, h)];
                _frame(p.Into(_small, w, h));
            }
            finally { Marshal.Release(access); }
        }

        // Not every camera says that it was pulled out; the list of devices always does.
        private void Watch()
        {
            var w = _watcher = DeviceInformation.CreateWatcher(DeviceClass.VideoCapture);
            w.Added += (_, _) => { };                       // Removed comes only while these two are listened to as well
            w.Updated += (_, _) => { };
            w.Removed += (_, d) => { if (string.Equals(d.Id, Id, StringComparison.OrdinalIgnoreCase)) Went(CameraTrouble.Unplugged); };
            w.Start();
        }

        private void Went(CameraTrouble trouble)
        {
            lock (_lock) { if (_over || !_running) return; _over = true; }
            _gone(trouble);
        }

        public Task Stop() { lock (_lock) return _stopping ??= Task.Run(Off); }

        private async Task Off()
        {
            try { _watcher?.Stop(); } catch (Exception e) when (e is COMException or InvalidOperationException) { }
            try { await Release(); }
            finally
            {
                lock (_lock) _over = true;                  // waits for a picture still being handed over
                Turn.Release();
            }
        }

        private async Task Release()
        {
            var (reader, capture) = (_reader, _capture);
            (_reader, _capture) = (null, null);
            if (reader is not null)
            {
                reader.FrameArrived -= Came;
                try { await reader.StopAsync(); } catch (Exception e) when (e is COMException or InvalidOperationException) { /* the camera is gone already */ }
                lock (_lock) reader.Dispose();
            }
            capture?.Dispose();
        }
    }
}
