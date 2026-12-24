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
    private sealed class Facts : IPcFacts
    {
        public string Name => "TEST-PC";
        public string? Model => null;
        public string Os => "Windows 11";
        public J Can => J.Obj(Parts.Here.Append(Parts.Apps).Append("notify").Select(p => (p, (J?)true)).ToArray());
        public J Signals(bool apps) => J.Obj(("tz", "Asia/Kolkata"), ("battery", 0.8), ("charging", true));
        public Task<bool> Settle(string part) => Task.FromResult(true);
    }

    private static async Task<Hub> SignIn(Temp t)
    {
        var hub = new Hub(new Places(t["beetle"]), new PlainSeal(), LiveFact.At!, "test");
        var flow = new SignInFlow();
        using var web = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false });
        var r = await web.GetAsync(flow.Address(LiveFact.At!));
        var (code, problem) = SignInFlow.Read(r.Headers.Location?.OriginalString);
        Assert.True(code is not null, problem ?? "No code came back.");
        await hub.Repo.Redeem(LiveFact.At!, code, flow.Verifier);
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
            var link = new PcLink(hub, new Facts(), pc, new Folders(home, [hub.Places.Root]), () => false, "1.0", 1);
            link.Start();
            await Until.True(() => link.Connected && link.Target.Length > 0, "This PC never got its line.");
            await link.Reread();
            var who = new Who("si:" + h, "Scout");
            await Until.True(() => link.Silicons.Any(s => s.S("id") == who.Id), "The silicon is not in this PC's list.");

            using var it = new HttpClient { BaseAddress = new Uri(LiveFact.At!) };
            var token = J.Parse(File.ReadAllText(Path.Combine(Environment.GetEnvironmentVariable("BEETLE_LIVE_DATA")!, "records", "silicons", h, "interface.json")))!.S("token");
            it.DefaultRequestHeaders.Add("Authorization", "Bearer " + token);
            async Task<(int Status, J Body)> Ask(string method, string path, J? body = null)
            {
                using var m = new HttpRequestMessage(new HttpMethod(method), "/api/interface/v1/computer" + path);
                // By name: an earlier run that broke off may have left its PC on this account.
                if (body is not null) m.Content = new StringContent(body.With("device", link.Target).ToString(), Encoding.UTF8, "application/json");
                using var r = await it.SendAsync(m);
                return ((int)r.StatusCode, J.Parse(await r.Content.ReadAsByteArrayAsync()) ?? J.Null);
            }
            J Run(string command, string? cwd = null) => J.Obj(("kind", "run"), ("why", "To test"), ("args", J.Obj(("command", command), ("cwd", cwd))));

            // Nothing is allowed until it is allowed here.
            var no = await Ask("POST", "/jobs", Run("echo hi"));
            Assert.Equal(403, no.Status);
            Assert.Empty(pc.Started);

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
            var out_ = await Ask("POST", "/jobs", J.Obj(("kind", "file.pull"), ("args", J.Obj(("path", Path.Combine(home, "b.txt"))))));
            Assert.True(out_.Status >= 400 || out_.Body.S("state") is "refused" or "failed", out_.Body.ToString());

            // Taken back in the middle of something: it ends, and the next one is refused.
            slow = Ask("POST", "/jobs", Run("sleep 60"));
            await Until.True(() => link.Runner.Running.Count == 1, "It never ran.");
            await link.Take(who, Parts.Terminal);
            await Until.True(() => link.Runner.Running.Count == 0, "It went on.");
            await slow;
            Assert.Equal(403, (await Ask("POST", "/jobs", Run("echo hi"))).Status);

            Assert.Contains(link.Log.Read(), l => l.S("what").Contains("echo héllo"));
            await link.SignOut();
        }, 120);
    }

    // The branch this app was made on has no computers in its server yet.
    private static async Task<bool> Has(Hub hub) { try { await hub.Api.Get("/api/computers"); return true; } catch (ApiError e) when (e.Status == 404) { return false; } }
}
