using System.Windows.Media.Imaging;
using Beetle.App.Views;
using Beetle.Core.Computer;

namespace Beetle.App;

/// <summary>
/// Goes through Beetle page by page against a local dev server and keeps a picture of each, for the
/// build machine: <c>Beetle.exe --shots folder</c> with BEETLE_SERVER and BEETLE_HOME set. It works only
/// with a server on this machine, and ends with 1 when a page broke or was not there.
/// </summary>
internal static class Look
{
    public static bool Failed { get; private set; }
    private static string _to = "";
    private static int _n;
    private static bool _wide;

    /// <summary>How far it came, written at once: of a start that hangs nothing else would be known.</summary>
    public static void Reached(string what) { if (_to.Length > 0) File.AppendAllText(Path.Combine(_to, "reached.txt"), $"{DateTime.UtcNow:HH:mm:ss.f} {what}\n"); }

    public static void Begin(string to) { _to = to; Directory.CreateDirectory(to); Reached("the program"); }

    public static async Task Take(string to, App app)
    {
        var log = new List<string>();
        try
        {
            if (!new Uri(Here.Api.Server).IsLoopback) throw new InvalidOperationException("Only with a server on this machine.");
            await (Environment.GetEnvironmentVariable("BEETLE_LOOK") == "update" ? Newer(log) : All(log));
        }
        catch (Exception e) { Failed = true; log.Add("BROKE " + e); }
        foreach (var e in App.Broke) log.Add("UNHANDLED " + e);
        File.WriteAllLines(Path.Combine(to, "log.txt"), log);
        app.Shutdown(Failed || App.Broke.Count > 0 ? 1 : 0);
    }

    private static async Task Settle(int ms = 900) { await Task.Delay(ms); await Application.Current.Dispatcher.InvokeAsync(() => { }, DispatcherPriority.ApplicationIdle); }

    private static async Task<bool> Until(Func<bool> so, int ms = 15_000) { for (var i = 0; i < ms / 100; i++) { if (so()) return true; await Task.Delay(100); } return false; }

    private static async Task Shot(string name, Window? of = null, FrameworkElement? only = null)
    {
        Reached(name);
        await Settle();
        await Until(() => !Under(only ?? (DependencyObject)(of ?? Here.Shell)).OfType<Dots>().Any(d => d.IsVisible), 10_000);
        var w = of ?? Here.Shell;
        var c = only ?? (FrameworkElement)w.Content;
        var b = new RenderTargetBitmap(Math.Max(1, (int)(c.ActualWidth * 1.5)), Math.Max(1, (int)(c.ActualHeight * 1.5)), 144, 144, PixelFormats.Pbgra32);
        var under = new DrawingVisual();
        using (var d = under.RenderOpen()) d.DrawRectangle(w.Background == Brushes.Transparent ? Skin.White : w.Background, null, new(0, 0, c.ActualWidth, c.ActualHeight));
        b.Render(under);
        b.Render(c);
        var png = new PngBitmapEncoder { Frames = { BitmapFrame.Create(b) } };
        using var f = File.Create(Path.Combine(_to, $"{++_n:00}-{name}.png"));
        png.Save(f);
    }

    /// <summary>The pages at this size, also on a build machine whose screen is smaller.</summary>
    private static void Size_(double w, double h)
    {
        // Windows makes no window larger than the screen by itself: what it would allow is asked of the window first.
        if (!_wide && System.Windows.Interop.HwndSource.FromHwnd(new System.Windows.Interop.WindowInteropHelper(Here.Shell).Handle) is { } source)
        {
            _wide = true;
            source.AddHook((IntPtr _, int msg, IntPtr _, IntPtr at, ref bool _) => { if (msg == 0x24) { System.Runtime.InteropServices.Marshal.WriteInt32(at, 32, 4000); System.Runtime.InteropServices.Marshal.WriteInt32(at, 36, 4000); } return 0; });
        }
        // With room for its frame.
        (Here.Shell.Width, Here.Shell.Height) = (w + 40, h + 60);
        var c = (FrameworkElement)Here.Shell.Content;
        (c.Width, c.Height, c.HorizontalAlignment, c.VerticalAlignment) = (w, h, HorizontalAlignment.Left, VerticalAlignment.Top);
    }

    /// <summary>One part of the walk. What breaks in it is written down, and the rest is looked at all the same.</summary>
    private static async Task Part_(string name, List<string> log, Func<Task> look)
    {
        try { await look(); }
        catch (Exception e) { Failed = true; log.Add($"WRONG {name}: {e}"); }
        Here.Shell.CloseSheets();
    }

    /// <summary>The words of what has this id on the page now.</summary>
    private static string? Said(string id)
    {
        return Under(Here.Shell).OfType<TextBlock>().FirstOrDefault(t => System.Windows.Automation.AutomationProperties.GetAutomationId(t) == id)?.Text;
    }

    private static void Must(bool so, string what, List<string> log) { log.Add((so ? "ok    " : "WRONG ") + what); if (!so) Failed = true; }

    /// <summary>Beetle updates itself (packaging/update.ps1): a newer one is offered, comes, and is started. Beetle ends for it, and with it this.</summary>
    private static async Task Newer(List<string> log)
    {
        Size_(1240, 820);
        await SignIn(log);
        await Here.Updates.Look();
        Must(Here.Updates.Ready is not null, "a newer Beetle is offered", log);
        await Shot("update-offered");
        var steps = 0;
        Here.Updates.Changed += () => { if (Here.Updates.Part is { } p) { steps++; if (p > 0.9 && steps > 5) Reached($"{p * 100:0}% of the update, after {steps} steps on the strip"); } };
        Press_("Update");
        await Task.Delay(1500);
        await Shot("update-coming");
        Must(await Until(() => Here.Updates.Part is null, 180_000) && Here.Updates.Problem is null, $"it came: {Here.Updates.Problem}", log);
        await Until(() => false, 30_000);
        Must(false, "its setup was started, and this Beetle ended", log);
    }

    private static async Task SignIn(List<string> log)
    {
        // As the browser would: Beetle answers with a link to this app, which is handed over as Windows does it.
        var flow = new SignInFlow();
        using (var web = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false }))
        {
            var r = await web.GetAsync(flow.Address(Here.Api.Server));
            var (code, problem) = SignInFlow.Read(r.Headers.Location?.OriginalString);
            if (code is null) throw new InvalidOperationException($"No sign-in: {problem ?? r.StatusCode.ToString()}");
            await Here.Accounts.Redeem(Here.Api.Server, code, flow.Verifier);
        }
        Must(await Until(() => Here.Repo.Loaded && Here.Repo.Me?.Account is not null), "signed in and read", log);
    }

    private static async Task All(List<string> log)
    {
        var shell = Here.Shell;
        Size_(1240, 820);
        Must(!Core.Computer.Parts.Here.Any(p => Here.Pc.May.All().Any(a => a.Parts.ContainsKey(p))), "nothing is allowed at first", log);
        await Shot("sign-in");
        await SignIn(log);
        await Shot("first-look");

        var api = Here.Api;
        await Part_("Home and a new silicon", log, async () =>
        {
            shell.Go("home");
            await Shot("home-empty");
            await api.Post("/api/home/connect", J.Obj(("plugin", "claude-code")));
            var account = (await api.Get("/api/home"))["providers"].Items.SelectMany(p => p["accounts"].Items).First().S("id");
            await api.Post($"/api/dev/home/accounts/{account.Enc()}", J.Obj(("connected", true)));
            shell.Go("");
            shell.Go("home");
            await Shot("home");
            // (The picture of a window has no title bar: this one of the screen shows it above the sheet.)
            try { shell.Activate(); await Task.Delay(400); File.WriteAllBytes(Path.Combine(_to, $"{++_n:00}-title-bar.png"), Sys.WindowsPc.Picture(J.Obj()).Item2!); }
            catch (Exception e) when (e is not OutOfMemoryException) { Reached("no picture of the screen: " + e.Message); }
            if (Under(shell).OfType<FootPanel>().FirstOrDefault() is { } foot)
            {
                await Shot("foot", only: foot);
                Under(foot).OfType<Press>().First(b => System.Windows.Automation.AutomationProperties.GetAutomationId(b) == "me").RaiseEvent(new RoutedEventArgs(System.Windows.Controls.Primitives.ButtonBase.ClickEvent));
                Must(await Until(() => foot.Opened is { IsOpen: true }, 4000), "who they are opens a menu", log);
                if (foot.Opened is { IsOpen: true } menu) { await Shot("foot-menu", only: menu); menu.IsOpen = false; }
            }
            Press_("Advanced: which model does what");
            Must(await Until(() => Under(shell).OfType<FrameworkElement>().Any(e => e.IsVisible && System.Windows.Automation.AutomationProperties.GetAutomationId(e).StartsWith("kind:", StringComparison.Ordinal))), "which model does what is shown", log);
            await Shot("home-advanced");
            shell.Go("new");
            await Shot("new-silicon");
            Press_("Advanced");
            await Settle(2500);
            await Shot("new-silicon-advanced");
        });

        await api.Post("/api/silicons", J.Obj(("handle", "scout-look"), ("displayName", "Scout"), ("description", "Keeps an eye on things"), ("timezone", Sys.PcFacts.Zone)));
        await api.Post("/api/silicons", J.Obj(("handle", "juno-look"), ("displayName", "Juno"), ("description", "Writes with you"), ("timezone", Sys.PcFacts.Zone)));
        await Here.Repo.Load();
        Must(await Until(() => Here.Repo.Items.Count >= 2), "both silicons are in the list", log);
        try { await api.Request("POST", "/api/silicons/scout-look/deploy", J.Obj(), default, 60); log.Add("ok    Scout started"); } catch (ApiError e) { log.Add($"note  Scout did not start here: {e.Saying}"); }
        await Here.Repo.Load();

        const string key = "s:scout-look";
        shell.OpenChat(key);
        await Settle(1500);
        await Shot("chat-empty");
        var chat = Here.Hub.Chats.Of(key);
        chat.Typed("Hello Scout", 11);
        chat.Send();
        await Settle(4000);
        await Shot("chat-sent");
        var me = Here.Repo.Me!.Account!.Who.Json;
        var scout = Here.Repo.Item(key)!.Who.Json;
        var at = DateTimeOffset.UtcNow.AddMinutes(1);
        void Say_(string role, J from, string text, params (string, J?)[] more)
        {
            at = at.AddSeconds(40);
            // As both lines of Beetle say it: the one of all chats, and the one of the chat that is open.
            var ev = J.Obj(("type", "message"), ("key", key), ("entry", J.Obj([("id", $"look-{at.Ticks}"), ("role", role), ("from", from), ("text", text), ("at", When.Iso(at)), .. more])));
            Here.Repo.OnFeed(ev);
            chat.OnEvent(ev);
        }
        Say_("user", me, "What’s my day like? And how is the disk on this PC?");
        Say_("silicon", scout, "Two things today:\n\n1. **Design review** at 14:00, with Noor\n2. Call the *dentist* before 17:00\n\nThe disk is at `71%`. The biggest folder:\n\n```powershell\nGet-ChildItem ~ -Directory | Sort-Object Length -Descending\n```\n\n| Folder | Size |\n|---|---|\n| Videos | 212 GB |\n| Projects | 48 GB |\n\nWant me to clear the old builds? 🧹");
        Say_("user", me, "Yes please 🙌");
        await Shot("chat");
        Must(chat.Entries.Count(e => e.Id.StartsWith("look-", StringComparison.Ordinal)) == 3, "what arrives is shown", log);
        await Part_("at work", log, async () =>
        {
            var was = Here.Repo.Item(key)!.State;
            // On both lines, as Beetle says it.
            void State(string? s)
            {
                var ev = J.Obj(("type", "status"), ("handle", "scout-look"), ("status", J.Obj(("state", s))));
                Here.Repo.OnFeed(ev);
                chat.OnEvent(ev);
            }
            void Works()
            {
                State("running");
                Here.Repo.OnFeed(J.Obj(("type", "doing"), ("handle", "scout-look"), ("doing", J.Obj(("say", "Using git"), ("since", When.Iso(DateTimeOffset.UtcNow))))));
            }
            bool Shows() => Under(shell).OfType<Avatar>().Count(a => a.Works.At && a.ToolTip is "Using git") >= 2 && Said("chat-state") == "Using git";
            // The server behind this is a real one, and may say meanwhile how Scout really is: that is shown then, as it should be, and this is said again.
            var shown = false;
            for (var i = 0; i < 4; i++)
            {
                Works();
                await Settle();
                // (Still at work and not shown: that is Beetle's own fault.)
                if ((shown = Shows()) || Here.Repo.Item(key)?.State == "running") break;
                log.Add($"note  the server said how Scout is: {Here.Repo.Item(key)?.State}");
            }
            await Shot("chat-at-work");
            Must(shown, "a silicon at work says so in the list and over its chat", log);
            State(was);
            await Settle();
            Must(!Under(shell).OfType<Avatar>().Any(a => a.Works.At), "and no longer once it isn't", log);
        });
        chat.Typed("/", 1);
        await Shot("chat-commands");
        chat.Typed("", 0);
        await Part_("the message box", log, () => Writing(shell, chat, log));
        Size_(1240, 820);
        foreach (var side in new[] { "pins", "shared", "info", "search" }) { shell.Chat!.Side(side); await Shot("chat-" + side); }
        shell.Chat!.Side(null);

        await Part_("what a silicon adds", log, async () =>
        {
            J Has(string title, string left) => J.Parse($$$"""
                {"theme":{"accent":"violet"},"hidden":["model"],
                 "actions":[{"id":"trip","label":"Trip","icon":"airplane-tilt","place":"header","opens":"trip"}],
                 "panels":[{"id":"trip","title":"{{{title}}}","icon":"airplane-tilt","place":"sheet","layout":{"type":"col","gap":16,"children":[
                    {"type":"row","gap":12,"align":"center","children":[{"type":"icon","icon":"airplane-takeoff","size":28,"color":"violet"},{"type":"col","gap":2,"grow":true,"children":[{"type":"text","text":"6E 512 to Goa","weight":"bold","size":17},{"type":"text","key":"gate","text":"Gate not announced yet","color":"muted"}]}]},
                    {"type":"progress","key":"packed","value":0.4,"color":"violet","label":"Packed"},{"type":"divider"},{"type":"toggle","id":"remind","key":"remind","text":"Remind me","detail":"The evening before","checked":true},{"type":"input","id":"note","label":"Anything else?","placeholder":"A window seat","button":"Send"},
                    {"type":"row","gap":8,"children":[{"type":"button","id":"leaving","label":"Leaving now","icon":"car","style":"fill","tells":true,"closes":true,"grow":true},{"type":"button","id":"ask","label":"{{{left}}}","style":"soft","sends":"What do I still need to pack?","closes":true,"grow":true}]}]}},
                   {"id":"todos","title":"To-dos","icon":"list-checks","place":"sidebar","layout":{"type":"tabs","id":"when","labels":["This week","Later"],"children":[{"type":"list","id":"week","key":"todos","check":true,"add":"Add a to-do","remove":true,"empty":"Nothing left this week"},{"type":"list","id":"later","key":"later","add":"Something for later","empty":"Nothing here yet"}]}},
                   {"id":"launch","title":"Launch","place":"banner","layout":{"type":"row","gap":8,"align":"center","children":[{"type":"icon","icon":"rocket-launch","color":"orange"},{"type":"text","text":"Launch is on Friday","weight":"medium"}]}}]}
                """)!;
            var version = 0;
            void Made(J standard) => chat.Interface.Take(J.Obj(("version", ++version), ("scope", "carbon"), ("standard", standard), ("storage", J.Parse("""{"todos":[{"id":"a","text":"Book the hall","checked":true},{"id":"b","text":"Send the invitations","detail":"before Friday"}]}"""))));
            bool Sees(string words) => Under(shell).OfType<TextBlock>().Any(t => t.IsVisible && WordsOf(t) == words);
            Made(Has("Goa", "What’s left?"));
            await Shot("interface");
            Must(Sees("This week") && Sees("6E 512 to Goa") is false, "its column is beside the chat, and its sheet is not open yet", log);
            Press_("Trip");
            await Shot("interface-panel");
            Must(Sees("6E 512 to Goa"), "its button opens its panel", log);
            Made(Has("Goa, with Noor", "What is left?"));
            await Settle();
            Must(Sees("Goa, with Noor") && Sees("What is left?"), "an open panel changes as its silicon changes it", log);
            Made(J.Obj());
            await Settle();
            Must(!Sees("6E 512 to Goa") && !Sees("This week"), "and closes when it is gone", log);
            await chat.Interface.Load();
        });

        await Part_("an open document", log, async () =>
        {
            var text = new MemoryStream(System.Text.Encoding.UTF8.GetBytes("# Launch plan\n\nWhat ships, and **when**.\n\n- [x] Viewer\n- [ ] Setup\n"));
            var sent = (await api.Upload($"/api/silicons/scout-look/chat/upload?account={Here.Hub.Session.Current!.AccountId.Enc()}", "text/markdown", "Launch plan.md", text))["attachment"];
            Say_("silicon", scout, "The plan so far.", ("attachments", J.Arr([sent])));
            await Shot("chat-file");
            Must(Sys.WebParts.There, "WebView2 is on this PC", log);
            await Talk.ChatFiles.Open(new Attachment(sent));
            var w = Application.Current.Windows.OfType<Talk.OpenWindow>().FirstOrDefault();
            Must(w is not null && await Until(() => w.Shown, 40_000), "a file from a chat opens in Beetle's own window", log);
            if (w is null) return;
            await Settle(3000);
            await Shot("document", w);
            await w.Picture(Path.Combine(_to, $"{_n:00}-document-page.png"));
            // It is drawn in a frame that nobody can look into: the page takes its waiting sign away once it is there.
            Must(await w.Read("!!document.querySelector('iframe') && !document.querySelector('.op-wait')") == "true", "and is drawn there", log);
            w.Close();
        });

        await Part_("settings", log, async () =>
        {
            shell.Go("silicon/scout-look");
            await Settle(1500);
            await Shot("silicon");
            Press_("Advanced");
            await Shot("silicon-advanced");
            shell.Go("settings");
            await Settle(1200);
            await Shot("settings");
            foreach (var s in SettingsAt.For(Here.Repo.Me).Where(s => s.Id != "privacy" || !SettingsThings.NoPrivacy)) { shell.Go("settings/" + s.Id); await Settle(700); await Shot("settings-" + s.Id); }
            Must(shell.Settings?.At == "help", "every part of Settings opens", log);
            shell.Settings!.Find();
            if (Keyboard.FocusedElement is Box find) find.Text = "quiet";
            await Shot("settings-search");
            shell.CloseSettings();
            Must(shell.Settings is null, "and Settings close", log);
            SettingsPage.ShowKeys();
            await Shot("shortcuts");
            shell.CloseSheets();
        });

        await Part_("this PC", log, async () =>
        {
            // This PC. The permissions are given as the page gives them, by hand of this run, on a machine that is thrown away.
            shell.Go("pc");
            await Settle(1500);
            await Shot("pc");
            var who = Here.Repo.Item(key)!.Who;
            Grant ask_ = new(Level.Ask, []), picked = new(Level.Folders, [Directory.CreateDirectory(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "For Scout")).FullName]);
            if (await Until(() => Here.Pc.Target.Length > 0, 5000))
            {
                await Here.Pc.Allow(who, Parts.Terminal, picked);
                await Here.Pc.Allow(who, Parts.Files, ask_);
                Must(Here.Pc.Allowed(who, Parts.Terminal) && Here.Pc.Allowed(who, Parts.Files), "Beetle took what was allowed here", log);
                shell.Go("pc/" + who.Id);
                await Shot("pc-silicon");
                Must(Said("folders:terminal") == Parts.InFolders(Parts.Terminal), "the page says what picked folders mean", log);
            }
            else log.Add("note  this Beetle knows no computers yet: what a silicon may do here is looked at in the tests of the pages only");
            // It comes up wherever they are, also on the tab where they watch a silicon work.
            shell.Go("pc/terminals");
            shell.Activate();
            var ask = new Core.Computer.Item(new Job("look1", "run", Parts.Terminal, J.Obj(("command", "winget upgrade --all"), ("cwd", "~")), "Three of your apps have security updates.", who, false, 600, false, 0));
            AskWindow.Open(Here.Pc, ask);
            if (Application.Current.Windows.OfType<AskWindow>().FirstOrDefault() is { } q) { log.Add($"ok    a question comes up over the terminals, with Beetle {(shell.IsActive ? "" : "not ")}in front"); await Shot("ask", q); q.Close(); }
            else Must(false, "the question is shown", log);
            Here.Pc.May.Forget();
            var first = new Core.Computer.Item(new Job("look2", "screenshot", Parts.Screen, J.Obj(), "To see what the installer says.", who, true, 600, false, 0));
            AskWindow.Open(Here.Pc, first);
            if (Application.Current.Windows.OfType<AskWindow>().FirstOrDefault() is { } f) { Must(Under(f).OfType<Press>().Count(b => System.Windows.Automation.AutomationProperties.GetAutomationId(b) is "deny" or "each" or "always") == 3, "the first question has the three choices", log); await Shot("ask-first", f); f.Close(); }
            else Must(false, "the first question is shown", log);
        });

        await Part_("terminals", log, async () =>
        {
            shell.Go("pc/terminals");
            if (!Sys.Elevation.On)
            {
                var t = Here.Pc.Runner.OpenOwn("powershell");
                shell.Go("pc/terminals");
                await Settle(5000);
                Here.Pc.Runner.Type(t, "Get-Date -Format yyyy; whoami\r");
                Must(await Until(() => t.Output.All().Contains(DateTime.Now.Year.ToString())), "a terminal runs and prints", log);
                await Settle(1500);
                await Shot("terminal");
                Here.Pc.Runner.StopIt(t);
                Must(await Until(() => t.Over), "and ends when stopped", log);
            }
            else { log.Add("note  started as administrator, so no terminal was opened"); await Shot("terminals"); }
        });

        await Part_("activity", log, async () =>
        {
            shell.Go("pc/activity");
            await Shot("activity");
        });

        await Part_("widgets", log, async () =>
        {
            var widget = J.Obj(("key", "look"), ("title", "Today"), ("tone", "blue"), ("silicon", scout), ("rows", J.Arr([J.Obj(("id", "a"), ("text", "Design review"), ("check", true)), J.Obj(("id", "b"), ("text", "Call the dentist"), ("check", false))])), ("text", "2 things"));
            shell.Sheet("Widgets", Col(12, WidgetPage.Look(widget, "medium", Here.Pc), WidgetPage.Look(widget, "small", Here.Pc)), 460);
            await Shot("widgets");
            shell.CloseSheets();
        });

        Size_(700, 640);
        shell.OpenChat(key);
        await Shot("narrow");
    }

    /// <summary>The message box as a hand uses it: a real mouse and real keys, which go to whatever is really there.</summary>
    private static async Task Writing(Shell shell, Core.Chat chat, List<string> log)
    {
        // All of it has to be on the screen of the machine.
        (shell.Left, shell.Top) = (0, 0);
        Size_(860, 600);
        shell.Activate();
        await Settle();
        static string IdOf(DependencyObject e) => System.Windows.Automation.AutomationProperties.GetAutomationId(e);
        // Menus and the picker are windows of their own.
        static IEnumerable<FrameworkElement> All_() => PresentationSource.CurrentSources.OfType<System.Windows.Interop.HwndSource>().Select(s => s.RootVisual).OfType<Visual>().ToList().SelectMany(v => Under(v)).OfType<FrameworkElement>().Where(e => e.IsVisible);
        static FrameworkElement? Id_(string id) => All_().FirstOrDefault(e => IdOf(e) == id);
        static FrameworkElement? Named(string name) => All_().OfType<Press>().FirstOrDefault(e => System.Windows.Automation.AutomationProperties.GetName(e) == name);
        async Task Click(FrameworkElement? e, string what)
        {
            if (e is null) throw new InvalidOperationException($"There is no {what} to press.");
            Sys.WindowsPc.Press(e.PointToScreen(new(e.ActualWidth / 2, e.ActualHeight / 2)));
            await Settle(350);
        }
        async Task Type(string words) { foreach (var c in words) { Sys.WindowsPc.Strike([c]); await Settle(30); } await Settle(200); }
        async Task Key_(ushort key) { Sys.WindowsPc.Key(key); await Settle(300); }
        var box = (Box)Id_("composer")!;
        List<Rect> Parts_() => [.. new[] { "add", "composer", "send" }.Select(i => Id_(i)!).Select(e => e.TransformToAncestor(shell).TransformBounds(new Rect(e.RenderSize)))];
        string Heights() => string.Join(", ", Parts_().Select(r => $"{r.Top:0.##} to {r.Bottom:0.##}"));
        bool Level() { var all = Parts_(); return all.All(r => Math.Abs(r.Height - Talk.Composer.Tall_) < 0.01 && Math.Abs(r.Top - all[0].Top) < 0.01); }

        await Click(box, "message box");
        await Type("On my way");
        Must(box.Text == "On my way", $"words typed on the keyboard are in the box: “{box.Text}”", log);
        await Shot("box-one-line");
        Must(Level(), $"plus, words and Send stand on one line, {Talk.Composer.Tall_} tall: {Heights()}", log);
        await Type(" :smil");
        Must(chat.Suggestions.Count > 1 && Id_("emoji-strip") is not null, $"“:smil” lists what fits: {string.Join(' ', chat.Suggestions.Select(s => s.Id))}", log);
        await Shot("box-names");
        await Key_(0x28);
        await Key_(0x26);
        await Type("e\r");
        Must(box.Text == "On my way 😄 ", $"Return takes it: “{box.Text}”", log);
        await Type(":tada:");
        Must(box.Text == "On my way 😄 🎉", $"one typed in full becomes it by itself: “{box.Text}”", log);
        await Shot("box-emoji");
        Must(Level(), $"and the box is as tall as before: {Heights()}", log);
        chat.InsertText(string.Concat(Enumerable.Range(2, 7).Select(n => $"\n{n}. नमस्ते 😋 line")));
        await Shot("box-eight-lines");
        Must(Math.Abs(box.ActualHeight - (Talk.Composer.Tall_ + 7 * Talk.Composer.Line_)) < 0.01, $"eight lines are eight times as tall: {box.ActualHeight}", log);
        Must(Parts_().Select(r => Math.Round(r.Bottom, 2)).Distinct().Count() == 1, $"the buttons stay at its foot: {Heights()}", log);
        box.Text = "";

        foreach (var reply in new[] { false, true })
        {
            var with = reply ? ", with a reply above" : "";
            if (reply) { chat.StartReply(chat.Entries.Last(e => e.Role == "silicon")); await Shot("box-reply"); }
            async Task Line_(string words)
            {
                await Click(Id_("add"), "plus");
                var i = await Until(() => All_().OfType<MenuItem>().Any(m => m.Header as string == words), 4000) ? All_().OfType<MenuItem>().First(m => m.Header as string == words) : null;
                if (!reply && words == "GIF" && Above<ContextMenu>(i) is { } menu) await Shot("box-plus", only: menu);
                await Click(i, $"line “{words}” under the plus, but: {string.Join(", ", All_().OfType<MenuItem>().Select(m => m.Header))}");
            }
            await Line_("Photo or file");
            var dialog = IntPtr.Zero;
            Must(await Until(() => (dialog = Titled("Attach files")) != 0, 8000), "plus → Photo or file asks for files" + with, log);
            if (dialog != 0) Sys.Win.PostMessageW(dialog, 0x10, 0, 0);
            Must(await Until(() => Titled("Attach files") == 0, 8000), "and goes away again", log);
            shell.Activate();
            await Line_("Camera");
            Must(await Until(() => Under(shell).OfType<TextBlock>().Any(t => t.IsVisible && WordsOf(t).Contains("camera", StringComparison.OrdinalIgnoreCase)) || Named("Take photo") is not null, 12_000), "plus → Camera opens it, or says that there is none" + with, log);
            shell.CloseSheets();
            await Settle();
            await Line_("Briefcase");
            Must(await Until(() => All_().OfType<Box>().Any(b => b.Hint == "Search Briefcase"), 6000), "plus → Briefcase opens it" + with, log);
            shell.CloseSheets();
            await Settle();
            await Line_("GIF");
            Must(await Until(() => Named("Sunrise") is not null, 8000) && Id_("pick-emoji") is not null, "plus → GIF opens the picker at its GIFs" + with, log);
            if (!reply) await Shot("picker-gifs", only: Id_("picker"));
            await Click(Named("Sunrise"), "GIF");
            Must(chat.Attachments.Any(a => a.Kind == "gif") && Id_("picker") is null, "and one pressed is in the message" + with, log);
            foreach (var a in chat.Attachments.ToList()) chat.Detach(a);
            await Line_("Sticker");
            Must(await Until(() => All_().Any(e => System.Windows.Automation.AutomationProperties.GetName(e).StartsWith("Send sticker", StringComparison.Ordinal)), 8000), "plus → Sticker opens it at the stickers" + with, log);
            if (!reply) await Shot("picker-stickers", only: Id_("picker"));
            await Key_(0x1B);
            Must(Id_("picker") is null && (chat.Reply is not null) == reply, "Esc closes the picker, and only that" + with, log);
            await Click(Id_("pick"), "smiley");
            Must(await Until(() => All_().Any(e => System.Windows.Automation.AutomationProperties.GetName(e).StartsWith("Send sticker", StringComparison.Ordinal)), 8000), "the smiley opens the picker where it was left" + with, log);
            await Click(Id_("pick-emoji"), "tab of emoji");
            if (!reply) await Shot("picker", only: Id_("picker"));
            // The screen itself: where the picker really lies.
            else File.WriteAllBytes(Path.Combine(_to, $"{++_n:00}-picker-on-screen.png"), Sys.WindowsPc.Picture(J.Obj()).Item2!);
            await Click(Named("grinning face"), "emoji");
            Must(box.Text == "😀" && Id_("picker") is not null, $"an emoji pressed is in the box, and the picker stays: “{box.Text}”" + with, log);
            await Click(Id_("pick"), "smiley");
            Must(await Until(() => Id_("picker") is null, 2000), "the smiley closes it again" + with, log);
            box.Text = "";
        }
        await Click(Id_("add"), "plus");
        await Click(Id_("add"), "plus");
        Must(await Until(() => !All_().OfType<MenuItem>().Any(), 2000), "the plus pressed twice is closed", log);
        // By the keyboard alone.
        Id_("add")!.Focus();
        await Key_(0x20);
        Must(await Until(() => All_().OfType<MenuItem>().Any(m => m.Header as string == "GIF"), 3000), "the space bar opens the plus as well", log);
        await Key_(0x1B);
        chat.CancelReply();
    }

    private static IntPtr Titled(string title)
    {
        var found = IntPtr.Zero;
        Sys.Win.EnumWindows((h, _) =>
        {
            var t = new System.Text.StringBuilder(200);
            Sys.Win.GetWindowTextW(h, t, 200);
            Sys.Win.GetWindowThreadProcessId(h, out var p);
            if (p == Environment.ProcessId && t.ToString() == title && Sys.Win.IsWindowVisible(h)) { found = h; return false; }
            return true;
        }, 0);
        return found;
    }

    private static void Press_(string name)
    {
        if (Under(Here.Shell).OfType<Press>().FirstOrDefault(p => System.Windows.Automation.AutomationProperties.GetName(p) == name) is { } b) b.RaiseEvent(new RoutedEventArgs(System.Windows.Controls.Primitives.ButtonBase.ClickEvent));
    }
}
