using System.Runtime.InteropServices;
using System.Text;
using Beetle.Core;
using Beetle.Core.Computer;

namespace Beetle.Core.Tests;

public class PermissionTests
{
    private static readonly Who Scout = new("si:scout", "Scout", null, "silicon", "u-1");

    [Fact]
    public void Nothing_is_allowed_until_it_is_and_only_to_the_one_it_was_allowed_to()
    {
        using var t = new Temp();
        using var p = new Permissions(new Places(t["b"]), new PlainSeal());
        foreach (var part in Parts.Here) Assert.Null(p.For(Scout, part));
        p.Allow(Scout, Parts.Terminal, new Grant(Level.Ask, []));
        Assert.Equal(Level.Ask, p.For(Scout, Parts.Terminal)!.Level);
        Assert.Null(p.For(Scout, Parts.Files));
        Assert.Null(p.For(new Who("si:other", "Scout", null, "silicon", "u-2"), Parts.Terminal));
        // One made again under the same id is another silicon.
        Assert.Null(p.For(Scout with { Uuid = "u-9" }, Parts.Terminal));
        Assert.Null(p.For(Scout with { Id = "si:else" }, Parts.Terminal));
        p.Take(Scout, Parts.Terminal);
        Assert.Null(p.For(Scout, Parts.Terminal));
    }

    [Fact]
    public void The_one_switch_turns_all_of_it_off_and_keeps_what_was_chosen()
    {
        using var t = new Temp();
        using var p = new Permissions(new Places(t["b"]), new PlainSeal());
        p.Allow(Scout, Parts.Screen, new Grant(Level.Always, []));
        p.Off = true;
        Assert.Null(p.For(Scout, Parts.Screen));
        Assert.NotNull(p.Chosen(Scout, Parts.Screen));
        p.Off = false;
        Assert.NotNull(p.For(Scout, Parts.Screen));
    }

    [Fact]
    public void It_is_there_after_a_restart_and_a_changed_file_allows_nothing()
    {
        using var t = new Temp();
        var places = new Places(t["b"]);
        using (var p = new Permissions(places, new PlainSeal())) p.Allow(Scout, Parts.Files, new Grant(Level.Folders, ["/a", "/b"]));
        using (var p = new Permissions(places, new PlainSeal())) { Assert.Equal(["/a", "/b"], p.For(Scout, Parts.Files)!.Folders); Assert.False(p.WasTampered); }
        var f = Path.Combine(places.Private, "permissions");
        var b = File.ReadAllBytes(f);
        b[^3] ^= 1;
        File.WriteAllBytes(f, b);
        using (var p = new Permissions(places, new PlainSeal())) { Assert.Null(p.For(Scout, Parts.Files)); Assert.True(p.WasTampered); }
        File.WriteAllText(f, """{"silicons":{"u-1":{"id":"si:scout","parts":{"terminal":{"level":"always"}}}}}""");
        using (var p = new Permissions(places, new PlainSeal())) Assert.Null(p.For(Scout, Parts.Terminal));
    }

    [Fact]
    public void What_was_denied_is_kept_and_is_not_among_what_was_allowed()
    {
        using var t = new Temp();
        var places = new Places(t["b"]);
        using (var p = new Permissions(places, new PlainSeal()))
        {
            Assert.False(p.Denied(Scout, Parts.Files));
            p.Allow(Scout, Parts.Files, new Grant(Level.Always, []));
            p.Deny(Scout, Parts.Files);
            p.Allow(Scout, Parts.Screen, new Grant(Level.Always, []));
        }
        using (var p = new Permissions(places, new PlainSeal()))
        {
            Assert.True(p.Denied(Scout, Parts.Files));
            Assert.Null(p.For(Scout, Parts.Files));
            Assert.Null(p.Chosen(Scout, Parts.Files));
            Assert.Equal([Parts.Screen], Assert.Single(p.All()).Parts.Keys);
            p.TakeAll();
            Assert.Null(p.For(Scout, Parts.Screen));
            Assert.True(p.Denied(Scout, Parts.Files));
            p.Allow(Scout, Parts.Files, new Grant(Level.Ask, []));
            Assert.Equal((false, Level.Ask), (p.Denied(Scout, Parts.Files), p.For(Scout, Parts.Files)!.Level));
            p.Deny(Scout, Parts.Files);
            p.Forget();
            Assert.False(p.Denied(Scout, Parts.Files));
        }
    }

    /// <summary>As a Beetle from before "deny" wrote it.</summary>
    [Fact]
    public void A_file_from_before_opens_and_means_the_same()
    {
        using var t = new Temp();
        var places = new Places(t["b"]);
        var json = """{"phone_asks":true,"passed":["NPM_TOKEN"],"silicons":{"u-1":{"id":"si:scout","who":{"id":"si:scout","name":"Scout","uuid":"u-1"},"parts":{"terminal":{"level":"folders","folders":["/a"]},"files":{"level":"ask","folders":[]},"screen":{"level":"always","folders":[]}}}}}"""u8.ToArray();
        Directory.CreateDirectory(places.Private);
        File.WriteAllBytes(Path.Combine(places.Private, "permissions"), new PlainSeal().Seal([.. System.Security.Cryptography.SHA256.HashData(json), .. json]));
        using var p = new Permissions(places, new PlainSeal());
        Assert.False(p.WasTampered || p.Off);
        Assert.True(p.PhoneAsks);
        Assert.Equal(["NPM_TOKEN"], p.Passed);
        Assert.Equal(new Grant(Level.Folders, ["/a"]), p.For(Scout, Parts.Terminal));
        Assert.Equal((Level.Ask, Level.Always), (p.For(Scout, Parts.Files)!.Level, p.For(Scout, Parts.Screen)!.Level));
        Assert.DoesNotContain(Parts.Here, part => p.Denied(Scout, part));
    }

    [Fact]
    public void Nobody_else_writes_the_file_while_Beetle_runs()
    {
        using var t = new Temp();
        var places = new Places(t["b"]);
        using var p = new Permissions(places, new PlainSeal());
        p.Allow(Scout, Parts.Files, new Grant(Level.Ask, []));
        Assert.ThrowsAny<IOException>(() => { using var _ = new FileStream(Path.Combine(places.Private, "permissions"), FileMode.Open, FileAccess.Write, FileShare.None); });
    }

    [Fact]
    public void Folders_without_a_folder_is_no_free_pass() => Assert.Equal(Level.Ask, Grant.From(J.Obj(("level", "folders")))!.Level);
}

public class FolderTests
{
    [Fact]
    public void A_link_out_of_a_picked_folder_leads_out_of_it()
    {
        using var t = new Temp();
        var root = new Folders(t.Dir, []).Real(t.Dir)!;
        Directory.CreateDirectory(t["work/src"]);
        Directory.CreateDirectory(t["private"]);
        Directory.CreateSymbolicLink(t["work/link"], t["private"]);
        File.CreateSymbolicLink(t["work/dangling"], t["private/not-yet"]);
        var f = new Folders(t.Dir, [t["private/beetle"]]);
        string[] ok = [t["work"]];
        Assert.True(f.Inside(t["work"], ok));
        Assert.True(f.Inside(t["work/src/new/deep.txt"], ok));
        Assert.True(f.Inside("~/work/src", ok));
        Assert.False(f.Inside(t["work/../private"], ok));
        Assert.False(f.Inside(t["work/link/x"], ok));
        Assert.False(f.Inside(t["work/link"], ok));
        Assert.False(f.Inside(t["work/dangling"], ok));
        Assert.False(f.Inside(t["workshop"], ok));
        Assert.False(f.Inside("", ok));
        Assert.Equal(Path.Combine(root, "private", "x"), f.Real(t["work/link/x"]));
    }

    [Fact]
    public void A_whole_disk_is_not_a_folder_to_pick() => Assert.False(new Folders("/tmp", []).Inside("/etc/hosts", ["/"]));

    [Fact]
    public void Beetles_own_files_are_out_of_reach_by_every_way_in()
    {
        using var t = new Temp();
        Directory.CreateDirectory(t["Beetle/Private"]);
        Directory.CreateSymbolicLink(t["way"], t["Beetle"]);
        var f = new Folders(t.Dir, [t["Beetle"]]);
        Assert.True(f.Beetles(t["Beetle/Private/permissions"]));
        Assert.True(f.Beetles(t["way/Private/permissions"]));
        Assert.True(f.Beetles(t["Beetle/../Beetle/x"]));
        Assert.True(f.Beetles("a\0b"));
        Assert.False(f.Beetles(t["elsewhere"]));
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern int GetShortPathNameW(string path, StringBuilder to, int size);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern bool DefineDosDeviceW(int how, string name, string? target);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern bool GetVolumeNameForVolumeMountPointW(string at, StringBuilder to, int size);
    private static void Junction(string at, string to)
    {
        using var p = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("cmd.exe", $"/d /c mklink /J \"{at}\" \"{to}\"") { UseShellExecute = false, CreateNoWindow = true })!;
        p.WaitForExit();
        Assert.True(Directory.Exists(at), $"No junction to {to}");
    }

    /// <summary>Windows takes one file by many names. Whichever is used, it is Beetle's, and it is not in the folder they picked.</summary>
    [Fact]
    public void Every_other_spelling_of_a_path_leads_to_the_same_file()
    {
        if (!OperatingSystem.IsWindows()) return;
        using var t = new Temp();
        Directory.CreateDirectory(t["Beetle and its things/Private"]);
        Directory.CreateDirectory(t["work"]);
        File.WriteAllText(t["Beetle and its things/Private/permissions"], "kept");
        File.WriteAllText(t["work/a longer name.txt"], "theirs");
        var f = new Folders(t.Dir, [t["Beetle and its things"]]);
        var own = f.Real(t["Beetle and its things/Private/permissions"])!;
        Assert.True(File.Exists(own));
        var (disk, rest) = (own[0], own[3..]);
        Junction(t["way"], t["Beetle and its things"]);
        var volume = new StringBuilder(64);
        Assert.True(GetVolumeNameForVolumeMountPointW($@"{disk}:\", volume, 64));
        Junction(t["byvolume"], volume + Path.GetDirectoryName(rest)!);
        var free = Enumerable.Range('E', 20).Select(c => $"{(char)c}:").Where(d => !Directory.Exists(d + "\\")).Take(2).ToArray();
        string there = $@"\??\{Path.GetDirectoryName(own)}", network = $@"\??\UNC\localhost\{disk}$";
        Assert.True(DefineDosDeviceW(1, free[0], there));
        Assert.True(DefineDosDeviceW(1, free[1], network));
        try
        {
            string[] ways =
            [
                own.ToUpperInvariant(), own + ".", own + " ", own.Replace('\\', '/'), Path.GetDirectoryName(own) + @".\permissions", own + "::$DATA", own + ":x",
                $@"\\?\{own}", $@"\\.\{own}", $@"\??\{own}", $@"\\?\{volume.ToString()[4..]}{rest}", $@"\\?\GLOBALROOT\??\{own}",
                $@"\\localhost\{disk}$\{rest}", $@"\\127.0.0.1\{disk}$\{rest}", $@"\\{Environment.MachineName}\{disk}$\{rest}", $@"\\?\UNC\localhost\{disk}$\{rest}", $@"//localhost/{disk}$/{rest}",
                t[@"way\Private\permissions"], t[@"byvolume\permissions"], $@"{free[0]}\permissions", $@"{free[1]}\{rest}",
            ];
            foreach (var w in ways)
            {
                Assert.True(f.Beetles(w), $"{w} is not taken for Beetle’s, but for {f.Real(w)}");
                Assert.False(f.Inside(w, [t["work"]]), w);
            }
            // The short name of a file is still that file.
            var s = new StringBuilder(400);
            Assert.True(GetShortPathNameW(own, s, 400) > 0);
            Assert.Equal(own, f.Real(s.ToString()));
            Assert.True(GetShortPathNameW(t["work/a longer name.txt"], s, 400) > 0);
            Assert.True(f.Inside(s.ToString(), [t["work"]]));
            Assert.Equal(f.Real(t["work/a longer name.txt"]), f.Real(s.ToString()));
            // And what one asked for is told from what one got.
            using var mine = File.OpenHandle(own);
            using var other = File.OpenHandle(t["work/a longer name.txt"]);
            Assert.True(f.Is(own, mine));
            Assert.False(f.Is(own, other));
            Assert.True(f.Shut(own));
        }
        finally { DefineDosDeviceW(7, free[0], there); DefineDosDeviceW(7, free[1], network); }
    }

    [Theory]
    [InlineData(@"\??\C:\Users\ana\a.txt")]
    [InlineData(@"\\?\C:\Users\ana\a.txt")]
    [InlineData(@"\\.\C:\Users\ana\a.txt")]
    [InlineData(@"\\localhost\C$\Users\ana\a.txt")]
    [InlineData(@"C:\Users\ana\a.txt:hidden")]
    [InlineData(@"C:\Users\ana\a*.txt")]
    [InlineData(@"C:\Users\ana\a|b")]
    public void Names_that_are_no_plain_path_are_not_taken(string path) => Assert.Null(new Folders(@"C:\Users\ana", [], windows: true).Full(path));

    /// <summary>What is put there runs later, by itself or by their own hand.</summary>
    [Theory]
    [InlineData("AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Notes.lnk")]
    [InlineData("AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Startup/x.cmd")]
    [InlineData("AppData/Local/Programs/Tool/tool.exe")]
    [InlineData("Documents/PowerShell/profile.ps1")]
    [InlineData(".gitconfig")]
    public void What_would_run_later_is_asked_about(string path) { using var t = new Temp(); Assert.True(new Folders(t.Dir, []).NeedsCare(t[path])); }

    /// <summary>OneDrive takes Documents over, and PowerShell reads its profile there: where Windows says that it is, not only where it usually is.</summary>
    [Fact]
    public void The_profile_of_PowerShell_is_asked_about_wherever_Documents_is()
    {
        using var t = new Temp();
        var f = new Folders(t.Dir, []);
        var documents = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
        if (documents.Length == 0) return;
        Assert.True(f.NeedsCare(Path.Combine(documents, "PowerShell", "profile.ps1")));
        Assert.True(f.NeedsCare(Path.Combine(documents, "WindowsPowerShell", "Modules", "x.psm1")));
        Assert.False(f.NeedsCare(Path.Combine(documents, "For Scout", "x.txt")));
        Assert.True(f.HoldsCareful(documents));
    }

    [Fact]
    public void A_folder_for_commands_holds_nothing_that_starts_by_itself()
    {
        using var t = new Temp();
        var f = new Folders(t.Dir, []);
        foreach (var no in new[] { ".", "Documents", "Documents/PowerShell", "Documents/PowerShell/Scripts", "AppData/Roaming/Microsoft/Windows", ".ssh" }) Assert.True(f.HoldsCareful(t[no]), no);
        foreach (var yes in new[] { "Documents/For Scout", "Desktop", "code", "Documents/PowerShell notes" }) Assert.False(f.HoldsCareful(t[yes]), yes);
    }

    [Fact]
    public void Passwords_are_out_of_reach_and_keys_are_asked_for()
    {
        using var t = new Temp();
        var f = new Folders(t.Dir, []);
        Assert.True(f.Secrets(t["AppData/Local/Google/Chrome/User Data/Default/Login Data"]));
        Assert.True(f.Secrets(t["AppData/Local/Packages/Mozilla.Firefox_n80bbvh6b1yt2/LocalCache/x"]));
        Assert.True(f.Secrets(t["AppData/Roaming/Bitwarden/data.json"]));
        Assert.False(f.Secrets(t["AppData/Local/Google/Chrome/Application/chrome.exe"]));
        Assert.False(f.Secrets(t[".ssh/id_ed25519"]));
        Assert.True(f.NeedsCare(t[".ssh/id_ed25519"]));
        Assert.False(f.NeedsCare(t["code/app.js"]));
    }

    [Fact]
    public void Saved_logins_are_found_where_they_are_and_never_in_a_picked_folder()
    {
        using var t = new Temp();
        var f = new Folders(t.Dir, []);
        Assert.Empty(f.Saved());
        foreach (var d in new[] { "AppData/Local/Google/Chrome/User Data/Default", "AppData/Roaming/Mozilla/Firefox/Profiles", "AppData/Local/Packages/Mozilla.Firefox_abc/LocalCache", "AppData/Local/Packages/Other.App_abc", ".ssh", "code/app" }) Directory.CreateDirectory(t[d]);
        Assert.Equal(new[] { "AppData/Local/Google/Chrome/User Data", "AppData/Local/Packages/Mozilla.Firefox_abc", "AppData/Roaming/Mozilla/Firefox" }.Select(x => f.Real(t[x])), f.Saved().Order(StringComparer.Ordinal));
        foreach (var no in new[] { ".", "AppData", "AppData/Local", "AppData/Local/Packages", "AppData/Local/Google/Chrome/User Data/Default" }) Assert.True(f.HoldsSecrets(t[no]), no);
        foreach (var yes in new[] { "code", "code/app", "AppData/Local/Packages/Other.App_abc", ".ssh", "AppData/Local/Google/Chrome/Application" }) Assert.False(f.HoldsSecrets(t[yes]), yes);
    }

    [Fact]
    public void What_picked_folders_mean_is_said_as_it_is()
    {
        Assert.Equal("It can change files only in these. It can still read others.", Parts.InFolders(Parts.Terminal));
        Assert.Equal("It reads and changes files in these. For any other it asks you.", Parts.InFolders(Parts.Files));
    }

    [Theory]
    [InlineData(@"\\server\share\x")]
    [InlineData(@"\\.\pipe\x")]
    [InlineData(@"\\?\C:\Windows")]
    [InlineData(@"C:notes.txt")]
    [InlineData(@"C:\notes.txt:hidden")]
    public void What_is_no_folder_of_this_PC_is_refused(string path) => Assert.Null(new Folders(@"C:\Users\ana", [], windows: true).Full(path));
}

public class GateTests
{
    private static readonly Who Scout = new("si:scout", "Scout", null, "silicon", "u-1");
    private static Job J_(string kind, params (string, J?)[] args) => new("j1", kind, Gate.PartOf(kind) ?? "", J.Obj(args), "", Scout, false, null, false, 0);

    private static void With(Action<Permissions, Gate, Temp> what, bool elevated = false)
    {
        using var t = new Temp();
        Directory.CreateDirectory(t["work"]);
        using var p = new Permissions(new Places(t["beetle"]), new PlainSeal());
        what(p, new Gate(p, new Folders(t.Dir, [t["beetle"]]), () => elevated), t);
    }

    private static readonly (string, J?)[] Run = [("command", "dir")];

    [Fact]
    public void Every_kind_asks_until_something_is_chosen_and_is_refused_when_its_part_is_denied() => With((p, g, _) =>
    {
        foreach (var denied in new[] { false, true })
        foreach (var k in new[] { "run", "terminal", "screenshot", "open", "app.list", "app.focus", "app.quit", "window.list", "ui.tree", "ui.act", "clipboard.read", "clipboard.write", "script.run", "file.list", "file.read", "file.write", "file.push", "file.pull" })
        {
            if (denied) p.Deny(Scout, Gate.PartOf(k)!);
            var r = g.Check(J_(k, ("command", "x"), ("app", "Notepad"), ("path", "~/a"), ("text", "x")));
            Assert.Equal((denied ? Verdict.Refuse : Verdict.Ask, true), (r.Verdict, r.Grant is null));
            if (denied) Assert.Contains("Only they can change that", r.Reason);
        }
        Assert.Equal(Verdict.Refuse, g.Check(J_("format.disk")).Verdict);
        Assert.Equal(Verdict.Refuse, g.Check(J_("shortcut.run", ("name", "x"))).Verdict);
    });

    [Fact]
    public void What_a_job_says_its_part_is_does_not_matter() => With((p, g, _) =>
    {
        p.Allow(Scout, Parts.Clipboard, new Grant(Level.Always, []));
        var lies = new Job("j", "run", Parts.Clipboard, J.Obj(("command", "dir")), "", Scout, false, null, false, 0);
        Assert.Equal(Verdict.Ask, g.Check(lies).Verdict);
        p.Deny(Scout, Parts.Terminal);
        Assert.Equal(Verdict.Refuse, g.Check(lies).Verdict);
        Assert.Equal(Parts.Terminal, Job.From(J.Parse("""{"id":"j","kind":"run","part":"clipboard","args":{"command":"x"},"silicon":{"id":"si:scout"}}""")!).Part);
    });

    /// <summary>That nothing was chosen opens nothing that is closed to everybody.</summary>
    [Fact]
    public void What_nobody_can_allow_is_not_asked_about() => With((p, g, t) =>
    {
        Assert.Equal(Verdict.Refuse, g.Check(J_("run", ("command", "runas /user:x cmd"))).Verdict);
        Assert.Equal(Verdict.Refuse, g.Check(J_("ui.act", ("app", "Beetle"), ("target", "1"))).Verdict);
        Assert.Equal(Verdict.Refuse, g.Check(J_("file.read", ("path", t["beetle/Private/permissions"]))).Verdict);
        Assert.Equal(Verdict.Refuse, g.Check(J_("run", Run) with { Silicon = new Who("", "") }).Verdict);
        p.Off = true;
        Assert.Equal("Everything is off on this PC.", g.Check(J_("run", Run)).Reason);
    });

    [Fact]
    public void Beetle_can_say_that_it_is_denied_and_not_that_it_is_allowed() => With((p, g, _) =>
    {
        J Sent(string? choice) => J.Obj(("id", "j"), ("kind", "run"), ("args", J.Obj(("command", "dir"))), ("silicon", Scout.Json), ("choice", choice));
        Assert.Equal(Verdict.Ask, g.Check(Job.From(Sent("always"))).Verdict);
        p.Allow(Scout, Parts.Terminal, new Grant(Level.Always, []));
        Assert.Equal(Verdict.Refuse, g.Check(Job.From(Sent("deny"))).Verdict);
        p.Deny(Scout, Parts.Terminal);
        Assert.Equal(Verdict.Refuse, g.Check(Job.From(Sent("always"))).Verdict);
    });

    [Fact]
    public void Levels_ask_or_run() => With((p, g, t) =>
    {
        p.Allow(Scout, Parts.Terminal, new Grant(Level.Ask, []));
        Assert.Equal(Verdict.Ask, g.Check(J_("run", Run)).Verdict);
        p.Allow(Scout, Parts.Terminal, new Grant(Level.Always, []));
        Assert.Equal(Verdict.Run, g.Check(J_("run", Run)).Verdict);
        // The server may ask for more care than this PC, never for less.
        Assert.Equal(Verdict.Ask, g.Check(J_("run", Run) with { AsksThere = true }).Verdict);
        p.Allow(Scout, Parts.Terminal, new Grant(Level.Folders, [t["work"]]));
        var inside = g.Check(J_("run", ("command", "dir"), ("cwd", t["work"])));
        Assert.Equal((Verdict.Run, t["work"]), (inside.Verdict, Assert.Single(inside.Confine!)));
        Assert.Equal(Verdict.Run, g.Check(J_("run", Run)).Verdict);                       // nowhere named: in the folder they picked
        Assert.Equal(Verdict.Ask, g.Check(J_("run", ("command", "dir"), ("cwd", "~"))).Verdict);
        Assert.Equal(Verdict.Ask, g.Check(J_("terminal", ("cwd", t["work/.."]))).Verdict);
    });

    [Theory]
    [InlineData("runas /user:Administrator cmd")]
    [InlineData("Start-Process powershell -Verb RunAs")]
    [InlineData("start-process cmd -verb:runas")]
    [InlineData("echo hi; sudo del x")]
    [InlineData("gsudo reg add HKLM\\x")]
    [InlineData("C:\\tools\\psexec64.exe -s cmd")]
    [InlineData("& 'C:\\Windows\\System32\\runas.exe' /user:x cmd")]
    [InlineData("C:\\Windows\\System32\\sudo.exe cmd")]
    [InlineData("schtasks /create /tn x /tr calc /ru SYSTEM")]
    [InlineData("Register-ScheduledTask x -RunLevel Highest")]
    [InlineData("(New-Object -ComObject Shell.Application).ShellExecute('cmd','','','runas')")]
    public void Nothing_runs_as_administrator(string command) => With((p, g, _) =>
    {
        p.Allow(Scout, Parts.Terminal, new Grant(Level.Always, []));
        p.Allow(Scout, Parts.Automation, new Grant(Level.Always, []));
        Assert.Equal(Verdict.Refuse, g.Check(J_("run", ("command", command))).Verdict);
        Assert.Equal(Verdict.Refuse, g.Check(J_("script.run", ("language", "powershell"), ("text", command))).Verdict);
    });

    [Theory]
    [InlineData("npm run build")]
    [InlineData("git log --grep sudoku")]
    [InlineData("git checkout feature/elevate")]
    [InlineData("Get-Content .\\runaslist.txt")]
    [InlineData("npm install && npm test")]
    public void Ordinary_commands_are_not_taken_for_that(string command) => Assert.Null(Gate.Raised(command));

    [Fact]
    public void A_Beetle_started_as_administrator_runs_nothing() => With((p, g, _) =>
    {
        p.Allow(Scout, Parts.Terminal, new Grant(Level.Always, []));
        Assert.Equal(Verdict.Refuse, g.Check(J_("run", Run)).Verdict);
    }, elevated: true);

    [Theory]
    [InlineData("Beetle")]
    [InlineData("beetle.exe")]
    [InlineData("C:\\x\\Beetle.exe")]
    [InlineData("Credential Manager")]
    [InlineData("consent.exe")]
    [InlineData("Windows Security")]
    [InlineData("KeePassXC")]
    public void Beetle_and_the_places_of_passwords_are_out_of_reach(string app) => With((p, g, _) =>
    {
        p.Allow(Scout, Parts.Control, new Grant(Level.Always, []));
        foreach (var k in new[] { "ui.tree", "ui.act", "app.focus", "app.quit", "open" }) Assert.Equal(Verdict.Refuse, g.Check(J_(k, ("app", app), ("target", "1"))).Verdict);
    });

    [Theory]
    [InlineData("cmd")]
    [InlineData("Windows Terminal")]
    [InlineData("powershell.exe")]
    [InlineData("regedit")]
    [InlineData("SystemSettings")]
    [InlineData("Windows PowerShell ISE")]
    [InlineData("Git Bash")]
    [InlineData("File Explorer")]
    [InlineData("explorer.exe")]
    [InlineData("StartMenuExperienceHost")]
    [InlineData("SearchHost")]
    [InlineData("mshta")]
    [InlineData("wscript.exe")]
    public void Typing_into_a_terminal_is_not_a_way_round_its_permission(string app) => With((p, g, _) =>
    {
        p.Allow(Scout, Parts.Control, new Grant(Level.Always, []));
        Assert.Equal(Verdict.Refuse, g.Check(J_("ui.act", ("app", app), ("target", "1"), ("action", "type"), ("text", "del x"))).Verdict);
        Assert.Equal(Verdict.Refuse, g.Check(J_("open", ("app", app))).Verdict);
        Assert.Equal(Verdict.Run, g.Check(J_("ui.act", ("app", "Notepad"), ("target", "1"))).Verdict);
        // To look is another matter.
        Assert.Equal(Verdict.Run, g.Check(J_("ui.tree", ("app", app))).Verdict);
    });

    /// <summary>A script does what a command does. Without a tap it takes what a command without a tap takes.</summary>
    [Fact]
    public void A_script_runs_without_a_tap_only_where_any_command_does() => With((p, g, t) =>
    {
        (string, J?)[] script = [("language", "powershell"), ("text", "1")];
        p.Allow(Scout, Parts.Automation, new Grant(Level.Always, []));
        Assert.Equal(Verdict.Ask, g.Check(J_("script.run", script)).Verdict);
        foreach (var level in new[] { new Grant(Level.Ask, []), new Grant(Level.Folders, [t["work"]]) })
        {
            p.Allow(Scout, Parts.Terminal, level);
            Assert.Equal(Verdict.Ask, g.Check(J_("script.run", script)).Verdict);
        }
        p.Allow(Scout, Parts.Terminal, new Grant(Level.Always, []));
        Assert.Equal(Verdict.Run, g.Check(J_("script.run", script)).Verdict);
        p.Allow(Scout, Parts.Automation, new Grant(Level.Ask, []));
        Assert.Equal(Verdict.Ask, g.Check(J_("script.run", script)).Verdict);
    });

    [Fact]
    public void A_yes_is_asked_for_all_that_will_run()
    {
        Assert.Equal("python -\n\nThis is typed into it:\nimport os\nos.remove('x')", J_("run", ("command", "python -"), ("stdin", "import os\r\nos.remove('x')")).Shown);
        Assert.Equal("dir", J_("run", Run).Shown);
        var file = J_("file.write", ("path", "~/a.ps1"), ("text", "one\ntwo"));
        Assert.Equal(("Write ~/a.ps1", "Write ~/a.ps1\n\none\ntwo"), (file.What, file.Shown));
        Assert.Contains("(nothing in it)", J_("file.write", ("path", "~/a"), ("text", "")).Shown);
        Assert.Equal("Open Notes\n\nThat starts:\nC:\\x\\notes.exe -now", (J_("open", ("app", "Notes")) with { Really = @"C:\x\notes.exe -now" }).Shown);
        // What is not there to be seen is counted.
        var much = J_("file.write", ("path", "~/a"), ("text", new string('x', 70_000))).Shown;
        Assert.EndsWith($"… and {70_000 + "Write ~/a\n\n".Length - 60_000:N0} more characters that are not shown.", much);
        Assert.Equal(60_000, much.IndexOf("\n\n… and", StringComparison.Ordinal));
        // A mark that turns the letters round, or hides, says so. Emoji that are joined stay whole.
        Assert.Equal("echo ⟨U+202E⟩txt.exe⟨U+200B⟩ ⟨U+001B⟩[8m 👩‍💻", J_("run", ("command", "echo \u202etxt.exe\u200b \u001b[8m 👩‍💻")).Shown);
    }

    [Fact]
    public void An_app_that_leads_to_an_unknown_program_is_asked_about() => With((p, g, _) =>
    {
        p.Allow(Scout, Parts.Control, new Grant(Level.Always, []));
        Assert.Equal(Verdict.Run, g.Check(J_("open", ("app", "Notepad"))).Verdict);
        Assert.Equal(Verdict.Ask, g.Check(J_("open", ("app", "Notepad")) with { Really = @"C:\x\notepad.exe" }).Verdict);
    });

    [Theory]
    [InlineData("https://example.com", Verdict.Run)]
    [InlineData("mailto:ana@example.com", Verdict.Run)]
    [InlineData("file:///C:/Windows/system32/cmd.exe", Verdict.Refuse)]
    [InlineData("ms-settings:privacy", Verdict.Refuse)]
    [InlineData("com.teamofsilicons.beetle://allow", Verdict.Refuse)]
    [InlineData("javascript:alert(1)", Verdict.Refuse)]
    public void Only_web_addresses_open(string url, Verdict v) => With((p, g, _) =>
    {
        p.Allow(Scout, Parts.Control, new Grant(Level.Always, []));
        Assert.Equal(v, g.Check(J_("open", ("url", url))).Verdict);
    });

    [Fact]
    public void Files_keep_to_their_folders_and_never_reach_Beetles() => With((p, g, t) =>
    {
        p.Allow(Scout, Parts.Files, new Grant(Level.Always, []));
        Assert.Equal(Verdict.Refuse, g.Check(J_("file.read", ("path", t["beetle/Private/permissions"]))).Verdict);
        Assert.Equal(Verdict.Refuse, g.Check(J_("file.write", ("path", t["work/../beetle/Private/sign-in"]))).Verdict);
        Assert.Equal(Verdict.Refuse, g.Check(J_("run", ("command", "dir"), ("cwd", t["beetle"]))).Verdict);
        Assert.Equal(Verdict.Ask, g.Check(J_("file.read", ("path", "~/.ssh/id_rsa"))).Verdict);
        Assert.Equal(Verdict.Refuse, g.Check(J_("file.read", ("path", "~/AppData/Local/Microsoft/Edge/User Data/Local State"))).Verdict);
        p.Allow(Scout, Parts.Files, new Grant(Level.Folders, [t["work"]]));
        Assert.Equal(Verdict.Run, g.Check(J_("file.read", ("path", t["work/a.txt"]))).Verdict);
        Assert.Equal(Verdict.Ask, g.Check(J_("file.read", ("path", t["b.txt"]))).Verdict);
        if (!OperatingSystem.IsWindows())
        {
            Directory.CreateSymbolicLink(t["work/out"], t["beetle"]);
            Assert.Equal(Verdict.Refuse, g.Check(J_("file.read", ("path", t["work/out/x"]))).Verdict);
        }
    });

    [Fact]
    public void Commands_get_no_secrets_they_were_not_given()
    {
        var env = new Dictionary<string, string>
        {
            ["PATH"] = "/bin", ["USERNAME"] = "ana", ["GITHUB_TOKEN"] = "x", ["AWS_SECRET_ACCESS_KEY"] = "x", ["Db_Password"] = "x", ["OPENAI_API_KEY"] = "x", ["BEETLE_HOME"] = "x",
            ["DATABASE_URL"] = "postgres://u:p@h/db", ["THING"] = "ghp_abc", ["NUMBER_OF_PROCESSORS"] = "8", ["KEYBOARD"] = "us", ["SESSIONNAME"] = "Console", ["NPM_TOKEN"] = "y",
        };
        var got = SafeEnvironment.For(env, ["NPM_TOKEN"]);
        Assert.Equal(["KEYBOARD", "NPM_TOKEN", "NUMBER_OF_PROCESSORS", "PATH", "SESSIONNAME", "USERNAME"], got.Keys.Order(StringComparer.Ordinal));
    }

    [Theory]
    [InlineData(null, "")]
    [InlineData("pwsh.exe", "pwsh")]
    [InlineData("PowerShell", "powershell")]
    [InlineData("C:\\Windows\\System32\\cmd.exe", "cmd")]
    [InlineData("evil.exe", null)]
    public void A_shell_is_one_of_a_few(string? asked, string? got) => Assert.Equal(got, Gate.Shell(asked));
}

public class OutputTests
{
    [Fact]
    public void Output_is_read_by_where_it_came_and_the_oldest_goes()
    {
        var o = new OutputLog(100_000);
        o.Add("héllo ");
        o.Add("wörld");
        Assert.Equal((0, "héllo wörld", 13), o.Read(0));
        Assert.Equal((7, "wörld", 13), o.Read(7));
        // Never half a character, at either end.
        Assert.Equal("h", o.Read(0, 2).Text);
        Assert.Equal(1, o.Read(0, 2).Next);
        for (var i = 0; i < 40; i++) o.Add(new string('x', 10_000));
        Assert.Equal(400_013, o.End);
        Assert.InRange(o.End - o.Start, 100_000, 120_000);
        Assert.Equal(o.Start, o.Read(0).From);
        Assert.Equal(o.End, o.Read(0, 1 << 20).Next);
    }

    [Fact]
    public void All_of_it_comes_out_whole_in_small_pieces()
    {
        var o = new OutputLog();
        var s = string.Concat(Enumerable.Range(0, 3000).Select(i => i % 3 == 0 ? "🦊" : i % 3 == 1 ? "é" : "a\r\n"));
        foreach (var part in s.Chunk(700)) o.Add(new string(part));
        var got = "";
        for (long at = 0; at < o.End;) { var (from, text, next) = o.Read(at, 1000); Assert.Equal(at, from); got += text; at = next; }
        Assert.Equal(s, got);
    }

    [Fact]
    public void Letters_cut_in_two_are_put_together()
    {
        var t = new TextIn();
        var b = System.Text.Encoding.UTF8.GetBytes("a☃b");
        Assert.Equal("a☃b", string.Concat(b.Select(x => t.Take([x]))));
    }

    [Theory]
    [InlineData("Password: ", true)]
    [InlineData("done\r\n[sudo] password for ana: ", true)]
    [InlineData("Enter passphrase for key '/x/id':", true)]
    [InlineData("Enter PIN: ", true)]
    [InlineData("password: ok\r\nPS C:\\> ", false)]
    [InlineData("Name: ", false)]
    [InlineData("? Enter one-time password: ", true)]
    [InlineData("ana@example.com's password: ", true)]
    [InlineData("❯ Password: ", true)]
    [InlineData("Password: ****", true)]
    [InlineData("Enter password", true)]
    [InlineData("Passwort für ana: ", true)]
    [InlineData("mot de passe : ", true)]
    [InlineData("パスワード：", true)]
    [InlineData("Enter your API key: ", true)]
    [InlineData("PS C:\\code> echo password:", false)]
    [InlineData("ana@pc:~/code$ echo token:", false)]
    [InlineData("Enter file in which to save the key (C:\\Users\\ana/.ssh/id_ed25519): ", false)]
    [InlineData("Downloading token-service 30%", false)]
    public void A_question_for_a_password_is_noticed(string printed, bool secret) => Assert.Equal(secret, Runner.WantsSecret(printed));

    [Fact]
    public void Colours_and_redraws_are_left_out_of_plain_text() => Assert.Equal("ok done", Runner.Plain("\u001b[32mok\u001b[0m \u001b]0;title\u0007done"));
}
