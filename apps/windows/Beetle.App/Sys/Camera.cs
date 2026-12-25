using System.Runtime.InteropServices.WindowsRuntime;
using System.Windows.Media.Imaging;
using Beetle.App.Views;
using Windows.Graphics.Imaging;
using Windows.Media.Capture;
using Windows.Media.Capture.Frames;

namespace Beetle.App.Sys;

/// <summary>The PC's camera, for one photo. Nothing is kept until they press Use.</summary>
public static class CameraSheet
{
    public static async void Open(Action<string> took)
    {
        if (Privacy.Denied("webcam")) { Say.Line("Windows keeps the camera from apps now.", "Settings", () => Settings_.Open("ms-settings:privacy-webcam")); return; }
        var capture = new MediaCapture();
        MediaFrameReader? reader = null;
        var view = new Image { Stretch = Stretch.Uniform };
        var shot = (BitmapSource?)null;
        WriteableBitmap? live = null;
        var over = false;
        var on = Application.Current.Dispatcher;
        var foot = new Border();
        async void End() { over = true; if (reader is { } r) { await r.StopAsync(); r.Dispose(); } capture.Dispose(); }
        try
        {
            await capture.InitializeAsync(new MediaCaptureInitializationSettings { StreamingCaptureMode = StreamingCaptureMode.Video, MemoryPreference = MediaCaptureMemoryPreference.Cpu });
            var source = capture.FrameSources.Values.Where(s => s.Info.SourceKind == MediaFrameSourceKind.Color).OrderBy(s => s.Info.MediaStreamType == MediaStreamType.VideoRecord ? 0 : 1).FirstOrDefault() ?? throw new PcProblem("This PC has no camera.");
            // The sharpest up to full HD that still moves.
            if (source.SupportedFormats.Where(f => f.VideoFormat.Width <= 1920 && f.FrameRate.Denominator > 0 && f.FrameRate.Numerator / f.FrameRate.Denominator >= 15).OrderByDescending(f => (long)f.VideoFormat.Width * f.VideoFormat.Height).FirstOrDefault() is { } best) await source.SetFormatAsync(best);
            reader = await capture.CreateFrameReaderAsync(source, Windows.Media.MediaProperties.MediaEncodingSubtypes.Bgra8);
            reader.AcquisitionMode = MediaFrameReaderAcquisitionMode.Realtime;
            reader.FrameArrived += (r, _) =>
            {
                using var f = r.TryAcquireLatestFrame();
                if (over || f?.VideoMediaFrame?.SoftwareBitmap is not { } raw) return;
                using var b = raw.BitmapPixelFormat == BitmapPixelFormat.Bgra8 && raw.BitmapAlphaMode != BitmapAlphaMode.Straight ? SoftwareBitmap.Copy(raw) : SoftwareBitmap.Convert(raw, BitmapPixelFormat.Bgra8, BitmapAlphaMode.Ignore);
                int w = b.PixelWidth, h = b.PixelHeight;
                var px = new byte[w * h * 4];
                b.CopyToBuffer(px.AsBuffer());
                on.BeginInvoke(DispatcherPriority.Render, () =>
                {
                    if (over || shot is not null) return;
                    if (live is null || live.PixelWidth != w || live.PixelHeight != h) view.Source = live = new WriteableBitmap(w, h, 96, 96, PixelFormats.Bgr32, null);
                    live.WritePixels(new Int32Rect(0, 0, w, h), px, w * 4, 0);
                });
            };
            if (await reader.StartAsync() != MediaFrameReaderStartStatus.Success) throw new PcProblem("The camera did not start. Another app may have it.");
        }
        catch (PcProblem e) { End(); Say.Line(e.Message); return; }
        catch (UnauthorizedAccessException) { End(); Say.Line("Windows keeps the camera from apps now.", "Settings", () => Settings_.Open("ms-settings:privacy-webcam")); return; }
        catch (Exception e) when (e is System.Runtime.InteropServices.COMException or InvalidOperationException or FileNotFoundException) { End(); Say.Line("This PC has no camera that Beetle can use."); return; }

        ISheet sheet = null!;
        void Foot() => foot.Child = shot is null
            ? Btn("Take photo", Kind.Primary, "camera", () => { if (live is null) return; var s = new WriteableBitmap(live); s.Freeze(); view.Source = shot = s; Foot(); }).Middle().Id("take-photo")
            : Row(8, Btn("Again", Kind.Second, null, () => { shot = null; view.Source = live; Foot(); }), Btn("Use this one", Kind.Primary, null, () =>
            {
                var file = Path.Combine(Here.Hub.Places.Files, $"photo-{DateTimeOffset.Now.ToUnixTimeSeconds()}.jpg");
                var j = new JpegBitmapEncoder { QualityLevel = 90 };
                j.Frames.Add(System.Windows.Media.Imaging.BitmapFrame.Create(shot));
                using (var f = File.Create(file)) j.Save(f);
                sheet.Close();
                took(file);
            }).Id("use-photo")).Middle();
        Foot();
        sheet = Here.Shell.Sheet("Camera", Col(14, Round(view, Skin.Muted, 14).With(b => { b.ClipToBounds = true; b.Height = 380; }), foot), 640, End);
    }
}
