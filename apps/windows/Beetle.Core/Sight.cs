using LiveKit.Proto;
using LiveKit.Rtc;
using TrackPublishOptions = LiveKit.Rtc.TrackPublishOptions;

namespace Beetle.Core;

/// <summary>
/// The pictures of a LiveKit room (Silicon Ring's calls are ones). One goes out: a camera in VP8, at most 1280 by 720 at 30,
/// in several sizes, of which only those that somebody watches are made; or this PC's screen, in one size that words can be
/// read in. The others' come as large as they are drawn.
/// </summary>
public sealed class RoomSight : ICallSight, IDisposable
{
    private sealed class Eye(string who, RemoteTrackPublication publication)
    {
        public string Who { get; } = who;
        public RemoteTrackPublication Publication { get; } = publication;
        public VideoFeed Feed { get; } = new() { Screen = publication.Source == TrackSource.SourceScreenshare };
        public CancellationTokenSource Stop { get; } = new();
        public bool Muted { get; set; }
        public (int, int) Size { get; set; } = (-1, -1);
    }

    private readonly Room _room;
    private readonly SynchronizationContext _on;
    private readonly Dictionary<string, Eye> _eyes = [];        // by the publication's sid
    private readonly Way _camera, _screen;
    private volatile bool _over;

    public string Me => _room.LocalParticipant?.Identity ?? "";
    public event Action? Changed;
    public IReadOnlyDictionary<string, VideoFeed> On { get; private set; } = new Dictionary<string, VideoFeed>();
    public IReadOnlyCollection<string> Talking { get; private set; } = [];

    public IWayOut Screen => _screen;

    /// <summary>Made before the room is joined, so that nobody's camera is missed.</summary>
    public RoomSight(Room room, SynchronizationContext on)
    {
        (_room, _on) = (room, on);
        (_camera, _screen) = (new(this, false), new(this, true));
        room.TrackSubscribed += (_, e) => { if (e.Track is RemoteVideoTrack t && e.Publication is RemoteTrackPublication p && p.Source is TrackSource.SourceCamera or TrackSource.SourceScreenshare) Here(() => Open(e.Participant.Identity, p, t)); };
        room.TrackUnsubscribed += (_, e) => Here(() => Close(e.Publication.Sid));
        room.TrackUnpublished += (_, e) => Here(() => Close(e.Publication.Sid));
        room.TrackMuted += (_, e) => Here(() => Mute(e.Publication.Sid, true));
        room.TrackUnmuted += (_, e) => Here(() => Mute(e.Publication.Sid, false));
        room.ParticipantDisconnected += (_, p) => Here(() => { foreach (var sid in _eyes.Where(x => x.Value.Who == p.Identity).Select(x => x.Key).ToList()) Close(sid); });
        room.ActiveSpeakersChanged += (_, e) => { var who = e.Speakers.Select(s => s.Identity).ToHashSet(); Here(() => { Talking = who; Changed?.Invoke(); }); };
    }

    private void Here(Action what) => _on.Post(_ => { if (!_over) what(); }, null);

    private void Open(string who, RemoteTrackPublication p, RemoteVideoTrack track)
    {
        Close(p.Sid);
        var eye = _eyes[p.Sid] = new Eye(who, p) { Muted = p.IsMuted };
        _ = Task.Run(() => Look(eye, track));
        Say();
    }

    private static async Task Look(Eye eye, RemoteVideoTrack track)
    {
        try
        {
            // Two at most wait: a window that draws slowly gets the newest, not the oldest.
            await using var s = VideoStream.FromTrack(track, VideoBufferType.Bgra, 2);
            await foreach (var e in s.WithCancellation(eye.Stop.Token))
            {
                var turn = e.Rotation switch { VideoRotation._90 => 90, VideoRotation._180 => 180, VideoRotation._270 => 270, _ => 0 };
                eye.Feed.Put(e.Frame.Data, e.Frame.Width, e.Frame.Height, e.Frame.Width * 4, turn);
            }
        }
        catch (Exception e) when (e is OperationCanceledException or ObjectDisposedException) { }
    }

    private void Close(string sid) { if (!_eyes.Remove(sid, out var eye)) return; eye.Stop.Cancel(); Say(); }

    private void Mute(string sid, bool on)
    {
        if (!_eyes.TryGetValue(sid, out var eye) || eye.Muted == on) return;
        eye.Muted = on;
        eye.Feed.Clear();
        Say();
    }

    private void Say()
    {
        var on = new Dictionary<string, VideoFeed>();
        // While somebody changes from one to the other, both may be there for a moment.
        foreach (var e in _eyes.Values.OrderBy(e => e.Feed.Screen)) if (!e.Muted) on[e.Who] = e.Feed;
        On = on;
        Changed?.Invoke();
    }

    public void Drawn(string who, int width, int height)
    {
        foreach (var e in _eyes.Values.Where(e => e.Who == who))
        {
            // In steps, so that a window being drawn larger does not ask at every pixel.
            var other = On.TryGetValue(who, out var seen) && seen != e.Feed;
            var size = width <= 0 || height <= 0 || other ? (0, 0) : ((width + 79) / 80 * 80, (height + 79) / 80 * 80);
            if (e.Size == size) continue;
            var was = e.Size;
            e.Size = size;
            try
            {
                if (size == (0, 0)) { e.Publication.SetEnabled(false); continue; }
                if (was == (0, 0)) e.Publication.SetEnabled(true);
                e.Publication.SetVideoDimensions((uint)size.Item1, (uint)size.Item2);
            }
            catch (Exception x) when (x is InvalidOperationException or ObjectDisposedException or RoomException) { /* it is going */ }
        }
    }

    public Task Publish(int width, int height) => _camera.Publish(width, height);
    public void Push(Nv12 p) => _camera.Push(p);
    public Task Unpublish() => _camera.Unpublish();

    private sealed class Way(RoomSight of, bool screen) : IWayOut
    {
        private readonly object _lock = new();
        private VideoSource? _source;
        private LocalTrackPublication? _publication;
        private byte[] _tight = [];

        public async Task Publish(int width, int height)
        {
            await Unpublish();
            var me = of._room.LocalParticipant ?? throw new CameraException(screen ? CameraTrouble.NotShared : CameraTrouble.Failed);
            var source = new VideoSource(width, height, screen);
            try
            {
                var p = await me.PublishTrackAsync(source.CreateTrack(screen ? "screen" : "camera"), new TrackPublishOptions
                {
                    Source = screen ? TrackSource.SourceScreenshare : TrackSource.SourceCamera, VideoCodec = VideoCodec.Vp8, Simulcast = !screen,
                    VideoEncoding = screen ? new VideoEncodingOptions { MaxBitrate = 2_500_000, MaxFramerate = 15 } : new VideoEncodingOptions { MaxBitrate = 1_700_000, MaxFramerate = 30 },
                });
                lock (_lock) { if (!of._over) { (_source, _publication) = (source, p); return; } }
                source.Dispose();
            }
            catch { source.Dispose(); throw; }
        }

        public void Push(Nv12 p)
        {
            lock (_lock)
            {
                if (_source is null) return;
                var size = Nv12.Bytes(p.Width, p.Height);
                // Exactly as long as the picture: the library goes by its length.
                if (_tight.Length != size) _tight = GC.AllocateUninitializedArray<byte>(size);
                p.Into(_tight, p.Width, p.Height);
                try { _source.CaptureFrame(new VideoFrame(p.Width, p.Height, VideoBufferType.Nv12, _tight), 0, VideoRotation._0, null); }
                catch (Exception e) when (e is InvalidOperationException or ObjectDisposedException) { }
            }
        }

        public async Task Unpublish()
        {
            VideoSource? source;
            LocalTrackPublication? p;
            lock (_lock) { (source, p) = (_source, _publication); (_source, _publication) = (null, null); }
            if (source is null) return;
            try { if (p is not null && of._room.LocalParticipant is { } me) await me.UnpublishTrackAsync(p.Sid); }
            finally { source.Dispose(); }
        }

        /// <summary>The room takes its tracks with it.</summary>
        public void Drop()
        {
            VideoSource? source;
            lock (_lock) { source = _source; (_source, _publication) = (null, null); }
            source?.Dispose();
        }
    }

    /// <summary>The room is being left. Nothing is heard from here after this.</summary>
    public void Dispose()
    {
        _over = true;
        foreach (var e in _eyes.Values) e.Stop.Cancel();
        _eyes.Clear();
        On = new Dictionary<string, VideoFeed>();
        _camera.Drop();
        _screen.Drop();
    }
}
