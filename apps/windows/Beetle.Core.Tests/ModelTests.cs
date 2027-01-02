using Beetle.Core;

namespace Beetle.Core.Tests;

public class ModelTests
{
    [Fact]
    public void Json_keeps_what_it_read()
    {
        var j = J.Parse("""{"a":1,"b":"x","c":[true,null,2.5],"d":{"e":""}}""")!;
        Assert.Equal(j, J.Parse(j.ToString()));
        Assert.Equal("1", j.S("a"));
        Assert.Null(j.So("nothing"));
        Assert.Null(j["d"].Said("e"));
        Assert.True(j["c"].Items[1].IsNull);
        Assert.Null(J.Parse("{"));
        Assert.Null(J.Parse(""));
        Assert.Equal("""{"a":1}""", J.Obj(("a", 1), ("b", null)).ToString());
        Assert.False(j.With("a", null).Has("a"));
    }

    [Theory]
    [InlineData("Scout", "scout")]
    [InlineData("  Été à Paris!", "ete-a-paris")]
    [InlineData("a very long name that goes on and on for ever", "a-very-long-name-that-goes-on")]
    public void A_name_suggests_an_id(string name, string id) => Assert.Equal(id, SiliconId.Slug(name));

    [Theory]
    [InlineData("ab", false)]
    [InlineData("abc", true)]
    [InlineData("-abc", false)]
    [InlineData("a_b-9", true)]
    [InlineData("Abc", false)]
    public void An_id_is_checked(string id, bool good) => Assert.Equal(good, SiliconId.Valid(id));

    [Fact]
    public void Chats_are_listed_pinned_first_then_newest()
    {
        RailItem I(string key, string at, int? pin = null) => new() { Key = key, Last = new Last("x", at, null, false), Pin = pin };
        var l = new List<RailItem> { I("old", "2026-01-01"), I("new", "2026-02-01"), I("p2", "2025-01-01", 2), I("p1", "2024-01-01", 1) };
        l.Sort(RailItem.Compare);
        Assert.Equal(["p1", "p2", "new", "old"], l.Select(x => x.Key));
    }

    [Fact]
    public void A_message_keeps_everything_when_it_is_kept_on_this_PC()
    {
        var e = new Entry(J.Parse("""
            {"id":"m1","code":"k1","role":"silicon","text":"Hi **you**","at":"2026-12-01T10:00:00.000Z","steps":[{"id":"s","kind":"command","label":"Ran","detail":"ls","status":"done"}],
             "from":{"id":"si:scout","name":"Scout","kind":"silicon"},"attachments":[{"kind":"image","url":"/api/media?u=1","name":"a.png","width":10,"height":20}],"edited":true,
             "reply":{"id":"m0","from":{"id":"c:ana","name":"Ana"},"text":"yo"},"reactions":[{"emoji":"👍","count":2,"mine":true,"names":["Ana","Bo"]}],"pinned":{"by":"c:ana","at":"2026-12-01T11:00:00.000Z"},
             "forwarded":{"silicon":true},"emojis":[{"name":"party","image":"https://x.test/p.png"}]}
            """)!);
        var again = new Entry(J.Parse(e.Json.ToString())!);
        Assert.Equal(e.Json, again.Json);
        Assert.Equal("c:ana", again.Pinned!.By);
        Assert.True(again.Marked && again.Edited && again.ForwardedSilicon);
        Assert.Equal((2, true), (again.Reactions[0].Count, again.Reactions[0].Mine));
    }

    [Theory]
    [InlineData("**bold** and `code`", "bold and code")]
    [InlineData("[a link](https://x.test)", "a link")]
    public void Marks_are_left_out_of_a_preview(string md, string plain) => Assert.Equal(plain, ChatWords.Unmark(md));

    [Fact]
    public void A_mention_is_found_where_it_is_typed()
    {
        Assert.Equal(('@', 3, "an"), ChatWords.Typed("hi @an", 6));
        Assert.Null(ChatWords.Typed("mail@an", 7));
        Assert.Equal("hi @Ana", ChatWords.WithNames("hi @c:ana", id => id == "c:ana" ? "Ana" : null));
    }

    [Theory]
    [InlineData(":smi", "smi", 0)]
    [InlineData("hi :Smi", "smi", 3)]
    [InlineData("(:+1", "+1", 1)]
    [InlineData("two\n:sm", "sm", 4)]
    [InlineData(":s", null, 0)]
    [InlineData("10:30", null, 0)]
    [InlineData("http://smile", null, 0)]
    [InlineData("si:ana", null, 0)]
    [InlineData("word:smile", null, 0)]
    [InlineData(":smile:", null, 0)]
    [InlineData("now :Ship it", "ship it", 4)]
    [InlineData(":ship it ", null, 0)]
    [InlineData(":a cat", null, 0)]
    [InlineData(":one two three four five", null, 0)]
    public void The_name_of_an_emoji_is_found_where_it_is_typed(string text, string? word, int at)
    {
        var t = ChatWords.Typed(text, text.Length);
        if (word is null) Assert.Null(t);
        else Assert.Equal((':', at, word), (t!.Value.Mark, t.Value.At, t.Value.Word.ToLowerInvariant()));
    }

    [Fact]
    public void Emoji_are_found_by_name_and_then_by_what_they_mean()
    {
        List<string> For(string q, params Emojis.One[] own) => Emojis.For(q, own).Select(x => $"{x.Emoji.Emoji} {x.Name}").ToList();
        Assert.Equal("😄 smile", For("smile")[0]);
        Assert.Equal("👍 thumbsup", For("thumbsu")[0]);
        Assert.Equal(["🎉", "🥳", "🎊", "🎈"], Emojis.For("party", []).Take(4).Select(x => x.Emoji.Emoji));
        Assert.Equal(40, For("sm").Count);
        Assert.Empty(For("zzzzqq"));
        // A phrase goes on past a space, a sentence does not.
        Assert.Equal("🚀 rocket", For("ship it")[0]);
        Assert.NotEmpty(For("ship i"));
        Assert.Empty(For("done see you"));
        Assert.NotEmpty(Emojis.Find("see you later"));
        // Their own come before all others, as far as they fit.
        Emojis.One Own(string n) => new($":{n}:", n, [n], [], -1, "https://dm.test/" + n);
        Assert.Equal([":smiling_ana: smiling_ana"], For("smi", Own("party_ana"), Own("smiling_ana"))[..1]);
        Assert.Equal(("😄", "🎉", null), (Emojis.Exact("Smile"), Emojis.Exact("tada"), Emojis.Exact("happy")));
        Assert.Equal(9, Emojis.Categories.Count);
        Assert.NotEmpty(Emojis.In(8));
        Assert.Contains(Emojis.Find("face joy"), e => e.Emoji == "😂");
        Assert.Throws<InvalidDataException>(() => new EmojiFinder("Not found, and more words"u8.ToArray()));
    }

    /// <summary>What the web finds (test/emoji.test.js): the same, in the same order.</summary>
    [Fact]
    public void Emoji_are_found_as_on_the_web()
    {
        var at = new DirectoryInfo(AppContext.BaseDirectory);
        while (at is not null && !File.Exists(Path.Combine(at.FullName, "test", "standins", "emoji-finds.json"))) at = at.Parent;
        if (at is null) return;                 // tried away from the rest of Beetle
        foreach (var (q, want) in J.Parse(File.ReadAllBytes(Path.Combine(at.FullName, "test", "standins", "emoji-finds.json")))!.Fields) Assert.Equal((q, string.Join(' ', want.Strings())), (q, string.Join(' ', Emojis.Find(q, 20).Select(e => e.Emoji))));
    }

    [Fact]
    public void Times_read_as_people_say_them()
    {
        Assert.Equal("40 seconds", When.Length(TimeSpan.FromSeconds(40)));
        Assert.Equal("10 minutes", When.Length(TimeSpan.FromMinutes(10)));
        Assert.Equal("2 hours", When.Length(TimeSpan.FromHours(2)));
        Assert.Equal("1:05", When.Duration(65_000));
    }

    [Fact]
    public void A_file_is_known_by_its_name_and_a_picture_by_its_size()
    {
        byte[] png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 1, 0, 0, 0, 0, 0x80, 8, 6, 0, 0, 0];
        using var t = new Temp();
        File.WriteAllBytes(t["a.png"], png);
        Assert.Equal((256, 128), Mimes.Picture(png)!.Value);
    }

    [Fact]
    public void An_update_is_offered_only_when_it_is_newer_and_fits()
    {
        J Get(int code, string url = "https://beetle.test/Beetle.exe", string min = "10.0.19041") => J.Obj(("windows", J.Obj(("versionName", "2.0"), ("versionCode", code), ("url", url), ("sha256", new string('a', 64)), ("minOS", min))));
        Assert.Null(Update.From(J.Obj(), 1, "https://beetle.test"));
        Assert.Null(Update.From(Get(1), 1, "https://beetle.test"));
        Assert.Null(Update.From(Get(2, "http://beetle.test/Beetle.exe"), 1, "https://beetle.test"));
        Assert.Null(Update.From(Get(2, min: "10.0.26100"), 1, "https://beetle.test", new Version(10, 0, 22631)));
        Assert.Equal("2.0", Update.From(Get(2), 1, "https://beetle.test", new Version(10, 0, 22631))!.Name);
        // The server keeps the setup itself and says only where: from its own address, and no other's.
        Assert.Equal("https://beetle.test/windows/Beetle-Setup.exe", Update.From(Get(2, "/windows/Beetle-Setup.exe"), 1, "https://beetle.test/")!.Url);
        Assert.Null(Update.From(Get(2, "//elsewhere.test/x.exe"), 1, "https://beetle.test"));
    }

    [Fact]
    public void An_update_that_is_not_what_Beetle_said_is_thrown_away()
    {
        using var t = new Temp();
        var b = new FakeBeetle();
        var hub = Make.Hub(t, b);
        var good = "setup"u8.ToArray();
        var sha = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(good)).ToLowerInvariant();
        b.On("GET", "/api/get", J.Obj(("windows", J.Obj(("versionName", "2.0"), ("versionCode", 5), ("url", "https://beetle.test/w.exe"), ("sha256", sha)))));
        var sent = "not it"u8.ToArray();
        b.On("GET", "/w.exe", _ => sent);
        Pump.Run(async () =>
        {
            var u = new Updates(hub, 1);
            await u.Look();
            Assert.Null(await u.Fetch());
            Assert.NotNull(u.Problem);
            Assert.Empty(Directory.GetFiles(hub.Places.Files));
            sent = good;
            Assert.Equal(good, File.ReadAllBytes((await u.Fetch())!));
            u.Later();
            await u.Look();
            Assert.Null(u.Ready);
            // Asked for by hand it is offered again, and without Beetle that is what is said.
            await u.Look(true);
            Assert.NotNull(u.Ready);
            b.Offline = true;
            await u.Look();
            await Assert.ThrowsAsync<ApiError>(() => u.Look(true));
        });
    }

    /// <summary>What shows it is a window, which only its own thread may touch. The pieces come on others.</summary>
    [Fact]
    public void An_update_counts_up_on_the_thread_of_whoever_shows_it()
    {
        using var t = new Temp();
        var b = new FakeBeetle();
        var hub = Make.Hub(t, b);
        var setup = new byte[4 << 20];
        new Random(1).NextBytes(setup);
        b.On("GET", "/api/get", J.Obj(("windows", J.Obj(("versionName", "2.0"), ("versionCode", 5), ("url", "/windows/w.exe"), ("sha256", Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(setup)))))));
        b.On("GET", "/windows/w.exe", _ => setup);
        Pump.Run(async () =>
        {
            var u = new Updates(hub, 1);
            var window = Environment.CurrentManagedThreadId;
            var parts = new List<double?>();
            u.Changed += () =>
            {
                if (Environment.CurrentManagedThreadId != window) throw new InvalidOperationException("The calling thread cannot access this object because a different thread owns it.");
                parts.Add(u.Part);
            };
            await u.Look();
            Assert.Equal(setup, File.ReadAllBytes((await u.Fetch())!));
            Assert.Null(u.Problem);
            // Looked for, begun, steps that only go up, and over.
            await Task.Delay(50);
            Assert.Equal((null, 0d, null), (parts[0], parts[1], parts[^1]));
            var steps = parts[2..^1];
            Assert.True(steps.Count > 10, $"{steps.Count} steps");
            Assert.Equal(steps.Order(), steps);
            Assert.InRange(steps[^1]!.Value, 0.9, 1);
        });
    }
}
