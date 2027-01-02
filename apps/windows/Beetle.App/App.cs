using System.Runtime.InteropServices;
using System.Text;
using Beetle.App.Sys;
using Beetle.App.Views;
using Beetle.Core.Computer;
using Microsoft.Win32;

namespace Beetle.App;

/// <summary>One Beetle at a time: a second one hands over what it was opened with, and goes once the first one's window is up (Core/OnlyOne.cs).</summary>
public static class Program
{
    // Kept until nothing of this Beetle is left: whoever is started meanwhile waits for that, and then opens.
    private static OnlyOne? _one;
    private static SplashScreen? _sign;

    [DllImport("user32.dll")] private static extern bool AllowSetForegroundWindow(int process);
    private static string Name(string root) => "beetle-" + Places.Hash(root.ToLowerInvariant())[..16];

    [STAThread]
    public static int Main(string[] args)
    {
        var shots = Array.IndexOf(args, "--shots");
        var root = Environment.GetEnvironmentVariable("BEETLE_HOME").OrNull() ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Beetle");
        if (args is ["--goodbye"]) { Goodbye(root); return 0; }
        // Started with Windows, it comes without a word.
        var quiet = args.Contains("--quiet");
        _one = new OnlyOne(Name(root));
        var became = _one.Open(args.Length == 0 ? ["--raise"] : args, () => AllowSetForegroundWindow(-1), quiet ? null : Sign);
        if (became != Became.Here)
        {
            Unsign();
            if (became == Became.Nowhere && !quiet) MessageBox.Show("Beetle is open, but it doesn’t answer. Try again in a moment. If that doesn’t help, end Beetle in Task Manager and open it again.", "Beetle", MessageBoxButton.OK, MessageBoxImage.Warning);
            return 0;
        }
        // Before anything that takes its time, as on a PC that reads Beetle from its disk for the first time.
        if (!quiet && shots < 0) Sign();
        Links.Register();
        var app = new App(new Places(root), args) { Shots = shots >= 0 && shots + 1 < args.Length ? args[shots + 1] : null };
        if (app.Shots is { } to) Look.Begin(to);
        _one.Listen(app.Clicked);
        return app.Run();
    }

    /// <summary>A beetle in the middle of the screen: the click was taken, and the window is coming. It takes nothing from the window they are in.</summary>
    private static void Sign()
    {
        if (_sign is not null) return;
        try { (_sign = new SplashScreen(typeof(Program).Assembly, "Assets/beetle.png")).Show(false, true); }
        catch (Exception e) when (e is IOException or InvalidOperationException or System.ComponentModel.Win32Exception or ExternalException) { }
    }
    /// <summary>The window is up. At once: fading, it would take the keyboard from it.</summary>
    public static void Unsign() { try { _sign?.Close(TimeSpan.Zero); } catch (Exception e) when (e is InvalidOperationException or System.ComponentModel.Win32Exception) { } _sign = null; }

    /// <summary>Beetle is ending: a click from here on opens it anew instead of reaching a window that is gone.</summary>
    public static void Ends() => _one?.Ends();

    /// <summary>It is being taken off this PC: what it left in Windows goes too. The folder itself goes with the setup.</summary>
    private static void Goodbye(string root)
    {
        // One that is open ends first: silicons would keep this PC, and its files would stay.
        _one = new OnlyOne(Name(root));
        if (!_one.Take(TimeSpan.Zero)) { _one.Tell(["--quit"]); _one.Take(TimeSpan.FromSeconds(15)); }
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
            Program.Unsign();
            if (Shots is null) MessageBox.Show($"Beetle could not start: {x.Message}\n\nWhat went wrong is written in {Path.Combine(places.Private, "errors.txt")}.", "Beetle", MessageBoxButton.OK, MessageBoxImage.Error);
            Environment.Exit(1);
        }
    }

    private void Start()
    {
        ShutdownMode = ShutdownMode.OnMainWindowClose;
        DispatcherUnhandledException += (_, x) => { Broke.Add(x.Exception); Write(x.Exception); if (Here.Accounts is { } on) on.Now.Measure.Broke("error", "running"); x.Handled = true; if (Shots is null) Say.Line("Something in Beetle went wrong. It goes on."); };
        AppDomain.CurrentDomain.UnhandledException += (_, x) => Write(x.ExceptionObject as Exception);
        TaskScheduler.UnobservedTaskException += (_, x) => { Write(x.Exception); x.SetObserved(); };
        Resources.MergedDictionaries.Add(new ResourceDictionary { Source = new Uri("/Beetle;component/Ui/Styles.xaml", UriKind.Relative) });
        ToolTipService.InitialShowDelayProperty.OverrideMetadata(typeof(FrameworkElement), new FrameworkPropertyMetadata(450));

        // Closed to silicons' programs before anything of theirs could run.
        Fence.Close(places);
        Look.Reached("closed to others");
        var all = Here.Accounts = new Accounts(places, new DpapiSeal(), Environment.GetEnvironmentVariable("BEETLE_SERVER").OrNull() ?? Api.Live, Here.Version);
        Fence.Kept = all.Prefs;
        Pictures.Use(all.Now);
        Worn.Start();
        Pictures.Tidy(all);
        var folders = new Folders(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), [places.Root, places.Web, AppContext.BaseDirectory]);
        var facts = new PcFacts();
        var pcs = Here.Pcs = new Computers(all, (h, may) => new PcLink(h, facts, new WindowsPc(), folders, () => Elevation.On, Here.Version, Here.Code, may));
        Here.Calls = new Calls(all.Now, new CallAudio(), new Eyes(), new Screens()) { Device = facts.Name };
        if (Shots is null) _mark.Starts();
        Count.Start(Shots is null ? _mark : null);
        Here.Updates = new Updates(() => Here.Hub, Here.Code, Environment.OSVersion.Version, Here.Version);
        Toasts.Start();
        Look.Reached("notifications");

        foreach (var h in all.All) Joins(h);
        all.Came += Joins;
        all.Went += Ended;
        all.Over += AccountsHere.Over;
        all.Blocked += h => { Toasts.ClearAll(h); Here.Calls.Silence(h); };
        all.Leaving += h => { _ = h.Measure.Leave(); Here.Shell.Leave(); };
        all.Switched += Switched;
        SigningIn.Renewed += Talk.OpenWindow.Renewed;
        Here.Calls.Rang += r => { if (!(r.By ?? Here.Hub).Foreground) Toasts.Ringing(r); };
        Here.Calls.RingStopped += Toasts.RingGone;
        Here.Calls.Offered += o => { if (!(o.By ?? Here.Hub).Foreground) Toasts.Offered(o); };
        Here.Calls.OfferEnded += Toasts.OfferGone;
        foreach (var pc in pcs.All) Joins(pc);
        pcs.Came += pc => { Joins(pc); pc.Start(); };
        pcs.Changed += () => { Hand.Watch(pcs.Running.Count > 0); Awake.Look(); WidgetWindow.Follow(); };

        SystemEvents.SessionSwitch += Locks;
        SystemEvents.PowerModeChanged += Wakes;
        System.Net.NetworkInformation.NetworkChange.NetworkAvailabilityChanged += (_, n) => { if (n.IsAvailable) Dispatcher.BeginInvoke(Online); };

        // In the taskbar only, and not as the window they are in: nothing in it is on screen yet.
        var quiet = args.Contains("--quiet");
        var shell = Here.Shell = new Shell(quiet);
        MainWindow = shell;
        shell.Closed += (_, _) => { _over = true; Program.Ends(); };
        shell.ContentRendered += (_, _) => { Program.Unsign(); _up.TrySetResult(); if (Shots is null && !_over) _mark.Runs(); };
        shell.Show();
        if (quiet) _up.TrySetResult();
        Desk.Watch(shell, () => Here.Hub.Attention.Look());
        Look.Reached("its window");
        if (all.Prefs["hotkey"].Text is { Length: > 0 } hot) HotKey.Set(hot);
        _ = Here.Updates.Keep(_ends.Token);
        if (Here.Repo.SignedIn) { all.Begin(); pcs.Start(); Opened(); shell.SignedIn(); _ = First(); }
        Take(args);
        if (Shots is { } to) _ = Look.Take(to, this);
    }

    private readonly OpenMark _mark = new(Path.Combine(places.Private, "open"));
    private static async Task First()
    {
        var h = Here.Hub;
        if (await h.Repo.Load()) h.Measure.Time("start", DateTime.Now - System.Diagnostics.Process.GetCurrentProcess().StartTime);
    }

    /// <summary>One account more: what comes for it is told of as its own, whichever is in use.</summary>
    private static void Joins(Hub h)
    {
        h.Desk = Seen;
        h.Attention.Tell += (key, e, how) => Toasts.Message(h, key, e, how);
        h.Attention.Ping += Soft.Play;
        h.Attention.Read += key => Toasts.Read(h, key);
        h.Attention.Sweep += unread => Toasts.Sweep(h, unread);
        h.Repo.Fed += ev =>
        {
            if (ev.Type is "phone" or "computer") _ = Here.Pcs.Of(h).Reread();
            // There again, or for the first time: what is only read as Beetle starts may have found nobody.
            if (ev.Type == "hello") _ = h.Access.Load();
        };
        h.Repo.LetIn += i => { if (h == Here.Hub) Talk.PersonCard.Offer(i); };
        h.Said += words => { if (h == Here.Hub) Say.Line(words); };
        h.Asks.Done += (a, from) => Asked.Done(h, a, from);
        h.Asks.Told += a => Asked.Told(h, a);
        h.Repo.Taken += i => { if (h == Here.Hub) Here.Shell.Taken(i); };
        Here.Calls?.Follow(h);
    }
    private static readonly Desk Seen = new();

    /// <summary>This PC, as one account has it.</summary>
    private static void Joins(PcLink pc)
    {
        pc.Arrived += i => Toasts.Arrived(pc, i);
        pc.Arrived += i => { if (i.S("kind") == "permit") { AskWindow.Open(pc, i); Native.Flash(Here.Shell); } };
        pc.Over += Toasts.ItemGone;
        pc.RuleFired += r => { if (r["notify"].IsObject) Toasts.Arrived(pc, J.Obj(("id", $"r_{Guid.NewGuid():N}"), ("kind", "notify"), ("silicon", r["who"]), ("title", r["notify"].S("title")), ("text", r["notify"].S("text")), ("chat", $"s:{r.S("handle")}"))); };
        pc.Runner.Asked += i => { AskWindow.Open(pc, i); Native.Flash(Here.Shell); };
        pc.Runner.Printed += TermView.Heard;
        // A folder is open to silicons for as long as one of any account has it.
        pc.May.Changed += () => Fence.Reclose(Here.Pcs.May, pc.Folders);
    }

    /// <summary>Another account is in use, or nobody is signed in any more.</summary>
    internal static void Switched()
    {
        Pictures.Use(Here.Hub);
        Here.Calls.Front(Here.Hub);
        if (Here.Repo.SignedIn) { Opened(); _ = Here.Pc.Reread(); }
        Here.Shell.SignedIn();
    }

    /// <summary>What only the one in use needs.</summary>
    private static void Opened()
    {
        var h = Here.Hub;
        Count.Begin(h);
        _ = h.Access.Load(true);
        // Once the chat that was open is open again: that one sends its own.
        Here.Shell.Dispatcher.BeginInvoke(() => h.Outbox.Start(), DispatcherPriority.Background);
        Clocks.Plan();
    }

    private static void Online() { foreach (var h in Here.Accounts.All) h.Outbox.Online(); }

    // However it ended: here, on the web, or by Silicon Accounts. Of the others nothing goes.
    private static void Ended(Hub h)
    {
        TermView.Forget();
        Pictures.Forget(h);
        Toasts.ClearAll(h);
        WidgetWindow.Follow();
        Talk.OpenWindow.CloseAll(h);
        Clocks.Plan();
    }

    private readonly TaskCompletionSource _up = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private bool _over;

    /// <summary>Beetle was started once more while it runs. True when the window is up with what that one was opened with.</summary>
    public async Task<bool> Clicked(string[] words)
    {
        await _up.Task.ConfigureAwait(false);
        _ = Dispatcher.BeginInvoke(() => { if (!_over) Take(words); });
        // Once what that changed is drawn.
        return await Dispatcher.InvokeAsync(() => !_over, DispatcherPriority.Loaded);
    }

    /// <summary>What Beetle was opened with: a link, a chat, a page, or files.</summary>
    public void Take(IReadOnlyList<string> words)
    {
        if (words.Count == 0) return;
        List<string> files = [];
        Hub? of = null;
        for (var i = 0; i < words.Count; i++)
        {
            var next = i + 1 < words.Count ? words[i + 1] : null;
            if (words[i].StartsWith(SignInFlow.Scheme + ":", StringComparison.OrdinalIgnoreCase)) { Here.Shell.Raise(); _ = SigningIn.Returned(words[i]); }
            // Beetle is being removed from this PC.
            else if (words[i] == "--quit") { Shutdown(); return; }
            else if (words[i] == "--raise") Here.Shell.Raise();
            // Which account the next word is for (JumpLists).
            else if (words[i] == "--as" && next is not null) { of = Here.Accounts.Named(next); i++; }
            else if (words[i] == "--chat" && next is not null) { Here.Shell.Raise(); Here.Shell.OpenChat(next, of); i++; }
            else if (words[i] == "--go" && next is not null && (next == "new" || SettingsAt.Of(next) is not null)) { Here.Shell.Raise(); Here.Shell.Go(next); i++; }
            else if (words[i] == "--shots") i++;
            else if (words[i] != "--send" && !words[i].StartsWith('-') && File.Exists(words[i])) files.Add(Path.GetFullPath(words[i]));
        }
        if (files.Count > 0) SendFiles.Take(files);
    }

    private void Locks(object s, SessionSwitchEventArgs e)
    {
        if (!Desk.Switched(e.Reason)) return;
        Dispatcher.BeginInvoke(() => { Here.Hub.Attention.Look(); if (e.Reason is SessionSwitchReason.SessionLock or SessionSwitchReason.SessionUnlock) foreach (var pc in Here.Pcs.All) _ = pc.Register(); });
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
            Here.Accounts.Asleep();
            await Task.Delay(2000);
            Online();
            if (!Here.Repo.SignedIn) return;
            Here.Accounts.Awake();
            await Here.Repo.Load();
        });
    }

    protected override void OnExit(ExitEventArgs e)
    {
        _over = true;
        Program.Ends();
        _ends.Cancel();
        SystemEvents.SessionSwitch -= Locks;
        SystemEvents.PowerModeChanged -= Wakes;
        Here.Pcs.Stop();
        // A call that is on is left, and its camera is off, and Beetle knows that nobody is here, before it is gone; not for longer than two seconds.
        var f = new DispatcherFrame();
        Task.WhenAny(Task.WhenAll(Here.Calls.Close(), Here.Repo.SignedIn ? Here.Hub.Attention.Leave() : Task.CompletedTask, Here.Hub.Measure.Leave()), Task.Delay(2000)).ContinueWith(_ => f.Continue = false, TaskScheduler.Default);
        Dispatcher.PushFrame(f);
        Here.Accounts.Dispose();
        if (Shots is null) _mark.Ends();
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
    /// <param name="link">What is sent.</param>
    /// <param name="by">The account it was opened with.</param>
    public static void Link(string link, Hub by)
    {
        Here.Shell.Raise();
        ISheet s = null!;
        s = Here.Shell.Sheet("Send in a chat", Chats(by, (of, key) =>
        {
            s.Close();
            Here.Shell.OpenChat(key, of);
            of.Chats.Of(key).AddLink(link);
        }));
    }

    /// <summary>The chats one can send to. With several accounts, which of them it goes out from stands above, and can be changed.</summary>
    private static FrameworkElement Chats(Hub of, Action<Hub, string> chosen)
    {
        var list = new Border();
        void Show() => list.Child = Talk.Pickers.People(q => Task.FromResult(Acts.ForwardTargets(of.Repo.Items, q).Select(i => (i.Key, i.Who with { Name = i.Name }, "")).ToList()), [], p => { if (p.LastOrDefault().Id is { Length: > 0 } key) chosen(of, key); else chosen(of, ""); });
        Show();
        return Col(12, AccountsHere.Chooser(of, h => { of = h; chosen(h, ""); Show(); }), list);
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
        var (by, chosen) = (Here.Hub, "");
        var go = Btn("Add to the chat", Kind.Primary).Id("add-files");
        go.IsEnabled = false;
        go.Click += (_, _) =>
        {
            var all = Waiting.ToList();
            _sheet?.Close();
            Here.Shell.OpenChat(chosen, by);
            var c = by.Chats.Of(chosen);
            foreach (var f in all) c.Attach(f);
        };
        var names = Waiting.Select(Path.GetFileName).OfType<string>().ToList();
        _sheet = Here.Shell.Sheet(names.Count == 1 ? names[0] : Words.Count(names.Count, "file"), Col(12, Chats(by, (of, key) => { (by, chosen) = (of, key); go.IsEnabled = key.Length > 0; }), go), closed: Waiting.Clear);
    }
}
