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
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage q, CancellationToken ct)
        {
            var (m, path) = (q.Method.Method, q.RequestUri!.AbsolutePath);
            if (Older) return new(HttpStatusCode.NotFound) { Content = new StringContent("""{"error":{"code":"not_found","message":"There is nothing here."}}""") };
            if (m == "PUT" && path == "/api/phone/access/silicons/scout")
                foreach (var (k, v) in (J.Parse(await q.Content!.ReadAsByteArrayAsync(ct)) ?? J.Null).Fields) if (v.Text is "yes" or "ask") Access[k] = v.Text;
            var seen = J.Obj(("devices", J.Arr([J.Obj(("id", "ref1"), ("name", "This PC"), ("computer", true), ("this", true)), J.Obj(("id", "ref2"), ("name", "Ana’s iPhone"), ("platform", "ios"))])),
                ("silicons", J.Arr([J.Obj(("id", "si:scout"), ("handle", "scout"), ("name", "Scout"), ("uuid", "u-1"), ("access", J.Obj(Access.Select(x => KeyValuePair.Create(x.Key, (J)x.Value!)))))])),
                ("requests", J.Arr([J.Obj(("id", "q1"), ("silicon", Scout.Json), ("caps", J.Texts([Parts.Screen])), ("why", "To see what the installer says."))])));
            return new(HttpStatusCode.OK) { Content = new StringContent(seen.ToString()) };
        }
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
    private static List<string> Words(Window w) => Make.Under(w).OfType<TextBlock>().Where(t => t.IsVisible).Select(Make.WordsOf).ToList();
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
    public void With_a_beetle_that_knows_no_computers_nothing_is_offered_that_would_not_be_kept() => With(async (house, pc, w) =>
    {
        house.Older = true;
        w.Content = new PcPage(null);
        await Until(() => Words(w).Contains("Your Beetle can’t send work to a PC yet."), "that it can't");
        Assert.DoesNotContain("Your silicons", Words(w));
    });
}
