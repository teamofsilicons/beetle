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
