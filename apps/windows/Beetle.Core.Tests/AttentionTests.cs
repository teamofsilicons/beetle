using System.Net;

namespace Beetle.Core.Tests;

/// <summary>Who is at this PC, said to Beetle; what there is to tell them of, and how loudly (the contract's section 19); and who is at work (section 20).</summary>
public class AttentionTests
{
    internal sealed class TestDesk : IDesk { public double Idle { get; set; } public bool Away { get; set; } public bool Speaks { get; set; } = true; }

    private const string T1 = "2026-12-25T10:00:01Z", T2 = "2026-12-25T10:00:02Z", T3 = "2026-12-25T10:00:03Z", T9 = "2026-12-25T10:00:09Z";

    /// <summary>A Beetle with a feed, a list that a test changes, and somebody at the desk.</summary>
    private sealed class House : IDisposable
    {
        private readonly Temp _t = new();
        public readonly FakeBeetle B = new();
        public readonly FakeBeetle.Pipe Feed = new();
        public readonly TestDesk Desk = new();
        public readonly Accounts All;
        /// <summary>The only account here: with one, everything is as it was when there could be no other.</summary>
        public readonly Hub Hub;
        public DateTimeOffset Now = new(2026, 12, 25, 10, 0, 0, TimeSpan.Zero);
        public readonly Dictionary<string, J> List = [];
        public Func<FakeBeetle.Asked, object> Here_ = _ => J.Obj(("ok", true), ("here", true), ("how", "aloud"));
        public readonly List<(string Key, string Text, Loud How)> Told = [];
        public readonly List<string> Read = [];
        public readonly List<string[]> Swept = [];
        public int Pings;

        public House()
        {
            All = Make.Accounts(_t, B, clock: () => Now);
            Hub = All.Now;
            Hub.Desk = Desk;
            B.On("GET", "/api/feed", _ => Feed).On("GET", "/api/rail", _ => J.Obj(("dm", true), ("items", J.Arr(List.Values)))).On("POST", "/api/feed/*", J.Obj(("ok", true)));
            B.On("POST", $"/api/feed/{Hub.Repo.Tab}/here", a => Here_(a));
            Hub.Attention.Tell += (k, e, how) => Told.Add((k, e.Text, how));
            Hub.Attention.Ping += () => Pings++;
            Hub.Attention.Read += Read.Add;
            Hub.Attention.Sweep += k => Swept.Add([.. k.Order()]);
            Item("s:scout", 0, T1, "Hello");
            Item("c:k1", 0, T1, "Hi");
        }

        public J Item(string key, int unread, string at, string text, params (string, J?)[] more) =>
            List[key] = J.Obj([("key", key), ("kind", key[0] == 's' ? "silicon" : "carbon"), ("handle", key[0] == 's' ? key[2..] : null), ("cid", key[0] == 's' ? "d-" + key[2..] : key[2..]), ("title", key[2..]), ("state", "running"), ("unread", unread), ("at", at), ("last", J.Obj(("text", text), ("at", at), ("mine", false))), .. more]);

        public List<FakeBeetle.Asked> Words => B.Heard.Where(a => a.Path == $"/api/feed/{Hub.Repo.Tab}/here").ToList();
        public List<FakeBeetle.Asked> Focus => B.Heard.Where(a => a.Path == $"/api/feed/{Hub.Repo.Tab}/focus").ToList();
        public int Lists => B.Heard.Count(a => a.Path == "/api/rail");

        public async Task Open()
        {
            Hub.Repo.StartFeed();
            await Hello();
        }
        public async Task Hello()
        {
            var (words, focus, lists) = (Words.Count, Focus.Count, Lists);
            await Feed.Send(J.Obj(("type", "hello"), ("dm", true)));
            await Until.True(() => Words.Count > words && Focus.Count > focus && Lists > lists && Hub.Repo.Loaded, "Beetle never heard who is here.");
            await Task.Delay(60);
        }
        public void Look(double after = 1) { Now = Now.AddSeconds(after); Hub.Attention.Look(); }
        public void Message(string key, string at, string text = "News", bool? seen = null, string role = "other") =>
            Hub.Repo.OnFeed(J.Obj(("type", "message"), ("key", key), ("seen", seen is { } s ? (J)s : null), ("entry", J.Obj(("id", "m-" + at), ("role", role), ("text", text), ("at", at)))));
        public void Dispose() { All.Dispose(); _t.Dispose(); }
    }

    private static void With(Func<House, Task> what) => Pump.Run(async () => { using var h = new House(); await what(h); });

    private static (bool Here, int Idle, bool Speaks, bool Front, bool Items) Of(FakeBeetle.Asked a)
    {
        Assert.Equal(["front", "here", "idle", "items", "rings", "speaks"], a.Body.Fields.Keys.Order());
        return (a.Body.B("here"), a.Body.I("idle"), a.Body.B("speaks"), a.Body.B("front"), a.Body.B("items"));
    }

    // ---------- who is here ----------

    [Fact]
    public void Who_is_here_is_said_before_the_chat_on_screen() => With(async h =>
    {
        var answer = new TaskCompletionSource();
        async Task<J> Late() { await answer.Task; return J.Obj(("ok", true), ("here", true)); }
        h.Here_ = _ => Late();
        (h.Desk.Idle, h.Hub.Foreground) = (3.4, true);
        h.Hub.Repo.Focus("c:k1", "k1");
        await Until.True(() => h.Focus.Count == 1);
        h.Hub.Repo.StartFeed();
        await h.Feed.Send(J.Obj(("type", "hello"), ("dm", true)));
        await Until.True(() => h.Words.Count == 1, "Nothing was said.");
        Assert.Contains("&says=1", h.B.Heard.Single(a => a.Path.StartsWith("/api/feed?")).Path);
        Assert.Equal((true, 3, true, true, true), Of(h.Words[0]));
        await Task.Delay(100);
        Assert.Single(h.Focus);
        answer.SetResult();
        await Until.True(() => h.Focus.Count == 2, "The chat on screen was never said.");
        Assert.Equal("k1", h.Focus[1].Body.S("cid"));
    });

    [Fact]
    public void It_is_said_again_every_half_minute_and_not_once_nobody_is_there() => With(async h =>
    {
        await h.Open();
        var n = h.Words.Count;
        for (var i = 0; i < 29; i++) h.Look();
        await Task.Delay(60);
        Assert.Equal(n, h.Words.Count);
        h.Look();
        await Until.True(() => h.Words.Count == n + 1, "The beat is missing.");

        // Ten minutes without a hand: said once, with how long it has been, and then no more.
        h.Desk.Idle = 601;
        h.Look();
        await Until.True(() => h.Words.Count == n + 2);
        Assert.Equal((false, 601), (Of(h.Words[^1]).Here, Of(h.Words[^1]).Idle));
        for (var i = 0; i < 100; i++) { h.Desk.Idle++; h.Look(); }
        await Task.Delay(60);
        Assert.Equal(n + 2, h.Words.Count);

        // The first touch is said at once.
        h.Desk.Idle = 0.2;
        h.Look();
        await Until.True(() => h.Words.Count == n + 3);
        Assert.True(Of(h.Words[^1]).Here);
    });

    [Fact]
    public void A_hand_after_ten_seconds_is_said_at_once_and_one_that_never_stopped_is_not() => With(async h =>
    {
        await h.Open();
        var n = h.Words.Count;
        foreach (var idle in new[] { 1.0, 0.1, 5, 0.3, 9.5, 0 }) { h.Desk.Idle = idle; h.Look(); }
        await Task.Delay(60);
        Assert.Equal(n, h.Words.Count);
        h.Desk.Idle = 12;
        h.Look();
        h.Desk.Idle = 0.4;
        h.Look();
        await Until.True(() => h.Words.Count == n + 1, "Coming back was not said.");
        Assert.Equal((true, 0), (Of(h.Words[^1]).Here, Of(h.Words[^1]).Idle));
    });

    [Fact]
    public void Locked_or_dark_nobody_is_there_and_the_chat_on_screen_is_nobodys_until_they_are_back() => With(async h =>
    {
        h.Hub.Foreground = true;
        await h.Open();
        h.Hub.Repo.Focus("c:k1", "k1");
        await Until.True(() => h.Focus.LastOrDefault()?.Body.S("cid") == "k1");
        var (n, f) = (h.Words.Count, h.Focus.Count);

        h.Desk.Away = true;
        h.Look();
        await Until.True(() => h.Focus.Count == f + 1);
        Assert.Equal((false, false), (Of(h.Words[n]).Here, Of(h.Words[n]).Front));
        Assert.True(h.Focus[f].Body["cid"].IsNull);

        // Something that comes now goes up, though the chat is open: nobody sees it.
        h.Message("c:k1", T2);
        Assert.Equal(("c:k1", "News"), (h.Told.Single().Key, h.Told[0].Text));

        h.Desk.Away = false;
        h.Look();
        await Until.True(() => h.Focus.Count == f + 2);
        Assert.True(Of(h.Words[n + 1]).Here);
        Assert.Equal("k1", h.Focus[f + 1].Body.S("cid"));
    });

    [Fact]
    public void What_could_not_be_said_is_said_at_the_next_beat_also_that_nobody_is_there() => With(async h =>
    {
        await h.Open();
        var n = h.Words.Count;
        h.Here_ = _ => FakeBeetle.Wrong(502, "bad", "No.");
        h.Desk.Idle = 700;
        h.Look();
        await Until.True(() => h.Words.Count == n + 1);
        await Task.Delay(60);
        h.Look();
        await Task.Delay(60);
        Assert.Equal(n + 1, h.Words.Count);
        h.Here_ = _ => J.Obj(("ok", true), ("here", false));
        h.Look(30);
        await Until.True(() => h.Words.Count == n + 2, "It was not said again.");
        Assert.False(Of(h.Words[^1]).Here);
        await Task.Delay(60);
        h.Look(30);
        await Task.Delay(60);
        Assert.Equal(n + 2, h.Words.Count);
    });

    [Fact]
    public void A_beetle_from_before_is_asked_once_and_the_app_goes_by_itself() => With(async h =>
    {
        h.Here_ = _ => FakeBeetle.Wrong(404, "not_found", "There is nothing here.");
        h.Hub.Foreground = true;
        await h.Open();
        h.Look(30);
        h.Look(30);
        await Task.Delay(60);
        Assert.Single(h.Words);
        h.Hub.Repo.Focus("c:k1", "k1");
        h.Message("c:k1", T2);
        h.Message("s:scout", T2);
        Assert.Equal(["s:scout"], h.Told.Select(x => x.Key));
        Assert.Equal((true, true), (h.Told[0].How.Popup, h.Told[0].How.Sound));
        Assert.Equal((0, 1, 0), (h.Hub.Repo.Item("c:k1")!.Unread, h.Hub.Repo.Item("s:scout")!.Unread, h.Pings));
    });

    [Fact]
    public void Closing_beetle_says_that_nobody_is_there() => With(async h =>
    {
        await h.Open();
        var n = h.Words.Count;
        await h.Hub.Attention.Leave();
        Assert.False(Of(h.Words[^1]).Here);
        // And nothing takes that back while it closes.
        h.Look(30);
        await Task.Delay(60);
        Assert.Equal(n + 1, h.Words.Count);
    });

    [Fact]
    public void Where_nothing_may_come_up_another_place_speaks() => With(async h =>
    {
        await h.Open();
        var n = h.Words.Count;
        h.Desk.Speaks = false;                    // a game over the whole screen
        h.Look();
        await Until.True(() => h.Words.Count == n + 1);
        Assert.False(Of(h.Words[^1]).Speaks);
        h.Desk.Speaks = true;
        h.Look();
        await Until.True(() => h.Words.Count == n + 2);
        h.Hub.Prefs["notify"] = false;            // turned off in Beetle's own settings
        h.Look();
        await Until.True(() => h.Words.Count == n + 3);
        Assert.False(Of(h.Words[^1]).Speaks);
    });

    // ---------- how loud ----------

    [Fact]
    public void Aloud_quiet_and_several_at_once() => With(async h =>
    {
        await h.Open();
        void How(string how) => h.Hub.Repo.OnFeed(J.Obj(("type", "attention"), ("how", how), ("rings", true)));
        How("aloud");
        h.Message("c:k1", T2);
        h.Now = h.Now.AddSeconds(2.5);
        h.Message("s:scout", T2);
        h.Now = h.Now.AddSeconds(1);
        h.Message("s:scout", T3);
        Assert.Equal([new Loud(true, true), new Loud(true, false), new Loud(true, true)], h.Told.Select(t => t.How));

        foreach (var how in new[] { "quiet", "not" })
        {
            h.Told.Clear();
            h.Now = h.Now.AddSeconds(10);
            How(how);
            h.Message("c:k1", T9);
            Assert.Equal(new Loud(false, false), h.Told.Single().How);
            // What asks for a press on this very PC is said aloud all the same.
            Assert.Equal(new Loud(true, true), h.Hub.Attention.Now(true));
        }
        // It counts, however quietly it came.
        Assert.Equal(3, h.Hub.Repo.Item("c:k1")!.Unread);
        // One that was seen, wherever, is neither told of nor counted.
        h.Told.Clear();
        h.Message("c:k1", T9, seen: true);
        Assert.Empty(h.Told);
        Assert.Equal(3, h.Hub.Repo.Item("c:k1")!.Unread);
        // Nor are their own, one that only changed, a muted chat, or a request.
        h.Message("c:k1", T9, role: "user");
        h.Hub.Repo.OnFeed(J.Obj(("type", "rail"), ("item", h.Item("c:k1", 1, T9, "x", ("muted", true)))));
        h.Message("c:k1", T9);
        h.Hub.Repo.OnFeed(J.Obj(("type", "rail"), ("item", h.Item("c:k1", 1, T9, "x", ("request", true)))));
        h.Message("c:k1", T9);
        Assert.Empty(h.Told);
    });

    [Fact]
    public void A_chat_left_open_at_an_empty_desk_stays_unread_with_one_soft_sound() => With(async h =>
    {
        h.Hub.Foreground = true;
        await h.Open();
        h.Hub.Repo.OnFeed(J.Obj(("type", "attention"), ("how", "aloud")));
        h.Hub.Repo.Focus("c:k1", "k1");
        // While they look at it Beetle says so.
        h.Message("c:k1", T2, seen: true);
        Assert.Equal((0, 0), (h.Hub.Repo.Item("c:k1")!.Unread, h.Pings));
        // Nobody has touched anything for a while.
        h.Message("c:k1", T3);
        h.Message("c:k1", T9);
        Assert.Equal((2, 1), (h.Hub.Repo.Item("c:k1")!.Unread, h.Pings));
        Assert.Empty(h.Told);
        // The next touch: Beetle marks it read, and says so.
        h.Hub.Repo.OnFeed(J.Obj(("type", "rail"), ("item", h.Item("c:k1", 0, T9, "News"))));
        Assert.Equal(0, h.Hub.Repo.Item("c:k1")!.Unread);
        Assert.Equal(["c:k1"], h.Read);
        h.Now = h.Now.AddSeconds(10);
        h.Hub.Repo.OnFeed(J.Obj(("type", "attention"), ("how", "quiet")));
        h.Message("c:k1", T9);
        Assert.Equal(1, h.Pings);
    });

    [Fact]
    public void One_that_was_read_meanwhile_does_not_go_up() => With(async h =>
    {
        await h.Open();
        h.Message("c:k1", T2);
        Assert.True(h.Hub.Attention.Still("c:k1"));
        h.Hub.Repo.OnFeed(J.Obj(("type", "rail"), ("item", h.Item("c:k1", 0, T2, "News"))));
        Assert.False(h.Hub.Attention.Still("c:k1"));
        h.Message("s:scout", T2);
        h.Hub.Foreground = true;
        h.Hub.Repo.Focus("s:scout", "d-scout");
        Assert.False(h.Hub.Attention.Still("s:scout"));
    });

    // ---------- after a break ----------

    [Fact]
    public void After_a_break_they_are_told_once_of_what_came_in_it() => With(async h =>
    {
        h.Item("c:old", 4, T1, "From before");
        await h.Open();
        Assert.Empty(h.Told);                      // nothing on the first read after a start
        Assert.Equal(["c:old"], h.Swept[^1]);

        h.Message("c:k1", T2, "Told already");
        Assert.Single(h.Told);
        h.Told.Clear();
        h.Now = h.Now.AddSeconds(10);
        h.Item("c:k1", 1, T2, "Told already");
        h.Item("s:scout", 2, T3, "While you were gone");
        h.Item("c:new", 1, T9, "Hi, I am new");
        h.Item("c:loud", 1, T9, "Muted", ("muted", true));
        h.Item("c:asks", 1, T9, "Asks", ("request", true));
        h.Item("c:me", 0, T9, "Mine", ("last", J.Obj(("text", "Mine"), ("at", T9), ("mine", true))));
        h.Here_ = _ => J.Obj(("ok", true), ("here", true), ("how", "quiet"));
        h.Feed.Cut();
        await Until.True(() => h.Feed.Times == 2, "It never came back.");
        await h.Hello();
        Assert.Equal([("s:scout", "While you were gone"), ("c:new", "Hi, I am new")], h.Told.Select(t => (t.Key, t.Text)));
        Assert.All(h.Told, t => Assert.Equal(new Loud(false, false), t.How));
        Assert.Equal(["c:asks", "c:k1", "c:loud", "c:new", "c:old", "s:scout"], h.Swept[^1]);

        await h.Hub.Repo.LoadRail();
        await Task.Delay(60);
        Assert.Equal(2, h.Told.Count);
    });

    [Fact]
    public void The_whole_list_and_each_chat_say_what_was_read() => With(async h =>
    {
        h.Item("c:k1", 2, T2, "Two");
        await h.Open();
        Assert.Equal(["c:k1"], h.Swept[^1]);
        h.Item("c:k1", 0, T2, "Two");
        await h.Hub.Repo.LoadRail();
        Assert.Empty(h.Swept[^1]);
        h.Hub.Repo.OnFeed(J.Obj(("type", "rail.gone"), ("key", "s:scout")));
        Assert.Equal(["s:scout"], h.Read);
        // A list from before, while Silicon DM can't be reached, says nothing of what is read.
        var n = h.Swept.Count;
        h.B.On("GET", "/api/rail", J.Obj(("dm", false), ("stale", true), ("items", J.Arr())));
        await h.Hub.Repo.LoadRail();
        Assert.Equal(n, h.Swept.Count);
    });

    [Fact]
    public void A_chat_is_read_only_by_somebody_who_looks_at_it() => With(async h =>
    {
        h.B.On("GET", "/api/chats/k1/chat", J.Obj(("entries", J.Arr()), ("older", J.Null)));
        List<bool> Peeks() => h.B.Heard.Where(a => a.Method == "GET" && a.Path.StartsWith("/api/chats/k1/chat") && !a.Path.Contains("draft")).Select(a => a.Path.Contains("peek=1")).ToList();
        await h.Open();
        h.Hub.Foreground = true;
        var c = h.Hub.Chats.Of("c:k1");
        c.Start();
        await Until.True(() => !c.Loading);
        Assert.Equal([false], Peeks());
        // The line was gone: read again, by nobody.
        c.OnEvent(J.Obj(("type", Api.Dropped)));
        c.OnEvent(J.Obj(("type", Api.Opened)));
        await Until.True(() => Peeks().Count == 2 && !c.Loading);
        Assert.True(Peeks()[1]);
        // Back in front of it.
        c.Resumed();
        await Until.True(() => Peeks().Count == 3 && !c.Loading);
        Assert.False(Peeks()[2]);
        // Opened behind a locked screen.
        h.Desk.Away = true;
        c.Resumed();
        await Until.True(() => Peeks().Count == 4 && !c.Loading);
        Assert.True(Peeks()[3]);
        c.Stop();
    });

    [Fact]
    public void What_comes_behind_settings_or_a_question_is_not_read() => With(async h =>
    {
        h.B.On("GET", "/api/chats/k1/chat", J.Obj(("entries", J.Arr()), ("older", J.Null)));
        h.Item("c:k1", 2, T1, "Hi");
        await h.Open();
        (h.Hub.Foreground, h.Hub.Covered) = (true, true);
        var c = h.Hub.Chats.Of("c:k1");
        c.Start();
        await Until.True(() => !c.Loading);
        await h.Hello();
        Assert.All(h.Focus, f => Assert.True(f.Body["cid"].IsNull));
        Assert.Equal(2, h.Hub.Repo.Item("c:k1")!.Unread);
        h.Hub.Covered = false;
        c.Resumed();
        await Until.True(() => h.Focus[^1].Body.So("cid") == "k1", "Beetle never heard that they look at it.");
        Assert.Equal(0, h.Hub.Repo.Item("c:k1")!.Unread);
        c.Stop();
    });

    [Fact]
    public void Starting_marks_nothing_as_read() => With(async h =>
    {
        h.Item("c:k1", 2, T1, "Hi");
        await h.Open();
        h.Hub.Foreground = true;
        await h.Hello();
        Assert.Equal(2, h.Hub.Repo.Item("c:k1")!.Unread);
        Assert.All(h.Focus, f => Assert.True(f.Body["cid"].IsNull));
        Assert.DoesNotContain(h.B.Heard, a => a.Path.StartsWith("/api/chats/", StringComparison.Ordinal));
    });

    [Fact]
    public void Only_an_update_leads_back_to_the_chat()
    {
        var now = DateTimeOffset.UnixEpoch.AddDays(20000);
        var kept = Stay.At("c:k1", now);
        Assert.Equal(new[] { "c:k1", null, null, null }, new[] { Stay.Where(kept, now.AddMinutes(1)), Stay.Where(kept, now.AddMinutes(6)), Stay.Where(kept, now.AddMinutes(-1)), Stay.Where(J.Null, now) });
    }

    /// <summary>As after a start with Windows: a chat is open in a window that nobody has looked at.</summary>
    [Fact]
    public void A_chat_in_a_window_nobody_sees_is_not_on_screen() => With(async h =>
    {
        h.B.On("GET", "/api/chats/k1/chat", J.Obj(("entries", J.Arr()), ("older", J.Null)));
        h.Item("c:k1", 2, T1, "Hi");
        await h.Open();
        var c = h.Hub.Chats.Of("c:k1");
        c.Start();
        await Until.True(() => !c.Loading);
        await h.Hello();
        Assert.All(h.Focus, f => Assert.True(f.Body["cid"].IsNull));
        Assert.Contains(h.B.Heard, a => a.Path == "/api/chats/k1/chat?peek=1");
        Assert.Equal(2, h.Hub.Repo.Item("c:k1")!.Unread);
        h.Message("c:k1", T2);
        Assert.Equal("c:k1", Assert.Single(h.Told).Key);
        // They bring it up.
        h.Hub.Foreground = true;
        c.Resumed();
        await Until.True(() => h.Focus[^1].Body.So("cid") == "k1", "Beetle never heard that they look at it.");
        Assert.Equal(0, h.Hub.Repo.Item("c:k1")!.Unread);
        c.Stop();
    });

    private static J Stranger => J.Obj(("type", "invitations"), ("items", J.Arr([J.Obj(("kind", "request"), ("id", "k9"), ("cid", "k9"), ("from", J.Obj(("id", "c:zed"), ("name", "Zed"))))])));

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void A_request_is_read_without_a_word_to_whoever_wrote_it(bool answered) => With(async h =>
    {
        h.B.On("GET", "/api/chats/k9/chat", J.Obj(("entries", J.Arr()), ("older", J.Null)));
        h.B.On("GET", "/api/inbox", Stranger.With("invitations", Stranger["items"]));
        h.B.On("POST", "/api/chat-invitations/request/k9/accept", J.Obj(("chat", J.Obj(("id", "k9")))));
        await h.Open();
        h.Hub.Foreground = true;
        await Until.True(() => h.Hub.Repo.RequestOf("k9") is not null);
        var c = h.Hub.Chats.Of("c:k9");
        c.Start();
        await Until.True(() => !c.Loading);
        c.Resumed();
        await Until.True(() => !c.Loading);
        await Task.Delay(60);
        Assert.All(h.Focus, f => Assert.True(f.Body["cid"].IsNull));
        Assert.All(h.B.Heard.Where(a => a.Path.StartsWith("/api/chats/k9/chat") && !a.Path.Contains("draft")), a => Assert.EndsWith("?peek=1", a.Path));
        // Let in, or written to: theirs now, and on screen already.
        h.B.On("GET", "/api/inbox", J.Obj(("invitations", J.Arr())));
        if (answered) await h.Hub.Repo.Answer(h.Hub.Repo.RequestOf("k9")!, true); else h.Hub.Repo.Wrote("c:k9");
        await Until.True(() => h.Focus[^1].Body.So("cid") == "k9", "Beetle never heard that it is on screen.");
        c.Stop();
    });

    [Fact]
    public void A_strangers_message_says_nothing_and_a_new_chats_first_one_does() => With(async h =>
    {
        await h.Open();
        h.Hub.Repo.OnFeed(Stranger);
        h.Message("c:k9", T2, "Hello, you do not know me");
        // Or the message comes first, and then that it waits in Requests.
        h.Hub.Repo.OnFeed(J.Obj(("type", "invitations"), ("items", J.Arr())));
        h.Message("c:k9", T3, "Are you there?");
        h.Hub.Repo.OnFeed(Stranger);
        h.Message("c:new", T2, "It is me, Noor");
        await Task.Delay(350);
        Assert.Empty(h.Told);
        h.Hub.Repo.OnFeed(J.Obj(("type", "rail"), ("item", h.Item("c:new", 1, T2, "It is me, Noor"))));
        await Until.True(() => h.Told.Count > 0, "Nothing was said of a new chat.");
        await Task.Delay(300);
        Assert.Equal(("c:new", "It is me, Noor"), (Assert.Single(h.Told).Key, h.Told[0].Text));
    });

    /// <summary>As Beetle starts anew it sends much at once, and the list is out of date twice before it is here.</summary>
    [Fact]
    public void A_list_that_was_overtaken_twice_is_read_once_more() => With(async h =>
    {
        await h.Open();
        h.Item("s:scout", 2, T3, "While you were gone");
        var late = 2;
        h.B.On("GET", "/api/rail", _ =>
        {
            if (late-- > 0) h.Hub.Repo.OnFeed(J.Obj(("type", "status"), ("handle", "scout"), ("status", J.Obj(("state", "running")))));
            return J.Obj(("dm", true), ("items", J.Arr(h.List.Values)));
        });
        h.Feed.Cut();
        await Until.True(() => h.Feed.Times == 2, "It never came back.");
        await h.Hello();
        await Until.True(() => h.Told.Count > 0, "What came meanwhile was never told.");
        Assert.Equal("While you were gone", Assert.Single(h.Told).Text);
        Assert.Equal(2, h.Hub.Repo.Item("s:scout")!.Unread);
    });

    // ---------- the sign-in ----------

    [Fact]
    public void A_sign_in_that_ended_elsewhere_is_forgotten_here() => With(async h =>
    {
        await h.Open();
        var (ended, thread, on) = (0, Environment.CurrentManagedThreadId, 0);
        h.Hub.Repo.SignedOut += () => { ended++; on = Environment.CurrentManagedThreadId; };
        h.B.On("GET", "/api/feed", _ => FakeBeetle.Wrong(401, "session_expired", "Your sign-in ended."));
        h.Feed.Cut();
        await Until.True(() => ended > 0, "Beetle went on as if they were signed in.");
        await Task.Delay(100);
        Assert.Equal((1, thread), (ended, on));
        Assert.False(h.Hub.Repo.SignedIn);
        Assert.Empty(h.Hub.Repo.Items);
    });

    /// <summary>The same person, once more: what arrives goes on arriving, and what was open can be written in.</summary>
    [Fact]
    public void Signing_in_again_goes_on_with_the_new_sign_in() => With(async h =>
    {
        h.B.On("GET", "/api/me", J.Obj(("account", J.Obj(("id", "c:ana"), ("name", "Ana")))));
        h.B.On("POST", "/api/auth/app/redeem", J.Obj(("sid", "sid-2"), ("account", J.Obj(("id", "c:ana"))))).On("POST", "/api/auth/logout", J.Obj(("ok", true)));
        h.B.On("GET", "/api/chats/k1/chat", J.Obj(("entries", J.Arr()), ("older", J.Null)));
        h.B.On("POST", "/api/chats/k1/chat?account=c%3Aana", a => J.Obj(("id", "m-9"), ("role", "user"), ("text", a.Body.S("text")), ("nonce", a.Body.So("nonce")), ("at", T9)));
        await h.Open();
        var c = h.Hub.Chats.Of("c:k1");
        c.Start();
        await Until.True(() => !c.Loading);
        await h.All.Redeem("https://beetle.test", "code", "verifier", "c:ana");
        await Until.True(() => h.Feed.Times == 2, "The feed ended with the old sign-in.");
        Assert.Equal("beetle_sid=sid-2", h.B.Heard.Last(a => a.Path.StartsWith("/api/feed?")).Request.Headers.GetValues("Cookie").Single());
        await h.Hello();
        await h.Feed.Send(J.Obj(("type", "message"), ("key", "s:scout"), ("entry", J.Obj(("id", "m-2"), ("role", "silicon"), ("text", "Still here"), ("at", T2)))));
        await Until.True(() => h.Told.Count == 1, "Nothing arrives any more.");
        Assert.Same(c, h.Hub.Chats.Of("c:k1"));
        c.Typed("Me too", 6);
        c.Send();
        await Until.True(() => h.B.Heard.Any(a => a.Method == "POST" && a.Path.StartsWith("/api/chats/k1/chat?") && a.Body.S("text") == "Me too"), "It could not be sent.");
        c.Stop();
    });

    // ---------- who is at work ----------

    [Fact]
    public void Who_is_at_work_is_known_while_it_runs_and_the_list_is_not_drawn_again() => With(async h =>
    {
        h.Item("s:juno", 0, T1, "Hey", ("role", "guest"));
        await h.Open();
        var repo = h.Hub.Repo;
        List<string> changed = [];
        var drawn = 0;
        repo.DoingChanged += changed.Add;
        repo.RailChanged += () => drawn++;
        Doing? Of(string handle) => repo.DoingOf(handle, repo.Item("s:" + handle)!.State);
        J Say(string say) => J.Obj(("say", say), ("since", T1));

        repo.OnFeed(J.Obj(("type", "doings"), ("doings", J.Obj(("scout", Say("Reading a file")), ("juno", Say("Using git"))))));
        Assert.Equal(("Reading a file", "Using git"), (Of("scout")!.Say, Of("juno")!.Say));
        repo.OnFeed(J.Obj(("type", "doing"), ("handle", "scout"), ("doing", Say("Thinking"))));
        Assert.Equal("Thinking", Of("scout")!.Say);
        repo.OnFeed(J.Obj(("type", "doing"), ("handle", "scout"), ("doing", J.Null)));
        Assert.Null(Of("scout"));
        Assert.Equal(["scout", "juno", "scout", "scout"], changed);
        // On every new line the whole set is said: what isn't in it is over.
        repo.OnFeed(J.Obj(("type", "doings"), ("doings", J.Obj(("scout", Say("Writing"))))));
        Assert.Equal(("Writing", null), (Of("scout")!.Say, Of("juno")));
        Assert.Equal(0, drawn);

        // Only while it runs, whatever was said last.
        repo.OnFeed(J.Obj(("type", "status"), ("handle", "scout"), ("status", J.Obj(("state", "paused")))));
        Assert.Null(Of("scout"));
        repo.OnFeed(J.Obj(("type", "status"), ("handle", "scout"), ("status", J.Obj(("state", "running"), ("doing", Say("Browsing the web"))))));
        Assert.Equal("Browsing the web", Of("scout")!.Say);
        repo.OnFeed(J.Obj(("type", "status"), ("handle", "scout"), ("status", J.Obj(("state", "running"), ("doing", J.Null)))));
        Assert.Null(Of("scout"));
        // Nothing said, or nothing that can be read: nothing changes.
        repo.OnFeed(J.Obj(("type", "doing")));
        repo.OnFeed(J.Obj(("type", "doing"), ("handle", "scout"), ("doing", J.Obj(("since", T1)))));
        Assert.Null(Of("scout"));
    });
}
