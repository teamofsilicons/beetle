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
        public readonly Dictionary<string, string?> Choices = Parts.Here.Append(Parts.Apps).Append("notify").ToDictionary(p => p, _ => (string?)null);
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
            {
                var said = J.Parse(await q.Content!.ReadAsByteArrayAsync(ct)) ?? J.Null;
                foreach (var (k, v) in said["choices"].Fields) Choices[k] = v.Text;
                foreach (var (k, v) in said["levels"].Fields) Choices[k] = v.S("level");
            }
            var seen = J.Obj(("attention", J.Obj(("phone", Phone))), ("devices", J.Arr([J.Obj(("id", "ref1"), ("name", "This PC"), ("computer", true), ("this", true)), .. HasPhone ? [J.Obj(("id", "ref2"), ("name", "Ana’s iPhone"), ("platform", "ios"))] : Array.Empty<J>()])),
                ("silicons", J.Arr([J.Obj(("id", "si:scout"), ("handle", "scout"), ("name", "Scout"), ("uuid", "u-1"), ("choices", J.Obj(Choices.Select(x => KeyValuePair.Create(x.Key, (J?)x.Value ?? J.Null)))))])),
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
        finally { (w.Content as IDisposable)?.Dispose(); await Pc.Left(w.Content as FrameworkElement ?? w, w.Close); Here.Pc.May.Dispose(); (Here.Hub, Here.Pc) = was; }
    }).Task.Unwrap().Wait(TimeSpan.FromSeconds(60)), "It did not end.");

    private static T? Find<T>(Window w, string id) where T : FrameworkElement => Make.Under(w).OfType<T>().FirstOrDefault(e => AutomationProperties.GetAutomationId(e) == id && e.IsVisible);
    private static List<string> Words(Window w) { w.UpdateLayout(); return Make.Under(w).OfType<TextBlock>().Where(t => t.IsVisible).Select(Make.WordsOf).ToList(); }
    private static async Task Until(Func<bool> so, string what)
    {
        for (var i = 0; i < 200; i++) { if (so()) return; await Task.Delay(50); }
        Assert.Fail("It never came: " + what);
    }

    [Fact]
    public void Every_part_asks_the_first_time_until_it_is_chosen_and_the_page_says_how_far_it_goes() => With(async (house, pc, w) =>
    {
        w.Content = new PcPage("si:scout");
        // A button just put on the page has no words until it is laid out.
        string? Says(string part) { w.UpdateLayout(); return Find<Press>(w, "choice:" + part) is { } b ? Make.Under(b).OfType<TextBlock>().Select(Make.WordsOf).FirstOrDefault() : null; }
        await Until(() => Says(Parts.Terminal) is not null, "Scout on the page");
        foreach (var p in pc.Offers) Assert.Equal("Asks the first time", Says(p));

        var room = Pc.One.Folder("For Scout");
        await pc.Allow(Scout, Parts.Terminal, new Grant(Level.Folders, [room]));
        await pc.Allow(Scout, Parts.Files, new Grant(Level.Ask, []));
        await Until(() => Find<TextBlock>(w, "folders:terminal") is not null, "how far the terminal goes");
        await pc.Allow(Scout, Parts.Apps, new Grant(Level.Ask, []));
        await pc.Deny(Scout, Parts.Control);
        await pc.Allow(Scout, Parts.Clipboard, new Grant(Level.Always, []));
        Assert.Equal(("folders", "ask", "deny"), (house.Choices[Parts.Terminal], house.Choices[Parts.Files], house.Choices[Parts.Control]));
        await Until(() => Says(Parts.Clipboard) == "Always allow", "what was chosen");
        Assert.Equal(("Always in folders", "Ask each time", "Ask each time"), (Says(Parts.Terminal), Says(Parts.Files), Says(Parts.Apps)));
        Assert.Equal(("Deny", "Asks the first time"), (Says(Parts.Control), Says(Parts.Screen)));
        Assert.Equal(Parts.InFolders(Parts.Terminal), Find<TextBlock>(w, "folders:terminal")!.Text);
        Assert.Contains(Words(w), t => t.EndsWith("For Scout", StringComparison.Ordinal));
        Assert.Contains("Scout would like to use this PC", Words(w));
        Proof.Keep(w, "pc-silicon");

        // Taken back somewhere else, it is off here too.
        house.Choices[Parts.Terminal] = null;
        await pc.Reread();
        await Until(() => Says(Parts.Terminal) == "Asks the first time", "that the terminal asks again");
        Assert.Equal("Ask each time", Says(Parts.Files));
    });

    [Fact]
    public void The_first_question_has_the_choice_and_later_ones_are_about_one_thing() => With(async (_, pc, w) =>
    {
        var i = new Core.Computer.Item(new Job("q", "clipboard.read", Parts.Clipboard, J.Obj(), "To finish the form.", Scout, true, null, false, 0));
        void Ask(FrameworkElement card) { w.Content = Make.Scroll(card.Pad(12)); w.UpdateLayout(); }
        bool[] There() => new[] { "deny", "each", "always", "dont-allow", "allow" }.Select(b => Find<Press>(w, b) is not null).ToArray();
        await pc.Reread();
        Ask(AskCard.Job(i));
        Assert.Equal([true, true, true, false, false], There());
        Assert.NotNull(Find<TextBlock>(w, "first-time"));
        Proof.Keep(w, "ask-first");
        await pc.Allow(Scout, Parts.Clipboard, new Grant(Level.Ask, []));
        Ask(AskCard.Job(i));
        Assert.Equal([false, false, true, true, true], There());
        Assert.Null(Find<TextBlock>(w, "first-time"));
        Proof.Keep(w, "ask-each");
        // What asks all the same, as a file with keys in it, has nothing more to choose.
        await pc.Allow(Scout, Parts.Clipboard, new Grant(Level.Always, []));
        Ask(AskCard.Job(i));
        Assert.Equal([false, false, false, true, true], There());
        Ask(AskCard.Permit(J.Obj(("id", "p1"), ("part", Parts.Apps), ("silicon", Scout.Json), ("title", "Scout would like to see your apps"))));
        Assert.Equal([true, true, true, false, false], There());
        Ask(AskCard.Request(pc.Requests[0]));
        Assert.Equal([true, true, true, false, false], There());
        Proof.Keep(w, "ask-request");
    });

    [Fact]
    public void A_folder_Windows_protects_is_known_by_what_lies_in_it()
    {
        string[] all = [@"C:\Users\ana\Documents", @"D:\Work\"];
        Assert.Equal("Documents", Wants.Guarded(@"C:\users\ana\documents\a\b.txt", all));
        Assert.Equal("Work", Wants.Guarded(@"D:\Work\x.txt", all));
        Assert.Null(Wants.Guarded(@"C:\Users\ana\Documents old\x.txt", all));
        Assert.Null(Wants.Guarded(@"C:\Users\ana\x.txt", ["", .. all]));
    }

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
        Assert.True(Seen(Find<Press>(w, "always")!) && Seen(Find<Press>(w, "each")!) && Seen(Find<Press>(w, "deny")!));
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
        try
        {
            w.Content = new NotificationsPart();
            await Until(() => Find<Switch>(w, "quiet-phone") is not null, "the switch");
            var s = Find<Switch>(w, "quiet-phone")!;
            Assert.True(s.IsChecked);
            Assert.Contains("Keep my phone quiet while I’m at a computer", Words(w));
            Proof.Keep(w, "settings-notifications");
            s.IsChecked = false;
            s.RaiseEvent(new(System.Windows.Controls.Primitives.ButtonBase.ClickEvent));
            await Until(() => house.Phone == "always" && pc.State["attention"].S("phone") == "always", "that it is kept");
            Assert.False(Find<Switch>(w, "quiet-phone")!.IsChecked);

            // Changed on another device, it is changed here.
            house.Phone = "waits";
            await pc.Reread();
            Assert.True(Find<Switch>(w, "quiet-phone")!.IsChecked);
            // With no phone there is nothing to quiet.
            house.HasPhone = false;
            await pc.Reread();
            w.UpdateLayout();
            Assert.Null(Find<Switch>(w, "quiet-phone"));
        }
        finally { (w.Content as IDisposable)?.Dispose(); w.Content = null; }
    });

    [Fact]
    public void Settings_open_every_part_and_find_a_setting_by_its_words() => With(async (_, _, w) =>
    {
        var was = (Here.Updates, Here.Calls);
        (Here.Updates, Here.Calls) = (new Updates(Here.Hub, 1), new Calls(Here.Hub, new CallAudio()));
        var closed = 0;
        var hub = new SettingsHub("general", () => closed++);
        try
        {
            w.Content = hub;
            await Until(() => Find<FrameworkElement>(w, "text-size") is not null, "the first part");
            foreach (var s in SettingsAt.Sections)
            {
                hub.Show(s.Id);
                w.UpdateLayout();
                Assert.Equal(s.Id, hub.At);
                Proof.Keep(w, "settings-" + s.Id);
            }
            // The search leads to the one row, in its own part.
            var find = Find<Box>(w, "settings-find")!;
            find.Text = "quiet hours";
            Assert.NotNull(Find<Press>(w, "found"));
            Find<Press>(w, "found")!.RaiseEvent(new(System.Windows.Controls.Primitives.ButtonBase.ClickEvent));
            Assert.Equal("notifications", hub.At);
            Assert.Equal("", find.Text);
            Assert.NotNull(Find<Switch>(w, "quiet-hours"));
            // Back goes through the parts, and out of Settings at their start.
            hub.Back();
            Assert.Equal("help", hub.At);
            for (var n = 0; n < SettingsAt.Sections.Count - 1; n++) hub.Back();
            Assert.Equal((0, "general"), (closed, hub.At));
            hub.Back();
            Assert.Equal(1, closed);
        }
        finally { await Pc.Left(hub, () => w.Content = null); hub.Dispose(); (Here.Updates, Here.Calls) = was; }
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

    /// <summary>Who you are, with a menu, and beside it your Home. Somebody without a Home has only the first.</summary>
    [Fact]
    public void The_foot_of_the_chat_list_is_two_buttons() => With(async (_, _, w) =>
    {
        void Am(bool member) { Here.Hub.Prefs["me"] = J.Parse($$"""{"account":{"id":"c:ana","kind":"carbon","display_name":"Ana"},"member":{{(member ? "true" : "false")}}}""")!; Here.Repo.Restore(); }
        static string Name(FrameworkElement e) => AutomationProperties.GetName(e);
        Am(true);
        var foot = new FootPanel { Padding = new(6), Width = 256, VerticalAlignment = VerticalAlignment.Bottom, HorizontalAlignment = HorizontalAlignment.Left };
        w.Content = new Grid { Children = { foot } };
        await Until(() => Make.Under(foot).OfType<UsageRings>().Any(), "the AI account from Home");
        var (me, home) = (Find<Press>(w, "me")!, Find<Press>(w, "home")!);
        Assert.Equal("Ana. Accounts and settings", Name(me));
        Assert.Equal("Home. Claude Max #1", Name(home));
        // Side by side, and the keyboard comes to them in that order.
        Assert.True(me.TranslatePoint(new(me.ActualWidth, 0), foot).X <= home.TranslatePoint(new(), foot).X);
        Assert.Equal([me, home], Make.Under(foot).OfType<Press>());
        Assert.All(new[] { me, home }, b => Assert.True(b is { Focusable: true, IsTabStop: true }));

        me.RaiseEvent(new RoutedEventArgs(System.Windows.Controls.Primitives.ButtonBase.ClickEvent));
        var lines = foot.Opened!.Items.OfType<MenuItem>().ToList();
        Assert.Equal(["Ana", "Settings", "Sign out"], lines.Select(i => i.Header));
        Assert.Equal(["Ana, in use", "", ""], lines.Select(Name));
        Assert.Equal([true, false, false], lines.Select(i => i.IsChecked));
        foot.Opened.IsOpen = false;
        Proof.Keep(w, "foot");

        // A guest.
        Am(false);
        foot = new FootPanel();
        w.Content = new Grid { Children = { foot } };
        await Until(() => Find<Press>(w, "me") is not null, "who they are");
        Assert.Null(Find<Press>(w, "home"));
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
