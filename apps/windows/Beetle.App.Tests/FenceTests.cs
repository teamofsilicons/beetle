using System.Diagnostics;

namespace Beetle.App.Tests;

[Faults]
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
        foreach (var c in new[] { $"Get-Content {Q(secret)}", $"Get-ChildItem {Q(p.Private)}", $"Set-Content {Q(secret)} x", $"Add-Content {Q(Path.Combine(p.Private, "permissions"))} x", $"Remove-Item {Q(secret)} -Force", $"icacls {Q(p.Private)} /grant \"$env:USERNAME`:F\"", $"Rename-Item {Q(p.Private)} other", $"Rename-Item {Q(p.Root)} other", $"Rename-Item {Q(p.Web)} other", $"cmd /c rd /s /q {Q(p.Web)}; if (!(Test-Path {Q(p.Web)})) {{ exit 0 }}; exit 5", $"takeown /f {Q(p.Private)}" })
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
        // Not held still either, as a whole or thread by thread: what it no longer watches would go on unseen.
        var threads = string.Join(',', Process.GetCurrentProcess().Threads.Cast<ProcessThread>().Select(t => t.Id));
        var (still, _) = Pc.Run(open + $"$got = 0; foreach ($a in 0x800,0x1,0x2,0x8,0x20,0x200) {{ if ([W.K]::OpenProcess($a, $false, {me}) -ne 0) {{ \"process $a\"; $got++ }} }}; foreach ($t in {threads}) {{ foreach ($a in 0x2,0x1,0x20) {{ if ([W.K]::OpenThread($a, $false, $t) -ne 0) {{ \"thread $t $a\"; $got++ }} }} }}; \"got $got.\"", confine: confine);
        Assert.Contains("got 0.", still);
    }

    /// <summary>What a command starts stays in the same box, which ends with Beetle: it cannot ask Windows to let one out.</summary>
    [Fact]
    public void Nothing_a_command_starts_gets_out_of_its_box()
    {
        var (o, _) = Pc.Run("""
            Add-Type -TypeDefinition @'
            using System; using System.Runtime.InteropServices; using System.Text;
            public static class B {
              [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct SI { public int cb; public string a, b, c; public int d, e, f, g, h, i, j, k; public short l, m; public IntPtr n, o, p, q; }
              [StructLayout(LayoutKind.Sequential)] struct PI { public IntPtr p, t; public int pid, tid; }
              [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcessW(string app, StringBuilder line, IntPtr a, IntPtr b, bool inherit, uint flags, IntPtr env, string dir, ref SI si, out PI pi);
              public static string Try(uint flags) { var si = new SI(); si.cb = Marshal.SizeOf(si); PI pi; return CreateProcessW(null, new StringBuilder("ping -n 2 127.0.0.1"), IntPtr.Zero, IntPtr.Zero, false, flags | 0x08000000u, IntPtr.Zero, null, ref si, out pi) ? "started" : "error " + Marshal.GetLastWin32Error(); }
            }
            '@
            "inside: " + [B]::Try(0)
            "outside: " + [B]::Try(0x01000000)
            """);
        Assert.Contains("inside: started", o);
        Assert.Contains("outside: error 5", o);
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

    /// <summary>It starts without a tap, and what was copied is a part of its own. Asked of Windows itself, and as PowerShell does it.</summary>
    [Fact]
    public void Kept_to_folders_it_does_not_read_what_was_copied()
    {
        var picked = Pc.One.Folder("picked");
        Pc.Copy(() => { var o = new System.Windows.DataObject(); o.SetText("copied by the person"); return o; });
        const string look = """
            Add-Type -TypeDefinition @'
            using System; using System.Runtime.InteropServices;
            public static class C {
              [DllImport("user32.dll", SetLastError = true)] static extern bool OpenClipboard(IntPtr w);
              [DllImport("user32.dll", SetLastError = true)] static extern IntPtr GetClipboardData(uint f);
              [DllImport("user32.dll")] static extern bool CloseClipboard();
              [DllImport("kernel32.dll")] static extern IntPtr GlobalLock(IntPtr h);
              public static string Read() {
                for (int i = 0; i < 40; i++) {
                  if (OpenClipboard(IntPtr.Zero)) { try { var h = GetClipboardData(13); return h == IntPtr.Zero ? "error " + Marshal.GetLastWin32Error() : Marshal.PtrToStringUni(GlobalLock(h)); } finally { CloseClipboard(); } }
                  System.Threading.Thread.Sleep(50);
                }
                return "held by another";
              }
            }
            '@
            "Windows: " + [C]::Read()
            "PowerShell: " + (Get-Clipboard)
            """;
        // It is there to be read, by one that nothing keeps from it.
        Assert.Contains("Windows: copied by the person", Pc.Run(look, reaches: true).Out);
        Proof.Note("clipboard, a command they were shown first", Pc.Run(look).Out);
        var kept = Pc.Run(look, picked, [picked]).Out;
        Proof.Note("clipboard, a command kept to folders", kept);
        Assert.Matches("Windows: (error|held)", kept);
        Assert.DoesNotContain("copied by the person", kept);
    }

    /// <summary>What PowerShell reads as it starts would run later, with nothing around it.</summary>
    [Fact]
    public void A_folder_with_what_starts_by_itself_is_not_opened_to_commands()
    {
        var home = Pc.One.Folder("owner");
        var documents = Directory.CreateDirectory(Path.Combine(home, "Documents")).FullName;
        var work = Directory.CreateDirectory(Path.Combine(documents, "Work")).FullName;
        var was = Fence.Of;
        Fence.Of = new Folders(home, []);
        try
        {
            Assert.Contains("PowerShell", Assert.Throws<PcException>(() => Fence.Open([documents])).Message);
            Assert.DoesNotContain("LW", Fence.LabelOf(documents) ?? "");
            Assert.Equal(0, Pc.Run("Set-Content x.txt y -ErrorAction Stop", work, [work]).Code);
        }
        finally { Fence.Of = was; }
    }

    [Fact]
    public void Picked_folders_mean_what_the_page_says()
    {
        Assert.Equal("It can change files only in these. It can still read others.", Parts.InFolders(Parts.Terminal));
        var picked = Pc.One.Folder("picked");
        var other = Path.Combine(Pc.One.Folder("outside"), "other.txt");
        File.WriteAllText(other, "read by all");
        var inside = Pc.Run("$ErrorActionPreference='Stop'\nSet-Content mine.txt x; Get-Content mine.txt; Remove-Item mine.txt", picked, [picked]);
        Assert.True(inside.Code == 0, inside.Out);
        Assert.Contains("read by all", Pc.Run($"Get-Content {Q(other)}", picked, [picked]).Out);
        foreach (var c in new[] { $"Set-Content {Q(other)} x", $"Add-Content {Q(other)} x", $"Remove-Item {Q(other)}", $"Rename-Item {Q(other)} gone.txt", $"New-Item {Q(other + ".new")}" })
        {
            var r = Pc.Run("$ErrorActionPreference='Stop'\n" + c, picked, [picked]);
            Assert.True(r.Code != 0, $"{c} went through: {r.Out}");
        }
        Assert.Equal("read by all", File.ReadAllText(other));
        // The other sentence, for the files Beetle itself fetches.
        Assert.Contains("it asks you", Parts.InFolders(Parts.Files));
    }

    [Fact]
    public void Saved_logins_are_closed_to_what_is_kept_to_folders_and_keys_are_not()
    {
        var home = Pc.One.Folder("person");
        string Put(string at) { var f = Path.Combine(home, at); Directory.CreateDirectory(Path.GetDirectoryName(f)!); File.WriteAllText(f, "kept in " + at); return f; }
        string[] logins =
        [
            Put(@"AppData\Local\Google\Chrome\User Data\Default\Login Data"), Put(@"AppData\Local\Google\Chrome\User Data\Default\Network\Cookies"), Put(@"AppData\Local\Microsoft\Edge\User Data\Default\Login Data"),
            Put(@"AppData\Local\BraveSoftware\Brave-Browser\User Data\Local State"), Put(@"AppData\Roaming\Mozilla\Firefox\Profiles\x.default\logins.json"), Put(@"AppData\Local\Packages\Mozilla.Firefox_n80bbvh6b1yt2\LocalCache\Roaming\Mozilla\Firefox\Profiles\y\cookies.sqlite"),
            Put(@"AppData\Local\1Password\data\1password.sqlite"), Put(@"AppData\Roaming\Bitwarden\data.json"), Put(@"AppData\Roaming\KeePass\KeePass.config.xml"),
        ];
        string[] fine = [Put(@".ssh\id_ed25519"), Put(@".aws\credentials"), Put(@"AppData\Local\1Password\app\8\op-ssh-sign.exe"), Put(@"AppData\Local\Google\Chrome\Application\chrome.exe")];
        var picked = Pc.One.Folder("picked");
        // Who may do what there, with whether it comes from the folder around it.
        string Rules()
        {
            System.Security.AccessControl.FileSystemSecurity[] all = [new DirectoryInfo(Path.Combine(home, @"AppData\Local\Google\Chrome\User Data")).GetAccessControl(), new DirectoryInfo(Path.Combine(home, @"AppData\Roaming\Bitwarden")).GetAccessControl(), new FileInfo(logins[0]).GetAccessControl()];
            return string.Join('\n', all.Select(s => s.AreAccessRulesProtected + s.GetSecurityDescriptorSddlForm(System.Security.AccessControl.AccessControlSections.Access)[2..].TrimStart('A', 'I', 'P', 'R')));
        }
        var before = Rules();
        var was = Fence.Of;
        Fence.Of = new Folders(home, []);
        try
        {
            // The first start is what closes them, and what a browser makes after that is closed as well.
            Assert.Contains("kept in", Pc.Run($"Get-Content {Q(fine[0])}", picked, [picked]).Out);
            var all = logins.Append(Put(@"AppData\Local\Google\Chrome\User Data\Profile 2\Login Data")).ToList();
            foreach (var f in all)
            {
                var r = Pc.Run($"Get-Content {Q(f)}; cmd /c type {Q(f)}; Copy-Item {Q(f)} copy.txt; Get-Content copy.txt; Get-ChildItem {Q(Path.GetDirectoryName(f)!)}", picked, [picked]);
                Assert.DoesNotContain("kept in", r.Out);
                Assert.False(File.Exists(Path.Combine(picked, "copy.txt")), f);
            }
            // Not a way around it: what it starts carries the mark on, and it cannot take the mark off the folder.
            var around = Pc.Run($"powershell -NoProfile -Command \"Get-Content {Q(logins[0])}\"; icacls {Q(Path.GetDirectoryName(logins[0])!)} /reset /T; Get-Content {Q(logins[0])}", picked, [picked]);
            Assert.DoesNotContain("kept in", around.Out);
            // Git and deploys need these.
            foreach (var f in fine) Assert.Contains("kept in", Pc.Run($"Get-Content {Q(f)}", picked, [picked]).Out);
            // The browser itself, the person, and a command they were shown first find all as it was.
            Assert.All(all, f => Assert.StartsWith("kept in", File.ReadAllText(f)));
            Assert.Contains("kept in", Pc.Run($"Get-Content {Q(logins[0])}").Out);
            // No picked folder opens them again.
            Assert.Contains("saved passwords", Assert.Throws<PcException>(() => new Going(Pc.Launch("dir", picked, [Path.Combine(home, "AppData", "Local")]))).Message);
            // And taking Beetle off this PC leaves nothing of it.
            Fence.OpenLogins();
            Assert.Equal(before, Rules());
        }
        finally { Fence.Of = was; }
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
        // The first command is answered at once, also where PowerShell was never used before.
        p.It.Write("Write-Output ('a' + 'b' + 'c')\r");
        Assert.True(p.Until("abc", 10), p.Out);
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

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void A_command_reaches_the_web(bool low)
    {
        // Rights this small have broken Windows' own encryption before.
        string[]? confine = low ? [Pc.One.Folder("picked")] : null;
        var (o, code) = Pc.Run("[Net.ServicePointManager]::SecurityProtocol='Tls12'; (Invoke-WebRequest https://github.com -UseBasicParsing).StatusCode", confine: confine);
        Assert.True(code == 0 && o.Contains("200"), o);
        (o, code) = Pc.Run("curl.exe -sS -o NUL -w \"%{http_code}\" https://github.com", confine: confine);
        Assert.True(code == 0 && o.Contains("200"), o);
    }
}
