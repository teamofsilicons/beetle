using Beetle.Core;

namespace Beetle.Core.Tests;

[CollectionDefinition("addresses", DisableParallelization = true)] public class Addresses;

/// <summary>The one place addresses are in: the usual ones, others for a PC that is told them, and what was kept before.</summary>
[Collection("addresses")]
public sealed class EndpointsTests : IDisposable
{
    private static void Say(string[] args, params (string Key, string Value)[] env) => Endpoints.Say(args, env.Select(e => KeyValuePair.Create(e.Key, e.Value)));
    public void Dispose() => Say([]);

    [Fact]
    public void The_usual_beetle_and_its_pages()
    {
        Say([]);
        Assert.Null(Endpoints.Told);
        Assert.Equal("https://backend.beetle.teamofsilicons.com", Endpoints.Live);
        Assert.Equal("https://beetle.teamofsilicons.com", Endpoints.Page(Endpoints.Live));
        Assert.Equal("http://127.0.0.1:4748", Endpoints.Page("http://127.0.0.1:4747"));
        Assert.Equal("https://beetle.example.com", Endpoints.Page("https://backend.beetle.example.com"));
    }

    [Fact]
    public void The_command_line_wins_over_the_environment()
    {
        Say([], ("SILICON_BEETLE_BACKEND_URL", "https://backend.one.example/"), ("SILICON_BEETLE_URL", "https://pages.one.example"));
        Assert.Equal("https://backend.one.example", Endpoints.Told);
        Assert.Equal("https://pages.one.example", Endpoints.Page(Endpoints.Told!));
        foreach (var args in new string[][] { ["--quiet", "--beetle-backend-url", "http://127.0.0.1:4747"], ["--beetle-backend-url=http://127.0.0.1:4747"] })
        {
            Say(args, ("SILICON_BEETLE_BACKEND_URL", "https://backend.one.example"));
            Assert.Equal("http://127.0.0.1:4747", Endpoints.Told);
        }
    }

    [Theory]
    [InlineData("http://beetle.example.com")]
    [InlineData("ftp://beetle.example.com")]
    [InlineData("https://me:pw@beetle.example.com")]
    [InlineData("https://beetle.example.com/x")]
    [InlineData("https://beetle.example.com?x=1")]
    [InlineData("beetle")]
    [InlineData("")]
    [InlineData(null)]
    public void Only_an_address_and_only_https_away_from_this_pc(string? url) => Assert.Null(Endpoints.Checked(url));

    [Fact]
    public void The_other_apps_hosts()
    {
        Say([]);
        Assert.Equal("write", Endpoints.Service("Write.teamofsilicons.com"));
        Assert.Equal("briefcase", Endpoints.Service("backend.briefcase.teamofsilicons.com"));
        Assert.Equal("briefcase", Endpoints.Service("api.briefcase.teamofsilicons.com"));
        foreach (var other in new[] { "write.teamofsilicons.com.evil.example", "beetle.teamofsilicons.com", "example.com" }) Assert.Null(Endpoints.Service(other));
    }

    [Fact]
    public void What_was_kept_under_beetles_address_before_is_still_theirs()
    {
        var kept = SignIn.From(J.Obj(("base", "https://beetle.teamofsilicons.com"), ("sid", "s"), ("accountId", "c:ana")))!;
        Assert.Equal((Endpoints.Live, "s"), (kept.Base, kept.Sid));
        // Their folders stay where they are: drafts and unsent messages are in them.
        Assert.Equal(Places.Hash("https://beetle.teamofsilicons.com|c:ana")[..32], kept.Name);
        Assert.NotEqual(kept.Name, new SignIn("https://backend.beetle.example.com", "s", "c:ana").Name);
    }

    [Fact]
    public void Another_beetle_has_a_sign_in_of_its_own()
    {
        using var t = new Temp();
        var places = new Places(t["beetle"]);
        Say([]);
        new SessionStore(places, new PlainSeal()).Save(new SignIn(Endpoints.Live, "usual", "c:ana"));
        Say(["--beetle-backend-url", "http://127.0.0.1:4747"]);
        Assert.Null(new SessionStore(places, new PlainSeal()).Current);
        new SessionStore(places, new PlainSeal()).Save(new SignIn("http://127.0.0.1:4747", "other", "c:ana"));
        Say([]);
        Assert.Equal("usual", new SessionStore(places, new PlainSeal()).Current!.Sid);
    }
}
