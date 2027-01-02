global using System.IO;
global using Beetle.App.Sys;
global using Beetle.Core;
global using Beetle.Core.Computer;
global using Xunit;
using System.Text;
using System.Windows;
using System.Windows.Threading;

// One at a time: they share a desktop, a keyboard and a clipboard.
[assembly: CollectionBehavior(DisableTestParallelization = true)]

namespace Beetle.App.Tests;

/// <summary>Beetle's own folder, closed to silicons' programs as at a real start, and a thread for windows.</summary>
public sealed class Pc : IDisposable
{
    public static Pc One { get; } = new();
    public Places Places { get; }
    public string Room { get; } = Directory.CreateDirectory(Environment.GetEnvironmentVariable("BEETLE_TEST_ROOM") ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "beetle-test-" + Guid.NewGuid().ToString("N")[..8])).FullName;
    public Dispatcher On { get; }

    private Pc()
    {
        Assert.False(Elevation.On, "These run as an ordinary account: as administrator Beetle runs nothing, and that is all there would be to see.");
        Places = new Places(Path.Combine(Room, "Beetle"));
        File.WriteAllText(Path.Combine(Places.Private, "secret.txt"), "the sign-in");
        Fence.Close(Places);
        Assert.Null(Fence.Broken);
        Dispatcher? on = null;
        var ready = new ManualResetEventSlim();
        var t = new Thread(() =>
        {
            var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
            app.Resources.MergedDictionaries.Add(new ResourceDictionary { Source = new Uri("/Beetle;component/Ui/Styles.xaml", UriKind.Relative) });
            // One fault in a window is the fault of the test it comes in, and the others go on.
            app.DispatcherUnhandledException += (_, x) => { Faults.Add(x.Exception); x.Handled = true; };
            on = Dispatcher.CurrentDispatcher;
            ready.Set();
            Dispatcher.Run();
        }) { IsBackground = true };
        t.SetApartmentState(ApartmentState.STA);
        t.Start();
        Assert.True(ready.Wait(20_000));
        On = on!;
        AppDomain.CurrentDomain.ProcessExit += (_, _) => Dispose();
    }

    public void Dispose() { Fence.LetGo(); try { Directory.Delete(Room, true); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { } }

    /// <summary>Puts something on the clipboard as an app does. Whoever looks at it at that moment holds it, so it is tried again.</summary>
    public static void Copy(Func<System.Windows.DataObject> what)
    {
        for (var n = 0; ; n++)
        {
            try { One.On.Invoke(() => System.Windows.Clipboard.SetDataObject(what(), true)); return; }
            catch (System.Runtime.InteropServices.COMException) when (n < 20) { Thread.Sleep(200); }
        }
    }

    /// <summary>
    /// Takes something out of a window, or the window away, and is done once all that was in it was told so: that comes a
    /// moment later, and it then lets go of the Beetle it listened to, which has to be there still.
    /// </summary>
    public static async Task Left(System.Windows.FrameworkElement what, Action leave)
    {
        var gone = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        what.Unloaded += (_, _) => gone.TrySetResult();
        var there = what.IsLoaded;
        leave();
        if (there) await Task.WhenAny(gone.Task, Task.Delay(3000));
        await System.Windows.Threading.Dispatcher.Yield(System.Windows.Threading.DispatcherPriority.ContextIdle);
    }

    public string Folder(string name) => Directory.CreateDirectory(Path.Combine(Room, name)).FullName;

    public static Launch Launch(string? command, string? cwd = null, string[]? confine = null, string shell = "powershell", string? stdin = null, bool reaches = false)
    {
        var env = Environment.GetEnvironmentVariables().Cast<System.Collections.DictionaryEntry>().Select(e => new KeyValuePair<string, string>((string)e.Key, (string?)e.Value ?? ""));
        return new Launch(WindowsPc.Path_(shell)!, command, stdin, cwd ?? One.Room, confine, SafeEnvironment.For(env, []), command is null) { Reaches = reaches };
    }

    public static (string Out, int Code) Run(string command, string? cwd = null, string[]? confine = null, string shell = "powershell", string? stdin = null, bool reaches = false, int seconds = 90)
    {
        using var p = new Going(Launch(command, cwd, confine, shell, stdin, reaches));
        Assert.True(p.Done.Task.Wait(TimeSpan.FromSeconds(seconds)), "It did not end. So far: " + p.Out);
        return (p.Out, p.Done.Task.Result);
    }
}

/// <summary>What went wrong in a window while nobody waited for it. The test it came in fails by it, with all it says.</summary>
[AttributeUsage(AttributeTargets.Class)]
public sealed class FaultsAttribute : Xunit.Sdk.BeforeAfterTestAttribute
{
    public override void After(System.Reflection.MethodInfo of) => Faults.Say(of.Name);
}
public static class Faults
{
    private static readonly List<Exception> All = [];
    public static void Add(Exception e) { lock (All) All.Add(e); }
    public static void Say(string where)
    {
        List<Exception> now;
        lock (All) { now = [.. All]; All.Clear(); }
        if (now.Count > 0) Assert.Fail($"In a window, during {where}:\n{string.Join("\n\n", now)}");
    }
}

public sealed class Going : IDisposable
{
    private readonly StringBuilder _out = new();
    public TaskCompletionSource<int> Done { get; } = new();
    public IRunning It { get; }
    public string Out { get { lock (_out) return _out.ToString(); } }
    public Going(Launch l) { _ = Pc.One; It = Running.Start(l, s => { lock (_out) _out.Append(s); }, Done.SetResult); }
    public bool Until(string words, int seconds = 30) { for (var i = 0; i < seconds * 10; i++) { if (Runner.Plain(Out).Contains(words)) return true; Thread.Sleep(100); } return false; }
    public void Dispose() => It.Kill();
}

/// <summary>
/// Beetle's parts as the app itself has them, with a stand-in for its server: who is signed in, and this PC as each has it.
/// What was there before is there again after.
/// </summary>
public sealed class Stage : IDisposable
{
    public const string At = "http://127.0.0.1:9";
    private readonly (Accounts, Computers, Calls, Updates, Views.Shell) _was = (Here.Accounts, Here.Pcs, Here.Calls, Here.Updates, Here.Shell);
    public Accounts Accounts { get; }
    public Computers Pcs { get; }
    public Hub Hub => Accounts.Now;

    /// <param name="name">What its folder is called.</param>
    /// <param name="server">What answers in the server's place.</param>
    /// <param name="who">Who is signed in, the one in use first. Nobody named: c:ana, as "sid-1".</param>
    public Stage(string name, System.Net.Http.HttpMessageHandler server, params SignIn[] who)
    {
        var places = new Places(Pc.One.Folder($"{name}-{Guid.NewGuid().ToString("N")[..6]}"));
        var seal = new DpapiSeal();
        var list = new SignIns(places, seal);
        foreach (var s in who.Length == 0 ? [new SignIn(At, "sid-1", "c:ana")] : who) list.Put(s, s == who.FirstOrDefault() || who.Length == 0);
        Accounts = Here.Accounts = new Accounts(places, seal, At, "test", server);
        var (facts, folders) = (new PcFacts(), new Folders(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), [places.Root]));
        Pcs = Here.Pcs = new Computers(Accounts, (h, may) => new PcLink(h, facts, new WindowsPc(), folders, () => false, "1.0", 1, may));
    }

    public void Dispose()
    {
        Pcs.Dispose();
        (Here.Accounts, Here.Pcs, Here.Calls, Here.Updates, Here.Shell) = _was;
        Accounts.Dispose();
    }
}
