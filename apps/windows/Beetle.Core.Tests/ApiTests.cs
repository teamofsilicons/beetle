using System.Net;
using System.Text;
using Beetle.Core;

namespace Beetle.Core.Tests;

public class ApiTests
{
    [Fact]
    public Task The_sign_in_goes_to_Beetle_and_nowhere_else() => Go(async (hub, b) =>
    {
        b.On("GET", "/api/me", J.Obj()).On("GET", "/pic.png", _ => new byte[] { 1 });
        await hub.Api.Get("/api/me");
        await hub.Api.Bytes("https://elsewhere.test/pic.png");
        await hub.Api.Bytes("http://beetle.test/pic.png");
        var sent = b.Heard.ToList();
        Assert.Equal("beetle_sid=sid-1", Assert.Single(sent[0].Request.Headers.GetValues("Cookie")));
        Assert.False(sent[1].Request.Headers.Contains("Cookie"));
        Assert.False(sent[2].Request.Headers.Contains("Cookie"));
    });

    [Fact]
    public Task A_picture_that_moved_elsewhere_does_not_take_the_sign_in_along() => Go(async (hub, b) =>
    {
        b.On("GET", "/api/media", _ => { var r = new HttpResponseMessage(HttpStatusCode.Found); r.Headers.Location = new Uri("https://cdn.test/x.png"); return r; }).On("GET", "/x.png", _ => new byte[] { 7 });
        Assert.Equal([7], await hub.Api.Bytes("/api/media"));
        Assert.False(b.Heard.Last().Request.Headers.Contains("Cookie"));
    });

    [Fact]
    public Task What_went_wrong_is_said_as_Beetle_said_it() => Go(async (hub, b) =>
    {
        b.On("GET", "/api/x", _ => FakeBeetle.Wrong(409, "taken", "That is taken.", "Choose another."));
        var e = await Assert.ThrowsAsync<ApiError>(() => hub.Api.Get("/api/x"));
        Assert.Equal(("taken", "That is taken. Choose another."), (e.Code, e.Saying));
        Assert.True((await Assert.ThrowsAsync<ApiError>(() => hub.Api.Get("/api/none"))).NotThere);
        b.Offline = true;
        Assert.True((await Assert.ThrowsAsync<ApiError>(() => hub.Api.Get("/api/x"))).Offline);
    });

    [Fact]
    public Task An_ended_sign_in_is_noticed() => Go(async (hub, b) =>
    {
        var out_ = 0;
        hub.Api.SignedOut += () => out_++;
        b.On("GET", "/api/me", _ => FakeBeetle.Wrong(401, "signed_out", "Sign in again."));
        await Assert.ThrowsAsync<ApiError>(() => hub.Api.Get("/api/me"));
        Assert.Equal(1, out_);
    });

    [Fact]
    public Task Events_are_read_whole_however_they_are_cut_and_the_line_comes_back() => Go(async (hub, b) =>
    {
        var pipe = new FakeBeetle.Pipe();
        b.On("GET", "/api/feed", _ => pipe);
        var got = new List<J>();
        using var stop = new CancellationTokenSource();
        var reading = Task.Run(async () => { await foreach (var e in hub.Api.Stream("/api/feed", stop.Token, firstWait: TimeSpan.FromMilliseconds(20))) lock (got) got.Add(e); });
        await pipe.Opened;
        await pipe.Send(": hello\n\nevent: job\nda");
        await pipe.Send("ta: {\"id\":\"é\"}\n\ndata: {\"type\":\"x\",\ndata: \"n\":1}\n\nevent: ping\n\n");
        await Until.True(() => { lock (got) return got.Count == 4; });
        Assert.Equal(["_open", "job", "x", "ping"], got.Select(e => e.Type));
        Assert.Equal("é", got[1].S("id"));
        Assert.Equal(1, got[2].I("n"));
        pipe.Cut();
        await Until.True(() => { lock (got) return got.Count >= 6; });
        Assert.Equal(["_disconnected", "_open"], got.Skip(4).Take(2).Select(e => e.Type));
        stop.Cancel();
        await reading;
    });

    [Fact]
    public Task A_line_this_Beetle_does_not_have_is_given_up() => Go(async (hub, b) =>
    {
        var n = 0;
        await foreach (var _ in hub.Api.Stream("/api/none", default, true)) n++;
        Assert.Equal(0, n);
    });

    [Fact]
    public void The_sign_in_link_is_read()
    {
        Assert.Equal(("abc", null), SignInFlow.Read("com.teamofsilicons.beetle://signed-in?code=abc"));
        Assert.Equal("You said no.", SignInFlow.Read("com.teamofsilicons.beetle://signed-in?error=denied&message=You+said+no.").Problem);
        Assert.Equal((null, null), SignInFlow.Read("https://beetle.test/signed-in?code=abc"));
        Assert.Equal((null, null), SignInFlow.Read("com.teamofsilicons.beetle://chat?code=abc"));
        var f = new SignInFlow();
        Assert.InRange(f.Verifier.Length, 43, 128);
        Assert.Equal(43, f.Challenge.Length);
        Assert.Contains($"challenge={f.Challenge}", f.Address("https://beetle.test"));
    }

    [Fact]
    public void The_sign_in_is_kept_sealed_and_a_changed_one_is_no_sign_in()
    {
        using var t = new Temp();
        var places = new Places(t["b"]);
        new SessionStore(places, new PlainSeal()).Save(new SignIn("https://beetle.test", "very-secret-sid", "c:ana"));
        Assert.Equal("very-secret-sid", new SessionStore(places, new PlainSeal()).Current!.Sid);
        foreach (var f in Directory.EnumerateFiles(t.Dir, "*", SearchOption.AllDirectories)) Assert.DoesNotContain("very-secret-sid", Encoding.UTF8.GetString(File.ReadAllBytes(f)));
        File.WriteAllText(Path.Combine(places.Private, "sign-in"), """{"base":"https://evil.test","sid":"x"}""");
        Assert.Null(new SessionStore(places, new PlainSeal()).Current);
        Assert.DoesNotContain("very-secret-sid", new SignIn("b", "very-secret-sid", "c:ana").ToString());
    }

    private static Task Go(Func<Hub, FakeBeetle, Task> what)
    {
        using var t = new Temp();
        var b = new FakeBeetle();
        var hub = Make.Hub(t, b);
        Pump.Run(() => what(hub, b));
        return Task.CompletedTask;
    }
}
