using System.Net;

namespace Beetle.Core.Tests;

/// <summary>Cameras that are not there: each says when its light is on, and can be slow, refused, taken or pulled out.</summary>
public sealed class FakeCameras : ICameras
{
    public sealed class One(FakeCameras of, string id, ICameras.Frame frame, Action<CameraTrouble> gone) : ICameraOn
    {
        public string Id => id;
        public int Width => 1280;
        public int Height => 720;
        public bool Back => id == "back";
        public bool Lit = true;
        public async Task Stop() { await Task.Yield(); if (!Lit) { of.Did.Add("stopped twice " + id); return; } Lit = false; of.Did.Add("off " + id); }
        public void Show(byte shade = 120) { var b = new byte[Nv12.Bytes(64, 36)]; Array.Fill(b, shade, 0, 64 * 36); Array.Fill(b, (byte)128, 64 * 36, b.Length - 64 * 36); frame(new Nv12(b.AsSpan(0, 64 * 36), 64, b.AsSpan(64 * 36), 64, 64, 36)); }
        public void Pull(CameraTrouble t) => gone(t);
    }

    public List<string> Did { get; } = [];
    public List<One> Ever { get; } = [];
    public int Lit => Ever.Count(c => c.Lit);
    public One Now => Ever.Last(c => c.Lit);
    public Dictionary<string, CameraTrouble> Wrong { get; } = [];
    public TaskCompletionSource? Slow;

    public Task<List<CameraInfo>> All() => Task.FromResult(new List<CameraInfo> { new("front", "Front camera"), new("back", "Back camera") });
    public async Task<ICameraOn> Open(string? id, ICameras.Frame frame, Action<CameraTrouble> gone)
    {
        id ??= "front";
        if (Slow is { } s) await s.Task; else await Task.Yield();
        if (Wrong.TryGetValue(id, out var t)) throw new CameraException(t);
        if (Lit > 0) Did.Add("two at once");
        Did.Add("on " + id);
        var one = new One(this, id, frame, gone);
        Ever.Add(one);
        return one;
    }
}

public sealed class FakeSight : ICallSight
{
    public string Me { get; set; } = "carbon:u-ana:pc";
    public event Action? Changed;
    public Dictionary<string, VideoFeed> Seen { get; } = [];
    public IReadOnlyDictionary<string, VideoFeed> On => Seen;
    public IReadOnlyCollection<string> Talking => [];
    public List<string> Did { get; } = [];
    public int Pushed;
    public bool Out;
    public TaskCompletionSource? Slow;
    public async Task Publish(int width, int height) { Did.Add($"publish {width}x{height}"); if (Slow is { } s) await s.Task; else await Task.Yield(); Out = true; }
    public void Push(Nv12 p) => Pushed++;
    public Task Unpublish() { Did.Add("unpublish"); Out = false; return Task.CompletedTask; }
    /// <summary>The screen's own way out, beside the camera's.</summary>
    public sealed class Way(FakeSight of) : IWayOut
    {
        public bool Out;
        public int Pushed;
        public Task Publish(int width, int height) { of.Did.Add($"screen {width}x{height}"); Out = true; return Task.CompletedTask; }
        public void Push(Nv12 p) => Pushed++;
        public Task Unpublish() { of.Did.Add("no screen"); Out = false; return Task.CompletedTask; }
    }
    public Way Shown => _shown ??= new(this);
    private Way? _shown;
    public IWayOut Screen => Shown;
    public void Drawn(string who, int width, int height) => Did.Add($"{who} {width}x{height}");
    public void Films(string who, bool on = true) { if (on) Seen[who] = new VideoFeed(); else Seen.Remove(who); Changed?.Invoke(); }
}

public class CameraTests
{
    [Fact]
    public void It_waits_for_the_room_goes_out_and_is_off_when_it_is_turned_off() => Pump.Run(async () =>
    {
        var (all, room) = (new FakeCameras(), new FakeSight());
        var c = new CallCamera(all, null);
        await c.Want(true);
        Assert.Equal(0, all.Lit);                       // the voice first
        await c.Joined(room);
        Assert.True(c.Live && room.Out);
        Assert.Equal(["publish 1280x720"], room.Did);
        all.Now.Show();
        Assert.Equal(1, room.Pushed);
        Assert.True(c.Own.Read((_, w, h, _) => Assert.Equal((64, 36), (w, h))));
        var was = all.Now;
        await c.Want(false);
        Assert.Equal(0, all.Lit);
        Assert.False(room.Out);
        Assert.False(c.Own.Read((_, _, _, _) => { }));
        was.Show();                                     // a picture that was still on its way
        Assert.Equal(1, room.Pushed);
        Assert.False(c.Own.Read((_, _, _, _) => { }));
        await c.Want(true);
        Assert.True(c.Live && room.Out);
        await c.End();
        Assert.Equal(0, all.Lit);
        Assert.Equal(["on front", "off front", "on front", "off front"], all.Did);
    });

    // Its light must be off after every way out, also halfway through turning it on.
    [Theory]
    [InlineData("opening")]
    [InlineData("going out")]
    public void Given_up_halfway_it_does_not_stay_on(string when) => Pump.Run(async () =>
    {
        foreach (var way in new[] { "off", "left", "end" })
        {
            var (all, room) = (new FakeCameras(), new FakeSight());
            var trouble = 0;
            var c = new CallCamera(all, null);
            c.Failed += _ => trouble++;
            var slow = new TaskCompletionSource();
            if (when == "opening") all.Slow = slow; else room.Slow = slow;
            _ = c.Joined(room);
            _ = c.Want(true);
            await Task.Delay(20);
            var end = way switch { "off" => c.Want(false), "end" => c.End(), _ => null };
            if (way == "left") c.Left();
            slow.SetResult();
            if (end is not null) await end;
            await Until.True(() => all.Lit == 0 && all.Did.Count(x => x.StartsWith("off")) == all.Did.Count(x => x.StartsWith("on")));
            await Task.Delay(20);
            Assert.Equal(0, all.Lit);
            Assert.Equal(0, trouble);
            Assert.DoesNotContain(all.Did, x => x.Contains("twice") || x.Contains("two"));
            await c.End();
        }
    });

    [Fact]
    public void Off_and_on_quickly_ends_with_one_camera_on() => Pump.Run(async () =>
    {
        var (all, room) = (new FakeCameras(), new FakeSight());
        var c = new CallCamera(all, null);
        await c.Joined(room);
        for (var i = 0; i < 5; i++) { _ = c.Want(true); _ = c.Want(false); await Task.Yield(); }
        await c.Want(true);
        await Until.True(() => c.Live && room.Out);
        Assert.Equal(1, all.Lit);
        Assert.DoesNotContain(all.Did, x => x.Contains("twice") || x.Contains("two"));
        await c.End();
        Assert.Equal(0, all.Lit);
    });

    [Theory]
    [InlineData(CameraTrouble.Refused, "Beetle can’t use your camera.")]
    [InlineData(CameraTrouble.NotFound, "No camera was found.")]
    [InlineData(CameraTrouble.InUse, "Your camera is in use by another app.")]
    public void One_that_does_not_start_is_said_and_can_be_tried_again(CameraTrouble t, string words) => Pump.Run(async () =>
    {
        var (all, room) = (new FakeCameras(), new FakeSight());
        var said = new List<CameraTrouble>();
        var c = new CallCamera(all, null);
        c.Failed += said.Add;
        all.Wrong["front"] = t;
        await c.Joined(room);
        await c.Want(true);
        Assert.Equal([t], said);
        Assert.Equal(words, CameraException.Words(t));
        Assert.False(c.Wanted);
        Assert.Empty(room.Did);                         // never announced to the others
        all.Wrong.Clear();
        await c.Want(true);
        Assert.True(c.Live);
        await c.End();
    });

    [Fact]
    public void Pulled_out_during_the_call_it_is_said_and_the_button_works_again() => Pump.Run(async () =>
    {
        var (all, room) = (new FakeCameras(), new FakeSight());
        var said = new List<CameraTrouble>();
        var c = new CallCamera(all, null);
        c.Failed += said.Add;
        await c.Joined(room);
        await c.Want(true);
        await Task.Run(() => all.Now.Pull(CameraTrouble.Unplugged));
        await Until.True(() => said.Count == 1 && !room.Out && all.Lit == 0);
        Assert.False(c.Wanted);
        await c.Want(true);
        Assert.True(c.Live && room.Out);
        await c.End();
    });

    [Fact]
    public void Another_camera_takes_over_and_one_that_cant_gives_the_old_one_back() => Pump.Run(async () =>
    {
        var (all, room) = (new FakeCameras(), new FakeSight());
        var (said, chosen) = (new List<CameraTrouble>(), new List<string>());
        var c = new CallCamera(all, null);
        c.Failed += said.Add;
        c.Chosen += chosen.Add;
        await c.Joined(room);
        await c.Want(true);
        await c.Use("back");
        Assert.True(c.Back);
        all.Now.Show();
        Assert.Equal(1, room.Pushed);
        Assert.Equal(["publish 1280x720"], room.Did);   // the others see no gap
        all.Wrong["front"] = CameraTrouble.InUse;
        await c.Use("front");
        Assert.Equal("back", c.Id);
        Assert.Equal([CameraTrouble.InUse], said);
        Assert.Equal(["back"], chosen);
        Assert.DoesNotContain(all.Did, x => x.Contains("two"));
        await c.End();
        Assert.Equal(0, all.Lit);
    });

    [Fact]
    public void A_dropped_connection_pauses_it_and_the_next_room_has_it_again() => Pump.Run(async () =>
    {
        var (all, one, two) = (new FakeCameras(), new FakeSight(), new FakeSight());
        var c = new CallCamera(all, null);
        await c.Joined(one);
        await c.Want(true);
        c.Left();
        await Until.True(() => all.Lit == 0);
        Assert.True(c.Wanted);
        await c.Joined(two);
        await Until.True(() => two.Out);
        await c.End();
        Assert.Equal(0, all.Lit);
        await c.Want(true);                             // after the end nothing turns it on
        await c.Joined(one);
        Assert.Equal(0, all.Lit);
    });

    // ---------- pictures ----------

    [Theory]
    [InlineData(1280, 720, 1280, 720)]
    [InlineData(1920, 1080, 1280, 720)]
    [InlineData(640, 480, 640, 480)]
    [InlineData(1600, 1200, 960, 720)]
    [InlineData(1080, 1920, 720, 1280)]
    [InlineData(0, 10, 0, 0)]
    public void A_picture_is_sent_no_larger_than_calls_take(int w, int h, int fw, int fh) => Assert.Equal((fw, fh), Nv12.Fit(w, h));

    [Fact]
    public void Made_smaller_and_drawn_it_keeps_its_colours_and_its_padding_is_left_out()
    {
        var from = Paint.Made(1920, 1080, Paint.Halves(1920, 1080, Paint.Red, Paint.Blue, 2048), 2048);
        var to = new byte[Nv12.Bytes(1280, 720)];
        var small = from.Into(to, 1280, 720);
        var bgra = new byte[640 * 360 * 4];
        small.ToBgra(2, bgra);
        var l = bgra.AsSpan((100 * 640 + 50) * 4, 4);
        var r = bgra.AsSpan((100 * 640 + 600) * 4, 4);
        Assert.True(l[2] > 240 && l[1] < 20 && l[0] < 20 && l[3] == 255);
        Assert.True(r[0] > 240 && r[1] < 20 && r[2] < 20);
        var same = Paint.Made(64, 36, Paint.Halves(64, 36, Paint.Red, Paint.Blue, 80), 80);
        var tight = new byte[Nv12.Bytes(64, 36)];
        same.Into(tight, 64, 36);
        Assert.Equal(Paint.RedAndBlue(64, 36), tight);
    }

    [Fact]
    public void A_feed_has_the_newest_picture_and_none_after_it_is_cleared()
    {
        var f = new VideoFeed();
        Assert.Equal(TimeSpan.MaxValue, f.Age);
        f.Put([1, 2, 3, 255, 4, 5, 6, 255, 0, 0, 0, 0, 7, 8, 9, 255, 10, 11, 12, 255], 2, 2, 12, 90);
        Assert.True(f.Read((b, w, h, turn) => { Assert.Equal((2, 2, 90), (w, h, turn)); Assert.Equal([1, 2, 3, 255, 4, 5, 6, 255, 7, 8, 9, 255, 10, 11, 12, 255], b[..16]); }));
        f.Put([1, 2, 3], 2, 2, 8);                      // shorter than it says: left out
        Assert.Equal(1, f.Count);
        f.Clear();
        Assert.False(f.Read((_, _, _, _) => { }));
    }

    [Fact]
    public void Tiles_are_even_and_as_large_as_a_face_can_have_them()
    {
        Assert.Equal((1, 900d, 600d, false), Tiling.Tiles(1, 900, 600));
        Assert.Equal(2, Tiling.Tiles(2, 900, 500).Columns);
        Assert.Equal(1, Tiling.Tiles(2, 400, 900).Columns);
        Assert.Equal(2, Tiling.Tiles(4, 900, 600).Columns);
        Assert.Equal(3, Tiling.Tiles(5, 1200, 700).Columns);
        Assert.True(Tiling.Tiles(40, 500, 300).Scrolls);
        Assert.Equal((true, false), Tiling.Corner(10, 400, 160, 90, 900, 600));
        Assert.Equal((false, true), Tiling.Corner(700, 10, 160, 90, 900, 600));
    }
}

/// <summary>Calls with cameras, and calls between a person's own devices.</summary>
public class VideoCallTests
{
    private sealed class Sound : ICallAudio
    {
        public event Action? Lost;
        public event Action<bool>? Speaking;
        public ICallSight? Sight { get; private set; }
        public FakeSight Room => (FakeSight)Sight!;
        public List<string> Did { get; } = [];
        public Task<bool> Join(MediaGrant grant, bool muted) { Did.Add($"join {grant.Token}{(muted ? " muted" : "")}"); Sight = new FakeSight { Me = grant.Identity }; return Task.FromResult(true); }
        public Task Leave() { Did.Add("leave"); Sight = null; return Task.CompletedTask; }
        public void Mute(bool on) => Did.Add("mute " + on);
        public void Tone(string? name) { if (name is not null) Did.Add("tone " + name); }
        public void Drop() { Speaking?.Invoke(false); Lost?.Invoke(); }
    }

    private static J Person(string id, string name, string uuid, string state = "joined", string? identity = null) => J.Obj(("state", state), ("media_identity", identity ?? $"carbon:{uuid}:d1"), ("account", J.Obj(("id", id), ("uuid", uuid), ("display_name", name), ("kind", id.StartsWith("si:", StringComparison.Ordinal) ? "silicon" : "carbon"))));
    private static J Call(string state, bool? video = true, params J[] people) => J.Obj(("ringid", "r1"), ("state", state), ("video", video is { } v ? v : null), ("participants", J.Arr([Person("c:ana", "Ana", "u-ana", identity: "carbon:u-ana:pc"), .. people])),
        ("invitations", J.Arr((people.Length > 0 ? people : [Noor]).Select((p, i) => J.Obj(("invitation_id", $"i{i + 1}"), ("state", "accepted"), ("to", p["account"]))))));
    private static readonly J Noor = Person("c:noor", "Noor", "u-noor"), Scout = Person("si:scout", "Scout", "u-scout"), Juno = Person("si:juno", "Juno", "u-juno");
    // `sees`: silicons on the call can see this person. An older Ring says nothing of it.
    private static J Media(string token = "k1", bool? sees = null) => J.Obj(("url", "ws://ring"), ("token", token), ("identity", "carbon:u-ana:pc"), ("silicon_video", sees is { } v ? (J)v : null));

    private sealed record Set(Temp T, FakeBeetle B, Hub Hub, Sound Audio, FakeCameras Eyes, Calls Calls) : IDisposable { public void Dispose() => T.Dispose(); }
    private static Set Ready(J call, FakeCameras? screens = null)
    {
        var t = new Temp();
        var b = new FakeBeetle();
        var hub = Make.Hub(t, b);
        new CallNotice(hub).Agree();
        b.On("GET", "/api/chats/c2/call", J.Obj(("available", true), ("video", true)));
        b.On("POST", "/api/chats/c2/call", J.Obj(("call", call), ("media", Media())));
        b.On("GET", "/api/calls/r1", _ => J.Obj(("call", call)));
        b.On("POST", "/api/calls/*", J.Obj(("ok", true)));
        b.On("DELETE", "/api/calls/r1/send", J.Obj(("ok", true)));
        b.On("GET", "/api/calls/devices", J.Obj(("devices", J.Arr([
            J.Obj(("id", "d-1"), ("name", "Ana’s iPhone"), ("platform", "ios"), ("app", "Beetle"), ("online", false), ("reachable", true)),
            J.Obj(("id", "d-2"), ("name", "Old laptop"), ("platform", "windows"), ("app", "Beetle"), ("reachable", false)),
            J.Obj(("id", "d-3"), ("name", "Pixel"), ("platform", "android"), ("app", "Ring"), ("reachable", true))]))));
        var (a, eyes) = (new Sound(), new FakeCameras());
        hub.Prefs["features"] = J.Obj(("addToCall", true), ("removeFromCall", true), ("joinCall", true), ("shareScreen", true));
        hub.Repo.Restore();
        return new Set(t, b, hub, a, eyes, new Calls(hub, a, eyes, screens) { Beat = TimeSpan.FromMilliseconds(40) });
    }
    private static async Task On(Set s, bool video = false) { s.Calls.Place("c:c2", "Noor", new Who("c:noor", "Noor"), false, video); await Until.True(() => s.Calls.Now?.Phase == CallPhase.On); }

    // ---------- who comes to it, and who leaves ----------

    /// <summary>The call Ana placed: who is on it, and who was rung, in order, each with how that went.</summary>
    private static J Ours(J[] on, params (J Who, string State)[] rung) => J.Obj(("ringid", "r1"), ("state", "active"), ("video", true), ("created_by", Person("c:ana", "Ana", "u-ana")["account"]),
        ("participants", J.Arr([Person("c:ana", "Ana", "u-ana", identity: "carbon:u-ana:pc"), .. on])),
        ("invitations", J.Arr(rung.Select((r, i) => J.Obj(("invitation_id", $"i{i + 1}"), ("state", r.State), ("from", Person("c:ana", "Ana", "u-ana")["account"]), ("to", r.Who["account"]))))));

    [Fact]
    public void Somebody_added_shows_at_once_and_it_is_said_when_they_do_not_come()
    {
        var now = Ours([Noor], (Noor, "accepted"));
        using var s = Ready(now);
        s.B.On("GET", "/api/calls/r1", _ => J.Obj(("call", now)));
        var rings = new TaskCompletionSource<J>();
        s.B.On("POST", "/api/calls/r1/invite", _ => rings.Task);
        Pump.Run(async () =>
        {
            await On(s);
            Assert.True(s.Calls.MayAdd);
            Assert.Empty(s.Calls.Now!.People);
            // Noor is on it already: nobody is rung twice.
            s.Calls.Add([new Who("c:noor", "Noor")]);
            s.Calls.Add([new Who("si:scout", "Scout"), new Who("si:juno", "Juno")]);
            Assert.Equal(["Noor True", "Scout False", "Juno False"], s.Calls.Now!.People.Select(f => $"{f.Who.Label} {f.On}"));
            Assert.Equal(("Noor, Scout and Juno", true), (s.Calls.Now.Title, s.Calls.Now.Group));
            Assert.Equal("Ringing Scout and Juno…", s.Calls.Now.StillRung());
            await Until.True(() => s.B.Heard.Any(h => h.Path == "/api/calls/r1/invite"));
            var ask = Assert.Single(s.B.Heard, h => h.Path == "/api/calls/r1/invite").Body;
            Assert.Equal(["si:scout", "si:juno"], ask["to"].Items.Select(x => x.Text));
            Assert.False(ask.S("key").IsBlank());
            now = Ours([Noor], (Noor, "accepted"), (Scout, "ringing"), (Juno, "busy"));
            rings.SetResult(J.Obj(("call", now), ("notRung", J.Arr([J.Obj(("id", "si:juno"), ("name", "Juno"), ("code", "busy"), ("message", "Juno is on another call."))]))));
            await Until.True(() => s.Calls.Now!.Note == "Juno is on another call.");
            Assert.Equal(["Noor", "Scout"], s.Calls.Now!.People.Select(f => f.Who.Label));
            Assert.Equal("Noor and Scout", s.Calls.Now.Title);
            now = Ours([Noor], (Noor, "accepted"), (Scout, "declined"), (Juno, "busy"));
            await Until.True(() => s.Calls.Now!.Note == "Scout declined.");
            Assert.Equal(("Noor", false), (s.Calls.Now!.Title, s.Calls.Now.Group));
            Assert.Empty(s.Calls.Now.People);
        });
    }

    [Fact]
    public void Adding_that_fails_takes_them_away_again_and_says_why()
    {
        using var s = Ready(Ours([Noor], (Noor, "accepted")));
        s.B.On("POST", "/api/calls/r1/invite", _ => new HttpResponseMessage(HttpStatusCode.Forbidden) { Content = new StringContent("""{"error":{"code":"forbidden","message":"You are not on this call."}}""") });
        Pump.Run(async () =>
        {
            await On(s);
            s.Calls.Add([new Who("si:scout", "Scout")]);
            Assert.Equal(2, s.Calls.Now!.People.Count);
            await Until.True(() => s.Calls.Now!.Note?.StartsWith("You are not on this call.", StringComparison.Ordinal) == true);
            Assert.Empty(s.Calls.Now!.People);
            Assert.Equal("Noor", s.Calls.Now.Title);
        });
    }

    [Fact]
    public void One_is_taken_off_the_call_and_the_ring_of_another_stops()
    {
        var now = Ours([Noor, Scout], (Noor, "accepted"), (Scout, "accepted"), (Juno, "ringing"));
        using var s = Ready(now);
        s.B.On("GET", "/api/calls/r1", _ => J.Obj(("call", now)));
        s.B.On("POST", "/api/calls/r1/remove", a =>
        {
            now = a.Body.S("to") == "si:scout" ? Ours([Noor], (Noor, "accepted"), (Scout, "accepted"), (Juno, "ringing")) : Ours([Noor], (Noor, "accepted"), (Scout, "accepted"), (Juno, "cancelled"));
            return J.Obj(("call", now));
        });
        Pump.Run(async () =>
        {
            await On(s);
            await Until.True(() => s.Calls.Now!.People.Count == 3);
            var (scout, juno) = (s.Calls.Now!.People[1], s.Calls.Now.People[2]);
            Assert.True(s.Calls.MayRemove(scout) && s.Calls.MayRemove(juno));
            s.Calls.Remove(scout);
            await Until.True(() => s.Calls.Now!.Note == "Scout was removed from the call.");
            Assert.Equal(["Noor", "Juno"], s.Calls.Now!.People.Select(f => f.Who.Label));
            s.Calls.Remove(juno);
            await Until.True(() => s.Calls.Now!.Note == "Stopped ringing Juno.");
            Assert.Equal(("Noor", 0), (s.Calls.Now!.Title, s.Calls.Now.People.Count));
        });
    }

    [Fact]
    public void Being_taken_off_ends_it_here_and_says_so()
    {
        var now = Ours([Noor], (Noor, "accepted"));
        using var s = Ready(now);
        s.B.On("GET", "/api/calls/r1", _ => J.Obj(("call", now)));
        Pump.Run(async () =>
        {
            await On(s, true);
            await Until.True(() => s.Eyes.Lit == 1);
            now = J.Parse(now.ToString().Replace("\"participants\":[{\"state\":\"joined\"", "\"participants\":[{\"removed\":true,\"state\":\"left\"", StringComparison.Ordinal))!;
            await Until.True(() => s.Calls.Now is { Over: true });
            Assert.Equal("You were removed from the call", s.Calls.Now!.Words);
            await Until.True(() => s.Eyes.Lit == 0);
            Assert.DoesNotContain(s.B.Heard, h => h.Path == "/api/calls/r1/leave");
        });
    }

    [Fact]
    public void A_groups_call_that_goes_on_can_be_joined_and_calling_the_group_does_that()
    {
        using var s = Ready(Ours([Noor, Scout], (Noor, "accepted"), (Scout, "accepted")));
        s.B.On("POST", "/api/calls/r1/join", _ => J.Obj(("call", Ours([Noor, Scout], (Noor, "accepted"), (Scout, "accepted"))), ("media", Media())));
        Pump.Run(async () =>
        {
            var said = 0;
            s.Calls.Changed += () => said++;
            s.Hub.Repo.OnFeed(J.Obj(("type", "call.open"), ("open", J.Arr([J.Obj(("ringid", "r1"), ("cid", "c2"), ("count", 2), ("on", J.Arr([J.Obj(("id", "c:noor"), ("name", "Noor Khan")), J.Obj(("id", "si:scout"), ("name", "Scout"))])))]))));
            Assert.Equal((1, "Noor and Scout are on a call"), (said, s.Calls.Going("c:c2")?.Words()));
            Assert.Null(s.Calls.Going("c:c3"));
            s.Calls.Place("c:c2", "Trip", new Who("c:c2", "Trip"), true);
            Assert.Equal(CallPhase.Joining, s.Calls.Now!.Phase);
            await Until.True(() => s.Calls.Now!.Phase == CallPhase.On);
            Assert.Equal(("Trip", 2), (s.Calls.Now!.Title, s.Calls.Now.People.Count));
            Assert.Null(s.Calls.Going("c:c2"));
            Assert.DoesNotContain(s.B.Heard, h => h.Path == "/api/chats/c2/call" && h.Method == "POST");
            Assert.True(s.B.Heard.Single(h => h.Path == "/api/calls/r1/join").Body.B("silicon_video"));
            // It is over, or everybody left.
            s.Hub.Repo.OnFeed(J.Obj(("type", "call.open"), ("open", J.Arr([]))));
            Assert.Empty(s.Calls.AllGoing);
        });
    }

    // ---------- the screen ----------

    [Fact]
    public void The_screen_goes_out_in_the_cameras_place_and_the_camera_in_the_screens()
    {
        var screens = new FakeCameras();
        using var s = Ready(Call("active", true, Noor, Scout), screens);
        s.B.On("POST", "/api/chats/c2/call", J.Obj(("call", Call("active", true, Noor, Scout)), ("media", Media(sees: true))));
        Pump.Run(async () =>
        {
            await On(s, true);
            await Until.True(() => s.Eyes.Lit == 1 && s.Calls.Now!.Shares);
            var room = s.Audio.Room;
            s.Calls.Share("back");
            await Until.True(() => screens.Lit == 1 && room.Shown.Out);
            Assert.Equal(("back", 0, false), (screens.Now.Id, s.Eyes.Lit, room.Out));
            Assert.True(s.Calls.Sharing);
            Assert.Equal("You’re sharing your screen. Scout can see it", s.Calls.Shown);
            Assert.Null(s.Calls.SeenBy);
            screens.Now.Show();
            Assert.Equal((1, 0), (room.Shown.Pushed, room.Pushed));
            // The connection drops: it goes into the room that is joined next, the same screen.
            s.B.On("POST", "/api/calls/r1/media", J.Obj(("media", Media("k2", true))));
            s.Audio.Drop();
            await Until.True(() => s.Audio.Sight is not null && s.Audio.Room != room && s.Audio.Room.Shown.Out && screens.Lit == 1);
            Assert.Equal("back", screens.Now.Id);
            room = s.Audio.Room;
            s.Calls.Film(true);
            await Until.True(() => s.Eyes.Lit == 1 && room.Out);
            Assert.Equal((0, false, false), (screens.Lit, room.Shown.Out, s.Calls.Sharing));
            Assert.Null(s.Calls.Shown);
            Assert.Equal("Scout can see your video", s.Calls.SeenBy);
            s.Calls.Share("front");
            await Until.True(() => screens.Lit == 1 && s.Eyes.Lit == 0);
            s.Calls.Unshare();
            await Until.True(() => screens.Lit == 0 && !room.Shown.Out);
            Assert.Equal(0, s.Eyes.Lit);
            s.Calls.Share("front");
            await Until.True(() => room.Shown.Out);
            s.Calls.End();
            await Until.True(() => screens.Lit == 0);
        });
        Assert.DoesNotContain("two at once", screens.Did);
    }

    [Fact]
    public void A_screen_that_can_not_be_shown_is_said_and_an_older_Ring_has_no_button_for_one()
    {
        var screens = new FakeCameras();
        screens.Wrong["gone"] = CameraTrouble.NotFound;
        using (var s = Ready(Call("active", true, Noor), screens)) Pump.Run(async () =>
        {
            await On(s);
            await Until.True(() => s.Calls.Now!.Shares);
            s.Calls.Share("gone");
            await Until.True(() => s.Calls.Now!.Trouble == CameraTrouble.NotShared);
            Assert.False(s.Calls.Sharing);
            Assert.Equal("Your screen could not be shared.", CameraException.Words(CameraTrouble.NotShared));
        });
        using var old = Ready(Call("active", true, Noor), screens);
        old.Hub.Prefs["features"] = J.Obj(("dm", true));
        old.Hub.Repo.Restore();
        Pump.Run(async () =>
        {
            await On(old);
            await Until.True(() => old.Calls.Now!.Films);
            Assert.False(old.Calls.Now!.Shares || old.Calls.MayAdd);
            old.Calls.Share("front");
            Assert.Equal(0, screens.Lit);
        });
    }

    [Fact]
    public void A_video_call_says_so_and_a_call_with_sound_can_have_a_camera_later()
    {
        using var s = Ready(Call("active", false, Noor));
        Pump.Run(async () =>
        {
            Assert.True(await s.Calls.Films("c:c2"));
            Assert.True(await s.Calls.Films("c:c2"));
            Assert.Single(s.B.Heard, h => h.Path == "/api/chats/c2/call?silicon_video=1");
            await On(s);
            Assert.False(s.B.Heard.Last(h => h.Method == "POST" && h.Path == "/api/chats/c2/call").Body.Has("video"));
            await Until.True(() => s.Calls.Now!.Films);
            Assert.Equal(0, s.Eyes.Lit);
            s.Calls.Film(true);
            await Until.True(() => s.Audio.Room.Out);
            // Someone else's camera is theirs: it turns nothing on or off here.
            s.Audio.Room.Films("carbon:u-noor:d1");
            Assert.True(s.Calls.Seen);
            s.Calls.Film(false);
            await Until.True(() => s.Eyes.Lit == 0);
            s.Audio.Room.Films("carbon:u-noor:d1", false);
            Assert.False(s.Calls.Seen);
            s.Calls.End();
            await s.Calls.Close();
        });
    }

    [Fact]
    public void Placed_with_video_the_camera_is_on_from_the_start_and_only_then()
    {
        using var s = Ready(Call("active", true, Noor));
        Pump.Run(async () =>
        {
            await On(s, true);
            Assert.True(s.B.Heard.Last(h => h.Method == "POST" && h.Path == "/api/chats/c2/call").Body.B("video"));
            await Until.True(() => s.Audio.Room.Out);
            Assert.Equal("join k1", s.Audio.Did.First(d => d.StartsWith("join")));
            await s.Calls.Close();
            Assert.Equal(0, s.Eyes.Lit);
        });
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void A_video_call_is_taken_with_video_or_with_sound_only(bool video)
    {
        using var s = Ready(Call("active", true, Noor));
        s.B.On("POST", "/api/calls/r1/answer", J.Obj(("call", Call("active", true, Noor)), ("media", Media())));
        Pump.Run(async () =>
        {
            s.Hub.Repo.OnFeed(J.Obj(("type", "call.ring"), ("call", J.Obj(("ringid", "r1"), ("invitation", "i1"), ("video", true), ("from", J.Obj(("id", "c:noor"), ("name", "Noor")))))));
            Assert.Equal("Video call", Calls.WordsFor(s.Calls.Rings[0]));
            s.Calls.Answer("r1", video);
            await Until.True(() => s.Calls.Now is { Phase: CallPhase.On, Films: true });
            await Task.Delay(60);
            Assert.Equal(video ? 1 : 0, s.Eyes.Lit);
            await s.Calls.Close();
            Assert.Equal(0, s.Eyes.Lit);
        });
    }

    [Fact]
    public void No_camera_is_offered_with_a_silicon_that_does_not_see_or_by_a_Ring_without_video()
    {
        foreach (var (call, films) in new[] { (Call("active", true, Scout), false), (Call("active", null, Noor), false), (Call("active", false, Noor, Scout), true) })
        {
            using var s = Ready(call);
            Pump.Run(async () =>
            {
                await On(s);
                await Task.Delay(80);
                Assert.Equal(films, s.Calls.Now!.Films);
                Assert.Null(s.Calls.SeenBy);
                if (films) { s.Calls.Film(true); Assert.Equal("Scout can’t see your video", s.Calls.SeenBy); }
                await s.Calls.Close();
            });
        }
    }

    // ---------- silicons that see ----------

    // The three requests that hand back a grant, and which of them was made.
    private const string Placed = "/api/chats/c2/call", Answered = "/api/calls/r1/answer", Joined = "/api/calls/r1/media";
    private static List<J> Asked(Set s, string path) => s.B.Heard.Where(h => h.Method == "POST" && h.Path == path).Select(h => h.Body).ToList();
    private static Set ToAsk()
    {
        var s = Ready(Call("active", true, Noor, Scout));
        s.B.On("POST", Answered, J.Obj(("call", Call("active", true, Noor, Scout)), ("media", Media())));
        s.B.On("POST", Joined, J.Obj(("call", Call("active", true, Noor, Scout)), ("media", Media())));
        return s;
    }
    private static void Do(Set s, string path)
    {
        var noor = J.Obj(("id", "c:noor"), ("name", "Noor"));
        if (path == Placed) s.Calls.Place("c:c2", "Noor", new Who("c:noor", "Noor"), true, true);
        else if (path == Answered) { s.Hub.Repo.OnFeed(J.Obj(("type", "call.ring"), ("call", J.Obj(("ringid", "r1"), ("invitation", "i1"), ("video", true), ("from", noor))))); s.Calls.Answer("r1", true); }
        else s.Calls.MoveHere(new OnCall("r1", new Who("c:noor", "Noor"), false, [], "iPhone", "ios-1"));
    }

    /// <summary>Their camera may reach OpenAI because of this word: never without a yes to today's notice, from whoever is signed in.</summary>
    [Theory]
    [InlineData(Placed, "none")]
    [InlineData(Placed, "old")]
    [InlineData(Placed, "another account")]
    [InlineData(Answered, "none")]
    [InlineData(Answered, "old")]
    [InlineData(Answered, "another account")]
    [InlineData(Joined, "none")]
    [InlineData(Joined, "old")]
    [InlineData(Joined, "another account")]
    public void Without_a_yes_to_todays_notice_it_is_asked_first_and_silicon_video_is_said_only_after_it(string path, string yes)
    {
        using var s = ToAsk();
        // Today's yes, but somebody else's, as if nothing had cleared it at their sign-out.
        if (yes == "another account") s.Hub.Session.Save(new SignIn("https://beetle.test", "sid-2", "c:bo")); else s.Calls.Notice.AskAgain();
        if (yes == "old") s.Hub.Prefs["recording_consent"] = true;
        Pump.Run(async () =>
        {
            Assert.False(s.Calls.Notice.Agreed);
            Assert.Equal(yes == "old", s.Calls.Notice.Before);
            Do(s, path);
            Assert.NotNull(s.Calls.Waiting);
            await Task.Delay(60);
            Assert.Empty(Asked(s, path));
            s.Calls.NotNow();
            await Task.Delay(60);
            Assert.False(s.Calls.Busy);
            Assert.Empty(Asked(s, path));
            Assert.Equal(path == Answered ? 1 : 0, s.Calls.Rings.Count);        // it keeps ringing
            Assert.False(s.Calls.Notice.Agreed);

            Do(s, path);
            s.Calls.Agree();
            await Until.True(() => Asked(s, path).Count == 1);
            Assert.True(Asked(s, path)[0]["silicon_video"].Flag);
            Assert.Equal(yes == "old", s.Calls.Notice.Before);                  // the old yes stays as it was
            await s.Calls.Close();
        });
        // It is kept: Beetle started again does not ask.
        Assert.True(new CallNotice(new Hub(s.Hub.Places, new PlainSeal(), "https://beetle.test")).Agreed);
    }

    [Theory]
    [InlineData(Placed)]
    [InlineData(Answered)]
    [InlineData(Joined)]
    public void With_todays_yes_silicon_video_is_said_each_time_also_when_it_joins_again(string path)
    {
        using var s = ToAsk();
        Pump.Run(async () =>
        {
            Do(s, path);
            Assert.Null(s.Calls.Waiting);
            await Until.True(() => s.Calls.Now?.Phase == CallPhase.On);
            Assert.True(Assert.Single(Asked(s, path))["silicon_video"].Flag);
            var before = Asked(s, Joined).Count;
            s.B.On("POST", Joined, a => Asked(s, Joined).Count == before + 1 ? new HttpResponseMessage(HttpStatusCode.BadGateway) : J.Obj(("media", Media("k2"))));
            s.Audio.Drop();
            await Until.True(() => s.Audio.Did.Contains("join k2"));
            Assert.Equal([true, true], Asked(s, Joined).Skip(before).Select(b => b["silicon_video"].Flag));      // the first time and the retry
            // Asked to be asked again, while the call is on: nothing is promised any more.
            s.Calls.Notice.AskAgain();
            await Until.True(() => s.Calls.Now!.Joined);
            s.Audio.Drop();
            await Until.True(() => Asked(s, Joined).Count == before + 3);
            Assert.False(Asked(s, Joined)[^1].Has("silicon_video"));
            await s.Calls.Close();
        });
    }

    [Fact]
    public void A_yes_goes_with_its_account_and_a_notice_left_on_screen_does_too()
    {
        using var s = ToAsk();
        Pump.Run(async () =>
        {
            s.Hub.Repo.Forget();
            s.Hub.Session.Save(new SignIn("https://beetle.test", "sid-2", "c:bo"));
            Do(s, Placed);
            Assert.NotNull(s.Calls.Waiting);
            s.Hub.Repo.Forget();
            Assert.Null(s.Calls.Waiting);
            s.Calls.Agree();                                                    // a press that came too late
            s.Hub.Session.Save(new SignIn("https://beetle.test", "sid-3", "c:ana"));
            Assert.False(s.Calls.Notice.Agreed);
            await Task.Delay(40);
            Assert.Empty(Asked(s, Placed));
        });
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    [InlineData(null)]
    public void A_silicon_can_be_called_with_video_where_Beetle_says_so_whether_or_not_they_agreed_yet(bool? video)
    {
        using var s = Ready(Call("active", true, Scout));
        s.Calls.Notice.AskAgain();
        s.B.On("GET", "/api/silicons/scout/call", J.Obj(("available", true), ("video", video is { } v ? (J)v : null)));
        Pump.Run(async () =>
        {
            Assert.Equal(video == true, await s.Calls.Films("s:scout"));
            Assert.Equal("/api/silicons/scout/call?silicon_video=1", Assert.Single(s.B.Heard).Path);
        });
    }

    /// <summary>The line is there from the moment the camera is on, also while it still rings, and the button goes by the grant.</summary>
    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    [InlineData(null)]
    public void With_only_a_silicon_the_camera_is_there_when_it_sees_and_not_otherwise(bool? sees)
    {
        var call = Call("ringing", true).With("invitations", J.Arr([J.Obj(("invitation_id", "i1"), ("state", "ringing"), ("to", Scout["account"]))]));
        using var s = Ready(call);
        s.B.On("GET", "/api/silicons/scout/call", J.Obj(("available", true), ("video", true)));
        s.B.On("POST", "/api/silicons/scout/call", J.Obj(("call", call), ("media", Media(sees: sees))));
        s.B.On("GET", "/api/calls/r1", _ => J.Obj(("call", call)));
        Pump.Run(async () =>
        {
            s.Calls.Place("s:scout", "Scout", new Who("si:scout", "Scout"), false, true);
            await Until.True(() => s.Calls.Now is { Phase: CallPhase.Ringing, Joined: true });
            var asked = Asked(s, "/api/silicons/scout/call")[0];
            Assert.True(asked.B("video") && asked.B("silicon_video"));
            var line = sees == true ? "Scout can see your video" : null;
            Assert.Equal(line, s.Calls.SeenBy);
            call = Call("active", true, Scout);
            await Until.True(() => s.Calls.Now!.Phase == CallPhase.On);
            Assert.Equal((sees == true, line), (s.Calls.Now!.Films, s.Calls.SeenBy));
            Assert.False(s.Calls.Seen);                                         // no picture but their own: it looks as a call with sound
            if (sees != true) { await Task.Delay(60); Assert.Empty(s.Eyes.Did); Assert.False(s.Calls.Camera!.Wanted); }
            else
            {
                await Until.True(() => s.Audio.Room.Out);
                s.Calls.Film(false);
                Assert.Null(s.Calls.SeenBy);
                await Until.True(() => s.Eyes.Lit == 0);
                Assert.True(s.Calls.Now.Films);
                s.Calls.Film(true);
                Assert.Equal(line, s.Calls.SeenBy);
                await Until.True(() => s.Eyes.Lit == 1);
                // The next grant says that they no longer do.
                s.B.On("POST", Joined, J.Obj(("media", Media("k2", false))));
                s.Audio.Drop();
                await Until.True(() => s.Audio.Did.Contains("join k2") && s.Calls.Now.Joined);
                await Until.True(() => s.Eyes.Lit == 0);
                Assert.Equal((false, null), (s.Calls.Now.Films, s.Calls.SeenBy));
            }
            await s.Calls.Close();
            Assert.Equal(0, s.Eyes.Lit);
        });
    }

    [Fact]
    public void The_line_says_what_the_newest_grant_says_for_any_camera()
    {
        using var s = Ready(Call("active", true, Noor, Scout, Juno));
        s.B.On("POST", Placed, J.Obj(("call", Call("active", true, Noor, Scout, Juno)), ("media", Media(sees: false))));
        var next = new Queue<bool?>([true, null]);
        s.B.On("POST", Joined, _ => J.Obj(("media", Media($"again {next.Count}", next.Dequeue()))));
        Pump.Run(async () =>
        {
            await On(s);
            Assert.Null(s.Calls.SeenBy);
            s.Audio.Room.Films("carbon:u-noor:d1");                             // somebody else's camera is one too
            Assert.Equal("Scout and Juno can’t see your video", s.Calls.SeenBy);
            s.Calls.Film(true);
            Assert.Equal("Scout and Juno can’t see your video", s.Calls.SeenBy);
            foreach (var (token, word) in new[] { ("again 2", "can"), ("again 1", "can’t") })
            {
                s.Audio.Drop();
                await Until.True(() => s.Audio.Did.Contains("join " + token) && s.Calls.Now!.Joined);
                Assert.Equal($"Scout and Juno {word} see your video", s.Calls.SeenBy);
                Assert.True(s.Calls.Now!.Films);                                // Noor is on it
            }
            await s.Calls.Close();
        });
    }

    // Hanging up, the other side hanging up, voicemail, the call going to another device, signing out, a dropped connection.
    [Theory]
    [InlineData("hang up")]
    [InlineData("they hang up")]
    [InlineData("voicemail")]
    [InlineData("moved")]
    [InlineData("signed out")]
    [InlineData("lost")]
    [InlineData("another call")]
    public void The_camera_is_off_after_every_way_a_call_can_end(string way)
    {
        var call = Call("active", true, Noor);
        using var s = Ready(call);
        s.B.On("GET", "/api/calls/r1", _ => J.Obj(("call", call)));
        s.B.On("POST", "/api/calls/r2/answer", J.Obj(("call", Call("active", true, Noor)), ("media", Media("k2"))));
        Pump.Run(async () =>
        {
            await On(s, true);
            await Until.True(() => s.Audio.Room.Out);
            Assert.Equal(1, s.Eyes.Lit);
            switch (way)
            {
                case "hang up": s.Calls.End(); break;
                case "they hang up": call = Call("ended"); break;
                case "voicemail": call = Call("voicemail"); break;
                case "moved": s.Hub.Repo.OnFeed(J.Obj(("type", "call.moved"), ("ringid", "r1"), ("device", "iPhone"), ("client", "x"))); break;
                case "signed out": await s.Hub.Repo.SignOut(); break;
                case "lost": s.B.On("POST", "/api/calls/r1/media", _ => new HttpResponseMessage(HttpStatusCode.BadGateway)); s.Audio.Drop(); break;
                case "another call":
                    s.Hub.Repo.OnFeed(J.Obj(("type", "call.ring"), ("call", J.Obj(("ringid", "r2"), ("invitation", "i2"), ("from", J.Obj(("id", "c:bo"), ("name", "Bo")))))));
                    s.Calls.Answer("r2");
                    break;
            }
            await Until.True(() => s.Eyes.Lit == 0);
            await Task.Delay(120);
            Assert.Equal(0, s.Eyes.Lit);
            Assert.False(s.Calls.Now?.Films == true && way == "voicemail");
            await s.Calls.Close();
        });
        Assert.DoesNotContain(s.Eyes.Did, x => x.Contains("twice") || x.Contains("two"));
    }

    [Fact]
    public void Refused_by_Windows_the_call_goes_on_with_sound()
    {
        using var s = Ready(Call("active", true, Noor));
        s.Eyes.Wrong["front"] = CameraTrouble.Refused;
        Pump.Run(async () =>
        {
            await On(s, true);
            await Until.True(() => s.Calls.Now!.Trouble == CameraTrouble.Refused);
            Assert.Equal(CallPhase.On, s.Calls.Now!.Phase);
            s.Eyes.Wrong.Clear();
            s.Calls.Film(true);
            Assert.Null(s.Calls.Now.Trouble);
            await Until.True(() => s.Eyes.Lit == 1);
            await s.Calls.Close();
        });
    }

    [Fact]
    public void A_picture_from_someone_not_known_yet_asks_who_they_are_at_once()
    {
        var call = Call("active", true);
        using var s = Ready(call);
        s.B.On("GET", "/api/calls/r1", _ => J.Obj(("call", call)));
        Pump.Run(async () =>
        {
            var calls = new Calls(s.Hub, s.Audio, s.Eyes) { Beat = TimeSpan.FromMinutes(1) };
            calls.Place("c:c2", "Noor", new Who("c:noor", "Noor"), false);
            await Until.True(() => calls.Now?.Phase == CallPhase.On);
            call = Call("active", true, Noor);
            s.Audio.Room.Films("carbon:u-noor:d1");
            await Until.True(() => calls.Seen);
            Assert.Equal("Noor", calls.Now!.Others[0].Who.Name);
            await calls.Close();
        });
    }

    // ---------- between their own devices ----------

    [Fact]
    public void A_call_is_sent_to_a_device_that_can_be_reached_and_taken_back()
    {
        using var s = Ready(Call("active", true, Noor));
        s.B.On("POST", "/api/calls/r1/send", J.Obj(("offer", J.Obj(("ringid", "r1")))));
        Pump.Run(async () =>
        {
            await On(s);
            await Until.True(() => s.Calls.Places.Count == 2);
            Assert.Equal(["Ana’s iPhone", "Pixel · Ring"], s.Calls.Places.Select(d => d.Label));
            s.Calls.SendTo(s.Calls.Places[0]);
            Assert.Equal("Ana’s iPhone", s.Calls.Now!.Sending);
            await Until.True(() => s.B.Heard.Any(h => h.Path == "/api/calls/r1/send" && h.Body.S("device") == "d-1"));
            s.Calls.TakeBack();
            Assert.Null(s.Calls.Now.Sending);
            await Until.True(() => s.B.Heard.Any(h => h.Method == "DELETE" && h.Path == "/api/calls/r1/send"));
            Assert.Equal(CallPhase.On, s.Calls.Now.Phase);
            await s.Calls.Close();
        });
    }

    [Theory]
    [InlineData("declined", "Not taken on Ana’s iPhone.")]
    [InlineData("expired", "No answer on Ana’s iPhone.")]
    [InlineData("withdrawn", null)]
    public void What_became_of_it_is_said_and_the_call_stays(string reason, string? words)
    {
        using var s = Ready(Call("active", true, Noor));
        Pump.Run(async () =>
        {
            await On(s);
            // Sent from another of their devices, or answered faster than the request.
            s.Hub.Repo.OnFeed(J.Obj(("type", "call.offer"), ("here", false), ("offer", J.Obj(("ringid", "r1"), ("to", J.Obj(("id", "d-1"), ("name", "Ana’s iPhone"), ("app", "Beetle")))))));
            Assert.Equal("Ana’s iPhone", s.Calls.Now!.Sending);
            s.Hub.Repo.OnFeed(J.Obj(("type", "call.offer.gone"), ("ringid", "r1"), ("reason", reason), ("here", false)));
            Assert.Null(s.Calls.Now.Sending);
            Assert.Equal(words, s.Calls.Now.Note);
            Assert.True(s.Calls.Busy);
            Assert.Empty(s.Calls.Offers);
            await s.Calls.Close();
        });
    }

    [Fact]
    public void One_that_cant_be_reached_is_said_and_the_call_goes_on_as_it_was()
    {
        using var s = Ready(Call("active", true, Noor));
        s.B.On("POST", "/api/calls/r1/send", _ => new HttpResponseMessage(HttpStatusCode.Conflict) { Content = new StringContent("""{"error":{"code":"device_offline","message":"That device isn’t open.","hint":"Open it there, and take the call from it."}}""") });
        Pump.Run(async () =>
        {
            await On(s);
            await Until.True(() => s.Calls.Places.Count == 2);
            s.Calls.SendTo(s.Calls.Places[0]);
            await Until.True(() => s.Calls.Now!.Sending is null);
            Assert.Contains("isn’t open", s.Calls.Now!.Note);
            await s.Calls.Close();
        });
    }

    private static J Offer(int ms = 60_000) => J.Obj(("ringid", "r1"), ("with", J.Obj(("id", "c:noor"), ("name", "Noor"))), ("video", true), ("from", J.Obj(("id", "d-1"), ("name", "Ana’s iPhone"), ("app", "Beetle"))), ("to", J.Obj(("id", "d-9"), ("name", "This PC"), ("app", "Beetle"))), ("expires_in_ms", ms));

    [Fact]
    public void A_call_sent_here_is_taken_as_it_was_there_muted_and_with_the_camera_on()
    {
        using var s = Ready(Call("active", true, Noor));
        s.B.On("POST", "/api/calls/r1/media", J.Obj(("call", Call("active", true, Noor)), ("media", Media("k9")), ("handoff", J.Obj(("muted", true), ("camera", true)))));
        Pump.Run(async () =>
        {
            var asked = new List<string>();
            s.Calls.Offered += o => asked.Add(o.With.Name);
            s.Hub.Repo.OnFeed(J.Obj(("type", "call.on"), ("on", J.Arr([J.Obj(("ringid", "r1"), ("with", J.Obj(("id", "c:noor"), ("name", "Noor"))), ("device", J.Obj(("name", "Ana’s iPhone"))), ("client", "ios-1"))]))));
            Assert.NotNull(s.Calls.Elsewhere);
            s.Hub.Repo.OnFeed(J.Obj(("type", "call.offer"), ("here", true), ("offer", Offer())));
            s.Hub.Repo.OnFeed(J.Obj(("type", "call.offer"), ("here", true), ("offer", Offer())));      // the feed and the start can both bring it
            Assert.Equal(["Noor"], asked);
            Assert.Single(s.Calls.Offers);
            Assert.Null(s.Calls.Elsewhere);                                                             // not asked twice
            Assert.DoesNotContain("tone ring", s.Audio.Did);
            s.Calls.Take("r1");
            Assert.Empty(s.Calls.Offers);
            await Until.True(() => s.Calls.Now?.Phase == CallPhase.On);
            Assert.Contains("join k9 muted", s.Audio.Did);
            Assert.True(s.Calls.Now!.Muted);
            Assert.True(s.B.Heard.First(h => h.Path == "/api/calls/r1/media").Body.B("take"));
            await Until.True(() => s.Audio.Room.Out);
            await s.Calls.Close();
        });
    }

    [Fact]
    public void Not_here_turns_it_down_and_one_nobody_takes_goes_by_itself()
    {
        using var s = Ready(Call("active", true, Noor));
        Pump.Run(async () =>
        {
            var ended = new List<string>();
            s.Calls.OfferEnded += ended.Add;
            s.Hub.Repo.OnFeed(J.Obj(("type", "calls"), ("ringing", J.Arr([])), ("offers", J.Arr([Offer()]))));
            Assert.Single(s.Calls.Offers);
            s.Calls.NotHere("r1");
            Assert.Empty(s.Calls.Offers);
            await Until.True(() => s.B.Heard.Any(h => h.Method == "DELETE" && h.Path == "/api/calls/r1/send"));
            s.Hub.Repo.OnFeed(J.Obj(("type", "call.offer"), ("here", true), ("offer", Offer(80))));
            await Until.True(() => s.Calls.Offers.Count == 0);
            Assert.Equal(["r1", "r1"], ended);
            s.Hub.Repo.OnFeed(J.Obj(("type", "call.offer"), ("here", false), ("offer", Offer())));      // to another device, of a call that is not here
            Assert.Empty(s.Calls.Offers);
        });
    }
}
