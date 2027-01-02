using System.Text;
using Beetle.Core;
using Beetle.Core.Computer;

namespace Beetle.Core.Tests;

/// <summary>
/// The app's own code against a real Beetle: a dev server on this machine, started with stand-in models.
/// BEETLE_LIVE is its address and BEETLE_LIVE_DATA its data folder (a silicon's own token is read there,
/// to ask for jobs as the silicon would). Without them there is nothing to test against.
/// </summary>
public sealed class LiveFact : FactAttribute
{
    public static readonly string? At = Environment.GetEnvironmentVariable("BEETLE_LIVE");
    public LiveFact() { if (string.IsNullOrEmpty(At) || !new Uri(At).IsLoopback) Skip = "Needs a dev server: BEETLE_LIVE and BEETLE_LIVE_DATA."; }
}

public class LiveTests
{
    private static async Task<Hub> SignIn(Temp t)
    {
        var all = new Accounts(new Places(t["beetle"]), new PlainSeal(), LiveFact.At!, "test");
        var flow = new SignInFlow();
        using var web = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false });
        var r = await web.GetAsync(flow.Address(LiveFact.At!));
        var (code, problem) = SignInFlow.Read(r.Headers.Location?.OriginalString);
        Assert.True(code is not null, problem ?? "No code came back.");
        var hub = (await all.Redeem(LiveFact.At!, code, flow.Verifier)).Hub;
        Assert.True(await hub.Repo.Load());
        return hub;
    }

    /// <summary>A silicon that runs, thinking with a stand-in account.</summary>
    private static async Task<string> Silicon(Hub hub, string handle)
    {
        await hub.Api.Post("/api/home/connect", J.Obj(("plugin", "claude-code")));
        var home = await hub.Api.Get("/api/home");
        await hub.Api.Post($"/api/dev/home/accounts/{home["providers"].Items.SelectMany(p => p["accounts"].Items).First().S("id").Enc()}", J.Obj(("connected", true)));
        await hub.Api.Post("/api/silicons", J.Obj(("handle", handle), ("displayName", "Scout"), ("timezone", "Asia/Kolkata"), ("description", "Keeps an eye on things")));
        await hub.Repo.Load();
        Assert.NotNull(hub.Repo.Item("s:" + handle));
        return handle;
    }

    /// <summary>What the silicon itself asks Beetle with.</summary>
    private static HttpClient As(string h)
    {
        var it = new HttpClient { BaseAddress = new Uri(LiveFact.At!) };
        var token = J.Parse(File.ReadAllText(Path.Combine(Environment.GetEnvironmentVariable("BEETLE_LIVE_DATA")!, "records", "silicons", h, "interface.json")))!.S("token");
        it.DefaultRequestHeaders.Add("Authorization", "Bearer " + token);
        return it;
    }

    private static string Fresh() => "t" + Guid.NewGuid().ToString("N")[..10];

    [LiveFact]
    public void Signing_in_making_a_silicon_and_talking_to_it()
    {
        using var t = new Temp();
        Pump.Run(async () =>
        {
            using var hub = await SignIn(t);
            hub.Repo.StartFeed();
            var h = await Silicon(hub, Fresh());
            await hub.Api.Request("POST", $"/api/silicons/{h}/deploy", J.Obj(), default, 60);
            await Until.True(() => hub.Repo.Item("s:" + h)?.State == "running", "The list never said that it runs.", 40);
            var c = hub.Chats.Of("s:" + h);
            c.Start();
            await Until.True(() => !c.Loading);
            Assert.Null(c.Problem);
            c.Typed("Hello Scout", 11);
            // A dev server has no Silicon DM to keep drafts in: the words stay here then, and it says so.
            await Until.True(() => hub.Drafts.State(c.Key) is { Change: null, Version.Length: > 0 } || c.DraftIssue is not null, "Nothing was said about the draft.");
            Assert.Equal("Hello Scout", hub.Drafts.State(c.Key).Draft?.Text);
            c.Send();
            await Until.True(() => c.Entries.Any(e => e.Mine && e.Text == "Hello Scout") && c.Out.Count == 0, "The message never arrived.");
            await Until.True(() => c.Entries.Any(e => e.Role == "silicon" && e.Text.Length > 0), "No answer came.", 40);
            Assert.Null(c.Live);
            // Read again from nothing, as another device would.
            var again = new History(await hub.Api.Get($"/api/silicons/{h}/chat"));
            Assert.Equal(c.Entries.Select(e => e.Id), again.Entries.Select(e => e.Id));
            c.Stop();
            await hub.Repo.SignOut();
            Assert.False(hub.Repo.SignedIn);
        }, 120);
    }

    [LiveFact]
    public void A_ticket_leads_to_the_viewer_once_and_a_file_of_a_chat_opens_there()
    {
        using var t = new Temp();
        Pump.Run(async () =>
        {
            using var hub = await SignIn(t);
            var h = await Silicon(hub, Fresh());
            using var web = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false });
            async Task<string> Lands(string address)
            {
                using var r = await web.GetAsync(address.Split('#')[0]);
                Assert.Equal(302, (int)r.StatusCode);
                return new Uri(new Uri(LiveFact.At!), r.Headers.Location!.OriginalString).AbsoluteUri;
            }
            var sent = (await hub.Api.Upload($"/api/silicons/{h}/chat/upload?account={hub.Session.Current!.AccountId.Enc()}", "text/markdown", "Launch plan.md", new MemoryStream(Encoding.UTF8.GetBytes("# Launch plan"))))["attachment"];
            var what = Assert.IsType<Leads.Window>(hub.Openings.Of(new Attachment(sent))).What;
            var visit = new OpenVisit(hub.Api, what);
            var first = await visit.Address();
            Assert.Equal(LiveFact.At + "/open/", await Lands(first));
            // The same one again: spent, and the app takes another.
            var again = await Lands(first);
            Assert.True(visit.Again(again), again);
            Assert.False(visit.Again(await Lands(await visit.Address())));
            using var page = await web.GetAsync(LiveFact.At + "/open/");
            Assert.True(page.IsSuccessStatusCode);
            // And its bytes come to the app by the same address, with its name.
            var file = await OpenFile.Fetch(hub.Api, LiveFact.At + new Attachment(sent).Url, "", null, t["out"], n => n);
            Assert.Equal(("Launch plan.md", "# Launch plan"), (Path.GetFileName(file), File.ReadAllText(file)));
        });
    }

    [LiveFact]
    public void What_a_silicon_adds_to_its_chat_is_seen_changes_and_hears_a_tap()
    {
        using var t = new Temp();
        Pump.Run(async () =>
        {
            using var hub = await SignIn(t);
            var h = await Silicon(hub, Fresh());
            using var it = As(h);
            // The branch this app was made on has none of this in its server yet.
            if (!(await it.GetAsync("/api/interface/v1/docs?topic=standard")).IsSuccessStatusCode) return;
            async Task Put(string path, J body)
            {
                using var r = await it.PutAsync("/api/interface/v1" + path, new StringContent(body.ToString(), Encoding.UTF8, "application/json"));
                Assert.True(r.IsSuccessStatusCode, await r.Content.ReadAsStringAsync());
            }
            async Task Heard(string words)
            {
                for (var n = 0; ; n++)
                {
                    var log = await hub.Api.Get($"/api/silicons/{h}/logs?limit=500");
                    if (log["items"].Items.Any(l => l.S("line").Contains(words))) return;
                    Assert.True(n < 150, "It never heard: " + words);
                    await Task.Delay(200);
                }
            }
            var c = hub.Chats.Of("s:" + h);
            var i = c.Interface;
            var said = new List<string>();
            i.Said += said.Add;
            c.Start();
            await Until.True(() => !c.Loading);

            // Each of the three from the page, shown whole as soon as it is made.
            var all = InterfaceTests.Examples();
            foreach (var x in all.Append(all[0]))
            {
                await Put("/standard", J.Obj(("standard", x)));
                await Until.True(() => i.Now.Panels.Select(p => p.Title).SequenceEqual(x["panels"].Items.Select(p => p.S("title"))), "It is not shown.");
                Assert.Equal(x["actions"].Items.Select(a => a.S("id")), i.Now.Actions.Select(a => a.Id));
                Assert.Equal(Standard.Read(x).Panels.SelectMany(p => p.Layout.Walk()).Select(n => (n.Type, n.Id)), i.Now.Panels.SelectMany(p => p.Layout.Walk()).Select(n => (n.Type, n.Id)));
            }

            // A value, and the panel itself, while they are open.
            var gate = i.Now.Panel("trip")!.Layout.Walk().First(n => n.Key == "gate");
            Assert.Equal("Gate not announced yet", i.Text(gate));
            await Put("/storage/gate", J.Obj(("value", "Gate 12")));
            await Until.True(() => i.Text(gate) == "Gate 12", "The value never came.");
            await Put("/panels/trip", J.Obj(("item", all[0]["panels"][0].With("title", "Goa, again"))));
            await Until.True(() => i.Now.Panel("trip")?.Title == "Goa, again", "The change never came.");
            Assert.Equal("Gate 12", i.Text(gate));

            // Heard by nobody while it is not up, and it says so; kept for it while it starts.
            await i.Tap(i.Now.Panel("trip")!, "leaving");
            Assert.Contains("not running", Assert.Single(said));
            said.Clear();
            await hub.Api.Request("POST", $"/api/silicons/{h}/deploy", J.Obj(), default, 60);
            await i.Tap(i.Now.Panel("trip")!, "leaving");
            Assert.All(said, s => Assert.Equal("Scout is starting. It will hear this.", s));
            await Heard("tapped “Leaving now” in “Goa, again”");

            // One about a message: it hears which words are meant.
            await Until.True(() => hub.Repo.Item("s:" + h) is not null);
            c.Typed("The hotel is booked", 19);
            c.Send();
            await Until.True(() => c.Entries.Any(e => e.Mine && e.Text == "The hotel is booked") && c.Out.Count == 0, "The message never arrived.");
            var hotel = c.Entries.Last(e => e.Mine);
            await i.Tap(i.Now.Actions.Single(a => a.Id == "save"), hotel);
            // The stand-in answers with what it was told.
            await Until.True(() => c.Entries.Any(e => e.Role == "silicon" && e.Text.Contains($"tapped “Save to trip” on the message {hotel.Id}, “The hotel is booked”")), "It never heard which message.", 40);

            // A shared list, as it is then for everyone.
            await Put("/standard", J.Obj(("standard", all[1])));
            await Until.True(() => i.Now.Panel("todos") is not null);
            var week = i.Now.Panel("todos")!.Layout.Walk().First(n => n.Id == "week");
            await i.Add(i.Now.Panel("todos")!, week, "Book the hall");
            await i.Check(i.Now.Panel("todos")!, week, i.Rows(week).Single(), true);
            var there = (await hub.Api.Get($"/api/silicons/{h}/custom?on=desktop"))["storage"]["todos"].Items.Single();
            Assert.Equal(("Book the hall", true, hub.Repo.MyId), (there.S("text"), there.B("checked"), there.S("by")));
            Assert.Equal((there.S("id"), true), (i.Rows(week).Single().Id, i.Rows(week).Single().Checked));

            await Put("/standard", J.Obj(("standard", J.Obj())));
            await Until.True(() => i.Now.IsEmpty, "It never went away.");
            c.Stop();
        }, 120);
    }

    [LiveFact]
    public void A_silicon_uses_this_PC_as_far_as_it_is_allowed()
    {
        using var t = new Temp();
        Pump.Run(async () =>
        {
            using var hub = await SignIn(t);
            if (!await Has(hub)) return;
            var h = await Silicon(hub, Fresh());
            var home = Directory.CreateDirectory(t["home"]).FullName;
            if (OperatingSystem.IsMacOS() && home.StartsWith("/var/", StringComparison.Ordinal)) home = "/private" + home;
            var pc = new TestPc();
            var link = new PcLink(hub, new TestFacts(), pc, new Folders(home, [hub.Places.Root]), () => false, "1.0", 1);
            link.Start();
            await Until.True(() => link.Connected && link.Target.Length > 0, "This PC never got its line.");
            await link.Reread();
            var who = new Who("si:" + h, "Scout");
            await Until.True(() => link.Silicons.Any(s => s.S("id") == who.Id), "The silicon is not in this PC's list.");

            using var it = As(h);
            async Task<(int Status, J Body)> Ask(string method, string path, J? body = null)
            {
                using var m = new HttpRequestMessage(new HttpMethod(method), "/api/interface/v1/computer" + path);
                // By name: an earlier run that broke off may have left its PC on this account.
                if (body is not null) m.Content = new StringContent(body.With("device", link.Target).ToString(), Encoding.UTF8, "application/json");
                using var r = await it.SendAsync(m);
                return ((int)r.StatusCode, J.Parse(await r.Content.ReadAsByteArrayAsync()) ?? J.Null);
            }
            J Run(string command, string? cwd = null) => J.Obj(("kind", "run"), ("why", "To test"), ("args", J.Obj(("command", command), ("cwd", cwd))));

            // Nothing runs until it is allowed here. A Beetle that knows the choices has this PC ask, one from before refuses by itself.
            async Task Closed()
            {
                var ran = pc.Started.Count;
                var first = Ask("POST", "/jobs", Run("echo hi"));
                await Until.True(() => first.IsCompleted || link.Runner.Waiting.Count == 1, "It was neither refused nor asked about.");
                if (link.Runner.Waiting.Count == 1) { link.Runner.Answer(link.Runner.Waiting[0], false); Assert.Equal("refused", (await first).Body.S("state")); }
                else Assert.Equal(403, (await first).Status);
                Assert.Equal(ran, pc.Started.Count);
            }
            await Closed();

            // Always: it runs, and all it said is there.
            await link.Allow(who, Parts.Terminal, new Grant(Level.Always, []));
            var hi = await Ask("POST", "/jobs", Run("echo héllo; exit 3"));
            Assert.True(hi.Status == 200, hi.Body.ToString());
            Assert.True(hi.Body["result"].S("output").Trim() == "héllo", $"{hi.Body} / here: {link.Runner.Items.FirstOrDefault()?.Output.All()}");
            Assert.Equal(3, hi.Body["result"].I("exit"));

            // Ask: nothing runs before a yes, and never after a no.
            await link.Allow(who, Parts.Terminal, new Grant(Level.Ask, []));
            var started = pc.Started.Count;
            var asked = Ask("POST", "/jobs", Run("echo asked"));
            await Until.True(() => link.Runner.Waiting.Count == 1, "It never asked.");
            Assert.Equal(started, pc.Started.Count);
            link.Runner.Answer(link.Runner.Waiting[0], true);
            Assert.Equal("asked", (await asked).Body["result"].S("output").Trim());
            var refused = Ask("POST", "/jobs", Run("echo never"));
            await Until.True(() => link.Runner.Waiting.Count == 1, "It never asked again.");
            link.Runner.Answer(link.Runner.Waiting[0], false);
            Assert.Equal("refused", (await refused).Body.S("state"));
            Assert.Equal(started + 1, pc.Started.Count);

            // A terminal: opened, typed into, read and closed.
            await link.Allow(who, Parts.Terminal, new Grant(Level.Always, []));
            var term = await Ask("POST", "/terminals", J.Obj(("name", "build"), ("why", "To test")));
            Assert.True(term.Status == 200, term.Body.ToString());
            var id = term.Body.S("id");
            var typed = await Ask("POST", $"/terminals/{id}/input", J.Obj(("text", "echo from the terminal"), ("keys", J.Texts(["enter"]))));
            Assert.True(typed.Status == 200, typed.Body.ToString());
            await Until.True(() => link.Runner.Find(id)?.Output.All().Contains("from the terminal") == true, "Nothing was printed.");
            for (var i = 0; ; i++) { var r = await Ask("GET", $"/terminals/{id}?since=0"); if (r.Body.ToString().Contains("from the terminal")) break; Assert.True(i < 40, r.Body.ToString()); await Task.Delay(100); }
            await Ask("DELETE", $"/terminals/{id}");
            await Until.True(() => link.Runner.Find(id)!.Over, "It was not closed.");

            // A long one, stopped here.
            var slow = Ask("POST", "/jobs", Run("sleep 60"));
            await Until.True(() => link.Runner.Running.Count == 1, "It never ran.");
            link.Runner.StopAll();
            Assert.Equal("stopped", (await slow).Body.S("state"));

            // Files, only in the folder that was picked.
            var picked = Directory.CreateDirectory(Path.Combine(home, "picked")).FullName;
            File.WriteAllText(Path.Combine(picked, "a.txt"), "inside");
            File.WriteAllText(Path.Combine(home, "b.txt"), "outside");
            await link.Allow(who, Parts.Files, new Grant(Level.Folders, [picked]));
            var list = await Ask("POST", "/jobs", J.Obj(("kind", "file.list"), ("args", J.Obj(("path", picked)))));
            Assert.Contains("a.txt", list.Body["result"]["data"].ToString());
            var pull = await Ask("POST", "/jobs", J.Obj(("kind", "file.pull"), ("args", J.Obj(("path", Path.Combine(picked, "a.txt"))))));
            var file = pull.Body["result"]["file"].S("id");
            Assert.True(file.Length > 0, pull.Body.ToString());
            Assert.Equal("inside", await it.GetStringAsync("/api/interface/v1/computer/files/" + file));
            // Anywhere else it asks first, and a no means that nothing of it leaves this PC.
            var elsewhere = Ask("POST", "/jobs", J.Obj(("kind", "file.pull"), ("args", J.Obj(("path", Path.Combine(home, "b.txt"))))));
            await Until.True(() => link.Runner.Waiting.Count == 1, "A file outside the folder was not asked about.");
            link.Runner.Answer(link.Runner.Waiting[0], false);
            var kept = (await elsewhere).Body;
            Assert.Equal("refused", kept.S("state"));
            Assert.True(kept["result"]["file"].IsNull, kept.ToString());

            // Taken back in the middle of something: it ends, and the next one is refused.
            slow = Ask("POST", "/jobs", Run("sleep 60"));
            await Until.True(() => link.Runner.Running.Count == 1, "It never ran.");
            await link.Take(who, Parts.Terminal);
            await Until.True(() => link.Runner.Running.Count == 0, "It went on.");
            await slow;
            await Closed();

            // Denied: refused at once, and nobody is asked.
            await link.Deny(who, Parts.Terminal);
            var no = await Ask("POST", "/jobs", Run("echo hi"));
            Assert.True(no.Status == 403 || no.Body.S("state") == "refused", no.Body.ToString());
            Assert.Empty(link.Runner.Waiting);

            // The first question brings up the choice, where Beetle knows of it, and each answer lets that one go ahead.
            if (link.Silicons.First(s => s.S("handle") == h)["choices"].IsObject)
                foreach (var choice in new[] { Choices.Ask, Choices.Always })
                {
                    await link.Take(who, Parts.Terminal);
                    var one = Ask("POST", "/jobs", Run("echo chosen"));
                    await Until.True(() => link.Runner.Waiting.Count == 1, "The first thing was not asked about.");
                    await link.Answer(link.Runner.Waiting[0], choice);
                    Assert.Equal("chosen", (await one).Body["result"].S("output").Trim());
                    await link.Reread();
                    Assert.Equal((choice, choice), (link.ChoiceOf(who, Parts.Terminal), link.Silicons.First(s => s.S("handle") == h)["choices"].S(Parts.Terminal)));
                }

            Assert.Contains(link.Log.Read(), l => l.S("about").Contains("echo héllo"));
            await link.SignOut();
        }, 120);
    }

    [LiveFact]
    public void Of_two_computers_the_one_used_last_speaks_and_the_other_is_quiet()
    {
        using var t = new Temp();
        using var u = new Temp();
        Pump.Run(async () =>
        {
            using var here = await SignIn(t);
            using var there = await SignIn(u);
            if (!await Has(here)) return;
            var (desk, other) = (new AttentionTests.TestDesk(), new AttentionTests.TestDesk { Idle = 300 });
            (here.Desk, there.Desk) = (desk, other);
            here.Repo.StartFeed();
            there.Repo.StartFeed();
            await Until.True(() => here.Attention.Knows && there.Attention.Knows, "Beetle never said how loud to be.", 20);
            async Task Say(string one, string two, string when)
            {
                here.Attention.Look();
                there.Attention.Look();
                await Until.True(() => (here.Attention.How, there.Attention.How) == (one, two), $"Not so {when}.", 20);
            }
            await Say("aloud", "quiet", "while this one is used");
            desk.Away = true;                      // locked
            await Say("quiet", "aloud", "once this one is locked");
            (desk.Away, desk.Idle) = (false, 0);
            await Say("aloud", "quiet", "back here");
            desk.Speaks = false;                   // a game over the whole screen
            await Say("quiet", "aloud", "while nothing can come up here");
            (desk.Speaks, other.Idle) = (true, 0);
            (desk.Idle, desk.Away) = (900, false);
            await Say("quiet", "aloud", "once they sit there");
            await there.Attention.Leave();
            desk.Idle = 0;
            await Say("aloud", "quiet", "after Beetle was closed there");

            // The switch for the phone, as Settings turns it.
            Assert.Equal("always", (await here.Api.Put("/api/phone/attention", J.Obj(("phone", "always"))))["attention"].S("phone"));
            Assert.Equal("always", (await there.Api.Get("/api/phone"))["attention"].S("phone"));
            Assert.Equal("waits", (await here.Api.Put("/api/phone/attention", J.Obj(("phone", "waits"))))["attention"].S("phone"));
        }, 120);
    }

    // The branch this app was made on has no computers in its server yet.
    private static async Task<bool> Has(Hub hub) { try { await hub.Api.Get("/api/computers"); return true; } catch (ApiError e) when (e.Status == 404) { return false; } }
}
