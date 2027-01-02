using System.Collections.Concurrent;
using System.Net;
using System.Net.Http;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Beetle.App.Talk;
using Beetle.App.Ui;
using Beetle.App.Views;
using Beetle.Core.Tests;
using LiveKit.Rtc;

namespace Beetle.App.Tests;

/// <summary>
/// The window of a call, in a real room: LiveKit's own server on this machine, Beetle's own calls and drawing, a second
/// person who is Beetle's room without a window, and a made-up camera, as build machines have none. It exists only here.
/// </summary>
[Faults]
public class VideoTests
{
    /// <summary>Two cameras that see red at their left and blue at their right.</summary>
    private sealed class MadeUp : ICameras
    {
        private sealed class On(MadeUp of, string id, ICameras.Frame frame) : ICameraOn
        {
            private readonly CancellationTokenSource _stop = new();
            public string Id => id;
            public int Width => 1280;
            public int Height => 720;
            public bool Back => false;
            public Task Run() => Task.Run(async () => { var b = Paint.RedAndBlue(1280, 720); while (!_stop.IsCancellationRequested) { frame(Paint.Made(1280, 720, b, 1280)); await Task.Delay(33); } });
            public Task Stop() { _stop.Cancel(); Interlocked.Decrement(ref of.Lit); return Task.CompletedTask; }
        }
        public int Lit, Ever;
        public Task<List<CameraInfo>> All() => Task.FromResult(new List<CameraInfo> { new("one", "Front camera"), new("two", "USB camera") });
        public Task<ICameraOn> Open(string? id, ICameras.Frame frame, Action<CameraTrouble> gone) { Interlocked.Increment(ref Lit); Ever++; var on = new On(this, id ?? "one", frame); _ = on.Run(); return Task.FromResult<ICameraOn>(on); }
    }

    /// <summary>Beetle's server as far as a call goes: one call, whose room is on this machine.</summary>
    private sealed class Ring(RoomServer rooms) : HttpMessageHandler
    {
        public ConcurrentQueue<(string Method, string Path, J Body)> Heard { get; } = [];
        /// <summary>A silicon is on it too, or nobody else but it. And whether it sees, as the next grant says.</summary>
        public bool Scout, Only, Sees;
        /// <summary>A call Ana placed to all of them, where everybody can come and go. Juno is still rung.</summary>
        public bool Several, Juno;
        private static J Rung(int i, J who, string state) => J.Obj(("invitation_id", $"i{i}"), ("state", state), ("from", Person("c:ana", "Ana", "u-ana")["account"]), ("to", who["account"]));
        private static J Person(string id, string name, string uuid) => J.Obj(("state", "joined"), ("media_identity", $"carbon:{uuid}:pc"), ("account", J.Obj(("id", id), ("uuid", uuid), ("display_name", name), ("kind", id.StartsWith("si:") ? "silicon" : "carbon"))));
        private J Call => Several ? J.Obj(("ringid", "r1"), ("state", "active"), ("video", true), ("created_by", Person("c:ana", "Ana", "u-ana")["account"]), ("participants", J.Arr([Person("c:ana", "Ana", "u-ana"), .. Others])),
            ("invitations", J.Arr([.. Others.Select((p, i) => Rung(i + 1, p, "accepted")), .. Juno ? new[] { Rung(9, Person("si:juno", "Juno", "u-juno"), "ringing") } : []]))) : J.Obj(("ringid", "r1"), ("state", "active"), ("video", true), ("participants", J.Arr([Person("c:ana", "Ana", "u-ana"), .. Others])),
            ("invitations", J.Arr([J.Obj(("invitation_id", "i1"), ("state", "accepted"), ("to", Others[0]["account"]))])));
        private J[] Others => [.. Only ? new J[] { } : [Person("c:noor", "Noor", "u-noor")], .. Scout || Only ? new[] { Person("si:scout", "Scout", "u-scout") } : []];
        private J In => J.Obj(("call", Call), ("media", J.Obj(("url", rooms.Url), ("token", rooms.Into("call", "carbon:u-ana:pc").Token), ("identity", "carbon:u-ana:pc"), ("silicon_video", Sees))));

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage q, CancellationToken ct)
        {
            var (m, path) = (q.Method.Method, q.RequestUri!.AbsolutePath);
            var body = q.Content is { } c && J.Parse(await c.ReadAsByteArrayAsync(ct)) is { } b ? b : J.Null;
            Heard.Enqueue((m, path, body));
            if (path == "/api/calls/r1/invite") Juno = true;
            if (path == "/api/calls/r1/remove") { if (body.S("to") == "si:juno") Juno = false; else Scout = false; }
            var said = (m, path) switch
            {
                ("POST", "/api/calls/r1/invite") or ("POST", "/api/calls/r1/remove") => J.Obj(("call", Call), ("notRung", J.Arr([]))),
                ("POST", "/api/calls/r1/join") => In,
                ("GET", "/api/chats/c2/call") or ("GET", "/api/silicons/scout/call") => J.Obj(("available", true), ("video", true)),
                ("POST", "/api/chats/c2/call") or ("POST", "/api/silicons/scout/call") or ("POST", "/api/calls/r1/answer") or ("POST", "/api/calls/r1/media") => In,
                ("GET", "/api/calls/r1") => J.Obj(("call", Call)),
                ("GET", "/api/calls/devices") => J.Obj(("devices", J.Arr([J.Obj(("id", "d-1"), ("name", "Ana’s iPhone"), ("platform", "ios"), ("app", "Beetle"), ("reachable", true)), J.Obj(("id", "d-3"), ("name", "Studio PC"), ("platform", "windows"), ("app", "Ring"), ("reachable", true))]))),
                _ => J.Obj(("ok", true)),
            };
            return new(HttpStatusCode.OK) { Content = new StringContent(said.ToString()) };
        }
    }

    private sealed class Around : IDisposable
    {
        public RoomServer Rooms { get; } = new();
        public Ring Ring { get; }
        public MadeUp Eyes { get; } = new();
        /// <summary>This PC's screens, as made up as the cameras.</summary>
        public MadeUp Shown { get; } = new();
        public Hub Hub { get; }
        public Calls Calls { get; }
        private readonly Stage _stage;
        public Around()
        {
            Ring = new Ring(Rooms);
            _stage = new Stage("video", Ring);
            Hub = _stage.Hub;
            (Hub.Prefs["call_notice"], Hub.Prefs["call_notice_by"]) = (CallNotice.Today, Hub.Session.Current!.Name!);
            Hub.Prefs["features"] = J.Obj(("addToCall", true), ("removeFromCall", true), ("joinCall", true), ("shareScreen", true));
            Hub.Repo.Restore();
            Calls = Here.Calls = new Calls(Hub, new CallAudio(), Eyes, Shown) { Beat = TimeSpan.FromMilliseconds(300) };
            Calls.Changed += CallWindow.Follow;
        }
        public CallWindow Window => CallWindow.Now ?? throw new InvalidOperationException("There is no window of a call.");
        public async Task On(bool video = false) { Calls.Place("c:c2", "Noor", new Who("c:noor", "Noor"), false, video); await Until(() => Calls.Now is { Phase: CallPhase.On, Films: true }, () => $"the call: {Calls.Now}", 40); }
        public async Task<(Room Room, RoomSight Sight)> Noor()
        {
            var room = new Room();
            var sight = new RoomSight(room, SynchronizationContext.Current!);
            var g = Rooms.Into("call", "carbon:u-noor:pc");
            await room.ConnectAsync(g.Url, g.Token, new RoomOptions { AutoSubscribe = true, Dynacast = true, AdaptiveStream = true });
            return (room, sight);
        }
        /// <summary>Its window is gone before its calls are: the next one has a window of its own.</summary>
        public async Task Gone() { Calls.Changed -= CallWindow.Follow; if (CallWindow.Now is { } w) await Pc.Left((FrameworkElement)w.Content, w.Close); }
        public void Dispose() { Rooms.Dispose(); _stage.Dispose(); }
    }

    /// <summary>Joining lets go of the room before it first, which takes a moment. What they press in it counts.</summary>
    [Fact]
    public void Hanging_up_or_muting_while_it_joins_again_counts() => Assert.True(Pc.One.On.InvokeAsync(async () =>
    {
        // Nobody is there: whether it asks at all is the question.
        var nowhere = new MediaGrant(J.Obj(("url", "ws://127.0.0.1:9"), ("token", "none"), ("identity", "me")));
        var audio = new CallAudio();
        var joins = audio.Join(nowhere, false);
        await audio.Leave();
        await Assert.ThrowsAsync<OperationCanceledException>(() => joins);
        // Another call's joining ends the one before it as well.
        var (first, second) = (audio.Join(nowhere, false), audio.Join(nowhere, false));
        await Assert.ThrowsAsync<OperationCanceledException>(() => first);
        audio.Mute(true);
        Assert.IsNotType<OperationCanceledException>(await Record.ExceptionAsync(() => second));
        joins = audio.Join(nowhere, false);
        audio.Mute(true);
        Assert.NotNull(await Record.ExceptionAsync(() => joins));
        Assert.True(audio.Muted, "They pressed Mute, and it is not muted.");
        await audio.Leave();
    }).Task.Unwrap().Wait(TimeSpan.FromSeconds(120)), "It did not end.");

    private static void Do(Func<Around, Task> what) => Assert.True(Pc.One.On.InvokeAsync(async () =>
    {
        using var a = new Around();
        try { await what(a); }
        finally { a.Calls.NotNow(); await a.Calls.Close(); if (a.Calls.Now is not null) a.Calls.End(); foreach (var o in a.Calls.Offers.ToList()) a.Calls.NotHere(o.RingId); await a.Gone(); }
    }).Task.Unwrap().Wait(TimeSpan.FromSeconds(150)), "It did not end.");

    private static async Task Until(Func<bool> so, Func<string> what, int seconds = 20)
    {
        for (var i = 0; i < seconds * 20; i++) { if (so()) return; await Task.Delay(50); }
        Assert.Fail("It never came: " + what());
    }
    private static T? Find<T>(Window w, string id) where T : FrameworkElement => Make.Under(w).OfType<T>().FirstOrDefault(e => AutomationProperties.GetAutomationId(e) == id && e.IsVisible);
    private static void Press(Window w, string id) { var b = Find<ButtonBase>(w, id); Assert.True(b is { IsEnabled: true }, $"No {id} to press."); b!.RaiseEvent(new RoutedEventArgs(ButtonBase.ClickEvent)); }

    private static RenderTargetBitmap Drawn(FrameworkElement e)
    {
        var b = new RenderTargetBitmap(Math.Max(1, (int)e.ActualWidth), Math.Max(1, (int)e.ActualHeight), 96, 96, PixelFormats.Pbgra32);
        var v = new DrawingVisual();
        // (Its own place and size: left alone, the brush begins where the first thing is drawn, and the empty ground beside a picture is lost.
        // The brush counts from the corner of what it stands in.)
        var at = VisualTreeHelper.GetOffset(e);
        using (var d = v.RenderOpen()) d.DrawRectangle(new VisualBrush(e) { Stretch = Stretch.None, ViewboxUnits = BrushMappingMode.Absolute, Viewbox = new(at.X, at.Y, Math.Max(1, e.ActualWidth), Math.Max(1, e.ActualHeight)) }, null, new(0, 0, e.ActualWidth, e.ActualHeight));
        b.Render(v);
        return b;
    }
    private static string At(FrameworkElement e, double x, double y)
    {
        var (b, p) = (Drawn(e), new byte[4]);
        b.CopyPixels(new Int32Rect((int)(x * (b.PixelWidth - 1)), (int)(y * (b.PixelHeight - 1)), 1, 1), p, 4, 0);
        return p switch { [< 80, < 80, > 170, _] => "red", [> 170, < 80, < 80, _] => "blue", _ => $"{p[2]},{p[1]},{p[0]}" };
    }

    [RoomFact]
    public void Each_sees_the_other_the_window_grows_for_it_and_the_camera_is_off_at_the_end() => Do(async a =>
    {
        await a.On();
        var w = a.Window;
        Assert.InRange(w.ActualWidth, 340, 380);
        Assert.NotNull(Find<ButtonBase>(w, "call-video"));
        Assert.Equal(0, a.Eyes.Lit);
        w.UpdateLayout();
        var (end, all) = (Find<ButtonBase>(w, "call-end")!, (FrameworkElement)w.Content);
        Assert.True(end.TransformToAncestor(all).Transform(new(end.ActualWidth, 0)).X <= all.ActualWidth - 21, "The button that ends the call is cut off.");
        Proof.Keep(w, "call-card");

        // Noor's camera: the window grows, and nothing of ours turns on.
        var (room, noor) = await a.Noor();
        var picture = Paint.Halves(1280, 720, Paint.Blue, Paint.Red, 1280);
        using var stop = new CancellationTokenSource();
        var film = Task.Run(async () => { while (!stop.IsCancellationRequested) { noor.Push(Paint.Made(1280, 720, picture, 1280)); await Task.Delay(33); } });
        await noor.Publish(1280, 720);
        await Until(() => a.Calls.Seen && w.ActualWidth > 700, () => $"a large window ({w.ActualWidth}, seen: {a.Calls.Seen})");
        var stage = Make.Under(w).OfType<CallStage>().Single();
        await Until(() => At(stage, 0.2, 0.5) == "blue" && At(stage, 0.8, 0.5) == "red", () => $"Noor's picture: {At(stage, 0.2, 0.5)} and {At(stage, 0.8, 0.5)}", 30);
        Assert.Equal((0, 0), (a.Eyes.Ever, noor.On.Count));

        // Ours: Noor sees it as it is, we see it as in a mirror.
        Press(w, "call-video");
        await Until(() => noor.On.ContainsKey("carbon:u-ana:pc"), () => "our camera, at Noor's");
        var ours = noor.On["carbon:u-ana:pc"];
        await Until(() => ours.Count > 5, () => "our pictures, at Noor's", 30);
        var (left, right) = ((0, 0, 0), (0, 0, 0));
        ours.Read((b, wide, high, _) => { (int, int, int) P(double x) { var i = (high / 2 * wide + (int)(x * wide)) * 4; return (b[i + 2], b[i + 1], b[i]); } (left, right) = (P(0.2), P(0.8)); });
        Assert.True(left is ( > 200, < 60, < 60) && right is ( < 60, < 60, > 200), $"Noor sees {left} and {right}");
        var own = Make.Under(w).OfType<SelfView>().Single();
        await Until(() => own.IsVisible && At(own, 0.2, 0.5) == "blue" && At(own, 0.8, 0.5) == "red", () => $"our own picture, mirrored: {At(own, 0.2, 0.5)} and {At(own, 0.8, 0.5)}");
        await Until(() => Find<ButtonBase>(w, "choose-camera") is not null, () => "a choice of cameras");
        Proof.Keep(w, "call-large");

        // The controls go away by themselves.
        await Until(() => w.Quiet, () => "a picture without controls");
        Proof.Keep(w, "call-large-quiet");

        // Small, on top of everything, and it still shows Noor.
        w.Shrink(true);
        w.UpdateLayout();
        Assert.True(w.Topmost && w.WindowStyle == WindowStyle.None && w.ActualWidth < 400);
        await Until(() => (At(stage, 0.2, 0.3), At(stage, 0.8, 0.3)) == ("blue", "red"), () => $"Noor, in the small window: {At(stage, 0.2, 0.3)} and {At(stage, 0.8, 0.3)}");
        Assert.False(own.IsVisible);
        Proof.Keep(w, "call-small");
        var feed = a.Calls.Sight!.On["carbon:u-noor:pc"];
        await Until(() => feed.Width is > 0 and < 1000, () => $"a smaller picture for the small window ({feed.Width})", 25);
        w.Shrink(false);
        Assert.False(w.Topmost);

        // Minimised, no picture is asked for.
        w.WindowState = WindowState.Minimized;
        await Until(() => feed.Age > TimeSpan.FromSeconds(1), () => "a pause while nobody looks", 25);
        w.WindowState = WindowState.Normal;
        await Until(() => feed.Age < TimeSpan.FromMilliseconds(500), () => "the picture again", 25);

        // Noor turns it off: a card again, with ours still on.
        await noor.Unpublish();
        await Until(() => !a.Calls.Seen && w.ActualWidth < 400, () => "the card");
        Assert.True(own.IsVisible);
        Assert.Equal(1, a.Eyes.Lit);
        Proof.Keep(w, "call-card-own-camera");

        Press(w, "call-end");
        await Until(() => a.Eyes.Lit == 0, () => "a camera that is off");
        await Until(() => noor.On.Count == 0, () => "that Noor no longer sees us");
        await Until(() => CallWindow.Now is null, () => "that the window goes");
        stop.Cancel();
        await film;
        noor.Dispose();
        await room.DisconnectAsync();
        room.Dispose();
        Assert.Contains(a.Ring.Heard, h => h.Path == "/api/calls/r1/leave");
    });

    [RoomFact]
    public void Whether_a_silicon_sees_stays_to_be_read_when_the_controls_go_away() => Do(async a =>
    {
        (a.Ring.Scout, a.Ring.Sees) = (true, true);
        await a.On(true);
        var w = a.Window;
        var (room, noor) = await a.Noor();
        var picture = Paint.Halves(1280, 720, Paint.Blue, Paint.Red, 1280);
        using var stop = new CancellationTokenSource();
        var film = Task.Run(async () => { while (!stop.IsCancellationRequested) { noor.Push(Paint.Made(1280, 720, picture, 1280)); await Task.Delay(33); } });
        await noor.Publish(1280, 720);
        await Until(() => a.Calls.Seen && a.Eyes.Lit == 1 && w.ActualWidth > 700, () => $"a large window ({w.ActualWidth}, seen: {a.Calls.Seen}, cameras: {a.Eyes.Lit})");
        bool Recorded() => Make.Under(w).OfType<TextBlock>().Any(t => t.IsVisible && t.Text.StartsWith("Recorded and transcribed", StringComparison.Ordinal));

        await Until(() => w.Quiet, () => "a picture without controls");
        w.UpdateLayout();
        Assert.Equal("Scout can see your video", Find<TextBlock>(w, "call-seen-by")?.Text);
        Assert.Null(Find<ButtonBase>(w, "call-end"));
        Assert.False(Recorded());
        Proof.Keep(w, "call-large-quiet-silicon-sees");

        // A key brings the rest back.
        w.RaiseEvent(new System.Windows.Input.KeyEventArgs(System.Windows.Input.Keyboard.PrimaryDevice, PresentationSource.FromVisual(w)!, 0, System.Windows.Input.Key.LeftShift) { RoutedEvent = System.Windows.Input.Keyboard.PreviewKeyDownEvent });
        w.UpdateLayout();
        Assert.True(Recorded());
        Assert.NotNull(Find<TextBlock>(w, "call-seen-by"));

        Press(w, "call-end");
        await Until(() => a.Eyes.Lit == 0 && CallWindow.Now is null, () => "that it is over");
        stop.Cancel();
        await film;
        noor.Dispose();
        await room.DisconnectAsync();
        room.Dispose();
    });

    [RoomFact]
    public void A_video_call_that_rings_can_be_taken_with_sound_only_and_sent_to_another_device() => Do(async a =>
    {
        a.Hub.Repo.OnFeed(J.Obj(("type", "call.ring"), ("call", J.Obj(("ringid", "r1"), ("invitation", "i1"), ("video", true), ("from", J.Obj(("id", "c:noor"), ("name", "Noor")))))));
        var w = a.Window;
        w.UpdateLayout();
        Assert.NotNull(Find<ButtonBase>(w, "call-answer-video"));
        Assert.True(w.Topmost);
        Proof.Keep(w, "call-rings");
        a.Ring.Scout = true;
        Press(w, "call-answer");
        await Until(() => a.Calls.Now is { Phase: CallPhase.On, Films: true }, () => "the call");
        Assert.Equal(0, a.Eyes.Ever);

        await Until(() => a.Calls.Places.Count == 2 && Find<ButtonBase>(w, "call-send") is not null, () => "where it can be sent");
        a.Calls.SendTo(a.Calls.Places[0]);
        w.UpdateLayout();
        Assert.Equal("Waiting for Ana’s iPhone…", Find<TextBlock>(w, "call-state")!.Text);
        Proof.Keep(w, "call-sent");
        await Until(() => a.Ring.Heard.Any(h => h.Path == "/api/calls/r1/send" && h.Body.S("device") == "d-1"), () => "that it was sent");
        a.Hub.Repo.OnFeed(J.Obj(("type", "call.offer.gone"), ("ringid", "r1"), ("reason", "declined")));
        Assert.Equal("Not taken on Ana’s iPhone.", a.Calls.Now!.Note);

        // With a silicon on it, it is said whether that one sees the camera. This grant says no.
        Press(w, "call-video");
        await Until(() => a.Eyes.Lit == 1, () => "our camera");
        w.UpdateLayout();
        Assert.Equal("Scout can’t see your video", Find<TextBlock>(w, "call-seen-by")!.Text);
        Proof.Keep(w, "call-silicon-does-not-see");

        // It goes to the phone: the camera here is off, and the call there is left alone.
        a.Hub.Repo.OnFeed(J.Obj(("type", "call.moved"), ("ringid", "r1"), ("device", "Ana’s iPhone"), ("client", "x")));
        await Until(() => a.Eyes.Lit == 0, () => "a camera that is off");
        Assert.Equal("Moved to Ana’s iPhone", a.Calls.Now!.Words);
        Assert.DoesNotContain(a.Ring.Heard, h => h.Path == "/api/calls/r1/leave");
        await Until(() => a.Calls.Now is null, () => "that it is over");

        // And back from it: asked quietly, taken with a press, as it was there.
        a.Hub.Repo.OnFeed(J.Obj(("type", "call.offer"), ("here", true), ("offer", J.Obj(("ringid", "r1"), ("with", J.Obj(("id", "c:noor"), ("name", "Noor"))), ("from", J.Obj(("id", "d-1"), ("name", "Ana’s iPhone"), ("app", "Beetle"))), ("to", J.Obj(("id", "d-9"), ("name", "This PC"))), ("expires_in_ms", 60000)))));
        w = a.Window;
        w.UpdateLayout();
        Proof.Keep(w, "call-offer");
        Press(w, "offer-take");
        await Until(() => a.Calls.Now is { Phase: CallPhase.On }, () => "the call, here again");
        Assert.True(a.Ring.Heard.Last(h => h.Path == "/api/calls/r1/media").Body.B("take"));
    });

    /// <summary>The notice and its two answers, all in the window: a text that is too long would push the last button out of it.</summary>
    private static void Notice(Window w, bool changed)
    {
        w.UpdateLayout();
        var all = (FrameworkElement)w.Content;
        double Foot(FrameworkElement e) => e.TransformToAncestor(all).Transform(new(0, e.ActualHeight)).Y;
        var says = Make.Under(w).OfType<TextBlock>().Where(t => t.IsVisible).ToList();
        Assert.Equal(changed ? CallNotice.Changed : null, Find<TextBlock>(w, "notice-changed")?.Text);
        Assert.Single(says, t => t.Text == CallNotice.Recorded);
        var last = Assert.Single(says, t => t.Text == CallNotice.Heard);
        var (agree, not) = (Find<ButtonBase>(w, "call-agree")!, Find<ButtonBase>(w, "call-not-now")!);
        Assert.True(Foot(last) <= Foot(agree) - agree.ActualHeight && Foot(agree) < Foot(not) - not.ActualHeight && Foot(not) <= all.ActualHeight - 17, $"The text ends at {Foot(last)}, the buttons at {Foot(agree)} and {Foot(not)}, of {all.ActualHeight}.");
    }

    [RoomFact]
    public void A_silicon_is_called_with_video_after_the_notice_and_the_camera_is_there_only_when_it_sees() => Do(async a =>
    {
        void Call() => a.Calls.Place("s:scout", "Scout", new Who("si:scout", "Scout"), false, true);
        List<J> Placed() => a.Ring.Heard.Where(h => h is { Method: "POST", Path: "/api/silicons/scout/call" }).Select(h => h.Body).ToList();
        (a.Ring.Only, a.Ring.Sees) = (true, true);
        Assert.True(await a.Calls.Films("s:scout"));

        // They agreed to the notice before this one: asked again, with what is new said first.
        a.Calls.Notice.AskAgain();
        a.Hub.Prefs["recording_consent"] = true;
        Call();
        Notice(a.Window, true);
        Proof.Keep(a.Window, "call-notice-changed");
        Press(a.Window, "call-not-now");
        await Until(() => CallWindow.Now is null, () => "that the notice goes");
        Assert.Empty(Placed());

        // Somebody new.
        a.Calls.Notice.AskAgain();
        Call();
        Notice(a.Window, false);
        Proof.Keep(a.Window, "call-notice");
        Press(a.Window, "call-agree");
        await Until(() => a.Calls.Now is { Phase: CallPhase.On, Films: true } && a.Eyes.Lit == 1, () => $"the call with a camera: {a.Calls.Now}", 40);
        Assert.True(Assert.Single(Placed()) is var asked && asked.B("video") && asked.B("silicon_video"));

        // No other picture: the card as in a call with sound, Scout's face in the middle and our own camera in the corner.
        var w = a.Window;
        var own = Make.Under(w).OfType<SelfView>().Single();
        await Until(() => own.IsVisible && At(own, 0.2, 0.5) == "blue", () => $"our own picture: {At(own, 0.2, 0.5)}");
        Assert.InRange(w.ActualWidth, 340, 380);
        Assert.False(Make.Under(w).OfType<CallStage>().Single().IsVisible);
        Assert.Contains(Make.Under(w).OfType<Avatar>(), f => f.IsVisible && f.ActualWidth >= 90);
        Assert.Equal("Scout can see your video", Find<TextBlock>(w, "call-seen-by")!.Text);
        Proof.Keep(w, "call-silicon-sees");
        Press(w, "call-video");
        w.UpdateLayout();
        Assert.Null(Find<TextBlock>(w, "call-seen-by"));
        await Until(() => a.Eyes.Lit == 0, () => "a camera that is off");
        Press(w, "call-video");
        w.UpdateLayout();
        Assert.Equal("Scout can see your video", Find<TextBlock>(w, "call-seen-by")!.Text);         // at once, not when the camera has started
        await Until(() => a.Eyes.Lit == 1, () => "the camera again");
        Press(w, "call-end");
        await Until(() => a.Eyes.Lit == 0 && a.Calls.Now is null && CallWindow.Now is null, () => "that it is over");

        // A grant that says no: a call with sound, without a button and without a camera.
        var ever = a.Eyes.Ever;
        a.Ring.Sees = false;
        Call();
        await Until(() => a.Calls.Now is { Phase: CallPhase.On }, () => $"the call: {a.Calls.Now}", 40);
        await Task.Delay(500);
        w = a.Window;
        w.UpdateLayout();
        Assert.NotNull(Find<ButtonBase>(w, "call-mute"));
        Assert.Null(Find<ButtonBase>(w, "call-video"));
        Assert.Null(Find<TextBlock>(w, "call-seen-by"));
        Assert.Equal((ever, 0), (a.Eyes.Ever, a.Eyes.Lit));
    });

    [RoomFact]
    public void People_come_and_go_and_a_screen_is_seen_whole_with_the_others_above_it() => Do(async a =>
    {
        (a.Ring.Several, a.Ring.Scout, a.Ring.Sees) = (true, true, true);
        await a.On();
        var w = a.Window;
        List<FrameworkElement> Ids(string id) => Make.Under(w).OfType<FrameworkElement>().Where(e => AutomationProperties.GetAutomationId(e) == id && e.IsVisible).ToList();
        string[] Names() => [.. Ids("call-name").Select(AutomationProperties.GetName).Order()];
        // Every button of it is in the window, whole, and none lies on another.
        void Fits()
        {
            w.UpdateLayout();
            var all = (FrameworkElement)w.Content;
            var at = Ids("call-end").Concat(new[] { "call-mute", "call-video", "call-share", "call-send", "call-add", "call-small" }.SelectMany(Ids)).Select(b => b.TransformToAncestor(all).TransformBounds(new Rect(b.RenderSize))).OrderBy(r => r.Left).ToList();
            Assert.True(at.Count >= 5 && at[0].Left >= 0 && at[^1].Right <= all.ActualWidth + 0.5 && at.Zip(at.Skip(1)).All(p => p.First.Right <= p.Second.Left + 0.5), $"{string.Join("; ", at)} in {all.ActualWidth}");
        }

        await Until(() => Ids("call-person").Count == 2, () => $"the two others ({Ids("call-person").Count}): {a.Calls.Now}");
        Assert.Equal("Noor and Scout", a.Calls.Now!.Title);
        await Until(() => a.Calls.Places.Count == 2 && Ids("call-send").Count == 1, () => "where it can be sent");
        Fits();
        Proof.Keep(w, "call-card-several");

        // Somebody more: the list of people, and then one who is still rung.
        Press(w, "call-add");
        w.UpdateLayout();
        Assert.False(Find<ButtonBase>(w, "call-add-them")!.IsEnabled);
        var all = (FrameworkElement)w.Content;
        var add = Ids("call-add-them").Single();
        Assert.True(add.TransformToAncestor(all).TransformBounds(new Rect(add.RenderSize)).Bottom <= all.ActualHeight, "Add is out of the window.");
        Proof.Keep(w, "call-add");
        Press(w, "call-add-close");
        a.Calls.Add([new Who("si:juno", "Juno")]);
        w.UpdateLayout();
        Assert.Equal("Ringing Juno…", Find<TextBlock>(w, "call-rings")?.Text);
        Assert.Equal(0.4, Make.Under(w).OfType<Avatar>().Single(f => f.IsVisible && f.Opacity < 1).Opacity);
        await Until(() => a.Ring.Heard.Any(h => h.Path == "/api/calls/r1/invite") && Ids("call-person").Count == 3 && Ids("call-stop-ring").Count == 1, () => "that Juno is rung");
        Proof.Keep(w, "call-card-rings");
        Press(w, "call-stop-ring");
        await Until(() => a.Calls.Now!.Note == "Stopped ringing Juno.", () => $"that it stopped: {a.Calls.Now!.Note}");

        // Noor shows a screen: it has the room, nothing of it is cut off, and Scout is above it.
        var (room, noor) = await a.Noor();
        var picture = Paint.Halves(1280, 960, Paint.Blue, Paint.Red, 1280);
        using var stop = new CancellationTokenSource();
        var film = Task.Run(async () => { while (!stop.IsCancellationRequested) { noor.Screen.Push(Paint.Made(1280, 960, picture, 1280)); await Task.Delay(66); } });
        await noor.Screen.Publish(1280, 960);
        await Until(() => a.Calls.Seen && w.ActualWidth > 700, () => $"a large window ({w.ActualWidth}, seen: {a.Calls.Seen})");
        await Until(() => Names() is ["Noor’s screen", "Scout, AI"], () => $"who is shown: {string.Join(", ", Names())}");
        var stage = Make.Under(w).OfType<CallStage>().Single();
        // (Three by two in a wide window: beside it the ground is seen, and its own colours reach its edges.)
        var tile = Make.Under(stage).OfType<Film>().Where(f => f.IsVisible).OrderByDescending(f => f.ActualWidth).First();
        await Until(() => At(tile, 0.35, 0.5) == "blue" && At(tile, 0.65, 0.5) == "red" && At(tile, 0.02, 0.5) is not ("blue" or "red"), () => $"Noor's whole screen: {At(tile, 0.02, 0.5)}, {At(tile, 0.35, 0.5)} and {At(tile, 0.65, 0.5)}", 30);
        // (The controls may have gone away meanwhile.)
        w.Shrink(false);
        Fits();
        Proof.Keep(w, "call-screen");

        // Ours, in the camera's place. It stays to be read when the controls go away.
        Press(w, "call-video");
        await Until(() => a.Eyes.Lit == 1, () => "our camera");
        a.Calls.Share("one");
        await Until(() => a.Shown.Lit == 1 && a.Eyes.Lit == 0 && noor.On.TryGetValue("carbon:u-ana:pc", out var f) && f is { Screen: true, Count: > 2 }, () => $"our screen, at Noor's ({a.Shown.Lit}, {a.Eyes.Lit})", 30);
        w.UpdateLayout();
        Assert.Equal("You’re sharing your screen. Scout can see it", Find<TextBlock>(w, "call-shown")?.Text);
        ShareSign.Show(a.Calls.Shown);
        var sign = ShareSign.Now!;
        sign.UpdateLayout();
        Assert.NotNull(Find<ButtonBase>(sign, "stop-sharing"));
        Proof.Keep(sign, "call-share-sign");
        Proof.Keep(w, "call-sharing");
        await Until(() => w.Quiet, () => "a picture without controls");
        Assert.NotNull(Find<TextBlock>(w, "call-shown"));
        Press(sign, "stop-sharing");
        ShareSign.Show(a.Calls.Shown);
        Assert.Null(ShareSign.Now);
        await Until(() => a.Shown.Lit == 0 && noor.On.Count == 0, () => "that Noor no longer sees it");

        // Scout is taken off it: it is a call of two again, and the screen fills the window.
        a.Calls.Remove(a.Calls.Now!.People.Single(p => p.Who.Id == "si:scout"));
        await Until(() => a.Calls.Now!.Note == "Scout was removed from the call." && a.Calls.Now.Title == "Noor" && Names().Length == 0, () => $"{a.Calls.Now!.Note}, {a.Calls.Now.Title}, {string.Join(", ", Names())}");
        Proof.Keep(w, "call-screen-two");
        w.Shrink(false);
        w.UpdateLayout();
        Press(w, "call-end");
        await Until(() => CallWindow.Now is null, () => "that it is over");
        stop.Cancel();
        await film;
        noor.Dispose();
        await room.DisconnectAsync();
        room.Dispose();
    });

    [RoomFact]
    public void A_groups_call_that_goes_on_is_at_the_top_of_its_chat_to_be_joined() => Do(async a =>
    {
        (a.Ring.Several, a.Ring.Scout) = (true, true);
        var view = new ChatView(a.Hub.Chats.Of("c:c2"));
        var w = new Window { Width = 620, Height = 500, Title = "beetle-test", FontFamily = Skin.Font, FontSize = 15, UseLayoutRounding = true, Content = view };
        try
        {
            w.Show();
            w.UpdateLayout();
            Assert.Null(Find<ButtonBase>(w, "join-call"));
            a.Hub.Repo.OnFeed(J.Obj(("type", "call.open"), ("open", J.Arr([J.Obj(("ringid", "r1"), ("cid", "c2"), ("count", 2), ("on", J.Arr([J.Obj(("id", "c:noor"), ("name", "Noor Khan")), J.Obj(("id", "si:scout"), ("name", "Scout"))])))]))));
            w.UpdateLayout();
            Assert.Single(Make.Under(w).OfType<TextBlock>(), t => t.IsVisible && t.Text == "Noor and Scout are on a call");
            Proof.Keep(w, "chat-going-call");
            Press(w, "join-call");
            await Until(() => a.Calls.Now is { Phase: CallPhase.On }, () => $"the call: {a.Calls.Now}", 40);
            w.UpdateLayout();
            Assert.Null(Find<ButtonBase>(w, "join-call"));
            Assert.Contains(a.Ring.Heard, h => h is { Method: "POST", Path: "/api/calls/r1/join" });
            Assert.DoesNotContain(a.Ring.Heard, h => h is { Method: "POST", Path: "/api/chats/c2/call" });
        }
        finally { view.Close(); w.Close(); }
    });

    [Fact]
    public void This_PCs_screens_give_a_picture_of_their_own_shape_and_one_that_is_gone_gives_none() => Assert.True(Pc.One.On.InvokeAsync(async () =>
    {
        var screens = new Screens();
        var all = await screens.All();
        Assert.NotEmpty(all);
        foreach (var s in all)
        {
            var (pictures, size, several) = (0, (0, 0), new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously));
            var on = await screens.Open(s.Id, p => { size = (p.Width, p.Height); if (++pictures == 3) several.TrySetResult(); }, _ => { });
            // (A still one is sent again every second.)
            await several.Task.WaitAsync(TimeSpan.FromSeconds(15));
            Assert.Equal((on.Width, on.Height), size);
            Assert.True(size is ( > 300, > 200) and ( <= 1920, <= 1920), $"{size}");
            await on.Stop();
            var then = pictures;
            await Task.Delay(1500);
            Assert.Equal(then, pictures);
        }
        Assert.Equal(CameraTrouble.NotFound, (await Assert.ThrowsAsync<CameraException>(() => screens.Open("none", _ => { }, _ => { }))).Trouble);
        Assert.Equal(CameraTrouble.NotFound, (await Assert.ThrowsAsync<CameraException>(() => screens.Open(null, _ => { }, _ => { }))).Trouble);
    }).Task.Unwrap().Wait(TimeSpan.FromSeconds(60)), "It did not end.");

    // Build machines have no camera, and then it must be said so; a PC with one lights it for a moment and lets it go.
    [Fact]
    public void Windows_own_cameras_give_a_picture_or_say_why_not() => Pc.One.On.InvokeAsync(async () =>
    {
        var eyes = new Eyes();
        var got = new TaskCompletionSource<(int, int)>(TaskCreationOptions.RunContinuationsAsynchronously);
        var all = await eyes.All();
        try
        {
            var on = await eyes.Open(null, p => got.TrySetResult((p.Width, p.Height)), _ => { });
            Assert.NotEmpty(all);
            Assert.Equal((on.Width, on.Height), await got.Task.WaitAsync(TimeSpan.FromSeconds(20)));
            await on.Stop();
            await (await eyes.Open(on.Id, _ => { }, _ => { })).Stop();
        }
        catch (CameraException e) { Assert.True(e.Trouble == CameraTrouble.Refused || (all.Count == 0 && e.Trouble == CameraTrouble.NotFound), e.ToString()); }
    }).Task.Unwrap().Wait(TimeSpan.FromSeconds(60));

    [Fact]
    public void The_format_nearest_to_a_calls_picture_is_taken()
    {
        (string, int, int, double)[] webcam = [("YUY2", 1280, 720, 10), ("YUY2", 640, 480, 30), ("MJPG", 1920, 1080, 30), ("MJPG", 1280, 720, 30), ("NV12", 640, 360, 30), ("H264", 1280, 720, 30)];
        Assert.Equal(("MJPG", 1280, 720, 30d), webcam.Where(f => Eyes.Far(f.Item1, f.Item2, f.Item3, f.Item4) is not null).MinBy(f => Eyes.Far(f.Item1, f.Item2, f.Item3, f.Item4)));
        Assert.Null(Eyes.Far("H264", 1280, 720, 30));
        Assert.Equal(CameraTrouble.Refused, Eyes.Meaning(unchecked((int)0x80070005)));
        Assert.Equal(CameraTrouble.InUse, Eyes.Meaning(unchecked((int)0xC00D3704)));
    }
}
