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

    private static async Task Shot(string name, Window? of = null)
    {
        Reached(name);
        await Settle();
        await Until(() => !Under(of ?? Here.Shell).OfType<Dots>().Any(d => d.IsVisible), 10_000);
        var w = of ?? Here.Shell;
        var c = (FrameworkElement)w.Content;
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
            await Here.Repo.Redeem(Here.Api.Server, code, flow.Verifier);
        }
        App.Began();
        Here.Shell.SignedIn();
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
            State("running");
            Here.Repo.OnFeed(J.Obj(("type", "doing"), ("handle", "scout-look"), ("doing", J.Obj(("say", "Using git"), ("since", When.Iso(DateTimeOffset.UtcNow))))));
            await Shot("chat-at-work");
            Must(Under(shell).OfType<Avatar>().Count(a => a.Works.At && a.ToolTip is "Using git") >= 2 && Said("chat-state") == "Using git", "a silicon at work says so in the list and over its chat", log);
            State(was);
            await Settle();
            Must(!Under(shell).OfType<Avatar>().Any(a => a.Works.At), "and no longer once it isn't", log);
        });
        chat.Typed("/", 1);
        await Shot("chat-commands");
        chat.Typed("", 0);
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
            AskWindow.Open(ask);
            if (Application.Current.Windows.OfType<AskWindow>().FirstOrDefault() is { } q) { log.Add($"ok    a question comes up over the terminals, with Beetle {(shell.IsActive ? "" : "not ")}in front"); await Shot("ask", q); q.Close(); }
            else Must(false, "the question is shown", log);
            Here.Pc.May.TakeAll();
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
            shell.Sheet("Widgets", Col(12, WidgetPage.Look(widget, "medium"), WidgetPage.Look(widget, "small")), 460);
            await Shot("widgets");
            shell.CloseSheets();
        });

        Size_(700, 640);
        shell.OpenChat(key);
        await Shot("narrow");
    }

    private static void Press_(string name)
    {
        if (Under(Here.Shell).OfType<Press>().FirstOrDefault(p => System.Windows.Automation.AutomationProperties.GetName(p) == name) is { } b) b.RaiseEvent(new RoutedEventArgs(System.Windows.Controls.Primitives.ButtonBase.ClickEvent));
    }
}
