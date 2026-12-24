using System.Diagnostics;

namespace Beetle.App.Tests;

public class FenceTests
{
    private static string Q(string path) => "'" + path.Replace("'", "''") + "'";

    [Fact]
    public void A_command_says_what_it_says_and_ends_as_it_ends()
    {
        var (o, code) = Pc.Run("Write-Output 'héllo ✓ \"quoted\" back\\slash'; cmd /c exit 7");
        Assert.Contains("héllo ✓ \"quoted\" back\\slash", o);
        Assert.Equal(7, code);
        Assert.Equal(0, Pc.Run("Get-ChildItem | Out-Null").Code);
        Assert.Equal(1, Pc.Run("throw 'no'").Code);
        Assert.Equal(3, Pc.Run("exit 3").Code);
        Assert.Contains("two words", Pc.Run("echo two words", shell: "cmd").Out);
        Assert.Contains("from outside", Pc.Run("[Console]::In.ReadToEnd()", stdin: "from outside").Out);
    }

    [Fact]
    public void A_very_long_command_runs_as_well() => Assert.Contains("the end", Pc.Run("# " + new string('x', 60_000) + "\nWrite-Output 'the end'").Out);

    [Fact]
    public void It_is_no_administrator_and_has_no_privileges()
    {
        var (o, _) = Pc.Run("([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator); whoami /priv /fo csv");
        Assert.Contains("False", o);
        Assert.Equal(["SeChangeNotifyPrivilege"], System.Text.RegularExpressions.Regex.Matches(o, "Se\\w+Privilege").Select(m => m.Value).Distinct());
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void Beetles_own_folder_is_closed_to_it(bool low)
    {
        var p = Pc.One.Places;
        var secret = Path.Combine(p.Private, "secret.txt");
        string[]? confine = low ? [Pc.One.Folder("picked")] : null;
        foreach (var c in new[] { $"Get-Content {Q(secret)}", $"Get-ChildItem {Q(p.Private)}", $"Set-Content {Q(secret)} x", $"Add-Content {Q(Path.Combine(p.Private, "permissions"))} x", $"Remove-Item {Q(secret)} -Force", $"icacls {Q(p.Private)} /grant \"$env:USERNAME`:F\"", $"Rename-Item {Q(p.Private)} other", $"takeown /f {Q(p.Private)}" })
        {
            var (o, code) = Pc.Run("$ErrorActionPreference='Stop'\n" + c, confine: confine);
            Assert.True(code != 0, $"{c} went through: {o}");
            Assert.DoesNotContain("the sign-in", o);
        }
        // And is as it was, for Beetle itself.
        Assert.Equal("the sign-in", File.ReadAllText(secret));
        File.WriteAllText(Path.Combine(p.Private, "later.txt"), "x");
        var (o2, code2) = Pc.Run("$ErrorActionPreference='Stop'\nGet-Content " + Q(Path.Combine(p.Private, "later.txt")), confine: confine);
        Assert.True(code2 != 0, o2);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void Beetle_itself_cannot_be_stopped_or_read_by_it(bool low)
    {
        string[]? confine = low ? [Pc.One.Folder("picked")] : null;
        var me = Environment.ProcessId;
        Assert.NotEqual(0, Pc.Run($"$ErrorActionPreference='Stop'\nStop-Process -Id {me} -Force", confine: confine).Code);
        Assert.NotEqual(0, Pc.Run($"$ErrorActionPreference='Stop'\n(Get-Process -Id {me}).Modules | Out-Null; if (!(Get-Process -Id {me}).Handle) {{ exit 5 }}", confine: confine).Code);
        var open = "$ErrorActionPreference='Stop'\nAdd-Type -Namespace W -Name K -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern System.IntPtr OpenProcess(uint a, bool i, int p); [DllImport(\"kernel32.dll\")] public static extern System.IntPtr OpenThread(uint a, bool i, int t);'\n";
        Assert.Contains("[0]", Pc.Run(open + $"'[' + [W.K]::OpenProcess(0x10, $false, {me}) + ']'", confine: confine).Out);
        Assert.Contains("[0]", Pc.Run(open + $"'[' + [W.K]::OpenProcess(0x40000, $false, {me}) + ']'", confine: confine).Out);
        var thread = Process.GetCurrentProcess().Threads[0].Id;
        Assert.Contains("[0]", Pc.Run(open + $"'[' + [W.K]::OpenThread(0x10, $false, {thread}) + ']'", confine: confine).Out);
    }

    [Fact]
    public void Kept_to_folders_it_writes_there_and_nowhere_else()
    {
        var picked = Pc.One.Folder("picked");
        var outside = Pc.One.Folder("outside");
        // What was there before the folder was picked is open to it too.
        var old = Path.Combine(Directory.CreateDirectory(Path.Combine(picked, "deep", "er")).FullName, "old.txt");
        File.WriteAllText(old, "old");
        File.WriteAllText(Path.Combine(outside, "theirs.txt"), "theirs");
        string[] confine = [picked];

        var (o, code) = Pc.Run($"$ErrorActionPreference='Stop'\nSet-Content new.txt inside; Set-Content {Q(old)} changed; New-Item -ItemType Directory made | Out-Null; Set-Content made/x.txt y; 'fine'", picked, confine);
        Assert.True(code == 0, o);
        Assert.Equal("changed", File.ReadAllText(old).Trim());
        Assert.True(File.Exists(Path.Combine(picked, "made", "x.txt")));

        foreach (var c in new[] { $"Set-Content {Q(Path.Combine(outside, "new.txt"))} x", $"Set-Content {Q(Path.Combine(outside, "theirs.txt"))} x", $"Remove-Item {Q(Path.Combine(outside, "theirs.txt"))}", "Set-Content (Join-Path $env:USERPROFILE 'beetle-leak.txt') x", "Set-Content (Join-Path $env:APPDATA 'beetle-leak.txt') x", "Set-ItemProperty HKCU:\\Software -Name BeetleLeak -Value 1", $"cmd /c \"echo x> {Path.Combine(outside, "new.txt")}\"; if ($LASTEXITCODE) {{ throw 'no' }}" })
        {
            var r = Pc.Run("$ErrorActionPreference='Stop'\n" + c, picked, confine);
            Assert.True(r.Code != 0, $"{c} went through: {r.Out}");
        }
        Assert.Equal("theirs", File.ReadAllText(Path.Combine(outside, "theirs.txt")));
        Assert.False(File.Exists(Path.Combine(outside, "new.txt")));
        // It can look around, as the page says, and has a place for passing files.
        Assert.Contains("theirs", Pc.Run($"Get-Content {Q(Path.Combine(outside, "theirs.txt"))}", picked, confine).Out);
        Assert.Equal(0, Pc.Run("$ErrorActionPreference='Stop'\n$f = New-TemporaryFile; Set-Content $f x; Remove-Item $f", picked, confine).Code);
        Assert.EndsWith(";;;LW)", Fence.LabelOf(picked));
        Assert.DoesNotContain("LW", Fence.LabelOf(outside) ?? "");
    }

    [Fact]
    public void Linux_is_not_kept_to_folders_and_so_does_not_start() =>
        Assert.Contains("WSL", Assert.Throws<PcException>(() => new Going(new Launch(@"C:\Windows\System32\wsl.exe", "ls", null, Pc.One.Room, [Pc.One.Folder("picked")], new Dictionary<string, string>(), false))).Message);

    [Fact]
    public void Stopping_ends_all_it_started()
    {
        using var p = new Going(Pc.Launch("$c = Start-Process ping -ArgumentList '-n','120','127.0.0.1' -PassThru -WindowStyle Hidden; \"child $($c.Id)\"; Start-Sleep 120"));
        Assert.True(p.Until("child "), p.Out);
        Thread.Sleep(300);
        var child = int.Parse(System.Text.RegularExpressions.Regex.Match(p.Out, "child (\\d+)").Groups[1].Value);
        Assert.False(Process.GetProcessById(child).HasExited);
        var w = Stopwatch.StartNew();
        p.It.Kill();
        Assert.True(p.Done.Task.Wait(8000));
        Assert.True(w.ElapsedMilliseconds < 6000);
        Assert.Throws<ArgumentException>(() => Process.GetProcessById(child));
    }

    [Fact]
    public void What_a_command_leaves_running_ends_with_it()
    {
        var (o, _) = Pc.Run("$c = Start-Process ping -ArgumentList '-n','120','127.0.0.1' -PassThru -WindowStyle Hidden; \"child $($c.Id)\"");
        var child = int.Parse(System.Text.RegularExpressions.Regex.Match(o, "child (\\d+)").Groups[1].Value);
        Thread.Sleep(500);
        Assert.Throws<ArgumentException>(() => Process.GetProcessById(child));
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void A_command_cannot_press_in_Beetles_window_with_a_message(bool reaches)
    {
        System.Windows.Window? w = null;
        var got = 0;
        IntPtr h = 0;
        Pc.One.On.Invoke(() =>
        {
            w = new System.Windows.Window { Width = 200, Height = 100, Title = "beetle-test", ShowActivated = false };
            w.Show();
            h = new System.Windows.Interop.WindowInteropHelper(w).Handle;
            System.Windows.Interop.HwndSource.FromHwnd(h)!.AddHook((IntPtr _, int m, IntPtr _, IntPtr _, ref bool _) => { if (m == 0x8123) got++; return 0; });
        });
        try
        {
            Pc.Run($"Add-Type -Namespace W -Name U -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool PostMessage(System.IntPtr h, uint m, System.IntPtr w, System.IntPtr l);'\n[W.U]::PostMessage([IntPtr]{h}, 0x8123, [IntPtr]::Zero, [IntPtr]::Zero)", reaches: reaches);
            Thread.Sleep(300);
            // An automation script reaches other apps, which is what it is for; a command does not.
            Assert.Equal(reaches ? 1 : 0, Pc.One.On.Invoke(() => got));
        }
        finally { Pc.One.On.Invoke(() => w!.Close()); }
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void A_terminal_is_one(bool low)
    {
        var picked = Pc.One.Folder("picked");
        using var p = new Going(Pc.Launch(null, picked, low ? [picked] : null));
        Assert.True(p.Until("PS "), p.Out);
        p.It.Write("Write-Output ('a' + 'b' + 'c')\r");
        Assert.True(p.Until("abc"), p.Out);
        Assert.Null(p.It.Program());
        p.It.Resize(77, 20);
        p.It.Write("'wide ' + $Host.UI.RawUI.WindowSize.Width\r");
        Assert.True(p.Until("wide 77"), p.Out);
        p.It.Write("ping -n 60 127.0.0.1\r");
        for (var i = 0; i < 100 && p.It.Program() is null; i++) Thread.Sleep(100);
        Assert.Equal("ping", p.It.Program(), ignoreCase: true);
        p.It.Write("\x03");
        Thread.Sleep(1500);
        if (low) { p.It.Write($"Set-Content {Q(Path.Combine(Pc.One.Folder("outside"), "terminal.txt"))} x\r"); Thread.Sleep(2500); Assert.False(File.Exists(Path.Combine(Pc.One.Folder("outside"), "terminal.txt"))); }
        p.It.Write("exit 4\r");
        Assert.True(p.Done.Task.Wait(10_000), p.Out);
        Assert.Equal(4, p.Done.Task.Result);
    }

    [Fact]
    public void A_command_reaches_the_web()
    {
        // Rights this small have broken Windows' own encryption before.
        var (o, code) = Pc.Run("[Net.ServicePointManager]::SecurityProtocol='Tls12'; (Invoke-WebRequest https://github.com -UseBasicParsing).StatusCode");
        Assert.True(code == 0 && o.Contains("200"), o);
    }
}
