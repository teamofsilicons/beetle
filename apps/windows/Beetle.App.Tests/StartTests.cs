using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Windows;

namespace Beetle.App.Tests;

/// <summary>
/// Beetle's own program, started as a click on its button starts it, with its own folder and no server: one click has to bring
/// the window, whatever Beetle was doing. Only on a build machine (BEETLE_PROOF): a start also claims Beetle's links.
/// </summary>
[Faults]
public class StartTests
{
    private delegate bool Each(IntPtr hwnd, IntPtr more);
    [DllImport("user32.dll")] private static extern bool EnumWindows(Each each, IntPtr more);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out int process);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool IsZoomed(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr hwnd, int how);
    [DllImport("user32.dll")] private static extern bool PostMessageW(IntPtr hwnd, uint msg, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hwnd, out RECT r);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowTextW(IntPtr hwnd, [Out] char[] to, int most);
    [StructLayout(LayoutKind.Sequential)] private struct RECT { public int Left, Top, Right, Bottom; }

    private static bool Skips => Environment.GetEnvironmentVariable("BEETLE_PROOF") is not { Length: > 0 };

    /// <summary>One person's Beetle: a folder of its own, so it has nothing to do with any other.</summary>
    private sealed class Person : IDisposable
    {
        private readonly string _home = Pc.One.Folder("start-" + Guid.NewGuid().ToString("N")[..6]);
        private readonly List<Process> _all = [];

        public Process Clicks(params string[] words)
        {
            var dotnet = Path.GetFullPath(Path.Combine(RuntimeEnvironment.GetRuntimeDirectory(), "..", "..", "..", "dotnet.exe"));
            var how = new ProcessStartInfo(dotnet) { UseShellExecute = false, CreateNoWindow = true };
            foreach (var a in (string[])["exec", Path.Combine(AppContext.BaseDirectory, "Beetle.dll"), .. words]) how.ArgumentList.Add(a);
            how.Environment["BEETLE_HOME"] = _home;
            how.Environment["BEETLE_SERVER"] = "http://127.0.0.1:9";
            var p = Process.Start(how)!;
            _all.Add(p);
            return p;
        }

        public void Was(string json) => new Prefs(new Places(_home))["window"] = J.Parse(json)!;

        public void Dispose() { foreach (var p in _all) { try { p.Kill(true); p.WaitForExit(10_000); } catch (InvalidOperationException) { } p.Dispose(); } }
    }

    private static List<IntPtr> Windows(Process p)
    {
        var all = new List<IntPtr>();
        EnumWindows((h, _) => { if (GetWindowThreadProcessId(h, out var of) != 0 && of == p.Id && IsWindowVisible(h) && GetWindowRect(h, out var r) && r.Right > r.Left) all.Add(h); return true; }, 0);
        return all;
    }
    private static string Title(IntPtr h) { var b = new char[200]; return new string(b, 0, GetWindowTextW(h, b, b.Length)); }
    private static IntPtr Main(Process p) => Windows(p).FirstOrDefault(h => Title(h) == "Beetle");
    private static bool Until(Func<bool> so, int seconds = 60) { for (var w = Stopwatch.StartNew(); w.Elapsed.TotalSeconds < seconds; Thread.Sleep(20)) if (so()) return true; return false; }
    private static IntPtr Up(Process p) { Assert.True(Until(() => Main(p) != 0 && !IsIconic(Main(p))), "Its window never came." + (p.HasExited ? $" It ended with {p.ExitCode}." : "")); return Main(p); }
    private static void Left(Process p) { Assert.True(p.WaitForExit(30_000), "The second one stayed."); Assert.Equal(0, p.ExitCode); }

    [Fact]
    public void The_first_click_shows_something_at_once_and_then_the_window()
    {
        if (Skips) return;
        using var me = new Person();
        var w = Stopwatch.StartNew();
        var p = me.Clicks();
        Assert.True(Until(() => Windows(p).Count > 0), "Nothing came.");
        var first = w.ElapsedMilliseconds;
        var h = Up(p);
        Proof.Note("A first start, from the click", $"something on the screen after {first} ms, the window after {w.ElapsedMilliseconds} ms, in front: {Until(() => GetForegroundWindow() == h, 3)}");
        Assert.True(Until(() => Windows(p).Count == 1, 10), "The beetle stayed over the window.");
    }

    [Fact]
    public void A_click_brings_back_one_that_is_minimised_or_behind_others()
    {
        if (Skips) return;
        using var me = new Person();
        var p = me.Clicks();
        var h = Up(p);
        ShowWindow(h, 6);
        Assert.True(Until(() => IsIconic(h), 10));
        Left(me.Clicks());
        Assert.False(IsIconic(h));

        // Over the whole screen, it comes back over the whole screen.
        ShowWindow(h, 3);
        Assert.True(Until(() => IsZoomed(h), 10));
        ShowWindow(h, 6);
        Assert.True(Until(() => IsIconic(h), 10));
        Left(me.Clicks());
        Assert.True(IsZoomed(h));

        Window over = null!;
        IntPtr Over() => Pc.One.On.Invoke(() => new System.Windows.Interop.WindowInteropHelper(over).Handle);
        Pc.One.On.Invoke(() => { over = new Window { Title = "over it", WindowState = WindowState.Maximized }; over.Show(); over.Activate(); });
        try
        {
            var o = Over();
            Assert.True(Until(() => Above(o, h), 10), "The other window never was over it.");
            Left(me.Clicks());
            Assert.True(Until(() => Above(h, o), 5), "It stayed behind the other window.");
        }
        finally { Pc.One.On.Invoke(over.Close); }
        Assert.False(p.HasExited);
    }
    /// <summary>Windows are told from the one in front to the one at the back.</summary>
    private static bool Above(IntPtr a, IntPtr b) { var all = new List<IntPtr>(); EnumWindows((h, _) => { all.Add(h); return true; }, 0); return all.IndexOf(a) is >= 0 and var i && i < all.IndexOf(b); }

    [Fact]
    public void A_click_just_after_it_was_closed_opens_it_again()
    {
        if (Skips) return;
        using var me = new Person();
        var a = me.Clicks();
        PostMessageW(Up(a), 0x10, 0, 0);
        Assert.True(Until(() => Main(a) == 0, 10), "It didn't close.");
        var b = me.Clicks();
        Up(b);
        Assert.True(a.WaitForExit(10_000));
        Assert.False(b.HasExited);
    }

    [Fact]
    public void Clicks_while_it_starts_make_one_window_and_leave_it_up()
    {
        if (Skips) return;
        using var me = new Person();
        var all = Enumerable.Range(0, 3).Select(_ => { var p = me.Clicks(); Thread.Sleep(150); return p; }).ToList();
        Assert.True(Until(() => all.Count(p => p.HasExited) == 2), $"{all.Count(p => !p.HasExited)} of them run.");
        var h = Up(all.Single(p => !p.HasExited));
        Thread.Sleep(500);
        Assert.False(IsIconic(h));
    }

    [Theory]
    [InlineData("""{"w":900,"h":640,"max":false}""", false)]
    [InlineData("""{"w":900,"h":640,"max":true}""", true)]
    public void Started_with_Windows_it_waits_in_the_taskbar_and_the_first_click_opens_it_where_it_was(string was, bool whole)
    {
        if (Skips) return;
        using var me = new Person();
        me.Was(was);
        var p = me.Clicks("--quiet");
        Assert.True(Until(() => Main(p) != 0), "It isn't in the taskbar.");
        var h = Main(p);
        Assert.True(IsIconic(h));
        Assert.Single(Windows(p));
        Left(me.Clicks());
        Assert.False(IsIconic(h));
        Assert.True(Until(() => IsZoomed(h) == whole, 5));
        Assert.True(GetWindowRect(h, out var r) && r.Right > 200 && r.Bottom > 200 && r.Left > -200 && r.Top > -200, "It is off the screen.");
    }
}
