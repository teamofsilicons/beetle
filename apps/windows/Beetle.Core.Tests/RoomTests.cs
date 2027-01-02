using LiveKit.Proto;
using LiveKit.Rtc;
using RoomOptions = LiveKit.Rtc.RoomOptions;
using TrackPublishOptions = LiveKit.Rtc.TrackPublishOptions;

namespace Beetle.Core.Tests;

/// <summary>Pictures are made, sent and read in real time: nothing else is tested meanwhile.</summary>
[CollectionDefinition("alone", DisableParallelization = true)]
public class Alone;

/// <summary>Cameras in a real room: LiveKit's own server and library, two people on this computer, and a made-up picture.</summary>
[Collection("alone")]
public class RoomTests
{
    /// <summary>What the library says of a picture that is sent: which sizes, and what holds a larger one back.</summary>
    private static async Task<string> Sending(Room room)
    {
        var all = await room.LocalParticipant!.TrackPublications.Values.Single().Track!.GetStatsAsync();
        return string.Join("\n", all.Select(s => s.ToString()).Where(s => s!.Contains("outbound", StringComparison.OrdinalIgnoreCase) || s.Contains("availableOutgoing", StringComparison.OrdinalIgnoreCase)));
    }

    private static (int R, int G, int B) At(VideoFeed f, double x, double y) { var got = (0, 0, 0); f.Read((b, w, h, _) => { var i = ((int)(y * h) * w + (int)(x * w)) * 4; got = (b[i + 2], b[i + 1], b[i]); }); return got; }

    private static async Task Come(Func<bool> so, Func<string> saying) { for (var i = 0; i < 1500; i++) { if (so()) return; await Task.Delay(20); } Assert.Fail(saying()); }
    private static async Task Come(Func<bool> so, Func<Task<string>> saying) { for (var i = 0; i < 1500; i++) { if (so()) return; await Task.Delay(20); } Assert.Fail(await saying()); }

    private static async Task<(Room, RoomSight)> Join(RoomServer s, string who)
    {
        var room = new Room();
        var sight = new RoomSight(room, SynchronizationContext.Current!);
        var g = s.Into("call", who);
        await room.ConnectAsync(g.Url, g.Token, new RoomOptions { AutoSubscribe = true, Dynacast = true, AdaptiveStream = true });
        return (room, sight);
    }

    [RoomFact]
    public void A_picture_sent_by_one_is_seen_by_the_other_as_large_as_it_is_drawn_until_it_is_turned_off()
    {
        using var server = new RoomServer();
        Pump.Run(async () =>
        {
            var (a, ana) = await Join(server, "carbon:u-ana:pc");
            var (b, noor) = await Join(server, "carbon:u-noor:pc");
            var picture = Paint.RedAndBlue(1280, 720);
            using var stop = new CancellationTokenSource();
            var film = Task.Run(async () => { while (!stop.IsCancellationRequested) { ana.Push(Paint.Made(1280, 720, picture, 1280)); await Task.Delay(33); } });
            Assert.Equal("carbon:u-ana:pc", ana.Me);
            Assert.Empty(noor.On);
            await ana.Publish(1280, 720);
            await Until.True(() => noor.On.ContainsKey("carbon:u-ana:pc"), "nobody saw the camera", 20);
            var feed = noor.On["carbon:u-ana:pc"];
            // The smallest first, and a larger one as soon as it is drawn larger.
            await Come(() => feed.Count > 2 && feed.Width < 700, () => $"no picture came: {feed.Count}, {feed.Width} wide");
            noor.Drawn("carbon:u-ana:pc", 1280, 720);
            await Come(() => feed.Width == 1280, async () => $"no whole picture came: {feed.Count}, {feed.Width} wide. {await Sending(a)}");
            var (l, r) = (At(feed, 0.2, 0.5), At(feed, 0.8, 0.5));
            Assert.True(l is { R: > 200, G: < 60, B: < 60 } && r is { B: > 200, R: < 60, G: < 60 }, $"left {l}, right {r}");
            var sent = b.RemoteParticipants.Values.Single().TrackPublications.Values.Single();
            Assert.Equal((TrackSource.SourceCamera, true, "video/vp8"), (sent.Source, sent.Simulcasted, sent.MimeType.ToLowerInvariant()));
            Assert.Empty(ana.On);

            noor.Drawn("carbon:u-ana:pc", 200, 110);
            await Come(() => feed.Width is > 0 and < 700, () => $"it still came {feed.Width} wide for a small picture");
            noor.Drawn("carbon:u-ana:pc", 0, 0);
            await Until.True(() => feed.Age > TimeSpan.FromSeconds(1), "it still came with nobody looking", 20);
            noor.Drawn("carbon:u-ana:pc", 1280, 720);
            await Come(() => feed.Width == 1280 && feed.Age < TimeSpan.FromMilliseconds(500), async () => $"it did not come back: {feed.Width} wide. {await Sending(a)}");

            await ana.Unpublish();
            await Until.True(() => noor.On.Count == 0, "it was still there after it was turned off", 10);
            // And once more, as people do.
            await ana.Publish(1280, 720);
            await Until.True(() => noor.On.TryGetValue("carbon:u-ana:pc", out var again) && again.Count > 3, "it did not come on again", 30);
            stop.Cancel();
            await film;
            ana.Dispose();
            await a.DisconnectAsync();
            await Until.True(() => noor.On.Count == 0, "someone who left was still seen", 20);
            noor.Dispose();
            await b.DisconnectAsync();
            a.Dispose();
            b.Dispose();
        }, 110);
    }

    [RoomFact]
    public void A_screen_comes_whole_and_sharp_and_takes_turns_with_the_camera()
    {
        using var server = new RoomServer();
        Pump.Run(async () =>
        {
            var (a, ana) = await Join(server, "carbon:u-ana:pc");
            var (b, noor) = await Join(server, "carbon:u-noor:pc");
            var (screen, camera) = (Paint.RedAndBlue(1920, 1080), Paint.Halves(1280, 720, Paint.Blue, Paint.Red, 1280));
            using var stop = new CancellationTokenSource();
            var film = Task.Run(async () => { while (!stop.IsCancellationRequested) { ana.Screen.Push(Paint.Made(1920, 1080, screen, 1920)); ana.Push(Paint.Made(1280, 720, camera, 1280)); await Task.Delay(66); } });
            await ana.Screen.Publish(1920, 1080);
            await Until.True(() => noor.On.TryGetValue("carbon:u-ana:pc", out var f) && f.Screen, "nobody saw the screen", 20);
            var feed = noor.On["carbon:u-ana:pc"];
            noor.Drawn("carbon:u-ana:pc", 1920, 1080);
            await Come(() => feed.Width == 1920 && feed.Height == 1080, async () => $"no whole screen came: {feed.Count}, {feed.Width} wide. {await Sending(a)}");
            var (l, r) = (At(feed, 0.01, 0.5), At(feed, 0.99, 0.5));
            Assert.True(l is { R: > 200, G: < 60, B: < 60 } && r is { B: > 200, R: < 60, G: < 60 }, $"left {l}, right {r}");
            var sent = b.RemoteParticipants.Values.Single().TrackPublications.Values.Single();
            Assert.Equal((TrackSource.SourceScreenshare, false), (sent.Source, sent.Simulcasted));

            // One picture of each person: the camera in the screen's place, and back.
            await ana.Screen.Unpublish();
            await ana.Publish(1280, 720);
            await Until.True(() => noor.On.TryGetValue("carbon:u-ana:pc", out var f) && f is { Screen: false, Count: > 2 }, "the camera did not come in its place", 30);
            Assert.True(At(noor.On["carbon:u-ana:pc"], 0.2, 0.5) is { B: > 200, R: < 60 });
            await ana.Unpublish();
            await ana.Screen.Publish(1920, 1080);
            await Until.True(() => noor.On.TryGetValue("carbon:u-ana:pc", out var f) && f is { Screen: true, Count: > 2 }, "the screen did not come back", 30);
            await ana.Screen.Unpublish();
            await Until.True(() => noor.On.Count == 0, "it was still there after it was put away", 10);
            stop.Cancel();
            await film;
            ana.Dispose();
            noor.Dispose();
            await a.DisconnectAsync();
            await b.DisconnectAsync();
            a.Dispose();
            b.Dispose();
        }, 110);
    }

    [RoomFact]
    public void A_muted_camera_is_off_and_a_phone_held_sideways_says_how_its_picture_stands()
    {
        using var server = new RoomServer();
        Pump.Run(async () =>
        {
            var (a, ana) = await Join(server, "carbon:u-ana:phone");
            var (b, noor) = await Join(server, "carbon:u-noor:pc");
            using var source = new VideoSource(640, 360, false);
            var track = source.CreateTrack("camera");
            await a.LocalParticipant!.PublishTrackAsync(track, new TrackPublishOptions { Source = TrackSource.SourceCamera, VideoCodec = VideoCodec.Vp8, Simulcast = false });
            var picture = new VideoFrame(640, 360, VideoBufferType.Nv12, Paint.RedAndBlue(640, 360));
            using var stop = new CancellationTokenSource();
            var film = Task.Run(async () => { while (!stop.IsCancellationRequested) { source.CaptureFrame(picture, 0, VideoRotation._90, null); await Task.Delay(33); } });
            await Until.True(() => noor.On.Values.Any(f => f.Count > 3), "nobody saw the phone", 30);
            var f = noor.On.Values.Single();
            // Either way it stands upright: turned already, or said to be turned.
            Assert.True(f.Turn is 90 or 270 ? f.Width > f.Height : f.Height > f.Width, $"{f.Width}x{f.Height}, {f.Turn}");
            track.Mute();
            await Until.True(() => noor.On.Count == 0, "muted, it was still on", 10);
            track.Unmute();
            await Until.True(() => noor.On.Count == 1, "it did not come back", 10);
            stop.Cancel();
            await film;
            ana.Dispose();
            noor.Dispose();
            await a.DisconnectAsync();
            await b.DisconnectAsync();
            a.Dispose();
            b.Dispose();
        }, 110);
    }
}
