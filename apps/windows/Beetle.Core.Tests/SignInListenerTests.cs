using System.Net;
using System.Net.Sockets;

namespace Beetle.Core.Tests;

public class SignInListenerTests
{
    private static int Free()
    {
        var l = new TcpListener(IPAddress.Loopback, 0);
        l.Start();
        var port = ((IPEndPoint)l.LocalEndpoint).Port;
        l.Stop();
        return port;
    }
    private static J Wish(int port, string state = "s+1") => J.Obj(("address", $"http://localhost:{port}/auth/callback"), ("state", state));

    private static async Task<(int Status, string Page)?> Open(string url)
    {
        using var one = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
        try { using var r = await one.GetAsync(url); return ((int)r.StatusCode, await r.Content.ReadAsStringAsync()); } catch (HttpRequestException) { return null; }
    }

    [Fact]
    public async Task Only_the_sign_in_it_waits_for_is_taken()
    {
        var port = Free();
        var at = $"http://localhost:{port}";
        using var l = SignInListener.Open(Wish(port))!;
        foreach (var (path, status) in new[] { ("/favicon.ico", 404), ("/auth/callback/x?code=1&state=s%2B1", 404), ("/auth/callback", 400), ("/auth/callback?code=1", 400),
            ("/auth/callback?code=1&state=other", 400), ("/auth/callback?state=s%2B1", 400), ("/auth/callback?code=1&state=s%2B1&state=other", 400) })
            Assert.Equal(status, (await Open(at + path))?.Status);
        Assert.False(l.Arrived.IsCompleted);
        var r = await Open($"{at}/auth/callback?code=ab%2Fc&state=s%2B1");
        Assert.Equal(200, r?.Status);
        Assert.Contains("You can go back to Beetle", r?.Page);
        Assert.DoesNotContain("ab%2Fc", r?.Page);
        Assert.Equal($"{at}/auth/callback?code=ab%2Fc&state=s%2B1", await l.Arrived.WaitAsync(TimeSpan.FromSeconds(5)));
        Assert.Null(await Open($"{at}/auth/callback?code=ab%2Fc&state=s%2B1"));
    }

    [Fact]
    public async Task A_port_that_is_taken_is_left_alone()
    {
        var port = Free();
        using (var first = SignInListener.Open(Wish(port))) { Assert.NotNull(first); Assert.Null(SignInListener.Open(Wish(port))); }
        // One that listens on every address of this computer holds it as well.
        var all = new TcpListener(IPAddress.Any, port);
        all.Start();
        Assert.Null(SignInListener.Open(Wish(port)));
        all.Stop();
        await Task.CompletedTask;
    }

    [Fact]
    public async Task It_stops_at_once_and_after_its_time()
    {
        var port = Free();
        var l = SignInListener.Open(Wish(port))!;
        l.Dispose();
        Assert.Null(await l.Arrived.WaitAsync(TimeSpan.FromSeconds(5)));
        Assert.Null(await Open($"http://localhost:{port}/auth/callback?code=1&state=s%2B1"));
        port = Free();
        using var brief = SignInListener.Open(Wish(port), TimeSpan.FromMilliseconds(200))!;
        Assert.Null(await brief.Arrived.WaitAsync(TimeSpan.FromSeconds(5)));
        Assert.Null(await Open($"http://localhost:{port}/auth/callback?code=1&state=s%2B1"));
    }

    [Theory]
    [InlineData("https://localhost:1455/cb")]
    [InlineData("http://example.com:1455/cb")]
    [InlineData("http://192.168.1.4:1455/cb")]
    [InlineData("http://localhost/cb")]
    [InlineData("http://localhost:1455/cb?x=1")]
    [InlineData("http://a@localhost:1455/cb")]
    [InlineData("")]
    public void Only_an_address_on_this_computer_is_listened_for(string address) => Assert.Null(SignInListener.Open(J.Obj(("address", address), ("state", "s"))));

    /// <summary>The whole of it: the browser lands, and the Home is given what would have been pasted.</summary>
    [Fact]
    public void What_lands_here_is_given_to_the_Home() => Pump.Run(async () =>
    {
        using var t = new Temp();
        var port = Free();
        var b = new FakeBeetle();
        b.On("POST", "/api/home/connect", J.Obj(("step", J.Obj(("account", "a7"), ("kind", "oauth"), ("id", "st1"), ("url", "https://provider.test/authorize"), ("paste", true), ("listen", Wish(port))))));
        b.On("POST", "/api/home/auth", J.Obj(("kind", "done"), ("status", "authenticated"), ("account", "a7")));
        var c = new Connecting(Make.Hub(t, b).Api, new Provider(J.Obj(("id", "claude"), ("plugin", "claude-code"), ("name", "Claude"))));
        await c.Start();
        Assert.True(b.Heard.Single(h => h.Path == "/api/home/connect").Body.B("listens"));
        Assert.True(c.Listening);
        Assert.Equal(200, (await Open($"http://127.0.0.1:{port}/auth/callback?code=c1&state=s%2B1"))?.Status);
        await Until.True(() => c.Connected == "a7");
        var sent = b.Heard.Single(h => h.Path == "/api/home/auth").Body;
        Assert.Equal(("submit", $"http://localhost:{port}/auth/callback?code=c1&state=s%2B1"), (sent.S("action"), sent.S("code")));
        Assert.False(c.Listening);
    });

    [Fact]
    public void Leaving_or_pasting_ends_it() => Pump.Run(async () =>
    {
        using var t = new Temp();
        var port = Free();
        var b = new FakeBeetle();
        b.On("POST", "/api/home/connect", J.Obj(("step", J.Obj(("account", "a7"), ("kind", "oauth"), ("id", "st1"), ("url", "https://provider.test/authorize"), ("paste", true), ("listen", Wish(port))))));
        b.On("POST", "/api/home/auth", J.Obj(("kind", "done"), ("status", "cancelled")));
        var c = new Connecting(Make.Hub(t, b).Api, new Provider(J.Obj(("id", "claude"), ("plugin", "claude-code"), ("name", "Claude"))));
        await c.Start();
        c.Paste();
        Assert.False(c.Listening);
        Assert.Null(await Open($"http://localhost:{port}/auth/callback?code=c1&state=s%2B1"));
        await c.Cancel();
        Assert.Equal("cancel", b.Heard.Single(h => h.Path == "/api/home/auth").Body.S("action"));
    });
}
