using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Windows.Automation;
using System.Windows.Automation.Peers;
using Beetle.App.Ui;
using Microsoft.Win32;
using Switch = Beetle.App.Ui.Switch;

namespace Beetle.App.Tests;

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
            Assert.Contains("nothing called", Assert.Throws<PcException>(() => Do("ui.act", ("app", "charmap"), ("target", "No such button"), ("action", "press"))).Message);
            var (_, shot) = Do("screenshot", ("app", "charmap"));
            Assert.True(shot!.Length > 1000);
            Assert.True(Do("app.quit", ("app", "charmap")).Result.B("quit"));
        }
        finally { if (!n.HasExited) n.Kill(); }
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
