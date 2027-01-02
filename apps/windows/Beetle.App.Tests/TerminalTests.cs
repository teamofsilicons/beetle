using System.Diagnostics;
using System.Net.Http;
using System.Text.RegularExpressions;

namespace Beetle.App.Tests;

/// <summary>A terminal as Beetle itself opens one, looked at the way a silicon and the page look at it.</summary>
public sealed class Term : IDisposable
{
    private static Runner Make(string root)
    {
        var hub = new Hub(new Places(root), new DpapiSeal(), "http://127.0.0.1:9");
        var folders = new Folders(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), []);
        var may = new Permissions(hub.Places, new DpapiSeal());
        return new Runner(hub.Api, may, new Gate(may, folders, () => Elevation.On), folders, new JobLog(hub.Places), new WindowsPc(), "win-test");
    }

    private readonly Runner _run;
    public Item It { get; }
    public Term(string cwd, string shell = "powershell") => (_run, It) = Pc.One.On.Invoke(() => { var r = Make(Path.Combine(Pc.One.Room, "own-" + Guid.NewGuid().ToString("N")[..6])); return (r, r.OpenOwn(shell, cwd)); });
    public string Out => Runner.Plain(It.Output.All());
    public void Type(string text) => Pc.One.On.Invoke(() => _run.Type(It, text));
    public void Stop() => Pc.One.On.Invoke(() => _run.StopIt(It));
    public bool Until(Func<Item, bool> so, int seconds = 30) { for (var i = 0; i < seconds * 20; i++) { if (Pc.One.On.Invoke(() => so(It))) return true; Thread.Sleep(50); } return false; }
    /// <summary>The shell waits for a command again.</summary>
    public void Idle(int seconds = 30) => Assert.True(Until(i => i.Busy == false, seconds), $"busy {It.Busy}, runs {It.Program}: {Out}");
    public string Said => $"busy {It.Busy}, waiting {It.Waiting}, secret {It.Secret}, runs {It.Program}: {Out}";
    public void Dispose() => Pc.One.On.Invoke(_run.CloseAll);
}

[Faults]
public class TerminalTests
{
    internal static string Q(string path) => "'" + path.Replace("'", "''") + "'";
    internal static bool Runs(int id) { try { using var p = Process.GetProcessById(id); return !p.HasExited; } catch (Exception e) when (e is ArgumentException or InvalidOperationException) { return false; } }
    internal static bool Gone(IEnumerable<int> ids, int seconds = 10) { var all = ids.ToList(); for (var i = 0; i < seconds * 10; i++) { if (!all.Any(Runs)) return true; Thread.Sleep(100); } return false; }

    /// <summary>A small web server, as a script: it says its own number and its port, and answers until it is ended.</summary>
    internal static string Server(string folder)
    {
        var f = Path.Combine(folder, "server.ps1");
        File.WriteAllText(f, """
            $l = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0); $l.Start()
            "server $PID at $($l.LocalEndpoint.Port)."
            while ($true) {
              $c = $l.AcceptTcpClient(); $s = $c.GetStream(); $in = New-Object byte[] 4096; $null = $s.Read($in, 0, 4096)
              $b = [Text.Encoding]::ASCII.GetBytes("HTTP/1.1 200 OK`r`nContent-Length: 5`r`nConnection: close`r`n`r`nhello")
              $s.Write($b, 0, $b.Length); $c.Close()
            }
            """);
        return $"powershell -NoProfile -ExecutionPolicy Bypass -File {Q(f)}";
    }

    internal static (int Id, int Port) ServerOf(Func<string> output)
    {
        for (var i = 0; i < 300; i++) { if (Regex.Match(output(), @"server (\d+) at (\d+)\.") is { Success: true } m) return (int.Parse(m.Groups[1].Value), int.Parse(m.Groups[2].Value)); Thread.Sleep(100); }
        throw new Xunit.Sdk.XunitException("No server: " + output());
    }

    internal static string? Get(int port)
    {
        using var h = new HttpClient { Timeout = TimeSpan.FromSeconds(5) };
        try { return h.GetStringAsync($"http://127.0.0.1:{port}/").GetAwaiter().GetResult(); } catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { return null; }
    }

    [Fact]
    public void It_knows_when_the_shell_waits_and_when_something_runs()
    {
        using var t = new Term(Pc.One.Room);
        t.Idle();
        t.Type("ping -n 60 127.0.0.1\r");
        Assert.True(t.Until(i => i.Busy == true && "ping".Equals(i.Program, StringComparison.OrdinalIgnoreCase)), t.Said);
        Assert.False(t.It.Waiting);
        t.Type("\x03");
        t.Idle();
        // The shell's own work starts no program, and is work all the same.
        t.Type("Start-Sleep 3; 'sl' + 'ept'\r");
        Assert.True(t.Until(i => i.Busy == true, 2), t.Said);
        t.Idle();
        Assert.Contains("slept", t.Out);
        // What it left running in the background does not make the shell busy.
        t.Type("$null = Start-Process ping -ArgumentList '-n','60','127.0.0.1' -WindowStyle Hidden -PassThru\r");
        t.Idle();
    }

    [Fact]
    public void A_program_that_asks_gets_its_answer()
    {
        using var t = new Term(Pc.One.Room);
        t.Idle();
        t.Type("cmd /v:on /c 'set /p n=Your name? && echo hello-!n!'\r");
        Assert.True(t.Until(i => i.Waiting && i.Busy == true), t.Said);
        Assert.False(t.It.Secret);
        t.Type("Ana\r");
        t.Idle();
        Assert.Contains("hello-Ana", t.Out);
        t.Type("'got-' + (Read-Host 'Which one')\r");
        Assert.True(t.Until(i => i.Waiting && i.Busy == true), t.Said);
        t.Type("two\r");
        t.Idle();
        Assert.Contains("got-two", t.Out);
    }

    [Theory]
    [InlineData("$null = Read-Host -AsSecureString 'Password'")]          // the shell itself, which hides it
    [InlineData("cmd /c 'set /p x=Enter passphrase for key: '")]          // a program, which does not: the words are all there is
    public void A_question_for_a_password_is_the_persons(string asks)
    {
        using var t = new Term(Pc.One.Room);
        t.Idle();
        t.Type(asks + "\r");
        Assert.True(t.Until(i => i.Secret), t.Said);
        Assert.True(t.It.Busy);
        t.Type("a b c\r");
        t.Idle();
        Assert.False(t.It.Secret);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void Git_clones(bool low)
    {
        var into = Pc.One.Folder("clone-" + low);
        using var p = new Going(Pc.Launch(null, into, low ? [into] : null));
        Assert.True(p.Until("PS "), p.Out);
        p.It.Write("git clone https://github.com/octocat/Hello-World.git one; \"ended $LASTEXITCODE\"\r");
        Assert.True(p.Until("ended 0", 90), p.Out);
        Assert.True(File.Exists(Path.Combine(into, "one", "README")), p.Out);
        p.It.Write("Set-Content one/new.txt x; git -C one status --short; \"ended $LASTEXITCODE again\"\r");
        Assert.True(p.Until("ended 0 again"), p.Out);
        Assert.Contains("?? new.txt", Runner.Plain(p.Out));
    }

    [Fact]
    public void A_server_goes_on_until_its_terminal_is_closed()
    {
        var at = Pc.One.Folder("server");
        using var t = new Term(at);
        t.Idle();
        t.Type(Server(at) + "\r");
        var (id, port) = ServerOf(() => t.Out);
        for (var i = 0; i < 3; i++) { Assert.Equal("hello", Get(port)); Thread.Sleep(1500); }
        Assert.True(t.Until(i => i.Busy == true && "powershell".Equals(i.Program, StringComparison.OrdinalIgnoreCase)), t.Said);
        Assert.False(t.It.Waiting);
        t.Stop();
        Assert.True(Gone([id]));
        Assert.Null(Get(port));
    }

    [Fact]
    public void A_program_deaf_to_ctrl_c_ends_with_its_terminal()
    {
        var deaf = Path.Combine(Pc.One.Folder("deaf"), "deaf.ps1");
        File.WriteAllText(deaf, "[Console]::TreatControlCAsInput = $true\n\"deaf $PID.\"\nwhile ($true) { Start-Sleep -Milliseconds 200 }");
        using var t = new Term(Pc.One.Room);
        t.Idle();
        t.Type($"powershell -NoProfile -ExecutionPolicy Bypass -File {Q(deaf)}\r");
        Assert.True(t.Until(_ => Regex.IsMatch(t.Out, @"deaf \d+\.")), t.Said);
        var id = int.Parse(Regex.Match(t.Out, @"deaf (\d+)\.").Groups[1].Value);
        for (var i = 0; i < 3; i++) { t.Type("\x03"); Thread.Sleep(500); }
        Assert.True(Runs(id), "It heard: " + t.Out);
        var w = Stopwatch.StartNew();
        t.Stop();
        Assert.True(Gone([id]) && w.Elapsed < TimeSpan.FromSeconds(6), $"{w.Elapsed}");
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void What_a_terminal_left_running_ends_when_it_closes(bool byItself)
    {
        using var t = new Term(Pc.One.Room);
        t.Idle();
        // One that lost its parent as well: only being held together finds it.
        t.Type("$a = Start-Process ping -ArgumentList '-n','300','127.0.0.1' -WindowStyle Hidden -PassThru; $b = cmd /c 'powershell -NoProfile -Command \"(Start-Process ping -ArgumentList ''-n 300 127.0.0.1'' -WindowStyle Hidden -PassThru).Id\"'; \"left $($a.Id) and $b.\"\r");
        Assert.True(t.Until(_ => Regex.IsMatch(t.Out, @"left \d+ and \d+\.")), t.Said);
        var m = Regex.Match(t.Out, @"left (\d+) and (\d+)\.");
        int[] left = [int.Parse(m.Groups[1].Value), int.Parse(m.Groups[2].Value)];
        Assert.All(left, id => Assert.True(Runs(id)));
        if (byItself) t.Type("exit\r"); else t.Stop();
        Assert.True(t.Until(i => i.Over), t.Said);
        Assert.True(Gone(left));
    }
}
