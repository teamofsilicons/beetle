using System.Net;
using System.Net.Http;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using Beetle.App.Ui;
using Beetle.App.Views;
using Switch = Beetle.App.Ui.Switch;

namespace Beetle.App.Tests;

/// <summary>What a silicon may do on this PC, on the page where it is chosen, with a stand-in for Beetle's server.</summary>
public class PageTests
{
    private static readonly Who Scout = new("si:scout", "Scout", Uuid: "u-1");

    private sealed class House : HttpMessageHandler
    {
        public readonly Dictionary<string, string> Access = [];
        /// <summary>Whether it knows what a computer is.</summary>
        public bool Older;
        /// <summary>How often the Home's lists were asked for.</summary>
        public int Lists;
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage q, CancellationToken ct)
        {
            var (m, path) = (q.Method.Method, q.RequestUri!.AbsolutePath);
            if (Older) return new(HttpStatusCode.NotFound) { Content = new StringContent("""{"error":{"code":"not_found","message":"There is nothing here."}}""") };
            if (path == "/api/home") return Said("""{"ready":true,"providers":[{"id":"claude","plugin":"claude-code","name":"Claude","ready":true,"accounts":[{"id":"a1","name":"Claude Max #1","connected":true}]}]}""");
            if (path == "/api/home/routing") { Lists++; return Said("""{"models":[{"address":"claude/opus/latest","label":"Claude Opus","name":"opus"}],"categories":[{"id":"fast","label":"Fast","models":["claude/opus/latest"],"revision":"r1"},{"id":"code","label":"Good at code","models":[],"revision":"r2"},{"id":"research","label":"Research","models":["gpt/sol/latest","claude/opus/latest"],"revision":"r3"}]}"""); }
            if (m == "PUT" && path == "/api/phone/access/silicons/scout")
                foreach (var (k, v) in (J.Parse(await q.Content!.ReadAsByteArrayAsync(ct)) ?? J.Null).Fields) if (v.Text is "yes" or "ask") Access[k] = v.Text;
            var seen = J.Obj(("devices", J.Arr([J.Obj(("id", "ref1"), ("name", "This PC"), ("computer", true), ("this", true)), J.Obj(("id", "ref2"), ("name", "Ana’s iPhone"), ("platform", "ios"))])),
                ("silicons", J.Arr([J.Obj(("id", "si:scout"), ("handle", "scout"), ("name", "Scout"), ("uuid", "u-1"), ("access", J.Obj(Access.Select(x => KeyValuePair.Create(x.Key, (J)x.Value!)))))])),
                ("requests", J.Arr([J.Obj(("id", "q1"), ("silicon", Scout.Json), ("caps", J.Texts([Parts.Screen])), ("why", "To see what the installer says."))])));
            return Said(seen.ToString());
        }
        private static HttpResponseMessage Said(string words) => new(HttpStatusCode.OK) { Content = new StringContent(words) };
    }

    private static void With(Func<House, PcLink, Window, Task> what) => Assert.True(Pc.One.On.InvokeAsync(async () =>
    {
        var house = new House();
        using var hub = new Hub(new Places(Pc.One.Folder("page-" + Guid.NewGuid().ToString("N")[..6])), new DpapiSeal(), "http://127.0.0.1:9", "test", house);
        hub.Session.Save(new SignIn("http://127.0.0.1:9", "sid-1", "c:ana"));
        var was = (Here.Hub, Here.Pc);
        (Here.Hub, Here.Pc) = (hub, new PcLink(hub, new PcFacts(), new WindowsPc(), new Folders(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), [hub.Places.Root]), () => false, "1.0", 1));
        var w = new Window { Width = 860, Height = 1100, Title = "beetle-test", Background = Skin.Canvas, FontFamily = Skin.Font, FontSize = 15 };
        try { w.Show(); await what(house, Here.Pc, w); }
        finally { (w.Content as IDisposable)?.Dispose(); w.Close(); Here.Pc.May.Dispose(); (Here.Hub, Here.Pc) = was; }
    }).Task.Unwrap().Wait(TimeSpan.FromSeconds(60)), "It did not end.");

    private static T? Find<T>(Window w, string id) where T : FrameworkElement => Make.Under(w).OfType<T>().FirstOrDefault(e => AutomationProperties.GetAutomationId(e) == id && e.IsVisible);
    private static List<string> Words(Window w) { w.UpdateLayout(); return Make.Under(w).OfType<TextBlock>().Where(t => t.IsVisible).Select(Make.WordsOf).ToList(); }
    private static async Task Until(Func<bool> so, string what)
    {
        for (var i = 0; i < 200; i++) { if (so()) return; await Task.Delay(50); }
        Assert.Fail("It never came: " + what);
    }

    [Fact]
    public void What_a_silicon_may_do_here_is_off_until_it_is_chosen_and_the_page_says_how_far_it_goes() => With(async (house, pc, w) =>
    {
        w.Content = new PcPage("si:scout");
        await Until(() => Find<Switch>(w, "part:terminal") is not null, "Scout on the page");
        foreach (var p in new[] { Parts.Files, Parts.Terminal, Parts.Control, Parts.Screen }) Assert.False(Find<Switch>(w, "part:" + p)!.IsChecked);
        Assert.Contains("Nothing on this PC", Words(w));

        var room = Pc.One.Folder("For Scout");
        await pc.Allow(Scout, Parts.Terminal, new Grant(Level.Folders, [room]));
        await pc.Allow(Scout, Parts.Files, new Grant(Level.Ask, []));
        await Until(() => Find<TextBlock>(w, "folders:terminal") is not null, "how far the terminal goes");
        Assert.Equal(("yes", "yes"), (house.Access[Parts.Terminal], house.Access[Parts.Files]));
        Assert.True(Find<Switch>(w, "part:terminal")!.IsChecked);
        Assert.True(Find<Switch>(w, "part:files")!.IsChecked);
        Assert.False(Find<Switch>(w, "part:screen")!.IsChecked);
        Assert.Equal(Parts.InFolders(Parts.Terminal), Find<TextBlock>(w, "folders:terminal")!.Text);
        Assert.Contains(Words(w), t => t.EndsWith("For Scout", StringComparison.Ordinal));
        Assert.Contains("Asks you each time", Words(w));
        Assert.Contains("Scout would like to use this PC", Words(w));
        Proof.Keep(w, "pc-silicon");

        // Taken back somewhere else, it is off here too.
        house.Access[Parts.Terminal] = "ask";
        await pc.Reread();
        await Until(() => Find<Switch>(w, "part:terminal")?.IsChecked == false, "that the terminal is off again");
        Assert.True(Find<Switch>(w, "part:files")!.IsChecked);
    });

    [Fact]
    public void Which_model_does_what_is_read_once_and_stays_open_while_the_page_is_drawn_again() => With(async (house, _, w) =>
    {
        void Click(string name) => Make.Under(w).OfType<Press>().Single(p => p.IsVisible && AutomationProperties.GetName(p) == name).RaiseEvent(new(System.Windows.Controls.Primitives.ButtonBase.ClickEvent));
        w.Content = new HomePage();
        await Until(() => Words(w).Contains("Claude Max #1"), "the account");
        Click("Advanced: which model does what");
        await Until(() => Find<Press>(w, "kind:fast") is not null, "the kinds of work");
        await Task.Delay(700);
        Assert.Equal(1, house.Lists);
        Assert.Contains("Picked by your Home", Words(w));
        Assert.Contains("GPT Sol, then 1 more", Words(w));
        Find<Press>(w, "kind:fast")!.RaiseEvent(new(System.Windows.Controls.Primitives.ButtonBase.ClickEvent));
        await Until(() => Words(w).Contains("Add a model"), "what is in one of them");

        Click("Look again");
        await Until(() => house.Lists > 1, "that it was read again");
        await Task.Delay(700);
        Assert.InRange(house.Lists, 2, 3);
        Assert.Contains("Add a model", Words(w));
        Proof.Keep(w, "home-kinds");
    });

    [Fact]
    public void With_a_beetle_that_knows_no_computers_nothing_is_offered_that_would_not_be_kept() => With(async (house, pc, w) =>
    {
        house.Older = true;
        w.Content = new PcPage(null);
        await Until(() => Words(w).Contains("Your Beetle can’t send work to a PC yet."), "that it can't");
        Assert.DoesNotContain("Your silicons", Words(w));
    });
}
