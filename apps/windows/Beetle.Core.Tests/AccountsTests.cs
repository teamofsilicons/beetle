using Beetle.Core.Computer;

namespace Beetle.Core.Tests;

/// <summary>Several accounts on one PC: each has all of its own, and one is in use.</summary>
public class AccountsTests
{
    private static string[] Left(string dir) => Directory.Exists(dir) ? Directory.GetFiles(dir, "*", SearchOption.AllDirectories) : [];
    private static string Id(Hub h) => h.Session.Current?.AccountId ?? "";

    // ---------- from when there was one ----------

    /// <summary>A folder as the version before this left it, written by that version itself.</summary>
    private static string Before(Town t)
    {
        var root = t.T["beetle"];
        foreach (var (name, f) in J.Parse(File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "fixtures", "before-accounts.json")))!.Fields)
        {
            var at = Path.Combine(root, name);
            Directory.CreateDirectory(Path.GetDirectoryName(at)!);
            if (f.So("sealed") is { } s) File.WriteAllBytes(at, Convert.FromBase64String(s)); else File.WriteAllText(at, f.S("text").Replace("@ROOT@", root.Replace("\\", "\\\\")));
        }
        t.Whose["sid-old"] = "c:ana";
        return root;
    }

    [Fact]
    public void Whoever_updates_keeps_their_sign_in_their_chats_and_what_they_were_writing() => Town.With(async t =>
    {
        var root = Before(t);
        var a = t.Open();
        var ana = Assert.Single(a.All);
        Assert.Same(ana, a.Now);
        Assert.Equal(("c:ana", "sid-old"), (Id(ana), ana.Session.Current!.Sid));
        // Shown at once, before Beetle has said anything.
        Assert.Equal("Ana", ana.Repo.Me?.Account?.Name);
        Assert.Equal("Scout", Assert.Single(ana.Repo.Items).Title);
        Assert.Equal(("s:scout", 7.0, false), (ana.Prefs["chat"].Text, ana.Prefs["inbox_seq"].Number, new ChatSide(ana.Prefs, "s:scout").Open));
        Assert.True(new CallNotice(ana).Agreed);
        Assert.Equal("Tea", ana.Prefs["clocks"].Items.Single().S("title"));
        var draft = ana.Drafts.State("s:scout").Draft!;
        Assert.Equal("Half a thou", draft.Text);
        Assert.Equal("a pasted picture", File.ReadAllText(draft.Attachments.Single().Local!));
        Assert.Equal("Not sent yet", ana.Drafts.Outbox("s:scout").Single().Text);
        Assert.Equal("Hello", ana.Drafts.Thread("s:scout").Single().Text);
        Assert.Equal("dir", new JobLog(ana.Places, ana.Session).Read().Single().S("about"));
        Assert.Equal("a picture", File.ReadAllText(Path.Combine(ana.Places.Cache, "p-0123")));
        // What is of this PC stays of this PC.
        Assert.Equal((1000.0, false), (a.Prefs["window"].D("w"), a.Prefs.On("notify_sound", true)));
        Assert.Equal("win-b41dfe4cb71747ae8aad2ef417e901ef", ana.Prefs.DeviceId);

        // And the next one that is added has none of it.
        var bo = (await Town.In(a, "c:bo")).Hub;
        Assert.Equal((true, true, true), (bo.Prefs["chat"].IsNull, bo.Prefs["clocks"].IsNull, bo.Prefs["inbox_seq"].IsNull));
        Assert.False(new CallNotice(bo).Agreed);
        Assert.Empty(bo.Drafts.OutboxKeys());
        Assert.Equal((1000.0, ana.Prefs.DeviceId), (bo.Prefs["window"].D("w"), bo.Prefs.DeviceId));

        // Signing out of the first takes the files it had from before along, and nothing of the second's.
        bo.Drafts.Add("s:scout", Outgoing.New("Of Bo"));
        File.WriteAllText(Path.Combine(bo.Places.Files, "bo.txt"), "of Bo");
        await a.SignOut(ana);
        Assert.Equal(["bo.txt"], Left(Path.Combine(root, "Files")).Select(Path.GetFileName));
        Assert.Equal("Of Bo", bo.Drafts.Outbox("s:scout").Single().Text);
        Assert.DoesNotContain(Left(root), f => f.Contains("71a0d45b02133ff596ffb5925f9499f5"[..20]) && !f.Contains($"{Path.DirectorySeparatorChar}Log{Path.DirectorySeparatorChar}"));
    });

    /// <summary>Starting once more finds everything where the first start put it.</summary>
    [Fact]
    public void The_second_start_is_like_the_first() => Town.With(t =>
    {
        Before(t);
        t.Open().Dispose();
        var ana = t.Open().Now;
        Assert.Equal(("Ana", "s:scout", 7.0), (ana.Repo.Me?.Account?.Name, ana.Prefs["chat"].Text, ana.Prefs["inbox_seq"].Number));
        Assert.Equal("Half a thou", ana.Drafts.State("s:scout").Draft!.Text);
        return Task.CompletedTask;
    });

    [Fact]
    public void Who_may_use_this_PC_stays_as_it_was_chosen_and_only_for_that_account() => Town.With(async t =>
    {
        Before(t);
        var a = t.Open();
        var scout = new Who("si:scout", "Scout", Uuid: "u-scout");
        using var pcs = Pcs(t, a);
        var ana = pcs.Now.May;
        Assert.Equal(Level.Ask, ana.For(scout, Parts.Terminal)?.Level);
        Assert.True(ana.Denied(scout, Parts.Screen));
        Assert.True(ana.PhoneAsks);
        Assert.Equal(["GH_TOKEN"], ana.Passed);
        // The same silicon, seen from another account of the same person: nothing is allowed there.
        var work = pcs.Of((await Town.In(a, "c:ana.acme")).Hub).May;
        Assert.Null(work.For(scout, Parts.Terminal));
        Assert.Equal((false, false, 0), (work.Denied(scout, Parts.Screen), work.PhoneAsks, work.Passed.Count));
        work.Allow(scout, Parts.Files, new Grant(Level.Always, []));
        Assert.Null(ana.For(scout, Parts.Files));
        // And what was allowed in one is gone with that one.
        await a.SignOut(a.Now);
        Assert.Equal(Level.Ask, pcs.Now.May.For(scout, Parts.Terminal)?.Level);
        work = pcs.Of((await Town.In(a, "c:ana.acme")).Hub).May;
        Assert.Null(work.For(scout, Parts.Files));
    });

    /// <summary>A Beetle from before this reads the one in use, and what it leaves behind is read again here.</summary>
    [Fact]
    public void An_older_Beetle_reads_the_one_in_use() => Town.With(async t =>
    {
        var a = t.Open();
        await Town.In(a, "c:ana");
        await Town.In(a, "c:ana.acme");
        var file = Path.Combine(a.Places.Private, "sign-in");
        var seal = new PlainSeal();
        var kept = J.Parse(seal.Open(File.ReadAllBytes(file))!)!;
        Assert.Equal((Town.At, "c:ana.acme"), (kept.S("base"), kept.S("accountId")));
        Assert.Equal(a.Now.Session.Current!.Sid, kept.S("sid"));
        // It signs in anew, and writes what it knows: one sign-in.
        t.Whose["sid-newer"] = "c:ana";
        File.WriteAllBytes(file, seal.Seal(J.Obj(("base", Town.At), ("sid", "sid-newer"), ("accountId", "c:ana")).Utf8()));
        var b = t.Open();
        Assert.Equal("sid-newer", Assert.Single(b.All).Session.Current!.Sid);
    });

    // ---------- side by side ----------

    [Fact]
    public void Each_account_has_its_own_chats_drafts_and_files_and_switching_shows_what_is_known_at_once() => Town.With(async t =>
    {
        var a = t.Open();
        Assert.False(a.Now.Repo.SignedIn);
        var ana = (await Town.In(a, "c:ana")).Hub;
        ana.Chats.Of("s:scout").Typed("For myself", 10);
        ana.Prefs["chat"] = "s:scout";
        var got = await Town.In(a, "c:ana.acme");
        var work = got.Hub;
        Assert.Equal((true, null), (got.New, got.Meant));
        Assert.Same(work, a.Now);
        Assert.Equal("Acme", work.Repo.Space.Name);
        Assert.True(ana.Repo.SignedIn);
        Assert.Equal("", work.Chats.Of("s:scout").Input);
        Assert.True(work.Prefs["chat"].IsNull);
        Assert.NotEqual(ana.Places.Files, work.Places.Files);

        // Back: nothing has to be asked first.
        t.B.Offline = true;
        var seen = new List<string>();
        a.Leaving += h => seen.Add("leaves " + Id(h));
        a.Switched += () => seen.Add($"in {Id(a.Now)}, {a.Now.Repo.Items.Single().Title}");
        a.Use(ana);
        Assert.Equal(["leaves c:ana.acme", "in c:ana, c:ana"], seen);
        Assert.Equal("For myself", ana.Chats.Of("s:scout").Input);
        a.Dispose();

        // Both are there at the next start, in the order they came, and the one used last is in use.
        t.B.Offline = false;
        var b = t.Open();
        Assert.Equal(["c:ana", "c:ana.acme"], b.All.Select(Id));
        Assert.Equal("c:ana", Id(b.Now));
        Assert.Equal("c:ana.acme", b.All[1].Repo.Items.Single().Title);
    });

    [Fact]
    public void Every_request_goes_out_as_the_account_it_is_of_and_only_what_is_of_the_PC_says_the_others() => Town.With(async t =>
    {
        var a = t.Open();
        var ana = (await Town.In(a, "c:ana")).Hub;
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        t.B.On("POST", "/api/silicons/scout/chat", J.Obj(("id", "m1"), ("role", "user"), ("at", "2026-12-25T10:00:00Z")));
        await ana.Outbox.Send("s:scout", "From Ana");
        await work.Outbox.Send("s:scout", "From work");
        var (sid, other) = (ana.Session.Current!.Sid, work.Session.Current!.Sid);
        Assert.Equal([("From Ana", $"beetle_sid={sid}"), ("From work", $"beetle_sid={other}")], t.Of("/api/silicons/scout/chat").Where(x => x.Method == "POST").Select(x => (x.Body.S("text"), Town.Cookie(x))));
        await Until.True(() => t.Of("/api/feed").Any(x => Town.Sid(x) == other));
        var feed = t.Of("/api/feed").Last();
        Assert.Equal($"beetle_sid={other}; beetle_also={sid}", Town.Cookie(feed));
        Assert.Contains("beside=1", feed.Path);
        Assert.All(t.B.Heard, x => Assert.Equal("orgs, trust", x.Request.Headers.GetValues("Beetle-Knows").Single()));
        // One app, one name for its feed.
        Assert.Equal(ana.Repo.Tab, work.Repo.Tab);
        a.Use(ana);
        await Until.True(() => t.Of("/api/feed").Last() is var f && Town.Cookie(f) == $"beetle_sid={sid}; beetle_also={other}");
        Assert.False(work.Repo.Connected);
    });

    [Fact]
    public void Choosing_one_that_is_here_already_renews_it_and_opens_it() => Town.With(async t =>
    {
        var a = t.Open();
        var ana = (await Town.In(a, "c:ana")).Hub;
        var was = ana.Session.Current!.Sid;
        ana.Chats.Of("s:scout").Typed("Half a thou", 11);
        await Town.In(a, "c:ana.acme");
        var got = await Town.In(a, "c:ana");
        Assert.Equal((false, null), (got.New, got.Meant));
        Assert.Same(ana, got.Hub);
        Assert.Same(ana, a.Now);
        Assert.Equal(2, a.All.Count);
        Assert.NotEqual(was, ana.Session.Current!.Sid);
        Assert.Equal("Half a thou", ana.Chats.Of("s:scout").Input);
        Assert.Equal($"beetle_sid={was}", Town.Cookie(Assert.Single(t.Of("/api/auth/logout"))));
    });

    [Fact]
    public void Another_one_than_was_meant_is_added_and_said() => Town.With(async t =>
    {
        var a = t.Open();
        await Town.In(a, "c:ana");
        var got = await Town.In(a, "c:bo.acme", "c:ana.acme");
        Assert.Equal(("c:bo.acme", "c:ana.acme"), (Id(a.Now), got.Meant));
        Assert.Null((await Town.In(a, "c:ana.acme", "c:ana.acme")).Meant);
    });

    [Fact]
    public void Ten_fit_and_an_eleventh_is_let_go_of_again() => Town.With(async t =>
    {
        var a = t.Open();
        for (var i = 0; i < SignIns.Most; i++) await Town.In(a, $"c:n{i}");
        var e = await Assert.ThrowsAsync<ApiError>(() => Town.In(a, "c:more"));
        Assert.Equal("too_many_accounts", e.Code);
        Assert.Equal(SignIns.Most, a.All.Count);
        Assert.DoesNotContain("c:more", t.Whose.Values);
        Assert.Equal("c:n9", Id(a.Now));
    });

    // ---------- one of them ends ----------

    [Fact]
    public void Signing_out_of_one_leaves_the_others_and_opens_the_one_used_before() => Town.With(async t =>
    {
        var a = t.Open();
        var ana = (await Town.In(a, "c:ana")).Hub;
        var bo = (await Town.In(a, "c:bo")).Hub;
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        a.Use(bo);
        a.Use(work);
        ana.Drafts.Add("s:scout", Outgoing.New("Of Ana"));
        work.Drafts.Add("s:scout", Outgoing.New("Of work"));
        File.WriteAllText(Path.Combine(work.Places.Files, "Plan.docx"), "a file");
        var name = work.Places.Account!;
        await a.SignOut(work);
        Assert.Same(bo, a.Now);
        Assert.Equal(["c:ana", "c:bo"], a.All.Select(Id));
        Assert.DoesNotContain(Directory.GetFileSystemEntries(a.Places.Root, "*", SearchOption.AllDirectories), f => f.Contains(name));
        Assert.Equal("Of Ana", ana.Drafts.Outbox("s:scout").Single().Text);
        // One that isn't in use goes, and what is in use stays as it is.
        await a.SignOut(ana);
        Assert.Same(bo, a.Now);
        await a.SignOut(bo);
        Assert.False(a.Now.Repo.SignedIn);
        Assert.Empty(a.All);
        Assert.False(File.Exists(Path.Combine(a.Places.Private, "sign-in")));
        Assert.Empty(t.Whose);
    });

    [Fact]
    public void Signing_out_of_all_leaves_nothing_of_anybody() => Town.With(async t =>
    {
        var a = t.Open();
        foreach (var id in new[] { "c:ana", "c:bo", "c:ana.acme" }) { var h = (await Town.In(a, id)).Hub; h.Drafts.Add("s:scout", Outgoing.New("Hi")); File.WriteAllText(Path.Combine(h.Places.Files, "x"), "x"); }
        a.Prefs["notify_sound"] = false;
        var seen = new List<string>();
        a.Switched += () => seen.Add(Id(a.Now));
        await a.SignOutAll();
        // They don't see one after the other.
        Assert.Equal([""], seen);
        Assert.Empty(t.Whose);
        Assert.Equal(["settings.json"], Left(a.Places.Root).Select(Path.GetFileName));
        Assert.False(a.Prefs.On("notify_sound", true));
    });

    [Fact]
    public void Taken_out_of_an_organization_its_chats_go_and_the_other_account_stays() => Town.With(async t =>
    {
        var a = t.Open();
        var ana = (await Town.In(a, "c:ana")).Hub;
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        work.Drafts.Add("s:scout", Outgoing.New("Of work"));
        var gone = new List<Gone>();
        a.Over += gone.Add;
        ana.Repo.OnFeed(J.Obj(("type", "account.gone"), ("for", "c:ana.acme"), ("why", "removed"), ("name", "Ana at Acme")));
        Assert.Same(ana, a.Now);
        var g = Assert.Single(gone);
        Assert.Equal(("c:ana.acme", "Ana at Acme", "Acme", true), (g.Id, g.Name, g.Space.Name, g.Out));
        Assert.Empty(Left(a.Places.Drafts));
        // It isn't offered again.
        Assert.Empty(a.Ended);
    });

    [Fact]
    public void Signed_out_from_elsewhere_one_can_sign_in_again_and_finds_what_they_were_writing() => Town.With(async t =>
    {
        var a = t.Open();
        var ana = (await Town.In(a, "c:ana")).Hub;
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        work.Drafts.Add("s:scout", Outgoing.New("Not sent yet") with { Failed = true });
        a.Use(ana);
        ana.Repo.OnFeed(J.Obj(("type", "account.gone"), ("for", "c:ana.acme"), ("why", "signed_out")));
        Assert.Equal(["c:ana"], a.All.Select(Id));
        Assert.Equal(("c:ana.acme", "signed_out"), (a.Ended.Single().Id, a.Ended.Single().Why));
        a.Dispose();
        a = t.Open();
        Assert.Equal("Acme", a.Ended.Single().Space.Name);
        work = (await Town.In(a, "c:ana.acme")).Hub;
        Assert.Empty(a.Ended);
        Assert.Equal("Not sent yet", work.Drafts.Outbox("s:scout").Single().Text);
    });

    /// <summary>Beetle says 401 to one: that one is over, and nothing else is.</summary>
    [Fact]
    public void A_sign_in_that_is_over_ends_only_its_own_account() => Town.With(async t =>
    {
        var a = t.Open();
        var ana = (await Town.In(a, "c:ana")).Hub;
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        t.Whose.Remove(work.Session.Current!.Sid);
        await Assert.ThrowsAsync<ApiError>(() => work.Api.Get("/api/me"));
        await Until.True(() => a.Now == ana);
        Assert.Equal(["c:ana"], a.All.Select(Id));
    });

    /// <summary>Beetle was closed as they were taken out: at the next start the sign-in is refused, and Beetle says why.</summary>
    [Fact]
    public void Taken_out_while_Beetle_was_closed_nothing_of_it_stays() => Town.With(async t =>
    {
        var a = t.Open();
        await Town.In(a, "c:ana");
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        work.Drafts.Add("s:scout", Outgoing.New("Of work"));
        t.Whose.Remove(work.Session.Current!.Sid);
        t.Device = J.Obj(("accounts", J.Arr(J.Obj(("account", J.Obj(("id", "c:ana.acme"), ("uuid", "u-ana.acme"))), ("state", "ended"), ("why", "removed")))));
        a.Dispose();
        a = t.Open();
        var gone = new List<Gone>();
        a.Over += gone.Add;
        Assert.Equal("c:ana.acme", Id(a.Now));
        a.Begin();
        await a.Now.Repo.Load();
        await Until.True(() => gone.Count == 1);
        Assert.Equal(("removed", "c:ana"), (gone[0].Why, Id(a.Now)));
        Assert.Empty(Left(a.Places.Drafts));
        Assert.Empty(a.Ended);
    });

    // ---------- what the menu says ----------

    [Fact]
    public void With_one_account_nothing_is_named_and_with_several_each_says_whose_it_is() => Town.With(async t =>
    {
        var a = t.Open();
        var ana = (await Town.In(a, "c:ana")).Hub;
        Assert.Equal((false, false, "Pebble"), (a.Several, AccountMenu.Said(a), a.With("Pebble", ana)));
        Assert.Empty(AccountMenu.Others(a));
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        Assert.Equal((true, true, "Pebble · Acme", "Pebble · Individual"), (a.Several, AccountMenu.Said(a), a.With("Pebble", work), a.With("Pebble", ana)));
        ana.Repo.OnFeed(J.Obj(("type", "rail.unread"), ("for", "c:ana"), ("chats", 130), ("calls", 1)));
        work.Repo.OnFeed(J.Obj(("type", "rail.unread"), ("for", "c:ana"), ("chats", 130), ("calls", 1)));
        var row = AccountMenu.Others(a).Single();
        Assert.Equal(("Individual", "c:ana", "99+", 1, "Individual, c:ana, 131 unread"), (row.Title, row.About, row.Count, row.Place, row.Says));
        Assert.Same(work, AccountMenu.At(a, 2));
        Assert.Null(AccountMenu.At(a, 3));
        ana.Repo.Blocks("dm");
        Assert.Equal("Not allowed by its organization", AccountMenu.Others(a).Single().About);
        // One who only uses an organization has an individual sign-in that is no Beetle of its own.
        ana.Repo.Blocks(null);
        ana.Repo.Choice = false;
        Assert.Empty(AccountMenu.Others(a));
        Assert.False(a.Several);
        // What ended can be signed in to again, for a month.
        work.Repo.OnFeed(J.Obj(("type", "account.gone"), ("for", "c:ana"), ("why", "by_admin")));
        Assert.Equal(("Sign in again", 0), (AccountMenu.Others(a).Single().About, AccountMenu.Others(a).Single().Place));
        Assert.Contains("One of its admins", AccountMenu.Over(a.Ended.Single()).Words);
        a.Prefs["ended"] = J.Arr(a.Prefs["ended"].Items.Single().With("at", "2026-01-01T00:00:00Z"));
        Assert.Empty(a.Ended);
    });

    [Fact]
    public void Muting_shows_at_once_silences_that_account_and_is_taken_back_if_Beetle_did_not_keep_it() => Town.With(async t =>
    {
        var a = t.Open();
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        var ana = (await Town.In(a, "c:ana")).Hub;
        var told = new List<string>();
        foreach (var h in a.All) h.Attention.Tell += (key, e, _) => told.Add(Id(h) + " " + e.Text);
        t.B.On("PUT", "/api/notify", x => x.Body);
        var until = new DateTimeOffset(2099, 6, 1, 8, 0, 0, TimeSpan.Zero);
        await a.Mute(work, until);
        var asked = t.Of("/api/notify").Single();
        Assert.Equal(("{\"mute\":{\"until\":\"2099-06-01T08:00:00.000Z\",\"calls\":true}}", work.Session.Current!.Sid), (asked.Body.ToString(), Town.Sid(asked)));
        foreach (var whose in new[] { "c:ana.acme", "c:ana" }) ana.Repo.OnFeed(J.Obj(("type", "message"), ("for", whose), ("key", "s:scout"), ("entry", J.Obj(("id", "m-" + whose), ("role", "silicon"), ("text", "Hey"), ("at", "2026-12-25T11:00:00Z")))));
        await Until.True(() => told.Count == 1);
        Assert.Equal("c:ana Hey", told.Single());
        Assert.Equal(1, work.Repo.Items.Single().Unread);
        await a.Unmute(work);
        Assert.Equal("{\"mute\":null}", t.Of("/api/notify").Last().Body.ToString());
        Assert.False(work.Repo.Quiet.Muted);
        t.B.On("PUT", "/api/notify", _ => FakeBeetle.Wrong(503, "busy", "Try again."));
        await Assert.ThrowsAsync<ApiError>(() => a.Mute(work, null));
        Assert.False(work.Repo.Quiet.Muted);
    });

    [Fact]
    public void How_long_an_account_is_muted_is_said_in_words()
    {
        var now = new DateTimeOffset(new DateTime(2027, 1, 2, 14, 30, 0, DateTimeKind.Local));
        var ways = AccountMenu.Mutes(now);
        Assert.Equal(now.AddHours(1), ways[0].Until);
        Assert.Equal(new DateTime(2027, 1, 3, 8, 0, 0), ways[1].Until!.Value.LocalDateTime);
        Assert.Null(ways[2].Until);
        Assert.StartsWith("until ", AccountMenu.Until(now.AddHours(1), now));
        Assert.StartsWith("until tomorrow, ", AccountMenu.Until(ways[1].Until, now));
        Assert.StartsWith($"until {now.AddDays(3):dddd}, ", AccountMenu.Until(now.AddDays(3), now));
        Assert.Equal("Muted. Messages are only counted, and calls still ring.", AccountMenu.Muted(null, now));
    }

    // ---------- names that change ----------

    [Fact]
    public void One_that_is_called_something_else_now_keeps_its_folders_and_who_gets_its_name_starts_empty() => Town.With(async t =>
    {
        var a = t.Open();
        var bea = (await Town.In(a, "c:bea.acme")).Hub;
        var at = bea.Places.Account!;
        bea.Drafts.Add("s:scout", Outgoing.New("Of Bea"));
        var sid = bea.Session.Current!.Sid;
        t.Whose[sid] = "c:beatrix.acme";
        t.Uuids["c:beatrix.acme"] = "u-bea.acme";
        await bea.Repo.Load();
        Assert.Equal(("c:beatrix.acme", at), (Id(bea), bea.Session.Current!.Name));
        Assert.Equal("Of Bea", bea.Drafts.Outbox("s:scout").Single().Text);
        // Somebody else is called c:bea.acme now, and signs in beside them.
        t.Uuids["c:bea.acme"] = "u-other";
        var other = (await Town.In(a, "c:bea.acme")).Hub;
        Assert.NotEqual(at, other.Places.Account);
        Assert.Empty(other.Drafts.OutboxKeys());
        a.Dispose();
        a = t.Open();
        Assert.Equal(["c:beatrix.acme", "c:bea.acme"], a.All.Select(Id));
        Assert.Equal("Of Bea", a.All[0].Drafts.Outbox("s:scout").Single().Text);
        Assert.Empty(a.All[1].Drafts.OutboxKeys());
    });

    /// <summary>Their sign-in ended, and what they were writing waits. The name is somebody else's when it is signed in with again.</summary>
    [Fact]
    public void What_was_left_under_a_name_is_not_for_the_next_one_with_it() => Town.With(async t =>
    {
        var a = t.Open();
        await Town.In(a, "c:ana");
        var bea = (await Town.In(a, "c:bea.acme")).Hub;
        bea.Drafts.Add("s:scout", Outgoing.New("Of Bea"));
        a.Now.Repo.OnFeed(J.Obj(("type", "account.gone"), ("for", "c:bea.acme"), ("why", "signed_out")));
        t.Uuids["c:bea.acme"] = "u-other";
        Assert.Empty((await Town.In(a, "c:bea.acme")).Hub.Drafts.OutboxKeys());
    });

    // ---------- what comes for the others ----------

    [Fact]
    public void One_feed_brings_what_comes_for_all_of_them_and_each_hears_only_its_own() => Town.With(async t =>
    {
        var a = t.Open();
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        var ana = (await Town.In(a, "c:ana")).Hub;
        var told = new List<string>();
        foreach (var h in a.All) { h.Foreground = false; h.Attention.Tell += (key, e, how) => told.Add($"{Id(h)} {key} {e.Text} {how.Sound}"); }
        J Message(string text, string? whose, params (string, J?)[] more) => J.Obj([("type", "message"), ("for", whose), ("key", "s:scout"), ("entry", J.Obj(("id", "m-" + text), ("role", "silicon"), ("text", text), ("at", "2026-12-25T11:00:00Z"))), .. more]);
        await Until.True(() => t.Feeds.ContainsKey("c:ana"));
        var feed = t.Feeds["c:ana"];
        await feed.Send(Message("one", "c:ana.acme"));
        await feed.Send(Message("two", null));
        await feed.Send(Message("three", "c:nobody"));
        await feed.Send(Message("four", "c:ana.acme", ("chat", J.Obj(("key", "s:scout"), ("muted", true)))));
        // (The last one is told to nobody: it is there once it is counted.)
        await Until.True(() => told.Count == 2 && work.Repo.Items.Single().Unread == 2);
        // Together they make one sound.
        Assert.Equal(["c:ana.acme s:scout one True", "c:ana s:scout two False"], told);
        Assert.Equal((2, 1), (work.Repo.Items.Single().Unread, ana.Repo.Items.Single().Unread));
        // Beetle's own number is what counts for one that isn't in use.
        await feed.Send(J.Obj(("type", "rail.unread"), ("for", "c:ana.acme"), ("chats", 4), ("calls", 1)));
        await Until.True(() => a.UnreadOf(work) == 5);
        Assert.Equal((6, 5), (a.Unread, a.Elsewhere));
        await feed.Send(J.Obj(("type", "notify"), ("for", "c:ana.acme"), ("mute", J.Obj(("until", J.Null), ("calls", true)))));
        await Until.True(() => work.Repo.Quiet.Muted);
        Assert.Equal((1, 0, false), (a.Unread, a.Elsewhere, ana.Repo.Quiet.Muted));
        await Task.Delay(100);
        Assert.Equal(2, told.Count);
    });

    /// <summary>A chat that account's list doesn't have yet: the list is read, and then it is told of.</summary>
    [Fact]
    public void A_message_in_a_new_chat_of_another_account_is_told_of() => Town.With(async t =>
    {
        var a = t.Open();
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        await Town.In(a, "c:ana");
        var told = new List<string>();
        work.Attention.Tell += (key, e, _) => told.Add(key + " " + e.Text);
        t.List("c:ana.acme").Add(Town.Chat("c:k9", "Bea", 1));
        await Until.True(() => t.Feeds.ContainsKey("c:ana"));
        await t.Feeds["c:ana"].Send(J.Obj(("type", "message"), ("for", "c:ana.acme"), ("key", "c:k9"), ("chat", J.Obj(("key", "c:k9"), ("title", "Bea"))), ("entry", J.Obj(("id", "m9"), ("role", "other"), ("text", "Hello"), ("at", "2026-12-25T11:00:00Z")))));
        await Until.True(() => told.Count == 1);
        Assert.Equal("c:k9 Hello", told[0]);
    });

    /// <summary>It got another id a moment ago, and a message comes for it under that one before this PC was told.</summary>
    [Fact]
    public void What_comes_before_the_account_is_known_waits_for_it_and_is_heard_in_order() => Town.With(async t =>
    {
        var a = t.Open();
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        await Town.In(a, "c:ana");
        var told = new List<string>();
        work.Attention.Tell += (_, e, _) => told.Add(e.Text);
        t.Lists["c:ana.acme"] = [Town.Chat("c:k9", "Bea")];
        await work.Repo.LoadRail();
        J Said(string id, string whose) => J.Obj(("type", "message"), ("for", whose), ("key", "c:k9"), ("entry", J.Obj(("id", id), ("role", "other"), ("text", id), ("at", $"2026-12-25T11:00:0{id[1]}Z"))));
        await Until.True(() => t.Feeds.ContainsKey("c:ana"));
        t.Device = J.Obj(("accounts", J.Arr(J.Obj(("account", J.Obj(("id", "c:ana-ruiz.acme"), ("uuid", "u-ana.acme"))), ("state", "ok")))));
        await t.Feeds["c:ana"].Send(Said("m1", "c:ana-ruiz.acme"));
        await t.Feeds["c:ana"].Send(Said("m2", "c:ana-ruiz.acme"));
        await Until.True(() => told.Count == 2);
        Assert.Equal(["m1", "m2"], told);
        // Somebody who isn't signed in here is asked about once, and holds up nobody.
        var n = t.Of("/api/device/accounts").Count();
        foreach (var id in new[] { "m3", "m4" }) { await t.Feeds["c:ana"].Send(Said(id, "c:stranger")); await Task.Delay(50); }
        await t.Feeds["c:ana"].Send(Said("m5", "c:ana-ruiz.acme"));
        await Until.True(() => told.Count == 3);
        Assert.Equal(("m5", n + 1), (told[2], t.Of("/api/device/accounts").Count()));
    });

    /// <summary>Beetle can't say at that moment which account it is for: it is asked once more a little later, and nothing is lost or out of order.</summary>
    [Fact]
    public void What_comes_for_a_renamed_account_while_Beetle_cannot_say_whose_it_is_is_asked_about_once_more() => Town.With(async t =>
    {
        var down = true;
        t.B.On("GET", "/api/device/accounts", _ => down ? FakeBeetle.Wrong(503, "unavailable", "Not now.") : J.Obj(("accounts", J.Arr(J.Obj(("account", J.Obj(("id", "c:ana-ruiz.acme"), ("uuid", "u-ana.acme"))), ("state", "ok"))))));
        var a = t.Open();
        a.Later = TimeSpan.FromMilliseconds(20);
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        await Town.In(a, "c:ana");
        var told = new List<string>();
        work.Attention.Tell += (_, e, _) => told.Add(e.Text);
        t.Lists["c:ana.acme"] = [Town.Chat("c:k9", "Bea")];
        await work.Repo.LoadRail();
        J Said(string id) => J.Obj(("type", "message"), ("for", "c:ana-ruiz.acme"), ("key", "c:k9"), ("entry", J.Obj(("id", id), ("role", "other"), ("text", id), ("at", $"2026-12-25T11:00:0{id[1]}Z"))));
        int Asked() => t.Of("/api/device/accounts").Count();
        await Until.True(() => t.Feeds.ContainsKey("c:ana"));
        await Task.Delay(100);

        // Twice without an answer: no more is asked for this one.
        var n = Asked();
        await t.Feeds["c:ana"].Send(Said("m1"));
        await Until.True(() => Asked() == n + 2);
        await Task.Delay(200);
        Assert.Equal((n + 2, 0), (Asked(), told.Count));

        // The next one is asked about again. This time Beetle answers the second time, and what came meanwhile waited its turn.
        a.Later = TimeSpan.FromMilliseconds(400);
        await t.Feeds["c:ana"].Send(Said("m2"));
        await Until.True(() => Asked() == n + 3);
        await t.Feeds["c:ana"].Send(Said("m3"));
        down = false;
        await Until.True(() => told.Count == 2);
        Assert.Equal(["m2", "m3"], told);
        Assert.Equal(n + 4, Asked());
    });

    [Fact]
    public void How_they_stand_is_read_for_all_of_them() => Town.With(async t =>
    {
        var a = t.Open();
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        await Town.In(a, "c:ana");
        J Row(string id, string state, int chats, bool muted, string? why = null) => J.Obj(("account", J.Obj(("id", id), ("uuid", "u-" + id[2..]))), ("state", state), ("why", why), ("unread", J.Obj(("chats", chats), ("calls", 1))), ("notify", J.Obj(("muted", muted), ("muted_until", J.Null), ("quiet_now", false))));
        t.Device = J.Obj(("max", 10), ("accounts", J.Arr(Row("c:ana", "ok", 3, false), Row("c:ana.acme", "blocked", 2, true, "dm"))), ("orgs", J.Arr(J.Obj(("org_id", "globex"), ("name", "Globex"), ("work_account", J.Obj(("id", "c:ana.globex"))), ("role", "member")))), ("invites", J.Arr()));
        await a.Read();
        Assert.Equal((true, "dm", 0), (work.Repo.Quiet.Muted, work.Repo.Blocked, a.Elsewhere));
        Assert.Equal(("Globex", "c:ana.globex"), (a.Device.Orgs.Single().Name, a.Device.Orgs.Single().Account));
    });

    // ---------- an organization that doesn't allow an app Beetle needs ----------

    private static J Standing(string id, string state, string? why = null) => J.Obj(("account", J.Obj(("id", id), ("uuid", "u-" + id[2..]))), ("state", state), ("why", why), ("unread", J.Obj(("chats", 0), ("calls", 0))));
    private static J InAcme(string state) => J.Obj(("org", J.Obj(("org_id", "acme"), ("name", "Acme"), ("role", "member"), ("state", state))));

    /// <summary>The account waits, signed in, and says nothing any more. What comes for the others still comes, by a feed of one of them. Once it is allowed it goes on by itself.</summary>
    [Fact]
    public void An_account_whose_organization_blocks_an_app_waits_and_comes_back() => Town.With(async t =>
    {
        var state = "ok";
        t.More = id => id.Contains('.') ? InAcme(state) : J.Null;
        t.Device = J.Obj(("accounts", J.Arr(Standing("c:ana", "ok"), Standing("c:ana.acme", "ok"))));
        var a = t.Open();
        var ana = (await Town.In(a, "c:ana")).Hub;
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        List<Hub> stopped = [];
        List<string> told = [];
        List<Gone> over = [];
        a.Blocked += stopped.Add;
        a.Over += over.Add;
        ana.Attention.Tell += (key, e, _) => told.Add(key + " " + e.Text);
        await Until.True(() => work.Repo.Connected && work.Repo.Items.Count == 1);
        var chats = work.Repo.Items.Single();

        state = "blocked";
        t.Device = J.Obj(("accounts", J.Arr(Standing("c:ana", "ok"), Standing("c:ana.acme", "blocked", "Silicon DM"))));
        t.Feeds.Remove("c:ana");
        await t.Feeds["c:ana.acme"].Send(J.Obj(("type", "account.gone"), ("for", "c:ana.acme"), ("why", "blocked")));
        await Until.True(() => work.Repo.Blocked == "Silicon DM");
        Assert.Equal((2, 0, true), (a.All.Count, over.Count, a.SignIns.All.Count == 2));
        Assert.Same(work, stopped.Single());
        Assert.Same(work, a.Now);
        Assert.Equal("Acme hasn’t allowed Silicon DM, and Beetle needs it. An owner or admin can turn it on.", AccountMenu.Blocked(work).Words);
        Assert.Equal(0, a.UnreadOf(work));
        Assert.Contains(work.Repo.Items, i => i.Key == chats.Key);
        // The other one's feed brings what comes from here on.
        await Until.True(() => t.Feeds.ContainsKey("c:ana") && ana.Repo.Connected);
        Assert.Equal((false, true), (work.Repo.Connected, work.Repo.Live));
        await t.Feeds["c:ana"].Send(J.Obj(("type", "message"), ("key", "s:scout"), ("entry", J.Obj(("id", "m1"), ("role", "other"), ("text", "Still here"), ("at", "2026-12-25T11:00:00Z")))));
        await Until.True(() => told.Count == 1);
        Assert.Equal("s:scout Still here", told[0]);

        // It is known at the next start, before anybody can be asked.
        using (var next = t.Open()) Assert.NotNull(next.Find("c:ana.acme")!.Repo.Blocked);

        // Nobody signs in again.
        state = "ok";
        t.Device = J.Obj(("accounts", J.Arr(Standing("c:ana", "ok"), Standing("c:ana.acme", "ok"))));
        t.Feeds.Remove("c:ana.acme");
        await t.Feeds["c:ana"].Send(J.Obj(("type", "accounts")));
        await Until.True(() => work.Repo.Blocked is null && t.Feeds.ContainsKey("c:ana.acme") && work.Repo.Connected);
        Assert.Equal((false, 1), (ana.Repo.Connected, stopped.Count));
    });

    [Fact]
    public void Any_answer_of_a_blocked_account_says_so_and_asking_again_opens_it() => Town.With(async t =>
    {
        var state = "ok";
        t.More = id => id.Contains('.') ? InAcme(state) : J.Null;
        var a = t.Open();
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        t.B.On("GET", "/api/home", _ => state == "blocked" ? FakeBeetle.Wrong(403, "organization_blocks_app", "Acme doesn’t allow Silicon DM.") : J.Obj(("name", "Home")));
        state = "blocked";
        await work.Repo.LoadHome();
        await Until.True(() => work.Repo.Blocked is not null);
        Assert.True(a.All.Count == 1);
        // Still not: nothing else is even asked for.
        var rails = t.Of("/api/rail").Count();
        Assert.True(await work.Repo.Load());
        Assert.Equal((true, rails), (work.Repo.Blocked is not null, t.Of("/api/rail").Count()));
        state = "ok";
        await work.Repo.Load();
        await Until.True(() => t.Of("/api/rail").Count() > rails && work.Repo.Connected);
        Assert.Null(work.Repo.Blocked);
    });

    // ---------- how loud each is ----------

    [Fact]
    public void Each_account_has_its_own_mute_and_quiet_hours() => Town.With(async t =>
    {
        var a = t.Open();
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        var ana = (await Town.In(a, "c:ana")).Hub;
        J kept = J.Obj(("mute", J.Null), ("quiet", J.Null));
        var works = true;
        t.B.On("GET", "/api/notify", x => t.By(x) == "c:ana.acme" ? kept : J.Obj(("mute", J.Null), ("quiet", J.Null)))
            .On("PUT", "/api/notify", x => works ? kept = kept.Merge(x.Body) : FakeBeetle.Wrong(503, "busy", "Try again."));
        var now = DateTimeOffset.Now;
        Assert.Equal("", work.Loudness.Says(now));
        await work.Loudness.Read();
        Assert.Equal("Tells you everything", work.Loudness.Says(now));
        await work.Loudness.Set(QuietHours.Usual("Europe/Berlin"));
        Assert.Equal("{\"quiet\":{\"days\":[1,2,3,4,5,6,7],\"from\":\"22:00\",\"to\":\"07:00\",\"tz\":\"Europe/Berlin\",\"calls\":false}}", t.Of("/api/notify").Last().Body.ToString());
        var week = work.Loudness.Hours!.With(6)!.With(7)!;
        await work.Loudness.Set(week);
        Assert.EndsWith(", on weekdays", work.Loudness.Says(now));
        Assert.Equal("on Tue, Thu", Loudness.OnDays([2, 4]));
        // The last day can't be taken away.
        Assert.Null((week with { Days = [3] }).With(3));
        // Muted besides, by another device: both are there, and the mute is what is said.
        ana.Repo.OnFeed(J.Obj(("type", "notify"), ("for", "c:ana.acme"), ("mute", J.Obj(("until", J.Null), ("calls", false))), ("quiet", week.Json)));
        Assert.Equal(("Muted", true, false, week), (work.Loudness.Says(now), work.Repo.Quiet.Muted, work.Loudness.Mute!.Calls, work.Loudness.Hours));
        Assert.Null(ana.Loudness.Mute);
        // Not kept: it is as it was.
        works = false;
        await Assert.ThrowsAsync<ApiError>(() => work.Loudness.Set((QuietHours?)null));
        Assert.Equal(week, work.Loudness.Hours);
    });

    /// <summary>A muted account whose calls aren't let through doesn't ring, whichever is in use. The other one's calls do.</summary>
    [Fact]
    public void A_call_for_an_account_that_isnt_to_ring_makes_no_sound() => Town.With(async t =>
    {
        var a = t.Open();
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        var ana = (await Town.In(a, "c:ana")).Hub;
        var calls = new Calls(a.Now, new CallTests.Quiet());
        calls.Follow(work);
        a.Switched += () => calls.Front(a.Now);
        List<string> rang = [];
        calls.Rang += r => rang.Add(r.RingId);
        J Ring(string id, string? whose) => J.Obj(("type", "call.ring"), ("for", whose), ("call", J.Obj(("ringid", id), ("invitation", "i" + id), ("expires_in_ms", 30_000), ("from", J.Obj(("id", "si:scout"), ("name", "Scout"))))));
        ana.Repo.OnFeed(J.Obj(("type", "attention"), ("for", "c:ana.acme"), ("how", "quiet"), ("rings", false)));
        ana.Repo.OnFeed(Ring("r1", "c:ana.acme"));
        ana.Repo.OnFeed(Ring("r2", null));
        Assert.Equal(["r2"], rang);
        Assert.Equal(["r2"], calls.ToShow.Select(r => r.RingId));
        // With that one in use it is there to be taken, without a sound.
        a.Use(work);
        Assert.Contains(calls.ToShow, r => r.RingId == "r1");
        work.Repo.OnFeed(J.Obj(("type", "attention"), ("how", "aloud"), ("rings", true)));
        work.Repo.OnFeed(Ring("r3", null));
        Assert.Equal(["r2", "r3"], rang);
    });

    // ---------- calls ----------

    /// <summary>Somebody calls one account while another is in use. It is answered as the one that was called, and goes on while they switch.</summary>
    [Fact]
    public void A_call_for_one_rings_while_another_is_in_use_and_stays_its_own() => Town.With(async t =>
    {
        var a = t.Open();
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        var ana = (await Town.In(a, "c:ana")).Hub;
        foreach (var h in a.All) new CallNotice(h).Agree();
        var audio = new CallTests.Quiet();
        var calls = new Calls(a.Now, audio) { Beat = TimeSpan.FromMilliseconds(40) };
        foreach (var h in a.Others) calls.Follow(h);
        a.Switched += () => calls.Front(a.Now);
        var call = J.Obj(("ringid", "r1"), ("state", "active"), ("invitations", J.Arr([J.Obj(("invitation_id", "i1"), ("state", "accepted"), ("to", J.Obj(("id", "c:ana.acme"))))])));
        t.B.On("POST", "/api/calls/*", J.Obj(("ok", true))).On("GET", "/api/calls/r1", J.Obj(("call", call)))
            .On("POST", "/api/calls/r1/answer", J.Obj(("call", call), ("media", J.Obj(("url", "wss://ring"), ("token", "k")))));
        J Ring(string id, string? whose) => J.Obj(("type", "call.ring"), ("for", whose), ("call", J.Obj(("ringid", id), ("invitation", "i1"), ("expires_in_ms", 30_000), ("from", J.Obj(("id", "si:scout"), ("name", "Scout"), ("kind", "silicon"))))));
        ana.Repo.OnFeed(Ring("r1", "c:ana.acme"));
        ana.Repo.OnFeed(Ring("r2", null));
        Assert.Equal([("r1", work), ("r2", ana)], calls.Rings.Select(r => (r.RingId, r.By!)));
        // What rings in one is that one's to say: a list for the other takes nothing away.
        ana.Repo.OnFeed(J.Obj(("type", "calls"), ("ringing", J.Arr())));
        Assert.Equal("r1", Assert.Single(calls.Rings).RingId);

        calls.Answer("r1");
        await Until.True(() => calls.Now is { Joined: true });
        Assert.Same(work, calls.Now!.By);
        // They look into the one that was called, and back; the other one signs out meanwhile.
        a.Use(work);
        a.Use(ana);
        a.Use(work);
        await a.SignOut(ana);
        Assert.True(calls.Now is { Joined: true, Over: false });
        var sid = work.Session.Current!.Sid;
        calls.End();
        await Until.True(() => t.Of("/api/calls/r1/leave").Any());
        Assert.All(t.B.Heard.Where(x => x.Path.StartsWith("/api/calls/r1")), x => Assert.Equal(sid, Town.Sid(x)));
    });

    /// <summary>What is said about recording is agreed to by each account for itself, and a call ends with the account it is of.</summary>
    [Fact]
    public void Each_agrees_to_recording_for_itself_and_signing_out_ends_its_call() => Town.With(async t =>
    {
        var a = t.Open();
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        var ana = (await Town.In(a, "c:ana")).Hub;
        new CallNotice(ana).Agree();
        var calls = new Calls(a.Now, new CallTests.Quiet()) { Beat = TimeSpan.FromMilliseconds(40) };
        calls.Follow(work);
        a.Switched += () => calls.Front(a.Now);
        t.B.On("POST", "/api/calls/*", J.Obj(("ok", true))).On("GET", "/api/silicons/scout/call", J.Obj(("available", true)))
            .On("POST", "/api/silicons/scout/call", J.Obj(("call", J.Obj(("ringid", "r1"), ("state", "ringing"))), ("media", J.Obj(("url", "wss://ring"), ("token", "k")))))
            .On("GET", "/api/calls/r1", J.Obj(("call", J.Obj(("ringid", "r1"), ("state", "ringing")))));
        a.Use(work);
        var scout = new Who("si:scout", "Scout");
        calls.Place("s:scout", "Scout", scout, false);
        Assert.NotNull(calls.Waiting);
        // Asked in one account, it isn't answered in another.
        a.Use(ana);
        Assert.Null(calls.Waiting);
        a.Use(work);
        calls.Place("s:scout", "Scout", scout, false);
        calls.Agree();
        await Until.True(() => calls.Now?.Phase == CallPhase.Ringing);
        a.Use(ana);
        await a.SignOut(work);
        await Until.True(() => calls.Now is null or { Over: true });
        Assert.Equal(work.Places.Account, SignIn.NameOf(Town.At, "c:ana.acme"));
    });

    // ---------- this PC ----------

    private static Computers Pcs(Town t, Accounts a)
    {
        t.B.On("PUT", "/api/phone/devices/*", J.Obj(("ok", true))).On("GET", "/api/phone/devices/*", _ => new FakeBeetle.Pipe()).On("GET", "/api/phone/inbox*", J.Obj(("seq", 0), ("items", J.Arr())))
            .On("GET", "/api/phone?device=*", x => J.Obj(("devices", J.Arr(J.Obj(("id", "ref-" + t.By(x)), ("this", true), ("computer", true), ("off", Off.Contains(t.By(x) ?? ""))))), ("silicons", J.Arr())))
            .On("PUT", "/api/phone/access/devices/*", x => { if (x.Body["on"].Flag == true) Off.Remove(t.By(x)!); else Off.Add(t.By(x)!); return J.Obj(("ok", true)); });
        Off.Clear();
        return new Computers(a, (h, may) => new PcLink(h, new TestFacts(), new TestPc(), new Folders(t.T.Dir, [a.Places.Root]), () => false, "1.0", 1, may));
    }
    // The accounts where Beetle has this PC as turned off.
    private static readonly HashSet<string> Off = [];

    /// <summary>The main switch is one for the PC: each account's Beetle hears of it, and none of them turns it back.</summary>
    [Fact]
    public void Turned_off_it_is_off_for_every_account_and_on_again_for_every_account() => Town.With(async t =>
    {
        var a = t.Open();
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        var ana = (await Town.In(a, "c:ana")).Hub;
        using var pcs = Pcs(t, a);
        pcs.Start();
        await Until.True(() => pcs.All.All(p => p.Target.Length > 0));
        await pcs.Of(ana).SetOff(true);
        await Until.True(() => Off.Count == 2, "The other account's Beetle never heard.");
        Assert.True(pcs.Of(work).May.Off);
        await pcs.Of(ana).SetOff(false);
        await Until.True(() => Off.Count == 0, "It is still off in the other account.");
        await pcs.Of(work).Reread();
        await pcs.Of(ana).Reread();
        Assert.Equal((false, false), (pcs.Of(work).May.Off, pcs.Of(ana).May.Off));
        // Turned off on a phone, in one account.
        Off.Add("c:ana.acme");
        await pcs.Of(work).Reread();
        await Until.True(() => Off.Count == 2);
        Assert.True(pcs.Of(ana).May.Off);
    });

    [Fact]
    public void This_PC_is_registered_by_each_account_and_taken_off_by_the_one_that_signs_out() => Town.With(async t =>
    {
        var a = t.Open();
        var work = (await Town.In(a, "c:ana.acme")).Hub;
        var ana = (await Town.In(a, "c:ana")).Hub;
        using var pcs = Pcs(t, a);
        pcs.Start();
        await Until.True(() => t.B.Heard.Count(x => x.Method == "PUT" && x.Path.StartsWith("/api/phone/devices/")) >= 2);
        var puts = t.B.Heard.Where(x => x.Method == "PUT" && x.Path.StartsWith("/api/phone/devices/")).ToList();
        Assert.Single(puts.Select(x => x.Path).Distinct());
        Assert.Equal(2, puts.Select(Town.Sid).Distinct().Count());
        var sid = work.Session.Current!.Sid;
        await a.SignOut(work);
        Assert.All(t.B.Heard.Where(x => x.Method == "DELETE" && x.Path.StartsWith("/api/phone/devices/")), x => Assert.Equal(sid, Town.Sid(x)));
        Assert.Same(ana, pcs.All.Single().Hub);
    });
}
