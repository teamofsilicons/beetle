using System.Net;
using System.Net.Http;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Media;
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
        /// <summary>What the phone does while they are at a computer.</summary>
        public string Phone = "waits";
        /// <summary>Whether they have a phone with Beetle.</summary>
        public bool HasPhone = true;
        public readonly List<J> Asked = [];
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage q, CancellationToken ct)
        {
            var (m, path) = (q.Method.Method, q.RequestUri!.AbsolutePath);
            if (Older) return new(HttpStatusCode.NotFound) { Content = new StringContent("""{"error":{"code":"not_found","message":"There is nothing here."}}""") };
            if (path == "/api/home") return Said("""{"ready":true,"providers":[{"id":"claude","plugin":"claude-code","name":"Claude","ready":true,"accounts":[{"id":"a1","name":"Claude Max #1","connected":true}]}]}""");
            if (path == "/api/home/routing") { Lists++; return Said("""{"models":[{"address":"claude/opus/latest","label":"Claude Opus","name":"opus"}],"categories":[{"id":"fast","label":"Fast","models":["claude/opus/latest"],"revision":"r1"},{"id":"code","label":"Good at code","models":[],"revision":"r2"},{"id":"research","label":"Research","models":["gpt/sol/latest","claude/opus/latest"],"revision":"r3"}]}"""); }
            if (path == "/api/home/connect")
            {
                Asked.Add(J.Parse(await q.Content!.ReadAsByteArrayAsync(ct))!);
                return Said("""{"step":{"account":"a7","kind":"form","id":"st1","fields":[{"name":"key","label":"API key","placeholder":"sk-…","secret":true,"required":true}]}}""");
            }
            if (m == "PUT" && path == "/api/phone/attention") Phone = (J.Parse(await q.Content!.ReadAsByteArrayAsync(ct)) ?? J.Null).S("phone");
            if (m == "PUT" && path == "/api/phone/access/silicons/scout")
                foreach (var (k, v) in (J.Parse(await q.Content!.ReadAsByteArrayAsync(ct)) ?? J.Null).Fields) if (v.Text is "yes" or "ask") Access[k] = v.Text;
            var seen = J.Obj(("attention", J.Obj(("phone", Phone))), ("devices", J.Arr([J.Obj(("id", "ref1"), ("name", "This PC"), ("computer", true), ("this", true)), .. HasPhone ? [J.Obj(("id", "ref2"), ("name", "Ana’s iPhone"), ("platform", "ios"))] : Array.Empty<J>()])),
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

    /// <summary>All of what a yes is for can be read, and the answers stay in reach however long it is.</summary>
    [Fact]
    public void A_question_shows_the_whole_of_what_will_run() => With(async (_, pc, w) =>
    {
        Core.Computer.Item Of(string kind, J args, string? really = null) => new(new Job("q-" + kind, kind, Gate.PartOf(kind)!, args, "The report is due today.", Scout, false, null, false, 0) { Really = really });
        w.Height = 620;
        w.SizeToContent = SizeToContent.Manual;
        void Ask(Core.Computer.Item i) { w.Content = Make.Scroll(AskCard.Job(i).Pad(12)); w.UpdateLayout(); }
        ScrollViewer Box() => Find<ScrollViewer>(w, "whole")!;
        string All() => ((TextBlock)Box().Content).Text;
        bool Seen(FrameworkElement e) => e.TransformToAncestor((Visual)w.Content).TransformBounds(new(e.RenderSize)).Bottom <= ((FrameworkElement)w.Content).ActualHeight;

        var typed = string.Join('\n', Enumerable.Range(1, 90).Select(n => $"line {n} of the script"));
        Ask(Of("run", J.Obj(("command", "python -"), ("stdin", typed))));
        await Until(() => Box().ScrollableHeight > 0, "a box that scrolls");
        Assert.StartsWith("python -", All());
        Assert.EndsWith("line 90 of the script", All());
        Assert.NotNull(Find<TextBlock>(w, "more-below"));
        Assert.True(Seen(Find<Press>(w, "allow")!) && Seen(Find<Press>(w, "dont-allow")!));
        Assert.Equal(0, Box().ScrollableWidth);
        Proof.Keep(w, "ask-long");
        Box().ScrollToEnd();
        await Until(() => Find<TextBlock>(w, "more-below") is null, "the end of it");

        Ask(Of("file.write", J.Obj(("path", "~/Reports/a.csv"), ("text", new string('x', 70_000)))));
        await Until(() => All().Contains("more characters that are not shown."), "how much is not shown");
        Ask(Of("open", J.Obj(("app", "Notes")), @"C:\Users\ana\notes.exe -now"));
        await Until(() => All().EndsWith(@"C:\Users\ana\notes.exe -now", StringComparison.Ordinal), "where it leads");
        Assert.Null(Find<TextBlock>(w, "freely"));
        Ask(Of("terminal", J.Obj()));
        await Until(() => Find<TextBlock>(w, "freely") is not null, "what a terminal means");
        Assert.Equal("Once it is open, Scout types in it without asking again.", Find<TextBlock>(w, "freely")!.Text);
        Proof.Keep(w, "ask-terminal");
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
    public void Quieting_the_phone_is_one_switch_and_is_kept_by_beetle() => With(async (house, pc, w) =>
    {
        var was = Here.Updates;
        Here.Updates = new Updates(Here.Hub, 1);
        try
        {
            w.Content = new SettingsPage();
            await Until(() => Find<Switch>(w, "quiet-phone") is not null, "the switch");
            var s = Find<Switch>(w, "quiet-phone")!;
            Assert.True(s.IsChecked);
            Assert.Contains("Quiet my phone while I’m at a computer", Words(w));
            Proof.Keep(w, "settings-notifications");
            s.IsChecked = false;
            s.RaiseEvent(new(System.Windows.Controls.Primitives.ButtonBase.ClickEvent));
            await Until(() => house.Phone == "always" && pc.State["attention"].S("phone") == "always", "that it is kept");
            Assert.False(Find<Switch>(w, "quiet-phone")!.IsChecked);

            // Changed on another device, it is changed here.
            house.Phone = "waits";
            await pc.Reread();
            Assert.True(Find<Switch>(w, "quiet-phone")!.IsChecked);
            // The page is drawn again as soon as a newer Beetle was looked for, and keeps it.
            var page = Find<FrameworkElement>(w, "sign-out");
            await Here.Updates.Look();
            Assert.NotSame(page, Find<FrameworkElement>(w, "sign-out"));
            Assert.True(Find<Switch>(w, "quiet-phone")!.IsChecked);
            // With no phone there is nothing to quiet.
            house.HasPhone = false;
            await pc.Reread();
            w.UpdateLayout();
            Assert.Null(Find<Switch>(w, "quiet-phone"));
        }
        finally { (w.Content as IDisposable)?.Dispose(); w.Content = null; Here.Updates = was; }
    });

    [Fact]
    public void An_account_that_can_be_connected_in_several_ways_asks_which() => With(async (house, _, w) =>
    {
        var pi = new Provider(J.Parse("""
            {"id":"pi","plugin":"pi","name":"Pi","known":false,"ready":true,"accounts":[],"ways":[
             {"slot":"openai","method":"device_code","name":"OpenAI / Codex Device Code"},{"slot":"openai","method":"oauth","name":"OpenAI / Codex (OAuth)"},
             {"slot":"openrouter","method":"api_key","name":"OpenRouter API Key"},{"slot":"copilot","method":"oauth","name":"GitHub Copilot (OAuth)"},{"slot":"ollama","method":"local","name":"Local Ollama Server"}]}
            """)!);
        ConnectWay? picked = null;
        w.Width = 460; w.Height = 420;
        w.Content = new Border { Padding = new(20), Child = ConnectSheet.Ways(pi.Choices, x => picked = x) };
        w.UpdateLayout();
        Assert.Contains("ChatGPT subscription", Words(w));
        Assert.Null(Find<FrameworkElement>(w, "way:openai:oauth"));
        Proof.Keep(w, "connect-ways");
        Find<Press>(w, "way:openrouter:api_key")!.RaiseEvent(new(System.Windows.Controls.Primitives.ButtonBase.ClickEvent));
        Assert.Equal("OpenRouter key", picked?.Words);

        var c = new Connecting(Here.Api, pi, null, picked);
        var (box, off) = ConnectSheet.Steps(c, () => { }, () => { });
        w.Content = new Border { Padding = new(20), Child = box };
        await c.Start();
        await Until(() => Find<PasswordBox>(w, "field:key") is not null, "the field for the key");
        Assert.Contains("OpenRouter key", Words(w));
        Assert.Equal(("api_key", "openrouter"), (house.Asked.Single().S("method"), house.Asked[0].S("slot")));
        Proof.Keep(w, "connect-key");
        off();
    });

    [Fact]
    public void A_silicon_at_work_has_a_blue_mark_that_breathes() => With(async (_, _, w) =>
    {
        var a = new Avatar(Scout, 48);
        w.Content = new StackPanel { Children = { a } };
        await Task.Delay(100);
        a.State(Skin.Good, new Doing("Reading a file", null));
        Assert.Equal((true, SystemParameters.ClientAreaAnimation), a.Works);
        Assert.Equal("Reading a file", a.ToolTip);
        a.State(Skin.Good, new Doing("Using git", null));
        Assert.Equal("Using git", a.ToolTip);
        a.State(Skin.Good, null);
        Assert.Equal((false, false), a.Works);
        Assert.Same(Skin.Good, a.Dot);
        Assert.Null(a.ToolTip);
        // Off the screen nothing moves.
        a.State(Skin.Good, new Doing("Thinking", null));
        w.Content = null;
        await Until(() => !a.Works.Moves, "that it stands still");
        Assert.True(a.Works.At);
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
