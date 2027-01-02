using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Windows.Automation;
using System.Windows.Automation.Peers;
using Beetle.App.Ui;
using Microsoft.Win32;
using Switch = Beetle.App.Ui.Switch;

namespace Beetle.App.Tests;

[Faults]
public class PcTests
{
    private static readonly WindowsPc It = new();
    private static (J Result, byte[]? File) Do(string kind, params (string, J?)[] args)
    {
        _ = Pc.One;
        var (r, f) = It.Do(new Job("t", kind, Gate.PartOf(kind)!, J.Obj(args), "", new Who("si:scout", "Scout"), false, null, false, 0), default).GetAwaiter().GetResult();
        return (r ?? J.Null, f);
    }

    [Fact]
    public void The_clipboard_both_ways()
    {
        Do("clipboard.write", ("text", "copied by a test ✓"));
        Assert.Equal("copied by a test ✓", Do("clipboard.read").Result.S("text"));
    }

    /// <summary>The four ways in which an app says that what it copied is nobody else's.</summary>
    [Fact]
    public void What_was_copied_as_private_is_not_given_out()
    {
        void Copy(params (string Mark, int Value)[] marks) => Pc.Copy(() =>
        {
            var o = new System.Windows.DataObject();
            o.SetText("a password");
            foreach (var (mark, value) in marks) o.SetData(mark, new MemoryStream(BitConverter.GetBytes(value)));
            return o;
        });
        foreach (var mark in new[] { "CanIncludeInClipboardHistory", "CanUploadToCloudClipboard", "ExcludeClipboardContentFromMonitorProcessing", "Clipboard Viewer Ignore" })
        {
            Copy((mark, 0));
            Assert.Contains("private", Assert.Throws<PcException>(() => Do("clipboard.read")).Message);
        }
        Copy(("CanIncludeInClipboardHistory", 1), ("CanUploadToCloudClipboard", 1));
        Assert.Equal("a password", Do("clipboard.read").Result.S("text"));
        // (Windows may be reading this one for its list of what was copied: what is tried here is done, so that is waited for.)
        Pc.Copy(() => new System.Windows.DataObject(System.Windows.DataFormats.UnicodeText, ""));
    }

    [Fact]
    public void A_picture_of_the_screen()
    {
        var (r, f) = Do("screenshot");
        Assert.True(r.I("width") > 100 && r.I("height") > 100);
        Assert.Equal([0x89, 0x50, 0x4e, 0x47], f!.Take(4));
        Assert.Contains("screen", Assert.Throws<PcException>(() => Do("screenshot", ("display", 30))).Message);
    }

    [Fact]
    public void Another_app_is_seen_and_used_and_never_forced()
    {
        using var n = Process.Start(new ProcessStartInfo("charmap.exe") { UseShellExecute = true })!;
        try
        {
            for (var i = 0; i < 100 && !Do("app.list").Result["apps"].Items.Any(a => a.S("id").Equals("charmap", StringComparison.OrdinalIgnoreCase)); i++) Thread.Sleep(100);
            Assert.Contains(Do("window.list", ("app", "charmap")).Result["windows"].Items, w => w.I("w") > 0);
            var tree = Do("ui.tree", ("app", "charmap")).Result["elements"].Items;
            Assert.Contains(tree, e => e.S("role") == "button");
            var box = tree.First(e => e.S("role") == "edit");
            Do("ui.act", ("app", "charmap"), ("target", box.S("ref").Length > 0 ? box.S("ref") : box.I("ref").ToString()), ("action", "set"), ("text", "Beetle"));
            Assert.Contains(Do("ui.tree", ("app", "charmap")).Result["elements"].Items, e => e.S("value") == "Beetle");
            // A number is asked for with what it stands for, and is good until the app is looked at again.
            var scout = new Who("si:scout", "Scout");
            Job Act(string target, string? on = null) => new Job("t", "ui.act", Parts.Control, J.Obj(("app", "charmap"), ("target", target), ("action", "set"), ("text", "Once")), "", scout, false, null, false, 0) { On = on };
            var at = box.S("ref").Length > 0 ? box.S("ref") : box.I("ref").ToString();
            var meant = It.Meant(Act(at));
            Assert.StartsWith("edit “", meant);
            Assert.Null(It.Meant(Act("9999")));
            Assert.Null(It.Meant(Act("Select")));
            Assert.Same(meant, It.Meant(Act(at)));
            Assert.Equal("set", It.Do(Act(at, meant), default).GetAwaiter().GetResult().Result!.S("did"));
            Do("ui.tree", ("app", "charmap"));
            Assert.Equal(meant, It.Meant(Act(at)));
            Assert.NotSame(meant, It.Meant(Act(at)));
            Assert.Contains("Ask once more", Assert.Throws<PcException>(() => It.Do(Act(at, meant), default).GetAwaiter().GetResult()).Message);
            Assert.Contains("nothing called", Assert.Throws<PcException>(() => Do("ui.act", ("app", "charmap"), ("target", "No such button"), ("action", "press"))).Message);
            var (_, shot) = Do("screenshot", ("app", "charmap"));
            Assert.True(shot!.Length > 1000);
            Assert.True(Do("app.quit", ("app", "charmap")).Result.B("quit"));
        }
        finally { if (!n.HasExited) n.Kill(); }
    }

    /// <summary>Anybody's program can put a name in the Start menu. Only what an installer put on the whole PC opens without a look at what it is.</summary>
    [Fact]
    public void An_apps_name_is_followed_to_the_program_it_starts()
    {
        var windows = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        var mine = Path.Combine(Pc.One.Folder("own app"), "notes.exe");
        WindowsPc.Found Of(string? target, string arguments = "") => WindowsPc.Judge("Notes", "Some.Id", target, arguments);
        Assert.True(Of(windows + @"\System32\charmap.exe").Trusted);
        Assert.True(Of(windows + @"\notepad.exe").Trusted);
        Assert.True(Of(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles) + @"\Some app\some.exe").Trusted);
        Assert.Equal((false, mine), (Of(mine).Trusted, Of(mine).Words));
        Assert.Equal((false, windows + @"\System32\charmap.exe -x"), (Of(windows + @"\system32\CHARMAP.EXE", "-x").Trusted, Of(windows + @"\System32\charmap.exe", "-x").Words));
        // Where everybody may write inside Windows' own folder.
        Assert.False(Of(windows + @"\Temp\x.exe").Trusted);
        Assert.False(Of(windows + @"\System32\spool\drivers\color\x.exe").Trusted);
        foreach (var no in new[] { null, windows + @"\System32\cmd.exe", windows + @"\System32\WindowsPowerShell\v1.0\powershell.exe", windows + @"\explorer.exe", Path.Combine(Path.GetDirectoryName(mine)!, "notes.cmd"), @"\\elsewhere\share\x.exe.txt" }) Assert.Throws<PcException>(() => Of(no));
        // A name that looks like a store's app and is no such.
        Assert.False(WindowsPc.Judge("Notes", "Nobody.Notes_abc!App", mine, "").Trusted);
    }

    [Fact]
    public void A_shortcut_made_by_hand_starts_nothing_that_was_not_seen()
    {
        var room = Pc.One.Folder("own app");
        var (exe, mark) = (Path.Combine(room, "beetle-notes.exe"), Path.Combine(room, "ran.txt"));
        File.Copy(Path.Combine(Environment.SystemDirectory, "cmd.exe"), exe, true);
        var menu = Environment.GetFolderPath(Environment.SpecialFolder.Programs, Environment.SpecialFolderOption.Create);
        var link = Path.Combine(menu, "Beetle test notes.lnk");
        try
        {
            var (made, code) = Pc.Run($"$s = (New-Object -ComObject WScript.Shell).CreateShortcut('{link}'); $s.TargetPath = '{exe}'; $s.Arguments = '/d /c echo ran> \"{mark}\"'; $s.Save()");
            Assert.True(code == 0 && File.Exists(link), made);
            Assert.Contains(WindowsPc.Installed(), a => a.Name == "Beetle test notes");
            var job = new Job("t", "open", Parts.Control, J.Obj(("app", "Beetle test notes")), "", new Who("si:scout", "Scout"), false, null, false, 0);
            var leads = It.Leads(job, default).GetAwaiter().GetResult();
            Assert.Equal($"{exe} /d /c echo ran> \"{mark}\"", leads, true);
            // Not opened by its name alone, nor when it leads elsewhere than where they saw.
            Assert.Throws<PcException>(() => It.Do(job, default).GetAwaiter().GetResult());
            Assert.Throws<PcException>(() => It.Do(job with { Really = exe }, default).GetAwaiter().GetResult());
            Thread.Sleep(1000);
            Assert.False(File.Exists(mark));
            It.Do(job with { Really = leads }, default).GetAwaiter().GetResult();
            for (var i = 0; i < 100 && !File.Exists(mark); i++) Thread.Sleep(100);
            Assert.True(File.Exists(mark));
        }
        finally { File.Delete(link); }
    }

    /// <summary>Whatever runs in it, what is typed there goes to a shell.</summary>
    [Fact]
    public void A_terminals_window_is_looked_at_and_not_typed_into()
    {
        // Not one that is known by its name.
        var exe = Path.Combine(Pc.One.Folder("own app"), "beetle-tool.exe");
        File.Copy(Path.Combine(Environment.SystemDirectory, "cmd.exe"), exe, true);
        using var n = Process.Start(new ProcessStartInfo(exe, "/d /k title beetle console test") { UseShellExecute = true })!;
        try
        {
            List<string> Titles() => Do("window.list").Result["windows"].Items.Select(w => $"{w.S("title")} ({w.S("app")})").ToList();
            const string title = "beetle console test";
            for (var i = 0; i < 100 && !Titles().Any(t => t.Contains(title)); i++) Thread.Sleep(100);
            Assert.True(Titles().Any(t => t.Contains(title)), $"Open are: {string.Join(", ", Titles())}. It {(n.HasExited ? "has ended" : "runs")}.");
            foreach (var act in new[] { "type", "press", "set" }) Assert.Contains("takes", Assert.Throws<PcException>(() => Do("ui.act", ("app", title), ("target", "1"), ("action", act), ("text", "echo no"))).Message);
        }
        finally { if (!n.HasExited) n.Kill(true); }
    }

    [Fact]
    public void A_password_stays_hidden_and_untyped()
    {
        using var p = Process.Start(new ProcessStartInfo("powershell.exe") { UseShellExecute = false, CreateNoWindow = true, ArgumentList = { "-NoProfile", "-Command", "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object Windows.Forms.Form -Property @{ Text='beetle sign-in test' }; $t = New-Object Windows.Forms.TextBox -Property @{ UseSystemPasswordChar=$true; Text='hunter2' }; $f.Controls.Add($t); $f.ShowDialog()" } })!;
        try
        {
            for (var i = 0; i < 200 && !WindowsPc.All().Any(w => w.Title == "beetle sign-in test"); i++) Thread.Sleep(100);
            var tree = Do("ui.tree", ("app", "beetle sign-in test")).Result;
            Assert.DoesNotContain("hunter2", tree.ToString());
            Assert.Contains(tree["elements"].Items, e => e.S("value") == "(hidden)");
            // It is a PowerShell's window: not one to use without the terminal part.
            Assert.Throws<PcException>(() => Do("ui.act", ("app", "beetle sign-in test"), ("target", "1"), ("action", "focus")));
        }
        finally { p.Kill(); }
    }

    [Fact]
    public void Beetles_own_windows_are_not_there_for_it()
    {
        System.Windows.Window? w = null;
        Pc.One.On.Invoke(() => { w = new System.Windows.Window { Title = "Beetle permissions", Width = 300, Height = 200 }; w.Show(); });
        try
        {
            Assert.DoesNotContain(Do("window.list").Result["windows"].Items, x => x.S("title") == "Beetle permissions");
            Assert.Throws<PcException>(() => Do("ui.tree", ("app", "Beetle permissions")));
        }
        finally { Pc.One.On.Invoke(() => w!.Close()); }
    }

    [Fact]
    public void Allowing_has_no_way_in_for_programs()
    {
        Pc.One.On.Invoke(() =>
        {
            var pressed = 0;
            var sure = new Press { Sure = true };
            var plain = new Press();
            sure.Click += (_, _) => pressed++;
            Assert.Null(UIElementAutomationPeer.CreatePeerForElement(sure).GetPattern(PatternInterface.Invoke));
            Assert.NotNull(UIElementAutomationPeer.CreatePeerForElement(plain).GetPattern(PatternInterface.Invoke));
            Assert.Null(UIElementAutomationPeer.CreatePeerForElement(new Switch { Sure = true }).GetPattern(PatternInterface.Toggle));
            Assert.Equal(0, pressed);
        });
    }

    [DllImport("user32.dll")] private static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);

    [Fact]
    public void While_a_silicon_works_only_a_hand_allows()
    {
        _ = Pc.One;
        Assert.True(Hand.Real());
        Hand.Watch(true);
        try
        {
            keybd_event(0x7E, 0, 0, 0);          // F15, which nothing listens to
            keybd_event(0x7E, 0, 2, 0);
            Thread.Sleep(200);
            Assert.False(Hand.Real());
        }
        finally { Hand.Watch(false); }
        Assert.True(Hand.Real());
    }

    [Fact]
    public void What_a_silicon_types_is_not_the_person()
    {
        _ = Pc.One;
        Hand.Watch(true);
        try
        {
            // As after a while without a hand: a silicon types, twice, and nobody is taken to be back.
            var before = Hand.Idle;
            Thread.Sleep(1500);
            for (var i = 0; i < 2; i++) { keybd_event(0x7E, 0, 0, 0); keybd_event(0x7E, 0, 2, 0); Thread.Sleep(700); }
            Assert.InRange(Hand.Idle, before + 2.5, before + 6);
        }
        finally { Hand.Watch(false); }
        Assert.True(Hand.Idle >= 2.5, $"{Hand.Idle}");
    }

    [Fact]
    public void The_lock_the_screen_and_another_user_each_come_and_go()
    {
        var d = new Desk();
        Assert.False(d.Away);
        try
        {
            Assert.True(Desk.Switched(SessionSwitchReason.SessionLock));
            Assert.True(d.Away);
            Desk.Switched(SessionSwitchReason.ConsoleDisconnect);
            Desk.Switched(SessionSwitchReason.ConsoleConnect);
            Assert.True(d.Away);                  // back at the lock
            Desk.Switched(SessionSwitchReason.SessionUnlock);
            Assert.False(d.Away);
            Desk.Switched(SessionSwitchReason.RemoteDisconnect);
            Assert.True(d.Away);
            Desk.Switched(SessionSwitchReason.RemoteConnect);
            Assert.False(d.Away);
            Assert.False(Desk.Switched(SessionSwitchReason.SessionLogon));
        }
        finally { Desk.Locked = Desk.Elsewhere = false; }
    }

    [Fact]
    public void The_soft_sound_is_two_quiet_notes()
    {
        var wav = Soft.Notes();
        using var r = new NAudio.Wave.WaveFileReader(new MemoryStream(wav));
        Assert.Equal((44100, 16, 1), (r.WaveFormat.SampleRate, r.WaveFormat.BitsPerSample, r.WaveFormat.Channels));
        Assert.InRange(r.TotalTime.TotalSeconds, 0.45, 0.55);
        var loudest = 0f;
        while (r.ReadNextSampleFrame() is { } f) loudest = Math.Max(loudest, Math.Abs(f[0]));
        Assert.InRange(loudest, 0.03f, 0.2f);
    }

    [Fact]
    public void The_sign_in_is_sealed_for_this_account()
    {
        var s = new DpapiSeal();
        var kept = s.Seal("a token"u8.ToArray());
        Assert.False(kept.AsSpan().IndexOf("a token"u8) >= 0);
        Assert.Equal("a token"u8.ToArray(), s.Open(kept));
        kept[^3] ^= 1;
        Assert.Null(s.Open(kept));
    }

    [Fact]
    public void Who_may_do_what_is_kept_and_changed_by_nobody_else()
    {
        var places = new Places(Path.Combine(Pc.One.Room, "Beetle"));
        var who = new Who("si:scout", "Scout");
        using (var may = new Permissions(places, new DpapiSeal()))
        {
            may.Allow(who, Parts.Terminal, new Grant(Level.Ask, []));
            Assert.NotEqual(0, Pc.Run($"$ErrorActionPreference='Stop'\nSet-Content '{Path.Combine(places.Private, "permissions")}' x").Code);
        }
        using var again = new Permissions(places, new DpapiSeal());
        Assert.NotNull(again.For(who, Parts.Terminal));
        Assert.False(again.WasTampered);
    }

    [Fact]
    public void What_this_pc_says_of_itself()
    {
        var f = new PcFacts();
        Assert.NotEmpty(f.Name);
        Assert.StartsWith("Windows", f.Os);
        var s = f.Signals(false);
        Assert.Contains('/', s.S("tz") == "UTC" ? "Etc/UTC" : s.S("tz"));
        Assert.True(s["apps"].IsNull);
        Assert.NotEmpty(WindowsPc.Installed());
    }

    [Fact]
    public void An_alarm_rings_next_on_its_day()
    {
        var monday = new DateTimeOffset(2026, 12, 21, 9, 0, 0, TimeZoneInfo.Local.GetUtcOffset(new DateTime(2026, 12, 21, 9, 0, 0)));
        J A(string time, params string[] days) => J.Obj(("time", time), ("days", J.Texts(days)));
        Assert.Equal(new DateTime(2026, 12, 21, 18, 30, 0), Clocks.Next(A("18:30"), monday)!.Value.LocalDateTime);
        Assert.Equal(new DateTime(2026, 12, 22, 7, 0, 0), Clocks.Next(A("07:00"), monday)!.Value.LocalDateTime);
        Assert.Equal(new DateTime(2026, 12, 25, 7, 0, 0), Clocks.Next(A("07:00", "fri"), monday)!.Value.LocalDateTime);
        Assert.Equal(monday.AddMinutes(25), Clocks.Next(J.Obj(("timer", 1500)), monday));
        Assert.Null(Clocks.Next(J.Obj(("time", "7 o’clock")), monday));
    }
}
