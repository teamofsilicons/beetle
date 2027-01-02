using System.Diagnostics;
using System.Text.RegularExpressions;
using static Beetle.App.Tests.TerminalTests;

namespace Beetle.App.Tests;

/// <summary>
/// Another process that runs a silicon's things as Beetle does, with Beetle's own code, so that it can be killed:
/// `dotnet Beetle.App.Tests.dll hold`. Everything it holds is said in a file beside its room.
/// </summary>
public static class Hold
{
    public static int Main(string[] args)
    {
        if (args is not ["hold", var room]) return 0;
        var at = Pc.One.Folder("held");
        var shown = new Term(at);
        shown.Idle(60);
        shown.Type(Server(at) + "\r");
        var hidden = new Going(Pc.Launch("$c = Start-Process ping -ArgumentList '-n','600','127.0.0.1' -WindowStyle Hidden -PassThru; \"child $($c.Id).\"\n" + Server(at), at));
        var a = ServerOf(() => shown.Out);
        var b = ServerOf(() => hidden.Out);
        var child = int.Parse(Regex.Match(hidden.Out, @"child (\d+)\.").Groups[1].Value);
        File.WriteAllText(Path.Combine(room, "holds.tmp"), $"{a.Id} {a.Port} {b.Id} {b.Port} {child}");
        File.Move(Path.Combine(room, "holds.tmp"), Path.Combine(room, "holds"));
        for (var i = 0; i < 1200; i++) { if (File.Exists(Path.Combine(room, "crash"))) Environment.FailFast("as the test asked"); Thread.Sleep(100); }
        return 1;
    }
}

[Faults]
public class HardTests
{
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void Nothing_is_left_when_Beetle_is_killed_or_crashes(bool crashes)
    {
        var room = Pc.One.Folder("hold-" + crashes);
        var dotnet = Path.GetFullPath(Path.Combine(System.Runtime.InteropServices.RuntimeEnvironment.GetRuntimeDirectory(), "..", "..", "..", "dotnet.exe"));
        var how = new ProcessStartInfo(dotnet) { UseShellExecute = false, CreateNoWindow = true, ArgumentList = { "exec", typeof(Hold).Assembly.Location, "hold", room } };
        how.Environment["BEETLE_TEST_ROOM"] = room;
        using var beetle = Process.Start(how)!;
        try
        {
            var said = Path.Combine(room, "holds");
            for (var i = 0; i < 900 && !File.Exists(said) && !beetle.HasExited; i++) Thread.Sleep(100);
            Assert.True(File.Exists(said), "It never held anything.");
            var n = File.ReadAllText(said).Split(' ').Select(int.Parse).ToArray();
            // Those that draw the terminal are Beetle's own children, not the terminal's.
            var all = new List<int> { n[0], n[2], n[4] };
            all.AddRange(ChildrenOf(beetle.Id));
            Assert.True(all.Count > 4, string.Join(' ', all));
            Assert.All(all, id => Assert.True(Runs(id)));
            Assert.Equal("hello", Get(n[1]));
            Assert.Equal("hello", Get(n[3]));

            if (crashes) File.WriteAllText(Path.Combine(room, "crash"), ""); else beetle.Kill(entireProcessTree: false);
            Assert.True(beetle.WaitForExit(60_000));
            var w = Stopwatch.StartNew();
            Assert.True(Gone(all, 15), "Left: " + string.Join(' ', all.Where(Runs)));
            Assert.True(w.Elapsed < TimeSpan.FromSeconds(10), $"{w.Elapsed}");
            Assert.Null(Get(n[1]));
            Assert.Null(Get(n[3]));
        }
        finally { if (!beetle.HasExited) beetle.Kill(); }
    }

    private static List<int> ChildrenOf(int id)
    {
        using var p = Process.Start(new ProcessStartInfo("powershell.exe") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, ArgumentList = { "-NoProfile", "-Command", $"Get-CimInstance Win32_Process -Filter 'ParentProcessId={id}' | ForEach-Object ProcessId" } })!;
        var o = p.StandardOutput.ReadToEnd();
        p.WaitForExit();
        return o.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).Select(int.Parse).ToList();
    }

    private const int Much = 100 << 20;
    private static string Big()
    {
        var f = Path.Combine(Pc.One.Room, "big.txt");
        if (File.Exists(f)) return f;
        var line = System.Text.Encoding.ASCII.GetBytes(new string('x', 98) + "\r\n");
        using var s = File.Create(f);
        for (var i = 0; i < Much / 100; i++) s.Write(line);
        return f;
    }

    [Fact]
    public void A_hundred_megabytes_come_through_and_little_is_kept()
    {
        var big = Big();
        var log = new OutputLog();
        var done = new TaskCompletionSource<int>();
        var before = GC.GetTotalMemory(true);
        var run = Running.Start(Pc.Launch($"type \"{big}\"", shell: "cmd"), log.Add, done.SetResult);
        try { Assert.True(done.Task.Wait(TimeSpan.FromSeconds(120)), $"{log.End} came"); } finally { run.Kill(); }
        Assert.Equal(0, done.Task.Result);
        Assert.Equal(new FileInfo(big).Length, log.End);
        Assert.InRange(log.End - log.Start, 1, 3 << 20);
        Assert.True(GC.GetTotalMemory(true) - before < 30 << 20);
    }

    [Fact]
    public void A_terminal_that_prints_without_end_can_be_stopped_and_used_again()
    {
        var big = Big();
        using var t = new Term(Pc.One.Room, "cmd");
        t.Idle();
        var before = GC.GetTotalMemory(true);
        t.Type($"for /l %i in (1,1,100) do @type \"{big}\"\r");
        Assert.True(t.Until(i => i.Output.End > 5 << 20, 60), $"{t.It.Output.End} came");
        Assert.True(t.Until(i => i.Busy == true, 3), $"busy {t.It.Busy}");
        Assert.InRange(t.It.Output.End - t.It.Output.Start, 1, 3 << 20);
        Assert.True(GC.GetTotalMemory(true) - before < 60 << 20);
        t.Type("\x03");
        t.Idle(20);
        t.Type("echo still%OS%here\r");
        Assert.True(t.Until(_ => t.Out.Contains("stillWindows_NThere"), 10), t.Out[^Math.Min(400, t.Out.Length)..]);
    }
}
