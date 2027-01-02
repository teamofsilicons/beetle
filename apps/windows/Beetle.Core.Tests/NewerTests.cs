namespace Beetle.Core.Tests;

/// <summary>The same cases as the server's (test/versions.test.js), the Apple apps' and the Android app's.</summary>
public class NewerTests
{
    [Theory]
    [InlineData("1.3.1", 9, "1.3.0", 6, false), InlineData("1.3.1", 9, "1.3.0", 12, false), InlineData("1.3.0", 6, "1.3.1", 9, true)]
    [InlineData("1.3.0", 6, "1.3.0", 6, false), InlineData("1.3.0", 6, "1.3.0", 7, true), InlineData("1.3.0", 7, "1.3.0", 6, false)]
    [InlineData("1.9.0", 20, "1.10.0", 21, true), InlineData("1.10.0", 21, "1.9.0", 22, false), InlineData("1.3", 6, "1.3.0", 6, false)]
    [InlineData("1.9.0", null, "1.10.0", 16, true), InlineData("1.10.0", null, "1.10.0", 16, false)]
    [InlineData("dev", 5, "1.3.0", 6, true), InlineData("dev", null, "1.3.0", 6, false), InlineData("1.3.0", 6, null, null, false)]
    public void A_different_version_is_not_a_newer_one(string? name, int? code, string? outName, int? outCode, bool newer) =>
        Assert.Equal(newer, new AppVersion(name, code).OlderThan(new(outName, outCode)));

    [Fact]
    public void A_higher_build_of_an_older_version_is_not_offered()
    {
        static J Get(string name, int code) => J.Obj(("windows", J.Obj(("versionName", name), ("versionCode", code), ("url", "https://beetle.test/Beetle.exe"))));
        Assert.Null(Update.From(Get("1.3.0", 12), 9, "https://beetle.test", version: "1.3.1"));
        Assert.NotNull(Update.From(Get("1.3.2", 12), 9, "https://beetle.test", version: "1.3.1"));
    }

    [Fact]
    public void One_put_away_is_still_in_settings_and_the_next_shows_again()
    {
        using var t = new Temp();
        var b = new FakeBeetle();
        var hub = Make.Hub(t, b);
        void Out(string name, int code) => b.On("GET", "/api/get", J.Obj(("windows", J.Obj(("versionName", name), ("versionCode", code), ("url", "https://beetle.test/w.exe")))));
        Out("2.0", 5);
        Pump.Run(async () =>
        {
            var u = new Updates(hub, 1, null, "1.0");
            await u.Look();
            u.Later();
            await u.Look();
            Assert.Null(u.Ready);
            Assert.Equal("2.0", u.Newest!.Name);
            Out("2.1", 6);
            await u.Look();
            Assert.Equal("2.1", u.Ready!.Name);
        });
    }

    [Fact]
    public void The_apps_as_Beetle_says_them()
    {
        var all = AppOut.From(J.Parse("""{"apps":[{"id":"macos","name":"Mac","url":"/macos/Beetle.dmg","version":"1.4.0","min_os":"14.0","news":["One"],"devices":[{"name":"Studio","version":"1.3.1","waits":true}]},{"name":"?"}]}""")!);
        var mac = Assert.Single(all);
        Assert.Equal("1.4.0 · macOS 14 or later", mac.About);
        Assert.Equal(new AppOut.Holder("Studio", "1.3.1", true), Assert.Single(mac.Devices));
        Assert.Equal(["One"], mac.News);
        Assert.Empty(AppOut.From(J.Null));
    }
}
