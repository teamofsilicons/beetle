using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Text;
using Beetle.App.Sys;
using Beetle.App.Views;
using Beetle.Core.Computer;
using Microsoft.Win32;

namespace Beetle.App;

/// <summary>One Beetle at a time: a second one hands over what it was opened with, and goes.</summary>
public static class Program
{
    [DllImport("user32.dll")] private static extern bool AllowSetForegroundWindow(int process);
    private static string Name(string root) => "beetle-" + Places.Hash(root.ToLowerInvariant())[..16];

    [STAThread]
    public static int Main(string[] args)
    {
        var shots = Array.IndexOf(args, "--shots");
        var root = Environment.GetEnvironmentVariable("BEETLE_HOME").OrNull() ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Beetle");
        if (args is ["--goodbye"]) { Goodbye(root); return 0; }
        using var one = new Mutex(true, Name(root), out var first);
        if (!first) { HandOver(root, args); return 0; }
        Links.Register();
        var app = new App(new Places(root), args) { Shots = shots >= 0 && shots + 1 < args.Length ? args[shots + 1] : null };
        if (app.Shots is { } to) Look.Begin(to);
        _ = Listen(root, app);
        return app.Run();
    }

    /// <summary>It is being taken off this PC: what it left in Windows goes too. The folder itself goes with the setup.</summary>
    private static void Goodbye(string root)
    {
        // One that is open ends first: silicons would keep this PC, and its files would stay.
        using var one = new Mutex(true, Name(root), out var first);
        if (!first)
        {
            HandOver(root, ["--quit"]);
            try { one.WaitOne(15000); } catch (AbandonedMutexException) { }
        }
        try
        {
            Startup.On = false;
            ExplorerMenu.On = false;
            Links.Remove();
            Toasts.Leave();
            Fence.CloseAll(new Prefs(new Places(root)));
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Security.SecurityException) { }
    }

    private static void HandOver(string root, string[] args)
    {
        try
        {
            using var p = new NamedPipeClientStream(".", Name(root), PipeDirection.Out, PipeOptions.CurrentUserOnly);
            p.Connect(4000);
            AllowSetForegroundWindow(-1);
            p.Write(J.Texts(args.Length == 0 ? ["--raise"] : args).Utf8());
        }
        catch (Exception e) when (e is TimeoutException or IOException or UnauthorizedAccessException) { }
    }

    private static async Task Listen(string root, App app)
    {
        while (true)
        {
            try
            {
                await using var p = new NamedPipeServerStream(Name(root), PipeDirection.In, 1, PipeTransmissionMode.Byte, PipeOptions.CurrentUserOnly | PipeOptions.Asynchronous);
                await p.WaitForConnectionAsync().ConfigureAwait(false);
                using var m = new MemoryStream();
                var b = new byte[8192];
                using var soon = new CancellationTokenSource(5000);
                for (int n; m.Length < 1 << 20 && (n = await p.ReadAsync(b, soon.Token).ConfigureAwait(false)) > 0;) m.Write(b, 0, n);
                if (J.Parse(m.ToArray()) is { } j) _ = app.Dispatcher.BeginInvoke(() => app.Take(j.Strings()));
            }
            catch (Exception e) when (e is IOException or OperationCanceledException or UnauthorizedAccessException) { await Task.Delay(500).ConfigureAwait(false); }
        }
    }
}

public sealed class App(Places places, string[] args) : Application
{
    private readonly CancellationTokenSource _ends = new();
    /// <summary>Where pictures of every page go, when a build machine asks for them.</summary>
    public string? Shots { get; init; }
    internal static List<Exception> Broke { get; } = [];

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);
        // Without a window nobody could end it, and no other Beetle would start.
        try { Start(); }
        catch (Exception x)
        {
            Write(x);
            if (Shots is null) MessageBox.Show($"Beetle could not start: {x.Message}\n\nWhat went wrong is written in {Path.Combine(places.Private, "errors.txt")}.", "Beetle", MessageBoxButton.OK, MessageBoxImage.Error);
            Environment.Exit(1);
        }
    }

    private void Start()
    {
        ShutdownMode = ShutdownMode.OnMainWindowClose;
        DispatcherUnhandledException += (_, x) => { Broke.Add(x.Exception); Write(x.Exception); x.Handled = true; if (Shots is null) Say.Line("Something in Beetle went wrong. It goes on."); };
        AppDomain.CurrentDomain.UnhandledException += (_, x) => Write(x.ExceptionObject as Exception);
        TaskScheduler.UnobservedTaskException += (_, x) => { Write(x.Exception); x.SetObserved(); };
        Resources.MergedDictionaries.Add(new ResourceDictionary { Source = new Uri("/Beetle;component/Ui/Styles.xaml", UriKind.Relative) });
        ToolTipService.InitialShowDelayProperty.OverrideMetadata(typeof(FrameworkElement), new FrameworkPropertyMetadata(450));

        // Closed to silicons' programs before anything of theirs could run.
        Fence.Close(places);
        Look.Reached("closed to others");
        Endpoints.Say(args, Environment.GetEnvironmentVariables().Cast<System.Collections.DictionaryEntry>().Select(e => KeyValuePair.Create((string)e.Key, (string?)e.Value ?? "")));
        var hub = Here.Hub = new Hub(places, new DpapiSeal(), Endpoints.Told ?? Endpoints.Live, Here.Version);
        if (Endpoints.Told is null && Endpoints.Checked(hub.Prefs[Endpoints.Setting].Text) is { } other) hub.Api.Server = other;
        Fence.Kept = hub.Prefs;
        Pictures.Use(hub);
        Pictures.Tidy();
        var folders = new Folders(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), [places.Root, places.Web, AppContext.BaseDirectory]);
        var facts = new PcFacts();
        var pc = Here.Pc = new PcLink(hub, facts, new WindowsPc(), folders, () => Elevation.On, Here.Version, Here.Code);
        Here.Calls = new Calls(hub, new CallAudio(), new Eyes()) { Device = facts.Name };
        Here.Updates = new Updates(hub, Here.Code, Environment.OSVersion.Version);
        hub.Repo.Restore();
        Toasts.Start();
        Look.Reached("notifications");

        hub.Desk = new Desk();
        hub.Attention.Tell += Toasts.Message;
        hub.Attention.Ping += Soft.Play;
        hub.Attention.Read += Toasts.Read;
        hub.Attention.Sweep += Toasts.Sweep;
        hub.Repo.Fed += ev => { if (ev.Type is "phone" or "computer") _ = pc.Reread(); };
        // There again, or for the first time: what is only read as Beetle starts may have found nobody.
        hub.Repo.Fed += ev => { if (ev.Type == "hello") { _ = hub.Access.Load(); WhoRings(5); } };
        hub.Repo.SignedOut += Ended;
        SignInPage.SignedAgain += Talk.OpenWindow.Renewed;
        Here.Calls.Rang += r => { if (!hub.Foreground) Toasts.Ringing(r); };
        Here.Calls.RingStopped += Toasts.RingGone;
        Here.Calls.Offered += o => { if (!hub.Foreground) Toasts.Offered(o); };
        Here.Calls.OfferEnded += Toasts.OfferGone;
        pc.Arrived += Toasts.Arrived;
        pc.Over += Toasts.ItemGone;
        pc.RuleFired += r => { if (r["notify"].IsObject) Toasts.Arrived(J.Obj(("id", $"r_{Guid.NewGuid():N}"), ("kind", "notify"), ("silicon", r["who"]), ("title", r["notify"].S("title")), ("text", r["notify"].S("text")), ("chat", $"s:{r.S("handle")}"))); };
        pc.Runner.Asked += i => { AskWindow.Open(i); Native.Flash(Here.Shell); };
        pc.Changed += () => { Hand.Watch(pc.Runner.Running.Count > 0); Awake.Look(); WidgetWindow.Follow(); };
        pc.May.Changed += () => Fence.Reclose(pc.May, folders);

        SystemEvents.SessionSwitch += Locks;
        SystemEvents.PowerModeChanged += Wakes;
        System.Net.NetworkInformation.NetworkChange.NetworkAvailabilityChanged += (_, n) => { if (n.IsAvailable) Dispatcher.BeginInvoke(() => hub.Outbox.Online()); };

        var shell = Here.Shell = new Shell();
        MainWindow = shell;
        // In the taskbar only, and not as the window they are in: nothing in it is on screen yet.
        if (args.Contains("--quiet")) (shell.WindowState, shell.ShowActivated) = (WindowState.Minimized, false);
        shell.Show();
        Desk.Watch(shell, () => hub.Attention.Look());
        Look.Reached("its window");
        if (hub.Prefs["hotkey"].Text is { Length: > 0 } hot) HotKey.Set(hot);
        _ = Here.Updates.Keep(_ends.Token);
        if (hub.Repo.SignedIn) { Began(); shell.SignedIn(); _ = hub.Repo.Load(); }
        Take(args);
        if (Shots is { } to) _ = Look.Take(to, this);
    }

    /// <summary>Signed in: the feed, this PC's line, and what waits to be sent.</summary>
    public static void Began()
    {
        Here.Repo.StartFeed();
        Here.Hub.Attention.Start();
        Here.Pc.Start();
        WhoRings();
        _ = Here.Hub.Access.Load(true);
        // Once the chat that was open is open again: that one sends its own.
        Here.Shell.Dispatcher.BeginInvoke(() => Here.Hub.Outbox.Start(), DispatcherPriority.Background);
        Clocks.Plan();
    }

    private static DateTime _askedWhoRings;
    /// <summary>Ring's own app may have been installed, removed, signed in or silenced since: asked again as they come back to Beetle or the PC wakes, a few minutes apart.</summary>
    public static void WhoRings(int apart = 0)
    {
        if (!Here.Repo.SignedIn || DateTime.UtcNow - _askedWhoRings < TimeSpan.FromMinutes(apart)) return;
        _askedWhoRings = DateTime.UtcNow;
        Here.Do(async () => await Here.Calls.WhoRings(await Task.Run(() => WindowsPc.Installed().Any(a => a.Name.Equals("Silicon Ring", StringComparison.OrdinalIgnoreCase)))));
    }

    public static async Task SignOut()
    {
        await Here.Pc.SignOut();
        await Here.Repo.SignOut();
    }

    // However it ended: here, on the web, or by Silicon Accounts.
    private static void Ended()
    {
        Here.Pc.Forget();
        TermView.ForgetAll();
        Pictures.Forget();
        Toasts.ClearAll();
        WidgetWindow.CloseAll();
        ChatWindow.CloseAll();
        Talk.OpenWindow.CloseAll();
        Here.Hub.Prefs["clocks"] = J.Null;
        Toasts.Unplan();
    }

    /// <summary>What Beetle was opened with: a link, a chat, a page, or files.</summary>
    public void Take(IReadOnlyList<string> words)
    {
        if (words.Count == 0) return;
        List<string> files = [];
        for (var i = 0; i < words.Count; i++)
        {
            var next = i + 1 < words.Count ? words[i + 1] : null;
            if (words[i].StartsWith(SignInFlow.Scheme + ":", StringComparison.OrdinalIgnoreCase)) { Here.Shell.Raise(); _ = SignInPage.Returned(words[i]); }
            // Beetle is being removed from this PC.
            else if (words[i] == "--quit") { Shutdown(); return; }
            else if (words[i] == "--raise") Here.Shell.Raise();
            else if (words[i] == "--chat" && next is not null) { Here.Shell.Raise(); Here.Shell.OpenChat(next); i++; }
            else if (words[i] == "--go" && next is "new" or "home" or "pc" or "settings") { Here.Shell.Raise(); Here.Shell.Go(next); i++; }
            else if (words[i] == "--shots") i++;
            else if (words[i] != "--send" && !words[i].StartsWith('-') && File.Exists(words[i])) files.Add(Path.GetFullPath(words[i]));
        }
        if (files.Count > 0) SendFiles.Take(files);
    }

    private void Locks(object s, SessionSwitchEventArgs e)
    {
        if (!Desk.Switched(e.Reason)) return;
        Dispatcher.BeginInvoke(() => { Here.Hub.Attention.Look(); if (e.Reason is SessionSwitchReason.SessionLock or SessionSwitchReason.SessionUnlock) _ = Here.Pc.Register(); });
    }

    private void Wakes(object s, PowerModeChangedEventArgs e)
    {
        if (e.Mode == PowerModes.Suspend)
        {
            Desk.Asleep = true;
            // What comes from here on was missed, whenever the line is found to be gone.
            Dispatcher.Invoke(() => { Here.Hub.Attention.Dropped(); Here.Hub.Attention.Look(); });
            // A moment for the word to leave: Windows waits for this, two seconds at most.
            Thread.Sleep(300);
        }
        if (e.Mode != PowerModes.Resume) return;
        Desk.Asleep = false;
        Dispatcher.BeginInvoke(async () =>
        {
            // The line from before the night is gone, though nobody has said so yet.
            Here.Repo.StopFeed();
            await Task.Delay(2000);
            Here.Hub.Outbox.Online();
            WhoRings();
            if (!Here.Repo.SignedIn) return;
            Here.Repo.Reconnect();
            await Here.Repo.Load();
        });
    }

    protected override void OnExit(ExitEventArgs e)
    {
        _ends.Cancel();
        SystemEvents.SessionSwitch -= Locks;
        SystemEvents.PowerModeChanged -= Wakes;
        Here.Pc.Stop();
        // A call that is on is left, and its camera is off, and Beetle knows that nobody is here, before it is gone; not for longer than two seconds.
        var f = new DispatcherFrame();
        Task.WhenAny(Task.WhenAll(Here.Calls.Close(), Here.Repo.SignedIn ? Here.Hub.Attention.Leave() : Task.CompletedTask), Task.Delay(2000)).ContinueWith(_ => f.Continue = false, TaskScheduler.Default);
        Dispatcher.PushFrame(f);
        Here.Hub.Dispose();
        if (Shots is not null) e.ApplicationExitCode = Look.Failed || Broke.Count > 0 ? 1 : 0;
        base.OnExit(e);
    }

    /// <summary>What went wrong, on this PC only.</summary>
    private void Write(Exception? e)
    {
        if (e is null) return;
        try { var f = Path.Combine(places.Private, "errors.txt"); if (File.Exists(f) && new FileInfo(f).Length > 1 << 20) File.Delete(f); File.AppendAllText(f, $"{When.Iso()} {e}\n\n"); if (Shots is not null) Console.Error.WriteLine(e); } catch (Exception x) when (x is IOException or UnauthorizedAccessException) { }
    }
}

/// <summary>Files that came from Explorer or were dropped on Beetle's button: they choose the chat, and nothing goes before they send it.</summary>
public static class SendFiles
{
    private static readonly List<string> Waiting = [];
    private static ISheet? _sheet;

    /// <summary>A link from an open document: they choose the chat, and it waits in what they write there.</summary>
    public static void Link(string link)
    {
        Here.Shell.Raise();
        ISheet s = null!;
        s = Here.Shell.Sheet("Send in a chat", Talk.Pickers.People(q => Task.FromResult(Acts.ForwardTargets(Here.Repo.Items, q).Select(i => (i.Key, i.Who with { Name = i.Name }, "")).ToList()), [], p =>
        {
            if (p.LastOrDefault().Id is not { Length: > 0 } key) return;
            s.Close();
            Here.Shell.OpenChat(key);
            Here.Hub.Chats.Of(key).AddLink(link);
        }));
    }

    public static async void Take(IEnumerable<string> files)
    {
        var first = Waiting.Count == 0;
        Waiting.AddRange(files.Where(f => !Waiting.Contains(f)));
        if (!first) return;
        // Explorer opens Beetle once for each file.
        await Task.Delay(500);
        Here.Shell.Raise();
        if (!Here.Repo.SignedIn) { Waiting.Clear(); return; }
        var chosen = "";
        var go = Btn("Add to the chat", Kind.Primary).Id("add-files");
        go.IsEnabled = false;
        go.Click += (_, _) =>
        {
            var all = Waiting.ToList();
            _sheet?.Close();
            Here.Shell.OpenChat(chosen);
            var c = Here.Hub.Chats.Of(chosen);
            foreach (var f in all) c.Attach(f);
        };
        var names = Waiting.Select(Path.GetFileName).OfType<string>().ToList();
        _sheet = Here.Shell.Sheet(names.Count == 1 ? names[0] : Words.Count(names.Count, "file"), Col(12, Talk.Pickers.People(q => Task.FromResult(Acts.ForwardTargets(Here.Repo.Items, q).Select(i => (i.Key, i.Who with { Name = i.Name }, "")).ToList()), [], p => { chosen = p.LastOrDefault().Id ?? ""; go.IsEnabled = chosen.Length > 0; }), go), closed: Waiting.Clear);
    }
}
