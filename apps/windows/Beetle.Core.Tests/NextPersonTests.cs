using Beetle.Core.Computer;

namespace Beetle.Core.Tests;

/// <summary>A PC that more than one person signs in on, and a Beetle that starts before the network does.</summary>
public class NextPersonTests
{
    private static FakeBeetle Beetle(string account = "c:ana")
    {
        var b = new FakeBeetle();
        return b.On("GET", "/api/me", J.Obj(("account", J.Obj(("id", account), ("name", "Ana"))), ("member", true)))
            .On("GET", "/api/chat/features", J.Obj(("dm", true)))
            .On("GET", "/api/rail", J.Obj(("dm", true), ("items", J.Arr([]))))
            .On("GET", "/api/silicons", J.Obj(("items", J.Arr([J.Obj(("handle", "scout"), ("name", "Scout"))]))))
            .On("GET", "/api/people/mentions?q=", J.Obj(("items", J.Arr([J.Obj(("id", "c:bo"), ("name", "Bo"), ("saved", true))]))))
            .On("GET", "/api/home", J.Obj(("name", "Home")))
            .On("GET", "/api/invitations", J.Obj(("items", J.Arr([]))))
            .On("POST", "/api/auth/logout", J.Obj(("ok", true)));
    }

    private static string[] Left(string dir) => Directory.GetFileSystemEntries(dir, "*", SearchOption.AllDirectories);

    [Fact]
    public void After_signing_out_none_of_their_files_pictures_and_words_are_left()
    {
        using var t = new Temp();
        var hub = Make.Hub(t, Beetle());
        var log = new JobLog(hub.Places, hub.Session);
        Pump.Run(async () =>
        {
            Assert.True(await hub.Repo.Load());
            File.WriteAllText(Path.Combine(hub.Places.Cache, "p-1"), "a picture");
            Directory.CreateDirectory(Path.Combine(hub.Places.Files, "chat"));
            File.WriteAllText(Path.Combine(hub.Places.Files, "chat", "Plan.docx"), "a file");
            hub.Drafts.Add("s:scout", Outgoing.New("Not sent yet"));
            await hub.Repo.SignOut();
            Assert.Empty(Left(hub.Places.Cache));
            Assert.Empty(Left(hub.Places.Files));
            Assert.Empty(Directory.GetFiles(hub.Places.Drafts, "*", SearchOption.AllDirectories));
            Assert.Null(hub.Repo.NameOf("c:bo"));
        });
    }

    /// <summary>The first one's sign-in ended by itself, so what they had not sent waits for them. Another person comes instead.</summary>
    [Fact]
    public void Somebody_else_who_signs_in_finds_nothing_of_the_one_before()
    {
        using var t = new Temp();
        var b = Beetle();
        var all = Make.Accounts(t, b);
        var hub = all.Now;
        var scout = new Who("si:scout", "Scout");
        Pump.Run(async () =>
        {
            var log = new JobLog(hub.Places, hub.Session);
            log.Note("j1", scout, "started", "type secret.txt");
            log.Print("j1", "the secret");
            hub.Drafts.Add("s:scout", Outgoing.New("For Ana's eyes"));
            File.WriteAllText(Path.Combine(hub.Places.Files, "Plan.docx"), "a file");
            hub.Repo.Forget();
            Assert.Single(Left(all.Places.Files), File.Exists);

            b.On("POST", "/api/auth/app/redeem", J.Obj(("sid", "sid-2"), ("account", J.Obj(("id", "c:bo")))));
            b.On("GET", "/api/me", J.Obj(("account", J.Obj(("id", "c:bo"), ("name", "Bo"))), ("member", true)));
            var bo = (await all.Redeem("https://beetle.test", "code", "verifier")).Hub;
            log = new JobLog(bo.Places, bo.Session);
            Assert.DoesNotContain(Left(all.Places.Files), File.Exists);
            Assert.Empty(bo.Drafts.OutboxKeys());
            Assert.Empty(Directory.GetFiles(all.Places.Drafts, "*", SearchOption.AllDirectories));
            Assert.Empty(log.Read());
            Assert.Null(log.Printed("j1"));
            log.Note("j2", scout, "started", "dir");
            Assert.Equal("j2", Assert.Single(log.Read()).S("id"));
        });
    }

    [Fact]
    public void The_same_person_finds_what_they_had_not_sent()
    {
        using var t = new Temp();
        var b = Beetle();
        var all = Make.Accounts(t, b);
        Pump.Run(async () =>
        {
            all.Now.Drafts.Add("s:scout", Outgoing.New("Still mine"));
            all.Now.Repo.Forget();
            b.On("POST", "/api/auth/app/redeem", J.Obj(("sid", "sid-2"), ("account", J.Obj(("id", "c:ana")))));
            var hub = (await all.Redeem("https://beetle.test", "code", "verifier")).Hub;
            Assert.Equal("Still mine", Assert.Single(hub.Drafts.Outbox("s:scout")).Text);
        });
    }

    /// <summary>A chat that was still being read as they signed out is not kept under the next one's name.</summary>
    [Fact]
    public void A_chat_that_comes_late_is_kept_for_nobody()
    {
        using var t = new Temp();
        var b = Beetle();
        var hub = Make.Hub(t, b);
        var late = new TaskCompletionSource();
        async Task<J> Chat() { await late.Task; return J.Obj(("entries", J.Arr([J.Obj(("id", "m1"), ("role", "other"), ("text", "For Ana"), ("at", "2026-12-25T10:00:00Z"))])), ("older", null), ("live", J.Null)); }
        b.On("GET", "/api/silicons/scout/chat", _ => Chat());
        Pump.Run(async () =>
        {
            var c = hub.Chats.Of("s:scout");
            c.Start();
            await Until.True(() => b.Heard.Any(a => a.Path.StartsWith("/api/silicons/scout/chat?", StringComparison.Ordinal) || a.Path == "/api/silicons/scout/chat"));
            hub.Repo.Forget();
            hub.Session.Save(new SignIn("https://beetle.test", "sid-2", "c:bo"));
            late.SetResult();
            await Task.Delay(200);
            Assert.Empty(Directory.GetFiles(hub.Places.Drafts, "*", SearchOption.AllDirectories));
        });
    }

    [Fact]
    public void Started_before_the_network_it_reads_the_rest_once_Beetle_is_there()
    {
        using var t = new Temp();
        var b = Beetle();
        var feed = new FakeBeetle.Pipe();
        b.On("GET", "/api/feed", _ => feed).On("POST", "/api/feed/*", J.Obj(("ok", true)));
        var hub = Make.Hub(t, b);
        Pump.Run(async () =>
        {
            b.Offline = true;
            Assert.False(await hub.Repo.Load());
            Assert.Null(hub.Repo.Me);
            b.Offline = false;
            hub.Repo.StartFeed();
            await feed.Opened;
            await feed.Send(J.Obj(("type", "hello"), ("dm", true)));
            await Until.True(() => hub.Repo.Me is not null && hub.Repo.Silicons.Count == 1 && hub.Repo.Home is not null && hub.Repo.NameOf("c:bo") == "Bo", "It never read the rest.");
            // Once is enough.
            var asked = b.Heard.Count(a => a.Path == "/api/me");
            await feed.Send(J.Obj(("type", "hello"), ("dm", true)));
            await Task.Delay(200);
            Assert.Equal(asked, b.Heard.Count(a => a.Path == "/api/me"));
            hub.Repo.StopFeed();
        });
    }

    /// <summary>Beetle was closed in the middle of sending: nobody has to open that chat for it to go.</summary>
    [Fact]
    public void What_was_on_its_way_at_the_end_goes_at_the_next_start()
    {
        using var t = new Temp();
        var b = Beetle();
        b.On("POST", "/api/silicons/scout/chat", a => J.Obj(("id", "m1"), ("role", "user"), ("text", a.Body.S("text")), ("nonce", a.Body.S("nonce")), ("at", "2026-12-25T10:00:00Z")));
        var hub = Make.Hub(t, b);
        Pump.Run(async () =>
        {
            var o = Outgoing.New("On its way");
            hub.Drafts.Add("s:scout", o);
            hub.Drafts.Add("s:scout", Outgoing.New("Refused before") with { Failed = true });
            hub.Outbox.Start();
            await Until.True(() => hub.Drafts.Outbox("s:scout").All(x => x.Failed), "It never went.");
            Assert.Equal(o.Nonce, Assert.Single(b.Heard, a => a.Method == "POST" && a.Path.StartsWith("/api/silicons/scout/chat", StringComparison.Ordinal)).Body.S("nonce"));
        });
    }
}
