using Beetle.Core.Org;

namespace Beetle.Core.Tests;

/// <summary>Only with Beetle and organizations on this machine: <c>npm run dev:orgs</c>, and its address in BEETLE_ORGS.</summary>
public sealed class OrgsFact : FactAttribute
{
    public static string At => Environment.GetEnvironmentVariable("BEETLE_ORGS") ?? "";
    public OrgsFact() { if (At.Length == 0) Skip = "BEETLE_ORGS is not set."; }
}

/// <summary>What Beetle's own server answers, in front of its stand-ins: that this app reads it as it is said.</summary>
public class OrgLiveTests
{
    private static readonly HttpClient Web = new();
    private static async Task<J> Dev(string path, J body, string? sid = null)
    {
        using var q = new HttpRequestMessage(HttpMethod.Post, OrgsFact.At + path) { Content = new ByteArrayContent(body.Utf8()) };
        q.Content.Headers.ContentType = new("application/json");
        if (sid is not null) q.Headers.TryAddWithoutValidation("Cookie", "beetle_sid=" + sid);
        using var r = await Web.SendAsync(q);
        Assert.True(r.IsSuccessStatusCode, $"{path}: {await r.Content.ReadAsStringAsync()}");
        return J.Parse(await r.Content.ReadAsByteArrayAsync()) ?? J.Null;
    }

    /// <summary>A PC where these are signed in, the last one in use.</summary>
    internal static void With(string[] who, Func<Accounts, Task> what) => Pump.Run(async () =>
    {
        using var t = new Temp();
        var places = new Places(t["beetle"]);
        var list = new SignIns(places, new PlainSeal());
        foreach (var a in (await Dev("/api/dev/accounts", J.Obj(("accounts", J.Texts(who)))))["accounts"].Items) list.Put(new SignIn(OrgsFact.At, a.S("sid"), a.S("id")), false);
        using var all = new Accounts(places, new PlainSeal(), OrgsFact.At);
        all.Use(all.Find(who[^1])!);
        foreach (var h in all.All) Assert.True(await h.Repo.Load(), $"{h.Session.Current?.AccountId}: {h.Repo.Problem}");
        await all.Read();
        await what(all);
    }, 60);

    /// <summary>Mute and quiet hours are kept for each account by itself, and the server says back what was kept.</summary>
    [OrgsFact]
    public void How_loud_an_account_is_is_kept_by_beetle() => With(["c:noor", "c:rosa"], async a =>
    {
        var (noor, rosa) = (a.Find("c:noor")!, a.Find("c:rosa")!);
        await noor.Loudness.Set(QuietHours.Usual("Europe/Berlin").With(7)!);
        await noor.Loudness.Set(new Mute(null, true));
        noor.Loudness.Forget();
        await noor.Loudness.Read();
        await rosa.Loudness.Read();
        var q = noor.Loudness.Hours!;
        Assert.Equal(("1,2,3,4,5,6", "22:00", "07:00", "Europe/Berlin", false), (string.Join(',', q.Days), q.From, q.To, q.Zone, q.Calls));
        Assert.Equal(new Mute(null, true), noor.Loudness.Mute);
        Assert.Equal((true, null, null), (rosa.Loudness.Known, rosa.Loudness.Mute, rosa.Loudness.Hours));
        await noor.Loudness.Set((Mute?)null);
        await noor.Loudness.Set((QuietHours?)null);
        noor.Loudness.Forget();
        await noor.Loudness.Read();
        Assert.Equal((null, null), (noor.Loudness.Mute, noor.Loudness.Hours));
    });

    [OrgsFact]
    public void An_organization_is_made_opened_and_filled_by_link_and_invitation() => With(["c:noor", "c:rosa"], async a =>
    {
        // Somebody new, and somebody who will join.
        var (noor, rosa) = (a.Find("c:noor")!, a.Find("c:rosa")!);
        a.Use(noor);
        await Dev("/api/dev/orgs", J.Obj(("new", true)), noor.Session.Current!.Sid);
        await noor.Repo.Load();
        Assert.Equal("choose", noor.Repo.Me!.Start);
        var id = "north-" + Guid.NewGuid().ToString("N")[..6];
        var m = new MakeOrg(a);
        m.Start();
        Assert.Equal("noor", m.Handle.Value);
        m.Called("Acme");
        await Until.True(() => m.Id.Tone == Tone.Bad, "that acme is taken", 15);
        Assert.NotEmpty(m.Id.Ideas);
        m.Id.Type(id);
        m.Called("Northwind");
        await Until.True(() => m.Ok, $"that {id} is free: {m.Id.Says}", 15);
        m.Next();
        await m.Make();
        Assert.Equal((MakeOrg.At.Ready, $"c:noor.{id}"), (m.Now, m.Account));
        m.Done();

        // Silicon Accounts opens it.
        var sid = (await Dev("/api/dev/accounts", J.Obj(("accounts", J.Texts([m.Account!])))))["accounts"][0].S("sid");
        using var at = new Temp();
        var places = new Places(at["beetle"]);
        new SignIns(places, new PlainSeal()).Put(new SignIn(OrgsFact.At, sid, m.Account!), true);
        using var there = new Accounts(places, new PlainSeal(), OrgsFact.At);
        Assert.True(await there.Now.Repo.Load());
        var me = there.Now.Repo.Me!;
        Assert.Equal(("Northwind", id, "owner", false), (me.Space.Name, me.Org!.Id, me.Org.Role, me.HomeMade));
        Assert.True(me.Can is { Invite: true, Members: "all", Make: true, Configure: true, Owners: true }, me.Can.ToString());

        var i = new Inviting(there.Now);
        await i.LoadTeams();
        i.Lines[0].Is("c:rosa");
        await i.Send();
        Assert.True(i.Problem is null && i.Went == 1, i.Problem?.Saying ?? i.Lines[0].Problem);
        var link = new OrgLink(await there.Now.Api.Post("/api/org/links", new LinkChoices().Json(DateTimeOffset.UtcNow)));
        Assert.Equal("Ends in 7 days", link.About(DateTimeOffset.UtcNow));

        // The invitation is there for who was invited, with what it gives.
        a.Use(rosa);
        await a.Read();
        var invite = a.Device.Invites.Single(x => x.OrgId == id);
        var j = new JoinOrg(a, null, invite.Id);
        await j.Read();
        Assert.Equal((JoinOrg.At.Open, $"rosa.{id}"), (j.Now, j.You));
        await j.Join();
        Assert.Equal((JoinOrg.At.In, $"c:rosa.{id}"), (j.Now, j.Account));
        var again = new JoinOrg(a, OrgWords.PageIn(link.Url)!.Split('/')[^1]);
        await again.Read();
        Assert.Equal((JoinOrg.At.Member, $"c:rosa.{id}"), (again.Now, again.Account));
        await a.Read();
        Assert.Contains(a.Device.Orgs, o => o.Id == id && o.Account == $"c:rosa.{id}");
    });

    [OrgsFact]
    public void Inside_an_organization_each_sees_and_changes_what_is_theirs() => With(["c:theo.acme", "c:mila.acme", "c:dev.acme"], async a =>
    {
        var (theo, mila, dev) = (a.Find("c:theo.acme")!, a.Find("c:mila.acme")!, a.Find("c:dev.acme")!);
        Assert.Equal((false, true, false), (dev.Repo.Me!.Can.Ask, dev.Repo.Me.SeesHome && dev.Repo.Home is { Usage: true, Configure: true }, theo.Repo.Me!.SeesHome));
        Assert.Equal((true, true, false, false), (mila.Repo.Me!.Can.Make, mila.Repo.Me.SeesHome, mila.Repo.Home!.Usage, mila.Repo.Home.Configure));
        Assert.True(dev.Repo.Silicon("quill.acme")!.Can is { Manage: true, Who: true, Remove: true });
        Assert.False(theo.Repo.Silicon("quill.acme")!.Can.Manage);

        // Only Design: whoever had it by everyone loses it, and gets it back.
        using (var w = new WhoUses(dev, "quill.acme"))
        {
            await w.Read.Again();
            Assert.Equal(OrgRead.At.Here, w.Read.State);
            await w.Save(Use.Rest);
            List<(string Words, Func<Task>? Back)> said = [];
            w.Said += (words, back) => said.Add((words, back));
            var design = w.Teams.Single(t => t.Name == "Design");
            await w.Save(Use.Only(new([design.Id], [])));
            Assert.Contains("can’t use Quill any more.", said[0].Words);
            Assert.Contains(w.People, p => p.Why == "team:" + design.Id);
            Assert.Equal("Mila Novak", w.Maker?.Name);
            Assert.DoesNotContain(w.People, p => p.Name == "Theo Park");
            await theo.Repo.LoadSilicons();
            Assert.Null(theo.Repo.Silicon("quill.acme"));
            await said[0].Back!();
            Assert.Equal(Use.Rest, w.Use);
            await theo.Repo.LoadSilicons();
            Assert.NotNull(theo.Repo.Silicon("quill.acme"));
        }

        // A right is given, and taken back.
        using (var o = new OrgSettings(dev))
        {
            await o.Read.Again();
            var right = HomeRight.All.Single(r => r.Id == "home");
            var was = o.Of(right);
            await o.Give(right, new(was.Teams, [.. was.People, theo.Repo.Me!.Account!.Uuid!]));
            Assert.Contains("Theo Park", o.Of(right).Names(o.Teams, o.Members));
            await theo.Repo.Load();
            Assert.True(theo.Repo.Me!.SeesHome);
            await o.Give(right, was);
            await theo.Repo.Load();
            Assert.False(theo.Repo.Me!.SeesHome);
        }

        // Asked for by one, and answered by the other.
        (theo.Org.Wish.Name, theo.Org.Wish.About) = ("Heron " + Guid.NewGuid().ToString("N")[..4], "Answers what customers ask at night.");
        var name = theo.Org.Wish.Name;
        Assert.True(await theo.Org.Wish.Send(), theo.Org.Wish.Problem?.Saying);
        await theo.Asks.Load();
        Assert.Contains(theo.Asks.OfOrg, x => x.Wish.Name == name && x is { Mine: true, ForMe: false });
        await dev.Asks.Load();
        var ask = dev.Asks.Waiting.Single(x => x.Wish.Name == name);
        Assert.Equal(("Theo Park", false), (ask.By.Name, ask.By.IsSilicon));
        List<string> told = [];
        theo.Asks.Told += x => told.Add($"{x.Title}. {x.Says}");
        await dev.Asks.Decline(ask, "We have one.", false);
        await theo.Asks.Load();
        Assert.Equal([$"Dev Marlow declined {name}. They told you: “We have one.”"], told);

        // One that is made belongs to the organization.
        var m = new Creating(dev);
        m.Named("Wren " + Guid.NewGuid().ToString("N")[..4]);
        await Until.True(() => m.IdOk, m.Hint, 15);
        Assert.Equal($"si:{m.Handle}.acme is free.", m.Hint);
    });

    /// <summary>People, teams, links, guests, sign-ins, owners and what was done, as the server answers them. What is changed is put back.</summary>
    [OrgsFact]
    public void An_organization_is_run_by_who_owns_it() => With(["c:theo.acme", "c:dev.acme"], async a =>
    {
        var (theo, dev) = (a.Find("c:theo.acme")!, a.Find("c:dev.acme")!);
        var id = theo.Repo.Me!.Account!.Uuid!;
        using (var all = new OrgRead(dev, new Need("members", "/api/org/members")))
        {
            await all.Again();
            Assert.Equal(["Theo Park"], new MembersLook { Find = "theo" }.Of(Member.All(all["members"])).Select(m => m.Name));
        }
        using (var p = new OnePerson(dev, id))
        {
            await p.Read.Again();
            Assert.Equal((OrgRead.At.Here, true, true), (p.Read.State, p.MayRole, p.MayChange));
            Assert.NotEmpty(p.Who.SignIns!);
            Assert.DoesNotContain(p.Who.SignIns!, i => i.This);
            Assert.Equal("Theo Park is an admin now.", (await p.Role(true)).Words);
            await theo.Repo.Load();
            Assert.True(theo.Repo.Me!.Can.Settings);
            await p.Role(false);
            await theo.Repo.Load();
            Assert.False(theo.Repo.Me!.Can.Settings);
            // Atlas is only for some: he is let in, and it is taken back.
            if (p.Free.FirstOrDefault() is { } free)
            {
                Assert.Equal($"Theo Park can use {free.Name} now.", (await p.LetUse([free.Handle])).Words);
                var did = await p.TakeBack(p.Who.Silicons.Single(s => s.Handle == free.Handle));
                Assert.DoesNotContain(p.Who.Silicons, s => s.Handle == free.Handle);
                await did.Back!();
                Assert.Contains(p.Who.Silicons, s => s.Handle == free.Handle);
                await p.TakeBack(p.Who.Silicons.Single(s => s.Handle == free.Handle));
            }
        }

        // A team is made, filled, given a right, and deleted.
        var made = await OneTeam.Make(dev, "Night shift " + Guid.NewGuid().ToString("N")[..4], "Answers at night.", [id]);
        using (var t = new OneTeam(dev, made.Id))
        {
            await t.Read.Again();
            Assert.Equal(["Theo Park"], t.People.Select(x => x.Name));
            await t.LooksAfter(t.People[0], true);
            Assert.Equal([id], t.Team!.Admins);
            await t.Give(HomeRight.All.Single(r => r.Id == "home"), true);
            await theo.Repo.Load();
            Assert.Equal((true, true), (theo.Repo.Me!.SeesHome, theo.Repo.Me.Can.Invite));
            // Whoever looks after a team lets people in to it, and only there.
            using (var l = new LettingIn(theo)) { await l.Read.Again(); Assert.Equal((true, made.Name), (l.NeedsTeam, l.Teams.Single().Name)); }
            await t.Is([]);
            Assert.Empty(t.People);
            await t.Delete();
        }
        await theo.Repo.Load();
        Assert.False(theo.Repo.Me!.SeesHome);

        using (var l = new LettingIn(dev))
        {
            await l.Read.Again();
            var link = new OrgLink(await dev.Api.Post("/api/org/links", J.Obj(("ask", true), ("max", 3))));
            await l.Read.Again();
            var mine = l.Live.Single(x => x.Id == link.Id);
            Assert.Contains("Used 0 of 3", l.About(mine, DateTimeOffset.UtcNow));
            await l.Off(mine);
            Assert.Contains(l.Over, x => x.Id == link.Id);
        }

        var signed = SignedInPerson.All(await dev.Api.Get("/api/org/sign-ins"));
        var me = signed.Single(x => x.Who.Uuid == dev.Repo.Me!.Account!.Uuid);
        Assert.False(me.MayEnd(me.Items.Single(i => i.This)));
        Assert.StartsWith("http", (await dev.Api.Get("/api/org")).Said("apps_url"));
        _ = GuestOf.All(await dev.Api.Get("/api/org/guests"));

        using (var o = new Owners(dev))
        {
            await o.Read.Again();
            await o.Offer_(o.Others.Single(m => m.Uuid == id));
            Assert.Contains(o.Offers, x => x.To?.Uuid == id);
            await theo.Org.Read("/api/org/owners");
            Assert.True(SettingsAt.Has("org-owners", theo.Repo.Me));
            using var his = new Owners(theo);
            await his.Read.Again();
            await his.Decline(his.Offers.Single(x => x.Mine));
            await o.Read.Again();
            Assert.DoesNotContain(o.Offers, x => x.To?.Uuid == id);
        }

        using (var w = new Activity(dev))
        {
            await w.Read.Again();
            Assert.Equal(OrgRead.At.Here, w.Read.State);
            Assert.Contains(w.Log, e => e.Text.Contains("Night shift", StringComparison.Ordinal));
            for (var n = 0; n < 20 && w.HasMore; n++) await w.ShowMore();
            Assert.Equal(w.Log.Count, w.Log.Select(e => e.Id).Distinct().Count());
        }
        using (var own = new Activity(theo, own: true)) { await own.Read.Again(); Assert.Equal(OrgRead.At.Here, own.Read.State); }
        await Assert.ThrowsAsync<ApiError>(() => a.LeaveOrg(theo, "somebody-else"));
        Assert.Equal(2, a.All.Count);
    });

    /// <summary>The organization takes an app away that Beetle needs, and allows it again. Nobody signs in once more.</summary>
    [OrgsFact]
    public void A_blocked_account_waits_and_comes_back() => With(["c:theo", "c:theo.acme"], async a =>
    {
        var (own, work) = (a.Find("c:theo")!, a.Find("c:theo.acme")!);
        a.Begin();
        await Until.True(() => work.Repo.Connected, "its feed", 15);
        var sid = work.Session.Current!.Sid;
        await Dev("/api/dev/orgs", J.Obj(("blocked", "dm")), sid);
        await Until.True(() => work.Repo.Blocked is not null, "that it is blocked", 15);
        Assert.Equal(2, a.All.Count);
        await Until.True(() => own.Repo.Connected && !work.Repo.Connected, "the other one's feed", 15);
        await Until.True(() => work.Repo.Blocked is { Length: > 0 }, "which app it is", 15);
        Assert.Equal("blocked", new DeviceList(await own.Api.Get("/api/device/accounts")).Accounts.Single(x => x.Id == "c:theo.acme").State);
        await Dev("/api/dev/orgs", J.Obj(("blocked", false)), sid);
        for (var n = 0; n < 8 && work.Repo.Blocked is not null; n++) { await Task.Delay(1000); await work.Repo.Load(); }
        await Until.True(() => work.Repo.Blocked is null && work.Repo.Connected, "that it is back", 20);
        Assert.NotEmpty(work.Repo.Items);
        Assert.Equal(sid, work.Session.Current!.Sid);
    });
}
