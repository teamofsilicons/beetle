using Beetle.Core.Computer;
using LiveKit.Rtc;
using Microsoft.Win32;
using NAudio.CoreAudioApi;
using NAudio.MediaFoundation;
using NAudio.Wave;
using NAudio.Wave.SampleProviders;

namespace Beetle.App.Sys;

/// <summary>What the person said to Windows about apps and their microphone or camera.</summary>
public static class Privacy
{
    private const string At = @"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\";
    public static bool Denied(string what)
    {
        static bool No(RegistryKey who, string key) { using var k = who.OpenSubKey(key); return k?.GetValue("Value") as string == "Deny"; }
        // For everyone on the PC, for this person, and for apps that are not from the Store.
        try { return No(Registry.LocalMachine, At + what) || No(Registry.CurrentUser, At + what) || No(Registry.CurrentUser, At + what + @"\NonPackaged"); } catch (Exception e) when (e is IOException or System.Security.SecurityException) { return false; }
    }
}

/// <summary>A voice note as it is spoken.</summary>
public sealed class VoiceRecorder : IDisposable
{
    private readonly WaveInEvent _in = new() { WaveFormat = new WaveFormat(48000, 16, 1), BufferMilliseconds = 50 };
    private readonly string _wav;
    private readonly TaskCompletionSource _ended = new();
    private WaveFileWriter? _to;
    private long _bytes;
    private bool _thrown;

    public int Ms => (int)(Interlocked.Read(ref _bytes) / 96);
    public double Level { get; private set; }
    /// <summary>The microphone went away. On any thread.</summary>
    public event Action? Broke;

    private VoiceRecorder(string folder)
    {
        _wav = Path.Combine(folder, $"voice-{Guid.NewGuid():N}.wav");
        _to = new WaveFileWriter(_wav, _in.WaveFormat);
        _in.DataAvailable += (_, e) =>
        {
            _to?.Write(e.Buffer, 0, e.BytesRecorded);
            Interlocked.Add(ref _bytes, e.BytesRecorded);
            var sum = 0.0;
            for (var i = 0; i + 1 < e.BytesRecorded; i += 2) { var v = BitConverter.ToInt16(e.Buffer, i) / 32768.0; sum += v * v; }
            Level = Math.Min(1, Math.Sqrt(sum / Math.Max(1, e.BytesRecorded / 2)) * 5);
        };
        _in.RecordingStopped += (_, e) => { _ended.TrySetResult(); if (e.Exception is not null) Broke?.Invoke(); };
    }

    public static async Task<VoiceRecorder> Start(string folder)
    {
        if (Privacy.Denied("microphone")) throw new PcProblem("Windows keeps the microphone from apps now.", "ms-settings:privacy-microphone");
        if (WaveInEvent.DeviceCount == 0) throw new PcProblem("This PC has no microphone.");
        var r = new VoiceRecorder(folder);
        try { await Task.Run(r._in.StartRecording); return r; }
        catch (NAudio.MmException) { r.Dispose(); throw new PcProblem("The microphone did not start. Another app may have it.", "ms-settings:sound"); }
    }

    /// <summary>The file, small enough to send: AAC where Windows can make it.</summary>
    public async Task<string?> Finish()
    {
        if (_thrown) return null;
        try { _in.StopRecording(); } catch (NAudio.MmException) { }
        await Task.WhenAny(_ended.Task, Task.Delay(1500));
        _to?.Dispose();
        _to = null;
        _in.Dispose();
        if (_bytes == 0) { Throw(); return null; }
        var made = Path.ChangeExtension(_wav, ".m4a");
        return await Task.Run(() =>
        {
            try
            {
                MediaFoundationApi.Startup();
                using (var r = new WaveFileReader(_wav)) MediaFoundationEncoder.EncodeToAac(r, made, 96000);
                Throw();
                return made;
            }
            // Windows without its media features: as it was recorded.
            catch (Exception e) when (e is System.Runtime.InteropServices.COMException or InvalidOperationException or DllNotFoundException or IOException) { return _wav; }
        });
    }

    private void Throw() { try { File.Delete(_wav); } catch (IOException) { } }
    public void Dispose()
    {
        _thrown = true;
        try { _in.StopRecording(); _in.Dispose(); } catch (NAudio.MmException) { }
        _to?.Dispose();
        _to = null;
        Throw();
    }
}

/// <summary>A call's sound: the microphone into the room, and everyone else out of the speakers.</summary>
public sealed class CallAudio : ICallAudio
{
    private const int Rate = 48000, Ten = Rate / 100;
    private readonly SynchronizationContext _on = SynchronizationContext.Current!;
    private readonly object _lock = new();
    private Room? _room;
    private AudioSource? _source;
    private AudioProcessingModule? _clean;
    private WasapiCapture? _mic;
    private WasapiOut? _out;
    private MixingSampleProvider? _mix;
    private WaveOutEvent? _toneOut;
    private CancellationTokenSource _stop = new();
    private volatile bool _muted;
    private RoomSight? _sight;

    public ICallSight? Sight => _sight;
    public event Action? Lost;
    public event Action<bool>? Speaking;

    // Which joining is the last one: each leaving ends those before it.
    private int _turn;
    internal bool Muted => _muted;

    public async Task<bool> Join(MediaGrant grant, bool muted)
    {
        // Before the wait: what they press meanwhile stands.
        _muted = muted;
        var leaving = Leave();
        var turn = _turn;
        await leaving;
        // Hung up, or another call, while the room before this one was let go of.
        if (turn != _turn) throw new OperationCanceledException();
        var stop = _stop = new CancellationTokenSource();
        var room = _room = new Room();
        var sight = _sight = new RoomSight(room, _on);
        room.TrackSubscribed += (_, e) => { if (e.Track is RemoteAudioTrack t) _ = Hear(t, stop.Token); };
        room.Disconnected += (_, _) => { if (!stop.IsCancellationRequested) _on.Post(_ => { if (_room == room) Lost?.Invoke(); }, null); };
        room.ActiveSpeakersChanged += (_, e) => { var on = e.Speakers.Any(s => s.Identity != room.LocalParticipant?.Identity); _on.Post(_ => { if (_room == room) Speaking?.Invoke(on); }, null); };
        Speakers();
        await room.ConnectAsync(grant.Url, grant.Token, new RoomOptions { AutoSubscribe = true, Dynacast = true, AdaptiveStream = true }, stop.Token);
        stop.Token.ThrowIfCancellationRequested();
        try { Microphone(); }
        catch (Exception e) when (e is System.Runtime.InteropServices.COMException or PcProblem or ArgumentException or InvalidOperationException) { return false; }
        // Without DTX: it would leave out the first syllable after each pause, which the transcript hears too.
        await room.LocalParticipant!.PublishTrackAsync(_source!.CreateTrack("microphone"), new TrackPublishOptions { Source = LiveKit.Proto.TrackSource.SourceMicrophone, Dtx = false, Red = true, AudioEncoding = new AudioEncodingOptions { MaxBitrate = 32_000 } }, stop.Token);
        return true;
    }

    private void Speakers()
    {
        _mix = new MixingSampleProvider(WaveFormat.CreateIeeeFloatWaveFormat(Rate, 1)) { ReadFully = true };
        try { var o = _out = new WasapiOut(AudioClientShareMode.Shared, true, 60); o.Init(new Echo(_mix, Reverse)); o.PlaybackStopped += (_, e) => Unplugged(e.Exception, () => _out == o); o.Play(); }
        catch (Exception e) when (e is System.Runtime.InteropServices.COMException or InvalidOperationException) { _out = null; }
    }

    // The headset was pulled out or its battery ended: joined again, with what Windows uses now.
    private void Unplugged(Exception? e, Func<bool> still) => _on.Post(_ => { if (e is not null && still()) Lost?.Invoke(); }, null);

    // What the speakers play, told to the echo canceller in tens of milliseconds.
    private readonly List<short> _played = [];
    private void Reverse(float[] b, int at, int n)
    {
        lock (_lock)
        {
            if (_clean is null) return;
            for (var i = 0; i < n; i++) _played.Add((short)(Math.Clamp(b[at + i], -1, 1) * 32767));
            while (_played.Count >= Ten) { _clean.ProcessReverseStream(new AudioFrame(_played.GetRange(0, Ten).ToArray(), Rate, 1, Ten)); _played.RemoveRange(0, Ten); }
        }
    }

    private sealed class Echo(ISampleProvider from, Action<float[], int, int> tell) : ISampleProvider
    {
        public WaveFormat WaveFormat => from.WaveFormat;
        public int Read(float[] b, int at, int n) { var got = from.Read(b, at, n); tell(b, at, got); return got; }
    }

    private void Microphone()
    {
        if (Privacy.Denied("microphone")) throw new PcProblem("Windows keeps the microphone from apps now.", "ms-settings:privacy-microphone");
        _source = new AudioSource(Rate, 1, 200);
        lock (_lock) _clean = new AudioProcessingModule(true, true, true, true);
        using var all = new MMDeviceEnumerator();
        var mic = _mic = new WasapiCapture(all.GetDefaultAudioEndpoint(DataFlow.Capture, Role.Communications), true, 20);
        // Whatever the microphone gives, as one channel at the room's rate.
        var buffer = new BufferedWaveProvider(mic.WaveFormat) { ReadFully = false, DiscardOnBufferOverflow = true };
        var one = buffer.ToSampleProvider();
        if (one.WaveFormat.Channels == 2) one = new StereoToMonoSampleProvider(one);
        else if (one.WaveFormat.Channels > 2) { var m = new MultiplexingSampleProvider([one], 1); m.ConnectInputToOutput(0, 0); one = m; }
        if (one.WaveFormat.SampleRate != Rate) one = new WdlResamplingSampleProvider(one, Rate);
        var got = new float[Rate / 2];
        var held = new List<short>();
        var source = _source;
        mic.DataAvailable += (_, e) =>
        {
            buffer.AddSamples(e.Buffer, 0, e.BytesRecorded);
            for (int n; (n = one.Read(got, 0, got.Length)) > 0;) for (var i = 0; i < n; i++) held.Add((short)(Math.Clamp(got[i], -1, 1) * 32767));
            while (held.Count >= Ten)
            {
                var f = new AudioFrame(held.GetRange(0, Ten).ToArray(), Rate, 1, Ten);
                held.RemoveRange(0, Ten);
                lock (_lock) { if (_clean is null) return; _clean.ProcessStream(f); }
                if (_muted) f = new AudioFrame(new short[Ten], Rate, 1, Ten);
                try { source.CaptureFrame(f); } catch (ObjectDisposedException) { return; }
            }
        };
        mic.RecordingStopped += (_, e) => Unplugged(e.Exception, () => _mic == mic);
        mic.StartRecording();
    }

    private async Task Hear(RemoteAudioTrack t, CancellationToken ct)
    {
        var from = new BufferedWaveProvider(new WaveFormat(Rate, 16, 1)) { BufferDuration = TimeSpan.FromSeconds(2), DiscardOnBufferOverflow = true };
        var voice = from.ToSampleProvider();
        var mix = _mix;
        lock (_lock) mix?.AddMixerInput(voice);
        try
        {
            await using var s = AudioStream.FromTrack(t, Rate, 1);
            await foreach (var e in s.WithCancellation(ct)) { var b = e.Frame.DataBytes.ToArray(); from.AddSamples(b, 0, b.Length); }
        }
        catch (OperationCanceledException) { }
        finally { lock (_lock) mix?.RemoveMixerInput(voice); }
    }

    public void Mute(bool on) => _muted = on;

    public async Task Leave()
    {
        _turn++;
        _stop.Cancel();
        var (room, mic, o, source, sight) = (_room, _mic, _out, _source, _sight);
        (_room, _mic, _out, _source, _mix, _sight) = (null, null, null, null, null, null);
        sight?.Dispose();
        AudioProcessingModule? clean;
        lock (_lock) { clean = _clean; _clean = null; _played.Clear(); }
        await Task.Run(async () =>
        {
            try { mic?.StopRecording(); mic?.Dispose(); } catch (System.Runtime.InteropServices.COMException) { }
            try { o?.Stop(); o?.Dispose(); } catch (System.Runtime.InteropServices.COMException) { }
            if (room is not null) { try { await room.DisconnectAsync().WaitAsync(TimeSpan.FromSeconds(3)); } catch (Exception) { /* it is over either way */ } room.Dispose(); }
            source?.Dispose();
            clean?.Dispose();
        });
    }

    // ---------- the tones ----------

    private string? _toneIs;
    public void Tone(string? name)
    {
        // Said again at each look at the call: what plays goes on.
        if (name == _toneIs && (name is null || name is "ring" or "ringback" && _toneOut?.PlaybackState == PlaybackState.Playing)) return;
        _toneIs = name;
        _toneOut?.Stop();
        _toneOut?.Dispose();
        _toneOut = null;
        if (name is null) return;
        var file = name switch { "ring" => "ringtone.wav", "ringback" => "ringback.wav", "connected" => "connected.wav", _ => "ended.wav" };
        if (typeof(CallAudio).Assembly.GetManifestResourceStream(file) is not { } s) return;
        try
        {
            var r = new WaveFileReader(s);
            _toneOut = new WaveOutEvent { DesiredLatency = 200 };
            _toneOut.Init(name is "ring" or "ringback" ? new Again(r) : r);
            _toneOut.Play();
        }
        catch (Exception e) when (e is NAudio.MmException or FormatException or InvalidOperationException) { _toneOut?.Dispose(); _toneOut = null; }
    }

    private sealed class Again(WaveStream of) : WaveStream
    {
        public override WaveFormat WaveFormat => of.WaveFormat;
        public override long Length => long.MaxValue;
        public override long Position { get => of.Position; set => of.Position = value; }
        public override int Read(byte[] b, int at, int n)
        {
            var all = 0;
            while (all < n) { var got = of.Read(b, at + all, n - all); if (got == 0) { if (of.Position == 0) break; of.Position = 0; } all += got; }
            return all;
        }
    }
}
